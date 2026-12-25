// DP Assistant — Orchestrateur de sync.
//
// Responsabilités :
//   1. Drainer l'outbox (FIFO, backoff exp côté outbox).
//   2. Pull incrémental : GET /api/sync/state, comparer aux meta locaux, et
//      tirer ?since=... sur les tables qui ont bougé côté serveur.
//
// Déclencheurs :
//   - window.online              (navigateur online)
//   - dp:netchange { online: true }  (notre ping)
//   - visibilitychange → visible
//   - dp:sw { type: 'SYNC_TRIGGER' } (Background Sync API)
//   - sync.trigger() manuel
//   - timer post-backoff (calculé via outbox.nextWakeMs)
//   - toutes les 60 s tant que l'onglet est visible (créations et
//     modifications des autres membres du club)
//
// Concurrence : un seul cycle à la fois. Les triggers concurrents sont
// fusionnés (un seul cycle queue).
//
// Handlers d'outbox : sync.ts dispatche les kinds HTTP purs
// (dive.create/update/delete, diver.*, site.*). Le dépôt Google Drive n'est
// PAS un kind d'outbox : il exige un jeton Google interactif et passe par
// finalizePendingDrive (src/screens/archive/finalize-pending-drive.ts), relancé depuis
// l'accueil. Un ancien item 'dive.drive' resterait sans handler (aucun code
// ne l'enqueue plus) ; registerHandler reste disponible pour un kind futur.

import { asApiError, errorMessage } from '../api/errors.ts';
import type {
  DirectoryItem,
  HttpSend,
  OfflineStore,
  Outbox,
  OutboxHandler,
  OutboxItem,
  SyncCursors,
  StoreRows,
} from './types.ts';
import type { Dive, Diver, Site } from '../domain/types.ts';
import { offlineStore } from './offline-store.ts';
import { outbox as defaultOutbox, NO_CLUB_ERROR } from './outbox.ts';
import { netStatus } from './net.ts';
import { getCsrfToken } from '../api/google-drive.ts';
import { notifyIfAuthExpired } from '../api/auth-events.ts';
import { clubHeaders } from '../api/club-header.ts';
import { bindLocalDataToClub, isInLocalScope } from './club-scope.ts';
import { createDiveHandlers } from './dive-handlers.ts';
import { recoverUnqueuedDives } from './dive-recovery.ts';
import { REQUEST_TIMEOUT_MS, timeoutSignal } from '../api/fetch-timeout.ts';

// 400/404/409/422 : refus métier (un 409 d'idempotence est traité à part,
// cf. isIdempotentConflict) ; 403 hors CSRF/origine : rôle insuffisant ou
// club quitté (X-DP-Club refusé). Rejouer ne sert à rien tant que
// l'utilisateur n'a pas corrigé → revue. Les autres échecs (401, 403 CSRF,
// 429, 5xx, réseau) sont transitoires.
const REVIEW_STATUSES = new Set([400, 404, 422]);
const TRANSIENT_403_CODES = new Set(['CSRF_INVALID', 'ORIGIN_FORBIDDEN']);
// Repli pour un serveur qui n'enverrait pas encore de code stable.
const TRANSIENT_403 = /csrf|origine/i;

// 409 : succès (rejeu idempotent) UNIQUEMENT si le serveur le dit — corps
// `duplicate: true` ou code d'idempotence dédié. Tout autre conflit
// (CLIENT_UUID_CONFLICT, EMPTY_OVERWRITE_REFUSED, LAST_RESPONSABLE…) part en
// revue avec son message : le compter comme un succès perdrait la donnée.
const IDEMPOTENT_409_CODES = new Set(['ALREADY_APPLIED']);

/** 409 signalant que l'écriture est déjà appliquée (rejeu sans effet) ? */
export function isIdempotentConflict(err: unknown) {
  if (asApiError(err).status !== 409) return false;
  const body = asApiError(err).responseBody || {};
  return body.duplicate === true || body.data?.duplicate === true || IDEMPOTENT_409_CODES.has(body.code || '');
}

/** Échec définitif (revue) plutôt que transitoire (nouvel essai) ? */
export function isPermanentRefusal(err: unknown) {
  if (!asApiError(err).status) return false;
  if (REVIEW_STATUSES.has(asApiError(err).status || 0) || asApiError(err).status === 409) return true;
  if (asApiError(err).status !== 403) return false;
  const code = asApiError(err).responseBody?.code;
  if (code) return !TRANSIENT_403_CODES.has(code);
  return !TRANSIENT_403.test(String(errorMessage(err) || ''));
}

// Fabrique : `store` (offline-store), `outbox` (createOutbox) et
// `getNetStatus` (() => { online }) sont injectés. fetch, window et document
// sont lus à l'appel (globaux du navigateur, ou faux globaux en test).
// Pull périodique tant que l'onglet est visible : sans lui, un DP qui garde
// l'application ouverte au premier plan ne voit jamais les plongeurs ni les
// fiches créés par les autres membres du club.
export const PULL_INTERVAL_MS = 60_000;

/** Background Sync : absent des types DOM. */
interface BackgroundSyncRegistration extends ServiceWorkerRegistration {
  sync: { register: (tag: string) => Promise<void> };
}

interface SyncDeps {
  store: OfflineStore;
  outbox: Outbox;
  getNetStatus?: () => { online: boolean };
  timeoutMs?: number;
}

/** GET /api/sync/state : dernières écritures par table, club courant. */
interface TableState {
  updated_at?: string | null;
  deleted_at?: string | null;
}
interface SyncState {
  club_id?: string | null;
  divers?: TableState;
  sites?: TableState;
  dives?: TableState;
}

interface DirectoryRow {
  divers: Diver;
  sites: Site;
}

const FIRST_CURSOR = '1970-01-01T00:00:00';

/** Dernière écriture ou suppression d'une table (ms), 0 si vide. */
const lastChange = (table: TableState) => Math.max(ts(table.updated_at), ts(table.deleted_at));

// Attention : Date.parse(0) vaut l'an 2000 dans V8 — ne jamais parser un
// fallback numérique, sinon une table vide déclenche un pull à chaque cycle.
function ts(v: string | null | undefined) {
  return v ? Date.parse(v) || 0 : 0;
}

export function createSync({ store, outbox, getNetStatus, timeoutMs = REQUEST_TIMEOUT_MS }: SyncDeps) {
  // ── État interne ────────────────────────────────────────────────────────
  let _cycleInFlight: Promise<void> | null = null;
  let _cycleQueued = false;
  let _wakeTimer: ReturnType<typeof setTimeout> | null = null;
  const _handlers: Record<string, OutboxHandler> = {}; // par kind

  // ── Helpers réseau ──────────────────────────────────────────────────────
  // Lecture CSRF centralisée dans src/api/google-drive.ts (getCsrfToken).
  function csrfToken() {
    return getCsrfToken();
  }

  // Hors-ligne selon le détecteur réseau injecté (absent → on tente).
  function isOffline() {
    const status = getNetStatus ? getNetStatus() : null;
    return !!status && !status.online;
  }

  // `clubId` (optionnel) : club ciblé (en-tête X-DP-Club) — club de mise en
  // file d'un item d'outbox, ou club lié du pull. Sans club : club courant du
  // serveur (seulement pour /api/sync/state, qui sert à le découvrir).
  const http: HttpSend = async (method, path, body, clubId = null) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...clubHeaders(clubId) };
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers['X-CSRF-Token'] = csrfToken();
    }
    const res = await fetch(path, {
      method,
      headers,
      credentials: 'include',
      body: body != null ? JSON.stringify(body) : undefined,
      signal: timeoutSignal(timeoutMs),
    });
    const json = await res.json().catch(() => ({ ok: false, error: 'invalid json' }));
    if (!res.ok || !json.ok) {
      notifyIfAuthExpired(res.status, path);
      const err = Object.assign(new Error(json.error || `HTTP ${res.status}`), {
        status: res.status,
        code: json.code,
        responseBody: json,
      });
      // Club quitté ou retiré : l'app resynchronise son club courant.
      if (res.status === 403 && json.code === 'CLUB_NOT_MEMBER') {
        window.dispatchEvent(new CustomEvent('dp:clubNotMember', { detail: { clubId: clubId || null } }));
      }
      throw err;
    }
    return json.data;
  };

  // La réponse d'un item d'un autre club ne revient pas dans le store local.
  const inScope = (item: OutboxItem) => isInLocalScope(store, item.club_id);

  // Écrit la réponse serveur d'un plongeur / site si l'item est du club local.
  async function storeDirectoryRow<S extends 'divers' | 'sites'>(
    storeName: S,
    item: OutboxItem,
    id: string,
    row: DirectoryRow[S],
  ) {
    if (await inScope(item)) await store.put(storeName, id, { ...row, _pending: false } as StoreRows[S]);
    window.dispatchEvent(new CustomEvent('dp:dataChanged', { detail: { store: storeName } }));
  }

  // ── Handlers par défaut (HTTP-only) ─────────────────────────────────────
  // Annuaire : mêmes trois envois pour les plongeurs et les sites.
  function directoryHandlers<S extends 'divers' | 'sites'>(storeName: S, kind: 'diver' | 'site') {
    const base = `/api/${storeName}`;
    const urlOf = (id: string) => `${base}/${encodeURIComponent(id)}`;
    return {
      [`${kind}.create`]: async (item: DirectoryItem) => {
        const res = await http<DirectoryRow[S]>('POST', base, item.payload, item.club_id);
        await storeDirectoryRow(storeName, item, item.payload.id, res);
      },
      [`${kind}.update`]: async (item: DirectoryItem) => {
        const { id, ...patch } = item.payload;
        const res = await http<DirectoryRow[S]>('PUT', urlOf(id), patch, item.club_id);
        await storeDirectoryRow(storeName, item, id, res);
      },
      [`${kind}.delete`]: async (item: DirectoryItem) => {
        await http('DELETE', urlOf(item.payload.id), {}, item.club_id);
        await store.del(storeName, item.payload.id);
        window.dispatchEvent(new CustomEvent('dp:dataChanged', { detail: { store: storeName } }));
      },
    };
  }

  const DEFAULT_HANDLERS = {
    ...createDiveHandlers({ store, outbox, http, inScope }),
    ...directoryHandlers('divers', 'diver'),
    ...directoryHandlers('sites', 'site'),
  } as Record<string, OutboxHandler>;

  function registerHandler(kind: string, fn: OutboxHandler) {
    _handlers[kind] = fn;
  }

  function getHandler(kind: string) {
    return _handlers[kind] || DEFAULT_HANDLERS[kind] || null;
  }

  // ── Drain de l'outbox ───────────────────────────────────────────────────
  // Clé d'entité : garantit l'ordre par entité (un PATCH ancien ne doit
  // jamais repasser après un plus récent de la même plongée).
  function entityKey(item: OutboxItem) {
    const p = item.payload || {};
    const type = String(item.kind).split('.')[0];
    return `${type}:${p.client_uuid || p.id || ''}`;
  }

  async function drainOutbox() {
    // On ne tente que si on est online (selon notre détecteur).
    if (isOffline()) return;

    const items = await outbox.ready();
    // Entités bloquées : en revue, en attente de backoff ou échouées pendant ce drain.
    const all = await outbox.pending();
    const blocked = new Set(
      all.filter((it) => it.status === 'review' || (it.nextRetryAt || 0) > Date.now()).map(entityKey),
    );

    for (const item of items) {
      const key = entityKey(item);
      if (blocked.has(key)) continue;
      // Jamais d'envoi sans club (ancien item) : il irait au club courant du
      // serveur, peut-être pas celui de la saisie.
      if (!item.club_id) {
        blocked.add(key);
        await outbox.markReview(item.id, new Error(NO_CLUB_ERROR));
        continue;
      }
      const handler = getHandler(item.kind);
      if (!handler) {
        // Pas de handler enregistré (ex. dive.drive sans écran archive
        // monté). On laisse l'item, il repartira au prochain cycle.
        blocked.add(key);
        continue;
      }
      try {
        await outbox.markInflight(item.id);
        await handler(item);
        await outbox.markDone(item.id);
      } catch (err) {
        if (isIdempotentConflict(err)) {
          // Rejeu : le serveur confirme avoir déjà appliqué l'écriture.
          await outbox.markDone(item.id);
          continue;
        }
        console.warn(`[sync] ${item.kind} échec :`, errorMessage(err));
        blocked.add(key);
        if (isPermanentRefusal(err)) {
          await outbox.markReview(item.id, err);
          continue;
        }
        await outbox.markFailed(item.id, err);
        // Réseau, session, quota ou serveur en difficulté : inutile d'enchaîner.
        const status = asApiError(err).status || 0;
        if (!status || status === 401 || status === 403 || status === 429 || status >= 500) break;
      }
    }
  }

  // ── Pull incrémental ────────────────────────────────────────────────────
  async function pullIncremental() {
    if (isOffline()) return;

    let state: SyncState;
    try {
      state = (await http<SyncState | null>('GET', '/api/sync/state')) || {};
    } catch (err) {
      // Pas de panique : on réessaiera. Si c'est 401, l'auth-context
      // émettra dp:authExpired via son re-check.
      return;
    }

    // Club courant changé côté serveur (switch sur un autre appareil,
    // invitation, retrait) : purge des données de l'ancien club et de ses
    // curseurs, le pull qui suit repart de zéro.
    if (state?.club_id) await bindLocalDataToClub(store, state.club_id);
    // Les listes sont lues dans CE club (X-DP-Club) : un changement de club
    // pendant le pull ne peut pas mélanger deux annuaires.
    const club = state?.club_id || null;

    const meta = ((await store.get('meta', 'sync')) || {}) as SyncCursors;

    // Helper qui décide s'il faut pull et persiste le nouveau curseur.
    async function pullIfChanged<S extends 'divers' | 'sites'>(table: S) {
      const remote = state[table];
      if (!remote || lastChange(remote) <= ts(meta[table])) return; // rien de neuf
      const since = encodeURIComponent(meta[table] || FIRST_CURSOR);
      const list = await http<DirectoryRow[S][] | null>('GET', `/api/${table}?since=${since}`, null, club);
      for (const row of list || []) {
        if (row.deleted) {
          await store.del(table, row.id);
          continue;
        }
        // On préserve un éventuel flag _pending posé localement entre
        // temps (utilisateur a re-modifié pendant le sync).
        const cur = await store.get(table, row.id);
        if (cur?._pending) continue;
        await store.put(table, row.id, { ...(cur || {}), ...row } as StoreRows[S]);
      }
      meta[table] = remote.updated_at || remote.deleted_at || meta[table];
    }

    try {
      await pullIfChanged('divers');
      await pullIfChanged('sites');
      // dives : clé = client_uuid (pas id serveur)
      await pullDivesIfChanged(meta, state, club);
    } catch (err) {
      console.warn('[sync] pull incrémental échec :', errorMessage(err));
    }

    meta.lastSyncAt = new Date().toISOString();
    await store.put('meta', 'sync', meta);
    window.dispatchEvent(new CustomEvent('dp:syncDone', { detail: { at: meta.lastSyncAt } }));
  }

  async function pullDivesIfChanged(meta: SyncCursors, state: SyncState, club: string | null) {
    if (!state.dives || lastChange(state.dives) <= ts(meta.dives)) return;

    const since = encodeURIComponent(meta.dives || FIRST_CURSOR);
    const list = await http<Dive[] | null>('GET', `/api/dives?since=${since}`, null, club);
    for (const row of list || []) {
      const key = row.client_uuid || row.id;
      if (!key) continue;
      if (row.deleted) {
        await store.del('dives', key);
      } else {
        const cur = await store.get('dives', key);
        if (cur?._pending) continue;
        // La liste serveur est un résumé (sans answers/palanquees/render_state) :
        // on fusionne pour ne jamais perdre le contenu complet déjà en local.
        await store.put('dives', key, {
          ...(cur || {}),
          ...row,
          client_uuid: key,
          server_id: row.id,
          synced: true,
          drive_synced: !!row.drive_link,
        });
      }
    }
    meta.dives = state.dives.updated_at || state.dives.deleted_at || meta.dives;
  }

  // ── Cycle complet ───────────────────────────────────────────────────────
  async function cycle() {
    if (_cycleInFlight) {
      _cycleQueued = true;
      return;
    }
    _cycleInFlight = (async () => {
      try {
        await drainOutbox();
        await pullIncremental();
      } finally {
        _cycleInFlight = null;
        scheduleWake();
        if (_cycleQueued) {
          _cycleQueued = false;
          // Re-cycle si demandé pendant l'exécution.
          cycle();
        }
      }
    })();
    return _cycleInFlight;
  }

  // Programme le prochain réveil basé sur le plus court délai de retry
  // dans l'outbox. Évite les wakeups inutiles si rien n'est en attente.
  async function scheduleWake() {
    if (_wakeTimer) clearTimeout(_wakeTimer);
    const delay = await outbox.nextWakeMs();
    if (delay == null) return; // rien à attendre
    const ms = Math.max(1000, Math.min(delay, 5 * 60 * 1000)); // 1s .. 5min max
    _wakeTimer = setTimeout(() => cycle(), ms);
  }

  // ── Triggers ────────────────────────────────────────────────────────────
  function trigger(reason?: string) {
    cycle();
    if (reason) window.dispatchEvent(new CustomEvent('dp:syncTrigger', { detail: { reason } }));
  }

  function start() {
    window.addEventListener('online', () => trigger('navigator-online'));
    window.addEventListener('dp:netchange', (e) => {
      if (e.detail.online) trigger('net-ping-ok');
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') trigger('visible');
    });
    window.addEventListener('dp:outboxChanged', () => trigger('outbox-changed'));
    window.addEventListener('dp:sw', (e) => {
      if (e.detail?.type === 'SYNC_TRIGGER') trigger('background-sync');
    });

    // Background Sync API si supportée (Chrome Android principalement).
    if ('serviceWorker' in navigator && 'SyncManager' in window) {
      navigator.serviceWorker.ready
        .then((reg) => (reg as BackgroundSyncRegistration).sync.register('dp-outbox')) // Background Sync : hors lib DOM
        .catch(() => {
          /* unsupported ou refusé */
        });
    }

    setInterval(() => {
      if (document.visibilityState === 'visible') trigger('interval');
    }, PULL_INTERVAL_MS);

    // Premier cycle au démarrage, après avoir remis en file les items laissés
    // 'inflight' par une fermeture d'onglet en plein envoi.
    Promise.resolve(outbox.recoverInflight ? outbox.recoverInflight() : 0)
      .then(() => recoverUnqueuedDives({ store, outbox }))
      .catch((err) => console.warn('[sync] reprise au démarrage :', errorMessage(err)))
      .then(() => trigger('boot'));
  }

  // ── API publique ────────────────────────────────────────────────────────
  return {
    trigger,
    cycle,
    start,
    registerHandler,
    // Pour les tests.
    _drainOutbox: drainOutbox,
    _pullIncremental: pullIncremental,
    _handlers: _handlers,
    _defaultHandlers: DEFAULT_HANDLERS,
  };
}

export const sync = createSync({ store: offlineStore, outbox: defaultOutbox, getNetStatus: netStatus });

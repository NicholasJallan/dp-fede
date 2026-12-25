// Tests — une fiche de sécurité commencée ne se perd jamais (lot 1).
//
// À partir de la première mise à l'eau, aucune panne de stockage, purge
// locale, réponse du serveur ou second appareil ne doit faire disparaître la
// saisie avant l'accusé de réception du serveur.

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { bootOffline, createWindow, installGlobals, loadOfflineApi } from './helpers/offline-harness.js';
import { createFakeIdb } from './helpers/fake-idb.js';
import { createOfflineStore } from '../src/offline/offline-store.ts';
import { recoverUnqueuedDives } from '../src/offline/dive-recovery.ts';
import { hasStarted, isOverdue, startedDiveIds } from '../src/offline/dive-safety.ts';
import { countVaultedDives, restoreVault } from '../src/offline/dive-vault.ts';
import { conflictedDiveIds, keepLocalVersion, takeServerVersion } from '../src/offline/dive-conflicts.ts';
import { bindLocalDataToClub } from '../src/offline/club-scope.ts';
import { purgeLocalData, wipeDeviceData } from '../src/auth/local-data.ts';

const DIVE = '44444444-4444-4444-8444-444444444444';
const OTHER = '55555555-5555-4555-8555-555555555555';
const CLUB_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const STARTED = {
  answers: { site_nom: 'Hendaye' },
  palanquees: [{ id: 'p1', membres: [] }],
  render_state: { heuresDebut: { p1: '10:04' } },
};

let win;

function mockFetch(responses) {
  const calls = [];
  win.fetch = globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: (opts.method || 'GET').toUpperCase(), body: opts.body ? JSON.parse(opts.body) : null });
    const next = responses.shift();
    if (!next) throw new Error(`Aucune réponse simulée pour ${url}`);
    const { status = 200, data = null, error = null, code = null } = next;
    const ok = status >= 200 && status < 300;
    return { ok, status, json: async () => ({ ok, data, error, code }) };
  };
  return calls;
}

function bootApi(dives = {}) {
  win.api = {
    divers: { list: async () => [] },
    sites: { list: async () => [] },
    dives: { list: async () => [], get: async () => null, pushNow: async () => ({}), ...dives },
  };
  return loadOfflineApi(win);
}

beforeEach(() => {
  win = bootOffline();
  win.netStatus = () => ({ online: true });
});

describe('plongée commencée', () => {
  test('statut, heure de départ ou état d’exécution suffisent', () => {
    assert.equal(hasStarted({ status: 'prepared' }), false);
    assert.equal(hasStarted({ status: 'prepared', render_state: { heuresDebut: {} } }), false);
    assert.equal(hasStarted({ status: 'in_progress' }), true);
    assert.equal(hasStarted({ status: 'archived' }), true);
    assert.equal(hasStarted({ started_at: '2026-10-20T10:00' }), true);
    assert.equal(hasStarted({ render_state: { heuresDebut: { p1: '10:04' } } }), true);
    assert.equal(hasStarted({ render_state: '{"heuresDebut":{"p1":"10:04"}}' }), true);
    assert.equal(hasStarted({ render_state: 'illisible' }), false);
    assert.equal(hasStarted(null), false);
  });

  test('fiche en cours depuis plus de 12 h : à terminer', () => {
    const now = Date.parse('2026-10-20T22:30:00');
    assert.equal(isOverdue({ status: 'in_progress', started_at: '2026-10-20T10:00:00' }, now), true);
    assert.equal(isOverdue({ status: 'in_progress', started_at: '2026-10-20T14:00:00' }, now), false);
    assert.equal(isOverdue({ status: 'archived', started_at: '2026-10-19T10:00:00' }, now), false);
    assert.equal(isOverdue({ status: 'in_progress' }, now), false);
  });

  test('startedDiveIds lit la file d’envoi', () => {
    const items = [
      { kind: 'dive.create', payload: { client_uuid: OTHER, status: 'prepared' } },
      { kind: 'dive.update', payload: { client_uuid: DIVE, patch: STARTED } },
      { kind: 'diver.update', payload: { id: 'x' } },
    ];
    assert.deepEqual([...startedDiveIds(items)], [DIVE]);
  });
});

describe('stockage local en panne', () => {
  let idb;
  let store;
  beforeEach(() => {
    const w = createWindow();
    idb = createFakeIdb();
    w.indexedDB = idb.indexedDB;
    installGlobals(w);
    store = createOfflineStore();
  });

  test('écriture IndexedDB refusée : la donnée mise à l’abri est relue', async () => {
    await store.put('outbox', 'a', { id: 'a', v: 1 });
    idb.failWrites = true;
    await store.put('outbox', 'a', { id: 'a', v: 2 });
    await store.put('outbox', 'b', { id: 'b', v: 1 });
    assert.deepEqual(await store.get('outbox', 'a'), { id: 'a', v: 2 });
    assert.deepEqual(await store.get('outbox', 'b'), { id: 'b', v: 1 });
    assert.deepEqual((await store.all('outbox')).map((r) => `${r.id}${r.v}`).sort(), ['a2', 'b1']);
    assert.deepEqual((await store.allKeys('outbox')).sort(), ['a', 'b']);
  });

  test('suppression refusée : la ligne ne ressuscite pas', async () => {
    await store.put('outbox', 'a', { id: 'a' });
    idb.failWrites = true;
    await store.del('outbox', 'a');
    assert.equal(await store.get('outbox', 'a'), null);
    assert.deepEqual(await store.all('outbox'), []);
    assert.deepEqual(await store.allKeys('outbox'), []);
  });

  test('IndexedDB revenue : la mise à l’abri est reversée puis vidée', async () => {
    await store.put('outbox', 'vieux', { id: 'vieux' });
    idb.failWrites = true;
    await store.put('outbox', 'b', { id: 'b' });
    await store.del('outbox', 'vieux');
    idb.failWrites = false;
    const next = createOfflineStore(); // application rechargée
    assert.deepEqual(await next.all('outbox'), [{ id: 'b' }]);
    assert.deepEqual([...idb.data.get('outbox').keys()], ['b']);
    assert.equal(localStorage.getItem('dp-fb:outbox:b'), null);
  });

  test('connexion perdue (mise en veille iOS) : rouverte sans rien perdre', async () => {
    await store.put('outbox', 'a', { id: 'a' });
    idb.dropConnection();
    assert.deepEqual(await store.get('outbox', 'a'), { id: 'a' });
    idb.dropConnection();
    await store.put('outbox', 'b', { id: 'b' });
    assert.deepEqual([...idb.data.get('outbox').keys()].sort(), ['a', 'b']);
  });

  test('ouverture refusée puis possible : rien ne reste invisible', async () => {
    idb.refuseOpen = true;
    await store.put('outbox', 'a', { id: 'a' });
    assert.deepEqual(await store.get('outbox', 'a'), { id: 'a' });
    idb.refuseOpen = false;
    assert.deepEqual(await createOfflineStore().all('outbox'), [{ id: 'a' }]);
  });
});

describe('purges locales', () => {
  async function queueStarted(id = DIVE) {
    await win.offlineStore.put('dives', id, { client_uuid: id, ...STARTED, status: 'in_progress', _pending: true });
    return win.outbox.enqueue('dive.update', { client_uuid: id, patch: { ...STARTED, status: 'in_progress' } });
  }

  test('club quitté : la fiche commencée reste en file, le reste part', async () => {
    const dive = await queueStarted();
    const diver = await win.outbox.enqueue('diver.update', { id: 'd-1' });
    await win.outbox.markReview(dive.id, new Error('403'));
    await win.outbox.markReview(diver.id, new Error('403'));
    assert.equal(await win.outbox.purgeClub(win.clubId), 1);
    assert.ok(await win.outbox.get(dive.id));
    assert.equal(await win.outbox.purgeClub(win.clubId, { all: true }), 0);
  });

  for (const [name, purge] of [
    ['déconnexion ou changement de compte', purgeLocalData],
    ['« Supprimer les données de cet appareil »', wipeDeviceData],
  ]) {
    test(`${name} : mise au coffre, invisible pour un autre compte, rendue au sien`, async () => {
      await win.offlineStore.put('meta', 'owner', 7);
      const it = await queueStarted();
      await win.outbox.markInflight(it.id);
      await win.outbox.enqueue('diver.update', { id: 'd-1' });

      await purge({ store: win.offlineStore });
      assert.equal(await win.outbox.size(), 0);
      assert.equal(await countVaultedDives(win.offlineStore), 1);

      assert.equal(await restoreVault(win.offlineStore, 8), 0);
      assert.equal(await win.outbox.size(), 0);

      assert.equal(await restoreVault(win.offlineStore, 7), 1);
      const [back] = await win.outbox.pending();
      assert.equal(back.id, it.id);
      assert.equal(back.status, 'pending');
      assert.deepEqual(back.payload.patch.render_state, STARTED.render_state);
      assert.equal(await countVaultedDives(win.offlineStore), 0);
    });
  }

  test('une seconde purge ne vide pas le coffre', async () => {
    await win.offlineStore.put('meta', 'owner', 7);
    await queueStarted();
    await purgeLocalData({ store: win.offlineStore });
    await win.offlineStore.put('meta', 'owner', 8);
    await purgeLocalData({ store: win.offlineStore });
    assert.equal(await countVaultedDives(win.offlineStore), 1);
  });

  test('aller-retour entre deux clubs : la version en attente est rouverte, pas celle du serveur', async () => {
    await bindLocalDataToClub(win.offlineStore, win.clubId);
    await queueStarted();
    await bindLocalDataToClub(win.offlineStore, CLUB_B);
    assert.equal(await win.offlineStore.get('dives', DIVE), null);
    await bindLocalDataToClub(win.offlineStore, win.clubId);
    const row = await win.offlineStore.get('dives', DIVE);
    assert.equal(row._pending, true);
    assert.deepEqual(row.render_state, STARTED.render_state);
  });
});

describe('listes et suppression', () => {
  test('le serveur encore à « préparée » ne masque pas la plongée en cours de l’appareil', async () => {
    const server = { id: 'srv-1', client_uuid: DIVE, status: 'prepared', site_nom: 'Hendaye' };
    const api = bootApi({ list: async () => [server] });
    await win.offlineStore.put('dives', DIVE, {
      client_uuid: DIVE,
      server_id: 'srv-1',
      synced: true,
      status: 'in_progress',
      _pending: true,
      ...STARTED,
    });
    const [row] = await api.dives.list();
    assert.equal(row.status, 'in_progress');
    assert.equal(row._pending, true);
    const local = await win.offlineStore.get('dives', DIVE);
    assert.equal(local.status, 'in_progress');
    assert.equal(local._pending, true);
  });

  test('une plongée commencée ne se supprime pas depuis l’appareil', async () => {
    const api = bootApi();
    await win.offlineStore.put('dives', DIVE, { client_uuid: DIVE, status: 'prepared', ...STARTED });
    await assert.rejects(() => api.dives.delete(DIVE), /commencée/);
    assert.equal(await win.outbox.size(), 0);
    await win.offlineStore.put('dives', OTHER, { client_uuid: OTHER, status: 'prepared' });
    await api.dives.delete(OTHER);
    assert.equal(await win.outbox.size(), 1);
  });
});

describe('reprise au démarrage', () => {
  const recover = () => recoverUnqueuedDives({ store: win.offlineStore, outbox: win.outbox });

  test('fiche enregistrée mais jamais mise en file (application tuée entre les deux) : renvoyée', async () => {
    await win.offlineStore.put('dives', DIVE, { client_uuid: DIVE, status: 'in_progress', _pending: true, ...STARTED });
    await win.offlineStore.put('dives', OTHER, {
      client_uuid: OTHER,
      server_id: 'srv-2',
      synced: true,
      content_revision: 3,
      _pending: true,
      ...STARTED,
    });
    assert.equal(await recover(), 2);
    const kinds = (await win.outbox.pending()).map((it) => [it.kind, it.payload.client_uuid]).sort();
    assert.deepEqual(kinds, [
      ['dive.create', DIVE],
      ['dive.update', OTHER],
    ]);
    assert.equal(await recover(), 0);
  });

  test('ancienne marque « en attente » sans rien à envoyer : retirée', async () => {
    await win.offlineStore.put('dives', DIVE, { client_uuid: DIVE, server_id: 's', synced: true, _pending: true });
    assert.equal(await recover(), 0);
    assert.equal((await win.offlineStore.get('dives', DIVE))._pending, false);
  });
});

describe('envoi au serveur', () => {
  const send = (item) => win.sync._defaultHandlers[item.kind](item);

  test('révision connue et appareil transmis, révision du serveur mémorisée', async () => {
    await win.offlineStore.put('dives', DIVE, { client_uuid: DIVE, server_id: 'srv-1', content_revision: 4 });
    const it = await win.outbox.enqueue('dive.update', { client_uuid: DIVE, patch: STARTED });
    const calls = mockFetch([{ data: { id: 'srv-1', revision: 5 } }]);
    await send(it);
    assert.equal(calls[0].body.base_revision, 4);
    assert.match(calls[0].body.device_id, /^[0-9a-f-]{36}$/);
    assert.equal((await win.offlineStore.get('dives', DIVE)).content_revision, 5);
  });

  test('création acquittée : la fiche n’est plus « en attente » s’il ne reste rien à envoyer', async () => {
    const api = bootApi();
    await api.dives.create({ client_uuid: DIVE, status: 'prepared', answers: {}, palanquees: [] });
    const [it] = await win.outbox.pending();
    mockFetch([{ status: 201, data: { id: 'srv-1', revision: 1 } }]);
    await send(it);
    const row = await win.offlineStore.get('dives', DIVE);
    assert.equal(row._pending, false);
    assert.equal(row.content_revision, 1);
  });

  test('plongée commencée inconnue du serveur (404) : recréée avec son contenu', async () => {
    await win.offlineStore.put('dives', DIVE, { client_uuid: DIVE, server_id: 'perdu', ...STARTED });
    const it = await win.outbox.enqueue('dive.update', {
      client_uuid: DIVE,
      patch: { ...STARTED, status: 'in_progress' },
    });
    const calls = mockFetch([
      { status: 404, error: 'Plongée introuvable' },
      { status: 201, data: { id: 'srv-9', revision: 1 } },
    ]);
    await send(it);
    assert.equal(calls[1].method, 'POST');
    assert.equal(calls[1].body.client_uuid, DIVE);
    assert.equal(calls[1].body.status, 'in_progress');
    assert.deepEqual(calls[1].body.render_state, STARTED.render_state);
    assert.equal((await win.offlineStore.get('dives', DIVE)).server_id, 'srv-9');
  });

  test('plongée seulement préparée et supprimée ailleurs : le 404 reste un refus', async () => {
    await win.offlineStore.put('dives', DIVE, { client_uuid: DIVE, server_id: 'srv-1' });
    const it = await win.outbox.enqueue('dive.update', { client_uuid: DIVE, patch: { answers: { a: 1 } } });
    mockFetch([{ status: 404, error: 'Plongée introuvable' }]);
    await assert.rejects(() => send(it), /introuvable/);
  });

  test('identifiant serveur perdu, création déjà partie : le client_uuid sert d’adresse', async () => {
    await win.offlineStore.put('dives', DIVE, { client_uuid: DIVE, ...STARTED });
    const it = await win.outbox.enqueue('dive.update', { client_uuid: DIVE, patch: STARTED });
    const calls = mockFetch([{ data: { id: 'srv-1', revision: 2 } }]);
    await send(it);
    assert.equal(calls[0].url, `/api/dives/${DIVE}`);
  });
});

describe('deux appareils sur la même fiche', () => {
  const remote = { id: 'srv-1', client_uuid: DIVE, revision: 9, status: 'in_progress', answers: { v: 'serveur' } };

  async function conflict() {
    const api = bootApi({ get: async () => remote });
    await win.offlineStore.put('dives', DIVE, {
      client_uuid: DIVE,
      server_id: 'srv-1',
      synced: true,
      content_revision: 4,
      ...STARTED,
    });
    await api.dives.update(DIVE, { ...STARTED, answers: { v: 'appareil' } });
    mockFetch([{ status: 409, error: 'Modifiée sur un autre appareil', code: 'REVISION_CONFLICT' }]);
    await win.sync._drainOutbox();
    return api;
  }
  const deps = (api) => ({ store: win.offlineStore, outbox: win.outbox, api });

  test('le conflit garde la version de l’appareil et se signale', async () => {
    await conflict();
    const items = await win.outbox.pending();
    assert.deepEqual(conflictedDiveIds(items), [DIVE]);
    const row = await win.offlineStore.get('dives', DIVE);
    assert.equal(row.answers.v, 'appareil');
    assert.equal(row._pending, true);
  });

  test('garder ma version : renvoyée par-dessus la révision du serveur', async () => {
    const api = await conflict();
    await keepLocalVersion(DIVE, deps(api));
    const calls = mockFetch([{ data: { id: 'srv-1', revision: 10 } }]);
    await win.sync._drainOutbox();
    assert.equal(calls[0].body.base_revision, 9);
    assert.equal(calls[0].body.answers.v, 'appareil');
    assert.equal(await win.outbox.size(), 0);
  });

  test('prendre l’autre version : la file est vidée et la fiche ouverte est prévenue', async () => {
    const api = await conflict();
    const replaced = [];
    win.addEventListener('dp:diveReplaced', (e) => replaced.push(e.detail.client_uuid));
    await takeServerVersion(DIVE, deps(api));
    assert.equal(await win.outbox.size(), 0);
    const row = await win.offlineStore.get('dives', DIVE);
    assert.equal(row.answers.v, 'serveur');
    assert.equal(row.content_revision, 9);
    assert.equal(row._pending, false);
    assert.deepEqual(replaced, [DIVE]);
  });

  test('serveur injoignable : le choix échoue sans rien effacer', async () => {
    const api = await conflict();
    api.dives.getRemote = async () => {
      throw new Error('hors ligne');
    };
    await assert.rejects(() => takeServerVersion(DIVE, deps(api)), /hors ligne/);
    assert.equal(await win.outbox.size(), 1);
    assert.equal((await win.offlineStore.get('dives', DIVE)).answers.v, 'appareil');
  });
});

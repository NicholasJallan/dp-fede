// DP Assistant — Mes clubs : changement de club courant (si plusieurs).
// Au changement, les données de l'ancien club sont effacées de l'appareil
// puis celles du nouveau club synchronisées ; les actions en attente restent
// rattachées au club où elles ont été saisies.

import { errorMessage } from '../../api/errors.ts';
import type { Membership } from '../../api/types.ts';
import React, { useEffect, useState } from 'react';
import { Alert, Pill } from '../../components/components.tsx';
import { ConfirmDialog } from '../../components/dialog.tsx';
import { StatusIcon } from '../../components/icons.tsx';
import { api } from '../../api/api.ts';
import { outbox } from '../../offline/outbox.ts';
import { describeApiError, roleLabel } from '../../club/permissions.ts';

export function useMemberships(online: boolean, currentClubId: string | null | undefined) {
  const [clubs, setClubs] = useState<Membership[] | null>(null);
  useEffect(() => {
    if (!online) return undefined;
    let cancelled = false;
    api.club
      .memberships()
      .then((res) => {
        if (!cancelled) setClubs(res?.clubs || []);
      })
      .catch((err: unknown) => console.warn('[club] liste des clubs :', errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [online, currentClubId]);
  return clubs;
}

interface SwitchRowProps {
  c: Membership;
  online: boolean;
  busy: boolean;
  onSwitch: () => void;
}

function SwitchRow({ c, online, busy, onSwitch }: SwitchRowProps) {
  return (
    <div className="diver-admin-row club-switch-row">
      <div className="info">
        <b>{c.nom || 'Club sans nom'}</b>
        <div className="meta-row">
          <Pill tone={c.role === 'responsable' ? 'ink' : 'default'}>{roleLabel(c.role)}</Pill>
          <span className="muted small">
            <span className="num">{c.members_count}</span> membre{(c.members_count || 0) > 1 ? 's' : ''}
          </span>
          {c.numero_ffessm && <span className="muted small num">{c.numero_ffessm}</span>}
        </div>
      </div>
      <div className="diver-admin-actions">
        {c.current ? (
          <span className="current">
            <StatusIcon tone="ok" />
            Club courant
          </span>
        ) : (
          <button type="button" className="btn" disabled={!online || busy} onClick={onSwitch}>
            Passer sur ce club
          </button>
        )}
      </div>
    </div>
  );
}

interface ClubSwitcherCardProps {
  clubs: Membership[];
  online: boolean;
  currentName: string;
  onSwitch: (club: Membership) => Promise<void>;
}

export function ClubSwitcherCard({ clubs, online, currentName, onSwitch }: ClubSwitcherCardProps) {
  const [target, setTarget] = useState<Membership | null>(null);
  const [pending, setPending] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const ask = async (c: Membership) => {
    setPending((await outbox.pending()).length);
    setTarget(c);
  };

  const confirm = async () => {
    const c = target;
    if (!c) return;
    setTarget(null);
    setBusy(true);
    setError('');
    try {
      await onSwitch(c);
    } catch (err) {
      setError(describeApiError(err, 'changer de club'));
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="club-switch">
      <div className="card-head">
        <h2 id="club-switch">Mes clubs</h2>
        <span className="hint num">{clubs.length}</span>
      </div>
      {error && (
        <div className="card-body dense">
          <Alert tone="err">{error}</Alert>
        </div>
      )}
      <div className="card-body flush">
        {clubs.map((c) => (
          <SwitchRow key={c.club_id} c={c} online={online} busy={busy} onSwitch={() => ask(c)} />
        ))}
      </div>
      {target && (
        <ConfirmDialog
          title={`Passer sur ${target.nom || 'ce club'} ?`}
          confirmLabel="Changer de club"
          onCancel={() => setTarget(null)}
          onConfirm={confirm}
        >
          <p>
            L'annuaire, les sites et les plongées de <b>{currentName}</b> seront retirés de cet appareil, puis ceux de{' '}
            <b>{target.nom || 'ce club'}</b> chargés.
          </p>
          {pending > 0 && (
            <p>
              {pending} action{pending > 1 ? 's' : ''} en attente d'envoi rester{pending > 1 ? 'ont' : 'a'} rattachée
              {pending > 1 ? 's' : ''} à {currentName}.
            </p>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}

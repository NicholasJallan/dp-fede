// DP Assistant — Membres du club et rôles. Le responsable change les rôles
// et retire des membres ; les autres rôles consultent.

import { asApiError, errorMessage } from '../../api/errors.ts';
import type { Dispatch, SetStateAction } from 'react';
import type { Member, Role } from '../../api/types.ts';
import React, { useState } from 'react';
import { Alert, Pill } from '../../components/components.tsx';
import { ConfirmDialog } from '../../components/dialog.tsx';
import { Icon } from '../../components/icons.tsx';
import { formatDate } from '../../components/format.ts';
import { DiveListSkeleton } from '../home-parts.tsx';
import { api } from '../../api/api.ts';
import { ROLES, ROLE_HINTS, describeApiError, roleLabel } from '../../club/permissions.ts';

export function memberName(m: Member) {
  const name = [m.prenom, m.nom].filter(Boolean).join(' ');
  return name || m.email || `Membre ${m.user_id}`;
}

interface RoleSelectProps {
  member: Member;
  disabled: boolean;
  onChange: (role: Role) => void;
}

function RoleSelect({ member, disabled, onChange }: RoleSelectProps) {
  return (
    <div className="member-role">
      <label className="sr-only" htmlFor={`role-${member.user_id}`}>
        Rôle de {memberName(member)}
      </label>
      <select
        id={`role-${member.user_id}`}
        className="input"
        value={member.role}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as Role)}
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {roleLabel(r)}
          </option>
        ))}
      </select>
    </div>
  );
}

interface MemberRowProps {
  m: Member;
  canManage: boolean;
  online: boolean;
  busy: boolean;
  onRole: (role: Role) => void;
  onRemove: () => void;
}

function MemberRow({ m, canManage, online, busy, onRole, onRemove }: MemberRowProps) {
  return (
    <div className="diver-admin-row">
      <div className="info">
        <b>
          {memberName(m)}
          {m.is_me && <Pill tone="ink">Moi</Pill>}
        </b>
        <div className="meta-row">
          {!canManage && <Pill tone={m.role === 'responsable' ? 'ink' : 'default'}>{roleLabel(m.role)}</Pill>}
          {m.email && <span className="muted small wrap-anywhere">{m.email}</span>}
        </div>
        <span className="muted small">
          Membre depuis le {formatDate(m.joined_at)}
          {canManage && m.last_seen_at ? `, dernière activité le ${formatDate(m.last_seen_at)}` : ''}
        </span>
      </div>
      {canManage && (
        <div className="diver-admin-actions">
          <RoleSelect member={m} disabled={busy || !online} onChange={onRole} />
          {!m.is_me && (
            <button
              type="button"
              className="btn danger icon"
              disabled={busy || !online}
              aria-label={`Retirer ${memberName(m)} du club`}
              title="Retirer du club"
              onClick={onRemove}
            >
              <Icon.Trash />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface ClubMembersCardProps {
  members: Member[];
  loading: boolean;
  canManage: boolean;
  online: boolean;
  setMembers: Dispatch<SetStateAction<Member[]>>;
  onChanged: () => unknown;
}

export function ClubMembersCard({ members, loading, canManage, online, setMembers, onChanged }: ClubMembersCardProps) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [toRemove, setToRemove] = useState<Member | null>(null);

  const changeRole = async (m: Member, role: Role) => {
    setBusyId(m.user_id);
    setError('');
    try {
      await api.club.setRole(m.user_id, role);
      setMembers((prev) => prev.map((x) => (x.user_id === m.user_id ? { ...x, role } : x)));
      if (m.is_me) await onChanged();
    } catch (err) {
      setError(
        asApiError(err).status === 409
          ? `${errorMessage(err)}. Nommez d'abord un autre responsable.`
          : describeApiError(err, 'changer les rôles'),
      );
    } finally {
      setBusyId(null);
    }
  };

  const remove = async () => {
    const m = toRemove;
    if (!m) return;
    setToRemove(null);
    setBusyId(m.user_id);
    setError('');
    try {
      await api.club.removeMember(m.user_id);
      setMembers((prev) => prev.filter((x) => x.user_id !== m.user_id));
    } catch (err) {
      setError(describeApiError(err, 'retirer un membre'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="card" aria-labelledby="club-members">
      <div className="card-head">
        <h2 id="club-members">Membres</h2>
        {!loading && <span className="hint num">{members.length}</span>}
      </div>
      {canManage && (
        <div className="card-body dense">
          <ul className="small muted mt-3 mb-3">
            {ROLES.map((r) => (
              <li key={r}>
                <b>{roleLabel(r)}</b> : {ROLE_HINTS[r]}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <div className="card-body dense">
          <Alert tone="err">{error}</Alert>
        </div>
      )}
      <div className="card-body flush">
        {loading && <DiveListSkeleton rows={2} />}
        {members.map((m) => (
          <MemberRow
            key={m.user_id}
            m={m}
            canManage={canManage}
            online={online}
            busy={busyId === m.user_id}
            onRole={(role) => changeRole(m, role)}
            onRemove={() => setToRemove(m)}
          />
        ))}
      </div>
      {toRemove && (
        <ConfirmDialog
          title={`Retirer ${memberName(toRemove)} du club ?`}
          danger
          confirmLabel="Retirer du club"
          onCancel={() => setToRemove(null)}
          onConfirm={remove}
        >
          <p>Il n'aura plus accès aux plongées, à l'annuaire ni aux sites du club. Ce qu'il a saisi reste au club.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

// DP Assistant — Mon compte : identité, club courant, données personnelles.
// Les informations du club (ex-champs « Structure » de ce compte) se gèrent
// dans l'écran Club (responsable).

import { errorMessage } from '../api/errors.ts';
import type { User } from '../api/types.ts';
import React, { useState } from 'react';
import type { AuthContextValue } from '../auth/auth-context.tsx';
import { useAuth } from '../auth/auth-context.tsx';
import { useClub } from '../club/club-context.tsx';
import { Alert, Field, Pill } from '../components/components.tsx';
import { Icon } from '../components/icons.tsx';
import { REGLEMENTATION } from '../domain/index.ts';
import { api } from '../api/api.ts';
import { roleLabel } from '../club/permissions.ts';
import { AccountPrivacy } from './account/account-privacy.tsx';

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
}

function TextField({ label, value, onChange, autoComplete }: TextFieldProps) {
  return (
    <Field label={label}>
      <input
        className="input"
        type="text"
        autoComplete={autoComplete}
        maxLength={100}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

interface IdentityCardProps {
  user: User | null | undefined;
  setUser: AuthContextValue['setUser'];
}

function IdentityCard({ user, setUser }: IdentityCardProps) {
  const [form, setForm] = useState({ prenom: user?.prenom || '', nom: user?.nom || '' });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const set = (k: 'prenom' | 'nom') => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const onSave = async () => {
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      setUser(await api.auth.update({ prenom: form.prenom, nom: form.nom }));
      setSaved(true);
      setTimeout(() => setSaved(false), 4000);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card" aria-labelledby="acc-id">
      <div className="card-head">
        <h2 id="acc-id">Identité</h2>
      </div>
      <div className="card-body dense">
        <div className="grid-2">
          <TextField label="Prénom" value={form.prenom} onChange={set('prenom')} autoComplete="given-name" />
          <TextField label="Nom" value={form.nom} onChange={set('nom')} autoComplete="family-name" />
        </div>
        {error && (
          <Alert tone="err" title="Enregistrement impossible">
            {error}
          </Alert>
        )}
        {saved && (
          <div role="status">
            <Alert tone="ok">Identité enregistrée.</Alert>
          </div>
        )}
        <div className="row mt-3 mb-3">
          <button type="button" className="btn primary" onClick={onSave} disabled={saving}>
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </div>
    </section>
  );
}

interface ClubCardProps {
  user: User | null | undefined;
  onNavigate: (screen: string) => void;
}

function ClubCard({ user, onNavigate }: ClubCardProps) {
  const club = useClub();
  return (
    <section className="card" aria-labelledby="acc-club">
      <div className="card-head">
        <h2 id="acc-club">Club</h2>
      </div>
      <div className="card-body">
        <div className="row-between">
          <div>
            <b>{club.club?.nom || user?.club_nom || 'Club sans nom'}</b>
            <p className="small muted">
              Votre rôle : <Pill>{roleLabel(club.role)}</Pill>. Informations du club, membres et invitations : écran
              Club.
            </p>
          </div>
          <button type="button" className="btn" onClick={() => onNavigate('club')}>
            <Icon.Flag />
            Ouvrir l'écran Club
          </button>
        </div>
      </div>
    </section>
  );
}

interface ScreenAccountProps {
  onNavigate: (screen: string) => void;
}

function ScreenAccount({ onNavigate }: ScreenAccountProps) {
  const { user, setUser } = useAuth();
  return (
    <div>
      <div className="page-head">
        <h1>Mon compte</h1>
        <p>Connecté avec Google : {user?.email}</p>
      </div>
      <IdentityCard user={user} setUser={setUser} />
      <ClubCard user={user} onNavigate={onNavigate} />
      <AccountPrivacy onNavigate={onNavigate} />
      {REGLEMENTATION && (
        <p className="disclaimer">
          {REGLEMENTATION.label}. {REGLEMENTATION.textes}
        </p>
      )}
    </div>
  );
}

export { ScreenAccount };

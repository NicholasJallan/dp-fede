// Archivage par l'outbox et plongée déjà archivée.

import type { ScreenArchiveProps } from './archive-payload.ts';
import { errorMessage } from '../../api/errors.ts';
import { useState, useEffect, useCallback } from 'react';
import { offlineStore } from '../../offline/offline-store.ts';
import { api } from '../../api/api.ts';
import { archivePayload } from './archive-payload.ts';

// Archivage (outbox) : jamais bloqué par Google, fonctionne hors ligne.
export function useArchiveFlow(props: ScreenArchiveProps) {
  const { answers, diveId, onArchiveDone } = props;
  const [status, setStatus] = useState<'idle' | 'saving' | 'queued' | 'error'>('idle');
  const [error, setError] = useState('');
  const archive = useCallback(async () => {
    setStatus('saving');
    setError('');
    try {
      if (diveId) await api.dives.update(diveId, archivePayload(props));
      else
        await api.dives.create({
          ...archivePayload(props),
          drive_link: '',
          date_plongee: (answers.date || '').slice(0, 10),
        });
      setStatus('queued');
      onArchiveDone?.();
    } catch (err) {
      setError(errorMessage(err));
      setStatus('error');
    }
  }, [props, diveId, answers.date, onArchiveDone]);
  return { status, error, archive };
}

// Plongée déjà archivée avant l'arrivée sur l'écran (ouverte depuis l'historique) ?
export function useAlreadyArchived(diveId: string | null) {
  const [state, setState] = useState({ checked: false, archived: false });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let archived = false;
      if (diveId) {
        try {
          // Statut seul : relire le contenu ici ferait passer celui d'un autre
          // appareil pour déjà connu (révision, dive-handlers.ts).
          const local = await offlineStore.get('dives', diveId);
          archived = (local?._pending ? local : await api.dives.getRemote(diveId))?.status === 'archived';
        } catch (err) {
          console.warn("[DP] état d'archivage indisponible :", errorMessage(err));
        }
      }
      if (!cancelled) setState({ checked: true, archived });
    })();
    return () => {
      cancelled = true;
    };
  }, [diveId]);
  return state;
}

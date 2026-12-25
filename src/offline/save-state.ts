// DP Assistant — Résultat du dernier enregistrement local d'une plongée,
// affiché par SaveFailureBanner. Un échec ne doit jamais rester muet.

import { errorMessage } from '../api/errors.ts';

export function reportSave(ok: boolean, err: unknown = null) {
  if (!ok) console.error('[DP] enregistrement de la plongée :', errorMessage(err));
  window.dispatchEvent(new CustomEvent('dp:saveState', { detail: { ok } }));
}

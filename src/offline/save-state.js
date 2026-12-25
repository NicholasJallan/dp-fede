// DP Assistant — Résultat du dernier enregistrement local d'une plongée,
// affiché par SaveFailureBanner. Un échec ne doit jamais rester muet.

export function reportSave(ok, err = null) {
  if (!ok) console.error('[DP] enregistrement de la plongée :', err?.message || err);
  window.dispatchEvent(new CustomEvent('dp:saveState', { detail: { ok } }));
}

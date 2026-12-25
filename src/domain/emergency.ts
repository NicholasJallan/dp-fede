// DP Assistant — Numéros d'urgence selon le pays et le milieu.

export function getEmergencyInfo(paysCode: string | null | undefined, milieu: string | null | undefined) {
  const isMer = /^en mer$/i.test((milieu || '').trim());
  if (paysCode === 'CH') {
    return {
      secondaryNums: '1414 (REGA · évacuation aérienne) · 117 (Police) · 112 (Europe)',
      vhf: null,
    };
  }
  if (paysCode === 'PF') {
    return {
      secondaryNums: '+689 40 54 16 16 (JRCC Tahiti, secours en mer)',
      vhf: isMer ? 'Canal 16 (JRCC Tahiti)' : null,
    };
  }
  if (paysCode === 'FR') {
    const parts = ['15 (SAMU)', '112 (Europe)'];
    if (isMer) parts.push('196 (CROSS)');
    return {
      secondaryNums: parts.join(' · '),
      vhf: isMer ? 'Canal 16 (CROSS)' : null,
    };
  }
  const parts = ['112 (Europe)'];
  if (isMer) parts.push('196 (CROSS)');
  parts.push('15 (SAMU FR)', '18 (Pompiers FR)', '144 (CH)', '1414 (REGA CH)');
  return {
    secondaryNums: parts.join(' · '),
    vhf: isMer ? 'Canal 16' : null,
  };
}

// Numéro principal (bouton URGENCE, fiche) selon le pays du site. Pays
// inconnu : numéro réglé par le club, sinon 112 (valable dans toute l'Europe).
// Polynésie : SAMU 15 ; en mer, JRCC Tahiti (numéros secondaires).
export const URGENCE_PAR_PAYS: Readonly<Record<string, string>> = Object.freeze({ CH: '144', FR: '18', PF: '15' });
export const URGENCE_INCONNUE = '112';

const trimmed = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function defaultUrgenceNumber(
  paysCode: string | null | undefined,
  clubDefault: string | null | undefined,
): string {
  return URGENCE_PAR_PAYS[paysCode || ''] || trimmed(clubDefault) || URGENCE_INCONNUE;
}

/**
 * Numéro d'urgence d'une plongée : la saisie du DP (`manual`) est conservée,
 * sinon le numéro suit le pays du site, même après un changement de site.
 */
export function resolveUrgenceNumber({
  paysCode,
  clubDefault,
  current,
  manual,
}: {
  paysCode?: string | null;
  clubDefault?: string | null;
  current?: string | null;
  manual?: boolean;
}): string {
  if (manual === true && trimmed(current)) return trimmed(current);
  return defaultUrgenceNumber(paysCode, clubDefault);
}

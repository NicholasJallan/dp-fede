// Qualification du directeur de plongée pour le lieu et le cadre.

import type { DiveRules } from '../../domain/rules-for.ts';
import type { Answers, Diver, Tone } from '../../domain/types.ts';
import { CDS, isBassinDerogation } from '../../domain/index.ts';

// Polynésie : le DP justifie une fonction DP-40 à DP-120 (annexe I), ou est un
// enseignant en espace aquatique restreint (art. 7) ; contrôle fin par palanquée.
interface DpState {
  tone: Tone;
  text: string;
}

export function dpCheckPf(answers: Answers, dpDiver: Diver | null | undefined, rules: DiveRules): DpState {
  if (!answers.dp_id && !answers.dp_qual)
    return { tone: 'warn', text: 'Aucun directeur de plongée sélectionné (étape 1, section A).' };
  if (dpDiver && !rules.isDpCandidate(dpDiver))
    return {
      tone: 'err',
      text: "Ce plongeur n'a aucune fonction de directeur de plongée (DP-40 à DP-120, arrêté n° 199 CM, annexe I).",
    };
  return { tone: 'ok', text: 'Directeur de plongée désigné (Polynésie française, arrêté n° 199 CM).' };
}

// Validation du DP pour le lieu (III-15 a, A322-98) et le cadre (SCA : L212-1).
export function dpCheck(dpQual: string, answers: Answers, dpDiver: Diver | null | undefined): DpState {
  if (!dpQual) return { tone: 'warn', text: 'Aucun directeur de plongée sélectionné (étape 1, section A).' };
  const q = CDS.DP_QUALIF[dpQual];
  if (!q) return { tone: 'err', text: `${dpQual} ne peut pas être directeur de plongée.` };
  if (dpDiver?.dp_diplome_pro_requis)
    return {
      tone: 'err',
      text: `Structure commerciale (SCA) : le DP doit être titulaire d'un diplôme d'État (DP actuel ${dpQual}, sans diplôme pro ; L212-1).`,
    };
  const bassin = isBassinDerogation(answers, 0);
  if (bassin && !q.bassin)
    return { tone: 'err', text: 'Piscine ou fosse de 6 m au plus : DP enseignant E1 minimum (A322-98).' };
  if (!bassin && !q.naturel)
    return {
      tone: 'err',
      text: `DP ${dpQual} : piscine ou fosse de 6 m au plus uniquement. En milieu naturel, DP P5/DPE, E3 ou E4 (III-15 a).`,
    };
  return { tone: 'ok', text: `DP ${dpQual} valide pour ce lieu.` };
}

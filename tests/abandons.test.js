// @ts-check
// Plongeurs qui n'ont pas plongé (render_state.abandons).
// Cas partagés avec backend/tests-php/AbandonsTest.php.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MOTIF_MAX,
  applyAbandons,
  formatAbandon,
  isPalAbandoned,
  palAbandonHeure,
  withoutAbandons,
} from '../src/domain/abandons.ts';
import { areAllPalanqueesFinished, computeBlockingPalSummary, exitProgress } from '../src/app/derive.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/abandons.json', import.meta.url), 'utf8'));

describe('cas partagés avec le serveur', () => {
  for (const c of fixture.cases) {
    test(c.desc, () => {
      const actifs = withoutAbandons(c.palanquees, c.abandons).map((p) => p.membres.map((m) => m.diverId || m.id));
      assert.deepEqual(actifs, c.actifs);
      const none = c.palanquees.filter((p) => isPalAbandoned(p, c.abandons)).map((p) => p.id);
      assert.deepEqual(none, c.non_plongees);
    });
  }
  test('mention de la fiche', () => {
    for (const c of fixture.libelles) assert.equal(formatAbandon(c.abandon), c.texte);
  });
});

const P1 = { id: 'p1', membres: [{ diverId: 'a' }, { diverId: 'b' }] };
const P2 = { id: 'p2', membres: [{ diverId: 'c' }, { diverId: 'd' }] };
const at = (heure, motif = '') => ({ heure, motif });

describe('saisie du DP', () => {
  const before = Object.freeze({ 'p1-a': at('10:02', 'Froid'), 'p2-c': at('10:05') });

  test('ajout : heure et motif donnés ; les renoncements déjà notés sont gardés', () => {
    const next = applyAbandons(before, P1, new Set(['p1-a', 'p1-b']), at('10:09', '  Matériel '));
    assert.deepEqual(next, { 'p2-c': at('10:05'), 'p1-a': at('10:02', 'Froid'), 'p1-b': at('10:09', 'Matériel') });
  });

  test('plongeur décoché : renoncement annulé, autres palanquées intactes', () => {
    assert.deepEqual(applyAbandons(before, P1, new Set(), at('10:09')), { 'p2-c': at('10:05') });
  });

  test('motif borné', () => {
    const next = applyAbandons({}, P1, new Set(['p1-a']), at('10:09', 'x'.repeat(500)));
    assert.equal(next['p1-a'].motif?.length, MOTIF_MAX);
  });

  test('heure de la palanquée : le dernier renoncement', () => {
    const next = { 'p1-a': at('10:12'), 'p1-b': at('10:07') };
    assert.equal(palAbandonHeure(P1, next), '10:12');
    assert.equal(palAbandonHeure(P1, { 'p1-a': at('10:12') }), undefined);
  });
});

describe('avancement et archivage', () => {
  const pals = /** @type {any} */ ([P1, P2]);
  const p2None = { 'p2-c': at('10:05'), 'p2-d': at('10:05') };

  test("une palanquée qui renonce ne bloque plus l'archivage", () => {
    assert.equal(areAllPalanqueesFinished(pals, { p1: '10:00' }, { p1: '10:40' }), false);
    assert.equal(areAllPalanqueesFinished(pals, { p1: '10:00' }, { p1: '10:40' }, p2None), true);
  });

  test('un seul plongeur revenu : sa palanquée est toujours attendue', () => {
    const one = { 'p2-c': at('10:05') };
    assert.equal(areAllPalanqueesFinished(pals, { p1: '10:00', p2: '10:01' }, { p1: '10:40' }, one), false);
  });

  test('palanquée partie puis revenue entière : plus comptée à l’eau', () => {
    const progress = exitProgress(pals, { p1: '10:00', p2: '10:01' }, {}, p2None);
    assert.deepEqual(progress, { total: 1, out: 0, water: 1, none: 1 });
  });

  test("rien n'est archivable tant que personne n'est parti", () => {
    const all = { ...p2None, 'p1-a': at('10:00'), 'p1-b': at('10:00') };
    assert.equal(areAllPalanqueesFinished(pals, {}, {}, all), false);
    assert.equal(areAllPalanqueesFinished(pals, { p1: '10:00' }, {}, all), true);
  });

  test('sans son guide, le reste de la palanquée est signalé non conforme', () => {
    const diver = (id, extra) => ({
      id,
      nom: id,
      prenom: '',
      medical: '2026-09-01',
      date_naissance: '1990-01-01',
      ...extra,
    });
    const divers = /** @type {any} */ ([
      diver('g', { niveau_encadrant: 'N4' }),
      diver('x', { niveau_plongeur: 'N2' }),
      diver('y', { niveau_plongeur: 'N2' }),
    ]);
    const pal = {
      id: 'p',
      mode: 'exploration',
      profMax: 35,
      duree: 40,
      melanges: ['Air'],
      membres: [
        { diverId: 'g', aptitude: 'GP' },
        { diverId: 'x', aptitude: 'PE40' },
        { diverId: 'y', aptitude: 'PE40' },
      ],
    };
    const errorsOf = (abandons) =>
      computeBlockingPalSummary(
        /** @type {any} */ (withoutAbandons(/** @type {any} */ ([pal]), abandons)),
        divers,
        /** @type {any} */ ({ date: '2026-12-25T10:00', milieu: 'Lac' }),
      ).length;
    assert.equal(errorsOf({}), 0);
    assert.equal(errorsOf({ 'p-g': at('10:03') }), 1);
  });
});

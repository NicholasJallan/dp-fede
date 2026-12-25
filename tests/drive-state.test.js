import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diveCycle, driveProblem, isDeposited } from '../src/club/drive-state.ts';

const states = (dive, hasDrive) => diveCycle(dive, hasDrive).map((s) => s.state);

test('cycle avec Drive du club : chaque statut fait avancer la fiche', () => {
  assert.deepEqual(states({ status: 'prepared' }, true), ['current', 'todo', 'todo', 'todo']);
  assert.deepEqual(states({ status: 'in_progress' }, true), ['done', 'current', 'todo', 'todo']);
  assert.deepEqual(states({ status: 'archived', drive_status: 'pending' }, true), ['done', 'done', 'done', 'current']);
  assert.deepEqual(states({ status: 'archived', drive_status: 'ok' }, true), ['done', 'done', 'done', 'done']);
});

test("sans Drive relié, l'archivage est la dernière étape", () => {
  assert.deepEqual(states({ status: 'archived' }, false), ['done', 'done', 'done']);
  assert.equal(diveCycle({ status: 'archived', drive_link: 'https://x' }, false).length, 4);
});

test('un dépôt en cours ne passe jamais pour fait, même avec un ancien lien', () => {
  assert.equal(isDeposited({ drive_link: 'https://x', drive_status: 'pending' }), false);
  assert.equal(isDeposited({ drive_link: 'https://x' }), true);
  assert.equal(isDeposited({ drive_link: '' }), false);
});

test('Drive à surveiller : accès retiré, ou dépôts en échec répété', () => {
  assert.equal(driveProblem(null), null);
  assert.equal(driveProblem({ linked: false, status: null }), null);
  assert.equal(driveProblem({ linked: true, status: 'error', late: 3 }), 'access');
  assert.equal(driveProblem({ linked: true, status: 'linked', late: 1 }), 'late');
  assert.equal(driveProblem({ linked: true, status: 'linked', pending: 2 }), null);
});

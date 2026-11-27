import { test } from 'node:test';
import assert from 'node:assert/strict';
const status = await import('../src/features/library/status.ts');

const game = (over = {}) => ({ status_avancado: '', progresso: 0, ainda_jogando: false, ...over });

test('an empty status follows the progress, and an explicit status always wins', () => {
  assert.equal(status.shelfOf(game()), 'quero');
  assert.equal(status.shelfOf(game({ progresso: 40 })), 'jogando');
  assert.equal(status.shelfOf(game({ ainda_jogando: true })), 'jogando');
  assert.equal(status.shelfOf(game({ progresso: 100 })), 'zerado');
  assert.equal(status.shelfOf(game({ status_avancado: 'Abandonado', progresso: 100 })), 'abandonado');
  assert.equal(status.shelfOf(game({ status_avancado: 'Desejo' })), 'desejo');
  assert.equal(status.shelfOf(game({ status_avancado: 'Na fila', progresso: 20 })), 'quero');
});

test('moving to a shelf stores a status the service understands and only finishing touches the progress', () => {
  for (const shelf of status.SHELVES) assert.equal(status.shelfOf(game(status.shelfPatch(shelf.key))), shelf.key);
  assert.equal(status.shelfPatch('zerado').progresso, 100);
  assert.ok(!('progresso' in status.shelfPatch('pausado')));
  assert.ok(!('ainda_jogando' in status.shelfPatch('jogando')));
  assert.equal(status.shelfPatch('pausado').ainda_jogando, false);
});

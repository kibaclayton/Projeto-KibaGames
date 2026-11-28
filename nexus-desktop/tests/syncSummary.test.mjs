import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeSync } from '../src/services/syncSummary.ts';

const PRIVATE = 'A Steam não liberou as conquistas desta conta.';
const refused = id => ({ id, nome: `Jogo ${id}`, motivo: PRIVATE, codigo: 'privado' });
const updated = (id, mudou) => ({ id, nome: `Jogo ${id}`, antes: { obtidos: 0, total: 0 }, obtidos: 1, total: 2, mudou });
const result = (atualizados, ignorados) => ({ atualizados, ignorados, total: atualizados.length + ignorados.length, consultado_em: '2026-11-28T00:00:00+00:00' });

test('a reason that stops the whole account is told once, with how many games it left out', () => {
  const summary = summarizeSync(result([], Array.from({ length: 35 }, (_, i) => refused(i + 1))), 'vazio');
  assert.equal(summary.headline, 'Nenhum dos 35 jogos foi atualizado.');
  assert.deepEqual(summary.blocked, [{ message: PRIVATE, count: 35, privacyLink: true }]);
  assert.deepEqual(summary.others, []);
});

test('reasons of a single game stay in the list and updates are counted', () => {
  const noAchievements = { id: 9, nome: 'Sem conquistas', motivo: 'Este jogo não tem conquistas na Steam.', codigo: 'sem_conquistas' };
  const summary = summarizeSync(result([updated(1, true), updated(2, false)], [noAchievements]), 'vazio');
  assert.equal(summary.headline, '2 de 3 jogos atualizados; 1 mudou.');
  assert.deepEqual(summary.blocked, []);
  assert.deepEqual(summary.others, [noAchievements]);
  assert.deepEqual(summary.changed.map(game => game.id), [1]);
});

test('other account-wide reasons are grouped without the Steam privacy link', () => {
  const offline = { id: 1, nome: 'A', motivo: 'A fonte não respondeu.', codigo: 'indisponivel' };
  const unlinked = { id: 2, nome: 'B', motivo: 'RetroAchievements não está vinculada neste computador.', codigo: 'nao_vinculada' };
  const summary = summarizeSync(result([], [offline, unlinked]), 'vazio');
  assert.deepEqual(summary.blocked.map(item => [item.count, item.privacyLink]), [[1, false], [1, false]]);
});

test('without linked games the screen keeps its own explanation', () => {
  assert.equal(summarizeSync(result([], []), 'Nenhum jogo ligado.').headline, 'Nenhum jogo ligado.');
});

test('games left without a new level classification are mentioned', async () => {
  const { summarizeSync } = await import('../src/services/syncSummary.ts');
  const base = { atualizados: [], ignorados: [], consultado_em: '', total: 0 };
  assert.equal(summarizeSync(base, 'vazio').levelsNote, '');
  assert.match(summarizeSync({ ...base, sem_classificacao: 1 }, 'vazio').levelsNote, /^1 jogo ficou sem classificação nova/);
  assert.match(summarizeSync({ ...base, sem_classificacao: 3 }, 'vazio').levelsNote, /^3 jogos ficaram sem classificação nova/);
});

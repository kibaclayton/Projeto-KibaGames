import assert from 'node:assert/strict';
import test from 'node:test';
import { timeoutFor, timeoutMessage } from '../src/services/requestTimeout.ts';

// A sincronização pergunta à Steam um jogo de cada vez: com 185 jogos passa muito de 30 s.
test('work that walks the whole library waits for minutes instead of 30 seconds', () => {
  for (const path of ['/trofeus/sincronizar', '/trofeus/steam/importar', '/trofeus/retroachievements/importar', '/capas/completar']) {
    assert.ok(timeoutFor(path) >= 5 * 60_000, path);
  }
});

test('every other request still gives up after 30 seconds', () => {
  for (const path of ['/saude', '/sessao', '/jogos?limite=12', '/trofeus/fontes', '/trofeus/resumo', '/trofeus/steam/jogos?modo=todos', '/capas/completar-outra']) {
    assert.equal(timeoutFor(path), 30_000, path);
  }
});

test('giving up on long work does not claim that the Nexus is closed', () => {
  assert.match(timeoutMessage('/trofeus/sincronizar'), /pode terminar/);
  assert.doesNotMatch(timeoutMessage('/trofeus/sincronizar'), /Verifique se o Nexus está aberto/);
  assert.match(timeoutMessage('/saude'), /Verifique se o Nexus está aberto/);
});

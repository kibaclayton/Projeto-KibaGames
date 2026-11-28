import assert from 'node:assert/strict';
import test from 'node:test';
import { steamReturn } from '../src/services/steamReturn.ts';

test('only the return from Steam produces a notice', () => {
  assert.equal(steamReturn(''), null);
  assert.equal(steamReturn('?outra=1'), null);
  assert.equal(steamReturn('?steam=inventado'), null);
  assert.equal(steamReturn('?steam=toString'), null);
});

test('a linked account is good news and tells the next step', () => {
  const notice = steamReturn('?steam=ligada');
  assert.equal(notice.ok, true);
  assert.match(notice.message, /Steam ligada/);
});

test('every other result explains what happened and links nothing', () => {
  for (const [code, text] of [['cancelado', /cancelada/], ['expirado', /de novo/], ['falhou', /não confirmou/], ['indisponivel', /agora/]]) {
    const notice = steamReturn(`?steam=${code}`);
    assert.equal(notice.ok, false, code);
    assert.match(notice.message, text, code);
  }
});

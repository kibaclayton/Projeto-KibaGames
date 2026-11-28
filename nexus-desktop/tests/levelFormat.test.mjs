import test from 'node:test';
import assert from 'node:assert/strict';
import { levelPercent, parseTotals, playHours, tierClass } from '../src/features/library/levelFormat.ts';

const fields = (over = {}) => ({ platina: '1', ouro: '2', prata: '3', bronze: '4', ...over });

test('the progress bar goes from 0 to 100 and is full at the highest level', () => {
  assert.equal(levelPercent({ no_nivel: 0, proximo: 60 }), 0);
  assert.equal(levelPercent({ no_nivel: 59, proximo: 60 }), 98);
  assert.equal(levelPercent({ no_nivel: 0, proximo: 0 }), 100);
});

test('hours are read from minutes', () => {
  assert.equal(playHours(0), '0 h');
  assert.equal(playHours(45), '45 min');
  assert.equal(playHours(780), '13 h');
  assert.equal(playHours(917000), '15.283 h');
});

test('the tier decides the colour', () => {
  assert.equal(tierClass('Ouro 1'), 'tier-ouro');
  assert.equal(tierClass('Platina'), 'tier-platina');
});

test('typed totals become integers, with or without the thousands dot', () => {
  assert.deepEqual(parseTotals(fields()), { platina: 1, ouro: 2, prata: 3, bronze: 4 });
  assert.deepEqual(parseTotals(fields({ ouro: ' 1.404 ', bronze: '1000000' })), { platina: 1, ouro: 1404, prata: 3, bronze: 1000000 });
});

test('empty, negative, fractional and huge totals are explained instead of sent', () => {
  assert.match(parseTotals(fields({ prata: '' })), /Preencha.*Prata/);
  for (const bad of ['-1', '1,5', '1.5', 'dez', '1e3']) assert.match(parseTotals(fields({ ouro: bad })), /Ouro.*número inteiro/, bad);
  assert.match(parseTotals(fields({ bronze: '1000001' })), /Bronze.*1\.000\.000/);
});

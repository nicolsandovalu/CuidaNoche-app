import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haceCuanto, diaHora } from '../formato.js';

test('haceCuanto', () => {
  assert.equal(haceCuanto(5000), '5 s');
  assert.equal(haceCuanto(-5), '0 s');
  assert.equal(haceCuanto(180000), '3 min');
  assert.equal(haceCuanto(2 * 3600000), '2 h');
  assert.equal(haceCuanto(3 * 86400000), '3 d');
});

test('diaHora usa hora local con ceros', () => {
  assert.equal(diaHora(new Date(2026, 11, 9, 7, 5).getTime()), 'mié 09/12 07:05');
});

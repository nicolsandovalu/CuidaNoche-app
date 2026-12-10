import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ordenModo, ordenHora, ordenHoraTexto, ordenEspera, ordenHorario, traducirError,
} from '../ordenes.js';

test('ordenModo', () => {
  assert.equal(ordenModo('AUTO'), 'MODO=AUTO');
  assert.equal(ordenModo('auto'), null);
});

test('ordenHora usa la hora local con 2 dígitos', () => {
  assert.equal(ordenHora(new Date(2026, 11, 10, 8, 5, 9)), 'HORA=08:05:09');
});

test('ordenHoraTexto acepta HH:MM y HH:MM:SS', () => {
  assert.equal(ordenHoraTexto('22:59'), 'HORA=22:59:00');
  assert.equal(ordenHoraTexto('22:59:50'), 'HORA=22:59:50');
  assert.equal(ordenHoraTexto('24:00'), null);
  assert.equal(ordenHoraTexto(''), null);
});

test('ordenEspera valida 1..30 enteros', () => {
  assert.deepEqual(ordenEspera(5), { ok: true, orden: 'ESPERA=5' });
  for (const n of [0, 31, 1.5, NaN]) assert.equal(ordenEspera(n).ok, false);
});

test('ordenHorario', () => {
  assert.deepEqual(ordenHorario({ activo: true, inicio: '23:00', fin: '06:00' }), { ok: true, orden: 'HORARIO=ON;23:00;06:00' });
  assert.deepEqual(ordenHorario({ activo: false, inicio: '', fin: '' }), { ok: true, orden: 'HORARIO=OFF' });
  assert.equal(ordenHorario({ activo: true, inicio: '23:00', fin: '23:00' }).ok, false);
  assert.equal(ordenHorario({ activo: true, inicio: '', fin: '06:00' }).ok, false);
});

test('traducirError', () => {
  assert.equal(traducirError('RANGO'), 'valor fuera de rango');
  assert.equal(traducirError('FORMATO'), 'formato inválido');
  assert.equal(traducirError('CLAVE'), 'orden no reconocida');
  assert.match(traducirError('XYZ'), /XYZ/);
});

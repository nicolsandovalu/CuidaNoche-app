import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as h from '../historial.js';

function memoria(inicial = {}) {
  const d = { ...inicial };
  return { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = String(v); }, removeItem: (k) => { delete d[k]; }, d };
}

test('agregar añade entradas sin mutar la lista original', () => {
  const a = [];
  const b = h.agregar(a, 'OSCURO', 1000);
  const c = h.agregar(b, 'LUZ', 2000);
  assert.deepEqual(a, []);
  assert.deepEqual(c, [{ tipo: 'OSCURO', ts: 1000 }, { tipo: 'LUZ', ts: 2000 }]);
});

test('agregar ignora tipos o marcas de tiempo inválidos', () => {
  assert.deepEqual(h.agregar([], 'OTRO', 1), []);
  assert.deepEqual(h.agregar([], 'LUZ', NaN), []);
});

test('el límite de 200 descarta las más antiguas', () => {
  let l = [];
  for (let i = 1; i <= 250; i++) l = h.agregar(l, i % 2 ? 'OSCURO' : 'LUZ', i);
  assert.equal(l.length, h.MAX_ENTRADAS);
  assert.equal(l[0].ts, 51);
  assert.equal(l.at(-1).ts, 250);
});

test('datos corruptos devuelven lista vacía', () => {
  for (const malo of [null, undefined, '', '{no json', '{"a":1}', '42', '"x"']) {
    assert.deepEqual(h.parsear(malo), []);
  }
});

test('parsear descarta entradas inválidas y conserva las buenas', () => {
  const json = JSON.stringify([{ tipo: 'OSCURO', ts: 5 }, { tipo: 'X', ts: 6 }, { tipo: 'LUZ' }, null, 7, { tipo: 'LUZ', ts: 9, extra: 1 }]);
  assert.deepEqual(h.parsear(json), [{ tipo: 'OSCURO', ts: 5 }, { tipo: 'LUZ', ts: 9 }]);
});

test('parsear recorta listas guardadas de más de 200', () => {
  const grande = Array.from({ length: 300 }, (_, i) => ({ tipo: 'LUZ', ts: i + 1 }));
  const l = h.parsear(JSON.stringify(grande));
  assert.equal(l.length, 200);
  assert.equal(l[0].ts, 101);
});

test('guardar y cargar hacen ida y vuelta; borrar vacía', () => {
  const s = memoria();
  const l = h.agregar([], 'OSCURO', 123);
  assert.equal(h.guardar(l, s), true);
  assert.deepEqual(h.cargar(s), l);
  h.borrar(s);
  assert.deepEqual(h.cargar(s), []);
});

test('cargar con JSON corrupto en el almacén devuelve []', () => {
  assert.deepEqual(h.cargar(memoria({ [h.CLAVE_HISTORIAL]: '[{{' })), []);
});

test('si el almacenamiento lanza errores, no se rompe nada', () => {
  const roto = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  assert.deepEqual(h.cargar(roto), []);
  assert.equal(h.guardar([], roto), false);
  assert.equal(h.borrar(roto), false);
  assert.equal(h.cargarUltimaConexion(roto), null);
  assert.equal(h.guardarUltimaConexion(1, roto), false);
});

test('última conexión: ida y vuelta y valores corruptos', () => {
  const s = memoria();
  assert.equal(h.cargarUltimaConexion(s), null);
  h.guardarUltimaConexion(1700000000000, s);
  assert.equal(h.cargarUltimaConexion(s), 1700000000000);
  assert.equal(h.cargarUltimaConexion(memoria({ [h.CLAVE_ULTIMA_CONEXION]: 'abc' })), null);
});

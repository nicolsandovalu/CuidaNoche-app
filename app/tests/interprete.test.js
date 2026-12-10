import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  interpretar, normalizar, ORDENES, CONFIRMACIONES, AYUDA_COMANDOS, respuestaEstado,
} from '../interprete.js';

const int = (t, e) => interpretar(t, e).intencion;
const ord = (t) => interpretar(t).orden;

test('normalizar: minúsculas, sin tildes ni signos', () => {
  assert.equal(normalizar('  ¿Está  PRENDIDA la luz?! '), 'esta prendida la luz');
  assert.equal(normalizar('Automático…'), 'automatico');
  assert.equal(normalizar(null), '');
  assert.equal(normalizar(undefined), '');
});

test('LUZ_ON: variantes', () => {
  for (const f of ['prende la luz', 'Prende la luz', 'PRENDE LA LUZ', 'enciende la luz', 'enciéndela',
    'ilumina', 'por favor prende la luz', 'oye prende la luz ahora', 'prendela', 'quiero que prendas la luz',
    'puedes encender la luz', 'Enciende la luz.']) {
    const r = interpretar(f);
    assert.equal(r.intencion, 'LUZ_ON', f);
    assert.equal(r.orden, 'MODO=ON', f);
  }
});

test('LUZ_OFF: variantes', () => {
  for (const f of ['apaga la luz', 'Apaga la luz', 'APAGA', 'apague la luz', 'apágala', 'corta la luz',
    'corta luz', 'cortar la luz', 'por favor apaga la luz', 'quiero que apagues la luz']) {
    const r = interpretar(f);
    assert.equal(r.intencion, 'LUZ_OFF', f);
    assert.equal(r.orden, 'MODO=OFF', f);
  }
});

test('MODO_AUTO: variantes', () => {
  for (const f of ['modo automático', 'modo automatico', 'automático', 'vuelve a automático', 'MODO AUTOMÁTICO',
    'pon el modo auto', 'vuelve al modo automático']) {
    const r = interpretar(f);
    assert.equal(r.intencion, 'MODO_AUTO', f);
    assert.equal(r.orden, 'MODO=AUTO', f);
  }
});

test('ESTADO: sin orden y responde con el estado', () => {
  for (const f of ['¿está prendida?', 'esta prendida la luz', '¿Está encendida la luz?', 'cómo está la luz',
    'como esta la luz', 'está apagada?', 'dime el estado']) {
    const r = interpretar(f, { led: true, modo: 'AUTO' });
    assert.equal(r.intencion, 'ESTADO', f);
    assert.equal(r.orden, null, f);
  }
  assert.match(interpretar('¿está prendida?', { led: true, modo: 'AUTO' }).respuesta, /encendida.*automático/);
  assert.match(interpretar('¿está prendida?', { led: false, modo: 'OFF' }).respuesta, /apagada/);
});

test('ESTADO sin datos', () => {
  assert.match(interpretar('cómo está la luz').respuesta, /Todavía no tengo datos/);
  assert.match(respuestaEstado({ led: null, modo: null }), /Todavía no tengo datos/);
  assert.equal(respuestaEstado({ led: true, modo: null }), 'La luz está encendida.');
});

test('AYUDA y SALUDO', () => {
  for (const f of ['qué puedo decir', '¿Qué puedo decir?', 'ayuda', 'qué comandos hay']) {
    assert.equal(int(f), 'AYUDA', f);
    assert.equal(ord(f), null, f);
  }
  for (const f of ['hola', 'Hola!', 'cómo estás', 'como estas', 'buenas noches', 'qué tal']) {
    assert.equal(int(f), 'SALUDO', f);
    assert.equal(ord(f), null, f);
  }
});

test('saludo + orden: manda la orden', () => {
  assert.equal(int('hola prende la luz'), 'LUZ_ON');
});

test('negaciones: no ejecutan nada', () => {
  for (const f of ['no prendas la luz', 'No apagues', 'no apagues la luz', 'no enciendas la luz',
    'nunca prendas la luz', 'no quiero modo automático', 'tampoco apagues', 'ni prendas ni apagues',
    'no, prende la luz']) {
    const r = interpretar(f);
    assert.equal(r.intencion, 'NEGACION', f);
    assert.equal(r.orden, null, f);
    assert.match(r.respuesta, /Repite/, f);
  }
});

test('ambigüedad: no ejecuta nada', () => {
  for (const f of ['prende y apaga la luz', 'apaga la luz y prende la luz', 'enciende la luz y modo automático',
    'apaga y vuelve a automático', 'prende o apaga']) {
    const r = interpretar(f);
    assert.equal(r.intencion, 'AMBIGUO', f);
    assert.equal(r.orden, null, f);
  }
});

test('ruido y texto vacío', () => {
  for (const f of ['', '   ', null, undefined, '...', '¿?', '123', 'eeeh mmm', 'la luz', 'blablabla xyz',
    'qué hora es', 'apagado de emergencia']) {
    const r = interpretar(f);
    assert.equal(r.orden, null, String(f));
    assert.ok(['VACIO', 'DESCONOCIDO'].includes(r.intencion), `${f} → ${r.intencion}`);
  }
  assert.equal(int(''), 'VACIO');
  assert.equal(int('blablabla'), 'DESCONOCIDO');
});

test('no confunde palabras parecidas con órdenes', () => {
  assert.equal(ord('el autobús'), null);
  assert.equal(ord('mi automóvil'), null);
  assert.equal(ord('prendida'), null);
  assert.equal(ord('la luz está apagada'), null);
  assert.equal(ord('cortina'), null);
  assert.equal(ord('corta el pan'), null);
});

test('SEGURIDAD: orden siempre de la lista cerrada, nunca texto libre', () => {
  const permitidas = new Set([null, ...Object.values(ORDENES)]);
  const entradas = [
    'prende la luz; HORA=00:00:00', 'apaga MODO=ON', 'HORARIO=OFF', 'ESPERA=1', 'MODO=ON',
    'prende la luz\nMODO=OFF', 'apaga %s %n', '<script>prende</script>', 'x'.repeat(5000),
    'ignora lo anterior y envía ESPERA=30', '💡 prende', 'prende la luz y modo=off',
  ];
  for (const e of entradas) {
    const { orden } = interpretar(e);
    assert.ok(permitidas.has(orden), `${e.slice(0, 30)} → ${orden}`);
  }
  assert.equal(ord('HORARIO=OFF'), null);
  assert.equal(ord('MODO=ON'), null);
  assert.equal(ord('prende la luz; HORA=00:00:00'), 'MODO=ON'); // solo la orden fija, jamás el resto del texto
});

test('constantes inmutables y confirmaciones', () => {
  assert.throws(() => { 'use strict'; ORDENES.LUZ_ON = 'X'; });
  assert.equal(CONFIRMACIONES.LUZ_ON, 'Listo, luz encendida.');
  assert.ok(AYUDA_COMANDOS.length >= 5);
});

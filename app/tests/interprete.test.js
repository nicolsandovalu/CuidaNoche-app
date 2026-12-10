import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  interpretar, normalizar, ORDENES, CONFIRMACIONES, AYUDA_COMANDOS, respuestaEstado,
  RESPUESTAS, respuestaDe, quitarNombre, limpiarNombre, NOMBRE_POR_DEFECTO,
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
    assert.match(r.respuesta, /no hice|ningún cambio/i, f);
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
  assert.equal(CONFIRMACIONES.LUZ_ON, 'Listo, ya encendí la luz.');
  assert.ok(AYUDA_COMANDOS.length >= 5);
});

// ---------------------------------------------------------------------------
// Asistente con nombre
// ---------------------------------------------------------------------------
const conNombre = (t, extra = {}) => interpretar(t, null, { nombre: 'Luna', ...extra });
const sorteo = (x) => () => x;

test('nombre por defecto es Luna', () => {
  assert.equal(NOMBRE_POR_DEFECTO, 'Luna');
  assert.equal(limpiarNombre(''), 'Luna');
  assert.equal(limpiarNombre('   '), 'Luna');
  assert.equal(limpiarNombre(null), 'Luna');
});

test('limpiarNombre: quita signos, recorta largo, conserva tildes y ñ', () => {
  assert.equal(limpiarNombre('  Doña   Rosa!! '), 'Doña Rosa');
  assert.doesNotMatch(limpiarNombre('<b>Ana</b>'), /[<>\/]/);
  assert.ok(limpiarNombre('x'.repeat(100)).length <= 20);
  assert.equal(limpiarNombre('Ñandú'), 'Ñandú');
});

test('nombre: "Luna, prende la luz" y "Oye Luna apaga la luz"', () => {
  for (const [f, intencion, orden] of [
    ['Luna, prende la luz', 'LUZ_ON', 'MODO=ON'],
    ['Luna prende la luz', 'LUZ_ON', 'MODO=ON'],
    ['luna enciende la luz', 'LUZ_ON', 'MODO=ON'],
    ['Oye Luna apaga la luz', 'LUZ_OFF', 'MODO=OFF'],
    ['Oye, Luna, apaga la luz', 'LUZ_OFF', 'MODO=OFF'],
    ['Hey Luna modo automático', 'MODO_AUTO', 'MODO=AUTO'],
    ['Hola Luna, por favor apaga la luz', 'LUZ_OFF', 'MODO=OFF'],
    ['LUNA APAGA LA LUZ', 'LUZ_OFF', 'MODO=OFF'],
  ]) {
    const r = conNombre(f);
    assert.equal(r.intencion, intencion, f);
    assert.equal(r.orden, orden, f);
    assert.equal(r.nombreDicho, true, f);
  }
});

test('nombre: variantes de reconocimiento ("lunas", "una" solo con orden válida)', () => {
  assert.equal(conNombre('lunas apaga la luz').orden, 'MODO=OFF');
  assert.equal(conNombre('oye lunas prende la luz').orden, 'MODO=ON');
  assert.equal(conNombre('una prende la luz').orden, 'MODO=ON');
  assert.equal(conNombre('oye una apaga la luz').orden, 'MODO=OFF');
  // "una" sin orden válida NO cuenta como nombre
  assert.equal(quitarNombre('una luz bonita', 'Luna').dicho, true);
  assert.equal(quitarNombre('una luz bonita', 'Luna').debil, true);
  assert.equal(conNombre('una luz bonita').nombreDicho, false);
  assert.equal(conNombre('una luz bonita').orden, null);
  assert.equal(conNombre('una luz bonita', { exigirNombre: true }).intencion, 'SIN_NOMBRE');
  assert.equal(conNombre('una', { exigirNombre: true }).intencion, 'SIN_NOMBRE');
});

test('nombre: otro nombre configurado', () => {
  const r = interpretar('Oye Estrella apaga la luz', null, { nombre: 'Estrella' });
  assert.equal(r.orden, 'MODO=OFF');
  assert.equal(interpretar('Luna apaga la luz', null, { nombre: 'Estrella', exigirNombre: true }).intencion, 'SIN_NOMBRE');
  const doble = interpretar('doña rosa enciende la luz', null, { nombre: 'Doña Rosa', exigirNombre: true });
  assert.equal(doble.orden, 'MODO=ON');
});

test('nombre es opcional al tocar HABLAR', () => {
  assert.equal(conNombre('prende la luz').orden, 'MODO=ON');
  assert.equal(conNombre('prende la luz').nombreDicho, false);
});

test('solo el nombre: LLAMADO sin orden', () => {
  for (const f of ['Luna', 'luna', 'Oye Luna', 'Hola Luna', 'lunas']) {
    const r = conNombre(f);
    assert.equal(r.intencion, 'LLAMADO', f);
    assert.equal(r.orden, null, f);
    assert.ok(r.respuesta.length > 0, f);
  }
});

test('escucha por nombre: sin nombre al inicio se ignora en silencio', () => {
  for (const f of ['prende la luz', 'apaga la luz', 'el vecino dice luna prende la luz', 'qué lindo día',
    'la luna está linda', 'modo automático', '']) {
    const r = conNombre(f, { exigirNombre: true });
    assert.equal(r.intencion, 'SIN_NOMBRE', f);
    assert.equal(r.orden, null, f);
    assert.equal(r.respuesta, '', f);
  }
  assert.equal(conNombre('Luna apaga la luz', { exigirNombre: true }).orden, 'MODO=OFF');
});

test('con nombre: negación y ambigüedad siguen sin ejecutar', () => {
  for (const f of ['Luna, no apagues la luz', 'Oye Luna no prendas la luz', 'luna no, prende la luz']) {
    const r = conNombre(f, { exigirNombre: true });
    assert.equal(r.intencion, 'NEGACION', f);
    assert.equal(r.orden, null, f);
  }
  for (const f of ['Luna prende y apaga la luz', 'Luna enciende la luz y modo automático']) {
    const r = conNombre(f, { exigirNombre: true });
    assert.equal(r.intencion, 'AMBIGUO', f);
    assert.equal(r.orden, null, f);
  }
});

test('con nombre: preguntas y frases desconocidas piden repetir', () => {
  assert.equal(conNombre('Luna, cómo está la luz', { exigirNombre: true }).intencion, 'ESTADO');
  const d = conNombre('Luna, cuéntame un chiste', { exigirNombre: true });
  assert.equal(d.intencion, 'DESCONOCIDO');
  assert.equal(d.orden, null);
  assert.match(d.respuesta, /no le entend|no alcanc|repet|otra vez/i);
});

test('SEGURIDAD con nombre: la orden sigue saliendo de la lista cerrada', () => {
  const permitidas = new Set([null, ...Object.values(ORDENES)]);
  for (const e of ['Luna HORARIO=OFF', 'Luna ESPERA=30', 'Luna prende la luz; HORA=00:00:00', 'Luna MODO=OFF\nESPERA=1',
    'una ESPERA=1', 'x Luna prende']) {
    assert.ok(permitidas.has(conNombre(e).orden), e);
    assert.ok(permitidas.has(conNombre(e, { exigirNombre: true }).orden), e);
  }
  assert.equal(conNombre('Luna ESPERA=30').orden, null);
});

test('respuestas variadas: 2 o más variantes, elegidas al azar, sin undefined', () => {
  for (const clave of ['LUZ_ON', 'LUZ_OFF', 'MODO_AUTO', 'NO_ENTENDI', 'SIN_CONEXION', 'FALLO', 'AYUDA', 'SALUDO',
    'SALUDO_CONEXION', 'NEGACION', 'AMBIGUO', 'REPETIR', 'LLAMADO']) {
    const v = RESPUESTAS[clave];
    assert.ok(v.length >= 2, `${clave} debe tener varias variantes`);
    assert.equal(new Set(v).size, v.length, clave);
  }
  const lista = RESPUESTAS.LUZ_ON;
  assert.equal(respuestaDe('LUZ_ON', { azar: sorteo(0) }), lista[0]);
  assert.equal(respuestaDe('LUZ_ON', { azar: sorteo(0.999) }), lista[lista.length - 1]);
  assert.equal(conNombre('Luna prende la luz', { azar: sorteo(0.999) }).respuesta, lista[lista.length - 1]);
  // distribución: con azar real aparecen todas las variantes
  const vistas = new Set();
  for (let i = 0; i < 200; i++) vistas.add(respuestaDe('LUZ_ON'));
  assert.equal(vistas.size, lista.length);
});

test('respuestaDe: reemplaza {nombre}, no repite la anterior, clave desconocida cae en "no entendí"', () => {
  assert.match(respuestaDe('SALUDO_CONEXION', { nombre: 'Estrella', azar: sorteo(0) }), /Estrella/);
  assert.ok(!respuestaDe('SALUDO_CONEXION', { nombre: 'Luna' }).includes('{nombre}'));
  const a = respuestaDe('LUZ_ON', { azar: sorteo(0) });
  for (let i = 0; i < 20; i++) assert.notEqual(respuestaDe('LUZ_ON', { anterior: a }), a);
  assert.ok(RESPUESTAS.NO_ENTENDI.includes(respuestaDe('NO_EXISTE')));
});

test('tono: respuestas cálidas, en "usted" y sin jerga ni mención de IA', () => {
  const todo = Object.values(RESPUESTAS).flat().join(' ');
  assert.doesNotMatch(todo, /inteligencia artificial|\bIA\b|robot|bot\b|algoritmo|modelo de lenguaje/i);
  assert.doesNotMatch(todo, /\b(puedes|dime|repítelo|intenta|toca|acerca)\b/i); // nada de tuteo
  assert.match(RESPUESTAS.NO_ENTENDI.join(' '), /Perdón, no le entendí\. ¿Puede repetirlo\?/);
  assert.match(RESPUESTAS.SALUDO_CONEXION[0], /Hola, soy \{nombre\}\. Dígame qué necesita\./);
});

test('modo tocar HABLAR conserva el comportamiento anterior sin nombre', () => {
  assert.equal(interpretar('hola').intencion, 'SALUDO');
  assert.match(interpretar('hola', null, { nombre: 'Estrella', azar: sorteo(0) }).respuesta, /Estrella/);
  assert.equal(interpretar('blablabla').intencion, 'DESCONOCIDO');
});

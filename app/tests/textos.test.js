import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describirOrden, errorDeDispositivo, mensajeFalloOrden, fraseLuz, ETIQUETA_MODO, mensajeSoporte,
  MSG_SIN_LAMPARA, MSG_CONEXION_PERDIDA,
} from '../textos.js';

test('describirOrden: frases sin códigos', () => {
  assert.equal(describirOrden('MODO=ON'), 'Luz encendida');
  assert.equal(describirOrden('MODO=OFF'), 'Luz apagada');
  assert.equal(describirOrden('MODO=AUTO'), 'Modo automático');
  assert.equal(describirOrden('HORA=22:30:00'), 'Hora del celular enviada');
  assert.equal(describirOrden('ESPERA=1'), 'Espera de 1 segundo');
  assert.equal(describirOrden('ESPERA=5'), 'Espera de 5 segundos');
  assert.equal(describirOrden('HORARIO=OFF'), 'Apagado programado desactivado');
  assert.equal(describirOrden('HORARIO=ON;23:00;06:00'), 'Apagado programado de 23:00 a 06:00');
  assert.equal(describirOrden('XYZ'), null);
  assert.equal(describirOrden(null), null);
});

test('errorDeDispositivo: dice qué hacer y no muestra códigos', () => {
  for (const m of ['RANGO', 'FORMATO', 'CLAVE', 'RARO', undefined]) {
    const t = errorDeDispositivo(m);
    assert.match(t, /intent|prueb|elija|revise/i, String(m));
    assert.doesNotMatch(t, /RANGO|FORMATO|CLAVE|ERR/, String(m));
  }
});

test('mensajeFalloOrden: sin tecnicismos y con qué hacer', () => {
  assert.equal(mensajeFalloOrden(new Error('No hay conexión con el dispositivo.')), MSG_CONEXION_PERDIDA);
  assert.equal(mensajeFalloOrden(new Error('Dispositivo desconectado')), MSG_CONEXION_PERDIDA);
  assert.match(mensajeFalloOrden(new Error('Sin respuesta del dispositivo en 3 s.')), /no respondió/);
  const otro = mensajeFalloOrden(new Error('GATT operation failed 0x0e'));
  assert.doesNotMatch(otro, /GATT|0x/);
  assert.match(otro, /Intente/);
  assert.match(MSG_SIN_LAMPARA, /^No encuentro la lámpara\. Acerque el celular y toque Conectar\.$/);
});

test('fraseLuz: encendida, apagada y modo automático', () => {
  assert.equal(fraseLuz({ led: true, modo: 'ON', ambiente: 'CLARO' }), 'La luz está encendida');
  assert.equal(fraseLuz({ led: false, modo: 'OFF', ambiente: 'OSCURO' }), 'La luz está apagada');
  assert.equal(fraseLuz({ led: true, modo: 'AUTO', ambiente: 'OSCURO' }), 'Modo automático: la luz está encendida porque está oscuro');
  assert.equal(fraseLuz({ led: false, modo: 'AUTO', ambiente: 'CLARO' }), 'Modo automático: la luz está apagada porque hay luz');
  assert.match(fraseLuz({ led: false, modo: 'AUTO', ambiente: 'OSCURO' }), /apagada por el apagado programado/);
  assert.equal(fraseLuz({ led: true, modo: null }), 'La luz está encendida');
});

test('fraseLuz: sin datos', () => {
  assert.match(fraseLuz(null, false), /Toque Conectar/);
  assert.match(fraseLuz({ led: null }, true), /Esperando/);
});

test('etiquetas de modo sin abreviaturas', () => {
  assert.deepEqual({ ...ETIQUETA_MODO }, { ON: 'ENCENDER', OFF: 'APAGAR', AUTO: 'AUTOMÁTICO' });
});

test('mensajeSoporte: sin términos técnicos y con qué hacer', async () => {
  const { diagnosticarSoporte } = await import('../ble.js');
  const seguro = mensajeSoporte('Esta página no está en un contexto seguro. Web Bluetooth solo funciona con HTTPS o en localhost.');
  assert.doesNotMatch(seguro, /Web Bluetooth|localhost|contexto/);
  assert.match(seguro, /Pida ayuda/);
  const nav = mensajeSoporte('Este navegador no soporta Web Bluetooth (iPhone, Safari y Firefox no lo tienen).');
  assert.doesNotMatch(nav, /Web Bluetooth/);
  assert.match(nav, /Chrome/);
  assert.match(mensajeSoporte(''), /Chrome/);
  assert.equal(typeof diagnosticarSoporte, 'function');
});

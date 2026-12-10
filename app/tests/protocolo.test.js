import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsearEstado, parsearEvento } from '../protocolo.js';

const COMPLETO = 'S=1;A=O;L=1;P=1;M=AUTO;H=20:31;F=ON,23:00,06:00;E=2';

test('estado: ejemplo completo del protocolo', () => {
  assert.deepEqual(parsearEstado(COMPLETO), {
    sensorOscuro: true, ambiente: 'OSCURO', led: true, lampara: true, modo: 'AUTO',
    hora: '20:31', horaSincronizada: true,
    horario: { activo: true, inicio: '23:00', fin: '06:00' }, espera: 2, completo: true,
  });
});

test('estado: claro, apagado, hora sin sincronizar y horario OFF', () => {
  const e = parsearEstado('S=0;A=C;L=0;P=0;M=OFF;H=--:--;F=OFF;E=30');
  assert.equal(e.sensorOscuro, false);
  assert.equal(e.ambiente, 'CLARO');
  assert.equal(e.lampara, false);
  assert.equal(e.modo, 'OFF');
  assert.equal(e.hora, null);
  assert.equal(e.horaSincronizada, false);
  assert.deepEqual(e.horario, { activo: false, inicio: null, fin: null });
  assert.equal(e.espera, 30);
  assert.equal(e.completo, true);
});

test('estado: texto vacío o no-texto no lanza y deja todo en null', () => {
  for (const x of ['', '   ', null, undefined, 42, {}, 'basura', ';;;', '=', 'S']) {
    const e = parsearEstado(x);
    assert.equal(e.completo, false, String(x));
    assert.equal(e.modo, null);
    assert.equal(e.espera, null);
    assert.equal(e.horario, null);
  }
});

test('estado: campos faltantes conservan los demás', () => {
  const e = parsearEstado('S=1;M=ON;E=5');
  assert.equal(e.sensorOscuro, true);
  assert.equal(e.modo, 'ON');
  assert.equal(e.espera, 5);
  assert.equal(e.ambiente, null);
  assert.equal(e.lampara, null);
  assert.equal(e.completo, false);
});

test('estado: textos truncados en cualquier punto no lanzan', () => {
  for (let n = 0; n <= COMPLETO.length; n++) {
    const e = parsearEstado(COMPLETO.slice(0, n));
    assert.equal(typeof e, 'object');
    assert.equal(e.completo, n === COMPLETO.length, `n=${n}`);
  }
});

test('estado: el campo cortado queda null, los anteriores intactos', () => {
  let e = parsearEstado('S=1;A=O;L=1;P=1;M=AU');
  assert.equal(e.modo, null);
  assert.equal(e.lampara, true);
  e = parsearEstado('S=1;A=O;L=1;P=1;M=AUTO;H=20:');
  assert.equal(e.modo, 'AUTO');
  assert.equal(e.hora, null);
  assert.equal(e.horaSincronizada, null);
  e = parsearEstado('S=1;A=O;L=1;P=1;M=AUTO;H=20:31;F=ON,23:00,06');
  assert.equal(e.horario, null);
  e = parsearEstado('S=1;A=O;L=1;P=1;M=AUTO;H=20:31;F=OFF;E=');
  assert.equal(e.espera, null);
});

test('estado: valores fuera de rango o inválidos quedan en null', () => {
  const e = parsearEstado('S=2;A=X;L=x;P=;M=RARO;H=25:00;F=ON,23:00;E=31');
  assert.deepEqual(
    [e.sensorOscuro, e.ambiente, e.led, e.lampara, e.modo, e.hora, e.horario, e.espera],
    [null, null, null, null, null, null, null, null],
  );
  assert.equal(parsearEstado('E=0').espera, null);
  assert.equal(parsearEstado('E=1').espera, 1);
});

test('estado: ignora espacios/saltos alrededor y claves repetidas usan la última', () => {
  assert.equal(parsearEstado(`  ${COMPLETO}\n`).completo, true);
  assert.equal(parsearEstado('M=ON;M=OFF').modo, 'OFF');
});

test('evento: OK, ERR y CAMBIO', () => {
  assert.deepEqual(parsearEvento('OK:MODO=ON'), { tipo: 'OK', detalle: 'MODO=ON' });
  assert.deepEqual(parsearEvento('OK:HORARIO=ON;23:00;06:00'), { tipo: 'OK', detalle: 'HORARIO=ON;23:00;06:00' });
  assert.deepEqual(parsearEvento('ERR:RANGO'), { tipo: 'ERR', detalle: 'RANGO' });
  assert.deepEqual(parsearEvento('CAMBIO:OSCURO'), { tipo: 'CAMBIO', detalle: 'OSCURO' });
  assert.deepEqual(parsearEvento('CAMBIO:LUZ'), { tipo: 'CAMBIO', detalle: 'LUZ' });
  assert.deepEqual(parsearEvento(' OK:MODO=AUTO\n'), { tipo: 'OK', detalle: 'MODO=AUTO' });
});

test('evento: vacío, no-texto y desconocido no lanzan', () => {
  for (const x of ['', '   ', null, undefined, 7, {}]) {
    assert.deepEqual(parsearEvento(x), { tipo: 'DESCONOCIDO', detalle: '' }, String(x));
  }
  assert.deepEqual(parsearEvento('raro'), { tipo: 'DESCONOCIDO', detalle: 'raro' });
  assert.deepEqual(parsearEvento(':OK'), { tipo: 'DESCONOCIDO', detalle: ':OK' });
});

test('evento: truncado', () => {
  assert.deepEqual(parsearEvento('OK'), { tipo: 'DESCONOCIDO', detalle: 'OK' });
  assert.deepEqual(parsearEvento('CAMB'), { tipo: 'DESCONOCIDO', detalle: 'CAMB' });
  assert.deepEqual(parsearEvento('ERR:'), { tipo: 'ERR', detalle: '' });
  assert.deepEqual(parsearEvento('CAMBIO:OSC'), { tipo: 'CAMBIO', detalle: 'OSC' });
});

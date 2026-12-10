import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearSimulador, enFranja } from '../simulador.js';
import { parsearEstado } from '../protocolo.js';

// Simulador con reloj manual, sin temporizador ni latencia.
async function crear() {
  const reg = { estados: [], eventos: [], conexiones: [] };
  const t = { ms: 1_000_000 };
  const sim = crearSimulador({
    onEstado: (x) => reg.estados.push(x),
    onEvento: (x) => reg.eventos.push(x),
    onConexion: (x) => reg.conexiones.push(x),
    reloj: () => t.ms, latenciaMs: 0, intervaloMs: 0,
  });
  await sim.conectar();
  const avanzar = (ms) => { t.ms += ms; sim.tick(); };
  const est = () => parsearEstado(sim.estadoActual());
  return { sim, reg, avanzar, est };
}

const resp = async (sim, orden) => { const r = await sim.enviarOrden(orden); return `${r.tipo}:${r.detalle}`; };

test('conecta, emite el ESTADO inicial completo y sin hora sincronizada', async () => {
  const { reg, est } = await crear();
  assert.deepEqual(reg.conexiones, ['conectando', 'conectado']);
  assert.equal(reg.estados.length, 1);
  const e = parsearEstado(reg.estados[0]);
  assert.equal(e.completo, true);
  assert.equal(e.modo, 'AUTO');
  assert.equal(e.espera, 2);
  assert.equal(e.horaSincronizada, false);
  assert.equal(e.horario.activo, false);
  assert.ok(reg.estados[0].length <= 100);
  assert.equal(est().lampara, false);
});

test('modos: ON y OFF mandan sobre el sensor; AUTO lo obedece', async () => {
  const { sim, avanzar, est } = await crear();
  sim.simularSensor(true);
  avanzar(2000);
  assert.equal(est().lampara, true); // AUTO + oscuro confirmado
  assert.equal(await resp(sim, 'MODO=OFF'), 'OK:MODO=OFF');
  assert.equal(est().modo, 'OFF');
  assert.equal(est().lampara, false);
  assert.equal(await resp(sim, 'MODO=ON'), 'OK:MODO=ON');
  assert.equal(est().lampara, true);
  sim.simularSensor(false);
  avanzar(2000);
  assert.equal(est().lampara, true); // ON ignora el sensor
  await sim.enviarOrden('MODO=AUTO');
  assert.equal(est().lampara, false);
});

test('el ESTADO se notifica al cambiar de modo y el EVENTO llega', async () => {
  const { sim, reg } = await crear();
  await sim.enviarOrden('MODO=ON');
  assert.equal(parsearEstado(reg.estados.at(-1)).modo, 'ON');
  assert.equal(reg.eventos.at(-1), 'OK:MODO=ON');
});

test('validaciones de orden', async () => {
  const { sim } = await crear();
  const casos = {
    'MODO=XX': 'ERR:RANGO', 'MODO=': 'ERR:FORMATO', 'MODO': 'ERR:FORMATO', '=ON': 'ERR:FORMATO', '': 'ERR:FORMATO',
    'FOO=1': 'ERR:CLAVE', 'modo=ON': 'ERR:CLAVE',
    'ESPERA=0': 'ERR:RANGO', 'ESPERA=31': 'ERR:RANGO', 'ESPERA=abc': 'ERR:FORMATO', 'ESPERA=-1': 'ERR:FORMATO',
    'ESPERA=12345': 'ERR:FORMATO', 'ESPERA=1': 'OK:ESPERA=1', 'ESPERA=30': 'OK:ESPERA=30',
    'HORA=20:31': 'ERR:FORMATO', 'HORA=2031:05': 'ERR:FORMATO', 'HORA=aa:bb:cc': 'ERR:FORMATO',
    'HORA=24:00:00': 'ERR:RANGO', 'HORA=12:60:00': 'ERR:RANGO', 'HORA=12:00:60': 'ERR:RANGO',
    'HORA=20:31:05': 'OK:HORA=20:31:05',
    'HORARIO=ON': 'ERR:FORMATO', 'HORARIO=ON;23:00': 'ERR:FORMATO', 'HORARIO=ON;2300;0600': 'ERR:FORMATO',
    'HORARIO=ON;25:00;06:00': 'ERR:RANGO', 'HORARIO=ON;23:00;23:00': 'ERR:RANGO',
    'HORARIO=ON;23:00;06:00': 'OK:HORARIO=ON;23:00;06:00', 'HORARIO=OFF': 'OK:HORARIO=OFF',
  };
  for (const [orden, esperado] of Object.entries(casos)) {
    assert.equal(await resp(sim, orden), esperado, orden);
  }
});

test('una orden rechazada no cambia el estado', async () => {
  const { sim, est } = await crear();
  await sim.enviarOrden('ESPERA=7');
  await sim.enviarOrden('ESPERA=99');
  await sim.enviarOrden('HORARIO=ON;10:00;10:00');
  assert.equal(est().espera, 7);
  assert.equal(est().horario.activo, false);
});

test('espera: el cambio de ambiente solo se confirma tras E segundos', async () => {
  const { sim, reg, avanzar, est } = await crear();
  await sim.enviarOrden('ESPERA=5');
  sim.simularSensor(true);
  assert.equal(est().sensorOscuro, true);
  avanzar(4000);
  assert.equal(est().ambiente, 'CLARO');
  assert.ok(!reg.eventos.includes('CAMBIO:OSCURO'));
  avanzar(1000);
  assert.equal(est().ambiente, 'OSCURO');
  assert.equal(est().lampara, true);
  assert.ok(reg.eventos.includes('CAMBIO:OSCURO'));
  sim.simularSensor(false);
  avanzar(5000);
  assert.ok(reg.eventos.includes('CAMBIO:LUZ'));
  assert.equal(est().lampara, false);
});

test('espera: un rebote más corto que E no cambia nada', async () => {
  const { sim, reg, avanzar, est } = await crear();
  sim.simularSensor(true);
  avanzar(1000);
  sim.simularSensor(false);
  avanzar(10000);
  assert.equal(est().ambiente, 'CLARO');
  assert.ok(!reg.eventos.some((e) => e.startsWith('CAMBIO')));
});

test('la hora corre sola, cruza la medianoche y H solo notifica al cambiar el minuto', async () => {
  const { sim, reg, avanzar, est } = await crear();
  await sim.enviarOrden('HORA=23:59:50');
  assert.equal(sim.estadoActual().includes('H=23:59'), true);
  const antes = reg.estados.length;
  avanzar(5000);
  assert.equal(reg.estados.length, antes); // mismo minuto: sin notificación
  avanzar(5000);
  assert.equal(est().hora, '00:00');
  assert.equal(reg.estados.length, antes + 1);
});

// Franja 23:00;06:00 con la lámpara oscura y en AUTO. Devuelve P para cada hora.
async function lamparaEn(hhmmss) {
  const { sim, avanzar, est } = await crear();
  sim.simularSensor(true);
  avanzar(2000);
  await sim.enviarOrden('HORARIO=ON;23:00;06:00');
  await sim.enviarOrden(`HORA=${hhmmss}`);
  return est().lampara;
}

test('franja que cruza la medianoche: 22:59:59 fuera, 23:00:00 dentro', async () => {
  assert.equal(await lamparaEn('22:59:59'), true);
  assert.equal(await lamparaEn('23:00:00'), false);
});

test('franja que cruza la medianoche: 05:59:59 dentro, 06:00:00 fuera', async () => {
  assert.equal(await lamparaEn('05:59:59'), false);
  assert.equal(await lamparaEn('06:00:00'), true);
});

test('franja: el reloj interno cruza el límite solo (22:59:59 → 23:00:00)', async () => {
  const { sim, avanzar, est } = await crear();
  sim.simularSensor(true);
  avanzar(2000);
  await sim.enviarOrden('HORARIO=ON;23:00;06:00');
  await sim.enviarOrden('HORA=22:59:59');
  assert.equal(est().lampara, true);
  avanzar(1000);
  assert.equal(est().hora, '23:00');
  assert.equal(est().lampara, false);
});

test('franja sin hora sincronizada: se ignora', async () => {
  const { sim, avanzar, est } = await crear();
  sim.simularSensor(true);
  avanzar(2000);
  await sim.enviarOrden('HORARIO=ON;23:00;06:00');
  assert.equal(est().horaSincronizada, false);
  assert.equal(est().horario.activo, true);
  assert.equal(est().lampara, true);
});

test('franja: solo aplica en AUTO y se puede desactivar', async () => {
  const { sim, avanzar, est } = await crear();
  sim.simularSensor(true);
  avanzar(2000);
  await sim.enviarOrden('HORARIO=ON;23:00;06:00');
  await sim.enviarOrden('HORA=23:30:00');
  assert.equal(est().lampara, false);
  await sim.enviarOrden('MODO=ON');
  assert.equal(est().lampara, true);
  await sim.enviarOrden('MODO=AUTO');
  await sim.enviarOrden('HORARIO=OFF');
  assert.equal(est().lampara, true);
});

test('enFranja: franja normal (sin cruzar medianoche), inicio inclusivo y fin exclusivo', () => {
  const f = { inicio: '01:00', fin: '05:00' };
  assert.equal(enFranja(3600, f), true);
  assert.equal(enFranja(3599, f), false);
  assert.equal(enFranja(5 * 3600 - 1, f), true);
  assert.equal(enFranja(5 * 3600, f), false);
  assert.equal(enFranja(null, f), false);
  assert.equal(enFranja(3600, null), false);
});

test('sin conexión: las órdenes fallan; el dispositivo conserva su configuración al reconectar', async () => {
  const { sim, reg } = await crear();
  await sim.enviarOrden('ESPERA=9');
  sim.desconectar();
  await assert.rejects(sim.enviarOrden('MODO=ON'), /No hay conexión/);
  await sim.reconectar();
  assert.equal(parsearEstado(reg.estados.at(-1)).espera, 9);
  assert.deepEqual(reg.conexiones.slice(-3), ['desconectado', 'conectando', 'conectado']);
});

test('desconectar mientras conecta cancela la conexión', async () => {
  const sim = crearSimulador({ latenciaMs: 5, intervaloMs: 0 });
  const p = sim.conectar();
  sim.desconectar();
  await p;
  await assert.rejects(sim.enviarOrden('MODO=ON'), /No hay conexión/);
});

test('las órdenes se atienden de una en una y en orden', async () => {
  const { sim, est } = await crear();
  await Promise.all([sim.enviarOrden('MODO=ON'), sim.enviarOrden('MODO=OFF')]);
  assert.equal(est().modo, 'OFF');
});

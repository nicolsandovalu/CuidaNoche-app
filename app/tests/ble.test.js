import { test } from 'node:test';
import assert from 'node:assert/strict';

const enc = (s) => { const u = new TextEncoder().encode(s); return new DataView(u.buffer); };

// Dispositivo BLE falso con las tres características del protocolo.
function fakeDispositivo({ responder = true } = {}) {
  const oyentes = {};
  // Contador global: cuántas operaciones GATT hay a la vez en TODAS las características.
  const op = { enCurso: 0, max: 0, lecturasEstado: 0 };
  const medir = async (ms, fn) => {
    op.enCurso++; op.max = Math.max(op.max, op.enCurso);
    try { await new Promise((r) => setTimeout(r, ms)); return await fn(); } finally { op.enCurso--; }
  };
  const crear = (valor = '') => {
    const c = {
      valor, escrituras: [], enCurso: 0, maxSimultaneas: 0, lis: [],
      addEventListener(_, f) { c.lis.push(f); },
      removeEventListener(_, f) { c.lis = c.lis.filter((x) => x !== f); },
      emitir(texto) { for (const f of c.lis) f({ target: { value: enc(texto) } }); },
      async startNotifications() { await medir(1, () => {}); },
      async readValue() { return medir(8, () => { if (c === estado) op.lecturasEstado++; return enc(c.valor); }); },
    };
    return c;
  };
  const estado = crear('S=1;A=O;L=1;P=1;M=AUTO;H=20:31;F=OFF;E=2');
  const evento = crear();
  const orden = crear();
  orden.fallos = []; // funciones a ejecutar en los primeros intentos; si lanzan, la escritura falla
  orden.writeValueWithResponse = async (dv) => {
    const t = new TextDecoder().decode(dv);
    orden.escrituras.push(t);
    orden.enCurso++; orden.maxSimultaneas = Math.max(orden.maxSimultaneas, orden.enCurso);
    try {
      await medir(15, () => { const f = orden.fallos.shift(); if (f) f(); });
    } finally { orden.enCurso--; }
    if (responder) setTimeout(() => evento.emitir(t.startsWith('X') ? 'ERR:CLAVE' : `OK:${t}`), 10);
  };
  const chars = { '7d1c0002-5a3b-4e8f-9c2d-1b6f0a4c8e21': estado, '7d1c0003-5a3b-4e8f-9c2d-1b6f0a4c8e21': orden, '7d1c0004-5a3b-4e8f-9c2d-1b6f0a4c8e21': evento };
  const dispositivo = {
    gatt: {
      connected: false,
      async connect() { dispositivo.gatt.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: async (u) => chars[u] }) }; },
      disconnect() { dispositivo.gatt.connected = false; for (const f of oyentes.gattserverdisconnected ?? []) f(); },
    },
    addEventListener(t, f) { (oyentes[t] ??= []).push(f); },
  };
  return { dispositivo, estado, evento, orden, op };
}

async function preparar(opciones) {
  const fake = fakeDispositivo(opciones);
  let filtros;
  globalThis.window = { isSecureContext: true };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { bluetooth: { requestDevice: async (o) => { filtros = o; return fake.dispositivo; } } },
  });
  const { crearCliente } = await import('../ble.js');
  const registro = { estados: [], eventos: [], conexiones: [], avisos: [], logs: [] };
  const cliente = crearCliente({
    onEstado: (t) => registro.estados.push(t),
    onEvento: (t) => registro.eventos.push(t),
    onConexion: (c) => registro.conexiones.push(c),
    onAviso: (t) => registro.avisos.push(t),
    onLog: (t) => registro.logs.push(t),
  });
  await cliente.conectar();
  return { fake, cliente, registro, filtros };
}

test('conecta con namePrefix, pasa a conectado y lee el ESTADO completo', async () => {
  const { registro, filtros } = await preparar();
  assert.deepEqual(filtros.filters, [{ namePrefix: 'CuidaNoche' }]);
  assert.deepEqual(filtros.optionalServices, ['7d1c0001-5a3b-4e8f-9c2d-1b6f0a4c8e21']);
  assert.deepEqual(registro.conexiones, ['conectando', 'conectado']);
  assert.equal(registro.estados.at(-1), 'S=1;A=O;L=1;P=1;M=AUTO;H=20:31;F=OFF;E=2');
});

test('una notificación truncada de ESTADO se reemplaza por readValue()', async () => {
  const { fake, registro } = await preparar();
  fake.estado.valor = 'S=0;A=C;L=0;P=0;M=ON;H=21:00;F=OFF;E=2';
  fake.estado.emitir('S=0;A=C;L=0'); // truncada
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(registro.estados.at(-1), 'S=0;A=C;L=0;P=0;M=ON;H=21:00;F=OFF;E=2');
  assert.ok(!registro.estados.includes('S=0;A=C;L=0'));
});

test('enviarOrden serializa y espera OK:/ERR:', async () => {
  const { fake, cliente } = await preparar();
  const [a, b, c] = await Promise.all([
    cliente.enviarOrden('MODO=ON'),
    cliente.enviarOrden('XMAL'),
    cliente.enviarOrden('ESPERA=3'),
  ]);
  assert.deepEqual(fake.orden.escrituras, ['MODO=ON', 'XMAL', 'ESPERA=3']);
  assert.equal(fake.orden.maxSimultaneas, 1);
  assert.deepEqual(a, { ok: true, tipo: 'OK', detalle: 'MODO=ON' });
  assert.deepEqual(b, { ok: false, tipo: 'ERR', detalle: 'CLAVE' });
  assert.equal(c.ok, true);
});

test('sin respuesta en 3 s la orden falla por tiempo', { timeout: 6000 }, async () => {
  const { cliente } = await preparar({ responder: false });
  const t0 = Date.now();
  await assert.rejects(cliente.enviarOrden('MODO=ON'), /Sin respuesta/);
  const ms = Date.now() - t0;
  assert.ok(ms >= 2900 && ms < 3600, `tardó ${ms} ms`);
});

test('desconexión manual no reintenta y rechaza órdenes', async () => {
  const { cliente, registro } = await preparar();
  cliente.desconectar();
  assert.equal(registro.conexiones.at(-1), 'desconectado');
  await assert.rejects(cliente.enviarOrden('MODO=ON'), /No hay conexión/);
});

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

test('una notificación de ESTADO justo durante el envío de una orden nunca se superpone', async () => {
  const { fake, cliente, registro } = await preparar();
  fake.op.max = 0;
  const p = cliente.enviarOrden('HORARIO=ON;18:04;18:05');
  await esperar(3);                          // la escritura ya está en curso
  fake.estado.emitir('S=1;A=O;L=1');         // llega la notificación (truncada)
  fake.estado.emitir('S=1;A=O;L=1;P=1');     // y otra más
  const r = await p;
  await esperar(60);
  assert.equal(r.ok, true);
  assert.equal(fake.op.max, 1, 'hubo dos operaciones GATT simultáneas');
  assert.equal(fake.op.enCurso, 0);
  assert.ok(registro.estados.length >= 2); // la lectura se hizo después de la escritura
});

test('muchas notificaciones seguidas se fusionan en pocas lecturas de ESTADO', async () => {
  const { fake } = await preparar();
  fake.op.max = 0;
  const antes = fake.op.lecturasEstado;
  for (let i = 0; i < 10; i++) fake.estado.emitir('S=1');
  await esperar(100);
  const nuevas = fake.op.lecturasEstado - antes;
  assert.ok(nuevas >= 1 && nuevas <= 2, `${nuevas} lecturas`);
  assert.equal(fake.op.max, 1);
});

test('si la escritura falla y la conexión sigue viva, reintenta una vez a los 300 ms', async () => {
  const { fake, cliente } = await preparar();
  fake.orden.fallos.push(() => { throw new Error('GATT operation failed for unknown reason'); });
  const t0 = Date.now();
  const r = await cliente.enviarOrden('MODO=OFF');
  assert.equal(r.ok, true);
  assert.equal(fake.orden.escrituras.length, 2);
  assert.ok(Date.now() - t0 >= 280);
  assert.equal(fake.op.max, 1);
});

test('si falla dos veces con la conexión viva, informa en español sin jerga', async () => {
  const { fake, cliente } = await preparar();
  const f = () => { throw new Error('GATT operation failed for unknown reason'); };
  fake.orden.fallos.push(f, f);
  await assert.rejects(cliente.enviarOrden('MODO=OFF'), (e) => {
    assert.match(e.message, /No se pudo enviar la orden/);
    assert.doesNotMatch(e.message, /GATT/);
    return true;
  });
});

test('si se pierde la conexión al escribir, reconecta y reintenta la orden una vez', { timeout: 10000 }, async () => {
  const { fake, cliente, registro } = await preparar();
  fake.orden.fallos.push(() => { fake.dispositivo.gatt.disconnect(); throw new Error('GATT Server is disconnected.'); });
  const r = await cliente.enviarOrden('HORARIO=ON;18:04;18:05');
  assert.equal(r.ok, true);
  assert.equal(fake.orden.escrituras.length, 2);
  assert.deepEqual(registro.avisos, ['Se perdió la conexión al enviar la orden. Reintentando…']);
  assert.equal(registro.conexiones.at(-1), 'conectado');
  assert.equal(fake.op.max, 1);
});

test('si no se puede reconectar, informa el error en español', { timeout: 15000 }, async () => {
  const { fake, cliente } = await preparar();
  fake.orden.fallos.push(() => { fake.dispositivo.gatt.disconnect(); throw new Error('GATT Server is disconnected.'); });
  fake.dispositivo.gatt.connect = async () => { throw new Error('Connection attempt failed.'); };
  await assert.rejects(cliente.enviarOrden('MODO=ON'), (e) => {
    assert.match(e.message, /se perdió la conexión/);
    assert.match(e.message, /Reconectar/);
    return true;
  });
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

const enc = (s) => { const u = new TextEncoder().encode(s); return new DataView(u.buffer); };

// Dispositivo BLE falso con las tres características del protocolo.
function fakeDispositivo({ responder = true } = {}) {
  const oyentes = {};
  const crear = (valor = '') => {
    const c = {
      valor, escrituras: [], enCurso: 0, maxSimultaneas: 0, lis: [],
      addEventListener(_, f) { c.lis.push(f); },
      removeEventListener(_, f) { c.lis = c.lis.filter((x) => x !== f); },
      emitir(texto) { for (const f of c.lis) f({ target: { value: enc(texto) } }); },
      async startNotifications() {},
      async readValue() { return enc(c.valor); },
    };
    return c;
  };
  const estado = crear('S=1;A=O;L=1;P=1;M=AUTO;H=20:31;F=OFF;E=2');
  const evento = crear();
  const orden = crear();
  orden.writeValueWithResponse = async (dv) => {
    const t = new TextDecoder().decode(dv);
    orden.escrituras.push(t);
    orden.enCurso++; orden.maxSimultaneas = Math.max(orden.maxSimultaneas, orden.enCurso);
    await new Promise((r) => setTimeout(r, 5));
    orden.enCurso--;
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
  return { dispositivo, estado, evento, orden };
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
  const registro = { estados: [], eventos: [], conexiones: [] };
  const cliente = crearCliente({
    onEstado: (t) => registro.estados.push(t),
    onEvento: (t) => registro.eventos.push(t),
    onConexion: (c) => registro.conexiones.push(c),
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

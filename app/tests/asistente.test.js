import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cargarNombre, guardarNombre, cargarSaludo, guardarSaludo, AVISO_ESCUCHA,
  crearEscuchaPorNombre, retardoReinicio, MAX_FALLOS_SEGUIDOS,
} from '../asistente.js';

const memoria = () => {
  const d = new Map();
  return { getItem: (k) => (d.has(k) ? d.get(k) : null), setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k) };
};

test('nombre: por defecto Luna, se guarda limpio y se vuelve a leer', () => {
  const st = memoria();
  assert.equal(cargarNombre(st), 'Luna');
  assert.equal(guardarNombre('  Estrella!! ', st), 'Estrella');
  assert.equal(cargarNombre(st), 'Estrella');
  assert.equal(guardarNombre('   ', st), 'Luna');
  assert.equal(cargarNombre(st), 'Luna');
});

test('nombre: sin localStorage o con almacenamiento roto no falla', () => {
  const roto = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
  assert.equal(cargarNombre(roto), 'Luna');
  assert.equal(guardarNombre('Ana', roto), 'Ana');
  assert.equal(cargarNombre(null), 'Luna');
  assert.equal(cargarSaludo(roto), false);
  assert.doesNotThrow(() => guardarSaludo(true, roto));
});

test('saludo al conectar: apagado por defecto', () => {
  const st = memoria();
  assert.equal(cargarSaludo(st), false);
  guardarSaludo(true, st);
  assert.equal(cargarSaludo(st), true);
  guardarSaludo(false, st);
  assert.equal(cargarSaludo(st), false);
});

test('aviso de privacidad dice lo pedido', () => {
  assert.equal(AVISO_ESCUCHA, 'Solo funciona con la app abierta; el audio lo procesa Google mientras esté activo.');
});

test('retardoReinicio crece y tiene tope', () => {
  assert.equal(retardoReinicio(0), 300);
  assert.ok(retardoReinicio(2) > retardoReinicio(1));
  assert.equal(retardoReinicio(50), 5000);
});

// --- Escucha continua con reconocimiento y reloj falsos ---
function entorno({ conWakeLock = true, visible = true } = {}) {
  const e = { instancias: [], pendientes: [], t: 0, textos: [], estados: [], errores: [], candados: 0, liberados: 0 };
  class Rec {
    constructor() { e.instancias.push(this); this.iniciado = false; }
    start() { this.iniciado = true; this.onstart?.(); }
    abort() { this.onerror?.({ error: 'aborted' }); this.terminar(); }
    terminar() { if (!this.fin) { this.fin = true; this.onend?.(); } }
  }
  e.Rec = Rec;
  e.ultima = () => e.instancias[e.instancias.length - 1];
  e.avanzar = (ms) => {
    e.t += ms;
    for (;;) {
      const i = e.pendientes.findIndex((p) => p.en <= e.t);
      if (i < 0) break;
      const [p] = e.pendientes.splice(i, 1);
      p.f();
    }
  };
  e.doc = {
    visibilityState: visible ? 'visible' : 'hidden', oyentes: [],
    addEventListener(n, f) { this.oyentes.push(f); },
    removeEventListener(n, f) { this.oyentes = this.oyentes.filter((x) => x !== f); },
    cambiar(v) { this.visibilityState = v; this.oyentes.slice().forEach((f) => f()); },
  };
  e.wakeLock = conWakeLock ? { request: async () => { e.candados++; return { release() { e.liberados++; }, addEventListener() {} }; } } : undefined;
  e.crear = () => crearEscuchaPorNombre({
    Reconocimiento: Rec,
    onTexto: (t, c) => e.textos.push([t, c]),
    onEstado: (s) => e.estados.push(s),
    onError: (c) => e.errores.push(c),
    esperar: (f, ms) => { const p = { f, en: e.t + ms }; e.pendientes.push(p); return p; },
    cancelarEspera: (p) => { e.pendientes = e.pendientes.filter((x) => x !== p); },
    ahora: () => e.t,
    wakeLock: e.wakeLock,
    doc: e.doc,
  });
  return e;
}
const frase = (texto, confianza = 0.9) => ({ resultIndex: 0, results: [Object.assign([{ transcript: texto, confidence: confianza }], { isFinal: true })] });

test('escucha: inicia en modo continuo, entrega frases finales y muestra estado "escuchando"', () => {
  const e = entorno();
  const esc = e.crear();
  assert.equal(esc.estado(), 'apagada');
  assert.equal(esc.iniciar(), true);
  const r = e.ultima();
  assert.equal(r.continuous, true);
  assert.equal(r.lang, 'es-CL');
  assert.equal(esc.estado(), 'escuchando');
  r.onresult(frase('Luna enciende la luz', 0.8));
  assert.deepEqual(e.textos, [['Luna enciende la luz', 0.8]]);
  // resultados parciales no se entregan
  r.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'lu', confidence: 0 }], { isFinal: false })] });
  assert.equal(e.textos.length, 1);
});

test('escucha: cuando Chrome corta la sesión, se reinicia sola', () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  e.avanzar(10000);
  e.ultima().terminar(); // Chrome la cortó tras 10 s
  assert.equal(esc.estado(), 'reiniciando');
  assert.equal(e.instancias.length, 1);
  e.avanzar(300);
  assert.equal(e.instancias.length, 2);
  assert.equal(esc.estado(), 'escuchando');
  e.avanzar(10000);
  e.ultima().onerror({ error: 'no-speech' });
  e.ultima().terminar();
  e.avanzar(300);
  assert.equal(e.instancias.length, 3);
  assert.deepEqual(e.errores, []);
});

test('escucha: permiso denegado se apaga y avisa (no reintenta)', () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  e.ultima().onerror({ error: 'not-allowed' });
  e.ultima().terminar();
  assert.deepEqual(e.errores, ['not-allowed']);
  assert.equal(esc.estado(), 'apagada');
  e.avanzar(60000);
  assert.equal(e.instancias.length, 1);
});

test('escucha: cortes inmediatos repetidos la apagan con aviso en vez de buclear', () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  for (let i = 0; i < MAX_FALLOS_SEGUIDOS + 2 && esc.estaActiva(); i++) {
    e.ultima().terminar(); // corta al instante
    e.avanzar(6000);
  }
  assert.equal(esc.estaActiva(), false);
  assert.deepEqual(e.errores, ['inestable']);
  assert.ok(e.instancias.length <= MAX_FALLOS_SEGUIDOS + 1);
});

test('escucha: sin internet repetido avisa "network"', () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  for (let i = 0; i < MAX_FALLOS_SEGUIDOS + 2 && esc.estaActiva(); i++) {
    e.avanzar(5000);
    e.ultima().onerror({ error: 'network' });
    e.ultima().terminar();
    e.avanzar(6000);
  }
  assert.deepEqual(e.errores, ['network']);
});

test('escucha: pausar suelta el micrófono (no se reinicia) y reanudar lo recupera', () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  esc.pausar();
  assert.equal(esc.estado(), 'pausada');
  e.avanzar(60000);
  assert.equal(e.instancias.length, 1);
  assert.equal(esc.estaActiva(), true);
  esc.reanudar();
  e.avanzar(300);
  assert.equal(e.instancias.length, 2);
  assert.equal(esc.estado(), 'escuchando');
  assert.deepEqual(e.errores, []);
});

test('escucha: pausas propias no cuentan como fallas', () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  for (let i = 0; i < 20; i++) { esc.pausar(); esc.reanudar(); e.avanzar(300); }
  assert.deepEqual(e.errores, []);
  assert.equal(esc.estaActiva(), true);
});

test('escucha: detener apaga, libera el Wake Lock y no reinicia', () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  assert.equal(esc.tieneWakeLock(), true);
  return Promise.resolve().then(() => {
    assert.equal(e.candados, 1);
    esc.detener();
    assert.equal(esc.estado(), 'apagada');
    assert.equal(e.liberados, 1);
    e.avanzar(60000);
    assert.equal(e.instancias.length, 1);
    assert.equal(e.doc.oyentes.length, 0);
  });
});

test('escucha: con la app oculta suelta el micrófono y al volver se reactiva', async () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  await Promise.resolve();
  e.doc.cambiar('hidden');
  assert.equal(esc.estado(), 'pausada');
  assert.equal(e.liberados, 1);
  e.avanzar(60000);
  assert.equal(e.instancias.length, 1);
  e.doc.cambiar('visible');
  e.avanzar(300);
  assert.equal(e.instancias.length, 2);
  assert.equal(esc.estado(), 'escuchando');
  await Promise.resolve();
  assert.equal(e.candados, 2);
});

test('escucha: sin Wake Lock ni soporte funciona igual / avisa', () => {
  const e = entorno({ conWakeLock: false });
  const esc = e.crear();
  assert.equal(esc.tieneWakeLock(), false);
  assert.equal(esc.iniciar(), true);
  assert.equal(esc.estado(), 'escuchando');
  const sin = crearEscuchaPorNombre({ Reconocimiento: undefined, onError: (c) => e.errores.push(c), doc: e.doc });
  assert.equal(sin.soportada(), false);
  assert.equal(sin.iniciar(), false);
  assert.deepEqual(e.errores, ['no-soportado']);
});

test('escucha: iniciar dos veces no abre dos micrófonos', () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  esc.iniciar();
  assert.equal(e.instancias.length, 1);
});

test('escucha: la secuencia de estados es visible para el indicador', () => {
  const e = entorno();
  const esc = e.crear();
  esc.iniciar();
  esc.pausar();
  esc.reanudar();
  e.avanzar(300);
  esc.detener();
  assert.deepEqual(e.estados.filter((s, i, a) => s !== a[i - 1]), ['reiniciando', 'escuchando', 'pausada', 'reiniciando', 'escuchando', 'apagada']);
});

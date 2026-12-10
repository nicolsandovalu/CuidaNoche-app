// Asistente con nombre: preferencias guardadas y "escucha por nombre" (reconocimiento continuo).
// Sin DOM: todo lo del navegador entra por parámetros, así se prueba en node.
import { NOMBRE_POR_DEFECTO, limpiarNombre } from './interprete.js';

export const AVISO_ESCUCHA = 'Solo funciona con la app abierta; el audio lo procesa Google mientras esté activo.';

const CLAVE_NOMBRE = 'cuidanoche.asistente';
const CLAVE_SALUDO = 'cuidanoche.saludo';

const almacen = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** Nombre guardado (o "Luna"). */
export function cargarNombre(st = almacen()) {
  try { return limpiarNombre(st?.getItem(CLAVE_NOMBRE) ?? NOMBRE_POR_DEFECTO); } catch { return NOMBRE_POR_DEFECTO; }
}

/** Guarda el nombre ya limpio y lo devuelve (vacío → "Luna"). */
export function guardarNombre(texto, st = almacen()) {
  const n = limpiarNombre(texto);
  try { st?.setItem(CLAVE_NOMBRE, n); } catch { /* sin almacenamiento: vale solo en esta sesión */ }
  return n;
}

/** Saludo al conectar: apagado por defecto. */
export function cargarSaludo(st = almacen()) {
  try { return st?.getItem(CLAVE_SALUDO) === '1'; } catch { return false; }
}
export function guardarSaludo(activo, st = almacen()) {
  try { st?.setItem(CLAVE_SALUDO, activo ? '1' : '0'); } catch { /* ignorar */ }
}

// Errores tras los cuales reintentar no tiene sentido.
const FATALES = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported']);
export const MAX_FALLOS_SEGUIDOS = 5;
export const RETARDO_BASE_MS = 300;
export const RETARDO_MAX_MS = 5000;
const SESION_MINIMA_MS = 1500; // una sesión más corta que esto cuenta como falla (Chrome cortó de inmediato)

/** Retardo antes de reiniciar el reconocimiento: crece con las fallas seguidas. */
export const retardoReinicio = (fallos) => Math.min(RETARDO_MAX_MS, RETARDO_BASE_MS * 2 ** Math.max(0, fallos));

/**
 * Reconocimiento continuo SOLO mientras la app está abierta y visible. Chrome corta la sesión cuando
 * quiere: se reinicia sola. Pide Wake Lock para que la pantalla no se apague (si existe).
 *
 * Estados (onEstado): 'apagada' | 'escuchando' | 'pausada' | 'reiniciando'.
 * onTexto(texto, confianza) recibe cada frase final; la decisión de actuar (¿empieza con el nombre?)
 * la toma quien llama con interprete.js.
 */
export function crearEscuchaPorNombre({
  Reconocimiento = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition,
  idioma = 'es-CL',
  onTexto = () => {},
  onEstado = () => {},
  onError = () => {},
  esperar = (f, ms) => setTimeout(f, ms),
  cancelarEspera = (t) => clearTimeout(t),
  ahora = () => Date.now(),
  wakeLock = globalThis.navigator?.wakeLock,
  doc = globalThis.document,
} = {}) {
  let activa = false;
  let pausaApp = false;      // pausa pedida por la app (p. ej. mientras habla o se usa HABLAR)
  let oculta = false;        // la pantalla/app no está a la vista
  let rec = null;
  let abierta = false;
  let timer = null;
  let fallos = 0;
  let candado = null;
  let ultimoEstado = null;
  let cerradaPorNosotros = false; // abort() propio: no cuenta como falla

  const enPausa = () => pausaApp || oculta;
  const estado = () => (!activa ? 'apagada' : enPausa() ? 'pausada' : abierta ? 'escuchando' : 'reiniciando');
  function emitir() {
    const e = estado();
    if (e !== ultimoEstado) { ultimoEstado = e; onEstado(e); }
  }

  async function pedirCandado() {
    if (!wakeLock?.request || candado) return;
    try {
      candado = await wakeLock.request('screen');
      candado.addEventListener?.('release', () => { candado = null; });
    } catch { candado = null; /* sin permiso o sin soporte: seguimos sin él */ }
  }
  function soltarCandado() {
    const c = candado;
    candado = null;
    try { c?.release?.(); } catch { /* ya liberado */ }
  }

  function limpiarTimer() { if (timer !== null) { cancelarEspera(timer); timer = null; } }
  function cerrar() {
    limpiarTimer();
    const r = rec;
    if (r) { cerradaPorNosotros = true; try { r.abort(); } catch { /* ya cerrado */ } }
  }
  function programar(ms) {
    limpiarTimer();
    timer = esperar(() => { timer = null; abrir(); }, ms);
  }

  function abrir() {
    if (!activa || enPausa() || rec) return;
    let r;
    let inicio = ahora();
    let codigo = null;
    try {
      r = new Reconocimiento();
      r.lang = idioma;
      r.continuous = true;
      r.interimResults = false;
      r.maxAlternatives = 1;
      r.onstart = () => { inicio = ahora(); abierta = true; emitir(); };
      r.onresult = (ev) => {
        for (let i = ev.resultIndex ?? 0; i < (ev.results?.length ?? 0); i++) {
          const res = ev.results[i];
          if (!res?.isFinal) continue;
          const alt = res[0];
          const texto = String(alt?.transcript ?? '').trim();
          if (texto) onTexto(texto, typeof alt.confidence === 'number' ? alt.confidence : null);
        }
      };
      r.onerror = (ev) => { codigo = ev?.error ?? 'error'; };
      r.onend = () => {
        if (rec !== r) return;
        rec = null;
        abierta = false;
        const propia = cerradaPorNosotros;
        cerradaPorNosotros = false;
        if (!activa) { emitir(); return; }
        if (codigo && FATALES.has(codigo)) { const c = codigo; detener(); onError(c); return; }
        const corta = ahora() - inicio < SESION_MINIMA_MS;
        if (!propia) fallos = corta || codigo === 'network' ? fallos + 1 : 0;
        if (fallos >= MAX_FALLOS_SEGUIDOS) { detener(); onError(codigo === 'network' ? 'network' : 'inestable'); return; }
        emitir();
        if (!enPausa()) programar(retardoReinicio(fallos));
      };
      rec = r;
      r.start();
    } catch (e) {
      rec = null;
      abierta = false;
      fallos++;
      if (e?.name === 'NotAllowedError') { detener(); onError('not-allowed'); return; }
      if (fallos >= MAX_FALLOS_SEGUIDOS) { detener(); onError('inestable'); return; }
      programar(retardoReinicio(fallos));
    }
    emitir();
  }

  function alCambiarVisibilidad() {
    const oculto = doc?.visibilityState === 'hidden';
    if (oculto === oculta) return;
    oculta = oculto;
    if (!activa) return;
    if (oculta) { cerrar(); soltarCandado(); } else { pedirCandado(); fallos = 0; programar(RETARDO_BASE_MS); }
    emitir();
  }

  function iniciar() {
    if (activa) return true;
    if (!Reconocimiento) { onError('no-soportado'); return false; }
    activa = true;
    pausaApp = false;
    oculta = doc?.visibilityState === 'hidden';
    fallos = 0;
    doc?.addEventListener?.('visibilitychange', alCambiarVisibilidad);
    pedirCandado();
    emitir();
    abrir();
    return true;
  }

  function detener() {
    if (!activa && !rec) { emitir(); return; }
    activa = false;
    doc?.removeEventListener?.('visibilitychange', alCambiarVisibilidad);
    cerrar();
    rec = null;
    abierta = false;
    soltarCandado();
    emitir();
  }

  /** Pausa (p. ej. mientras la app habla o se usa el botón HABLAR): suelta el micrófono sin apagar el modo. */
  function pausar() {
    if (pausaApp) return;
    pausaApp = true;
    if (activa) { cerrar(); emitir(); }
  }
  function reanudar() {
    if (!pausaApp) return;
    pausaApp = false;
    if (activa) { emitir(); if (!rec) programar(RETARDO_BASE_MS); }
  }

  return {
    iniciar, detener, pausar, reanudar,
    estado,
    estaActiva: () => activa,
    tieneWakeLock: () => Boolean(wakeLock?.request),
    soportada: () => Boolean(Reconocimiento),
  };
}

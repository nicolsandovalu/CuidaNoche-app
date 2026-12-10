// Simulador del dispositivo CuidaNoche para el modo demo.
// Misma interfaz que crearCliente() de ble.js y mismo formato de ESTADO/EVENTO
// que docs/PROTOCOLO.md. Replica las validaciones del firmware. Sin DOM.
import { parsearEvento } from './protocolo.js';

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const dos = (n) => String(n).padStart(2, '0');
const DIA = 86400;

/**
 * ¿La hora (segundos del día) cae dentro de la franja? Inicio inclusivo, fin exclusivo;
 * puede cruzar medianoche. Sin hora sincronizada (segDia null) o sin franja: false.
 */
export function enFranja(segDia, horario) {
  if (segDia === null || !horario) return false;
  const [hi, mi] = horario.inicio.split(':').map(Number);
  const [hf, mf] = horario.fin.split(':').map(Number);
  const ini = (hi * 60 + mi) * 60;
  const fin = (hf * 60 + mf) * 60;
  return ini > fin ? segDia >= ini || segDia < fin : segDia >= ini && segDia < fin;
}

// 0 = válido, 1 = formato, 2 = rango (igual que leerHHMM del firmware).
function validarHHMM(s) {
  if (!/^\d\d:\d\d$/.test(s)) return 1;
  return Number(s.slice(0, 2)) > 23 || Number(s.slice(3)) > 59 ? 2 : 0;
}

/**
 * Callbacks como crearCliente: onEstado(texto), onEvento(texto), onConexion(estado), onLog(texto).
 * Opciones (para pruebas): reloj() en ms, latenciaMs, intervaloMs (0 = sin temporizador; usar tick()).
 */
export function crearSimulador({
  onEstado = () => {}, onEvento = () => {}, onConexion = () => {}, onLog = () => {},
  reloj = () => Date.now(), latenciaMs = 150, intervaloMs = 250,
} = {}) {
  // --- Dispositivo simulado (persiste entre conexiones, como el real) ---
  let tapado = false;            // lectura cruda: tapado = oscuro (S=1)
  let ambiente = 'C';            // confirmado tras E segundos
  let pendienteDesde = null;     // ms desde que el crudo difiere del confirmado
  let modo = 'AUTO';
  let espera = 2;
  let horario = null;            // {inicio, fin} o null (F=OFF)
  let ref = null;                // {seg, ms}: referencia de la hora sincronizada

  // --- Conexión ---
  let conectado = false;
  let intento = 0;
  let temporizador = null;
  let ultimoEmitido = null;

  const segDia = () => (ref === null ? null : (ref.seg + Math.floor((reloj() - ref.ms) / 1000)) % DIA);
  const lampara = () => modo === 'ON' || (modo === 'AUTO' && ambiente === 'O' && !enFranja(segDia(), horario));

  function estadoActual() {
    const s = segDia();
    const h = s === null ? '--:--' : `${dos(Math.floor(s / 3600))}:${dos(Math.floor((s % 3600) / 60))}`;
    const p = lampara() ? 1 : 0;
    const f = horario ? `ON,${horario.inicio},${horario.fin}` : 'OFF';
    return `S=${tapado ? 1 : 0};A=${ambiente};L=${p};P=${p};M=${modo};H=${h};F=${f};E=${espera}`;
  }

  function emitirEstado(forzar = false) {
    const t = estadoActual();
    if (!conectado || (!forzar && t === ultimoEmitido)) return;
    ultimoEmitido = t;
    onEstado(t);
  }

  // Confirmación anti-rebote: el cambio debe mantenerse `espera` segundos.
  function evaluarSensor() {
    const crudo = tapado ? 'O' : 'C';
    if (crudo === ambiente) { pendienteDesde = null; return null; }
    if (pendienteDesde === null) pendienteDesde = reloj();
    if (reloj() - pendienteDesde < espera * 1000) return null;
    ambiente = crudo;
    pendienteDesde = null;
    return crudo === 'O' ? 'CAMBIO:OSCURO' : 'CAMBIO:LUZ';
  }

  /** Avanza la lógica del dispositivo y notifica lo que cambió. Lo llama el temporizador. */
  function tick() {
    const evento = evaluarSensor();
    emitirEstado();
    if (evento && conectado) onEvento(evento);
  }

  function procesar(crudo) {
    const t = String(crudo).replace(/\s+$/, '');
    const i = t.indexOf('=');
    if (t === '' || i <= 0 || i === t.length - 1) return 'ERR:FORMATO';
    const clave = t.slice(0, i);
    const valor = t.slice(i + 1);

    if (clave === 'MODO') {
      if (!['AUTO', 'ON', 'OFF'].includes(valor)) return 'ERR:RANGO';
      modo = valor;
    } else if (clave === 'ESPERA') {
      if (!/^\d+$/.test(valor) || valor.length > 4) return 'ERR:FORMATO';
      const n = Number(valor);
      if (n < 1 || n > 30) return 'ERR:RANGO';
      if (n !== espera) { espera = n; if (pendienteDesde !== null) pendienteDesde = reloj(); }
    } else if (clave === 'HORA') {
      if (valor.length !== 8 || valor[5] !== ':' || !/^\d\d$/.test(valor.slice(6))) return 'ERR:FORMATO';
      const r = validarHHMM(valor.slice(0, 5));
      if (r === 1) return 'ERR:FORMATO';
      const sg = Number(valor.slice(6));
      if (r === 2 || sg > 59) return 'ERR:RANGO';
      ref = { seg: Number(valor.slice(0, 2)) * 3600 + Number(valor.slice(3, 5)) * 60 + sg, ms: reloj() };
    } else if (clave === 'HORARIO') {
      if (valor === 'OFF') {
        horario = null;
      } else {
        if (valor.length !== 14 || !valor.startsWith('ON;') || valor[8] !== ';') return 'ERR:FORMATO';
        const inicio = valor.slice(3, 8);
        const fin = valor.slice(9);
        const r1 = validarHHMM(inicio);
        const r2 = validarHHMM(fin);
        if (r1 === 1 || r2 === 1) return 'ERR:FORMATO';
        if (r1 === 2 || r2 === 2 || inicio === fin) return 'ERR:RANGO';
        horario = { inicio, fin };
      }
    } else {
      return 'ERR:CLAVE';
    }
    return `OK:${t}`;
  }

  function detener() {
    if (temporizador !== null) { clearInterval(temporizador); temporizador = null; }
  }

  // --- Órdenes: una a la vez, igual que ble.js ---
  let colaOrdenes = Promise.resolve();
  function enviarOrden(texto) {
    const r = colaOrdenes.then(async () => {
      if (!conectado) throw new Error('No hay conexión con el dispositivo');
      onLog(`ORDEN → ${texto}`);
      await pausa(latenciaMs);
      if (!conectado) throw new Error('Dispositivo desconectado');
      const evento = evaluarSensor();
      const respuesta = procesar(texto);
      emitirEstado();
      if (evento) onEvento(evento);
      onEvento(respuesta);
      const ev = parsearEvento(respuesta);
      return { ok: ev.tipo === 'OK', tipo: ev.tipo, detalle: ev.detalle };
    });
    colaOrdenes = r.catch(() => {});
    return r;
  }

  async function conectar() {
    if (conectado) return;
    const mio = ++intento;
    onConexion('conectando');
    await pausa(latenciaMs * 2);
    if (mio !== intento) return; // se pidió desconectar mientras tanto
    conectado = true;
    onConexion('conectado');
    evaluarSensor();
    emitirEstado(true);
    if (intervaloMs > 0) temporizador = setInterval(tick, intervaloMs);
  }

  return {
    soportado: () => true,
    hayDispositivo: () => true,
    conectar,
    reconectar: conectar,
    desconectar() {
      intento++;
      detener();
      const estabaConectado = conectado;
      conectado = false;
      ultimoEmitido = null;
      if (estabaConectado) onLog('Dispositivo desconectado');
      onConexion('desconectado');
    },
    enviarOrden,

    // --- Solo del simulador ---
    /** Tapar (true) o destapar (false) el sensor. Devuelve el nuevo valor. */
    simularSensor(valor = !tapado) {
      tapado = Boolean(valor);
      tick();
      return tapado;
    },
    sensorTapado: () => tapado,
    estadoActual,
    tick,
  };
}

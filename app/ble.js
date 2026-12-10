// Conexión Web Bluetooth (Chrome Android). Sin DOM: la interfaz recibe callbacks.
import {
  NOMBRE_BLE, UUID_SERVICIO, UUID_ESTADO, UUID_ORDEN, UUID_EVENTO, parsearEvento,
} from './protocolo.js';

const REINTENTOS = 3;
const ESPERA_OK_MS = 3000;
const decoder = new TextDecoder('utf-8');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const ESPERA_REINTENTO_MS = 300;

/** Error ya redactado en español, listo para mostrar al usuario. */
function errorAmigable(texto) {
  const e = new Error(texto);
  e.amigable = true;
  return e;
}

/** Traduce cualquier error técnico a un mensaje en español sin jerga. */
export function aEspanol(err) {
  if (err?.amigable) return err.message;
  const m = String(err?.message ?? err ?? '');
  if (/GATT|NetworkError|disconnect|not connected|out of range/i.test(m)) {
    return 'Falló la comunicación Bluetooth con el dispositivo.';
  }
  if (/cancel|NotFound|chooser/i.test(m)) return 'No se eligió ningún dispositivo.';
  return 'Ocurrió un problema inesperado con el Bluetooth.';
}

const aTexto = (dv) => decoder.decode(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));

/** {ok:true} si se puede usar Web Bluetooth; si no, {ok:false, motivo} en español. */
export function diagnosticarSoporte() {
  if (!window.isSecureContext) {
    return {
      ok: false,
      motivo: 'Esta página no está en un contexto seguro. Web Bluetooth solo funciona con HTTPS o en localhost. Ábrela desde una dirección https:// (o localhost).',
    };
  }
  if (!('bluetooth' in navigator)) {
    return {
      ok: false,
      motivo: 'Este navegador no soporta Web Bluetooth (iPhone, Safari y Firefox no lo tienen). Abre CuidaNoche con Chrome en Android.',
    };
  }
  return { ok: true };
}

/**
 * Callbacks: onEstado(texto), onEvento(texto), onConexion(estado), onLog(texto),
 * onAviso(texto) (opcional: mensajes de progreso en español, p. ej. "Reintentando…").
 * estado de conexión: 'desconectado' | 'conectando' | 'conectado'.
 */
export function crearCliente({ onEstado, onEvento, onConexion, onLog = () => {}, onAviso = () => {} }) {
  let dispositivo = null;
  let carEstado = null;
  let carOrden = null;
  let carEvento = null;
  let manual = false;      // el usuario pidió desconectar
  let ocupado = false;     // hay un intento de conexión en curso
  let sesion = 0;          // invalida lecturas/esperas de conexiones anteriores

  // --- Cola de operaciones GATT: BLE no admite dos operaciones a la vez. ---
  // Lecturas de ESTADO, escrituras en ORDEN y startNotifications pasan por aquí.
  // Si una operación falla y la conexión sigue viva, se reintenta una vez a los 300 ms
  // (sin soltar el turno, así nada se superpone). Si se perdió la conexión, el error sube.
  let colaGatt = Promise.resolve();
  const conectado = () => !!dispositivo?.gatt?.connected;
  function enGatt(fn) {
    const r = colaGatt.then(async () => {
      try {
        return await fn();
      } catch (err) {
        if (!conectado()) throw err;
        onLog('Falló una operación Bluetooth; reintentando en un momento…');
        await pausa(ESPERA_REINTENTO_MS);
        if (!conectado()) throw err;
        return fn();
      }
    });
    colaGatt = r.catch(() => {});
    return r;
  }

  // --- ESTADO: la notificación puede venir truncada; se relee completo. ---
  let leyendo = false;
  let relecturaPendiente = false;
  async function leerEstadoCompleto(valorNotificado) {
    // Fusión: si ya hay una lectura en curso o encolada, solo se pide UNA relectura más
    // (por si el estado cambió después de que empezara la actual).
    if (leyendo) { relecturaPendiente = true; return; }
    if (!carEstado) return;
    leyendo = true;
    const mia = sesion;
    try {
      do {
        relecturaPendiente = false;
        let texto;
        try {
          texto = aTexto(await enGatt(() => carEstado.readValue()));
        } catch (err) {
          if (mia !== sesion) return;
          onLog('No se pudo leer el estado completo; uso el último aviso recibido.');
          texto = valorNotificado;
        }
        if (mia !== sesion) return;
        if (texto !== undefined) onEstado(texto);
        valorNotificado = undefined;
      } while (relecturaPendiente);
    } finally {
      leyendo = false;
    }
  }

  const alNotificarEstado = (e) => leerEstadoCompleto(aTexto(e.target.value));

  // --- EVENTO: se entrega a la interfaz y resuelve la orden en espera. ---
  let enEspera = null; // {resolver, rechazar, timer}
  const alNotificarEvento = (e) => {
    const texto = aTexto(e.target.value);
    onEvento(texto);
    const ev = parsearEvento(texto);
    if (enEspera && (ev.tipo === 'OK' || ev.tipo === 'ERR')) {
      const { resolver, timer } = enEspera;
      enEspera = null;
      clearTimeout(timer);
      resolver({ ok: ev.tipo === 'OK', tipo: ev.tipo, detalle: ev.detalle });
    }
  };

  function cancelarEspera(motivo) {
    if (!enEspera) return;
    const { rechazar, timer } = enEspera;
    enEspera = null;
    clearTimeout(timer);
    rechazar(new Error(motivo));
  }

  // --- Conexión ---
  async function abrir() {
    sesion++;
    onConexion('conectando');
    carEstado?.removeEventListener('characteristicvaluechanged', alNotificarEstado);
    carEvento?.removeEventListener('characteristicvaluechanged', alNotificarEvento);

    const servidor = await dispositivo.gatt.connect();
    const servicio = await servidor.getPrimaryService(UUID_SERVICIO);
    carEstado = await servicio.getCharacteristic(UUID_ESTADO);
    carOrden = await servicio.getCharacteristic(UUID_ORDEN);
    carEvento = await servicio.getCharacteristic(UUID_EVENTO);
    carEstado.addEventListener('characteristicvaluechanged', alNotificarEstado);
    carEvento.addEventListener('characteristicvaluechanged', alNotificarEvento);
    await enGatt(() => carEstado.startNotifications());
    await enGatt(() => carEvento.startNotifications());
    onConexion('conectado');
    await leerEstadoCompleto(undefined); // estado inicial
  }

  async function intentarAbrir() {
    if (ocupado) return false;
    ocupado = true;
    try {
      await abrir();
      return true;
    } catch (err) {
      onLog(`No se pudo conectar. ${aEspanol(err)}`);
      try { dispositivo?.gatt?.disconnect(); } catch { /* ya cerrado */ }
      return false;
    } finally {
      ocupado = false;
    }
  }

  async function reintentar() {
    for (let i = 1; i <= REINTENTOS && !manual; i++) {
      onLog(`Reintento automático ${i}/${REINTENTOS}…`);
      await pausa(1000 * i);
      if (manual) break;
      if (await intentarAbrir()) return true;
    }
    onConexion('desconectado');
    return false;
  }

  /** Reconexión automática en curso (promesa de true/false), o null. */
  let reconexion = null;

  /** Vuelve a conectar para reintentar una orden. true si quedó conectado. */
  async function recuperarConexion() {
    if (manual) return false;
    if (reconexion) return reconexion;
    for (let i = 0; ocupado && i < 100; i++) await pausa(100); // intento manual en curso
    if (conectado() && carOrden) return true;
    onConexion('conectando');
    const ok = await intentarAbrir();
    if (!ok) onConexion('desconectado');
    return ok;
  }

  function alDesconectar() {
    if (ocupado) return; // la falla la maneja el intento en curso
    sesion++;
    cancelarEspera('Se perdió la conexión con el dispositivo antes de recibir su confirmación.');
    onLog('Dispositivo desconectado');
    onConexion('desconectado');
    if (!manual) {
      onConexion('conectando');
      reconexion = reintentar().finally(() => { reconexion = null; });
    }
  }

  // --- Órdenes: una a la vez, esperando OK:/ERR: del EVENTO (máx. 3 s). ---
  // Una sola escritura (con su reintento de 300 ms dentro de la cola GATT).
  async function escribirOrden(texto) {
    if (!carOrden || !conectado()) {
      const e = errorAmigable('No hay conexión con el dispositivo.');
      e.sinConexion = true;
      throw e;
    }
    const respuesta = new Promise((resolver, rechazar) => {
      const timer = setTimeout(() => {
        enEspera = null;
        rechazar(errorAmigable(`Sin respuesta del dispositivo en ${ESPERA_OK_MS / 1000} s.`));
      }, ESPERA_OK_MS);
      enEspera = { resolver, rechazar, timer };
    });
    respuesta.catch(() => {}); // evita aviso si falla la escritura antes
    try {
      onLog(`ORDEN → ${texto}`);
      await enGatt(() => carOrden.writeValueWithResponse(new TextEncoder().encode(texto)));
    } catch (err) {
      cancelarEspera('No se pudo enviar la orden.');
      const e = errorAmigable('No se pudo enviar la orden. Inténtalo de nuevo.');
      e.falloEscritura = true;
      e.causa = err;
      throw e;
    }
    return respuesta;
  }

  async function enviarConRecuperacion(texto) {
    try {
      return await escribirOrden(texto);
    } catch (err) {
      const perdida = err.sinConexion || (err.falloEscritura && !conectado());
      if (!perdida || manual) throw err;
      onAviso('Se perdió la conexión al enviar la orden. Reintentando…');
      onLog('Se perdió la conexión al enviar la orden. Reintentando…');
      if (!(await recuperarConexion())) {
        throw errorAmigable('No se pudo enviar la orden porque se perdió la conexión. Revisa que el dispositivo esté encendido y cerca, y toca Reconectar.');
      }
      return escribirOrden(texto); // un solo reintento tras reconectar
    }
  }

  let colaOrdenes = Promise.resolve();
  function enviarOrden(texto) {
    const r = colaOrdenes.then(() => enviarConRecuperacion(texto));
    colaOrdenes = r.catch(() => {});
    return r;
  }

  return {
    soportado: () => diagnosticarSoporte().ok,
    hayDispositivo: () => dispositivo !== null,

    /** Debe llamarse desde un toque del usuario: abre el selector de dispositivos. */
    async conectar() {
      if (ocupado) return;
      manual = false;
      try {
        if (!dispositivo) {
          dispositivo = await navigator.bluetooth.requestDevice({
            filters: [{ namePrefix: NOMBRE_BLE }],
            optionalServices: [UUID_SERVICIO],
          });
          dispositivo.addEventListener('gattserverdisconnected', alDesconectar);
        }
      } catch (err) {
        onLog(`Selección cancelada o fallida. ${aEspanol(err)}`);
        onConexion('desconectado');
        return;
      }
      if (!(await intentarAbrir())) onConexion('desconectado');
    },

    /** Botón Reconectar: reutiliza el dispositivo ya elegido, sin selector. */
    async reconectar() {
      if (!dispositivo) return this.conectar();
      if (ocupado) return;
      manual = false;
      if (!(await intentarAbrir())) onConexion('desconectado');
    },

    desconectar() {
      manual = true;
      cancelarEspera('Desconexión solicitada.');
      dispositivo?.gatt?.disconnect();
      onConexion('desconectado');
    },

    enviarOrden,
  };
}

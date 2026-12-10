// Conexión Web Bluetooth (Chrome Android). Sin DOM: la interfaz recibe callbacks.
import {
  NOMBRE_BLE, UUID_SERVICIO, UUID_ESTADO, UUID_ORDEN, UUID_EVENTO, parsearEvento,
} from './protocolo.js';

const REINTENTOS = 3;
const ESPERA_OK_MS = 3000;
const decoder = new TextDecoder('utf-8');
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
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
 * Callbacks: onEstado(texto), onEvento(texto), onConexion(estado), onLog(texto).
 * estado de conexión: 'desconectado' | 'conectando' | 'conectado'.
 */
export function crearCliente({ onEstado, onEvento, onConexion, onLog = () => {} }) {
  let dispositivo = null;
  let carEstado = null;
  let carOrden = null;
  let carEvento = null;
  let manual = false;      // el usuario pidió desconectar
  let ocupado = false;     // hay un intento de conexión en curso
  let sesion = 0;          // invalida lecturas/esperas de conexiones anteriores

  // --- Cola de operaciones GATT: BLE no admite dos operaciones a la vez. ---
  let colaGatt = Promise.resolve();
  function enGatt(fn) {
    const r = colaGatt.then(fn);
    colaGatt = r.catch(() => {});
    return r;
  }

  // --- ESTADO: la notificación puede venir truncada; se relee completo. ---
  let leyendo = false;
  let relecturaPendiente = false;
  async function leerEstadoCompleto(valorNotificado) {
    if (leyendo) { relecturaPendiente = true; return; }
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
          onLog(`readValue(ESTADO) falló: ${err.message}; uso la notificación`);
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
    colaGatt = Promise.resolve();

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
      onLog(`No se pudo conectar: ${err.message}`);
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
      if (await intentarAbrir()) return;
    }
    onConexion('desconectado');
  }

  function alDesconectar() {
    if (ocupado) return; // la falla la maneja el intento en curso
    sesion++;
    cancelarEspera('Dispositivo desconectado');
    onLog('Dispositivo desconectado');
    onConexion('desconectado');
    if (!manual) {
      onConexion('conectando');
      reintentar();
    }
  }

  // --- Órdenes: una a la vez, esperando OK:/ERR: del EVENTO (máx. 3 s). ---
  let colaOrdenes = Promise.resolve();
  function enviarOrden(texto) {
    const r = colaOrdenes.then(async () => {
      if (!carOrden || !dispositivo?.gatt?.connected) throw new Error('No hay conexión con el dispositivo');
      const respuesta = new Promise((resolver, rechazar) => {
        const timer = setTimeout(() => {
          enEspera = null;
          rechazar(new Error(`Sin respuesta del dispositivo en ${ESPERA_OK_MS / 1000} s`));
        }, ESPERA_OK_MS);
        enEspera = { resolver, rechazar, timer };
      });
      respuesta.catch(() => {}); // evita aviso si falla la escritura antes
      try {
        onLog(`ORDEN → ${texto}`);
        await enGatt(() => carOrden.writeValueWithResponse(new TextEncoder().encode(texto)));
      } catch (err) {
        cancelarEspera(err.message);
        throw err;
      }
      return respuesta;
    });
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
        onLog(`Selección cancelada o fallida: ${err.message}`);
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
      cancelarEspera('Desconexión solicitada');
      dispositivo?.gatt?.disconnect();
      onConexion('desconectado');
    },

    enviarOrden,
  };
}

// Contrato con el firmware (ver docs/PROTOCOLO.md).
// Módulo puro: sin BLE ni DOM. Funciona en el navegador y en node.

export const NOMBRE_BLE = 'CuidaNoche';
export const UUID_SERVICIO = '7d1c0001-5a3b-4e8f-9c2d-1b6f0a4c8e21';
export const UUID_ESTADO = '7d1c0002-5a3b-4e8f-9c2d-1b6f0a4c8e21';
export const UUID_ORDEN = '7d1c0003-5a3b-4e8f-9c2d-1b6f0a4c8e21';
export const UUID_EVENTO = '7d1c0004-5a3b-4e8f-9c2d-1b6f0a4c8e21';

const MODOS = ['AUTO', 'ON', 'OFF'];
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const bit = (v) => (v === '1' ? true : v === '0' ? false : null);

function parsearHorario(v) {
  if (v === 'OFF') return { activo: false, inicio: null, fin: null };
  const [on, inicio, fin, resto] = String(v ?? '').split(',');
  if (on === 'ON' && resto === undefined && RE_HORA.test(inicio ?? '') && RE_HORA.test(fin ?? '')) {
    return { activo: true, inicio, fin };
  }
  return null; // ausente, truncado o inválido
}

/**
 * Parsea ESTADO, p. ej. "S=1;A=O;L=1;P=1;M=AUTO;H=20:31;F=ON,23:00,06:00;E=2".
 * Nunca lanza. Un campo ausente, truncado o inválido queda en null.
 * Devuelve siempre un objeto:
 * {
 *   sensorOscuro: bool|null,            // S
 *   ambiente: 'OSCURO'|'CLARO'|null,    // A
 *   led: bool|null,                     // L
 *   lampara: bool|null,                 // P
 *   modo: 'AUTO'|'ON'|'OFF'|null,       // M
 *   hora: 'HH:MM'|null,                 // H (null si no hay dato o "--:--")
 *   horaSincronizada: bool|null,        // false si H=--:--
 *   horario: {activo, inicio, fin}|null,// F
 *   espera: 1..30|null,                 // E
 *   completo: bool                      // true si los 8 campos son válidos
 * }
 */
export function parsearEstado(texto) {
  const campos = {};
  if (typeof texto === 'string') {
    for (const par of texto.trim().split(';')) {
      const i = par.indexOf('=');
      if (i > 0) campos[par.slice(0, i)] = par.slice(i + 1);
    }
  }

  const ambiente = campos.A === 'O' ? 'OSCURO' : campos.A === 'C' ? 'CLARO' : null;
  const modo = MODOS.includes(campos.M) ? campos.M : null;

  let hora = null;
  let horaSincronizada = null;
  if (campos.H === '--:--') horaSincronizada = false;
  else if (RE_HORA.test(campos.H ?? '')) { hora = campos.H; horaSincronizada = true; }

  const n = /^\d{1,2}$/.test(campos.E ?? '') ? Number(campos.E) : NaN;
  const espera = n >= 1 && n <= 30 ? n : null;

  const estado = {
    sensorOscuro: bit(campos.S),
    ambiente,
    led: bit(campos.L),
    lampara: bit(campos.P),
    modo,
    hora,
    horaSincronizada,
    horario: parsearHorario(campos.F),
    espera,
  };
  // `hora` es null legítimamente si H=--:--, así que se valida con horaSincronizada.
  const { hora: _h, ...resto } = estado;
  estado.completo = Object.values(resto).every((v) => v !== null);
  return estado;
}

/**
 * Parsea EVENTO: 'OK:<orden>', 'ERR:<motivo>', 'CAMBIO:<OSCURO|LUZ>'.
 * Nunca lanza. Devuelve {tipo, detalle}; tipo es 'OK' | 'ERR' | 'CAMBIO' |
 * 'DESCONOCIDO' (vacío, truncado o no reconocido; detalle = texto recibido).
 */
export function parsearEvento(texto) {
  const t = typeof texto === 'string' ? texto.trim() : '';
  const i = t.indexOf(':');
  if (i > 0) {
    const tipo = t.slice(0, i);
    if (tipo === 'OK' || tipo === 'ERR' || tipo === 'CAMBIO') return { tipo, detalle: t.slice(i + 1) };
  }
  return { tipo: 'DESCONOCIDO', detalle: t };
}

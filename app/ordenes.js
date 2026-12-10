// Construcción y validación de órdenes (puro: sin DOM ni BLE). Ver docs/PROTOCOLO.md §4.2.

export const ESPERA_MIN = 1;
export const ESPERA_MAX = 30;
export const MODOS = ['AUTO', 'ON', 'OFF'];

const dos = (n) => String(n).padStart(2, '0');
const RE_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const RE_HHMMSS = /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;

export const ordenModo = (modo) => (MODOS.includes(modo) ? `MODO=${modo}` : null);

/** HORA=HH:MM:SS con la hora local del Date dado. */
export function ordenHora(fecha = new Date()) {
  return `HORA=${dos(fecha.getHours())}:${dos(fecha.getMinutes())}:${dos(fecha.getSeconds())}`;
}

/** Acepta "HH:MM" o "HH:MM:SS" (lo que entrega un input type=time). null si es inválida. */
export function ordenHoraTexto(valor) {
  const v = RE_HHMM.test(valor ?? '') ? `${valor}:00` : valor;
  return RE_HHMMSS.test(v ?? '') ? `HORA=${v}` : null;
}

/** {ok:true, orden} o {ok:false, error} (error en español, para mostrar). */
export function ordenEspera(n) {
  if (!Number.isInteger(n) || n < ESPERA_MIN || n > ESPERA_MAX) {
    return { ok: false, error: `La espera debe estar entre ${ESPERA_MIN} y ${ESPERA_MAX} segundos.` };
  }
  return { ok: true, orden: `ESPERA=${n}` };
}

/** {ok:true, orden} o {ok:false, error}. Si no está activo, envía HORARIO=OFF sin validar horas. */
export function ordenHorario({ activo, inicio, fin }) {
  if (!activo) return { ok: true, orden: 'HORARIO=OFF' };
  if (!RE_HHMM.test(inicio ?? '') || !RE_HHMM.test(fin ?? '')) {
    return { ok: false, error: 'Elige la hora de inicio y la de fin.' };
  }
  if (inicio === fin) return { ok: false, error: 'El inicio y el fin no pueden ser iguales.' };
  return { ok: true, orden: `HORARIO=ON;${inicio};${fin}` };
}

const ERRORES = {
  RANGO: 'valor fuera de rango',
  FORMATO: 'formato inválido',
  CLAVE: 'orden no reconocida',
};

/** Traduce el motivo de ERR:<motivo> (p. ej. "RANGO"). */
export function traducirError(motivo) {
  return ERRORES[motivo] ?? (motivo ? `error del dispositivo (${motivo})` : 'error desconocido');
}

// Historial de cambios de ambiente. Lógica pura: el almacenamiento se inyecta
// (por defecto localStorage) y cualquier fallo se degrada a "sin historial".

export const MAX_ENTRADAS = 200;
export const CLAVE_HISTORIAL = 'cuidanoche.historial';
export const CLAVE_ULTIMA_CONEXION = 'cuidanoche.ultimaConexion';

const TIPOS = ['OSCURO', 'LUZ'];

function entradaValida(e) {
  return e && typeof e === 'object' && TIPOS.includes(e.tipo) && Number.isFinite(e.ts);
}

/** Convierte el JSON guardado en lista válida; datos corruptos -> []. */
export function parsear(json) {
  if (typeof json !== 'string') return [];
  try {
    const datos = JSON.parse(json);
    if (!Array.isArray(datos)) return [];
    return datos.filter(entradaValida).map((e) => ({ tipo: e.tipo, ts: e.ts })).slice(-MAX_ENTRADAS);
  } catch {
    return [];
  }
}

/** Devuelve una lista nueva (más antigua primero) con la entrada agregada y el tope aplicado. */
export function agregar(lista, tipo, ts) {
  if (!TIPOS.includes(tipo) || !Number.isFinite(ts)) return lista;
  return [...lista, { tipo, ts }].slice(-MAX_ENTRADAS);
}

function almacen(storage) {
  if (storage) return storage;
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function cargar(storage) {
  try {
    return parsear(almacen(storage)?.getItem(CLAVE_HISTORIAL));
  } catch {
    return [];
  }
}

/** true si se pudo guardar. */
export function guardar(lista, storage) {
  try {
    const s = almacen(storage);
    if (!s) return false;
    s.setItem(CLAVE_HISTORIAL, JSON.stringify(lista));
    return true;
  } catch {
    return false;
  }
}

export function borrar(storage) {
  try {
    almacen(storage)?.removeItem(CLAVE_HISTORIAL);
    return true;
  } catch {
    return false;
  }
}

export function cargarUltimaConexion(storage) {
  try {
    const n = Number(almacen(storage)?.getItem(CLAVE_ULTIMA_CONEXION));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export function guardarUltimaConexion(ts, storage) {
  try {
    almacen(storage)?.setItem(CLAVE_ULTIMA_CONEXION, String(ts));
    return true;
  } catch {
    return false;
  }
}

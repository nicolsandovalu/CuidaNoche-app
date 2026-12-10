// Intérprete de frases en español (PURO: sin DOM, sin BLE, sin APIs del navegador).
// Reutilizable con cualquier micrófono/parlante: entra texto, sale {intencion, orden, respuesta}.
//
// SEGURIDAD: `orden` solo puede ser uno de los valores de ORDENES (lista cerrada) o null.
// Nunca se copia texto del usuario a la orden. Ante negación o ambigüedad no se ejecuta nada.

export const INTENCIONES = Object.freeze({
  LUZ_ON: 'LUZ_ON',
  LUZ_OFF: 'LUZ_OFF',
  MODO_AUTO: 'MODO_AUTO',
  ESTADO: 'ESTADO',
  AYUDA: 'AYUDA',
  SALUDO: 'SALUDO',
  LLAMADO: 'LLAMADO',       // solo dijo el nombre: "Luna"
  SIN_NOMBRE: 'SIN_NOMBRE', // modo "escucha por nombre": la frase no empezó con el nombre → se ignora en silencio
  // Sin orden: no se entendió o no es seguro ejecutar.
  NEGACION: 'NEGACION',
  AMBIGUO: 'AMBIGUO',
  DESCONOCIDO: 'DESCONOCIDO',
  VACIO: 'VACIO',
});

/** Lista cerrada: única fuente de órdenes que la voz puede enviar. */
export const ORDENES = Object.freeze({
  LUZ_ON: 'MODO=ON',
  LUZ_OFF: 'MODO=OFF',
  MODO_AUTO: 'MODO=AUTO',
});

/**
 * Respuestas amables, 2-3 variantes por situación. Tono cálido y simple, tratando de "usted".
 * `{nombre}` se reemplaza por el nombre del asistente. Las confirmaciones SOLO se dicen
 * después del OK del dispositivo.
 */
export const RESPUESTAS = Object.freeze({
  LUZ_ON: ['Listo, ya encendí la luz.', 'Con gusto, la luz ya está encendida.', 'Hecho, la luz quedó encendida.'],
  LUZ_OFF: ['Listo, ya apagué la luz.', 'Con gusto, la luz ya está apagada.', 'Hecho, la luz quedó apagada.'],
  MODO_AUTO: ['Listo, la luz queda en automático.', 'Con gusto, ahora la luz se enciende sola cuando oscurece.',
    'Hecho, puse la luz en modo automático.'],
  NO_ENTENDI: ['Perdón, no le entendí. ¿Puede repetirlo?', 'Disculpe, no alcancé a entender. ¿Me lo repite, por favor?',
    'No le entendí bien. ¿Puede decirlo otra vez?'],
  REPETIR: ['No estoy segura de haber entendido bien. ¿Puede repetirlo?', 'Prefiero no equivocarme. ¿Me lo repite, por favor?'],
  NEGACION: ['No hice nada, porque no me quedó claro. ¿Qué necesita? Dígame, por ejemplo: enciende la luz.',
    'Por si acaso, no hice ningún cambio. Dígame la orden sin decir "no".'],
  AMBIGUO: ['Me pidió dos cosas distintas, así que no hice nada. ¿Me dice una sola, por favor?',
    'No quise equivocarme y no cambié nada. Pídame una sola cosa a la vez.'],
  SIN_CONEXION: ['No encuentro la lámpara. Acerque el celular y toque Conectar.',
    'No tengo conexión con la lámpara. Acerque el celular y toque Conectar.'],
  FALLO: ['Perdón, no pude hacerlo. Intente de nuevo en un momento.', 'Disculpe, la lámpara no respondió. ¿Probamos otra vez?'],
  AYUDA: ['Puede decirme: enciende la luz, apaga la luz, o modo automático. También puede preguntar si la luz está encendida.',
    'Dígame, por ejemplo: enciende la luz, apaga la luz o modo automático.'],
  SALUDO: ['Hola, soy {nombre}. Dígame qué necesita.', 'Hola, aquí estoy. ¿Prendo o apago la luz?'],
  LLAMADO: ['Dígame, ¿qué necesita?', 'Aquí estoy. ¿En qué le ayudo?'],
  SALUDO_CONEXION: ['Hola, soy {nombre}. Dígame qué necesita.', 'Hola, soy {nombre}. Ya estoy lista para ayudarle.'],
  VACIO: ['No escuché nada. ¿Puede repetirlo?', 'No alcancé a escucharle. ¿Me lo repite?'],
  PRUEBA_VOZ: ['Hola, soy {nombre}. Así sueno cuando le hablo.'],
});

/** Confirmaciones (primera variante de cada una; para pruebas y compatibilidad). */
export const CONFIRMACIONES = Object.freeze({
  LUZ_ON: RESPUESTAS.LUZ_ON[0],
  LUZ_OFF: RESPUESTAS.LUZ_OFF[0],
  MODO_AUTO: RESPUESTAS.MODO_AUTO[0],
});

export const RESPUESTA_FALLO = RESPUESTAS.FALLO[0];

export const NOMBRE_POR_DEFECTO = 'Luna';

/**
 * Elige una variante al azar de RESPUESTAS[clave] y pone el nombre. `azar` es inyectable (0 ≤ x < 1).
 * Evita repetir `anterior` cuando hay más de una variante.
 */
export function respuestaDe(clave, { nombre = NOMBRE_POR_DEFECTO, azar = Math.random, anterior = null } = {}) {
  const lista = RESPUESTAS[clave] ?? RESPUESTAS.NO_ENTENDI;
  let opciones = lista;
  if (anterior && lista.length > 1) opciones = lista.filter((t) => t.replace('{nombre}', nombre) !== anterior);
  const i = Math.min(opciones.length - 1, Math.floor(azar() * opciones.length));
  return opciones[i].replaceAll('{nombre}', nombre);
}

/** Ejemplos para mostrar en pantalla ("Qué puedo decir"). */
export const AYUDA_COMANDOS = Object.freeze([
  { frase: '“Enciende la luz”', efecto: 'La luz queda encendida' },
  { frase: '“Apaga la luz”', efecto: 'La luz queda apagada' },
  { frase: '“Modo automático”', efecto: 'La luz se enciende sola cuando oscurece' },
  { frase: '“¿Está encendida la luz?”', efecto: 'Le cuento cómo está la luz' },
  { frase: '“¿Qué puedo decir?”', efecto: 'Le recuerdo estas órdenes' },
]);

/** Minúsculas, sin tildes ni signos, espacios simples. "¿Está PRENDIDA?" → "esta prendida". */
export function normalizar(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // tildes y diéresis (ñ queda como n, irrelevante aquí)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NEGACIONES = new Set(['no', 'nunca', 'jamas', 'tampoco', 'ni']);
const RE_ON = /^(prend(e|er|a|as|ela|elo|eme|ame)|enciend(e|a|as|ela|elo|eme)|encend(er|eme|ela|elo)|ilumin(a|ar|e|es|ame|eme))$/;
const RE_OFF = /^apag(a|ue|ues|ar|ala|alo|ame|uela|uelo|ueme)$/;
const RE_CORTAR = /^cort(a|ar|e|es)$/;
const ESTADOS_LUZ = new Set(['prendida', 'prendido', 'encendida', 'encendido', 'apagada', 'apagado']);

function detectarControl(tokens) {
  const encontrados = new Set();
  tokens.forEach((t, i) => {
    if (RE_ON.test(t)) encontrados.add('LUZ_ON');
    else if (RE_OFF.test(t)) encontrados.add('LUZ_OFF');
    else if (RE_CORTAR.test(t) && tokens.slice(i + 1, i + 4).includes('luz')) encontrados.add('LUZ_OFF');
    else if (t === 'automatico' || t === 'automatica' || t === 'auto') encontrados.add('MODO_AUTO');
  });
  return [...encontrados];
}

function esConsultaEstado(tokens) {
  const tiene = (p) => tokens.includes(p);
  if (tiene('esta') && tokens.some((t) => ESTADOS_LUZ.has(t))) return true;
  if (tiene('esta') && tiene('luz')) return true;           // "cómo está la luz"
  if (tiene('estado')) return true;
  return false;
}

function esAyuda(tokens, texto) {
  return tokens.includes('ayuda') || tokens.includes('comandos')
    || /\bque (puedo|puedes|se puede) (decir|hacer)\b/.test(texto)
    || /\bque (comandos|ordenes)\b/.test(texto)
    || /\bcomo (te uso|funciona)\b/.test(texto);
}

function esSaludo(tokens, texto) {
  return ['hola', 'holi', 'buenas', 'buenos'].some((s) => tokens.includes(s))
    || /\bcomo estas\b/.test(texto) || /\bque tal\b/.test(texto);
}

/** Respuesta hablada con el estado del dispositivo. `estado` = {led, modo} (como parsearEstado) o null. */
export function respuestaEstado(estado) {
  if (!estado || estado.led === null || estado.led === undefined) {
    return 'Todavía no tengo datos de la luz. Revise que la lámpara esté conectada.';
  }
  const luz = estado.led ? 'La luz está encendida' : 'La luz está apagada';
  const modos = { AUTO: ', en modo automático', ON: ', fija en encendido', OFF: ', fija en apagado' };
  return `${luz}${modos[estado.modo] ?? ''}.`;
}

// --- Nombre del asistente ---
const MULETILLAS = new Set(['oye', 'hey', 'ey', 'ok', 'okay', 'hola', 'buenas', 'buenos', 'dias', 'tardes', 'noches',
  'disculpa', 'perdon', 'por', 'favor']);
const MAX_MULETILLAS = 3;

/** Nombre limpio para guardar: sin signos raros, máx. 20 caracteres; vacío → "Luna". */
export function limpiarNombre(texto) {
  const n = String(texto ?? '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20).trim();
  return n === '' ? NOMBRE_POR_DEFECTO : n;
}

/** Cómo puede transcribir el reconocimiento un nombre (tokens normalizados). fuertes: seguras; debiles: solo con orden válida. */
function variantesNombre(nombre) {
  const base = normalizar(limpiarNombre(nombre)).split(' ');
  const fuertes = [base];
  const ultimo = base[base.length - 1];
  if (!ultimo.endsWith('s')) fuertes.push([...base.slice(0, -1), `${ultimo}s`]);
  const debiles = [];
  if (base.length === 1 && ultimo.length >= 4) debiles.push([ultimo.slice(1)]); // "luna" → "una"
  return { fuertes, debiles };
}

const empiezaCon = (tokens, pref) => pref.every((t, i) => tokens[i] === t);

/**
 * Si la frase empieza con el nombre ("Luna, prende la luz", "Oye Luna apaga"), lo quita.
 * @returns {{dicho: boolean, debil: boolean, resto: string}}  resto = frase sin la muletilla ni el nombre
 *  (normalizada). debil=true: coincidió solo con una variante dudosa (p. ej. "una").
 */
export function quitarNombre(texto, nombre = NOMBRE_POR_DEFECTO) {
  const tokens = normalizar(texto).split(' ').filter(Boolean);
  const { fuertes, debiles } = variantesNombre(nombre);
  let ini = 0;
  while (ini < tokens.length && ini < MAX_MULETILLAS && MULETILLAS.has(tokens[ini])) ini++;
  // Probar con 0..ini muletillas saltadas (el nombre puede ser también una palabra de MULETILLAS, rarísimo).
  for (let k = ini; k >= 0; k--) {
    const resto = tokens.slice(k);
    for (const v of fuertes) if (empiezaCon(resto, v)) return { dicho: true, debil: false, resto: resto.slice(v.length).join(' ') };
    for (const v of debiles) if (empiezaCon(resto, v)) return { dicho: true, debil: true, resto: resto.slice(v.length).join(' ') };
  }
  return { dicho: false, debil: false, resto: tokens.join(' ') };
}

const sin = (intencion, clave, opts, extra = {}) => ({
  intencion, orden: null, respuesta: clave ? respuestaDe(clave, opts) : '', ...extra,
});

function interpretarNormalizado(norm, estado, opts) {
  if (norm === '') return sin('VACIO', 'VACIO', opts);
  const tokens = norm.split(' ');

  const control = detectarControl(tokens);
  const hayNegacion = tokens.some((t) => NEGACIONES.has(t));

  if (control.length > 0 && hayNegacion) return sin('NEGACION', 'NEGACION', opts);
  if (control.length > 1) return sin('AMBIGUO', 'AMBIGUO', opts);
  if (control.length === 1) {
    const intencion = control[0];
    // `respuesta` es la CONFIRMACIÓN: quien llama solo debe decirla después del OK del dispositivo.
    return { intencion, orden: ORDENES[intencion], respuesta: respuestaDe(intencion, opts) };
  }
  if (esConsultaEstado(tokens)) return sin('ESTADO', null, opts, { respuesta: respuestaEstado(estado) });
  if (esAyuda(tokens, norm)) return sin('AYUDA', 'AYUDA', opts);
  if (esSaludo(tokens, norm)) return sin('SALUDO', 'SALUDO', opts);
  return sin('DESCONOCIDO', 'NO_ENTENDI', opts);
}

/**
 * Interpreta una frase. `estado` (opcional) solo sirve para responder consultas de estado.
 * opciones: { nombre, exigirNombre, azar }
 *  - nombre: nombre del asistente (por defecto "Luna"); si la frase empieza con él, se quita.
 *  - exigirNombre: modo "escucha por nombre": sin el nombre al inicio → intención SIN_NOMBRE (se ignora).
 *  - azar: función 0..1 para elegir variantes de respuesta (inyectable en pruebas).
 * @returns {{intencion: string, orden: string|null, respuesta: string, nombreDicho: boolean}}
 */
export function interpretar(texto, estado = null, { nombre = NOMBRE_POR_DEFECTO, exigirNombre = false, azar = Math.random, anterior = null } = {}) {
  const opts = { nombre: limpiarNombre(nombre), azar, anterior };
  const completo = normalizar(texto);
  const q = quitarNombre(texto, opts.nombre);

  if (!q.dicho) {
    if (exigirNombre) return sin('SIN_NOMBRE', null, opts, { nombreDicho: false });
    return { ...interpretarNormalizado(completo, estado, opts), nombreDicho: false };
  }
  if (q.debil) {
    // "una" suena como "Luna" pero también es una palabra común: solo vale si lo que sigue es una orden válida.
    const r = interpretarNormalizado(q.resto, estado, opts);
    if (r.orden) return { ...r, nombreDicho: true };
    if (exigirNombre) return sin('SIN_NOMBRE', null, opts, { nombreDicho: false });
    return { ...interpretarNormalizado(completo, estado, opts), nombreDicho: false };
  }
  if (q.resto === '') return sin('LLAMADO', 'LLAMADO', opts, { nombreDicho: true });
  return { ...interpretarNormalizado(q.resto, estado, opts), nombreDicho: true };
}

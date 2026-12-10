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

/** Texto que se dice cuando el dispositivo confirma (OK). */
export const CONFIRMACIONES = Object.freeze({
  LUZ_ON: 'Listo, luz encendida.',
  LUZ_OFF: 'Listo, luz apagada.',
  MODO_AUTO: 'Listo, modo automático.',
});

export const RESPUESTA_FALLO = 'No pude hacerlo.';

/** Ejemplos para mostrar en pantalla ("Qué puedo decir"). */
export const AYUDA_COMANDOS = Object.freeze([
  { frase: '“Prende la luz”', efecto: 'Luz encendida (modo ON)' },
  { frase: '“Apaga la luz”', efecto: 'Luz apagada (modo OFF)' },
  { frase: '“Modo automático”', efecto: 'La luz vuelve a depender del sensor' },
  { frase: '“¿Está prendida la luz?”', efecto: 'Te dice el estado actual' },
  { frase: '“¿Qué puedo decir?”', efecto: 'Muestra esta ayuda' },
]);

const TEXTO_AYUDA = 'Puedes decir: prende la luz, apaga la luz, modo automático, o pregunta si está prendida.';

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
    return 'Todavía no tengo datos de la luz. Revisa la conexión.';
  }
  const luz = estado.led ? 'La luz está encendida' : 'La luz está apagada';
  const modos = { AUTO: ', en modo automático', ON: ', en modo encendido fijo', OFF: ', en modo apagado fijo' };
  return `${luz}${modos[estado.modo] ?? ''}.`;
}

const sin = (intencion, respuesta) => ({ intencion, orden: null, respuesta });

/**
 * Interpreta una frase. `estado` (opcional) solo sirve para responder consultas de estado.
 * @returns {{intencion: string, orden: string|null, respuesta: string}}
 */
export function interpretar(texto, estado = null) {
  const norm = normalizar(texto);
  if (norm === '') return sin('VACIO', 'No escuché nada. Intenta de nuevo.');
  const tokens = norm.split(' ');

  const control = detectarControl(tokens);
  const hayNegacion = tokens.some((t) => NEGACIONES.has(t));

  if (control.length > 0 && hayNegacion) {
    return sin('NEGACION', 'No ejecuté nada porque dijiste "no". Repite la orden sin negación.');
  }
  if (control.length > 1) {
    return sin('AMBIGUO', 'Dijiste cosas distintas a la vez, no ejecuté nada. Repite una sola orden.');
  }
  if (control.length === 1) {
    const intencion = control[0];
    return { intencion, orden: ORDENES[intencion], respuesta: CONFIRMACIONES[intencion] };
  }
  if (esConsultaEstado(tokens)) return sin('ESTADO', respuestaEstado(estado));
  if (esAyuda(tokens, norm)) return sin('AYUDA', TEXTO_AYUDA);
  if (esSaludo(tokens, norm)) return sin('SALUDO', 'Hola, soy CuidaNoche. Dime si prendo o apago la luz.');
  return sin('DESCONOCIDO', 'No entendí. Di por ejemplo: prende la luz.');
}

// Voz en el navegador: reconocimiento (un enunciado por pulsación) y síntesis.
// Solo habla con APIs del navegador; la lógica de frases vive en interprete.js.

export const IDIOMA = 'es-CL';
export const CONFIANZA_MIN = 0.6;

const MENSAJES_ERROR = {
  'not-allowed': 'No tengo permiso para usar el micrófono. Permítelo en el candado de la barra de direcciones y vuelve a intentar.',
  'service-not-allowed': 'El navegador bloqueó el reconocimiento de voz. Revisa los permisos del micrófono.',
  'no-speech': 'No escuché nada. Pulsa el micrófono y habla de nuevo.',
  'audio-capture': 'No encuentro un micrófono. Revisa que esté conectado.',
  network: 'Sin internet: el reconocimiento de voz de Chrome necesita conexión.',
  'language-not-supported': 'Este navegador no entiende español de Chile. Prueba con otro navegador.',
  'insecure': 'La voz solo funciona en una página segura (https o localhost).',
  'no-soportado': 'Este navegador no permite control por voz. Usa Chrome o Edge, o los botones.',
};

/** Mensaje amigable para un código de error del reconocimiento. null = no mostrar nada (p. ej. cancelado). */
export function mensajeErrorVoz(codigo) {
  if (codigo === 'aborted') return null;
  return MENSAJES_ERROR[codigo] ?? `No pude usar la voz (${codigo ?? 'error desconocido'}).`;
}

// --- Elección de voz (PURA: recibe la lista de voces, no toca el navegador) ---
export const IDIOMAS_PREFERIDOS = ['es-cl', 'es-mx', 'es-us', 'es-es'];
export const NOMBRES_PREFERIDOS = ['catalina', 'helena', 'laura', 'sabina', 'dalia', 'elena', 'paulina', 'monica',
  'lucia', 'paloma', 'camila', 'mariana', 'google espanol'];
export const NOMBRES_DESCARTADOS = ['pablo', 'raul', 'jorge', 'diego', 'enrique', 'lorenzo', 'juan', 'carlos',
  'alvaro', 'andres'];
export const TONO_NORMAL = Object.freeze({ pitch: 1, rate: 1 });
export const TONO_RESPALDO = Object.freeze({ pitch: 1.15, rate: 0.95 });

const sinTildes = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const idioma = (vz) => String(vz.lang ?? '').replace('_', '-').toLowerCase();
const esEspanol = (vz) => /^es(-|$)/.test(idioma(vz));
const tieneNombre = (vz, lista) => {
  const n = sinTildes(vz.name);
  return lista.some((p) => new RegExp(`(^|[^a-z])${p}([^a-z]|$)`).test(n));
};
const posIdioma = (vz) => {
  const i = IDIOMAS_PREFERIDOS.indexOf(idioma(vz));
  return i === -1 ? IDIOMAS_PREFERIDOS.length : i;
};

/** Voces en español ordenadas de mejor a peor (preferidas, luego resto, descartadas al final). */
export function listarVocesEs(voces) {
  const rango = (vz) => (tieneNombre(vz, NOMBRES_DESCARTADOS) ? 2 : tieneNombre(vz, NOMBRES_PREFERIDOS) ? 0 : 1);
  return (voces ?? []).filter(esEspanol)
    .map((vz, i) => ({ vz, i }))
    .sort((a, b) => rango(a.vz) - rango(b.vz) || posIdioma(a.vz) - posIdioma(b.vz) || a.i - b.i)
    .map((x) => x.vz);
}

/**
 * Elige automáticamente una voz femenina en español.
 * @returns {{voz: object|null, preferida: boolean, pitch: number, rate: number}}
 *  preferida=false → respaldo (cualquier voz en español, con tono más alto).
 */
export function elegirVozFemenina(voces) {
  const es = (voces ?? []).filter(esEspanol);
  const validas = es.filter((vz) => !tieneNombre(vz, NOMBRES_DESCARTADOS));
  for (const lang of IDIOMAS_PREFERIDOS) {
    const hallada = validas.find((vz) => idioma(vz) === lang && tieneNombre(vz, NOMBRES_PREFERIDOS));
    if (hallada) return { voz: hallada, preferida: true, ...TONO_NORMAL };
  }
  const cualquiera = [...validas].sort((a, b) => posIdioma(a) - posIdioma(b))[0] ?? es[0] ?? null;
  return { voz: cualquiera, preferida: false, ...TONO_RESPALDO };
}

/** Voz a usar: la elegida por la persona si sigue disponible; si no, la automática. */
export function resolverVoz(voces, guardada = null) {
  if (guardada?.name) {
    const vz = (voces ?? []).find((x) => x.name === guardada.name && (!guardada.lang || x.lang === guardada.lang));
    if (vz) return { voz: vz, preferida: true, manual: true, ...TONO_NORMAL };
  }
  return { ...elegirVozFemenina(voces), manual: false };
}

const CLAVE_VOZ = 'cuidanoche.voz';

/** Voz elegida por la persona ({name, lang}) o null = automática. */
export function cargarVozElegida() {
  try {
    const x = JSON.parse(globalThis.localStorage.getItem(CLAVE_VOZ));
    return x && typeof x.name === 'string' ? x : null;
  } catch { return null; }
}

export function guardarVozElegida(vz) {
  try {
    if (vz) globalThis.localStorage.setItem(CLAVE_VOZ, JSON.stringify({ name: vz.name, lang: vz.lang }));
    else globalThis.localStorage.removeItem(CLAVE_VOZ);
  } catch { /* sin almacenamiento: se usa solo en esta sesión */ }
}

export function soporteVoz(g = globalThis) {
  return {
    reconocimiento: Boolean(g.SpeechRecognition || g.webkitSpeechRecognition),
    sintesis: Boolean(g.speechSynthesis && g.SpeechSynthesisUtterance),
    seguro: g.isSecureContext !== false,
  };
}

/**
 * Crea el control de voz.
 * Callbacks: onEscuchando(bool), onTexto(texto, confianza), onError(codigo, mensaje), onFin().
 * `escuchar()` captura UN enunciado y termina (no hay escucha permanente).
 */
export function crearVoz({ onEscuchando = () => {}, onTexto = () => {}, onError = () => {}, onFin = () => {} } = {}) {
  const Reconocimiento = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  let rec = null;
  let escuchando = false;

  function fallar(codigo) {
    const mensaje = mensajeErrorVoz(codigo);
    if (mensaje) onError(codigo, mensaje);
  }

  function escuchar() {
    if (escuchando) return;
    if (!Reconocimiento) { fallar('no-soportado'); onFin(); return; }
    if (globalThis.isSecureContext === false) { fallar('insecure'); onFin(); return; }
    if (globalThis.navigator?.onLine === false) { fallar('network'); onFin(); return; }
    hablarCancelar(); // que el parlante no se escuche a sí mismo

    let resultado = false;
    let huboError = false;
    try {
      rec = new Reconocimiento();
      rec.lang = IDIOMA;
      rec.continuous = false;       // un solo enunciado
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onstart = () => { escuchando = true; onEscuchando(true); };
      rec.onresult = (ev) => {
        const alt = ev.results?.[0]?.[0];
        if (!alt) return;
        resultado = true;
        onTexto(String(alt.transcript ?? '').trim(), typeof alt.confidence === 'number' ? alt.confidence : null);
      };
      rec.onerror = (ev) => { huboError = true; fallar(ev.error); };
      rec.onend = () => {
        const estabaEscuchando = escuchando;
        escuchando = false;
        rec = null;
        onEscuchando(false);
        // Terminó sin resultado ni error (silencio): mismo mensaje que no-speech.
        if (!resultado && !huboError && estabaEscuchando) fallar('no-speech');
        onFin();
      };
      rec.start();
    } catch (e) {
      escuchando = false;
      rec = null;
      onEscuchando(false);
      fallar(e?.name === 'NotAllowedError' ? 'not-allowed' : 'error');
      onFin();
    }
  }

  function cancelar() {
    try { rec?.abort(); } catch { /* ya terminó */ }
  }

  function hablarCancelar() {
    try { globalThis.speechSynthesis?.cancel(); } catch { /* sin síntesis */ }
  }

  /** Dice el texto en voz alta. Devuelve false si no hay síntesis (el texto igual se muestra en pantalla). */
  function hablar(texto) {
    const s = soporteVoz();
    if (!s.sintesis || !texto) return false;
    try {
      hablarCancelar();
      const u = new SpeechSynthesisUtterance(texto);
      u.lang = IDIOMA;
      const { voz, pitch, rate } = vozActual();
      if (voz) { u.voice = voz; u.lang = voz.lang; }
      u.pitch = pitch;
      u.rate = rate;
      globalThis.speechSynthesis.speak(u);
      return true;
    } catch {
      return false;
    }
  }

  /** Voz que se usaría ahora (respeta la elección guardada). */
  function vozActual() {
    const voces = soporteVoz().sintesis ? globalThis.speechSynthesis.getVoices() : [];
    return resolverVoz(voces, cargarVozElegida());
  }

  /** Voces en español de este dispositivo, mejores primero. */
  function listarVoces() {
    return soporteVoz().sintesis ? listarVocesEs(globalThis.speechSynthesis.getVoices()) : [];
  }

  /** Chrome carga las voces tarde: avisa cuando cambian la lista. Devuelve una función para dejar de escuchar. */
  function alCambiarVoces(cb) {
    const ss = globalThis.speechSynthesis;
    if (!ss?.addEventListener) return () => {};
    ss.addEventListener('voiceschanged', cb);
    return () => ss.removeEventListener('voiceschanged', cb);
  }

  return { escuchar, cancelar, hablar, vozActual, listarVoces, alCambiarVoces, estaEscuchando: () => escuchando };
}

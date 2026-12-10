// Textos para personas (PUROS: sin DOM ni BLE). Español simple, sin tecnicismos, con qué hacer.

export const MSG_SIN_LAMPARA = 'No encuentro la lámpara. Acerque el celular y toque Conectar.';
export const MSG_CONEXION_PERDIDA = 'Se perdió la conexión con la lámpara. Acerque el celular y toque Reconectar.';
export const MSG_SIN_CONEXION_ORDEN = 'Todavía no hay conexión con la lámpara. Toque Conectar.';

/** Descripción corta de una orden del protocolo, para mostrar a la persona. null si no se reconoce. */
export function describirOrden(orden) {
  const t = String(orden ?? '');
  if (t === 'MODO=ON') return 'Luz encendida';
  if (t === 'MODO=OFF') return 'Luz apagada';
  if (t === 'MODO=AUTO') return 'Modo automático';
  if (t.startsWith('HORA=')) return 'Hora del celular enviada';
  const e = /^ESPERA=(\d+)$/.exec(t);
  if (e) return `Espera de ${e[1]} ${e[1] === '1' ? 'segundo' : 'segundos'}`;
  if (t === 'HORARIO=OFF') return 'Apagado programado desactivado';
  const h = /^HORARIO=ON;(\d\d:\d\d);(\d\d:\d\d)$/.exec(t);
  if (h) return `Apagado programado de ${h[1]} a ${h[2]}`;
  return null;
}

/** Motivo ERR:<motivo> del dispositivo → frase para la persona con qué hacer. */
export function errorDeDispositivo(motivo) {
  const m = {
    RANGO: 'Ese valor no es válido. Elija otro e intente de nuevo.',
    FORMATO: 'No pude enviar ese dato. Revise lo que escribió e intente de nuevo.',
    CLAVE: 'La lámpara no entendió esa orden. Pruebe otra vez.',
  };
  return m[motivo] ?? 'La lámpara no pudo hacerlo. Intente de nuevo en un momento.';
}

/**
 * Error al enviar una orden (excepción de ble.js o del simulador) → frase para la persona.
 * No se muestran textos técnicos: solo qué pasó y qué hacer.
 */
export function mensajeFalloOrden(err) {
  const m = String(err?.message ?? err ?? '');
  if (/conexi[oó]n|conectad|dispositivo desconectado/i.test(m)) return MSG_CONEXION_PERDIDA;
  if (/sin respuesta/i.test(m)) return 'La lámpara no respondió. Acerque el celular e intente de nuevo.';
  return 'No pude enviar la orden. Intente de nuevo en un momento.';
}

/**
 * Frase grande sobre la luz. `estado` = parsearEstado() o null.
 * ON/OFF: "La luz está encendida/apagada". AUTO: "Modo automático: ..." con el motivo.
 */
export function fraseLuz(estado, conectado = true) {
  if (!estado || estado.led === null || estado.led === undefined) {
    return conectado ? 'Esperando datos de la luz…' : 'Todavía no sé cómo está la luz. Toque Conectar.';
  }
  const luz = estado.led ? 'encendida' : 'apagada';
  if (estado.modo === 'AUTO') {
    let motivo = '';
    if (estado.led) motivo = ' porque está oscuro';
    else if (estado.ambiente === 'OSCURO') motivo = ' por el apagado programado';
    else if (estado.ambiente === 'CLARO') motivo = ' porque hay luz';
    return `Modo automático: la luz está ${luz}${motivo}`;
  }
  return `La luz está ${luz}`;
}

/** Textos de las tres etiquetas del modo, sin abreviaturas. */
export const ETIQUETA_MODO = Object.freeze({ ON: 'ENCENDER', OFF: 'APAGAR', AUTO: 'AUTOMÁTICO' });

/** Motivo técnico de diagnosticarSoporte() (ble.js) → frase simple con qué hacer. */
export function mensajeSoporte(motivo) {
  const m = String(motivo ?? '');
  if (/seguro|https/i.test(m)) {
    return 'La aplicación no está abierta desde su dirección segura (la que empieza con https), por eso no puedo conectarme a la lámpara. Pida ayuda a quien la instaló.';
  }
  if (/soporta|iPhone|Safari|Firefox/i.test(m)) {
    return 'Este navegador no puede conectarse a la lámpara. Abra CuidaNoche con Chrome en un celular Android.';
  }
  return m || 'No puedo conectarme a la lámpara desde este navegador. Abra CuidaNoche con Chrome en un celular Android.';
}

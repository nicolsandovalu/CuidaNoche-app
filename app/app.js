import { parsearEvento, parsearEstado } from './protocolo.js';
import * as hist from './historial.js';
import { haceCuanto, diaHora } from './formato.js';
import { crearCliente, diagnosticarSoporte } from './ble.js';
import { crearSimulador } from './simulador.js';
import { interpretar, RESPUESTA_FALLO, AYUDA_COMANDOS } from './interprete.js';
import { crearVoz, soporteVoz, CONFIANZA_MIN, mensajeErrorVoz, cargarVozElegida, guardarVozElegida } from './voz.js';
import {
  ESPERA_MIN, ESPERA_MAX, ordenModo, ordenHora, ordenHoraTexto, ordenEspera, ordenHorario, traducirError,
} from './ordenes.js';

const $ = (id) => document.getElementById(id);
const MAX_EVENTOS = 100;
const VERSION = 'v9.1';
const MAX_ORDENES = 10;

const CONEXION = {
  conectado: { icono: '🟢', texto: 'Conectado' },
  conectando: { icono: '🟡', texto: 'Conectando…' },
  desconectado: { icono: '🔴', texto: 'Desconectado' },
};

let conexion = 'desconectado';
let estado = null;        // último ESTADO parseado
let ultimoDato = null;    // ts (ms) del último ESTADO recibido
let historial = hist.cargar();
let ultimaConexion = hist.cargarUltimaConexion();
let demo = false;
let pendientes = 0;       // órdenes enviadas esperando respuesta
let espDraft = 2;         // valor del control de espera (borrador)
let espSucio = false;     // el usuario tocó la espera: no sobrescribir con el ESTADO
let horSucio = false;     // ídem para el horario
let simulador = null;
const soporte = diagnosticarSoporte();

function hora() {
  return new Date().toLocaleTimeString('es', { hour12: false });
}

// Más recientes arriba. clase: tipo de evento o 'LOG' para mensajes internos.
function registrar(clase, texto) {
  const lista = $('eventos');
  lista.querySelector('.vacio')?.remove();
  const li = document.createElement('li');
  li.className = clase;
  const h = document.createElement('span');
  h.className = 'hora';
  h.textContent = hora();
  li.append(h, document.createTextNode(texto)); // textContent: nunca interpreta HTML
  lista.prepend(li);
  while (lista.children.length > MAX_EVENTOS) lista.lastChild.remove();
}

function renderConexion() {
  const c = CONEXION[conexion];
  $('conexion').className = `conexion ${conexion}`;
  $('conexion-icono').textContent = c.icono;
  $('conexion-texto').textContent = c.texto;
  $('btn-conectar').textContent = conexion === 'conectado' ? 'Desconectar' : 'Conectar';
  $('btn-conectar').disabled = conexion === 'conectando' || (!demo && !soporte.ok);
  $('btn-reconectar').hidden = !(conexion === 'desconectado' && cliente.hayDispositivo());
}

// Cada paso de dibujo es independiente: si uno falla se informa y los demás siguen.
function seguro(nombre, fn) {
  try { fn(); } catch (e) { registrar('ERR', `Error en ${nombre}: ${e?.message ?? e}`); }
}

const si = (v, a, b, c = '—') => (v === null ? c : v ? a : b);

function renderTarjeta() {
  const hay = estado !== null;
  $('sin-datos').hidden = hay;
  $('estado-campos').hidden = !hay;
  $('tarjeta').classList.toggle('atenuada', hay && conexion !== 'conectado');
  if (!hay) return;
  const e = estado;
  $('c-luz').textContent = e.led === null ? '❔ Sin dato' : e.led ? '💡 ENCENDIDA' : '⚫ APAGADA';
  $('c-ambiente').textContent = e.ambiente === null ? '❔ Sin dato'
    : e.ambiente === 'OSCURO' ? '🌙 OSCURO' : '☀️ CLARO';
  $('c-sensor').textContent = e.sensorOscuro === null ? '—' : `📟 ${e.sensorOscuro ? 1 : 0}`;
  $('c-modo').textContent = e.modo === null ? '—' : `⚙️ ${e.modo}`;
  $('c-hora').textContent = e.horaSincronizada === null ? '—'
    : e.horaSincronizada ? `🕒 ${e.hora}` : '🕒 sin sincronizar';
  $('c-franja').textContent = e.horario?.activo ? `📅 ${e.horario.inicio}–${e.horario.fin}` : '📅 sin franja';
  $('c-espera').textContent = e.espera === null ? '—' : `⏳ ${e.espera} s`;
}

function renderObsoleto() {
  const el = $('obsoleto');
  const mostrar = estado !== null && conexion !== 'conectado' && ultimoDato !== null;
  el.hidden = !mostrar;
  if (mostrar) el.textContent = `⚠️ Sin conexión · último dato hace ${haceCuanto(Date.now() - ultimoDato)}`;
}

function renderHistorial() {
  const lista = $('historial');
  lista.replaceChildren();
  if (historial.length === 0) {
    const li = document.createElement('li');
    li.className = 'vacio';
    li.textContent = 'Sin cambios registrados';
    lista.append(li);
    return;
  }
  for (const { tipo, ts } of [...historial].reverse()) {
    const li = document.createElement('li');
    const h = document.createElement('span');
    h.className = 'hora';
    h.textContent = diaHora(ts);
    li.append(tipo === 'OSCURO' ? '🌙 Se oscureció' : '💡 Luz detectada', h);
    lista.append(li);
  }
}

function renderUltimaConexion() {
  $('ultima-conexion').textContent = conexion === 'conectado'
    ? 'Conectado ahora'
    : `Última conexión: ${ultimaConexion ? diaHora(ultimaConexion) : 'nunca'}`;
}

// --- Controles ---
function renderControles() {
  const libre = conexion === 'conectado' && pendientes === 0;
  for (const el of document.querySelectorAll('.ctl')) el.disabled = !libre;
  // Los controles de hora del horario solo se editan con el interruptor activado.
  const on = $('hor-on').checked;
  $('hor-ini').disabled = !libre || !on;
  $('hor-fin').disabled = !libre || !on;
  $('esp-menos').disabled = !libre || espDraft <= ESPERA_MIN;
  $('esp-mas').disabled = !libre || espDraft >= ESPERA_MAX;
  $('demo-hora').disabled = !libre;
}

function renderModo() {
  for (const b of document.querySelectorAll('.modo')) {
    const activo = estado !== null && estado.modo === b.dataset.modo;
    b.setAttribute('aria-pressed', String(activo));
    b.querySelector('.marca').textContent = activo ? '✔ Activo' : '';
  }
}

function renderEspera() {
  if (estado?.espera != null && !espSucio) espDraft = estado.espera;
  $('esp-valor').textContent = `${espDraft} s`;
  $('esp-actual').textContent = estado?.espera == null ? '—' : `${estado.espera} s`;
}

function renderHorarioTexto() {
  const on = $('hor-on').checked;
  const ini = $('hor-ini').value || '—';
  const fin = $('hor-fin').value || '—';
  let t = on
    ? `La luz se mantiene apagada entre ${ini} y ${fin} aunque esté oscuro (solo en modo AUTO).`
    : 'Apagado programado desactivado: la luz solo depende del sensor.';
  if (on && estado?.horaSincronizada === false) t += ' Ojo: el dispositivo no tiene la hora sincronizada, así que el horario se ignora.';
  $('hor-texto').textContent = t;
}

function renderHorario() {
  const f = estado?.horario;
  if (f && !horSucio) {
    $('hor-on').checked = f.activo;
    if (f.activo) { $('hor-ini').value = f.inicio; $('hor-fin').value = f.fin; }
  }
  renderHorarioTexto();
}

function renderDemo() {
  $('franja-demo').hidden = !demo;
  $('panel-demo').hidden = !demo;
  $('demo-sw').checked = demo;
  $('soporte').hidden = demo || soporte.ok;
  if (demo && simulador) {
    $('demo-sensor').textContent = simulador.sensorTapado() ? '👀 Simular sensor destapado' : '🙈 Simular sensor tapado';
  }
}

function renderTodo() {
  seguro('conexión', renderConexion);
  seguro('controles', renderControles);
  seguro('modo', renderModo);
  seguro('espera', renderEspera);
  seguro('horario', renderHorario);
  seguro('demo', renderDemo);
  seguro('tarjeta', renderTarjeta);
  seguro('último dato', renderObsoleto);
  seguro('última conexión', renderUltimaConexion);
  seguro('historial', renderHistorial);
}

// Los dos clientes (BLE real y simulador) comparten los mismos callbacks.
// `origen` evita que un cliente inactivo pise el estado del activo.
function crearCallbacks(origen) {
  const activo = () => (demo ? 'demo' : 'ble') === origen;
  return {
    onEstado: (texto) => {
      if (!activo()) return;
      seguro('estado', () => { $('estado-crudo').textContent = texto === '' ? '(vacío)' : texto; });
      seguro('estado', () => { estado = parsearEstado(texto); ultimoDato = Date.now(); });
      seguro('tarjeta', renderTarjeta);
      seguro('último dato', renderObsoleto);
      seguro('modo', renderModo);
      seguro('espera', () => { renderEspera(); renderControles(); });
      seguro('horario', renderHorario);
    },
    onEvento: (texto) => {
      if (!activo()) return;
      seguro('evento', () => {
        const { tipo, detalle } = parsearEvento(texto);
        registrar(tipo, texto === '' ? '(vacío)' : texto);
        if (tipo === 'CAMBIO' && (detalle === 'OSCURO' || detalle === 'LUZ')) {
          historial = hist.agregar(historial, detalle, Date.now());
          hist.guardar(historial);
        }
      });
      seguro('historial', renderHistorial);
    },
    onConexion: (nuevo) => {
      if (!activo()) return;
      const antes = conexion;
      conexion = nuevo;
      if (nuevo === 'conectado') {
        ultimaConexion = Date.now();
        hist.guardarUltimaConexion(ultimaConexion);
      }
      renderTodo();
      // Al conectar y al reconectar, el dispositivo recibe la hora del celular.
      if (nuevo === 'conectado' && antes !== 'conectado') enviar(ordenHora(new Date()), { auto: true });
    },
    onLog: (texto) => { if (activo()) registrar('LOG', texto); },
    onAviso: (texto) => { if (activo()) avisar(false, texto); },
  };
}

const clienteBle = crearCliente(crearCallbacks('ble'));
let cliente = clienteBle;

// --- Envío de órdenes ---
let temporizadorAviso = null;
function avisar(ok, texto) {
  const el = $('aviso');
  el.className = `aviso ${ok ? 'ok' : 'err'}`;
  el.textContent = `${ok ? '✔' : '✖'} ${texto}`;
  el.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => { el.hidden = true; }, 4000);
}

function anotarOrden(orden, ok, detalle) {
  const lista = $('ordenes');
  lista.querySelector('.vacio')?.remove();
  const li = document.createElement('li');
  li.className = ok ? 'OK' : 'ERR';
  const h = document.createElement('span');
  h.className = 'hora';
  h.textContent = hora();
  const o = document.createElement('span');
  o.textContent = orden;
  const r = document.createElement('span');
  r.className = 'res';
  r.textContent = ok ? '✔ OK' : `✖ ERR: ${detalle}`;
  li.append(h, o, r);
  lista.prepend(li);
  while (lista.children.length > MAX_ORDENES) lista.lastChild.remove();
}

/** Envía una orden y espera OK/ERR. Devuelve true si el dispositivo la aceptó. */
async function enviar(orden, { auto = false } = {}) {
  if (conexion !== 'conectado') return false;
  if (pendientes > 0 && !auto) return false; // evita doble envío mientras se espera
  const c = cliente;
  pendientes++;
  renderControles();
  let ok = false;
  let detalle;
  try {
    const r = await c.enviarOrden(orden);
    ok = r.ok;
    detalle = ok ? '' : traducirError(r.detalle);
  } catch (e) {
    detalle = e?.message ?? 'no se pudo enviar';
  }
  pendientes--;
  seguro('órdenes', () => anotarOrden(orden, ok, detalle));
  avisar(ok, ok ? `${orden} aplicada` : `${orden}: ${detalle}`);
  renderControles();
  return ok;
}

$('btn-conectar').addEventListener('click', () => {
  if (conexion === 'conectado') cliente.desconectar();
  else cliente.conectar();
});
$('btn-reconectar').addEventListener('click', () => cliente.reconectar());

if (!soporte.ok) $('soporte').textContent = soporte.motivo;
$('version').textContent = VERSION;
renderTodo();
setInterval(() => seguro('último dato', renderObsoleto), 1000);

// --- Eventos de los controles ---
$('btn-hora').addEventListener('click', () => enviar(ordenHora(new Date())));

for (const b of document.querySelectorAll('.modo')) {
  b.addEventListener('click', () => enviar(ordenModo(b.dataset.modo)));
}

function ajustarEspera(d) {
  espDraft = Math.min(ESPERA_MAX, Math.max(ESPERA_MIN, espDraft + d));
  espSucio = true;
  renderEspera();
  renderControles();
}
$('esp-menos').addEventListener('click', () => ajustarEspera(-1));
$('esp-mas').addEventListener('click', () => ajustarEspera(1));
$('esp-guardar').addEventListener('click', async () => {
  const r = ordenEspera(espDraft);
  if (!r.ok) { avisar(false, r.error); return; }
  if (await enviar(r.orden)) { espSucio = false; renderEspera(); }
});

for (const id of ['hor-on', 'hor-ini', 'hor-fin']) {
  $(id).addEventListener('input', () => {
    horSucio = true;
    $('hor-error').hidden = true;
    renderHorarioTexto();
    renderControles();
  });
}
$('hor-guardar').addEventListener('click', async () => {
  const r = ordenHorario({ activo: $('hor-on').checked, inicio: $('hor-ini').value, fin: $('hor-fin').value });
  $('hor-error').hidden = r.ok;
  if (!r.ok) { $('hor-error').textContent = `✖ ${r.error}`; return; }
  if (await enviar(r.orden)) { horSucio = false; renderHorario(); }
});

// --- Modo demo ---
function cambiarDemo(activar) {
  if (activar === demo) return;
  cliente.desconectar();           // cierra el cliente actual (BLE real o simulador)
  demo = activar;
  if (demo) simulador ??= crearSimulador(crearCallbacks('demo'));
  cliente = demo ? simulador : clienteBle;
  estado = null;
  ultimoDato = null;
  conexion = 'desconectado';
  espSucio = false;
  horSucio = false;
  $('estado-crudo').textContent = '(sin datos)';
  renderTarjeta();
  renderTodo();
}
$('demo-sw').addEventListener('change', (e) => cambiarDemo(e.target.checked));
$('demo-sensor').addEventListener('click', () => {
  simulador?.simularSensor();
  renderDemo();
});
$('demo-fijar').addEventListener('click', () => {
  const orden = ordenHoraTexto($('demo-hora').value);
  if (!orden) { avisar(false, 'Hora simulada inválida'); return; }
  enviar(orden);
});

$('btn-borrar').addEventListener('click', () => {
  if (!confirm('¿Borrar todo el historial?')) return;
  historial = [];
  hist.borrar();
  seguro('historial', renderHistorial);
});

// --- Control por voz ---
// Un solo enunciado por pulsación. La orden sale de una lista cerrada (interprete.js) y se
// confirma en voz alta solo cuando el dispositivo (o el simulador) responde OK.
let vozOcupada = false;
const sv = soporteVoz();

function mostrarVoz(id, texto) {
  const el = $(id);
  el.hidden = !texto;
  el.textContent = texto ?? '';
}

function responderVoz(texto, hablado = texto) {
  mostrarVoz('voz-respuesta', texto);   // SIEMPRE en texto, aunque no haya síntesis de voz
  voz.hablar(hablado);
}

function renderMic(escuchando) {
  const b = $('btn-mic');
  b.setAttribute('aria-pressed', String(escuchando));
  $('mic-texto').textContent = escuchando ? 'Escuchando… (toca para cancelar)' : vozOcupada ? 'Procesando…' : 'Hablar';
  b.disabled = !sv.reconocimiento || (vozOcupada && !escuchando);
}

async function alOirTexto(texto, confianza) {
  mostrarVoz('voz-entendido', texto ? `Entendí: «${texto}»` : '');
  if (confianza !== null && confianza < CONFIANZA_MIN) {
    responderVoz('No te entendí bien. ¿Puedes repetirlo?');
    return;
  }
  const r = interpretar(texto, estado);
  if (!r.orden) { responderVoz(r.respuesta); return; }
  vozOcupada = true;
  renderMic(false);
  try {
    const sinConexion = conexion !== 'conectado';
    const ok = await enviar(r.orden);
    if (ok) responderVoz(r.respuesta);
    else responderVoz(sinConexion ? `${RESPUESTA_FALLO} Conecta el dispositivo o activa el modo demo.` : RESPUESTA_FALLO, RESPUESTA_FALLO);
  } finally {
    vozOcupada = false;
    renderMic(false);
  }
}

const voz = crearVoz({
  onEscuchando: (v) => { if (v) { mostrarVoz('voz-error'); mostrarVoz('voz-respuesta'); mostrarVoz('voz-entendido'); } renderMic(v); },
  onTexto: (t, c) => { alOirTexto(t, c).catch((e) => registrar('ERR', `Voz: ${e?.message ?? e}`)); },
  onError: (_codigo, mensaje) => mostrarVoz('voz-error', mensaje),
  onFin: () => renderMic(false),
});

// Selector de voz: la lista puede cargar tarde (voiceschanged).
function renderSelectorVoz() {
  const sel = $('voz-select');
  const voces = voz.listarVoces();
  const guardada = cargarVozElegida();
  sel.replaceChildren(new Option('Automática (voz femenina recomendada)', ''));
  voces.forEach((vz, i) => {
    const o = new Option(`${vz.name} (${vz.lang})`, String(i));
    if (guardada && guardada.name === vz.name && guardada.lang === vz.lang) o.selected = true;
    sel.append(o);
  });
  const { voz: usada, preferida, manual } = voz.vozActual();
  $('voz-usada').textContent = !sv.sintesis ? 'Este navegador no puede hablar: verás las respuestas solo en texto.'
    : !usada ? 'No hay voces en español en este dispositivo; se usará la voz por defecto.'
      : `En uso: ${usada.name} (${usada.lang})${manual ? ' · elegida por ti' : preferida ? '' : ' · voz de respaldo con tono ajustado'}`;
  $('voz-select').disabled = !sv.sintesis;
  $('btn-probar-voz').disabled = !sv.sintesis;
}
$('voz-select').addEventListener('change', (e) => {
  const vz = e.target.value === '' ? null : voz.listarVoces()[Number(e.target.value)];
  guardarVozElegida(vz ?? null);
  renderSelectorVoz();
  voz.hablar('Hola, esta es mi voz.');
});
$('btn-probar-voz').addEventListener('click', () => {
  const frase = 'Hola, soy CuidaNoche. Listo, luz encendida.';
  mostrarVoz('voz-respuesta', frase);
  voz.hablar(frase);
});
voz.alCambiarVoces(renderSelectorVoz);
renderSelectorVoz();

$('btn-mic').addEventListener('click', () => {
  if (voz.estaEscuchando()) voz.cancelar();
  else if (!vozOcupada) voz.escuchar();
});

(function iniciarVoz() {
  const ul = $('voz-ayuda');
  for (const { frase, efecto } of AYUDA_COMANDOS) {
    const li = document.createElement('li');
    const b = document.createElement('b');
    b.textContent = frase;
    const s = document.createElement('span');
    s.textContent = efecto;
    li.append(b, s);
    ul.append(li);
  }
  if (!sv.reconocimiento) mostrarVoz('voz-error', mensajeErrorVoz('no-soportado'));
  else if (!sv.seguro) mostrarVoz('voz-error', mensajeErrorVoz('insecure'));
  renderMic(false);
})();

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch((e) => registrar('LOG', `Service worker: ${e.message}`));
}

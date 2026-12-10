import { parsearEvento, parsearEstado } from './protocolo.js';
import * as hist from './historial.js';
import { haceCuanto, diaHora } from './formato.js';
import { crearCliente, diagnosticarSoporte } from './ble.js';
import { crearSimulador } from './simulador.js';
import { interpretar, respuestaDe, limpiarNombre, AYUDA_COMANDOS } from './interprete.js';
import { crearVoz, soporteVoz, CONFIANZA_MIN, mensajeErrorVoz, cargarVozElegida, guardarVozElegida } from './voz.js';
import {
  cargarNombre, guardarNombre, cargarSaludo, guardarSaludo, crearEscuchaPorNombre,
} from './asistente.js';
import {
  describirOrden, errorDeDispositivo, mensajeFalloOrden, fraseLuz, mensajeSoporte,
  MSG_SIN_LAMPARA, MSG_CONEXION_PERDIDA,
} from './textos.js';
import {
  ESPERA_MIN, ESPERA_MAX, ordenModo, ordenHora, ordenHoraTexto, ordenEspera, ordenHorario, traducirError,
} from './ordenes.js';

const $ = (id) => document.getElementById(id);
const MAX_EVENTOS = 100;
const VERSION = 'v12';
const MAX_ORDENES = 10;

const CONEXION = {
  conectado: { icono: '🟢', texto: 'Conectada', ayuda: 'Todo listo: la lámpara está conectada.' },
  conectando: { icono: '🟡', texto: 'Conectando…', ayuda: 'Conectando con la lámpara. Espere unos segundos…' },
  desconectado: { icono: '🔴', texto: 'Sin conexión', ayuda: 'No hay conexión con la lámpara. Acerque el celular y toque Conectar.' },
};
const MODO_TEXTO = { ON: 'Siempre encendida', OFF: 'Siempre apagada', AUTO: 'Automático (según la oscuridad)' };

let conexion = 'desconectado';
let errorConexion = null;  // último fallo al conectar, en lenguaje simple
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
let nombre = cargarNombre();          // nombre del asistente (por defecto "Luna")
let desconexionPedida = false;        // la persona pidió desconectar: no es un error
let saludarAlConectar = false;        // la persona tocó Conectar: saludar (si lo activó) al quedar conectado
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
  const bc = $('btn-conectar');
  bc.textContent = conexion === 'conectado' ? 'Desconectar' : conexion === 'conectando' ? 'Conectando…' : 'Conectar';
  bc.dataset.estado = conexion;
  bc.className = conexion === 'conectado' ? 'secundario' : 'primario grande';
  $('conexion-tarjeta').dataset.estado = conexion;
  $('conexion-tarjeta').classList.toggle('con-error', conexion === 'desconectado' && errorConexion !== null);
  $('conexion-ayuda').textContent = conexion === 'desconectado' && errorConexion ? errorConexion : c.ayuda;
  $('btn-conectar').disabled = conexion === 'conectando' || (!demo && !soporte.ok);
  $('btn-reconectar').hidden = !(conexion === 'desconectado' && cliente.hayDispositivo());
  $('ayuda-botones').hidden = conexion === 'conectado';
}

// Cada paso de dibujo es independiente: si uno falla se informa y los demás siguen.
function seguro(nombre, fn) {
  try { fn(); } catch (e) { registrar('ERR', `Error en ${nombre}: ${e?.message ?? e}`); }
}

const si = (v, a, b, c = '—') => (v === null ? c : v ? a : b);
const segundos = (n) => `${n} ${n === 1 ? 'segundo' : 'segundos'}`;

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
  $('c-espera').textContent = e.espera === null ? '—' : `⏳ ${segundos(e.espera)}`;
}

function renderLuz() {
  $('luz-frase').textContent = fraseLuz(estado, conexion === 'conectado');
  const led = estado?.led ?? null;
  $('luz-tarjeta').dataset.luz = led === null ? 'desconocida' : led ? 'encendida' : 'apagada';
  $('luz-icono').textContent = led === null ? '❔' : led ? '💡' : '🌑';
  $('luz-modo').textContent = `Modo: ${MODO_TEXTO[estado?.modo] ?? '—'}`;
  const h = estado?.horaSincronizada == null ? '—' : estado.horaSincronizada ? estado.hora : 'sin ajustar';
  $('luz-hora').textContent = `Hora de la lámpara: ${h}`;
  $('aj-hora').textContent = `Hora de la lámpara: ${h}`;
}

function renderObsoleto() {
  const el = $('obsoleto');
  const mostrar = estado !== null && conexion !== 'conectado' && ultimoDato !== null;
  el.hidden = !mostrar;
  if (mostrar) el.textContent = `⚠️ Sin conexión con la lámpara. Este dato es de hace ${haceCuanto(Date.now() - ultimoDato)}.`;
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
    b.querySelector('.marca').textContent = activo ? '✔' : '';
  }
}

function renderEspera() {
  if (estado?.espera != null && !espSucio) espDraft = estado.espera;
  $('esp-valor').textContent = segundos(espDraft);
  $('esp-actual').textContent = estado?.espera == null ? '—' : segundos(estado.espera);
}

function renderHorarioTexto() {
  const on = $('hor-on').checked;
  const ini = $('hor-ini').value || '—';
  const fin = $('hor-fin').value || '—';
  let t = on
    ? `La luz se mantiene apagada entre las ${ini} y las ${fin}, aunque esté oscuro (solo en modo automático).`
    : 'El apagado programado está desactivado: la luz solo depende del sensor.';
  if (on && estado?.horaSincronizada === false) t += ' Atención: la lámpara no tiene la hora puesta, así que el horario no funciona. Toque «Sincronizar hora» en Ajustes.';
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
  $('franja-demo').hidden = !demo;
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
  seguro('luz', renderLuz);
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
      seguro('luz', renderLuz);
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
      if (nuevo !== 'desconectado') errorConexion = null;
      if (nuevo === 'conectado') {
        ultimaConexion = Date.now();
        hist.guardarUltimaConexion(ultimaConexion);
      }
      renderTodo();
      // Al conectar y al reconectar, el dispositivo recibe la hora del celular.
      if (nuevo === 'conectado' && antes !== 'conectado') {
        enviar(ordenHora(new Date()), { auto: true });
        if (saludarAlConectar && cargarSaludo()) saludarConexion();
        saludarAlConectar = false;
      }
      if (nuevo === 'desconectado') {
        if (!desconexionPedida && antes === 'conectando') { errorConexion = MSG_SIN_LAMPARA; avisar(false, MSG_SIN_LAMPARA); }
        else if (!desconexionPedida && antes === 'conectado') { errorConexion = MSG_CONEXION_PERDIDA; avisar(false, MSG_CONEXION_PERDIDA); }
        if (errorConexion) renderConexion();
        desconexionPedida = false;
        saludarAlConectar = false;
      }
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
  temporizadorAviso = setTimeout(() => { el.hidden = true; }, ok ? 4000 : 8000); // los errores se quedan más tiempo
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
  o.textContent = describirOrden(orden) ?? 'Orden enviada';
  const r = document.createElement('span');
  r.className = 'res';
  r.textContent = ok ? '✔ Hecho' : `✖ ${detalle}`;
  li.append(h, o, r);
  lista.prepend(li);
  while (lista.children.length > MAX_ORDENES) lista.lastChild.remove();
}

/** Envía una orden y espera OK/ERR. Devuelve true si el dispositivo la aceptó. */
async function enviar(orden, { auto = false } = {}) {
  if (conexion !== 'conectado') {
    if (!auto) avisar(false, 'Todavía no hay conexión con la lámpara. Toque Conectar.');
    return false;
  }
  if (pendientes > 0 && !auto) return false; // evita doble envío mientras se espera
  const c = cliente;
  pendientes++;
  renderControles();
  let ok = false;
  let detalle;
  try {
    const r = await c.enviarOrden(orden);
    ok = r.ok;
    detalle = ok ? '' : errorDeDispositivo(r.detalle);
    if (!ok) registrar('ERR', `${orden} → ${traducirError(r.detalle)}`);
  } catch (e) {
    detalle = mensajeFalloOrden(e);
    registrar('ERR', `${orden} → ${e?.message ?? e}`);
  }
  pendientes--;
  seguro('órdenes', () => anotarOrden(orden, ok, detalle));
  if (!ok || !auto) avisar(ok, ok ? (describirOrden(orden) ?? 'Listo') : detalle);
  renderControles();
  return ok;
}

// --- Pestañas (roles ARIA, flechas del teclado) ---
const PESTANAS = [...document.querySelectorAll('.pestana')];
function irAPestana(nombrePanel, { enfocar = false } = {}) {
  for (const t of PESTANAS) {
    const activa = t.dataset.panel === nombrePanel;
    t.setAttribute('aria-selected', String(activa));
    t.tabIndex = activa ? 0 : -1;
    $(`panel-${t.dataset.panel}`).hidden = !activa;
    if (activa && enfocar) t.focus();
  }
  try { history.replaceState(null, '', `#${nombrePanel}`); } catch { /* sin historial: no importa */ }
  window.scrollTo(0, 0);
}
PESTANAS.forEach((t, i) => {
  t.addEventListener('click', () => irAPestana(t.dataset.panel));
  t.addEventListener('keydown', (e) => {
    const paso = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (paso) { e.preventDefault(); irAPestana(PESTANAS[(i + paso + PESTANAS.length) % PESTANAS.length].dataset.panel, { enfocar: true }); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); irAPestana(PESTANAS[e.key === 'Home' ? 0 : PESTANAS.length - 1].dataset.panel, { enfocar: true }); }
  });
});
const inicial = location.hash.slice(1);
if (PESTANAS.some((t) => t.dataset.panel === inicial)) irAPestana(inicial);

$('btn-conectar').addEventListener('click', () => {
  if (conexion === 'conectado') { desconexionPedida = true; cliente.desconectar(); }
  else { saludarAlConectar = true; cliente.conectar(); }
});
$('btn-reconectar').addEventListener('click', () => { saludarAlConectar = true; cliente.reconectar(); });

if (!soporte.ok) $('soporte').textContent = mensajeSoporte(soporte.motivo);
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
  desconexionPedida = true;
  cliente.desconectar();           // cierra el cliente actual (BLE real o simulador)
  demo = activar;
  if (demo) simulador ??= crearSimulador(crearCallbacks('demo'));
  cliente = demo ? simulador : clienteBle;
  estado = null;
  ultimoDato = null;
  conexion = 'desconectado';
  errorConexion = null;
  espSucio = false;
  horSucio = false;
  $('estado-crudo').textContent = '(sin datos)';
  renderTarjeta();
  renderTodo();
}
// El modo demo solo se ofrece con ?demo=1 en la dirección.
if (new URLSearchParams(location.search).get('demo') === '1') $('aj-demo').hidden = false;
$('demo-sw').addEventListener('change', (e) => cambiarDemo(e.target.checked));
$('demo-sensor').addEventListener('click', () => {
  simulador?.simularSensor();
  renderDemo();
});
$('demo-fijar').addEventListener('click', () => {
  const orden = ordenHoraTexto($('demo-hora').value);
  if (!orden) { avisar(false, 'La hora simulada no es válida. Elija una hora completa.'); return; }
  enviar(orden);
});

$('btn-borrar').addEventListener('click', () => {
  if (!confirm('¿Quiere borrar todo el historial?')) return;
  historial = [];
  hist.borrar();
  seguro('historial', renderHistorial);
});

// --- Asistente con nombre y control por voz ---
// La orden sale SIEMPRE de una lista cerrada (interprete.js) y solo se confirma en voz alta
// DESPUÉS del OK del dispositivo. Ante negación, ambigüedad o poca confianza se pide repetir.
let vozOcupada = false;
let ultimaRespuesta = null;
const sv = soporteVoz();
const motivosPausa = new Set(); // por qué está en pausa la escucha por nombre: 'boton', 'proceso', 'hablando'

function mostrarVoz(id, texto) {
  const el = $(id);
  el.hidden = !texto;
  el.textContent = texto ?? '';
}

function pausaPor(motivo) {
  motivosPausa.add(motivo);
  escucha.pausar();
}
function reanudarPor(motivo) {
  motivosPausa.delete(motivo);
  if (motivosPausa.size === 0) escucha.reanudar();
}

/** Muestra la respuesta en texto (siempre) y la dice en voz alta; mientras habla, no se escucha a sí misma. */
function responderVoz(texto) {
  ultimaRespuesta = texto;
  mostrarVoz('voz-respuesta', texto);
  pausaPor('hablando');
  voz.hablar(texto, { alTerminar: () => reanudarPor('hablando') });
}

const decir = (clave) => responderVoz(respuestaDe(clave, { nombre, anterior: ultimaRespuesta }));

function saludarConexion() {
  decir('SALUDO_CONEXION');
}

function renderMic(escuchando) {
  const b = $('btn-mic');
  b.setAttribute('aria-pressed', String(escuchando));
  $('mic-texto').textContent = escuchando ? 'Escuchando… toque para cancelar' : vozOcupada ? 'Un momento…' : 'HABLAR';
  b.disabled = !sv.reconocimiento || (vozOcupada && !escuchando);
}

/**
 * Una frase reconocida. `continuo` = viene de la escucha por nombre (solo actúa si empieza con el nombre).
 */
async function alOirTexto(texto, confianza, { continuo = false } = {}) {
  const r = interpretar(texto, estado, { nombre, exigirNombre: continuo, anterior: ultimaRespuesta });
  if (r.intencion === 'SIN_NOMBRE') return;          // conversación ajena: se ignora en silencio
  if (vozOcupada) return;                            // ya estoy atendiendo otra orden
  mostrarVoz('voz-entendido', texto ? `Entendí: «${texto}»` : '');
  if (r.orden && confianza !== null && confianza < CONFIANZA_MIN) { decir('REPETIR'); return; }
  if (!r.orden) { responderVoz(r.respuesta); return; }
  if (conexion !== 'conectado') { decir('SIN_CONEXION'); return; }
  vozOcupada = true;
  pausaPor('proceso');
  renderMic(false);
  try {
    const ok = await enviar(r.orden);
    if (ok) responderVoz(r.respuesta);              // confirma DESPUÉS del OK del dispositivo
    else decir(conexion === 'conectado' ? 'FALLO' : 'SIN_CONEXION');
  } finally {
    vozOcupada = false;
    renderMic(false);
    reanudarPor('proceso');
  }
}

const voz = crearVoz({
  onEscuchando: (v) => { if (v) { mostrarVoz('voz-error'); mostrarVoz('voz-respuesta'); mostrarVoz('voz-entendido'); } renderMic(v); },
  onTexto: (t, c) => { alOirTexto(t, c).catch((e) => registrar('ERR', `Voz: ${e?.message ?? e}`)); },
  onError: (_codigo, mensaje) => mostrarVoz('voz-error', mensaje),
  onFin: () => { renderMic(false); reanudarPor('boton'); },
});

// --- Escucha por nombre (opcional, apagada por defecto) ---
const ETIQUETAS_ESCUCHA = {
  escuchando: () => `Escuchando · diga «${nombre}» y luego su orden`,
  reiniciando: () => 'Escuchando · reiniciando el micrófono…',
  pausada: () => 'Escucha en pausa un momento…',
};
function renderEscucha(e) {
  const banner = $('escucha-banner');
  banner.hidden = e === 'apagada';
  banner.classList.toggle('pausada', e === 'pausada');
  $('escucha-texto').textContent = ETIQUETAS_ESCUCHA[e]?.() ?? '';
  $('escucha-sw').checked = e !== 'apagada';
}

const escucha = crearEscuchaPorNombre({
  onTexto: (t, c) => { alOirTexto(t, c, { continuo: true }).catch((e) => registrar('ERR', `Voz: ${e?.message ?? e}`)); },
  onEstado: (e) => seguro('escucha', () => renderEscucha(e)),
  onError: (codigo) => {
    const m = mensajeErrorVoz(codigo);
    mostrarVoz('escucha-error', m);
    if (m) avisar(false, m);
  },
});

$('escucha-sw').addEventListener('change', (e) => {
  mostrarVoz('escucha-error');
  if (e.target.checked) {
    if (!escucha.iniciar()) e.target.checked = false;
  } else {
    escucha.detener();
  }
});
$('escucha-parar').addEventListener('click', () => escucha.detener());
if (!sv.reconocimiento || !sv.seguro) {
  $('escucha-sw').disabled = true;
  mostrarVoz('escucha-error', mensajeErrorVoz(sv.reconocimiento ? 'insecure' : 'no-soportado'));
}

// --- Nombre del asistente y saludo ---
function renderNombre() {
  for (const el of document.querySelectorAll('.nombre-ej')) el.textContent = nombre;
  $('voz-pista').textContent = `Toque HABLAR y diga, por ejemplo: «Enciende la luz». Decir «${nombre}» antes es opcional.`;
}
$('asistente-nombre').value = nombre;
$('asistente-nombre').addEventListener('input', (e) => {
  for (const el of document.querySelectorAll('.nombre-ej')) el.textContent = limpiarNombre(e.target.value);
});
$('asistente-nombre').addEventListener('change', (e) => {
  nombre = guardarNombre(e.target.value);
  e.target.value = nombre;
  renderNombre();
});
$('saludo-sw').checked = cargarSaludo();
$('saludo-sw').addEventListener('change', (e) => guardarSaludo(e.target.checked));

// --- Selector de voz: la lista puede cargar tarde (voiceschanged) ---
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
  $('voz-usada').textContent = !sv.sintesis ? 'Este navegador no puede hablar: verá las respuestas solo escritas.'
    : !usada ? 'No hay voces en español en este celular; se usará la voz que trae por defecto.'
      : `Voz en uso: ${usada.name} (${usada.lang})${manual ? ' · elegida por usted' : preferida ? '' : ' · voz de respaldo con tono ajustado'}`;
  $('voz-select').disabled = !sv.sintesis;
  $('btn-probar-voz').disabled = !sv.sintesis;
}
$('voz-select').addEventListener('change', (e) => {
  const vz = e.target.value === '' ? null : voz.listarVoces()[Number(e.target.value)];
  guardarVozElegida(vz ?? null);
  renderSelectorVoz();
  decir('PRUEBA_VOZ');
});
$('btn-probar-voz').addEventListener('click', () => decir('PRUEBA_VOZ'));
voz.alCambiarVoces(renderSelectorVoz);
renderSelectorVoz();

$('btn-mic').addEventListener('click', () => {
  if (voz.estaEscuchando()) { voz.cancelar(); return; }
  if (vozOcupada) return;
  pausaPor('boton'); // un solo micrófono a la vez: la escucha por nombre espera
  voz.escuchar();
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
  renderNombre();
  renderMic(false);
})();

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch((e) => registrar('LOG', `Service worker: ${e.message}`));
}

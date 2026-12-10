import { parsearEvento, parsearEstado } from './protocolo.js';
import * as hist from './historial.js';
import { haceCuanto, diaHora } from './formato.js';
import { crearCliente, diagnosticarSoporte } from './ble.js';

const $ = (id) => document.getElementById(id);
const MAX_EVENTOS = 100;
const VERSION = 'v6';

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
  $('btn-conectar').disabled = conexion === 'conectando';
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

function renderTodo() {
  seguro('conexión', renderConexion);
  seguro('tarjeta', renderTarjeta);
  seguro('último dato', renderObsoleto);
  seguro('última conexión', renderUltimaConexion);
  seguro('historial', renderHistorial);
}

const cliente = crearCliente({
  onEstado: (texto) => {
    seguro('estado', () => { $('estado-crudo').textContent = texto === '' ? '(vacío)' : texto; });
    seguro('estado', () => { estado = parsearEstado(texto); ultimoDato = Date.now(); });
    seguro('tarjeta', renderTarjeta);
    seguro('último dato', renderObsoleto);
  },
  onEvento: (texto) => {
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
    conexion = nuevo;
    if (nuevo === 'conectado') {
      ultimaConexion = Date.now();
      hist.guardarUltimaConexion(ultimaConexion);
    }
    renderTodo();
  },
  onLog: (texto) => registrar('LOG', texto),
});

$('btn-conectar').addEventListener('click', () => {
  if (conexion === 'conectado') cliente.desconectar();
  else cliente.conectar();
});
$('btn-reconectar').addEventListener('click', () => cliente.reconectar());

const soporte = diagnosticarSoporte();
if (!soporte.ok) {
  $('soporte').hidden = false;
  $('soporte').textContent = soporte.motivo;
  $('btn-conectar').disabled = true;
}
$('version').textContent = VERSION;
renderTodo();
setInterval(() => seguro('último dato', renderObsoleto), 1000);

$('btn-borrar').addEventListener('click', () => {
  if (!confirm('¿Borrar todo el historial?')) return;
  historial = [];
  hist.borrar();
  seguro('historial', renderHistorial);
});

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch((e) => registrar('LOG', `Service worker: ${e.message}`));
}

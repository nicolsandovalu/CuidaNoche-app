import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mensajeErrorVoz, elegirVozFemenina, resolverVoz, listarVocesEs, soporteVoz, CONFIANZA_MIN, IDIOMA,
} from '../voz.js';

test('constantes', () => {
  assert.equal(IDIOMA, 'es-CL');
  assert.equal(CONFIANZA_MIN, 0.6);
});

test('mensajes de error amigables', () => {
  assert.match(mensajeErrorVoz('not-allowed'), /permiso.*micrófono/i);
  assert.match(mensajeErrorVoz('no-speech'), /No escuché/);
  assert.match(mensajeErrorVoz('network'), /internet/i);
  assert.match(mensajeErrorVoz('no-soportado'), /navegador/i);
  assert.doesNotMatch(mensajeErrorVoz('rarisimo'), /rarisimo/); // sin códigos técnicos
  assert.match(mensajeErrorVoz('rarisimo'), /Intente/);
  assert.match(mensajeErrorVoz('inestable'), /apagué/);
  assert.equal(mensajeErrorVoz('aborted'), null);
});

const v = (name, lang) => ({ name, lang });

test('elige la voz femenina preferida respetando el orden de idiomas', () => {
  const voces = [v('Microsoft Dalia Online', 'es-MX'), v('Google español', 'es-ES'), v('Catalina', 'es-CL'), v('Zira', 'en-US')];
  const r = elegirVozFemenina(voces);
  assert.equal(r.voz.name, 'Catalina');
  assert.equal(r.preferida, true);
  assert.deepEqual([r.pitch, r.rate], [1, 1]);
  assert.equal(elegirVozFemenina(voces.slice(0, 2)).voz.name, 'Microsoft Dalia Online'); // es-MX antes que es-ES
  assert.equal(elegirVozFemenina([v('Google español de Estados Unidos', 'es-US'), v('Elena', 'es-ES')]).voz.name,
    'Google español de Estados Unidos');
});

test('reconoce nombres con tilde y mayúsculas', () => {
  assert.equal(elegirVozFemenina([v('Microsoft MÓNICA', 'es-MX')]).voz.name, 'Microsoft MÓNICA');
  assert.equal(elegirVozFemenina([v('Lucía', 'es_ES')]).preferida, true);
});

test('descarta voces masculinas, también cuando son de es-CL', () => {
  const r = elegirVozFemenina([v('Microsoft Pablo', 'es-CL'), v('Raul', 'es-CL'), v('Helena', 'es-ES')]);
  assert.equal(r.voz.name, 'Helena');
  for (const n of ['Pablo', 'Raul', 'Raúl', 'Jorge', 'Diego', 'Enrique', 'Lorenzo', 'Juan', 'Carlos', 'Alvaro', 'Álvaro', 'Andrés']) {
    const x = elegirVozFemenina([v(`Microsoft ${n} Online`, 'es-ES'), v('Voz genérica', 'es-MX')]);
    assert.equal(x.voz.name, 'Voz genérica', n);
  }
});

test('respaldo: cualquier voz en español no masculina con tono más alto', () => {
  const r = elegirVozFemenina([v('Samantha', 'en-US'), v('Voz genérica', 'es-ES'), v('Otra', 'es-MX'), v('Diego', 'es-CL')]);
  assert.equal(r.voz.name, 'Otra'); // es-MX antes que es-ES; Diego descartado
  assert.equal(r.preferida, false);
  assert.deepEqual([r.pitch, r.rate], [1.15, 0.95]);
});

test('respaldo extremo: solo voces masculinas o ninguna en español', () => {
  assert.equal(elegirVozFemenina([v('Pablo', 'es-ES')]).voz.name, 'Pablo'); // último recurso
  assert.equal(elegirVozFemenina([v('Samantha', 'en-US')]).voz, null);
  assert.equal(elegirVozFemenina([]).voz, null);
  assert.equal(elegirVozFemenina(undefined).voz, null);
});

test('un nombre preferido en otro idioma no cuenta', () => {
  assert.equal(elegirVozFemenina([v('Laura', 'en-US'), v('Otra', 'es-ES')]).voz.name, 'Otra');
});

test('resolverVoz respeta la elección guardada y cae a automática si desapareció', () => {
  const voces = [v('Catalina', 'es-CL'), v('Voz X', 'es-AR')];
  const m = resolverVoz(voces, { name: 'Voz X', lang: 'es-AR' });
  assert.equal(m.voz.name, 'Voz X');
  assert.equal(m.manual, true);
  assert.deepEqual([m.pitch, m.rate], [1, 1]);
  const a = resolverVoz(voces, { name: 'Ya no existe', lang: 'es-CL' });
  assert.equal(a.voz.name, 'Catalina');
  assert.equal(a.manual, false);
  assert.equal(resolverVoz(voces, null).voz.name, 'Catalina');
});

test('listarVocesEs: solo español, preferidas primero, masculinas al final', () => {
  const l = listarVocesEs([v('Pablo', 'es-CL'), v('Samantha', 'en-US'), v('Otra', 'es-CL'), v('Dalia', 'es-MX')]);
  assert.deepEqual(l.map((x) => x.name), ['Dalia', 'Otra', 'Pablo']);
});

test('soporteVoz detecta APIs ausentes', () => {
  assert.deepEqual(soporteVoz({}), { reconocimiento: false, sintesis: false, seguro: true });
  const s = soporteVoz({ webkitSpeechRecognition: class {}, speechSynthesis: {}, SpeechSynthesisUtterance: class {}, isSecureContext: false });
  assert.deepEqual(s, { reconocimiento: true, sintesis: true, seguro: false });
});

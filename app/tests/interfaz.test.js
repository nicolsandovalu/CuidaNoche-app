import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const html = leer('index.html');
const css = leer('estilos.css');
const js = leer('app.js');
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

test('index.html no repite ids', () => {
  const repetidos = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual(repetidos, []);
});

test('todo id que usa app.js existe en index.html', () => {
  const usados = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]));
  for (const id of usados) assert.ok(ids.includes(id), `falta #${id}`);
});

test('viewport correcto y sin bloquear el zoom', () => {
  const v = /<meta name="viewport" content="([^"]+)"/.exec(html)?.[1] ?? '';
  assert.match(v, /width=device-width/);
  assert.match(v, /initial-scale=1/);
  assert.doesNotMatch(v, /user-scalable\s*=\s*(no|0)|maximum-scale/);
});

test('cada <input>, <select> tiene su <label for>', () => {
  for (const m of html.matchAll(/<(?:input|select)\b[^>]*\sid="([^"]+)"/g)) {
    assert.match(html, new RegExp(`<label[^>]*for="${m[1]}"`), `#${m[1]} sin label`);
  }
});

test('pestañas con roles ARIA y 4 secciones', () => {
  assert.equal([...html.matchAll(/role="tab"/g)].length, 4);
  assert.equal([...html.matchAll(/role="tabpanel"/g)].length, 4);
  assert.match(html, /role="tablist"/);
  assert.match(html, /id="luz-frase"[\s\S]{0,0}/);
  assert.match(html, /aria-live="polite"[^>]*>\s*<p id="luz-frase"/);
  assert.match(html, /id="voz-respuesta"[^>]*aria-live="polite"/);
});

test('CSS: box-sizing global y sin causas de desborde', () => {
  assert.match(css, /\*,\s*\*::before,\s*\*::after\s*\{\s*box-sizing:\s*border-box/);
  assert.doesNotMatch(css, /overflow-x:\s*hidden/);
  assert.match(css, /repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /max-width:\s*359px/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /prefers-color-scheme/);
  assert.match(css, /safe-area-inset-bottom/);
});

test('CSS: ningún ancho fijo mayor que un celular pequeño', () => {
  for (const m of css.matchAll(/(?<![-\w])(width|min-width)\s*:\s*(\d+(?:\.\d+)?)px/g)) {
    assert.ok(Number(m[2]) <= 320, `${m[0]} supera 320px`);
  }
});

test('la versión visible y la caché coinciden (v12)', () => {
  assert.match(js, /const VERSION = 'v12'/);
  assert.match(leer('sw.js'), /cuidanoche-v12/);
});

test('el modo demo solo aparece con ?demo=1', () => {
  assert.match(html, /id="aj-demo"[^>]*\shidden/);
  assert.match(js, /get\('demo'\) === '1'/);
});

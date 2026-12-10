// Mide el desborde horizontal con Edge/Chrome sin cabeza: node tools/medir-desborde.mjs
// Carga la app en iframes de 320, 360 y 412 px, recorre las 4 pestañas (también en modo demo conectado)
// y comprueba document.documentElement.scrollWidth <= window.innerWidth. Con --capturas guarda PNG en ./capturas
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const run = promisify(execFile);
const raiz = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const NAVEGADORES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
const exe = process.env.NAVEGADOR || NAVEGADORES.find(existsSync);
if (!exe) { console.error('No encontré Chrome ni Edge. Defina NAVEGADOR=ruta.'); process.exit(2); }
const capturas = process.argv.includes('--capturas');

const harness = `<!doctype html><meta charset="utf-8"><body><pre id="r">…</pre><script type="module">
const ANCHOS = [320, 360, 412];
const PESTANAS = ['inicio', 'horario', 'historial', 'ajustes'];
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
for (const w of ANCHOS) for (const demo of [false, true]) {
  const f = document.createElement('iframe');
  f.style.cssText = 'width:' + w + 'px;height:700px;border:0';
  f.src = '/index.html' + (demo ? '?demo=1' : '');
  document.body.append(f);
  await new Promise((r) => f.addEventListener('load', r));
  await esperar(300);
  const d = f.contentDocument, v = f.contentWindow;
  if (demo) { d.getElementById('demo-sw').click(); await esperar(200); d.getElementById('btn-conectar').click(); await esperar(2500); }
  for (const p of PESTANAS) {
    d.getElementById('tab-' + p).click();
    await esperar(100);
    const sw = d.documentElement.scrollWidth, iw = v.innerWidth;
    out.push({ ancho: w, demo, pestana: p, scrollWidth: sw, innerWidth: iw, ok: sw <= iw });
  }
  f.remove();
}
document.getElementById('r').textContent = 'RESULTADO' + JSON.stringify(out);
</script>`;

// Una sola pestaña dentro de un iframe del ancho pedido (la ventana sin cabeza no baja de ~500 px).
const captura = (w, p, demo) => `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#888"><iframe id="f" style="width:${w}px;height:900px;border:0" src="/index.html${demo ? '?demo=1' : ''}"></iframe><script type="module">
const f = document.getElementById('f');
f.addEventListener('load', async () => { await new Promise((r) => setTimeout(r, 300)); ${demo ? "f.contentDocument.getElementById('demo-sw').click(); await new Promise((r) => setTimeout(r, 200)); f.contentDocument.getElementById('btn-conectar').click(); await new Promise((r) => setTimeout(r, 2500));" : ''} f.contentDocument.getElementById('tab-${p}').click(); });
</script>`;

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__captura.html') {
    res.setHeader('content-type', 'text/html');
    res.end(captura(Number(url.searchParams.get('w')), url.searchParams.get('p'), url.searchParams.get('demo') === '1'));
    return;
  }
  if (url.pathname === '/__medir.html') { res.setHeader('content-type', 'text/html'); res.end(harness); return; }
  const archivo = path.join(raiz, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!archivo.startsWith(raiz)) { res.statusCode = 403; res.end(); return; }
  try {
    const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
    res.setHeader('content-type', tipos[path.extname(archivo)] ?? 'application/octet-stream');
    res.end(await readFile(archivo));
  } catch { res.statusCode = 404; res.end(); }
});
await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${servidor.address().port}`;
const perfil = path.join(raiz, '.perfil-medicion');
const comunes = ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${perfil}`];

let codigo = 0;
try {
  const { stdout } = await run(exe, [...comunes, '--virtual-time-budget=60000', '--dump-dom', `${base}/__medir.html`], { maxBuffer: 1 << 24, timeout: 120000 });
  const m = /RESULTADO(\[.*?\])<\/pre>/s.exec(stdout.replaceAll('&quot;', '"'));
  if (!m) throw new Error('El navegador no devolvió resultados: ' + stdout.slice(0, 600));
  const filas = JSON.parse(m[1]);
  for (const f of filas) {
    console.log(`${f.ok ? 'OK ' : 'FALLA'} ${f.ancho}px ${f.demo ? 'demo ' : '     '}${f.pestana.padEnd(9)} scrollWidth=${f.scrollWidth} innerWidth=${f.innerWidth}`);
  }
  if (filas.some((f) => !f.ok)) codigo = 1;
  if (capturas) {
    await mkdir(path.join(raiz, 'capturas'), { recursive: true });
    for (const w of [320, 360, 412]) for (const p of ['inicio', 'horario', 'historial', 'ajustes']) {
      await run(exe, [...comunes, '--window-size=520,900', '--virtual-time-budget=8000', `--screenshot=${path.join(raiz, 'capturas', `${p}-${w}.png`)}`, `${base}/__captura.html?w=${w}&p=${p}&demo=1`], { timeout: 60000 });
    }
    console.log('Capturas en app/capturas/');
  }
} catch (e) {
  console.error(e.message); codigo = 2;
} finally {
  servidor.close();
}
process.exit(codigo);

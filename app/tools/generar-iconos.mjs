// Genera icono-192.png e icono-512.png (luna creciente) sin dependencias: node tools/generar-iconos.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const crcTabla = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTabla[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(tipo, datos) {
  const t = Buffer.from(tipo, 'ascii');
  const largo = Buffer.alloc(4); largo.writeUInt32BE(datos.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, datos])));
  return Buffer.concat([largo, t, datos, crc]);
}

const FONDO = [11, 16, 32];
const LUNA = [255, 213, 74];
const SS = 4; // supersampling para bordes suaves

// Cobertura de la luna en coordenadas 0..1: disco menos otro disco desplazado.
// Todo dentro de la zona segura (maskable: círculo central del 80 %).
function esLuna(x, y) {
  const dentro = (cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  return dentro(0.5, 0.5, 0.27) && !dentro(0.6, 0.43, 0.23);
}

function png(lado) {
  const crudo = Buffer.alloc((lado * 4 + 1) * lado);
  for (let y = 0; y < lado; y++) {
    crudo[y * (lado * 4 + 1)] = 0; // filtro: ninguno
    for (let x = 0; x < lado; x++) {
      let cubierto = 0;
      for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
        if (esLuna((x + (i + 0.5) / SS) / lado, (y + (j + 0.5) / SS) / lado)) cubierto++;
      }
      const a = cubierto / (SS * SS);
      const o = y * (lado * 4 + 1) + 1 + x * 4;
      for (let k = 0; k < 3; k++) crudo[o + k] = Math.round(FONDO[k] * (1 - a) + LUNA[k] * a);
      crudo[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0); ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bits, RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(crudo)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const lado of [192, 512]) {
  writeFileSync(fileURLToPath(new URL(`../icono-${lado}.png`, import.meta.url)), png(lado));
  console.log(`icono-${lado}.png`);
}

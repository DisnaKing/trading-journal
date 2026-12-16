/* Genera build/icon.ico sin dependencias: dibuja los pixeles a mano,
   los comprime como PNG y los envuelve en un contenedor ICO.
   Ejecutar con: node scripts/make-icon.mjs */

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZE = 256;
const RADIUS = 52;
const FRAME = 0;

// El azul de la interfaz, con la flecha en el mismo azul oscuro que
// usa el texto sobre los botones.
const FILL = [61, 155, 255];
const INK = [0, 20, 39];

/** Distancia al borde del cuadrado redondeado; negativa = fuera. */
function roundedRectDistance(x, y) {
  const half = SIZE / 2;
  const dx = Math.abs(x - half + 0.5) - (half - RADIUS);
  const dy = Math.abs(y - half + 0.5) - (half - RADIUS);
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  return RADIUS - (outside + Math.min(Math.max(dx, dy), 0));
}

/** Distancia de un punto al segmento a-b, para dibujar la linea del logo. */
function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const vx = bx - ax;
  const vy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

// Linea quebrada ascendente, como una cotizacion que sube.
const PATH = [
  [58, 176],
  [104, 126],
  [146, 158],
  [206, 84],
];
const STROKE = 15;

// Punta de flecha en el extremo superior derecho.
const ARROW = [
  [206, 84],
  [206, 128],
];
const ARROW2 = [
  [206, 84],
  [162, 84],
];

function buildPixels() {
  const data = Buffer.alloc(SIZE * SIZE * 4);

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;

      // Suavizado del borde: 1 px de transicion.
      const edge = roundedRectDistance(x, y);
      const alpha = Math.max(0, Math.min(1, edge));
      if (alpha <= 0) continue;

      const inFrame = x < FRAME || y < FRAME || x >= SIZE - FRAME || y >= SIZE - FRAME;
      let [r, g, b] = inFrame ? INK : FILL;

      // La flecha, por encima del fondo.
      let line = Infinity;
      for (let s = 0; s < PATH.length - 1; s++) {
        line = Math.min(line, distanceToSegment(x + 0.5, y + 0.5, PATH[s], PATH[s + 1]));
      }
      line = Math.min(line, distanceToSegment(x + 0.5, y + 0.5, ARROW[0], ARROW[1]));
      line = Math.min(line, distanceToSegment(x + 0.5, y + 0.5, ARROW2[0], ARROW2[1]));

      const onLine = Math.max(0, Math.min(1, STROKE / 2 - line + 0.5));
      r = r + (INK[0] - r) * onLine;
      g = g + (INK[1] - g) * onLine;
      b = b + (INK[2] - b) * onLine;

      data[i] = Math.round(r);
      data[i + 1] = Math.round(g);
      data[i + 2] = Math.round(b);
      data[i + 3] = Math.round(alpha * 255);
    }
  }

  return data;
}

/* ----------------------------- PNG ----------------------------- */

function crc32(buf) {
  let crc = ~0;
  for (const byte of buf) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type, body) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const typeAndBody = Buffer.concat([Buffer.from(type, 'ascii'), body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndBody));
  return Buffer.concat([length, typeAndBody, crc]);
}

function toPng(pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header[8] = 8; // bits por canal
  header[9] = 6; // RGBA
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  // Cada fila va precedida de su byte de filtro (0 = sin filtro).
  const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1));
  for (let y = 0; y < SIZE; y++) {
    raw[y * (SIZE * 4 + 1)] = 0;
    pixels.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ----------------------------- ICO ----------------------------- */

function toIco(png) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // tipo: icono
  header.writeUInt16LE(1, 4); // una sola imagen

  const entry = Buffer.alloc(16);
  entry[0] = 0; // 0 significa 256
  entry[1] = 0;
  entry[2] = 0; // paleta
  entry[3] = 0;
  entry.writeUInt16LE(1, 4); // planos
  entry.writeUInt16LE(32, 6); // bits por pixel
  entry.writeUInt32BE(0, 8);
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(6 + 16, 12);

  return Buffer.concat([header, entry, png]);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const png = toPng(buildPixels());

mkdirSync(join(root, 'build'), { recursive: true });
writeFileSync(join(root, 'build', 'icon.ico'), toIco(png));
writeFileSync(join(root, 'build', 'icon.png'), png);

console.log(`Icono generado: build/icon.ico (${png.length} bytes de PNG)`);

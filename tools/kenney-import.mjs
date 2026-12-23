#!/usr/bin/env node
/*
 * Imports the Kenney Fish Pack into the wallpaper – no dependencies.
 *  - copies the SVG files the wallpaper uses into wallpaper/assets/kenney/
 *  - measures each sprite's visible bounds and mean luminosity (from the PNG/Double version)
 *  - writes wallpaper/assets/kenney/manifest.js (sprite bounds + fish species)
 *
 * Usage:  node tools/kenney-import.mjs
 * Run it again only if you change the species list below or update the pack.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK = path.join(ROOT, 'assets', 'kenney_fish-pack');
const OUT = path.join(ROOT, 'wallpaper', 'assets', 'kenney');
const CELL = 64; // every sprite of the pack sits in a 64×64 cell (128×128 in PNG/Double)

// ---------------------------------------------------------------- species
// parts: images drawn side by side, each one cell wide (the eel is two cells).
// pl/en: names shown in the tooltip. They describe the shape, never the colour,
// because the wallpaper recolours every fish by process kind.
// role: 'predator' is used for games, 'fish' for applications.
const SPECIES = [
  { id: 'blue',   parts: ['fish_blue'],   role: 'fish',     wiggle: 0.8, speed: 1.0, pl: 'Smukła ryba',     en: 'Slender fish' },
  { id: 'green',  parts: ['fish_green'],  role: 'fish',     wiggle: 0.7, speed: 0.9, pl: 'Pękata ryba',     en: 'Round fish' },
  { id: 'grey',   parts: ['fish_grey'],   role: 'fish',     wiggle: 0.8, speed: 1.0, pl: 'Mały węgorz',     en: 'Small eel' },
  { id: 'orange', parts: ['fish_orange'], role: 'fish',     wiggle: 0.9, speed: 1.1, pl: 'Owalna ryba',     en: 'Oval fish' },
  { id: 'pink',   parts: ['fish_pink'],   role: 'fish',     wiggle: 0.9, speed: 1.1, pl: 'Krępa ryba',      en: 'Stubby fish' },
  { id: 'brown',  parts: ['fish_brown'],  role: 'fish',     wiggle: 0.3, speed: 0.6, pl: 'Rozdymka',        en: 'Pufferfish' },
  { id: 'red',    parts: ['fish_red'],    role: 'predator', wiggle: 0.7, speed: 1.2, pl: 'Duża ryba',       en: 'Big fish' },
  { id: 'eel',    parts: ['fish_grey_long_a', 'fish_grey_long_b'], role: 'predator', wiggle: 1.0, speed: 1.0, pl: 'Węgorz', en: 'Eel' },
];

// Skeleton shown when a program stops responding. The pack has none for the pufferfish
// and the eels, so they borrow the one of the most similar shape.
const BONES = { blue: 'fish_blue', green: 'fish_green', grey: 'fish_blue', orange: 'fish_orange', pink: 'fish_pink', brown: 'fish_green', red: 'fish_red', eel: 'fish_blue' };
for (const s of SPECIES) {
  const name = BONES[s.id] + '_skeleton';
  s.bones = { id: 'bones_' + s.id, parts: [name], outline: [name + '_outline'] };
}

// Background and decoration sprites used by js/core/environment.js.
const DECOR = {
  sandTop: letters('terrain_sand_top_', 'abcdefgh'),
  sand: letters('terrain_sand_', 'abcd'),
  dirtTop: letters('terrain_dirt_top_', 'abcdefgh'),
  dirt: letters('terrain_dirt_', 'abcd'),
  farTop: ['background_terrain_top'],
  far: ['background_terrain'],
  farRocks: ['background_rock_a', 'background_rock_b'],
  farWeeds: letters('background_seaweed_', 'abcdefgh'),
  rocks: ['rock_a', 'rock_b'],
  weeds: ['seaweed_grass_a', 'seaweed_grass_b', ...letters('seaweed_green_', 'abcd'), 'seaweed_orange_a', 'seaweed_orange_b', ...letters('seaweed_pink_', 'abcd')],
  bubbles: ['bubble_a', 'bubble_b', 'bubble_c'],
};

function letters(prefix, s) { return [...s].map((c) => prefix + c); }

// ---------------------------------------------------------------- minimal PNG reader (alpha + luminosity)
function readPng(file) {
  const buf = fs.readFileSync(file);
  let off = 8, width = 0, height = 0, depth = 0, type = 0, interlace = 0;
  let trns = null, plte = null; const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), kind = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (kind === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (kind === 'tRNS') trns = data;
    else if (kind === 'PLTE') plte = data;
    else if (kind === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  if (interlace) throw new Error(file + ': interlaced PNG not supported');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const bitsPerPixel = channels * depth;
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const stride = Math.ceil(width * bitsPerPixel / 8);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const pixels = Buffer.alloc(stride * height);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const cur = pixels.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 255;
    }
    prev = cur;
  }
  const alpha = new Uint8Array(width * height);
  const lum = new Float32Array(width * height); // blend-mode luminosity 0.3 R + 0.59 G + 0.11 B, 0..1
  const L = (r, g, b) => (0.3 * r + 0.59 * g + 0.11 * b) / 255;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let a = 255, l = 0;
      const o = y * stride;
      if (type === 3) {
        const bit = x * depth, byte = pixels[o + (bit >> 3)];
        const idx = depth === 8 ? byte : (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
        a = trns && idx < trns.length ? trns[idx] : 255;
        if (plte) l = L(plte[idx * 3], plte[idx * 3 + 1], plte[idx * 3 + 2]);
      } else if (type === 6) { a = pixels[o + x * 4 + 3]; l = L(pixels[o + x * 4], pixels[o + x * 4 + 1], pixels[o + x * 4 + 2]); }
      else if (type === 2) l = L(pixels[o + x * 3], pixels[o + x * 3 + 1], pixels[o + x * 3 + 2]);
      else if (type === 4) { a = pixels[o + x * 2 + 1]; l = pixels[o + x * 2] / 255; }
      else l = pixels[o + x] / 255;
      alpha[y * width + x] = a;
      lum[y * width + x] = l;
    }
  }
  return { width, height, alpha, lum };
}

/**
 * [x, y, w, h, lum]: visible bounds in cell units (0..64, rounded outward to 0.5)
 * and the mean luminosity (0..1) of the opaque pixels. The wallpaper uses lum to
 * recolour fish to the colour of their process kind without making them muddy.
 */
function measure(name) {
  const { width, height, alpha, lum } = readPng(path.join(PACK, 'PNG', 'Double', name + '.png'));
  let x0 = width, y0 = height, x1 = -1, y1 = -1, sum = 0, n = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const a = alpha[y * width + x];
    if (a > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (a > 128) { sum += lum[y * width + x]; n++; }
  }
  const meanLum = n ? Math.round(sum / n * 1000) / 1000 : 0.5;
  if (x1 < 0) return [0, 0, CELL, CELL, meanLum];
  const k = CELL / width;
  const f = (v) => Math.floor(v * k * 2) / 2, c = (v) => Math.ceil(v * k * 2) / 2;
  return [f(x0), f(y0), c(x1 + 1) - f(x0), c(y1 + 1) - f(y0), meanLum];
}

// ---------------------------------------------------------------- run
const names = new Set();
for (const s of SPECIES) for (const p of [...s.parts, ...s.bones.parts]) { names.add(p); names.add(p + '_outline'); }
for (const list of Object.values(DECOR)) for (const n of list) names.add(n);

fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.svg')) fs.unlinkSync(path.join(OUT, f));

const images = {};
for (const n of [...names].sort()) {
  const svg = path.join(PACK, 'Vector', n + '.svg');
  if (!fs.existsSync(svg)) throw new Error('missing ' + svg);
  fs.copyFileSync(svg, path.join(OUT, n + '.svg'));
  images[n] = measure(n);
}

const species = SPECIES.map((s) => ({ ...s, outline: s.parts.map((p) => p + '_outline') }));
const manifest = { cell: CELL, base: 'assets/kenney/', images, species, decor: DECOR };
const js = '/* Generated by tools/kenney-import.mjs from the Kenney Fish Pack (CC0) – do not edit by hand. */\n' +
  'window.ProcessPond = window.ProcessPond || {};\n' +
  'window.ProcessPond.ASSETS = ' + JSON.stringify(manifest, null, 1) + ';\n';
fs.writeFileSync(path.join(OUT, 'manifest.js'), js);
fs.copyFileSync(path.join(PACK, 'License.txt'), path.join(OUT, 'License.txt'));
console.log(`copied ${names.size} SVG files to wallpaper/assets/kenney/ and wrote manifest.js`);

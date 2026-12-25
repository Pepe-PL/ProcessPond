/*
 * The herald: a fish that quickly swims across the tank, from left to right, and tows
 * a banner with the title of the song that has just started, its artist, album and cover.
 *
 *   const h = new ProcessPond.Herald(sprites, species);
 *   h.announce({ title, artist, album, cover })   // all but the title may be missing; cover = a loaded image.
 *                               // A banner already on its way hurries off first.
 *   h.dismiss()                 // forget everything at once
 *   h.update(dt, world); h.draw(ctx)
 *
 * The banner is painted once per song into its own canvas; a frame only copies strips of it.
 */
(function (PP) {
  'use strict';

  const CROSSING = 8.5;    // s from the first glimpse of the fish to the last of the banner
  const HURRY = 3;         // times faster when the next song is already waiting
  const FONT = '"Segoe UI", system-ui, sans-serif';
  const CLOTH = '#fff6df', EDGE = '#f0752f', INK = '#17344c', INK2 = '#44586a', INK3 = '#7d8a93';

  function Herald(sprites, species) {
    this.sprites = sprites;
    this.sp = species;
    this.on = false;
    this.next = null;
    this.text = null;
    this.x = this.y = this.time = 0;
    this.banner = null;    // { canvas, w, h, key }
    this.festive = null;   // see festive.js: then it wears a hat
  }

  Herald.prototype.announce = function (song) {
    const clean = (s) => Array.from(String(s || '').replace(/\s+/g, ' ').trim()).slice(0, 200).join('');
    const text = { title: clean(song.title), artist: clean(song.artist), album: clean(song.album), cover: song.cover || null };
    if (text.album.toLowerCase() === text.title.toLowerCase()) text.album = ''; // singles: once is enough
    if (text.title) this.next = text;
  };

  Herald.prototype.dismiss = function () { this.on = false; this.next = this.text = this.banner = null; };

  /** Sizes follow the height of the screen, so the text is as readable in 4K as on a laptop. */
  Herald.prototype.measure = function (world) {
    this.font = Math.max(17, Math.min(world.h * 0.03, world.w * 0.03));
    this.h = this.font * (this.text.cover || this.text.album ? 3.9 : 2.9);
    this.len = this.font * 4.4;  // of the fish
    this.rope = this.font * 1.8;
  };

  /** The text, or as much of it as fits in max px with the font set in g. */
  function fitText(g, text, max) {
    if (g.measureText(text).width <= max) return text;
    const chars = Array.from(text);
    let lo = 0, hi = chars.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (g.measureText(chars.slice(0, mid).join('').trimEnd() + '…').width <= max) lo = mid; else hi = mid - 1;
    }
    return chars.slice(0, lo).join('').trimEnd() + '…';
  }
  PP.fitText = fitText; // also for labels.js

  /** Paints the banner, unless the one we have still fits the screen and the light. */
  Herald.prototype.paint = function (world, scale) {
    const key = [this.font, scale, this.sprites.fishGrade].join('|');
    if (this.banner && this.banner.key === key) return;
    const f = this.font, h = this.h, max = world.w * 0.55;
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d');
    let textW = f * 5, textH = 0;
    const lines = [];
    const add = (text, size, style, ink) => {
      if (!text) return;
      g.font = style + ' ' + f * size + 'px ' + FONT;
      const line = { text: fitText(g, text, max), font: g.font, ink, h: f * size * 1.22 };
      textW = Math.max(textW, g.measureText(line.text).width);
      textH += line.h;
      lines.push(line);
    };
    add(this.text.title, 1, '700', INK);
    add(this.text.artist, 0.78, '600', INK2);
    add(this.text.album, 0.7, 'italic 400', INK3);
    const cover = this.text.cover, side = cover ? h - f * 0.76 : 0; // a square next to the text
    const fork = f * 0.95, pad = f * 0.8, textX = fork + pad + (cover ? side + f * 0.6 : 0);
    const w = textX + textW + pad;

    canvas.width = Math.ceil(w * scale);
    canvas.height = Math.ceil(h * scale);
    g.scale(scale, scale);
    const cloth = (m) => { // m = distance from the edge; a forked tail on the left
      g.beginPath();
      g.moveTo(m * 2.2, m); g.lineTo(w - m, m); g.lineTo(w - m, h - m); g.lineTo(m * 2.2, h - m);
      g.lineTo(fork + m * 1.2, h / 2);
      g.closePath();
    };
    g.fillStyle = EDGE; cloth(0); g.fill();
    g.fillStyle = CLOTH; cloth(f * 0.16); g.fill();

    if (cover) {
      const cw = cover.naturalWidth || cover.width, ch = cover.naturalHeight || cover.height, cut = Math.min(cw, ch);
      g.imageSmoothingQuality = 'high';
      g.drawImage(cover, (cw - cut) / 2, (ch - cut) / 2, cut, cut, fork + pad * 0.8, (h - side) / 2, side, side);
    }
    g.textAlign = cover ? 'left' : 'center';
    g.textBaseline = 'middle';
    let y = (h - textH) / 2;
    for (const line of lines) {
      g.font = line.font;
      g.fillStyle = line.ink;
      g.fillText(line.text, cover ? textX : textX + textW / 2, y + line.h * 0.52);
      y += line.h;
    }
    this.sprites.multiply(canvas, this.sprites.fishGrade); // darker at night, like the fish
    this.banner = { canvas, w, h, key };
  };

  Herald.prototype.update = function (dt, world, scale) {
    if (!this.on) {
      if (!this.next) return;
      this.text = this.next;
      this.next = this.banner = null;
      this.on = true;
      this.time = 0;
      this.level = 0.2 + Math.random() * 0.2; // share of the height: above the reef, below the surface
      this.measure(world);
      this.x = -this.len / 2;
    }
    this.measure(world);
    this.paint(world, scale);
    this.time += dt;
    const total = world.w + this.len + this.rope + this.banner.w;
    // A fish swims in strokes, so the speed is not quite even.
    this.x += total / CROSSING * (this.next ? HURRY : 1) * (1 + 0.12 * Math.sin(this.time * 4)) * dt;
    this.y = world.h * this.level + Math.sin(this.time * 1.7) * this.font * 0.4;
    if (Math.random() < dt * 5) world.bubble(this.x + this.len * 0.45, this.y);
    if (this.x - this.len / 2 - this.rope - this.banner.w > world.w) { this.on = false; this.text = this.banner = null; }
  };

  Herald.prototype.draw = function (ctx) {
    if (!this.on || !this.banner) return;
    const { canvas, w, h } = this.banner;
    const right = this.x - this.len / 2 - this.rope;           // the banner's edge at the ropes
    const f = this.font;
    const wave = (d) => Math.sin(this.time * 6 - d / f * 0.55) * f * 0.22 * Math.min(1, 0.25 + d / (f * 9));
    const tail = this.x - this.len * 0.4, y0 = this.y + wave(0);

    ctx.save();
    ctx.strokeStyle = 'rgba(255,246,223,0.85)';
    ctx.lineWidth = Math.max(1, f * 0.07);
    ctx.beginPath();
    ctx.moveTo(right, y0 - h * 0.46); ctx.lineTo(tail, this.y); ctx.lineTo(right, y0 + h * 0.46);
    ctx.stroke();

    const n = Math.ceil(w / (f * 0.26)), step = w / n, sx = canvas.width / n;
    for (let i = 0; i < n; i++) {
      const d = w - (i + 0.5) * step;
      const more = i < n - 1 ? 1.6 : 0; // overlap, so no seams show
      ctx.drawImage(canvas, i * sx, 0, Math.min(sx + more * sx / step, canvas.width - i * sx), canvas.height,
        right - w + i * step, this.y - h / 2 + wave(d), step + more, h);
    }
    ctx.restore();
    this.sprites.draw(ctx, this.sp, this.x, this.y, this.len, 0, 1, this.time * 13, this.len * 0.05, Math.sin(this.time * 1.7 + 1.6) * 0.06, 1, false, undefined, this.festive && this.festive.hat(this.sp, 'app', this.len, 0));
  };

  PP.Herald = Herald;
})(window.ProcessPond = window.ProcessPond || {});

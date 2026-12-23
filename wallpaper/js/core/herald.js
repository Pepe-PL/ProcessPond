/*
 * The herald: a fish that quickly swims across the tank, from left to right, and tows
 * a banner with the title of the song that has just started and its artist.
 *
 *   const h = new ProcessPond.Herald(sprites, species);
 *   h.announce(title, artist)   // artist may be empty; a banner already on its way hurries off first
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
  const CLOTH = '#fff6df', EDGE = '#f0752f', INK = '#17344c', INK2 = '#5b6b78';

  function Herald(sprites, species) {
    this.sprites = sprites;
    this.sp = species;
    this.on = false;
    this.next = null;
    this.text = null;
    this.x = this.y = this.time = 0;
    this.banner = null;    // { canvas, w, h, key }
  }

  Herald.prototype.announce = function (title, artist) {
    const clean = (s) => Array.from(String(s || '').replace(/\s+/g, ' ').trim()).slice(0, 200).join('');
    const text = { title: clean(title), artist: clean(artist) };
    if (text.title) this.next = text;
  };

  Herald.prototype.dismiss = function () { this.on = false; this.next = this.text = this.banner = null; };

  /** Sizes follow the height of the screen, so the text is as readable in 4K as on a laptop. */
  Herald.prototype.measure = function (world) {
    this.font = Math.max(17, Math.min(world.h * 0.03, world.w * 0.03));
    this.h = this.font * 2.9;
    this.len = this.h * 1.45;   // of the fish
    this.rope = this.h * 0.55;
  };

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

  /** Paints the banner, unless the one we have still fits the screen and the light. */
  Herald.prototype.paint = function (world, scale) {
    const key = [this.font, scale, this.sprites.fishGrade].join('|');
    if (this.banner && this.banner.key === key) return;
    const f = this.font, h = this.h, max = world.w * 0.55;
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d');
    const titleFont = '700 ' + f + 'px ' + FONT, artistFont = '400 ' + f * 0.78 + 'px ' + FONT;
    g.font = titleFont;
    const title = fitText(g, this.text.title, max), w1 = g.measureText(title).width;
    g.font = artistFont;
    const artist = fitText(g, this.text.artist, max), w2 = g.measureText(artist).width;
    const fork = h * 0.32, pad = f * 0.8;
    const w = fork + pad * 2 + Math.max(w1, w2, f * 5);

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

    const cx = fork + (w - fork) / 2;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = INK;
    g.font = titleFont;
    g.fillText(title, cx, artist ? h * 0.36 : h * 0.5);
    g.fillStyle = INK2;
    g.font = artistFont;
    if (artist) g.fillText(artist, cx, h * 0.7);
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
    this.y = world.h * this.level + Math.sin(this.time * 1.7) * this.h * 0.14;
    if (Math.random() < dt * 5) world.bubble(this.x + this.len * 0.45, this.y);
    if (this.x - this.len / 2 - this.rope - this.banner.w > world.w) { this.on = false; this.text = this.banner = null; }
  };

  Herald.prototype.draw = function (ctx) {
    if (!this.on || !this.banner) return;
    const { canvas, w, h } = this.banner;
    const right = this.x - this.len / 2 - this.rope;           // the banner's edge at the ropes
    const wave = (d) => Math.sin(this.time * 6 - d * 5 / h * 0.32) * h * 0.075 * Math.min(1, 0.25 + d / (h * 3));
    const tail = this.x - this.len * 0.4, y0 = this.y + wave(0);

    ctx.save();
    ctx.strokeStyle = 'rgba(255,246,223,0.85)';
    ctx.lineWidth = Math.max(1, h * 0.025);
    ctx.beginPath();
    ctx.moveTo(right, y0 - h * 0.46); ctx.lineTo(tail, this.y); ctx.lineTo(right, y0 + h * 0.46);
    ctx.stroke();

    const n = Math.ceil(w / (h * 0.09)), step = w / n, sx = canvas.width / n;
    for (let i = 0; i < n; i++) {
      const d = w - (i + 0.5) * step;
      const more = i < n - 1 ? 0.6 : 0; // overlap, so no seams show
      ctx.drawImage(canvas, i * sx, 0, Math.min(sx + more * sx / step, canvas.width - i * sx), canvas.height,
        right - w + i * step, this.y - h / 2 + wave(d), step + more, h);
    }
    ctx.restore();
    this.sprites.draw(ctx, this.sp, this.x, this.y, this.len, 0, 1, this.time * 13, this.len * 0.05, Math.sin(this.time * 1.7 + 1.6) * 0.06, 1, false);
  };

  PP.Herald = Herald;
})(window.ProcessPond = window.ProcessPond || {});

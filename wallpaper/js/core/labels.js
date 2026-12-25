/*
 * Labels: the name and memory of the biggest fish, so that nobody has to look for them with the mouse.
 * A program that works hard also shows its processor use, and one that does not respond says so.
 *
 *   const l = new ProcessPond.Labels();
 *   l.pick(fish, count, above)  // after every process list: at most count fish get a label, the biggest ones
 *                               // and only those with more than above MB
 *   l.update(dt, world, scale, hovered, festive); l.draw(ctx, scale)
 *   ProcessPond.format.ram(MB), .cpu(0..1)   // also used by the tooltip
 *
 * A label is painted once into its own canvas and again only when its text changes; a frame only copies it.
 * It is a new canvas each time, because webgl.js keeps the first picture of every canvas.
 */
(function (PP) {
  'use strict';

  const LEAD = 1.05;               // a fish must be this many times bigger to take the label of another one
  const OVER = 1.02;               // ...and this many times over the limit to get one, so that it does not blink there
  const BUSY = 0.05, CALM = 0.03;  // processor use that shows up in the label, and the one that removes it
  const FADE = 0.3;                // s
  const EDGE = 6;                  // px between a label and the edge of the screen
  const FONT = '"Segoe UI", system-ui, sans-serif';

  PP.format = {
    cpu(v) { return !v ? '0%' : v < 0.01 ? '<1%' : Math.round(v * 100) + '%'; },
    ram(mb) {
      if (mb >= 1024) return (mb / 1024).toFixed(mb >= 10240 ? 0 : 1) + ' GB';
      if (mb >= 10) return Math.round(mb) + ' MB';
      return mb.toFixed(1) + ' MB';
    },
  };

  function Labels() { this.list = []; } // { fish, on, busy, alpha, shift, x, y, w, h, key, canvas }

  Labels.prototype.pick = function (fish, count, above) {
    const has = new Set();
    for (const l of this.list) if (l.on) has.add(l.fish);
    const size = (f) => f.ramMB * (has.has(f) ? LEAD : 1);
    const chosen = fish.filter((f) => !f.dead && f.state !== 'leave' && f.ramMB > above * (has.has(f) ? 1 : OVER))
      .sort((a, b) => size(b) - size(a)).slice(0, count);
    for (const l of this.list) l.on = chosen.includes(l.fish);
    for (const f of chosen) {
      if (!this.list.some((l) => l.fish === f)) this.list.push({ fish: f, on: true, busy: false, alpha: 0, shift: 0, x: 0, y: 0, w: 0, h: 0, key: '', canvas: null });
    }
  };

  Labels.prototype.paint = function (l, world, scale) {
    const f = l.fish;
    l.busy = f.cpu >= (l.busy ? CALM : BUSY);
    const size = Math.max(12, Math.min(world.h * 0.0135, world.w * 0.02, 40)); // as readable in 4K as on a laptop
    const name = f.label || f.name;
    const more = PP.format.ram(f.ramMB) + (f.hung ? ' · ' + PP.t('not responding') : l.busy ? ' · CPU ' + PP.format.cpu(f.cpu) : '');
    const key = [name, more, f.hung, size, scale].join('|');
    if (key === l.key) return;
    l.key = key;

    const canvas = document.createElement('canvas'), g = canvas.getContext('2d');
    const bold = '600 ' + size + 'px ' + FONT, plain = '400 ' + size + 'px ' + FONT;
    const max = Math.min(size * 16, world.w * 0.4), line = size * 1.3, padX = size * 0.65, padY = size * 0.32;
    g.font = bold;
    const top = PP.fitText(g, name, max), topW = g.measureText(top).width;
    g.font = plain;
    const low = PP.fitText(g, more, max), lowW = g.measureText(low).width;
    l.w = Math.ceil(Math.max(topW, lowW) + padX * 2);
    l.h = Math.ceil(line * 2 + padY * 2);
    canvas.width = Math.ceil(l.w * scale);
    canvas.height = Math.ceil(l.h * scale);

    g.scale(scale, scale); // the same colours as the tooltip in style.css
    g.beginPath();
    g.roundRect(0.5, 0.5, l.w - 1, l.h - 1, size * 0.5);
    g.fillStyle = 'rgba(4,24,36,0.74)';
    g.fill();
    g.strokeStyle = 'rgba(160,230,255,0.3)';
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = bold;
    g.fillStyle = '#e3f6ff';
    g.fillText(top, l.w / 2, padY + line * 0.5);
    g.font = plain;
    g.fillStyle = f.hung ? '#ffb4a2' : '#9fe7ff';
    g.fillText(low, l.w / 2, padY + line * 1.5);
    l.canvas = canvas;
  };

  /** hovered = the fish under the mouse: its tooltip says the same and more. festive: see festive.js, room for the hats. */
  Labels.prototype.update = function (dt, world, scale, hovered, festive) {
    for (const l of this.list) {
      const f = l.fish;
      if (f.dead || f.state === 'leave') l.on = false;
      const seen = l.on && f !== hovered && f.x > 0 && f.x < world.w;
      l.alpha = Math.max(0, Math.min(1, l.alpha + (seen ? dt : -dt) / FADE));
    }
    this.list = this.list.filter((l) => l.on || l.alpha > 0);

    const placed = [];
    for (const l of this.list) {
      if (l.on || !l.canvas) this.paint(l, world, scale); // one that fades away keeps its last text
      const f = l.fish, L = f.drawLen();
      const hat = !festive ? 0 : f.kind === 'game' ? 0.2 : 0.12;
      const low = Math.max(EDGE, world.h - EDGE - l.h);
      const clamp = (y) => Math.max(EDGE, Math.min(low, y));
      l.x = Math.max(EDGE, Math.min(Math.max(EDGE, world.w - EDGE - l.w), f.x - l.w / 2));
      const home = clamp(f.y - L * (f.sp.h / f.sp.w / 2 + hat) - 4 - l.h);

      // Where another label already is, this one glides above or below it, whichever is closer to where it is now.
      const free = (y) => placed.every((p) => l.x >= p.x + p.w + 4 || p.x >= l.x + l.w + 4 || y >= p.goal + p.h + 4 - 0.01 || p.goal >= y + l.h + 4 - 0.01);
      let goal = home;
      if (!free(home)) {
        let best = Infinity;
        for (const p of placed) {
          for (const y of [p.goal - l.h - 4, p.goal + p.h + 4]) {
            const far = Math.abs(y - (home + l.shift));
            if (y === clamp(y) && far < best && free(y)) { best = far; goal = y; }
          }
        }
      }
      l.goal = goal;
      if (l.alpha > 0) l.shift += (goal - home - l.shift) * Math.min(1, dt * 6);
      else l.shift = goal - home;
      l.y = clamp(home + l.shift);
      if (l.alpha > 0) placed.push(l);
    }
  };

  Labels.prototype.draw = function (ctx, scale) {
    for (const l of this.list) {
      if (!l.canvas || l.alpha <= 0) continue;
      ctx.save();
      ctx.globalAlpha = l.alpha;
      // Whole pixels keep the letters sharp.
      ctx.drawImage(l.canvas, Math.round(l.x * scale) / scale, Math.round(l.y * scale) / scale, l.canvas.width / scale, l.canvas.height / scale);
      ctx.restore();
    }
  };

  PP.Labels = Labels;
})(window.ProcessPond = window.ProcessPond || {});

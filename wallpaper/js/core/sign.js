/*
 * The sign on the seabed: a wooden board (assets/sign*.svg) with up to three lines of text.
 *
 *   PP.signText(mode, data)     the lines for it, or null = no sign.
 *       data = { date, cpu, mem, gpu, net, programs, song, text }; only the date is always needed. Modes:
 *       'auto'  in December like 'left', in the other months like 'day'
 *       'left'  days and hours to the end of the year; minutes on its last day, seconds in its last minute
 *       'day'   the day of the year: 361/365
 *       'load'  processor and memory
 *       'text'  the user's own words, with data in place of words like {time}, see VARIABLES
 *       'off'
 *   const s = new PP.Sign(sprites)
 *   s.load()                    a promise
 *   s.setLines(lines)           [{ text, size }], from signText
 *   s.setLook(look)             'one' (leg), 'two' (legs) or 'hanging' from a beam, where it swings
 *   s.place(x, y, unit)         the foot, buried in the sand, and px per unit of the SVG files
 *   s.draw(ctx, env)
 *
 * The board and the text are painted once each and again only when something changes. They are new
 * canvases each time, because webgl.js keeps the first picture of every canvas.
 */
(function (PP) {
  'use strict';

  /**
   * w, h: the picture; area: free for text; tilt: nobody hammers it in quite straight. All in units of
   * the SVG files, and the same scale for all, so the letters are about equally big.
   * swings: [x, y] of the point it hangs from; then the board has a file of its own, behind the frame.
   */
  const LOOKS = {
    one: { file: 'sign', w: 256, h: 232, area: { x: 24, y: 28, w: 208, h: 82 }, tilt: -0.03 },
    two: { file: 'sign-two', w: 310, h: 224, area: { x: 46, y: 34, w: 218, h: 86 }, tilt: 0 },
    hanging: { file: 'sign-hanging-board', frame: 'sign-hanging', w: 260, h: 222, area: { x: 60, y: 70, w: 188, h: 72 }, tilt: 0, swings: [154, 27] },
  };
  const INK = '#43260f';
  const FONT = 'ui-rounded, "Segoe UI", system-ui, sans-serif';
  const SMALL = 0.5;                                  // a caption, compared with the line above it
  const MOST_LINES = 3;                               // in the user's own text
  const LONGEST = 80, WORD = 28;                      // letters in one line, and in a name or title put into it
  const NONE = '–';                                   // for data that are not known now

  // ---------------------------------------------------------------- what it says
  const DAY = 86400000;
  /** The date on the clock as if there were no summer time, so every day has 24 hours. */
  const flat = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());

  /** "4 days", in the language of the page. */
  function amount(n, unit) {
    return new Intl.NumberFormat(document.documentElement.lang || 'en', { style: 'unit', unit, unitDisplay: 'long' }).format(n);
  }

  function timeLeft(date) {
    const left = Date.UTC(date.getFullYear() + 1, 0, 1) - flat(date);
    const days = Math.floor(left / DAY), hours = Math.floor(left / 3600000) % 24, minutes = Math.floor(left / 60000) % 60;
    const parts = days ? [[days, 'day'], [hours, 'hour']] : hours ? [[hours, 'hour'], [minutes, 'minute']] :
      minutes ? [[minutes, 'minute']] : [[Math.floor(left / 1000), 'second']];
    return parts.filter(([n]) => n).map(([n, unit]) => amount(n, unit)).join(' ');
  }

  function dayOfYear(date) {
    const start = Date.UTC(date.getFullYear(), 0, 1), all = Math.round((Date.UTC(date.getFullYear() + 1, 0, 1) - start) / DAY);
    return Math.floor((flat(date) - start) / DAY) + 1 + '/' + all;
  }

  const percent = (v) => (typeof v === 'number' ? Math.round(v * 100) + '%' : NONE);
  const local = (d, options) => new Intl.DateTimeFormat(document.documentElement.lang || 'en', options).format(d);
  const short = (v) => { const c = Array.from(String(v || '')); return !c.length ? NONE : c.length > WORD ? c.slice(0, WORD - 1).join('').trimEnd() + '…' : c.join(''); };

  /** Words in braces that the user can put in the text. The list for people is in README.md. */
  const VARIABLES = {
    time: ({ date }) => local(date, { hour: '2-digit', minute: '2-digit' }),
    date: ({ date }) => local(date, { day: 'numeric', month: 'long' }),
    weekday: ({ date }) => local(date, { weekday: 'long' }),
    year: ({ date }) => date.getFullYear(),
    day: ({ date }) => dayOfYear(date).split('/')[0],
    days: ({ date }) => dayOfYear(date).split('/')[1],
    left: ({ date }) => timeLeft(date),
    cpu: ({ cpu }) => percent(cpu),
    ram: ({ mem }) => percent(mem || undefined), // 0 = not known
    gpu: ({ gpu }) => percent(gpu),
    download: ({ net }) => (typeof net === 'number' ? new Intl.NumberFormat(document.documentElement.lang || 'en', { maximumFractionDigits: net < 1e7 ? 1 : 0 }).format(net / 1e6) + ' MB/s' : NONE),
    programs: ({ programs }) => (programs ? programs.length : NONE),
    biggest: ({ programs }) => short(programs && programs.length && nameOf(programs.reduce((a, b) => (b.ramMB > a.ramMB ? b : a)))),
    busiest: ({ programs }) => short(programs && programs.length && nameOf(programs.reduce((a, b) => ((b.cpu || 0) > (a.cpu || 0) ? b : a)))),
    song: ({ song }) => short(song && song.title),
    artist: ({ song }) => short(song && song.artist),
  };
  const nameOf = (p) => p.label || String(p.name).replace(/\.exe$/i, '');

  PP.signText = function (mode, data) {
    const { date, cpu, mem } = data;
    if (mode === 'auto') mode = date.getMonth() === 11 ? 'left' : 'day';
    switch (mode) {
      case 'left': return [{ text: timeLeft(date), size: 1 }, { text: PP.t('to the end of the year'), size: SMALL }];
      case 'day': return [{ text: dayOfYear(date), size: 1 }, { text: PP.t('day of the year'), size: SMALL }];
      case 'load': return [{ text: 'CPU ' + percent(cpu), size: 1 }].concat(mem ? { text: 'RAM ' + percent(mem), size: 1 } : []);
      case 'text': return ownText(data);
    }
    return null;
  };

  /**
   * The user's text: /n starts a new line, {word} is replaced with data. A word that is not in the list
   * stays as it is, so a typing mistake can be seen. Without /n a longer text goes into two lines.
   */
  function ownText(data) {
    const fill = (line) => line.replace(/\{\s*(\w+)\s*\}/g, (all, word) => {
      const name = word.toLowerCase();
      return Object.prototype.hasOwnProperty.call(VARIABLES, name) ? VARIABLES[name](data) : all;
    });
    const lines = String(data.text || '').split(/[/\\]n|\n/).slice(0, MOST_LINES)
      .map((line) => Array.from(fill(line).replace(/\s+/g, ' ').trim()).slice(0, LONGEST).join(''));
    if (!lines.some(Boolean)) return [];
    return (lines.length === 1 ? halves(lines[0]) : lines).map((text) => ({ text, size: 1 }));
  }

  /** Splits a longer text at the space nearest to its middle. */
  function halves(text) {
    if (text.length < 12) return [text];
    let best = -1;
    for (let i = text.indexOf(' '); i > 0; i = text.indexOf(' ', i + 1)) {
      if (best < 0 || Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2)) best = i;
    }
    return best < 0 ? [text] : [text.slice(0, best), text.slice(best + 1)];
  }

  // ---------------------------------------------------------------- the picture
  function Sign(sprites) {
    this.sprites = sprites;
    this.images = {};      // by the name of the file
    this.look = 'one';
    this.lines = null;
    this.x = this.y = this.unit = 0;
    this.board = this.frame = this.words = null; // { canvas, key }
  }

  Sign.prototype.load = function () {
    const files = [];
    for (const look of Object.values(LOOKS)) files.push(look.file, ...(look.frame ? [look.frame] : []));
    return Promise.all(files.map((file) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { this.images[file] = img; resolve(); };
      img.onerror = () => { console.warn('ProcessPond: missing', file); resolve(); };
      img.src = 'assets/' + file + '.svg';
    })));
  };

  Sign.prototype.setLines = function (lines) { this.lines = lines; };
  Sign.prototype.setLook = function (look) { this.look = LOOKS[look] ? look : 'one'; };
  Sign.prototype.place = function (x, y, unit) { this.x = x; this.y = y; this.unit = unit; };

  function canvasOf(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
    return c;
  }

  Sign.prototype.paintWood = function (file, look, s, festive) {
    const canvas = canvasOf(look.w * s, look.h * s);
    canvas.getContext('2d').drawImage(this.images[file], 0, 0, canvas.width, canvas.height);
    if (festive) festive.snow(canvas, 13 * s);
    this.sprites.multiply(canvas, this.sprites.fishGrade); // brighter at night than the sand, so it can be read
    return canvas;
  };

  Sign.prototype.paintWords = function (area, s) {
    const canvas = canvasOf(area.w * s, area.h * s), g = canvas.getContext('2d');
    const font = (size) => { g.font = '700 ' + size + 'px ' + FONT; };
    // Every line gets a share of the height, and shrinks when it is too wide.
    const rows = this.lines.reduce((sum, l) => sum + l.size, 0);
    const unit = Math.min(canvas.height / rows, canvas.height * 0.62);
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let y = (canvas.height - unit * rows) / 2;
    for (const line of this.lines) {
      const size = unit * line.size * 0.8;
      font(size);
      const wide = g.measureText(line.text).width;
      if (wide > canvas.width) font(size * canvas.width / wide);
      g.fillText(line.text, canvas.width / 2, y + unit * line.size / 2);
      y += unit * line.size;
    }
    this.sprites.multiply(canvas, this.sprites.fishGrade);
    return canvas;
  };

  /** How far the hanging board swings now: with the current like the plants, and to the music. */
  function swing(env) {
    return -(Math.sin(env.time * 0.9) * 0.014 + Math.min(0.24, env.current / 450) * 0.12 + env.lean * 0.035 + env.springs[0].x * 0.02);
  }

  Sign.prototype.draw = function (ctx, env) {
    const look = LOOKS[this.look], k = this.unit, festive = env.festive;
    if (!this.lines || !k || !this.images[look.file] || (look.frame && !this.images[look.frame])) return;
    const s = k * this.sprites.density;
    const light = this.look + '|' + s + '|' + this.sprites.fishGrade, key = light + '|' + !!festive;
    if (!this.board || this.board.key !== key) {
      this.board = { canvas: this.paintWood(look.file, look, s, festive), key };
      this.frame = look.frame ? { canvas: this.paintWood(look.frame, look, s, festive) } : null;
    }
    const says = light + '|' + this.lines.map((l) => l.text + '\n' + l.size).join('\n');
    if (!this.words || this.words.key !== says) this.words = { canvas: this.paintWords(look.area, s), key: says };

    const { area } = look;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(look.tilt);
    ctx.scale(k, k);
    ctx.translate(-look.w / 2, -look.h);
    ctx.save();
    if (look.swings) {
      const [x, y] = look.swings;
      ctx.translate(x, y);
      ctx.rotate(swing(env));
      ctx.translate(-x, -y);
    }
    ctx.drawImage(this.board.canvas, 0, 0, look.w, look.h);
    ctx.drawImage(this.words.canvas, area.x, area.y, area.w, area.h);
    ctx.restore();
    if (this.frame) ctx.drawImage(this.frame.canvas, 0, 0, look.w, look.h);
    ctx.restore();
  };

  PP.Sign = Sign;
})(window.ProcessPond = window.ProcessPond || {});

/*
 * Draws the aquarium with WebGL, behind the same calls as a 2D canvas (only the ones the aquarium uses).
 *
 * In WebKit every drawImage() of a 2D canvas is a separate job for the graphics process, and one frame
 * has about a thousand of them (every speck of plankton, every strip of a fish). Here they are collected
 * into one list of rectangles and sent together, which takes a fraction of the processor time.
 * Used by the macOS version (see macos.js); Lively keeps the ordinary canvas.
 *
 *   const ctx = ProcessPond.createGlContext(canvas)   // null when WebGL is not available
 *
 * Small images share one big texture (the atlas), so drawing them needs no switching. An image is
 * copied the first time it is drawn: a canvas must not be repainted after that.
 */
(function (PP) {
  'use strict';

  const ATLAS = 2048, BIG = 512;  // px; images with a longer side than BIG get a texture of their own
  const MAX = 8192;               // rectangles sent at once
  const VERTEX = 6;               // x, y, u, v, colour, light
  const IDLE = 300;               // frames after which an unused big texture is thrown away

  const VS = `
    attribute vec2 pos; attribute vec2 uv; attribute vec4 color; attribute float light;
    uniform vec2 size; varying vec2 vUv; varying vec4 vColor; varying float vLight;
    void main() {
      gl_Position = vec4(pos.x / size.x * 2.0 - 1.0, 1.0 - pos.y / size.y * 2.0, 0.0, 1.0);
      vUv = uv; vColor = vec4(color.rgb * color.a, color.a); vLight = light;
    }`;
  // Colours are premultiplied. With no alpha of its own a pixel is added to the picture ('lighter').
  const FS = `
    precision mediump float;
    uniform sampler2D image; varying vec2 vUv; varying vec4 vColor; varying float vLight;
    void main() { vec4 c = texture2D(image, vUv) * vColor; gl_FragColor = vec4(c.rgb, c.a * (1.0 - vLight)); }`;

  PP.createGlContext = function (canvas) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return null;

    const data = new ArrayBuffer(MAX * 4 * VERTEX * 4);
    const floats = new Float32Array(data), colors = new Uint32Array(data);
    let count = 0;             // rectangles waiting
    let current = null;        // their texture
    let program, sizeAt, atlas, shelf;
    let sprites = new WeakMap(); // image -> its copies, by how many times they were halved
    let big = new Map();         // image -> { texture, w, h, used }
    let frame = 0;

    const white = document.createElement('canvas');
    white.width = white.height = 4;
    const wg = white.getContext('2d');
    wg.fillStyle = '#fff';
    wg.fillRect(0, 0, 4, 4);

    function texture(w, h) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (w) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return t;
    }

    function setUp() {
      const shader = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; };
      program = gl.createProgram();
      gl.attachShader(program, shader(gl.VERTEX_SHADER, VS));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(program);
      gl.useProgram(program);
      sizeAt = gl.getUniformLocation(program, 'size');

      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      const bytes = VERTEX * 4;
      [['pos', 2, gl.FLOAT, false, 0], ['uv', 2, gl.FLOAT, false, 8], ['color', 4, gl.UNSIGNED_BYTE, true, 16], ['light', 1, gl.FLOAT, false, 20]]
        .forEach(([name, n, type, normal, at]) => {
          const a = gl.getAttribLocation(program, name);
          gl.enableVertexAttribArray(a);
          gl.vertexAttribPointer(a, n, type, normal, bytes, at);
        });
      const index = new Uint16Array(MAX * 6);
      for (let i = 0, v = 0; i < index.length; i += 6, v += 4) index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      big = new Map();
      count = 0;
      current = null;
      atlas = texture(ATLAS, ATLAS);
      emptyAtlas();
    }

    function emptyAtlas() {
      sprites = new WeakMap();
      shelf = { x: 0, y: 0, h: 0 };
    }

    function flush() {
      if (!count) return;
      gl.bindTexture(gl.TEXTURE_2D, current);
      gl.bufferData(gl.ARRAY_BUFFER, floats.subarray(0, count * 4 * VERTEX), gl.STREAM_DRAW);
      gl.drawElements(gl.TRIANGLES, count * 6, gl.UNSIGNED_SHORT, 0);
      count = 0;
    }

    /**
     * Copies an image into the atlas, with two empty pixels around it: one makes its edges smooth,
     * the other keeps out what an older image left next to it.
     */
    function store(image) {
      const w = image.width + 4, h = image.height + 4;
      if (shelf.x + w > ATLAS) shelf = { x: 0, y: shelf.y + shelf.h, h: 0 };
      if (shelf.y + h > ATLAS) { // full of old sizes and colours: start again with what is still in use
        flush();
        emptyAtlas();
      }
      const framed = document.createElement('canvas');
      framed.width = w; framed.height = h;
      framed.getContext('2d').drawImage(image, 2, 2);
      flush();
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, shelf.x, shelf.y, gl.RGBA, gl.UNSIGNED_BYTE, framed);
      const spot = { x: shelf.x + 2, y: shelf.y + 2, w: image.width, h: image.height };
      shelf.x += w;
      shelf.h = Math.max(shelf.h, h);
      return spot;
    }

    /** The copy to use when `image` is drawn at `scale`. Far smaller than the original it would flicker. */
    function small(image, scale) {
      let halvings = 0;
      while (scale < 0.6 && halvings < 5 && Math.min(image.width, image.height) >> (halvings + 1) >= 2) { scale *= 2; halvings++; }
      let copies = sprites.get(image);
      if (copies && copies[halvings]) return copies[halvings];
      let from = image;
      for (let i = 0; i < halvings; i++) {
        const half = document.createElement('canvas');
        half.width = Math.ceil(from.width / 2); half.height = Math.ceil(from.height / 2);
        half.getContext('2d').drawImage(from, 0, 0, half.width, half.height);
        from = half;
      }
      const spot = store(from); // may empty the atlas, so the list is looked up again
      copies = sprites.get(image);
      if (!copies) sprites.set(image, copies = []);
      return copies[halvings] = spot;
    }

    function large(image) {
      let t = big.get(image);
      if (!t) {
        flush();
        t = { texture: texture(), used: 0 };
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        big.set(image, t);
      }
      t.used = frame;
      return t;
    }

    // Current matrix (a, b, c, d, e, f as in a 2D canvas) and the saved states.
    let a = 1, b = 0, c = 0, d = 1, e = 0, f = 0;
    // Nothing below makes new lists for a drawing call: a frame has thousands, and WebKit lets
    // hundreds of megabytes of such leftovers pile up before it collects them.
    const stack = [];          // saved states, used again and again
    let depth = 0;             // how many of them are in use
    const path = [], points = [], circle = [0, 0, 0, 0, 0]; // the current path: straight lines, its points, or one circle
    let start = null, disc = null;
    const shapes = new Map();  // filled shapes, painted once in white
    const round = document.createElement('canvas');
    round.width = round.height = 64;
    const rg = round.getContext('2d');
    rg.fillStyle = '#fff';
    rg.arc(32, 32, 32, 0, Math.PI * 2);
    rg.fill();

    const parsed = new Map();
    const reader = white.cloneNode().getContext('2d', { willReadFrequently: true });
    function rgba(css) {
      let v = parsed.get(css);
      if (v) return v;
      reader.clearRect(0, 0, 1, 1);
      reader.fillStyle = css;
      reader.fillRect(0, 0, 1, 1);
      const p = reader.getImageData(0, 0, 1, 1).data;
      if (parsed.size > 200) parsed.clear();
      parsed.set(css, v = [p[0] | p[1] << 8 | p[2] << 16, p[3] / 255]);
      return v;
    }

    function quad(tex, u0, v0, u1, v1, x0, y0, x1, y1, rgb, alpha, light) {
      if (tex !== current || count === MAX) { flush(); current = tex; }
      const color = (rgb | Math.round(Math.max(0, Math.min(1, alpha)) * 255) << 24) >>> 0;
      let o = count++ * 4 * VERTEX;
      for (let i = 0; i < 4; i++, o += VERTEX) {
        const x = i & 1 ? x1 : x0, y = i & 2 ? y1 : y0;
        floats[o] = a * x + c * y + e;
        floats[o + 1] = b * x + d * y + f;
        floats[o + 2] = i & 1 ? u1 : u0;
        floats[o + 3] = i & 2 ? v1 : v0;
        colors[o + 4] = color;
        floats[o + 5] = light;
      }
    }

    function line(x0, y0, x1, y1) {
      const dx = x1 - x0, dy = y1 - y0, length = Math.hypot(dx, dy);
      if (!length) return;
      ctx.save();
      ctx.transform(dx / length, dy / length, -dy / length, dx / length, x0, y0);
      const [rgb, alpha] = rgba(ctx.strokeStyle);
      image(white, 0, 0, 4, 4, 0, -ctx.lineWidth / 2, length, ctx.lineWidth, rgb, alpha);
      ctx.restore();
    }

    /** The picture of a closed shape with straight sides, sharp at the size it is drawn now. */
    function shape() {
      const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
      const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
      const s = Math.max(Math.hypot(a, b), Math.hypot(c, d));
      const W = Math.min(BIG, Math.max(2, Math.ceil(w * s))), H = Math.min(BIG, Math.max(2, Math.ceil(h * s)));
      const key = W + '|' + H + '|' + points.map((p) => Math.round((p[0] - x) / w * 200) + ',' + Math.round((p[1] - y) / h * 200)).join(' ');
      let img = shapes.get(key);
      if (!img) {
        img = document.createElement('canvas');
        img.width = W; img.height = H;
        const g = img.getContext('2d');
        g.fillStyle = '#fff';
        for (const p of points) g.lineTo((p[0] - x) / w * W, (p[1] - y) / h * H);
        g.fill();
        if (shapes.size > 60) shapes.clear();
        shapes.set(key, img);
      }
      return { img, x, y, w, h };
    }

    function image(img, sx, sy, sw, sh, x, y, w, h, rgb, alpha) {
      alpha *= ctx.globalAlpha;
      if (alpha <= 0 || !sw || !sh) return;
      const light = ctx.globalCompositeOperation === 'lighter' ? 1 : 0;
      const W = img.width, H = img.height;
      if (W > BIG || H > BIG) {
        const t = large(img);
        quad(t.texture, sx / W, sy / H, (sx + sw) / W, (sy + sh) / H, x, y, x + w, y + h, rgb, alpha, light);
        return;
      }
      const s = small(img, Math.max(Math.abs(w / sw) * Math.hypot(a, b), Math.abs(h / sh) * Math.hypot(c, d)));
      const kx = s.w / W, ky = s.h / H; // the copy may be smaller
      let u0 = sx * kx, v0 = sy * ky, u1 = Math.min(W, sx + sw) * kx, v1 = Math.min(H, sy + sh) * ky;
      const px = w / (sw * kx), py = h / (sh * ky);
      let x0 = x, y0 = y, x1 = x + w, y1 = y + h;
      // Outer edges take in the empty pixel around the image; cuts inside it stay exact.
      if (sx <= 0) { u0 -= 1; x0 -= px; }
      if (sy <= 0) { v0 -= 1; y0 -= py; }
      if (sx + sw >= W) { u1 += 1; x1 += px; }
      if (sy + sh >= H) { v1 += 1; y1 += py; }
      quad(atlas, (s.x + u0) / ATLAS, (s.y + v0) / ATLAS, (s.x + u1) / ATLAS, (s.y + v1) / ATLAS, x0, y0, x1, y1, rgb, alpha, light);
    }

    const ctx = {
      canvas,
      globalAlpha: 1, globalCompositeOperation: 'source-over',
      fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, imageSmoothingEnabled: true,
      dash: [],

      save() {
        const s = stack[depth] || (stack[depth] = {});
        depth++;
        s.a = a; s.b = b; s.c = c; s.d = d; s.e = e; s.f = f;
        s.alpha = ctx.globalAlpha; s.mode = ctx.globalCompositeOperation;
        s.fill = ctx.fillStyle; s.stroke = ctx.strokeStyle; s.width = ctx.lineWidth; s.dash = ctx.dash;
      },
      restore() {
        if (!depth) return;
        const s = stack[--depth];
        a = s.a; b = s.b; c = s.c; d = s.d; e = s.e; f = s.f;
        ctx.globalAlpha = s.alpha; ctx.globalCompositeOperation = s.mode;
        ctx.fillStyle = s.fill; ctx.strokeStyle = s.stroke; ctx.lineWidth = s.width; ctx.dash = s.dash;
      },
      setTransform(a1, b1, c1, d1, e1, f1) { a = a1; b = b1; c = c1; d = d1; e = e1; f = f1; },
      transform(a1, b1, c1, d1, e1, f1) {
        const na = a * a1 + c * b1, nb = b * a1 + d * b1, nc = a * c1 + c * d1, nd = b * c1 + d * d1;
        e += a * e1 + c * f1;
        f += b * e1 + d * f1;
        a = na; b = nb; c = nc; d = nd;
      },
      translate(x, y) { e += a * x + c * y; f += b * x + d * y; },
      scale(x, y) { a *= x; b *= x; c *= y; d *= y; },
      rotate(angle) { const k = Math.cos(angle), s = Math.sin(angle); ctx.transform(k, s, -s, k, 0, 0); },

      drawImage(img, ...r) {
        if (r.length === 8) image(img, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], 0xffffff, 1);
        else image(img, 0, 0, img.width, img.height, r[0], r[1], r.length > 2 ? r[2] : img.width, r.length > 2 ? r[3] : img.height, 0xffffff, 1);
      },
      fillRect(x, y, w, h) {
        const [rgb, alpha] = rgba(ctx.fillStyle);
        const s = small(white, 1), m = (s.x + 2) / ATLAS, n = (s.y + 2) / ATLAS;
        quad(atlas, m, n, m, n, x, y, x + w, y + h, rgb, alpha * ctx.globalAlpha, ctx.globalCompositeOperation === 'lighter' ? 1 : 0);
      },

      setLineDash(list) { ctx.dash = list; },
      beginPath() { path.length = points.length = 0; start = disc = null; },
      moveTo(x, y) { start = [x, y]; points.push(start); },
      lineTo(x, y) { if (start) path.push([start[0], start[1], x, y]); start = [x, y]; points.push(start); },
      closePath() { if (points.length > 1) ctx.lineTo(points[0][0], points[0][1]); },
      arc(x, y, r, from, to) {
        circle[0] = x; circle[1] = y; circle[2] = r; circle[3] = from; circle[4] = to;
        disc = circle;
      },
      dashes([x, y, r, from, to]) { // each dash is short enough to be straight
        const [on, off] = ctx.dash.length ? ctx.dash : [3, 0], turn = (on + off) / r;
        for (let t = from; t < to; t += turn) {
          const end = Math.min(to, t + on / r);
          path.push([x + Math.cos(t) * r, y + Math.sin(t) * r, x + Math.cos(end) * r, y + Math.sin(end) * r]);
        }
      },
      /** One whole circle, or one shape with straight sides. */
      fill() {
        const [rgb, alpha] = rgba(ctx.fillStyle);
        if (disc) { const [x, y, r] = disc; image(round, 0, 0, 64, 64, x - r, y - r, r * 2, r * 2, rgb, alpha); }
        if (points.length > 2) { const s = shape(); image(s.img, 0, 0, s.img.width, s.img.height, s.x, s.y, s.w, s.h, rgb, alpha); }
      },
      stroke() { if (disc) ctx.dashes(disc); for (const p of path) line(p[0], p[1], p[2], p[3]); },

      /** Call before and after each picture. */
      begin() {
        frame++;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(sizeAt, canvas.width, canvas.height);
      },
      end() {
        flush();
        if (frame % IDLE) return;
        for (const [img, t] of big) if (frame - t.used >= IDLE) { gl.deleteTexture(t.texture); big.delete(img); }
      },
    };

    canvas.addEventListener('webglcontextlost', (event) => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', setUp);
    setUp();
    return ctx;
  };
})(window.ProcessPond = window.ProcessPond || {});

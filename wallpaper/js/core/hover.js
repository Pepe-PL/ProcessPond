/*
 * Hit-testing: which creature is under the pointer.
 * Called only on mouse movement (and a few times per second while the
 * pointer rests), never every frame.
 */
(function (PP) {
  'use strict';

  /** fish: sorted far -> near; plankton: any order. Returns the creature or null. */
  function hitTest(fish, plankton, x, y) {
    // Nearest fish first.
    for (let i = fish.length - 1; i >= 0; i--) {
      const f = fish[i];
      if (f.dead || f.alpha <= 0) continue;
      const L = f.drawLen();
      const H = L * f.sp.h / f.sp.w;
      // Ellipse slightly smaller than the sprite box: sprites have transparent corners.
      const ex = (x - f.x) / (L * 0.46);
      const ey = (y - f.y) / (H * 0.42);
      if (ex * ex + ey * ey <= 1) return f;
    }
    let best = null, bestD = Infinity;
    for (let i = 0; i < plankton.length; i++) {
      const p = plankton[i];
      if (p.dead) continue;
      const R = Math.max(9, p.r * 3);
      const dx = x - p.x, dy = y - p.y, d = dx * dx + dy * dy;
      if (d < R * R && d < bestD) { best = p; bestD = d; }
    }
    return best;
  }

  PP.hover = { hitTest };
})(window.ProcessPond = window.ProcessPond || {});

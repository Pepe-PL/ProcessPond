/*
 * Frame loop with an FPS cap.
 * Between frames it sleeps with setTimeout instead of spinning requestAnimationFrame,
 * so at 30 FPS the page wakes up ~30 times per second, not 60+.
 * stop() cancels everything: no timers and no rAF while paused.
 */
(function (PP) {
  'use strict';

  PP.createLoop = function createLoop(tick, fps) {
    let interval = 1000 / (fps || 30);
    let running = false;
    let rafId = 0;
    let timerId = 0;
    let last = 0;

    // Sleep until shortly before the next frame is due, then let rAF align it to vsync.
    // A frame is drawn when at least (interval - 4 ms) have passed, so on a 60 Hz
    // screen a 30 FPS cap draws exactly every second vsync.
    function schedule(frameStart) {
      const delay = interval - 8 - (performance.now() - frameStart);
      if (delay > 1) {
        timerId = setTimeout(() => { timerId = 0; rafId = requestAnimationFrame(frame); }, delay);
      } else {
        rafId = requestAnimationFrame(frame);
      }
    }

    function frame(now) {
      rafId = 0;
      if (!running) return;
      if (last && now - last < interval - 4) { // woke up a vsync too early
        rafId = requestAnimationFrame(frame);
        return;
      }
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 30;
      last = now;
      tick(dt, now);
      if (running) schedule(now);
    }

    return {
      start() {
        if (running) return;
        running = true;
        last = 0;
        rafId = requestAnimationFrame(frame);
      },
      stop() {
        running = false;
        if (rafId) cancelAnimationFrame(rafId);
        if (timerId) clearTimeout(timerId);
        rafId = timerId = 0;
      },
      setFps(n) { interval = 1000 / Math.max(5, Math.min(120, n || 30)); },
      get running() { return running; },
    };
  };
})(window.ProcessPond = window.ProcessPond || {});

/*
 * Follows the beat of the music from loudness readings (about 100 per second).
 *
 *   const d = ProcessPond.createBeatDetector();
 *   d.push(bass, mid, ms)   // 0, or the strength 0..1 of a beat that is happening right now
 *   d.period                // ms between beats, 0 while the tempo is not known
 *   d.level                 // how loud it is now, 0..1; 1 = the loudest moment of the last ~20 s.
 *                           // Single notes change it only a little, longer passages fully
 *
 * Reacting to each loud moment is not enough: it misses soft drums and jumps at bass notes
 * between them. So it works like a listener does:
 *   1. "novelty" = how suddenly the sound got louder (relative, so quiet songs work too);
 *   2. the tempo is the distance at which the last seconds of novelty repeat best;
 *   3. the next beat is predicted from that, so the plants do not wait for the sound.
 * Until a tempo is found (the first ~2.5 s, or music without one) clear drum hits count as beats.
 */
(function (PP) {
  'use strict';

  const STEP = 10;                 // ms per slot of the history
  const SIZE = 800;                // 8 s of it
  const MIN_LAG = 34, MAX_LAG = 100; // 60 to 176 beats a minute
  const SLOWEST = 110;             // 55 beats a minute, for songs with a slow pulse (see plan)
  const LIKELY_LAG = 52;           // when several tempos fit, the one near 115 is preferred
  // The plants start this many ms before the predicted moment: a beat is recognised a little after
  // it starts, and a frame needs time to be drawn. (The helper hears sound ~20 ms before you do.)
  const LEAD = 35;
  // How far one note or drum hit may move `level` from its mean of the last ~1.5 s. Songs with drums
  // stay within this anyway; without it the notes of a calm piano piece would throw the plants up
  // and down. How loud the sound is must not matter: we hear it after the player's volume slider.
  const JUMP = 0.12;
  const MIN_GAP = 260;             // ms between two beats without a known tempo

  PP.createBeatDetector = function () {
    const history = new Float32Array(SIZE); // ring; `slot` counts all slots so far
    const score = new Float32Array(MAX_LAG + 2);
    let slot, start, last, bass1, bass2, mid1, mid2, peakBass, peakMid, slowBass, slowMid, mean, top, beatAt, lag, next, power, planAt, loudest, level, steady, heard;

    function reset(ms) {
      history.fill(0);
      slot = 0; start = last = ms;
      peakBass = peakMid = mean = top = lag = power = loudest = level = steady = heard = 0;
      slowBass = slowMid = null;
      bass1 = bass2 = mid1 = mid2 = 0;
      beatAt = next = -1e9;
      planAt = ms + 2500;
    }
    reset(-1e9);

    const at = (i) => history[((i % SIZE) + SIZE) % SIZE];

    /** Tempo and phase from the history. */
    function plan() {
      const n = Math.min(slot, SIZE), from = slot - n;
      let avg = 0, energy = 0;
      for (let i = from; i < slot; i++) avg += at(i);
      avg /= n;
      for (let i = from; i < slot; i++) energy += (at(i) - avg) * (at(i) - avg);
      if (energy < 1e-6) { lag = 0; return; }

      let best = 0;
      const similar = (l) => {
        let s = 0;
        // A window of 3 slots: real drummers and rounding move beats by a few ms.
        for (let i = from + l + 1; i < slot; i++) s += (at(i) - avg) * (0.5 * at(i - l - 1) + at(i - l) + (l > 1 ? 0.5 * at(i - l + 1) : 0) - 2 * avg);
        return s / energy / (1 - l / n) / 2;
      };
      for (let l = MIN_LAG; l <= MAX_LAG; l++) {
        const o = Math.log2(l / LIKELY_LAG);
        // A beat also repeats after two beats and after a bar of four. The current tempo gets a small bonus, so it does not flip.
        const keep = lag && (Math.abs(l - lag) <= 2 || Math.abs(2 * l - lag) <= 3) ? 1.2 : 1;
        score[l] = (similar(l) + 0.6 * similar(2 * l) + (4 * l < n * 0.6 ? 0.6 * similar(4 * l) : 0)) * Math.exp(-o * o * 1.1) * keep;
        if (score[l] > score[best] || !best) best = l;
      }
      // Harder to win than to keep, so the plants do not stop and start.
      if (score[best] < (lag ? 0.18 : 0.25)) { lag = 0; return; }
      let l = best;
      if (best > MIN_LAG && best < MAX_LAG) { // between the slots
        const a = score[best - 1], b = score[best], c = score[best + 1], d = a - 2 * b + c;
        if (d < 0) l += Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d));
      }
      // Every second beat much stronger: people feel the slower pulse, so dance to that one.
      if (2 * l <= SLOWEST) {
        const twice = Math.round(2 * l), slow = Math.max(similar(twice - 1), similar(twice), similar(twice + 1));
        if (slow > similar(best) * (lag > 1.5 * l ? 0.8 : 1.25)) l *= 2;
      }

      // Phase: how long ago the last beat was, so that beats land on the most novelty.
      let phase = 0, most = -1, plain = 0;
      for (let p = 0; p < l; p++) {
        let s = 0, w = 1, all = 0;
        for (let t = p; t < n - 2; t += l, w *= 0.88) {
          const i = slot - 1 - Math.round(t);
          s += w * (at(i) + 0.6 * (at(i - 1) + at(i + 1)));
          all += w * 2.2;
        }
        const mean = s / all;
        if (lag && next > 0) { // stay with the current beats unless others fit clearly better
          const off = ((last - p * STEP - next) / (l * STEP)) % 1, near = Math.abs(off - Math.round(off));
          if (near < 0.12) s *= 1.25;
        }
        if (s > most) { most = s; phase = p; plain = mean; }
      }
      lag = l;
      power = plain; // how clearly the beats stand out
      next = last - phase * STEP;
      while (next <= Math.max(last, beatAt + lag * STEP * 0.5)) next += lag * STEP;
    }

    return {
      get period() { return lag * STEP; },
      get level() { return Math.max(steady - JUMP, Math.min(steady + JUMP, level)); },
      push(bass, mid, ms) {
        if (ms - last > 700) reset(ms); // the music has just started
        const dt = Math.max(1, Math.min(100, ms - last)) / 1000;
        last = ms;
        // 10 ms is shorter than one wave of a deep bass, so single readings ripple. The loudest of
        // three is steady and still rises at once.
        const bassNow = bass, midNow = mid;
        bass = Math.max(bass, bass1, bass2); mid = Math.max(mid, mid1, mid2);
        bass2 = bass1; bass1 = bassNow; mid2 = mid1; mid1 = midNow;

        // In decibels, as we hear it: 20 dB below the loudest moment counts as silence.
        loudest = Math.max(mid, loudest * Math.exp(-dt / 20), 1e-6);
        level = Math.max(0, 1 + Math.log10(mid / loudest + 1e-9));

        heard = Math.min(1.5, heard + dt);
        steady += (level - steady) * Math.min(1, dt / heard);

        peakBass = Math.max(bass, peakBass * Math.exp(-dt / 5), 1e-6);
        peakMid = Math.max(mid, peakMid * Math.exp(-dt / 5), 1e-6);
        const b = Math.log(0.2 * peakBass + bass), a = Math.log(0.2 * peakMid + mid);
        if (slowBass === null) { slowBass = b; slowMid = a; }
        const novelty = Math.max(0, b - slowBass) + 1.5 * Math.max(0, a - slowMid);
        const k = 1 - Math.exp(-dt / 0.06);
        slowBass += (b - slowBass) * k;
        slowMid += (a - slowMid) * k;
        const hit = novelty > 0.2 && novelty > mean * 2 && novelty > top * 0.45;
        mean += (novelty - mean) * (1 - Math.exp(-dt / 1.5));
        top = Math.max(novelty, top * Math.exp(-dt / 2));

        // Readings may come in bunches, so the slot follows the clock.
        const until = Math.floor((ms - start) / STEP) + 1;
        if (until <= slot) { const i = (slot - 1 + SIZE) % SIZE; history[i] = Math.max(history[i], novelty); }
        while (slot < until) { history[slot % SIZE] = slot === until - 1 ? novelty : 0; slot++; } // skipped slots were silent

        if (ms >= planAt) { planAt = ms + 250; plan(); }

        if (lag) {
          if (ms < next - LEAD) return 0;
          beatAt = ms;
          do next += lag * STEP; while (next - LEAD <= ms);
          return Math.min(1, 0.25 + 0.6 * power);
        }
        if (!hit || ms - beatAt < MIN_GAP) return 0;
        beatAt = ms;
        return Math.min(1, 0.6 * novelty / top); // less sure, so a smaller move
      },
    };
  };
})(window.ProcessPond = window.ProcessPond || {});

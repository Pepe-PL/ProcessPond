/*
 * Creatures: Fish (apps and games) and Plankton (system processes).
 * All positions are in CSS pixels of the view. `world` is the shared state
 * passed by the aquarium: { w, h, cpu, current, predators, fish, time }.
 */
(function (PP) {
  'use strict';

  const TAU = Math.PI * 2;
  const FRY_SECONDS = 6;

  /** Identity of a creature: `id` for a program made of several processes, otherwise the pid. */
  PP.processKey = function (proc) { return proc.id != null ? proc.id : proc.pid; };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /** 0..1 on a log scale: 8 MB -> 0, 8 GB -> 1. */
  function ramScale(ramMB) {
    return clamp((Math.log2(Math.max(ramMB, 1)) - 3) / 10, 0, 1);
  }

  /**
   * Fish length in px for a given RAM use and view height.
   * Steep curve so that size differences are easy to see. At 1080p:
   * 10 MB ≈ 20 px, 50 MB ≈ 57 px, 200 MB ≈ 113 px, 500 MB ≈ 160 px, 2 GB ≈ 245 px, 8 GB ≈ 345 px.
   * Size depends on RAM only (no bonus for games), so equal RAM = equal size.
   */
  function lengthFor(ramMB, viewH) {
    return viewH * (0.018 + 0.3 * Math.pow(ramScale(ramMB), 1.6));
  }

  /** Depth makes far fish only a little smaller, so size keeps showing RAM; haze shows depth. */
  const DEPTH_SHRINK = 0.15;

  function swimTop(world) { return world.h * 0.07; }
  function swimBottom(world) { return world.floorY ? world.floorY - 15 : world.h * 0.8; }

  // ---------------------------------------------------------------- Fish
  function Fish(proc, kind, sp, world, isNew) {
    this.type = 'fish';
    this.key = PP.processKey(proc);
    this.pid = proc.pid;
    this.name = proc.name;
    this.count = proc.count || 1;
    this.ramMB = proc.ramMB;
    this.kind = kind;
    this.sp = sp;
    this.hung = false;     // the program does not respond: the fish is a drifting skeleton
    this.cpu = 0;          // share of the whole processor, 0..1
    this.activity = 0;     // how lively that makes the fish, 0..1, smoothed
    this.bubbleAcc = 0;
    this.school = -1;      // index in world.schools, or -1 for a fish that swims alone
    // Place inside a school: denser in the middle.
    const a = Math.random() * TAU, d = Math.pow(Math.random(), 0.7) * world.h * 0.085;
    this.ox = Math.cos(a) * d * 1.7;
    this.oy = Math.sin(a) * d;
    // Tall sprites (seahorse, angelfish) are drawn narrower so that the visible size,
    // not just the width, follows RAM use. 1.8 is a typical fish width/height ratio.
    this.aspectK = clamp(Math.sqrt((sp.w / sp.h) / 1.8), 0.55, 1.3);
    // Games swim in front, background processes keep to the back of the tank.
    this.z = kind === 'game' ? Math.random() * 0.5 : kind === 'background' ? 0.5 + Math.random() * 0.5 : Math.random();
    this.baseLen = lengthFor(proc.ramMB, world.h);
    this.grow = isNew ? 0.3 : 1;
    this.len = this.baseLen * this.grow;
    this.phase = Math.random() * TAU;
    this.wander = Math.random() * TAU;
    this.alpha = 1;
    this.dead = false;
    this.highlight = false;
    this.preyKey = null;
    this.huntTimer = 4 + Math.random() * 8;

    const top = swimTop(world), bottom = swimBottom(world);
    if (isNew) {
      // A new process swims in from a side edge as small fry.
      const side = Math.random() < 0.5 ? -1 : 1;
      this.state = 'enter';
      this.x = side < 0 ? -this.len : world.w + this.len;
      this.y = top + Math.random() * (bottom - top);
      this.tx = world.w * (0.2 + Math.random() * 0.6);
      this.ty = top + Math.random() * (bottom - top);
      this.enterTime = 0;
    } else {
      // Processes already running at start-up are simply there.
      this.state = 'swim';
      this.x = Math.random() * world.w;
      this.y = top + Math.random() * (bottom - top);
    }
    const dir = isNew ? (this.x < 0 ? 1 : -1) : (Math.random() < 0.5 ? -1 : 1);
    this.vx = dir * 30;
    this.vy = 0;
    this.face = dir;
    this.tilt = 0;
  }

  Fish.prototype.drawLen = function () { return this.len * (1 - DEPTH_SHRINK * this.z) * this.aspectK; };

  Fish.prototype.setRam = function (ramMB, world) {
    this.ramMB = ramMB;
    this.baseLen = lengthFor(ramMB, world.h);
  };

  Fish.prototype.rescale = function (world) {
    this.baseLen = lengthFor(this.ramMB, world.h);
  };

  /** Joins school i (or leaves it with -1). At start-up the fish is already in its place. */
  Fish.prototype.joinSchool = function (i, world, inPlace) {
    this.school = i;
    const s = world.schools[i];
    if (!s) return;
    if (inPlace) {
      this.x = s.x + this.ox; this.y = s.y + this.oy;
      this.face = s.vx < 0 ? -1 : 1;
    } else if (this.state === 'enter') {
      this.tx = s.x + this.ox; this.ty = s.y + this.oy;
    }
  };

  /**
   * CPU use to liveliness. The scale is steep at the start: one busy core of a 12-core
   * processor is only 8% of the whole, but it should already be obvious.
   */
  function activityOf(cpu) { return cpu < 0.004 ? 0 : Math.min(1, Math.sqrt(cpu / 0.1)); }

  Fish.prototype.leave = function (world) {
    if (this.state === 'leave') return;
    this.state = 'leave';
    // Swim calmly to the nearest side edge.
    this.exitDir = this.x < world.w / 2 ? -1 : 1;
  };

  Fish.prototype.update = function (dt, world) {
    if (this.grow < 1) this.grow = Math.min(1, this.grow + dt / FRY_SECONDS);
    const target = this.baseLen * this.grow;
    this.len += (target - this.len) * Math.min(1, dt * 1.5);

    const L = this.drawLen();
    let speed = (25 + Math.sqrt(L) * 4.5) * this.sp.speed * (1 + world.cpu * 0.5) * (1 - 0.35 * this.z);
    if (this.grow < 1) speed *= 1.25;
    this.activity += ((this.hung ? 0 : activityOf(this.cpu)) - this.activity) * Math.min(1, dt * 0.8);
    speed *= 1 + this.activity * 1.3;

    let dx = 0, dy = 0;
    const W = world.w, top = swimTop(world), bottom = swimBottom(world);

    if (this.state === 'leave') {
      dx = this.exitDir; dy = -0.05;
      speed *= 1.4;
      if ((this.exitDir < 0 && this.x < -L) || (this.exitDir > 0 && this.x > W + L)) this.dead = true;
    } else {
      if (this.state === 'enter') {
        this.enterTime += dt;
        const ex = this.tx - this.x, ey = this.ty - this.y;
        const d = Math.hypot(ex, ey) || 1;
        dx = ex / d; dy = ey / d;
        if (d < 60 || this.enterTime > 10) {
          this.state = 'swim';
          this.wander = Math.atan2(dy, dx);
        }
      } else if (this.school >= 0 && world.schools[this.school]) {
        // Follow the school: its heading plus a pull toward this fish's own place in it.
        const s = world.schools[this.school];
        const ex = s.x + this.ox - this.x, ey = s.y + this.oy - this.y;
        dx = s.vx / s.speed + ex / 70;
        dy = s.vy / s.speed + ey / 70;
        speed = s.speed * (0.75 + Math.min(1.6, Math.hypot(ex, ey) / 90));
        this.wander = Math.atan2(s.vy, s.vx);
      } else {
        this.wander += (Math.random() - 0.5) * 1.6 * dt;
        dx = Math.cos(this.wander);
        dy = Math.sin(this.wander) * 0.45;

        // Stay inside the tank: steer away from the edges and turn the wander angle with it.
        const m = Math.max(60, L);
        if (this.x < m) dx += (m - this.x) / m * 2;
        else if (this.x > W - m) dx -= (this.x - (W - m)) / m * 2;
        if (this.y < top + 30) dy += 1.2;
        else if (this.y > bottom - 30) dy -= 1.2;
        if (this.x < m || this.x > W - m || this.y < top + 30 || this.y > bottom - 30) {
          const want = Math.atan2(dy, dx);
          this.wander += angleDiff(want, this.wander) * Math.min(1, dt * 2);
        }

        if (this.kind === 'game' && !this.hung) this.hunt(dt, world, (ax, ay, w) => { dx += ax * w; dy += ay * w; });
      }

      // Flee from predators that are close and at a similar depth.
      if (this.kind !== 'game') {
        const preds = world.predators;
        for (let i = 0; i < preds.length; i++) {
          const p = preds[i];
          if (p.dead || Math.abs(p.z - this.z) > 0.35) continue;
          const px = this.x - p.x, py = this.y - p.y;
          const R = p.drawLen() * 1.1 + 70;
          const d2 = px * px + py * py;
          if (d2 < R * R) {
            const d = Math.sqrt(d2) || 1;
            const f = (1 - d / R) * 3;
            dx += (px / d) * f; dy += (py / d) * f;
            speed *= 1 + f * 0.4;
          }
        }
      }
    }

    if (this.hung && this.state !== 'leave') { speed *= 0.18; dy *= 0.2; }

    const dl = Math.hypot(dx, dy) || 1;
    const tvx = (dx / dl) * speed, tvy = (dy / dl) * speed;
    const k = Math.min(1, dt * 1.3);
    this.vx += (tvx - this.vx) * k;
    this.vy += (tvy - this.vy) * k;

    this.x += (this.vx + world.current * 0.25 * (1 - this.z * 0.5)) * dt;
    this.y += this.vy * dt;
    if (this.state !== 'leave') this.y = clamp(this.y, top - 20, bottom + 10);

    // Turn around smoothly; flip only with a clear horizontal speed (hysteresis).
    const wantFace = this.vx > 4 ? 1 : this.vx < -4 ? -1 : (this.face >= 0 ? 1 : -1);
    this.face += (wantFace - this.face) * Math.min(1, dt * 3.5);
    const sp = Math.hypot(this.vx, this.vy) || 1;
    this.tilt = this.hung ? Math.sin(world.time * 0.5 + this.ox) * 0.16 : clamp(this.vy / sp, -0.5, 0.5) * 0.5;
    if (!this.hung) this.phase += dt * (3 + (sp / Math.max(L, 20)) * 5) * (0.6 + this.sp.wiggle * 0.6);

    // A program that works hard breathes hard.
    if (this.activity > 0.25 && world.bubble) {
      this.bubbleAcc += dt * this.activity * this.activity * 5;
      if (this.bubbleAcc >= 1) {
        this.bubbleAcc = 0;
        world.bubble(this.x + this.face * L * 0.4, this.y - L * 0.06);
      }
    }
  };

  /** Predators now and then chase a fish for a few seconds. */
  Fish.prototype.hunt = function (dt, world, steer) {
    this.huntTimer -= dt;
    if (this.huntTimer <= 0) {
      if (this.preyKey !== null) {
        this.preyKey = null;
        this.huntTimer = 6 + Math.random() * 10;
      } else {
        const fish = world.fish;
        const candidates = [];
        for (let i = 0; i < fish.length; i++) {
          const f = fish[i];
          if (f.kind !== 'game' && f.state === 'swim' && Math.abs(f.z - this.z) < 0.35) candidates.push(f);
        }
        if (candidates.length) this.preyKey = candidates[(Math.random() * candidates.length) | 0].key;
        this.huntTimer = 3 + Math.random() * 3;
      }
    }
    if (this.preyKey === null) return;
    const prey = world.byKey.get(this.preyKey);
    if (!prey || prey.type !== 'fish' || prey.state === 'leave') { this.preyKey = null; return; }
    const ax = prey.x - this.x, ay = prey.y - this.y;
    const d = Math.hypot(ax, ay) || 1;
    steer(ax / d, ay / d, 1.4);
  };

  function angleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    return d;
  }

  // ---------------------------------------------------------------- Plankton
  /** kind: 'system', or another kind when a process became plankton because of the fish limit. */
  function Plankton(proc, world, isNew, kind) {
    this.type = 'plankton';
    this.key = PP.processKey(proc);
    this.pid = proc.pid;
    this.name = proc.name;
    this.count = proc.count || 1;
    this.ramMB = proc.ramMB;
    this.kind = kind || 'system';
    this.z = 0.3 + Math.random() * 0.7;
    this.r = 1.3 + ramScale(proc.ramMB) * 2.6;
    this.x = Math.random() * world.w;
    this.y = world.h * (0.05 + Math.random() * 0.82);
    this.phase = Math.random() * TAU;
    this.alpha = isNew ? 0 : 1;
    this.state = 'swim';
    this.dead = false;
    this.highlight = false;
  }

  Plankton.prototype.setRam = function (ramMB) {
    this.ramMB = ramMB;
    this.r = 1.3 + ramScale(ramMB) * 2.6;
  };
  Plankton.prototype.rescale = function () {};

  Plankton.prototype.leave = function () { this.state = 'leave'; };

  Plankton.prototype.update = function (dt, world) {
    this.phase += dt * 0.6;
    this.x += (world.current * (1 - this.z * 0.4) + Math.sin(this.phase) * 5) * dt;
    this.y += Math.cos(this.phase * 0.7) * 4 * dt;
    const W = world.w;
    if (this.x > W + 10) this.x = -10;
    else if (this.x < -10) this.x = W + 10;
    if (this.state === 'leave') {
      this.alpha -= dt / 2;
      if (this.alpha <= 0) this.dead = true;
    } else if (this.alpha < 1) {
      this.alpha = Math.min(1, this.alpha + dt / 2);
    }
  };

  PP.Fish = Fish;
  PP.Plankton = Plankton;
  PP.creatureUtil = { lengthFor, ramScale, clamp };
})(window.ProcessPond = window.ProcessPond || {});

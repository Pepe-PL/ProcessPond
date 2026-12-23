/*
 * Fake process list for development and for the stage-1 wallpaper.
 * Every second it sends a full snapshot. On average every ~3 seconds something
 * happens: a program starts or closes, or memory use shifts. Sometimes a game
 * starts (a big predator plus a CPU spike) and closes again later.
 *
 * Options: { seed?: number, tickMs?: number }
 */
(function (PP) {
  'use strict';

  // name, RAM range in MB, how many copies (e.g. browsers run several processes)
  const APPS = [
    ['chrome.exe', 60, 450, 6], ['msedge.exe', 50, 300, 4], ['firefox.exe', 80, 500, 3],
    ['Code.exe', 80, 700, 4], ['Discord.exe', 90, 350, 3], ['Spotify.exe', 60, 300, 2],
    ['explorer.exe', 80, 200, 1], ['Teams.exe', 150, 600, 2], ['OUTLOOK.EXE', 150, 400, 1],
    ['WINWORD.EXE', 120, 350, 1], ['EXCEL.EXE', 100, 500, 1], ['steam.exe', 80, 200, 1],
    ['obs64.exe', 200, 500, 1], ['Notepad.exe', 15, 60, 1],
    ['WindowsTerminal.exe', 40, 120, 1], ['pwsh.exe', 40, 120, 2], ['node.exe', 40, 400, 2],
    ['python.exe', 20, 300, 2], ['Photoshop.exe', 800, 3500, 1], ['blender.exe', 300, 2500, 1],
    ['Figma.exe', 150, 600, 2], ['Slack.exe', 100, 400, 2], ['Telegram.exe', 60, 250, 1],
    ['vlc.exe', 30, 150, 1], ['7zFM.exe', 10, 40, 1], ['Lively.exe', 60, 180, 1],
    ['Docker Desktop.exe', 150, 400, 1], ['idea64.exe', 600, 2500, 1], ['devenv.exe', 400, 1800, 1],
    ['Obsidian.exe', 80, 300, 1], ['KeePassXC.exe', 30, 90, 1], ['Zoom.exe', 120, 450, 1],
  ];

  // Programs without a window: updaters, sync clients, helpers, vendor services.
  // name, RAM range, copies
  const BACKGROUND = [
    ['OneDrive.exe', 40, 160, 1], ['steamwebhelper.exe', 40, 250, 3], ['GoogleDriveFS.exe', 60, 220, 2],
    ['nvcontainer.exe', 20, 70, 2], ['NVIDIA Share.exe', 40, 120, 1], ['RtkAudUService64.exe', 5, 15, 1],
    ['lghub_agent.exe', 40, 130, 1], ['PowerToys.exe', 40, 120, 1], ['Everything.exe', 20, 90, 1],
    ['crashpad_handler.exe', 2, 8, 2], ['AdobeUpdateService.exe', 5, 20, 1], ['Dropbox.exe', 80, 260, 1],
    ['jusched.exe', 3, 9, 1], ['GoogleUpdate.exe', 3, 9, 1], ['armsvc.exe', 2, 6, 1], ['AdobeIPCBroker.exe', 5, 14, 1],
    ['OfficeClickToRun.exe', 12, 18, 1], ['IntelAudioService.exe', 3, 8, 1], ['WavesSysSvc64.exe', 3, 9, 1], ['ShareX.exe', 10, 18, 1],
    ['f.lux.exe', 5, 12, 1], ['Ditto.exe', 5, 14, 1], ['EarTrumpet.exe', 8, 17, 1], ['QtWebEngineProcess.exe', 8, 18, 3],
  ];

  const GAMES = [
    ['Cyberpunk2077.exe', 5000, 9000], ['eldenring.exe', 3500, 6000], ['RocketLeague.exe', 1800, 3000],
    ['cs2.exe', 2000, 4000], ['FortniteClient-Win64-Shipping.exe', 3000, 6000], ['Minecraft.Windows.exe', 1000, 2500],
    ['bg3.exe', 4000, 8000], ['factorio.exe', 600, 1800], ['Stardew Valley.exe', 300, 700], ['hollow_knight.exe', 400, 900],
  ];

  // name, RAM range, copies
  const SYSTEM = [
    ['System', 0.1, 2, 1], ['Registry', 30, 90, 1], ['Memory Compression', 100, 900, 1], ['smss.exe', 0.5, 1.5, 1],
    ['csrss.exe', 2, 6, 2], ['wininit.exe', 2, 5, 1], ['services.exe', 6, 12, 1], ['lsass.exe', 10, 25, 1],
    ['winlogon.exe', 4, 10, 1], ['svchost.exe', 2, 80, 22], ['fontdrvhost.exe', 2, 8, 2], ['dwm.exe', 60, 250, 1],
    ['sihost.exe', 15, 35, 1], ['taskhostw.exe', 8, 30, 1], ['ctfmon.exe', 8, 25, 1], ['RuntimeBroker.exe', 5, 40, 5],
    ['SearchHost.exe', 80, 250, 1], ['StartMenuExperienceHost.exe', 40, 110, 1], ['ShellExperienceHost.exe', 30, 90, 1],
    ['TextInputHost.exe', 20, 60, 1], ['spoolsv.exe', 6, 15, 1], ['audiodg.exe', 8, 40, 1], ['conhost.exe', 3, 15, 3],
    ['dllhost.exe', 4, 20, 2], ['WmiPrvSE.exe', 6, 30, 1], ['MsMpEng.exe', 120, 350, 1],
    ['SecurityHealthService.exe', 5, 15, 1], ['Widgets.exe', 30, 100, 1], ['msedgewebview2.exe', 20, 120, 4],
  ];

  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function FakeProcessSource(options) {
    options = options || {};
    this.seed = options.seed != null ? options.seed : (Math.random() * 1e9) | 0;
    this.tickMs = options.tickMs || 1000;
    this.rand = mulberry32(this.seed);
    this.nextPid = 400 + Math.floor(this.rand() * 400) * 4;
    this.procs = [];
    this.timer = 0;
    this.cpuBase = 0.12;
    this.cpuSpike = 0;
    this.game = null;
    this.gameAge = 0;
    this.nextEvent = 2;
    this.init();
  }

  FakeProcessSource.prototype.rnd = function (a, b) { return a + (b - a) * this.rand(); };

  FakeProcessSource.prototype.pid = function () {
    this.nextPid += 4 * (1 + Math.floor(this.rand() * 30));
    return this.nextPid;
  };

  FakeProcessSource.prototype.add = function (name, lo, hi, kind) {
    const p = { pid: this.pid(), name, ramMB: this.rnd(lo, hi), kind, lo, hi };
    this.procs.push(p);
    return p;
  };

  FakeProcessSource.prototype.init = function () {
    for (const [name, lo, hi, n] of SYSTEM) for (let i = 0; i < n; i++) this.add(name, lo, hi, 'system');
    for (const [name, lo, hi, n] of BACKGROUND) if (this.rand() < 0.7) for (let i = 0; i < n; i++) this.add(name, lo, hi, 'background');
    this.add('explorer.exe', 80, 200, 'app');
    const count = 16 + Math.floor(this.rand() * 6);
    for (let i = 0; i < count; i++) this.spawnApp();
  };

  FakeProcessSource.prototype.spawnApp = function () {
    // Prefer apps that are not running yet, but allow extra copies up to the limit.
    for (let tries = 0; tries < 10; tries++) {
      const [name, lo, hi, max] = APPS[Math.floor(this.rand() * APPS.length)];
      const running = this.procs.filter((p) => p.name === name).length;
      if (running < max) return this.add(name, lo, hi, 'app');
    }
    return null;
  };

  FakeProcessSource.prototype.killRandom = function (kind) {
    const list = this.procs.filter((p) => p.kind === kind && p.name !== 'explorer.exe' && p !== this.game);
    if (!list.length) return;
    const victim = list[Math.floor(this.rand() * list.length)];
    this.procs.splice(this.procs.indexOf(victim), 1);
  };

  FakeProcessSource.prototype.tick = function () {
    const dt = this.tickMs / 1000;

    // Memory drift on everything (small random walk inside each process's range).
    for (const p of this.procs) {
      if (this.rand() < 0.3) {
        p.ramMB *= 1 + (this.rand() - 0.5) * 0.12;
        p.ramMB = Math.min(p.hi * 1.3, Math.max(p.lo * 0.7, p.ramMB));
      }
    }

    // A game keeps loading assets and uses more memory for a while.
    if (this.game) {
      this.gameAge += dt;
      if (this.game.ramMB < this.game.hi) this.game.ramMB *= 1.03;
    }

    // Random events.
    this.nextEvent -= dt;
    if (this.nextEvent <= 0) {
      this.nextEvent = this.rnd(1.5, 4.5);
      const r = this.rand();
      const apps = this.procs.filter((p) => p.kind === 'app').length;
      if (!this.game && r < 0.08) {
        const [name, lo, hi] = GAMES[Math.floor(this.rand() * GAMES.length)];
        this.game = this.add(name, lo * 0.4, hi, 'game');
        this.game.ramMB = lo * 0.4;
        this.gameAge = 0;
        this.cpuSpike = 0.45;
      } else if (this.game && this.gameAge > 45 && r < 0.2) {
        this.procs.splice(this.procs.indexOf(this.game), 1);
        this.game = null;
      } else if (r < 0.5 && apps < 34) {
        this.spawnApp();
        this.cpuSpike = Math.max(this.cpuSpike, 0.15);
      } else if (r < 0.8 && apps > 10) {
        this.killRandom('app');
      } else if (r < 0.92) {
        // Windows services come and go too (svchost, RuntimeBroker, conhost...).
        this.killRandom('system');
        const [name, lo, hi] = SYSTEM[9 + Math.floor(this.rand() * (SYSTEM.length - 9))];
        this.add(name, lo, hi, 'system');
        // ...and so do background helpers (an updater starts, a helper quits).
        if (this.rand() < 0.5) {
          this.killRandom('background');
          const [bn, blo, bhi] = BACKGROUND[Math.floor(this.rand() * BACKGROUND.length)];
          this.add(bn, blo, bhi, 'background');
        }
      } else {
        // Someone opened a heavy tab or project: one app grows a lot.
        const list = this.procs.filter((p) => p.kind === 'app');
        if (list.length) list[Math.floor(this.rand() * list.length)].ramMB *= 2.2;
      }
    }

    // CPU: slow random walk + spikes + extra load while a game runs.
    this.cpuBase += (this.rand() - 0.5) * 0.06;
    this.cpuBase = Math.min(0.35, Math.max(0.04, this.cpuBase));
    this.cpuSpike *= 0.8;
    const cpu = Math.min(1, this.cpuBase + this.cpuSpike + (this.game ? 0.35 + this.rand() * 0.15 : 0));

    return {
      time: Date.now(),
      cpu,
      processes: this.list(),
    };
  };

  FakeProcessSource.prototype.list = function () {
    return this.procs.map((p) => {
      // A few programs work hard for a while; a game always does.
      if (p.kind === 'game') p.cpu = this.rnd(0.25, 0.4);
      else if (p.kind === 'app' && this.rand() < 0.02) p.cpu = this.rnd(0.03, 0.15);
      else if (p.cpu) p.cpu = p.cpu > 0.004 ? p.cpu * 0.9 : 0;
      return { pid: p.pid, name: p.name, ramMB: Math.round(p.ramMB * 10) / 10, kind: p.kind, cpu: p.cpu || 0 };
    });
  };

  FakeProcessSource.prototype.start = function (onSnapshot) {
    this.stop();
    const emit = () => onSnapshot(this.tick());
    onSnapshot({
      time: Date.now(),
      cpu: this.cpuBase,
      processes: this.list(),
    });
    this.timer = setInterval(emit, this.tickMs);
  };

  FakeProcessSource.prototype.stop = function () {
    if (this.timer) clearInterval(this.timer);
    this.timer = 0;
  };

  /** Development helper: start a game now (from the console: ProcessPond.app.source.forceGame()). */
  FakeProcessSource.prototype.forceGame = function () {
    if (this.game) return;
    const [name, lo, hi] = GAMES[Math.floor(this.rand() * GAMES.length)];
    this.game = this.add(name, lo * 0.4, hi, 'game');
    this.game.ramMB = lo * 0.4;
    this.gameAge = 0;
    this.cpuSpike = 0.45;
  };

  PP.FakeProcessSource = FakeProcessSource;
  if (PP.sources) PP.sources.register('fake', (o) => new FakeProcessSource(o));
})(window.ProcessPond = window.ProcessPond || {});

/*
 * Real process list from the helper (helper/src, ProcessPondHelper.exe) over a local WebSocket.
 * Keeps trying to connect, so the helper may start before or after the wallpaper.
 *
 * Options: { url?: string, onStatus?: (connected: boolean) => void }
 *
 * 'auto' = this source, plus fake data while the helper is not running, so the tank is never empty.
 * onStatus lets the page say that the data is not real.
 */
(function (PP) {
  'use strict';

  const URL_DEFAULT = 'ws://127.0.0.1:17865'; // keep in sync with the helper
  const RETRY_MS = 5000;
  const SILENCE_MS = 15000;    // connected but no data for this long: reconnect
  const FALLBACK_MS = 6000;    // wait this long for the helper before showing fake data

  function WsProcessSource(options) {
    options = options || {};
    this.url = options.url || URL_DEFAULT;
    this.onStatus = options.onStatus || function () {};
    this.socket = null;
    this.retryTimer = 0;
    this.silenceTimer = 0;
    this.onSnapshot = null;
  }

  WsProcessSource.prototype.start = function (onSnapshot) {
    this.stop();
    this.onSnapshot = onSnapshot;
    this.connect();
  };

  WsProcessSource.prototype.connect = function () {
    this.retryTimer = 0;
    let socket;
    try { socket = new WebSocket(this.url); } catch (e) { this.lost(null); return; }
    this.socket = socket;
    this.watch(socket);
    socket.onmessage = (e) => {
      if (this.socket !== socket) return;
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (!msg || msg.type !== 'snapshot' || !Array.isArray(msg.processes)) return;
      this.watch(socket);
      this.onStatus(true);
      // The helper cannot know every game by its folder; the name list fills the gaps.
      for (const p of msg.processes) if (p.kind === 'app' && PP.species.isGame(p.name)) p.kind = 'game';
      this.onSnapshot(msg);
    };
    socket.onclose = () => this.lost(socket);
  };

  WsProcessSource.prototype.watch = function (socket) {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = setTimeout(() => { this.lost(socket); socket.close(); }, SILENCE_MS);
  };

  WsProcessSource.prototype.lost = function (socket) {
    if (this.socket !== socket) return; // an old socket, or stopped on purpose
    this.socket = null;
    clearTimeout(this.silenceTimer);
    this.onStatus(false);
    this.retryTimer = setTimeout(() => this.connect(), RETRY_MS);
  };

  WsProcessSource.prototype.stop = function () {
    clearTimeout(this.retryTimer);
    clearTimeout(this.silenceTimer);
    this.retryTimer = this.silenceTimer = 0;
    const socket = this.socket;
    this.socket = null;
    if (socket) socket.close();
  };

  /** Real data when the helper runs, fake data otherwise. */
  function AutoProcessSource(options) {
    options = options || {};
    this.onStatus = options.onStatus || function () {};
    this.fake = PP.sources.create('fake', options);
    this.fakeRunning = false;
    this.fallbackTimer = 0;
    this.onSnapshot = null;
    this.ws = new WsProcessSource({ url: options.url, onStatus: (connected) => this.status(connected) });
  }

  AutoProcessSource.prototype.status = function (connected) {
    if (connected) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = 0;
      if (this.fakeRunning) { this.fake.stop(); this.fakeRunning = false; }
      this.onStatus(true);
    } else {
      this.planFallback();
    }
  };

  AutoProcessSource.prototype.planFallback = function () {
    if (this.fakeRunning || this.fallbackTimer) return;
    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = 0;
      this.fakeRunning = true;
      this.onStatus(false);
      this.fake.start(this.onSnapshot);
    }, FALLBACK_MS);
  };

  AutoProcessSource.prototype.start = function (onSnapshot) {
    this.stop();
    this.onSnapshot = onSnapshot;
    this.planFallback();
    this.ws.start(onSnapshot);
  };

  AutoProcessSource.prototype.stop = function () {
    clearTimeout(this.fallbackTimer);
    this.fallbackTimer = 0;
    this.ws.stop();
    this.fake.stop();
    this.fakeRunning = false;
  };

  PP.sources.register('ws', (o) => new WsProcessSource(o));
  PP.sources.register('auto', (o) => new AutoProcessSource(o));
})(window.ProcessPond = window.ProcessPond || {});

/*
 * Loudness of the music from the helper (helper/src/Audio.cs), about 100 readings per second:
 *   {"type":"audio","bass":0.0731,"mid":0.1205,"high":[0.0412,0.0233,0.0051]}
 * bass = below 150 Hz, mid = everything below 2 kHz, so without cymbals,
 * high = the notes above the bass: 350 Hz to 1 kHz, 1 to 3 kHz, above 3 kHz (an older helper does not send it).
 * A separate connection, open only while the music option is on: the helper does not
 * listen to anything otherwise. While nothing plays, nothing is sent.
 */
(function (PP) {
  'use strict';

  const URL_DEFAULT = 'ws://127.0.0.1:17865/audio'; // keep in sync with the helper
  const RETRY_MS = 5000;

  PP.createAudioSource = function (onReading, url) {
    let socket = null, timer = 0, on = false;

    function connect() {
      timer = 0;
      const s = socket = new WebSocket(url || URL_DEFAULT);
      s.onmessage = (e) => {
        if (socket !== s) return;
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }
        if (msg && msg.type === 'audio' && msg.bass >= 0 && msg.mid >= 0) onReading(msg.bass, msg.mid, msg.high);
      };
      s.onclose = () => {
        if (socket !== s) return; // stopped on purpose
        socket = null;
        timer = setTimeout(connect, RETRY_MS);
      };
    }

    return {
      /** Turns listening on or off; repeating the same value does nothing. */
      set(value) {
        if (value === on) return;
        on = value;
        if (on) { connect(); return; }
        clearTimeout(timer);
        timer = 0;
        const s = socket;
        socket = null;
        if (s) s.close();
      },
    };
  };
})(window.ProcessPond = window.ProcessPond || {});

// Общий звуковой движок (WebAudio пресеты + воспроизведение своих аудиофайлов).
(function () {
  let ctx = null;

  function getCtx() {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(c, f1, f2, start, dur, type, vol) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    const t = c.currentTime + start;
    osc.type = type;
    osc.frequency.setValueAtTime(f1, t);
    if (f2 !== f1) osc.frequency.exponentialRampToValueAtTime(Math.max(f2, 1), t + dur);
    gain.gain.setValueAtTime(Math.max(vol, 0.001), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + dur);
  }

  function noise(c, start, dur, filterType, freq, vol) {
    const bufferSize = Math.max(1, Math.floor(c.sampleRate * dur));
    const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

    const src = c.createBufferSource();
    src.buffer = buffer;

    const filter = c.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;

    const gain = c.createGain();
    const t = c.currentTime + start;
    gain.gain.setValueAtTime(Math.max(vol, 0.001), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

    src.connect(filter).connect(gain).connect(c.destination);
    src.start(t);
    src.stop(t + dur);
  }

  const PRESETS = {
    stamp(c, vol) {
      tone(c, 155, 42, 0, 0.16, 'sine', vol);
      noise(c, 0, 0.07, 'bandpass', 900, vol * 0.45);
    },
    paw(c, vol) {
      tone(c, 240, 175, 0, 0.09, 'sine', vol * 0.75);
      tone(c, 175, 220, 0.06, 0.08, 'sine', vol * 0.5);
    },
    ding(c, vol) {
      tone(c, 1046.5, 1046.5, 0, 0.55, 'sine', vol * 0.7);
      tone(c, 2093, 2093, 0, 0.4, 'triangle', vol * 0.35);
    },

    fanfare(c, vol) {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => {
        const dur = i === notes.length - 1 ? 0.65 : 0.25;
        tone(c, f, f, i * 0.11, dur, 'triangle', vol * 0.75);
        tone(c, f * 1.005, f * 1.005, i * 0.11, dur, 'sine', vol * 0.35);
      });
    },
    firework(c, vol) {
      tone(c, 420, 1550, 0, 0.28, 'sine', vol * 0.4);
      noise(c, 0.28, 0.35, 'bandpass', 1200, vol * 0.8);
      noise(c, 0.36, 0.22, 'highpass', 2400, vol * 0.5);
      noise(c, 0.48, 0.25, 'highpass', 3000, vol * 0.4);
      noise(c, 0.62, 0.2, 'highpass', 2800, vol * 0.3);
    },
    cannon(c, vol) {
      tone(c, 115, 26, 0, 0.55, 'sine', vol);
      tone(c, 75, 22, 0.02, 0.45, 'triangle', vol * 0.7);
      noise(c, 0, 0.65, 'lowpass', 480, vol * 0.9);
    },
  };

  function play(src, volume, fallbackPreset) {
    try {
      const vol = Math.min(Math.max(Number(volume) || 0, 0), 1);
      if (vol <= 0) return;

      const val = src || ('preset:' + fallbackPreset);
      if (val.startsWith('preset:')) {
        const name = val.slice(7);
        const fn = PRESETS[name] || PRESETS[fallbackPreset];
        if (fn) fn(getCtx(), vol);
        return;
      }

      const a = new Audio(val);
      a.volume = vol;
      a.play().catch(() => {});
    } catch {}
  }

  window.LC = window.LC || {};
  window.LC.sound = { play };
})();

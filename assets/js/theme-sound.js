// A quiet mechanical switch, synthesized only after a deliberate theme change.
let context;
let buffer;
let voice;
let suspendTimer;
let generation = 0;
let lastPlayed = -Infinity;

function stop() {
  generation++;
  clearTimeout(suspendTimer);
  voice?.stop();
  voice = undefined;
  context?.suspend().catch(() => {});
}

export function playThemeSound(mode) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const now = performance.now();
  if (!Audio || document.hidden || now - lastPlayed < 90) return;
  try {
    context ||= new Audio();
    lastPlayed = now;
    clearTimeout(suspendTimer);
    const request = ++generation;
    // Call resume inside the click gesture, including on mobile Safari.
    context.resume().then(() => {
      if (request !== generation || context.state !== 'running') return;
      if (!buffer) {
        buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.14), context.sampleRate);
        const samples = buffer.getChannelData(0);
        let seed = 731;
        for (let i = 0; i < samples.length; i++) {
          seed = (seed * 16807) % 2147483647;
          samples[i] = seed / 1073741824 - 1;
        }
      }
      voice?.stop();
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      const light = mode === 'light';
      const start = context.currentTime;
      source.buffer = buffer;
      source.playbackRate.value = light ? 1.25 : 0.95;
      filter.type = 'bandpass';
      filter.frequency.value = light ? 1900 : 1200;
      filter.Q.value = 0.8;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.22, start + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.025, start + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
      source.connect(filter).connect(gain).connect(context.destination);
      source.onended = () => {
        source.disconnect();
        filter.disconnect();
        gain.disconnect();
        if (voice === source) voice = undefined;
      };
      voice = source;
      source.start(start);
      source.stop(start + 0.11);
      suspendTimer = setTimeout(() => context.suspend().catch(() => {}), 300);
    }).catch(() => {}); // Audio restrictions must never prevent theme switching.
  } catch { /* Browsers without working audio retain the normal theme button. */ }
}

document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
window.addEventListener('pagehide', stop);

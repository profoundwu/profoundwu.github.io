const root = document.documentElement;
const fixed = root.hasAttribute('data-fixed-theme') ? root.dataset.bsTheme : null;
const system = matchMedia('(prefers-color-scheme: dark)');
const colors = [...document.querySelectorAll('meta[name="theme-color"]')];
const palette = { light: colors[0]?.content, dark: colors[1]?.content };
const button = document.getElementById('bo-theme-toggle');
const listeners = new Set();
const soundUrl = new URL('theme-sound.min.js', document.currentScript.src);
let mode = root.dataset.bsTheme;
let preference;
let displayedBanner = document.querySelector('.bo-hero-picture');
let displayedMode = mode;
let pendingBanner;
let audio;
let sound;
let soundRequest = 0;

const normalize = value => value === 'light' || value === 'dark' ? value : null;

async function apply() {
  const next = preference || fixed || (system.matches ? 'dark' : 'light');
  if (pendingBanner?.dataset.theme === next) return;
  pendingBanner?.remove();
  pendingBanner = null;
  if (!displayedBanner || displayedMode === next) {
    commitTheme(next);
    return;
  }

  // Keep the current palette and artwork visible until the new image decodes.
  const picture = displayedBanner.cloneNode(true);
  picture.hidden = true;
  picture.dataset.theme = next;
  const [dark, light] = picture.querySelectorAll('source');
  dark.media = next === 'dark' ? 'all' : 'not all';
  light.media = next === 'light' ? 'all' : 'not all';
  pendingBanner = picture;
  displayedBanner.after(picture);
  try {
    await picture.querySelector('img').decode();
  } catch {
    // A failed image request should still allow the theme to change.
    picture.remove();
  }
  if (pendingBanner !== picture) return;
  pendingBanner = null;
  if (picture.isConnected) {
    displayedBanner.remove();
    picture.hidden = false;
    displayedBanner = picture;
    displayedMode = next;
  }
  commitTheme(next);
}

function commitTheme(next) {
  const changed = mode !== next;
  mode = root.dataset.bsTheme = next;
  for (const meta of colors) meta.content = palette[mode];
  if (button) {
    const dark = mode === 'dark';
    const label = dark ? '切换为明亮模式' : '切换为黑暗模式';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(dark));
    button.title = label;
  }
  if (changed) {
    listeners.forEach(listener => listener(mode));
    if (window.Theme) window.postMessage({ id: window.Theme.eventId }, window.location.origin);
  }
}

if (!fixed) {
  try { preference = normalize(localStorage.getItem('theme')); } catch {}
  system.addEventListener('change', apply);
  window.addEventListener('storage', event => {
    if (event.storageArea !== localStorage || (event.key !== 'theme' && event.key !== null)) return;
    preference = normalize(event.newValue);
    apply();
  });
}

window.BlogTheme = {
  get mode() { return mode; },
  set(value) {
    preference = normalize(value);
    if (!fixed) {
      try {
        if (preference) localStorage.setItem('theme', preference);
        else localStorage.removeItem('theme');
      } catch { /* The choice still applies to this page. */ }
    }
    apply();
  },
  subscribe(listener) { listeners.add(listener); }
};

async function playSound(next) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio || document.hidden) return;
  const request = ++soundRequest;
  try {
    // Unlock Web Audio within the original gesture, before waiting for the module.
    audio ||= new Audio();
    const resumed = audio.resume();
    sound ||= import(soundUrl);
    const [module] = await Promise.all([sound, resumed]);
    if (request === soundRequest) module.playThemeSound(audio, next);
  } catch {
    if (request === soundRequest) audio?.suspend().catch(() => {});
  }
}

button?.addEventListener('click', event => {
  const requestedMode = pendingBanner?.dataset.theme ?? mode;
  const next = requestedMode === 'dark' ? 'light' : 'dark';
  window.BlogTheme.set(next);
  if (event.isTrusted) playSound(next);
});
apply();

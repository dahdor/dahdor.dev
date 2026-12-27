import './style.css';
import { applyLang, detectInitialLang, saveLang, type Lang } from './i18n';
import { AuyanScene } from './scene/AuyanScene';

let currentLang: Lang = detectInitialLang();
applyLang(currentLang);

const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
const fallback = document.getElementById('webgl-fallback');
const orbitHint = document.getElementById('orbit-hint');

const livingInstrument = new URLSearchParams(window.location.search).get('instrument') === '1';

let scene: AuyanScene | null = null;
if (canvas) {
  try {
    scene = new AuyanScene(canvas, {
      livingInstrument,
      onFirstInteract: () => {
        orbitHint?.classList.add('is-hidden');
      },
    });
  } catch {
    if (fallback) fallback.hidden = false;
  }
}

// Recenter view on brand click or Space bar (never scroll on Space)
const brandBtn = document.getElementById('brand-home');
brandBtn?.addEventListener('click', (e) => {
  scene?.recenter();
  if (e.detail > 0) (e.currentTarget as HTMLButtonElement).blur();
});

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space') return;
  const active = document.activeElement;
  const isInteractive =
    active instanceof HTMLButtonElement ||
    active instanceof HTMLAnchorElement ||
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement;
  if (!isInteractive) {
    e.preventDefault();
    scene?.recenter();
  }
});

// Zero-friction language switcher
const langBtn = document.getElementById('lang-toggle');
langBtn?.addEventListener('click', (e) => {
  currentLang = currentLang === 'en' ? 'es' : 'en';
  saveLang(currentLang);
  applyLang(currentLang);
  if (e.detail > 0) (e.currentTarget as HTMLButtonElement).blur();
});

// Zero-layout-shift email copy with mailto fallback
const emailBtn = document.getElementById('nav-email') as HTMLButtonElement | null;
let copyTimer = 0;

emailBtn?.addEventListener('click', async (e) => {
  const email = emailBtn.dataset.email || 'dahdxr@gmail.com';
  let copied = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(email);
      copied = true;
    }
  } catch {
    copied = false;
  }

  if (!copied) {
    window.location.href = `mailto:${email}`;
  } else {
    emailBtn.classList.add('is-copied');
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      emailBtn.classList.remove('is-copied');
    }, 1800);
  }

  if (e.detail > 0) emailBtn.blur();
});

window.addEventListener('beforeunload', () => {
  scene?.dispose();
});

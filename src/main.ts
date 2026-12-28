import './styles/main.css';
import { applyLang, COPY, detectInitialLang, type Lang, saveLang } from './i18n/copy';
import { AuyanScene } from './scene/AuyanScene';

let currentLang: Lang = detectInitialLang();
applyLang(currentLang);

const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement | null;
const fallback = document.getElementById('webgl-fallback');
const orbitHint = document.getElementById('orbit-hint');
const loader = document.getElementById('app-loader');

function dismissLoader(): void {
  if (!loader || loader.classList.contains('is-ready')) return;
  loader.classList.add('is-ready');
  const remove = () => loader.remove();
  loader.addEventListener('transitionend', remove, { once: true });
  window.setTimeout(remove, 700);
}

let scene: AuyanScene | null = null;
if (canvas) {
  try {
    scene = new AuyanScene(canvas, {
      onFirstInteract: () => {
        orbitHint?.classList.add('is-hidden');
      },
      onReady: dismissLoader,
      onContextLost: () => {
        dismissLoader();
        if (fallback) fallback.hidden = false;
      },
    });
  } catch {
    dismissLoader();
    if (fallback) fallback.hidden = false;
  }
} else {
  dismissLoader();
}

const brandBtn = document.getElementById('brand-home');
brandBtn?.addEventListener('click', (e) => {
  scene?.recenter();
  if (e.detail > 0) (e.currentTarget as HTMLButtonElement).blur();
});

window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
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

const langBtn = document.getElementById('lang-toggle');
langBtn?.addEventListener('click', (e) => {
  currentLang = currentLang === 'en' ? 'es' : 'en';
  saveLang(currentLang);
  applyLang(currentLang);
  if (e.detail > 0) (e.currentTarget as HTMLButtonElement).blur();
});

const emailBtn = document.getElementById('nav-email') as HTMLButtonElement | null;
const emailLabel = emailBtn?.querySelector<HTMLElement>('.email-label') ?? null;
const emailCopied = emailBtn?.querySelector<HTMLElement>('.email-copied') ?? null;
const copyStatus = document.getElementById('copy-status');
let copyTimer = 0;

function openMailto(email: string): void {
  const link = document.createElement('a');
  link.href = `mailto:${email}`;
  link.click();
}

async function handleEmailClick(e: MouseEvent): Promise<void> {
  if (!emailBtn) return;
  const email = emailBtn.dataset.email || 'diego@dahdor.dev';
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
    openMailto(email);
  } else {
    emailBtn.classList.add('is-copied');
    emailLabel?.setAttribute('aria-hidden', 'true');
    emailCopied?.removeAttribute('aria-hidden');
    if (copyStatus) copyStatus.textContent = COPY[currentLang].copied;
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      emailBtn.classList.remove('is-copied');
      emailLabel?.removeAttribute('aria-hidden');
      emailCopied?.setAttribute('aria-hidden', 'true');
      if (copyStatus) copyStatus.textContent = '';
    }, 1800);
  }

  if (e.detail > 0) emailBtn.blur();
}

emailBtn?.addEventListener('click', (e) => {
  void handleEmailClick(e);
});

window.addEventListener('pagehide', (e) => {
  if (!e.persisted) scene?.dispose();
});

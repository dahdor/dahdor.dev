export type Lang = 'en' | 'es';

export interface Copy {
  title: string;
  cv: string;
  email: string;
  copied: string;
  role: string;
  hint: string;
  fallback: string;
  recenterLabel: string;
  langLabel: string;
  canvasLabel: string;
}

export const COPY: Record<Lang, Copy> = {
  en: {
    title: 'dahdor — Diego Hernández',
    cv: 'CV',
    email: 'Email',
    copied: 'Copied',
    role: 'Systems Engineer · Software Tech Lead · Caracas',
    hint: 'Drag to orbit',
    fallback: 'WebGL2 is required for the live Auyán-tepuy view.',
    recenterLabel: 'Recenter Auyán-tepuy view',
    langLabel: 'Cambiar a español',
    canvasLabel: 'Interactive 3D view of Auyán-tepuy and Salto Ángel at dawn',
  },
  es: {
    title: 'dahdor — Diego Hernández',
    cv: 'CV',
    email: 'Correo',
    copied: 'Copiado',
    role: 'Ingeniero de Sistemas · Tech Lead · Caracas',
    hint: 'Arrastra para orbitar',
    fallback: 'Se requiere WebGL2 para ver el Auyán-tepuy en vivo.',
    recenterLabel: 'Centrar vista del Auyán-tepuy',
    langLabel: 'Switch to English',
    canvasLabel: 'Vista 3D interactiva del Auyán-tepuy y el Salto Ángel al amanecer',
  },
};

const STORAGE_KEY = 'dahdor-lang';

export function resolvePreferredLang(languages: readonly string[], saved?: string | null): Lang {
  if (saved === 'en' || saved === 'es') return saved;
  for (const tag of languages) {
    const lower = tag.toLowerCase();
    if (lower.startsWith('es')) return 'es';
    if (lower.startsWith('en')) return 'en';
  }
  return 'en';
}

export function detectInitialLang(): Lang {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    saved = null;
  }

  const langs =
    navigator.languages && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language || 'en'];

  return resolvePreferredLang(langs, saved);
}

export function saveLang(lang: Lang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Ignore restricted storage environments.
  }
}

export function applyLang(lang: Lang): void {
  const dict = COPY[lang];
  document.documentElement.lang = lang;
  document.title = dict.title;

  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n as keyof Copy | undefined;
    if (key && key in dict) {
      el.textContent = dict[key];
    }
  });

  const langCode = document.getElementById('lang-code');
  if (langCode) langCode.textContent = lang.toUpperCase();

  const langBtn = document.getElementById('lang-toggle');
  if (langBtn) langBtn.setAttribute('aria-label', dict.langLabel);

  const brandBtn = document.getElementById('brand-home');
  if (brandBtn) brandBtn.setAttribute('aria-label', dict.recenterLabel);

  const canvas = document.getElementById('scene-canvas');
  if (canvas) canvas.setAttribute('aria-label', dict.canvasLabel);
}

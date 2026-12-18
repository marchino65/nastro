// Applica le traduzioni agli elementi marcati con data-i18n* nell'HTML.
import { getLanguage, t, type StringKey } from '../shared/i18n';

export function applyI18n(root: ParentNode = document): void {
  document.documentElement.lang = getLanguage();
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = el.dataset.i18n as StringKey;
    // Solo le chiavi ".html" (costanti del programma) contengono formattazione.
    if (key.endsWith('.html')) el.innerHTML = t(key);
    else el.textContent = t(key);
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle as StringKey);
  for (const el of root.querySelectorAll<HTMLInputElement>('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder as StringKey);
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria as StringKey));
}

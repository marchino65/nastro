// Traduzioni (italiano / inglese). Condivise tra processo principale e interfaccia.
// Le stringhe sono costanti del programma: i valori variabili passano da {segnaposto}
// e nell'interfaccia vengono sempre inseriti come testo, mai come HTML.
import type { Language } from './types';
import { STRINGS_EN, STRINGS_IT } from './strings';

export type Lang = 'it' | 'en';
export type StringKey = keyof typeof STRINGS_IT;

/** Lingua effettiva: quella scelta, oppure quella del sistema (italiano se il sistema è in italiano). */
export function resolveLanguage(setting: Language, systemLocale: string): Lang {
  if (setting === 'it' || setting === 'en') return setting;
  return /^it(\b|[-_])/i.test(systemLocale) ? 'it' : 'en';
}

let current: Lang = 'it';

export function setLanguage(lang: Lang): void {
  current = lang;
}

export function getLanguage(): Lang {
  return current;
}

export function t(key: StringKey, vars?: Record<string, string | number>): string {
  const table: Record<string, string> = current === 'en' ? STRINGS_EN : STRINGS_IT;
  let s = table[key] ?? STRINGS_IT[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return s;
}

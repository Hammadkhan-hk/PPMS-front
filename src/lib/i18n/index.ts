import { createElement, Fragment, useEffect, useState, type ReactNode } from 'react';
import { watchFields } from './fieldMessages';

export type Language = 'en' | 'ur' | 'sd';
export type Dictionary = Record<string, string>;
export const languages: { id: Language; name: string; english: string }[] = [
  { id: 'en', name: 'English', english: 'English' },
  { id: 'ur', name: 'اردو', english: 'Urdu' },
  { id: 'sd', name: 'سنڌي', english: 'Sindhi' },
];

const storageKey = 'ppms-language';
const files: Record<Exclude<Language, 'en'>, () => Promise<{ default: Dictionary }>> = { ur: () => import('./ur'), sd: () => import('./sd') };
const loaded: Partial<Record<Language, Dictionary>> = { en: {} };
let current: Language = 'en';

export const language = () => current;
/** Urdu and Sindhi are read from right to left. */
export const rightToLeft = () => current !== 'en';

type Value = string | number | false | null | undefined;
const fill = (text: string, values: Value[]) => text.replace(/\{(\d)\}/g, (_, i) => String(values[i] || values[i] === 0 ? values[i] : ''));
/** Keeps a name in English letters in one piece inside a right-to-left sentence. */
const whole = (value: Value) => (/[A-Za-z+]/.test(String(value)) ? `\u2068${value}\u2069` : value);

/** After Urdu or Sindhi words a % would jump to the other side of its number. */
const percent = (text: string) => text.replace(/\u200e?[-+]?\d[\d.,]*%/g, '\u2066$&\u2069');

/** Messages from the database arrive with their values already filled in, so they are matched against the texts that have {0}. */
const patterns: Partial<Record<Language, [RegExp, string][]>> = {};
function matchFilled(text: string) {
  const list = (patterns[current] ??= Object.keys(loaded[current]!).filter((key) => key.endsWith('.') && key.includes('{0}'))
    .map((key) => [RegExp('^' + key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+?)') + '$'), key]));
  for (const [pattern, key] of list) {
    const found = text.match(pattern);
    if (!found) continue;
    const values: string[] = [];
    [...key.matchAll(/\{(\d)\}/g)].forEach(([, place], i) => { values[Number(place)] = found[i + 1]; });
    return fill(loaded[current]![key], values.map((value) => whole(value)) as string[]);
  }
}

/** The text in the chosen language. The English text is the key, and {0}, {1} stand for the values. Without a translation it stays English. */
export function t(text: string, ...values: Value[]): string {
  if (current === 'en') return values.length ? fill(text, values) : text;
  const found = loaded[current]![text];
  if (found) return values.length ? percent(fill(found, values.map(whole))) : found;
  return values.length ? fill(text, values) : (text.endsWith('.') && matchFilled(text)) || text;
}

/** The same for a sentence with buttons or bold parts in it. */
export function tx(text: string, ...nodes: ReactNode[]): ReactNode {
  const sentence = loaded[current]![text] ?? text;
  return sentence.split(/(\{\d\})/).map((part, i) => createElement(Fragment, { key: i }, /^\{\d\}$/.test(part) ? nodes[Number(part[1])] : part));
}

/** Choices whose stored value stays English while the person reads their own language. */
export const choices = (names: string[]) => names.map((id) => ({ id, name: t(id) }));

/** Phone numbers and the like, which are read from left to right in every language. */
export const ltr = (text?: string) => (text && rightToLeft() ? `\u2066${text}\u2069` : text || '');

/** A figure with a plus or minus. The sign stays in front of it in every language. */
export const signed = (figure: string) => (rightToLeft() && /^[-+]/.test(figure) ? '\u200e' + figure : figure);

/** Runs something, such as making the PDF or an export, as if the app were in English. It must not wait for anything inside. */
export function inEnglish<Result>(make: () => Result): Result {
  const before = current;
  current = 'en';
  try {
    return make();
  } finally {
    current = before;
  }
}

/** The language chosen on this device. */
export function savedLanguage(): Language {
  try {
    const saved = localStorage.getItem(storageKey);
    return languages.some(({ id }) => id === saved) ? (saved as Language) : 'en';
  } catch {
    return 'en';
  }
}

export async function loadLanguage(next: Language) {
  if (next !== 'en') loaded[next] ??= (await files[next]()).default;
  current = next;
  document.documentElement.lang = next;
  document.documentElement.dir = rightToLeft() ? 'rtl' : 'ltr';
}

/** `ready` is false until the saved language has loaded. Changing it draws the whole app again. */
export function useLanguage() {
  const [shown, setShown] = useState<Language | null>(() => (savedLanguage() === 'en' ? 'en' : null));
  useEffect(() => {
    // Without its file the app still works, in English.
    loadLanguage(savedLanguage()).catch((problem) => { console.error(problem); return loadLanguage('en'); }).then(() => setShown(language()));
    return watchFields();
  }, []);
  async function setLanguage(next: Language) {
    await loadLanguage(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {}
    setShown(next);
  }
  return { language: shown ?? 'en', ready: shown !== null, setLanguage };
}

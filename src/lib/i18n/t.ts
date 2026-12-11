import en from './en.json';

const messages: Record<string, string> = en;

/** Look up a UI string; `{name}` placeholders are filled from `params`. A missing key returns the key. */
export function t(key: string, params?: Record<string, string | number>): string {
  const msg = messages[key];
  if (msg === undefined) {
    if (import.meta.env?.DEV) console.warn(`[i18n] missing key: ${key}`);
    return key;
  }
  if (!params) return msg;
  return msg.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

/** Fill in `{date}`, `{time}` and `{title}`; anything else in braces stays as typed. */
export function expandPart(text: string, now: Date, title: string): string {
  const fields: Record<string, () => string> = {
    date: () => now.toLocaleDateString(undefined, { dateStyle: 'long' }),
    time: () => now.toLocaleTimeString(undefined, { timeStyle: 'short' }),
    title: () => title,
  };
  return text.replace(/\{(date|time|title)\}/g, (_, name: string) => fields[name]!());
}

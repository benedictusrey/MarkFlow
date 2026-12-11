// `:` and two letters: emoji by shortcode. Picking one writes the character itself (the shortcode would also
// render on GitHub, but the character is what the writer sees and what every viewer shows). The list is the
// picker's, in a chunk of its own.
import type { Completion } from '@codemirror/autocomplete';
import type { Result } from './env';
import type { Trigger } from './trigger';

export async function emojiResult(tr: Extract<Trigger, { kind: 'emoji' }>, aborted: () => boolean): Promise<Result> {
  const { allEmoji } = await import('../../shell/popups/emojiData');
  if (aborted()) return null;
  const typed = tr.typed.toLowerCase();
  const options: Completion[] = allEmoji()
    .filter((e) => e.name.startsWith(typed))
    .map((e) => ({ label: `:${e.name}:`, detail: e.char, type: 'emoji', sortText: e.name, apply: e.char }));
  return { from: tr.from, options, validFor: /^:[\w+-]*$/ };
}

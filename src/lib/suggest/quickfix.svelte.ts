// The quick-fix menu's open state. The menu is opened by a command (Ctrl+.), a click on the lightbulb or the
// "More actions" button of a Review row; it never opens by itself (A7 rule 5).
import type { EditorView } from '@codemirror/view';

export interface QuickFixRequest {
  /** The diagnostic the menu is about. */
  id: number;
  /** The element the menu opens under; null: under the caret. */
  anchor: HTMLElement | null;
}

export const quickFix = $state<{ open: QuickFixRequest | null }>({ open: null });

export function openQuickFixAt(_view: EditorView, id: number, anchor: HTMLElement | null): void {
  quickFix.open = { id, anchor };
}

export function closeQuickFix(): void {
  quickFix.open = null;
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor, type EditorHandle } from './createEditor';

let h: EditorHandle;
afterEach(() => h.destroy());

describe('showing a document for the first time', () => {
  // A new state is built with the options in force; configuring it a second time laid every opened file out twice.
  it('does not reconfigure a state that was just made with the current options', () => {
    h = createEditor(document.body, 'one', { docId: 'a' });
    h.setOptions({ lineNumbers: true });
    const dispatch = vi.spyOn(h.view, 'dispatch');
    h.setDocument('b', '# two');
    expect(dispatch).not.toHaveBeenCalled();
    expect(h.view.dom.querySelector('.cm-lineNumbers')).not.toBeNull();
    dispatch.mockRestore();
  });

  it('still brings a document shown before up to date with options changed meanwhile', () => {
    h = createEditor(document.body, 'one', { docId: 'a' });
    h.setDocument('b', 'two');
    h.setOptions({ lineNumbers: true });
    h.setDocument('a', 'one');
    expect(h.view.dom.querySelector('.cm-lineNumbers')).not.toBeNull();
  });
});

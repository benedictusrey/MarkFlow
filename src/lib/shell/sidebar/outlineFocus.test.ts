import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerAllBuiltins } from '../../commands/builtin';
import Editor from '../../editor/Editor.svelte';
import { documents } from '../../state/documents.svelte';
import { showPanel, sidebar } from '../../state/sidebar.svelte';
import { mockBackend, settle } from '../backstage/testSupport';
import Outline from './Outline.svelte';

// The first read sees a parse that has not reached the end yet, as happens on a large document or a busy machine.
const parse = vi.hoisted(() => ({ unfinished: 0 }));
vi.mock('./outline', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./outline')>();
  return {
    ...actual,
    readHeadings: (state: Parameters<typeof actual.readHeadings>[0]) => {
      if (parse.unfinished > 0) {
        parse.unfinished--;
        return null;
      }
      return actual.readHeadings(state);
    },
  };
});

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let off: () => void;
beforeEach(() => {
  documents.reset();
  off = registerAllBuiltins();
  parse.unfinished = 0;
});
afterEach(() => {
  cleanup();
  off();
  clearMocks();
  sidebar.pending = null;
});

describe('Outline focus request', () => {
  it('waits for the headings when the parse is not finished at mount, then takes the keys', async () => {
    mockBackend();
    documents.setText(documents.active.id, '# One\n\n## Two\n');
    render(Editor);
    await settle();
    parse.unfinished = 1;
    showPanel('outline');
    render(Outline);
    await settle();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    await waitFor(() => expect(document.activeElement?.classList.contains('item')).toBe(true));
    expect(sidebar.pending).toBeNull();
  });

  it('lets the request go when the document has no headings, so it cannot steal the keys later', async () => {
    mockBackend();
    render(Editor);
    await settle();
    showPanel('outline');
    render(Outline);
    await settle();
    expect(sidebar.pending).toBeNull();
  });
});

import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ readText: async () => '', writeText: async () => {} }));

import { registerAllBuiltins } from '../../commands/builtin';
import { get } from '../../commands/registry';
import en from '../../i18n/en.json';
import { hasIcon } from '../icons';
import { assignKeyTips } from './adapt';
import { registerRibbonGalleries } from './galleries';
import { componentFor, galleryFor } from './state.svelte';
import { ribbonTabs } from './tabs';
import { homeTab } from './tabs/home';
import type { RibbonItemDef, RibbonTabDef } from './types';

const messages = en as Record<string, string>;
let offs: Array<() => void>;
beforeEach(() => {
  mockIPC(() => null);
  offs = [registerAllBuiltins(), registerRibbonGalleries()];
});
afterEach(() => {
  offs.forEach((off) => off());
  clearMocks();
});

/** Every command id a tab names, in order. */
function commandsOf(item: RibbonItemDef): string[] {
  switch (item.kind) {
    case 'button':
      return [item.command];
    case 'split':
      return [item.command, ...item.menu];
    case 'dropdown':
      return item.items;
    default:
      return [];
  }
}
const idsOf = (tab: RibbonTabDef) => tab.groups.flatMap((g) => g.items.flatMap(commandsOf));

describe('the ribbon covers A6', () => {
  it('has Home, Insert, Review, View, Assist and Help, then the four contextual tabs', () => {
    expect(ribbonTabs.map((t) => t.id)).toEqual(['home', 'insert', 'review', 'view', 'assist', 'help', 'table', 'code', 'image', 'link']);
    expect(ribbonTabs.filter((t) => t.contextual).map((t) => t.id)).toEqual(['table', 'code', 'image', 'link']);
  });

  it('gives each tab its letter', () => {
    expect(Object.fromEntries(ribbonTabs.map((t) => [t.id, t.keyTip]))).toEqual({
      home: 'H', insert: 'N', review: 'R', view: 'W', assist: 'A', help: 'Y', table: 'JT', code: 'JC', image: 'JI', link: 'JL',
    });
  });

  it.each(ribbonTabs.map((t) => [t.id, t] as const))('%s: every command it names is registered, with an icon and a title', (_id, tab) => {
    const ids = idsOf(tab);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      const cmd = get(id);
      expect(cmd, `${tab.id}: ${id} is not registered`).toBeDefined();
      expect(cmd!.title, id).toBeTruthy();
      expect(cmd!.title, `${id} has no translated title`).not.toMatch(/^[a-z]+\.[\w.]+$/);
      expect(cmd!.icon, `${id} has no icon`).toBeTruthy();
      expect(hasIcon(cmd!.icon!), `${id}: icon ${cmd!.icon} is not in the icon table`).toBe(true);
    }
  });

  it.each(ribbonTabs.map((t) => [t.id, t] as const))('%s: tab, group and menu labels are translated, galleries and components exist', (_id, tab) => {
    expect(messages[tab.label], tab.label).toBeTruthy();
    for (const g of tab.groups) {
      expect(messages[g.label], g.label).toBeTruthy();
      expect(hasIcon(g.icon ?? ''), `${g.id} folds into a button that needs an icon`).toBe(true);
      for (const item of g.items) {
        if (item.kind === 'dropdown') {
          expect(messages[item.label], item.label).toBeTruthy();
          expect(hasIcon(item.icon ?? ''), item.label).toBe(true);
        }
        if (item.kind === 'button' && item.label) expect(messages[item.label], item.label).toBeTruthy();
        if (item.kind === 'gallery') expect(galleryFor(item.source), item.source).toBeDefined();
        if (item.kind === 'custom') expect(componentFor(item.component), item.component).toBeDefined();
      }
    }
  });

  it('covers every row of the A6 tables', () => {
    const named = new Set(ribbonTabs.flatMap(idsOf));
    const rows: Record<string, string[]> = {
      Home: ['edit.paste', 'edit.pastePlain', 'edit.cut', 'edit.copy', 'edit.copyRich', 'edit.copyHtml', 'format.bold', 'format.italic', 'format.strikethrough', 'format.code', 'format.highlight', 'format.superscript', 'format.subscript', 'format.clear', 'format.heading0', 'format.heading6', 'format.bulletList', 'format.orderedList', 'format.taskList', 'format.indent', 'format.outdent', 'format.blockquote', 'format.calloutNote', 'format.calloutTip', 'format.calloutImportant', 'format.calloutWarning', 'format.calloutCaution', 'edit.find', 'edit.replace', 'edit.gotoLine', 'edit.selectAll', 'edit.selectNext'],
      Insert: ['insert.link', 'insert.linkToHeading', 'insert.footnote', 'insert.bookmark', 'insert.imageFile', 'insert.imageUrl', 'insert.pasteImage', 'insert.table', 'insert.tableFromClipboard', 'insert.codeBlock', 'insert.mathInline', 'insert.mathBlock', 'insert.mermaidFlowchart', 'insert.mermaidSequence', 'insert.mermaidGantt', 'insert.mermaidClass', 'insert.horizontalRule', 'insert.details', 'insert.comment', 'insert.frontMatter', 'insert.toc', 'insert.dateIso', 'insert.dateLong', 'insert.time', 'insert.symbol', 'insert.emoji', 'insert.quickParts'],
      Review: ['review.spelling', 'review.language', 'review.addToDictionary', 'review.pane', 'review.intensityOff', 'review.intensityQuiet', 'review.intensityHelpful', 'review.next', 'review.previous', 'review.fixAll', 'review.wordCount', 'review.readability', 'review.outlineCheck', 'review.linkChecker', 'review.compareSaved', 'review.compareSnapshot'],
      View: ['view.toggleMode', 'view.split', 'view.lock', 'view.focusMode', 'view.typewriter', 'view.fullscreen', 'view.zen', 'view.explorer', 'view.outline', 'view.lineNumbers', 'view.syntaxMarks', 'view.wordWrap', 'view.readableWidth', 'view.pageView', 'view.zoomIn', 'view.zoomOut', 'view.zoomReset', 'view.themes', 'view.followSystem', 'view.themeStudio'],
      Assist: ['assist.improve', 'assist.shorten', 'assist.expand', 'assist.fixGrammar', 'assist.toneFormal', 'assist.toneFriendly', 'assist.toneConcise', 'assist.toneConfident', 'assist.continue', 'assist.summarise', 'assist.outline', 'assist.titles', 'assist.ask', 'assist.manageProviders', 'assist.privacy'],
      Help: ['help.markdownGuide', 'help.shortcuts', 'help.whatsNew', 'help.checkUpdates', 'help.reportIssue', 'help.about'],
      Contextual: ['table.insertRowAbove', 'table.insertRowBelow', 'table.insertColumnLeft', 'table.insertColumnRight', 'table.deleteRow', 'table.deleteColumn', 'table.deleteTable', 'table.alignLeft', 'table.alignCenter', 'table.alignRight', 'format.formatTable', 'table.sortAsc', 'table.sortDesc', 'table.toCsv', 'code.language', 'code.copy', 'code.wrap', 'code.formatJson', 'image.editAlt', 'image.resize', 'image.openFile', 'image.reveal', 'link.open', 'link.edit', 'link.unlink', 'link.check'],
    };
    for (const [tab, ids] of Object.entries(rows)) for (const id of ids) expect(named.has(id), `${tab}: ${id} is on no tab`).toBe(true);
  });
});

describe('KeyTips', () => {
  it.each(ribbonTabs.map((t) => [t.id, t] as const))('%s: explicit tips are unique and honoured, and every button gets one', (_id, tab) => {
    const entries: Array<{ id: string; label: string; keyTip?: string }> = [];
    for (const g of tab.groups) {
      g.items.forEach((item, i) => {
        if (item.kind === 'button' || item.kind === 'split') entries.push({ id: item.command, label: get(item.command)?.title ?? '', keyTip: item.keyTip });
        else if (item.kind === 'dropdown') entries.push({ id: `dropdown:${item.label}`, label: messages[item.label] ?? '', keyTip: item.keyTip });
        else entries.push({ id: `${g.id}:${i}`, label: item.kind, keyTip: item.keyTip });
      });
    }
    const explicit = entries.filter((e) => e.keyTip).map((e) => e.keyTip!.toUpperCase());
    expect(new Set(explicit).size, `duplicate explicit KeyTips in ${tab.id}: ${explicit.join(' ')}`).toBe(explicit.length);
    for (const a of explicit) for (const b of explicit) if (a !== b) expect(b.startsWith(a), `${a} is the start of ${b}`).toBe(false);
    const tips = assignKeyTips(entries);
    for (const e of entries.filter((x) => x.keyTip)) expect(tips.get(e.id), e.id).toBe(e.keyTip!.toUpperCase());
    for (const e of entries.filter((x) => x.label !== 'gallery')) expect(tips.get(e.id), `${e.id} got no KeyTip`).toBeTruthy();
    expect(assignKeyTips(entries)).toEqual(tips);
  });
});

describe('Home', () => {
  const describeItem = (i: RibbonItemDef): string =>
    i.kind === 'button'
      ? `${i.command}${i.size ? `(${i.size})` : ''}`
      : i.kind === 'split'
        ? `split ${i.command}(${i.size ?? 'small'}) [${i.menu.join(' ')}]`
        : i.kind === 'dropdown'
          ? `dropdown ${i.label} [${i.items.join(' ')}]`
          : i.kind === 'gallery'
            ? `gallery ${i.source}`
            : `custom ${i.component}`;

  it('has the groups of A6 with these commands', () => {
    expect(homeTab.groups.map((g) => ({ id: g.id, priority: g.priority, items: g.items.map(describeItem) }))).toEqual([
      {
        id: 'clipboard',
        priority: 3,
        items: ['split edit.paste(large) [edit.paste edit.pastePlain]', 'edit.cut', 'edit.copy', 'edit.copyRich', 'edit.copyHtml'],
      },
      {
        id: 'text',
        priority: 5,
        items: ['format.bold', 'format.italic', 'format.strikethrough', 'format.code', 'format.highlight', 'format.superscript', 'format.subscript', 'format.clear'],
      },
      {
        id: 'paragraph',
        priority: 4,
        items: [
          'dropdown ribbon.style [format.heading0 format.heading1 format.heading2 format.heading3 format.heading4 format.heading5 format.heading6]',
          'format.bulletList',
          'format.orderedList',
          'format.taskList',
          'format.outdent',
          'format.indent',
          'format.blockquote',
          'dropdown ribbon.callout [format.calloutNote format.calloutTip format.calloutImportant format.calloutWarning format.calloutCaution]',
        ],
      },
      { id: 'styles', priority: 2, items: ['gallery styles'] },
      { id: 'editing', priority: 1, items: ['edit.find', 'edit.replace', 'edit.gotoLine', 'edit.selectAll', 'edit.selectNext'] },
    ]);
  });
});

describe('the icon tables', () => {
  it('the lazy chunk holds exactly the names the eager table says it holds', async () => {
    const { lazyIcons } = await import('../lazyIcons');
    const { lazyIconNames, icons } = await import('../icons');
    expect([...lazyIconNames].sort()).toEqual(Object.keys(lazyIcons).sort());
    for (const n of lazyIconNames) expect(icons[n], n).toBeUndefined();
  });
});

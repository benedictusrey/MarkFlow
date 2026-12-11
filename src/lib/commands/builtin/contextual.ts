// The commands of the contextual tabs: Table, Code, Image and Link. Each works on the element the caret is in.
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { activeEditor, editorEditable, editorShown, runEditorCommand } from '../../editor/active';
import { codeOf, fenceAt, formatJsonBlock, setFenceLanguage } from '../../editor/codeOps';
import { editorContext, type ContextKind } from '../../editor/context';
import { goToLine } from '../../editor/goto';
import { headingsOf } from '../../editor/headings';
import { dirOf, resolveLocalPath } from '../../editor/imageSrc';
import { imageAt, setImageAlt, setImageWidth } from '../../editor/imageOps';
import { anchorSlug, classifyLink, editLink, linkAt, unlink } from '../../editor/linkOps';
import { alignColumn, deleteColumn, deleteRow, deleteTable, insertColumn, insertRow, sortColumn, tableCsv } from '../../editor/tables';
import { t } from '../../i18n/t';
import { localExists, localOpen, openExternal } from '../../ipc/api';
import { documents } from '../../state/documents.svelte';
import { openInputBar, openPopup, ui } from '../../state/ui.svelte';
import type { Command } from '../registry';
import { NOT_YET, notify, onEditor, registerAll } from './util';

const inContext = (kind: ContextKind) => editorContext().kinds.has(kind);
const editing = (kind: ContextKind) => () => editorEditable() && inContext(kind);
const showing = (kind: ContextKind) => () => editorShown() && inContext(kind);
const state = () => activeEditor()?.view.state;

/** A command of the Table tab. */
const table = (id: string, icon: string, cmd: Parameters<typeof onEditor>[3]): Command => ({
  ...onEditor(`table.${id}`, t(`table.${id}`), icon, cmd),
  enabled: editing('table'),
});

const localTarget = (): { path: string; src: string } | null => {
  const s = state();
  const path = documents.active.path;
  const img = s && imageAt(s);
  return path && img && classifyLink(img.src) === 'file' ? { path, src: img.src } : null;
};

export function contextualCommands(): Command[] {
  return [
    table('insertRowAbove', 'between-horizontal-start', insertRow('above')),
    table('insertRowBelow', 'between-horizontal-end', insertRow('below')),
    table('insertColumnLeft', 'between-vertical-start', insertColumn('left')),
    table('insertColumnRight', 'between-vertical-end', insertColumn('right')),
    table('deleteRow', 'rows-3', deleteRow),
    table('deleteColumn', 'columns-3', deleteColumn),
    table('deleteTable', 'table-2', deleteTable),
    table('alignLeft', 'text-align-start', alignColumn('left')),
    table('alignCenter', 'text-align-center', alignColumn('center')),
    table('alignRight', 'text-align-end', alignColumn('right')),
    table('sortAsc', 'arrow-down-a-z', sortColumn('asc')),
    table('sortDesc', 'arrow-up-z-a', sortColumn('desc')),
    {
      id: 'table.toCsv',
      title: t('table.toCsv'),
      icon: 'file-spreadsheet',
      enabled: showing('table'),
      run: async () => {
        const s = state();
        const csv = s && tableCsv(s);
        if (csv === null || csv === undefined) return;
        await writeText(csv);
        notify(t('table.csvCopied'));
      },
    },

    {
      id: 'code.language',
      title: t('code.language'),
      icon: 'languages',
      enabled: editing('code'),
      // With a language it sets the fence's; without one it opens the picker.
      run: (_ctx, arg) => {
        if (typeof arg === 'string') void runEditorCommand(setFenceLanguage(arg));
        else openPopup('codeLanguage', { forFence: true });
      },
    },
    {
      id: 'code.copy',
      title: t('code.copy'),
      icon: 'copy',
      enabled: showing('code'),
      run: async () => {
        const s = state();
        const code = s && codeOf(s);
        if (code === null || code === undefined) return;
        await writeText(code);
        notify(t('code.copied'));
      },
    },
    {
      id: 'code.wrap',
      title: t('code.wrap'),
      icon: 'text-wrap',
      enabled: showing('code'),
      checked: () => ui.codeWrap,
      run: () => {
        ui.codeWrap = !ui.codeWrap;
      },
    },
    {
      id: 'code.formatJson',
      title: t('code.formatJson'),
      icon: 'braces',
      enabled: () => {
        const s = editorEditable() && inContext('code') ? state() : undefined;
        return !!s && fenceAt(s)?.lang.toLowerCase() === 'json';
      },
      run: () => {
        // A refusal is said calmly, and never over a bar that matters more.
        if (!runEditorCommand(formatJsonBlock) && !documents.bar) notify(t('code.jsonInvalid'), 'info');
      },
    },

    {
      id: 'image.editAlt',
      title: t('image.editAlt'),
      icon: 'text-cursor-input',
      enabled: editing('image'),
      run: () => {
        const s = state();
        const img = s && imageAt(s);
        if (!img) return;
        openInputBar({
          kind: 'imageAlt',
          title: t('image.editAlt'),
          submitLabel: t('dialog.save'),
          fields: [{ id: 'alt', label: t('image.altLabel'), value: img.alt }],
          submit: (v) => void runEditorCommand(setImageAlt(v.alt ?? '')),
        });
      },
    },
    {
      id: 'image.resize',
      title: t('image.resize'),
      icon: 'scaling',
      enabled: editing('image'),
      // The image becomes an HTML <img> with a width; an empty width goes back to plain Markdown.
      run: () => {
        const s = state();
        const img = s && imageAt(s);
        if (!img) return;
        openInputBar({
          kind: 'imageWidth',
          title: t('image.resize'),
          submitLabel: t('dialog.save'),
          fields: [{ id: 'width', label: t('image.widthLabel'), value: img.width ? String(img.width) : '' }],
          validate: (v) => (!v.width?.trim() || /^[1-9]\d{0,4}$/.test(v.width.trim()) ? null : t('image.widthInvalid')),
          submit: (v) => void runEditorCommand(setImageWidth(v.width?.trim() ? Number(v.width) : null)),
        });
      },
    },
    {
      id: 'image.openFile',
      title: t('image.openFile'),
      icon: 'external-link',
      enabled: () => showing('image')() && localTarget() !== null,
      run: async () => {
        const l = localTarget();
        if (l) await localOpen(l.path, l.src, false).catch(() => notify(t('image.openFailed'), 'error'));
      },
    },
    {
      id: 'image.reveal',
      title: t('image.reveal'),
      icon: 'folder-search',
      enabled: () => showing('image')() && localTarget() !== null,
      run: async () => {
        const l = localTarget();
        if (l) await localOpen(l.path, l.src, true).catch(() => notify(t('image.openFailed'), 'error'));
      },
    },

    {
      id: 'link.open',
      title: t('link.open'),
      icon: 'external-link',
      enabled: () => {
        const s = showing('link')() ? state() : undefined;
        const l = s && linkAt(s);
        return !!l && classifyLink(l.url) !== 'other';
      },
      run: async () => {
        const ed = activeEditor();
        const l = ed && linkAt(ed.view.state);
        if (!ed || !l) return;
        const kind = classifyLink(l.url);
        if (kind === 'web') {
          await openExternal(l.url).catch(() => notify(t('link.openFailed'), 'error'));
        } else if (kind === 'anchor') {
          const slug = anchorSlug(l.url);
          const heading = (await headingsOf(ed.getText())).find((h) => h.slug === slug);
          if (heading) goToLine(ed.view, heading.line);
          else notify(t('link.noHeading', { target: l.url }), 'warning');
        } else if (/\.(?:md|markdown)(?:[?#]|$)/i.test(l.url)) {
          const path = resolveLocalPath(l.url, dirOf(documents.active.path));
          if (path) await documents.open(path);
          else notify(t('link.saveFirst'), 'warning');
        } else notify(t('link.cannotOpen'), 'warning');
      },
    },
    {
      id: 'link.edit',
      title: t('link.edit'),
      icon: 'pencil',
      enabled: editing('link'),
      run: () => {
        const s = state();
        const l = s && linkAt(s);
        if (!l) return;
        openInputBar({
          kind: 'linkEdit',
          title: t('link.edit'),
          submitLabel: t('dialog.save'),
          fields: [
            { id: 'text', label: t('link.textLabel'), value: l.text },
            { id: 'url', label: t('link.addressLabel'), value: l.url },
          ],
          validate: (v) => (v.url?.trim() ? null : t('link.addressMissing')),
          submit: (v) => void runEditorCommand(editLink(v.text ?? '', (v.url ?? '').trim())),
        });
      },
    },
    onEditor('link.unlink', t('link.unlink'), 'unlink', unlink),
    {
      id: 'link.check',
      title: t('link.check'),
      icon: 'link-2',
      // Relative files and anchors can be checked now; web links wait for the link checker.
      enabled: () => {
        const s = showing('link')() ? state() : undefined;
        const l = s && linkAt(s);
        const kind = l && classifyLink(l.url);
        return kind === 'anchor' || kind === 'file';
      },
      disabledReason: () => {
        const s = state();
        const l = s && linkAt(s);
        return l && classifyLink(l.url) === 'web' ? NOT_YET() : undefined;
      },
      run: async () => {
        const ed = activeEditor();
        const l = ed && linkAt(ed.view.state);
        if (!ed || !l) return;
        if (classifyLink(l.url) === 'anchor') {
          const slug = anchorSlug(l.url);
          const found = (await headingsOf(ed.getText())).some((h) => h.slug === slug);
          notify(found ? t('link.anchorOk') : t('link.noHeading', { target: l.url }), found ? 'info' : 'warning');
          return;
        }
        const path = documents.active.path;
        if (!path) {
          notify(t('link.saveFirst'), 'warning');
          return;
        }
        try {
          const ok = await localExists(path, l.url);
          notify(ok ? t('link.fileOk') : t('link.fileMissing', { target: l.url }), ok ? 'info' : 'warning');
        } catch {
          notify(t('link.cannotCheck'), 'warning');
        }
      },
    },
  ];
}

export const registerContextualCommands = (): (() => void) => registerAll(contextualCommands());

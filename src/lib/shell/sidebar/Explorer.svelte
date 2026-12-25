<script lang="ts">
  // The Explorer: the opened folder as an ARIA tree. Folders list their children when first expanded; new file,
  // new folder and rename happen inline in the tree; delete asks once, then moves to the Recycle Bin.
  import { tick, untrack } from 'svelte';
  import { execute } from '../../commands/registry';
  import { t } from '../../i18n/t';
  import type { TreeEntry } from '../../ipc/workspace';
  import { documents } from '../../state/documents.svelte';
  import { sidebar } from '../../state/sidebar.svelte';
  import { settings, update } from '../../state/settings.svelte';
  import { closeFolder, createEntry, deleteEntry, duplicateEntry, ensureIndex, expandTo, isFavourite, moveEntry, refresh, renameEntry, sortEntries, toggleFavourite, toggleFolder, workspace } from '../../state/workspace.svelte';
  import Icon from '../Icon.svelte';
  import Menu, { type MenuItem } from '../Menu.svelte';
  import { pathItems, relativePath } from '../pathActions';

  /** The filter shows no more files than this. */
  const FILTER_MAX = 200;
  const DRAG_THRESHOLD = 5;

  interface Row {
    path: string;
    name: string;
    dir: boolean;
    depth: number;
  }
  type Edit = { mode: 'file' | 'folder'; parent: string; value: string } | { mode: 'rename'; path: string; value: string };

  /** A folder can be called `a.md`; opening it as a file then says so. */
  const DOC = /\.(md|markdown|mdown|mkd|txt)$/i;
  const key = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const parentOf = (p: string) => p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')));

  let edit = $state<Edit | null>(null);
  let confirm = $state<{ path: string; name: string } | null>(null);
  let focusedPath = $state<string | null>(null);
  let menu = $state<{ row: Row; anchor: HTMLElement } | null>(null);
  let tree: HTMLDivElement | undefined = $state();
  let inputEl: HTMLInputElement | undefined = $state();
  let confirmBtn: HTMLButtonElement | undefined = $state();

  // The filter looks in every folder, so it lists files from the index and not from the open branches.
  let filter = $state('');
  const wanted = $derived(filter.trim().toLowerCase());
  $effect(() => {
    if (wanted && !workspace.index) void ensureIndex();
  });

  const name = (p: string) => p.slice(Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')) + 1);
  const favourites = $derived(settings.explorer.favourites.filter((p) => relativePath(p) !== null));

  const rows = $derived.by(() => {
    const out: Row[] = [];
    if (wanted) {
      for (const path of workspace.index?.files ?? []) {
        if (name(path).toLowerCase().includes(wanted) && out.push({ path, name: name(path), dir: false, depth: 1 }) >= FILTER_MAX) break;
      }
      return out;
    }
    const newest = settings.explorer.sort === 'newest';
    const walk = (dir: string, depth: number) => {
      const entries: TreeEntry[] = workspace.nodes[dir] ?? [];
      for (const e of newest ? sortEntries(entries, 'newest') : entries) {
        out.push({ path: e.path, name: e.name, dir: e.dir, depth });
        if (e.dir && workspace.expanded[e.path]) walk(e.path, depth + 1);
      }
    };
    if (workspace.root) walk(workspace.root, 1);
    return out;
  });

  // Compared as text: typing changes a document on every key, but the rows only when a file starts or stops being unsaved.
  const unsaved = $derived(documents.list.flatMap((d) => (d.path && documents.isDirty(d.id) ? [key(d.path)] : [])).join('\n'));
  const unsavedFiles = $derived(new Set(unsaved.split('\n')));

  /** Where the inline editor row goes: right after its parent folder (first row for the root). */
  const editAt = $derived.by(() => {
    const e = edit;
    if (!e || e.mode === 'rename') return -2;
    if (key(e.parent) === key(workspace.root ?? '')) return -1;
    return rows.findIndex((r) => key(r.path) === key(e.parent));
  });
  const editDepth = $derived.by(() => {
    if (!edit || edit.mode === 'rename') return 1;
    return editAt < 0 ? 1 : rows[editAt]!.depth + 1;
  });

  const focusRow = async (path: string | null) => {
    focusedPath = path;
    await tick();
    tree?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
  };

  /** The folder a new entry goes in: the selected folder, the folder of the selected file, or the root. */
  function targetFolder(): string {
    const sel = workspace.selected;
    if (!sel || !workspace.root) return workspace.root ?? '';
    const row = rows.find((r) => key(r.path) === key(sel));
    if (row?.dir) return row.path;
    const parent = parentOf(sel);
    return parent && key(parent).startsWith(key(workspace.root)) ? parent : workspace.root;
  }

  async function startNew(mode: 'file' | 'folder'): Promise<void> {
    if (!workspace.root) return;
    const parent = targetFolder();
    if (key(parent) !== key(workspace.root) && !workspace.expanded[parent]) await toggleFolder(parent);
    confirm = null;
    workspace.error = null;
    edit = { mode, parent, value: '' };
    await tick();
    inputEl?.focus();
  }

  async function startRename(row: Row): Promise<void> {
    confirm = null;
    workspace.error = null;
    edit = { mode: 'rename', path: row.path, value: row.name };
    await tick();
    inputEl?.focus();
    // The name without its extension is what is usually changed.
    const dot = row.dir ? -1 : row.name.lastIndexOf('.');
    inputEl?.setSelectionRange(0, dot > 0 ? dot : row.name.length);
  }

  async function commitEdit(): Promise<void> {
    const e = edit;
    if (!e) return;
    const name = e.value;
    if (name.trim() === '') {
      workspace.error = t('explorer.error.empty');
      return;
    }
    const ok = e.mode === 'rename' ? (name === rows.find((r) => key(r.path) === key(e.path))?.name ? true : await renameEntry(e.path, name)) : await createEntry(e.parent, name, e.mode);
    if (!ok) return;
    edit = null;
    await focusRow(workspace.selected);
  }

  async function cancelEdit(): Promise<void> {
    const e = edit;
    if (!e) return;
    edit = null;
    workspace.error = null;
    await focusRow(e?.mode === 'rename' ? e.path : (focusedPath ?? null));
  }

  function askDelete(row: Row): void {
    edit = null;
    workspace.error = null;
    confirm = { path: row.path, name: row.name };
    void tick().then(() => confirmBtn?.focus());
  }

  async function doDelete(): Promise<void> {
    const c = confirm;
    if (!c) return;
    confirm = null;
    const index = rows.findIndex((r) => key(r.path) === key(c.path));
    const ok = await deleteEntry(c.path);
    const next = ok ? (rows[Math.min(index, rows.length - 1)]?.path ?? null) : c.path;
    await focusRow(next);
  }

  async function cancelDelete(): Promise<void> {
    const c = confirm;
    confirm = null;
    await focusRow(c?.path ?? null);
  }

  // Cut and paste, and dragging, both move. Dragging uses pointer events: the window takes the system's drag and drop.
  let cut = $state<string | null>(null);
  let drag = $state<{ row: Row; x: number; y: number; folder: string | null } | null>(null);
  let pending: { row: Row; x: number; y: number } | null = null;
  let suppressClick = false;

  const folderOf = (row: Row) => (row.dir ? row.path : parentOf(row.path));

  async function move(path: string, folder: string): Promise<void> {
    cut = null;
    if (await moveEntry(path, folder)) await focusRow(workspace.selected);
  }

  /** The folder under the pointer: a folder row, the folder of a file row, or the root below the rows. */
  function folderAt(x: number, y: number): string | null {
    const at = document.elementFromPoint(x, y);
    if (!at || !tree?.contains(at)) return null;
    const path = at.closest<HTMLElement>('[data-path]')?.dataset.path;
    const row = rows.find((r) => r.path === path);
    return row ? folderOf(row) : workspace.root;
  }

  function onpointerdown(e: PointerEvent, row: Row): void {
    suppressClick = false;
    if (e.button === 0 && e.pointerType !== 'touch' && !wanted) pending = { row, x: e.clientX, y: e.clientY };
  }
  function onpointermove(e: PointerEvent): void {
    if (!pending || (!drag && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) < DRAG_THRESHOLD)) return;
    const { row } = pending;
    const folder = folderAt(e.clientX, e.clientY);
    // Not into itself, and not where it already is.
    const ok = folder !== null && key(folder) !== key(parentOf(row.path)) && !(key(folder) + '/').startsWith(key(row.path) + '/');
    drag = { row, x: e.clientX, y: e.clientY, folder: ok ? folder : null };
  }
  /** It lands where the button was let go, which is not always where the last move was seen. */
  function drop(e: PointerEvent): void {
    onpointermove(e);
    endDrag(true);
  }
  function endDrag(drop: boolean): void {
    const d = drag;
    pending = null;
    drag = null;
    if (!d) return;
    suppressClick = true;
    if (drop && d.folder) void move(d.row.path, d.folder);
  }

  function menuItems(row: Row): Array<MenuItem | null> {
    return [
      { label: t('explorer.newFile'), run: () => void startNew('file') },
      { label: t('explorer.newFolder'), run: () => void startNew('folder') },
      null,
      { label: t('edit.cut'), keys: 'Ctrl+X', run: () => (cut = row.path) },
      { label: t('edit.paste'), keys: 'Ctrl+V', disabled: cut === null, run: () => cut && void move(cut, folderOf(row)) },
      { label: t('explorer.duplicate'), disabled: row.dir, run: () => void duplicate(row) },
      { label: t('explorer.rename'), keys: 'F2', run: () => void startRename(row) },
      { label: t('explorer.delete'), keys: 'Del', run: () => askDelete(row) },
      null,
      { label: t(isFavourite(row.path) ? 'explorer.unfavourite' : 'explorer.favourite'), run: () => toggleFavourite(row.path) },
      ...pathItems(row.path),
    ];
  }
  async function duplicate(row: Row): Promise<void> {
    if (await duplicateEntry(row.path)) await focusRow(workspace.selected);
  }

  async function openFavourite(path: string): Promise<void> {
    if (DOC.test(path)) return void (await documents.open(path));
    filter = '';
    await expandTo(path);
    workspace.selected = path;
    await focusRow(path);
  }

  async function activate(row: Row): Promise<void> {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    workspace.selected = row.path;
    focusedPath = row.path;
    if (row.dir) await toggleFolder(row.path);
    else await documents.open(row.path);
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement || confirm) return;
    const i = rows.findIndex((r) => key(r.path) === key(focusedPath ?? ''));
    const row = rows[i];
    let handled = true;
    if (e.ctrlKey && !e.shiftKey && !e.altKey && row) {
      if (e.key === 'x') cut = row.path;
      else if (e.key === 'v' && cut) void move(cut, folderOf(row));
      else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    switch (e.key) {
      case 'Escape':
        handled = cut !== null || drag !== null;
        cut = null;
        endDrag(false);
        break;
      case 'ArrowDown':
        if (rows[i + 1]) void focusRow(rows[i + 1]!.path);
        else if (i < 0 && rows[0]) void focusRow(rows[0].path);
        break;
      case 'ArrowUp':
        if (i > 0) void focusRow(rows[i - 1]!.path);
        break;
      case 'Home':
        if (rows[0]) void focusRow(rows[0].path);
        break;
      case 'End':
        if (rows.length) void focusRow(rows[rows.length - 1]!.path);
        break;
      case 'ArrowRight':
        if (row?.dir) {
          if (!workspace.expanded[row.path]) void toggleFolder(row.path);
          else if (rows[i + 1] && rows[i + 1]!.depth > row.depth) void focusRow(rows[i + 1]!.path);
        }
        break;
      case 'ArrowLeft':
        if (row?.dir && workspace.expanded[row.path]) void toggleFolder(row.path);
        else if (row) {
          const p = rows.slice(0, i).reverse().find((r) => r.depth < row.depth);
          if (p) void focusRow(p.path);
        }
        break;
      case 'Enter':
      case ' ':
        if (row) void activate(row);
        break;
      case 'F2':
        if (row) void startRename(row);
        break;
      case 'Delete':
        if (row) askDelete(row);
        break;
      default:
        handled = false;
    }
    if (handled) e.preventDefault();
  }

  function onEditKey(e: KeyboardEvent): void {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void commitEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      void cancelEdit();
    }
  }

  function onConfirmKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      void cancelDelete();
    }
  }

  function openMenu(e: MouseEvent, row: Row): void {
    e.preventDefault();
    workspace.selected = row.path;
    focusedPath = row.path;
    menu = { row, anchor: e.currentTarget as HTMLElement };
  }

  // Keys move into the tree when a command asked for the Explorer.
  // A request made before this panel finished loading is still pending when it mounts.
  $effect(() => {
    void sidebar.focusToken;
    untrack(() => {
      if (sidebar.pending !== 'explorer') return;
      sidebar.pending = null;
      void focusRow(focusedPath ?? rows[0]?.path ?? null);
    });
  });

  // New file and new folder from the commands.
  $effect(() => {
    const req = sidebar.entryRequest;
    if (!req || !workspace.root) return;
    untrack(() => {
      sidebar.entryRequest = null;
      void startNew(req.mode);
    });
  });

  const tabbable = (row: Row) => (focusedPath ? key(row.path) === key(focusedPath) : row === rows[0]);
</script>

<svelte:window {onpointermove} onpointerup={drop} onpointercancel={() => endDrag(false)} onblur={() => endDrag(false)} />

<div class="explorer">
  {#if !workspace.root}
    <div class="empty">
      <p>{t('explorer.empty')}</p>
      <button type="button" class="primary" onclick={() => void execute('file.openFolder')}>{t('file.openFolder')}</button>
    </div>
  {:else}
    <div class="bar">
      <span class="title" title={workspace.root}>{workspace.name}</span>
      <button type="button" class="icon" aria-label={t('explorer.newFile')} title={t('explorer.newFile')} onclick={() => void startNew('file')}><Icon name="file-plus" /></button>
      <button type="button" class="icon" aria-label={t('explorer.newFolder')} title={t('explorer.newFolder')} onclick={() => void startNew('folder')}><Icon name="folder-plus" /></button>
      <button type="button" class="icon" aria-pressed={settings.explorer.sort === 'newest'} aria-label={t('explorer.newestFirst')} title={t('explorer.newestFirst')} onclick={() => void update({ explorer: { sort: settings.explorer.sort === 'newest' ? 'name' : 'newest' } })}><Icon name="clock" /></button>
      <button type="button" class="icon" aria-label={t('explorer.refresh')} title={t('explorer.refresh')} onclick={() => void refresh()}><Icon name="refresh-cw" /></button>
      <button type="button" class="icon" aria-label={t('explorer.closeFolder')} title={t('explorer.closeFolder')} onclick={() => void closeFolder()}><Icon name="x" /></button>
    </div>
    <input type="search" class="filter" aria-label={t('explorer.filter')} placeholder={t('explorer.filter')} spellcheck="false" bind:value={filter} />
    {#if favourites.length > 0 && !wanted}
      <ul class="favourites" aria-label={t('explorer.favourites')}>
        {#each favourites as path (path)}
          <li>
            <button type="button" class="favourite" title={path} onclick={() => void openFavourite(path)}><Icon name="star" /><span class="label">{name(path)}</span></button>
            <button type="button" class="icon" aria-label={t('explorer.unfavouriteName', { name: name(path) })} title={t('explorer.unfavourite')} onclick={() => toggleFavourite(path)}><Icon name="x" size={14} /></button>
          </li>
        {/each}
      </ul>
    {/if}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_interactive_supports_focus -->
    <div class="tree" class:target={drag?.folder && key(drag.folder) === key(workspace.root)} role="tree" aria-label={t('explorer.tree', { name: workspace.name })} bind:this={tree} {onkeydown}>
      {#snippet editRow(depth: number)}
        <div class="row editing" role="none" style:--depth={depth}>
          <span class="chev"></span>
          <Icon name={edit?.mode === 'folder' ? 'folder' : 'file-text'} />
          <input
            bind:this={inputEl}
            type="text"
            class="name-input"
            aria-label={edit?.mode === 'rename' ? t('explorer.renameLabel') : edit?.mode === 'folder' ? t('explorer.newFolderLabel') : t('explorer.newFileLabel')}
            value={edit?.value ?? ''}
            oninput={(e) => edit && (edit.value = e.currentTarget.value)}
            onkeydown={onEditKey}
            spellcheck="false"
            autocomplete="off"
          />
        </div>
      {/snippet}
      {#if edit && edit.mode !== 'rename' && editAt === -1}{@render editRow(1)}{/if}
      {#each rows as row, i (row.path)}
        {#if edit?.mode === 'rename' && key(edit.path) === key(row.path)}
          {@render editRow(row.depth)}
        {:else}
          <div
            class="row"
            class:cut={cut === row.path}
            class:target={drag?.folder === row.path}
            class:selected={workspace.selected && key(workspace.selected) === key(row.path)}
            role="treeitem"
            aria-level={row.depth}
            aria-selected={workspace.selected !== null && key(workspace.selected) === key(row.path)}
            aria-expanded={row.dir ? !!workspace.expanded[row.path] : undefined}
            tabindex={tabbable(row) ? 0 : -1}
            style:--depth={row.depth}
            data-path={row.path}
            onclick={() => void activate(row)}
            onpointerdown={(e) => onpointerdown(e, row)}
            oncontextmenu={(e) => openMenu(e, row)}
            onfocus={() => {
              focusedPath = row.path;
              // Going to another row leaves a half-typed name behind.
              if (edit) {
                edit = null;
                workspace.error = null;
              }
            }}
            onkeydown={() => {}}
          >
            <span class="chev"><Icon name={row.dir ? (workspace.expanded[row.path] ? 'chevron-down' : 'chevron-right') : undefined} size={14} /></span>
            <Icon name={row.dir ? (workspace.expanded[row.path] ? 'folder-open' : 'folder') : 'file-text'} />
            <span class="label">{row.name}</span>
            {#if wanted}<span class="where">{parentOf(relativePath(row.path) ?? '')}</span>{/if}
            {#if !row.dir && unsavedFiles.has(key(row.path))}<span class="dirty" role="img" aria-label={t('explorer.unsaved')}></span>{/if}
          </div>
        {/if}
        {#if edit && edit.mode !== 'rename' && editAt === i}{@render editRow(editDepth)}{/if}
      {/each}
      {#if rows.length === 0 && !edit && !(wanted && !workspace.index)}<p class="note">{t(wanted ? 'explorer.filterNone' : 'explorer.emptyFolder')}</p>{/if}
    </div>
    {#if workspace.error}<p class="error" role="alert">{workspace.error}</p>{/if}
    {#if confirm}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_interactive_supports_focus -->
      <div class="confirm" role="alertdialog" aria-label={t('explorer.confirmTitle')} onkeydown={onConfirmKey}>
        <p>{t('explorer.confirmDelete', { name: confirm.name })}</p>
        <div class="buttons">
          <button type="button" class="primary" bind:this={confirmBtn} data-default onclick={() => void doDelete()}>{t('explorer.moveToBin')}</button>
          <button type="button" onclick={() => void cancelDelete()}>{t('dialog.cancel')}</button>
        </div>
      </div>
    {/if}
  {/if}
</div>

{#if menu}
  {@const m = menu}
  <Menu anchor={m.anchor} label={t('explorer.menu')} items={menuItems(m.row)} onclose={() => (menu = null)} />
{/if}
{#if drag}
  <div class="ghost" class:no={!drag.folder} aria-hidden="true" style:transform="translate({drag.x + 12}px, {drag.y + 12}px)">{drag.row.name}</div>
{/if}

<style>
  .explorer {
    display: flex;
    flex-direction: column;
    min-block-size: 0;
    block-size: 100%;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-3) var(--space-2) var(--space-5);
  }
  .title {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .icon {
    display: grid;
    place-items: center;
    inline-size: 24px;
    block-size: 24px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    cursor: default;
  }
  .icon:hover {
    background: var(--bg-elevated);
    color: var(--text-primary);
  }
  .icon:active {
    background: var(--border-subtle);
  }
  .icon[aria-pressed='true'] {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--accent);
  }
  .filter {
    margin: 0 var(--space-4) var(--space-2);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  .filter:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .favourites {
    flex: none;
    max-block-size: 40%;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    overflow-y: auto;
    border-block-end: 1px solid var(--border-subtle);
    list-style: none;
  }
  .favourites li {
    display: flex;
    align-items: center;
  }
  .favourites .icon {
    opacity: 0;
  }
  .favourites li:hover .icon,
  .favourites .icon:focus-visible {
    opacity: 1;
  }
  .favourite {
    flex: 1;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-inline-size: 0;
    min-block-size: var(--list-row);
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
  }
  .favourite:hover {
    background: var(--bg-elevated);
  }
  .where {
    flex: 0 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .row.cut {
    opacity: 0.5;
  }
  .row.target,
  .tree.target {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .ghost {
    position: fixed;
    inset: 0 auto auto 0;
    z-index: 60;
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    box-shadow: var(--shadow-popover);
    color: var(--text-primary);
    pointer-events: none;
  }
  .ghost.no {
    color: var(--text-muted);
  }
  .tree {
    flex: 1;
    min-block-size: 0;
    overflow: auto;
    padding-block: var(--space-2);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-block-size: var(--list-row);
    padding-inline-start: calc(var(--space-3) + (var(--depth) - 1) * var(--space-6));
    padding-inline-end: var(--space-4);
    color: var(--text-primary);
    cursor: default;
    user-select: none;
  }
  .row:hover {
    background: var(--bg-elevated);
  }
  .row.selected {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
  .row:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .chev {
    display: grid;
    place-items: center;
    inline-size: 14px;
    flex: none;
    color: var(--text-muted);
  }
  .label {
    flex: 1;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dirty {
    flex: none;
    inline-size: 6px;
    block-size: 6px;
    border-radius: 50%;
    background: var(--signal-coral);
  }
  .name-input {
    flex: 1;
    min-inline-size: 0;
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--accent);
    border-radius: var(--radius-control);
    background: var(--bg-editor);
    color: var(--text-primary);
    font: inherit;
  }
  .name-input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 0;
  }
  .note,
  .error {
    margin: 0;
    padding: var(--space-3) var(--space-5);
    color: var(--text-muted);
  }
  .error {
    color: var(--signal-coral-ink);
  }
  .empty {
    display: grid;
    gap: var(--space-4);
    justify-items: start;
    padding: var(--space-5);
    color: var(--text-muted);
  }
  .empty p {
    margin: 0;
  }
  .confirm {
    padding: var(--space-4) var(--space-5);
    border-block-start: 1px solid var(--border-subtle);
    background: var(--bg-elevated);
  }
  .confirm p {
    margin: 0 0 var(--space-4);
  }
  .buttons {
    display: flex;
    gap: var(--space-3);
    flex-wrap: wrap;
  }
  button.primary,
  .buttons button {
    padding: var(--space-2) var(--space-5);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--text-on-accent);
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
</style>

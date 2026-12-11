<script lang="ts">
  // Quick open: recent files, then every document in the opened folder, found by typing part of a name.
  import { onMount, tick } from 'svelte';
  import { rank } from '../commands/fuzzy';
  import { t } from '../i18n/t';
  import { recentList } from '../ipc/api';
  import { documents } from '../state/documents.svelte';
  import { closePicker } from '../state/picker.svelte';
  import { ensureIndex, INDEX_CAP, workspace } from '../state/workspace.svelte';
  import Picker, { type PickerItem } from './Picker.svelte';

  let query = $state('');
  let recent = $state<string[]>([]);

  const key = (p: string) => p.replace(/\\/g, '/').toLowerCase();
  const base = (p: string) => p.split(/[\\/]/).pop() ?? p;
  const shownPath = (p: string) => {
    const root = workspace.root ? key(workspace.root).replace(/\/+$/, '') + '/' : '';
    return root && key(p).startsWith(root) ? p.slice(root.length).replace(/\\/g, '/') : p.replace(/\\/g, '/');
  };

  onMount(() => {
    void recentList()
      .then((r) => (recent = r.files.filter((f) => f.exists).map((f) => f.path)))
      .catch(() => {});
    void ensureIndex();
  });

  interface Entry {
    path: string;
    /** Path shown (relative to the folder when it is inside it). */
    text: string;
  }

  const entries = $derived.by(() => {
    const seen = new Set<string>();
    const out: Entry[] = [];
    // Documents that are open come first among the recent ones.
    const open = documents.list.map((d) => d.path).filter((p): p is string => p !== null);
    for (const p of [...open, ...recent, ...(workspace.index?.files ?? [])]) {
      const k = key(p);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ path: p, text: shownPath(p) });
    }
    return out;
  });

  const items = $derived.by<PickerItem[]>(() => {
    const q = query.trim();
    const list = q ? rank(q, entries, (e) => e.text, (e) => base(e.path)) : entries.map((item, index) => ({ item, positions: [] as number[], index }));
    return list.slice(0, 200).map((r) => {
      const name = base(r.item.path);
      const dir = r.item.text.length > name.length ? r.item.text.slice(0, -name.length - 1) : '';
      // Highlight the file name part when the match sits inside it.
      const off = r.item.text.length - name.length;
      const inName = r.positions.filter((p) => p >= off).map((p) => p - off);
      return { id: r.item.path, title: name, detail: dir, positions: q ? inName : undefined };
    });
  });

  const note = $derived(
    workspace.index?.truncated
      ? t('quickOpen.capped', { count: INDEX_CAP.toLocaleString('en-US') })
      : !workspace.root
        ? t('quickOpen.noFolder')
        : workspace.indexing && !workspace.index
          ? t('quickOpen.indexing')
          : '',
  );

  async function pick(item: PickerItem): Promise<void> {
    closePicker();
    await tick();
    await Promise.resolve();
    await documents.open(item.id);
  }
</script>

<Picker label={t('quickOpen.label')} placeholder={t('quickOpen.placeholder')} bind:query {items} {note} empty={t('quickOpen.none')} onpick={(i) => void pick(i)} onclose={closePicker} />

<script lang="ts">
  // The command palette: every command that is visible right now, found by typing. Recently used first until
  // there is a query. A command that cannot run is shown dimmed, with the reason, and does nothing.
  import { tick } from 'svelte';
  import { rank } from '../commands/fuzzy';
  import { displayKeys, formatKeys } from '../commands/keymap';
  import { all, execute, getContext, subscribe, type Command } from '../commands/registry';
  import { t } from '../i18n/t';
  import { closePicker, noteCommandRun } from '../state/picker.svelte';
  import { settings } from '../state/settings.svelte';
  import Picker, { type PickerItem } from './Picker.svelte';

  let query = $state('');
  let version = $state(0);
  $effect(() => subscribe(() => version++));
  let reason = $state('');

  interface Row extends PickerItem {
    reasonText: string;
  }

  const rows = $derived.by(() => {
    void version;
    const ctx = getContext();
    const recent = settings.ui.recentCommands;
    const list: Array<{ cmd: Command; row: Row }> = [];
    for (const cmd of all()) {
      if (cmd.id === 'palette.open') continue;
      if (cmd.when && !cmd.when(ctx)) continue;
      const disabled = cmd.enabled ? !cmd.enabled(ctx) : false;
      const why = typeof cmd.disabledReason === 'function' ? cmd.disabledReason() : cmd.disabledReason;
      list.push({
        cmd,
        row: { id: cmd.id, title: cmd.title, detail: cmd.hint?.(), keys: formatKeys(displayKeys(cmd.id), ctx.platform), disabled, reasonText: disabled ? (why ?? t('palette.unavailable')) : '' },
      });
    }
    if (query.trim() === '') {
      const order = new Map(recent.map((id, i) => [id, i]));
      const known = list.filter((x) => order.has(x.cmd.id)).sort((a, b) => order.get(a.cmd.id)! - order.get(b.cmd.id)!);
      const rest = list.filter((x) => !order.has(x.cmd.id)).sort((a, b) => a.cmd.title.localeCompare(b.cmd.title));
      return [...known, ...rest].map((x) => x.row);
    }
    return rank(query, list, (x) => x.cmd.title).map((r) => ({ ...r.item.row, positions: r.positions }));
  });

  // What is said under the list follows the row that is chosen.
  $effect(() => {
    void query;
    void rows;
    void tick().then(() => (reason = ''));
  });

  async function pick(item: PickerItem): Promise<void> {
    const row = item as Row;
    if (row.disabled) {
      reason = `${row.title}: ${row.reasonText}`;
      return;
    }
    noteCommandRun(row.id);
    closePicker();
    // The keys go back to where they were first, so the command acts on the editor.
    await tick();
    await Promise.resolve();
    await execute(row.id);
  }
</script>

<Picker
  label={t('palette.label')}
  placeholder={t('palette.placeholder')}
  bind:query
  items={rows}
  note={reason}
  empty={t('palette.none')}
  onpick={(i) => void pick(i)}
  onclose={closePicker}
/>

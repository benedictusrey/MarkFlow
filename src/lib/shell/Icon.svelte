<script lang="ts" module>
  import { loadLazyIcons } from './icons';

  // The icons of the tabs that are not showing at the start load shortly after it, out of the first paint's way.
  if (typeof window !== 'undefined') setTimeout(() => void loadLazyIcons().catch(() => {}), 1500);
</script>

<script lang="ts">
  // A command's icon, looked up in the one icon table. An unknown name draws nothing; a name from the lazy chunk
  // draws as soon as that chunk is in.
  import { icons, lazyIconNames, loadLazyIcons as load, type IconComponent } from './icons';

  interface Props {
    name: string | undefined;
    size?: number;
  }
  let { name, size = 16 }: Props = $props();

  let lazy = $state.raw<Readonly<Record<string, IconComponent>> | null>(null);
  $effect(() => {
    if (name && !icons[name] && lazyIconNames.has(name) && !lazy) void load().then((m) => (lazy = m));
  });

  const Glyph = $derived(name ? (icons[name] ?? lazy?.[name]) : undefined);
</script>

{#if Glyph}
  <Glyph {size} strokeWidth={1.75} class="mf-icon" aria-hidden="true" />
{/if}

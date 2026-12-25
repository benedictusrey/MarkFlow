<script lang="ts" module>
  import { icons, lazyIconNames, loadLazyIcons, type IconComponent } from './icons';

  // One for all icons: once the chunk is in, every icon draws with its first frame.
  let lazy = $state.raw<Readonly<Record<string, IconComponent>> | null>(null);
  const load = () => loadLazyIcons().then((m) => void (lazy = m), () => {});

  // The icons of the tabs that are not showing at the start load shortly after it, out of the first paint's way.
  if (typeof window !== 'undefined') setTimeout(() => void load(), 1500);
</script>

<script lang="ts">
  // A command's icon, looked up in the one icon table. An unknown name draws nothing; a name from the lazy chunk
  // holds its place until that chunk is in.
  interface Props {
    name: string | undefined;
    size?: number;
  }
  let { name, size = 16 }: Props = $props();

  const waiting = $derived(!!name && !icons[name] && lazyIconNames.has(name) && !lazy);
  $effect(() => {
    if (waiting) void load();
  });

  const Glyph = $derived(name ? (icons[name] ?? lazy?.[name]) : undefined);
</script>

{#if Glyph}
  <Glyph {size} strokeWidth={1.75} class="mf-icon" aria-hidden="true" />
{:else if waiting}
  <span class="mf-icon" style:display="inline-block" style:inline-size="{size}px" style:block-size="{size}px" aria-hidden="true"></span>
{/if}

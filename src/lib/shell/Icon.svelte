<script lang="ts">
  // A command's icon, looked up in the one icon table. An unknown name draws nothing.
  import { icons } from './icons';

  interface Props {
    name: string | undefined;
    size?: number;
  }
  let { name, size = 16 }: Props = $props();

  const Glyph = $derived(name ? icons[name] : undefined);
</script>

{#if Glyph}
  <Glyph {size} strokeWidth={1.75} class="mf-icon" aria-hidden="true" />
{/if}

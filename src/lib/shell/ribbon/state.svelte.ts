// What the ribbon is showing right now. In memory only: the window opens on Home.
import type { Component } from 'svelte';

export const ribbon = $state({
  /** The selected tab. */
  tab: 'home',
  /** Auto-hide: the ribbon has dropped down over the document. */
  open: false,
  /** The last tab change came from the keyboard: the underline does not slide. */
  instant: false,
  /** Bumped whenever something a button's state depends on (the registry, the editor, the context) changed. */
  version: 0,
  /** The group whose flyout is open. */
  flyout: null as string | null,
});

export function selectTab(id: string, how: 'pointer' | 'keyboard' = 'pointer'): void {
  ribbon.instant = how === 'keyboard';
  ribbon.tab = id;
}

/** Ask every button to look at its command again. */
export const touch = (): number => ++ribbon.version;

// ---- Things a tab definition can name that are filled in elsewhere (Task 13 and later) --------------------

export interface GalleryEntry {
  id: string;
  label: string;
  command: string;
  arg?: unknown;
  /** A class for the entry's sample text (`h1`..`h6`, `p`). */
  sample?: string;
  /** Called with true while the pointer or focus rests on the entry, false when it leaves. */
  preview?: (on: boolean) => void;
}
/** A gallery's content: what it lists changes with the theme or the document, so it is asked for when shown. */
export type GalleryProvider = () => GalleryEntry[];

const galleries = new Map<string, GalleryProvider>();
const customs = new Map<string, Component<Record<string, never>>>();
let extensionVersion = $state(0);

export function registerGallery(source: string, provider: GalleryProvider): () => void {
  galleries.set(source, provider);
  extensionVersion++;
  return () => {
    if (galleries.get(source) === provider) {
      galleries.delete(source);
      extensionVersion++;
    }
  };
}

export function registerRibbonComponent(name: string, component: Component<Record<string, never>>): () => void {
  customs.set(name, component);
  extensionVersion++;
  return () => {
    if (customs.get(name) === component) {
      customs.delete(name);
      extensionVersion++;
    }
  };
}

export function galleryFor(source: string): GalleryProvider | undefined {
  void extensionVersion;
  return galleries.get(source);
}

export function componentFor(name: string): Component<Record<string, never>> | undefined {
  void extensionVersion;
  return customs.get(name);
}

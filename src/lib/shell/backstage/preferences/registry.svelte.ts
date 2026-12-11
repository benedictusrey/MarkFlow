// The sections of the Preferences page. Later tasks add theirs (Suggestions, AI providers) by registering here.
import type { Component } from 'svelte';

export interface PreferencesSection {
  id: string;
  title: string;
  /** Lower comes first; ties keep the order of registration. */
  order: number;
  component: Component<Record<string, never>>;
}

const sections: PreferencesSection[] = [];
let version = $state(0);

export function registerPreferencesSection(section: PreferencesSection): () => void {
  if (sections.some((s) => s.id === section.id)) throw new Error(`Preferences section already registered: ${section.id}`);
  sections.push(section);
  version++;
  return () => {
    const i = sections.indexOf(section);
    if (i !== -1) {
      sections.splice(i, 1);
      version++;
    }
  };
}

export function preferencesSections(): PreferencesSection[] {
  void version;
  return sections.map((s, i) => ({ s, i })).sort((a, b) => a.s.order - b.s.order || a.i - b.i).map((x) => x.s);
}

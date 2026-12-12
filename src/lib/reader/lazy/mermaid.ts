// Imported only when a document has a mermaid fence.
import mermaid from 'mermaid';
import { resolveColors } from './colors';

const COLORS = ['--bg-editor', '--bg-elevated', '--text-primary', '--accent', '--bg-panel', '--text-muted', '--border-subtle'] as const;

function themeVariables(): Record<string, string | boolean> {
  const cs = getComputedStyle(document.documentElement);
  // Resolved through a probe, once per render: in forced-colours mode the variables hold system colour keywords, not colours.
  const c = resolveColors(COLORS);
  return {
    darkMode: cs.colorScheme.includes('dark'),
    background: c['--bg-editor']!,
    mainBkg: c['--bg-elevated']!,
    primaryColor: c['--bg-elevated']!,
    primaryTextColor: c['--text-primary']!,
    primaryBorderColor: c['--accent']!,
    secondaryColor: c['--bg-panel']!,
    tertiaryColor: c['--bg-panel']!,
    lineColor: c['--text-muted']!,
    textColor: c['--text-primary']!,
    nodeBorder: c['--accent']!,
    clusterBkg: c['--bg-panel']!,
    clusterBorder: c['--border-subtle']!,
    edgeLabelBackground: c['--bg-editor']!,
    fontFamily: cs.getPropertyValue('--font-ui').trim(),
  };
}

export interface MermaidOpts {
  /** For an exported file: labels as SVG text, not HTML in a `foreignObject` (the export allow-list has none). */
  export?: boolean;
}

/** The diagram as an SVG string. Rejects when the source does not parse. */
export async function renderMermaid(id: string, src: string, opts: MermaidOpts = {}): Promise<string> {
  // Initialised on every render so a theme change shows in the next diagram.
  // Set either way: Mermaid's configuration is global, and an export must not leave the preview without HTML labels.
  const labels = { htmlLabels: !opts.export, flowchart: { htmlLabels: !opts.export } };
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', themeVariables: themeVariables(), ...labels });
  try {
    try {
      return (await mermaid.render(id, src)).svg;
    } catch (e) {
      // With forced colours the system's own palette is in use: if the diagram will not draw in it, draw it in Mermaid's
      // neutral theme rather than show an error for a source that is fine. A real parse error fails here again.
      if (!matchMedia('(forced-colors: active)').matches) throw e;
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', ...labels });
      return (await mermaid.render(`${id}-n`, src)).svg;
    }
  } catch (e) {
    // A failed render can leave its scratch element in the page.
    document.getElementById(`d${id}`)?.remove();
    document.getElementById(id)?.remove();
    document.getElementById(`d${id}-n`)?.remove();
    document.getElementById(`${id}-n`)?.remove();
    throw e;
  }
}

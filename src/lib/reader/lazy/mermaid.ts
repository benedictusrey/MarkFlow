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

/** The configuration Mermaid was last initialised with. */
let configured = '';

export interface MermaidOpts {
  /** For an exported file: labels as SVG text, not HTML in a `foreignObject` (the export allow-list has none). */
  export?: boolean;
}

/** The diagram as an SVG string. Rejects when the source does not parse. */
export async function renderMermaid(id: string, src: string, opts: MermaidOpts = {}): Promise<string> {
  // Initialised on every render so a theme change shows in the next diagram.
  // Set either way: Mermaid's configuration is global, and an export must not leave the preview without HTML labels.
  // Dagre lays the diagrams out, not ELK (Mermaid 12's default): ELK is 1.5 MB of script whose compiled code and heap
  // stay in the page once loaded, and a 1 MB document with diagrams would not fit its RAM budget (A2, R139). A diagram
  // that asks for ELK itself (`flowchart-elk`, or `layout: elk` in its config) still gets it.
  const labels = { layout: 'dagre', htmlLabels: !opts.export, flowchart: { htmlLabels: !opts.export }, state: { layout: 'dagre' } };
  const config = { startOnLoad: false, securityLevel: 'strict' as const, theme: 'base' as const, themeVariables: themeVariables(), ...labels };
  // Initialising rebuilds Mermaid's whole configuration and theme: only when something in it changed (a theme, export).
  const key = JSON.stringify(config);
  if (key !== configured) {
    mermaid.initialize(config);
    configured = key;
  }
  try {
    try {
      return (await mermaid.render(id, src)).svg;
    } catch (e) {
      // With forced colours the system's own palette is in use: if the diagram will not draw in it, draw it in Mermaid's
      // neutral theme rather than show an error for a source that is fine. A real parse error fails here again.
      if (!matchMedia('(forced-colors: active)').matches) throw e;
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', ...labels });
      configured = '';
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

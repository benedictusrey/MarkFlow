// Imported only when a document has a mermaid fence.
import mermaid from 'mermaid';

function themeVariables(): Record<string, string | boolean> {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    darkMode: cs.colorScheme.includes('dark'),
    background: v('--bg-editor'),
    mainBkg: v('--bg-elevated'),
    primaryColor: v('--bg-elevated'),
    primaryTextColor: v('--text-primary'),
    primaryBorderColor: v('--accent'),
    secondaryColor: v('--bg-panel'),
    tertiaryColor: v('--bg-panel'),
    lineColor: v('--text-muted'),
    textColor: v('--text-primary'),
    nodeBorder: v('--accent'),
    clusterBkg: v('--bg-panel'),
    clusterBorder: v('--border-subtle'),
    edgeLabelBackground: v('--bg-editor'),
    fontFamily: v('--font-ui'),
  };
}

/** The diagram as an SVG string. Rejects when the source does not parse. */
export async function renderMermaid(id: string, src: string): Promise<string> {
  // Initialised on every render so a theme change shows in the next diagram.
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', themeVariables: themeVariables() });
  try {
    return (await mermaid.render(id, src)).svg;
  } catch (e) {
    // A failed render can leave its scratch element in the page.
    document.getElementById(`d${id}`)?.remove();
    document.getElementById(id)?.remove();
    throw e;
  }
}

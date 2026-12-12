// A theme colour as a concrete rgb() string. Custom properties can hold anything, and in Windows forced-colours mode they hold
// system colour keywords (Canvas, CanvasText), which the diagram library cannot parse. A probe element lets the browser
// resolve whatever the variable holds to the colour it really paints.

/** The colours `--name`s resolve to now, as the browser reports them (`rgb(...)`): one probe, in the page only while reading. */
export function resolveColors(names: readonly string[]): Record<string, string> {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;forced-color-adjust:none';
  document.body.append(probe);
  const out: Record<string, string> = {};
  try {
    for (const name of names) {
      probe.style.color = `var(${name})`;
      out[name] = getComputedStyle(probe).color;
    }
  } finally {
    probe.remove();
  }
  return out;
}

/** One colour: see `resolveColors`. */
export const resolveColor = (name: string): string => resolveColors([name])[name]!;

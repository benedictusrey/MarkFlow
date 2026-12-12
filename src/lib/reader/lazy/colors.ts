// A theme colour as a concrete rgb() string. Custom properties can hold anything, and in Windows forced-colours mode they hold
// system colour keywords (Canvas, CanvasText), which the diagram library cannot parse. A probe element lets the browser
// resolve whatever the variable holds to the colour it really paints.

/** The colour `--name` resolves to now, as the browser reports it (`rgb(...)`). */
export function resolveColor(name: string): string {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;forced-color-adjust:none';
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

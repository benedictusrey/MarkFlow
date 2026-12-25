# File pages and writing view: design

**Asked for:** a substantial redesign of the File pages (New to Close), a better main window, typing and scrolling
that look smoother, no loss of speed or memory, no feature broken, and a design critique score of 9.5 out of 10.

**Mode:** Operate. The world stays "Night current" (DESIGN.md): navy ink, one accent, signals only where they mean something.

## What is wrong now

- Every File page is a loose list of text in the top left corner. Actions have no edges, no icons and no order of
  importance; 70 % of the window is empty; the page title (16 px) barely differs from the body (13 px).
- Body text starts 12 px in from its own title, so nothing lines up.
- Nothing on the pages that act on a document (Save, Export, Close, Properties) shows *which* document.
- Settings are bare browser radios and checkboxes; the selected section has a bar on one side of a rounded box.
- Main window: three accent marks compete (the solid File button, the ribbon tab line, the document tab line); seven
  outlined boxes in Styles are the loudest thing in the ribbon; an empty document is two blank panes with no hint.
- The caret jumps a letter at a time, and typing on the last line leaves the text on the very edge of the window.

## Decisions

1. **The sheet** is the one idea of the File pages: the real document as a small page, drawn from its own Markdown.
   Templates on New are sheets; Save, Export, Properties and Close show the open document's sheet beside the actions,
   with its name, folder and saved state. Drawn as plain text lines (first 40), never through the renderer: it costs no IPC.
2. **One row, one group.** Everything that can be done is a row with an icon, a verb, a line of help and its shortcut,
   inside one bordered group with hairlines. Facts and settings use the same group. No cards in cards.
3. **Titles line up with their content**, at 24 px (`--text-xl`). The page is at most 1040 px wide.
4. **Nav:** icons beside the names; the current page is a tint with an accent icon.
5. **Settings controls:** a switch for on/off, a segmented control for a choice; still real checkboxes and radios.
6. **Main window:** File is a quiet accent tint; the active document tab joins the page under it and has no line of its
   own; Styles entries lose their outlines; an empty document says how to start, in both panes.
7. **Typing:** the caret glides 80 ms (transform only, picks up from where it is on screen, off under reduced motion);
   three lines of room stay under the caret.
8. **Scrolling:** whatever the measurement shows; no change is kept that does not measure better.

## Limits

No new dependency. Every command, accessible name, setting and shortcut stays. Typing p95 within 8 ms; idle memory
within 120 MB; the File pages stay a lazy chunk. No tokens outside `tokens.css`. All eight themes and forced colours work.

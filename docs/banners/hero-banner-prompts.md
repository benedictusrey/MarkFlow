# MarkFlow hero banners: prompts

Three banners for the GitHub README. Each one is **branded and product-led**: the MarkFlow icon and name are
on every banner, and the real app window is what the banner shows.

**The idea behind all three: the mark unwinds.** The icon's M is one continuous stroke that ends in Markdown's
down-arrow. In the banners that stroke leaves the icon and keeps going: it runs out of the logo, through the app,
and lands on the page. The logo is not a sticker in a corner; it is the thing that moves.

| File | Idea | The mark does | Sits in the README |
|---|---|---|---|
| `banner-1-write.png` | MarkFlow, introduced | Unwinds out of the icon and lands on the document like a pen | At the very top |
| `banner-2-switch.png` | Write it, then read it | Its M path is the line that splits Markdown from Preview | Above "Write and read" |
| `banner-3-yours.png` | Familiar tools, your look | Threads through four themed windows like a bookmark ribbon | Above "Make it yours" |

Material: the icon [`icon/MarkFlow_icon_app.png`](../../icon/MarkFlow_icon_app.png), the real screenshots in
[`docs/screenshot/`](../screenshot/), and the identity in [`DESIGN.md`](../../DESIGN.md) ("Night current").

---

## 1. The brand, exactly

### The icon

`icon/MarkFlow_icon_app.png`, 1024 × 1024, transparent corners. A rounded navy tile (`#121827`) holding the M,
drawn as one thick rounded stroke: blue `#6D8BFF` up the left leg, blending to teal `#4FC8B8` through the V and
the right peak, then a short blend to coral `#F08A7E` down the right leg, ending in a coral triangle arrowhead.

- **Always paste the PNG.** Never ask an image model to draw the icon or the M: it will invent a different
  logo. Every prompt below leaves an empty place for it.
- Never recolour, outline, add glow to, rotate, crop or squash it. Never use the older glassy drafts in `icon/drafts/`
  (`MarkFlow_icon.png`, `MarkFlow.png`): the app icon is `MarkFlow_icon_app.png`.
- The tile is nearly the colour of the banner background, so lift it: a 1 px border at white 7 % opacity and a
  soft shadow below it (0 16px 40px, black 45 %). It should read as a real app icon sitting on the surface.

### The wordmark

"MarkFlow", one word, capital M and F. Segoe UI Variable Display Semibold (fallback: Inter Semibold), colour
`#E6EAF2`, letter-spacing −1 %. Never a gradient on the letters, never two colours, never all caps.

### The lockup

Icon left, wordmark right. The wordmark's cap height is 42 % of the icon's height, and its letters are centred on
the icon's vertical centre. Gap between them: 30 % of the icon's height. Clear space around the whole lockup: 50 %
of the icon's height, with nothing else in it. Smallest use on a 2400 px banner: icon 72 px.

### The stroke (the mark, unwound)

It is the M's own stroke, continued, so it must match the icon:

- Even thickness, round ends, matte like painted ribbon. **No glow, no neon, no sparkle, no 3D tube.**
- Colour order is always the icon's: blue, then a long blend to teal, then a **short** blend to coral, ending in the
  coral arrowhead (a filled triangle with slightly rounded corners, pointing down).
- Where it leaves the icon, it starts at exactly the icon's stroke width and colour, so the logo and the line read
  as one object.
- One stroke per banner. It is the only multi-colour element; everything else is navy and white.

---

## 2. Shared rules

**Canvas.** 2400 × 960 px (5:2), full-bleed background, square corners, no outer border, so it sits cleanly in
both GitHub themes. Keep the lockup, the headline and the key part of the window inside the centre 2160 × 800 px.

**Background.** Deep navy `#0E1320` rising to `#121826` towards the window, with a soft radial lift (about 6 %
lighter) behind the main window. A fine noise of 1 to 2 % stops the gradient banding. Never black, stars, grids or
purple.

**The window.** The real screenshot, never redrawn. 12 px corners, 1 px border `#263048`, deep soft shadow (0 40px
80px, black 45 %). Flat to the camera or a gentle tilt of at most 6 degrees; it must stay readable at README width.
The screenshot already has MarkFlow's own title bar with the small icon in it: no laptop, browser or extra frame.

**Type.** Headline: Segoe UI Variable Display Semibold, 84 to 100 px, `#E6EAF2`, line height 1.05. Supporting line:
Segoe UI Variable Text Regular, 32 to 36 px, `#9AA4B8`, two lines at most. Sentence case, no exclamation marks,
no small capitals.

**Honest words.** Everything true of MarkFlow 1.0.0. No numbers, stars, user counts, prices, "free" or "new"
badges, and no button: banners on GitHub are pictures, so the invitation to try it lives in the README text.

**Never** (also the negative prompt): purple-to-blue gradients, violet, neon, holograms, glass cards, floating 3D
shapes, particles, lens flares, bokeh, circuit boards, robots or "AI brain" imagery, laptops, desks, hands,
people, props, a redrawn or invented logo, invented interface text, garbled letters, emoji, watermarks.

**How to build each banner.** Image models garble interface text and logos, so:

1. Generate only the **background and stroke** with the banner's "Scene prompt".
2. In Figma, Photoshop or Photopea, place the real screenshot (window rules above), then the icon PNG and the
   wordmark (lockup rules above), then the headline. Where the stroke must meet the icon or pass behind a window,
   draw or mask it as a vector path matched to the icon's colours: that join is what sells the idea.
3. Or give an image-to-image model the screenshot and the icon as references with the "Full prompt", then replace
   the icon and every interface word with the real ones.

---

## Banner 1: Write (`banner-1-write.png`)

**Job:** the first thing a visitor sees. In one glance: this is MarkFlow, a Markdown editor, and it is beautiful.

**The moment:** the M in the icon does not stop at its arrow. The stroke unwinds out of the icon, sweeps across
the banner in one long calm curve, and its coral arrowhead lands on the document's title in the editor, like a
pen touching the page.

**Lockup is the headline:** the brand name is the biggest thing on the banner.

- Icon: 200 px. Wordmark: cap height 84 px (about 116 px type).
- Under the lockup, the line: **Markdown, written beautifully.** (Semibold 52 px, `#E6EAF2`)
- Under that: **A calm Markdown editor for Windows, with a ribbon you already know.** (Regular 32 px, `#9AA4B8`)

**Screenshot:** `docs/screenshot/01-editor-dusk.png`

**Layout (2400 × 960):**
- Left column from x 140: lockup at y about 260, the two lines below it, left-aligned, the group vertically centred.
- Right: the editor window about 1280 px wide from x about 1000, top at y 150, its bottom running off the canvas so
  the title "Field notes from the coast" sits near the banner's centre line.
- The stroke: it leaves the icon's arrowhead downwards, turns right under the text block, rises in one long, low
  S-curve behind the gap between text and window, crosses in front of the window's left edge and ends with the
  coral arrowhead just above the "#" of the document title. Thickness: equal to the icon's stroke at 200 px (about
  17 px), widening very gradually to 26 px as it nears the window (the mark coming closer).

**Full prompt:**

> A wide 5:2 brand hero banner for MarkFlow, a Markdown editor for Windows. Seamless deep navy background (#0E1320
> to #121826) with a soft pool of light behind the right half; calm, nocturnal, premium. On the left, an empty
> area reserved for a logo and a headline. On the right, a large sharp app window, almost flat to the camera,
> showing the provided screenshot exactly: a dark navy editor with a Word-style ribbon and a document titled "Field
> notes from the coast"; 12 px rounded corners, a thin #263048 border, a deep soft shadow, its lower edge running
> off the frame. One single smooth matte ribbon-like stroke with round ends starts at the left, low, beneath the
> empty logo area, flows in a long gentle S-curve across the middle of the banner and ends in a small coral
> downward-pointing triangle arrowhead touching the document title in the window. The stroke's colour goes from
> soft blue #6D8BFF, through a long blend to teal #4FC8B8, then a short blend to coral #F08A7E. Crisp, quiet,
> true colours, very subtle film grain. No glow, no other objects, no logo, no text except what is in the
> screenshot.

**Scene prompt:** the same, with no window, no logo and no text: only the navy background, the light on the right
and the single blue, teal and coral stroke with its downward arrowhead.

---

## Banner 2: Switch (`banner-2-switch.png`)

**Job:** show what makes MarkFlow itself: you write plain Markdown, and one switch shows the finished page.

**The moment:** the window is split in two, and the line that splits it is the **M itself**, drawn huge. Left of the
M: the Markdown source. Right of it: the same document as a finished page. The logo is literally the border
between writing and reading.

**Headline:** Write it. Switch. Read it.
**Supporting line:** Press Ctrl+E and the same file becomes a finished page, with tables, diagrams and maths.

**Screenshots:** `01-editor-dusk.png` (Markdown) and `02-preview-dusk.png` (Preview); same document, same size, so
they line up.

**Layout (2400 × 960):**
- Top band (y 70 to 250): the lockup on the left at icon 104 px; the headline and supporting line on the right,
  right-aligned to x 2260. One row, nothing in the middle.
- The window, about 1900 px wide, centred, from y 300 down past the bottom edge.
- Through the window runs one giant M, the icon's stroke at about 40 px thick: up the left leg in blue, down into
  the V and up the right peak in teal, then down the right leg in coral to an arrowhead just below the window. Its
  legs are about 900 px apart. Everything **left of the M's left leg** shows the Markdown screenshot; everything
  **right of its right leg** shows the Preview screenshot; inside the M (between the legs) the two meet along the V,
  Markdown above-left of the V, Preview above-right, so the tide table appears as pipes on one side and as a
  finished table on the other.
- The window's own Markdown | Preview switch (top right of the screenshot) stays where it is, showing Preview
  selected. No added arrows or labels.

**Full prompt:**

> A wide 5:2 brand banner for the Markdown editor MarkFlow on a seamless deep navy background (#0E1320 to #121826).
> An empty band across the top for a logo on the left and a headline on the right. Below it, one wide app window,
> flat to the camera, 12 px rounded corners, thin #263048 border, deep soft shadow, its lower part running off the
> frame. Drawn across the window is one giant letter M made of a single smooth matte stroke with round ends: the
> left leg soft blue #6D8BFF, the V and the right peak teal #4FC8B8, the right leg coral #F08A7E, ending in a coral
> triangle arrowhead pointing down below the window. The window's content changes along the M: on the left side
> the provided Markdown screenshot with plain text table pipes and a code fence, on the right side the provided
> Preview screenshot of the same document with a rendered table and a flowchart. Calm, precise, premium, crisp
> and readable, subtle film grain. No glow, no other objects, no logo, no text except what is in the screenshots.

**Scene prompt:** the navy background with a soft light behind the centre and the single giant blue-teal-coral M
stroke ending in its downward arrowhead; no window, no logo, no text.

---

## Banner 3: Make it yours (`banner-3-yours.png`)

**Job:** for people who like Word and people who like their tools to look right: the ribbon is familiar, the look
is theirs, the files stay plain Markdown.

**The moment:** four MarkFlow windows in four looks, fanned like pages, and the mark's stroke threads through
them like a bookmark ribbon: out from behind one window, across the front of the next, behind the third, and out
over the front window, where it ends in its arrowhead. One brand through every theme.

**Headline:** Familiar tools. Your colours. Plain files.
**Supporting line:** A Word-style ribbon, eight built-in themes and a Theme Studio for your own.

**Screenshots, back to front:** `05-theme-studio.png` (Dusk), `04-ribbon-insert-linen.png` (Linen),
`03-split-dawn.png` (Dawn), `01-editor-dusk.png` (Dusk, front). Each already shows the small MarkFlow icon in its
own title bar: keep it visible on every window.

**Layout (2400 × 960):**
- Left column from x 140: the lockup at icon 120 px, then the headline, then the supporting line, left-aligned,
  vertically centred.
- Right: four windows about 1050 px wide, each stepping up and right by 80 px and 56 px, tilted 0, 2, 4 and 6
  degrees from front to back. The windows behind carry a light dark veil (10, 18, 25 %), so the eye reads front to
  back. Linen and Dawn give the banner its only light, warm colours: let them show their ribbons.
- The stroke, 22 px: it rises from below the front window, passes **behind** the Dawn window, **in front of** the
  Linen window, **behind** the Theme Studio, then curves forward over the top right and comes down in front of
  everything, ending in the coral arrowhead beside the front window's top-right corner. It weaves; that is the
  whole effect, so keep the over and under crossings clean.

**Full prompt:**

> A wide 5:2 brand banner for the Markdown editor MarkFlow on a seamless deep navy background (#0E1320 to
> #121826). An empty area on the left for a logo and a headline. On the right, four copies of the same app window
> fan out like pages, each slightly higher, further right and a few degrees more tilted than the one in front. From
> back to front they show the provided screenshots: a dark Theme Studio, a warm cream and brown Linen theme with a
> Word-style Insert ribbon, a bright white and blue Dawn theme in split view, and in front a dark navy editor.
> Every window has 12 px rounded corners, a thin border and a deep soft shadow; the windows behind are slightly
> darkened. One smooth matte ribbon-like stroke with round ends weaves through the windows like a bookmark ribbon,
> passing behind one and in front of the next, its colour blending from soft blue #6D8BFF to teal #4FC8B8 and
> then quickly to coral #F08A7E, ending in a coral triangle arrowhead pointing down. Calm, precise, premium, true
> colours, subtle film grain. No glow, no other objects, no logo, no text except what is in the screenshots.

**Scene prompt:** the navy background with a soft light behind the right half and the single weaving stroke
rising from lower centre to upper right, ending in its downward arrowhead; no windows, no logo, no text.

---

## Before you publish

1. **The logo is the real one.** Compare the icon on the banner with `icon/MarkFlow_icon_app.png` side by side. If
   anything differs, paste the PNG again.
2. **Every word is real.** Compare each visible interface label with the screenshot. Fix or blur anything invented.
3. **It works small.** View it at 400 px wide (a phone). The wordmark and the headline must still read; if not,
   enlarge the lockup or crop the window tighter.
4. **Export** PNG at 2400 × 960, compress it (for example [Squoosh](https://squoosh.app), OxiPNG level 3), under
   about 700 KB each.
5. **Save** it in `docs/banners/` with its file name from the table, then remove the `<!--` and `-->` around its
   line in `README.md`.
6. **Social preview (recommended).** Make a 1280 × 640 version of banner 1: the lockup centred at icon 160 px, the
   line "Markdown, written beautifully." under it, the window cropped below, and the stroke running from the icon to
   the window. Upload it in the repository's Settings, General, Social preview: it is the picture people see
   whenever the link is shared.

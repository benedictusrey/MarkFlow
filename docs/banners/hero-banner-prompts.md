# MarkFlow hero banners: prompts

Three banners for the GitHub README. Each one shows **MarkFlow itself**: the real app window is the hero,
set in MarkFlow's own world ("Night current": deep navy ink, quiet surfaces, and the icon's single flowing
stroke in blue, teal and coral). No desks, hands, props or stock scenes: a visitor should see the app and
want to try it.

| File | Says | Shows | Sits in the README |
|---|---|---|---|
| `banner-1-write.png` | What MarkFlow is | The editor window, large, with the icon's stroke behind it | At the very top |
| `banner-2-switch.png` | Write, then read the same file | One window split on a diagonal: Markdown on one side, Preview on the other | Above "Write and read" |
| `banner-3-yours.png` | Familiar tools, your look | The same window cascading through four themes | Above "Make it yours" |

The real screenshots are in [`docs/screenshot/`](../screenshot/); the identity is in [`DESIGN.md`](../../DESIGN.md).

---

## Shared rules (all three banners)

**Canvas.** 2400 × 960 px (5:2), full-bleed background, no rounded outer corners and no border, so it sits
cleanly in both GitHub's light and dark themes. Keep the headline and the important parts of the window inside
the centre 2160 × 800 px: on a phone GitHub shrinks the banner to about 360 px wide.

**Background.** Deep navy `#0E1320`, rising to `#121826` towards the window, with a very soft radial lift (about
6 % lighter) behind the window, like a lamp in a dark room. Optional: a fine, barely visible noise texture (1 to
2 %) so the gradient does not band. Never pure black, never a starfield or a grid.

**The signature stroke.** It comes from the app icon: one continuous, rounded, matte line of even weight, flowing
from blue `#6D8BFF` through teal `#4FC8B8` to coral `#F08A7E`, and ending in a small downward arrowhead (Markdown's
down-arrow). In a banner it is **one** line, about 28 to 40 px thick, drawn like a ribbon of paint: no glow, no
neon, no sparkles, no second line. It is the only multi-colour element; everything else stays navy and white.

**The window.** The real screenshot, never redrawn. 12 px corner radius, a 1 px border `#263048`, and a soft,
deep shadow below it (about 0 40px 80px rgb(0 0 0 / .45)). Show the window **flat to the camera** or with at most a
gentle 3 to 6 degree perspective tilt; it should stay sharp and readable at README width. The screenshot already
includes MarkFlow's own title bar, so add no extra frame, laptop or browser chrome.

**Type.** Segoe UI Variable (fallback: Inter). Headline Semibold, 88 to 104 px, colour `#E6EAF2`, tight but natural
line spacing (1.05). Supporting line Regular, 34 to 38 px, colour `#9AA4B8`, at most two lines. Sentence case,
no letter-spacing tricks, no all-caps labels, no exclamation marks. Put the app icon (`icon/MarkFlow_icon_app.png`)
at 88 px beside the wordmark "MarkFlow" in Semibold 44 px only on banner 1.

**Honest copy.** Every word must be true of MarkFlow 1.0.0. No numbers, ratings, user counts, prices, badges
or "free" claims, and no download button: GitHub banners cannot be clicked, so the call to action lives in the
README text under them.

**Avoid** (also use as the negative prompt): purple-to-blue gradients, violet glow, neon, holograms, glassmorphism
cards, floating 3D blobs, particles, lens flares, bokeh, circuit boards, robots or "AI brain" imagery, laptops,
desks, hands, people, coffee cups, plants, fake logos, invented interface text, garbled letters, emoji, watermarks.

### How to make it look exact

Image models garble interface text, so the window must be the real screenshot:

1. **Generate the background only** with the "Background prompt" of each banner (no window, no text).
2. **Composite** in Figma, Photoshop or Photopea: place the screenshot with the window rules above, add the
   stroke (draw it as a vector path, or use the generated one if it is clean), then set the headline yourself.
3. **Or image-to-image:** give a model the screenshot as reference with the "Full prompt", then compare every
   visible word with the real screenshot and replace anything the model changed.

---

## Banner 1: Write (`banner-1-write.png`)

**Job:** the first thing a visitor sees. In one glance: this is a Markdown editor, it is beautiful, it is for
Windows.

**Headline:** Markdown, written beautifully.
**Supporting line:** A calm, fast Markdown editor for Windows, with a ribbon you already know and plain `.md` files.

**Screenshot:** `docs/screenshot/01-editor-dusk.png`

**Layout (2400 × 960):**
- Left column, x 140 to 900: icon and wordmark at the top (y about 250), headline below it, supporting line under
  the headline. Everything left-aligned, vertically centred as a group.
- Right: the editor window, about 1320 px wide, from x about 980, its top at y about 120, its lower edge running
  off the bottom of the canvas (cropped, as if it continues), so the heading "Field notes from the coast" and the
  first paragraphs sit in the middle of the banner.
- The stroke enters from the left edge low behind the text, sweeps up behind the window in one long S-curve, and
  ends with its coral arrowhead pointing down just past the window's right edge.

**Full prompt:**

> A wide 5:2 product hero banner for a desktop Markdown editor called MarkFlow. Seamless deep navy background
> (#0E1320 to #121826) with a soft, wide pool of light behind the right half, calm and nocturnal. On the right, a
> large, sharp app window, flat to the camera with a very slight perspective, showing the provided screenshot
> exactly: a dark navy editor with a Word-style ribbon at the top and a document titled "Field notes from the
> coast" in large, clean headings. The window has 12 px rounded corners, a thin #263048 border and a deep soft
> shadow; its lower edge runs off the bottom of the frame. Behind the window, one single smooth matte ribbon-like
> stroke of even thickness flows in a long S-curve from the lower left to the upper right, its colour blending
> from soft blue #6D8BFF through teal #4FC8B8 to coral #F08A7E and ending in a small downward-pointing
> arrowhead. The left 38 percent of the frame is open navy space for a headline. Precise, quiet, premium software
> aesthetic, crisp edges, true colours, subtle film grain. No glow, no extra objects, no text other than what is
> in the screenshot.

**Background prompt (for compositing):** the same scene with no window and no text: only the navy background,
the soft pool of light on the right, and the single blue-teal-coral stroke with its downward arrowhead.

---

## Banner 2: Switch (`banner-2-switch.png`)

**Job:** show the one thing that makes MarkFlow different: you write plain Markdown, and one switch shows it as a
finished page.

**Headline:** Write it. Switch. Read it.
**Supporting line:** Press Ctrl+E and the same file becomes a finished page, with tables, diagrams and maths.

**Screenshots:** `docs/screenshot/01-editor-dusk.png` (Markdown) and `docs/screenshot/02-preview-dusk.png`
(Preview). They are the same document at the same size, so they line up.

**Layout (2400 × 960):**
- Headline centred at the top (y about 110), supporting line under it.
- One window, about 1700 px wide, centred, from y about 300 down past the bottom edge. Inside it, the two
  screenshots are aligned exactly and cut on a **diagonal** running from the top-centre to the bottom-centre,
  tilted about 12 degrees: Markdown on the left (you see `| Day | High water |` pipes and the ```` ```mermaid ````
  source), Preview on the right (the rendered tide table and the flowchart).
- The cut is drawn as the signature stroke, about 20 px wide, blue at the top, teal in the middle, coral at the
  bottom, ending in the downward arrowhead just below the window. It reads as "the flow" from source to page.
- Enlarge the window's own **Markdown | Preview** switch (top right of the screenshot) by cropping it into a
  small callout, 1.6×, just above the window's top-right corner, with Preview selected. No arrows or labels.

**Full prompt:**

> A wide 5:2 product banner for the Markdown editor MarkFlow on a seamless deep navy background (#0E1320 to
> #121826). In the centre, one large app window, flat to the camera, with 12 px rounded corners, a thin #263048
> border and a deep soft shadow, its lower part running off the bottom of the frame. The window is split by a
> clean diagonal line: the left part shows the provided Markdown editor screenshot with plain text table pipes
> and a code fence, the right part shows the provided Preview screenshot of the same document, with a neatly
> rendered table and a flowchart. The diagonal split is drawn as a single smooth matte stroke that blends from
> blue #6D8BFF at the top through teal #4FC8B8 to coral #F08A7E at the bottom, ending in a small downward
> arrowhead below the window. Generous empty navy space above the window for a centred headline. Calm, precise,
> premium software aesthetic, crisp and readable, subtle film grain. No glow, no other objects, no text other than
> what is in the screenshots.

**Background prompt (for compositing):** the navy background with a soft light behind the centre and the single
vertical-diagonal stroke with its downward arrowhead; no window and no text.

---

## Banner 3: Make it yours (`banner-3-yours.png`)

**Job:** reassure people who like Word and people who like their tools to look right: the ribbon is familiar,
the look is theirs, and the files stay plain Markdown.

**Headline:** Familiar tools. Your colours. Plain files.
**Supporting line:** A Word-style ribbon, eight built-in themes and a Theme Studio for your own.

**Screenshots, back to front:** `05-theme-studio.png` (Dusk), `04-ribbon-insert-linen.png` (Linen),
`03-split-dawn.png` (Dawn), `01-editor-dusk.png` (Dusk, in front).

**Layout (2400 × 960):**
- Left column, x 140 to 860: headline and supporting line, left-aligned, vertically centred.
- Right: four copies of the window in a **cascade**, like a hand of cards fanned slightly, each about 1100 px
  wide, stepping up and to the right by about 70 px and 50 px, each tilted 0, 2, 4 and 6 degrees. The front window
  (Dusk editor) is lowest and sharpest; the ones behind get a very light dark veil (10 to 25 %) so the eye reads
  front to back. The warm Linen and bright Dawn windows give the banner its only light colours.
- The stroke runs underneath the whole cascade, from the lower left of the front window to the top right of the
  back window, ending in the downward arrowhead at the top right, as if it ties the themes together.

**Full prompt:**

> A wide 5:2 product banner for the Markdown editor MarkFlow on a seamless deep navy background (#0E1320 to
> #121826). On the right, four copies of the same app window fan out in a gentle cascade, each slightly higher,
> further right and a few degrees more tilted than the one in front, like cards in a hand. From back to front
> they show the provided screenshots: a dark Theme Studio with colour controls, a warm cream and brown Linen theme
> with a Word-style Insert ribbon, a bright white and blue Dawn theme in split view, and in front a dark navy
> editor. Every window has 12 px rounded corners, a thin border and a deep soft shadow; the windows behind are
> very slightly darkened. Beneath the cascade, one smooth matte stroke blends from blue #6D8BFF through teal
> #4FC8B8 to coral #F08A7E and ends in a small downward arrowhead at the upper right. The left 36 percent of the
> frame is open navy space for a headline. Calm, precise, premium software aesthetic, crisp, true colours,
> subtle film grain. No glow, no other objects, no text other than what is in the screenshots.

**Background prompt (for compositing):** the navy background with a soft light behind the right half and the
single stroke rising from lower centre to upper right with its downward arrowhead; no windows and no text.

---

## Before you publish

1. **Check every word.** Compare each visible label with the real screenshot. Fix or blur anything invented.
2. **Check it small.** View the banner at 400 px wide. The headline must still read and the window must still look
   like a document editor. If not, enlarge the headline or crop the window tighter.
3. **Export** PNG at 2400 × 960, compress it (for example [Squoosh](https://squoosh.app), OxiPNG level 3), and
   keep each file under about 700 KB.
4. **Save** it in `docs/banners/` with its file name from the table, then remove the `<!--` and `-->` around its
   line in `README.md`.
5. **Social preview (optional, recommended).** Export banner 1 again at 1280 × 640 (2:1), with the headline and
   the window moved closer together, and upload it in the GitHub repository's Settings, General, Social preview.
   That is the image people see when the repository link is shared.

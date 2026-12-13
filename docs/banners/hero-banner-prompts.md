# MarkFlow hero banners: prompts

Three banners for the top of `README.md` and the app's pages. Each one carries one idea and is built from
MarkFlow's real look: the real screenshots in [`docs/screenshot/`](../screenshot/) and the identity in
[`DESIGN.md`](../../DESIGN.md) ("Night current").

Save the finished files here, in `docs/banners/`, with these names. The README already points at them:

| File | Idea | Shown in |
|---|---|---|
| `banner-1-write.png` | Writing, calm and at night | top of the README |
| `banner-2-switch.png` | One switch between writing and reading | above "Write and read" |
| `banner-3-yours.png` | Word's ribbon and your own theme, on plain Markdown files | above "Make it yours" |

## Before you generate

**Size.** 2400 × 960 px (5:2). It shows at full README width and stays sharp on high-DPI screens. Keep the
headline and every key detail inside the middle 2000 × 760 px, because GitHub crops nothing but phones scale it
down hard.

**Keep the real UI real.** Image models garble interface text: menus and code come out as fake letters. Pick one
of two methods:

- **Composite (recommended):** generate only the scene (the "plate" prompt), then place the real screenshot
  onto the screen or window in an editor such as Figma, Photoshop or Photopea, add a soft screen reflection,
  and set the headline yourself in **Segoe UI Variable Semibold**. The result is exact, and it is honest about
  what the app looks like.
- **Image-to-image:** give the model the named screenshot as a reference image with the full prompt. Check every
  visible word afterwards, and fix or blur anything the model invented.

**MarkFlow's identity, for every banner:**

- **Palette:** deep navy ink `#0E1320` and `#121826`, soft white text `#E6EAF2`, muted slate `#9AA4B8`.
  Accents are the icon's stroke colours, used sparingly and one at a time: blue `#6D8BFF`, teal `#4FC8B8`,
  coral `#F08A7E`. The light theme (Dawn) is white `#FFFFFF` on cool grey `#F3F5F9` with ink `#1A2133`.
- **The mark:** the icon is one continuous rounded stroke drawn as an "M" that flows from blue through teal to
  coral and ends in a downward arrow (Markdown's down-arrow). Where a banner echoes it, keep it a single smooth
  line, never a glowing neon tube.
- **Tone:** calm, precise, a little nocturnal. Natural light, real materials, quiet surfaces. It is a tool for
  writers, so the page is the hero and the chrome stays quiet.
- **Type for headlines:** Segoe UI Variable (Semibold for the headline, Regular for the line under it), sentence
  case, no letter-spacing tricks.

**Avoid in every banner** (also as a negative prompt): purple-to-blue gradients, neon glow, holograms, floating
glass cards, particles, lens flares, circuit boards, robots or "AI brain" imagery, stock-photo hands typing,
fake logos, invented UI text, emoji, cluttered desks, extra people.

---

## Banner 1: Write (`banner-1-write.png`)

**Idea:** a quiet place to write. The README's first image says what MarkFlow is before a word is read.

**Headline:** Write in Markdown. Read it beautifully.
**Line under it:** A fast, quiet Markdown editor for Windows.

**Screenshot:** `docs/screenshot/01-editor-dusk.png`

**Full prompt (image-to-image, with the screenshot as reference):**

> Wide 5:2 editorial photograph of a writer's desk at blue hour. A slim laptop sits on a dark oak desk, angled
> three-quarters toward the viewer, its screen showing the provided MarkFlow screenshot exactly: a deep navy
> editor with live-styled Markdown headings in soft white and a few small accents of blue, teal and coral.
> Behind the desk, a tall window shows a calm harbour at dusk, the sky fading from deep navy to a thin band of
> warm coral at the horizon, out of focus. The only light inside is the screen's cool glow and a small brass desk
> lamp turned low, warm on the wood. A closed notebook and a ceramic cup sit to one side. The left 40 percent of
> the frame is calm, dark, empty wall and sky for a headline. Shot on a 35 mm lens at f/2, shallow depth of field
> on the screen, natural colour, soft contrast, fine film grain, quiet and unhurried. Palette: navy #0E1320,
> #121826, soft white #E6EAF2, accents of #6D8BFF, #4FC8B8 and #F08A7E only where the screen and horizon put
> them. No text in the image.

**Plate prompt (for compositing):** the same prompt, with the laptop screen showing a plain, evenly lit dark
navy surface (#121826) at the same angle, so the real screenshot can be placed on it.

**Layout:** headline and the line under it on the left, vertically centred, in `#E6EAF2` and `#9AA4B8`. The
laptop on the right third. Optional: the MarkFlow app icon, 96 px, above the headline.

---

## Banner 2: Switch (`banner-2-switch.png`)

**Idea:** one switch turns plain Markdown into a finished page, and back.

**Headline:** One switch between writing and reading.
**Line under it:** Markdown on the left, the finished page on the right, the same file.

**Screenshots:** `docs/screenshot/01-editor-dusk.png` (left) and `docs/screenshot/02-preview-dusk.png` (right).
For a light and dark contrast, use `03-split-dawn.png` on the right instead.

**Full prompt:**

> Wide 5:2 product image on a seamless deep navy (#0E1320) background with a very soft vignette. Two identical
> app windows float side by side at the same height, flat to the camera, with 8 px rounded corners, thin
> #263048 borders and a soft, realistic drop shadow beneath each. The left window shows the provided Markdown
> editor screenshot; the right window shows the provided Preview screenshot of the same document, with a
> rendered table, a flowchart and a formula. Between them, one smooth continuous rounded line, the stroke of the
> MarkFlow icon, flows from the left window to the right in a gentle S-curve, its colour blending from blue
> #6D8BFF through teal #4FC8B8 to coral #F08A7E and ending in a small downward arrowhead. The line is matte, like
> painted ribbon, with no glow. Even studio lighting, crisp edges, calm, precise, generous space above for a
> headline. No other objects. No text except what is in the screenshots.

**Plate prompt (for compositing):** the same scene with both windows left as plain dark rectangles (#121826) for
the screenshots to be placed in.

**Layout:** headline centred above the two windows; the line under it in `#9AA4B8`. Keep the windows the same
size, so the comparison reads as one file seen two ways.

---

## Banner 3: Make it yours (`banner-3-yours.png`)

**Idea:** the familiarity of Word's ribbon and the freedom of your own theme, on files that stay plain Markdown.

**Headline:** Word's ribbon. Your theme. Plain Markdown.
**Line under it:** Eight built-in themes and a Theme Studio for your own.

**Screenshots:** `docs/screenshot/04-ribbon-insert-linen.png`, `docs/screenshot/03-split-dawn.png` and
`docs/screenshot/05-theme-studio.png`.

**Full prompt:**

> Wide 5:2 overhead photograph in soft morning daylight, a contrast to the night of the first banner. On a pale
> linen-covered table, three printed proofs of an app window lie slightly fanned and overlapping, like paint
> swatches or paper samples a designer is comparing: one in warm paper and sepia ink (the provided Linen
> screenshot with the Insert ribbon), one bright white and cool grey (the provided Dawn screenshot), one deep
> navy (the provided Theme Studio screenshot). Each proof is a matte print with a thin white margin and a soft
> natural shadow. Beside them, a few real colour chips in blue #6D8BFF, teal #4FC8B8 and coral #F08A7E, a
> pencil, and a sprig of dried grass. Diffused window light from the upper left, gentle shadows, true colours,
> fine paper texture, calm and tidy. The right 35 percent of the table is clear linen for a headline. No text
> except what is in the screenshots.

**Plate prompt (for compositing):** the same scene with the three proofs as blank matte prints in warm paper,
white and navy, for the screenshots to be laid onto with a slight paper texture overlay.

**Layout:** headline and the line under it on the right, in ink `#1A2133` and `#5B6578`, on the clear linen.

---

## After generating

1. Check every visible word and number against the real app. Fix or blur anything invented.
2. Export PNG at 2400 × 960 and compress it (for example with [Squoosh](https://squoosh.app), OxiPNG level 3).
   Keep each banner under about 600 KB so the README loads fast.
3. Save it in `docs/banners/` with its file name from the table, then remove the `<!--` and `-->` around its
   line in `README.md`.
4. Write alt text that says what the banner shows, not "banner". The README already has it.

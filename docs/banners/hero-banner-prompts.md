# MarkFlow Hero Banners — "Night Current" Studio Craft

A complete visual direction and prompt system for MarkFlow's GitHub README banners and social share card. Every composition pairs MarkFlow's real Windows UI ([`docs/screenshot/`](../screenshot/)) and true app icon ([`icon/MarkFlow_icon_app.png`](../../icon/MarkFlow_icon_app.png)) with a unified, flagship-grade studio stage rooted in [`DESIGN.md`](../../DESIGN.md) and [`src/styles/tokens.css`](../../src/styles/tokens.css).

## Creative Manifesto: "The Living Current"

Earlier drafts treated the icon's `M` stroke as a flat 2D line drawn directly across interface text and document tables. This edition elevates the entire system into **architectural dark-studio product craft**:

- **Obsidian-navy studio stage:** A quiet, nocturnal `#090D16` → `#0E1320` → `#121826` backdrop with subtle atmospheric depth and a calibrated studio catchlight behind each window — never flat black, never sci-fi purple, never generic SaaS glassmorphism.
- **Floating window monoliths:** Real `1800 × 1125` screenshots framed with `12 px` corners, a precision `1 px` `#263048` border, a crisp top-edge specular highlight, and a three-layer grounded shadow so each window reads like machined slate hardware.
- **The sculptural current:** The icon's continuous `M` stroke (`#6D8BFF` blue → `#4FC8B8` teal → `#F08A7E` coral) is rendered as a quiet, satin-anodized ribbon moving *around and behind* the windows and typography, casting delicate ambient rim light without ever obscuring a single word of UI or prose.
- **Zero visual clutter:** Because [`README.md`](../../README.md) already places shields.io badges directly above Banner 1, the banners carry no redundant badges, hype numbers, or fake buttons — only confident typography and authentic product craft.

| Deliverable | Dimensions | Aspect | README Placement | Visual Concept | Source Screenshots |
|---|---|---|---|---|---|
| [`banner-1-write.jpg`](banner-1-write.jpg) | `2400 × 960` | `5:2` | Top hero (below badges) | **The Horizon Current:** Left editorial lockup, right floating Dusk editor, sweeping satin current cradling the window | [`01-editor-dusk.png`](../screenshot/01-editor-dusk.png) |
| [`banner-2-switch.jpg`](banner-2-switch.jpg) | `2400 × 960` | `5:2` | Above *Write and read* | **The Luminous Seam:** Pixel-aligned Markdown and Preview split by a razor-thin chromatic prism seam (`Ctrl+E`) | [`01-editor-dusk.png`](../screenshot/01-editor-dusk.png), [`02-preview-dusk.png`](../screenshot/02-preview-dusk.png) |
| [`banner-3-yours.jpg`](banner-3-yours.jpg) | `2400 × 960` | `5:2` | Above *Make it yours* | **Four Worlds, One Calm Craft:** Precision-stepped cascade of Theme Studio, Dawn, Linen, and Dusk | [`05-theme-studio.png`](../screenshot/05-theme-studio.png), [`03-split-dawn.png`](../screenshot/03-split-dawn.png), [`04-ribbon-insert-linen.png`](../screenshot/04-ribbon-insert-linen.png), [`01-editor-dusk.png`](../screenshot/01-editor-dusk.png) |
| [`banner-4-highlights.png`](banner-4-highlights.png) | `2400 × 960` | `5:2` | Above *Features* or *Quiet help* | **Quiet Precision:** 5-tile studio bento showcasing command palette, Mermaid/KaTeX preview, Linen ribbon, offline safety, and quiet help | [`06-command-palette.png`](../screenshot/06-command-palette.png), [`02-preview-dusk.png`](../screenshot/02-preview-dusk.png), [`04-ribbon-insert-linen.png`](../screenshot/04-ribbon-insert-linen.png) |
| [`social-preview.png`](social-preview.png) | `1280 × 640` | `2:1` | GitHub *Social preview* | **The Centred Reveal:** Symmetrical OpenGraph share card with centred lockup, crisp headline, and rising Dusk window | [`01-editor-dusk.png`](../screenshot/01-editor-dusk.png) |

---

## 1. Brand, Light & Material System

### The App Icon (Strict Parity)

Source file: [`icon/MarkFlow_icon_app.png`](../../icon/MarkFlow_icon_app.png) (`1024 × 1024`, transparent corners).

- The icon is a deep navy rounded square (`#121827`) holding one continuous rounded `M` stroke: soft periwinkle blue (`#6D8BFF`) rising up the left leg, blending smoothly into seafoam teal (`#4FC8B8`) through the central V and right arch, then shifting cleanly into warm coral (`#F08A7E`) down the right leg into a slightly rounded downward coral triangle arrowhead.
- **Always composite the real PNG.** Image models invent deformed `M` geometry or extra loops. Leave the icon zone clean during generation, or replace the generated icon with the real PNG before shipping.
- **Never use** the older glassy drafts in `icon/drafts/`. Never recolour, rotate, crop, squash, or add neon outer glow to the tile.
- **Surface lift:** Because the `#121827` tile sits close to the `#0E1320` stage, frame it with a `1 px` inner rim at `rgba(255, 255, 255, 0.10)` and a soft drop shadow (`0 16px 36px rgba(4, 8, 16, 0.55)`).

### Wordmark & Lockup Proportions

- **Text:** `MarkFlow` — one word, capital `M` and `F`, never all caps, never two-tone, never gradient-filled.
- **Typeface:** `Segoe UI Variable Display` Semibold (fallback: `Inter` Semibold), colour `#E6EAF2`, tracking `-1.5%`.
- **Geometry:**
  - Wordmark cap height = `42%` of the icon height.
  - Vertical alignment = wordmark optically centred to the icon's vertical midpoint.
  - Horizontal gap = `28–30%` of the icon height.
  - Clear space = `50%` of the icon height on all four sides.
  - Minimum icon size on a `2400 px` canvas = `68 px` (ensuring crisp readability even when scaled to `400 px` on mobile).

### The Sculptural Current (Material Spec)

The unwound `M` ribbon is the sole chromatic gesture on every banner:

- **Finish:** Satin-anodized architectural ribbon with smooth cylindrical shading and quiet directional studio lighting — tactile and dimensional, never glowing neon, never glossy plastic, never sparkling particles.
- **Colour sequence:** Strictly follows the app icon (`#6D8BFF` blue → long transition to `#4FC8B8` teal → short transition to `#F08A7E` coral), terminating in a subtly rounded downward coral triangle arrowhead where shown.
- **Placement discipline:** One continuous current per banner. It moves behind typography and around window edges, casting a gentle, physically plausible blue-teal ambient bounce onto adjacent dark bezels without cutting across readable UI or prose.

### Colour & Surface Tokens

All hex values are grounded in [`src/styles/tokens.css`](../../src/styles/tokens.css), [`src/lib/theme/builtin/dawn.json`](../../src/lib/theme/builtin/dawn.json), and [`src/lib/theme/builtin/linen.json`](../../src/lib/theme/builtin/linen.json):

| Role | Token / Theme | Hex | Usage in Banners |
|---|---|---|---|
| Studio outer vignette | Studio | `#090D16` | Deep edge falloff and corner framing |
| Chrome & primary stage | Dusk (`--bg-chrome`) | `#0E1320` | Main banner backdrop and ribbon chrome |
| Editor & icon tile | Dusk (`--bg-editor`) | `#121826` | Mid-stage ambient lift and window canvas |
| Raised surface / keycap | Dusk (`--bg-elevated`) | `#1C2436` | Keycap fill (`Ctrl+E`) and theme swatch pills |
| Window bezel | Dusk (`--border-subtle`) | `#263048` | `1 px` outer frame around every window monolith |
| Headline ink | Dusk (`--text-primary`) | `#E6EAF2` | Wordmark, headlines, and keycap labels |
| Supporting ink | Dusk (`--text-muted`) | `#9AA4B8` | Subheadings and quiet metadata |
| Current start (left) | Dusk (`--accent`) | `#6D8BFF` | Left leg of current, primary studio rim light |
| Current mid | Dusk (`--signal-teal`) | `#4FC8B8` | Mid sweep of current and transition bounce |
| Current end (right) | Dusk (`--signal-coral`) | `#F08A7E` | Coral tail and downward arrowhead |
| Dawn surface / accent | Dawn | `#FFFFFF` / `#F3F5F9` / `#3A5BD9` | Crisp daylight contrast in Banner 3 |
| Linen surface / accent | Linen | `#FAF4E8` / `#EFE6D3` / `#8A4B1F` | Warm archival paper contrast in Banner 3 |

### Window Monolith Spec

Treat every screenshot (`1800 × 1125`, 16:10) as a precision physical artefact:

- **Real screenshots only:** Never ask an image model to invent Markdown documents, ribbons, or flowcharts from scratch when compositing.
- **Corner radius:** `12 px` at `2400 × 960` scale (sharp, modern Windows 11 proportion).
- **Two-tier bezel:** `1 px solid #263048` outer stroke, paired with a subtle top-edge inner catchlight (`inset 0 1px 0 rgba(255, 255, 255, 0.09)`) to separate dark windows cleanly from the `#0E1320` backdrop.
- **Three-layer shadow recipe:**
  1. Contact shadow: `0 4px 12px rgba(4, 8, 16, 0.50)`
  2. Mid diffusion: `0 24px 48px rgba(4, 8, 16, 0.55)`
  3. Deep studio lift: `0 48px 96px rgba(4, 8, 16, 0.65)`
- **Orientation:** Dead-flat (`0°`) or ultra-subtle `≤ 2°` presentation only where specified, keeping every pixel of editor text crisp at README scale.

### Typography & Honest Copy Rules

- **Headline:** `Segoe UI Variable Display` Semibold (fallback: `Inter` Semibold), `68–84 px` on `2400 × 960`, line height `1.06`, `#E6EAF2`, tracking `-1.5%`.
- **Supporting line:** `Segoe UI Variable Text` Regular (fallback: `Inter` Regular), `28–32 px`, line height `1.45`, `#9AA4B8`, two lines maximum.
- **Voice:** British English (`colours`, `maths`, `centred`), sentence case everywhere, no exclamation marks, no small capitals, no marketing hype, no fabricated user counts, star counts, or "FREE / NEW" pills.

### Universal Negative Prompt

Paste this block into the negative prompt field (or append as `Exclude:` in multimodal models) for every generation:

```text
purple-to-blue gradient, magenta, violet glow, cyberpunk neon, laser beams, hologram, frosted glassmorphism cards, floating 3D geometric spheres or cubes, lens flare, bokeh, dust particles, stars, grid lines, circuit boards, AI brain, robots, laptop mockup, hands, wooden desk, coffee cup, redrawn or invented logo, gibberish UI text, misspelled words, watermark, rounded outer banner border, white frame
```

---

## 2. Production Workflows & Model Tuning

Image generators excel at lighting, depth, and smooth sculptural ribbons, while vector/HTML compositing guarantees pixel-perfect UI screenshots and typography. Choose the workflow that fits your tools:

### Workflow A — Flagship Compositing (Recommended)

1. Run **Prompt A (Studio Backdrop & Current Plate)** for the banner you are building to generate a clean `5:2` (or `2:1`) studio lighting plate with the satin current and zero text or windows.
2. Open a `2400 × 960` canvas (`1280 × 640` for Social Preview) in Figma, Photoshop, Photopea, or HTML/CSS.
3. Place the generated backdrop, then composite the real screenshots from `docs/screenshot/` using the exact coordinates, `12 px` radius, two-tier bezel, and three-layer shadow specified below.
4. Place `icon/MarkFlow_icon_app.png`, the `MarkFlow` wordmark, and the headline/supporting copy in vector crispness.

### Workflow B — All-in-One Multimodal Generation

1. Attach `icon/MarkFlow_icon_app.png` and the relevant screenshot(s) from `docs/screenshot/` as image references.
2. Run **Prompt B (Full Multimodal Reference Prompt)** together with the Universal Negative Prompt.
3. Inspect the output closely at 100% zoom: paste the real `icon/MarkFlow_icon_app.png` over the icon slot and patch any softened UI labels with crops from the real screenshots before exporting.

### Recommended Model Settings

| Model Family | Recommended Setup | Notes |
|---|---|---|
| **GPT Image / Gemini (Nano Banana)** | Aspect `5:2` (or `21:9` cropped cleanly) / `2:1` for Social Preview; attach `MarkFlow_icon_app.png` + screenshot(s) for Prompt B | Excels at following exact hex colours, copy text, and reference UI fidelity |
| **Flux / Flux Kontext** | Resolution `2400 × 960` (or `1600 × 640` upscaled), guidance `3.0–3.5` | Ideal for Prompt A studio lighting plates and subtle satin ribbon shading |
| **Midjourney v6.1 / v7** | `--ar 5:2 --style raw --stylize 150 --no neon, purple, laptop, desk, text, watermark` | Best used with Prompt A for dark-studio atmosphere, then composited in Figma |
| **Ideogram / Recraft** | `5:2` widescreen, *Design / Minimalist* style | Strong edge discipline and clean colour-band control for Prompt A plates |

---

## 3. Banner 1: Flagship Hero (`banner-1-write.jpg`)

**Role:** The opening visual of `README.md` (placed directly beneath the shields.io badges). In one glance it must communicate quiet authority: *MarkFlow is a native, Word-familiar Markdown editor for Windows where plain text feels elevated.*

### Composition & Coordinates (`2400 × 960` Canvas, Safe Zone `2160 × 800`)

- **Left Editorial Column (`x = 140` to `860`, vertically centred around `y = 480`):**
  - **Lockup (`y = 285`):** `128 px` MarkFlow icon (`icon/MarkFlow_icon_app.png`, `1 px` `rgba(255,255,255,0.10)` rim) + `MarkFlow` wordmark (`~74 px` font size, `54 px` cap height, `36 px` gap).
  - **Headline (`y = 455`):** `Markdown, written beautifully.` (`76 px` Semibold, `#E6EAF2`, line height `1.06`, tight `-1.5%` tracking, wrapped cleanly across two lines: `Markdown,` / `written beautifully.`).
  - **Supporting line (`y = 635`):** `A calm, native Markdown editor for Windows — with a ribbon you already know.` (`28 px` Regular, `#9AA4B8`, line height `1.45`, max width `660 px`).
- **Right Floating Monolith (`x = 960` to `2440`, top `y = 105`, bleeding cleanly off the bottom and right edges):**
  - Real screenshot [`docs/screenshot/01-editor-dusk.png`](../screenshot/01-editor-dusk.png) scaled to `1480 × 925`, dead-flat `0°` presentation so `# Field notes from the coast`, the `Tides this week` table, and the Home ribbon read razor-sharp.
  - `12 px` top-left corner radius, `1 px solid #263048` border, top-edge specular catchlight, three-layer shadow.
- **The Horizon Current:**
  - Emerges smoothly from *behind* the lower-left edge of the icon zone (`x = 180, y = 415`), glides downward and sweeps gracefully across the low studio floor (`y = 780–840`) *behind* the supporting copy, passes underneath the floating window's lower-left bezel (casting a quiet `#6D8BFF → #4FC8B8` ambient reflection onto the dark frame), and curves subtly upward *behind* the upper-right horizon of the window with its coral (`#F08A7E`) tail visible in the upper-right backdrop. Zero overlap across text or editor prose.

### Prompt A — Studio Backdrop & Current Plate (Recommended for Compositing)

```text
Wide 5:2 architectural dark-studio product backdrop, 2400x960 composition, completely empty of text, logos, or UI windows. Deep obsidian-navy studio background smoothly transitioning from #090D16 at the outer edges to #0E1320 on the left and a subtle soft studio catchlight pool (#161D2D) behind the right half. Ultra-fine 1.5% film grain preventing any gradient banding. Sweeping calmly across the lower foreground and curving behind the right side is a single continuous sculptural satin-anodized ribbon band with smooth rounded thickness and matte-satin surface shading: starting in soft periwinkle blue (#6D8BFF) on the lower left, blending smoothly over a long arc into seafoam teal (#4FC8B8) through the lower middle, and warming briefly into coral (#F08A7E) as it rises gracefully toward the upper right behind the light pool, casting a whisper-quiet ambient edge bounce onto the dark studio plane. Leave the upper-left and mid-left area calm and uncluttered for typography, and leave the right 60% clear as a landing stage for a floating dark UI window. Crisp studio restraint, editorial minimalism, zero neon glow, zero particles.
```

### Prompt B — Full Multimodal / Reference Prompt

```text
Create a 5:2 flagship software hero banner (2400x960) for MarkFlow using the two attached reference images: the exact app icon (rounded dark navy tile with a blue-teal-coral M arrow) and the exact dark-mode editor screenshot ("Field notes.md" with Word-style Home ribbon and "# Field notes from the coast"). Set on a seamless deep obsidian-navy studio stage (#090D16 to #0E1320) with a quiet studio catchlight behind the right half and subtle 1.5% film grain. On the left column, vertically centred with generous breathing room: place the exact provided MarkFlow icon at top-left paired cleanly with the white wordmark "MarkFlow" in crisp Semibold sans-serif (#E6EAF2); directly below, render the headline "Markdown, written beautifully." in crisp 76px white Semibold type (#E6EAF2), followed by the muted slate supporting line "A calm, native Markdown editor for Windows — with a ribbon you already know." (#9AA4B8). On the right 58% of the canvas, display the exact provided MarkFlow editor window flat to the camera, bleeding subtly off the bottom-right edge, framed with 12px rounded top-left corner, a 1px #263048 bezel, a delicate top specular highlight, and a deep three-layer studio shadow so every ribbon icon and Markdown line stays razor-sharp. Sweeping calmly behind the bottom of the left column and cradling underneath the floating editor window into the upper-right backdrop is one continuous satin-anodized ribbon current in exact blue (#6D8BFF) to teal (#4FC8B8) to coral (#F08A7E), casting soft ambient rim light onto the dark bezel without crossing over any text or UI. Calm, tactile, flagship dark-studio aesthetic, no neon, no extra badges or buttons.
```

---

## 4. Banner 2: Write It. Switch. Read It. (`banner-2-switch.jpg`)

**Role:** Placed above `### Write and read` in `README.md`. Proves MarkFlow's signature superpower at a glance: *the exact same plain Markdown file transforms instantaneously into a finished, typeset page.*

### Composition & Coordinates (`2400 × 960` Canvas, Safe Zone `2160 × 800`)

- **Top Editorial Band (`y = 64` to `232`, clean horizontal header):**
  - **Left (`x = 140, y = 96`):** Compact MarkFlow lockup (`68 px` icon + `MarkFlow` wordmark, keeping visual ownership without competing with the headline).
  - **Right (`x = 2260` right-aligned, `y = 68`):** Headline **`Write it. Switch. Read it.`** (`66 px` Semibold, `#E6EAF2`, tracking `-1.5%`). Directly below (`y = 154`), supporting line **`Press Ctrl+E and the same file becomes a finished page, with tables, diagrams and maths.`** (`26 px` Regular, `#9AA4B8`, with `Ctrl+E` rendered inside a finely machined dark-slate keycap badge: `#1C2436` fill, `1 px solid #263048` border, `5 px` radius, `#E6EAF2` crisp label).
- **The Split Monolith (`x = 220` to `2180`, width `1960 px`, top `y = 268`, bleeding off bottom edge):**
  - Dead-flat `0°` single window silhouette (`12 px` top corners, `1 px solid #263048` bezel, three-layer shadow).
  - **Left half (`x = 220` to `1200`):** Exact left crop of [`docs/screenshot/01-editor-dusk.png`](../screenshot/01-editor-dusk.png), showing the live-styled `# Field notes from the coast`, raw pipe table (`| Day | High water |`), and Mermaid code fence.
  - **Right half (`x = 1200` to `2180`):** Exact right crop of [`docs/screenshot/02-preview-dusk.png`](../screenshot/02-preview-dusk.png), pixel-aligned at the exact same scroll position and document scale, showing the typeset table, rendered Mermaid flowchart (`Harbor → Breakwater → Tide low? → Sandbar / Cliff path → Lighthouse`), and the selected `Preview` pill in the top-right switch.
  - **The Luminous Seam (`x = 1200`):** A razor-clean `3 px` vertical chromatic prism line running from the window's top bezel down to the bottom edge, transitioning smoothly from `#6D8BFF` (top) → `#4FC8B8` (middle) → `#F08A7E` (bottom), accompanied by a whisper-quiet `24 px` optical light falloff on the dark canvas. Because the seam is strictly vertical and `3 px` thin, every word and diagram node on both sides stays legible.
- **Monumental Backdrop Current:** Behind the split window in the deep `#090D16` studio backdrop, a quiet, large-scale sculptural `M` satin ribbon sits partially revealed behind the top shoulders and side flanks of the monolith, echoing the transition from `#6D8BFF` on the left to `#4FC8B8` across the centre and `#F08A7E` on the right.

### Prompt A — Studio Backdrop & Current Plate (Recommended for Compositing)

```text
Wide 5:2 dark-studio product backdrop, 2400x960 composition, completely empty of text, logos, or UI windows. Seamless obsidian-navy studio background (#090D16 outer vignette lifting smoothly to #111726 across the lower-centre stage) with ultra-fine 1.5% film grain. Reserved empty header band across the top 250 pixels for typography. Rising from behind the centre-bottom zone is a monumental, understated sculptural M-shaped satin-anodized ribbon silhouette set deep in the background plane — soft periwinkle blue (#6D8BFF) on the left arch, blending calmly to seafoam teal (#4FC8B8) through the centre valley, and warming to coral (#F08A7E) on the right leg — designed to frame and cast subtle directional rim light behind a wide centred UI window placed in front of it. Clean, balanced, symmetrical architectural lighting, zero neon glow, zero sparkles, zero text.
```

### Prompt B — Full Multimodal / Reference Prompt

```text
Create a 5:2 flagship product feature banner (2400x960) for MarkFlow using the three attached reference images: the exact MarkFlow app icon, the dark-mode Markdown editor screenshot ("01-editor-dusk.png"), and the matching dark-mode Preview screenshot ("02-preview-dusk.png"). Deep obsidian-navy studio backdrop (#090D16 to #0E1320) with subtle 1.5% film grain. Across the top band: place the exact provided MarkFlow icon and white "MarkFlow" wordmark on the top left; on the top right, right-aligned in crisp Semibold white type (#E6EAF2), render the headline "Write it. Switch. Read it." above the muted slate line (#9AA4B8) "Press Ctrl+E and the same file becomes a finished page, with tables, diagrams and maths." with "Ctrl+E" styled as a subtle dark-slate keycap (#1C2436 with #263048 border). Centred below from y=268 to the bottom edge is one wide, dead-flat MarkFlow window monolith (12px rounded top corners, 1px #263048 border, deep studio shadow) cleanly split down its exact vertical centre by a razor-thin 3px chromatic prism line blending top-to-bottom from blue (#6D8BFF) to teal (#4FC8B8) to coral (#F08A7E) with a very subtle soft light falloff: the left half displays the exact provided Markdown editor screenshot (pipe table and mermaid code fence) and the right half displays the exact pixel-aligned Preview screenshot (rendered table and Mermaid flowchart), seamlessly transforming along the centre line. Behind the window in the deep navy backdrop sits a quiet sculptural blue-teal-coral satin M arc casting gentle rim light around the window's outer edges. Crisp, readable UI, zero garbled text, zero neon.
```

---

## 5. Banner 3: Make It Yours (`banner-3-yours.jpg`)

**Role:** Placed above `### Make it yours` in `README.md`. Showcases MarkFlow's Word-familiar ribbon, theme diversity (Dusk, Dawn, Linen), and contrast-verified Theme Studio without looking chaotic or tilted.

### Composition & Coordinates (`2400 × 960` Canvas, Safe Zone `2160 × 800`)

- **Left Editorial Column (`x = 128` to `820`, vertically centred around `y = 480`):**
  - **Lockup (`y = 205`):** `76 px` MarkFlow icon + `MarkFlow` wordmark (`~44 px` font size).
  - **Headline (`y = 325`):** `Familiar tools. Your colours. Plain files.` (`66 px` Semibold, `#E6EAF2`, line height `1.08`, clean three-line rhythm: `Familiar tools.` / `Your colours.` / `Plain files.`).
  - **Supporting line (`y = 570`):** `A Word-style ribbon, eight built-in themes and a Theme Studio that keeps every pair readable.` (`26 px` Regular, `#9AA4B8`, line height `1.45`, max width `620 px`).
  - **Theme Swatch Pills (`y = 695`):** Four miniature precision pills (`#1C2436` border `#263048`, `12 px` labels in `#E6EAF2`, tiny `10 px` dual-tone colour dots — zero decoration beyond factual theme names): `Dusk`, `Dawn`, `Linen`, `Theme Studio`.
- **Right Precision-Stepped Cascade (`x = 880` to `2440`, zero rotation — `0°` horizontal alignment):**
  - Instead of tilting windows at competing angles, arrange four `1120 × 700` monoliths in a **crisp stepped architectural cascade** moving forward and down-left, each with `12 px` corners, `1 px` border, top catchlight, and deep separating shadow so every title bar and ribbon remains upright and readable:
    1. **Back-most (`x = 1320, y = 60`, `20%` dark veil):** [`05-theme-studio.png`](../screenshot/05-theme-studio.png) — reveals the **Theme Studio** header, `#6d8bff` accent picker, and `135 of 135 pairs pass` contrast table.
    2. **Third layer (`x = 1170, y = 135`, `12%` dark veil):** [`03-split-dawn.png`](../screenshot/03-split-dawn.png) — crisp alabaster **Dawn** daylight theme providing bright structural contrast.
    3. **Second layer (`x = 1020, y = 210`, `6%` dark veil):** [`04-ribbon-insert-linen.png`](../screenshot/04-ribbon-insert-linen.png) — warm cream **Linen** theme clearly displaying the **Insert** ribbon (`Table`, `Math block`, `Flowchart`, `Sequence diagram`).
    4. **Hero foreground (`x = 870, y = 285`, `0%` veil, full sharpness):** [`01-editor-dusk.png`](../screenshot/01-editor-dusk.png) — flagship **Dusk** editor with its Home ribbon and `# Field notes from the coast` in razor focus.
- **The Unifying Current:** One sculptural satin ribbon (`#6D8BFF` → `#4FC8B8` → `#F08A7E`) rises gracefully from below the foreground Dusk window (`x = 920, y = 960`), weaves cleanly *between* the stepped gap behind the Dawn and Theme Studio edges, and arcs forward around the upper-right silhouette (`x = 2280, y = 140`) ending in its downward coral triangle arrowhead beside the upper-right edge — uniting all four themes under one calm mark without covering any ribbon buttons.

### Prompt A — Studio Backdrop & Current Plate (Recommended for Compositing)

```text
Wide 5:2 architectural dark-studio backdrop, 2400x960 composition, completely empty of text, logos, or UI windows. Deep obsidian-navy background (#090D16 outer edges blending to #0E1320 on the left and a warm-neutral studio glow pool behind the right two-thirds) with ultra-fine 1.5% film grain. Flowing smoothly from lower-centre-right up toward the upper-right corner is a single continuous sculptural satin-anodized ribbon band with crisp studio shading: periwinkle blue (#6D8BFF) near the bottom edge, blending smoothly through seafoam teal (#4FC8B8) along its diagonal rise, and finishing in warm coral (#F08A7E) with a clean downward-pointing slightly rounded coral triangle arrowhead hovering quietly in the upper-right breathing space. Left 38% kept calm and uncluttered for typography and theme pills; right 62% balanced for a stepped cascade of four horizontal UI windows. Quiet luxury, precision lighting, zero neon glow, zero clutter.
```

### Prompt B — Full Multimodal / Reference Prompt

```text
Create a 5:2 dark-studio showcase banner (2400x960) for MarkFlow using the five attached reference images: the exact MarkFlow app icon plus four real UI screenshots ("05-theme-studio.png", "03-split-dawn.png", "04-ribbon-insert-linen.png", and "01-editor-dusk.png"). Set on a seamless deep obsidian-navy backdrop (#090D16 to #0E1320) with subtle 1.5% film grain. On the left column, vertically centred: place the exact provided MarkFlow icon and white "MarkFlow" wordmark at the top, followed by the crisp three-line white Semibold headline (#E6EAF2) "Familiar tools. / Your colours. / Plain files.", the muted slate subtext (#9AA4B8) "A Word-style ribbon, eight built-in themes and a Theme Studio that keeps every pair readable.", and four tiny minimal dark-slate theme pills ("Dusk", "Dawn", "Linen", "Theme Studio") with tiny colour dots. On the right 62%, arrange the four exact provided MarkFlow screenshots in a perfectly level, non-tilted stepped architectural cascade stepping down and left from back to front with generous spacing so every ribbon stays readable: Theme Studio in the back-right, crisp white Dawn split-view next, warm parchment Linen with the Insert ribbon next, and the dark navy Dusk editor crisp in the foreground — each with 12px rounded corners, thin bezel, and deep separating studio shadows. One sculptural matte-satin ribbon current in blue (#6D8BFF) to teal (#4FC8B8) to coral (#F08A7E) sweeps quietly around the stack edges and ends in a downward coral triangle arrowhead in the upper-right sky without blocking any window controls. Precision studio craft, zero tilt, zero neon.
```

---

## 6. Banner 4: Feature Highlights (`banner-4-highlights.png`)

**Role:** Placed above `## Features` (as the panoramic feature-overview opener) or above `### Quiet help` in `README.md`. Distils MarkFlow's everyday power into one calm, scannable studio bento: keyboard mastery, rich diagrams and maths, offline-first file safety, familiar Word-style themes, and optional quiet assistance.

### Composition & Coordinates (`2400 × 960` Canvas, Safe Zone `2160 × 800`)

- **Top Editorial Band (`y = 56` to `184`):**
  - **Left (`x = 120`):** Compact MarkFlow lockup (`60 px` icon from [`icon/MarkFlow_icon_app.png`](../../icon/MarkFlow_icon_app.png) + `MarkFlow` wordmark in `#E6EAF2`).
  - **Right (`x = 2280`, right-aligned):** Crisp headline **`Everything you need. Nothing in the way.`** (`56 px` Semibold `#E6EAF2`, tracking `-1.5%`).
- **Architectural 3-Column Bento Grid (`y = 220` to `890`, `24 px` gutters, five `#121826` / `#161D2D` obsidian-slate tiles with `16 px` corners, `1 px solid #263048` border, subtle top specular catchlight `rgba(255, 255, 255, 0.08)`, and three-layer studio shadow — no glassmorphism, no neon, no card-inside-card clutter):**
  1. **Left Anchor Tile (Tall, `x = 120` to `960`, `840 × 670`):** **Keyboard-first command palette** — showcases a razor-sharp crop of [`docs/screenshot/06-command-palette.png`](../screenshot/06-command-palette.png) (Command Palette searching `heading` with `Ctrl+1`–`Ctrl+6` shortcuts). Caption: `Ribbon KeyTips (Alt), instant command search (Ctrl+Shift+P) and customisable shortcuts.`
  2. **Upper-Middle Tile (`x = 984` to `1680`, `696 × 323`):** **Mermaid diagrams & KaTeX maths** — showcases a tight, crisp crop of [`docs/screenshot/02-preview-dusk.png`](../screenshot/02-preview-dusk.png) highlighting the rendered Mermaid flowchart (`Harbor → Breakwater → Tide low? → Lighthouse`) and crisp table. Caption: `Loaded on demand; export cleanly to HTML, PDF or .docx.`
  3. **Lower-Middle Tile (`x = 984` to `1680`, `696 × 323`):** **Offline-first & safe saving** — clean architectural typography tile with three restrained single-colour signal lines using MarkFlow's exact functional tokens (`#6D8BFF` blue, `#4FC8B8` teal, `#F08A7E` coral):
     - `Plain .md files, byte-faithful` — atomic saves, crash recovery & local version history
     - `Offline by default, zero telemetry` — no account, no cloud lock-in
     - `Native Windows speed` — built with Tauri 2, Rust and Svelte 5
  4. **Upper-Right Tile (`x = 1704` to `2280`, `576 × 323`):** **Word-style ribbon & eight themes** — showcases a warm, bright crop of [`docs/screenshot/04-ribbon-insert-linen.png`](../screenshot/04-ribbon-insert-linen.png) (Linen parchment theme + Insert ribbon buttons for `Table`, `Math block`, `Flowchart`, `Sequence diagram`) giving warm tonal contrast. Caption: `Eight built-in themes plus Theme Studio with automatic contrast checks.`
  5. **Lower-Right Tile (`x = 1704` to `2280`, `576 × 323`):** **Quiet help, on your terms** — restrained typographic card: `Windows spell check, one-click Markdown fixes and optional local or cloud AI (Claude, OpenAI, Gemini, Ollama) — off until you turn it on.`
- **The Unifying Current:** One sculptural satin-anodized ribbon (`#6D8BFF` left → `#4FC8B8` centre → `#F08A7E` right) glides calmly *behind* the bento grid in the deep studio plane, glimpsed subtly through the `24 px` architectural gutters and casting delicate ambient rim light along the outer edges of the grid without ever touching text or UI.

### Prompt A — Studio Backdrop & Current Plate (Recommended for Compositing)

```text
Wide 5:2 architectural dark-studio backdrop, 2400x960 composition, completely empty of text, logos, cards, or UI windows. Seamless obsidian-navy studio background (#090D16 outer edges lifting gently to #0E1320 and #121826 across the central stage) with ultra-fine 1.5% film grain. Reserved clean header band across the top 200 pixels for typography. Sweeping calmly across the lower two-thirds deep in the background plane is a single understated sculptural satin-anodized ribbon band — transitioning smoothly from soft periwinkle blue (#6D8BFF) on the left through seafoam teal (#4FC8B8) in the middle to warm coral (#F08A7E) on the right — designed to sit behind a 3-column bento grid of floating UI tiles, glimpsed quietly through narrow vertical and horizontal gaps and casting soft ambient rim light along tile edges. Architectural precision, quiet luxury, zero neon glow, zero particles.
```

### Prompt B — Full Multimodal / Reference Prompt

```text
Create a 5:2 dark-studio feature highlights bento banner (2400x960) for MarkFlow using the four attached reference images: the exact MarkFlow app icon plus three real UI screenshots ("06-command-palette.png", "02-preview-dusk.png", and "04-ribbon-insert-linen.png"). Set on a seamless deep obsidian-navy backdrop (#090D16 to #0E1320) with subtle 1.5% film grain. Across the top band: place the exact provided MarkFlow icon and crisp white "MarkFlow" wordmark on the top left, and right-aligned on the top right render the Semibold white headline (#E6EAF2) "Everything you need. Nothing in the way.". Below, arrange a precision 3-column bento grid of five flat obsidian-slate tiles (#121826 to #161D2D, 16px corners, 1px #263048 border, subtle top edge highlight, 24px gutters, deep studio shadows): (1) tall left anchor tile displaying the exact provided Command Palette screenshot ("06-command-palette.png", searching "heading" with Ctrl+1 to Ctrl+6) with caption "Ribbon KeyTips (Alt), instant command search (Ctrl+Shift+P) and customisable shortcuts."; (2) upper-middle tile displaying a sharp crop of the provided Preview screenshot ("02-preview-dusk.png", rendered Mermaid flowchart and table) with caption "Loaded on demand; export cleanly to HTML, PDF or .docx."; (3) lower-middle typography tile listing three clean signal lines with tiny blue (#6D8BFF), teal (#4FC8B8), and coral (#F08A7E) accents: "Plain .md files, byte-faithful", "Offline by default, zero telemetry", and "Native Windows speed — Tauri 2, Rust and Svelte 5"; (4) upper-right tile displaying a warm bright crop of the Linen Insert ribbon screenshot ("04-ribbon-insert-linen.png") with caption "Eight built-in themes plus Theme Studio with automatic contrast checks."; (5) lower-right typography tile titled "Quiet help, on your terms" with muted slate text "Windows spell check, one-click Markdown fixes and optional local or cloud AI — off until you turn it on.". Behind the bento grid in the deep background plane glides one continuous satin-anodized blue-to-teal-to-coral (#6D8BFF to #4FC8B8 to #F08A7E) ribbon casting quiet rim light through the gutters. Crisp, legible UI, zero glassmorphism, zero neon.
```

---

## 7. GitHub Social Preview (`social-preview.png`)

**Role:** The `1280 × 640` (`2:1`) OpenGraph repository card shown whenever MarkFlow is shared on GitHub, Slack, Discord, X, or LinkedIn. Critical content stays inside the central `1080 × 480` safe zone so platform crops never clip the lockup or headline.

### Composition & Coordinates (`1280 × 640` Canvas, Safe Zone `1080 × 480`)

- **Top Centred Lockup (`y = 76`):** `80 px` MarkFlow icon (`icon/MarkFlow_icon_app.png`) + `MarkFlow` wordmark (`~46 px` font size, `24 px` gap), horizontally centred on `x = 640`.
- **Headline & Subline (`y = 188` to `282`, centred):**
  - Headline: **`Markdown, written beautifully.`** (`48 px` Semibold, `#E6EAF2`, tracking `-1.5%`).
  - Subline: **`Plain .md files  ·  Word-style ribbon  ·  Native Windows speed`** (`20 px` Regular, `#9AA4B8`).
- **Rising Dusk Monolith (`x = 150` to `1130`, width `980 px`, top `y = 314`, bleeding cleanly off the bottom edge):**
  - Real [`docs/screenshot/01-editor-dusk.png`](../screenshot/01-editor-dusk.png) showing the Home ribbon and `# Field notes from the coast`, framed with `12 px` top corners, `1 px solid #263048` border, top specular catchlight, and deep studio shadow.
- **The Framing Arc:** Behind the rising monolith, a wide, gentle sculptural satin arc (`#6D8BFF` left → `#4FC8B8` behind centre → `#F08A7E` right) rises symmetrically behind the window's shoulders, giving the dark card an unmistakable MarkFlow signature even at thumbnail feed size.

### Prompt A — Studio Backdrop & Current Plate (Recommended for Compositing)

```text
Wide 2:1 social preview dark-studio backdrop, 1280x640 composition, completely empty of text, logos, or UI windows. Deep obsidian-navy studio background (#090D16 corners lifting to a calm, balanced #141C2E radial studio glow behind the lower-centre half) with ultra-fine 1.5% film grain. Across the lower half behind the glow pool sweeps a wide, graceful, understated sculptural satin-anodized arc transitioning smoothly from soft blue (#6D8BFF) on the left through seafoam teal (#4FC8B8) in the centre to warm coral (#F08A7E) on the right, casting soft ambient rim illumination upward. Upper half kept dark, calm, and completely uncluttered for a centred app icon, wordmark, and headline. Symmetrical editorial composition, zero neon glow, zero particles.
```

### Prompt B — Full Multimodal / Reference Prompt

```text
Create a 2:1 GitHub repository social preview card (1280x640) for MarkFlow using the two attached reference images: the exact MarkFlow app icon and the dark-mode editor screenshot ("01-editor-dusk.png"). Set on a seamless deep obsidian-navy studio backdrop (#090D16 to #0E1320) with a soft studio light pool behind the lower centre and subtle 1.5% film grain. Centred cleanly in the upper half: place the exact provided MarkFlow icon beside the white Semibold wordmark "MarkFlow", centred above the crisp 48px headline "Markdown, written beautifully." (#E6EAF2) and the clean 20px muted slate line "Plain .md files · Word-style ribbon · Native Windows speed" (#9AA4B8). Rising symmetrically from the lower half (y=314 to the bottom edge) is the exact provided MarkFlow editor window (980px wide, 12px rounded top corners, 1px #263048 border, crisp top catchlight, deep studio shadow) displaying the Home ribbon and "# Field notes from the coast". Behind the window's shoulders sweeps a smooth satin-anodized blue-to-teal-to-coral (#6D8BFF to #4FC8B8 to #F08A7E) current arc casting soft ambient edge light. Crisp, minimal, balanced at thumbnail size, zero neon, zero clutter.
```

---

## 8. Quality Gate & Publish Checklist

Before enabling the banners in [`README.md`](../../README.md), verify every export against all six checks:

1. **Icon fidelity check:** Place each banner beside [`icon/MarkFlow_icon_app.png`](../../icon/MarkFlow_icon_app.png) at 100% zoom. Confirm the `M` geometry, stroke thickness, rounded coral arrowhead, and `#121827` squircle match pixel-for-pixel.
2. **Zero-hallucination UI audit:** Zoom into every visible ribbon tab, tab title (`Field notes.md`), table cell, and Mermaid node (`Harbor → Breakwater → Tide low? → Sandbar / Cliff path → Lighthouse`). Replace any softened or invented glyph with the real screenshot crop.
3. **Dual-theme GitHub edge check:** Preview each banner on both GitHub Light (`#FFFFFF`) and GitHub Dark (`#0D1117`). Square outer corners with `#090D16` vignette edges must sit cleanly against both without haloing or clipped shadows.
4. **Mobile `400 px` legibility check:** Scale each `2400 × 960` banner down to `400 px` wide (a phone viewport). The `MarkFlow` wordmark, headline, and primary document title must stay crisp and instantly scannable.
5. **Export & compression targets:**
   - Export `banner-1-write.jpg`, `banner-2-switch.jpg`, `banner-3-yours.jpg`, and `banner-4-highlights.png` as PNG at `2400 × 960`, and `social-preview.png` at `1280 × 640`.
   - Losslessly compress with [Squoosh](https://squoosh.app) (OxiPNG level 3) or `oxipng -o 3`, keeping each `2400 × 960` banner under `700 KB` and `social-preview.png` under `500 KB`.
6. **Wire into `README.md` & GitHub:**
   - Save the files in `docs/banners/` using the exact filenames in the overview table.
   - Replace the three commented placeholders in [`README.md`](../../README.md) (and optionally add `banner-4-highlights.png` above `## Features` or `### Quiet help`) with these matching tags:

```markdown
![MarkFlow — Markdown, written beautifully. Floating dark Dusk editor with Word-style ribbon cradled by the MarkFlow blue, teal, and coral current.](docs/banners/banner-1-write.jpg)

![Write it. Switch. Read it. MarkFlow Markdown source and rendered Preview aligned across a slim chromatic prism seam with Ctrl+E.](docs/banners/banner-2-switch.jpg)

![Familiar tools. Your colours. Plain files. Stepped cascade of MarkFlow in Theme Studio, Dawn, Linen, and Dusk themes.](docs/banners/banner-3-yours.jpg)

![Everything you need. Nothing in the way. MarkFlow studio bento highlighting the command palette, Mermaid diagrams, Linen Insert ribbon, offline safety, and quiet help.](docs/banners/banner-4-highlights.png)
```

   - Upload `docs/banners/social-preview.png` in the GitHub repository under **Settings → General → Social preview**.

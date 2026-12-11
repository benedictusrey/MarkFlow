---
title: Kitchen sink
author: MarkFlow
tags: [markdown, preview, fixture]
draft: false
---

# Heading level one

A first paragraph with **strong text**, *emphasis*, ***both at once***, ~~strikethrough~~, `inline code`, and a [link to the docs](https://example.com/docs). It is long enough to wrap onto a second line so that the measure, the leading and the rhythm of the page can be judged by eye, not only by number.

## Heading level two

Paragraphs follow headings with a calm gap. A second paragraph has a footnote reference[^1] and an autolink: https://example.com/auto.

### Heading level three

#### Heading level four

##### Heading level five

###### Heading level six

## Lists

- First item
- Second item with a nested list
  - Nested one
  - Nested two
    - Deeper
- Third item

1. Ordered one
2. Ordered two
   1. Nested ordered
   2. Another
3. Ordered three

- [x] A finished task
- [ ] An open task
  - [ ] A nested open task

## Blockquote

> A quotation that runs across more than one line so the rule on the side and the muted colour can be seen
> working together.
>
> > A quote inside a quote.

## Alerts

> [!NOTE]
> Useful information that readers should know, even when skimming.

> [!TIP]
> Helpful advice for doing things better or more easily.

> [!IMPORTANT]
> Key information users need to know to achieve their goal.

> [!WARNING]
> Urgent info that needs immediate user attention to avoid problems.

> [!CAUTION]
> Advises about risks or negative outcomes of certain actions.

## Table

| Left aligned | Centre aligned | Right aligned |
|:-------------|:--------------:|--------------:|
| apples       |       3        |         $1.20 |
| bananas      |       12       |         $0.45 |
| a longer cell that wraps nicely | 7 | $10.00 |

## Code

```rust
fn main() {
    let words = ["write", "read", "ship"];
    for (i, w) in words.iter().enumerate() {
        println!("{i}: {w}"); // a comment
    }
}
```

```typescript
interface Doc { id: string; text: string }
export const count = (docs: Doc[]): number => docs.filter((d) => d.text.length > 0).length;
```

```python
def greet(name: str) -> str:
    """Say hello."""
    return f"Hello, {name}!"
```

```
A fence with no language stays plain.
```

## Math

Inline math sits in a sentence: $E = mc^2$ and $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$.

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

## Diagram

```mermaid
flowchart LR
  A[Write] --> B{Preview?}
  B -- yes --> C[Read]
  B -- no --> D[Keep writing]
  C --> A
  D --> A
```

## Image

![A small gradient used as a test image](kitchen-sink.png)

## Rule and details

---

<details>
<summary>Click to expand</summary>

Hidden text that appears when the summary is opened, with `code` and **emphasis**.

</details>

## Footnotes

The footnote text appears at the end of the page.[^note]

[^1]: The first footnote, short.
[^note]: A second footnote with a little more to say, so it takes a moment to read.

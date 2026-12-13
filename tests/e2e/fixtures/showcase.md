# Field notes from the coast

The tide came in faster than the chart promised. By noon the sandbar was gone, and the gulls had moved to the breakwater, where the light was **softer** and the wind *kinder*. These notes are the first draft; the story comes later.

## Tides this week

| Day       | High water | Low water | Note            |
|-----------|-----------:|----------:|-----------------|
| Monday    |      06:12 |     12:30 | Calm, clear     |
| Tuesday   |      06:58 |     13:16 | Fog until ten   |
| Wednesday |      07:41 |     14:02 | Strong westerly |

## The walk, roughly

```mermaid
flowchart LR
  A[Harbor] --> B[Breakwater]
  B --> C{Tide low?}
  C -- yes --> D[Sandbar]
  C -- no --> E[Cliff path]
  D --> F[Lighthouse]
  E --> F
```

## A small sum

The walk was about $d = v \cdot t = 4.5 \times 2.5 = 11.25$ km, and the climb to the lighthouse felt like

$$
E = m g h \approx 70 \times 9.81 \times 48 \approx 33\,\text{kJ}
$$

## What I saw

- Fishing boats returning in a loose line, nets folded like gray wings
- A boy teaching his sister to skip stones, counting out loud
- The harbor clock, four minutes slow, and nobody minding

### To follow up

- [x] Ask the harbor master about the tide tables
- [ ] Find the old lighthouse photographs at the library
- [ ] Draft the opening paragraph

## Snippet for the photo log

```js
const photos = await library.search({ place: 'lighthouse', before: 1960 });
photos.sort((a, b) => a.year - b.year);
console.log(`${photos.length} photographs found`);
```

---

*Next:* turn the boy and the stones into the opening scene.

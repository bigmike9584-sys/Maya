---
name: papercraft
description: Design printable papercraft. Makes true-scale cut-and-fold templates (nets) with glue tabs as SVG, and writes clear build instructions. Use when someone asks for papercraft, a paper model, a foldable box or gift box, a net or template for a 3D shape, a printable to cut, fold and glue, a paper pyramid, prism or polyhedron, or help assembling or troubleshooting a paper model.
---

# Papercraft

Produce templates that work the first time you print them. That means true scale, one clear line convention, tabs on the right edges, and a build order someone can follow.

## Workflow

1. **Pin down the object.** Get the shape, finished size in mm (convert from inches: × 25.4), paper size (A4 or Letter), and what it's for: display, gift box, kids' craft, or a prototype. If the size isn't given, pick one that fits on a single sheet, then say what you picked.
2. **Pick the method:**
   - Box, prism or pyramid: run `scripts/nets.py` (below). It's exact, so don't hand-draw these.
   - Other simple solids (cube variations, tray, house, tetrahedron): build them out of the script's shapes where possible. A tetrahedron is `pyramid --sides 3` with `height = edge × 0.8165`. A cube is `box` with all sides equal.
   - Complex or organic models (animals, characters, vehicles): explain that these get unfolded from a low-poly 3D mesh with an unfolding tool, and help with that workflow. See [references/conventions.md](references/conventions.md#complex-models). Don't freehand an SVG of a complex model and call it a working template.
3. **Generate the net**, then check what the script prints. If it warns that the net doesn't fit, shrink the dimensions or move up to A3/Letter. Don't let it make an oversized page silently.
4. **Look at it.** Render the SVG to PNG (for example with Playwright/Chromium) and check that no tabs overlap faces, nothing runs off the page, and every seam has exactly one tab.
5. **Deliver** the SVG plus short build instructions (template below). Tell the user to print at **100% / Actual size** and measure the 50 mm scale bar.

## The net generator

```bash
python3 scripts/nets.py box     --w 60 --d 40 --h 30            -o box.svg
python3 scripts/nets.py prism   --sides 6 --edge 25 --length 80 -o hex.svg
python3 scripts/nets.py pyramid --sides 4 --edge 60 --height 50 -o pyr.svg
# options: --tab 8 (mm, 0 = no tabs)  --paper a4|letter|a3  --margin 10
```

- All units are mm, and the SVG is exact physical size (`width="210mm"` etc.).
- Lines: **solid = cut**, **dashed = fold**, **grey = glue tab**. A 50 mm scale bar and a caption are printed in the corner.
- Each seam gets exactly one tab. Tab shoulders are angled to fit inside the face they glue onto, and they shrink on short edges.
- The net rotates itself to the most compact orientation and switches to landscape if that fits better.
- Pyramids use a fan layout: the side faces share the apex, and the base hangs off one side.

For any other shape, add a `make_<shape>()` function that returns a `Net`. Give each face its 2D points plus 3D vertex labels. `classify()` then works out folds, cuts and tabs automatically: an edge whose two copies sit at the same 2D spot is a fold, and an edge whose two copies sit in different spots is a seam. Always render and look at a new shape before you hand it over.

## Build instructions template

Keep it short and ordered. Always include:

1. **Materials:** 160–220 gsm cardstock (110 lb index / 65–80 lb cover), a craft knife plus metal ruler or scissors, an empty ballpoint pen or bone folder for scoring, and PVA/tacky glue or a glue stick (not liquid school glue on thin paper, it'll warp).
2. **Print** at 100% / Actual size. Check the 50 mm bar with a ruler.
3. **Score every dashed line** against the ruler *before* cutting.
4. **Cut** the solid outline, tabs included.
5. **Pre-fold** every fold, then flatten it back out.
6. **Glue order:** say it per model. The general rule: close the long side seams first, then one end, and save the last face (the lid or base) for last. Close it by pressing from the outside, or tuck that last tab in using tweezers.
7. Give each tab 30–60 s under light pressure. Hold it with a paper clip if it springs open.

## Quality rules

- Never claim a template is to scale without generating it with the script or checking the math.
- Tabs never go on both sides of the same seam. Every seam needs exactly one.
- Keep the printed faces and the caption inside the printer margin (≥ 5 mm, 10 mm by default).
- For kids, use ≥ 40 mm edges, 10 mm tabs and scissors-friendly shapes, and leave out the craft knife.
- Troubleshooting: see [references/conventions.md](references/conventions.md#troubleshooting).

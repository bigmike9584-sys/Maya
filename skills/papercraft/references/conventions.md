# Papercraft conventions and reference

## Line conventions

| Line | Meaning |
|---|---|
| Solid | Cut |
| Dashed `– – –` | Valley fold: the fold goes away from you, so the printed side ends up outside |
| Dash-dot `– · – ·` | Mountain fold: the fold comes toward you. Common on complex models |
| Grey fill | Glue tab. Glue goes on the back of the face it touches |
| Matching numbers/letters | Edge labels on complex models: glue edge 12 to edge 12 |

The `nets.py` script only produces convex solids, so every fold is a valley fold with the printed side out.

## Paper

| Use | Weight |
|---|---|
| Small/complex models, lots of tiny parts | 120–160 gsm |
| General models, boxes | 160–220 gsm (65–80 lb cover) |
| Sturdy boxes, gift boxes | 250–300 gsm. Score carefully, and check the printer can feed it |

Matte paper takes glue better than glossy. Inkjet ink can smear when it's wet, so let prints dry 10 minutes before scoring.

## Sizing math

- Inches to mm: × 25.4.
- Regular n-gon with edge `e`: apothem `e / (2·tan(π/n))`, circumradius `e / (2·sin(π/n))`.
- Pyramid slant height (apothem to apex): `√(h² + apothem²)`.
- Regular tetrahedron with edge `e`: height `e·√(2/3) ≈ 0.8165·e`.
- Square pyramid with Giza proportions: height ≈ 0.636 × base edge.
- Paper thickness adds up. For a box with a lift-off lid, make the lid's `w` and `d` about 1.5–2 mm bigger than the base so it slides on.

## Tabs

- Depth: 6–10 mm is standard, 4–5 mm for tiny models, 10–12 mm for kids.
- Angle the shoulders inward (the script uses ≤ 45°, and tighter at sharp corners) so that once folded, the tab stays hidden inside the mating face.
- The very last seam closes blind. Put it on a big, flat face, and pick the lid or base so the user can press it from the outside.

## Complex models

Organic or detailed models (animals, characters, vehicles) can't be done well by hand-drawing nets. The workflow:

1. Get a **low-poly** mesh: 100–600 faces is normal for papercraft. Decimate high-poly models first.
2. Unfold it with a dedicated tool. Blender's free "Export Paper Model" add-on works well, and so do commercial unfolders. These handle edge numbering, tab placement and island splitting across pages.
3. Keep islands large (fewer seams) but flat enough to print without overlaps.
4. Print with edge numbers. Build from the center or head outward, small parts first.

If the user just wants a "papercraft-style" picture rather than a buildable model, say which one you're giving them.

## Troubleshooting

| Problem | Fix |
|---|---|
| Model doesn't close / gaps | The print was scaled ("Fit to page"). Reprint at 100% and check the 50 mm bar |
| Edges look fuzzy or crack | Score before folding. With heavy card, score on the outside |
| Tabs pop open | Use less glue, hold it longer, clip it. Tacky PVA beats a glue stick on card |
| Paper warped | Too much wet glue. Spread a thin layer with a toothpick |
| Last face won't close | Glue every other seam first, then put glue on the last tabs and press from outside with a pencil end through any gap |
| Corners don't meet | Cut on the line rather than outside it, and fold exactly on the score |

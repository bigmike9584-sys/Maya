#!/usr/bin/env python3
"""Generate printable papercraft nets as true-scale SVG (millimetres).

Shapes:
  box      --w W --d D --h H                  closed cuboid
  prism    --sides N --edge E --length L      closed regular N-gon prism
  pyramid  --sides N --edge E --height H      closed regular N-gon pyramid

Common options:
  --tab T        glue-tab depth in mm (default 8; 0 disables tabs)
  --paper NAME   a4 | letter | a3 (default a4)
  --margin M     page margin in mm (default 10)
  -o FILE        output SVG (default: stdout)

Lines: solid black = cut, dashed = fold (valley, fold away from you with the
printed side up), grey fill = glue tab. A 50 mm scale bar is printed so the
user can check the printer did not rescale the page.
"""
import argparse
import math
import sys

PAPER = {"a4": (210.0, 297.0), "letter": (215.9, 279.4), "a3": (297.0, 420.0)}


# ---------- geometry helpers ----------

def regular_polygon(n, edge, start_angle=0.0):
    """Regular n-gon with given edge length, first edge along +x from origin."""
    pts = [(0.0, 0.0)]
    ang = start_angle
    for _ in range(n - 1):
        x, y = pts[-1]
        pts.append((x + edge * math.cos(ang), y + edge * math.sin(ang)))
        ang += 2 * math.pi / n
    return pts


def centroid(poly):
    return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))


def reflect_poly_across_edge(poly, a, b):
    """Mirror a polygon across the line a-b (used to unfold a face)."""
    ax, ay = a
    dx, dy = b[0] - ax, b[1] - ay
    L2 = dx * dx + dy * dy
    out = []
    for px, py in poly:
        t = ((px - ax) * dx + (py - ay) * dy) / L2
        fx, fy = ax + t * dx, ay + t * dy
        out.append((2 * fx - px, 2 * fy - py))
    return out


def attach_to_edge(shape, a, b, away_from):
    """Place `shape` (list of pts whose first edge is (0,0)->(len,0) and which
    lies at y>=0) onto edge a->b, on the side away from point `away_from`."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy)
    ux, uy = dx / L, dy / L
    nx, ny = -uy, ux
    mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    if (away_from[0] - mx) * nx + (away_from[1] - my) * ny > 0:
        nx, ny = -nx, -ny
    return [(a[0] + x * ux + y * nx, a[1] + x * uy + y * ny) for x, y in shape]


def key(p):
    return (round(p[0], 4), round(p[1], 4))


# ---------- net model ----------
# A face is (pts2d, labels3d): parallel lists. Edge i joins vertex i and i+1.
# An edge's 3D identity is frozenset of its two 3D labels.

class Net:
    def __init__(self):
        self.faces = []

    def add(self, pts, labels):
        self.faces.append((pts, labels))

    def edges(self):
        for fi, (pts, labs) in enumerate(self.faces):
            n = len(pts)
            for i in range(n):
                j = (i + 1) % n
                yield fi, i, pts[i], pts[j], frozenset((labs[i], labs[j]))


def classify(net):
    """Return folds, cuts, tabs. Edges seen twice at the same 2D spot are
    folds; edges seen twice at different spots are glued seams: the first copy
    gets a glue tab (its base becomes a fold), the second copy is a cut.
    Each tab is (face, a, b, angle_at_a, angle_at_b) where the angles are the
    mating face's interior angles at the matching corners, so the tab can be
    shaped to fit inside the face it glues onto."""
    by_id = {}
    for fi, i, a, b, eid in net.edges():
        by_id.setdefault(eid, []).append((fi, i, a, b))
    folds, cuts, tabs = [], [], []
    for eid, occ in by_id.items():
        if len(occ) == 2:
            (f1, i1, a1, b1), (f2, i2, a2, b2) = occ
            if {key(a1), key(b1)} == {key(a2), key(b2)}:
                folds.append((a1, b1))
            else:
                cuts.append((a2, b2))
                lab_a = net.faces[f1][1][i1]
                labs2 = net.faces[f2][1]
                n2 = len(labs2)
                ang = {labs2[k]: interior_angle(net.faces[f2][0], k) for k in (i2, (i2 + 1) % n2)}
                tabs.append((f1, a1, b1, ang[lab_a], ang[net.faces[f1][1][(i1 + 1) % len(net.faces[f1][1])]]))
        else:  # open edge (not glued to anything)
            for _, _, a, b in occ:
                cuts.append((a, b))
    return folds, cuts, tabs


def interior_angle(poly, k):
    """Interior angle (radians) of a convex polygon at vertex k."""
    p, q, r = poly[k - 1], poly[k], poly[(k + 1) % len(poly)]
    v1 = (p[0] - q[0], p[1] - q[1]); v2 = (r[0] - q[0], r[1] - q[1])
    c = (v1[0] * v2[0] + v1[1] * v2[1]) / (math.hypot(*v1) * math.hypot(*v2))
    return math.acos(max(-1.0, min(1.0, c)))


def tab_polygon(a, b, face_pts, depth, ang_a=math.pi / 2, ang_b=math.pi / 2):
    """Trapezoid tab on edge a-b. Shoulder angles stay below the mating face's
    corner angles so the folded tab never pokes out past that face."""
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    ta = min(math.radians(45), ang_a * 0.75)
    tb = min(math.radians(45), ang_b * 0.75)
    ia, ib = depth / math.tan(ta), depth / math.tan(tb)
    if ia + ib > 0.9 * L:  # edge too short for this depth: shrink the tab
        f = 0.9 * L / (ia + ib)
        depth, ia, ib = depth * f, ia * f, ib * f
    shape = [(0, 0), (L, 0), (L - ib, depth), (ia, depth)]
    return attach_to_edge(shape, a, b, centroid(face_pts))


# ---------- shapes ----------

def make_box(w, d, h):
    """Cross net. 3D vertices: bottom 0-3, top 4-7 (k above k)."""
    net = Net()
    # bottom (w x d)
    net.add([(0, 0), (w, 0), (w, d), (0, d)], [0, 1, 2, 3])
    # sides around bottom
    net.add([(0, 0), (w, 0), (w, -h), (0, -h)], [0, 1, 5, 4])            # front
    net.add([(w, 0), (w + h, 0), (w + h, d), (w, d)], [1, 5, 6, 2])      # right
    net.add([(0, d), (w, d), (w, d + h), (0, d + h)], [3, 2, 6, 7])      # back
    net.add([(-h, 0), (0, 0), (0, d), (-h, d)], [4, 0, 3, 7])            # left
    # top attached to back
    net.add([(0, d + h), (w, d + h), (w, d + h + d), (0, d + h + d)], [7, 6, 5, 4])
    return net


def make_prism(n, edge, length):
    net = Net()
    # band of rectangles; bottom ring labels b0..b(n-1), top ring t0..
    for i in range(n):
        x0 = i * edge
        net.add([(x0, 0), (x0 + edge, 0), (x0 + edge, length), (x0, length)],
                [f"b{i}", f"b{(i + 1) % n}", f"t{(i + 1) % n}", f"t{i}"])
    # caps attached to the first rectangle
    poly = regular_polygon(n, edge)
    bot = [(x, -y) for x, y in poly]  # hangs below y=0
    net.add(bot, [f"b{i}" for i in range(n)])
    top = [(x, length + y) for x, y in poly]
    net.add(top, [f"t{i}" for i in range(n)])
    return net


def make_pyramid(n, edge, height):
    """Fan layout: side triangles share the apex in a row (folds between
    them), base polygon hangs off the first triangle. Much more compact than
    a star layout, and only one apex seam needs gluing."""
    if height <= 0:
        raise SystemExit("height must be > 0")
    net = Net()
    apothem = edge / (2 * math.tan(math.pi / n))
    slant = math.hypot(height, apothem)
    lateral = math.hypot(slant, edge / 2)
    alpha = 2 * math.asin(edge / (2 * lateral))
    rim = [(lateral * math.cos(k * alpha), lateral * math.sin(k * alpha)) for k in range(n + 1)]
    apex = (0.0, 0.0)
    for i in range(n):
        net.add([apex, rim[i], rim[i + 1]], ["apex", f"b{i}", f"b{(i + 1) % n}"])
    base = attach_to_edge(regular_polygon(n, edge), rim[0], rim[1], apex)
    net.add(base, [f"b{i}" for i in range(n)])
    return net


def rotate_net(net, ang):
    c, s_ = math.cos(ang), math.sin(ang)
    for idx, (pts, labs) in enumerate(net.faces):
        net.faces[idx] = ([(x * c - y * s_, x * s_ + y * c) for x, y in pts], labs)


def best_rotation(net, tab_depth):
    """Try rotations in 5 degree steps; keep the one with the smallest
    bounding box (tabs included). Ties go to the unrotated net."""
    best = None
    for deg in range(0, 180, 5):
        trial = Net(); trial.faces = list(net.faces)
        rotate_net(trial, math.radians(deg))
        pts = [p for f, _ in trial.faces for p in f]
        if tab_depth > 0:
            _, _, tabs = classify(trial)
            pts += [p for fi, a, b, aa, ab in tabs
                    for p in tab_polygon(a, b, trial.faces[fi][0], tab_depth, aa, ab)]
        w = max(p[0] for p in pts) - min(p[0] for p in pts)
        h = max(p[1] for p in pts) - min(p[1] for p in pts)
        area = w * h
        if best is None or area < best[0] * 0.97:
            best = (area, deg)
    rotate_net(net, math.radians(best[1]))


# ---------- SVG output ----------

def render(net, tab_depth, paper, margin, title):
    best_rotation(net, tab_depth)
    folds, cuts, tabs = classify(net)
    if tab_depth > 0:
        tab_polys = [tab_polygon(a, b, net.faces[fi][0], tab_depth, aa, ab)
                     for fi, a, b, aa, ab in tabs]
    else:
        tab_polys = []
        cuts += [(a, b) for _, a, b, _, _ in tabs]

    allpts = [p for f, _ in net.faces for p in f] + [p for t in tab_polys for p in t]
    minx = min(p[0] for p in allpts); maxx = max(p[0] for p in allpts)
    miny = min(p[1] for p in allpts); maxy = max(p[1] for p in allpts)
    W, H = maxx - minx, maxy - miny

    pw, ph = PAPER[paper]
    footer = 14  # room for scale bar + caption
    if W > pw - 2 * margin or H > ph - 2 * margin - footer:
        if H <= pw - 2 * margin and W <= ph - 2 * margin - footer:
            pw, ph = ph, pw  # landscape fits
        else:
            sys.stderr.write(
                f"WARNING: net is {W:.0f} x {H:.0f} mm and does not fit on "
                f"{paper} with {margin} mm margins. Use a bigger paper or scale "
                "the dimensions down.\n")
            pw, ph = max(pw, W + 2 * margin), max(ph, H + 2 * margin + footer)

    ox = (pw - W) / 2 - minx
    oy = margin - miny

    def P(p):
        return f"{p[0] + ox:.3f},{p[1] + oy:.3f}"

    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{pw}mm" height="{ph}mm" '
        f'viewBox="0 0 {pw} {ph}">',
        f'<title>{title}</title>',
        '<rect width="100%" height="100%" fill="white"/>',
    ]
    for t in tab_polys:
        out.append(f'<polygon points="{" ".join(P(p) for p in t)}" fill="#d9d9d9" '
                   'stroke="black" stroke-width="0.3" stroke-linejoin="round"/>')
    for f, _ in net.faces:
        out.append(f'<polygon points="{" ".join(P(p) for p in f)}" fill="white" stroke="none"/>')
    for a, b in cuts:
        out.append(f'<line x1="{a[0]+ox:.3f}" y1="{a[1]+oy:.3f}" x2="{b[0]+ox:.3f}" '
                   f'y2="{b[1]+oy:.3f}" stroke="black" stroke-width="0.3"/>')
    # tab base lines are folds too
    fold_lines = folds + ([(a, b) for _, a, b, _, _ in tabs] if tab_polys else [])
    for a, b in fold_lines:
        out.append(f'<line x1="{a[0]+ox:.3f}" y1="{a[1]+oy:.3f}" x2="{b[0]+ox:.3f}" '
                   f'y2="{b[1]+oy:.3f}" stroke="black" stroke-width="0.25" '
                   'stroke-dasharray="2,1.5"/>')
    # scale bar + legend
    sy = ph - margin
    out.append(f'<line x1="{margin}" y1="{sy}" x2="{margin + 50}" y2="{sy}" '
               'stroke="black" stroke-width="0.4"/>')
    for x in (margin, margin + 50):
        out.append(f'<line x1="{x}" y1="{sy - 2}" x2="{x}" y2="{sy + 2}" stroke="black" stroke-width="0.4"/>')
    out.append(f'<text x="{margin + 53}" y="{sy - 1}" font-size="3.2" font-family="sans-serif">'
               f'50 mm. Print at 100% / "actual size". {title}</text>')
    out.append(f'<text x="{margin + 53}" y="{sy + 3.5}" font-size="3.2" font-family="sans-serif">'
               'Solid = cut, dashed = fold, grey = glue tab.</text>')
    out.append('</svg>')
    return "\n".join(out), (W, H, pw, ph)


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("shape", choices=["box", "prism", "pyramid"])
    ap.add_argument("--w", type=float); ap.add_argument("--d", type=float)
    ap.add_argument("--h", type=float)
    ap.add_argument("--sides", type=int); ap.add_argument("--edge", type=float)
    ap.add_argument("--length", type=float); ap.add_argument("--height", type=float)
    ap.add_argument("--tab", type=float, default=8.0)
    ap.add_argument("--paper", choices=list(PAPER), default="a4")
    ap.add_argument("--margin", type=float, default=10.0)
    ap.add_argument("-o", "--out")
    a = ap.parse_args()

    def need(*names):
        miss = [n for n in names if getattr(a, n) is None]
        if miss:
            ap.error(f"{a.shape} needs --" + ", --".join(miss))

    if a.shape == "box":
        need("w", "d", "h"); net = make_box(a.w, a.d, a.h)
        title = f"Box {a.w:g} x {a.d:g} x {a.h:g} mm"
    elif a.shape == "prism":
        need("sides", "edge", "length")
        if a.sides < 3: ap.error("--sides must be >= 3")
        net = make_prism(a.sides, a.edge, a.length)
        title = f"{a.sides}-sided prism, edge {a.edge:g} mm, length {a.length:g} mm"
    else:
        need("sides", "edge", "height")
        if a.sides < 3: ap.error("--sides must be >= 3")
        net = make_pyramid(a.sides, a.edge, a.height)
        title = f"{a.sides}-sided pyramid, edge {a.edge:g} mm, height {a.height:g} mm"

    svg, (W, H, pw, ph) = render(net, a.tab, a.paper, a.margin, title)
    if a.out:
        with open(a.out, "w") as f:
            f.write(svg)
        sys.stderr.write(f"wrote {a.out}: net {W:.0f} x {H:.0f} mm on {pw:g} x {ph:g} mm page\n")
    else:
        sys.stdout.write(svg)


if __name__ == "__main__":
    main()

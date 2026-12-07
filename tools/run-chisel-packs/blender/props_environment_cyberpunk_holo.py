"""Floodline holograms, type ads, sky traffic, and the sci-fi trim kit. Units are metres, Y up.

The build moves each piece so that its bounding box is centred on X and Z and its lowest
point is at Y = 0. A placement position is the footprint centre.

Holograms. Each hologram is a sculpted faceted volume of light with glowing trim. Alternate scan
bands use a darker glow tone, so the body reads as projected light and not as a painted solid.
- The holo dragon coils 9.6 m up around a 2.4 m projector plinth. Put it in an open plaza.
- The holo tree stands on a 1.6 m planter. Its canopy is 2.2 to 4.6 m above the base.
- The holo sail mast is 5.0 m tall. The sail leans out 3.4 m to +X over a street.

Ads. Each ad board is a wall piece with a flat back at its minimum Z. Its face looks to +Z.
Put its centre at the wall face + depth / 2. The boards are 0.16 m deep.

Sky traffic. The vehicles float: the lowest point is the glow of the lift pads. Their
noses point to +Z. Put them 5 to 14 m above a street. The traffic stream is 24 m long
along X and 4 m wide. It carries two opposite lanes of small far traffic.

Trim kit. Wall pieces have a flat back at their minimum Z. Put the centre at the wall face +
depth / 2. The wall liner is 4.0 x 2.6 m and 0.14 m deep. The duct panel is 2.0 x 2.6 m and
0.42 m deep. The door and the airlock are 0.24 m deep. The grated stair rises 2.80 m in
3.0 m along -Z to a 1.0 m landing. It is 1.40 m wide.
"""

from math import atan2, cos, pi, sin

import polykit as pk
from polykit import V, X, Y, Z
from props_cyber_district import box, rod, spindle
from props_environment_cyberpunk import quad


ENVIRONMENT_PROPS = []


def asset(key, label):
    def register(builder):
        builder.__name__ = 'prop_cyberpunk_env_' + key
        ENVIRONMENT_PROPS.append((builder, label))
        return builder
    return register


# ---- Shared helpers ------------------------------------------------------------------------

# Strokes on a 3 x 5 grid: (x0, y0, x1, y1). Column 0..2, row 0..4, row 0 at the bottom.
FONT = {
    'A': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 4), (0, 2, 2, 2)),
    'B': ((0, 0, 0, 4), (0, 4, 1.6, 4), (0, 2, 2, 2), (0, 0, 2, 0), (2, 0, 2, 2), (1.6, 2, 1.6, 4)),
    'C': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    'D': ((0, 0, 0, 4), (0, 4, 1.4, 4), (0, 0, 1.4, 0), (2, .6, 2, 3.4), (1.4, 4, 2, 3.4), (1.4, 0, 2, .6)),
    'E': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 2, 1.5, 2), (0, 0, 2, 0)),
    'F': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 2, 1.5, 2)),
    'G': ((0, 0, 0, 4), (0, 4, 2, 4), (0, 0, 2, 0), (2, 0, 2, 2), (1, 2, 2, 2)),
    'H': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 2, 2, 2)),
    'I': ((1, 0, 1, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    'K': ((0, 0, 0, 4), (0, 2, 2, 4), (.6, 2.6, 2, 0)),
    'L': ((0, 0, 0, 4), (0, 0, 2, 0)),
    'M': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 1, 2), (1, 2, 2, 4)),
    'N': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 0)),
    'O': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    'P': ((0, 0, 0, 4), (0, 4, 2, 4), (2, 2, 2, 4), (0, 2, 2, 2)),
    'R': ((0, 0, 0, 4), (0, 4, 2, 4), (2, 2, 2, 4), (0, 2, 2, 2), (.8, 2, 2, 0)),
    'S': ((0, 4, 2, 4), (0, 2, 0, 4), (0, 2, 2, 2), (2, 0, 2, 2), (0, 0, 2, 0)),
    'T': ((0, 4, 2, 4), (1, 0, 1, 4)),
    'U': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 0, 2, 0)),
    'V': ((0, 4, 1, 0), (1, 0, 2, 4)),
    'X': ((0, 4, 2, 0), (0, 0, 2, 4)),
    'Y': ((0, 4, 1, 2), (2, 4, 1, 2), (1, 0, 1, 2)),
    'Z': ((0, 4, 2, 4), (2, 4, 0, 0), (0, 0, 2, 0)),
    '0': ((0, 0, 0, 4), (2, 0, 2, 4), (0, 4, 2, 4), (0, 0, 2, 0)),
    '1': ((1, 0, 1, 4), (.2, 3.2, 1, 4)),
    '2': ((0, 4, 2, 4), (2, 2, 2, 4), (0, 2, 2, 2), (0, 0, 0, 2), (0, 0, 2, 0)),
    '9': ((0, 4, 2, 4), (0, 2, 0, 4), (2, 0, 2, 4), (0, 2, 2, 2), (0, 0, 2, 0)),
    '+': ((1, 1, 1, 3), (0, 2, 2, 2)),
    '-': ((0, 2, 2, 2),),
    '!': ((1, 1.4, 1, 4), (1, 0, 1, .5)),
    '>': ((0, 4, 2, 2), (2, 2, 0, 0)),
}


def stroke(p, a, b, width, z, role, ao=0.0):
    """A flat bar from point a to point b (x, y) that faces +Z at depth z."""
    a, b = V(a[0], a[1], z), V(b[0], b[1], z)
    d = (b - a)
    if d.length < 1e-6:
        d = V(0, 1e-3, 0)
    d = d.normalized()
    n = V(-d.y, d.x, 0) * (width / 2)
    a, b = a - d * (width / 2), b + d * (width / 2)
    ids = [p.vert(a - n), p.vert(b - n), p.vert(b + n), p.vert(a + n)]
    p.face(ids, role, ao=ao, toward=Z)


def text(p, word, x, y, z, height, role, ao=.2, weight=.20):
    """Write `word` in block letters. (x, y) is the centre of the line. The letters face +Z."""
    unit = height / 4
    pitch = unit * 3.1
    left = x - (len(word) * pitch - unit) / 2
    for i, char in enumerate(word):
        for x0, y0, x1, y1 in FONT.get(char, ()):
            ox = left + i * pitch
            stroke(p, (ox + x0 * unit, y - height / 2 + y0 * unit), (ox + x1 * unit, y - height / 2 + y1 * unit),
                   height * weight, z, role, ao)


def text_width(word, height):
    unit = height / 4
    return len(word) * unit * 3.1 - unit


def front(p, x, y, z, width, height, role, ao=0.0):
    quad(p, (x, y, z), X, Y, width, height, role, ao=ao)


def ring(center, radius, sides, y, phase=0.0, squash=1.0):
    return [V(center[0] + radius * cos(phase + 2 * pi * i / sides), y,
              center[1] + radius * squash * sin(phase + 2 * pi * i / sides)) for i in range(sides)]


def frame_band(p, outer, inner, depth, role, ao=0.0):
    """A thick flat frame between two closed outlines in the XY plane at Z = 0 (front at +depth)."""
    o0 = [V(q.x, q.y, 0) for q in outer]
    o1 = [V(q.x, q.y, depth) for q in outer]
    i1 = [V(q.x, q.y, depth) for q in inner]
    i0 = [V(q.x, q.y, .01) for q in inner]
    p.loft([o0, o1, i1, i0], role, ao=ao)


def octagon(cx, cy, rx, ry):
    return [V(cx + rx * cos(pi / 8 + i * pi / 4), cy + ry * sin(pi / 8 + i * pi / 4), 0) for i in range(8)]


# ---- Holograms -------------------------------------------------------------------------------
# Round 10: the holograms are sculpted faceted volumes with glowing trim. Alternate bands use the
# darker glow region, so the bodies read as scanned light, not as plastic.

def hoop(p, center, normal, radius, sides, role, thickness=.03, squash=1.0):
    """An open ring of light: a thin closed tube around `center` in the plane normal to `normal`."""
    n = normal.normalized()
    a = (Y if abs(n.y) < .9 else X).cross(n).normalized()
    b = n.cross(a).normalized()
    pts = [center + (a * cos(2 * pi * i / sides) * squash + b * sin(2 * pi * i / sides)) * radius
           for i in range(sides)]
    p.tube(pts + [pts[0]], [thickness] * (sides + 1), 3, role, up=n)


def spike(p, base, tip, radius, role, sides=3, ao=0.0):
    """A pointed faceted spike from `base` to `tip`."""
    base, tip = V(*base), V(*tip)
    right, up, _ = pk.frame_from(tip - base, Y if abs((tip - base).normalized().y) < .9 else Z)
    p.loft([pk.ring(base, right, up, radius, radius, sides)], role, tip_end=tip, cap_start=True, ao=ao)


def crystal(p, center, radius, glow='eye', shade='hair', phase=0.0, sides=5, stretch=1.0):
    """A rounded faceted gem: a dark lower band, a lit crown, and points at both ends."""
    c = V(*center)
    r = radius
    rings = [pk.ring(c + Y * (-.32 * r), X, Z, r * .78, r * .78, sides, phase=phase),
             pk.ring(c + Y * (.12 * r * stretch), X, Z, r, r, sides, phase=phase + pi / sides),
             pk.ring(c + Y * (.52 * r * stretch), X, Z, r * .66, r * .66, sides, phase=phase)]
    p.loft(rings, glow, band_regions=[shade, glow], tip_start=c - Y * (.80 * r), tip_end=c + Y * (.88 * r * stretch))


def crystal_canopy(p, clusters, glow='eye', shade='hair'):
    """Clusters of faceted gems. Each cluster is (center, radius, count)."""
    for k, (center, radius, count) in enumerate(clusters):
        cx, cy, cz = center
        for i in range(count):
            a = k * 1.7 + i * 2 * pi / max(1, count)
            off = 0 if i == 0 else radius * .62
            r = radius * (1.0 if i == 0 else .62)
            crystal(p, (cx + off * cos(a), cy + (0 if i == 0 else -.22 * radius), cz + off * sin(a)), r,
                    glow if (i + k) % 3 else shade, shade if (i + k) % 3 else glow, phase=a)


@asset('holo_dragon', 'Holo Dragon Landmark')
def holo_dragon(p):
    # Upgraded octagonal holographic emitter plinth with floating projection rings and light pylons.
    spindle(p, 0, 0, [(1.38, 0), (1.38, .28), (1.22, .42), (.98, .56), (.58, .72)], 'secondary', 8)
    spindle(p, 0, 0, [(1.40, .14), (1.40, .24)], 'eye', 8)
    spindle(p, 0, 0, [(1.04, .48), (1.04, .54)], 'skin', 8)
    hoop(p, V(0, .86, 0), Y, 1.35, 16, 'eye', thickness=.032)
    hoop(p, V(0, 1.18, 0), Y, .95, 14, 'skin', thickness=.024)
    p.prism(V(0, .72, 0), V(0, 1.48, 0), .44, .14, 8, 'hair', up=Z)
    for k in range(6):
        ang = k * pi / 3
        a = V(1.12 * cos(ang), .46, 1.12 * sin(ang))
        b = V(.55 * cos(ang), 1.38, .55 * sin(ang))
        p.prism(a, b, .04, .018, 4, 'accent', up=Y)

    # Richer coiled serpentine body: 30 segments, 8-sided oval loft with alternating scan bands.
    count = 30
    path, radii = [], []
    for i in range(count):
        t = i / (count - 1)
        a = -.65 + t * 7.65
        r = .42 + 1.68 * min(1.0, t * 2.2) - .46 * t
        path.append(V(r * cos(a), 1.10 + t * 7.05 + .26 * sin(t * 14.0), r * sin(a)))
        radii.append(.08 + .52 * sin(pi * min(1.0, .06 + t * .82)) + (.07 if t > .9 else 0))
    bands = ['eye' if i % 3 else 'hair' for i in range(count - 1)]
    p.tube(path, [(r, r * .84) for r in radii], 8, 'eye', up=Y, band_regions=bands, cap_end=True,
           tip_start=path[0] - (path[1] - path[0]).normalized() * .42)

    # Overlapping belly scutes, flank scale plates, and sweeping dorsal fin crests along the coils.
    for i in range(2, count - 1):
        tangent = (path[i + 1] - path[i - 1]).normalized()
        up_v = (Y - tangent * Y.dot(tangent)).normalized()
        side_v = tangent.cross(up_v).normalized()
        r = radii[i]
        # Dorsal fin blade (tall curved magenta crest).
        base = path[i] + up_v * (r * .78)
        tip = base + up_v * (.26 + r * 1.05) - tangent * (.22 + r * .30)
        spike(p, base, tip, .065 + r * .16, 'skin', sides=4)
        # Secondary dorsal flank spines & armored scale plates every segment.
        if i % 2 == 0:
            for s in (-1, 1):
                flank = path[i] + side_v * (s * r * .92) + up_v * (r * .22)
                spike(p, flank, flank + side_v * (s * (.14 + r * .35)) + up_v * (.10 + r * .20) - tangent * .18,
                      .04 + r * .09, 'accent', sides=3)
        # Ventral belly armor scute plate.
        belly = path[i] - up_v * (r * .80)
        box(p, belly, (r * 1.15, .07 + r * .10, .24 + r * .32), 'accent' if i % 2 else 'hair',
            right=side_v, up=up_v)

    # Multi-lobed flaming tail plume at segment 0.
    tail_dir = (path[0] - path[1]).normalized()
    tail_side = Y.cross(tail_dir).normalized()
    tail_up = tail_dir.cross(tail_side).normalized()
    for s_ang, up_ang, ln, role in ((0, 0, .95, 'skin'), (.45, .25, .72, 'accent'), (-.45, .25, .72, 'accent'),
                                    (.28, -.32, .64, 'eye'), (-.28, -.32, .64, 'eye')):
        d = (tail_dir + tail_side * s_ang + tail_up * up_ang).normalized()
        spike(p, path[0], path[0] + d * ln, .09, role, sides=4)

    # Sculpted articulated dragon head: cranium, brow ridges, open jaws, fangs, horns, mane, whiskers.
    neck, prev = path[-1], path[-2]
    tangent = (neck - prev).normalized()
    out = V(neck.x, 0, neck.z).normalized()
    fwd = (tangent * .42 + out * 1.0 + V(0, -.14, 0)).normalized()
    side = Y.cross(fwd).normalized()
    up = fwd.cross(side).normalized()
    rings = []
    for d, w, h in ((0, .38, .34), (.30, .52, .44), (.65, .44, .34), (1.02, .30, .22), (1.36, .18, .13)):
        c = neck + fwd * d + up * (.04 if d > .5 else 0)
        rings.append([c + side * (w * cos(2 * pi * k / 8)) + up * (h * sin(2 * pi * k / 8)) for k in range(8)])
    p.loft(rings, 'eye', band_regions=['eye', 'hair', 'eye', 'accent'], cap_start=True,
           tip_end=neck + fwd * 1.56 + up * .07)
    # Snout ridge horn and brow crests.
    spike(p, neck + fwd * 1.18 + up * .18, neck + fwd * 1.38 + up * .46, .06, 'skin', sides=4)
    # Open hinged lower jaw + glowing tongue flame.
    jaw_root = neck + fwd * .26 - up * .26
    jaw_rings = []
    for d, w, h in ((0, .28, .10), (.42, .24, .09), (.84, .16, .07)):
        c = jaw_root + fwd * d - up * (d * .22)
        jaw_rings.append([c + side * (w * cos(2 * pi * k / 6)) + up * (h * sin(2 * pi * k / 6)) for k in range(6)])
    p.loft(jaw_rings, 'accent', band_regions=['accent', 'hair'], cap_start=True,
           tip_end=jaw_root + fwd * 1.05 - up * .20)
    spike(p, jaw_root + fwd * .30 + up * .06, jaw_root + fwd * .95 - up * .04, .07, 'skin', sides=4)
    # Upper and lower fangs.
    for s in (-1, 1):
        for fd, sz in ((.62, .11), (.88, .14), (1.14, .16)):
            u_base = neck + fwd * fd + side * (s * (.24 - fd * .08)) - up * .08
            spike(p, u_base, u_base - up * sz + fwd * .04, .028, 'skin', sides=3)
            l_base = jaw_root + fwd * (fd * .72) + side * (s * (.20 - fd * .07)) - up * (fd * .14)
            spike(p, l_base, l_base + up * (sz * .85) + fwd * .03, .024, 'skin', sides=3)
        # Glowing eyes + swept brow ridge.
        box(p, neck + fwd * .56 + side * (s * .28) + up * .18, (.14, .08, .12), 'accent', right=fwd, up=up)
        box(p, neck + fwd * .54 + side * (s * .30) + up * .28, (.26, .06, .08), 'skin', right=fwd, up=up)
        # Branched antler horns (main tine + 2 forks).
        h0 = neck + fwd * .28 + side * (s * .22) + up * .28
        h1 = neck - fwd * .30 + side * (s * .44) + up * .72
        h2 = neck - fwd * .88 + side * (s * .62) + up * 1.18
        p.tube([h0, h1, h2], [.085, .055, .016], 5, 'skin', up=up, cap_start=True, tip_end=h2 - fwd * .15 + up * .12)
        spike(p, h1, h1 + side * (s * .28) + up * .38, .042, 'accent', sides=4)
        spike(p, h1 - fwd * .24 + up * .18, h1 - fwd * .12 + side * (s * .14) + up * .56, .035, 'skin', sides=4)
        # Long flowing multi-segment whiskers.
        w_pts = [
            neck + fwd * 1.02 + side * (s * .14),
            neck + fwd * 1.32 + side * (s * .48) - up * .08,
            neck + fwd * 1.36 + side * (s * .92) - up * .34,
            neck + fwd * 1.18 + side * (s * 1.24) - up * .68,
            neck + fwd * .92 + side * (s * 1.42) - up * 1.08,
            neck + fwd * .74 + side * (s * 1.28) - up * 1.45,
        ]
        p.tube(w_pts, [.040, .034, .028, .022, .015, .008], 4, 'skin', up=up, cap_end=True)
        # Lower chin barbel.
        spike(p, jaw_root + fwd * .70 + side * (s * .12) - up * .18,
              jaw_root + fwd * .98 + side * (s * .30) - up * .52, .028, 'eye', sides=3)

    # Layered mane frill spikes fanning behind the skull.
    for k in range(7):
        ang = -1.2 + k * .4
        m_dir = (up * cos(ang) + side * sin(ang)).normalized()
        m_base = neck - fwd * .06 + m_dir * .32
        spike(p, m_base, m_base + m_dir * .52 - fwd * .62, .075, 'skin' if k % 2 == 0 else 'accent', sides=4)

    # Four sculpted clawed legs with upper/lower limb segments, 3-talon claws, and wrist flame fins.
    for i in (6, 11, 18, 23):
        q = path[i]
        o = V(q.x, 0, q.z).normalized()
        lat = Y.cross(o).normalized()
        shoulder = q + o * (radii[i] * .6)
        elbow = q + o * (radii[i] + .55) + V(0, -.18, 0) + lat * (.18 if i % 2 else -.18)
        wrist = elbow + o * .44 + V(0, -.42, 0)
        p.tube([shoulder, elbow, wrist], [radii[i] * .44, .11, .065], 6, 'eye', up=Y, band_regions=['eye', 'hair'], cap_end=True)
        spike(p, elbow, elbow - o * .18 + V(0, .28, 0), .055, 'accent', sides=3)
        for c in (-1, 0, 1):
            knuckle = wrist + o * .18 + lat * (c * .11) + V(0, -.06, 0)
            p.prism(wrist, knuckle, .036, .024, 4, 'eye', up=Y)
            spike(p, knuckle, knuckle + o * .20 + lat * (c * .09) + V(0, -.18, 0), .028, 'skin', sides=3)

    # Floating holographic energy orb with dual tilted orbital rings near upper coil.
    orb_c = V(0, 5.25, 0)
    crystal(p, orb_c, .52, glow='eye', shade='skin', sides=6, stretch=1.0)
    hoop(p, orb_c, V(.4, 1, .3), .92, 16, 'skin', thickness=.026)
    hoop(p, orb_c, V(-.5, 1, -.4), 1.14, 16, 'accent', thickness=.022)


@asset('holo_tree', 'Holo Blossom Tree')
def holo_tree(p):
    # Upgraded octagonal holographic planter plinth with projector fins and floating emitter ring.
    spindle(p, 0, 0, [(.88, 0), (.88, .44), (.78, .56), (.66, .60)], 'secondary', 8)
    spindle(p, 0, 0, [(.90, .28), (.90, .38)], 'eye', 8)
    spindle(p, 0, 0, [(.72, .56), (.72, .62)], 'accent', 8)
    hoop(p, V(0, .74, 0), Y, .82, 16, 'eye', thickness=.024)
    for k in range(4):
        ang = k * pi / 2 + pi / 4
        a = V(.74 * cos(ang), .52, .74 * sin(ang))
        b = V(.42 * cos(ang), .84, .42 * sin(ang))
        p.prism(a, b, .035, .016, 4, 'accent', up=Y)

    # Gnarled twisted faceted trunk with flared root buttresses and layered branching limbs.
    trunk = [V(0, .58, 0), V(.12, 1.15, .05), V(.04, 1.72, -.06), V(-.08, 2.28, .02), V(.02, 2.75, -.02)]
    p.tube(trunk, [.18, .14, .115, .095, .072], 7, 'hair', up=Z, band_regions=['hair', 'accent', 'hair', 'eye'])
    for k in range(4):
        ang = k * pi / 2 + .3
        root_pts = [V(.42 * cos(ang), .58, .42 * sin(ang)), V(.24 * cos(ang), .86, .24 * sin(ang)), trunk[1]]
        p.tube(root_pts, [.065, .05, .04], 4, 'hair', up=Z)

    branches = (
        (trunk[2], V(.55, 2.25, .28), V(1.12, 2.88, .42)),
        (trunk[2], V(-.50, 2.20, -.26), V(-1.05, 2.82, -.45)),
        (trunk[3], V(.22, 2.82, -.48), V(.32, 3.45, -.88)),
        (trunk[3], V(-.26, 2.72, .50), V(-.40, 3.24, .95)),
        (trunk[3], V(.52, 2.95, -.22), V(.92, 3.42, -.38)),
        (trunk[4], V(-.44, 3.12, .22), V(-.78, 3.60, .38)),
        (trunk[4], V(.06, 3.35, .08), V(.04, 3.92, .05)),
    )
    for b0, bm, b1 in branches:
        p.tube([b0, bm, b1], [.068, .048, .028], 5, 'hair', up=Z, band_regions=['hair', 'accent'], cap_end=True)
        # Secondary fork twig from mid-branch.
        side_t = (b1 - bm).cross(Y)
        if side_t.length > 1e-4:
            twig = bm + (b1 - bm) * .55 + side_t.normalized() * .34 + V(0, .22, 0)
            p.tube([bm, twig], [.035, .016], 4, 'accent', up=Z, cap_end=True)

    # Rich multi-tiered crystal blossom canopy (~28 faceted gems across lower, mid, and crown tiers).
    clusters = [
        ((branches[0][2].x, branches[0][2].y + .18, branches[0][2].z), .46, 4),
        ((branches[1][2].x, branches[1][2].y + .18, branches[1][2].z), .44, 4),
        ((branches[2][2].x, branches[2][2].y + .16, branches[2][2].z), .40, 3),
        ((branches[3][2].x, branches[3][2].y + .16, branches[3][2].z), .40, 3),
        ((branches[4][2].x, branches[4][2].y + .18, branches[4][2].z), .42, 3),
        ((branches[5][2].x, branches[5][2].y + .16, branches[5][2].z), .38, 3),
        ((0.04, 4.02, 0.05), .46, 4),
    ]
    for k, (center, radius, count) in enumerate(clusters):
        cx, cy, cz = center
        for i in range(count):
            a = k * 1.45 + i * 2 * pi / max(1, count)
            off = 0 if i == 0 else radius * .68
            r = radius * (1.0 if i == 0 else .64)
            dy = .12 * radius if i == 0 else -.18 * radius + .08 * sin(i * 2.1)
            glow = 'eye' if (i + k) % 3 else 'accent'
            shade = 'accent' if (i + k) % 2 else 'hair'
            crystal(p, (cx + off * cos(a), cy + dy, cz + off * sin(a)), r, glow, shade,
                    phase=a, sides=6 if i == 0 else 5, stretch=1.08)

    # Hanging wisteria-like crystal light strands under the outer canopy.
    for k, (x, y, z, ln) in enumerate(((1.05, 2.68, .40, .75), (-1.00, 2.62, -.42, .80),
                                       (.35, 3.10, -.82, .70), (-.42, 2.95, .86, .68),
                                       (.82, 3.12, -.32, .65), (-.72, 3.28, .35, .62))):
        rod(p, (x, y, z), (x, y - ln, z), .012, 'hair', 3)
        for j in range(3):
            cy = y - (j + 1) * (ln / 3.2)
            crystal(p, (x, cy, z), .075 - j * .012, 'eye' if (j + k) % 2 == 0 else 'accent', 'hair', sides=4, stretch=1.35)

    # Drifting holographic blossom petals spiraling around the trunk.
    for k, (x, y, z) in enumerate(((1.28, 1.85, .44), (-1.12, 1.42, -.52), (.48, 1.05, 1.04),
                                   (-.65, 2.05, .72), (.85, 1.30, -.68), (-.32, .92, -.84))):
        crystal(p, (x, y, z), .085, 'eye' if k % 2 == 0 else 'accent', 'hair', sides=4, stretch=1.15)


@asset('holo_sail', 'Angled Holo Sail')
def holo_sail(p):
    # Synty Cyber City sleek translucent-feel holographic energy sails on dark industrial rigging spars
    # (replaces loud alternating zebra stripes with unified glowing cyan/magenta panels + crisp metal ribs).
    box(p, (0, .09, 0), (.78, .18, .78), 'secondary', corner=.14)
    spindle(p, 0, 0, [(.26, .18), (.20, .34)], 'metal', 8)
    p.prism(V(0, .18, 0), V(0, 5.20, 0), .11, .08, 8, 'secondary', up=Z)
    for y in (1.55, 2.65, 4.05, 4.95):
        spindle(p, 0, 0, [(.16, y), (.16, y + .12)], 'metal', 8)
        spindle(p, 0, 0, [(.17, y + .04), (.17, y + .08)], 'eye', 8)
    box(p, (0, 5.26, 0), (.26, .14, .26), 'secondary', corner=.05)
    crystal(p, (0, 5.56, 0), .15, 'eye', 'accent', sides=5, stretch=1.4)

    # Three layered sweeping unified holographic canopies with slim structural rib seams & tension cables.
    sails = (
        ([V(.12, 5.00, 0), V(3.55, 3.65, .95), V(2.70, 3.25, -1.45)], 'eye', 'metal', .24, 6),
        ([V(.12, 4.18, .20), V(2.35, 2.95, 1.50), V(1.70, 2.65, -.35)], 'accent', 'metal', .18, 5),
        ([V(.12, 3.48, -.15), V(1.90, 2.68, -.95), V(1.35, 2.48, .65)], 'eye', 'metal', .12, 5),
    )
    for outline, role, frame_role, billow, strips in sails:
        a, b, c = outline
        n = (b - a).cross(c - a).normalized()
        for k in range(strips):
            t0, t1 = k / strips, (k + 1) / strips
            b0, b1 = sin(pi * t0) * billow, sin(pi * t1) * billow
            if k == 0:
                pts = [a, a.lerp(b, t1) + n * b1, a.lerp(c, t1) + n * b1]
            else:
                pts = [a.lerp(b, t0) + n * b0, a.lerp(b, t1) + n * b1,
                       a.lerp(c, t1) + n * b1, a.lerp(c, t0) + n * b0]
            for s in (-1, 1):
                p.face([p.vert(q + n * (s * .006)) for q in pts], role, ao=.18 - k * .02, toward=n * s)
            # Subtle slim tension rib across the canopy every 2 panels.
            if k in (2, 4):
                p0, p1 = a.lerp(b, t0) + n * b0, a.lerp(c, t0) + n * b0
                rod(p, p0, p1, .012, frame_role, 4)
        # Slim dark-steel perimeter frame with glowing corner emitter clamps.
        for q0, q1 in ((a, b), (b, c), (c, a)):
            mid = (q0 + q1) * .5 + (n * billow * .8 if q0 is a or q1 is a else V(0, 0, 0))
            p.tube([q0, mid, q1], [.024, .026, .024], 5, 'secondary', up=Y, cap_start=True, cap_end=True)
        for q in (b, c):
            box(p, q, (.18, .18, .18), 'secondary', corner=.04)
            crystal(p, q + n * .10, .08, role, 'skin', sides=4)
            rod(p, V(0, 5.15, 0), q, .012, 'metal', 4)
            rod(p, V(0, 2.72, 0), q, .010, 'metal', 3)
    # Floating holographic chevron emitters trailing off the sail tips (kept >= 2.55m for walk headroom).
    for x, y, z, role in ((3.72, 3.55, .92, 'eye'), (2.82, 3.18, -1.52, 'accent'),
                          (2.50, 2.85, 1.52, 'accent'), (2.02, 2.62, -.96, 'eye')):
        crystal(p, (x, y, z), .10, role, 'skin', sides=4, stretch=1.35)
    p.prism(V(.12, 1.80, 0), V(.12, 2.62, 0), .14, .14, 8, 'secondary', up=Z)


# ---- Ad boards ------------------------------------------------------------------------------

def ad_frame(p, width, height, y, role='secondary'):
    """A lightbox with a flat back at Z = 0 and its face at Z = 0.12."""
    box(p, (0, y, .06), (width, height, .12), role)
    box(p, (0, y + height / 2 + .02, .08), (width + .08, .04, .16), 'metal')
    box(p, (0, y - height / 2 - .02, .08), (width + .08, .04, .16), 'metal')


@asset('ad_soda', 'Fizz Soda Ad Board')
def ad_soda(p):
    W, H, Y0 = 3.2, 2.0, 1.0
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .12, H - .12, 'hair')
    # A tall can with a tilted label, bubbles, and a big wordmark.
    p.plate(V(-.95, Y0 - .05, .122), Z, Y, .62, 1.40, .02, 'primary', corner=.12, shrink=.96)
    p.plate(V(-.95, Y0 - .05, .142), Z, V(.25, 1, 0).normalized(), .70, .34, .01, 'skin', shrink=.96)
    front(p, -.95, Y0 + .60, .143, .42, .06, 'metal')
    for (x, y, r) in ((-.45, 1.55, .07), (-.30, 1.30, .05), (-.52, 1.20, .04), (-.25, 1.70, .05)):
        p.plate(V(x, y, .124), Z, Y, r * 2, r * 2, .01, 'eye', corner=r * .9, shrink=.9)
    text(p, 'FIZZ', .55, Y0 + .38, .125, .62, 'eye')
    text(p, 'ZERO', .55, Y0 - .32, .125, .30, 'skin', weight=.22)
    front(p, .55, Y0 - .68, .124, 1.50, .12, 'accent')


@asset('ad_sneaker', 'Hover Sneaker Ad Board')
def ad_sneaker(p):
    W, H, Y0 = 3.2, 2.0, 1.0
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .12, H - .12, 'hair')
    front(p, .70, Y0 + .10, .122, 1.60, 1.60, 'primary')
    # A sneaker side view: sole, upper, toe cap, laces and a speed swoosh.
    sole = [(-.20, .55), (1.45, .55), (1.55, .66), (-.20, .70)]
    p.slab([V(x, y, .124) for x, y in sole], .02, 'skin', normal=Z, shrink=.96, back=True)
    upper = [(-.15, .70), (1.45, .70), (1.30, 1.00), (.75, 1.10), (.35, 1.55), (-.10, 1.50)]
    p.slab([V(x, y, .124) for x, y in upper], .02, 'accent', normal=Z, shrink=.97, back=True)
    for k in range(3):
        stroke(p, (.40 + k * .14, 1.10 - k * .08), (.55 + k * .14, 1.22 - k * .08), .03, .147, 'skin')
    stroke(p, (.05, .85), (1.10, .80), .05, .147, 'eye')
    for k, y in enumerate((.75, .95, 1.15)):
        stroke(p, (-.95 + k * .1, y), (-.35, y), .03, .123, 'eye')
    text(p, 'JUMP', -.95, Y0 + .55, .124, .40, 'eye')
    text(p, '+9', -.95, Y0 - .55, .124, .36, 'skin')


@asset('ad_noodle_glyphs', 'Noodle Glyph Banner')
def ad_noodle(p):
    W, H, Y0 = 1.2, 3.6, 1.8
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .10, H - .10, 'hair')
    # A bowl icon on top, then a column of invented glyphs, then a price tag.
    p.slab([V(x, y + 2.80, .123) for x, y in ((-.38, .12), (.38, .12), (.24, -.20), (-.24, -.20))], .02, 'accent',
           normal=Z, shrink=.94, back=True)
    for x in (-.12, .02, .16):
        stroke(p, (x, 3.00), (x + .06, 3.30), .03, .125, 'skin')
    glyphs = (((0, 0, 2, 0), (1, 0, 1, 2), (0, 2, 2, 2)), ((0, 0, 0, 2), (0, 1, 2, 1), (2, 0, 2, 2)),
              ((0, 2, 2, 2), (2, 2, 0, 0), (0, 1, 1, 1)), ((0, 0, 2, 2), (0, 2, 2, 0)))
    for i, glyph in enumerate(glyphs):
        cy = 2.30 - i * .52
        for x0, y0, x1, y1 in glyph:
            stroke(p, (-.20 + x0 * .2, cy - .20 + y0 * .2), (-.20 + x1 * .2, cy - .20 + y1 * .2), .06, .123,
                   'eye' if i % 2 == 0 else 'skin')
    front(p, 0, .42, .123, .86, .28, 'accent')
    text(p, '20', 0, .42, .126, .18, 'hair', weight=.24)


@asset('ad_wayfinding', 'Wayfinding Hazard Panel')
def ad_wayfinding(p):
    W, H, Y0 = 2.4, 1.1, .55
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .10, H - .10, 'hair')
    # A hazard triangle, a turn arrow, and a caution band of chevrons.
    tri = [V(-.85, Y0 - .30, .123), V(-.45, Y0 - .30, .123), V(-.65, Y0 + .32, .123)]
    p.slab(tri, .02, 'accent', normal=Z, shrink=.8, back=True)
    stroke(p, (-.65, Y0 - .08), (-.65, Y0 + .12), .05, .146, 'hair')
    stroke(p, (-.65, Y0 - .22), (-.65, Y0 - .19), .05, .146, 'hair')
    stroke(p, (-.05, Y0 - .25), (-.05, Y0 + .15), .10, .123, 'eye')
    stroke(p, (-.05, Y0 + .15), (.35, Y0 + .15), .10, .123, 'eye')
    stroke(p, (.25, Y0 + .27), (.40, Y0 + .15), .07, .123, 'eye')
    stroke(p, (.25, Y0 + .03), (.40, Y0 + .15), .07, .123, 'eye')
    text(p, 'EXIT', .80, Y0 + .05, .123, .26, 'skin')
    for k in range(6):
        x = -1.05 + k * .42
        stroke(p, (x, Y0 - .44), (x + .18, Y0 - .38), .07, .123, 'accent')


@asset('ad_cinema', 'Holo Cinema Marquee')
def ad_cinema(p):
    W, H, Y0 = 4.4, 1.5, .75
    ad_frame(p, W, H, Y0)
    front(p, 0, Y0, .121, W - .12, H - .12, 'hair')
    # A marquee of bulbs around a title and a portrait of the star.
    for k in range(11):
        for y in (Y0 + .63, Y0 - .63):
            box(p, (-2.0 + k * .40, y, .14), (.08, .08, .04), 'eye')
    p.plate(V(-1.55, Y0, .122), Z, Y, .90, 1.0, .02, 'primary', shrink=.96)
    p.lathe([(.001, Y0 - .05), (.20, Y0 + .02), (.18, Y0 + .26), (.001, Y0 + .34)], 6, 'skin',
            center=(-1.55, 0, .14), scale_z=.08, cap_start=True, cap_end=True)
    p.slab([V(-1.85, Y0 - .45, .126), V(-1.25, Y0 - .45, .126), V(-1.40, Y0 - .10, .126), V(-1.70, Y0 - .10, .126)],
           .02, 'accent', normal=Z, shrink=.9, back=True)
    text(p, 'NEON', .45, Y0 + .18, .124, .50, 'eye')
    text(p, 'RUN 2', .45, Y0 - .34, .124, .24, 'skin', weight=.24)


# ---- Sky traffic ---------------------------------------------------------------------------

def lift_pads(p, half_x, zs, radius=.20):
    for x in (-half_x, half_x):
        for z in zs:
            spindle(p, x, z, [(radius * .6, 0), (radius, .10), (radius * .9, .16)], 'eye', 6)


@asset('sky_coupe', 'Sky Lane Hover Coupe')
def sky_coupe(p):
    # Four shrouded vectored thrust pods with intake vanes and glowing lift rings.
    for x in (-.72, .72):
        for z in (-1.35, 1.30):
            spindle(p, x, z, [(.18, 0), (.26, .08), (.28, .18), (.22, .24)], 'metal', 8)
            spindle(p, x, z, [(.16, 0), (.20, .06)], 'eye', 8)
            box(p, (x, .24, z), (.40, .14, .68), 'secondary', corner=.06)
            for k in range(3):
                box(p, (x, .24, z - .18 + k * .18), (.42, .025, .04), 'metal')
    # Sculpted multi-layered wedge hull with chamfered armor panels and raked splitter nose.
    box(p, (0, .22, -.10), (1.42, .12, 3.60), 'secondary', corner=.08)
    box(p, (0, .44, -.10), (1.92, .42, 3.85), 'primary', taper=(.90, .92), bevel=.06, corner=.22)
    box(p, (0, .38, 2.02), (1.56, .28, .66), 'primary', taper=(.72, .50), up=V(0, .2, 1).normalized(), corner=.10)
    box(p, (0, .22, 2.18), (1.68, .06, .34), 'metal', corner=.05)
    # Recessed hood vents and front sensor bar.
    for k in range(4):
        box(p, (0, .63 - k * .02, 1.05 + k * .18), (.88 - k * .06, .03, .08), 'secondary')
    # Multi-station faceted canopy with interior dash/seats and dark structural mullions.
    canopy = [[V(sx * w, y, z + sz * d) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
              for y, w, z, d in ((.62, .70, .12, 1.18), (.86, .58, .02, .92), (1.06, .44, -.10, .64))]
    p.loft(canopy, 'hair', cap_end=True)
    for sx in (-1, 1):
        rod(p, (sx * .68, .64, 1.24), (sx * .44, 1.04, .54), .028, 'secondary', 4)
        rod(p, (sx * .68, .64, -.10), (sx * .45, 1.04, -.12), .028, 'secondary', 4)
        rod(p, (sx * .68, .64, -1.04), (sx * .44, 1.04, -.72), .028, 'secondary', 4)
    # Slatted rear engine deck louvres.
    for k in range(5):
        box(p, (0, .66 - k * .018, -.92 - k * .18), (1.06 - k * .05, .04, .11), 'metal', up=V(0, 1, .32).normalized())
    # Layered side armor skirts, intake ducts, wing fins, and twin vectored afterburners.
    for side in (-1, 1):
        box(p, (side * .96, .44, .15), (.16, .24, 2.75), 'secondary', corner=.05)
        box(p, (side * 1.05, .44, .22), (.04, .07, 2.45), 'eye')
        box(p, (side * .98, .50, 1.25), (.20, .18, .44), 'metal', corner=.04)
        for k in range(3):
            box(p, (side * 1.08, .44 + k * .05, 1.25), (.02, .02, .34), 'hair')
        # Swept twin aero winglets + vertical endplates.
        p.slab([V(side * .93, .45, -1.90), V(side * 1.42, .66, -2.14), V(side * .93, .56, -.65)], .04, 'accent',
               normal=V(0, 1, 0), shrink=.85, back=True)
        box(p, (side * 1.40, .72, -2.04), (.05, .30, .48), 'primary', corner=.04)
        box(p, (side * 1.43, .72, -2.04), (.02, .06, .42), 'skin')
        # Recessed rear thruster cowl with cooling fins and glowing exhaust core.
        p.prism(V(side * .54, .46, -1.58), V(side * .54, .46, -2.28), .22, .25, 8, 'metal', up=Y)
        p.prism(V(side * .54, .46, -2.18), V(side * .54, .46, -2.31), .16, .18, 8, 'secondary', up=Y)
        quad(p, (side * .54, .46, -2.312), -X, Y, .26, .26, 'skin')
        for k in range(4):
            ang = k * pi / 2 + pi / 4
            box(p, (side * .54 + .24 * cos(ang), .46 + .24 * sin(ang), -2.02), (.05, .05, .44), 'secondary')
    # Rear diffuser strakes, taillight bar, and front headlamp blade.
    for x in (-.24, 0, .24):
        box(p, (x, .24, -2.06), (.04, .18, .30), 'metal')
    box(p, (0, .54, -2.04), (1.46, .08, .06), 'skin')
    box(p, (0, .42, 2.30), (1.18, .06, .06), 'eye')
    rod(p, (-.42, 1.06, -.62), (-.42, 1.48, -.78), .012, 'metal', 4)


@asset('sky_van', 'Sky Courier Van')
def sky_van(p):
    lift_pads(p, .78, (-1.50, 1.30), .26)
    box(p, (0, .26, 0), (1.90, .18, 4.40), 'secondary')
    box(p, (0, 1.18, -.35), (2.0, 1.70, 3.70), 'primary', corner=.12, bevel=.04)
    box(p, (0, .92, 1.80), (1.96, 1.16, .84), 'primary', taper=(1.0, .62), corner=.12)
    box(p, (0, 1.46, 1.58), (1.78, .52, .06), 'hair', up=V(0, 1, .75).normalized())
    for side in (-1, 1):
        quad(p, (side * 1.001, 1.38, 1.25), (0, 0, -side), Y, .56, .40, 'hair')
        # The side carries a parcel logo and a lit band.
        quad(p, (side * 1.002, 1.20, -.55), (0, 0, -side), Y, 2.40, 1.06, 'accent')
        quad(p, (side * 1.003, 1.20, -.95), (0, 0, -side), Y, .70, .70, 'skin')
        quad(p, (side * 1.004, 1.20, -.95), (0, 0, -side), Y, .70, .10, 'accent')
        quad(p, (side * 1.003, 1.36, -.05), (0, 0, -side), Y, 1.10, .14, 'eye')
        quad(p, (side * 1.003, 1.08, -.15), (0, 0, -side), Y, .90, .10, 'eye')
        box(p, (side * 1.04, .40, -.35), (.08, .14, 3.60), 'metal')
    # A roof beacon and rack, rear doors and tail lights.
    box(p, (0, 2.10, .60), (.80, .12, .30), 'metal')
    box(p, (0, 2.22, .60), (.60, .14, .22), 'eye')
    for x in (-.70, .70):
        box(p, (x, 2.08, -.60), (.06, .06, 2.40), 'metal')
    quad(p, (0, 1.15, -2.201), -X, Y, 1.80, 1.50, 'secondary')
    quad(p, (0, 1.15, -2.202), -X, Y, .03, 1.40, 'metal')
    for x in (-.88, .88):
        quad(p, (x, 1.20, -2.203), -X, Y, .10, .70, 'skin')
    box(p, (0, .70, 2.23), (1.40, .07, .04), 'eye')


@asset('sky_food_truck', 'Flying Food Truck')
def sky_food_truck(p):
    # Synty Cyber City 04.png iconic hovering cyber noodle truck: shrouded thruster nacelles,
    # armored cab with quad glowing headlights, open glowing serving bay + stools + lanterns,
    # and a giant tilted steaming ramen cup with chopsticks on the roof next to the marquee!
    for x in (-.90, .90):
        for z in (-1.75, 1.50):
            spindle(p, x, z, [(.22, 0), (.32, .10), (.34, .22), (.26, .28)], 'metal', 8)
            spindle(p, x, z, [(.20, 0), (.24, .06)], 'eye', 8)
            box(p, (x, .26, z), (.48, .18, .78), 'secondary', corner=.06)
    # Armored lower chassis frame & bumper skirt.
    box(p, (0, .32, -.20), (2.26, .24, 4.86), 'secondary', corner=.08)
    for side in (-1, 1):
        box(p, (side * 1.15, .36, -.20), (.06, .08, 4.50), 'accent')
    # Chamfered armored cab at +Z with wrap-around raked windshield, grille, quad headlights & mirrors.
    box(p, (0, 1.28, 1.76), (2.14, 1.72, 1.14), 'primary', taper=(.96, .76), corner=.14)
    box(p, (0, 1.58, 2.26), (1.88, .66, .08), 'hair', up=V(0, 1, .52).normalized())
    box(p, (0, 1.98, 1.92), (2.06, .12, .64), 'secondary', corner=.05)
    box(p, (0, .54, 2.34), (2.02, .22, .18), 'secondary', corner=.04)
    for k in range(3):
        box(p, (0, .86 + k * .08, 2.34), (1.10, .035, .04), 'metal')
    for sx in (-1, 1):
        for dy in (.74, .92):
            box(p, (sx * .78, dy, 2.34), (.36, .12, .06), 'accent')
        box(p, (sx * 1.14, 1.52, 1.96), (.14, .22, .08), 'secondary')
        rod(p, (sx * 1.04, 1.48, 1.96), (sx * 1.14, 1.48, 1.96), .02, 'metal', 4)
    # Main kitchen box with deep open serving bay on +X.
    box(p, (-.56, 1.48, -.70), (1.12, 2.12, 3.82), 'primary', corner=.06)
    box(p, (1.02, .86, -.70), (.22, .90, 3.82), 'primary', corner=.03)
    box(p, (1.02, 2.36, -.70), (.22, .32, 3.82), 'primary', corner=.03)
    box(p, (0, 2.56, -.70), (2.30, .12, 3.92), 'secondary', corner=.04)
    for z in (-2.50, 1.10):
        box(p, (1.02, 1.66, z), (.22, 1.04, .22), 'secondary')
    # Interior kitchen back wall, backlit menu screens, broth vats, stacked bowls, and glowing counter.
    quad(p, (.01, 1.75, -.70), (0, 0, -1), Y, 3.40, .92, 'hair')
    for z in (-1.65, -.65, .35):
        box(p, (.03, 1.96, z), (.04, .34, .82), 'secondary')
        quad(p, (.052, 1.96, z), (0, 0, -1), Y, .72, .26, 'eye' if z != -.65 else 'accent', ao=.22)
    box(p, (1.22, 1.32, -.70), (.42, .06, 3.44), 'skin', corner=.02)
    box(p, (1.42, 1.26, -.70), (.04, .035, 3.36), 'eye')
    # Serving counter bowls & steaming broth pots inside the hatch.
    for z in (-1.70, -.95, -.20):
        spindle(p, .54, z, [(.15, 1.35), (.17, 1.60), (.14, 1.64)], 'metal', 8)
    for z in (-1.20, -.40, .40):
        spindle(p, 1.24, z, [(.05, 1.35), (.105, 1.42)], 'skin', 6)
    # Three cantilevered counter stools tucked beneath the serving shelf.
    for z in (-1.50, -.65, .20):
        rod(p, (1.08, .78, z), (1.46, .78, z), .028, 'metal', 4)
        spindle(p, 1.46, z, [(.15, .78), (.16, .85)], 'accent', 6)
    # Corrugated awning with diagonal struts and 3 glowing cyan hanging lanterns.
    p.loft([[V(1.10, 2.48, -2.55), V(1.10, 2.48, 1.15)], [V(1.88, 2.66, -2.55), V(1.88, 2.66, 1.15)]],
           'secondary', closed=False, two_sided=True, thickness=.02)
    box(p, (1.88, 2.66, -.70), (.06, .08, 3.74), 'accent')
    for z in (-2.35, -1.25, -.15, .95):
        rod(p, (1.10, 2.26, z), (1.85, 2.64, z), .022, 'metal', 4)
    for z in (-1.95, -.70, .55):
        rod(p, (1.76, 2.62, z), (1.76, 2.44, z), .01, 'metal', 4)
        spindle(p, 1.76, z, [(.04, 2.16), (.11, 2.24), (.11, 2.36), (.04, 2.44)], 'eye', 8)
    # Roof neon marquee box ("EAT") + ICONIC GIANT FACETED RAMEN CUP & CHOPSTICKS!
    box(p, (-.10, 3.04, -1.15), (.20, .82, 2.15), 'secondary', corner=.03)
    for side in (-1, 1):
        quad(p, (-.10 + side * .102, 3.04, -1.15), (0, 0, -side), Y, 1.98, .66, 'accent', ao=.2)
    for side in (-1, 1):
        for i, char in enumerate('EAT'):
            for x0, y0, x1, y1 in FONT[char]:
                za = -1.78 + i * .56 + x0 * .115
                zb = -1.78 + i * .56 + x1 * .115
                if side > 0:
                    za, zb = -2.30 - za, -2.30 - zb
                a = V(-.10 + side * .105, 2.82 + y0 * .115, za)
                b = V(-.10 + side * .105, 2.82 + y1 * .115, zb)
                d = (b - a)
                d = d.normalized() if d.length > 1e-6 else V(0, 1, 0)
                n = V(0, d.z, -d.y) * .045
                a2, b2 = a - d * .04, b + d * .04
                ids = [p.vert(a2 - n), p.vert(b2 - n), p.vert(b2 + n), p.vert(a2 + n)]
                p.face(ids, 'hair', toward=V(side, 0, 0))
    # Giant rooftop ramen noodle cup at front of kitchen roof + twin giant chopsticks!
    cup_x, cup_z = .18, .62
    spindle(p, cup_x, cup_z, [(.38, 2.60), (.46, 2.98), (.54, 3.38), (.56, 3.48), (.50, 3.48)], 'accent', 10)
    spindle(p, cup_x, cup_z, [(.49, 2.96), (.52, 3.22)], 'skin', 10)
    spindle(p, cup_x, cup_z, [(.51, 3.44), (.02, 3.45)], 'eye', 8)
    p.prism(V(cup_x - .12, 3.32, cup_z - .05), V(cup_x + .32, 3.55, cup_z + .34), .032, .016, 5, 'secondary', up=Y)
    p.prism(V(cup_x + .06, 3.32, cup_z - .14), V(cup_x + .46, 3.55, cup_z + .22), .032, .016, 5, 'secondary', up=Y)
    # Rear twin exhaust thrusters and taillight bar.
    for sx in (-.58, .58):
        p.prism(V(sx, .86, -2.56), V(sx, .86, -2.74), .18, .20, 8, 'metal', up=Y)
        quad(p, (sx, .86, -2.742), -X, Y, .24, .24, 'eye', ao=.2)
    box(p, (0, 1.30, -2.63), (1.84, .10, .05), 'accent')


@asset('sky_traffic_stream', 'Distant Sky Traffic Stream')
def sky_traffic(p):
    # Two lanes run along X. Cars in the +Z lane show red tails, the -Z lane shows white heads.
    cars = ((-10.5, .9, 1, .0), (-5.0, .9, 1, .25), (1.5, .9, 1, .10), (7.5, .9, 1, .35),
            (-8.0, -.9, -1, .40), (-1.5, -.9, -1, .05), (4.5, -.9, -1, .30), (10.0, -.9, -1, .15))
    for x, z, heading, lift in cars:
        y = .40 + lift
        box(p, (x, y, z), (1.80, .28, .70), 'primary', corner=.10)
        box(p, (x - heading * .15, y + .24, z), (.80, .22, .56), 'hair')
        # A light trail streams behind each car: warm tails in one lane, pale heads in the other.
        box(p, (x - heading * 2.10, y, z), (2.40, .05, .05), 'eye' if heading > 0 else 'skin')
        box(p, (x + heading * .91, y, z), (.04, .08, .50), 'skin' if heading > 0 else 'eye')
    # Lane beacons float at both ends.
    for x in (-12.0, 12.0):
        box(p, (x, .60, 0), (.16, 1.20, .16), 'metal')
        box(p, (x, 1.25, 0), (.30, .14, .30), 'accent')


# ---- Trim kit ---------------------------------------------------------------------------------

@asset('trim_wall_liner', 'Panelled Wall Liner')
def wall_liner(p):
    W, H = 4.0, 2.60
    box(p, (0, H / 2, .02), (W, H, .04), 'secondary')
    # Raised bevelled panels in three bays, split by seams, under a trim strip.
    for x in (-1.34, 0, 1.34):
        p.plate(V(x, 1.02, .04), Z, Y, 1.24, 1.70, .03, 'primary', corner=.08, shrink=.95)
        p.plate(V(x, 2.20, .04), Z, Y, 1.24, .42, .02, 'primary', corner=.04, shrink=.95)
    for x in (-.67, .67):
        front(p, x, H / 2, .041, .04, H - .10, 'hair')
    box(p, (0, 1.95, .06), (W, .06, .04), 'metal')
    # A conduit with brackets, a junction box, a vent grille, and a lit base strip.
    for y in (2.48, 2.38):
        p.prism(V(-W / 2, y, .10), V(W / 2, y, .10), .035, .035, 5, 'metal', up=Y, cap_start=False, cap_end=False)
    for x in (-1.6, 0, 1.6):
        box(p, (x, 2.43, .08), (.08, .20, .08), 'secondary')
    box(p, (1.34, 1.38, .09), (.36, .44, .10), 'accent')
    front(p, 1.34, 1.46, .141, .12, .06, 'eye')
    p.prism(V(1.34, 1.60, .09), V(1.34, 2.38, .09), .025, .025, 4, 'metal', up=Z)
    for k in range(5):
        box(p, (-1.34, .62 + k * .10, .065), (.80, .04, .03), 'hair')
    box(p, (0, .05, .06), (W, .10, .04), 'metal')
    front(p, 0, .05, .081, W - .10, .03, 'eye')


@asset('trim_duct_panel', 'Exposed Duct Wall Panel')
def duct_panel(p):
    W, H = 2.0, 2.60
    box(p, (0, H / 2, .02), (W, H, .04), 'secondary')
    p.plate(V(0, .70, .04), Z, Y, 1.90, 1.20, .02, 'primary', corner=.06, shrink=.96)
    # A square duct with flanges runs across the top. A round pipe drops down one side.
    box(p, (0, 2.05, .24), (W, .48, .40), 'metal', corner=.03)
    for x in (-.70, .70):
        box(p, (x, 2.05, .24), (.07, .56, .46), 'secondary')
    p.plate(V(0, 2.05, .44), Z, Y, .40, .30, .01, 'hair', shrink=.9)
    p.prism(V(.78, .10, .16), V(.78, 1.81, .16), .10, .10, 6, 'accent', up=Z)
    for y in (.50, 1.30):
        p.prism(V(.78, y, .16), V(.78, y + .06, .16), .12, .12, 6, 'metal', up=Z)
    # A fan grille, a breaker box with a lit status bar, and hazard marks.
    p.plate(V(-.45, 1.05, .05), Z, Y, .56, .56, .04, 'metal', corner=.26, shrink=.9)
    for k in (-1, 0, 1):
        stroke(p, (-.45 - .20, 1.05 + k * .12), (-.45 + .20, 1.05 + k * .12), .04, .095, 'hair')
    box(p, (.20, .95, .10), (.32, .50, .12), 'primary')
    front(p, .20, 1.12, .161, .20, .05, 'eye')
    for k in range(4):
        stroke(p, (-.90 + k * .22, .18), (-.78 + k * .22, .32), .06, .062, 'accent')


@asset('trim_door_bevel', 'Bevelled Slide Door')
def door_bevel(p):
    W, H, D = 1.70, 2.50, .24
    outer = [V(x, y, 0) for x, y in ((-W / 2, 0), (W / 2, 0), (W / 2, H - .30), (W / 2 - .30, H),
                                      (-W / 2 + .30, H), (-W / 2, H - .30))]
    inner = [V(x, y, 0) for x, y in ((-.55, .04), (.55, .04), (.55, 1.95), (.35, 2.15), (-.35, 2.15), (-.55, 1.95))]
    frame_band(p, outer, inner, D, 'metal')
    # Two leaves meet on a lit seam. Each has a chamfered window.
    for side in (-1, 1):
        x = side * .28
        box(p, (x, 1.07, .08), (.54, 2.06, .06), 'primary')
        p.plate(V(x, 1.60, .11), Z, Y, .28, .40, .01, 'hair', corner=.08, shrink=.95)
        front(p, x, .40, .111, .44, .10, 'accent')
    front(p, 0, 1.07, .112, .03, 2.0, 'eye')
    box(p, (0, H - .10, D + .02), (.90, .08, .05), 'eye')
    box(p, (.72, 1.20, D + .04), (.14, .26, .06), 'secondary')
    front(p, .72, 1.25, D + .071, .09, .10, 'eye')
    for k in range(4):
        stroke(p, (-.80 + k * .45, .02), (-.62 + k * .45, .12), .05, D + .001, 'accent')


@asset('trim_airlock', 'Octagonal Airlock Door')
def airlock(p):
    R, CY, D = 1.30, 1.38, .24
    outer = octagon(0, CY, R, R)
    inner = octagon(0, CY, R * .74, R * .74)
    frame_band(p, outer, inner, D, 'metal')
    # A base plinth carries the frame. Two leaves meet on a lit seam.
    box(p, (0, .05, .16), (2.10, .10, .32), 'secondary')
    for side in (-1, 1):
        half = [q for q in inner if q.x * side >= -1e-6]
        half = sorted(half, key=lambda q: atan2(q.y - CY, q.x * side))
        pts = [V(0, CY - R * .74 * sin(3 * pi / 8), .06), *(V(q.x, q.y, .06) for q in half),
               V(0, CY + R * .74 * sin(3 * pi / 8), .06)]
        pts = [V(q.x * .985 + side * .01, q.y, q.z) for q in pts]
        if side < 0:
            pts = list(reversed(pts))
        p.slab(pts, .05, 'primary', normal=Z, shrink=.94, back=True)
    front(p, 0, CY, .12, .04, R * 1.40, 'eye')
    # Hazard chevrons on the frame, a beacon, and a hand wheel.
    for k in range(8):
        a = pi / 8 + k * pi / 4 + pi / 8
        c = V(R * .87 * cos(a), CY + R * .87 * sin(a), D + .002)
        t = V(-sin(a), cos(a), 0)
        stroke(p, (c.x - t.x * .10, c.y - t.y * .10), (c.x + t.x * .10, c.y + t.y * .10), .10, D + .002,
               'accent' if k % 2 else 'skin')
    box(p, (0, CY + R + .10, .14), (.36, .16, .16), 'secondary')
    box(p, (0, CY + R + .10, .23), (.26, .10, .03), 'eye')
    p.prism(V(-.40, CY - .10, .11), V(-.40, CY - .10, .18), .18, .18, 8, 'metal', up=Y)
    p.prism(V(-.40, CY - .10, .18), V(-.40, CY - .10, .20), .06, .06, 6, 'accent', up=Y)


@asset('trim_grate_stair', 'Grated Stair with Lit Treads')
def grate_stair(p):
    W, RISE, STEPS = 1.40, 2.80, 10
    run = 3.0 / STEPS
    # The flight rises along -Z from Z = +1.5 to a landing at Z = -1.5 .. -2.5.
    for i in range(STEPS):
        top = (i + 1) * RISE / STEPS
        z = 1.5 - (i + .5) * run
        box(p, (0, top - .03, z), (W - .12, .06, run + .02), 'metal')
        box(p, (0, top - .015, z + run / 2 - .03), (W - .16, .03, .04), 'eye')
    box(p, (0, RISE - .06, -2.0), (W, .12, 1.0), 'metal')
    box(p, (0, RISE - .01, -1.52), (W - .16, .02, .04), 'eye')
    for side in (-1, 1):
        x = side * W / 2
        p.prism(V(x, .00, 1.55), V(x, RISE - .02, -1.52), .07, .07, 4, 'secondary', up=X)
        # Posts and a rail at 0.95 m above the treads.
        for t in (0.0, .5, 1.0):
            base = V(x, t * RISE, 1.5 - t * 3.0)
            rod(p, base, base + Y * .95, .025, 'metal', 4)
        p.prism(V(x, .95, 1.5), V(x, RISE + .95, -1.5), .03, .03, 4, 'accent', up=X)
        rod(p, V(x, RISE + .95, -1.5), V(x, RISE + .95, -2.5), .03, 'accent', 4)
        rod(p, V(x, RISE, -2.5), V(x, RISE + .95, -2.5), .025, 'metal', 4)
    # The landing posts stand on the ground.
    for x in (-W / 2 + .05, W / 2 - .05):
        box(p, (x, (RISE - .12) / 2, -2.45), (.10, RISE - .12, .10), 'secondary')


@asset('tram_cabin_trim', 'Tram Cabin Trim')
def tram_cabin_trim(p):
    # Interior dressing for the Floodline tram car. Put it at the tram position, 0.345 m higher,
    # with the same turn. The pieces are symmetric so the build keeps them on the tram frame.
    for side in (-1, 1):
        z = side * 1.135
        # Ad cards run above the windows. Each card has a lit title and a picture block.
        for i, x in enumerate((-2.80, -.90, .90, 2.80)):
            role = ('accent', 'skin', 'accent', 'skin')[i if side > 0 else 3 - i]
            quad(p, (x, 2.385, z), (side, 0, 0), Y, 1.30, .26, 'secondary')
            quad(p, (x - .30, 2.385, z - side * .002), (side, 0, 0), Y, .54, .18, role)
            quad(p, (x + .30, 2.40, z - side * .002), (side, 0, 0), Y, .50, .06, 'eye')
        # Panel seams, a kick strip, and window reflections. The +Z side keeps its two door
        # openings (X = -2.40 to -1.20 and +1.20 to +2.40) clear.
        bays = ((-4.0, -2.40), (-1.20, 1.20), (2.40, 4.0)) if side > 0 else ((-4.0, 4.0),)
        for x0, x1 in bays:
            x0, x1 = max(x0, -3.90), min(x1, 3.90)
            quad(p, ((x0 + x1) / 2, .40, z), (side, 0, 0), Y, x1 - x0, .05, 'eye')
        for x in (-3.55, -1.80, 0, 1.80, 3.55):
            if side < 0 or not any(a - .1 < x < b + .1 for a, b in ((-2.40, -1.20), (1.20, 2.40))):
                quad(p, (x, .72, z), (side, 0, 0), Y, .03, .70, 'hair')
                quad(p, (x * .9, 1.70, z - side * .004), (side, 0, 0), V(.45, 1, 0).normalized(), .07, .90, 'metal')
    # Each end wall carries a route map screen and a lit door frame.
    for end in (-1, 1):
        x = end * 3.79
        quad(p, (x, 2.10, 0), (0, 0, end), Y, 1.30, .36, 'secondary')
        for k in range(5):
            quad(p, (x - end * .002, 2.10, -.50 + k * .25), (0, 0, end), Y, .08, .08, 'eye' if k != 2 else 'accent')
        quad(p, (x - end * .002, 2.10, 0), (0, 0, end), Y, 1.10, .02, 'skin')
        for z in (-.55, .55):
            quad(p, (x, 1.20, z), (0, 0, end), Y, .04, 1.60, 'eye')
    # Two lit aisle strips mark the floor.
    for z in (-.40, .40):
        quad(p, (0, .345, z), X, -Z, 7.40, .04, 'eye')

"""Sim streetscape: facade families, cornices, roof clutter and a low skyline row. Units are metres.
Front is +Z.

Facade families. Each family repeats the brick apartment set (props_environment_sim_towers.py)
with its own palette and, for some, a surface pattern. The pieces keep the axes, heights and
joins of the brick set, so a family piece swaps in for the brick piece at the same placement:

    upper, upper_shutter, upper_ac, upper_awning, balcony, rear, corner_upper   (storeys)
    cornice, cornice_corner                                                     (parapets)

The IDs are prop_sim_env_<family>_<piece>. The families are five painted renders (sage, sky,
butter, coral, slate), a dark brick, a timber cladding with board seams and a white tile with
grout lines. The red brick family keeps the existing IDs and adds
prop_sim_env_brick_upper_shutter, prop_sim_env_brick_cornice and
prop_sim_env_brick_cornice_corner.

The two office families (glass, concrete) repeat the stone office set with a glass-and-steel and
a concrete panel palette: prop_sim_env_<family>_office_<piece>.

Shutter storey. Shutters on both windows, a drainpipe at X = +0.94 and a window box.

Cornice. It replaces a brick parapet on the top storey. A frieze band, a row of four brackets,
a cornice that projects 0.32 m past the wall face, and a parapet with a coping. It is 0.88 m high.
The crest stands on the coping of a cornice bay (Y = 0.88 above the cornice base) at the middle
of a facade.

Roof clutter stands on a roof field at the field top (0.16 m above the field base): a packaged
HVAC unit with a duct, an antenna mast with a dish, a vent stack group and a sign frame. A roof
railing bay is 2 m long and stands on a coping.

Low skyline row. A 12 m row of four short city blocks, 5.6 to 8.6 m high, with cornices, window
rows and shopfronts. A 1 m pavement strip in front ends at Z = 1: put that line on the layout
edge. Use the row at the layout edges that face the overview camera, so the edge closes the
street view and does not hide the layout. Two colourways.
"""

from math import cos, sin

from polykit import V, X, Y, Z
from props_environment_sim_civic_life import _box, _post, _rod
from props_environment_sim_parity import prop_sim_env_brick_upper_ac, prop_sim_env_brick_upper_awning
from props_environment_sim_towers import (
    P, _brick_upper, _corner, prop_sim_env_brick_balcony, prop_sim_env_brick_rear, prop_sim_env_brick_upper,
    prop_sim_env_office_corner_base, prop_sim_env_office_corner_upper, prop_sim_env_office_cornice,
    prop_sim_env_office_cornice_corner, prop_sim_env_office_entry, prop_sim_env_office_base,
    prop_sim_env_office_upper)

WALL = 0.1  # The storey wall face is at Z = 0.1.


def _quad(p, points, region, toward, ao=0.0):
    p.face([p.vert(V(*point)) for point in points], region, toward=V(*toward), ao=ao)


# ---- Surface patterns ------------------------------------------------------------------------

def _seams(p, x0, x1, heights, region='primary', ao=-0.22, size=0.025):
    """Horizontal seams 5 mm proud of the wall face, outside the window band."""
    for y in heights:
        _box(p, x0, x1, y - size / 2, y + size / 2, WALL - 0.01, WALL + 0.005, region, ao=ao,
             cap_start=False, cap_end=False)


def _timber(p, x0, x1):
    _seams(p, x0, x1, (0.38, 0.62, 0.84, 2.6, 2.8), ao=-0.26)


def _tile(p, x0, x1):
    _seams(p, x0, x1, (0.42, 0.7, 2.64), region='skin', ao=-0.1, size=0.02)
    for x in (x0 + 0.02, x1 - 0.02):
        _box(p, x - 0.012, x + 0.012, 0.158, P, WALL - 0.01, WALL + 0.005, 'skin', ao=-0.1,
             cap_start=False, cap_end=False)


PATTERNS = {'timber': _timber, 'tile': _tile}


# ---- Facade dressing ---------------------------------------------------------------------

def _shutters(p, c):
    """A pair of louvred shutters beside the window at X = c. The window is 0.64 m wide."""
    for side in (-1, 1):
        x = c + side * 0.42
        p.plate(V(x, 1.65, WALL), Z, Y, 0.16, 1.34, 0.025, 'accent', shrink=0.9, ao=0.02)
        for y in (1.25, 2.05):
            _box(p, x - 0.06, x + 0.06, y - 0.012, y + 0.012, WALL + 0.02, WALL + 0.032, 'skin', ao=0.04,
                 cap_start=False)


def _drainpipe(p, x):
    # The pipe stands 0.1 m off the wall, clear of the shutters. The brackets are above and below them.
    _post(p, x, WALL + 0.1, 0, P, 0.035, 0.035, 6, 'metal', cap_start=False, cap_end=False)
    for y in (0.6, 2.62):
        _box(p, x - 0.05, x + 0.05, y - 0.03, y + 0.03, WALL, WALL + 0.14, 'secondary')


def prop_sim_env_brick_upper_shutter(p):
    # A brick storey with shutters on both windows, a drainpipe and a window box.
    prop_sim_env_brick_upper(p)
    for c in (-0.5, 0.5):
        _shutters(p, c)
    _drainpipe(p, 0.94)


# ---- Cornice ------------------------------------------------------------------------------

def _cornice(p, x0, x1):
    _box(p, x0, x1, 0, 0.1, -0.1, WALL + 0.04, 'skin', ao=-0.02, cap_start=False)
    _box(p, x0, x1, 0.1, 0.88, -0.1, WALL, 'primary', cap_start=False)
    n = max(1, round((x1 - x0) / 0.5))
    for i in range(n):
        x = x0 + (x1 - x0) * (i + 0.5) / n
        p.box((x, 0.23, WALL + 0.08), (0.1, 0.26, 0.12), 'skin', taper=(1, 2.2), ao=0.04, cap_start=False)
    _box(p, x0, x1, 0.36, 0.44, -0.1, WALL + 0.2, 'skin', ao=0.02)
    _box(p, x0, x1, 0.44, 0.56, -0.1, WALL + 0.32, 'skin', ao=0.08)
    _box(p, x0, x1, 0.8, 0.88, -0.12, WALL + 0.06, 'skin', ao=0.1)


def prop_sim_env_brick_cornice(p):
    _cornice(p, -1, 1)


def prop_sim_env_brick_cornice_corner(p):
    _corner(p, _cornice, 0.2, 0.36, 'primary')
    _box(p, -1.0 - 0.32, -0.8, 0.36, 0.56, -1.0 - 0.32, -0.8, 'skin', ao=0.08)
    _box(p, -1.06, -0.74, 0.56, 0.88, -1.06, -0.74, 'primary', cap_start=False)
    _box(p, -1.06, -0.74, 0.8, 0.88, -1.06, -0.74, 'skin', ao=0.1, cap_start=False)


def prop_sim_env_parapet_crest(p):
    # A stepped name panel on the coping at the middle of a facade, with a plaque and two urns.
    _box(p, -0.9, 0.9, 0, 0.32, -0.08, 0.08, 'skin', ao=0.04, cap_start=False)
    _box(p, -0.5, 0.5, 0.32, 0.62, -0.08, 0.08, 'skin', ao=0.06, cap_start=False)
    _box(p, -0.56, 0.56, 0.62, 0.7, -0.11, 0.11, 'skin', ao=0.12, cap_start=False)
    p.plate(V(0, 0.4, 0.08), Z, Y, 0.72, 0.34, 0.02, 'accent', shrink=0.86, ao=0.04)
    for x in (-0.8, 0.8):
        p.lathe([(0.05, 0.32), (0.09, 0.4), (0.06, 0.5), (0.02, 0.56)], 6, 'skin', center=(x, 0, 0),
                cap_end=True, ao=0.1)


def prop_sim_env_roof_railing(p):
    # A 2 m steel guard rail bay on a coping. Posts at X = -1 and 0.
    for x in (-0.98, 0.0):
        _post(p, x, 0, 0, 1.0, 0.025, 0.025, 4, 'metal', cap_start=False)
    for y in (0.5, 1.0):
        _box(p, -1, 1, y - 0.02, y + 0.02, -0.02, 0.02, 'metal', cap_start=False, cap_end=False)


# ---- Roof clutter ---------------------------------------------------------------------------

def prop_sim_env_roof_hvac(p):
    # A packaged rooftop unit on rails. A fan grille on top, louvres at +Z and a duct with an elbow.
    for z in (-0.4, 0.4):
        _box(p, -0.85, 0.85, 0, 0.1, z - 0.05, z + 0.05, 'secondary', cap_start=False)
    _box(p, -0.8, 0.8, 0.1, 0.95, -0.5, 0.5, 'skin', ao=0.02, cap_start=False)
    _box(p, -0.82, 0.82, 0.95, 1.0, -0.52, 0.52, 'metal', ao=0.06, cap_start=False)
    p.lathe([(0.3, 1.0), (0.3, 1.1)], 8, 'secondary', center=(0.35, 0, 0), cap_end=True, ao=-0.1)
    for i in range(4):
        y = 0.28 + 0.15 * i
        _box(p, -0.7, 0.2, y, y + 0.05, 0.5, 0.53, 'metal', ao=-0.1, cap_start=False)
    _box(p, -0.62, -0.18, 0.4, 0.8, -0.95, -0.5, 'metal', cap_start=False)
    _box(p, -0.62, -0.18, 0.4, 0.84, -1.35, -0.95, 'metal', ao=-0.04, cap_start=False)


def prop_sim_env_roof_antenna(p):
    # A guyed mast with three cross arms and a dish on a short stand.
    _box(p, -0.25, 0.25, 0, 0.12, -0.25, 0.25, 'secondary', cap_start=False)
    _post(p, 0, 0, 0.12, 3.4, 0.05, 0.03, 4, 'metal', cap_start=False)
    for y, w in ((2.2, 0.9), (2.7, 0.7), (3.15, 0.5)):
        _box(p, -w / 2, w / 2, y - 0.02, y + 0.02, -0.02, 0.02, 'metal')
    for a in (0.6, 2.7, 4.8):
        _rod(p, (0, 2.0, 0), (1.1 * cos(a), 0.02, 1.1 * sin(a)), 0.01, 3, 'secondary', cap_start=False,
             cap_end=False)
    _post(p, 0.9, 0.5, 0, 0.6, 0.04, 0.04, 4, 'metal', cap_start=False)
    dish = V(0.3, 0.6, 1).normalized()
    p.prism(V(0.9, 0.75, 0.5) - dish * 0.04, V(0.9, 0.75, 0.5) + dish * 0.12, 0.34, 0.2, 8, 'skin', up=Y)
    _rod(p, (0.9, 0.75, 0.5), V(0.9, 0.75, 0.5) + dish * 0.42, 0.012, 3, 'metal', cap_start=False)


def prop_sim_env_roof_vents(p):
    # A group of vent stacks: two cowled pipes and a turbine vent on a curb.
    _box(p, -0.5, 0.5, 0, 0.12, -0.35, 0.35, 'secondary', cap_start=False)
    for x, h in ((-0.3, 0.9), (-0.05, 0.65)):
        _post(p, x, -0.1, 0.12, h, 0.07, 0.07, 6, 'metal', cap_start=False)
        p.lathe([(0.12, h), (0.12, h + 0.06), (0.02, h + 0.14)], 6, 'skin', center=(x, 0, -0.1), cap_start=True,
                cap_end=True)
    p.lathe([(0.14, 0.12), (0.14, 0.3), (0.2, 0.36), (0.2, 0.52), (0.04, 0.62)], 8, 'metal', center=(0.28, 0, 0.1),
            cap_end=True, ao=0.04)


def prop_sim_env_roof_sign_frame(p):
    # A steel frame on the roof carries a 3.2 x 1.4 m painted sign that faces +Z.
    for x in (-1.3, 1.3):
        _box(p, x - 0.05, x + 0.05, 0, 2.6, -0.05, 0.05, 'metal', cap_start=False)
        _box(p, x - 0.05, x + 0.05, 0, 1.6, -0.85, -0.75, 'metal', cap_start=False)
        _rod(p, (x, 0.1, -0.8), (x, 1.5, -0.04), 0.025, 4, 'metal', cap_start=False, cap_end=False)
        _box(p, x - 0.06, x + 0.06, 1.6, 1.66, -0.85, 0.05, 'metal')
    _box(p, -1.6, 1.6, 1.3, 2.7, 0.05, 0.13, 'skin', ao=0.04)
    p.plate(V(0, 2.0, 0.13), Z, Y, 3.0, 1.2, 0.012, 'accent', shrink=0.98)
    p.plate(V(-0.95, 2.0, 0.142), Z, Y, 0.8, 0.8, 0.012, 'primary', shrink=0.9)
    for y, w in ((2.2, 1.5), (1.86, 1.1)):
        p.plate(V(0.45, y, 0.142), Z, Y, w, 0.18, 0.01, 'eye', shrink=0.92)


# ---- Low skyline row -------------------------------------------------------------------------

def _low_block(p, x0, x1, z1, height, body, trim, depth=4.0, rows=None):
    """A short city block. The front at Z = z1 has a recessed shopfront and rows of recessed windows
    with light reveals, sills and mullions, under a projecting cornice. The back has flat window rows."""
    z0 = z1 - depth
    f = z1

    def quad(points, region, toward, ao=0.0):
        _quad(p, points, region, toward, ao=ao)

    # The shell: both ends, the roof and the back. The front is built from bands and piers below.
    for x, side in ((x0, -1), (x1, 1)):
        quad([(x, 0, z0), (x, 0, z1), (x, height, z1), (x, height, z0)], body, (side, 0, 0))
    quad([(x0, height, z0), (x1, height, z0), (x1, height, z1), (x0, height, z1)], body, Y, ao=0.06)
    quad([(x0, 0, z0), (x1, 0, z0), (x1, height, z0), (x0, height, z0)], body, -Z)
    _box(p, x0 - 0.06, x1 + 0.06, height - 0.12, height + 0.22, z0 - 0.06, z1 + 0.26, trim, ao=0.08)
    quad([(x0, height - 0.46, f + 0.006), (x1, height - 0.46, f + 0.006), (x1, height - 0.3, f + 0.006),
          (x0, height - 0.3, f + 0.006)], trim, Z, ao=0.04)

    # The shopfront: two piers, a header and a 0.22 m deep opening with glass, a stall riser and a door.
    a, b, top, inset = x0 + 0.3, x1 - 0.3, 2.5, 0.22
    quad([(x0, 0, f), (a, 0, f), (a, top, f), (x0, top, f)], body, Z)
    quad([(b, 0, f), (x1, 0, f), (x1, top, f), (b, top, f)], body, Z)
    quad([(x0, top, f), (x1, top, f), (x1, 3.2, f), (x0, 3.2, f)], body, Z)
    quad([(a, 0, f - inset), (a, 0, f), (a, top, f), (a, top, f - inset)], trim, X, ao=-0.12)
    quad([(b, 0, f), (b, 0, f - inset), (b, top, f - inset), (b, top, f)], trim, -X, ao=-0.12)
    quad([(a, top, f), (b, top, f), (b, top, f - inset), (a, top, f - inset)], trim, -Y, ao=-0.16)
    g = f - inset
    quad([(a, 0.5, g), (b, 0.5, g), (b, top, g), (a, top, g)], 'eye', Z, ao=-0.1)
    quad([(a, 0, g), (b, 0, g), (b, 0.5, g), (a, 0.5, g)], 'secondary', Z, ao=-0.08)
    c = (a + b) / 2
    quad([(c - 0.42, 0.02, g + 0.006), (c + 0.42, 0.02, g + 0.006), (c + 0.42, 2.2, g + 0.006),
          (c - 0.42, 2.2, g + 0.006)], 'secondary', Z, ao=-0.12)
    for m in ((a + c - 0.42) / 2, (b + c + 0.42) / 2):
        quad([(m - 0.03, 0.5, g + 0.004), (m + 0.03, 0.5, g + 0.004), (m + 0.03, top, g + 0.004),
              (m - 0.03, top, g + 0.004)], trim, Z)
    _box(p, x0 + 0.1, x1 - 0.1, 2.52, 2.72, z1, z1 + 0.5, 'secondary', ao=0.04, cap_start=False, taper=(1, 0.9))
    quad([(x0 + 0.3, 2.82, f + 0.012), (x1 - 0.3, 2.82, f + 0.012), (x1 - 0.3, 3.12, f + 0.012),
          (x0 + 0.3, 3.12, f + 0.012)], trim, Z, ao=0.1)

    # Upper storeys: full-width bands between the window rows and piers between the windows.
    rows = int((height - 3.2) / 2.6) + 1 if rows is None else rows
    n = 2
    half = 0.32
    deep = 0.16
    centres = [x0 + (x1 - x0) * (i + 0.5) / n for i in range(n)]
    y_prev = 3.2
    for r in range(rows):
        y = 3.4 + 2.6 * r
        y1 = y + 1.4
        quad([(x0, y_prev, f), (x1, y_prev, f), (x1, y, f), (x0, y, f)], body, Z)
        edges = [x0] + [e for cx in centres for e in (cx - half, cx + half)] + [x1]
        for e0, e1 in zip(edges[0::2], edges[1::2]):
            quad([(e0, y, f), (e1, y, f), (e1, y1, f), (e0, y1, f)], body, Z)
        for cx in centres:
            l, rr = cx - half, cx + half
            quad([(l, y, f - deep), (l, y, f), (l, y1, f), (l, y1, f - deep)], trim, X, ao=-0.14)
            quad([(rr, y, f), (rr, y, f - deep), (rr, y1, f - deep), (rr, y1, f)], trim, -X, ao=-0.14)
            quad([(l, y1, f), (rr, y1, f), (rr, y1, f - deep), (l, y1, f - deep)], trim, -Y, ao=-0.18)
            quad([(l, y, f - deep), (rr, y, f - deep), (rr, y, f), (l, y, f)], trim, Y, ao=0.04)
            quad([(l, y, f - deep), (rr, y, f - deep), (rr, y1, f - deep), (l, y1, f - deep)], 'eye', Z, ao=-0.08)
            quad([(cx - 0.025, y, f - deep + 0.004), (cx + 0.025, y, f - deep + 0.004), (cx + 0.025, y1, f - deep + 0.004),
                  (cx - 0.025, y1, f - deep + 0.004)], trim, Z)
            # A projecting sill: its top and its front face.
            quad([(l - 0.06, y, f), (rr + 0.06, y, f), (rr + 0.06, y, f + 0.09), (l - 0.06, y, f + 0.09)], trim, Y, ao=0.1)
            quad([(l - 0.06, y - 0.08, f + 0.09), (rr + 0.06, y - 0.08, f + 0.09), (rr + 0.06, y, f + 0.09),
                  (l - 0.06, y, f + 0.09)], trim, Z, ao=0.02)
        y_prev = y1
        # The back faces the overview camera, so it has flat window rows.
        bk = z0 - 0.012
        for cx in centres:
            quad([(cx + half, y, bk), (cx - half, y, bk), (cx - half, y1, bk), (cx + half, y1, bk)], 'eye', -Z)
    quad([(x0, y_prev, f), (x1, y_prev, f), (x1, height, f), (x0, height, f)], body, Z)


def _low_row(p, bodies):
    spans = ((-6, -3.1), (-3.1, -0.3), (-0.3, 2.9), (2.9, 6))
    heights = (6.6, 8.6, 5.6, 7.6)
    fronts = (0.5, 0.2, 0.6, 0.35)
    for (x0, x1), h, z1, body in zip(spans, heights, fronts, bodies):
        _low_block(p, x0, x1, z1, h, body, 'skin')
    # A pavement strip runs in front of the blocks to Z = 1, where the row meets the layout edge.
    _box(p, -6.06, 6.06, 0, 0.155, -0.2, 1.0, 'skin', ao=-0.14, cap_start=False)
    _box(p, -5.4, -4.4, 6.6, 7.6, -2.6, -1.6, 'secondary', cap_start=False)
    _box(p, 3.6, 5.0, 7.6, 8.2, -2.6, -1.6, 'secondary', cap_start=False)


def prop_sim_env_skyline_low(p):
    _low_row(p, ('primary', 'hair', 'metal', 'accent'))


def prop_sim_env_skyline_low_b(p):
    _low_row(p, ('metal', 'accent', 'primary', 'hair'))


# ---- Families -------------------------------------------------------------------------------

BRICK_FAMILIES = {
    'sage': ('Sage Render', None),
    'sky': ('Sky Render', None),
    'butter': ('Butter Render', None),
    'coral': ('Coral Render', None),
    'slate': ('Slate Render', None),
    'darkbrick': ('Dark Brick', None),
    'timber': ('Timber Clad', 'timber'),
    'tile': ('White Tile', 'tile'),
}

OFFICE_FAMILIES = {
    'glass': 'Glass and Steel',
    'concrete': 'Concrete Panel',
}


def _named(name, build):
    build.__name__ = name
    build.__qualname__ = name
    return build


def _bay(pattern):
    def bay(p, x0, x1):
        _brick_upper(p, x0, x1)
        if pattern:
            PATTERNS[pattern](p, x0, x1)
    return bay


def _brick_family(family, label, pattern):
    lines = PATTERNS.get(pattern, lambda p, x0, x1: None)

    def storey(base):
        def build(p):
            base(p)
            lines(p, -1, 1)
        return build

    def corner_upper(p):
        _corner(p, _bay(pattern), 0.2, P, 'primary', band=(0.158, 'skin'))
        for i in range(4):
            y = 0.40 + 0.62 * i
            long = 0.42 if i % 2 else 0.28
            p.box((-1 + long / 2, y, -1.0), (long, 0.30, 0.06), 'skin', cap_start=False)
            p.box((-1.0, y, -1 + (0.28 if i % 2 else 0.42) / 2), (0.06, 0.30, 0.28 if i % 2 else 0.42),
                  'skin', cap_start=False)

    prefix = f'prop_sim_env_{family}_'
    return [
        (_named(prefix + 'upper', storey(prop_sim_env_brick_upper)), f'{label} Storey'),
        (_named(prefix + 'upper_shutter', storey(prop_sim_env_brick_upper_shutter)), f'{label} Storey with Shutters'),
        (_named(prefix + 'upper_ac', storey(prop_sim_env_brick_upper_ac)), f'{label} Storey with Window AC'),
        (_named(prefix + 'upper_awning', storey(prop_sim_env_brick_upper_awning)), f'{label} Storey with Awnings'),
        (_named(prefix + 'balcony', _copy(prop_sim_env_brick_balcony)), f'{label} Balcony Storey'),
        (_named(prefix + 'rear', storey(prop_sim_env_brick_rear)), f'{label} Service Storey'),
        (_named(prefix + 'corner_upper', corner_upper), f'{label} Corner Storey'),
        (_named(prefix + 'cornice', lambda p: _cornice(p, -1, 1)), f'{label} Cornice'),
        (_named(prefix + 'cornice_corner', lambda p: prop_sim_env_brick_cornice_corner(p)), f'{label} Cornice Corner'),
    ]


def _copy(base):
    def build(p):
        base(p)
    return build


def _office_family(family, label):
    prefix = f'prop_sim_env_{family}_office_'
    pieces = (('upper', prop_sim_env_office_upper, 'Storey'), ('corner_upper', prop_sim_env_office_corner_upper, 'Corner Storey'),
              ('base', prop_sim_env_office_base, 'Base'), ('corner_base', prop_sim_env_office_corner_base, 'Corner Base'),
              ('entry', prop_sim_env_office_entry, 'Entry'), ('cornice', prop_sim_env_office_cornice, 'Cornice'),
              ('cornice_corner', prop_sim_env_office_cornice_corner, 'Cornice Corner'))
    out = []
    return [(_named(prefix + piece, _copy(base)), f'{label} Office {name}') for piece, base, name in pieces]


FAMILY_PROPS = [entry for family, (label, pattern) in BRICK_FAMILIES.items()
                for entry in _brick_family(family, label, pattern)]
FAMILY_PROPS += [entry for family, label in OFFICE_FAMILIES.items() for entry in _office_family(family, label)]

ENVIRONMENT_PROPS = [
    (prop_sim_env_brick_upper_shutter, 'Brick Storey with Shutters'),
    (prop_sim_env_brick_cornice, 'Brick Bracketed Cornice'),
    (prop_sim_env_brick_cornice_corner, 'Brick Bracketed Cornice Corner'),
    (prop_sim_env_parapet_crest, 'Stepped Parapet Crest'),
    (prop_sim_env_roof_railing, 'Roof Guard Rail'),
    (prop_sim_env_roof_hvac, 'Rooftop HVAC Unit'),
    (prop_sim_env_roof_antenna, 'Roof Antenna Mast and Dish'),
    (prop_sim_env_roof_vents, 'Roof Vent Stacks'),
    (prop_sim_env_roof_sign_frame, 'Rooftop Sign Frame'),
    (prop_sim_env_skyline_low, 'Low Skyline Row'),
    (prop_sim_env_skyline_low_b, 'Low Skyline Row B'),
    *FAMILY_PROPS,
]

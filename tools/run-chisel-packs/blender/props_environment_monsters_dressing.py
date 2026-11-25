"""Dense dressing, rock detail, carved masonry and the canyon temple front for run-chisel-monsters.

Units are metres, Y up. The build moves each prop so that its lowest point is at Y = 0 and
centres it on X and Z. The notes below give the native frame before that move.

- Floor dressing (bones, remains, weapons, coins, books, candles, stores, rubble, puddles, roots,
  moss, boulders and stalagmites) stands on Y = 0 and fills about 1.2 to 2.4 m across.
- Wall dressing faces +Z with its back at Z = 0: strata ledges, shackle walls, tapestries, webs,
  friezes, rune bands and the sealed tomb door. The webs, tapestries, friezes and rune bands hang
  on a wall, so their lowest point is above the floor. The layout sets that height.
- The keystone arch is free standing. Its clear opening is 2.40 m wide and 3.00 m high. The
  hanging chains hang from a hook; the lowest link is the lowest point.
- The guardian statues face +Z. The hall guardian is 4.0 m high, so it fits a 4.20 m hall, and the
  canyon guardian is 7.5 m high.
- The temple wing is the carved front beside the skull portal: 6.4 m wide, 11.2 m high, with its
  back at Z = 0 and its front at Z = 1.60. Set one each side of the portal.
"""

import math
import random

from mathutils import Matrix
import polykit as pk
from polykit import V, X, Y, Z
from props_environment_monsters import drum, section, turn
from props_environment_monsters_vaults import hang
from props_monsters_quarry import block, rock, strut
from props_environment_monsters_statuary import bone_pile, guardian_statue, shackle_wall, skull, skull_heap
from props_environment_monsters_statuary import recess_web, tapestry, wide_web


# ---- Shared parts ------------------------------------------------------------------------

def bone(p, a, b, r=.028):
    strut(p, a, b, r, 'accent')


def scatter_bones(p, rng, count, radius, y=0.0, cx=0.0, cz=0.0):
    for _ in range(count):
        ang = rng.uniform(0, math.tau)
        dist = rng.uniform(0, radius)
        x, z = cx+math.cos(ang)*dist, cz+math.sin(ang)*dist
        yaw = rng.uniform(0, math.pi)
        half = rng.uniform(.16, .26)
        dx, dz = math.cos(yaw)*half, math.sin(yaw)*half
        lift = rng.uniform(0, .05)
        bone(p, (x-dx, y+.03, z-dz), (x+dx, y+.03+lift, z+dz), rng.uniform(.022, .032))


def coin(p, x, y, z, s=1.0):
    block(p, x, y+.006*s, z, .07*s, .012*s, .07*s, 'accent', corner=.018*s, cap_start=False)


def flame(p, x, y, z, r=.03, h=.10):
    p.prism((x, y, z), (x, y+h*.4, z), r, r*.8, 4, 'eye', up=Z, cap_start=False, tip_end=V(x+.005, y+h, z))


# ---- Floor dressing: bones, remains and loot ---------------------------------------------

def fallen_remains(p):
    # A fallen adventurer: sculpted ribcage arch, skull, knuckled femurs, dented shield, helm & rubble bed.
    from props_environment_monsters_statuary import long_bone, rib_hoops
    rng = random.Random(2121)
    # Low weathered stone & dust mound grounding the remains so bones never read as floating sticks.
    rock(p, -.06, 0, -.12, .48, .09, .54, 2122, 'secondary', 6)
    rock(p, .22, 0, .32, .34, .07, .36, 2123, 'primary', 5)
    skull(p, -.04, .04, -.64, 1.05, yaw=.35, pitch=-.18, detail=1)
    # Sculpted curved ribcage hoops instead of straight flat bars.
    rib_hoops(p, 0, .04, -.26, .18, .12, 4, .085, yaw=.08)
    block(p, 0, .07, .12, .28, .11, .16, 'accent', taper=.82, cap_start=False)
    for s in (-1, 1):
        long_bone(p, (s*.18, .06, -.44), (s*.34, .05, -.14), .024)
        long_bone(p, (s*.34, .05, -.14), (s*.42, .04, .12), .021)
        long_bone(p, (s*.10, .06, .16), (s*.18, .05, .52), .029)
        long_bone(p, (s*.18, .05, .52), (s*.26, .04, .82), .023)
    # The sword lies across the right hand.
    block(p, .58, .03, .06, .065, .03, .84, 'metal', taper=(.5, 1.0), cap_start=False)
    block(p, .58, .04, -.40, .28, .05, .05, 'primary', cap_start=False)
    strut(p, (.58, .04, -.42), (.58, .04, -.62), .022, 'primary')
    # The bossed shield and helm lie beside the body.
    with p.placed(Matrix.Translation(V(-.62, .06, -.18)) @ Matrix.Rotation(.22, 4, 'Z')):
        p.lathe([(.36, -.03), (.36, .02), (.10, .07)], 8, 'primary', cap_start=True, tip_end=V(0, .09, 0),
                band_regions=['metal', 'primary'])
    p.lathe([(.15, 0), (.17, .10), (.12, .22)], 7, 'metal', center=(.36, 0, -.84), cap_start=True,
            tip_end=V(.36, .26, -.84))


def weapon_heap(p):
    # Broken arms dumped in a heap: snapped swords, an axe, spear shafts, two shields and a helm.
    rng = random.Random(2131)
    rock(p, 0, 0, 0, .40, .14, .36, 2132, 'secondary', 5)
    for k, (x, z, yaw, length) in enumerate(((-.40, .20, .4, .70), (.30, -.30, -1.0, .55), (.10, .45, 2.2, .45))):
        with p.placed(Matrix.Translation(V(x, .03, z)) @ Matrix.Rotation(yaw, 4, 'Y')):
            block(p, 0, 0, 0, .06, .025, length, 'metal', cap_start=False)
            block(p, 0, .01, -length/2, .24, .04, .05, 'primary', cap_start=False)
            strut(p, (0, .01, -length/2-.02), (0, .01, -length/2-.20), .02, 'primary')
    for x, z, ang in ((-.55, -.40, .5), (.55, .25, -.3), (.10, .05, 1.2)):
        strut(p, (x-math.cos(ang)*.5, .03, z-math.sin(ang)*.5), (x+math.cos(ang)*.5, .14, z+math.sin(ang)*.5), .022,
              'primary')
    # An axe head on a short haft.
    strut(p, (-.10, .05, -.50), (.45, .05, -.62), .026, 'primary')
    block(p, .42, .05, -.68, .16, .04, .20, 'metal', taper=(1.0, 1.6), right=V(1, 0, 0), up=V(0, 0, -1),
          cap_start=False)
    for x, z, tilt in ((.05, .10, .55), (-.62, -.05, -.35)):
        with p.placed(Matrix.Translation(V(x, .22, z)) @ Matrix.Rotation(tilt, 4, 'X')):
            p.lathe([(.32, -.03), (.32, .02), (.09, .06)], 8, 'primary', cap_start=True, tip_end=V(0, .08, 0),
                    band_regions=['metal', 'hair' if x < 0 else 'primary'])
    p.lathe([(.15, 0), (.17, .10), (.12, .22)], 7, 'metal', center=(.62, 0, .62), cap_start=True,
            tip_end=V(.62, .27, .62))
    scatter_bones(p, rng, 3, .7)


def coin_spill(p):
    # Spilled treasure: a low coin mound, scattered coins, a goblet and a tipped coffer.
    rng = random.Random(2141)
    p.lathe([(.70, 0), (.52, .10), (.22, .20)], 9, 'accent', cap_start=False, tip_end=V(.04, .25, 0),
            band_regions=['accent', 'accent'], band_ao=[-.04, .06])
    for _ in range(22):
        a, d = rng.uniform(0, math.tau), rng.uniform(.62, 1.15)
        coin(p, math.cos(a)*d, 0, math.sin(a)*d, rng.uniform(.9, 1.2))
    p.lathe([(.07, 0), (.07, .02), (.02, .05), (.02, .14), (.09, .22)], 6, 'metal', center=(.55, 0, -.35),
            cap_start=True, cap_end=True)
    with p.placed(Matrix.Translation(V(-.62, .22, .30)) @ Matrix.Rotation(.30, 4, 'Z') @ Matrix.Rotation(.5, 4, 'Y')):
        block(p, 0, 0, 0, .60, .40, .42, 'primary', cap_start=True)
        block(p, 0, .03, .215, .62, .06, .02, 'metal', cap_start=False)
        block(p, 0, .21, 0, .60, .03, .42, 'secondary', ao=-.20, cap_start=False)
    for x, z, s in ((.25, .30, 1.0), (-.30, -.40, 1.0)):
        block(p, x, .02, z, .14*s, .04, .10*s, 'eye', cap_start=False)


def book_stack(p):
    # Fallen tomes and scrolls: two leaning stacks, an open book and loose scrolls.
    rng = random.Random(2151)
    y = 0.0
    for k in range(5):
        h = rng.uniform(.05, .08)
        block(p, -.30+rng.uniform(-.02, .02), y+h/2, -.10, rng.uniform(.30, .38), h, rng.uniform(.22, .28),
              ('primary', 'hair', 'secondary', 'primary', 'metal')[k], right=V(math.cos(k*.3), 0, math.sin(k*.3)),
              cap_start=False)
        y += h
    y = 0.0
    for k in range(3):
        h = rng.uniform(.06, .09)
        block(p, .30, y+h/2, .25, .34, h, .26, ('hair', 'primary', 'secondary')[k], right=V(math.cos(1+k*.4), 0, math.sin(1+k*.4)),
              cap_start=False)
        y += h
    # The open book: two pages on a spine.
    for s in (-1, 1):
        with p.placed(Matrix.Translation(V(.05, .03, -.45)) @ Matrix.Rotation(s*.12, 4, 'Z')):
            block(p, s*.13, 0, 0, .26, .03, .32, 'accent', cap_start=False)
            block(p, s*.13, -.015, 0, .28, .02, .34, 'primary', cap_start=False)
    for x, z, ang, r in ((.45, -.20, .3, .035), (-.55, .30, -.8, .04), (.0, .35, 1.4, .03)):
        p.prism((x-math.cos(ang)*.18, r, z-math.sin(ang)*.18), (x+math.cos(ang)*.18, r, z+math.sin(ang)*.18), r, r, 6,
                'accent', up=Y)


def candle_cluster(p):
    # A cluster of tallow candles on a pool of old wax. Their flames are the light.
    rng = random.Random(2161)
    # Old wax spills in a low uneven pool: darker than the candles, so it does not read as a disc.
    rng0 = random.Random(2160)
    wax = [(math.cos(k*math.tau/7)*rng0.uniform(.24, .36), math.sin(k*math.tau/7)*rng0.uniform(.24, .36)) for k in range(7)]
    p.loft([[V(x, 0, z) for x, z in wax], [V(x*.8, .03, z*.8) for x, z in wax]], 'primary', cap_end=True, ao=-.06)
    for k in range(8):
        a, d = k*math.tau/8+rng.uniform(-.3, .3), rng.uniform(.05, .30)
        x, z = math.cos(a)*d, math.sin(a)*d
        h = rng.uniform(.10, .48)
        r = rng.uniform(.028, .045)
        p.prism((x, .03, z), (x, .03+h, z), r, r*.95, 5, 'accent', up=Z, cap_start=False, cap_end=True)
        flame(p, x, .03+h+.01, z, r*.7, .08)
    skull(p, .28, .03, -.14, .8, 1)


def barrel_cluster(p):
    # Three bound barrels, one tipped on its side.
    def barrel(region='primary'):
        p.lathe([(.27, 0), (.32, .22), (.32, .58), (.27, .80)], 8, region, cap_start=True, cap_end=True,
                band_regions=['metal', region, 'metal'])
    for x, z in ((-.34, -.10), (.30, -.24)):
        with p.placed(Matrix.Translation(V(x, 0, z))):
            barrel()
    with p.placed(Matrix.Translation(V(.05, .30, .48)) @ Matrix.Rotation(math.pi/2, 4, 'Z') @ Matrix.Rotation(.0, 4, 'X')):
        with p.placed(Matrix.Translation(V(0, -.40, 0))):
            barrel('primary')
    block(p, -.34, .82, -.10, .50, .03, .50, 'secondary', ao=-.10, cap_start=False)


def crate_stack(p):
    # Two slatted crates, a third on top, and sacks against them.
    for x, y, z, s, yaw in ((-.30, 0, -.10, .62, .1), (.36, 0, .02, .56, -.2), (-.22, .62, -.08, .50, .4)):
        with p.placed(Matrix.Translation(V(x, y, z)) @ Matrix.Rotation(yaw, 4, 'Y')):
            block(p, 0, s/2, 0, s, s, s, 'primary', cap_start=False)
            for side in range(4):
                with p.placed(turn(side)):
                    strut(p, (-s/2+.03, .04, s/2+.005), (s/2-.03, s-.04, s/2+.005), .022, 'secondary')
    for x, z, h, yaw in ((.42, .52, .55, .3), (-.10, .52, .46, -.4), (.80, -.32, .40, 1.1)):
        rings = []
        for y, r in ((0, .20), (h*.35, .25), (h*.75, .20), (h, .07)):
            rings.append([V(x+math.cos(yaw+i*math.tau/6)*r*(1.15 if i % 3 == 0 else .9), y,
                            z+math.sin(yaw+i*math.tau/6)*r) for i in range(6)])
        p.loft(rings, 'hair', cap_start=True, tip_end=V(x, h+.08, z))


def rubble_pile(p):
    # Fallen masonry: broken blocks, a split column drum and chips of stone.
    rng = random.Random(2181)
    for k, (x, z, w, h, d) in enumerate(((0, 0, .62, .44, .50), (.55, .25, .44, .30, .40), (-.50, -.25, .40, .26, .46))):
        rock(p, x, 0, z, w, h, d, 2182+k, 'skin', 6)
    for x, z, w, h, d, tilt, yaw in ((-.20, .55, .56, .26, .34, .30, .6), (.40, -.50, .50, .24, .30, -.25, -.4),
                                     (-.70, .30, .34, .20, .30, .20, 1.1)):
        with p.placed(Matrix.Translation(V(x, h/2, z)) @ Matrix.Rotation(yaw, 4, 'Y') @ Matrix.Rotation(tilt, 4, 'Z')):
            block(p, 0, 0, 0, w, h, d, 'primary', ao=-.03)
    with p.placed(Matrix.Translation(V(.75, .22, -.05)) @ Matrix.Rotation(math.pi/2, 4, 'Z')):
        p.lathe([(.22, -.20), (.22, .20)], 8, 'skin', cap_start=True, cap_end=True)
    for _ in range(9):
        a, d = rng.uniform(0, math.tau), rng.uniform(.7, 1.1)
        s = rng.uniform(.08, .14)
        rock(p, math.cos(a)*d, 0, math.sin(a)*d, s, s*.7, s, rng.randint(0, 9999), 'secondary', 4)


def puddle(p):
    # A shallow pool of seep water in a dip of the floor, with wet stones at its edge.
    rng = random.Random(2191)
    pts = []
    for i in range(12):
        a = i*math.tau/12
        r = rng.uniform(.75, 1.0)
        pts.append((math.cos(a)*r*1.2, math.sin(a)*r*.85))
    p.loft([[V(x*1.06, 0, z*1.06) for x, z in pts], [V(x, .016, z) for x, z in pts]], 'secondary', cap_end=False,
           ao=-.12)
    p.loft([[V(x, .016, z) for x, z in pts], [V(x*.97, .018, z*.97) for x, z in pts]], 'eye', cap_end=True)
    for k in range(5):
        a = k*math.tau/5+rng.uniform(-.3, .3)
        rock(p, math.cos(a)*1.20, 0, math.sin(a)*.90, .14, .10, .12, 2192+k, 'skin', 5)


def floor_roots(p):
    # Roots break through the floor from the rock above and crawl to a mossy stump.
    rng = random.Random(2201)
    p.lathe([(.32, 0), (.28, .30), (.22, .52)], 7, 'primary', cap_start=False, cap_end=True,
            band_regions=['primary', 'primary'])
    p.lathe([(.22, .52), (.20, .54)], 7, 'hair', cap_end=True)
    for k in range(6):
        a = k*math.tau/6+rng.uniform(-.2, .2)
        mid = rng.uniform(.6, .9)
        end = rng.uniform(1.1, 1.5)
        p.tube([V(math.cos(a)*.20, .20, math.sin(a)*.20), V(math.cos(a+.2)*mid, .06, math.sin(a+.2)*mid)],
               [.09, .055], 5, 'primary', up=Y, tip_end=V(math.cos(a+.35)*end, .02, math.sin(a+.35)*end))
    for k in range(4):
        a = rng.uniform(0, math.tau)
        rock(p, math.cos(a)*.55, 0, math.sin(a)*.55, .26, .10, .22, 2202+k, 'hair', 5)


def moss_mound(p, seed=2211):
    # Moss cushions over stones, with fronds of cave fern.
    rng = random.Random(seed)
    for k in range(4):
        a, d = k*math.tau/4+rng.uniform(-.4, .4), rng.uniform(.10, .55)
        rock(p, math.cos(a)*d, 0, math.sin(a)*d, rng.uniform(.30, .45), rng.uniform(.14, .26), rng.uniform(.28, .40),
             seed+k, 'hair', 6)
    for k in range(9):
        a, d = rng.uniform(0, math.tau), rng.uniform(.2, .80)
        x, z = math.cos(a)*d, math.sin(a)*d
        h = rng.uniform(.18, .40)
        p.prism((x, 0, z), (x+rng.uniform(-.06, .06), h*.5, z+rng.uniform(-.06, .06)), .03, .02, 3, 'skin',
                cap_start=False, tip_end=V(x+rng.uniform(-.12, .12), h, z+rng.uniform(-.12, .12)))


def fallen_boulder(p):
    # A boulder that fell from the roof and split in three, with chips around the impact.
    rng = random.Random(2221)
    rock(p, -.25, 0, 0, .90, 1.10, .85, 2222, 'skin', 8)
    with p.placed(Matrix.Translation(V(.80, 0, .20)) @ Matrix.Rotation(.25, 4, 'Z')):
        rock(p, 0, 0, 0, .55, .75, .60, 2223, 'primary', 7)
    rock(p, .30, 0, -.85, .50, .45, .45, 2224, 'skin', 6)
    block(p, -.20, .80, .05, 1.00, .04, .02, 'secondary', ao=-.25, right=V(.9, -.3, .3).normalized(), cap_start=False)
    for _ in range(7):
        a, d = rng.uniform(0, math.tau), rng.uniform(1.0, 1.5)
        s = rng.uniform(.10, .20)
        rock(p, math.cos(a)*d, 0, math.sin(a)*d, s, s*.7, s, rng.randint(0, 9999), 'secondary', 4)


def stalagmite_field(p):
    # A cluster of banded stalagmites of different heights on a flowstone base.
    rng = random.Random(2231)
    p.lathe([(.95, 0), (.80, .14), (.45, .24)], 9, 'secondary', cap_start=False, cap_end=True,
            band_regions=['secondary', 'skin'])
    for k, (x, z, r, h) in enumerate(((0, 0, .30, 2.40), (.48, .20, .22, 1.40), (-.42, .28, .20, 1.10),
                                      (-.20, -.45, .24, 1.75), (.40, -.40, .16, .90), (.75, -.05, .12, .62),
                                      (-.70, -.10, .14, .70))):
        lean = (rng.uniform(-.08, .08), rng.uniform(-.08, .08))
        p.lathe([(r, .05), (r*.80, h*.30), (r*.55, h*.62)], 6, 'skin', center=(x, 0, z), phase=k*.5,
                band_regions=['secondary' if k % 2 else 'skin', 'primary'], band_ao=[-.04, .04],
                tip_end=V(x+lean[0], h, z+lean[1]))


def strata_ledge(p, seed=2241):
    # Layered rock against a cave wall: stacked beds of different depth with a broken top, a crack
    # and a ledge. The back is at Z = 0, the front faces +Z. 3.6 m wide and up to 4.2 m high.
    rng = random.Random(seed)
    y = 0.0
    beds = []
    while y < 3.9:
        h = rng.uniform(.45, .85)
        beds.append((y, min(h, 4.2-y)))
        y += h
    for k, (y0, h) in enumerate(beds):
        depth = rng.uniform(.45, .95)*(1.0-k*.08)
        w = 3.6-k*rng.uniform(.10, .25)
        x0 = rng.uniform(-.15, .15)
        pts = []
        for i in range(7):
            t = i/6
            px = x0-w/2+w*t
            pz = depth*(math.sin(t*math.pi)**.6)*rng.uniform(.75, 1.05)
            pts.append((px, pz))
        lower = [V(px, y0, pz*.96) for px, pz in pts]+[V(x0+w/2, y0, -.02), V(x0-w/2, y0, -.02)]
        upper = [V(px, y0+h, pz) for px, pz in pts]+[V(x0+w/2, y0+h, -.02), V(x0-w/2, y0+h, -.02)]
        region = ('skin', 'primary', 'skin', 'hair', 'skin', 'primary')[k % 6]
        p.loft([lower, upper], region, cap_start=False, cap_end=True, ao=rng.uniform(-.06, .04))
    # The crack and two fallen chunks at the foot.
    block(p, rng.uniform(-.8, .8), 1.6, .70, .05, 2.2, .03, 'secondary', ao=-.30, cap_start=False,
          right=V(1, 0, 0), up=V(.2, 1, 0).normalized())
    for k in range(2):
        rock(p, -1.2+k*2.3, 0, .95, .34, .30, .30, seed+k+7, 'secondary', 5)


def rock_column(p, seed=2251):
    # A tall column of broken rock prisms that stands out from a cave wall, with a set-back top,
    # two ledges and a scree foot. Back at Z = 0. 2.2 m wide and 5.6 m high.
    rng = random.Random(seed)
    for k, (cx, w, h) in enumerate(((-.55, .9, rng.uniform(4.6, 5.6)), (.15, 1.0, rng.uniform(3.6, 5.0)),
                                    (.75, .7, rng.uniform(2.8, 4.2)))):
        cz = .45
        radii = [rng.uniform(.82, 1.0) for _ in range(6)]

        def ring(y, s, dz=0.0):
            return [V(cx+math.cos(i*math.tau/6+.3)*w*.55*radii[i]*s, y,
                      cz+dz+math.sin(i*math.tau/6+.3)*.55*radii[i]*s) for i in range(6)]
        split = h*rng.uniform(.45, .65)
        p.loft([ring(0, 1.05), ring(split, 1.0), ring(split+.20, .86, -.06), ring(h, .70, -.10)],
               ('skin', 'primary', 'skin')[k], band_regions=['skin', 'secondary', 'skin'], band_ao=[-.05, -.10, .04],
               cap_end=True)
    block(p, 0, 2.2, .85, 1.6, .30, .55, 'secondary', taper=(1.0, .6), ao=-.04)
    for k in range(3):
        rock(p, -.8+k*.8, 0, 1.05, .30, .26, .28, seed+10+k, 'secondary', 5)


# ---- Wall dressing -----------------------------------------------------------------------

def frieze_panel(p):
    # A carved frieze: a framed band with a procession of four robed figures with spears between
    # knot roundels. 3.2 m wide and 1.5 m high. The back is at Z = 0.
    block(p, 0, .75, .06, 3.20, 1.50, .12, 'skin', cap_start=False)
    for y in (.05, 1.45):
        block(p, 0, y, .14, 3.30, .12, .10, 'secondary', cap_start=False)
    for s in (-1, 1):
        block(p, s*1.58, .75, .14, .14, 1.50, .10, 'secondary', cap_start=False)
        drum(p, s*1.30, .75, .12, [(.16, 0), (.16, .04)], 'accent', 6)
    for k in range(4):
        x = -.90+k*.60
        block(p, x, .62, .15, .26, .80, .06, 'primary', taper=(.55, 1.0), cap_start=False)
        block(p, x+.02, 1.12, .16, .14, .16, .06, 'primary', cap_start=False)
        block(p, x+.10, .78, .17, .22, .06, .05, 'primary', cap_start=False)
        strut(p, (x+.18, .20, .17), (x+.18, 1.30, .17), .014, 'metal')
        block(p, x+.18, 1.33, .17, .05, .10, .02, 'metal', taper=.2, cap_start=False)


def rune_band(p):
    # A carved band of runes with a faint glow in the cut strokes. 4.0 m wide, 0.5 m high. Back at Z = 0.
    block(p, 0, .25, .05, 4.00, .50, .10, 'skin', cap_start=False)
    for y in (.03, .47):
        block(p, 0, y, .11, 4.00, .06, .04, 'metal', cap_start=False)
    rng = random.Random(2271)
    for k in range(11):
        x = -1.75+k*.35
        kind = rng.randint(0, 2)
        block(p, x, .25, .105, .03, .26, .01, 'eye', cap_start=False)
        if kind == 0:
            block(p, x+.04, .30, .105, .10, .03, .01, 'eye', cap_start=False, right=V(1, .8, 0).normalized())
        elif kind == 1:
            block(p, x, .25, .106, .14, .03, .01, 'eye', cap_start=False)
        else:
            block(p, x-.04, .18, .105, .10, .03, .01, 'eye', cap_start=False, right=V(1, -.8, 0).normalized())


def sealed_door(p):
    # A carved tomb door: steps, pilasters with bases and capitals, a lintel with a frieze and a
    # skull keystone, two iron-bound leaves with ring pulls and a glowing rune seal. Back at Z = 0;
    # 3.6 m wide and 4.4 m high.
    block(p, 0, .08, .55, 3.60, .16, 1.10, 'secondary', cap_start=False)
    block(p, 0, .20, .45, 3.20, .10, .90, 'skin', cap_start=False)
    block(p, 0, 2.20, .05, 3.60, 4.40, .10, 'skin', cap_start=False)
    for s in (-1, 1):
        block(p, s*1.45, .38, .28, .56, .26, .50, 'secondary', cap_start=False)
        block(p, s*1.45, 1.90, .26, .42, 2.80, .42, 'skin', taper=(.92, 1.0), cap_start=False)
        block(p, s*1.45, 3.40, .28, .56, .24, .50, 'secondary', cap_start=False)
        for y in (1.10, 2.60):
            block(p, s*1.45, y, .475, .44, .08, .02, 'metal', cap_start=False)
    block(p, 0, 3.72, .32, 3.60, .40, .60, 'secondary', cap_start=False)
    block(p, 0, 3.72, .625, 2.40, .18, .02, 'accent', cap_start=False)
    block(p, 0, 4.10, .28, 3.20, .36, .50, 'skin', taper=(.92, 1.0), cap_start=False)
    skull(p, 0, 3.52, .66, 1.6, 1)
    # The leaves.
    for s in (-1, 1):
        block(p, s*.55, 1.70, .14, 1.06, 2.90, .10, 'primary', cap_start=False)
        for y in (.70, 1.70, 2.70):
            block(p, s*.55, y, .20, 1.00, .10, .03, 'metal', cap_start=False)
        p.lathe([(.08, 0), (.08, .03)], 6, 'metal', center=(s*.18, 1.55, .21), cap_end=True)
    block(p, 0, 1.70, .20, .06, 2.90, .03, 'secondary', ao=-.20, cap_start=False)
    block(p, 0, 2.20, .23, .50, .50, .02, 'eye', right=V(1, 1, 0).normalized(), up=V(-1, 1, 0).normalized(),
          cap_start=False)
    block(p, 0, 2.20, .245, .26, .26, .01, 'secondary', right=V(1, 1, 0).normalized(), up=V(-1, 1, 0).normalized(),
          cap_start=False)


def hanging_chains(p):
    # Three chains hang from a ceiling plate with hooks at their ends. The plate is 2.6 m above the
    # lowest hook.
    block(p, 0, 2.60, 0, .70, .08, .30, 'metal', cap_start=True)
    for x, n in ((-.25, 14), (0, 10), (.25, 17)):
        top = 2.56
        for k in range(n):
            y = top-k*.12-.06
            if k % 2:
                block(p, x, y, 0, .03, .13, .07, 'metal', cap_start=False, cap_end=False)
            else:
                block(p, x, y, 0, .07, .13, .03, 'metal', cap_start=False, cap_end=False)
        low = top-n*.12
        p.tube([V(x, low, 0), V(x, low-.10, 0), V(x+.08, low-.16, 0)], [.02, .02, .02], 4, 'metal', up=Z,
               tip_end=V(x+.12, low-.08, 0))


# ---- Lights ------------------------------------------------------------------------------

def ember_brazier(p):
    # Ornate forged-iron tripod brazier (~760 tris, 1.36 m small cap <= 1,000): curved iron scroll
    # legs with claw feet, cross-stretcher ring, hanging chain swags, riveted fire cauldron,
    # glowing coal bed and layered twisting flame tongues.
    from props_environment_monsters_statuary import chain
    for i in range(3):
        a = i*math.tau/3
        c, s = math.cos(a), math.sin(a)
        p.tube([V(c*.44, .03, s*.44), V(c*.34, .34, s*.34), V(c*.22, .66, s*.22), V(c*.40, .96, s*.40)],
               [.032, .028, .025, .028], 5, 'metal', up=Z, cap_start=True, cap_end=True)
        block(p, c*.44, .03, s*.44, .12, .06, .12, 'metal', cap_start=False)
        p.tube([V(c*.40, .96, s*.40), V(c*.46, 1.07, s*.46)], [.024, .015], 4, 'metal', up=Z,
               tip_end=V(c*.38, 1.14, s*.38))
        a2 = (i+1)*math.tau/3
        c2, s2 = math.cos(a2), math.sin(a2)
        am = a+math.pi/3
        strut(p, (c*.28, .44, s*.28), (c2*.28, .44, s2*.28), .020, 'metal')
        pm = V(math.cos(am)*.32, .72, math.sin(am)*.32)
        chain(p, V(c*.38, .92, s*.38), pm, 3, .026, 'metal')
        chain(p, pm, V(c2*.38, .92, s2*.38), 3, .026, 'metal')
    p.lathe([(.10, .74), (.34, .82), (.42, .96), (.40, 1.02), (.34, 1.01)], 10, 'metal', cap_start=True,
            cap_end=True, band_regions=['metal', 'primary', 'accent', 'metal'])
    p.lathe([(.34, .97), (.28, 1.01)], 8, 'eye', cap_end=True)
    for k, (dx, dz, h) in enumerate(((0, 0, .38), (.15, .08, .26), (-.14, -.10, .29),
                                     (.06, -.16, .22), (-.10, .14, .20))):
        p.lathe([(.12-k*.012, .99), (.07, .99+h*.46)], 5, 'eye', center=(dx, 0, dz), phase=k,
                tip_end=V(dx+.025*math.cos(k), .99+h, dz+.02*math.sin(k)))


def standing_torch(p):
    # A tall iron torch stand with a pitch head.
    for i in range(3):
        a = i*math.tau/3
        strut(p, (math.cos(a)*.30, 0, math.sin(a)*.30), (0, .40, 0), .022, 'metal')
    strut(p, (0, .30, 0), (0, 1.70, 0), .03, 'metal')
    p.lathe([(.04, 1.62), (.12, 1.76), (.13, 1.86)], 6, 'metal', cap_start=True)
    p.lathe([(.11, 1.86), (.10, 1.92)], 6, 'primary', cap_end=True)
    p.lathe([(.10, 1.92), (.07, 2.06)], 6, 'eye', tip_end=V(.02, 2.26, 0))


def crystal_cluster(p, seed=2281):
    # Cold crystals grow from a split rock in a fan.
    rng = random.Random(seed)
    rock(p, 0, 0, 0, .55, .30, .48, seed, 'secondary', 6)
    for k in range(7):
        a = k*math.tau/7+rng.uniform(-.2, .2)
        tilt = rng.uniform(.15, .55)
        h = rng.uniform(.45, 1.35)*(1.3 if k == 0 else 1.0)
        bx, bz = math.cos(a)*rng.uniform(.05, .30), math.sin(a)*rng.uniform(.05, .30)
        top = V(bx+math.cos(a)*h*tilt, h, bz+math.sin(a)*h*tilt)
        r = rng.uniform(.08, .15)
        p.tube([V(bx, .12, bz), V(bx+(top.x-bx)*.75, .12+(h-.12)*.75, bz+(top.z-bz)*.75)], [r, r*.9], 5, 'eye',
               up=Z if abs(tilt) < .9 else Y, phase=k*.4, tip_end=top)


# ---- Carved masonry ----------------------------------------------------------------------

def keystone_arch(p):
    # A free-standing carved arch: stepped piers with capitals, nine voussoirs and a skull keystone.
    # The opening is 2.40 m wide and 3.00 m high.
    depth = (-.45, .45)
    for s in (-1, 1):
        block(p, s*1.58, .20, 0, 1.00, .40, 1.10, 'secondary', cap_start=False)
        block(p, s*1.58, 1.15, 0, .76, 1.50, .90, 'skin', cap_start=False)
        block(p, s*1.58, 1.94, 0, .84, .10, .94, 'metal', cap_start=False)
        block(p, s*1.58, 2.70, 0, .76, 1.50, .90, 'skin', cap_start=False)
        block(p, s*1.58, 3.20, 0, .76, .02, .92, 'accent', cap_start=False)
    inner, outer, cy = 1.20, 1.96, 1.80
    for k in range(9):
        a0, a1 = math.pi*(k/9), math.pi*((k+1)/9)
        gap = .012
        pts = [(math.cos(a0+gap)*inner, cy+math.sin(a0+gap)*inner), (math.cos(a0+gap)*outer, cy+math.sin(a0+gap)*outer),
               (math.cos(a1-gap)*outer, cy+math.sin(a1-gap)*outer), (math.cos(a1-gap)*inner, cy+math.sin(a1-gap)*inner)]
        if k == 4:
            pts = [(pts[0][0]+.05, pts[0][1]), (pts[1][0]+.12, pts[1][1]+.20), (pts[2][0]-.12, pts[2][1]+.20),
                   (pts[3][0]-.05, pts[3][1])]
        section(p, pts[::-1], depth[0]-(.06 if k == 4 else 0), depth[1]+(.06 if k == 4 else 0),
                'accent' if k == 4 else 'skin', ao=(.04 if k % 2 else -.02))
    for s in (-1, 1):
        section(p, [(s*1.96, 1.80), (s*1.96, 3.96), (s*1.10, 3.96)][::s], -.42, .42, 'skin')
    skull(p, 0, 3.15, .52, 1.4, 1)
    block(p, 0, 4.06, 0, 4.20, .20, 1.00, 'secondary', cap_start=False)


def carved_pillar(p):
    # A carved column 3.60 m high: a stepped base with a rune band, a fluted shaft with a mid ring,
    # and a capital with a carved echinus and a square abacus.
    block(p, 0, .14, 0, 1.00, .28, 1.00, 'secondary', cap_start=False)
    block(p, 0, .38, 0, .84, .20, .84, 'skin', corner=.06)
    for side in range(4):
        with p.placed(turn(side)):
            block(p, 0, .14, .505, .50, .10, .01, 'eye', cap_start=False)
    p.lathe([(.34, .48), (.30, .62), (.28, 1.80), (.27, 3.00), (.30, 3.08)], 10, 'skin',
            band_regions=['skin', 'skin', 'skin', 'skin'], band_ao=[-.03, 0, .02, .04])
    p.lathe([(.29, 1.76), (.33, 1.80), (.29, 1.84)], 10, 'metal')
    p.lathe([(.30, 3.08), (.42, 3.22), (.44, 3.30)], 10, 'skin', band_regions=['primary', 'skin'])
    block(p, 0, 3.45, 0, .98, .30, .98, 'secondary', corner=.05)


def gargoyle(p):
    # A crouching stone gargoyle on a plinth: horned head, folded wings and clawed fore limbs.
    block(p, 0, .35, 0, .80, .70, .80, 'secondary', cap_start=False)
    block(p, 0, .76, 0, .90, .12, .90, 'skin', cap_start=False)
    block(p, 0, .98, -.10, .56, .36, .50, 'skin', taper=(.85, .9), cap_start=False)
    p.tube([V(0, 1.04, -.12), V(0, 1.32, .06), V(0, 1.42, .20)], [.24, .22, .17], 6, 'skin', up=Z, cap_start=True,
           cap_end=True)
    block(p, 0, 1.52, .34, .26, .24, .30, 'skin', taper=(.85, .8))
    block(p, 0, 1.42, .48, .18, .08, .12, 'primary', cap_start=False)
    for s in (-1, 1):
        block(p, s*.06, 1.56, .495, .06, .04, .01, 'eye', cap_start=False)
        p.tube([V(s*.10, 1.62, .30), V(s*.20, 1.76, .24)], [.05, .035], 4, 'accent', up=Z,
               tip_end=V(s*.22, 1.88, .10))
        strut(p, (s*.16, 1.20, .14), (s*.17, .84, .32), .05, 'skin')
        for k in (-1, 0, 1):
            p.prism((s*.17+k*.04, .84, .32), (s*.17+k*.05, .83, .40), .018, .01, 3, 'accent', tip_end=V(s*.17+k*.05, .82, .44))
        with p.placed(Matrix.Translation(V(s*.22, 1.12, -.08)) @ Matrix.Rotation(s*.25, 4, 'Z') @ Matrix.Rotation(math.pi/2, 4, 'Y')):
            section(p, [(0, 0), (.50, .10), (.62, .72), (.20, .50)], -.02, .02, 'primary')
    p.tube([V(0, .86, -.30), V(.10, .84, -.50)], [.05, .03], 4, 'skin', up=Y, tip_end=V(.20, .83, -.42))


def temple_wing(p):
    # Monumental carved canyon temple wing (~2,050 tris, 11.2 m hero): stepped plinth with recessed
    # panels, 3 fluted monumental pilasters with molded capitals, 2 tall pointed-arch statue niches
    # housing sculpted armored warrior reliefs, 3D raised meander knotwork frieze, 3D dentil cornice,
    # stepped battlement crown with carved finials, and weathered cracks/rubble.
    # 6.4 m wide, 11.2 m high, back at Z = 0, front at Z = 1.60.
    block(p, 0, .35, .80, 6.40, .70, 1.60, 'secondary', bevel=.04, cap_start=False)
    block(p, 0, .90, .72, 6.04, .42, 1.44, 'skin', bevel=.03, cap_start=False)
    for x in (-1.28, 1.28):
        p.plate(V(x, .35, 1.602), Z, Y, 1.90, .42, .035, 'primary', shrink=.86)
        p.plate(V(x, .35, 1.635), Z, Y, .60, .22, .025, 'accent', shrink=.72)
    block(p, 0, 5.60, .45, 5.64, 9.40, .90, 'skin', cap_start=False)
    # Three monumental fluted pilasters with stepped bases, bronze bands & 2-tier corbel capitals.
    for x in (-2.55, 0, 2.55):
        block(p, x, 1.32, 1.06, .86, .44, .54, 'secondary', bevel=.03, cap_start=False)
        block(p, x, 4.86, 1.06, .62, 6.66, .42, 'skin', taper=(.94, 1.0), cap_start=False, ao=.03)
        for dx in (-.16, 0.0, .16):
            block(p, x+dx, 4.86, 1.275, .09, 6.20, .06, 'primary' if dx == 0 else 'skin',
                  ao=-.10 if dx == 0 else .05, cap_start=False)
        for y in (2.80, 5.40):
            block(p, x, y, 1.08, .72, .16, .52, 'metal', cap_start=False)
        block(p, x, 8.26, 1.08, .76, .22, .52, 'skin', cap_start=False)
        block(p, x, 8.50, 1.12, .92, .28, .62, 'secondary', bevel=.03, cap_start=False)
    # Two tall Gothic pointed statue niches with sculpted armored guardian reliefs.
    for x in (-1.28, 1.28):
        # Stepped outer Gothic arch molding + dark recessed interior.
        section(p, [(x-.86, 1.60), (x+.86, 1.60), (x+.86, 5.76), (x, 6.64), (x-.86, 5.76)], .90, 1.04, 'primary', .02)
        section(p, [(x-.72, 1.66), (x+.72, 1.66), (x+.72, 5.70), (x, 6.46), (x-.72, 5.70)], .88, .96, 'secondary', -.28)
        block(p, x, 6.56, 1.04, .28, .32, .16, 'accent', cap_start=False)
        # Bracketed stone corbel pedestal under the niche figure.
        block(p, x, 1.78, 1.12, 1.38, .32, .44, 'skin', bevel=.03, cap_start=False)
        block(p, x, 1.54, 1.06, 1.04, .22, .30, 'secondary', taper=(.75, .8), cap_start=False)
        # Sculpted relief warrior: legs/robe, belt, cuirass, stepped pauldrons, visored helm, beard & halberd.
        block(p, x, 2.74, 1.02, .56, 1.64, .24, 'primary', taper=(.78, 1.0), cap_start=False)
        block(p, x, 3.58, 1.05, .64, .16, .26, 'accent', cap_start=False)
        block(p, x, 4.08, 1.04, .74, .86, .28, 'skin', taper=(1.16, 1.0), cap_start=False)
        p.plate(V(x, 4.14, 1.19), Z, Y, .28, .32, .035, 'accent', shrink=.68)
        for s in (-1, 1):
            p.lathe([(.18, 0), (.20, .14), (.10, .24)], 6, 'metal', center=(x+s*.42, 4.38, 1.04),
                    cap_start=True, cap_end=True)
            block(p, x+s*.42, 3.88, 1.08, .16, .70, .18, 'metal', cap_start=False)
        p.lathe([(.18, 4.54), (.22, 4.74), (.20, 4.98)], 6, 'skin', center=(x, 0, 1.04),
                tip_end=V(x, 5.18, 1.04))
        block(p, x, 4.82, 1.24, .22, .06, .04, 'secondary', ao=-.35, cap_start=False)
        block(p, x, 4.46, 1.20, .26, .42, .12, 'primary', taper=(.6, 1.0), cap_start=False)
        for s in (-1, 1):
            p.tube([V(x+s*.18, 4.94, 1.04), V(x+s*.36, 5.12, 1.04)], [.055, .032], 4, 'accent', up=Z,
                   tip_end=V(x+s*.32, 5.34, 1.04))
        # Halberd/spear upright beside the warrior.
        p.prism((x+.38, 1.94, 1.16), (x+.38, 5.10, 1.16), .045, .045, 5, 'metal', up=Z, cap_start=False,
                tip_end=V(x+.38, 5.56, 1.16))
        block(p, x+.50, 4.92, 1.16, .24, .34, .05, 'metal', taper=(1.4, 1.0), cap_start=False)
    # 3D raised meander knotwork frieze + sculpted bronze boss roundels.
    block(p, 0, 7.32, .98, 5.84, .68, .24, 'primary', cap_start=False)
    for y in (6.98, 7.66):
        block(p, 0, y, 1.06, 5.92, .10, .28, 'secondary', cap_start=False)
    for k in range(11):
        mx = -2.50+k*.50
        my = 7.32+(.11 if k % 2 else -.11)
        block(p, mx, my, 1.12, .38, .08, .08, 'accent', cap_start=False)
        block(p, mx+.22, 7.32, 1.12, .08, .30, .08, 'accent', cap_start=False)
    for x in (-2.0, -.65, .65, 2.0):
        with p.placed(Matrix.Translation(V(x, 7.32, 1.14)) @ Matrix.Rotation(math.pi/2, 4, 'X')):
            drum(p, 0, 0, 0, [(.24, 0), (.24, .07), (.14, .11)], 'metal', 6)
    # Upper recessed diamond panels + 3D dentil cornice + stepped battlement crown & obelisk finials.
    for x in (-1.28, 1.28):
        block(p, x, 8.38, .98, 1.48, .86, .16, 'skin', cap_start=False, ao=.03)
        p.plate(V(x, 8.38, 1.062), Z, Y, 1.16, .58, .03, 'primary', shrink=.84)
        block(p, x, 8.38, 1.10, .48, .48, .04, 'accent', right=V(1, 1, 0).normalized(), up=V(-1, 1, 0).normalized(),
              cap_start=False)
    for k in range(11):
        block(p, -2.75+k*.55, 8.94, 1.18, .26, .16, .20, 'accent', cap_start=False)
    block(p, 0, 9.22, .80, 6.46, .44, 1.64, 'secondary', bevel=.04, cap_start=False)
    block(p, 0, 9.68, .70, 5.84, .52, 1.34, 'skin', taper=(.94, .90), cap_start=False)
    block(p, 0, 10.14, .60, 4.66, .44, 1.04, 'skin', taper=(.90, .90), cap_start=False)
    for x in (-2.8, -1.4, 0, 1.4, 2.8):
        y0 = 9.44 if abs(x) > 2 else 10.34
        block(p, x, y0+.12, .80, .38, .24, .38, 'secondary', cap_start=False)
        p.prism((x, y0+.24, .80), (x, y0+.62, .80), .18, .10, 4, 'accent', up=Z, cap_start=False,
                phase=math.pi/4, tip_end=V(x, y0+1.10 if abs(x) <= 2 else y0+.98, .80))
    # Cracked masonry corner & fallen stone rubble at foot.
    block(p, 2.60, 6.20, 1.28, .66, .06, .04, 'secondary', ao=-.32, right=V(.6, -1, 0).normalized(), cap_start=False)
    for x, seed in ((-2.6, 2291), (2.9, 2292)):
        rock(p, x, 0, 1.85, .48, .42, .42, seed, 'primary', 6)


def tusk_pair(p):
    # Two great curved tusks set in a cairn, crossing above the path like the canyon arches.
    rock(p, 0, 0, 0, .90, .55, .80, 2301, 'primary', 7)
    for s in (-1, 1):
        p.tube([V(s*.30, .30, 0), V(s*.90, 1.80, .30), V(s*1.00, 3.20, .10), V(s*.60, 4.20, -.30)],
               [.28, .24, .18, .11], 6, 'accent', up=Z, cap_start=True, tip_end=V(s*.10, 4.60, -.50),
               band_regions=['accent', 'accent', 'accent'], band_ao=[-.04, .0, .05])
        p.lathe([(.32, .30), (.34, .55)], 6, 'metal', center=(s*.34, 0, 0))


# ---- Wall foot strips --------------------------------------------------------------------
# Long, shallow strips that line the foot of a wall. The back is at Z = 0; 2.4 m wide, 0.7 m deep.

def wall_debris(p):
    # Crypt debris: fallen stones, long bones and skulls heaped against the wall.
    rng = random.Random(2311)
    for k, x in enumerate((-.85, -.15, .60)):
        rock(p, x, 0, .22, rng.uniform(.30, .42), rng.uniform(.22, .34), .24, 2312+k, 'skin', 5)
    for x, tilt in ((-.45, .4), (.95, -.3)):
        with p.placed(Matrix.Translation(V(x, .10, .40)) @ Matrix.Rotation(tilt, 4, 'Y')):
            block(p, 0, 0, 0, .40, .20, .26, 'primary', ao=-.03)
    for _ in range(9):
        x = rng.uniform(-1.1, 1.1)
        z = rng.uniform(.15, .60)
        yaw = rng.uniform(-.8, .8)
        bone(p, (x-math.cos(yaw)*.22, .03, z-math.sin(yaw)*.10), (x+math.cos(yaw)*.22, .05, z+math.sin(yaw)*.10), .026)
    for x, y, z in ((-.40, .0, .55), (.20, .14, .30), (1.05, .0, .45)):
        skull(p, x, y, z, rng.uniform(.85, 1.0), 1)


def wall_stores(p):
    # Forge stores: sacks, small crates, a keg and tools leant on the wall.
    for x, s in ((-.85, .46), (-.30, .40)):
        block(p, x, s/2, .26, s, s, s, 'primary', cap_start=False)
        strut(p, (x-s/2+.03, .04, .26+s/2+.005), (x+s/2-.03, s-.04, .26+s/2+.005), .02, 'secondary')
    block(p, -.62, .66, .26, .36, .26, .34, 'primary', cap_start=False)
    p.lathe([(.20, 0), (.24, .18), (.24, .40), (.20, .56)], 7, 'primary', center=(.25, 0, .28), cap_start=True,
            cap_end=True, band_regions=['metal', 'primary', 'metal'])
    for x, h in ((.75, .50), (1.05, .42)):
        rings = [[V(x+math.cos(i*math.tau/6)*r*(1.12 if i % 3 == 0 else .9), y, .28+math.sin(i*math.tau/6)*r*.85)
                  for i in range(6)] for y, r in ((0, .18), (h*.4, .22), (h*.8, .17))]
        p.loft(rings, 'hair', cap_start=True, tip_end=V(x, h, .28))
    strut(p, (-1.15, 0, .55), (-1.10, 1.30, .06), .022, 'primary')
    block(p, -1.10, 1.30, .06, .40, .06, .06, 'metal', cap_start=False)
    strut(p, (.50, 0, .60), (.58, 1.10, .06), .02, 'primary')
    block(p, .50, .06, .62, .22, .12, .02, 'metal', cap_start=False)


def wall_scree(p, seed=2321):
    # Cave scree: rocks fallen from the wall, largest at the back, and a snapped stalagmite.
    rng = random.Random(seed)
    for k in range(5):
        x = -1.0+k*.5+rng.uniform(-.1, .1)
        s = rng.uniform(.30, .46)
        rock(p, x, 0, .26, s, s*1.1, .30, seed+k, ('skin', 'primary')[k % 2], 6)
    for k in range(6):
        x = rng.uniform(-1.1, 1.1)
        s = rng.uniform(.12, .22)
        rock(p, x, 0, rng.uniform(.45, .65), s, s*.7, s, seed+10+k, 'secondary', 5)
    p.lathe([(.16, 0), (.12, .40)], 6, 'skin', center=(.70, 0, .20), cap_start=False,
            band_regions=['secondary'], tip_end=V(.72, .62, .22))
    with p.placed(Matrix.Translation(V(-.40, .10, .58)) @ Matrix.Rotation(math.pi/2, 4, 'Z')):
        p.lathe([(.10, -.25), (.07, .20)], 6, 'skin', cap_start=True, tip_end=V(0, .35, 0))


# ---- Registration ------------------------------------------------------------------------

ENVIRONMENT_PROPS = []


def register(name, label, build, *args):
    def builder(part):
        build(part, *args)
        # Parts that dip below the floor rest on it: flatten them onto Y = 0.
        for index, point in enumerate(part.pos):
            if point.y < 0:
                part.pos[index] = V(point.x, 0.0, point.z)
    builder.__name__ = 'prop_monsters_env_' + name
    ENVIRONMENT_PROPS.append((builder, label))


register('dress_bone_pile', 'Scattered Bone Pile', bone_pile)
register('dress_skull_heap', 'Ossuary Skull Heap', skull_heap)
register('dress_fallen_remains', 'Fallen Adventurer Remains', fallen_remains)
register('dress_weapon_heap', 'Broken Weapon Heap', weapon_heap)
register('dress_coin_spill', 'Spilled Coin Hoard', coin_spill)
register('dress_book_stack', 'Fallen Tomes and Scrolls', book_stack)
register('dress_candle_cluster', 'Tallow Candle Cluster', candle_cluster)
register('dress_barrel_cluster', 'Bound Barrel Cluster', barrel_cluster)
register('dress_crate_stack', 'Crate and Sack Stack', crate_stack)
register('dress_rubble_pile', 'Fallen Masonry Rubble', rubble_pile)
register('dress_rubble_moss', 'Mossy Masonry Rubble', rubble_pile)
register('dress_puddle', 'Seep Water Puddle', puddle)
register('dress_floor_roots', 'Creeping Floor Roots', floor_roots)
register('dress_moss_mound', 'Moss and Fern Mound', moss_mound)
register('dress_fallen_boulder', 'Split Fallen Boulder', fallen_boulder)
register('dress_stalagmite_field', 'Banded Stalagmite Field', stalagmite_field)
register('dress_stalagmite_rust', 'Rust Banded Stalagmites', stalagmite_field)
register('dress_strata_ledge', 'Layered Strata Ledge', strata_ledge, 2241)
register('dress_strata_ledge_moss', 'Mossy Strata Ledge', strata_ledge, 2245)
register('dress_rock_column', 'Broken Rock Column', rock_column, 2251)
register('dress_shackle_wall', 'Shackle Wall and Remains', shackle_wall)
register('dress_tapestry_torn', 'Torn Crypt Tapestry', tapestry, 'accent')
register('dress_tapestry_ember', 'Torn Forge Tapestry', tapestry, 'eye')
register('dress_cobweb', 'Recess Cobweb', recess_web)
register('dress_cobweb_wide', 'Wide Corner Cobweb', wide_web)
register('dress_hanging_chains', 'Hanging Hook Chains', hanging_chains)
register('dress_ember_brazier', 'Iron Tripod Brazier', ember_brazier)
register('dress_standing_torch', 'Iron Standing Torch', standing_torch)
register('dress_crystal_blue', 'Cold Blue Crystal Cluster', crystal_cluster, 2281)
register('dress_wall_debris', 'Crypt Wall Debris', wall_debris)
register('dress_wall_stores', 'Forge Wall Stores', wall_stores)
register('dress_wall_scree', 'Cave Wall Scree', wall_scree, 2321)
register('dress_wall_scree_moss', 'Mossy Cave Scree', wall_scree, 2331)
register('carve_frieze_panel', 'Carved Procession Frieze', frieze_panel)
register('carve_rune_band', 'Glowing Rune Band', rune_band)
register('carve_sealed_door', 'Sealed Tomb Door', sealed_door)
register('carve_keystone_arch', 'Skull Keystone Arch', keystone_arch)
register('carve_pillar', 'Carved Capital Pillar', carved_pillar)
register('carve_gargoyle', 'Crouching Gargoyle', gargoyle)
register('carve_guardian', 'Stone Hall Guardian', guardian_statue, .85)
register('canyon_guardian', 'Canyon Guardian Colossus', guardian_statue, 1.6)
register('canyon_temple_wing', 'Carved Temple Wing', temple_wing)
register('canyon_tusk_pair', 'Crossed Canyon Tusks', tusk_pair)

"""Lockside extensions. Units are metres. Front is +Z.

Floor panels span 2 m and finish at 0.158 m. Walls are 2.8 m high.
Corner arms join at X and Z = +1 on centerlines Z and X = -0.9.
Stairs climb along +X over 4 m. Place the foot at the lower floor
surface. Set the landing base level with the upper floor panel base.
The landing has open sides at +X and -Z.
"""

from polykit import X, Z
from props_level_common import gable_roof


def prop_sim_env_sash_bay(p):
    for x in (-0.84, 0.84):
        p.box((x, 1.4, 0), (0.32, 2.8, 0.2), 'primary')
    p.box((0, 0.38, 0), (1.36, 0.76, 0.2), 'primary')
    p.box((0, 2.59, 0), (1.36, 0.42, 0.2), 'primary')
    p.box((0, 1.57, 0), (1.36, 1.62, 0.06), 'eye')
    for x in (-0.35, 0.35):
        p.box((x, 1.57, 0), (0.055, 1.62, 0.12), 'skin')
    p.box((0, 1.64, 0), (1.36, 0.07, 0.12), 'skin')
    for y in (0.76, 2.39):
        p.box((0, y, 0), (1.55, 0.12, 0.32), 'skin')


def prop_sim_env_stone_portal(p):
    for x in (-0.825, 0.825):
        p.box((x, 1.4, 0), (0.35, 2.8, 0.2), 'primary')
        for i in range(5):
            p.box((x, 0.22 + 0.45 * i, 0), (0.31, 0.41, 0.25), 'skin')
    p.box((0, 2.54, 0), (1.3, 0.52, 0.2), 'primary')
    p.box((0, 2.35, 0), (1.65, 0.14, 0.3), 'skin')
    p.box((0, 2.47, 0), (0.24, 0.24, 0.31), 'skin', taper=1.2)


def prop_sim_env_quoin_corner(p):
    p.box((0, 1.4, -0.9), (2, 2.8, 0.16), 'primary')
    p.box((-0.9, 1.4, 0.09), (0.16, 2.8, 1.82), 'primary')
    for i in range(7):
        y = 0.2 + 0.4 * i
        length = 0.58 if i % 2 else 0.35
        # Flush corner stones keep the export pivot on the grid.
        p.box((-1 + length / 2, y, -0.905), (length, 0.345, 0.19), 'skin')
        p.box((-0.905, y, -0.605), (0.19, 0.345, 0.41), 'skin')
    for x, z, width, depth in ((0.38, -0.9, 1.06, 0.20), (-0.9, 0.38, 0.20, 1.06)):
        p.box((x, 1.56, z), (width, 1.35, depth), 'eye')


def prop_sim_env_parquet_floor(p):
    p.box((0, 0.068, 0), (2, 0.136, 2), 'primary')
    for ix in range(2):
        for iz in range(2):
            for strip in range(4):
                delta = (strip - 1.5) * 0.25
                along = ix == iz
                p.box(
                    (ix - 0.5 + (0 if along else delta), 0.147, iz - 0.5 + (delta if along else 0)),
                    (1 if along else 0.25, 0.022, 0.25 if along else 1),
                    'hair' if strip == 1 else 'primary',
                    ao=0.035 * (strip - 1.5),
                )


def _curtain_frame(p):
    for x in (-0.95, 0.95):
        p.box((x, 1.4, 0), (0.1, 2.8, 0.2), 'metal')
    p.box((0, 2.61, 0), (1.8, 0.38, 0.2), 'secondary')


def prop_sim_env_curtain_bay(p):
    _curtain_frame(p)
    p.box((0, 1.21, 0), (1.8, 2.42, 0.06), 'eye')
    for y in (0.32, 1.98):
        p.box((0, y, 0), (1.8, 0.07, 0.2), 'metal')
    p.box((-0.44, 1.21, 0), (0.06, 2.42, 0.14), 'metal')


def prop_sim_env_curtain_door(p):
    _curtain_frame(p)
    p.box((-0.70, 1.21, 0), (0.4, 2.42, 0.08), 'eye')
    p.box((-0.48, 1.21, 0), (0.04, 2.42, 0.18), 'metal')
    p.box((0.2, 2.34, 0), (1.4, 0.16, 0.12), 'eye')


def prop_sim_env_glass_return(p):
    for x, z in ((-0.9, -0.9), (0.95, -0.9), (-0.9, 0.95)):
        p.box((x, 1.4, z), (0.1, 2.8, 0.1), 'metal')
    p.box((0, 1.21, -0.9), (2, 2.42, 0.06), 'eye')
    p.box((-0.9, 1.21, 0.1), (0.06, 2.42, 1.8), 'eye')
    for x, z, w, d in ((0, -0.90, 2, 0.20), (-0.90, 0.1, 0.2, 1.8)):
        p.box((x, 2.61, z), (w, 0.38, d), 'secondary')
        for h in (0.32, 1.98):
            p.box((x, h, z), (w, 0.065, d), 'metal')
    p.box((0.28, 1.21, -0.9), (0.06, 2.42, 0.16), 'metal')
    p.box((-0.9, 1.21, 0.28), (0.16, 2.42, 0.06), 'metal')


def prop_sim_env_access_floor(p):
    p.box((0, 0.069, 0), (2, 0.138, 2), 'secondary')
    for x in (-0.5, 0.5):
        for z in (-0.5, 0.5):
            # Keep the joint at the center clear for the lift key.
            p.box((x * 1.005, 0.148, z * 1.005), (0.995, 0.02, 0.995), 'skin')
    p.box((0, 0.147, 0), (0.01, 0.018, 2), 'metal')
    for x in (-0.5025, 0.5025):
        p.box((x, 0.147, 0), (0.995, 0.018, 0.01), 'metal')


def _flight(p, open_risers):
    rise = 2.958 / 16
    for i in range(16):
        h = (i + 1) * rise
        thickness = 0.085 if open_risers else h
        p.box((-1.875 + 0.25 * i, h - thickness / 2, 0), (0.25, thickness, 2), 'skin')
    for z in (-0.92, 0.92):
        if open_risers:
            p.prism((-1.92, 0.10, z), (1.92, 2.83, z), 0.075, 0.075, 4, 'metal', up=Z)
        for i in (0, 5, 10, 15):
            h = (i + 1) * rise
            p.box((-1.875 + 0.25 * i, h + 0.47, z), (0.075, 0.94, 0.075), 'metal')
        p.prism((-1.875, rise + 0.94, z), (1.875, 2.958 + 0.94, z), 0.055, 0.055, 6, 'secondary', up=Z)
    if open_risers:
        p.box((-1.875, 0.05, 0), (0.25, 0.10, 1.9), 'metal')


def prop_sim_env_stone_flight(p):
    _flight(p, False)


def prop_sim_env_steel_flight(p):
    _flight(p, True)


def _landing(p, glazed):
    p.box((0, 0.079, 0), (2, 0.158, 2), 'skin')
    for x, z in ((-0.93, -0.93), (-0.93, 0.93), (0.93, 0.93)):
        p.box((x, 0.65, z), (0.1, 0.984, 0.1), 'metal')
    p.box((0, 1.15, 0.93), (1.96, 0.08, 0.1), 'secondary')
    p.box((-0.93, 1.15, -0.05), (0.1, 0.08, 1.86), 'secondary')
    if glazed:
        p.box((0, 0.68, 0.93), (1.76, 0.76, 0.045), 'eye')
        p.box((-0.93, 0.68, 0), (0.045, 0.76, 1.76), 'eye')
    else:
        for offset in (-0.64, -0.32, 0, 0.32, 0.64):
            p.box((offset, 0.65, 0.93), (0.065, 0.984, 0.065), 'metal')
            p.box((-0.93, 0.65, offset), (0.065, 0.984, 0.065), 'metal')


def prop_sim_env_gallery_landing(p):
    _landing(p, False)


def prop_sim_env_office_landing(p):
    _landing(p, True)


def prop_sim_env_dispatch_station(p):
    # A through hall connects the quay to the ticket counter.
    p.box((0, 0.079, 0), (6, 0.158, 4), 'skin')
    for x in (-2.82, 2.82):
        p.box((x, 1.54, 0), (0.24, 2.78, 3.7), 'primary')
        for z in (-1.76, 1.76):
            p.box((x * 0.72, 1.54, z), (1.45, 2.78, 0.24), 'primary')
            p.box((x * 0.72, 1.67, z * 1.07), (1.02, 1.12, 0.12), 'eye')
    for side in (-1, 1):
        for z in (-0.94, 0, 0.94):
            p.box((side * 2.945, 1.69, z), (0.04, 1.24, 0.74), 'eye')
            p.box((side * 2.965, 2.06, z), (0.05, 0.055, 0.74), 'skin')
        p.box((side * 2.955, 1.04, 0), (0.09, 0.1, 2.88), 'skin')
    for z in (-1.76, 1.76):
        p.box((0, 2.71, z), (2.8, 0.34, 0.30), 'skin')
        p.box((0, 2.71, z * 1.09), (1.40, 0.22, 0.06), 'metal')
    p.box((2.22, 0.59, 0), (1.16, 0.87, 1.74), 'primary')
    p.box((2.22, 1.08, 0), (1.28, 0.12, 1.84), 'skin')
    p.box((0, 3.04, 0), (6, 0.25, 4), 'secondary')
    gable_roof(p, 0, 3.165, 0, 6, 3.86, 1.20, 'metal', along='x', overhang=0)
    p.box((-1.7, 4.65, 0), (1.65, 2.05, 1.65), 'primary')
    for z in (-0.84, 0.84):
        p.box((-1.7, 5.08, z), (1.12, 0.86, 0.08), 'secondary')
        for i in range(3):
            p.box((-1.7, 4.81 + 0.25 * i, z * 1.07), (1.18, 0.09, 0.14), 'skin')
    p.box((-1.7, 5.77, 0), (1.94, 0.20, 1.94), 'skin')
    p.box((-1.7, 6.48, 0), (1.92, 1.22, 1.92), 'metal', taper=0.16)
    p.prism((-1.7, 7.08, 0), (-1.7, 7.82, 0), 0.065, 0.03, 6, 'accent', up=Z)


def prop_sim_env_crossing_signal(p):
    # Signal-yellow 360-degree post traffic light with hooded visors and pedestrian walk box.
    p.box((0, 0.1, 0), (0.36, 0.2, 0.36), 'metal', taper=0.8)
    p.prism((0, 0.2, 0), (0, 3.32, 0), 0.085, 0.07, 8, 'metal', up=Z)
    # Full 360-degree yellow signal housing ('primary' is signal yellow in color-direction.json).
    p.box((0, 2.97, 0.13), (0.38, 1.04, 0.30), 'primary', bevel=0.025, ao=0.04)
    for y, role in ((2.68, 'hair'), (2.97, 'primary'), (3.26, 'accent')):
        p.prism((0, y, 0.275), (0, y, 0.292), 0.125, 0.125, 10, 'secondary', ao=-0.16)
        p.prism((0, y, 0.288), (0, y, 0.312), 0.105, 0.10, 10, role, ao=0.22)
        p.box((0, y + 0.125, 0.36), (0.30, 0.032, 0.18), 'primary', ao=0.02)
        for sx in (-0.145, 0.145):
            p.box((sx, y + 0.065, 0.33), (0.028, 0.12, 0.12), 'primary', ao=-0.04)
    # Pedestrian WALK / DON'T WALK box at eye level + push-button unit.
    p.box((0, 2.02, 0.13), (0.30, 0.36, 0.24), 'primary', bevel=0.02, ao=0.02)
    p.box((0, 2.02, 0.255), (0.22, 0.28, 0.02), 'secondary', ao=-0.12)
    p.box((0, 2.08, 0.27), (0.14, 0.08, 0.012), 'accent', ao=0.18)
    p.box((0, 1.96, 0.27), (0.10, 0.08, 0.012), 'hair', ao=0.18)
    p.box((0, 1.07, 0.09), (0.18, 0.28, 0.16), 'primary', bevel=0.015)
    p.box((0, 1.05, 0.175), (0.08, 0.08, 0.02), 'metal', ao=0.10)


def prop_sim_env_tram_shelter(p):
    # Framed glazed transit shelter with perimeter mullions, roof fascia ribs, bench and route map.
    for x in (-1.65, 1.65):
        p.box((x, 1.23, -0.62), (0.16, 2.46, 0.17), 'metal')
        p.box((x, 0.08, -0.62), (0.26, 0.16, 0.26), 'secondary')
        # Side glass windbreak panels with framed mullions.
        p.box((x, 1.24, -0.04), (0.05, 1.72, 1.00), 'eye', ao=0.08)
        for y in (0.36, 2.12):
            p.box((x, y, -0.04), (0.09, 0.07, 1.12), 'secondary')
        p.box((x, 1.24, 0.50), (0.09, 1.84, 0.08), 'secondary')
    # Back glazed screen divided into 3 framed bays with top/bottom rails and vertical mullions.
    p.box((0, 1.26, -0.62), (3.16, 1.72, 0.05), 'eye', ao=0.06)
    for y in (0.36, 1.26, 2.14):
        p.box((0, y, -0.62), (3.24, 0.075, 0.11), 'secondary')
    for x in (-0.56, 0.56):
        p.box((x, 1.26, -0.62), (0.08, 1.86, 0.11), 'secondary')
    # Cantilevered roof canopy with ribs and accent fascia.
    p.box((0, 2.51, 0), (3.72, 0.15, 1.64), 'primary', bevel=0.02)
    p.box((0, 2.46, 0.78), (3.74, 0.25, 0.10), 'accent', ao=0.06)
    for x in (-1.56, -0.56, 0.56, 1.56):
        p.box((x, 2.40, 0.04), (0.08, 0.09, 1.48), 'secondary')
    # Bench & double-sided framed transit map display box.
    for x in (-1.05, 0.15):
        p.box((x, 0.21, -0.24), (0.12, 0.42, 0.40), 'metal')
    p.box((-0.45, 0.46, -0.24), (1.86, 0.08, 0.46), 'skin', bevel=0.015)
    p.box((1.12, 1.38, -0.62), (0.86, 1.24, 0.16), 'secondary', bevel=0.015)
    for sz in (-0.705, -0.535):
        p.box((1.12, 1.38, sz), (0.72, 1.06, 0.02), 'skin', ao=0.10)
        for i in range(4):
            p.box((1.08, 1.08 + 0.18 * i, sz + (0.014 if sz > -0.62 else -0.014)), (0.50, 0.05, 0.012),
                  'accent' if i == 3 else 'primary')


def prop_sim_env_ticket_validator(p):
    p.box((0, 0.48, 0), (0.23, 0.96, 0.25), 'metal')
    p.box((0, 1.16, 0), (0.4, 0.48, 0.4), 'accent', corner=0.055)
    p.box((0, 1.24, 0.21), (0.26, 0.19, 0.04), 'eye')
    p.box((0, 1.06, 0.23), (0.25, 0.045, 0.09), 'secondary')


def prop_sim_env_florist_buckets(p):
    p.box((0, 0.16, 0), (1.56, 0.32, 0.76), 'primary')
    for x in (-0.50, 0, 0.50):
        p.lathe([(0.11, 0.32), (0.18, 0.65)], 8, 'metal', center=(x, 0, 0), cap_end=True)
        for dx, h in ((-0.11, 0.96), (0.02, 1.09), (0.14, 0.90)):
            p.prism((x, 0.61, 0), (x + dx, h, dx), 0.024, 0.02, 4, 'hair', up=X)
            p.lathe(
                [(0.05, h - 0.06), (0.12, h), (0.06, h + 0.07)],
                6,
                'accent' if dx < 0.1 else 'skin',
                center=(x + dx, 0, dx),
                cap_end=True,
            )


def prop_sim_env_dispatch_desk(p):
    p.box((-0.54, 0.36, 0), (0.48, 0.72, 0.68), 'secondary')
    for h in (0.20, 0.51):
        p.box((-0.54, h, 0.35), (0.43, 0.27, 0.035), 'primary')
        p.box((-0.54, h + 0.06, 0.38), (0.16, 0.035, 0.04), 'metal')
    for z in (-0.30, 0.30):
        p.box((0.70, 0.36, z), (0.09, 0.72, 0.09), 'metal')
    p.box((0, 0.76, 0), (1.7, 0.08, 0.84), 'primary')
    p.box((0.25, 0.88, -0.21), (0.11, 0.16, 0.15), 'metal')
    p.box((0.25, 1.16, -0.21), (0.70, 0.42, 0.08), 'secondary')
    p.box((0.25, 1.16, -0.16), (0.64, 0.36, 0.025), 'eye')
    p.box((0.25, 0.82, 0.11), (0.52, 0.04, 0.19), 'metal')


def prop_sim_env_fish_counter(p):
    for x in (-0.72, 0.72):
        p.box((x, 0.44, 0), (0.12, 0.88, 0.76), 'primary')
    p.box((0, 0.30, 0), (1.44, 0.10, 0.55), 'primary')
    p.box((0, 0.87, 0), (1.70, 0.12, 0.82), 'skin')
    for z in (-0.41, 0.41):
        p.box((0, 0.94, z), (1.80, 0.20, 0.08), 'metal')
    for x in (-0.86, 0.86):
        p.box((x, 0.94, 0), (0.08, 0.20, 0.74), 'metal')
    # Three fish lie across the ice. Each tail opens into a fan.
    for x in (-0.55, 0, 0.55):
        p.loft(
            [
                [(x - w, h, z), (x, h + t, z), (x + w, h, z), (x, h - t, z)]
                for z, w, h, t in (
                    (-0.33, 0.13, 0.996, 0.02),
                    (-0.19, 0.045, 0.98, 0.045),
                    (0.06, 0.13, 1.01, 0.08),
                    (0.28, 0.10, 0.99, 0.06),
                    (0.34, 0.035, 0.99, 0.025),
                )
            ],
            'eye',
            cap_start=True,
            cap_end=True,
        )
        p.box((x - 0.06, 1.033, 0.22), (0.04, 0.03, 0.04), 'secondary')


def prop_sim_env_litter_bin(p):
    p.lathe(
        [(0.28, 0), (0.34, 0.08), (0.34, 0.70), (0.38, 0.76), (0.38, 0.82), (0.28, 0.82), (0.28, 0.65)],
        10,
        'metal',
        cap_start=True,
        cap_end=True,
    )
    for x in (-0.29, 0.29):
        p.box((x, 0.90, 0), (0.07, 0.24, 0.12), 'secondary')
    p.lathe([(0.40, 1.02), (0.40, 1.07), (0.25, 1.15)], 10, 'primary', cap_start=True, cap_end=True)


def prop_sim_env_quay_water(p):
    p.box((0, 0.035, 0), (2, 0.07, 2), 'eye')
    for x, z, length in ((-0.45, -0.29, 0.53), (-0.26, -0.21, 0.30), (0.42, 0.34, 0.75)):
        p.box((x, 0.073, z), (length, 0.006, 0.035), 'metal', taper=0.71)


def prop_sim_env_lock_gate(p):
    # Two leaves meet at a shallow angle across the eight metre cut.
    for side in (-1, 1):
        for i in range(8):
            x = side * (0.25 + 0.5 * i)
            z = 0.25 - 0.07 * i
            p.box((x, 0.59, z), (0.5, 1.18, 0.28), 'primary')
        for h in (0.35, 0.98):
            p.prism((0, h, 0.42), (side * 3.94, h, -0.10), 0.10, 0.10, 4, 'metal', up=Z)
        p.box((side * 3.85, 0.86, -0.21), (0.30, 1.72, 0.40), 'secondary')
        p.box((side * 3.26, 1.49, -0.21), (1.45, 0.21, 0.25), 'accent')


def prop_sim_env_bridge_footing(p):
    p.box((0, 0.13, 0), (4, 0.26, 2), 'secondary')
    p.box((0, 0.34, 0), (4, 0.16, 2), 'skin')


def prop_sim_env_refuge_crossing(p):
    p.box((0, 0.035, 0), (2, 0.07, 2), 'secondary')
    for x in (-0.63, -0.21, 0.21, 0.63):
        p.box((x, 0.073, 0), (0.23, 0.006, 1.45), 'skin')
    for z in (-0.9, 0.9):
        p.box((0, 0.055, z), (1.5, 0.11, 0.2), 'metal', corner=0.08)
        for x in (-0.56, 0.56):
            p.box((x, 0.41, z), (0.10, 0.60, 0.11), 'primary')
            p.box((x, 0.65, z), (0.11, 0.09, 0.12), 'skin')


ENVIRONMENT_PROPS = (
    (prop_sim_env_bridge_footing, 'Bridge Foundation'),
    (prop_sim_env_refuge_crossing, 'Refuge Crossing'),
    (prop_sim_env_lock_gate, 'Mitre Lock Gate'),
    (prop_sim_env_sash_bay, 'Masonry Sash Bay'),
    (prop_sim_env_stone_portal, 'Masonry Entry'),
    (prop_sim_env_quoin_corner, 'Masonry Corner'),
    (prop_sim_env_parquet_floor, 'Parquet Floor'),
    (prop_sim_env_curtain_bay, 'Curtain Wall Bay'),
    (prop_sim_env_curtain_door, 'Curtain Wall Entry'),
    (prop_sim_env_glass_return, 'Curtain Wall Corner'),
    (prop_sim_env_access_floor, 'Raised Access Floor'),
    (prop_sim_env_stone_flight, 'Stone Stair Flight'),
    (prop_sim_env_steel_flight, 'Steel Stair Flight'),
    (prop_sim_env_gallery_landing, 'Gallery Landing'),
    (prop_sim_env_office_landing, 'Office Landing'),
    (prop_sim_env_dispatch_station, 'Quay Dispatch Station'),
    (prop_sim_env_crossing_signal, 'Crossing Signal'),
    (prop_sim_env_tram_shelter, 'Tram Shelter'),
    (prop_sim_env_ticket_validator, 'Ticket Validator'),
    (prop_sim_env_dispatch_desk, 'Dispatch Desk'),
    (prop_sim_env_fish_counter, 'Fresh Fish Counter'),
    (prop_sim_env_litter_bin, 'Covered Litter Bin'),
    (prop_sim_env_florist_buckets, 'Cut Flower Display'),
    (prop_sim_env_quay_water, 'Quay Water'),
)

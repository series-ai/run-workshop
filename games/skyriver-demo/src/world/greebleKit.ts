/**
 * Procedural low-poly greeble vocabulary module.
 *
 * This module defines low-poly geometric parts for building surfaces.
 * It imports no external libraries.
 */

/**
 * Single greeble box component in local coordinates.
 */
export interface GreebleBox {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

/**
 * Immutable registry of all eighteen greeble categories and their variants.
 */
export const GREEBLE_VOCABULARY = Object.freeze([
  {
    category: 'panel-break',
    placement: 'wall',
    variants: ['recess-seam', 'stepped-fascia', 'expansion-joint'],
  },
  {
    category: 'riser-pipe',
    placement: 'wall',
    variants: ['single-riser', 'twin-riser', 'flanged-riser'],
  },
  {
    category: 'duct-run',
    placement: 'wall',
    variants: ['l-elbow-duct', 'offset-z-duct', 't-junction-duct'],
  },
  {
    category: 'vent',
    placement: 'wall',
    variants: ['louver-slats', 'box-louver', 'twin-bank-vent'],
  },
  {
    category: 'window-hood',
    placement: 'wall',
    variants: ['bracketed-awning', 'boxed-hood', 'strut-canopy'],
  },
  {
    category: 'cable-run',
    placement: 'wall',
    variants: ['stepped-tray-bundle', 'cascading-conduits', 'stepped-junction-trunk'],
  },
  {
    category: 'tank',
    placement: 'roof',
    variants: ['vertical-stepped-tank', 'horizontal-saddle-tank', 'twin-capsule-tank'],
  },
  {
    category: 'silo',
    placement: 'roof',
    variants: ['tall-stepped-silo', 'hopper-base-silo', 'triple-cluster-silo'],
  },
  {
    category: 'climate-unit',
    placement: 'roof',
    variants: ['fan-chiller-bank', 'dual-coil-condenser', 'air-handler-package'],
  },
  {
    category: 'exhaust-stack',
    placement: 'roof',
    variants: ['flanged-chimney', 'twin-flanged-stacks', 'stepped-diameter-stack'],
  },
  {
    category: 'machinery-block',
    placement: 'roof',
    variants: ['pump-skid', 'generator-housing', 'transformer-substation'],
  },
  {
    category: 'warning-beacon',
    placement: 'roof',
    variants: ['pylon-beacon', 'pedestal-beacon', 'tri-post-beacon'],
  },
  {
    category: 'catwalk',
    placement: 'ledge',
    variants: ['service-walkway', 'extended-walkway', 'railed-platform'],
  },
  {
    category: 'grating',
    placement: 'ledge',
    variants: ['slotted-deck', 'tread-plate', 'drainage-mesh'],
  },
  {
    category: 'ladder',
    placement: 'hanging',
    variants: ['straight-ladder', 'caged-ladder', 'offset-step-ladder'],
  },
  {
    category: 'strut',
    placement: 'hanging',
    variants: ['diagonal-knee-brace', 'v-strut-bracket', 'stepped-cantilever'],
  },
  {
    category: 'service-door',
    placement: 'ledge',
    variants: ['single-leaf-recess', 'industrial-double-door', 'heavy-bulkhead'],
  },
  {
    category: 'billboard-frame',
    placement: 'ledge',
    variants: ['lattice-truss', 'post-mount-frame', 'dual-panel-frame'],
  },
] as const);

for (const entry of GREEBLE_VOCABULARY) {
  Object.freeze(entry.variants);
  Object.freeze(entry);
}

/** Greeble category name derived from the registry. */
export type GreebleCategory = (typeof GREEBLE_VOCABULARY)[number]['category'];

/** Greeble placement type derived from the registry. */
export type GreeblePlacement = (typeof GREEBLE_VOCABULARY)[number]['placement'];

/** Reserve one complete set of forms before the roof detail pass. */
export const GREEBLE_COPY_BOX_COUNT = GREEBLE_VOCABULARY.reduce((total, entry) =>
  total + [0, 1, 2].reduce((count, variant) => count + createGreeblePart(entry.category, variant).length, 0), 0);

/** Wall-anchored box helper. Ensures minZ >= 0. */
function wallBox(
  x: number,
  y: number,
  minZ: number,
  sx: number,
  sy: number,
  sz: number,
): GreebleBox {
  return {
    x,
    y,
    z: minZ + sz * 0.5,
    sx,
    sy,
    sz,
  };
}

/** Roof-anchored box helper. Ensures minY >= 0. */
function roofBox(
  x: number,
  minY: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
): GreebleBox {
  return {
    x,
    y: minY + sy * 0.5,
    z,
    sx,
    sy,
    sz,
  };
}

function buildPanelBreak(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      wallBox(0, 0, 0, 3.6, 2.8, 0.04),
      wallBox(-0.95, 0, 0.04, 1.6, 2.7, 0.08),
      wallBox(0.95, 0, 0.04, 1.6, 2.7, 0.08),
      wallBox(0, 0, 0.08, 3.6, 0.12, 0.06),
    ];
  }
  if (variant === 1) {
    return [
      wallBox(0, -0.75, 0, 4.0, 1.4, 0.08),
      wallBox(0, 0.75, 0, 4.0, 1.4, 0.16),
      wallBox(0, 0, 0.08, 4.2, 0.18, 0.12),
      wallBox(0, 1.45, 0.12, 4.2, 0.1, 0.08),
    ];
  }
  return [
    wallBox(-1.05, 0, 0, 1.9, 3.2, 0.12),
    wallBox(1.05, 0, 0, 1.9, 3.2, 0.12),
    wallBox(0, 0, 0, 0.2, 3.2, 0.04),
    wallBox(0, -1.0, 0.12, 0.5, 0.15, 0.06),
    wallBox(0, 0, 0.12, 0.5, 0.15, 0.06),
    wallBox(0, 1.0, 0.12, 0.5, 0.15, 0.06),
  ];
}

function buildRiserPipe(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      wallBox(0, 0, 0.12, 0.25, 6.0, 0.25),
      wallBox(0, -2.0, 0, 0.15, 0.12, 0.12),
      wallBox(0, -2.0, 0.1, 0.38, 0.14, 0.29),
      wallBox(0, 0, 0, 0.15, 0.12, 0.12),
      wallBox(0, 0, 0.1, 0.38, 0.14, 0.29),
      wallBox(0, 2.0, 0, 0.15, 0.12, 0.12),
      wallBox(0, 2.0, 0.1, 0.38, 0.14, 0.29),
      wallBox(0, 0.9, 0.1, 0.32, 0.25, 0.32),
    ];
  }
  if (variant === 1) {
    return [
      wallBox(-0.35, 0, 0.12, 0.2, 6.5, 0.2),
      wallBox(0.35, 0, 0.12, 0.2, 6.5, 0.2),
      wallBox(0, -2.2, 0, 0.9, 0.12, 0.12),
      wallBox(0, -2.2, 0.1, 1.1, 0.12, 0.24),
      wallBox(0, 0, 0, 0.9, 0.12, 0.12),
      wallBox(0, 0, 0.1, 1.1, 0.12, 0.24),
      wallBox(0, 2.2, 0, 0.9, 0.12, 0.12),
      wallBox(0, 2.2, 0.1, 1.1, 0.12, 0.24),
      wallBox(0, 2.8, 0.12, 0.8, 0.18, 0.18),
    ];
  }
  return [
    wallBox(0, -1.6, 0.16, 0.36, 3.0, 0.36),
    wallBox(0, 1.5, 0.16, 0.28, 2.8, 0.28),
    wallBox(0, -0.06, 0.12, 0.54, 0.1, 0.54),
    wallBox(0, 0.06, 0.12, 0.54, 0.1, 0.54),
    wallBox(0, -2.2, 0, 0.2, 0.16, 0.16),
    wallBox(0, -2.2, 0.14, 0.5, 0.18, 0.4),
    wallBox(0, 2.2, 0, 0.18, 0.14, 0.16),
    wallBox(0, 2.2, 0.14, 0.42, 0.16, 0.32),
  ];
}

function buildDuctRun(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      wallBox(-1.4, 1.8, 0, 0.8, 0.8, 0.12),
      wallBox(-0.7, 1.8, 0.12, 1.6, 0.6, 0.6),
      wallBox(0.3, 1.8, 0.12, 0.65, 0.65, 0.6),
      wallBox(0.3, -0.2, 0.12, 0.6, 3.4, 0.6),
      wallBox(0.3, -1.2, 0, 0.2, 0.12, 0.12),
      wallBox(0.3, -1.2, 0.1, 0.8, 0.14, 0.64),
      wallBox(0.3, 1.4, 0.1, 0.72, 0.1, 0.64),
    ];
  }
  if (variant === 1) {
    return [
      wallBox(-0.8, -1.5, 0.15, 0.55, 2.6, 0.55),
      wallBox(-0.8, 0.0, 0.15, 0.62, 0.62, 0.55),
      wallBox(0, 0.0, 0.15, 1.6, 0.55, 0.55),
      wallBox(0.8, 0.0, 0.15, 0.62, 0.62, 0.55),
      wallBox(0.8, 1.5, 0.15, 0.55, 2.6, 0.55),
      wallBox(-0.8, -2.0, 0, 0.2, 0.15, 0.15),
      wallBox(0.8, 2.0, 0, 0.2, 0.15, 0.15),
    ];
  }
  return [
    wallBox(0, -1.5, 0.15, 0.6, 2.6, 0.6),
    wallBox(0, 0.05, 0.13, 0.8, 0.7, 0.64),
    wallBox(-1.4, 0.05, 0.15, 2.0, 0.55, 0.55),
    wallBox(1.4, 0.05, 0.15, 2.0, 0.55, 0.55),
    wallBox(0, 0.05, 0, 0.4, 0.4, 0.13),
    wallBox(-0.5, 0.05, 0.12, 0.1, 0.68, 0.62),
    wallBox(0.5, 0.05, 0.12, 0.1, 0.68, 0.62),
  ];
}

function buildVent(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    const boxes: GreebleBox[] = [
      wallBox(0, 0, 0, 2.0, 2.4, 0.08),
      wallBox(-0.95, 0, 0.08, 0.15, 2.4, 0.2),
      wallBox(0.95, 0, 0.08, 0.15, 2.4, 0.2),
      wallBox(0, 1.25, 0.06, 2.2, 0.16, 0.28),
      wallBox(0, -1.25, 0.06, 2.2, 0.14, 0.24),
    ];
    for (let i = 0; i < 4; i += 1) {
      boxes.push(wallBox(0, -0.75 + i * 0.5, 0.08, 1.75, 0.18, 0.14));
    }
    return boxes;
  }
  if (variant === 1) {
    return [
      wallBox(0, 0, 0, 2.2, 2.0, 0.06),
      wallBox(0, 0, 0.06, 2.0, 1.8, 0.5),
      wallBox(0, 0.95, 0.06, 2.1, 0.1, 0.56),
      wallBox(0, 0.45, 0.46, 1.8, 0.14, 0.16),
      wallBox(0, 0.05, 0.46, 1.8, 0.14, 0.16),
      wallBox(0, -0.35, 0.46, 1.8, 0.14, 0.16),
      wallBox(0, -0.95, 0.06, 2.0, 0.1, 0.54),
    ];
  }
  return [
    wallBox(0, 0, 0, 3.6, 2.0, 0.1),
    wallBox(0, 0, 0.1, 0.2, 2.0, 0.15),
    wallBox(-0.85, 0.45, 0.1, 1.45, 0.2, 0.12),
    wallBox(-0.85, 0.0, 0.1, 1.45, 0.2, 0.12),
    wallBox(-0.85, -0.45, 0.1, 1.45, 0.2, 0.12),
    wallBox(0.85, 0.45, 0.1, 1.45, 0.2, 0.12),
    wallBox(0.85, 0.0, 0.1, 1.45, 0.2, 0.12),
    wallBox(0.85, -0.45, 0.1, 1.45, 0.2, 0.12),
    wallBox(0, 1.05, 0.08, 3.8, 0.12, 0.18),
  ];
}

function buildWindowHood(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      wallBox(0, 0.4, 0, 3.4, 0.25, 0.08),
      wallBox(0, 0.4, 0.08, 3.2, 0.12, 1.4),
      wallBox(0, 0.32, 1.44, 3.2, 0.16, 0.06),
      wallBox(-1.3, 0.0, 0, 0.15, 0.5, 0.35),
      wallBox(-1.3, 0.15, 0.35, 0.15, 0.35, 0.45),
      wallBox(-1.3, 0.3, 0.8, 0.15, 0.2, 0.5),
      wallBox(1.3, 0.0, 0, 0.15, 0.5, 0.35),
      wallBox(1.3, 0.15, 0.35, 0.15, 0.35, 0.45),
      wallBox(1.3, 0.3, 0.8, 0.15, 0.2, 0.5),
    ];
  }
  if (variant === 1) {
    return [
      wallBox(0, 0.2, 0, 3.0, 1.6, 0.06),
      wallBox(0, 0.95, 0.06, 2.8, 0.14, 1.2),
      wallBox(-1.35, 0.2, 0.06, 0.12, 1.4, 1.15),
      wallBox(1.35, 0.2, 0.06, 0.12, 1.4, 1.15),
      wallBox(-1.35, -0.6, 0, 0.16, 0.25, 0.4),
      wallBox(1.35, -0.6, 0, 0.16, 0.25, 0.4),
      wallBox(0, 0.95, 1.2, 2.8, 0.18, 0.08),
    ];
  }
  return [
    wallBox(0, -0.1, 0, 3.6, 0.14, 1.5),
    wallBox(0, -0.18, 1.44, 3.6, 0.14, 0.08),
    wallBox(-1.4, 1.2, 0, 0.25, 0.35, 0.08),
    wallBox(1.4, 1.2, 0, 0.25, 0.35, 0.08),
    wallBox(-1.4, 0.9, 0.08, 0.1, 0.35, 0.4),
    wallBox(-1.4, 0.5, 0.48, 0.1, 0.35, 0.45),
    wallBox(-1.4, 0.15, 0.93, 0.1, 0.3, 0.45),
    wallBox(1.4, 0.9, 0.08, 0.1, 0.35, 0.4),
    wallBox(1.4, 0.5, 0.48, 0.1, 0.35, 0.45),
    wallBox(1.4, 0.15, 0.93, 0.1, 0.3, 0.45),
  ];
}

function buildCableRun(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      wallBox(0, -2.0, 0, 0.7, 0.1, 0.15),
      wallBox(0, 0.0, 0, 0.7, 0.1, 0.15),
      wallBox(0, 2.0, 0, 0.7, 0.1, 0.15),
      wallBox(0, 0, 0.15, 0.6, 5.8, 0.06),
      wallBox(0, 0, 0.21, 0.48, 5.8, 0.1),
      wallBox(0, 0, 0.31, 0.3, 5.8, 0.1),
      wallBox(0, -1.0, 0.2, 0.55, 0.08, 0.23),
      wallBox(0, 1.0, 0.2, 0.55, 0.08, 0.23),
    ];
  }
  if (variant === 1) {
    return [
      wallBox(0, -1.0, 0, 0.9, 0.12, 0.1),
      wallBox(0, 1.0, 0, 0.9, 0.12, 0.1),
      wallBox(-0.3, 0, 0.1, 0.16, 6.0, 0.16),
      wallBox(0, -0.6, 0.1, 0.16, 4.8, 0.16),
      wallBox(0.3, -1.4, 0.1, 0.16, 3.2, 0.16),
      wallBox(0.3, 0.4, 0.08, 0.36, 0.4, 0.24),
      wallBox(0, 2.0, 0.08, 0.36, 0.4, 0.24),
    ];
  }
  return [
    wallBox(0, -2.0, 0.12, 0.28, 2.5, 0.2),
    wallBox(0, 0, 0, 0.8, 0.9, 0.1),
    wallBox(0, 0, 0.1, 0.7, 0.8, 0.3),
    wallBox(0, 0, 0.4, 0.6, 0.7, 0.08),
    wallBox(-0.2, 1.8, 0.12, 0.16, 2.6, 0.16),
    wallBox(0.2, 1.8, 0.12, 0.16, 2.6, 0.16),
    wallBox(0.42, 0, 0.14, 0.15, 0.2, 0.16),
  ];
}

function buildTank(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      roofBox(0, 0, 0, 3.4, 0.4, 3.4),
      roofBox(0, 0.4, 0, 2.8, 4.0, 2.8),
      roofBox(0, 0.4, 0, 3.0, 4.0, 2.0),
      roofBox(0, 0.4, 0, 2.0, 4.0, 3.0),
      roofBox(0, 4.4, 0, 2.5, 0.35, 2.5),
      roofBox(0, 4.75, 0, 1.8, 0.35, 1.8),
      roofBox(0, 5.1, 0, 1.0, 0.3, 1.0),
      roofBox(0, 5.4, 0, 0.3, 0.45, 0.3),
      roofBox(1.5, 0.4, 0, 0.22, 4.2, 0.22),
    ];
  }
  if (variant === 1) {
    return [
      roofBox(-1.4, 0, 0, 0.4, 0.8, 2.4),
      roofBox(1.4, 0, 0, 0.4, 0.8, 2.4),
      roofBox(0, 0.7, 0, 4.2, 2.0, 2.0),
      roofBox(-2.2, 0.85, 0, 0.25, 1.7, 1.7),
      roofBox(-2.4, 1.05, 0, 0.15, 1.3, 1.3),
      roofBox(2.2, 0.85, 0, 0.25, 1.7, 1.7),
      roofBox(2.4, 1.05, 0, 0.15, 1.3, 1.3),
      roofBox(0, 2.7, 0, 0.8, 0.4, 0.8),
      roofBox(0, 3.1, 0, 0.9, 0.08, 0.9),
    ];
  }
  return [
    roofBox(0, 0, 0, 4.6, 0.35, 2.6),
    roofBox(-1.2, 0.35, 0, 1.8, 3.4, 1.8),
    roofBox(-1.2, 3.75, 0, 1.4, 0.3, 1.4),
    roofBox(-1.2, 4.05, 0, 0.8, 0.25, 0.8),
    roofBox(1.2, 0.35, 0, 1.8, 3.4, 1.8),
    roofBox(1.2, 3.75, 0, 1.4, 0.3, 1.4),
    roofBox(1.2, 4.05, 0, 0.8, 0.25, 0.8),
    roofBox(0, 2.6, 0, 1.2, 0.25, 0.25),
  ];
}

function buildSilo(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      roofBox(0, 0, 0, 3.6, 0.6, 3.6),
      roofBox(0, 0.6, 0, 3.0, 9.4, 3.0),
      roofBox(0, 0.6, 0, 3.2, 9.4, 2.2),
      roofBox(0, 0.6, 0, 2.2, 9.4, 3.2),
      roofBox(0, 10.0, 0, 2.8, 0.6, 2.8),
      roofBox(0, 10.6, 0, 2.0, 0.5, 2.0),
      roofBox(0, 11.1, 0, 1.2, 0.5, 1.2),
      roofBox(0, 11.6, 0, 0.5, 0.4, 0.5),
      roofBox(1.6, 0.6, 0, 0.25, 9.4, 0.35),
    ];
  }
  if (variant === 1) {
    return [
      roofBox(-1.2, 0, -1.2, 0.35, 2.2, 0.35),
      roofBox(1.2, 0, -1.2, 0.35, 2.2, 0.35),
      roofBox(-1.2, 0, 1.2, 0.35, 2.2, 0.35),
      roofBox(1.2, 0, 1.2, 0.35, 2.2, 0.35),
      roofBox(0, 0.8, 0, 1.6, 1.4, 1.6),
      roofBox(0, 2.2, 0, 3.2, 6.8, 3.2),
      roofBox(0, 9.0, 0, 2.6, 0.5, 2.6),
      roofBox(0, 9.5, 0, 1.6, 0.4, 1.6),
      roofBox(0, 0, 0, 0.5, 0.8, 0.5),
    ];
  }
  return [
    roofBox(0, 0, 0, 7.2, 0.4, 2.8),
    roofBox(0, 0.4, 0, 2.2, 8.6, 2.2),
    roofBox(0, 9.0, 0, 1.6, 0.5, 1.6),
    roofBox(-2.2, 0.4, 0, 1.8, 7.0, 1.8),
    roofBox(-2.2, 7.4, 0, 1.3, 0.4, 1.3),
    roofBox(2.2, 0.4, 0, 1.8, 7.0, 1.8),
    roofBox(2.2, 7.4, 0, 1.3, 0.4, 1.3),
    roofBox(0, 6.2, 0, 5.2, 0.3, 0.7),
  ];
}

function buildClimateUnit(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      roofBox(0, 0, 0, 4.4, 0.3, 2.6),
      roofBox(0, 0.3, 0, 4.0, 1.4, 2.2),
      roofBox(0, 1.7, 0, 3.6, 0.8, 1.8),
      roofBox(-1.0, 2.5, 0, 1.2, 0.35, 1.2),
      roofBox(-1.0, 2.5, 0, 0.35, 0.45, 0.35),
      roofBox(1.0, 2.5, 0, 1.2, 0.35, 1.2),
      roofBox(1.0, 2.5, 0, 0.35, 0.45, 0.35),
      roofBox(-2.1, 0.4, 0, 0.25, 1.0, 0.9),
    ];
  }
  if (variant === 1) {
    return [
      roofBox(0, 0, -0.9, 5.0, 0.35, 0.3),
      roofBox(0, 0, 0.9, 5.0, 0.35, 0.3),
      roofBox(0, 0.35, 0, 4.6, 1.2, 2.0),
      roofBox(0, 1.55, -0.5, 4.2, 0.7, 0.5),
      roofBox(0, 1.55, 0.5, 4.2, 0.7, 0.5),
      roofBox(-1.2, 2.25, 0, 1.3, 0.3, 1.3),
      roofBox(1.2, 2.25, 0, 1.3, 0.3, 1.3),
      roofBox(2.4, 0.6, 0, 0.2, 1.6, 0.2),
    ];
  }
  return [
    roofBox(0, 0, 0, 6.2, 0.35, 2.2),
    roofBox(-2.0, 0.35, 0, 1.8, 1.8, 2.0),
    roofBox(0, 0.35, 0, 2.0, 1.5, 1.9),
    roofBox(1.9, 0.35, 0, 1.8, 2.1, 2.0),
    roofBox(1.9, 2.45, 0, 1.2, 0.5, 1.2),
    roofBox(-0.2, 1.85, 0, 0.9, 0.1, 0.9),
    roofBox(0, 0.5, 1.05, 1.2, 0.9, 0.2),
  ];
}

function buildExhaustStack(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      roofBox(0, 0, 0, 2.4, 0.5, 2.4),
      roofBox(0, 0.5, 0, 1.0, 4.2, 1.0),
      roofBox(0, 4.7, 0, 1.45, 0.25, 1.45),
      roofBox(0, 4.95, 0, 0.85, 4.2, 0.85),
      roofBox(0, 9.15, 0, 1.25, 0.25, 1.25),
      roofBox(0, 9.4, 0, 0.7, 0.6, 0.7),
      roofBox(0, 1.0, 0.55, 0.35, 0.45, 0.3),
    ];
  }
  if (variant === 1) {
    return [
      roofBox(0, 0, 0, 3.4, 0.45, 1.8),
      roofBox(-0.85, 0.45, 0, 0.7, 3.5, 0.7),
      roofBox(-0.85, 3.95, 0, 1.05, 0.2, 1.05),
      roofBox(-0.85, 4.15, 0, 0.6, 3.5, 0.6),
      roofBox(0.85, 0.45, 0, 0.7, 3.5, 0.7),
      roofBox(0.85, 3.95, 0, 1.05, 0.2, 1.05),
      roofBox(0.85, 4.15, 0, 0.6, 3.5, 0.6),
      roofBox(0, 3.95, 0, 1.1, 0.2, 0.3),
      roofBox(0, 6.8, 0, 1.1, 0.15, 0.25),
    ];
  }
  return [
    roofBox(0, 0, 0, 2.8, 0.6, 2.8),
    roofBox(0, 0.6, 0, 1.6, 2.6, 1.6),
    roofBox(0, 3.2, 0, 1.9, 0.3, 1.9),
    roofBox(0, 3.5, 0, 1.1, 3.8, 1.1),
    roofBox(0, 7.3, 0, 1.45, 0.25, 1.45),
    roofBox(0, 7.55, 0, 0.75, 3.8, 0.75),
    roofBox(0, 11.5, 0, 1.3, 0.2, 1.3),
    roofBox(0, 11.35, 0, 0.5, 0.15, 0.5),
  ];
}

function buildMachineryBlock(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      roofBox(0, 0, 0, 4.2, 0.3, 2.4),
      roofBox(0, 0.3, 0, 3.8, 0.3, 2.0),
      roofBox(-1.0, 0.6, 0, 1.3, 1.2, 1.2),
      roofBox(-1.0, 0.9, 0.65, 0.35, 0.45, 0.25),
      roofBox(-0.2, 0.7, 0, 0.4, 0.7, 0.7),
      roofBox(0.8, 0.6, 0, 1.1, 1.5, 1.4),
      roofBox(0.8, 2.1, 0, 0.35, 1.0, 0.35),
      roofBox(0.8, 3.1, 0, 0.55, 0.15, 0.55),
    ];
  }
  if (variant === 1) {
    return [
      roofBox(0, 0, 0, 4.6, 0.35, 2.2),
      roofBox(0, 0.35, 0, 4.4, 0.25, 2.0),
      roofBox(0, 0.6, 0, 4.0, 1.8, 1.8),
      roofBox(2.05, 0.7, 0, 0.2, 1.5, 1.6),
      roofBox(-0.6, 2.4, 0, 1.6, 0.5, 0.6),
      roofBox(-1.2, 2.9, 0, 0.25, 0.9, 0.25),
      roofBox(-1.8, 1.5, 0, 0.35, 0.6, 1.4),
    ];
  }
  return [
    roofBox(0, 0, 0, 4.0, 0.4, 3.2),
    roofBox(0, 0.4, 0, 2.4, 1.9, 2.0),
    roofBox(-1.45, 0.6, 0, 0.4, 1.5, 1.6),
    roofBox(1.45, 0.6, 0, 0.4, 1.5, 1.6),
    roofBox(0, 2.3, -0.4, 1.8, 0.55, 0.65),
    roofBox(-0.6, 2.3, 0.4, 0.22, 0.8, 0.22),
    roofBox(0, 2.3, 0.4, 0.22, 0.8, 0.22),
    roofBox(0.6, 2.3, 0.4, 0.22, 0.8, 0.22),
  ];
}

function buildWarningBeacon(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      roofBox(0, 0, 0, 1.2, 0.25, 1.2),
      roofBox(0, 0.25, 0, 0.55, 1.8, 0.55),
      roofBox(0, 2.05, 0, 0.35, 1.4, 0.35),
      roofBox(0, 3.45, 0, 0.95, 0.15, 0.95),
      roofBox(0, 3.6, 0, 0.55, 0.6, 0.55),
      roofBox(0, 4.2, 0, 0.7, 0.15, 0.7),
      roofBox(0, 4.35, 0, 0.4, 0.12, 0.4),
      roofBox(0, 4.47, 0, 0.1, 0.5, 0.1),
    ];
  }
  if (variant === 1) {
    return [
      roofBox(0, 0, 0, 1.6, 0.35, 1.6),
      roofBox(0, 0.35, 0, 0.8, 0.9, 0.8),
      roofBox(0, 1.25, 0, 0.25, 0.8, 0.25),
      roofBox(0, 2.05, 0, 0.65, 0.12, 0.65),
      roofBox(0, 2.17, 0, 0.45, 0.5, 0.45),
      roofBox(0, 2.67, 0, 0.55, 0.15, 0.55),
      roofBox(-0.3, 2.17, 0, 0.06, 0.6, 0.06),
      roofBox(0.3, 2.17, 0, 0.06, 0.6, 0.06),
    ];
  }
  return [
    roofBox(0, 0, 0, 1.8, 0.2, 1.8),
    roofBox(0, 0.2, -0.65, 0.15, 1.6, 0.15),
    roofBox(-0.55, 0.2, 0.45, 0.15, 1.6, 0.15),
    roofBox(0.55, 0.2, 0.45, 0.15, 1.6, 0.15),
    roofBox(0, 1.8, 0, 1.0, 0.15, 1.0),
    roofBox(0, 1.95, 0, 0.6, 0.65, 0.6),
    roofBox(0, 2.6, 0, 0.75, 0.18, 0.75),
    roofBox(0, 2.78, 0, 0.12, 0.35, 0.12),
  ];
}

function buildCatwalk(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      wallBox(0, 0, 0, 4.0, 0.18, 0.15),
      wallBox(-1.6, -0.295, 0, 0.15, 0.61, 1.4),
      wallBox(0, -0.295, 0, 0.15, 0.61, 1.4),
      wallBox(1.6, -0.295, 0, 0.15, 0.61, 1.4),
      wallBox(0, 0.05, 0.12, 3.8, 0.08, 1.35),
      wallBox(0, 0.15, 1.43, 3.8, 0.14, 0.06),
      wallBox(-1.8, 0.55, 1.43, 0.08, 0.95, 0.06),
      wallBox(0, 0.55, 1.43, 0.08, 0.95, 0.06),
      wallBox(1.8, 0.55, 1.43, 0.08, 0.95, 0.06),
      wallBox(0, 1.05, 1.43, 3.8, 0.06, 0.06),
      wallBox(0, 0.55, 1.43, 3.8, 0.04, 0.04),
      wallBox(-1.8, 1.05, 0.15, 0.06, 0.06, 1.3),
      wallBox(1.8, 1.05, 0.15, 0.06, 0.06, 1.3),
    ];
  }
  if (variant === 1) {
    return [
      wallBox(0, 0, 0, 7.0, 0.2, 0.18),
      wallBox(-2.8, -0.3275, 0, 0.16, 0.695, 1.8),
      wallBox(-0.95, -0.3275, 0, 0.16, 0.695, 1.8),
      wallBox(0.95, -0.3275, 0, 0.16, 0.695, 1.8),
      wallBox(2.8, -0.3275, 0, 0.16, 0.695, 1.8),
      wallBox(0, 0.06, 0.15, 6.8, 0.08, 1.7),
      wallBox(0, 0.16, 1.82, 6.8, 0.14, 0.06),
      wallBox(-3.2, 0.58, 1.82, 0.08, 0.95, 0.06),
      wallBox(-1.1, 0.58, 1.82, 0.08, 0.95, 0.06),
      wallBox(1.1, 0.58, 1.82, 0.08, 0.95, 0.06),
      wallBox(3.2, 0.58, 1.82, 0.08, 0.95, 0.06),
      wallBox(0, 1.08, 1.82, 6.8, 0.06, 0.06),
      wallBox(0, 0.58, 1.82, 6.8, 0.04, 0.04),
    ];
  }
  return [
    wallBox(0, 0, 0, 5.0, 0.22, 0.16),
    wallBox(-1.8, -0.37, 0, 0.18, 0.76, 2.0),
    wallBox(0, -0.37, 0, 0.18, 0.76, 2.0),
    wallBox(1.8, -0.37, 0, 0.18, 0.76, 2.0),
    wallBox(0, 0.06, 0.12, 4.8, 0.1, 1.95),
    wallBox(-2.2, 0.6, 2.02, 0.08, 1.0, 0.06),
    wallBox(2.2, 0.6, 2.02, 0.08, 1.0, 0.06),
    wallBox(0, 1.12, 2.02, 4.8, 0.06, 0.06),
    wallBox(0, 0.6, 2.02, 4.8, 0.04, 0.04),
    wallBox(-2.2, 1.12, 0.12, 0.06, 0.06, 1.92),
    wallBox(2.2, 1.12, 0.12, 0.06, 0.06, 1.92),
  ];
}

function buildGrating(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    const boxes: GreebleBox[] = [
      wallBox(0, 0, 0, 3.2, 0.12, 0.15),
      wallBox(0, 0, 1.55, 3.2, 0.12, 0.15),
      wallBox(-1.55, 0, 0.15, 0.15, 0.12, 1.4),
      wallBox(1.55, 0, 0.15, 0.15, 0.12, 1.4),
      wallBox(0, -0.04, 0.85, 3.0, 0.04, 0.06),
    ];
    for (let i = 0; i < 5; i += 1) {
      boxes.push(wallBox(-1.0 + i * 0.5, 0.02, 0.15, 0.12, 0.08, 1.4));
    }
    return boxes;
  }
  if (variant === 1) {
    const boxes: GreebleBox[] = [
      wallBox(0, 0, 0, 4.0, 0.14, 0.18),
      wallBox(0, 0, 1.82, 4.0, 0.14, 0.18),
      wallBox(-1.8, -0.08, 0, 0.15, 0.12, 1.85),
      wallBox(1.8, -0.08, 0, 0.15, 0.12, 1.85),
    ];
    for (let i = 0; i < 5; i += 1) {
      boxes.push(wallBox(0, 0.03, 0.35 + i * 0.33, 3.8, 0.06, 0.16));
    }
    return boxes;
  }
  return [
    wallBox(0, 0, 0, 2.6, 0.16, 0.15),
    wallBox(0, 0, 1.4, 2.6, 0.16, 0.15),
    wallBox(-1.25, 0, 0.15, 0.15, 0.16, 1.25),
    wallBox(1.25, 0, 0.15, 0.15, 0.16, 1.25),
    wallBox(-0.75, 0.04, 0.15, 0.1, 0.08, 1.25),
    wallBox(-0.25, 0.04, 0.15, 0.1, 0.08, 1.25),
    wallBox(0.25, 0.04, 0.15, 0.1, 0.08, 1.25),
    wallBox(0.75, 0.04, 0.15, 0.1, 0.08, 1.25),
    wallBox(0, 0.06, 0.55, 2.3, 0.04, 0.06),
    wallBox(0, 0.06, 1.05, 2.3, 0.04, 0.06),
  ];
}

function buildLadder(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    const boxes: GreebleBox[] = [
      wallBox(0, -2.0, 0, 0.65, 0.08, 0.22),
      wallBox(0, 0.0, 0, 0.65, 0.08, 0.22),
      wallBox(0, 2.0, 0, 0.65, 0.08, 0.22),
      wallBox(-0.25, 0, 0.22, 0.06, 6.0, 0.08),
      wallBox(0.25, 0, 0.22, 0.06, 6.0, 0.08),
    ];
    for (let i = 0; i < 7; i += 1) {
      boxes.push(wallBox(0, -2.1 + i * 0.7, 0.23, 0.44, 0.05, 0.05));
    }
    return boxes;
  }
  if (variant === 1) {
    const boxes: GreebleBox[] = [
      wallBox(0, -2.6, 0, 0.75, 0.08, 0.25),
      wallBox(0, 0.0, 0, 0.75, 0.08, 0.25),
      wallBox(0, 2.6, 0, 0.75, 0.08, 0.25),
      wallBox(-0.3, 0, 0.25, 0.06, 8.0, 0.08),
      wallBox(0.3, 0, 0.25, 0.06, 8.0, 0.08),
      wallBox(0, 0.5, 0.33, 0.8, 0.06, 0.65),
      wallBox(0, 2.5, 0.33, 0.8, 0.06, 0.65),
      wallBox(0, 1.5, 0.95, 0.06, 3.2, 0.06),
    ];
    for (let i = 0; i < 8; i += 1) {
      boxes.push(wallBox(0, -2.8 + i * 0.8, 0.26, 0.54, 0.05, 0.05));
    }
    return boxes;
  }
  const boxes: GreebleBox[] = [
    wallBox(-0.35, -3.5, 0, 0.6, 0.08, 0.24),
    wallBox(0.0, 0.0, 0, 0.9, 0.1, 0.24),
    wallBox(0.35, 3.5, 0, 0.6, 0.08, 0.24),
    wallBox(-0.6, -2.5, 0.24, 0.06, 5.0, 0.08),
    wallBox(-0.1, -2.5, 0.24, 0.06, 5.0, 0.08),
    wallBox(0, 0.0, 0, 0.9, 0.1, 0.65),
    wallBox(0.1, 2.5, 0.24, 0.06, 5.0, 0.08),
    wallBox(0.6, 2.5, 0.24, 0.06, 5.0, 0.08),
  ];
  for (let i = 0; i < 6; i += 1) {
    boxes.push(wallBox(-0.35, -4.5 + i * 0.8, 0.25, 0.44, 0.05, 0.05));
    boxes.push(wallBox(0.35, 0.5 + i * 0.8, 0.25, 0.44, 0.05, 0.05));
  }
  return boxes;
}

function buildStrut(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      wallBox(0, 1.8, 0, 0.4, 0.4, 0.15),
      wallBox(0, -0.2, 0, 0.4, 0.4, 0.15),
      wallBox(0, 1.45, 0.15, 0.24, 0.45, 0.35),
      wallBox(0, 1.05, 0.5, 0.24, 0.45, 0.35),
      wallBox(0, 0.65, 0.85, 0.24, 0.45, 0.35),
      wallBox(0, 0.25, 1.2, 0.24, 0.45, 0.35),
      wallBox(0, -0.15, 1.55, 0.24, 0.45, 0.35),
      wallBox(0, -0.2, 1.9, 0.35, 0.35, 0.25),
      wallBox(0, -0.2, 0.15, 0.18, 0.18, 1.75),
    ];
  }
  if (variant === 1) {
    return [
      wallBox(0, 2.0, 0, 0.6, 0.35, 0.16),
      wallBox(0, -2.0, 0, 0.6, 0.35, 0.16),
      wallBox(0, 0, 1.85, 0.45, 0.45, 0.3),
      wallBox(0, 1.5, 0.16, 0.2, 0.7, 0.5),
      wallBox(0, 0.9, 0.66, 0.2, 0.7, 0.5),
      wallBox(0, 0.3, 1.16, 0.2, 0.7, 0.69),
      wallBox(0, -1.5, 0.16, 0.2, 0.7, 0.5),
      wallBox(0, -0.9, 0.66, 0.2, 0.7, 0.5),
      wallBox(0, -0.3, 1.16, 0.2, 0.7, 0.69),
    ];
  }
  return [
    wallBox(0, 0, 0, 0.5, 3.2, 0.15),
    wallBox(0, 0.2, 0.15, 0.42, 0.9, 0.75),
    wallBox(0, 0.2, 0.9, 0.34, 0.65, 0.75),
    wallBox(0, 0.2, 1.65, 0.28, 0.45, 0.75),
    wallBox(0, -0.6, 0.15, 0.24, 0.7, 0.45),
    wallBox(0, -0.2, 0.6, 0.24, 0.5, 0.45),
    wallBox(0, 0.7, 1.2, 0.36, 0.15, 1.2),
  ];
}

function buildServiceDoor(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      wallBox(0, 0.06, 0, 1.5, 0.12, 0.4),
      wallBox(-0.65, 1.26, 0, 0.18, 2.28, 0.28),
      wallBox(0.65, 1.26, 0, 0.18, 2.28, 0.28),
      wallBox(0, 2.34, 0, 1.48, 0.24, 0.28),
      wallBox(0, 1.2, 0.06, 1.12, 2.16, 0.1),
      wallBox(0, 1.8, 0.16, 0.6, 0.4, 0.04),
      wallBox(0.42, 1.05, 0.16, 0.12, 0.2, 0.08),
      wallBox(0, 2.5, 0.04, 1.6, 0.1, 0.32),
    ];
  }
  if (variant === 1) {
    return [
      wallBox(0, 0.07, 0, 2.6, 0.14, 0.42),
      wallBox(-1.22, 1.41, 0, 0.22, 2.54, 0.32),
      wallBox(1.22, 1.41, 0, 0.22, 2.54, 0.32),
      wallBox(0, 2.56, 0, 2.66, 0.24, 0.32),
      wallBox(-0.55, 1.34, 0.07, 1.08, 2.4, 0.1),
      wallBox(0.55, 1.34, 0.07, 1.08, 2.4, 0.1),
      wallBox(0, 1.34, 0.17, 0.1, 2.4, 0.06),
      wallBox(-0.55, 1.05, 0.17, 0.8, 0.1, 0.08),
      wallBox(0.55, 1.05, 0.17, 0.8, 0.1, 0.08),
      wallBox(0, 2.74, 0.06, 2.8, 0.12, 0.36),
    ];
  }
  return [
    wallBox(0, 0.15, 0, 1.8, 0.3, 0.45),
    wallBox(-0.8, 1.45, 0, 0.25, 2.3, 0.35),
    wallBox(0.8, 1.45, 0, 0.25, 2.3, 0.35),
    wallBox(0, 2.48, 0, 1.85, 0.24, 0.35),
    wallBox(0, 1.38, 0.08, 1.35, 2.06, 0.14),
    wallBox(0, 1.95, 0.22, 1.1, 0.08, 0.06),
    wallBox(0, 0.85, 0.22, 1.1, 0.08, 0.06),
    wallBox(0, 1.4, 0.22, 0.3, 0.3, 0.12),
    wallBox(-0.75, 1.8, 0.15, 0.15, 0.25, 0.22),
    wallBox(-0.75, 1.0, 0.15, 0.15, 0.25, 0.22),
  ];
}

function buildBillboardFrame(variant: number): readonly GreebleBox[] {
  if (variant === 0) {
    return [
      wallBox(-1.9, 0.12, 0, 0.5, 0.24, 0.7),
      wallBox(1.9, 0.12, 0, 0.5, 0.24, 0.7),
      wallBox(-1.9, 1.7, 0.45, 0.18, 3.16, 0.18),
      wallBox(1.9, 1.7, 0.45, 0.18, 3.16, 0.18),
      wallBox(-1.9, 0.8, 0, 0.12, 0.12, 0.5),
      wallBox(1.9, 0.8, 0, 0.12, 0.12, 0.5),
      wallBox(0, 1.5, 0.63, 4.4, 0.16, 0.16),
      wallBox(0, 3.5, 0.63, 4.4, 0.16, 0.16),
      wallBox(-2.1, 2.5, 0.63, 0.16, 1.84, 0.16),
      wallBox(2.1, 2.5, 0.63, 0.16, 1.84, 0.16),
      wallBox(0, 1.4, 0.79, 4.2, 0.06, 0.45),
    ];
  }
  if (variant === 1) {
    return [
      wallBox(-2.8, 0.15, 0, 0.6, 0.3, 0.8),
      wallBox(0, 0.15, 0, 0.6, 0.3, 0.8),
      wallBox(2.8, 0.15, 0, 0.6, 0.3, 0.8),
      wallBox(-2.8, 2.0, 0.5, 0.22, 3.7, 0.22),
      wallBox(0, 2.0, 0.5, 0.22, 3.7, 0.22),
      wallBox(2.8, 2.0, 0.5, 0.22, 3.7, 0.22),
      wallBox(0, 1.8, 0.72, 6.8, 0.18, 0.18),
      wallBox(0, 4.0, 0.72, 6.8, 0.18, 0.18),
      wallBox(-3.3, 2.9, 0.72, 0.18, 2.02, 0.18),
      wallBox(3.3, 2.9, 0.72, 0.18, 2.02, 0.18),
      wallBox(-2.8, 2.5, 0, 0.14, 0.14, 0.5),
      wallBox(2.8, 2.5, 0, 0.14, 0.14, 0.5),
    ];
  }
  return [
    wallBox(-2.2, 0.15, 0, 0.55, 0.3, 0.75),
    wallBox(2.2, 0.15, 0, 0.55, 0.3, 0.75),
    wallBox(-2.2, 2.1, 0.45, 0.2, 3.9, 0.2),
    wallBox(2.2, 2.1, 0.45, 0.2, 3.9, 0.2),
    wallBox(0, 4.1, 0.65, 5.0, 0.16, 0.16),
    wallBox(0, 2.8, 0.65, 5.0, 0.16, 0.16),
    wallBox(0, 1.5, 0.65, 5.0, 0.16, 0.16),
    wallBox(-2.4, 2.8, 0.65, 0.16, 2.44, 0.16),
    wallBox(2.4, 2.8, 0.65, 0.16, 2.44, 0.16),
    wallBox(0, 2.8, 0.65, 0.16, 2.44, 0.16),
    wallBox(-2.2, 1.2, 0, 0.12, 0.12, 0.45),
    wallBox(2.2, 1.2, 0, 0.12, 0.12, 0.45),
  ];
}

/**
 * Creates greeble component boxes for a category and variant.
 *
 * @param category Greeble category name.
 * @param variant Variant index (0, 1, or 2).
 * @returns Array of greeble boxes.
 */
export function createGreeblePart(
  category: GreebleCategory,
  variant: number,
): readonly GreebleBox[] {
  if (variant !== 0 && variant !== 1 && variant !== 2) {
    throw new Error(`Variant out of range: ${variant}. Expected 0, 1, or 2.`);
  }

  switch (category) {
    case 'panel-break':
      return buildPanelBreak(variant);
    case 'riser-pipe':
      return buildRiserPipe(variant);
    case 'duct-run':
      return buildDuctRun(variant);
    case 'vent':
      return buildVent(variant);
    case 'window-hood':
      return buildWindowHood(variant);
    case 'cable-run':
      return buildCableRun(variant);
    case 'tank':
      return buildTank(variant);
    case 'silo':
      return buildSilo(variant);
    case 'climate-unit':
      return buildClimateUnit(variant);
    case 'exhaust-stack':
      return buildExhaustStack(variant);
    case 'machinery-block':
      return buildMachineryBlock(variant);
    case 'warning-beacon':
      return buildWarningBeacon(variant);
    case 'catwalk':
      return buildCatwalk(variant);
    case 'grating':
      return buildGrating(variant);
    case 'ladder':
      return buildLadder(variant);
    case 'strut':
      return buildStrut(variant);
    case 'service-door':
      return buildServiceDoor(variant);
    case 'billboard-frame':
      return buildBillboardFrame(variant);
    default: {
      const exhaustiveCheck: never = category;
      throw new Error(`Unknown greeble category: ${String(exhaustiveCheck)}`);
    }
  }
}

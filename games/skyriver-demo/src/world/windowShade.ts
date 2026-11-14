/**
 * @file windowShade.ts — the window shade names, one vocabulary for the district kits (world) and the
 * window palette (render).
 *
 * This file holds types only. The render palette owns the linear RGB of each shade and the row it
 * packs into (render/windowPalette.ts). The world layer imports these names without importing any
 * render code.
 */

/** The twelve window shades a building facade can take. Each one is one row of the window palette. */
export type SkyriverWindowShade =
  | 'ice-pale' | 'ice-steel' | 'azure'
  | 'cyan' | 'aqua' | 'teal'
  | 'magenta' | 'violet' | 'rose'
  | 'amber' | 'sodium' | 'sand-pale';

/** A district's four window shades, dominant first. The first is its main tone. */
export type SkyriverDistrictWindowShades =
  readonly [SkyriverWindowShade, SkyriverWindowShade, SkyriverWindowShade, SkyriverWindowShade];

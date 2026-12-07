/**
 * Single canonical POI naming table used everywhere across quests, HUD, terminals, and canvas tags.
 * Every field POI has ONE clear human name (no mini-game jargon like ROTOR / SCOPE / CIPHER / ROM / SYNC).
 */
export const POI_NAMES = {
  refinery: 'Refinery Rotor',
  watchtower: 'Radar Dish',
  seaf: 'Bastion Gun',
  medpad: 'Med-Bay',
  extraction: 'Extraction Beacon',
  monolith: 'Rift Monolith',
} as const

export type PoiKey = keyof typeof POI_NAMES

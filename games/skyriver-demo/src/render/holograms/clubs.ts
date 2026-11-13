type PoseIndex = 0 | 1 | 2 | 3;

export type ClubId = 'afterhours' | 'circuit' | 'low-orbit';

export interface ClubDefinition {
  readonly id: ClubId;
  readonly name: string;
  readonly descriptor: string;
  readonly tagline: string;
  readonly wardrobe: { readonly outfit: string; readonly trim: string };
  readonly poseOrder: readonly [PoseIndex, PoseIndex, PoseIndex, PoseIndex];
}

export const CLUBS: readonly ClubDefinition[] = Object.freeze([
  Object.freeze({
    id: 'afterhours', name: 'AFTERHOURS', descriptor: 'VIRTUAL DANCE CLUB',
    tagline: 'FREEDOM BILLED MONTHLY.',
    wardrobe: Object.freeze({ outfit: 'Stage_Outfit', trim: 'Stage_Trim' }),
    poseOrder: Object.freeze([0, 1, 2, 3] as const),
  }),
  Object.freeze({
    id: 'circuit', name: 'CIRCUIT', descriptor: 'PRIVATE REALITY CLUB',
    tagline: 'PLEASURE. BY SUBSCRIPTION.',
    wardrobe: Object.freeze({ outfit: 'Club_Circuit_Outfit', trim: 'Club_Circuit_Trim' }),
    poseOrder: Object.freeze([1, 2, 3, 0] as const),
  }),
  Object.freeze({
    id: 'low-orbit', name: 'LOW ORBIT', descriptor: 'GRAVITY IS OPTIONAL',
    tagline: 'ESCAPE FEES APPLY.',
    wardrobe: Object.freeze({ outfit: 'Club_LowOrbit_Outfit', trim: 'Club_LowOrbit_Trim' }),
    poseOrder: Object.freeze([2, 3, 0, 1] as const),
  }),
]);

const AUTHORED_CLUB_SITES: Readonly<Partial<Record<string, ClubId>>> = Object.freeze({
  'afterhours:terrace-roof-4746-stage-2-negative-z': 'afterhours',
  'afterhours:226': 'circuit',
  'afterhours:64': 'low-orbit',
});

/** Assign each admitted site a distinct identity before distance or quality selection. */
export function assignClubIdentities(sites: readonly { readonly id: string }[]): readonly ClubDefinition[] {
  if (sites.length > CLUBS.length) throw new Error('SKYRIVER_CLUB_CATALOGUE_EXHAUSTED');
  const definitions = new Map(CLUBS.map(club => [club.id, club]));
  const assigned = new Map<string, ClubDefinition>();
  const used = new Set<ClubId>();
  for (const site of sites) {
    const id = AUTHORED_CLUB_SITES[site.id];
    if (id === undefined) continue;
    const club = definitions.get(id)!;
    assigned.set(site.id, club);
    used.add(id);
  }
  const unused = CLUBS.filter(club => !used.has(club.id));
  const remaining = sites.filter(site => !assigned.has(site.id)).slice().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  remaining.forEach((site, index) => assigned.set(site.id, unused[index]!));
  return Object.freeze(sites.map(site => assigned.get(site.id)!));
}

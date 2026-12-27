type PoseIndex = 0 | 1 | 2 | 3;

export type ClubId = 'afterhours' | 'circuit' | 'low-orbit';

export interface ClubDefinition {
  readonly id: ClubId;
  readonly name: string;
  readonly descriptor: string;
  readonly tagline: string;
  readonly poseOrder: readonly [PoseIndex, PoseIndex, PoseIndex, PoseIndex];
}

export const COSTUME_LAYERS = ['skin', 'outfit', 'trim', 'hair'] as const;

export function costumeParts(club: ClubDefinition): readonly string[] {
  return COSTUME_LAYERS.map(layer => `Chisel_${club.id}_${layer}`);
}

export const CLUBS: readonly ClubDefinition[] = Object.freeze([
  Object.freeze({
    id: 'afterhours', name: 'AFTERHOURS', descriptor: 'VIRTUAL DANCE CLUB',
    tagline: 'FREEDOM BILLED MONTHLY.',
    poseOrder: Object.freeze([0, 1, 2, 3] as const),
  }),
  Object.freeze({
    id: 'circuit', name: 'CIRCUIT', descriptor: 'PRIVATE REALITY CLUB',
    tagline: 'PLEASURE. BY SUBSCRIPTION.',
    poseOrder: Object.freeze([1, 2, 3, 0] as const),
  }),
  Object.freeze({
    id: 'low-orbit', name: 'LOW ORBIT', descriptor: 'GRAVITY IS OPTIONAL',
    tagline: 'ESCAPE FEES APPLY.',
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

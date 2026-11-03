import { SKYRIVER_SHUTTLE_CONTACT_RADIUS_M } from '../../world/contactRadii';
import type { VehicleAnchors, VehicleBounds, VehicleDefinition, VehicleId, VehicleLampProfile, VehiclePair, VehiclePoint, VehicleTemplate, VehicleTemplateDefinition, VehicleRecipeInput, VehicleClearance, TrafficVehicleId } from './vehicleTypes';

export const VEHICLE_PART = Object.freeze({ body: 0, recess: 1, glass: 2, cowl: 3, lamp: 4, metal: 5, core: 6, front: 7, sign: 8 } as const);
import { TRAFFIC_RENDER_IDS } from './vehicleTypes';
export { TRAFFIC_RENDER_IDS } from './vehicleTypes';
export const TRAFFIC_VEHICLE_IDS:readonly TrafficVehicleId[]=Object.freeze((Object.keys(TRAFFIC_RENDER_IDS) as TrafficVehicleId[]).sort((a,b)=>TRAFFIC_RENDER_IDS[a]-TRAFFIC_RENDER_IDS[b]));
export const VEHICLE_IDS = Object.freeze(['player', ...TRAFFIC_VEHICLE_IDS] as const);
export const VEHICLE_TRIANGLE_BUDGETS = Object.freeze({ hero: 6000, traffic: 800 } as const);

function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
const pair = (x: number, y: number, z: number): VehiclePair => [[-x, y, z], [x, y, z]];
function lamp(kind: 'pair' | 'bar', x: number, y: number, z: number, width: number, rows: number, rowStep = .15, stripHeight = .043): VehicleLampProfile {
  const middle = y - (rows - 1) * rowStep / 2;
  return { kind, centreXM: x, yM: middle, zM: z, widthM: width, heightM: stripHeight + (rows - 1) * rowStep,
    strips: Array.from({ length: rows }, (_, row) => ({ offsetYM: y - row * rowStep - middle, heightM: stripHeight })) };
}
interface TemplateInput {
  readonly id: VehicleTemplate;
  readonly bounds: VehicleBounds;
  readonly wingOutline: VehicleTemplateDefinition['wingOutline'];
  readonly engine: readonly [number, number, number, number];
  readonly hull: VehicleTemplateDefinition['hull'];
  readonly side: readonly [number, number, number];
  readonly front: readonly [number, number, number];
  readonly lamps: VehicleTemplateDefinition['lamps'];
  readonly cabin: VehicleTemplateDefinition['cabin'];
}
function template(input: TemplateInput): VehicleTemplateDefinition {
  const [x, y, z, radius] = input.engine;
  const [, , outerTrail] = input.wingOutline;
  return freeze({ id: input.id, bounds: input.bounds, wingOutline: input.wingOutline, taxiSignLayout:{center:[0,input.bounds.max[1]+.13,.1],size:[.94,.22,.42]}, engineRadius: radius, hull:input.hull, lamps: input.lamps, cabin: input.cabin,
    anchors: { wingTips: pair(outerTrail[0], outerTrail[1], outerTrail[2]), rearRoots: pair(x, y, z), rearJoints: pair(x, y, z + .55), sideRoots: pair(...input.side), frontRoots: pair(...input.front) } });
}

export const VEHICLE_TEMPLATES: Readonly<Record<VehicleTemplate, VehicleTemplateDefinition>> = freeze({
  sport: template({ id: 'sport', hull:[{z:-5.05,w:2.58,lo:-.56,hi:.68},{z:-3.7,w:2.76,lo:-.62,hi:.80,rx:.17},{z:-.8,w:2.59,lo:-.60,hi:.67},{z:1.55,w:2.35,lo:-.48,hi:.48},{z:4.55,w:2.19,lo:-.39,hi:.24},{z:5.48,w:1.99,lo:-.32,hi:.15}], bounds: { min: [-3.30, -.68, -5.46], max: [3.30, 1.68, 5.6325] },
    wingOutline: [[2.60, -.15, -2.25], [3.30, -.15, -3.02], [3.30, -.15, -3.83], [2.65, -.15, -4.10]],
    engine: [1.64, -.19, -5.46, .30], side: [2.48, -.10, 1.62], front: [1.57, -.25, 5.63],
    lamps: { front: lamp('pair', 1.2816, .035, 5.6025, .89, 1, .15, .11), rear: lamp('bar', 0, .54, -5.188, 4.90, 3) },
    cabin: { baseW: 1.86, roofW: 1.28, baseY: .68, roofY: 1.68, frontBase: 3.13, frontRoof: 1.22, rearBase: -2.92, rearRoof: -.98, split: .62 } }),
  sedan: template({ id: 'sedan', hull:[{z:-5.28,w:2.25,lo:-.62,hi:.85},{z:-3.8,w:2.40,lo:-.68,hi:.98},{z:-.2,w:2.34,lo:-.68,hi:1},{z:3.45,w:2.29,lo:-.57,hi:.87},{z:5.26,w:2.13,lo:-.48,hi:.66}], bounds: { min: [-3, -.72, -5.69], max: [3, 2.27, 5.4825] },
    wingOutline: [[2.27, -.22, -2.64], [3, -.22, -3.33], [3, -.22, -4.09], [2.30, -.22, -4.20]],
    engine: [1.53, -.24, -5.69, .29], side: [2.48, -.10, 2.48], front: [1.59, -.26, 5.48],
    lamps: { front: lamp('pair', 1.404, .38, 5.4025, .975, 1, .15, .11), rear: lamp('bar', 0, .64, -5.428, 4.26, 2) },
    cabin: { baseW: 1.91, roofW: 1.53, baseY: .98, roofY: 2.27, frontBase: 3.36, frontRoof: 1.70, rearBase: -3.18, rearRoof: -1.88, split: .52 } }),
  utility: template({ id: 'utility', hull:[{z:-5.42,w:2.44,lo:-.68,hi:.59},{z:-.10,w:2.46,lo:-.72,hi:.67},{z:2.45,w:2.29,lo:-.61,hi:.73},{z:5.32,w:2.14,lo:-.46,hi:.72}], bounds: { min: [-3.14, -.78, -5.85], max: [3.14, 3.34, 5.6725] },
    wingOutline: [[2.36, -.28, -3.35], [3.14, -.28, -4.03], [3.14, -.28, -4.80], [2.36, -.28, -5.10]],
    engine: [1.56, -.30, -5.85, .29], side: [2.48, -.11, 2.58], front: [1.66, -.23, 5.67],
    lamps: { front: lamp('pair', 1.4256, .43, 5.5025, .99, 1, .15, .11), rear: lamp('pair', 2.13, .54, -5.5975, .35, 3, .13, .045) },
    cabin: { baseW: 2.02, roofW: 1.81, baseY: .73, roofY: 2.73, frontBase: 4.90, frontRoof: 3.56, rearBase: .94, rearRoof: 1.05, split: .67 } }),
  commuter: template({ id: 'commuter', hull:[{z:-4.12,w:2.13,lo:-.56,hi:.82},{z:-2.60,w:2.20,lo:-.61,hi:.93},{z:1.3,w:2.05,lo:-.55,hi:.78},{z:4.40,w:1.95,lo:-.4,hi:.52}], bounds: { min: [-2.68, -.65, -4.42], max: [2.68, 2.08, 4.48] },
    wingOutline: [[2.12, -.20, -2.02], [2.68, -.20, -2.65], [2.68, -.20, -3.45], [2.13, -.20, -3.65]],
    engine: [1.34, -.23, -4.42, .27], side: [2.12, -.10, 1.9], front: [1.34, -.18, 4.46],
    lamps: { front: lamp('pair', 1.17, .30, 4.44, .76, 1, .15, .11), rear: lamp('bar', 0, .54, -4.16, 3.72, 2) },
    cabin: { baseW: 1.74, roofW: 1.46, baseY: .76, roofY: 2.08, frontBase: 2.78, frontRoof: 1.48, rearBase: -3.62, rearRoof: -2.72, split: .52 } }),
  bus: template({ id: 'bus', hull:[{z:-9.70,w:2.48,lo:-.69,hi:.90},{z:-8.5,w:2.51,lo:-.74,hi:.96},{z:8.55,w:2.50,lo:-.68,hi:.96},{z:9.80,w:2.25,lo:-.58,hi:.78}], bounds: { min: [-3, -.80, -10], max: [3, 4.80, 10] },
    wingOutline: [[2.47, -.25, -7.42], [3, -.25, -8.03], [3, -.25, -8.84], [2.46, -.25, -9.02]],
    engine: [1.69, -.27, -10, .30], side: [2.50, -.10, 7.9], front: [1.64, -.17, 9.99],
    lamps: { front: lamp('pair', 1.55, .54, 9.98, .86, 1, .15, .14), rear: lamp('bar', 0, .64, -9.82, 4.62, 2) },
    cabin: { baseW: 2.35, roofW: 2.17, baseY: .90, roofY: 4.54, frontBase: 9.78, frontRoof: 8.55, rearBase: -9.58, rearRoof: -9.36, split: .86, windowCount:6 } }),
  flatbed: template({ id: 'flatbed', hull:[{z:-7.05,w:2.43,lo:-.65,hi:.54},{z:-5.8,w:2.48,lo:-.72,hi:.59},{z:1.2,w:2.42,lo:-.68,hi:.68},{z:5.78,w:2.14,lo:-.5,hi:.64}], bounds: { min: [-3.05, -.78, -7.32], max: [3.05, 2.80, 6] },
    wingOutline: [[2.43, -.24, -4.58], [3.05, -.24, -5.22], [3.05, -.24, -6.12], [2.43, -.24, -6.32]],
    engine: [1.57, -.28, -7.32, .30], side: [2.34, -.10, 3.7], front: [1.53, -.19, 5.99],
    lamps: { front: lamp('pair', 1.44, .38, 5.98, .82, 1, .15, .13), rear: lamp('bar', 0, .36, -7.12, 4.46, 2) },
    cabin: { baseW: 2.10, roofW: 1.84, baseY: .76, roofY: 2.80, frontBase: 5.76, frontRoof: 4.47, rearBase: 1.15, rearRoof: 1.28, split: .60 } }),
});

const LEGACY_BOUNDS: Readonly<Record<Exclude<VehicleId, 'player'>, VehicleBounds>> = freeze({
  cab: { min: [-1.625, -.6, -2.21], max: [1.625, 1.32, 2.61] },
  interceptor: { min: [-1.945, -.48, -2.97], max: [1.945, .76, 3.14] },
  commuter: { min: [-1.405, -.93, -2.11], max: [1.405, 1.01, 3.01] },
  van: { min: [-1.595, -.8, -2.11], max: [1.595, 1.4675, 2.31] },
  bus: { min: [-1.2, -1.2157370849898474, -4.12], max: [1.2, 1.14, 4.12] },
  flatbed: { min: [-1.49, -.8, -4.21], max: [1.49, 1.34, 3.56] },
});
export function placeVehiclePoint(point: VehiclePoint, scale: number, offset: VehiclePoint): VehiclePoint {
  return [point[0] * scale + offset[0], point[1] * scale + offset[1], point[2] * scale + offset[2]];
}
function placeAnchors(source: VehicleAnchors, scale: number, offset: VehiclePoint): VehicleAnchors {
  const map = (points: VehiclePair): VehiclePair => [placeVehiclePoint(points[0], scale, offset), placeVehiclePoint(points[1], scale, offset)];
  return { wingTips: map(source.wingTips), rearRoots: map(source.rearRoots), rearJoints: map(source.rearJoints), sideRoots: map(source.sideRoots), frontRoots: map(source.frontRoots) };
}
function placeLamp(source: VehicleLampProfile, scale: number, offset: VehiclePoint): VehicleLampProfile {
  return { kind: source.kind, centreXM: source.centreXM * scale, yM: source.yM * scale + offset[1], zM: source.zM * scale + offset[2],
    widthM: source.widthM * scale, heightM: source.heightM * scale, strips: source.strips.map(row => ({ offsetYM: row.offsetYM * scale, heightM: row.heightM * scale })) };
}
function sourceBounds(source:VehicleTemplateDefinition,taxiSign:boolean):VehicleBounds {
  if(!taxiSign)return source.bounds;
  const {center,size}=source.taxiSignLayout;
  return {min:[Math.min(source.bounds.min[0],center[0]-size[0]/2),Math.min(source.bounds.min[1],center[1]-size[1]/2),Math.min(source.bounds.min[2],center[2]-size[2]/2)],
    max:[Math.max(source.bounds.max[0],center[0]+size[0]/2),Math.max(source.bounds.max[1],center[1]+size[1]/2),Math.max(source.bounds.max[2],center[2]+size[2]/2)]};
}
function placeDefinition(id:string,name:string,templateId:VehicleTemplate,taxiSign:boolean,fitBounds:VehicleBounds,clearance:VehicleClearance,explicitScale?:number):VehicleDefinition {
  const source=VEHICLE_TEMPLATES[templateId],bounds=sourceBounds(source,taxiSign);
  const scale=explicitScale??Math.min(
    (fitBounds.max[0]-fitBounds.min[0])/(bounds.max[0]-bounds.min[0]),
    (fitBounds.max[1]-fitBounds.min[1])/(bounds.max[1]-bounds.min[1]),
    (fitBounds.max[2]-fitBounds.min[2])/(bounds.max[2]-bounds.min[2]),
  )*.995;
  const offset:VehiclePoint=explicitScale!==undefined?[0,0,0]:[0,
    (fitBounds.min[1]+fitBounds.max[1]-(bounds.min[1]+bounds.max[1])*scale)/2,
    (fitBounds.min[2]+fitBounds.max[2]-(bounds.min[2]+bounds.max[2])*scale)/2];
  return freeze({id,name,template:templateId,sourceBounds:bounds,placement:{scale,offset},
    anchors:placeAnchors(source.anchors,scale,offset),lamps:{front:placeLamp(source.lamps.front,scale,offset),rear:placeLamp(source.lamps.rear,scale,offset)},clearance,taxiSign});
}
export function defineVehicleRecipe(input:VehicleRecipeInput):VehicleDefinition {
  return placeDefinition(input.id,input.name,input.template,input.taxiSign??false,input.clearanceBounds,{kind:'box',bounds:input.clearanceBounds},input.scale);
}
export function trafficClearanceBounds(id:TrafficVehicleId):VehicleBounds {return LEGACY_BOUNDS[id];}
function definition(id:VehicleId,name:string,sourceId:VehicleTemplate,taxiSign=false):VehicleDefinition {
  if(id==='player')return placeDefinition(id,name,sourceId,taxiSign,VEHICLE_TEMPLATES[sourceId].bounds,{kind:'sphere',radiusM:SKYRIVER_SHUTTLE_CONTACT_RADIUS_M},1.25);
  return placeDefinition(id,name,sourceId,taxiSign,LEGACY_BOUNDS[id],{kind:'box',bounds:LEGACY_BOUNDS[id]});
}

export const VEHICLE_DEFINITIONS: Readonly<Record<VehicleId, VehicleDefinition>> = freeze({
  player: definition('player', 'Kestrel 86', 'sport'),
  cab: definition('cab', 'Civic 4 Taxi', 'sedan', true),
  interceptor: definition('interceptor', 'Kestrel 86 Interceptor', 'sport'),
  commuter: definition('commuter', 'Civic 2 Commuter', 'commuter'),
  van: definition('van', 'Hauler 8', 'utility'),
  bus: definition('bus', 'Metro 12', 'bus'),
  flatbed: definition('flatbed', 'Hauler Deck', 'flatbed'),
});
export function vehicleDefinition(id: VehicleId): VehicleDefinition { return VEHICLE_DEFINITIONS[id]; }

export type { VehicleRecipeInput } from './vehicleTypes';

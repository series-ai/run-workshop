import { VEHICLE_DEFINITIONS, VEHICLE_PART, VEHICLE_TEMPLATES, TRAFFIC_VEHICLE_IDS } from './vehicleCatalog';
import type { VehicleDefinition, VehicleId, VehiclePoint } from './vehicleTypes';

export type VehiclePaintRgb = readonly [number, number, number];

function paint(hex: string): VehiclePaintRgb {
  const channel = (offset: number): number => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  };
  return Object.freeze([channel(1), channel(3), channel(5)] as const);
}

export const VEHICLE_PAINTS = Object.freeze([
  { name: 'Coupe red', rgb: paint('#c43a4a') },
  { name: 'Patrol blue', rgb: paint('#1f2f5a') },
  { name: 'Signal green', rgb: paint('#2a5a3a') },
  { name: 'Tram slate', rgb: paint('#2b3447') },
  { name: 'Sedan magenta', rgb: paint('#bc1f5a') },
  { name: 'Hauler orange', rgb: paint('#d98a3a') },
  { name: 'Van blue', rgb: paint('#598fb0') },
  { name: 'Taxi amber', rgb: paint('#d49b35') },
].map(entry => Object.freeze(entry)));
export const VEHICLE_FINISH_MATERIALS = Object.freeze({
  recess: paint('#16202c'), glass: paint('#172236'), metal: paint('#6a717c'),
  accent: paint('#a8b4c4'), polymer: paint('#1e2026'),
});
const DEFAULT_PAINT: Readonly<Record<VehicleId, number>> = Object.freeze({
  player: 3, cab: 7, interceptor: 4, commuter: 1, van: 5, bus: 2, flatbed: 3,
});
export function vehicleDefaultPaint(id: string): VehiclePaintRgb {
  return VEHICLE_PAINTS[Object.hasOwn(DEFAULT_PAINT,id) ? DEFAULT_PAINT[id as VehicleId] : 3]!.rgb;
}

export function vehicleFinishFrame(definition: VehicleDefinition): { center: VehiclePoint; size: VehiclePoint } {
  const hull=VEHICLE_TEMPLATES[definition.template].hull;
  const min=[definition.sourceBounds.min[0],Math.min(...hull.map(s=>s.lo)),definition.sourceBounds.min[2]];
  const max=[definition.sourceBounds.max[0],Math.max(...hull.map(s=>s.hi)),definition.sourceBounds.max[2]];
  const {scale,offset}=definition.placement;
  const centre=(axis:number):number=>(min[axis]!+max[axis]!)*.5*scale+offset[axis]!;
  const extent=(axis:number):number=>(max[axis]!-min[axis]!)*scale;
  return {center:[centre(0),centre(1),centre(2)],size:[extent(0),extent(1),extent(2)]};
}

const vector = (rgb: readonly number[]): string => `vec3(${rgb.map(n => n.toFixed(8)).join(',')})`;
export const VEHICLE_PALETTE_GLSL = /* glsl */ `
vec3 vehiclePaintPalette(float family) {
${VEHICLE_PAINTS.map((p, i) => `  if (family < ${(i + .5).toFixed(1)}) return ${vector(p.rgb)};`).join('\n')}
  return ${vector(VEHICLE_PAINTS[3]!.rgb)};
}
`;
export const VEHICLE_FINISH_GLSL = /* glsl */ `
vec3 vehicleSurfaceIllumination(vec3 normal) {
  float key = max(dot(normal, normalize(vec3(-.45,.80,-.35))),0.0);
  float fill = max(dot(normal, normalize(vec3(.65,.30,.60))),0.0);
  return vec3(.22,.23,.25) + vec3(.52,.50,.46)*key + vec3(.10,.13,.16)*fill;
}
float vehicleGlassFresnel(vec3 normal, vec3 view) {
  return .04 + .96*pow(1.0-clamp(abs(dot(normal,view)),0.0,1.0),5.0);
}
vec3 vehicleEnvironment(vec3 reflectedView, vec3 probe) {
  float sky = smoothstep(-.18,.72,reflectedView.y);
  vec3 upper = vec3(.090,.110,.140) + clamp(probe,vec3(0.0),vec3(.35))*.45;
  return mix(vec3(.008,.010,.014),upper,sky);
}
vec3 vehicleClearcoat(vec3 reflectedView, float grazing, vec3 probe, float part) {
  float painted = 1.0-step(.25,min(abs(part-${VEHICLE_PART.body.toFixed(1)}),abs(part-${VEHICLE_PART.cowl.toFixed(1)})));
  float key = pow(max(dot(reflectedView,normalize(vec3(-.45,.80,-.35))),0.0),14.0);
  vec3 reflection = vehicleEnvironment(reflectedView,probe)*(.018+grazing*.065);
  return (reflection+vec3(.027,.030,.036)*key)*painted;
}
float vehicleFinishRoofSlots(float type) {
${TRAFFIC_VEHICLE_IDS.map((id,i)=>`  if(type < ${(i+.5).toFixed(1)}) return ${VEHICLE_DEFINITIONS[id].template==='sport'?'0.0':'1.0'};`).join('\n')}
  return 1.0;
}
vec3 vehicleFinishCoordinates(vec3 point, float type) {
${TRAFFIC_VEHICLE_IDS.map((id, i) => {
  const frame=vehicleFinishFrame(VEHICLE_DEFINITIONS[id]);
  return `  if(type < ${(i + .5).toFixed(1)}) return (point-${vector(frame.center)})/${vector(frame.size.map(v=>v*.5))};`;
}).join('\n')}
  return point;
}
float vehicleFinishLine(float distanceToLine, float width) {
  float aa = max(fwidth(distanceToLine), .0004);
  return 1.0-smoothstep(width, width+aa, abs(distanceToLine));
}
float vehicleFinishRepeat(float phase, float width) {
  float footprint=max(fwidth(phase),.0004);
  float distanceToLine=abs(fract(phase)-.5);
  float filtered=1.0-smoothstep(max(0.0,width-footprint*.5),width+footprint*.5,distanceToLine);
  return mix(filtered,width*2.0,smoothstep(.30,.70,footprint));
}
float vehicleFinishBox(vec2 point, vec2 centre, vec2 halfSize) {
  vec2 edge = abs(point-centre)-halfSize;
  return max(edge.x,edge.y);
}
struct VehicleFinishSample {
  float seam;
  float vent;
  float fastener;
  float accent;
  float panel;
  float height;
};
VehicleFinishSample vehicleFinish(vec3 p, vec3 localNormal, float variant, float part, float visibility, float roofSlots) {
  float body = 1.0-step(.25,abs(part-${VEHICLE_PART.body.toFixed(1)}));
  float cowl = 1.0-step(.25,abs(part-${VEHICLE_PART.cowl.toFixed(1)}));
  float roof = smoothstep(.35,.8,localNormal.y);
  float side = smoothstep(.45,.85,abs(localNormal.x));
  float hood = smoothstep(.26,.36,p.z)*(1.0-smoothstep(.88,.97,p.z));
  float deck = smoothstep(-.98,-.88,p.z)*(1.0-smoothstep(-.36,-.25,p.z));
  float hoodGap = min(abs(abs(p.x)-.46),abs(p.z-.36));
  float doorGap = min(abs(p.z-.12),abs(p.z+.32));
  float belt = vehicleFinishLine(p.y+.38,.006)*side;
  float serviceSigned=vehicleFinishBox(p.zy,vec2(-.47,-.18),vec2(.12,.17));
  float serviceBox = abs(serviceSigned);
  float seams = vehicleFinishLine(hoodGap,.004)*hood*roof;
  seams = max(seams,vehicleFinishLine(doorGap,.004)*side*smoothstep(-.58,-.46,p.y)*(1.0-smoothstep(.20,.32,p.y)));
  seams = max(seams,vehicleFinishLine(serviceBox,.004)*side);
  seams = max(seams,belt*.85);
  vec2 ventUv = vec2(p.x*15.0,p.z*29.0);
  float ventSlot = vehicleFinishRepeat(ventUv.y,.15);
  float ventArea = (1.0-smoothstep(.38,.48,abs(p.x)))*deck*roof*roofSlots;
  float sideVentArea=side*smoothstep(-.93,-.89,p.z)*(1.0-smoothstep(-.72,-.68,p.z));
  sideVentArea*=smoothstep(-.48,-.44,p.y)*(1.0-smoothstep(.05,.09,p.y));
  float sideVent = vehicleFinishRepeat(p.z*26.0,.12)*sideVentArea;
  float vents = max(ventSlot*ventArea,sideVent);
  vec2 corner = abs(p.zy-vec2(-.47,-.18))-vec2(.097,.147);
  float bolt = 1.0-smoothstep(.009,.014+max(fwidth(corner.x),fwidth(corner.y)),length(corner));
  bolt *= side;
  float stripe = vehicleFinishLine(p.y+.29,.023)*side;
  stripe *= smoothstep(-.86,-.76,p.z)*(1.0-smoothstep(.75,.86,p.z));
  float shoulder = vehicleFinishLine(abs(p.x)-.73,.015)*roof;
  shoulder *= smoothstep(-.79,-.70,p.z)*(1.0-smoothstep(.84,.92,p.z));
  float mask = (body+cowl)*visibility;
  float seam = clamp(seams*mask,0.0,1.0);
  float vent = clamp(vents*mask,0.0,1.0);
  float fastener = bolt*mask;
  float servicePanel=(1.0-smoothstep(-.004,.004,serviceSigned))*side;
  float accent = max(stripe,shoulder)*mask*(.65+.35*variant)*(1.0-max(servicePanel,sideVentArea));
  float roofPanel=vehicleFinishBox(p.xz,vec2(0.0,-.01),vec2(.28,.14));
  float roofInsert=(1.0-smoothstep(-.004,.004,roofPanel))*roof*smoothstep(1.15,1.4,p.y);
  float roofBorder=vehicleFinishLine(roofPanel,.004)*roof*smoothstep(1.15,1.4,p.y);
  seam=max(seam,roofBorder*mask);
  float panel=clamp((max(ventArea,sideVentArea)+roofInsert*.6+servicePanel*.3)*mask,0.0,1.0);
  return VehicleFinishSample(seam,vent,fastener,accent,panel,-seam*.005-vent*.008-panel*.002+fastener*.002);
}
vec3 vehicleFinishNormal(vec3 normal, vec3 worldPoint, float height) {
  vec3 dx=dFdx(worldPoint),dy=dFdy(worldPoint);
  vec3 tx=cross(dy,normal),ty=cross(normal,dx);
  float determinant=dot(dx,tx);
  vec3 gradient=sign(determinant)*(dFdx(height)*tx+dFdy(height)*ty);
  return normalize(max(abs(determinant),1e-10)*normal-gradient);
}
vec3 vehicleFinishAlbedo(vec3 albedo, VehicleFinishSample finish) {
  albedo=mix(albedo,albedo*.32+${vector(VEHICLE_FINISH_MATERIALS.polymer)}*.4,finish.panel*.82);
  albedo=mix(albedo,${vector(VEHICLE_FINISH_MATERIALS.polymer)},finish.vent*.90);
  albedo=mix(albedo,albedo*.38,finish.seam*.86);
  albedo=mix(albedo,${vector(VEHICLE_FINISH_MATERIALS.accent)},finish.accent*.48);
  albedo=mix(albedo,${vector(VEHICLE_FINISH_MATERIALS.metal)},finish.fastener*.65);
  return albedo;
}
`;

import * as THREE from 'three';
import type { SkyriverCityLayout } from '../sim/derive';
import { deriveAvenueBoxRows, deriveCityAttachmentFamily } from '../world/cityGeometry';
import type { AttachmentSite } from '../world/cityAttachments';
import type { SkyriverSolidComponent } from '../world/solidQuery';
import { SKYRIVER_COMPONENT_TRIM } from '../world/componentKind';
import { createArchitecturalDetailGeometry, SKYRIVER_DETAIL_KIND } from './architecturalDetails';
import { deriveTransitRoutes, sampleTransitPose, transitSiteExclusion, SKYRIVER_TRANSIT_MAX_ROUTES,
  type TransitExclusion, type TransitPoint, type TransitPose, type TransitRoute } from './transitMotion';

type Point = readonly [number, number, number];
type Color = readonly [number, number, number];
interface Finish { readonly color: Color; readonly glow?: Color; readonly stroke?: number; readonly lamp?: number }
interface DetailRange { readonly siteId: string; readonly kind: 'train' | 'static'; readonly start: number; readonly count: number }
interface SurfaceFrame { readonly centre: TransitPoint; readonly along: TransitPoint; readonly cross: TransitPoint; readonly slot: number; readonly kind: typeof SKYRIVER_DETAIL_KIND.identity | typeof SKYRIVER_DETAIL_KIND.transit }
const DARK: Finish = { color: [0.007,0.009,0.011] };
const METAL: Finish = { color: [0.055,0.049,0.035] };
const WINDOW: Finish = { color: [0.006,0.009,0.010], glow: [0.32,0.23,0.13], stroke: 0.8 };
const STRIP: Finish = { color: [0.035,0.032,0.021], glow: [0.40,0.28,0.13], stroke: 0.09 };

/** Small relief surfaces share the existing opaque architectural draw. */
class TransitSurface {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly local: number[] = [];
  private readonly kind: number[] = [];
  private readonly slot: number[] = [];
  private readonly lens: number[] = [];
  private readonly color: number[] = [];
  private readonly glow: number[] = [];
  private readonly stroke: number[] = [];
  readonly ranges: DetailRange[] = [];
  private frame!: SurfaceFrame;
  get count(): number { return this.kind.length; }
  begin(siteId: string, frame: SurfaceFrame, build: () => void): void {
    this.frame = frame;
    const start = this.count;
    build();
    this.ranges.push({siteId,kind: frame.kind === SKYRIVER_DETAIL_KIND.transit ? 'train' : 'static',start,count: this.count - start});
  }
  face(points: readonly Point[], expected: Point, finish: Finish): void {
    const a = points[0]!, b = points[1]!, c = points[2]!;
    const ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2];
    const vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2];
    let nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
    const length = Math.sqrt(nx*nx+ny*ny+nz*nz);
    nx /= length; ny /= length; nz /= length;
    const reverse = nx*expected[0]+ny*expected[1]+nz*expected[2] < 0;
    if (reverse) { nx = -nx; ny = -ny; nz = -nz; }
    for (let i=1;i+1<points.length;i++) for (const index of reverse ? [0,i+1,i] : [0,i,i+1]) {
      const p = points[index]!, frame = this.frame;
      this.position.push(frame.centre[0]+frame.cross[0]*p[0]+frame.along[0]*p[2],
        frame.centre[1]+p[1],frame.centre[2]+frame.cross[2]*p[0]+frame.along[2]*p[2]);
      this.normal.push(frame.cross[0]*nx+frame.along[0]*nz,ny,frame.cross[2]*nx+frame.along[2]*nz);
      this.local.push(...p); this.kind.push(frame.kind); this.slot.push(frame.slot);
      this.lens.push(finish.lamp ?? 0); this.color.push(...finish.color);
      this.glow.push(...(finish.glow ?? [0,0,0])); this.stroke.push(finish.stroke ?? 1);
    }
  }
  box(x: number,y: number,z: number,width: number,height: number,length: number,finish: Finish): void {
    const x0=x-width/2,x1=x+width/2,y0=y-height/2,y1=y+height/2,z0=z-length/2,z1=z+length/2;
    this.face([[x0,y0,z0],[x0,y1,z0],[x0,y1,z1],[x0,y0,z1]],[-1,0,0],finish);
    this.face([[x1,y0,z0],[x1,y0,z1],[x1,y1,z1],[x1,y1,z0]],[1,0,0],finish);
    this.face([[x0,y0,z0],[x0,y0,z1],[x1,y0,z1],[x1,y0,z0]],[0,-1,0],finish);
    this.face([[x0,y1,z0],[x1,y1,z0],[x1,y1,z1],[x0,y1,z1]],[0,1,0],finish);
    this.face([[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0]],[0,0,-1],finish);
    this.face([[x0,y0,z1],[x0,y1,z1],[x1,y1,z1],[x1,y0,z1]],[0,0,1],finish);
  }
  body(z: number,length: number,cab: -1 | 0 | 1,finish: Finish): void {
    const rings: Point[][] = [];
    const stations=[-length/2,-length/2+0.8,length/2-0.8,length/2];
    for (let i=0;i<stations.length;i++) {
      const end=i===0?-1:i===3?1:0, nose=end===cab&&cab!==0;
      const width=nose?1.01:1.17,low=nose?0.86:0.64,high=nose?3.15:3.65,along=z+stations[i]!;
      rings.push([[-width+0.16,low,along],[width-0.16,low,along],[width,low+0.18,along],
        [width,high-0.19,along],[width-0.18,high,along],[-width+0.18,high,along],
        [-width,high-0.19,along],[-width,low+0.18,along]]);
      if (nose) rings[i]=rings[i]!.map(p=>[p[0],p[1],p[2]-cab*(p[1]-low)/(high-low)*0.55]);
    }
    for (let i=0;i+1<rings.length;i++) for (let k=0;k<8;k++) {
      const a=rings[i]![k]!,b=rings[i]![(k+1)%8]!;
      this.face([a,b,rings[i+1]![(k+1)%8]!,rings[i+1]![k]!],[(a[0]+b[0])*0.5,(a[1]+b[1])*0.5-2.1,0],finish);
    }
    this.face(rings[0]!,[0,0,-1],finish); this.face(rings[3]!,[0,0,1],finish);
  }
  geometry(): THREE.BufferGeometry {
    const geometry=createArchitecturalDetailGeometry(this.count);
    const arrays={position:this.position,normal:this.normal,aDetailLocal:this.local,aDetailKind:this.kind,
      aDetailSlot:this.slot,aDetailLens:this.lens,aDetailColor:this.color,aDetailGlow:this.glow,aDetailStroke:this.stroke};
    for (const [name,values] of Object.entries(arrays)) geometry.getAttribute(name).array.set(values);
    return geometry;
  }
}

function train(surface: TransitSurface,route: TransitRoute): void {
  const paint: Finish={color:route.slot%2===0?[0.043,0.023,0.016]:[0.038,0.013,0.018]};
  const cream: Finish={color:[0.12,0.105,0.072]};
  for (let car=0;car<route.carCount;car++) {
    const z=(car-(route.carCount-1)/2)*(route.carLengthM+route.carGapM);
    const cab=car===0?-1:car===route.carCount-1?1:0;
    surface.body(z,route.carLengthM,cab,paint);
    surface.box(0,0.59,z,2.06,0.30,route.carLengthM-1,DARK);
    for (const along of [-2.65,2.65]) {
      surface.box(0,0.34,z+along,1.88,0.35,1.12,DARK);
      for (const side of [-1,1]) surface.box(side*0.93,0.35,z+along,0.14,0.32,0.92,METAL);
    }
    surface.box(0,3.82,z,1.16,0.34,3.2,DARK);
    surface.box(0,4.035,z,0.94,0.09,2.98,METAL);
    for (const side of [-1,1]) {
      surface.box(side*1.176,1.27,z,0.032,0.13,route.carLengthM-1.8,METAL);
      surface.box(side*1.174,3.35,z,0.028,0.17,route.carLengthM-1.8,cream);
      surface.box(side*1.184,2.00,z,0.045,2.20,1.14,DARK);
      for (const half of [-1,1]) {
        surface.box(side*1.211,1.96,z+half*0.28,0.035,2.08,0.52,paint);
        surface.box(side*1.233,2.53,z+half*0.28,0.016,0.69,0.36,WINDOW);
      }
      surface.box(side*1.236,0.91,z,0.025,0.055,1.01,STRIP);
      for (const windowZ of [-2.55,2.55]) {
        surface.box(side*1.18,2.66,z+windowZ,0.040,1.18,1.95,DARK);
        surface.box(side*1.205,2.66,z+windowZ,0.026,0.96,1.69,WINDOW);
        surface.box(side*1.224,2.66,z+windowZ,0.022,0.99,0.045,METAL);
        for (let vent=0;vent<3;vent++) surface.box(side*1.194,1.57,z+windowZ-0.50+vent*0.50,0.028,0.15,0.24,DARK);
      }
    }
    if (cab!==0) {
      const end=z+cab*route.carLengthM/2;
      const front=(y: number,offset: number)=>end-cab*(y-0.86)/2.29*0.55+cab*offset;
      surface.face([[-0.77,2.25,front(2.25,0.012)],[0.77,2.25,front(2.25,0.012)],
        [0.77,3.01,front(3.01,0.012)],[-0.77,3.01,front(3.01,0.012)]],[0,0,cab],DARK);
      surface.face([[-0.66,2.34,front(2.34,0.023)],[0.66,2.34,front(2.34,0.023)],
        [0.66,2.93,front(2.93,0.023)],[-0.66,2.93,front(2.93,0.023)]],[0,0,cab],WINDOW);
      surface.box(0,1.67,front(1.67,0.025),1.35,0.11,0.028,cream);
      surface.box(0,1.01,front(1.01,0.035),0.65,0.20,0.035,DARK);
      for (const side of [-1,1]) {
        surface.box(side*0.70,1.28,front(1.28,0.045),0.36,0.25,0.07,DARK);
        surface.box(side*0.70,1.28,front(1.28,0.088),0.25,0.13,0.025,
          {color:[0.022,0.018,0.012],glow:[0.75,0.58,0.34],stroke:0.13,lamp:cab});
      }
    }
    if (car+1<route.carCount) {
      surface.box(0,1.95,z+route.carLengthM/2+route.carGapM/2,1.60,2.25,route.carGapM+0.02,DARK);
      for (const ridge of [-0.19,0,0.19]) surface.box(0,1.95,
        z+route.carLengthM/2+route.carGapM/2+ridge,1.67,2.31,0.075,METAL);
    }
  }
}

function linkDetails(surface: TransitSurface,site: AttachmentSite): void {
  const length=site.lengthM-1.4;
  for (const cross of [-0.72,0.72]) surface.box(cross,0.08,0,0.095,0.16,length,METAL);
  for (const side of [-1,1]) {
    const cross=side*(site.widthM/2-0.84);
    surface.box(cross,0.009,0,0.075,0.018,length,STRIP);
    const intervals=Math.ceil(site.lengthM/20);
    for (let i=1;i<intervals;i++) {
      const along=-site.lengthM/2+site.lengthM*i/intervals;
      surface.box(cross,5.455,along,0.13,0.09,2.7,{...STRIP,stroke:0.13});
    }
  }
  for (const end of [-1,1]) {
    const along=end*(site.lengthM/2-1.8);
    for (const side of [-1,1]) surface.box(side*(site.widthM/2-0.90),0.011,along,0.52,0.022,0.13,
      {color:[0.16,0.13,0.055],glow:[0.10,0.065,0.018],stroke:0.13});
  }
}

function passageExclusion(site: AttachmentSite,floor: SkyriverSolidComponent,roof: SkyriverSolidComponent): string | undefined {
  const dx=site.endpoints[1].x-site.endpoints[0].x,dz=site.endpoints[1].z-site.endpoints[0].z;
  const length=Math.sqrt(dx*dx+dz*dz),ax=dx/length,az=dz/length;
  const m=floor.matrix,determinant=m[0]!*m[10]!-m[8]!*m[2]!;
  for (const along of [-site.lengthM/2+1.4,site.lengthM/2-1.4]) for (const cross of [-1.3,1.3]) {
    const x=site.floor.x+ax*along+az*cross,z=site.floor.z+az*along-ax*cross;
    if (x<floor.minX||x>floor.maxX||z<floor.minZ||z>floor.maxZ||x<roof.minX||x>roof.maxX||z<roof.minZ||z>roof.maxZ) {
      return 'The train travel bounds leave the protected floor or roof.';
    }
    const rx=x-m[12]!,rz=z-m[14]!;
    const u=(rx*m[10]!-rz*m[8]!)/determinant,v=(rz*m[0]!-rx*m[2]!)/determinant;
    if (Math.abs(u)>0.5||Math.abs(v)>0.5) return 'The train leaves the floor footprint.';
  }
  return undefined;
}

export class SkyriverCityTransit {
  readonly routes: readonly TransitRoute[];
  readonly exclusions: readonly TransitExclusion[];
  readonly offsets=Array.from({length:SKYRIVER_TRANSIT_MAX_ROUTES},()=>new THREE.Vector4(0,0,0,1));
  readonly dwell=new Float32Array(SKYRIVER_TRANSIT_MAX_ROUTES);
  private readonly sites: readonly AttachmentSite[];
  private readonly pose: TransitPose={distanceM:0,speedMps:0,direction:1,dwell:0};
  private timeS=0;
  private ranges: readonly DetailRange[]=[];
  constructor(layout: SkyriverCityLayout,exclusions: readonly TransitExclusion[]) {
    const family=deriveCityAttachmentFamily(layout);
    this.sites=family.sites;
    const records=[...exclusions];
    const avenueRows=deriveAvenueBoxRows(layout);
    const physical=new Map(avenueRows.map(solid=>[solid.id,solid]));
    for (const site of this.sites) {
      if (records.some(record=>record.siteId===site.id)) continue;
      const roofPart=family.parts.find(part=>part.hostId===site.hostId&&part.role==='roof');
      const floor=physical.get(site.hostId);
      const roof=roofPart&&avenueRows.find(solid=>solid.sourceKind===SKYRIVER_COMPONENT_TRIM&&solid.sourceIndex===roofPart.sourceIndex);
      const reason=transitSiteExclusion(site)??(!floor||!roof?'The protected floor or roof is missing.':passageExclusion(site,floor,roof));
      if (reason!==undefined) records.push(Object.freeze({siteId:site.id,reason}));
    }
    this.exclusions=Object.freeze(records);
    this.routes=deriveTransitRoutes(this.sites,this.exclusions);
    this.update(0);
  }
  createGeometry(): THREE.BufferGeometry {
    const surface=new TransitSurface();
    for (const site of this.sites) {
      const route=this.routes.find(row=>row.siteId===site.id);
      if (route===undefined) continue;
      const dx=site.endpoints[1].x-site.endpoints[0].x,dz=site.endpoints[1].z-site.endpoints[0].z,length=Math.sqrt(dx*dx+dz*dz);
      const along: Point=[dx/length,0,dz/length],cross: Point=[along[2],0,-along[0]];
      const frame={centre:[site.floor.x,site.floorY,site.floor.z] as Point,along,cross,slot:route.slot};
      surface.begin(site.id,{...frame,kind:SKYRIVER_DETAIL_KIND.identity},()=>linkDetails(surface,site));
      surface.begin(site.id,{...frame,kind:SKYRIVER_DETAIL_KIND.transit},()=>train(surface,route));
    }
    this.ranges=Object.freeze(surface.ranges);
    return surface.geometry();
  }
  update(timeS: number): void {
    this.timeS=timeS;
    for (const route of this.routes) {
      sampleTransitPose(route,timeS,this.pose);
      this.offsets[route.slot]!.set(route.along[0]*this.pose.distanceM,0,route.along[2]*this.pose.distanceM,this.pose.direction);
      this.dwell[route.slot]=this.pose.dwell;
    }
  }
  evidence() {
    return {timeS:this.timeS,exclusions:this.exclusions,
      routes:this.routes.map(route=>({...route,pose:{...sampleTransitPose(route,this.timeS,this.pose)}})),
      ranges:this.ranges,
      trainVertices:this.ranges.filter(range=>range.kind==='train').reduce((sum,range)=>sum+range.count,0),
      staticVertices:this.ranges.filter(range=>range.kind==='static').reduce((sum,range)=>sum+range.count,0)};
  }
}

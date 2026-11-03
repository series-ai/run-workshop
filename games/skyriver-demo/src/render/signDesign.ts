import { skyMath } from '../world/pinnedMath';

/** Seeded sign designs share the existing atlas and sign batch. */
export const SIGN_SPECIES = ['glyph', 'pictogram', 'tube', 'emblem', 'figure', 'ticker'] as const;
export type SignSpecies = typeof SIGN_SPECIES[number];
export const SIGN_SHAPES = ['blade', 'blocks', 'corner', 'medallion', 'drum', 'chevron'] as const;
export type SignShape = typeof SIGN_SHAPES[number];
export interface SignDesign {
  readonly species: SignSpecies;
  readonly shape: SignShape;
  readonly cell: number;
}

function buildingHash(building: string): number {
  let hash = 2166136261;
  for (let i = 0; i < building.length; i += 1) hash = Math.imul(hash ^ building.charCodeAt(i), 16777619);
  return hash >>> 0;
}

/** Related boards use one campaign. Route sections establish the main trade. */
export function signCampaignIndex(building: string, routeV: number): number {
  const section = Math.floor(((routeV % 12800) + 12800) % 12800 / 1600);
  const trades = [0, 4, 2, 7, 5, 6, 3, 9] as const;
  const hash = buildingHash(building);
  return hash % 4 === 0 ? (hash >>> 8) % 10 : trades[section]!;
}

/** Approximate campaign-average RGB for bounded wall and air light proxies. */
export const SIGN_CAMPAIGN_LIGHT: readonly (readonly [number, number, number])[] = [
  [0.68, 0.30, 0.09], [0.39, 0.29, 0.46], [0.15, 0.40, 0.43],
  [0.13, 0.29, 0.39], [0.39, 0.53, 0.39], [0.29, 0.43, 0.31],
  [0.24, 0.26, 0.40], [0.18, 0.40, 0.35], [0.61, 0.25, 0.12],
  [0.32, 0.29, 0.22],
];

/** Hero buildings reserve glyphs as one of their two species. */
export function planSignDesign(building: string, seed: number, vertical: boolean, heroBuilding: boolean): SignDesign {
  const hash = buildingHash(building);
  const primary = heroBuilding ? 0 : hash % SIGN_SPECIES.length;
  const secondary = (primary + 1 + ((hash >>> 8) % (SIGN_SPECIES.length - 1))) % SIGN_SPECIES.length;
  const split = primary === 0 ? 0.22 : secondary === 0 ? 0.78 : 0.32;
  const speciesIndex = seed < split ? primary : secondary;
  const first = vertical ? 17 : 4;
  const count = vertical ? 15 : 12;
  const cells: number[] = [];
  for (let cell = first; cell < first + count; cell += 1) {
    if ((cell - first) % SIGN_SPECIES.length === speciesIndex) cells.push(cell);
  }
  return { species: SIGN_SPECIES[speciesIndex]!, shape: SIGN_SHAPES[speciesIndex]!,
    cell: cells[Math.floor(seed * 997) % cells.length]! };
}

export function signCellSpecies(cell: number, vertical: boolean): SignSpecies {
  const first = vertical ? 17 : 4;
  return cell < first ? 'glyph' : SIGN_SPECIES[(cell - first) % SIGN_SPECIES.length]!;
}

export interface SignDisplayBox {
  readonly owner: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  readonly halfDepth: number;
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

export interface WallBillboard {
  readonly owner: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
  readonly width: number;
  readonly height: number;
  readonly mode: 'panel' | 'blade';
}

function billboardBox(board: WallBillboard, scale: number): SignDisplayBox {
  return { owner: board.owner, x: board.x, y: board.y + board.height*(scale-1)*.5, z: board.z,
    halfWidth: board.width*scale*.5, halfHeight: board.height*scale*.5, halfDepth: .2,
    ax: -board.nz, az: board.nx, bx: board.nx, bz: board.nz };
}

function displayBoxesOverlap(a: SignDisplayBox, b: SignDisplayBox): boolean {
  if (Math.abs(a.y-b.y) >= a.halfHeight+b.halfHeight-.02) return false;
  const dx=b.x-a.x, dz=b.z-a.z;
  for (const [x,z] of [[a.ax,a.az],[a.bx,a.bz],[b.ax,b.az],[b.bx,b.bz]]) {
    const first=a.halfWidth*Math.abs(a.ax*x!+a.az*z!)+a.halfDepth*Math.abs(a.bx*x!+a.bz*z!);
    const second=b.halfWidth*Math.abs(b.ax*x!+b.az*z!)+b.halfDepth*Math.abs(b.bx*x!+b.bz*z!);
    if (Math.abs(dx*x!+dz*z!) >= first+second-.02) return false;
  }
  return true;
}

function displayBoundsOverlap(a: SignDisplayBox, b: SignDisplayBox): boolean {
  return Math.abs(a.y-b.y) <= a.halfHeight+b.halfHeight
    && Math.abs(a.x-b.x) <= Math.abs(a.ax)*a.halfWidth+Math.abs(a.bx)*a.halfDepth
      +Math.abs(b.ax)*b.halfWidth+Math.abs(b.bx)*b.halfDepth
    && Math.abs(a.z-b.z) <= Math.abs(a.az)*a.halfWidth+Math.abs(a.bz)*a.halfDepth
      +Math.abs(b.az)*b.halfWidth+Math.abs(b.bz)*b.halfDepth;
}

function rearRayDistance(box: SignDisplayBox, x: number, y: number, z: number, nx: number, nz: number): number {
  if (Math.abs(y-box.y)>box.halfHeight+.005) return Infinity;
  const dx=x-box.x,dz=z-box.z;
  let near=0,far=Infinity;
  for(const [ax,az,half] of [[box.ax,box.az,box.halfWidth],[box.bx,box.bz,box.halfDepth]]) {
    const origin=dx*ax!+dz*az!,direction=-nx*ax!-nz*az!;
    if(Math.abs(direction)<1e-8) {
      if(Math.abs(origin)>half!+.005)return Infinity;
    } else {
      const a=(-half!-origin)/direction,b=(half!-origin)/direction;
      near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
      if(near>far)return Infinity;
    }
  }
  return near;
}

/** A wall backs all four rear corners. A ledge must contain the full bottom footprint. */
function displayHasSupport(box: SignDisplayBox, host: SignDisplayBox): boolean {
  const bottom=box.y-box.halfHeight;
  const rearX=box.x-box.bx*box.halfDepth,rearZ=box.z-box.bz*box.halfDepth;
  const hits=(y:number):boolean=>[-1,1].every(side=>rearRayDistance(host,
    rearX+box.ax*box.halfWidth*side,y,rearZ+box.az*box.halfWidth*side,box.bx,box.bz)<=2.95);
  if(hits(bottom+.005)&&hits(box.y+box.halfHeight-.005))return true;
  if(Math.abs(bottom-host.y-host.halfHeight)>.005)return false;
  for(const u of [-1,1])for(const v of [-1,1]) {
    const dx=box.x+box.ax*box.halfWidth*u+box.bx*box.halfDepth*v-host.x;
    const dz=box.z+box.az*box.halfWidth*u+box.bz*box.halfDepth*v-host.z;
    if(Math.abs(dx*host.ax+dz*host.az)>host.halfWidth-.025
      ||Math.abs(dx*host.bx+dz*host.bz)>host.halfDepth-.025)return false;
  }
  return true;
}

type DisplayInterval=readonly [number,number];

/** Exact tangent positions that put the full pane thickness over a convex ledge. */
function seatedInterval(box:SignDisplayBox,host:SignDisplayBox,limit:number):DisplayInterval|undefined {
  let lo=-limit,hi=limit;
  for(const [x,z,half]of [[host.ax,host.az,host.halfWidth],[host.bx,host.bz,host.halfDepth]]) {
    const k=box.ax*x!+box.az*z!,normal=box.bx*x!+box.bz*z!;
    const center=(box.x-host.x)*x!+(box.z-host.z)*z!;
    const room=half!-.05-box.halfWidth*Math.abs(k)-box.halfDepth*Math.abs(normal);
    if(room<0)return undefined;
    if(Math.abs(k)<1e-8){if(Math.abs(center)>room)return undefined;}
    else {const a=(-room-center)/k,b=(room-center)/k;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));}
  }
  return lo<=hi?[lo,hi]:undefined;
}

/** SAT gives one forbidden tangent interval for each obstacle at a fixed normal position. */
function blockedInterval(box:SignDisplayBox,other:SignDisplayBox):DisplayInterval|undefined {
  if(Math.abs(box.y-other.y)>=box.halfHeight+other.halfHeight-.02)return undefined;
  let lo=-Infinity,hi=Infinity;
  for(const [x,z]of [[box.ax,box.az],[box.bx,box.bz],[other.ax,other.az],[other.bx,other.bz]]) {
    const k=box.ax*x!+box.az*z!;
    const c=(other.x-box.x)*x!+(other.z-box.z)*z!;
    const radius=box.halfWidth*Math.abs(k)+box.halfDepth*Math.abs(box.bx*x!+box.bz*z!)
      +other.halfWidth*Math.abs(other.ax*x!+other.az*z!)+other.halfDepth*Math.abs(other.bx*x!+other.bz*z!)-.02;
    if(Math.abs(k)<1e-8){if(Math.abs(c)>=radius)return undefined;}
    else {const a=(c-radius)/k,b=(c+radius)/k;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));}
    if(lo>=hi)return undefined;
  }
  return [lo,hi];
}

/** Fit larger panels on their own building. Preserve bottom height and aspect ratio. */
export function growWallBillboards(
  boards: readonly WallBillboard[], solids: readonly SignDisplayBox[],
): readonly WallBillboard[] {
  const result=boards.slice(),boxes=boards.map(board=>billboardBox(board,1));
  for(let i=0;i<boards.length;i++) {
    const board=boards[i]!;
    if(board.mode!=='panel'||board.width<34||board.width<board.height||board.y<350)continue;
    const bottom=board.y-board.height*.5;
    const reach={...billboardBox(board,2),halfWidth:board.width*2,halfHeight:board.height+.05,halfDepth:6.3};
    const nearby=solids.filter(solid=>displayBoundsOverlap(reach,solid));
    const neighbours=boxes.filter((box,index)=>index!==i&&displayBoundsOverlap(reach,box));
    const obstacles=[...nearby,...neighbours];
    let bestScale=1,bestCost=Infinity,best:SignDisplayBox|undefined;
    for(const host of nearby) {
      if(host.owner!==board.owner)continue;
      const ledge=Math.abs(bottom-host.y-host.halfHeight)<.005;
      if(!ledge&&(bottom<host.y-host.halfHeight-.005||bottom+board.height>host.y+host.halfHeight+.005))continue;
      const dx=host.x-board.x,dz=host.z-board.z;
      const across=dx*(-board.nz)+dz*board.nx;
      const halfAcross=host.halfWidth*Math.abs(-board.nz*host.ax+board.nx*host.az)
        +host.halfDepth*Math.abs(-board.nz*host.bx+board.nx*host.bz)-.05;
      const normalCenter=dx*board.nx+dz*board.nz;
      const normalRadius=host.halfWidth*Math.abs(board.nx*host.ax+board.nz*host.az)
        +host.halfDepth*Math.abs(board.nx*host.bx+board.nz*host.bz);
      const front=normalCenter+normalRadius,back=normalCenter-normalRadius;
      const maximum=Math.min(2,halfAcross*2/board.width,
        ledge?2:(host.y+host.halfHeight-bottom-.05)/board.height);
      if(maximum<1.05)continue;
      const shifts=new Set<number>();
      if(ledge) {
        const lo=Math.max(-3,back+.25),hi=Math.min(3,front-.25);
        if(lo<=hi)for(const value of [Math.max(lo,Math.min(hi,0)),lo,hi,(lo+hi)*.5])shifts.add(value);
      } else for(const gap of [.025,.25,.5,1,1.5,2,2.5,2.75])shifts.add(front+.2+gap);
      for(const normalShift of shifts) {
        if(Math.abs(normalShift)>3)continue;
        const placement=(scale:number):SignDisplayBox|undefined=>{
          const base=billboardBox(board,scale);
          const box={...base,x:base.x+board.nx*normalShift,z:base.z+board.nz*normalShift};
          const half=box.halfWidth;
          const allowed=ledge?seatedInterval(box,host,board.width)
            :[Math.max(-board.width,across-halfAcross+half),Math.min(board.width,across+halfAcross-half)] as DisplayInterval;
          if(allowed===undefined||allowed[0]>allowed[1])return undefined;
          let free:DisplayInterval[]=[allowed];
          for(const obstacle of obstacles) {
            const blocked=blockedInterval(box,obstacle);
            if(blocked===undefined)continue;
            free=free.flatMap(([lo,hi])=>{
              if(blocked[1]<=lo||blocked[0]>=hi)return [[lo,hi] as DisplayInterval];
              const pieces:DisplayInterval[]=[];
              if(blocked[0]-.01>=lo)pieces.push([lo,Math.min(hi,blocked[0]-.01)]);
              if(blocked[1]+.01<=hi)pieces.push([Math.max(lo,blocked[1]+.01),hi]);
              return pieces;
            });
            if(free.length===0)return undefined;
          }
          let choice:SignDisplayBox|undefined,cost=Infinity;
          for(const [lo,hi]of free)for(const shift of [Math.max(lo,Math.min(hi,0)),lo,hi,(lo+hi)*.5]) {
            const candidate={...box,x:box.x-board.nz*shift,z:box.z+board.nx*shift};
            if(!displayHasSupport(candidate,host)||obstacles.some(other=>displayBoxesOverlap(candidate,other)))continue;
            if(Math.abs(shift)<cost){choice=candidate;cost=Math.abs(shift);}
          }
          return choice;
        };
        if(placement(1)===undefined)continue;
        let low=1,high=maximum;
        if(placement(maximum)!==undefined)low=maximum;
        else for(let step=0;step<12;step++) {
          const middle=(low+high)*.5;
          if(placement(middle)!==undefined)low=middle;else high=middle;
        }
        if(low<1.05)continue;
        const box=placement(low)!;
        const cost=skyMath.hypot(box.x-board.x,box.z-board.z);
        if(low>bestScale+1e-5||(Math.abs(low-bestScale)<1e-5&&cost<bestCost)) {
          bestScale=low;bestCost=cost;best=box;
        }
      }
    }
    if(best===undefined)continue;
    result[i]={...board,x:best.x,y:best.y,z:best.z,width:board.width*bestScale,height:board.height*bestScale};
    boxes[i]=best;
  }
  return result;
}

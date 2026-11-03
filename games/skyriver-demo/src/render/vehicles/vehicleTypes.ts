export type VehiclePoint = readonly [number, number, number];
export type VehiclePair = readonly [VehiclePoint, VehiclePoint];
export const TRAFFIC_RENDER_IDS = Object.freeze({cab:0,interceptor:1,commuter:2,van:3,bus:4,flatbed:5} as const);
export type TrafficVehicleId = keyof typeof TRAFFIC_RENDER_IDS;
export type VehicleId = 'player' | TrafficVehicleId;
export type VehicleTemplate = 'sport' | 'sedan' | 'utility' | 'commuter' | 'bus' | 'flatbed';
export type VehicleDetail = 'hero' | 'traffic';

export interface VehicleBounds {
  readonly min: VehiclePoint;
  readonly max: VehiclePoint;
}

export interface VehicleLampStrip {
  readonly offsetYM: number;
  readonly heightM: number;
}

export interface VehicleLampProfile {
  readonly kind: 'pair' | 'bar';
  readonly centreXM: number;
  readonly yM: number;
  readonly zM: number;
  readonly widthM: number;
  readonly heightM: number;
  readonly strips: readonly VehicleLampStrip[];
}

export interface VehicleAnchors {
  readonly wingTips: VehiclePair;
  readonly rearRoots: VehiclePair;
  readonly rearJoints: VehiclePair;
  readonly sideRoots: VehiclePair;
  readonly frontRoots: VehiclePair;
}

export interface VehicleHullStation { readonly z:number;readonly w:number;readonly lo:number;readonly hi:number;readonly rx?:number;readonly ry?:number }

export type VehicleWingOutline = readonly [innerLead:VehiclePoint,outerLead:VehiclePoint,outerTrail:VehiclePoint,innerTrail:VehiclePoint];
export interface VehicleTaxiSignLayout { readonly center:VehiclePoint;readonly size:VehiclePoint }
export type VehicleClearance = {readonly kind:'sphere';readonly radiusM:number}|{readonly kind:'box';readonly bounds:VehicleBounds};

export interface VehicleTemplateDefinition {
  readonly id: VehicleTemplate;
  readonly bounds: VehicleBounds;
  readonly anchors: VehicleAnchors;
  readonly wingOutline: VehicleWingOutline;
  readonly taxiSignLayout: VehicleTaxiSignLayout;
  readonly engineRadius: number;
  readonly hull: readonly VehicleHullStation[];
  readonly lamps: { readonly front: VehicleLampProfile; readonly rear: VehicleLampProfile };
  readonly cabin: { readonly baseW: number; readonly roofW: number; readonly baseY: number; readonly roofY: number; readonly frontBase: number; readonly frontRoof: number; readonly rearBase: number; readonly rearRoof: number; readonly split: number;readonly windowCount?:number };
}

export interface VehicleRecipeInput {
  readonly id: string;
  readonly name: string;
  readonly template: VehicleTemplate;
  readonly clearanceBounds: VehicleBounds;
  readonly taxiSign?: boolean;
  readonly scale?: number;
}

export interface VehicleDefinition {
  readonly id: string;
  readonly name: string;
  readonly template: VehicleTemplate;
  readonly sourceBounds: VehicleBounds;
  readonly placement: { readonly scale: number; readonly offset: VehiclePoint };
  readonly anchors: VehicleAnchors;
  readonly lamps: { readonly front: VehicleLampProfile; readonly rear: VehicleLampProfile };
  readonly clearance: VehicleClearance;
  readonly taxiSign: boolean;
}

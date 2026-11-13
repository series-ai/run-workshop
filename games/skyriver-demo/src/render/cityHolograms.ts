import * as THREE from 'three';
import { loadAvatarAsset, type AvatarAsset, type AvatarInstance } from '../avatar/avatar';
import type { SkyriverCityLayout } from '../sim/derive';
import type { SkyriverFrame, SkyriverQualityTier } from './scene';
import { deriveCityHologramSites, type CityHologramSite } from './cityHologramSites';
import { sampleSignal, cycleSeconds, POSE_PHASES } from './holograms/cadence';
import { assignClubIdentities, CLUBS, type ClubDefinition } from './holograms/clubs';
import { createProjectionSurface } from './holograms/projection';
import { createProjectionMedium } from './holograms/projection-medium';
import { createMarquee } from './holograms/marquee';
import { createProjectors } from './holograms/projectors';
import { createStance, stanceIndex } from './holograms/stance';
import { skyriverDeclareStageRole } from './stageRoles';

function costumeParts(club: ClubDefinition) {
  return ['Stage_Skin', club.wardrobe.outfit, club.wardrobe.trim, 'Stage_Hair'] as const;
}
const ASSET_URL = '/assets/avatars/jill-stage.glb';
interface HologramDetailPolicy {
  readonly figures: number;
  readonly rigRange: number;
  readonly signRange: number;
  readonly beams: boolean;
}
const DETAIL_POLICY = {
  high: { figures: 2, rigRange: 1800, signRange: 2600, beams: true },
  medium: { figures: 1, rigRange: 1400, signRange: 2100, beams: false },
  low: { figures: 1, rigRange: 1000, signRange: 1600, beams: false },
} satisfies Record<SkyriverQualityTier, HologramDetailPolicy>;
type LoadState = { readonly kind: 'loading' | 'ready' | 'disposed' } | { readonly kind: 'error'; readonly message: string };
type Detail = 'hidden' | 'sign' | 'full';

interface FixtureSupportBase {
  readonly id: string;
  readonly supportId: number;
  readonly position: readonly number[];
  readonly foot: readonly number[];
  readonly footprint: readonly (readonly number[])[];
  readonly marginM: number;
  readonly gapM: number;
}
type FixtureSupport = FixtureSupportBase & (
  { readonly supportKind: 'physical-roof'; readonly generatedSupportId: null }
  | { readonly supportKind: 'physical-terrace'; readonly generatedSupportId: null; readonly terraceId: string }
);

function readMount(site: CityHologramSite) {
  return site.mount.kind === 'roof' ? { ...site.mount, geometry: null }
    : { ...site.mount, geometry: { physical: true, floorRef: site.mount.terrace.floorRef,
      partStart: site.mount.terrace.partStart, partCount: site.mount.terrace.partCount,
      supportPaths: site.mount.terrace.supportPaths } };
}

interface Installation {
  readonly site: CityHologramSite;
  readonly club: ClubDefinition;
  readonly modelTriangles: number;
  readonly group: THREE.Group;
  readonly actor: THREE.Group;
  readonly instance: AvatarInstance;
  readonly stance: ReturnType<typeof createStance>;
  readonly origin: THREE.Vector3;
  readonly marquee: ReturnType<typeof createMarquee>;
  readonly figureLenses: THREE.Object3D;
  readonly beams: THREE.Object3D;
  readonly projectors: ReturnType<typeof createProjectors>;
  readonly support: readonly FixtureSupport[];
  readonly mountEvidence: ReturnType<typeof readMount>;
  samplePhase: number;
  stanceKey: number;
  detail: Detail;
  distance: number;
  eligible: boolean;
  selected: boolean;
  poseSamples: number;
}

/** Own the shared campaign asset and its render-only installations. */
export class SkyriverCityHolograms {
  readonly group = new THREE.Group();
  readonly ready: Promise<void>;
  private state: LoadState = { kind: 'loading' };
  private asset: AvatarAsset | null = null;
  private medium: THREE.Texture | null = null;
  private surfaces: ReturnType<typeof createProjectionSurface>[] = [];
  private readonly marquees: ReturnType<typeof createMarquee>[] = [];
  private readonly projectors: ReturnType<typeof createProjectors>[] = [];
  private readonly installations: Installation[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private clipDuration = 1;
  private time = 0;
  private quality: SkyriverQualityTier | null = null;
  private activeLimit = 2;
  private sharedUpdates = 0;
  private modelTriangles = 0;

  constructor(layout: SkyriverCityLayout, fogDensity: number) {
    this.group.name = 'skyriver.city.holograms';
    this.ready = this.initialize(layout, fogDensity);
    // Scene startup awaits ready through preparePrograms and reports its rejection.
    void this.ready.catch(() => {});
  }

  private async initialize(layout: SkyriverCityLayout, fogDensity: number): Promise<void> {
    try {
      const sites = deriveCityHologramSites(layout);
      const clubs = assignClubIdentities(sites);
      const asset = await loadAvatarAsset(ASSET_URL);
      if (this.state.kind === 'disposed') { asset.dispose(); return; }
      this.asset = asset;
      const clip = asset.animations.find(item => item.name === 'Dance_Loop');
      if (!clip || clip.duration <= 0) throw new Error('SKYRIVER_HOLOGRAM_DANCE_CLIP_MISSING');
      this.clipDuration = clip.duration;
      const body = asset.scene.getObjectByName('Jill_Body');
      if (!(body instanceof THREE.SkinnedMesh)) throw new Error('SKYRIVER_HOLOGRAM_BODY_MISSING');
      const sourceMeshes = new Map<string, THREE.Mesh[]>();
      asset.scene.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const named = sourceMeshes.get(node.name) ?? [];
        named.push(node); sourceMeshes.set(node.name, named);
      });
      const trianglesByClub = new Map<ClubDefinition['id'], number>();
      for (const club of CLUBS) {
        let triangles = 0;
        for (const name of costumeParts(club)) {
          const named = sourceMeshes.get(name);
          if (named?.length !== 1 || !(named[0] instanceof THREE.SkinnedMesh))
            throw new Error(`SKYRIVER_HOLOGRAM_COSTUME_MISSING:${name}`);
          const mesh = named[0];
          triangles += (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;
        }
        trianglesByClub.set(club.id, triangles);
        this.modelTriangles = Math.max(this.modelTriangles, triangles);
      }
      const bounds = new THREE.Box3().setFromObject(body);
      const height = bounds.max.y - bounds.min.y;
      if (!(height > 0 && Number.isFinite(height))) throw new Error('SKYRIVER_HOLOGRAM_BODY_BOUNDS');
      const scale = 42 / height;
      this.medium = createProjectionMedium();
      this.surfaces = [createProjectionSurface(this.medium, .95, .72),
        createProjectionSurface(this.medium, .72, .44, 'cover'),
        createProjectionSurface(this.medium, 1.12, .65, 'accent'),
        createProjectionSurface(this.medium, .36, .56, 'hair')];
      for (const surface of this.surfaces) { surface.setModelBounds(bounds.min.y, height); surface.setDensity(.9); }
      for (let index = 0; index < sites.length; index++) {
        const site = sites[index]!, club = clubs[index]!;
        const group = new THREE.Group();
        group.name = site.id;
        group.visible = false;
        const supportMatrix = new THREE.Matrix4().fromArray(site.matrix);
        const projectionMatrix = new THREE.Matrix4().fromArray(site.projectionMatrix);
        const signMatrix = new THREE.Matrix4().fromArray(site.signMatrix);
        const inverseSupport = supportMatrix.clone().invert();
        const sourceIds = ['figure-rear-left', 'figure-rear-right', 'figure-front-left', 'figure-front-right', 'sign-left', 'sign-center', 'sign-right'] as const;
        const terrace = site.mount.kind === 'terrace' ? site.mount.terrace : null;
        const supportOptions = terrace ? {
          support: 'floor' as const,
          fixtures: terrace.display.fixtures.map(fixture => {
            const id = sourceIds.find(sourceId => sourceId === fixture.id);
            if (id === undefined) throw new Error(`SKYRIVER_HOLOGRAM_FIXTURE_ID:${fixture.id}`);
            const point = new THREE.Vector3(fixture.position.x, fixture.position.y, fixture.position.z).applyMatrix4(inverseSupport);
            return { id, position: point.toArray(),
              headingRad: fixture.headingRad - terrace.headingRad, size: 3 };
          }),
        } : { support: 'flat' as const };
        const projector = createProjectors(fogDensity, { ...supportOptions,
          targetTransforms: { figure: inverseSupport.clone().multiply(projectionMatrix),
            sign: inverseSupport.clone().multiply(signMatrix) } });
        this.projectors.push(projector);
        const support = this.fixtureSupport(site, projector);
        const mountEvidence = readMount(site);
        const marquee = createMarquee(club), projectors = projector.group;
        this.marquees.push(marquee);
        projectors.matrixAutoUpdate = false;
        projectors.matrix.copy(supportMatrix);
        const projection = new THREE.Group();
        projection.name = `${club.id}.projection`;
        projection.matrixAutoUpdate = false;
        projection.matrix.copy(projectionMatrix);
        const sign = new THREE.Group();
        sign.name = `${club.id}.sign`;
        sign.matrixAutoUpdate = false;
        sign.matrix.copy(signMatrix);
        const instance = asset.createInstance();
        instance.selectClip('Dance_Loop');
        instance.root.scale.setScalar(scale);
        const actor = new THREE.Group();
        actor.name = `${club.id}.figure`;
        actor.position.set(0, 10 - bounds.min.y * scale, 6);
        actor.add(instance.root);
        const costumeSurfaces = new Map(costumeParts(club).map((name, part) => [name, this.surfaces[part]!]));
        instance.root.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return;
          const surface = costumeSurfaces.get(node.name);
          node.visible = surface !== undefined;
          skyriverDeclareStageRole(node, 'transparent');
          if (!surface) return;
          node.material = surface.material;
          node.renderOrder = surface.renderOrder;
        });
        projection.add(actor);
        sign.add(marquee.group);
        group.add(projection, sign, projectors);
        // The owner tests the full campaign bound, including held poses and beams.
        group.traverse(node => { if (node instanceof THREE.Mesh) node.frustumCulled = false; });
        const installation: Installation = { site, club, modelTriangles: trianglesByClub.get(club.id)!, group, actor, instance,
          stance: createStance(instance.root), origin: actor.position.clone(), marquee,
          figureLenses: projectors.getObjectByName('projectors.figureLenses')!, beams: projectors.getObjectByName('projectors.beams')!,
          projectors: projector,
          support, mountEvidence, samplePhase: Number.NaN, stanceKey: -2, detail: 'hidden', distance: Infinity,
          eligible: false, selected: false, poseSamples: 0 };
        this.installations.push(installation);
        this.group.add(group);
      }
      this.group.updateMatrixWorld(true);
      this.state = { kind: 'ready' };
    } catch (cause) {
      if (this.state.kind === 'disposed') return;
      const message = cause instanceof Error ? cause.message : String(cause);
      this.release();
      this.state = { kind: 'error', message };
      throw cause;
    }
  }

  private fixtureSupport(site: CityHologramSite, projectors: ReturnType<typeof createProjectors>): readonly FixtureSupport[] {
    const matrix = new THREE.Matrix4().fromArray(site.matrix);
    const mount = site.mount;
    const inverse = new THREE.Matrix4().fromArray(mount.hostMatrix).invert();
    const roof = mount.hostMatrix;
    const width = Math.hypot(roof[0]!, roof[2]!), depth = Math.hypot(roof[8]!, roof[10]!);
    return projectors.metrics.fixturePositions.map(fixture => {
      const foot = new THREE.Vector3(fixture.position[0], fixture.footBottomY, fixture.position[2]).applyMatrix4(matrix);
      const position = new THREE.Vector3(...fixture.position).applyMatrix4(matrix);
      const footprint: number[][] = [];
      let marginM = Infinity;
      for (const point of fixture.footprintCorners) {
        const world = new THREE.Vector3(...point).applyMatrix4(matrix);
        const local = world.clone().applyMatrix4(inverse);
        marginM = Math.min(marginM, (.5 - Math.abs(local.x)) * width, (.5 - Math.abs(local.z)) * depth);
        footprint.push(world.toArray());
      }
      const gapM = foot.y - mount.topY;
      if (marginM < 1 || gapM < -0.001 || gapM > 0.05) throw new Error(`SKYRIVER_HOLOGRAM_FIXTURE_SUPPORT:${site.id}:${fixture.id}`);
      const base = { id: fixture.id, supportId: mount.supportId, position: position.toArray(), foot: foot.toArray(), footprint, marginM, gapM };
      return mount.kind === 'roof' ? { ...base, supportKind: 'physical-roof', generatedSupportId: null }
        : { ...base, supportKind: 'physical-terrace', generatedSupportId: null, terraceId: mount.terrace.id };
    });
  }

  update(frame: SkyriverFrame): void {
    if (this.state.kind !== 'ready') return;
    this.time = frame.time;
    this.quality = frame.quality.tier;
    const policy = DETAIL_POLICY[frame.quality.tier];
    this.activeLimit = policy.figures;
    const { rigRange, signRange } = policy;
    frame.camera.updateMatrixWorld();
    this.viewProjection.multiplyMatrices(frame.camera.projectionMatrix, frame.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection);
    let visibleCount = 0;
    for (const installation of this.installations) {
      installation.distance = frame.camera.position.distanceTo(installation.site.bounds.center);
      installation.eligible = this.group.visible && installation.distance <= signRange
        && this.frustum.intersectsSphere(installation.site.bounds);
      installation.selected = false;
      installation.group.visible = installation.eligible;
      installation.detail = installation.eligible ? 'sign' : 'hidden';
      if (installation.eligible) visibleCount++;
    }
    for (let selectedCount = 0; selectedCount < this.activeLimit; selectedCount++) {
      let nearest: Installation | null = null;
      for (const installation of this.installations) {
        if (!installation.eligible || installation.selected || installation.distance > rigRange) continue;
        const band = Math.floor(installation.distance / 100);
        const nearestBand = nearest ? Math.floor(nearest.distance / 100) : Infinity;
        if (!nearest || band < nearestBand || band === nearestBand && installation.site.id < nearest.site.id) nearest = installation;
      }
      if (!nearest) break;
      nearest.selected = true;
      nearest.detail = 'full';
    }
    if (visibleCount === 0) return;
    const signal = sampleSignal(frame.time, 'signal', this.clipDuration);
    const stanceKey = stanceIndex(signal, 'signal');
    let full = false;
    for (const installation of this.installations) {
      if (!installation.eligible) continue;
      installation.actor.visible = installation.selected;
      installation.figureLenses.visible = installation.selected;
      installation.beams.visible = installation.selected && policy.beams && installation.distance < 900;
      installation.projectors.update(signal);
      if (!installation.selected) continue;
      full = true;
      const pose = installation.club.poseOrder[signal.pose]!;
      const samplePhase = POSE_PHASES[pose];
      if (installation.samplePhase !== samplePhase || installation.stanceKey !== stanceKey) {
        installation.stance.restore();
        installation.instance.sample(samplePhase * this.clipDuration);
        installation.stance.apply(stanceKey, installation.actor, installation.origin);
        installation.samplePhase = samplePhase;
        installation.stanceKey = stanceKey;
        installation.poseSamples++;
      }
    }
    if (full) for (const surface of this.surfaces) surface.update(frame.time, signal, cycleSeconds('signal'));
    for (const marquee of this.marquees) marquee.update(frame.time, signal);
    this.sharedUpdates++;
  }

  evidence() {
    const active = this.installations.filter(installation => installation.detail !== 'hidden');
    return { schema: 'skyriver.city-holograms.v5', status: this.state.kind, error: this.state.kind === 'error' ? this.state.message : null,
      assetUrl: ASSET_URL, siteCount: this.installations.length, quality: this.quality, activeLimit: this.activeLimit,
      activeCount: active.length, activeRigCount: active.filter(installation => installation.detail === 'full').length,
      time: this.time, sharedUpdates: this.sharedUpdates, modelTriangles: this.modelTriangles,
      sharedAssetCount: this.asset ? 1 : 0, sharedProjectionMaterials: this.surfaces.length,
      projectionHeightM: this.installations[0]?.site.projectionHeightM ?? null, fixtureCountPerSite: this.projectors[0]?.metrics.sources ?? 0,
      sites: this.installations.map(installation => ({ id: installation.site.id, supportId: installation.site.supportId,
        clubId: installation.club.id, clubName: installation.club.name,
        outfitNodes: [installation.club.wardrobe.outfit, installation.club.wardrobe.trim], poseOrder: installation.club.poseOrder,
        modelTriangles: installation.modelTriangles,
        visibleTriangles: installation.detail === 'full' && installation.group.visible ? installation.modelTriangles : 0,
        mount: installation.mountEvidence,
        sourceIndex: installation.site.sourceIndex, roofMatrix: installation.site.roofMatrix, matrix: installation.site.matrix,
        roofTopY: installation.site.roofTopY, routeV: installation.site.routeV, campaignRouteV: installation.site.campaignRouteV, scale: installation.site.scale,
        projectionMatrix: installation.site.projectionMatrix, projectionVolumeMatrix: installation.site.projectionVolumeMatrix,
        signMatrix: installation.site.signMatrix, signVolumeMatrix: installation.site.signVolumeMatrix,
        hardwareVolumeMatrix: installation.site.hardwareVolumeMatrix, signScale: installation.site.signScale,
        projectionOffset: installation.site.projectionOffset,
        projectionScale: installation.site.projectionScale, projectionHeightM: installation.site.projectionHeightM,
        approachV: installation.site.approachV, approachPosition: installation.site.approachPosition,
        front: installation.site.front, routeDistanceM: installation.site.routeDistanceM,
        routeClearanceM: installation.site.routeClearanceM, routeAltitudeY: installation.site.routeAltitudeY,
        heroHost: installation.site.heroHost, position: installation.site.position, target: installation.site.target,
        viewPosition: installation.site.viewPosition,
        bounds: { center: installation.site.bounds.center.toArray(), radius: installation.site.bounds.radius },
        fixtures: installation.support, detail: installation.detail, visible: installation.group.visible,
        distance: Number.isFinite(installation.distance) ? installation.distance : null,
        poseSamples: installation.poseSamples, samplePhase: Number.isFinite(installation.samplePhase) ? installation.samplePhase : null,
        stanceKey: installation.stanceKey, actorPosition: installation.actor.getWorldPosition(new THREE.Vector3()).toArray() })) };
  }

  private release(): void {
    for (const installation of this.installations) { installation.group.removeFromParent(); installation.instance.dispose(); }
    this.installations.length = 0;
    for (const marquee of this.marquees) marquee.dispose();
    this.marquees.length = 0;
    for (const projectors of this.projectors) projectors.dispose();
    this.projectors.length = 0;
    for (const surface of this.surfaces) surface.dispose();
    this.surfaces = [];
    this.medium?.dispose(); this.medium = null;
    this.asset?.dispose(); this.asset = null;
    this.group.removeFromParent();
  }

  dispose(): void {
    if (this.state.kind === 'disposed') return;
    this.state = { kind: 'disposed' };
    this.release();
  }
}

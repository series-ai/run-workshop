import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SkyriverThreeMipBloomPass } from '../../src/render/threeMipBloom';
import { createStudyBlock } from './block';
import type { StudyLayer, StudyVariant, StudyView } from './types';

const get = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const layerIds: readonly StudyLayer[] = ['platforms', 'bridges', 'transit', 'names', 'ads', 'details'];
const host = get('viewport');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.info.autoReset = false;
host.append(renderer.domElement);
renderer.domElement.tabIndex = 0;
renderer.domElement.setAttribute('aria-label', 'City model. Drag to orbit, scroll or pinch to zoom.');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, 1, .5, 2200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = !reducedMotion;
controls.dampingFactor = .09;
controls.minDistance = 12;
controls.maxDistance = 1500;
controls.maxPolarAngle = Math.PI * .8;
const ambient = new THREE.HemisphereLight(0xc2d8e4, 0x28313a, 1.25);
scene.add(ambient);
const key = new THREE.DirectionalLight(0xb9d2df, 2.1);
key.position.set(-180, 350, 260);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -280;key.shadow.camera.right = 280;
key.shadow.camera.top = 320;key.shadow.camera.bottom = -260;
key.shadow.camera.near = 20;key.shadow.camera.far = 950;
key.shadow.normalBias = .35;key.shadow.bias = -.00012;
key.target.position.set(0, 80, 0);
scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0x5f9da5, .7);
rim.position.set(250, 170, -220);scene.add(rim);

const blocks = { district: createStudyBlock('district'), slabs: createStudyBlock('slabs') };
scene.add(blocks.district.root, blocks.slabs.root);
blocks.slabs.root.visible = false;
const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
const bloom = new SkyriverThreeMipBloomPass(new THREE.Vector2(1, 1), .32, .35, 1.2);
bloom.setAnamorphic(false);
composer.addPass(bloom);
const output = new OutputPass();composer.addPass(output);

const state = {
  variant: 'district' as StudyVariant,
  view: 'arrival' as StudyView,
  paused: reducedMotion,
  night: true,
  tour: false,
  time: 0,
  layers: Object.fromEntries(layerIds.map(id => [id, true])) as Record<StudyLayer, boolean>,
};
const viewText: Record<StudyView, readonly [string, string]> = {
  arrival: ['Arrival', 'Three building groups with distinct shapes and useful links.'],
  public: ['Public decks', 'Read the entrances, railings and bridge landings.'],
  transit: ['Transit route', 'Follow the guideway through its covered section.'],
  aerial: ['Aerial structure', 'Inspect roofs, open gaps and supporting members.'],
};
const frameCosts = new Float64Array(180);
const frameIntervals = new Float64Array(180);
let sampleCount = 0;
let sampleCursor = 0;
let frames = 0;
let lastNow: number | null = null;
let lastUi = -1000;
let handle = 0;
let disposed = false;
let tourAngle = 0;
let tourRadius = 400;
let tourElevation = 160;
const tourTarget = new THREE.Vector3();
let lastDraws = 0;
let lastTriangles = 0;
let peakDraws = 0;

function invalidateShadow(): void { renderer.shadowMap.needsUpdate = true; }
function currentBlock() { return blocks[state.variant]; }
function setTour(active: boolean): void {
  state.tour = active;
  if (active) {
    const dx = camera.position.x - controls.target.x;
    const dz = camera.position.z - controls.target.z;
    tourAngle = Math.atan2(dx, dz) - state.time * .085;
    tourRadius = Math.hypot(dx, dz);
    tourElevation = camera.position.y - controls.target.y;
    tourTarget.copy(controls.target);
  }
  get('tour').setAttribute('aria-pressed', String(active));
}
function setView(view: StudyView): void {
  state.view = view;
  setTour(false);
  const entry = currentBlock().views[view];
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.target.fromArray(entry.target);
  camera.position.fromArray(entry.position);
  const factor = Math.max(1, (view === 'arrival' || view === 'aerial' ? 1.25 : 1) / camera.aspect);
  camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
  controls.update();
  controls.enableDamping = damping;
  get<HTMLSelectElement>('view').value = view;
  get('view-title').textContent = viewText[view][0];
  get('view-note').textContent = viewText[view][1];
}
function updateLayers(): void {
  for (const block of Object.values(blocks)) {
    for (const layer of layerIds) block.layers[layer].visible = state.layers[layer];
  }
  for (const node of document.querySelectorAll<HTMLInputElement>('[data-layer]')) node.checked = state.layers[node.dataset.layer as StudyLayer];
  get('empty').hidden = layerIds.some(id => state.layers[id]);
  invalidateShadow();
}
function setLayer(layer: StudyLayer, visible: boolean): void { state.layers[layer] = visible;updateLayers(); }
function setVariant(variant: StudyVariant): void {
  state.variant = variant;
  blocks.district.root.visible = variant === 'district';
  blocks.slabs.root.visible = variant === 'slabs';
  get<HTMLSelectElement>('variant').value = variant;
  const metrics = currentBlock().metrics;
  get('parts').textContent = `${metrics.buildings} building groups · ${metrics.bridges} bridge links · ${metrics.parts.toLocaleString()} parts · ${metrics.windows.toLocaleString()} window panes`;
  get('scene-note').textContent = variant === 'slabs'
    ? 'This abstract control tests depth only. The existing game buildings remain the base for city improvements.'
    : 'The current city keeps its buildings, materials, windows and details. This separate study tests additions to that design.';
  updateLayers();setView(state.view);invalidateShadow();
}
function setNight(night: boolean): void {
  state.night = night;
  for (const block of Object.values(blocks)) block.setNight(night);
  scene.background = new THREE.Color(night ? '#101b29' : '#61717b');
  scene.fog = night ? new THREE.FogExp2(0x101b29, .00165) : new THREE.Fog(0x61717b, 800, 1800);
  ambient.color.set(night ? 0xc2d8e4 : 0xf4f1e7);
  ambient.groundColor.set(night ? 0x43525b : 0x64727b);
  ambient.intensity = night ? 2.2 : 2.0;
  key.color.set(night ? 0xb9d2df : 0xffedd4);
  key.intensity = night ? 3.1 : 3.4;
  rim.intensity = night ? 1.2 : 1.1;
  renderer.toneMappingExposure = night ? 1.25 : 1;
  bloom.enabled = night;
  get('model-light').setAttribute('aria-pressed', String(!night));
  invalidateShadow();
}
function setPaused(paused: boolean): void {
  state.paused = paused;
  get('pause').textContent = paused ? 'Resume' : 'Pause';
}
function syncTime(): void {
  get('time').textContent = state.time.toFixed(2) + ' s';
  get<HTMLInputElement>('seek').value = String(Math.min(120, state.time));
}
function render(): void {
  currentBlock().update(state.time);
  if (state.tour) {
    const angle = tourAngle + state.time * .085;
    camera.position.set(tourTarget.x + Math.sin(angle) * tourRadius, tourTarget.y + tourElevation, tourTarget.z + Math.cos(angle) * tourRadius);
    controls.target.copy(tourTarget);
  }
  controls.update();
  renderer.info.reset();
  composer.render();
  lastDraws = renderer.info.render.calls;
  lastTriangles = renderer.info.render.triangles;
  peakDraws = Math.max(peakDraws, lastDraws);
  frames++;
}
function seek(time: number): void { setPaused(true);state.time = Math.max(0, time);render();syncTime(); }
function step(direction: -1 | 1): void { seek(state.time + direction / 30); }
function summaries() {
  const intervals = Array.from(frameIntervals.subarray(0, sampleCount));
  const costs = Array.from(frameCosts.subarray(0, sampleCount)).sort((a, b) => a - b);
  const meanInterval = intervals.reduce((sum, x) => sum + x, 0) / Math.max(1, sampleCount);
  return {
    fps: meanInterval > 0 ? 1000 / meanInterval : 0,
    meanSubmitMs: costs.reduce((sum, x) => sum + x, 0) / Math.max(1, sampleCount),
    p95SubmitMs: costs[Math.max(0, Math.ceil(costs.length * .95) - 1)] ?? 0,
  };
}
function snapshot() {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const train = currentBlock().root.getObjectByName('study.train.body') as THREE.InstancedMesh | undefined;
  const point = train ? new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(train.instanceMatrix.array)) : null;
  return {
    ready: true, time: state.time, paused: state.paused, variant: state.variant,
    view: state.view, night: state.night, tour: state.tour, layers: { ...state.layers },
    draws: lastDraws, triangles: lastTriangles, peakDraws, frames,
    buffer: size.toArray(), pixelRatio: renderer.getPixelRatio(),
    metrics: currentBlock().metrics, trainPosition: point?.toArray() ?? null,
    frameSamples: Array.from(frameCosts.subarray(0, sampleCount)), ...summaries(),
  };
}
function resize(): void {
  const width = host.clientWidth, height = host.clientHeight;
  camera.aspect = width / height;camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);composer.setSize(width, height);
  setView(state.view);render();
}
const observer = new ResizeObserver(resize);
observer.observe(host);
controls.addEventListener('start', () => setTour(false));
get<HTMLSelectElement>('variant').addEventListener('change', event => setVariant((event.target as HTMLSelectElement).value as StudyVariant));
get<HTMLSelectElement>('view').addEventListener('change', event => setView((event.target as HTMLSelectElement).value as StudyView));
get('pause').addEventListener('click', () => setPaused(!state.paused));
get('step-back').addEventListener('click', () => step(-1));
get('step-forward').addEventListener('click', () => step(1));
get<HTMLInputElement>('seek').addEventListener('input', event => seek(Number((event.target as HTMLInputElement).value)));
get('model-light').addEventListener('click', () => setNight(!state.night));
get('tour').addEventListener('click', () => setTour(!state.tour));
get('restore').addEventListener('click', () => { for (const layer of layerIds) state.layers[layer] = true;updateLayers(); });
for (const node of document.querySelectorAll<HTMLInputElement>('[data-layer]')) node.addEventListener('change', () => setLayer(node.dataset.layer as StudyLayer, node.checked));
window.addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (event.code === 'KeyP' || (event.code === 'Space' && !(event.target instanceof HTMLButtonElement))) {
    event.preventDefault();if (!event.repeat) setPaused(!state.paused);
  } else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
    event.preventDefault();step(event.code === 'ArrowLeft' ? -1 : 1);
  }
});
document.addEventListener('visibilitychange', () => { lastNow = null; });
function animate(now: number): void {
  if (disposed) return;
  const interval = lastNow === null ? 1000 / 60 : now - lastNow;
  lastNow = now;
  if (!state.paused) state.time += Math.min(interval / 1000, .1);
  const begin = performance.now();render();
  frameCosts[sampleCursor] = performance.now() - begin;
  frameIntervals[sampleCursor] = interval;
  sampleCursor = (sampleCursor + 1) % frameCosts.length;
  sampleCount = Math.min(sampleCount + 1, frameCosts.length);
  if (now - lastUi > 250) {
    const stats = summaries();
    get('stats').textContent = `${stats.fps.toFixed(0)} FPS\n${lastDraws} draws\n${Math.round(lastTriangles / 1000)}k triangles\n${stats.meanSubmitMs.toFixed(1)} ms submit`;
    get('stats').style.whiteSpace = 'pre-line';
    syncTime();lastUi = now;
  }
  handle = requestAnimationFrame(animate);
}
function dispose(): void {
  disposed = true;cancelAnimationFrame(handle);observer.disconnect();controls.dispose();
  for (const block of Object.values(blocks)) block.dispose();
  bloom.dispose();output.dispose();composer.dispose();renderer.dispose();
}
window.addEventListener('beforeunload', dispose, { once: true });
setPaused(state.paused);setNight(true);setVariant('district');resize();
get('loading').hidden = true;
window.__cityWorkshop = {
  scene, camera, renderer, controls, blocks, snapshot,
  setVariant, setView, setLayer, setNight, setPaused, step, seek,
  renderAt: seek,
};
handle = requestAnimationFrame(animate);

declare global {
  interface Window {
    __cityWorkshop: {
      scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer;
      controls: OrbitControls; blocks: typeof blocks; snapshot: typeof snapshot;
      setVariant: typeof setVariant; setView: typeof setView; setLayer: typeof setLayer;
      setNight: typeof setNight; setPaused: typeof setPaused; step: typeof step; seek: typeof seek;
      renderAt: typeof seek;
    };
  }
}

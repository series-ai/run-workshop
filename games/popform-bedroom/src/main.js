import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import './style.css';

const element = (id) => document.getElementById(id);
const stage = element('stage');
const cover = new URLSearchParams(location.search).get('cover') === '1';
document.body.classList.toggle('cover', cover);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#e3d7fb');
scene.fog = new THREE.FogExp2('#e3d7fb', 0.065);

const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 60);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: cover });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
stage.prepend(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;
controls.maxPolarAngle = Math.PI * 0.49;

scene.add(new THREE.HemisphereLight('#fff3e3', '#aa8ccc', 2));
const key = new THREE.DirectionalLight('#fff2d6', 3);
key.position.set(-3, 6, 4);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.normalBias = 0.02;
key.shadow.radius = 4;
scene.add(key);
const fill = new THREE.DirectionalLight('#c9d9ff', 1.5);
fill.position.set(5, 3, -4);
scene.add(fill);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(100, 100),
  new THREE.MeshStandardMaterial({ color: '#d9c4f5', roughness: 0.9 }),
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.015;
floor.receiveShadow = true;
scene.add(floor);

const models = new THREE.Group();
scene.add(models);

const loader = new GLTFLoader();
const cache = new Map();
const embedded = element('pack-data');
const local = embedded ? JSON.parse(embedded.textContent) : null;
const assetUrl = (entry) =>
  local?.models[entry.file] ?? './pack/' + entry.file.split('/').map(encodeURIComponent).join('/');
let catalog = [];
let selection = null;
let request = 0;
let frame = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1));

function resetView() {
  const center = frame.getCenter(new THREE.Vector3());
  const radius = frame.getBoundingSphere(new THREE.Sphere()).radius;
  const halfVertical = THREE.MathUtils.degToRad(camera.fov / 2);
  const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect);
  const distance = radius / Math.sin(Math.min(halfVertical, halfHorizontal));
  if (!cover) center.y -= radius * 0.09;
  controls.target.copy(center);
  camera.position
    .copy(center)
    .add(
      new THREE.Vector3(selection ? 1.8 : 0.45, selection ? 1.15 : 1.12, 2.6)
        .normalize()
        .multiplyScalar(distance * (selection ? (cover ? 1.04 : 1.27) : 0.77)),
    );
  controls.minDistance = radius * 0.6;
  controls.maxDistance = distance * 2.5;
  controls.update();
}

function resize() {
  camera.aspect = stage.clientWidth / Math.max(1, stage.clientHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(stage.clientWidth, stage.clientHeight, false);
  if (models.children.length) resetView();
}

new ResizeObserver(() => {
  resize();
  renderer.render(scene, camera);
}).observe(stage);
controls.addEventListener('change', () => renderer.render(scene, camera));
resize();
resetView();
renderer.setAnimationLoop(() => {
  controls.update();
});

function parseCatalog(entries) {
  if (
    !Array.isArray(entries) ||
    entries.length === 0 ||
    !entries.every(
      (entry) =>
        entry &&
        typeof entry.name === 'string' &&
        typeof entry.category === 'string' &&
        typeof entry.file === 'string' &&
        entry.file.split('/').every((part) => part && part !== '..' && part !== '.') &&
        Number.isSafeInteger(entry.triangles) &&
        entry.triangles >= 0 &&
        Number.isSafeInteger(entry.bytes) &&
        entry.bytes >= 0,
    )
  ) {
    throw new Error('Invalid asset catalog.');
  }
  return entries;
}

function loadModel(entry) {
  const url = assetUrl(entry);
  if (!cache.has(url)) {
    const pending = loader
      .loadAsync(url)
      .then(({ scene: model }) => {
        const bounds = new THREE.Box3().setFromObject(model, true);
        const size = bounds.getSize(new THREE.Vector3());
        const longest = Math.max(size.x, size.y, size.z);
        if (!(longest > 0)) throw new Error('Empty model.');
        const center = bounds.getCenter(new THREE.Vector3());
        const normalized = new THREE.Group();
        normalized.add(model);
        model.position.sub(new THREE.Vector3(center.x, bounds.min.y, center.z));
        normalized.scale.setScalar(1 / longest);
        model.traverse((node) => {
          if (node.isMesh) {
            node.castShadow = true;
            node.receiveShadow = true;
          }
        });
        const result = new THREE.Group();
        result.add(normalized);
        return result;
      })
      .catch((error) => {
        cache.delete(url);
        throw error;
      });
    cache.set(url, pending);
  }
  return cache.get(url).then((model) => model.clone(true));
}

const layout = [
  { match: /gum/i, x: 0, z: 0.12, size: 1.18, turn: 0.18 },
  { match: /bear/i, x: -0.82, z: -0.44, size: 0.9, turn: 0.54 },
  { match: /duck/i, x: 0.84, z: 0.49, size: 0.66, turn: -0.4 },
  { match: /dice|\bdie\b/i, x: -0.68, z: 0.69, size: 0.42, turn: 0.35 },
  { match: /robot/i, x: 0.79, z: -0.59, size: 0.91, turn: -0.18 },
];

function vignetteEntries() {
  const used = new Set();
  const props = catalog.slice(2);
  return layout.flatMap((item, index) => {
    const entry =
      index === 0
        ? catalog[0]
        : (props.find((prop) => !used.has(prop) && item.match.test(prop.name + ' ' + prop.file)) ??
          props.find(
            (prop) => !used.has(prop) && !layout.some(({ match }) => match.test(prop.name + ' ' + prop.file)),
          ));
    if (!entry) return [];
    used.add(entry);
    return [{ entry, ...item }];
  });
}

function renderCatalog() {
  const query = element('search').value.trim().toLowerCase();
  const category = element('category').value;
  const matches = catalog.filter(
    (entry) =>
      (!category || entry.category === category) &&
      (entry.name + ' ' + entry.category).toLowerCase().includes(query),
  );
  element('count').textContent = matches.length + (matches.length === 1 ? ' model' : ' models');
  element('set').setAttribute('aria-pressed', String(selection === null));
  const results = matches.map((entry) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'prop';
    button.setAttribute('aria-pressed', String(entry === selection));
    const label = document.createElement('strong');
    label.textContent = entry.name;
    const type = document.createElement('span');
    type.textContent = entry.category;
    const thumb = document.createElement('i');
    const index = catalog.indexOf(entry);
    thumb.style.backgroundPosition = '-' + (index % 8) * 44 + 'px -' + Math.floor(index / 8) * 44 + 'px';
    button.append(thumb, label, type);
    button.onclick = () => show(entry, button);
    return button;
  });
  element('results').replaceChildren(...(results.length ? results : ['No matching props.']));
}

async function show(entry, trigger) {
  document.body.dataset.ready = 'false';
  const current = ++request;
  selection = entry;
  if (!cover && matchMedia('(max-width: 700px)').matches) stage.scrollIntoView({ block: 'center' });
  if (!cover) {
    renderCatalog();
    if (trigger?.classList.contains('prop')) {
      element('results').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }
  }
  element('asset-name').textContent = entry?.name ?? 'Bedroom set';
  element('stats').textContent = entry
    ? entry.triangles.toLocaleString() +
      ' triangles · ' +
      (entry.bytes / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 }) +
      ' KiB'
    : '5 models · Drag to rotate';
  const download = element('download');
  download.hidden = !entry;
  if (entry) {
    download.href = assetUrl(entry);
    download.download = entry.file.split('/').at(-1);
  }

  const status = element('status');
  status.hidden = false;
  status.textContent = 'Loading preview…';
  models.clear();
  try {
    const items = entry ? [{ entry, x: 0, z: 0, size: 1, turn: 0 }] : vignetteEntries();
    const loaded = await Promise.all(
      items.map(async (item) => {
        const model = await loadModel(item.entry);
        model.position.set(item.x, 0, item.z);
        model.scale.setScalar(item.size);
        model.rotation.y = item.turn;
        return model;
      }),
    );
    if (current !== request) return;
    models.add(...loaded);
    frame = new THREE.Box3().setFromObject(models, true);
    resetView();
    status.hidden = true;
    renderer.render(scene, camera);
    document.body.dataset.ready = 'true';
  } catch (error) {
    if (current !== request) return;
    status.textContent = 'Could not load the 3D preview.';
    console.error(error);
  }
}

async function start() {
  try {
    if (local) {
      catalog = parseCatalog(local.catalog);
    } else {
      const response = await fetch('./pack/catalog.json');
      if (!response.ok) throw new Error('Could not fetch the catalog.');
      catalog = parseCatalog(await response.json());
    }
    const categories = [...new Set(catalog.map((entry) => entry.category))].sort();
    element('category').append(...categories.map((category) => new Option(category, category)));
    element('search').oninput = renderCatalog;
    element('category').onchange = renderCatalog;
    element('set').onclick = () => show(null);
    element('reset').onclick = resetView;
    const requested = new URLSearchParams(location.search).get('model');
    await show(catalog.find((entry) => entry.name === requested) ?? null);
  } catch (error) {
    element('status').textContent = 'Could not load the prop catalog.';
    console.error(error);
  }
}

start();

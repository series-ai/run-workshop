import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { VEHICLE_IDS, VEHICLE_PART, VEHICLE_TRIANGLE_BUDGETS, vehicleDefinition, defineVehicleRecipe } from '../../src/render/vehicles/vehicleCatalog';
import { createVehicleModel, vehicleSurfaceColor } from '../../src/render/vehicles/vehicleGeometry';
import { VEHICLE_FINISH_GLSL, vehicleFinishFrame } from '../../src/render/vehicles/vehicleFinish';
import type { VehicleDetail, VehicleId, VehicleRecipeInput } from '../../src/render/vehicles/vehicleTypes';
const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const host = el('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;renderer.toneMappingExposure = 1.05;
host.append(renderer.domElement);renderer.domElement.tabIndex = 0;renderer.domElement.setAttribute('aria-label', 'Vehicle model. Drag to orbit.');
const scene = new THREE.Scene();scene.background = new THREE.Color('#151e27');
const camera = new THREE.PerspectiveCamera(38, 1, .02, 300);
const orbit = new OrbitControls(camera, renderer.domElement);orbit.enableDamping = true;orbit.dampingFactor = .1;
const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment(), environment = pmrem.fromScene(room, .04);
scene.environment = environment.texture;scene.environmentIntensity = .42;room.dispose();pmrem.dispose();
scene.add(new THREE.HemisphereLight(0xe2efff, 0x293642, 1));
const key = new THREE.DirectionalLight(0xe6f0ff, 2.0);key.position.set(-6, 12, -3);scene.add(key);
const rim = new THREE.DirectionalLight(0x8dc7df, 1.2);rim.position.set(8, 4, 6);scene.add(rim);
const material = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: .16, roughness: .40, clearcoat: .25, side: THREE.DoubleSide });
const finishCenter={value:new THREE.Vector3()},finishSize={value:new THREE.Vector3(1,1,1)},roofSlots={value:1};
material.onBeforeCompile = shader => {
  shader.uniforms.uFinishCenter=finishCenter;shader.uniforms.uFinishSize=finishSize;shader.uniforms.uRoofSlots=roofSlots;
  shader.vertexShader = 'attribute float aPart; varying float vPart; varying vec3 vFinishPoint; varying vec3 vFinishWorld; varying vec3 vFinishLocalNormal; uniform vec3 uFinishCenter; uniform vec3 uFinishSize;\n' + shader.vertexShader;
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart=aPart;vFinishPoint=(position-uFinishCenter)/(uFinishSize*.5);vFinishWorld=(modelMatrix*vec4(position,1.0)).xyz;vFinishLocalNormal=normal;');
  shader.fragmentShader = 'uniform float uRoofSlots; varying float vPart; varying vec3 vFinishPoint; varying vec3 vFinishWorld; varying vec3 vFinishLocalNormal;\n' + VEHICLE_FINISH_GLSL + shader.fragmentShader;
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nVehicleFinishSample finish=vehicleFinish(vFinishPoint,normalize(vFinishLocalNormal),0.0,vPart,1.0,uRoofSlots);diffuseColor.rgb=vehicleFinishAlbedo(diffuseColor.rgb,finish);');
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nvec3 finishWorldNormal=inverseTransformDirection(normal,viewMatrix);finishWorldNormal=vehicleFinishNormal(finishWorldNormal,vFinishWorld,finish.height);normal=normalize((viewMatrix*vec4(finishWorldNormal,0.0)).xyz);');
  shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif(vPart>1.5&&vPart<2.5)roughnessFactor=.15;roughnessFactor=clamp(roughnessFactor+finish.seam*.18+finish.vent*.22-finish.accent*.10,.15,.8);');
  shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif(vPart>3.5&&vPart<4.5)totalEmissiveRadiance=vec3(.8,.014,.01);if(vPart>6.5&&vPart<7.5)totalEmissiveRadiance=vec3(.4,.5,.55);');
};
material.customProgramCacheKey = () => 'vehicle-workshop-finish-v2';
const recipe=(window as unknown as {__vehicleWorkshopRecipe:VehicleRecipeInput|null}).__vehicleWorkshopRecipe;
const custom=recipe?defineVehicleRecipe(recipe):null;
const catalog=Object.fromEntries(VEHICLE_IDS.map(id=>[id,vehicleDefinition(id)]));if(custom)catalog[custom.id]=custom;
let model = createVehicleModel('player', 'hero');
const body = new THREE.Mesh(model.geometry, material);scene.add(body);
let bodyDraws = 0;body.onBeforeRender = () => { bodyDraws++; };
const markers = new THREE.InstancedMesh(new THREE.SphereGeometry(.075, 10, 6), new THREE.MeshBasicMaterial({ depthTest: false }), 10);
markers.visible = false;markers.renderOrder = 5;scene.add(markers);
let envelope: THREE.LineSegments | null = null;
let currentView = 'orbit';
const state = { id: custom?.id??'player', detail: 'hero' as VehicleDetail, anchors: false, envelope: false, wire: false, colors: true, disposed: false };
for (const id of Object.keys(catalog)) { const option = document.createElement('option');option.value = id;option.textContent = catalog[id]!.name;el<HTMLSelectElement>('model').append(option); }
function paint(): void {
  const parts = body.geometry.getAttribute('aPart'), values = new Float32Array(parts.count * 3);
  for (let i = 0; i < parts.count; i++) {
    const part = Math.round(parts.getX(i));
    const selected=state.colors?part:part===VEHICLE_PART.glass||part===VEHICLE_PART.recess?part:VEHICLE_PART.body;
    const color=vehicleSurfaceColor(selected,state.id);
    for(let axis=0;axis<3;axis++)values[i*3+axis]=Math.min(color[axis]!,selected===VEHICLE_PART.lamp ? .3 : selected===VEHICLE_PART.front ? .4 : 1);
  }
  body.geometry.setAttribute('color', new THREE.BufferAttribute(values, 3));
}
function change(): void {
  const next = createVehicleModel(catalog[state.id]!, state.detail);model.geometry.dispose();model = next;body.geometry = next.geometry;paint();
  const a = model.definition.anchors;const points = [...a.rearRoots, ...a.wingTips, ...a.frontRoots, ...a.sideRoots, ...a.rearJoints];
  const matrix = new THREE.Matrix4();points.forEach((p, i) => { matrix.makeTranslation(...p);markers.setMatrixAt(i, matrix);markers.setColorAt(i, new THREE.Color(i < 2 ? '#ff5b43' : i < 4 ? '#73d4e2' : i < 8 ? '#e1b261' : '#91c993')); });markers.instanceMatrix.needsUpdate = true;if (markers.instanceColor) markers.instanceColor.needsUpdate = true;
  if (envelope) { scene.remove(envelope);envelope.geometry.dispose();(envelope.material as THREE.Material).dispose(); }
  const clearance = model.definition.clearance;
  const bounds=clearance.kind==='box'?clearance.bounds:null;
  const source=clearance.kind==='sphere'?new THREE.SphereGeometry(clearance.radiusM,24,16):new THREE.BoxGeometry(bounds!.max[0]-bounds!.min[0],bounds!.max[1]-bounds!.min[1],bounds!.max[2]-bounds!.min[2]);
  const edges=new THREE.EdgesGeometry(source);source.dispose();
  envelope=new THREE.LineSegments(edges,new THREE.LineBasicMaterial({color:'#dcb878',transparent:true,opacity:.55}));
  if(bounds)envelope.position.set((bounds.min[0]+bounds.max[0])/2,(bounds.min[1]+bounds.max[1])/2,(bounds.min[2]+bounds.max[2])/2);
  envelope.visible=state.envelope;scene.add(envelope);
  const box = body.geometry.boundingBox!, size = box.getSize(new THREE.Vector3());
  roofSlots.value=model.definition.template==='sport'?0:1;const frame=vehicleFinishFrame(model.definition);finishCenter.value.fromArray(frame.center);finishSize.value.fromArray(frame.size);
  const triangles = (body.geometry.index?.count ?? body.geometry.getAttribute('position').count) / 3;
  el('model-name').textContent = model.definition.name;
  el('measure').textContent = `${state.id} · ${state.detail}\n${triangles} triangles / ${VEHICLE_TRIANGLE_BUDGETS[state.detail]} budget\n${size.z.toFixed(2)} m long × ${size.x.toFixed(2)} m wide × ${size.y.toFixed(2)} m high\n1 opaque geometry draw · effects are not simulated here`;
  el('status').textContent = triangles <= VEHICLE_TRIANGLE_BUDGETS[state.detail] ? 'Geometry budget passed.' : 'Geometry exceeds the budget.';
  el('status').className = triangles <= VEHICLE_TRIANGLE_BUDGETS[state.detail] ? '' : 'error';view('orbit');
}
function view(name: string): void {
  currentView = name;
  const box = body.geometry.boundingBox!.clone();
  if (state.envelope && envelope) box.union(new THREE.Box3().setFromObject(envelope));
  const size = box.getSize(new THREE.Vector3());box.getCenter(orbit.target);
  const directions: Record<string, THREE.Vector3> = { front: new THREE.Vector3(0, .18, 1), rear: new THREE.Vector3(0, .2, -1), side: new THREE.Vector3(1, .18, 0), top: new THREE.Vector3(0, 1, .001), orbit: new THREE.Vector3(.7, .4, -.9) };
  const direction = (directions[name] ?? directions.orbit!).normalize();
  const right = new THREE.Vector3().crossVectors(camera.up, direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right).normalize();
  const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * .85;
  const halfWidth = halfHeight * camera.aspect;
  let distance = camera.near * 2;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const corner = new THREE.Vector3(x, y, z).sub(orbit.target);
    const projection = Math.max(Math.abs(corner.dot(right)) / halfWidth, Math.abs(corner.dot(up)) / halfHeight);
    distance = Math.max(distance, corner.dot(direction) + projection + camera.near);
  }
  camera.position.copy(orbit.target).addScaledVector(direction, distance);
  orbit.minDistance = Math.max(.5, size.length() * .2);orbit.maxDistance = Math.max(100, distance * 2);orbit.update();render();
}
function render(): void { if (state.disposed) return;bodyDraws = 0;renderer.render(scene, camera); }
function resize(): void { camera.aspect = host.clientWidth / host.clientHeight;camera.updateProjectionMatrix();renderer.setSize(host.clientWidth, host.clientHeight, false);view('orbit'); }
const observer = new ResizeObserver(resize);observer.observe(host);
el<HTMLSelectElement>('model').onchange = event => { state.id = (event.target as HTMLSelectElement).value as VehicleId;change(); };
el<HTMLSelectElement>('detail').onchange = event => { state.detail = (event.target as HTMLSelectElement).value as VehicleDetail;change(); };
for (const id of ['anchors', 'envelope', 'wire', 'finish'] as const) el(id).onclick = () => {
  if (id === 'anchors') markers.visible = state.anchors = !state.anchors;
  if (id === 'envelope') { state.envelope = !state.envelope;if (envelope) envelope.visible = state.envelope;view(currentView); }
  if (id === 'wire') material.wireframe = state.wire = !state.wire;
  if (id === 'finish') { state.colors = !state.colors;paint(); }
  el(id).setAttribute('aria-pressed', String(id === 'finish' ? state.colors : state[id]));render();
};
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-view]')) button.onclick = () => view(button.dataset.view!);
el('zoom-in').onclick = () => { camera.position.sub(orbit.target).multiplyScalar(.84).add(orbit.target);orbit.update();render(); };
el('zoom-out').onclick = () => { camera.position.sub(orbit.target).multiplyScalar(1.18).add(orbit.target);orbit.update();render(); };
let frame = 0;function animate(): void { if (state.disposed) return;orbit.update();render();frame = requestAnimationFrame(animate); }
function dispose(): void { if (state.disposed) return;state.disposed = true;cancelAnimationFrame(frame);observer.disconnect();orbit.dispose();model.geometry.dispose();markers.geometry.dispose();(markers.material as THREE.Material).dispose();envelope?.geometry.dispose();(envelope?.material as THREE.Material | undefined)?.dispose();material.dispose();environment.dispose();renderer.dispose(); }
(window as unknown as { __vehicleWorkshop: unknown }).__vehicleWorkshop = { capture: () => ({ state: { ...state }, bodyDraws, triangles: (body.geometry.index?.count ?? body.geometry.getAttribute('position').count) / 3, definition: model.definition, glError: renderer.getContext().getError(), memory: { ...renderer.info.memory } }), dispose, get renderer() { return renderer; }, get body() { return body; } };
window.addEventListener('pagehide', dispose, { once: true });el<HTMLSelectElement>('model').value=state.id;change();resize();el('loading').hidden = true;frame = requestAnimationFrame(animate);

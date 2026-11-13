import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SkyriverThreeMipBloomPass } from '../../src/render/threeMipBloom';
import { createPerformer, POSE_NAMES } from './model';
const get = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const host = get('viewport');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.info.autoReset = false;
host.append(renderer.domElement);
renderer.domElement.tabIndex = 0;
renderer.domElement.setAttribute('aria-label', 'Three-dimensional hologram. Drag to orbit. Scroll to zoom.');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070e19);
scene.fog = new THREE.FogExp2(0x0a172a, .0018);
const camera = new THREE.PerspectiveCamera(44, 1, 1, 1400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = false;
controls.minDistance = 25;
controls.maxDistance = 700;
controls.maxPolarAngle = Math.PI * .89;
scene.add(new THREE.HemisphereLight(0x9bb8db, 0x14212c, 2));
const key = new THREE.DirectionalLight(0xa0c4db, 2);
key.position.set(-90, 180, 100);
scene.add(key);
const parts: THREE.BufferGeometry[] = [];
function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number): void {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.translate(x, y, z);
    const c = new THREE.Color(color), colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < colors.length; i += 3)
        c.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
}
for (const [x, z, w, h, d] of [[-115, -35, 55, 140, 70], [128, -65, 65, 180, 80], [-55, -140, 80, 110, 50], [53, -160, 60, 155, 60], [-190, -175, 70, 200, 70], [200, -220, 70, 225, 80]]) {
    box(x!, h! / 2, z!, w!, h!, d!, 0x18212d);
    box(x!, h! - 12, z! + d! / 2 + 2, w! + 3, 3, 7, 0x2c3d4d);
    box(x! + w! / 2 - 1, h! / 2, z! + d! / 2 + .5, 1, h!, 1, 0x3f606f);
    for (let row = 0; row < h! / 10 - 2; row++)
        for (let col = 0; col < 6; col++) {
            if ((row * 7 + col * 3) % 5 === 0)
                continue;
            box(x! - w! * .4 + col * w! * .15, 8 + row * 9, z! + d! / 2 + .5, 2, 2.7, .6, (row + col) % 4 === 0 ? 0xb48b51 : 0x42535f);
        }
}
box(0, -3, 0, 650, 6, 650, 0x0c1723);
box(0, 4, 0, 46, 8, 40, 0x172e3d);
box(0, 8.5, 0, 42, 1, 36, 0x53848d);
box(55, 25, 34, 38, 4, 18, 0x243b4b);
box(70, 12, 34, 6, 24, 10, 0x1a303f);
const contextGeometry = mergeGeometries(parts, false)!;
parts.forEach(p => p.dispose());
const contextMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, metalness: .3 });
scene.add(new THREE.Mesh(contextGeometry, contextMaterial));
const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x57c6ff, toneMapped: false });
const ring = new THREE.Mesh(new THREE.TorusGeometry(21, .17, 6, 80), ringMaterial);
ring.rotation.x = -Math.PI / 2;
ring.position.y = 9.2;
scene.add(ring);
const ad = document.createElement('canvas');
ad.width = 1024;
ad.height = 1024;
const ctx = ad.getContext('2d')!;
ctx.fillStyle = '#080f19';
ctx.fillRect(0, 0, 1024, 1024);
ctx.strokeStyle = '#405c77';
ctx.lineWidth = 4;
ctx.strokeRect(24, 24, 976, 976);
ctx.fillStyle = '#b7daff';
ctx.font = 'italic 900 112px Arial';
ctx.fillText('AFTER', 65, 190);
ctx.fillText('HOURS', 65, 300);
ctx.fillStyle = '#799ebd';
ctx.font = '600 34px monospace';
ctx.fillText('VIRTUAL DANCE CLUB', 70, 380);
ctx.fillStyle = '#d6e9ff';
ctx.font = '900 78px Arial';
ctx.fillText('FEEL FREE.*', 65, 565);
ctx.fillStyle = '#b59365';
ctx.font = '600 31px monospace';
ctx.fillText('*FREEDOM BILLED MONTHLY.', 65, 635);
ctx.strokeStyle = '#45627f';
ctx.beginPath();
ctx.moveTo(70, 738);
ctx.lineTo(950, 738);
ctx.stroke();
ctx.fillStyle = '#8dbfff';
ctx.font = '700 35px monospace';
ctx.fillText('ENTER AFTERHOURS  >', 70, 820);
ctx.fillStyle = '#6b829b';
ctx.font = '25px monospace';
ctx.fillText('NIGHTS / MUSIC / OTHER PEOPLE', 70, 904);
const adTexture = new THREE.CanvasTexture(ad);
adTexture.colorSpace = THREE.SRGBColorSpace;
const adMaterial = new THREE.MeshBasicMaterial({ map: adTexture, side: THREE.DoubleSide });
const adMesh = new THREE.Mesh(new THREE.PlaneGeometry(50, 50), adMaterial);
adMesh.position.set(-61, 57, 5);
scene.add(adMesh);
const performer = createPerformer();
const copies = [performer.mesh, ...Array.from({ length: 3 }, () => performer.mesh.clone())];
const locations = [[0, 12, 0], [-68, 12, -48], [68, 12, -48], [0, 12, -100]];
copies.forEach((mesh, i) => { mesh.position.fromArray(locations[i]!); mesh.visible = i === 0; scene.add(mesh); });
const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
const bloom = new SkyriverThreeMipBloomPass(new THREE.Vector2(1, 1), .4, .25, 1.1);
bloom.setAnamorphic(false);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const state = { timeS: 0, pose: 0, paused: matchMedia('(prefers-reduced-motion: reduce)').matches, count: 1, glow: true, visible: true, wireframe: false, solid: false, view: 'hero' };
let frameHandle = 0, suspended = false, lastNow = 0, lastUi = 0, cpuMs = 0;
const buffer = new THREE.Vector2();
const views: Record<string, readonly [
    number,
    number,
    number,
    number,
    number,
    number
]> = { hero: [74, 74, 160, -14, 57, -2], side: [180, 73, 0, 0, 53, 0], rear: [0, 84, -180, 0, 53, 0], close: [42, 74, 110, 0, 63, 0] };
function setView(view: string): void { const v = views[view]; if (!v)
    throw Error('Unknown camera view.'); camera.position.set(v[0], v[1], v[2]); controls.target.set(v[3], v[4], v[5]); controls.update(); state.view = view; get<HTMLSelectElement>('view').value = view; }
function setPose(index: number): void { if (!Number.isInteger(index) || index < 0 || index > 3)
    throw Error('Use pose 0 to 3.'); state.pose = index; copies.forEach(mesh => { mesh.geometry = performer.geometries[index]!; }); get<HTMLSelectElement>('pose').value = String(index); }
function setCount(count: number): void { if (count !== 1 && count !== 4)
    throw Error('Use one or four performers.'); state.count = count; copies.forEach((mesh, i) => { mesh.visible = state.visible && i < count; }); get<HTMLSelectElement>('count').value = String(count); }
function setGlow(value: boolean): void { state.glow = value; bloom.enabled = value; get<HTMLInputElement>('glow').checked = value; }
function setVisible(value: boolean): void { state.visible = value; setCount(state.count); get<HTMLInputElement>('display').checked = value; }
function setWireframe(value: boolean): void { state.wireframe = value; performer.material.wireframe = value; get<HTMLInputElement>('wireframe').checked = value; }
function setSolid(value: boolean): void { state.solid = value; performer.material.uniforms.solid!.value = value; get<HTMLInputElement>('solid').checked = value; }
function setPaused(value: boolean): void { state.paused = value; get('pause').textContent = value ? 'Play' : 'Pause'; }
function setTime(seconds: number): void { if (!Number.isFinite(seconds) || seconds < 0)
    throw Error('Use a non-negative time.'); state.timeS = seconds; const pose = Math.floor(seconds / 1.4) % 4;
    if (pose !== state.pose) setPose(pose); performer.material.uniforms.time!.value = seconds; }
function renderFrame(): void { const start = performance.now(); renderer.info.reset(); controls.update(); composer.render(); cpuMs = performance.now() - start; }
function resize(): void { const w = host.clientWidth, h = host.clientHeight; camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h); composer.setSize(w, h); }
function read() { renderer.getDrawingBufferSize(buffer); const gl = renderer.getContext(), debug = gl.getExtension('WEBGL_debug_renderer_info'); return { ...state, cpuMs, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, width: buffer.x, height: buffer.y, renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), cameraPosition: camera.position.toArray(), cameraQuaternion: camera.quaternion.toArray(), target: controls.target.toArray(), modelBounds: new THREE.Box3().setFromObject(copies[0]!).getSize(new THREE.Vector3()).toArray(), modelTriangles: performer.mesh.geometry.getAttribute('position').count / 3, residentPoseBytes: performer.geometries.reduce((sum, g) => sum + Object.values(g.attributes).reduce((n, a) => n + a.array.byteLength, 0), 0) }; }
function animate(now: number): void { if (suspended)
    return; const dt = lastNow === 0 ? 0 : Math.min(.05, (now - lastNow) / 1000); lastNow = now; if (!state.paused)
    setTime(state.timeS + dt); renderFrame(); if (now - lastUi > 300) {
    const r = read();
    get('stats').textContent = `${r.drawCalls} draws · ${r.triangles.toLocaleString()} triangles\n${r.modelTriangles.toLocaleString()} triangles / performer\n${r.width} × ${r.height} buffer`;
    get('time').textContent = `${state.timeS.toFixed(2)} s · ${POSE_NAMES[state.pose]}`;
    lastUi = now;
} frameHandle = requestAnimationFrame(animate); }
function suspend(): void { suspended = true; cancelAnimationFrame(frameHandle); }
function resume(): void { if (!suspended)
    return; suspended = false; lastNow = 0; frameHandle = requestAnimationFrame(animate); }
get('pause').onclick = () => setPaused(!state.paused);
get('prev').onclick = () => { setPaused(true); setTime(Math.max(0, state.timeS - 1 / 30)); };
get('next').onclick = () => { setPaused(true); setTime(state.timeS + 1 / 30); };
get<HTMLSelectElement>('pose').onchange = event => { setPaused(true); setTime(Number((event.target as HTMLSelectElement).value) * 1.4 + .1); };
get<HTMLSelectElement>('view').onchange = event => setView((event.target as HTMLSelectElement).value);
get<HTMLSelectElement>('count').onchange = event => setCount(Number((event.target as HTMLSelectElement).value));
for (const [id, fn] of Object.entries({ glow: setGlow, display: setVisible, wireframe: setWireframe, solid: setSolid }))
    get<HTMLInputElement>(id).onchange = event => fn((event.target as HTMLInputElement).checked);
addEventListener('keydown', event => { if ((event.target as HTMLElement).matches('input,select,button'))
    return; if (event.code === 'Space') {
    event.preventDefault();
    setPaused(!state.paused);
} });
new ResizeObserver(resize).observe(host);
setView('hero');
resize();
setPaused(state.paused);
Object.assign(window, { __hologramProof: { renderer, scene, camera, controls, read, setTime, setView, setPose, setCount, setGlow, setVisible, setWireframe, setSolid, setPaused, suspend, resume, renderFrame } });
get('loading').hidden = true;
frameHandle = requestAnimationFrame(animate);
addEventListener('pageshow', event => { if (event.persisted) resume(); });
addEventListener('pagehide', event => { suspend(); if (event.persisted) return; controls.dispose(); composer.dispose(); bloom.dispose(); performer.dispose(); contextGeometry.dispose(); contextMaterial.dispose(); ring.geometry.dispose(); ringMaterial.dispose(); adMesh.geometry.dispose(); adMaterial.dispose(); adTexture.dispose(); renderer.dispose(); });

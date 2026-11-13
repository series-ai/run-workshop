import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const POSE_NAMES = ['Signal', 'Reach', 'Turn', 'Release'] as const;
type Point = readonly [number, number, number];
type Color = Point;
interface Pose {
    hip: number;
    lean: number;
    twist: number;
    head: number;
    arms: readonly [Point, Point, Point, Point];
    legs: readonly [Point, Point, Point, Point];
    skirt: number;
    yaw: number;
}
const poses: readonly Pose[] = [
    { hip: -.12, lean: .16, twist: -.16, head: -.18, arms: [[-.98, 3.18, .05], [-1.57, 3.30, .13], [.76, 3.93, .04], [.43, 4.50, .09]], legs: [[-.27, 1.14, .04], [-.32, .14, .10], [.36, 1.12, .22], [.64, .14, .30]], skirt: .12, yaw: -.10 },
    { hip: .15, lean: -.20, twist: .23, head: .30, arms: [[-.72, 3.92, -.02], [-.57, 4.47, .20], [.94, 3.32, .20], [1.49, 3.64, .30]], legs: [[-.44, 1.16, .20], [-.62, .14, .38], [.29, 1.14, -.05], [.27, .14, -.03]], skirt: -.14, yaw: .12 },
    { hip: -.15, lean: .13, twist: .58, head: .24, arms: [[-.64, 2.95, .30], [-.17, 3.36, .60], [.97, 3.48, -.05], [1.18, 4.04, .05]], legs: [[-.29, 1.10, -.03], [-.35, .14, -.12], [.46, 1.32, .37], [.24, .35, .64]], skirt: .27, yaw: .35 },
    { hip: .13, lean: -.17, twist: -.26, head: -.25, arms: [[-1.00, 3.03, .06], [-1.49, 2.75, .26], [.80, 2.94, .12], [1.21, 2.49, .33]], legs: [[-.36, 1.12, .12], [-.58, .14, .16], [.30, 1.14, -.08], [.33, .14, -.13]], skirt: -.22, yaw: -.12 },
];
const skin: Color = [.035, .36, .78];
const cloth: Color = [.018, .19, .53];
const fold: Color = [.035, .29, .67];
const edge: Color = [.08, .47, .92];
const hair: Color = [.012, .115, .35];
const dark: Color = [.007, .055, .18];
const vec = (p: Point) => new THREE.Vector3(...p);
const mix = THREE.MathUtils.lerp;

function figure(pose: Pose): THREE.BufferGeometry {
    const pieces: THREE.BufferGeometry[] = [];
    function add(source: THREE.BufferGeometry, color: Color): void {
        const geometry = source.index ? source.toNonIndexed() : source;
        if (geometry !== source) source.dispose();
        geometry.deleteAttribute('uv');
        const colors = new Float32Array(geometry.getAttribute('position').count * 3);
        for (let i = 0; i < colors.length; i += 3) colors.set(color, i);
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        pieces.push(geometry);
    }
    function surface(around: number, along: number, point: (u: number, v: number) => THREE.Vector3, color: Color): void {
        const positions: number[] = [], indices: number[] = [];
        for (let j = 0; j <= along; j++) {
            for (let i = 0; i <= around; i++) positions.push(...point(i / around, j / along).toArray());
        }
        for (let j = 0; j < along; j++) {
            for (let i = 0; i < around; i++) {
                const a = j * (around + 1) + i, b = a + 1, c = a + around + 1, d = c + 1;
                indices.push(a, c, b, b, c, d);
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        add(geometry, color);
    }
    function body(point: THREE.Vector3): THREE.Vector3 {
        const t = THREE.MathUtils.clamp((point.y - 2.16) / 1.25, 0, 1);
        point.applyAxisAngle(new THREE.Vector3(0, 1, 0), pose.twist * t);
        point.x += pose.hip + pose.lean * t;
        point.z += .035 * Math.sin(t * Math.PI);
        point.y += pose.lean * point.x * .20;
        return point;
    }
    function tube(points: THREE.Vector3[], widths: readonly number[], color: Color, radial = 12, length = 20, depth = 1): void {
        const curve = new THREE.CatmullRomCurve3(points);
        const frames = curve.computeFrenetFrames(length, false);
        surface(radial, length, (u, v) => {
            const center = curve.getPoint(v), frame = Math.round(v * length);
            const x = frames.normals[frame]!;
            const z = frames.binormals[frame]!.clone().negate();
            const s = v * (widths.length - 1), i = Math.min(Math.floor(s), widths.length - 2);
            const radius = mix(widths[i]!, widths[i + 1]!, s - i);
            const angle = u * Math.PI * 2;
            return center.addScaledVector(x, Math.cos(angle) * radius).addScaledVector(z, Math.sin(angle) * radius * depth);
        }, color);
    }
    type Ring = readonly [number, number, number, number];
    function loft(rings: readonly Ring[], color: Color, transform: (p: THREE.Vector3) => THREE.Vector3 = body, around = 32, rows = 24): void {
        const curve = new THREE.CatmullRomCurve3(rings.map(r => new THREE.Vector3(r[1], r[0], r[2])));
        surface(around, rows, (u, v) => {
            const r = curve.getPoint(v), angle = u * Math.PI * 2;
            const k = v * (rings.length - 1), i = Math.min(Math.floor(k), rings.length - 2);
            const centerZ = mix(rings[i]![3], rings[i + 1]![3], k - i);
            return transform(new THREE.Vector3(Math.cos(angle) * r.x, r.y, Math.sin(angle) * r.z + centerZ));
        }, color);
    }
    function line(points: THREE.Vector3[], radius: number, color: Color, segments = 18): void {
        tube(points, [radius * .4, radius, radius * .4], color, 6, segments);
    }

    // The dress follows the same waist, rib cage, and shoulder transforms.
    loft([[2.12, .31, .19, -.025], [2.30, .35, .21, -.025], [2.57, .235, .155, 0], [2.77, .27, .18, .005], [3.04, .375, .235, .015], [3.24, .44, .205, 0], [3.36, .49, .16, -.01], [3.40, .34, .135, -.01], [3.43, .13, .10, 0]], cloth);
    loft([[3.35, .125, .10, 0], [3.49, .11, .10, 0], [3.60, .115, .105, .015]], skin, body, 24, 8);

    // The lower cloth has a diagonal hem and broad folds.
    surface(48, 24, (u, v) => {
        const angle = u * Math.PI * 2;
        const hem = 1.05 + .33 * Math.cos(angle - .45) + .10 * Math.sin(angle * 2);
        const y = mix(hem, 2.58, v), flare = 1 - v;
        const crease = Math.cos(angle * 7 + flare * 2.4) * .035 * flare;
        const width = mix(.50, .24, v) + crease;
        const depth = mix(.31, .16, v) + crease;
        return body(new THREE.Vector3(Math.cos(angle) * width + pose.skirt * flare * flare, y, Math.sin(angle) * depth - .025));
    }, cloth);
    // An overlapping wrap panel makes the diagonal cut visible from the front.
    surface(22, 18, (u, v) => {
        const angle = mix(-.12, Math.PI * .98, u);
        const hem = 1.27 + .65 * u + .045 * Math.sin(u * Math.PI * 6);
        const y = mix(hem, 2.57, v), flare = 1 - v;
        const radius = mix(.52, .248, v) + .027 * Math.sin(u * Math.PI * 8 + v * 2) * flare;
        return body(new THREE.Vector3(Math.cos(angle) * radius + pose.skirt * flare * flare, y, Math.sin(angle) * (radius * .66) + .012));
    }, fold);
    for (let i = 0; i < 4; i++) {
        const y = 2.51 + i * .035;
        line([body(new THREE.Vector3(-.255, y + .025, .035)), body(new THREE.Vector3(-.13, y, .16)), body(new THREE.Vector3(.13, y - .022, .155)), body(new THREE.Vector3(.255, y - .04, .01))], .012, i === 1 ? edge : fold, 24);
    }
    // Broad lapels cross the chest. They have depth and shaped edges.
    for (const sign of [-1, 1]) {
        surface(8, 16, (u, v) => {
            const x = mix(sign * (.40 - .16 * u), -.05 + .14 * u, v);
            const y = mix(3.35 - .075 * u, 2.62 + .08 * u, v);
            const z = mix(.12, .16, v) + Math.sin(v * Math.PI) * (.095 + .025 * Math.sin(u * Math.PI));
            return body(new THREE.Vector3(x, y, z));
        }, sign === -1 ? fold : edge);
    }

    // Legs use a single curved surface through the knee.
    for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? -1 : 1;
        const hip = body(new THREE.Vector3(sign * .20, 2.19, -.015));
        const knee = vec(pose.legs[side * 2]!), ankle = vec(pose.legs[side * 2 + 1]!);
        const thigh = hip.clone().lerp(knee, .43).add(new THREE.Vector3(sign * .018, 0, .018));
        const calf = knee.clone().lerp(ankle, .36).add(new THREE.Vector3(0, 0, -.035));
        tube([hip, thigh, knee, calf, ankle], [.17, .175, .15, .105, .105, .12, .095, .062], skin, 16, 32, .86);
        const bootTop = knee.clone().lerp(ankle, .50);
        tube([bootTop, knee.clone().lerp(ankle, .75), ankle], [.125, .105, .075], cloth, 16, 12, 1.02);
        const foot = ankle.clone().add(new THREE.Vector3(0, -.035, .13));
        tube([ankle.clone().add(new THREE.Vector3(0, -.015, -.045)), foot, foot.clone().add(new THREE.Vector3(0, -.015, .15))], [.078, .095, .008], cloth, 16, 12, .70);
        tube([ankle.clone().add(new THREE.Vector3(0, -.02, -.03)), ankle.clone().add(new THREE.Vector3(0, -.13, -.055))], [.045, .034], dark, 8, 3);
    }

    // Arms are continuous tapered forms. The sleeves cover the upper arm.
    for (let side = 0; side < 2; side++) {
        const sign = side === 0 ? -1 : 1;
        const shoulder = body(new THREE.Vector3(sign * .435, 3.29, 0));
        const elbow = vec(pose.arms[side * 2]!), wrist = vec(pose.arms[side * 2 + 1]!);
        const upper = shoulder.clone().lerp(elbow, .40);
        const forearm = elbow.clone().lerp(wrist, .42);
        tube([shoulder, upper, elbow, forearm, wrist], [.14, .145, .122, .094, .09, .095, .073, .049], skin, 16, 30, .84);
        const sleeveEnd = elbow.clone().lerp(wrist, .12);
        tube([shoulder.clone().lerp(upper, -.10), upper, elbow, sleeveEnd], [.18, .19, .145, .115, .098], cloth, 16, 18, 1.04);
        // A crisp shoulder ridge replaces the former round shoulder cap.
        line([body(new THREE.Vector3(sign * .20, 3.42, .01)), shoulder.clone().add(new THREE.Vector3(sign * .10, .10, .02)), upper.clone().add(new THREE.Vector3(0, .025, .12))], .023, fold, 10);
        const direction = wrist.clone().sub(forearm).normalize();
        const spread = new THREE.Vector3(0, 0, 1).cross(direction).normalize();
        const palmEnd = wrist.clone().addScaledVector(direction, .16).add(new THREE.Vector3(0, -.025, .025));
        tube([wrist, wrist.clone().lerp(palmEnd, .55), palmEnd], [.048, .068, .050], skin, 12, 8, .55);
        for (let finger = 0; finger < 4; finger++) {
            const offset = (finger - 1.5) * .027;
            const start = palmEnd.clone().addScaledVector(spread, offset);
            const length = [.13, .17, .16, .12][finger]!;
            const end = start.clone().addScaledVector(direction, length).addScaledVector(spread, offset * .9).add(new THREE.Vector3(0, -.05, .025));
            tube([start, start.clone().lerp(end, .50).add(new THREE.Vector3(0, .015, .015)), end], [.018, .016, .005], skin, 6, 7);
        }
        const thumb = wrist.clone().lerp(palmEnd, .45).addScaledVector(spread, -.05);
        tube([thumb, thumb.clone().addScaledVector(direction, .055).addScaledVector(spread, -.055), thumb.clone().addScaledVector(direction, .11).addScaledVector(spread, -.06)], [.025, .020, .006], skin, 6, 7);
    }

    const headOrigin = body(new THREE.Vector3(0, 3.58, .015));
    function head(point: THREE.Vector3): THREE.Vector3 {
        point.applyAxisAngle(new THREE.Vector3(0, 0, 1), -pose.lean * .55);
        point.applyAxisAngle(new THREE.Vector3(1, 0, 0), -.07);
        point.applyAxisAngle(new THREE.Vector3(0, 1, 0), pose.twist + pose.head);
        return point.add(headOrigin);
    }
    // The face is one shaped surface with a narrow jaw, cheeks, and nose bridge.
    const headRings: readonly Ring[] = [[-.035, .055, .06, .025], [.015, .095, .085, .035], [.07, .135, .105, .015], [.15, .163, .135, 0], [.23, .164, .13, -.006], [.31, .15, .13, -.015], [.38, .105, .10, -.02], [.415, .015, .025, -.02]];
    const faceCurve = new THREE.CatmullRomCurve3(headRings.map(r => new THREE.Vector3(r[1], r[0], r[2])));
    surface(40, 28, (u, v) => {
        const r = faceCurve.getPoint(v), a = u * Math.PI * 2;
        const x = Math.cos(a) * r.x, y = r.y;
        let z = Math.sin(a) * r.z;
        if (Math.sin(a) > 0) {
            const front = Math.pow(Math.sin(a), 12);
            z += front * (.052 * Math.exp(-Math.pow((y - .16) / .065, 2)) + .024 * Math.exp(-Math.pow((y - .065) / .026, 2)));
            z += .016 * Math.exp(-Math.pow((Math.abs(x) - .095) / .04, 2) - Math.pow((y - .16) / .04, 2));
            z -= .012 * Math.exp(-Math.pow((Math.abs(x) - .065) / .045, 2) - Math.pow((y - .225) / .025, 2));
        }
        return head(new THREE.Vector3(x, y, z));
    }, skin);
    for (const sign of [-1, 1]) {
        line([head(new THREE.Vector3(sign * .027, .224, .129)), head(new THREE.Vector3(sign * .071, .226, .126)), head(new THREE.Vector3(sign * .112, .238, .104))], .006, dark, 8);
        line([head(new THREE.Vector3(sign * .030, .254, .131)), head(new THREE.Vector3(sign * .077, .264, .125)), head(new THREE.Vector3(sign * .117, .257, .103))], .009, hair, 8);
        tube([head(new THREE.Vector3(sign * .158, .175, -.005)), head(new THREE.Vector3(sign * .174, .080, -.002)), head(new THREE.Vector3(sign * .174, .015, -.002))], [.017, .018, .006], edge, 8, 5);
    }
    line([head(new THREE.Vector3(-.047, .075, .113)), head(new THREE.Vector3(0, .070, .141)), head(new THREE.Vector3(.047, .075, .113))], .006, dark, 10);
    // A swept bob uses continuous waves. The open front retains the face profile.
    surface(28, 14, (u, v) => {
        const a = mix(Math.PI * .82, Math.PI * 2.18, u);
        const y = mix(.035, .40, v), r = .16 + .055 * Math.sin(v * Math.PI);
        return head(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r * .86 - .035));
    }, hair);
    for (let lock = 0; lock < 18; lock++) {
        const a = mix(Math.PI * .67, Math.PI * 2.27, lock / 17);
        const points: THREE.Vector3[] = [];
        for (let j = 0; j <= 6; j++) {
            const t = j / 6, wave = Math.sin(t * Math.PI * 3.5 + lock * .7);
            const r = .075 + Math.sin(t * Math.PI * .72) * .15;
            points.push(head(new THREE.Vector3(Math.cos(a + wave * .11) * r - .025 * (1 - t), .405 - t * (.39 + .035 * Math.sin(lock)), Math.sin(a + wave * .11) * r * .83 - .035)));
        }
        tube(points, [.035, .048, .046, .034, .005], lock % 4 === 0 ? fold : hair, 8, 18, .70);
    }
    // The front wave sweeps across the crown, above the eyes.
    for (let lock = 0; lock < 4; lock++) {
        tube([head(new THREE.Vector3(-.17, .27 + lock * .025, .025)), head(new THREE.Vector3(-.12, .38 + lock * .015, .105)), head(new THREE.Vector3(.02, .395 + lock * .006, .12)), head(new THREE.Vector3(.15, .30 + lock * .018, .065))], [.017, .035, .030, .006], lock === 2 ? fold : hair, 8, 18, .65);
    }

    const result = mergeGeometries(pieces, false);
    pieces.forEach(geometry => geometry.dispose());
    if (!result) throw Error('The performer geometry could not merge.');
    result.rotateY(pose.yaw);
    result.scale(19, 19, 19);
    result.computeBoundingSphere();
    return result;
}

export function createPerformer() {
    const geometries = poses.map(figure);
    const material = new THREE.ShaderMaterial({
        name: 'afterhours.hologram', vertexColors: true, side: THREE.DoubleSide,
        uniforms: { time: { value: 0 }, solid: { value: false } },
        vertexShader: `varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld; varying vec3 vColor;
        void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vView = -mv.xyz; vNormal = normalize(normalMatrix * normal);
            vWorld = (modelMatrix * vec4(position, 1.0)).xyz; vColor = color;
            gl_Position = projectionMatrix * mv;
        }`,
        fragmentShader: `uniform float time; uniform bool solid;
        varying vec3 vNormal; varying vec3 vView; varying vec3 vWorld; varying vec3 vColor;
        void main() {
            vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
            float facing = max(0.0, dot(n, normalize(vView)));
            float rim = pow(1.0 - facing, 2.8);
            float key = max(0.0, dot(n, normalize(vec3(-0.55, 0.75, 0.9))));
            float fill = max(0.0, dot(n, normalize(vec3(0.8, 0.1, -0.4))));
            vec3 form = vColor * (0.48 + key * 1.10 + fill * 0.22);
            if (solid) { gl_FragColor = vec4(form, 1.0); return; }
            float frequency = 13.0;
            float filterWidth = max(fwidth(vWorld.y * frequency), 0.001);
            float scan = 1.0 - 0.065 * sin(vWorld.y * frequency - time * 0.7) / (1.0 + filterWidth * filterWidth);
            float carrier = 0.985 + 0.015 * sin(time * 1.3);
            vec3 projection = form * scan * carrier + vec3(0.025, 0.22, 0.55) * rim;
            gl_FragColor = vec4(projection, 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(geometries[0], material);
    mesh.name = 'AFTERHOURS performer';
    return { mesh, material, geometries, setPose(index: number) { mesh.geometry = geometries[index]!; }, dispose() { geometries.forEach(geometry => geometry.dispose()); material.dispose(); } };
}

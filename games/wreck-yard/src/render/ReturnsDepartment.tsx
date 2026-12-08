import { memo, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RETURNS_FRAME, RETURNS_PAIR } from '../sim/returns';
import { ART_STYLE } from './style/artStyle';
import { Toon } from './style/toonMaterial';

const noRaycast = () => null;

const END_CONFIG = [
  { id: 'A', label: 'DELIVERY', end: RETURNS_PAIR.portalA },
  { id: 'B', label: 'RETURNS', end: RETURNS_PAIR.portalB },
] as const;

function buildSignAtlas(): THREE.CanvasTexture {
  const cellW = 650;
  const cellH = 104;
  const canvas = document.createElement('canvas');
  canvas.width = cellW;
  canvas.height = cellH * END_CONFIG.length;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('WRECK_YARD_RETURNS_SIGN_CANVAS_FAILED');
  END_CONFIG.forEach(({ label }, index) => {
    const y0 = index * cellH;
    context.fillStyle = '#18212b';
    context.fillRect(0, y0, cellW, cellH);
    context.strokeStyle = ART_STYLE.palette.signalOrange;
    context.lineWidth = 8;
    context.strokeRect(8, y0 + 8, cellW - 16, cellH - 16);
    context.fillStyle = '#ece3cb';
    context.font = '900 58px monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(label, cellW / 2, y0 + cellH / 2 + 2, cellW - 44);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

function endWorldMatrix(end: (typeof END_CONFIG)[number]['end']): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(end.position.x, end.position.y, end.position.z),
    new THREE.Quaternion(end.rotation.x, end.rotation.y, end.rotation.z, end.rotation.w),
    new THREE.Vector3(1, 1, 1),
  );
}

export const ReturnsDepartment = memo(function ReturnsDepartment() {
  const assets = useMemo(() => {
    // Merge both doors' frame boxes into vertex-colored Toon batches (6 draw calls -> 2 buckets by emissive/material or 1 batch).
    // Header uses metal; jambs use signalOrange with warm emissive, so keep 2 merged meshes (jambs + headers) to preserve exact look.
    const jambParts: THREE.BufferGeometry[] = [];
    const headerParts: THREE.BufferGeometry[] = [];
    const lightParts: THREE.BufferGeometry[] = [];
    const signParts: THREE.BufferGeometry[] = [];

    for (let doorIndex = 0; doorIndex < END_CONFIG.length; doorIndex += 1) {
      const worldMat = endWorldMatrix(END_CONFIG[doorIndex]!.end);
      for (const part of RETURNS_FRAME.parts) {
        const geom = part.id === 'header'
          ? new THREE.BoxGeometry(part.size[0] + 0.04, part.size[1], part.size[2] + 0.02)
          : new THREE.BoxGeometry(...part.size);
        geom.translate(part.center[0], part.center[1], part.center[2]);
        geom.applyMatrix4(worldMat);
        if (part.id === 'header') headerParts.push(geom);
        else jambParts.push(geom);
      }

      const light = new THREE.BoxGeometry(0.28, 0.08, 0.04);
      light.translate(0, 2.18, 0.25);
      light.applyMatrix4(worldMat);
      lightParts.push(light);

      const sign = new THREE.PlaneGeometry(3.25, 0.52);
      // Map UV v to the top or bottom half of the 2-row atlas (v=1 is top of canvas in WebGL).
      const uv = sign.getAttribute('uv');
      const vMin = doorIndex === 0 ? 0.5 : 0;
      const vMax = doorIndex === 0 ? 1 : 0.5;
      for (let i = 0; i < uv.count; i += 1) {
        uv.setY(i, vMin + uv.getY(i) * (vMax - vMin));
      }
      sign.translate(0, 2.76, 0.24);
      sign.applyMatrix4(worldMat);
      signParts.push(sign);
    }

    const jambs = mergeGeometries(jambParts, false)!;
    const headers = mergeGeometries(headerParts, false)!;
    const lights = mergeGeometries(lightParts, false)!;
    const signs = mergeGeometries(signParts, false)!;
    [...jambParts, ...headerParts, ...lightParts, ...signParts].forEach((g) => g.dispose());
    jambs.computeBoundingSphere();
    headers.computeBoundingSphere();
    lights.computeBoundingSphere();
    signs.computeBoundingSphere();

    const signAtlas = buildSignAtlas();
    const signMaterial = new THREE.MeshBasicMaterial({ map: signAtlas, toneMapped: false });
    const lightMaterial = new THREE.MeshBasicMaterial({ color: ART_STYLE.palette.signalOrange, toneMapped: false });

    return { jambs, headers, lights, signs, signAtlas, signMaterial, lightMaterial };
  }, []);

  useEffect(() => () => {
    assets.jambs.dispose();
    assets.headers.dispose();
    assets.lights.dispose();
    assets.signs.dispose();
    assets.signAtlas.dispose();
    assets.signMaterial.dispose();
    assets.lightMaterial.dispose();
  }, [assets]);

  return (
    <group name="returns-department">
      <mesh name="returns-frame-jambs" geometry={assets.jambs} castShadow receiveShadow raycast={noRaycast}>
        <Toon color={ART_STYLE.palette.signalOrange} emissive="#351807" />
      </mesh>
      <mesh name="returns-frame-headers" geometry={assets.headers} castShadow receiveShadow raycast={noRaycast}>
        <Toon color={ART_STYLE.palette.metal} />
      </mesh>
      <mesh name="returns-signs" geometry={assets.signs} material={assets.signMaterial} raycast={noRaycast} />
      <mesh name="returns-warning-lights" geometry={assets.lights} material={assets.lightMaterial} raycast={noRaycast} />
    </group>
  );
});

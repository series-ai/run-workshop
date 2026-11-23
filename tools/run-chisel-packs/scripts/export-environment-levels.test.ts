import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Document, NodeIO } from '@gltf-transform/core'
import { expect, it } from 'vitest'
import { exportEnvironmentLevels, verifyBuiltEnvironmentLevels } from './export-environment-levels'

it('keeps nested transforms, colors, shared meshes and routes after reload', async ({ onTestFinished }) => {
  const root = await mkdtemp(join(tmpdir(), 'chisel-export-test-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const out = join(root, 'export')
  const recipes = join(root, 'contracts/data/environment-levels')
  const meta = join(root, 'out/meta')
  const world = join(root, 'out/jam-stage/run-chisel-medieval/3D/medieval')
  await Promise.all([recipes, meta, world].map(path => mkdir(path, { recursive: true })))
  const doc = new Document()
  const buffer = doc.createBuffer()
  const position = doc.createAccessor().setType('VEC3').setBuffer(buffer)
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
  const color = doc.createAccessor().setType('VEC3').setBuffer(buffer)
    .setArray(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]))
  const mesh = doc.createMesh('triangle').addPrimitive(doc.createPrimitive()
    .setAttribute('POSITION', position).setAttribute('COLOR_0', color))
  doc.createScene().addChild(doc.createNode('prop_test').setTranslation([0, 2, 0])
    .addChild(doc.createNode('child').setMesh(mesh)))
  const io = new NodeIO()
  await io.write(join(world, 'test.glb'), doc)
  const entry = { id: 'prop_test', nodeName: 'prop_test', pack: 'medieval', leaf: 'world',
    relativePath: 'test.glb', label: 'Test', triangles: 1,
    bounds: { min: [0, 2, 0], max: [1, 3, 0], size: [1, 1, 0] } }
  const catalog = { version: 1, pack: 'medieval', label: 'Test', license: 'CC0-1.0',
    props: [entry], parts: [], heldItems: [], presets: [], clips: [] }
  await writeFile(join(meta, 'manifest.json'), JSON.stringify({ version: 1, packs: [catalog] }))
  const route = [[0, 0, 0], [1, 0, 0]]
  const layout = { id: 'first', title: 'First', width: 4, depth: 4, route,
    alternateRoutes: { west: route }, view: [1, 1, 1],
    props: [{ id: entry.id, position: [0, 0, 0] },
      { id: entry.id, position: [1, 2, 3], rotationY: Math.PI, hideWithRoof: true }] }
  const source = join(recipes, 'medieval.json')
  const second = { ...layout, id: 'second' }
  await writeFile(source, JSON.stringify([layout, { ...second, props: [{ id: 'prop_missing', position: [0, 0, 0] }] }]))
  await expect(exportEnvironmentLevels(root, out)).rejects.toThrow(/prop_missing/)
  expect(await readdir(out).catch(() => [])).toEqual([])
  await writeFile(source, JSON.stringify([layout, second]))
  await exportEnvironmentLevels(root, out)
  const file = join(out, 'medieval/first.glb')
  const bytes = await readFile(file)
  const scene = (await io.readBinary(bytes)).getRoot().getDefaultScene()!
  expect(scene.getExtras()).toMatchObject({ id: 'first', route, alternateRoutes: { west: route } })
  const [first, next] = scene.listChildren()
  expect(next!.getExtras()).toMatchObject({ id: entry.id, hideWithRoof: true })
  expect(next!.getTranslation()).toEqual([1, 2, 3])
  expect(next!.getRotation()[1]).toBeCloseTo(1)
  const nested = next!.listChildren()[0]!
  expect(nested.getTranslation()).toEqual([0, 2, 0])
  const result = nested.listChildren()[0]!.getMesh()!
  expect(result).toBe(first!.listChildren()[0]!.listChildren()[0]!.getMesh())
  expect(result.listPrimitives()[0]!.getAttribute('COLOR_0')!.getArray()).toEqual(color.getArray())
  await exportEnvironmentLevels(root, out)
  expect(await readFile(file)).toEqual(bytes)
  await exportEnvironmentLevels(root)
  const staged = join(world, 'level-kit/first.glb')
  expect(await readFile(staged)).toEqual(bytes)
  expect(await verifyBuiltEnvironmentLevels(root)).toContain(staged)
  await writeFile(staged, 'stale')
  await expect(verifyBuiltEnvironmentLevels(root)).rejects.toThrow(/Stale environment GLB/)
})

// Run from run-chisel-packs with node --import tsx scripts/export-environment-levels.ts --out <directory>.
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Accessor, Document, Material, Mesh, Node, NodeIO, Primitive, Property, Skin, TextureInfo } from '@gltf-transform/core'
import { buildManifestSchema, type WorldPropEntry } from '../contracts/catalog'
import { constructionKitSchema } from '../contracts/constructionKit'
import { leafFor } from '../contracts/packs'
import { TOOL_ROOT } from '../src/paths'

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    throw new Error(`${path}: ${error}`)
  }
}

async function readProp(io: NodeIO, root: string, entry: WorldPropEntry) {
  const leaf = resolve(root, 'out/jam-stage', leafFor(entry.pack, 'world').id)
  const path = resolve(leaf, entry.relativePath)
  if (!path.startsWith(leaf + sep)) throw new Error(`Path outside world leaf: ${path}`)
  try {
    const data = await io.binaryToJSON(await readFile(path))
    const json = data.json
    if (json.extensionsUsed?.length || json.textures?.length || json.cameras?.length ||
        json.scenes?.length !== 1 || json.meshes?.some(mesh => mesh.primitives.some(p => p.targets?.length))) {
      throw new Error('Expected one scene with untextured static or rest-pose meshes and no extensions')
    }
    const doc = await io.readJSON(data)
    const scene = doc.getRoot().listScenes()[0]!
    let named = false
    let meshCount = 0
    scene.traverse(node => {
      if (node.getName() === entry.nodeName) named = true
      for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
        if (!primitive.getAttribute('COLOR_0')) throw new Error('Missing baked COLOR_0')
        meshCount++
      }
    })
    if (!named || !meshCount) throw new Error(`Missing catalog node "${entry.nodeName}" or mesh`)
    return scene.listChildren()
  } catch (error) {
    throw new Error(`${entry.id} (${path}): ${error}`)
  }
}

// Each placement owns its node tree and joints. All placements of a prop share its mesh data.
function instanceFactory(doc: Document) {
  const buffer = doc.createBuffer()
  const shared = new Map<Property, Property>()
  return (roots: Node[], placement: Node) => {
    const local = new Map<Property, Property>()
    function copy(source: Property): Property {
      // Material.copy copies these immutable children into its own TextureInfo objects.
      if (source instanceof TextureInfo) return source
      if (source.propertyType === 'Buffer') return buffer
      const cache = source instanceof Node || source instanceof Skin ? local : shared
      const found = cache.get(source)
      if (found) return found
      let target: Property
      if (source instanceof Node) target = doc.createNode()
      else if (source instanceof Skin) target = doc.createSkin()
      else if (source instanceof Mesh) target = doc.createMesh()
      else if (source instanceof Primitive) target = doc.createPrimitive()
      else if (source instanceof Accessor) target = doc.createAccessor()
      else if (source instanceof Material) target = doc.createMaterial()
      else throw new Error(`Unsupported prop data: ${source.propertyType}`)
      cache.set(source, target)
      return target.copy(source, copy)
    }
    for (const root of roots) placement.addChild(copy(root) as Node)
  }
}

async function assembleEnvironmentLevels(toolRoot: string, out?: string) {
  const manifest = buildManifestSchema.parse(await readJson(join(toolRoot, 'out/meta/manifest.json')))
  const recipes = join(toolRoot, 'contracts/data/environment-levels')
  const io = new NodeIO()
  const outputs = new Map<string, Uint8Array>()
  const files = (await readdir(recipes)).filter(name => name.endsWith('.json')).sort()
  if (!files.length) throw new Error(`No level recipes in ${recipes}`)
  for (const file of files) {
    const { pack, layouts } = constructionKitSchema.parse({
      pack: file.slice(0, -5),
      layouts: await readJson(join(recipes, file)),
    })
    const levelDir = out
      ? join(out, pack)
      : join(toolRoot, 'out/jam-stage', leafFor(pack, 'world').id, 'level-kit')
    const catalogs = manifest.packs.filter(catalog => catalog.pack === pack)
    if (catalogs.length !== 1) throw new Error(`${pack}: expected one pack catalog`)
    const props = new Map<string, WorldPropEntry>()
    for (const entry of catalogs[0]!.props) {
      if (props.has(entry.id)) throw new Error(`${pack}: duplicate catalog ID ${entry.id}`)
      props.set(entry.id, entry)
    }
    const sources = new Map<string, Node[]>()
    for (const { props: placements, ...metadata } of layouts) {
      const doc = new Document()
      const scene = doc.createScene(metadata.id).setExtras(metadata)
      doc.getRoot().setDefaultScene(scene)
      const instantiate = instanceFactory(doc)
      for (const { id, position, rotationY = 0, hideWithRoof, backdrop } of placements) {
        let source = sources.get(id)
        if (!source) {
          const entry = props.get(id)
          if (!entry || entry.pack !== pack || entry.leaf !== 'world') {
            throw new Error(`${pack}/${metadata.id}: missing world prop "${id}" in catalog`)
          }
          source = await readProp(io, toolRoot, entry)
          sources.set(id, source)
        }
        const extras: Record<string, unknown> = { id }
        if (hideWithRoof) extras.hideWithRoof = true
        if (backdrop) extras.backdrop = true
        const node = doc.createNode(id).setTranslation(position)
          .setRotation([0, Math.sin(rotationY / 2), 0, Math.cos(rotationY / 2)])
          .setExtras(extras)
        instantiate(source, node)
        scene.addChild(node)
      }
      outputs.set(join(levelDir, metadata.id + '.glb'), await io.writeBinary(doc))
    }
  }
  return outputs
}

export async function verifyBuiltEnvironmentLevels(toolRoot: string) {
  const outputs = await assembleEnvironmentLevels(toolRoot)
  for (const [path, bytes] of outputs) {
    const staged = await readFile(path)
    if (!staged.equals(bytes)) throw new Error(`Stale environment GLB at ${path}. Run npm run build.`)
  }
  return [...outputs.keys()]
}

export async function exportEnvironmentLevels(toolRoot: string, out?: string) {
  const outputs = await assembleEnvironmentLevels(toolRoot, out)
  // Validate and assemble the full set before replacing any file.
  for (const [path, bytes] of outputs) {
    await mkdir(dirname(path), { recursive: true })
    const temporary = path + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temporary, bytes, { flag: 'wx' })
      await rename(temporary, path)
    } finally {
      await rm(temporary, { force: true })
    }
  }
  return [...outputs.keys()]
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { 'tool-root': { type: 'string' }, out: { type: 'string' } } })
  if (!values.out) throw new Error('Supply --out <directory>. Optionally supply --tool-root <run-chisel-packs>.')
  for (const path of await exportEnvironmentLevels(values['tool-root'] ?? TOOL_ROOT, resolve(values.out))) {
    console.log(relative(process.cwd(), path))
  }
}

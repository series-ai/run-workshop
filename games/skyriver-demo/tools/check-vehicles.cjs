#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const loadVehicleKit = require('./vehicle-kit-runtime.cjs');
const readVehicleRecipe = require('./vehicle-recipe.cjs');

function parseArgs(args) {
  let output, recipe;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--help') return { help: true };
    if (!['--out', '--recipe'].includes(args[i]) || !args[i + 1]) throw new Error('Use --out <report.json>, --recipe <recipe.json>, or --help.');
    const key = args[i], value = path.resolve(args[++i]);if(key==='--out')output=value;else recipe=value;
  }
  return { output, recipe };
}
function checkVehicleModel(model, detail, budget) {
  const g = model.geometry;
  const position = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const part = g.getAttribute('aPart');
  const index = g.index;
  const errors = [];
  const triangles = (index?.count ?? position.count) / 3;
  const bounds = model.definition.clearance.kind === 'box' ? model.definition.clearance.bounds : null;
  const sourceBounds = model.definition.sourceBounds;
  const {scale,offset} = model.definition.placement;
  let minArea2 = Infinity;
  let reachM = 0;
  const parts = new Set();
  for (const [name, attribute] of Object.entries(g.attributes)) {
    const array = attribute.array ?? attribute.data?.array;
    for (const value of array) if (!Number.isFinite(value)) { errors.push('Non-finite attribute: ' + name); break; }
    if (attribute.count !== position.count) errors.push('Attribute count differs: ' + name);
  }
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const len = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i));
    if (Math.abs(len - 1) > 0.001) errors.push('Normal is not unit length at vertex ' + i);
    const raw=[x,y,z].map((v,a)=>(v-offset[a])/scale);
    if(raw.some((v,a)=>v<sourceBounds.min[a]-0.00001||v>sourceBounds.max[a]+0.00001)) errors.push('Mesh leaves source bounds at vertex '+i);
    parts.add(part.getX(i));
    reachM = Math.max(reachM, Math.hypot(x, y, z));
    if (bounds && [x, y, z].some((v, a) => v < bounds.min[a] - 0.00001 || v > bounds.max[a] + 0.00001)) {
      errors.push('Mesh leaves its clearance box at vertex ' + i);
    }
  }
  const point = i => { const at = index ? index.getX(i) : i; return [position.getX(at), position.getY(at), position.getZ(at)]; };
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const a = point(i), b = point(i + 1), c = point(i + 2);
    const u = b.map((v, j) => v - a[j]), v = c.map((q, j) => q - a[j]);
    const area2 = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    minArea2 = Math.min(minArea2, area2);
    if (area2 < 1e-10) errors.push('Degenerate triangle at ' + i / 3);
  }
  const tips = model.definition.anchors.wingTips.map(tip => {
    let distanceM = Infinity;
    for (let i = 0; i < position.count; i++) distanceM = Math.min(distanceM, Math.hypot(position.getX(i) - tip[0], position.getY(i) - tip[1], position.getZ(i) - tip[2]));
    if (distanceM > 0.001) errors.push('Wing tip has no matching mesh vertex.');
    return distanceM;
  });
  if (triangles > budget || triangles <= 0) errors.push('Triangle budget: ' + triangles + ' / ' + budget);
  if (model.definition.clearance.kind === 'sphere' && reachM > model.definition.clearance.radiusM) errors.push('Mesh leaves the canonical contact sphere.');
  if (model.definition.id === 'player' && triangles > 3602) errors.push('Player exceeds the approved scene body budget.');
  if (Math.abs(sourceBounds.min[0]+sourceBounds.max[0])>0.00001)errors.push('Source bounds are not symmetric across X.');
  for (const needed of [0, 1, 2, 4, 5, 7]) if (!parts.has(needed)) errors.push('Missing surface role ' + needed);
  for (const [side, lamp] of Object.entries(model.definition.lamps)) {
    if (!(lamp.widthM > 0 && lamp.heightM > 0 && lamp.strips.length > 0)) errors.push('Invalid ' + side + ' lamp size.');
    for (const strip of lamp.strips) if (Math.abs(strip.offsetYM) + strip.heightM / 2 > lamp.heightM / 2 + 0.00001) errors.push('Strip leaves ' + side + ' lamp envelope.');
  }
  const hash = crypto.createHash('sha256');
  for (const name of ['position', 'normal', 'aPart']) {
    const a = g.getAttribute(name).array;
    hash.update(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
  }
  return { id: model.definition.id, detail, triangles, budget, vertices: position.count, bounds: model.visualBounds, reachM, minDoubleAreaM2: minArea2, wingAnchorErrorsM: tips, parts: [...parts].sort(), geometrySha256: hash.digest('hex'), errors };
}
function run() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log('Usage: node tools/check-vehicles.cjs [--recipe recipe.json] [--out report.json]'); return; }
  const kit = loadVehicleKit();
  const rows = [];
  const inputs = args.recipe ? [readVehicleRecipe(args.recipe,kit).definition] : kit.VEHICLE_IDS;
  for (const id of inputs) for (const detail of ['hero', 'traffic']) {
    const model = kit.createVehicleModel(id, detail);
    try { rows.push(checkVehicleModel(model, detail, kit.VEHICLE_TRIANGLE_BUDGETS[detail])); }
    finally { model.geometry.dispose(); }
  }
  const report = { pass: rows.every(r => r.errors.length === 0), source: 'Actual shared production geometry buffers.', rows };
  if (args.output) { fs.mkdirSync(path.dirname(args.output), { recursive: true }); fs.writeFileSync(args.output, JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exitCode = 1;
}
module.exports = { checkVehicleModel };
if (require.main === module) {
  try { run(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}

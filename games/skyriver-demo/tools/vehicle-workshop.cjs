#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const loadVehicleKit = require('./vehicle-kit-runtime.cjs');
const readVehicleRecipe = require('./vehicle-recipe.cjs');

async function main() {
  const project = path.resolve(__dirname, '..');
  let output = path.resolve(project, '../../.plans/skyriver-vehicle-workshop/index.html');
  let recipeFile;
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--help') { console.log('Usage: node tools/vehicle-workshop.cjs [--recipe recipe.json] [--out workshop.html]'); return; }
    if (!['--out','--recipe'].includes(args[i]) || !args[i + 1]) throw new Error('Use --out <workshop.html>, --recipe <recipe.json>, or --help.');
    const key=args[i],value=path.resolve(args[++i]);if(key==='--out')output=value;else recipeFile=value;
  }
  const kit = loadVehicleKit();
  const recipe = recipeFile ? readVehicleRecipe(recipeFile,kit).input : null;
  const result = await esbuild.build({ entryPoints: [path.join(__dirname, 'vehicle-workshop/viewer.ts')], bundle: true,
    format: 'iife', target: 'es2022', write: false, minify: true, logLevel: 'warning' });
  const template = fs.readFileSync(path.join(__dirname, 'vehicle-workshop/template.html'), 'utf8');
  const config = JSON.stringify(recipe).replace(/</g, '\\u003c');
  const html = template.replace('<!--SCRIPT-->', () => '<script>window.__vehicleWorkshopRecipe='+config+';</script><script>' + result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script>');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, html);
  const receipt = { htmlSha256: crypto.createHash('sha256').update(html).digest('hex'), catalogIds: [...kit.VEHICLE_IDS], recipe,
    inputHashes:Object.fromEntries(['src/render/vehicles/vehicleTypes.ts','src/render/vehicles/vehicleCatalog.ts','src/render/vehicles/vehicleGeometry.ts','src/render/vehicles/vehicleFinish.ts','tools/vehicle-workshop/viewer.ts','tools/vehicle-workshop/template.html','tools/vehicle-workshop.cjs','tools/vehicle-kit-runtime.cjs','tools/vehicle-recipe.cjs'].map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.join(project,file))).digest('hex')])),
    source: 'Shared production catalog and geometry.', output, bytes: Buffer.byteLength(html) };
  fs.writeFileSync(path.join(path.dirname(output), path.basename(output, path.extname(output)) + '.build.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });

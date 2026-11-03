'use strict';
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');

module.exports = function loadVehicleKit() {
  const project = path.resolve(__dirname, '..');
  const result = esbuild.buildSync({
    stdin: {
      contents: "export * from './src/render/vehicles/vehicleCatalog'; export * from './src/render/vehicles/vehicleGeometry';",
      resolveDir: project,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
  });
  const filename = path.join(__dirname, '.vehicle-kit-runtime.cjs');
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = module.paths;
  compiled._compile(result.outputFiles[0].text, filename);
  return compiled.exports;
};

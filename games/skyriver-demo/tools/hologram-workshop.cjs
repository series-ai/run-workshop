#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const esbuild = require('esbuild');
async function main() {
 const project = path.resolve(__dirname, '..'), source = path.join(__dirname, 'hologram-workshop');
 let output = path.resolve(project, '../../.plans/skyriver-hologram-proof/live'), port = 5199, serve = false, check = false;
 const args = process.argv.slice(2);
 for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--help') { console.log('node tools/hologram-workshop.cjs [--serve] [--port 5199] [--out directory] [--check]'); return; }
  if (arg === '--serve') serve = true;
  else if (arg === '--check') check = true;
  else if (arg === '--out' && args[i + 1]) output = path.resolve(args[++i]);
  else if (arg === '--port' && args[i + 1]) { port = Number(args[++i]); if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Use a valid port.'); }
  else throw Error('Unknown argument. Use --help.');
 }
 if (check) {
  const result = spawnSync(process.execPath, [path.join(project, 'node_modules/typescript/bin/tsc'), '--noEmit', '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', 'bundler', '--lib', 'ES2022,DOM,DOM.Iterable', path.join(source, 'viewer.ts')], { cwd: project, stdio: 'inherit' });
  if (result.status !== 0) throw Error('Hologram TypeScript check failed.');
  console.log('Hologram TypeScript check passed.'); if (!serve) return;
 }
 fs.mkdirSync(output, { recursive: true });
 const result = await esbuild.build({ entryPoints: [path.join(source, 'viewer.ts')], outfile: path.join(output, 'app.js'), bundle: true, format: 'iife', target: 'es2022', minify: true, metafile: true, logLevel: 'warning' });
 for (const file of ['template.html', 'README.html']) fs.copyFileSync(path.join(source, file), path.join(output, file === 'template.html' ? 'index.html' : file));
 const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 const inputs = [__filename, ...['model.ts', 'viewer.ts', 'template.html', 'README.html'].map(file => path.join(source, file)), path.join(project, 'src/render/threeMipBloom.ts')];
 fs.writeFileSync(path.join(output, 'build.json'), JSON.stringify({ builtAt: new Date().toISOString(), inputs: Object.fromEntries(inputs.map(file => [path.relative(project, file), sha(file)])), bundleSha256: sha(path.join(output, 'app.js')), htmlSha256: sha(path.join(output, 'index.html')), bundledInputs: Object.keys(result.metafile.inputs).sort(), mode: 'Standalone. No game simulation, city snapshots or production changes.' }, null, 2) + '\n');
 console.log('Hologram proof built: ' + output);
 if (!serve) return;
 const routes = new Map([['/', ['index.html', 'text/html']], ['/index.html', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript']], ['/build.json', ['build.json', 'application/json']], ['/README.html', ['README.html', 'text/html']]]);
 const server = http.createServer((request, response) => {
  let pathname;
  try { pathname = new URL(request.url || '/', 'http://localhost').pathname; }
  catch { response.writeHead(400); response.end('Use a valid request path.'); return; }
  const route = routes.get(pathname);
  if (!route) { response.writeHead(404); response.end('Not found'); return; }
  const stream = fs.createReadStream(path.join(output, route[0]));
  stream.once('error', () => {
   if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'text/plain' });
   response.end('The requested file could not load.');
  });
  stream.once('open', () => {
   response.writeHead(200, { 'Content-Type': route[1] + '; charset=utf-8', 'Cache-Control': 'no-store' });
   stream.pipe(response);
  });
  response.once('close', () => stream.destroy());
 });
 server.on('error', error => { console.error(error.message); process.exit(1); });
 server.listen(port, '0.0.0.0', () => console.log(`Hologram proof: http://127.0.0.1:${port}/`));
 const close = () => server.close(() => process.exit(0)); process.once('SIGINT', close); process.once('SIGTERM', close);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });

#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const esbuild = require('esbuild');

async function main() {
  const project = path.resolve(__dirname, '..');
  const source = path.join(__dirname, 'city-workshop');
  let output = path.resolve(project, '../../.plans/skyriver-city-workshop');
  let port = 5198;
  let serve = false;
  let check = false;
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help') {
      console.log('node tools/city-workshop.cjs [--serve] [--port 5198] [--out directory] [--check]');
      return;
    }
    if (arg === '--serve') serve = true;
    else if (arg === '--check') check = true;
    else if (arg === '--out' && args[i + 1]) output = path.resolve(args[++i]);
    else if (arg === '--port' && args[i + 1]) {
      port = Number(args[++i]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Use a valid port from 1 to 65535.');
    } else throw new Error('Unknown argument. Use --help.');
  }
  if (check) {
    const compiler = path.join(project, 'node_modules/typescript/bin/tsc');
    const result = spawnSync(process.execPath, [compiler, '--noEmit', '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', 'bundler', '--resolveJsonModule', '--allowSyntheticDefaultImports', '--lib', 'ES2022,DOM,DOM.Iterable', path.join(source, 'viewer.ts')], { cwd: project, stdio: 'inherit' });
    if (result.status !== 0) throw new Error('City workshop TypeScript check failed.');
    console.log('City workshop TypeScript check passed.');
    if (!serve) return;
  }
  fs.mkdirSync(output, { recursive: true });
  const clients = new Set();
  const files = ['types.ts', 'art.ts', 'block.ts', 'viewer.ts', 'template.html'];
  const sha = data => crypto.createHash('sha256').update(data).digest('hex');
  let started = 0;
  let firstResolve;
  const firstBuild = new Promise(resolve => { firstResolve = resolve; });
  const plugin = {
    name: 'city-workshop-output',
    setup(build) {
      build.onStart(() => { started = performance.now(); });
      build.onEnd(result => {
        if (result.errors.length) { firstResolve(false); return; }
        const template = fs.readFileSync(path.join(source, 'template.html'), 'utf8');
        const live = serve ? '<script>new EventSource("/events").onmessage=()=>location.reload();</script>' : '';
        const html = template.replace('<!--LIVE-->', live);
        fs.writeFileSync(path.join(output, 'index.html'), html);
        const receipt = {
          buildMs: +(performance.now() - started).toFixed(2),
          builtAt: new Date().toISOString(),
          htmlSha256: sha(html),
          bundleSha256: sha(fs.readFileSync(path.join(output, 'app.js'))),
          bytes: fs.statSync(path.join(output, 'app.js')).size,
          bundledInputs: Object.keys(result.metafile.inputs).map(file => path.relative(project, path.resolve(file)).split(path.sep).join('/')).sort(),
          inputHashes: Object.fromEntries(files.map(file => [file, sha(fs.readFileSync(path.join(source, file)))])),
          productionDependency: 'src/render/threeMipBloom.ts',
          productionDependencySha256: sha(fs.readFileSync(path.join(project, 'src/render/threeMipBloom.ts'))),
          mode: 'Isolated Three.js study. No game runtime or city snapshots.',
        };
        fs.writeFileSync(path.join(output, 'build.json'), JSON.stringify(receipt, null, 2) + '\n');
        console.log(`City workshop built in ${receipt.buildMs} ms (${receipt.bytes} bytes).`);
        for (const client of clients) client.write('data: built\n\n');
        firstResolve(true);
      });
    },
  };
  const context = await esbuild.context({
    entryPoints: [path.join(source, 'viewer.ts')], outfile: path.join(output, 'app.js'),
    bundle: true, format: 'iife', target: 'es2022', minify: true, metafile: true,
    logLevel: 'warning', plugins: [plugin],
  });
  if (!serve) {
    try { await context.rebuild(); } finally { await context.dispose(); }
    return;
  }
  await context.watch();
  if (!await firstBuild) { await context.dispose(); throw new Error('The initial study build failed.'); }
  const server = http.createServer((request, response) => {
    const route = new URL(request.url, 'http://localhost').pathname;
    if (route === '/events') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
      response.write(': city workshop\n\n');clients.add(response);
      request.on('close', () => clients.delete(response));return;
    }
    const entry = { '/': ['index.html', 'text/html'], '/index.html': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/build.json': ['build.json', 'application/json'] }[route];
    if (!entry) { response.writeHead(404);response.end('Not found');return; }
    response.writeHead(200, { 'Content-Type': entry[1] + '; charset=utf-8', 'Cache-Control': 'no-store' });
    fs.createReadStream(path.join(output, entry[0])).pipe(response);
  });
  server.on('error', error => { console.error(error.message);process.exit(1); });
  server.listen(port, '0.0.0.0', () => console.log(`City workshop: http://127.0.0.1:${port}/`));
  const templateWatch = fs.watch(source, (_event, file) => { if (file === 'template.html') context.rebuild().catch(error => console.error(error.message)); });
  const close = () => { templateWatch.close();for (const client of clients) client.end();server.close();context.dispose().finally(() => process.exit(0)); };
  process.once('SIGINT', close);process.once('SIGTERM', close);
}
main().catch(error => { console.error(error.message);process.exitCode = 1; });

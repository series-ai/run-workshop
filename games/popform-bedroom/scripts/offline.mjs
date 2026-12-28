import { readFileSync, writeFileSync } from 'node:fs';
const read = (file) => readFileSync('dist/' + file, 'utf8');
const uri = (file, mime) => 'data:' + mime + ';base64,' + readFileSync('dist/' + file).toString('base64');
const catalog = JSON.parse(read('pack/catalog.json'));
const models = Object.fromEntries(
  catalog.map(({ file }) => [file, uri('pack/' + file, 'model/gltf-binary')]),
);
const data = JSON.stringify({ catalog, models }).replaceAll('<', '\\u003c');
const license = readFileSync('node_modules/three/LICENSE', 'utf8');
let script;
const page = read('index.html')
  .replace(/<script [^>]*src="\.\/([^"]+)"[^>]*><\/script>/, (_, file) => {
    script = read(file);
    return '';
  })
  .replace(
    /<link rel="stylesheet" [^>]*href="\.\/([^"]+)"[^>]*>/,
    (_, file) =>
      '<style>' + read(file).replace('../models.webp', uri('models.webp', 'image/webp')) + '</style>',
  )
  .replace('href="./"', 'href="./Popform.html"')
  .replace(
    'href="./pack/License.txt" download',
    'href="' + uri('pack/License.txt', 'text/plain') + '" download="License.txt"',
  )
  .replace(
    '</body>',
    () =>
      `<!-- ${license} --><script type="application/json" id="pack-data">${data}</script><script type="module">${script.replaceAll('</script', '<\\/script')}</script></body>`,
  );
writeFileSync('dist/Popform.html', page);

// Setzt eine Versionsnummer in index.html, sw.js und allen Modul-Importen: npm run version-setzen 16
// Alle Module brauchen dieselbe Nummer, sonst mischt der Browser nach einem Update alte und neue Dateien.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const version = process.argv[2];
if (!/^\d+$/.test(version ?? '')) {
  console.error('Aufruf: npm run version-setzen <Nummer>');
  process.exit(1);
}

function edit(file, fn) {
  const before = readFileSync(file, 'utf8');
  const after = fn(before);
  if (after !== before) writeFileSync(file, after);
}

edit(join(root, 'index.html'), (s) => s.replace(/\?v=\d+/g, `?v=${version}`));
edit(join(root, 'sw.js'), (s) =>
  s
    .replace(/fma-stundenzettel-v\d+/, `fma-stundenzettel-v${version}`)
    .replace(/\?v=\d+/g, `?v=${version}`),
);
edit(join(root, 'js/app.js'), (s) => s.replace(/sw\.js(\?v=\d+)?/g, `sw.js?v=${version}`));
for (const name of readdirSync(join(root, 'js'), { recursive: true })) {
  if (!name.endsWith('.js')) continue;
  edit(join(root, 'js', name), (s) =>
    s.replace(/(from '\.{1,2}\/[^'?]+\.js)(\?v=\d+)?'/g, `$1?v=${version}'`),
  );
}
console.log(`Version ${version} gesetzt`);

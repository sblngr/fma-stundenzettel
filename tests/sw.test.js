import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function assetPaths() {
  const text = readFileSync(join(root, 'sw.js'), 'utf8');
  const block = text.match(/const ASSETS = \[([\s\S]*?)\];/)?.[1] ?? '';
  return [...block.matchAll(/'([^']+)'/g)].map((m) => m[1].replace(/\?v=\d+$/, ''));
}

test('Der Offline-Cache enthält jede Programmdatei', () => {
  const assets = new Set(assetPaths());
  assert.ok(assets.has('./index.html'));
  assert.ok(assets.has('./styles.css'));
  assert.ok(assets.has('./manifest.webmanifest'));
  const jsFiles = readdirSync(join(root, 'js'), { recursive: true }).filter((n) => n.endsWith('.js'));
  for (const name of jsFiles) {
    assert.ok(assets.has(`./js/${name.replaceAll('\\', '/')}`), `fehlt im Cache: ${name}`);
  }
  for (const path of assets) {
    if (path === './') continue;
    assert.ok(existsSync(join(root, path)), `Datei fehlt: ${path}`);
  }
});

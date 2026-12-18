import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { renderNote } from './renderer/publish/render.ts';

test('release preserves the installed ID and ships notices in the bundle', async () => {
  const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
  assert.equal(manifest.id, 'diwan-independent');
  const js = await readFile('main.js', 'utf8');
  new Script(js);
  assert.ok(js.includes('Diwan ' + manifest.version + ' | GPL-3.0'));
  assert.ok(js.includes('Recent Files 1.7.9'));
  assert.ok((await readFile('styles.css')).length);
});

test('published Markdown retains Urdu, emphasis and footnotes', () => {
  const { html } = renderNote('**سلام** [^1]\n\n[^1]: Reference', () => null);
  assert.match(html, /<strong>سلام<\/strong>/);
  assert.match(html, /footnote/);
  assert.match(html, /Reference/);
});

import { rememberMove } from './sync.ts';

test('renames survive a restart and keep an intermediate upload linked', () => {
  const moves = new Map();
  rememberMove(moves, 'first.md', 'second.md');
  const restored = new Map(JSON.parse(JSON.stringify([...moves])));
  rememberMove(restored, 'second.md', 'third.md');
  assert.equal(restored.get('first.md'), 'third.md');
  assert.equal(restored.get('second.md'), 'third.md');
  rememberMove(restored, 'third.md', 'first.md');
  assert.equal(restored.has('first.md'), false);
  assert.equal(restored.get('third.md'), 'first.md');
});

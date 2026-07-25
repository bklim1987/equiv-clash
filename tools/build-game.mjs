import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const toolsDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(toolsDir, '..');
const sourceDir = path.join(rootDir, 'src');
const outputPath = path.join(rootDir, 'index.html');

const inputs = [
  ['/*__INLINE_GAME_CSS__*/', 'styles.css'],
  ['/*__INLINE_TOURNAMENT_BOOTSTRAP__*/', 'tournament-bootstrap.js'],
  ['/*__INLINE_GAME_JS__*/', 'app.js'],
];

let output = await readFile(path.join(sourceDir, 'index.html'), 'utf8');

for (const [marker, filename] of inputs) {
  const markerCount = output.split(marker).length - 1;
  if (markerCount !== 1) {
    throw new Error(`Expected exactly one ${marker} marker, found ${markerCount}.`);
  }
  const content = await readFile(path.join(sourceDir, filename), 'utf8');
  output = output.replace(marker, () => `${content}  `);
}

if (process.argv.includes('--check')) {
  const current = await readFile(outputPath, 'utf8');
  if (current !== output) {
    throw new Error('index.html is stale. Run: node tools/build-game.mjs');
  }
  console.log('index.html matches the split game source.');
} else {
  await writeFile(outputPath, output, 'utf8');
  console.log('Built index.html from src/.');
}

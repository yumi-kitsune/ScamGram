import {cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import keepAsset from '../keepAsset.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicDir = join(root, 'public');
const dist = join(root, 'dist');
const tmp = join(root, 'tmp');
const previewRoot = join(tmp, 'static-site');
const destination = join(previewRoot, 'tweb');

if(!existsSync(join(dist, 'index.html'))) {
  throw new Error('Missing dist/index.html. Run pnpm run build:static to build the site.');
}

mkdirSync(previewRoot, {recursive: true});
const staging = mkdtempSync(join(tmp, 'static-build-'));
const next = join(staging, 'next');
const previous = join(staging, 'previous');

try {
  mkdirSync(next);
  for(const entry of readdirSync(publicDir, {withFileTypes: true})) {
    if(entry.isDirectory() || (entry.isFile() && keepAsset(entry.name))) {
      cpSync(join(publicDir, entry.name), join(next, entry.name), {recursive: true});
    }
  }

  cpSync(dist, next, {recursive: true});
  writeFileSync(join(next, '.nojekyll'), '');

  if(existsSync(destination)) renameSync(destination, previous);
  try {
    renameSync(next, destination);
  } catch(error) {
    if(existsSync(previous)) renameSync(previous, destination);
    throw error;
  }

  rmSync(previous, {recursive: true, force: true});
  console.log('Static site ready in tmp/static-site/tweb/');
} finally {
  // Keep the backup if restoring the previous build also failed.
  if(!existsSync(previous)) rmSync(staging, {recursive: true, force: true});
}

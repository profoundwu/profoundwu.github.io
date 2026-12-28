import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const check = process.argv.includes('--check');
const options = {
  absWorkingDir: root,
  outdir: 'assets/js/runtime',
  entryNames: '[name].min',
  bundle: true,
  minify: true,
  target: 'es2020',
  charset: 'utf8',
  legalComments: 'eof',
  write: false
};
const builds = await Promise.all([
  build({ ...options, format: 'iife', entryPoints: {
    common: '_javascript/common.js',
    article: '_javascript/article.js',
    'archive-search': '_javascript/search.js'
  } }),
  build({ ...options, format: 'esm', entryPoints: { 'theme-sound': 'assets/js/theme-sound.js' } })
]);

for (const output of builds.flatMap(result => result.outputFiles)) {
  if (check) {
    const current = await readFile(output.path);
    if (!current.equals(output.contents)) throw new Error(`Rebuild ${output.path} with npm run build:js`);
  } else {
    await mkdir(resolve(root, 'assets/js/runtime'), { recursive: true });
    await writeFile(output.path, output.contents);
  }
  console.log(`${output.path.slice(root.length)}: ${output.contents.length} bytes${check ? ' (verified)' : ''}`);
}

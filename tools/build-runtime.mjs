import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const check = process.argv.includes('--check');
const result = await build({
  absWorkingDir: root,
  entryPoints: { common: '_javascript/common.js', article: '_javascript/article.js' },
  outdir: 'assets/js/runtime',
  entryNames: '[name].min',
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  charset: 'utf8',
  legalComments: 'eof',
  metafile: true,
  write: false
});

if (Object.keys(result.metafile.inputs).some(path => /bootstrap\/js\/src\/(collapse|dropdown)\.js$/.test(path))) {
  throw new Error('Legacy navigation must not be included in the page runtime');
}
const licenses = await Promise.all([
  readFile(resolve(root, 'node_modules/bootstrap/LICENSE'), 'utf8'),
  readFile(resolve(root, 'node_modules/@popperjs/core/LICENSE.md'), 'utf8')
]);
const artifacts = [...result.outputFiles, {
  path: resolve(root, 'assets/js/runtime/LICENSES.txt'),
  contents: Buffer.from(`Bootstrap\n${licenses[0]}\n\nPopper\n${licenses[1]}`)
}];
for (const output of artifacts) {
  if (check) {
    const current = await readFile(output.path);
    if (!current.equals(output.contents)) throw new Error(`Rebuild ${output.path} with npm run build:js`);
  } else {
    await mkdir(resolve(root, 'assets/js/runtime'), { recursive: true });
    await writeFile(output.path, output.contents);
  }
  console.log(`${output.path.slice(root.length)}: ${output.contents.length} bytes${check ? ' (verified)' : ''}`);
}

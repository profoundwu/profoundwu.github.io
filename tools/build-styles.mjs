import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { transform } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = resolve(root, process.env.E2E_SITE_DIR || '_site');
const check = process.argv.includes('--check');
const bundles = Object.fromEntries(['common', 'index', 'article'].map(name => [name, postcss.root()]));

// Only retired theme widgets are removed. Unknown selectors are retained.
const retiredClass = /^(?:dropdown(?:-.+)?|dropup|dropend|dropstart|collapse|collapsing|accordion(?:-.+)?|modal(?:-.+)?|offcanvas(?:-.+)?|carousel(?:-.+)?|popover(?:-.+)?|card(?:-.+)?|post-preview|nav-tabs|nav-pills|navbar(?:-.+)?)$/;
const retiredId = /^(?:mode-toggle|post-list|categories)$/;
const articleClass = /^(?:bo-post|bo-post-details|bo-reading-meta|bo-post-taxonomy|bo-post-footer|bo-related|highlight|rouge-.+|code-header|lineno|language-.+|prompt-.+|tooltip(?:-.+)?|bs-tooltip-.+|btn-close|post-desc|post-tail-wrapper|post-tags|license-wrapper|share-wrapper|share-label|share-icons|toc-.+|node-name--H\d|preview-img|img-link|popup|shimmer|blur)$/;
const indexClass = /^(?:bo-home|bo-categories|bo-archives|bo-hero(?:-.+)?|bo-eyebrow|bo-art-.+|bo-topics|bo-topic(?:-.+)?|bo-archive-date|pagination(?:-.+)?)$/;

function family(selector) {
  const names = { classes: [], ids: [], attributes: [] };
  selector.walk(node => {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (parent.type === 'pseudo' && parent.value === ':not') return;
    }
    if (node.type === 'class') names.classes.push(node.value);
    if (node.type === 'id') names.ids.push(node.value);
    if (node.type === 'attribute') names.attributes.push(node);
  });
  if (names.classes.some(name => retiredClass.test(name)) || names.ids.some(name => retiredId.test(name))) return null;
  // Shell padding competes with .bo-site main at equal specificity. Keep its
  // source order shared, even when a body class restricts it to one page.
  if (selector.last?.type === 'tag' && selector.last.value === 'main') return 'common';
  const article = names.classes.some(name => articleClass.test(name)) ||
    names.ids.some(name => /^(?:toc(?:-.+)?|related-posts|copy-link|post-extend-wrapper|post-append-wrapper)$/.test(name)) ||
    names.attributes.some(node => node.attribute === 'data-toc' || (node.attribute === 'class' && node.value?.includes('language-')));
  const index = names.classes.some(name => indexClass.test(name)) ||
    names.ids.some(name => /^(?:archives|tags|page-category|page-tag|post-paginator)$/.test(name));
  // Mixed selectors remain shared; :is() branches must not disappear on a route.
  return article && !index ? 'article' : index && !article ? 'index' : 'common';
}

function partition(container) {
  const result = Object.fromEntries(Object.keys(bundles).map(name => [name, []]));
  for (const node of container.nodes || []) {
    if (node.type === 'comment') {
      if (node.text.startsWith('!')) result.common.push(node.clone());
    } else if (node.type === 'rule') {
      const groups = Object.fromEntries(Object.keys(bundles).map(name => [name, []]));
      for (const selector of selectorParser().astSync(node.selector).nodes) {
        const name = family(selector);
        if (name) groups[name].push(selector.toString());
      }
      for (const name of Object.keys(groups)) {
        if (groups[name].length) result[name].push(node.clone({ selector: groups[name].join(',') }));
      }
    } else if (node.type === 'atrule' && /keyframes$/.test(node.name)) {
      const name = /^(?:slide-in|slide-out|shimmer)$/.test(node.params) ? 'article' : 'common';
      result[name].push(node.clone());
    } else if (node.type === 'atrule' && node.nodes) {
      const children = partition(node);
      for (const name of Object.keys(children)) {
        if (children[name].length) result[name].push(node.clone({ nodes: children[name] }));
      }
    } else if (node.type !== 'atrule' || node.name !== 'charset') {
      result.common.push(node.clone());
    }
  }
  return result;
}

// Preserve the source cascade within each module, including all media queries,
// pseudo states, syntax tokens and selectors created by runtime interactions.
const inputs = [
  resolve(site, 'assets/css/jekyll-theme-chirpy.css'),
  resolve(root, 'assets/css/icons.css'),
  resolve(root, 'assets/css/themes.css'),
  resolve(root, 'assets/css/light-air.css'),
  resolve(root, 'assets/css/journal.css'),
  resolve(root, 'assets/css/code-theme.css')
];
if (!(await readFile(inputs[0], 'utf8')).includes('--bs-body-font-family')) {
  throw new Error('Build the production Jekyll site before running npm run build:css');
}

// Reintroducing an old widget must not silently lose its styles. This is a
// validation of the explicit retirement list, not a purge of current content.
async function checkConsumers(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'assets') continue;
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) await checkConsumers(path);
    else if (entry.name.endsWith('.html')) {
      const html = await readFile(path, 'utf8');
      for (const match of html.matchAll(/\s(class|id)=["']([^"']*)["']/g)) {
        const retired = match[1] === 'id'
          ? retiredId.test(match[2])
          : match[2].split(/\s+/).some(name => retiredClass.test(name));
        if (retired) throw new Error(`Restore retired widget styles used by ${path}: ${match[2]}`);
      }
    }
  }
}
await checkConsumers(site);
for (const path of inputs) {
  const parts = partition(postcss.parse(await readFile(path, 'utf8'), { from: path }));
  for (const name of Object.keys(parts)) bundles[name].append(parts[name]);
}

if (!check) await mkdir(resolve(root, 'assets/css/runtime'), { recursive: true });
const versions = {};
for (const [name, css] of Object.entries(bundles)) {
  const { code } = await transform(css.toString(), { loader: 'css', minify: true, legalComments: 'eof', charset: 'utf8' });
  const bytes = Buffer.from(code);
  const asset = `assets/css/runtime/${name}.min.css`;
  const path = resolve(root, asset);
  if (check) {
    if (!(await readFile(path)).equals(bytes)) throw new Error(`Rebuild ${path} with npm run build:css`);
    if (!(await readFile(resolve(site, asset))).equals(bytes)) {
      throw new Error(`Rebuild the Jekyll site to publish the current ${asset}`);
    }
  } else {
    await writeFile(path, bytes);
  }
  versions[name] = createHash('sha256').update(bytes).digest('hex');
  console.log(`${name}.min.css: ${bytes.length} bytes${check ? ' (verified)' : ''}`);
}
const manifestPath = resolve(root, '_data/style_versions.json');
const manifest = `${JSON.stringify(versions, null, 2)}\n`;
const licenses = `Chirpy\n${await readFile(resolve(root, 'LICENSE'), 'utf8')}\n\nBootstrap\n${await readFile(resolve(root, 'node_modules/bootstrap/LICENSE'), 'utf8')}`;
const licensePath = resolve(root, 'assets/css/runtime/LICENSES.txt');
if (check) {
  if (await readFile(licensePath, 'utf8') !== licenses) throw new Error('Rebuild CSS dependency licenses');
  if (await readFile(manifestPath, 'utf8') !== manifest) throw new Error(`Rebuild ${manifestPath} with npm run build:css`);
} else {
  await writeFile(licensePath, licenses);
  await writeFile(manifestPath, manifest);
  console.log('Rebuild the Jekyll site to publish the styles and their URLs together.');
}

import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import { Parser } from 'htmlparser2';
import { transform } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compactIcon, normalizePalettes, partitionRootVariables, readSources, removeOverriddenShellRules } from './style-contract.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = resolve(root, process.env.E2E_SITE_DIR || '_site');
const check = process.argv.includes('--check');
const routes = JSON.parse(await readFile(resolve(root, '_data/style_bundles.json'), 'utf8'));
const bundleNames = ['common', ...Object.keys(routes)];
const bundles = Object.fromEntries(bundleNames.map(name => [name, postcss.root()]));

const retiredClass = /^(?:dropdown(?:-.+)?|dropup|dropend|dropstart|collapse|collapsing|accordion(?:-.+)?|modal(?:-.+)?|offcanvas(?:-.+)?|carousel(?:-.+)?|popover(?:-.+)?|card(?:-.+)?|post-preview|nav-tabs|nav-pills|navbar(?:-.+)?)$/;
const retiredId = /^(?:mode-toggle|post-list|categories|breadcrumb)$/;
const runtimeName = /^(?:bs-tooltip-.+|tooltip(?:-.+)?|toc-|disqus_thread$|fb-root$|giscus|utterances|MathJax|mjx-|language-|prompt-|footnote|task-list|heading-anchor|mermaid|img-link$|shimmer$|blur$|fade$)/;
const articleIcon = /^fa-(?:check|clipboard|code|file-code|hashtag|link|list-ul|pen|spinner|tags)$/;
const indexIcon = /^fa-(?:angle-left|angle-right|arrow-right|search)$/;
const articleClass = /^(?:bo-post-details|bo-reading-meta|bo-post-taxonomy|bo-post-footer|bo-related|table(?:-wrapper)?|blockquote(?:-footer)?|highlight|rouge-.+|code-header|lineno|language-.+|prompt-.+|tooltip(?:-.+)?|bs-tooltip-.+|btn-close|post-desc|post-tail-wrapper|post-tags|license-wrapper|share-wrapper|share-label|share-icons|toc-.+|node-name--H\d|preview-img|img-link|popup|shimmer|blur)$/;
const indexClass = /^bo-archive(?:-.+)?$/;
const indexLayouts = new Set(routes.index.layouts.map(layout => `bo-${layout}`));
const articleLayout = `bo-${routes.article.layout}`;
const articleElements = new Set([...routes.article.elements, 'caption', 'thead', 'tbody', 'tfoot', 'th', 'td', 'tr', 'col', 'colgroup']);

function family(selector) {
  const names = { classes: [], ids: [], tags: [], attributes: [] };
  selector.walk(node => {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (parent.type === 'pseudo' && parent.value === ':not') return;
    }
    if (node.type === 'class') names.classes.push(node.value);
    if (node.type === 'id') names.ids.push(node.value);
    if (node.type === 'tag') names.tags.push(node.value);
    if (node.type === 'attribute') names.attributes.push(node);
  });
  if (names.classes.some(name => retiredClass.test(name)) || names.ids.some(name => retiredId.test(name))) return null;
  // Shell padding competes with .bo-site main at equal specificity. Keep its
  // source order shared, even when a body class restricts it to one page.
  if (selector.last?.type === 'tag' && selector.last.value === 'main') return 'common';
  const article = names.classes.some(name => name === articleLayout || articleClass.test(name)) ||
    names.ids.some(name => /^(?:toc(?:-.+)?|related-posts|copy-link|post-extend-wrapper|post-append-wrapper)$/.test(name)) ||
    names.tags.some(name => articleElements.has(name)) ||
    names.attributes.some(node => node.attribute === 'data-toc' || (node.attribute === 'class' && node.value?.includes('language-')));
  const index = names.classes.some(name => indexLayouts.has(name) || indexClass.test(name)) ||
    names.ids.some(name => /^(?:archives|tags|page-category|page-tag|post-paginator)$/.test(name));
  // Mixed selectors remain shared; :is() branches must not disappear on a route.
  return article && !index ? 'article' : index && !article ? 'index' : 'common';
}

function isReachable(selector, liveNames) {
  return selector.nodes.every(({ type, value, nodes, attribute, operator }) => {
    if (liveNames[type]) {
      return liveNames[type].has(value) || runtimeNames.has(value) || runtimeName.test(value);
    }
    if (type === 'attribute' && operator === '=' && liveAttributes[attribute]) {
      return liveAttributes[attribute].has(value) || runtimeNames.has(value);
    }
    if (type === 'attribute' && !operator && attribute === 'list') return hasDatalist;
    if (type === 'pseudo' && fileInputPseudos.has(value)) return inputTypes.has('file') || runtimeNames.has('file');
    if (type === 'pseudo' && (value === '::-webkit-date-and-time-value' || value.startsWith('::-webkit-datetime-edit'))) {
      return ['date', 'datetime-local', 'month', 'week', 'time'].some(value => inputTypes.has(value));
    }
    if (type === 'pseudo' && [':is', ':where', ':has', ':matches'].includes(value)) {
      return nodes.some(branch => isReachable(branch, liveNames));
    }
    return true;
  });
}

function partition(container, liveNames) {
  const result = Object.fromEntries(bundleNames.map(name => [name, []]));
  for (const node of container.nodes || []) {
    if (node.type === 'comment') {
      if (node.text.startsWith('!')) result.common.push(node.clone());
    } else if (node.type === 'rule') {
      const groups = Object.fromEntries(bundleNames.map(name => [name, []]));
      for (const selector of selectorParser().astSync(node.selector).nodes) {
        if (liveNames && !isReachable(selector, liveNames)) continue;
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
      const children = partition(node, liveNames);
      for (const name of Object.keys(children)) {
        if (children[name].length) result[name].push(node.clone({ nodes: [] }).append(children[name]));
      }
    } else if (node.type !== 'atrule' || node.name !== 'charset') {
      result.common.push(node.clone());
    }
  }
  return result;
}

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

const liveNames = { class: new Set(), id: new Set(), tag: new Set(articleElements) };
const runtimeNames = new Set();
const liveAttributes = { type: new Set(['checkbox']), role: new Set(['tooltip', 'status']) };
const inputTypes = new Set(['checkbox']);
const fileInputPseudos = new Set(['::file-selector-button', '::-webkit-file-upload-button']);
let hasDatalist = false;
const variableConsumers = [];
for await (const html of readSources(site, /\.html$/)) {
  new Parser({
    onopentag(tag, attributes) {
      liveNames.tag.add(tag);
      for (const [attribute, values] of Object.entries(liveAttributes)) {
        if (attributes[attribute]) values.add(attributes[attribute]);
      }
      if (tag === 'input' && attributes.type) inputTypes.add(attributes.type);
      if (attributes.list) hasDatalist = true;
      for (const [attribute, retired] of [['class', retiredClass], ['id', retiredId]]) {
        const value = attributes[attribute];
        if (!value) continue;
        for (const name of value.trim().split(/\s+/)) {
          if (retired.test(name)) throw new Error(`Restore retired widget styles used by ${attribute}="${value}"`);
          liveNames[attribute].add(name);
        }
      }
      if (attributes.style) variableConsumers.push(attributes.style);
    }
  }).end(html);
}
for (const directory of ['_javascript', 'assets/js']) {
  for await (const source of readSources(resolve(root, directory), /(?<!\.min)\.m?js$/)) {
    for (const token of source.match(/[\w-]+/g) || []) runtimeNames.add(token);
    variableConsumers.push(source);
  }
}

const sources = await Promise.all(inputs.map(async path => postcss.parse(await readFile(path, 'utf8'), { from: path })));
const [upstream, icons, theme, , , code] = sources;
normalizePalettes(upstream, theme, code);
removeOverriddenShellRules(upstream);
icons.walkRules(rule => {
  const icon = rule.selector.match(/^\.(fa-[\w-]+)$/)?.[1];
  if (icon && rule.first?.prop === '--bo-icon' && !liveNames.class.has(icon) && !runtimeNames.has(icon)) {
    rule.remove();
  } else {
    compactIcon(rule);
  }
});
for (const source of sources) {
  const parts = partition(source, source === upstream ? liveNames : null);
  if (source === icons) {
    for (const rule of [...parts.common]) {
      if (rule.type !== 'rule' || !rule.selector.startsWith('.') || rule.nodes[0]?.prop !== '--bo-icon') continue;
      const icon = rule.selector.slice(1);
      const route = articleIcon.test(icon) ? 'article' : indexIcon.test(icon) ? 'index' : null;
      if (!route) continue;
      parts.common.splice(parts.common.indexOf(rule), 1);
      parts[route].push(rule);
    }
  }
  for (const name of Object.keys(parts)) bundles[name].append(parts[name]);
}
partitionRootVariables(bundles, variableConsumers);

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
if (check) {
  const license = 'assets/css/runtime/LICENSES.txt';
  if (!(await readFile(resolve(root, license))).equals(await readFile(resolve(site, license)))) {
    throw new Error('Rebuild the Jekyll site to publish the CSS dependency licenses');
  }
  if (await readFile(manifestPath, 'utf8') !== manifest) throw new Error(`Rebuild ${manifestPath} with npm run build:css`);
} else {
  await writeFile(manifestPath, manifest);
  console.log('Rebuild the Jekyll site to publish the styles and their URLs together.');
}

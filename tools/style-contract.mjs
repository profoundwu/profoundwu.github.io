import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import postcss from 'postcss';

const explicitLight = ':root[data-bs-theme=light]';
const explicitDark = ':root[data-bs-theme=dark]';
const systemRoot = ':root:not([data-bs-theme])';
const rootSelector = /^(?::root|\[data-bs-theme\])/;
const rougeSelector = /^:root(?:\[data-bs-theme=(?:light|dark)\]|:not\(\[data-bs-theme\]\)) \.highlight(?: \.[\w-]+)?$/;

export async function* readSources(directory, extension) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || /^(?:assets|dist|runtime)$/.test(entry.name)) continue;
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) yield* readSources(path, extension);
    else if (extension.test(entry.name)) yield await readFile(path, 'utf8');
  }
}

function isPalette(rule) {
  return rule.nodes.length > 0 && rule.nodes.every(node => node.type === 'decl' && node.prop.startsWith('--'));
}

export function normalizePalettes(upstream, ownedTheme, ownedCode) {
  const light = new Set();
  const dark = new Set();
  for (const rule of ownedTheme.nodes) {
    if (rule.type !== 'rule') continue;
    const properties = rule.selector.includes('"dark"') ? dark : light;
    rule.walkDecls(/^--/, decl => properties.add(decl.prop));
  }

  const palettes = [];
  upstream.walkRules(rule => {
    if (rule.selectors.every(selector => rougeSelector.test(selector)) &&
        rule.nodes.every(node => /^(?:color|background-color|font-weight|font-style)$/.test(node.prop))) {
      rule.remove();
      return;
    }
    if (![explicitLight, explicitDark, systemRoot].includes(rule.selector) || !isPalette(rule)) return;
    const isDark = rule.selector === explicitDark || rule.parent.params?.includes('dark');
    rule.walkDecls(decl => {
      if ((isDark ? dark : light).has(decl.prop)) decl.remove();
    });
    palettes.push(rule);
  });

  // One root declaration is sufficient when all four upstream palettes agree.
  if (palettes.length === 4) {
    const shared = postcss.rule({ selector: ':root' });
    for (const decl of [...palettes[0].nodes]) {
      if (decl.important || !palettes.slice(1).every(rule =>
        rule.nodes.some(other => other.prop === decl.prop && other.value === decl.value && !other.important))) continue;
      shared.append(decl.clone());
      for (const rule of palettes) rule.walkDecls(decl.prop, other => other.remove());
    }
    if (shared.nodes.length) palettes[0].before(shared);
  }

  for (const css of [ownedTheme, ownedCode]) {
    const fallback = postcss.atRule({ name: 'media', params: '(prefers-color-scheme: dark)' });
    css.walkRules(rule => {
      if (rule.selector.includes(':root[data-bs-theme="dark"]')) {
        fallback.append(rule.clone({ selector: rule.selector.replace(':root[data-bs-theme="dark"]', systemRoot) }));
      }
    });
    if (fallback.nodes?.length) css.append(fallback);
  }
}

export function compactIcon(rule) {
  rule.walkDecls('--bo-icon', decl => {
    const match = decl.value.match(/^url\("data:image\/svg\+xml,(.+)"\)$/);
    if (!match) return;
    const svg = decodeURIComponent(match[1]).replaceAll('"', "'").replace(/[%#<>]/g, encodeURIComponent);
    decl.value = `url("data:image/svg+xml,${svg}")`;
  });
}

export function removeUnusedRootVariables(bundles, externalSources) {
  const definitions = new Map();
  const live = new Set();
  const references = value => [...value.matchAll(/var\(\s*(--[\w-]+)/g)].map(match => match[1]);
  for (const value of externalSources) {
    for (const name of value.match(/--[\w-]+/g) || []) live.add(name);
  }
  for (const css of Object.values(bundles)) {
    css.walkDecls(decl => {
      if (decl.prop.startsWith('--') && decl.parent.selectors?.every(selector => rootSelector.test(selector) &&
          !/[ >+~]/.test(selector))) {
        const declarations = definitions.get(decl.prop) || [];
        declarations.push(decl);
        definitions.set(decl.prop, declarations);
      } else {
        for (const name of references(decl.value)) live.add(name);
      }
    });
  }
  // A Set iterator also visits dependencies discovered while walking it.
  for (const name of live) {
    for (const decl of definitions.get(name) || []) {
      for (const dependency of references(decl.value)) live.add(dependency);
    }
  }
  for (const [name, declarations] of definitions) {
    if (!live.has(name)) for (const decl of declarations) decl.remove();
  }
  for (const css of Object.values(bundles)) {
    css.walkRules(rule => { if (!rule.nodes.length) rule.remove(); });
    css.walkAtRules('media', rule => { if (!rule.nodes?.length) rule.remove(); });
  }
}

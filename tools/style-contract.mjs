import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import postcss from 'postcss';

const explicitLight = ':root[data-bs-theme=light]';
const explicitDark = ':root[data-bs-theme=dark]';
const systemRoot = ':root:not([data-bs-theme])';
const rootSelector = /^(?::root(?:\[data-bs-theme(?:=[\w"'-]+)?\]|:not\(\[data-bs-theme\]\))?|\[data-bs-theme(?:=[\w"'-]+)?\])$/;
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
  return rule.nodes.some(node => node.type === 'decl' && node.prop.startsWith('--')) &&
    rule.nodes.every(node => node.type === 'decl' && (node.prop.startsWith('--') || node.prop === 'color-scheme'));
}

export function normalizePalettes(upstream, ownedTheme, ownedCode) {
  const light = new Set();
  const dark = new Set();
  for (const rule of ownedTheme.nodes) {
    if (rule.type !== 'rule') continue;
    const properties = rule.selector.includes('"dark"') ? dark : light;
    rule.walkDecls(/^(?:--|color-scheme$)/, decl => properties.add(decl.prop));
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

export function removeOverriddenShellRules(upstream) {
  upstream.walkRules(rule => {
    // journal.css owns these properties at every viewport width.
    if (rule.selector === '#topbar-wrapper') {
      rule.walkDecls(/^(?:height|background-color)$/, decl => decl.remove());
    } else if (rule.selector === 'search') {
      rule.walkDecls(/^(?:width|max-width|margin-right|border|border-radius|background|padding)$/, decl => decl.remove());
    } else return;
    if (!rule.nodes.length) rule.remove();
  });
}

export function compactIcon(rule) {
  rule.walkDecls('--bo-icon', decl => {
    const match = decl.value.match(/^url\("data:image\/svg\+xml,(.+)"\)$/);
    if (!match) return;
    const svg = decodeURIComponent(match[1]).replaceAll('"', "'").replace(/[%#<>]/g, encodeURIComponent);
    decl.value = `url("data:image/svg+xml,${svg}")`;
  });
}

export function partitionRootVariables(bundles, externalSources) {
  const roots = [];
  const commonUses = new Set();
  const routeUses = Object.fromEntries(Object.keys(bundles).map(name => [name, new Set()]));
  const references = value => value.match(/--[\w-]+/g) || [];
  for (const source of externalSources) {
    for (const name of references(source)) commonUses.add(name);
  }
  bundles.common.walkRules(rule => {
    if (rule.selectors.every(selector => rootSelector.test(selector))) roots.push(rule);
  });
  const rootRules = new Set(roots);
  for (const [bundle, css] of Object.entries(bundles)) {
    css.walkDecls(decl => {
      if (rootRules.has(decl.parent) && decl.prop.startsWith('--')) return;
      for (const name of references(decl.value)) routeUses[bundle].add(name);
    });
  }
  for (const name of commonUses) routeUses.common.add(name);

  const dependencies = new Map();
  for (const rule of roots) {
    rule.walkDecls(/^--/, decl => {
      const names = dependencies.get(decl.prop) || new Set();
      for (const name of references(decl.value)) names.add(name);
      dependencies.set(decl.prop, names);
    });
  }
  for (const uses of Object.values(routeUses)) {
    for (const name of uses) {
      for (const dependency of dependencies.get(name) || []) uses.add(dependency);
    }
  }

  const routePalettes = Object.fromEntries(Object.keys(bundles).filter(name => name !== 'common')
    .map(name => [name, postcss.root()]));
  for (const rule of roots) {
    for (const [name, palette] of Object.entries(routePalettes)) {
      const declarations = rule.nodes.filter(decl => routeUses[name].has(decl.prop) && !routeUses.common.has(decl.prop));
      if (!declarations.length) continue;
      const clone = rule.clone({ nodes: [] }).append(declarations.map(decl => decl.clone()));
      if (rule.parent.type === 'root') palette.append(clone);
      else palette.append(rule.parent.clone({ nodes: [] }).append(clone));
    }
    rule.walkDecls(/^--/, decl => {
      if (!routeUses.common.has(decl.prop)) decl.remove();
    });
    if (!rule.nodes.length) {
      const parent = rule.parent;
      rule.remove();
      if (parent.type === 'atrule' && !parent.nodes.length) parent.remove();
    }
  }
  for (const [name, palette] of Object.entries(routePalettes)) bundles[name].prepend(palette);
}

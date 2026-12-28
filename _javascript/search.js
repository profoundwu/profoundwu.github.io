const normalize = text => text.normalize('NFKC').toLowerCase();
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null;

function* matchesIn(text, pattern) {
  const normalized = text.normalize('NFKC');
  const target = !segmenter && normalized.length !== text.length ? text : normalized;
  let offsets;
  if (target !== text && segmenter) {
    // Keep the displayed glyphs when normalization expands or combines characters.
    offsets = [];
    for (const { segment, index } of segmenter.segment(text)) {
      const range = { start: index, end: index + segment.length };
      for (let i = 0; i < segment.normalize('NFKC').length; i++) offsets.push(range);
    }
  }
  for (const match of target.matchAll(pattern)) {
    const end = match.index + match[0].length;
    yield { start: offsets?.[match.index]?.start ?? match.index, end: offsets?.[end - 1]?.end ?? end };
  }
}

function excerpt(entry, pattern) {
  const match = matchesIn(entry.body, pattern).next().value;
  if (!match) {
    if (matchesIn(entry.title, pattern).next().value || matchesIn(entry.summary, pattern).next().value) {
      return entry.summary;
    }

    const sources = [
      ['分类', entry.categories],
      ['标签', entry.tags]
    ];
    return sources
      .filter(([, value]) => matchesIn(value, pattern).next().value)
      .map(([label, value]) => `${label}：${value}`)
      .join(' · ') || entry.summary;
  }

  const start = Math.max(0, match.start - 30);
  const end = Math.min(entry.body.length, match.end + 55);
  return `${start ? '…' : ''}${entry.body.slice(start, end).trim()}${end < entry.body.length ? '…' : ''}`;
}

function highlight(element, text, pattern) {
  const content = [];
  let offset = 0;
  for (const { start, end } of pattern ? matchesIn(text, pattern) : []) {
    if (end <= offset) continue;
    const mark = document.createElement('mark');
    mark.textContent = text.slice(Math.max(offset, start), end);
    content.push(text.slice(offset, start), mark);
    offset = end;
  }
  content.push(text.slice(offset));
  element.replaceChildren(...content);
}

function initializeArchiveSearch(search, archive) {
  const input = search.querySelector('input');
  const status = search.querySelector('[role="status"]');
  const clear = search.querySelector('[data-search-clear]');
  const retry = search.querySelector('[data-search-retry]');
  const timeline = archive.querySelector('#archive-timeline');
  const groups = Array.from(archive.querySelectorAll('.bo-archive-year'), section => ({
    section,
    rows: Array.from(section.querySelectorAll('li'), row => {
      const link = row.querySelector('a');
      const title = link.querySelector('.bo-archive-link-title');
      return { row, path: link.pathname, title, titleText: title.textContent, snippet: row.querySelector('.bo-archive-snippet') };
    })
  }));
  let index;
  let pending;
  let failed = false;
  let view = 'timeline';

  function render() {
    const query = search.hidden ? '' : normalize(input.value).trim();
    const terms = query.split(/\s+/).sort((a, b) => b.length - a.length);
    const filtering = Boolean(query && index);
    const pattern = filtering ? new RegExp(terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'giu') : null;
    let count = 0;

    for (const { section, rows } of groups) {
      let visible = 0;
      for (const { row, path, title, titleText, snippet } of rows) {
        const entry = index?.get(path);
        const matches = filtering && entry && terms.every(term => entry.text.includes(term));
        row.hidden = filtering && !matches;
        const summary = matches ? excerpt(entry, pattern) : '';
        highlight(title, titleText, matches ? pattern : null);
        highlight(snippet, summary, matches ? pattern : null);
        snippet.hidden = !summary;
        if (!row.hidden) visible++;
      }
      section.hidden = visible === 0;
      count += visible;
    }

    const browsing = view === 'timeline' && !query;
    timeline.hidden = !(browsing || (filtering && count > 0));
    clear.hidden = !input.value;
    retry.hidden = !query || !failed;
    if (!query) status.textContent = '';
    else if (failed) status.textContent = '搜索暂时不可用。';
    else if (!index) status.textContent = '正在加载文章索引…';
    else status.textContent = count ? `找到 ${count} 篇文章` : '没有找到相关文章，试试其他关键词。';
  }

  function loadIndex() {
    if (index || pending) return;
    failed = false;
    render();
    pending = fetch(input.dataset.indexUrl)
      .then(response => {
        if (!response.ok) throw new Error('Search index unavailable');
        return response.json();
      })
      .then(entries => {
        index = new Map(entries.map(entry => [new URL(entry.url, location.href).pathname, {
          ...entry,
          text: normalize([entry.title, entry.categories, entry.tags, entry.summary, entry.body].join('\n'))
        }]));
      })
      .catch(() => { failed = true; })
      .finally(() => {
        pending = undefined;
        render();
      });
  }

  function onInput(event) {
    if (event.isComposing) return;
    if (!search.hidden && input.value.trim() && !index && !pending && !failed) loadIndex();
    else render();
  }

  function clearSearch() {
    input.value = '';
    render();
    input.focus();
  }

  input.addEventListener('focus', loadIndex);
  input.addEventListener('input', onInput);
  input.addEventListener('compositionend', onInput);
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing && input.value) {
      event.preventDefault();
      clearSearch();
    }
  });
  clear.addEventListener('click', clearSearch);
  retry.addEventListener('click', () => {
    loadIndex();
    input.focus();
  });
  const views = archive.querySelector('.bo-archive-views');
  const topics = archive.querySelector('#archive-topics');
  topics.addEventListener('click', event => {
    const toggle = event.target.closest('.bo-archive-topic-toggle');
    if (!toggle) return;
    const expanded = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!expanded));
  });
  const buttons = views.querySelectorAll('button[data-view]');
  views.addEventListener('click', event => {
    const selected = event.target.closest('button[data-view]');
    if (!selected) return;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button === selected));
    view = selected.dataset.view;
    search.hidden = view !== 'search';
    topics.hidden = view !== 'topics';
    render();
    if (view === 'search') input.focus();
  });
  views.hidden = false;
}

const search = document.querySelector('.bo-archive-search');
if (search) initializeArchiveSearch(search, search.closest('.bo-archive'));

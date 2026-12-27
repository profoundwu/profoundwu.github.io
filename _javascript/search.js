const resultMarkup = `<article class="px-1 px-sm-2 px-lg-4 px-xl-0">
  <header>
    <h2><a></a></h2>
    <div class="post-meta d-flex flex-column flex-sm-row text-muted mt-1 mb-1">
      <div class="me-sm-4"><i class="far fa-folder fa-fw"></i></div>
      <div><i class="fa fa-tag fa-fw"></i></div>
    </div>
  </header>
  <p></p>
</article>`;

const loading = '<p class="bo-search-status" role="status">正在加载文章索引…</p>';
const unavailable = '<p class="bo-search-status" role="status">搜索暂时不可用。<button type="button" class="bo-search-reset" data-search-retry>重新加载</button></p>';
const noResults = '<div class="bo-search-status"><p role="status">没有找到相关文章，试试其他关键词。</p><button type="button" class="bo-search-reset" data-search-clear>清空搜索</button></div>';

const searchableFields = ['title', 'categories', 'tags', 'summary'];

function renderResult(template, entry) {
  const article = template.content.firstElementChild.cloneNode(true);
  const link = article.querySelector('a');
  link.href = entry.url;
  link.textContent = entry.title;
  article.querySelector('p').textContent = entry.summary;
  const metadata = article.querySelector('.post-meta');
  for (const [element, value] of [[metadata.firstElementChild, entry.categories], [metadata.lastElementChild, entry.tags]]) {
    if (value) element.append(value);
    else element.remove();
  }
  return article;
}

export function initializeSearch() {
  const input = document.getElementById('search-input');
  const search = document.getElementById('search');
  const trigger = document.getElementById('search-trigger');
  const cancel = document.getElementById('search-cancel');
  const wrapper = document.getElementById('search-result-wrapper');
  const results = document.getElementById('search-results');
  if (!input || !search || !trigger || !cancel || !wrapper || !results) return;

  const hints = document.getElementById('search-hints');
  const rows = document.querySelectorAll('.bo-content-row, .bo-footer-row');
  const controls = [trigger, document.getElementById('sidebar-trigger'), document.getElementById('topbar-title')];
  const mobile = matchMedia('(max-width: 991px)');
  let expanded = false;
  let index;
  let pending;
  let failed = false;
  let template;

  function render() {
    const query = input.value.trim().toLowerCase();
    const visible = expanded || Boolean(query);
    controls.forEach(control => control?.classList.toggle('d-none', expanded));
    search.classList.toggle('d-flex', expanded);
    cancel.classList.toggle('d-block', expanded);
    wrapper.classList.toggle('d-none', !visible);
    rows.forEach(row => row.classList.toggle('d-none', visible));
    hints?.classList.toggle('d-none', Boolean(query));

    if (!query) results.replaceChildren();
    else if (!index) results.innerHTML = failed ? unavailable : loading;
    else {
      const terms = query.split(/\s+/);
      const matches = index.filter(({ fields }) => fields.some(field => terms.every(term => field.includes(term)))).slice(0, 10);
      if (!matches.length) {
        results.innerHTML = noResults;
        return;
      }
      template ||= document.createElement('template');
      if (!template.content.firstElementChild) template.innerHTML = resultMarkup;
      results.replaceChildren(...matches.map(({ entry }) => renderResult(template, entry)));
    }
  }

  function loadIndex() {
    if (index || pending) return;
    failed = false;
    results.setAttribute('aria-busy', 'true');
    render();
    pending = fetch(input.dataset.indexUrl)
      .then(response => {
        if (!response.ok) throw new Error('Search index unavailable');
        return response.json();
      })
      .then(entries => {
        index = entries.map(entry => ({ entry, fields: searchableFields.map(field => entry[field].toLowerCase()) }));
      })
      .catch(() => { failed = true; })
      .finally(() => {
        pending = undefined;
        results.setAttribute('aria-busy', 'false');
        render();
      });
  }

  trigger.addEventListener('click', () => {
    expanded = true;
    render();
    input.focus();
  });
  cancel.addEventListener('click', () => {
    expanded = false;
    input.value = '';
    render();
    trigger.focus();
  });
  input.addEventListener('input', () => {
    if (input.value.trim() && !index && !pending && !failed) loadIndex();
    else render();
  });
  input.addEventListener('focus', () => {
    search.classList.add('input-focus');
    loadIndex();
  });
  input.addEventListener('blur', () => search.classList.remove('input-focus'));
  mobile.addEventListener('change', () => {
    expanded = false;
    render();
  });
  results.addEventListener('click', event => {
    if (event.target.closest('[data-search-clear]')) {
      input.value = '';
      render();
      input.focus();
    } else if (event.target.closest('[data-search-retry]')) {
      input.focus();
      loadIndex();
    }
  });
  if (document.activeElement === input || input.value.trim()) loadIndex();
}

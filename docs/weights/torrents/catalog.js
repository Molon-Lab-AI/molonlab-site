const byId = id => document.getElementById(id);
const query = byId('query');
const source = byId('source');
const publisher = byId('publisher');
const facets = ['family', 'task', 'format', 'license'].map(byId);
const sort = byId('sort');
const controls = [query, publisher, source, ...facets, sort];
const statusLine = byId('status');
const filters = document.querySelectorAll('[data-filter]');
const pages = document.querySelector('nav');
const pageSize = 40;
const number = new Intl.NumberFormat('en-US');
const sizeNumber = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
let catalog;
let matches = [];
let page = 0;
let filter = 'all';

function size(bytes) {
  if (bytes == null) return '—';
  const unit = Math.min(4, Math.floor(Math.log10(Math.max(1, bytes)) / 3));
  return sizeNumber.format(bytes / 1000 ** unit) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][unit];
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(label, href) {
  const anchor = element('a', label);
  anchor.href = href;
  return anchor;
}

function renderRow(item) {
  const row = element('article', '', 'grid');
  const model = element('details', '', 'model');
  const title = element('summary', item.name.slice(item.name.indexOf('/') + 1));
  const owner = item.name.split('/')[0];
  title.append(element('small', [owner, item.format, item.task].filter(Boolean).join(' · ')));
  model.append(title, element('code', item.infohash));
  if (item.family) model.append(element('p', 'Family: ' + item.family));
  if (item.observed) model.append(element('p', 'Seeds observed ' + item.observed));
  for (const [name, url] of Object.entries(item.sources)) {
    model.append(link(name + ' ↗', url));
  }
  if (item.upstream) model.append(link('Hugging Face revision ↗', item.upstream));
  if (item.upstreamMatch) model.append(element('p', 'AI Seedbank reports a full upstream match.'));
  if (item.torrent) model.append(link('Download .torrent', item.torrent));

  const actions = element('div', '', 'actions');
  const copy = element('button', 'Copy');
  copy.setAttribute('aria-label', 'Copy magnet for ' + item.name);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(item.magnet);
      copy.textContent = 'Copied';
      setTimeout(() => { copy.textContent = 'Copy'; }, 1800);
    } catch {
      window.prompt('Copy the magnet link', item.magnet);
    }
  };
  actions.append(link('Magnet ↗', item.magnet), copy);
  const seeds = element('span', item.seeds ?? '—', 'seeds');
  if (item.seeds > 0) seeds.classList.add('active');
  seeds.setAttribute('aria-label', 'Reported seeds: ' + (item.seeds ?? 'unknown'));
  row.append(model, element('span', size(item.bytes)), seeds,
    element('span', item.license || 'Unknown'), actions);
  return row;
}

function saveView() {
  const params = new URLSearchParams();
  for (const control of controls) {
    if (control.value && !(control === sort && sort.value === 'seeds')) {
      params.set(control.id, control.value);
    }
  }
  if (filter !== 'all') params.set('seeds', filter);
  if (page) params.set('page', page + 1);
  const search = params.size ? '?' + params : '';
  if (search !== location.search) history.replaceState(null, '', location.pathname + search);
}

function renderPage() {
  saveView();
  const start = page * pageSize;
  const rows = matches.slice(start, start + pageSize);
  byId('results').replaceChildren(...rows.map(renderRow));
  statusLine.textContent = rows.length
    ? number.format(start + 1) + '–' + number.format(start + rows.length) + ' of ' + number.format(matches.length) + ' torrents'
    : 'No matching torrents. Try a different search or reset the filters.';
  pages.hidden = matches.length <= pageSize;
  byId('page').textContent = 'Page ' + (page + 1) + ' of ' + Math.ceil(matches.length / pageSize);
  byId('prev').disabled = page === 0;
  byId('next').disabled = start + pageSize >= matches.length;
}

function compare(a, b) {
  if (sort.value === 'name') return a.name.localeCompare(b.name);
  const field = ['small', 'large'].includes(sort.value) ? 'bytes' : 'seeds';
  // Missing measurements belong at the end in either direction.
  if (a[field] == null || b[field] == null) return (a[field] == null) - (b[field] == null);
  const direction = ['small', 'fewest'].includes(sort.value) ? 1 : -1;
  return direction * (a[field] - b[field]);
}

function normalize(value) {
  return value.toLowerCase().replace(/[-_.\s/]+/g, '');
}

function update(requestedPage = 0) {
  for (const button of filters) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
  }
  if (!catalog) return;
  const terms = query.value.trim().split(/\s+/).map(normalize);
  const owner = publisher.value.trim().toLowerCase();
  const active = facets.filter(control => control.value);
  matches = catalog.filter(item => {
    if (filter === 'unknown' && item.seeds != null) return false;
    if (filter === 'zero' && item.seeds !== 0) return false;
    if (filter === 'seeded' && !(item.seeds > 0)) return false;
    if (owner && !item.owner.includes(owner)) return false;
    if (active.some(control => (item[control.id] || 'Unknown') !== control.value)) return false;
    if (source.value === 'matched') {
      if (!item.upstreamMatch) return false;
    } else if (source.value && !item.sources[source.value]) return false;
    return terms.every(term => item.search.includes(term));
  });
  matches.sort(compare);
  const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  page = Math.min(requestedPage, lastPage);
  renderPage();
}

let publishers = [];
function suggestPublishers() {
  const term = publisher.value.trim().toLowerCase();
  const suggestions = publishers.filter(([name]) => name.toLowerCase().includes(term)).slice(0, 30);
  byId('publishers').replaceChildren(...suggestions.map(([name, count]) => new Option(number.format(count), name)));
}
publisher.addEventListener('input', suggestPublishers);

for (const button of filters) {
  button.onclick = () => {
    filter = button.dataset.filter;
    update();
  };
}
for (const control of controls) control.oninput = () => update();
byId('reset').onclick = () => {
  for (const control of controls) control.value = '';
  sort.value = 'seeds';
  filter = 'all';
  suggestPublishers();
  update();
  query.focus();
};

function move(delta) {
  page += delta;
  renderPage();
  statusLine.scrollIntoView({ block: 'start' });
}
byId('prev').onclick = () => move(-1);
byId('next').onclick = () => move(1);

async function loadCatalog() {
  const response = await fetch('snapshot.json');
  if (!response.ok) throw new Error('Snapshot unavailable');
  const snapshot = await response.json();
  catalog = snapshot.torrents;
  const owners = new Map();
  for (const item of catalog) {
    const name = item.name.split('/')[0];
    item.owner = name.toLowerCase();
    owners.set(name, (owners.get(name) || 0) + 1);
    item.search = [item.name, item.infohash, item.family, item.task, item.format, item.license,
      ...Object.keys(item.sources)].filter(Boolean).map(normalize).join(' ');
  }
  publishers = [...owners].sort((a, b) => b[1] - a[1]);
  for (const control of facets) {
    const counts = new Map();
    for (const item of catalog) {
      const value = item[control.id] || 'Unknown';
      counts.set(value, (counts.get(value) || 0) + 1);
    }
    for (const [name, count] of [...counts].sort((a, b) => b[1] - a[1])) {
      control.add(new Option(name + ' (' + number.format(count) + ')', name));
    }
  }

  const params = new URLSearchParams(location.search);
  for (const control of controls) {
    const value = params.get(control.id);
    if (!value || (control !== sort && control.value)) continue;
    if (control.options && ![...control.options].some(option => option.value === value)) continue;
    control.value = value;
  }
  if ([...filters].some(button => button.dataset.filter === params.get('seeds'))) {
    filter = params.get('seeds');
  }
  suggestPublishers();
  const requestedPage = Number(params.get('page'));
  update(Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage - 1 : 0);
}

loadCatalog().catch(() => {
  statusLine.textContent = 'Could not load the snapshot. Reload the page or download the JSON.';
});

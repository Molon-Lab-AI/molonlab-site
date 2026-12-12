const filters = document.querySelector('#filters');
const query = document.querySelector('#query');
const variant = document.querySelector('#variant');
const access = document.querySelector('#access');
const feature = document.querySelector('#feature');
const selectors = [variant, access, feature];
const results = document.querySelector('#providers');
const statusLine = document.querySelector('#status');
const feedback = document.querySelector('#feedback');
const template = document.querySelector('#entry');
const pageSize = 8;
const dollars = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 });
let providers = [];
let toastTimer;

function price(rate) {
  return rate == null ? '—' : '$' + dollars.format(rate);
}

function normalize(text) {
  return text.toLowerCase().replace(/[\s./_-]+/g, '');
}

async function copy(value, label) {
  try {
    await navigator.clipboard.writeText(value);
    feedback.textContent = label + ' copied';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { feedback.textContent = ''; }, 2000);
  } catch {
    window.prompt('Copy ' + label, value);
  }
}

function modelRow(model) {
  const row = document.createElement('div');
  row.className = 'model-row';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = model.id;
  button.title = 'Copy ' + model.id;
  button.addEventListener('click', () => copy(model.id, 'model id'));
  const name = document.createElement('div');
  name.append(button);
  if (model.labels || model.sourceUrl) {
    const note = document.createElement('small');
    if (model.labels) note.append(model.labels.join(' · ') + ' — ');
    const source = model.labelSource || (model.sourceUrl ? 'model page' : 'model ID');
    if (model.sourceUrl) {
      const link = document.createElement('a');
      link.href = model.sourceUrl;
      link.textContent = source + ' ↗';
      note.append(link);
    } else {
      note.append(source);
    }
    name.append(note);
  }
  row.append(name);
  for (const rate of [model.input, model.output]) {
    const cell = document.createElement('span');
    cell.textContent = price(rate);
    row.append(cell);
  }
  return row;
}

function showModels(entry, models) {
  const list = entry.querySelector('.models');
  const pager = entry.querySelector('.pagination');
  const previous = pager.querySelector('.prev');
  const next = pager.querySelector('.next');
  pager.hidden = models.length <= pageSize;

  function draw(start) {
    const slice = models.slice(start, start + pageSize);
    list.replaceChildren(...slice.map(modelRow));
    previous.disabled = start === 0;
    next.disabled = start + pageSize >= models.length;
    pager.querySelector('span').textContent = (start + 1) + '–' + (start + slice.length) + ' of ' + models.length;
    previous.onclick = () => draw(start - pageSize);
    next.onclick = () => draw(start + pageSize);
  }
  draw(0);
}

function providerEntry(provider, models) {
  const entry = template.content.firstElementChild.cloneNode(true);
  const set = (selector, value) => { entry.querySelector(selector).textContent = value; };
  const fromDocs = provider.modelsHttpStatus === 401;
  const noun = fromDocs ? 'example' : 'model';
  set('strong', provider.name);
  set('.count', models.length + ' ' + noun + (models.length === 1 ? '' : 's'));
  set('.access span', provider.access);
  const attributes = [...provider.networks, ...provider.features];
  if (provider.streaming === true) attributes.push('streaming');
  if (provider.streaming === false) attributes.push('non-streaming');
  if (provider.streaming === null) attributes.push('streaming unknown');
  if (provider.accessNote) attributes.push(provider.accessNote);
  set('.access small', attributes.join(' · '));
  set('.handling', provider.handling);
  const example = models[0];
  set('.example code', example.id);
  set('.example small', price(example.input) + ' / ' + price(example.output));
  set('.variants', (example.labels || []).join(' · '));
  set('.endpoint code', provider.baseUrl);
  entry.querySelector('.endpoint button').onclick = () => copy(provider.baseUrl, 'base url');
  set('.terms', provider.terms);
  set('.price-note', provider.priceNote);
  set('.check', fromDocs
    ? 'Model list required credentials (401). Examples from published provider materials.'
    : 'Model list responded (200). This snapshot covers selected chat models.');

  const links = { 'API docs': provider.docs, 'privacy details': provider.privacySource, ...provider.links };
  if (!fromDocs) links['model list'] = provider.modelsUrl;
  for (const [name, url] of Object.entries(links)) {
    const link = document.createElement('a');
    link.textContent = name + ' ↗';
    link.href = url;
    entry.querySelector('.links').append(link);
  }
  showModels(entry, models);
  return entry;
}

function matchesFilters(provider) {
  if (access.value === 'wallet' && !provider.networks.length) return false;
  if (access.value && access.value !== 'wallet' && provider.access !== access.value) return false;
  if (feature.value === 'streaming') return provider.streaming === true;
  return !feature.value || provider.features.includes(feature.value);
}

function matchesVariant(labels) {
  if (!variant.value) return true;
  if (variant.value === 'either') return labels.length > 0;
  if (variant.value === 'unlabeled') return labels.length === 0;
  return labels.includes(variant.value);
}

function render() {
  const terms = query.value.trim().split(/\s+/).map(normalize).filter(Boolean);
  const entries = [];
  let total = 0;
  for (const provider of providers) {
    if (!matchesFilters(provider)) continue;
    const fields = [provider.name, provider.access, ...provider.networks, ...provider.features].map(normalize);
    // Remaining terms must match the same model's ID or labels.
    const modelTerms = terms.filter(term => !fields.some(field => field.includes(term)));
    const models = provider.models.filter(model => {
      if (feature.value === 'free route' && !model.freeRoute) return false;
      const labels = model.labels || [];
      if (!matchesVariant(labels)) return false;
      const id = normalize(model.id);
      return modelTerms.every(term => id.includes(term) || labels.some(label => label.includes(term)));
    });
    if (!models.length) continue;
    total += models.length;
    const entry = providerEntry(provider, models);
    if (normalize(query.value) === normalize(provider.name)) entries.unshift(entry);
    else entries.push(entry);
  }
  results.replaceChildren(...entries);
  statusLine.textContent = entries.length
    ? entries.length + (entries.length === 1 ? ' provider' : ' providers') + ' · ' +
      total.toLocaleString('en-US') + (total === 1 ? ' listing' : ' listings')
    : 'No matches. Try fewer terms or reset the filters.';
}

function restoreFilters() {
  const params = new URLSearchParams(location.hash.slice(1));
  for (const control of selectors) {
    const value = params.get(control.id);
    control.value = [...control.options].some(option => option.value === value) ? value : '';
  }
  query.value = params.get('q') || '';
  render();
}

async function load() {
  const response = await fetch('providers.json');
  if (!response.ok) throw new Error('Snapshot unavailable');
  providers = (await response.json()).providers;
  filters.addEventListener('input', update);
  filters.addEventListener('reset', () => requestAnimationFrame(update));
  window.addEventListener('hashchange', restoreFilters);
  restoreFilters();
}

function update() {
  const params = new URLSearchParams();
  if (query.value) params.set('q', query.value);
  for (const control of selectors) {
    if (control.value) params.set(control.id, control.value);
  }
  // Fragment filters stay in the browser, including when sharing a filtered link.
  history.replaceState(null, '', location.pathname + (params.size ? '#' + params : ''));
  render();
}

filters.addEventListener('submit', event => event.preventDefault());
load().catch(() => {
  statusLine.textContent = 'Could not load the provider list. Reload or download the JSON.';
});

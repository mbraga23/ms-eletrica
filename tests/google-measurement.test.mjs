import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const modules = ['js/lead-attribution.js', 'js/google-measurement.js'].map(read);
const GA = 'G-BWRLT4XG1J';
const ADS = 'AW-17634662738';
const CONVERSION = ADS + '/ozZCCO7E2ewcENKy7thB';
const CHOICE = 'ms-google-measurement-choice-v1';
const CLEAN_PAGE = 'https://mseletricaetech.com.br/wallbox/';

function fixture({ serialized = null, privacyPage = false } = {}) {
  const session = new Map();
  if (serialized !== null) session.set(CHOICE, serialized);
  function element(tag) {
    return {
      tag, children: [], attrs: {}, dataset: {}, style: {},
      appendChild(child) { this.children.push(child); return child; },
      append(...children) { this.children.push(...children); },
      prepend(child) { this.children.unshift(child); },
      before(value) { this.beforeNode = value; },
      setAttribute(key, value) { this.attrs[key] = value; },
      addEventListener(name, fn) { this[name] = fn; },
      focus() {}, checked: false, hidden: false,
    };
  }
  const created = [], loaded = [], cookieWrites = [];
  const preferences = privacyPage ? element('section') : null;
  const footer = element('footer');
  const doc = {
    readyState: 'complete',
    body: element('body'),
    referrer: 'https://google.example/search?q=private_query&contact=person@example.test',
    head: { appendChild(node) { loaded.push(node); } },
    querySelector(selector) {
      if (selector === '#preferencias-de-medicao') return preferences;
      return selector === 'footer' ? footer : null;
    },
    getElementById(id) { return id === 'preferencias-de-medicao' ? preferences : null; },
    createElement(tag) {
      const node = element(tag);
      created.push(node);
      return node;
    },
    get cookie() { return '_ga=legacy; _gcl_aw=legacy; keep=1'; },
    set cookie(value) { cookieWrites.push(value); },
  };
  const address = privacyPage ? 'https://mseletricaetech.com.br/privacidade/' : CLEAN_PAGE;
  let reloads = 0;
  const location = new URL(address + '?utm_source=google&utm_campaign=pesquisa_wallbox_rmbh_2026_09&gclid=synthetic_id&name=person@example.test#fragment');
  location.reload = () => { reloads++; };
  const window = {
    document: doc, location,
    addEventListener(name, fn) { this[name] = fn; },
    sessionStorage: {
      getItem: key => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, value),
      removeItem: key => session.delete(key),
    },
  };
  for (const script of modules) vm.runInNewContext(script, { window, URL, URLSearchParams, Date });
  return {
    window, loaded, session, cookieWrites, created, preferences,
    get reloads() { return reloads; },
    action(label) {
      const button = created.find(node => node.tag === 'button' && node.textContent === label);
      assert.ok(button, label);
      button.click();
    },
    choices(analytics, ads) {
      const [a, b] = created.filter(node => node.tag === 'input');
      a.checked = analytics;
      b.checked = ads;
    },
    queue: () => JSON.parse(JSON.stringify((window.dataLayer ?? []).map(entry => Array.from(entry)))),
  };
}

function destinationConfig(queue) {
  return queue.filter(entry => entry[0] === 'config');
}

function assertNoPrivateContext(queue) {
  assert.doesNotMatch(JSON.stringify(queue), /person@example\.test|private_query|#fragment|private_phone|internal_lead/);
}

test('sem escolha, inicializa GA4 e Ads com cookies permitidos, personalização negada e sinais filtrados', () => {
  const f = fixture();
  assert.deepEqual(f.loaded.map(node => node.src), ['https://www.googletagmanager.com/gtag/js?id=' + GA]);
  assert.equal(f.window.MSGoogleMeasurement.canTrack('analytics'), true);
  assert.equal(f.window.MSGoogleMeasurement.canTrack('ads'), true);
  assert.equal(f.window['ga-disable-' + GA], false);
  assert.equal(f.session.has(CHOICE), false);
  assert.equal(f.session.has('ms-wallbox-attribution-v1'), false);

  assert.equal(f.window.gtag('event', 'wallbox_form_submit', {
    method: 'formulario', lead_id: 'internal_lead', phone: 'private_phone',
    page_location: CLEAN_PAGE + '?name=person@example.test',
  }), true);
  assert.equal(f.window.gtag('event', 'conversion', { send_to: CONVERSION }), true);
  assert.equal(f.window.gtag('event', 'conversion', { send_to: 'AW-unknown/label' }), false);
  assert.equal(f.window.gtag('event', 'unknown_event'), false);
  assert.equal(f.window.gtag('config', 'AW-unknown'), false);

  const queue = f.queue();
  assert.deepEqual(queue[0], ['consent', 'default', {
    analytics_storage: 'granted', ad_storage: 'granted',
    ad_user_data: 'granted', ad_personalization: 'denied',
  }]);
  const configurations = destinationConfig(queue);
  assert.deepEqual(configurations.map(entry => entry[1]), [GA, ADS]);
  for (const entry of configurations) {
    assert.equal(
      entry[2].page_location,
      CLEAN_PAGE + '?utm_source=google&utm_campaign=pesquisa_wallbox_rmbh_2026_09&gclid=synthetic_id'
    );
    assert.equal(entry[2].page_referrer, 'https://google.example');
    assert.equal(entry[2].ignore_referrer, undefined);
    assert.equal(entry[2].allow_ad_personalization_signals, false);
    if (entry[1] === GA) assert.equal(entry[2].allow_google_signals, false);
  }
  assert.deepEqual(queue.filter(entry => entry[0] === 'event'), [
    ['event', 'wallbox_form_submit', { send_to: GA, page_location: CLEAN_PAGE, method: 'formulario' }],
    ['event', 'conversion', { send_to: CONVERSION, page_location: CLEAN_PAGE }],
  ]);
  assertNoPrivateContext(queue);
});

test('páginas com medição exibem apenas o link para o aviso de privacidade no rodapé', () => {
  const f = fixture();
  const link = f.created.find(node => node.tag === 'a' && node.href === '/privacidade/');
  assert.equal(link?.textContent, 'Aviso de privacidade');
  assert.equal(f.created.some(node => node.tag === 'input' || node.tag === 'button'), false);
});

test('escolha anterior de recusa não baixa o SDK nem registra novos eventos', () => {
  const f = fixture({ serialized: JSON.stringify({ analytics: false, ads: false }) });
  assert.deepEqual(f.loaded, []);
  assert.deepEqual(f.queue(), []);
  assert.equal(f.window['ga-disable-' + GA], true);
  assert.equal(f.window.gtag('event', 'wallbox_form_submit'), false);
  assert.equal(f.window.gtag('event', 'conversion', { send_to: CONVERSION }), false);
});

test('escolha só de Analytics ativa apenas GA4 e mantém UTMs sem click IDs', () => {
  const f = fixture({ serialized: JSON.stringify({ analytics: true, ads: false }) });
  assert.deepEqual(f.loaded.map(node => node.src), ['https://www.googletagmanager.com/gtag/js?id=' + GA]);
  assert.equal(f.window.gtag('event', 'wallbox_form_submit', { method: 'formulario' }), true);
  assert.equal(f.window.gtag('event', 'conversion', { send_to: CONVERSION }), false);
  const queue = f.queue();
  assert.deepEqual(queue[0], ['consent', 'default', {
    analytics_storage: 'granted', ad_storage: 'denied',
    ad_user_data: 'denied', ad_personalization: 'denied',
  }]);
  const configs = destinationConfig(queue);
  assert.deepEqual(configs.map(entry => entry[1]), [GA]);
  assert.equal(configs[0][2].page_location, CLEAN_PAGE + '?utm_source=google&utm_campaign=pesquisa_wallbox_rmbh_2026_09');
  assert.ok(f.cookieWrites.some(value => value.startsWith('_gcl_aw=;')));
  assertNoPrivateContext(queue);
});

test('escolha só de Ads ativa conversão com ad_user_data concedido e mantém click IDs sem UTMs', () => {
  const f = fixture({ serialized: JSON.stringify({ analytics: false, ads: true }) });
  assert.deepEqual(f.loaded.map(node => node.src), ['https://www.googletagmanager.com/gtag/js?id=' + ADS]);
  assert.equal(f.window['ga-disable-' + GA], true);
  assert.equal(f.window.gtag('event', 'wallbox_form_submit'), false);
  assert.equal(f.window.gtag('event', 'conversion', { send_to: 'AW-unknown/label' }), false);
  assert.equal(f.window.gtag('event', 'conversion', { send_to: CONVERSION }), true);
  const queue = f.queue();
  assert.deepEqual(queue[0], ['consent', 'default', {
    analytics_storage: 'denied', ad_storage: 'granted',
    ad_user_data: 'granted', ad_personalization: 'denied',
  }]);
  const configs = destinationConfig(queue);
  assert.deepEqual(configs.map(entry => entry[1]), [ADS]);
  assert.equal(configs[0][2].page_location, CLEAN_PAGE + '?gclid=synthetic_id');
  assert.ok(f.cookieWrites.some(value => value.startsWith('_ga=;')));
  assertNoPrivateContext(queue);
});

test('aviso permite desativar, personalizar e restaurar medição sem carregar o SDK', () => {
  const f = fixture({ privacyPage: true });
  assert.ok(f.preferences.children.length);
  assert.deepEqual(f.created.filter(node => node.tag === 'input').map(node => node.checked), [true, true]);
  assert.deepEqual(f.created.filter(node => node.tag === 'label').map(node => node.children[1]), ['Google Analytics', 'Google Ads']);
  assert.equal(f.session.has(CHOICE), false);

  f.choices(true, false);
  f.action('Salvar preferências');
  assert.deepEqual(JSON.parse(f.session.get(CHOICE)), { analytics: true, ads: false });
  assert.ok(f.cookieWrites.some(value => value.startsWith('_gcl_aw=;')));

  f.cookieWrites.length = 0;
  f.action('Desativar medição');
  assert.deepEqual(JSON.parse(f.session.get(CHOICE)), { analytics: false, ads: false });
  assert.ok(f.cookieWrites.some(value => value.startsWith('_ga=;')));
  assert.ok(f.cookieWrites.some(value => value.startsWith('_gcl_aw=;')));
  assert.ok(f.cookieWrites.every(value => !value.startsWith('keep=')));

  f.action('Restaurar medição padrão');
  assert.equal(f.session.has(CHOICE), false);
  assert.deepEqual(f.created.filter(node => node.tag === 'input').map(node => node.checked), [true, true]);
  assert.deepEqual(f.loaded, []);
  assert.deepEqual(f.queue(), []);
});

test('as páginas instrumentadas carregam o controle local antes do disparo e link de privacidade no formulário abre em nova aba', () => {
  for (const page of ['index.html', 'wallbox/index.html', 'cftv/index.html', 'automacao/index.html', 'contato/index.html', 'iluminacao/index.html']) {
    const html = read(page);
    assert.doesNotMatch(html, /googletagmanager\.com\/gtag\/js/);
    assert.match(html, /<script src="\/js\/lead-consent\.js"><\/script>.*<script src="\/js\/google-measurement\.js"><\/script>/);
  }
  const wallbox = read('wallbox/index.html');
  assert.match(wallbox, /<a href="\/privacidade\/" target="_blank" rel="noopener">Aviso de privacidade<\/a>/);
  const notice = read('privacidade/index.html');
  assert.match(notice, /id="preferencias-de-medicao"/);
  assert.match(notice, /<script[^>]+src="\/js\/google-measurement\.js"[^>]*>/);
});

test('voltar pelo cache após desativar medição bloqueia eventos, limpa cookies e preserva o formulário sem reload', () => {
  const f = fixture();
  f.session.set(CHOICE, JSON.stringify({ analytics: false, ads: false }));
  f.window.pageshow({ persisted: true });
  assert.equal(f.window['ga-disable-' + GA], true);
  assert.equal(f.window.gtag('event', 'wallbox_form_submit'), false);
  assert.equal(f.window.gtag('event', 'conversion', { send_to: CONVERSION }), false);
  assert.equal(f.loaded.length, 1);
  assert.deepEqual(f.queue().findLast(entry => entry[0] === 'consent'), ['consent', 'update', {
    analytics_storage: 'denied', ad_storage: 'denied',
    ad_user_data: 'denied', ad_personalization: 'denied',
  }]);
  assert.ok(f.cookieWrites.some(value => value.startsWith('_ga=;')));
  assert.ok(f.cookieWrites.some(value => value.startsWith('_gcl_aw=;')));
  assert.equal(f.reloads, 0);
});

test('voltar pelo cache após reativar medição em página desativada inicializa tags sem reload', () => {
  const f = fixture({ serialized: JSON.stringify({ analytics: false, ads: false }) });
  assert.equal(f.loaded.length, 0);
  f.session.delete(CHOICE);
  f.window.pageshow({ persisted: true });
  assert.equal(f.loaded.length, 1);
  assert.equal(f.window.gtag('event', 'wallbox_form_submit', { method: 'formulario' }), true);
  assert.equal(f.reloads, 0);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../js/lead-attribution.js', import.meta.url), 'utf8');

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key), values };
}
function page(url, referrer, store) {
  const location = new URL(url);
  const window = { location, document: { referrer }, sessionStorage: store };
  runInNewContext(source, { window, URL, URLSearchParams });
  return window.MSLeadAttribution;
}
const plain = value => JSON.parse(JSON.stringify(value));

test('sem consentimento não captura nem mantém UTMs ou identificadores', () => {
  const store = storage();
  store.setItem('ms-wallbox-attribution-v1', '{"utm":{"utm_source":"antigo"}}');
  const api = page('https://mseletricaetech.com.br/wallbox/?utm_source=google&gclid=teste123', 'https://google.com/', store);
  assert.deepEqual(plain(api.capture(false)), { landing_page:'', entry_referrer_origin:'', referrer_origin:'', utm:{}, click_ids:{} });
  assert.equal(store.values.size, 0);
});

test('sem consentimento, navegação da home para wallbox não preserva dados de anúncio', () => {
  const store = storage();
  const first = page('https://mseletricaetech.com.br/?utm_source=google&utm_medium=cpc&gclid=fake-id', 'https://www.google.com/search?q=privado', store);
  assert.deepEqual(plain(first.capture(false)).utm, {});
  const final = page('https://mseletricaetech.com.br/wallbox/', 'https://mseletricaetech.com.br/', store);
  const result = plain(final.capture(false));
  assert.deepEqual(result.utm, {});
  assert.deepEqual(result.click_ids, {});
  assert.equal(result.entry_referrer_origin, '');
  assert.equal(store.values.size, 0);
});

test('modo consentido simulado preserva campanhas e ID separados na entrada direta', () => {
  const store = storage();
  const api = page('https://mseletricaetech.com.br/wallbox/?utm_source=google&utm_medium=cpc&utm_campaign=Pesquisa%20%7C%20Wallbox%20RMBH&utm_content=criativo&utm_term=wallbox&gclid=fake-click-id', 'https://www.google.com/search?q=privado', store);
  const a = plain(api.capture(true));
  assert.equal(a.landing_page, 'https://mseletricaetech.com.br/wallbox/');
  assert.equal(a.entry_referrer_origin, 'https://www.google.com');
  assert.equal(a.utm.utm_campaign, 'Pesquisa | Wallbox RMBH');
  assert.equal(a.utm.utm_medium, 'cpc');
  assert.equal(a.click_ids.gclid, 'fake-click-id');
  assert.ok(!JSON.stringify(a).includes('privado'));
});

test('navegação home para wallbox conserva entrada e não troca origem por valores vazios', () => {
  const store = storage();
  const initial = page('https://mseletricaetech.com.br/?utm_source=google&utm_medium=cpc&utm_campaign=Pesquisa%20Wallbox&gclid=fake-id', 'https://www.google.com/', store);
  const first = plain(initial.capture(true));
  const final = page('https://mseletricaetech.com.br/wallbox/', 'https://mseletricaetech.com.br/', store);
  assert.deepEqual(plain(final.capture(true)), first);
  assert.equal(first.landing_page, 'https://mseletricaetech.com.br/');
});

test('origem Google parcial pode ser completada por gclid posterior', () => {
  const store = storage();
  page('https://mseletricaetech.com.br/?utm_source=google', 'https://www.google.com/', store).capture(true);
  const next = page('https://mseletricaetech.com.br/wallbox/?gclid=ID_FICTICIO', 'https://mseletricaetech.com.br/', store);
  const result = plain(next.capture(true));
  assert.equal(result.utm.utm_source, 'google');
  assert.equal(result.click_ids.gclid, 'ID_FICTICIO');
  assert.equal(result.landing_page, 'https://mseletricaetech.com.br/');
});

test('campanhas conflitantes não são mescladas na mesma aba', () => {
  const store = storage();
  const first = page('https://mseletricaetech.com.br/?utm_source=google&utm_campaign=Campanha%20A&gclid=ID_A', 'https://www.google.com/', store);
  const before = plain(first.capture(true));
  const next = page('https://mseletricaetech.com.br/wallbox/?utm_source=google&utm_campaign=Campanha%20B&gclid=ID_B', '', store);
  assert.deepEqual(plain(next.capture(true)), before);
});

test('gclid posterior sem âncora não é associado a campanha anterior específica', () => {
  const store = storage();
  const first = page('https://mseletricaetech.com.br/?utm_source=google&utm_campaign=Campanha%20A', '', store);
  const before = plain(first.capture(true));
  const next = page('https://mseletricaetech.com.br/wallbox/?gclid=ID_B', '', store);
  assert.deepEqual(plain(next.capture(true)), before);
});

test('identificador de anúncio posterior não é associado a origem não Google', () => {
  const store = storage();
  const first = page('https://mseletricaetech.com.br/?utm_source=instagram', '', store);
  const before = plain(first.capture(true));
  const next = page('https://mseletricaetech.com.br/wallbox/?gclid=ID_FICTICIO', '', store);
  assert.deepEqual(plain(next.capture(true)), before);
});

test('entrada sem parâmetros não inventa Google Ads', () => {
  const a = plain(page('https://mseletricaetech.com.br/wallbox/', '', storage()).capture(true));
  assert.deepEqual(a.utm, {});
  assert.deepEqual(a.click_ids, {});
  assert.equal(a.entry_referrer_origin, '');
});

test('não guarda e-mail, telefone, URL, fragmento ou query livre nos metadados', () => {
  const a = plain(page('https://mseletricaetech.com.br/wallbox/?utm_source=email%40exemplo.com&utm_campaign=11987654321&utm_content=https%3A%2F%2Fexemplo.com%2Fa&gclid=31999999999#segredo', 'https://rede.example/perfil?nome=Maria', storage()).capture(true));
  assert.deepEqual(a.utm, {});
  assert.deepEqual(a.click_ids, {});
  assert.equal(a.landing_page, 'https://mseletricaetech.com.br/wallbox/');
  assert.equal(a.entry_referrer_origin, 'https://rede.example');
});

test('não armazena telefone com espaços ou pontuação em campo UTM', () => {
  const result = plain(page('https://mseletricaetech.com.br/?utm_term=%2831%29%2098257-3307&utm_campaign=Pesquisa%20Wallbox', '', storage()).capture(true));
  assert.equal(result.utm.utm_term, undefined);
  assert.equal(result.utm.utm_campaign, 'Pesquisa Wallbox');
});

test('negação posterior apaga contexto obtido com autorização', () => {
  const store = storage();
  const api = page('https://mseletricaetech.com.br/?utm_source=google&gclid=fake-id', 'https://google.com/', store);
  api.capture(true);
  assert.equal(store.values.size, 1);
  api.capture(false);
  assert.equal(store.values.size, 0);
});

test('falha de armazenamento não impede formulário', () => {
  const store = { getItem(){throw Error();},setItem(){throw Error();},removeItem(){throw Error();} };
  const a = plain(page('https://mseletricaetech.com.br/wallbox/?utm_source=google', '', store).capture(true));
  assert.equal(a.utm.utm_source, 'google');
});

test('contexto armazenado adulterado é validado novamente antes de enviar',()=>{
 const store=storage();store.setItem('ms-wallbox-attribution-v1',JSON.stringify({landing_page:'https://mseletricaetech.com.br/',entry_referrer_origin:'https://www.google.com/',utm:{utm_campaign:'<script>bad</script>',utm_source:'google'},click_ids:{gclid:'fake-id'},unexpected:'segredo'}));
 const result=plain(page('https://mseletricaetech.com.br/wallbox/','',store).capture(true));
 assert.equal(result.utm.utm_campaign,undefined);assert.equal(result.utm.utm_source,'google');assert.equal(result.unexpected,undefined);
});

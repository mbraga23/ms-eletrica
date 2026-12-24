import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import { onRequestPost } from '../functions/api/wallbox-leads.js';

// Teste em memória: D1, Turnstile, Resend e GA são simulados. Nenhuma rede é usada.
// Consentimento verdadeiro é injetado SOMENTE nestes testes: o produto atual nega.
const collector = readFileSync(new URL('../js/lead-attribution.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../wallbox/index.html', import.meta.url), 'utf8');
const formScript = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map(m => m[1]).find(s => s.includes('wallbox-form-submission-id') && s.includes('wallbox_form_submit'));
assert.ok(formScript);
const origin = 'https://mseletricaetech.com.br';
const oldFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = oldFetch; });

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}
function wrap(db) {
  return { prepare(sql) { let bound; return { bind(...args) { bound = args; return this; }, async first() { return db.prepare(sql).get(...bound) || null; }, async run() { return db.prepare(sql).run(...bound); } }; } };
}
function entry(url, referrer, session, allowed) {
  const window = { location: new URL(url), document: { referrer }, sessionStorage: session };
  vm.runInNewContext(collector, { window, URL, URLSearchParams });
  window.MSLeadAttribution.capture(allowed);
}

async function runFlow({ firstUrl, formUrl, firstReferrer = '', allowed = false, navigate = false }) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../db/wallbox-leads.sql', import.meta.url), 'utf8'));
  const env = { WALLBOX_ATTRIBUTION_ENABLED:'true', WALLBOX_LEADS_DB: wrap(db), TURNSTILE_SECRET_KEY:'fake', TURNSTILE_SITE_KEY:'fake', RATE_LIMIT_SECRET:'test-only-secret', RESEND_API_KEY:'fake', WALLBOX_ALERT_EMAIL:'test@example.com' };
  const emails = [], events = [], submissions = [], pending = [];
  globalThis.fetch = async (url, options) => {
    if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') return Response.json({ success:true, hostname:'mseletricaetech.com.br', action:'wallbox_lead' });
    if (url === 'https://api.resend.com/emails') { emails.push(JSON.parse(options.body)); return new Response(null, { status:200 }); }
    throw new Error('rede externa não permitida no teste');
  };
  const session = storage();
  if (navigate) entry(firstUrl, firstReferrer, session, allowed);
  const id = '11111111-1111-4111-8111-111111111111';
  const handlers = {};
  const fields = Object.fromEntries(Object.entries({ name:'Pessoa Teste', phone:'(31) 99999-9999', city:'Lagoa Santa', vehicle:'', property:'casa', distance:'nao_sei' }).map(([k, value]) => [k, { value, focus() {} }]));
  const button = { disabled:true }, status = { textContent:'Preparando verificação de segurança…' }, success = { hidden:true, focus() {} };
  const form = { elements:fields, hidden:false, querySelector(){ return button; }, addEventListener(type, fn){ if (type === 'submit') handlers.submit = fn; }, reset() {} };
  const elements = { 'wallbox-lead-form':form, 'lead-status':status, 'lead-success':success, 'lead-phone':fields.phone, 'lead-city':fields.city, 'lead-new-request':{ hidden:true, addEventListener() {} }, 'lead-captcha':{ clientWidth:320 }, 'lead-share-whatsapp':{ addEventListener() {} } };
  const doc = { referrer:navigate ? origin+'/' : firstReferrer, getElementById(id){ return elements[id]; }, createElement(){ return {}; }, head:{ appendChild(el){ if (el.onload) el.onload(); } } };
  const ctx = { document:doc, location:new URL(formUrl), sessionStorage:session, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, console, crypto:{ randomUUID:() => id } };
  ctx.window = ctx;
  ctx.gtag = (...args) => events.push(args);
  ctx.turnstile = { render(_element, opts){ queueMicrotask(() => opts.callback('mock-token')); return 'mock-widget'; }, reset() {} };
  ctx.fetch = async (url, opts) => {
    if (url === '/api/wallbox-leads/config') return Response.json({ sitekey:'fake' });
    const payload = JSON.parse(opts.body);
    submissions.push(payload);
    const request = new Request(origin+'/api/wallbox-leads', { method:'POST', headers:{ origin, 'content-type':'application/json', 'cf-connecting-ip':'203.0.113.42' }, body:opts.body });
    return onRequestPost({ request, env, waitUntil:promise => pending.push(promise) });
  };
  vm.runInNewContext(collector, ctx);
  // Simula o futuro ponto de integração de consentimento, nunca ativado em produção.
  if (allowed && !navigate) ctx.MSLeadAttribution.capture(true);
  ctx.MSLeadConsent={allowed:()=>allowed};
  const script=formScript;
  vm.runInNewContext(script, ctx);
  await new Promise(resolve => setImmediate(resolve));
  await handlers.submit({ preventDefault() {} });
  await Promise.all(pending);
  const rows = db.prepare('SELECT city,utm_json,click_ids_json,landing_page,entry_referrer_origin FROM wallbox_leads').all();
  db.close();
  return { rows, emails, events, submissions, success };
}

test('A: Wallbox com campanha e ID fictício chegam ao D1/e-mail quando consentimento é simulado', async () => {
  const url = origin+'/wallbox/?utm_source=google&utm_medium=cpc&utm_campaign=Pesquisa%20%7C%20Wallbox&utm_content=imagem&utm_term=wallbox&gclid=ID_FICTICIO';
  const r = await runFlow({ firstUrl:url, formUrl:url, firstReferrer:'https://www.google.com/search?q=privado', allowed:true });
  assert.equal(r.rows.length,1); assert.equal(r.rows[0].city,'Lagoa Santa');
  assert.equal(JSON.parse(r.rows[0].utm_json).utm_campaign,'Pesquisa | Wallbox');
  assert.equal(JSON.parse(r.rows[0].click_ids_json).gclid,'ID_FICTICIO');
  assert.equal(r.rows[0].landing_page,origin+'/wallbox/');
  assert.match(r.emails[0].text,/(origem declarada por parâmetros|identificador publicitário declarado)/);
  assert.match(r.emails[0].text,/Campanha declarada: Pesquisa \| Wallbox/);
  assert.match(r.emails[0].text,/Cidade: Lagoa Santa/);
  assert.doesNotMatch(r.emails[0].text,/ID_FICTICIO|q=privado/);
});

test('B: visita direta sem parâmetros não é atribuída a Google Ads', async () => {
  const r = await runFlow({ firstUrl:origin+'/wallbox/', formUrl:origin+'/wallbox/', allowed:true });
  assert.equal(r.rows.length,1);
  assert.match(r.emails[0].text,/Origem do contato: Não identificada/);
  assert.match(r.emails[0].text,/Campanha declarada: Não identificada/);
});

test('C: home com campanha preserva entrada até o envio em Wallbox no modo consentido simulado', async () => {
  const r = await runFlow({ firstUrl:origin+'/?utm_source=google&utm_medium=cpc&utm_campaign=Pesquisa%20Wallbox&gclid=ID_FICTICIO', formUrl:origin+'/wallbox/', firstReferrer:'https://www.google.com/', allowed:true, navigate:true });
  assert.equal(r.rows[0].landing_page,origin+'/');
  assert.equal(r.rows[0].entry_referrer_origin,'https://www.google.com');
  assert.equal(JSON.parse(r.rows[0].click_ids_json).gclid,'ID_FICTICIO');
  assert.match(r.emails[0].text,/Campanha declarada: Pesquisa Wallbox/);
  assert.match(r.emails[0].text,/Página do formulário: \/wallbox\//);
});

test('produto atual: campanha na URL não é coletada sem consentimento', async () => {
  const url=origin+'/wallbox/?utm_source=google&utm_medium=cpc&utm_campaign=Pesquisa&gclid=ID_FICTICIO';
  const r = await runFlow({ firstUrl:url, formUrl:url, firstReferrer:'https://www.google.com/', allowed:false });
  assert.equal(r.submissions[0].attribution_consent,false);
  assert.equal(r.rows[0].utm_json,'{}'); assert.equal(r.rows[0].click_ids_json,'{}');
  assert.match(r.emails[0].text,/Origem do contato: Não identificada/);
});

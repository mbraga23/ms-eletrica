import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Executa o script real da página em DOM mínimo, sem chamadas reais ou eventos GA.
const html = readFileSync(new URL('../wallbox/index.html', import.meta.url), 'utf8');
const script = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m => m[1]).find(s => s.includes('wallbox-form-submission-id') && s.includes('wallbox_form_submit'));
assert.ok(script, 'script de envio do formulário encontrado');

async function setup({ status = 201, statuses = [], tracking = 'ok', pending = null, reply = null, storage: stored = null, configFailures = 0, scriptFailures = 0 } = {}) {
  const handlers = {}, storage = stored || new Map(), events = [], requests = [];
  const id = '11111111-1111-4111-8111-111111111111';
  const fields = Object.fromEntries(Object.entries({ name: 'Pessoa Exemplo', phone: '(31) 99999-9999', city: 'Lagoa Santa', vehicle: '', property: '', distance: '' }).map(([k, value]) => [k, { value, focus() {} }]));
  const button = { disabled: true }, statusNode = { textContent: 'Preparando verificação de segurança…', after(node) { this.retry = node; } }, success = { hidden: true, focus() {} }, newRequest = { hidden: true, addEventListener(type, fn) { handlers.newRequest = fn; } };
  const form = { elements: fields, hidden: false, querySelector() { return button; }, addEventListener(type, fn) { if (type === 'submit') handlers.submit = fn; }, reset() {} };
  const elements = { 'wallbox-lead-form': form, 'lead-status': statusNode, 'lead-success': success, 'lead-phone': fields.phone, 'lead-city': fields.city, 'lead-new-request': newRequest, 'lead-captcha': { clientWidth: 320 }, 'lead-share-whatsapp': { addEventListener() {} } };
  const document = {
    referrer: '', getElementById(id) { return elements[id]; },
    createElement() { return { remove() { if (this === statusNode.retry) delete statusNode.retry; } }; },
    head: { appendChild(script) {
      if (scriptFailures > 0) { scriptFailures--; script.onerror(); return; }
      ctx.turnstile = sdk;
      script.onload();
    } },
  };
  const fakeStorage = { getItem(key) { return storage.get(key) || null; }, setItem(key, value) { storage.set(key, value); }, removeItem(key) { storage.delete(key); } };
  const location = { origin: 'https://example.test', pathname: '/wallbox/', search: '' };
  const ctx = { document, location, sessionStorage: fakeStorage, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, crypto: { randomUUID: () => id }, console };
  ctx.window = ctx;
  let challenge;
  const sdk = { render(element, opts) { challenge = opts; queueMicrotask(() => opts.callback('mock-token')); return 'mock-widget'; }, reset() { queueMicrotask(() => challenge.callback('mock-token-renovado')); } };
  if (scriptFailures === 0) ctx.turnstile = sdk;
  if (tracking !== 'missing') ctx.gtag = (...args) => { if (tracking === 'throws') throw new Error('tag indisponível'); events.push(args); };
  ctx.fetch = async (url, opts) => {
    if (url === '/api/wallbox-leads/config') {
      if (configFailures > 0) { configFailures--; return { ok: false }; }
      return { ok: true, async json() { return { sitekey: 'mock' }; } };
    }
    requests.push(JSON.parse(opts.body));
    if (pending) await pending;
    const responseStatus = statuses.length ? statuses.shift() : status;
    return { ok: responseStatus >= 200 && responseStatus < 300, status: responseStatus, async json() { return responseStatus >= 200 && responseStatus < 300 ? (reply || { ok: true, lead_id: id, duplicate: responseStatus === 200 }) : { ok: false }; } };
  };
  vm.runInNewContext(script, ctx);
  await new Promise(resolve => setImmediate(resolve));
  const submit = () => handlers.submit({ preventDefault() {} });
  return { submit, events, requests, storage, statusNode, success, button, id, ctx, fields, get challenge() { return challenge; } };
}

test('uma verificação recuperada libera o orçamento preenchido apenas com o token novo', async () => {
  const app = await setup();
  app.challenge['error-callback']();
  assert.equal(app.button.disabled, true);
  assert.equal(app.statusNode.retry.type, 'button');
  await app.submit();
  assert.equal(app.requests.length, 0);
  app.challenge.callback('token-recuperado');
  assert.equal(app.button.disabled, false);
  assert.equal(app.statusNode.retry, undefined);
  assert.equal(app.statusNode.textContent, '');
  await app.submit();
  assert.equal(app.requests[0].name, 'Pessoa Exemplo');
  assert.equal(app.requests[0].turnstile_token, 'token-recuperado');
});

for (const failedResource of ['configFailures', 'scriptFailures']) {
  test('repete a verificação na mesma página quando falha ' + failedResource, async () => {
    const app = await setup({ [failedResource]: 1 });
    app.fields.city.value = 'Vespasiano';
    await app.submit();
    assert.equal(app.requests.length, 0);
    assert.equal(app.button.disabled, true);
    await app.statusNode.retry.onclick();
    assert.equal(app.button.disabled, false);
    assert.equal(app.statusNode.retry, undefined);
    await app.submit();
    assert.equal(app.requests[0].city, 'Vespasiano');
    assert.equal(app.requests[0].submission_id, app.id);
  });
}

test('todos os campos comerciais ficam travados durante o envio e voltam editáveis após falha', async () => {
  let release;
  const app = await setup({ status: 503, pending: new Promise(resolve => { release = resolve; }) });
  const sending = app.submit();
  assert.ok(Object.values(app.fields).every(field => field.disabled));
  release();
  await sending;
  assert.ok(Object.values(app.fields).every(field => !field.disabled));
  assert.equal(app.fields.phone.value, '(31) 99999-9999');
});

test('falha no servidor não registra evento e sucesso envia somente parâmetros técnicos', async () => {
  const failed = await setup({ status: 503 });
  await failed.submit();
  assert.equal(failed.events.length, 0);
  assert.match(failed.statusNode.textContent, /Não foi possível confirmar/);
  const valid = await setup();
  await valid.submit();
  assert.equal(valid.events.length, 1);
  assert.equal(valid.events[0][0], 'event');
  assert.equal(valid.events[0][1], 'wallbox_form_submit');
  const payload = valid.events[0][2];
  assert.deepEqual(Object.keys(payload).sort(), ['method', 'page_location', 'send_to']);
  assert.equal(JSON.stringify(payload).includes('Pessoa Exemplo'), false);
  assert.equal(JSON.stringify(payload).includes('99999'), false);
});

test('envios simultâneos e resposta idempotente geram apenas uma chamada ao GA', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const app = await setup({ status: 200, pending });
  const first = app.submit();
  await app.submit();
  assert.equal(app.requests.length, 1);
  release(); await first;
  await app.submit();
  assert.equal(app.events.length, 1);
  assert.equal(app.storage.get('wallbox-form-tracked-' + app.id), '1');
});

test('retentativa após falha mantém identificador e só registra quando servidor confirma', async () => {
  const app = await setup({ statuses: [503, 200] });
  await app.submit();
  assert.equal(app.events.length, 0);
  await new Promise(resolve => setImmediate(resolve));
  await app.submit();
  assert.equal(app.requests.length, 2);
  assert.equal(app.requests[0].submission_id, app.requests[1].submission_id);
  assert.equal(app.events.length, 1);
});

for (const tracking of ['missing', 'throws']) {
  test(`não marca evento como enviado quando gtag está ${tracking}`, async () => {
    const app = await setup({ tracking });
    await app.submit();
    assert.equal(app.events.length, 0);
    assert.equal(app.storage.has('wallbox-form-tracked-' + app.id), false);
    assert.equal(app.success.hidden, false);
  });
}

for (const reply of [{ok:true},{ok:true,lead_id:''},{ok:false,lead_id:'id'}]) {
 test('resposta incompleta da API não gera conversão: '+JSON.stringify(reply), async()=>{
  const app=await setup({reply});await app.submit();assert.equal(app.events.length,0);assert.equal(app.success.hidden,true);assert.equal(app.storage.has('wallbox-form-tracked-'+app.id),false);
 });
}
test('ID confirmado pela API é usado para deduplicar, sem enviar ID nem PII ao GA',async()=>{
 const confirmed='22222222-2222-4222-8222-222222222222';const app=await setup({reply:{ok:true,lead_id:confirmed}});await app.submit();
 assert.equal(app.storage.get('wallbox-form-tracked-'+confirmed),'1');assert.equal(JSON.stringify(app.events).includes(confirmed),false);
 await app.submit();assert.equal(app.events.length,1);assert.equal(app.requests.length,1);
});
for(const tracking of ['missing','throws'])test('falha de GA não cria pedido novo após aceite: '+tracking,async()=>{
 const app=await setup({tracking});await app.submit();await app.submit();assert.equal(app.requests.length,1);assert.equal(app.events.length,0);assert.equal(app.success.hidden,false);
});
test('marca persistida evita outro evento para o mesmo ID confirmado em nova execução',async()=>{
 const first=await setup();await first.submit();const second=await setup({storage:first.storage,status:200});await second.submit();assert.equal(second.events.length,0);
});

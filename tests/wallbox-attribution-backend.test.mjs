import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { onRequestPost } from '../functions/api/wallbox-leads.js';
import { notifyWallboxLead } from '../functions/api/wallbox-leads/notify.js';

const origin='https://mseletricaetech.com.br';
let db, env, previousFetch, emails;
const fresh=()=>({submission_id:crypto.randomUUID(),name:'Pessoa Teste',city:'Lagoa Santa',phone:'(31) 99999-9999',vehicle:'',property:'casa',distance:'nao_sei',page:origin+'/wallbox/',referrer_origin:'',utm:{},click_ids:{},turnstile_token:'token-ficticio'});
function adapter(sqlite) { return {prepare(sql){let values;return {bind(...args){values=args;return this;},async first(){return sqlite.prepare(sql).get(...values)||null;},async run(){return sqlite.prepare(sql).run(...values);}};}}; }
async function send(item) {
  const pending=[];
  const request=new Request(origin+'/api/wallbox-leads',{method:'POST',headers:{origin,'content-type':'application/json','cf-connecting-ip':'203.0.113.42'},body:JSON.stringify(item)});
  const response=await onRequestPost({request,env,waitUntil:promise=>pending.push(promise)});
  await Promise.all(pending);
  return {status:response.status,body:await response.json()};
}
beforeEach(()=>{
  db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../db/wallbox-leads.sql',import.meta.url),'utf8'));
  env={WALLBOX_ATTRIBUTION_ENABLED:'true', WALLBOX_LEADS_DB:adapter(db),TURNSTILE_SECRET_KEY:'dummy',TURNSTILE_SITE_KEY:'dummy',RATE_LIMIT_SECRET:'local-test-secret',RESEND_API_KEY:'dummy',WALLBOX_ALERT_EMAIL:'test@example.com'};
  emails=[];previousFetch=globalThis.fetch;
  globalThis.fetch=async (url, options)=>{
    if(url==='https://challenges.cloudflare.com/turnstile/v0/siteverify')return Response.json({success:true,hostname:'mseletricaetech.com.br',action:'wallbox_lead'});
    if(url==='https://api.resend.com/emails'){emails.push(JSON.parse(options.body));return new Response(null,{status:200});}
    throw new Error('unexpected fake endpoint');
  };
});
afterEach(()=>{globalThis.fetch=previousFetch;db.close();});

test('preserva campanha com espaços e barras, separa gclid e descreve o envio no e-mail',async()=>{
  const item={...fresh(),attribution_consent:true,utm:{utm_source:'google',utm_medium:'cpc',utm_campaign:'Pesquisa | Wallbox RMBH | 2026-09',utm_content:'Anúncio (1)',utm_term:'instalação wallbox'},click_ids:{gclid:'CLICK_ID_FICTICIO_123'},landing_page:origin+'/',entry_referrer_origin:'https://www.google.com'};
  const response=await send(item); assert.equal(response.status,201);
  const row=db.prepare('SELECT * FROM wallbox_leads').get();
  assert.deepEqual(JSON.parse(row.utm_json),item.utm); assert.deepEqual(JSON.parse(row.click_ids_json),item.click_ids);
  assert.equal(row.landing_page,origin+'/'); assert.equal(row.entry_referrer_origin,'https://www.google.com');
  assert.equal(emails.length,1); const body=emails[0].text;
  assert.match(body,/(origem declarada por parâmetros|identificador publicitário declarado)/); assert.match(body,/Campanha declarada: Pesquisa \| Wallbox RMBH \| 2026-09/);
  assert.match(body,/Página de entrada: \//); assert.match(body,/Página do formulário: \/wallbox\//); assert.match(body,/Identificadores de clique declarados \(não verificados\): gclid/);
  assert.doesNotMatch(body,/CLICK_ID_FICTICIO_123/); assert.match(body,/Data e horário \(Brasília\):/);
  assert.equal((await send(item)).body.duplicate,true); assert.equal(emails.length,1);
});

test('sem origem não presume Google Ads nem tráfego orgânico',async()=>{
  assert.equal((await send(fresh())).status,201); assert.match(emails[0].text,/Origem do contato: Não identificada/);
  assert.match(emails[0].text,/Campanha declarada: Não identificada/); assert.doesNotMatch(emails[0].text,/(origem declarada por parâmetros|identificador publicitário declarado)/);
});

test('modo sem pop-up salva só código conhecido e preserva primeiro rótulo no retry',async()=>{
  env.WALLBOX_CAMPAIGN_LABEL_ENABLED='true';
  const item={...fresh(),campaign_code:'pesquisa_wallbox_rmbh_2026_09',attribution_consent:true,
    utm:{utm_campaign:'Não deve entrar'},click_ids:{gclid:'ID_FICTICIO'},
    referrer_origin:'https://www.google.com',entry_referrer_origin:'https://www.google.com',landing_page:origin+'/'};
  assert.equal((await send(item)).status,201);
  const initial=db.prepare('SELECT utm_json,click_ids_json,referrer_origin,entry_referrer_origin,landing_page FROM wallbox_leads').get();
  assert.deepEqual(JSON.parse(initial.utm_json),{campaign_code:'pesquisa_wallbox_rmbh_2026_09'});
  assert.equal(initial.click_ids_json,'{}');
  assert.equal(initial.referrer_origin,null);
  assert.equal(initial.entry_referrer_origin,null);
  assert.equal(initial.landing_page,null);
  assert.match(emails[0].text,/Campanha declarada: Pesquisa Wallbox RMBH/);
  assert.match(emails[0].text,/origem declarada, não verificada/);
  assert.doesNotMatch(emails[0].text,/ID_FICTICIO|www\.google\.com|Não deve entrar|Google Ads/);
  delete env.WALLBOX_CAMPAIGN_LABEL_ENABLED;
  assert.equal((await send({...item,campaign_code:undefined})).body.duplicate,true);
  assert.equal(emails.length,1);
  assert.equal(db.prepare('SELECT utm_json FROM wallbox_leads').get().utm_json,initial.utm_json);
});

test('sem flag ou com código desconhecido, o pedido continua e a campanha fica desconhecida',async()=>{
  const known=await send({...fresh(),campaign_code:'pesquisa_wallbox_rmbh_2026_09'});
  assert.equal(known.status,201);
  env.WALLBOX_CAMPAIGN_LABEL_ENABLED='true';
  for(const code of ['campanha-desconhecida','__proto__',{campaign:'pesquisa_wallbox_rmbh_2026_09'}]){
    assert.equal((await send({...fresh(),campaign_code:code})).status,201);
  }
  assert.ok(db.prepare('SELECT utm_json FROM wallbox_leads').all().every(row=>row.utm_json==='{}'));
  assert.ok(emails.every(email=>email.text.includes('Campanha declarada: Não identificada')));
});

for (const flag of [undefined, false, 'true']) {
  test(`sem consentimento afirmativo (${String(flag)}) descarta dados de atribuição, inclusive em páginas antigas`,async()=>{
    const item={...fresh(),referrer_origin:'https://www.google.com',utm:{utm_source:'google',utm_medium:'cpc',utm_campaign:'Pesquisa | Wallbox'},click_ids:{gclid:'ID_FICTICIO'},landing_page:origin+'/',entry_referrer_origin:'https://www.google.com'};
    if(flag!==undefined) item.attribution_consent=flag;
    assert.equal((await send(item)).status,201);
    const row=db.prepare('SELECT utm_json,click_ids_json,referrer_origin,landing_page,entry_referrer_origin FROM wallbox_leads').get();
    assert.equal(row.utm_json,'{}'); assert.equal(row.click_ids_json,'{}'); assert.equal(row.referrer_origin,null); assert.equal(row.landing_page,null); assert.equal(row.entry_referrer_origin,null);
    assert.match(emails[0].text,/Origem do contato: Não identificada/); assert.doesNotMatch(emails[0].text,/ID_FICTICIO|Pesquisa \| Wallbox/);
  });
}

test('gclid sozinho não fabrica nome de campanha',async()=>{
  const item={...fresh(),attribution_consent:true,click_ids:{gclid:'CLICK_ID_FICTICIO_123'}}; assert.equal((await send(item)).status,201);
  assert.match(emails[0].text,/(origem declarada por parâmetros|identificador publicitário declarado)/); assert.match(emails[0].text,/Campanha declarada: Não identificada/);
});

for(const key of ['gbraid','wbraid']) {
  test(`${key} sozinho é sinal declarado, não prova de Google Ads`,async()=>{
    const item={...fresh(),attribution_consent:true,click_ids:{[key]:'ID_FICTICIO_123'}};
    assert.equal((await send(item)).status,201);
    assert.match(emails[0].text,/(origem declarada por parâmetros|identificador publicitário declarado)/);
    assert.match(emails[0].text,/Campanha declarada: Não identificada/);
    assert.ok(emails[0].text.includes('Identificadores de clique declarados (não verificados): '+key));
  });
}

test('tags google/cpc indicam Google Ads mesmo sem identificador de clique',async()=>{
  const item={...fresh(),attribution_consent:true,utm:{utm_source:'google',utm_medium:'cpc',utm_campaign:'Pesquisa | Wallbox'}};
  assert.equal((await send(item)).status,201); assert.match(emails[0].text,/(origem declarada por parâmetros|identificador publicitário declarado)/);
  assert.match(emails[0].text,/Campanha declarada: Pesquisa \| Wallbox/); assert.match(emails[0].text,/Identificadores de clique declarados \(não verificados\): Não identificados/);
});

test('referrer externo é identificado como referência, sem inferir orgânico',async()=>{
  const item={...fresh(),attribution_consent:true,entry_referrer_origin:'https://www.google.com'}; assert.equal((await send(item)).status,201);
  assert.match(emails[0].text,/Origem do contato: Referência: www\.google\.com/); assert.doesNotMatch(emails[0].text,/orgânic/i);
});

test('www do próprio site não é considerado referência externa',async()=>{
  const item={...fresh(),attribution_consent:true,entry_referrer_origin:'https://www.mseletricaetech.com.br'};
  assert.equal((await send(item)).status,201); assert.match(emails[0].text,/Origem do contato: Não identificada/);
});

test('atribuição maliciosa ou URL com dados pessoais é descartada sem bloquear pedido',async()=>{
  const item={...fresh(),attribution_consent:true,utm:{utm_source:'email@example.com',utm_campaign:'Campanha pessoa@example.com',utm_medium:'cpc',utm_term:'32988888888'},click_ids:{gclid:'32988888888'},landing_page:origin+'/wallbox/?nome=Pessoa',entry_referrer_origin:'https://www.google.com/search?q=pessoa'};
  assert.equal((await send(item)).status,201); const row=db.prepare('SELECT utm_json,click_ids_json,landing_page,entry_referrer_origin FROM wallbox_leads').get();
  assert.deepEqual(JSON.parse(row.utm_json),{utm_medium:'cpc'}); assert.deepEqual(JSON.parse(row.click_ids_json),{}); assert.equal(row.landing_page,null); assert.equal(row.entry_referrer_origin,null);
  assert.doesNotMatch(emails[0].text,/pessoa@example.com|32988888888|q=pessoa/i);
});

test('horário mostrado no e-mail usa fuso de Brasília',async()=>{
  const lead={...fresh(),submissionId:crypto.randomUUID(),phone:'31999999999',createdAt:'2026-11-15T13:39:00.000Z'};
  await notifyWallboxLead(env,lead); assert.match(emails[0].text,/Data e horário \(Brasília\): 15\/11\/2026,? 10:39:00/);
});

test('migração acrescenta campos preservando dados de pedidos antigos',()=>{
  const old=new DatabaseSync(':memory:');
  try{
    let schema=readFileSync(new URL('../db/wallbox-leads.sql',import.meta.url),'utf8').replace(/^  landing_page TEXT,\r?\n/m,'').replace(/^  entry_referrer_origin TEXT,\r?\n/m,'');
    old.exec(schema);
    old.prepare('INSERT INTO wallbox_leads (id,created_at,name,whatsapp,source_page,utm_json,click_ids_json,payload_hash) VALUES (?,?,?,?,?,?,?,?)').run('id-anterior','2026-01-01','Teste','31999999999',origin+'/wallbox/','{}','{}','hash');
    old.exec(readFileSync(new URL('../db/migrations/002_wallbox_attribution.sql',import.meta.url),'utf8'));
    const row=old.prepare('SELECT id,landing_page,entry_referrer_origin FROM wallbox_leads').get();
    assert.equal(row.id,'id-anterior'); assert.equal(row.landing_page,null); assert.equal(row.entry_referrer_origin,null);
  }finally{old.close();}
});

test('retentativa de página anterior preserva hash antigo mesmo sem consentimento e com campanha antes descartada',async()=>{
  const item={...fresh(),referrer_origin:'https://www.google.com',utm:{utm_source:'google',utm_campaign:'Pesquisa | Wallbox'},click_ids:{gclid:'ID_FICTICIO'}};
  const legacy=[item.name,'31999999999',item.vehicle,item.property,item.distance,item.page,item.referrer_origin,{utm_source:'google'},item.click_ids,item.city];
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.RATE_LIMIT_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('wallbox-lead:'+JSON.stringify(legacy)));
  const oldHash=Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
  db.prepare('INSERT INTO wallbox_leads (id,created_at,name,whatsapp,source_page,utm_json,click_ids_json,payload_hash) VALUES (?,?,?,?,?,?,?,?)').run(item.submission_id,'2026-11-15T00:00:00Z',item.name,'31999999999',item.page,'{}','{}',oldHash);
  const result=await send(item); assert.equal(result.status,200); assert.equal(result.body.duplicate,true); assert.equal(emails.length,0);
});

test('flag do servidor desativada descarta atribuição mesmo com booleano enviado',async()=>{
 delete env.WALLBOX_ATTRIBUTION_ENABLED;const item={...fresh(),attribution_consent:true,utm:{utm_source:'google',utm_campaign:'Pesquisa | Wallbox'}};
 assert.equal((await send(item)).status,201);assert.equal(db.prepare('SELECT utm_json FROM wallbox_leads').get().utm_json,'{}');
});
test('retentativa após revogar consentimento conserva pedido e não cria conflito por metadados',async()=>{
 const item={...fresh(),attribution_consent:true,utm:{utm_source:'google',utm_campaign:'Pesquisa | Wallbox'}};
 assert.equal((await send(item)).status,201);const result=await send({...item,attribution_consent:false,utm:{},click_ids:{}});
 assert.equal(result.status,200);assert.equal(result.body.duplicate,true);assert.equal(db.prepare('SELECT count(*) n FROM wallbox_leads').get().n,1);assert.equal(emails.length,1);
});
test('UTM com HTML e quebra de linha não injeta conteúdo na notificação',async()=>{
 const item={...fresh(),attribution_consent:true,utm:{utm_source:'google',utm_campaign:'Campanha\nOrigem confirmada: invasor',utm_term:'<img src=x onerror=alert(1)>'}};
 assert.equal((await send(item)).status,201);assert.doesNotMatch(emails[0].text,/invasor|onerror/);assert.equal(emails[0].html,undefined);
});

test('hash legado preserva identificador numérico sem recapturar dado descartado',async()=>{
  const item={...fresh(),referrer_origin:'https://www.google.com',utm:{utm_source:'google',utm_campaign:'Pesquisa | Wallbox'},click_ids:{gclid:'123456789012'}};
  const legacy=[item.name,'31999999999',item.vehicle,item.property,item.distance,item.page,item.referrer_origin,{utm_source:'google'},item.click_ids,item.city];
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.RATE_LIMIT_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('wallbox-lead:'+JSON.stringify(legacy)));
  const oldHash=Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('');
  db.prepare('INSERT INTO wallbox_leads (id,created_at,name,whatsapp,source_page,utm_json,click_ids_json,payload_hash) VALUES (?,?,?,?,?,?,?,?)').run(item.submission_id,'2026-11-15T00:00:00Z',item.name,'31999999999',item.page,'{}','{}',oldHash);
  const result=await send(item); assert.equal(result.status,200); assert.equal(result.body.duplicate,true); assert.equal(emails.length,0);
});

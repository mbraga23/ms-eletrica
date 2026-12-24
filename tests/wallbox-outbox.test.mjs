import { test,beforeEach,afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { database } from './helpers/d1.mjs';
import { onRequestPost } from '../functions/api/wallbox-leads.js';
import { processNotification,drainNotifications } from '../functions/lib/notification-outbox.js';
import worker from '../workers/notifications.js';
let sqlite,adapter,env,oldFetch,calls,requests;
const origin='https://mseletricaetech.com.br';
const providerId='22222222-2222-4222-8222-222222222222';
const now=()=>Math.floor(Date.now()/1000);
const sample=()=>({submission_id:crypto.randomUUID(),name:'Teste Local',phone:'31999999999',city:'Lagoa Santa',page:origin+'/wallbox/',turnstile_token:'fake',utm:{},click_ids:{}});
beforeEach(()=>{({sqlite,adapter}=database());env={WALLBOX_LEADS_DB:adapter,WALLBOX_OUTBOX_ENABLED:'true',TURNSTILE_SECRET_KEY:'fake',TURNSTILE_SITE_KEY:'fake',RATE_LIMIT_SECRET:'test-only',RESEND_API_KEY:'fake',WALLBOX_ALERT_EMAIL:'test@example.com'};calls=0;requests=[];oldFetch=globalThis.fetch;globalThis.fetch=async(url,opts)=>{if(url.includes('siteverify'))return Response.json({success:true,hostname:'mseletricaetech.com.br',action:'wallbox_lead'});calls++;requests.push(opts);return Response.json({id:providerId});};});
afterEach(()=>{globalThis.fetch=oldFetch;sqlite.close();});
async function submit(item=sample(),background=false){
 const pending=[];const response=await onRequestPost({env,request:new Request(origin+'/api/wallbox-leads',{method:'POST',headers:{origin,'content-type':'application/json','cf-connecting-ip':'203.0.113.42'},body:JSON.stringify(item)}),...(background?{waitUntil:p=>pending.push(p)}:{})});
 await Promise.all(pending);return {status:response.status,body:await response.json()};
}
const job=()=>sqlite.prepare('SELECT * FROM wallbox_notification_outbox').get();

test('pedido e notificação são persistidos juntos mesmo sem waitUntil',async()=>{
 const item=sample();assert.equal((await submit(item)).status,201);assert.equal(job().status,'pending');assert.equal(calls,0);
 assert.equal((await submit(item)).body.duplicate,true);assert.equal(sqlite.prepare('SELECT count(*) n FROM wallbox_notification_outbox').get().n,1);
 await processNotification(env,item.submission_id);assert.equal(job().status,'accepted');assert.equal(job().provider_id,providerId);assert.equal(calls,1);
 await processNotification(env,item.submission_id);assert.equal(calls,1);
});
test('falha da transação reverte pedido e não confirma sucesso falso',async()=>{
 sqlite.exec('DROP TABLE wallbox_notification_outbox');assert.equal((await submit()).status,503);assert.equal(sqlite.prepare('SELECT count(*) n FROM wallbox_leads').get().n,0);
});
test('Resend 503 não impede aceite do formulário; cron recupera e congela payload',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async(url,opts)=>url.includes('siteverify')?original(url,opts):(calls++,requests.push(opts),new Response(null,{status:503}));
 const item=sample();assert.equal((await submit(item,true)).status,201);assert.equal(job().status,'pending');assert.equal(job().attempts,1);
 const first=requests[0];const due=job().next_attempt_at;
 globalThis.fetch=original;env.WALLBOX_ALERT_EMAIL='changed@example.com';await drainNotifications(env,due);
 assert.equal(job().status,'accepted');assert.equal(job().attempts,2);
 assert.equal(requests[1].body,first.body);assert.equal(requests[1].headers['Idempotency-Key'],first.headers['Idempotency-Key']);
});
test('timeout depois de possível envio reutiliza chave, sem gerar outro pedido',async()=>{
 const item=sample();await submit(item);
 globalThis.fetch=async()=>{calls++;throw new Error('segredo-do-provedor');};
 await processNotification(env,item.submission_id);assert.equal(job().last_error,'network_error');assert.equal(job().status,'pending');
 globalThis.fetch=async(_url,opts)=>{calls++;requests.push(opts);return Response.json({id:providerId});};
 await processNotification(env,item.submission_id,job().next_attempt_at);assert.equal(job().status,'accepted');
 assert.equal(sqlite.prepare('SELECT count(*) n FROM wallbox_leads').get().n,1);
 assert.equal(requests[0].headers['Idempotency-Key'],'wallbox-lead/'+item.submission_id);
});
test('concorrência obtém um lease e não duplica chamadas',async()=>{
 const item=sample();await submit(item);await Promise.all([processNotification(env,item.submission_id),processNotification(env,item.submission_id)]);
 assert.equal(calls,1);assert.equal(job().attempts,1);
});
test('lease expirado após queda permite recuperação dentro da janela de idempotência',async()=>{
 const item=sample();await submit(item);sqlite.prepare("UPDATE wallbox_notification_outbox SET status='sending',lease_until=?,first_attempt_at=?,attempts=1").run(now()-1,now()-60);
 await processNotification(env,item.submission_id);assert.equal(job().status,'accepted');assert.equal(calls,1);
});
test('fora de 23 horas não reenvia automaticamente',async()=>{
 const item=sample();await submit(item);sqlite.prepare('UPDATE wallbox_notification_outbox SET first_attempt_at=?,attempts=1').run(now()-23*3600);
 await processNotification(env,item.submission_id);assert.equal(job().status,'manual_review');assert.equal(calls,0);
});
test('limite de tentativas exige intervenção',async()=>{
 const item=sample();await submit(item);sqlite.exec('UPDATE wallbox_notification_outbox SET attempts=8');
 await processNotification(env,item.submission_id);assert.equal(job().status,'manual_review');assert.equal(calls,0);
});
test('erro permanente não é repetido e não expõe resposta do provedor',async()=>{
 const item=sample();await submit(item);globalThis.fetch=async()=>new Response('credenciais pessoais',{status:422});
 await processNotification(env,item.submission_id);assert.equal(job().status,'failed');assert.equal(job().last_error,'http_422');
});
test('429 respeita Retry-After',async()=>{
 const item=sample();await submit(item);globalThis.fetch=async()=>new Response(null,{status:429,headers:{'Retry-After':'600'}});
 const start=now();await processNotification(env,item.submission_id,start);assert.equal(job().next_attempt_at,start+600);
});
test('409 por envio em andamento repete com a mesma chave e corpo',async()=>{
 const original=globalThis.fetch;const item=sample();await submit(item);
 globalThis.fetch=async(_url,opts)=>{
   requests.push(opts);
   return Response.json({name:'concurrent_idempotent_requests'},{status:409});
 };
 assert.equal(await processNotification(env,item.submission_id),'pending');
 globalThis.fetch=original;
 env.RESEND_FROM_EMAIL='Homologacao <onboarding@resend.dev>';
 assert.equal(await processNotification(env,item.submission_id,job().next_attempt_at),'accepted');
 assert.equal(requests[0].body,requests[1].body);
 assert.equal(requests[0].headers['Idempotency-Key'],requests[1].headers['Idempotency-Key']);
});
test('409 por mudança de corpo exige conciliação sem reenvio',async()=>{
 const item=sample();await submit(item);
 globalThis.fetch=async()=>Response.json({name:'invalid_idempotent_request'},{status:409});
 assert.equal(await processNotification(env,item.submission_id),'manual_review');
 assert.equal(job().status,'manual_review');
 assert.equal(await processNotification(env,item.submission_id),'not_due');
});
test('configuração ausente deixa pendência observável sem consumir tentativas',async()=>{
 const item=sample();await submit(item);delete env.RESEND_API_KEY;
 await processNotification(env,item.submission_id);assert.equal(job().status,'pending');assert.equal(job().last_error,'configuration_missing');assert.equal(job().attempts,0);
});
test('sucesso sem ID do provedor não é confundido com entrega',async()=>{
 const item=sample();await submit(item);globalThis.fetch=async()=>Response.json({ok:true});
 await processNotification(env,item.submission_id);assert.equal(job().status,'pending');assert.equal(job().last_error,'invalid_provider_response');
});
test('flag desativada não consome fila e worker não expõe endpoint de envio',async()=>{
 const item=sample();await submit(item);env.WALLBOX_OUTBOX_ENABLED='false';
 assert.deepEqual(await drainNotifications(env),{disabled:true});assert.equal(calls,0);assert.equal((await worker.fetch()).status,404);
});
test('reenvio idempotente do formulário não cria segunda notificação',async()=>{
 const item=sample();await submit(item,true);await submit(item,true);assert.equal(calls,1);assert.equal(job().attempts,1);
});

test('migração da fila não reenvia pedidos anteriores e é repetível',async()=>{
 const item=sample();env.WALLBOX_OUTBOX_ENABLED='false';await submit(item);assert.equal(sqlite.prepare('SELECT count(*) n FROM wallbox_notification_outbox').get().n,0);
 const {readFileSync}=await import('node:fs');sqlite.exec(readFileSync(new URL('../db/migrations/003_wallbox_notification_outbox.sql',import.meta.url),'utf8'));
 assert.equal(sqlite.prepare('SELECT count(*) n FROM wallbox_leads').get().n,1);assert.equal(sqlite.prepare('SELECT count(*) n FROM wallbox_notification_outbox').get().n,0);
});
test('ID aceito sem persistência por falha de banco recupera com mesma chave',async()=>{
 const item=sample();await submit(item);const real=env.WALLBOX_LEADS_DB;
 env.WALLBOX_LEADS_DB={...real,prepare(sql){if(sql.includes("SET status='accepted'"))throw new Error('database unavailable');return real.prepare(sql);}};
 await assert.rejects(processNotification(env,item.submission_id));assert.equal(job().status,'sending');assert.equal(calls,1);
 env.WALLBOX_LEADS_DB=real;await processNotification(env,item.submission_id,job().lease_until+1);assert.equal(job().status,'accepted');assert.equal(calls,2);
 assert.equal(requests[0].body,requests[1].body);assert.equal(requests[0].headers['Idempotency-Key'],requests[1].headers['Idempotency-Key']);
});

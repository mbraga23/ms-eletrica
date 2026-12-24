import { test,beforeEach,afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { database } from './helpers/d1.mjs';
import { onRequestPost,verifySignature } from '../functions/api/wallbox-leads/resend-webhook.js';
import { processNotification } from '../functions/lib/notification-outbox.js';
let sqlite,adapter,env,oldFetch;
const pid='22222222-2222-4222-8222-222222222222',lead='11111111-1111-4111-8111-111111111111';
const secret='whsec_'+btoa('local-test-signature-key-32-bytes!');
beforeEach(()=>{({sqlite,adapter}=database());env={WALLBOX_LEADS_DB:adapter,RESEND_WEBHOOK_SECRET:secret};
 sqlite.prepare('INSERT INTO wallbox_leads(id,created_at,name,whatsapp,source_page,utm_json,click_ids_json,payload_hash) VALUES(?,?,?,?,?,?,?,?)').run(lead,new Date().toISOString(),'Teste','31999999999','https://mseletricaetech.com.br/wallbox/','{}','{}','hash');
 sqlite.prepare("INSERT INTO wallbox_notification_outbox(lead_id,status,provider_id,created_at,updated_at) VALUES(?,'accepted',?,?,?)").run(lead,pid,1,1);oldFetch=globalThis.fetch;
});
afterEach(()=>{globalThis.fetch=oldFetch;sqlite.close();});
async function signed(type='email.delivered',{id='msg_localtest',timestamp=Math.floor(Date.now()/1000),createdAt=new Date().toISOString(),body}={}){
 const raw=body??JSON.stringify({type,created_at:createdAt,data:{email_id:pid,to:['private@example.com']}});
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(atob(secret.slice(6)),c=>c.charCodeAt(0)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const digest=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(id+'.'+timestamp+'.'+raw));
 const signature=btoa(String.fromCharCode(...new Uint8Array(digest)));
 return {raw,headers:new Headers({'svix-id':id,'svix-timestamp':String(timestamp),'svix-signature':'v1,'+signature})};
}
async function deliver(value){return onRequestPost({env,request:new Request('https://example.test/api/wallbox-leads/resend-webhook',{method:'POST',headers:value.headers,body:value.raw})});}
const job=()=>sqlite.prepare('SELECT * FROM wallbox_notification_outbox').get();
test('assinatura válida confirma entrega ao servidor destinatário e armazena somente metadados',async()=>{
 assert.equal((await deliver(await signed())).status,204);assert.equal(job().status,'delivered');
 const events=sqlite.prepare('SELECT * FROM wallbox_notification_events').all();assert.equal(events.length,1);assert.equal(JSON.stringify(events).includes('private'),false);
});
test('replay idempotente não duplica evento',async()=>{
 const payload=await signed();await deliver(payload);await deliver(payload);assert.equal(sqlite.prepare('SELECT count(*) n FROM wallbox_notification_events').get().n,1);
});
test('assinatura inválida ou corpo alterado rejeita sem gravar',async()=>{
 const payload=await signed();payload.raw+=' ';assert.equal((await deliver(payload)).status,401);assert.equal(job().status,'accepted');
 assert.equal(sqlite.prepare('SELECT count(*) n FROM wallbox_notification_events').get().n,0);
});
test('timestamp expirado ou futuro rejeita replay',async()=>{
 for(const delta of [-301,301])assert.equal((await deliver(await signed('email.delivered',{timestamp:Math.floor(Date.now()/1000)+delta}))).status,401);
});
test('suporta lista de assinaturas durante rotação',async()=>{
 const payload=await signed();payload.headers.set('svix-signature','v1,'+btoa('wrong')+' '+payload.headers.get('svix-signature'));
 assert.equal(await verifySignature(payload.raw,payload.headers,secret),true);
});
test('email.sent atrasado não regride estado entregue',async()=>{
 await deliver(await signed('email.delivered',{id:'msg_delivered',createdAt:'2026-01-02T12:00:00Z'}));
 await deliver(await signed('email.sent',{id:'msg_sent',createdAt:'2026-01-01T12:00:00Z'}));assert.equal(job().status,'delivered');
});
test('bounce é falha permanente e não desencadeia reenvio',async()=>{
 await deliver(await signed('email.bounced'));assert.equal(job().status,'failed');assert.equal(job().last_error,'email.bounced');
});
test('webhook anterior ao ID retornado pela API é conciliado depois',async()=>{
 sqlite.prepare("UPDATE wallbox_notification_outbox SET status='pending',provider_id=NULL").run();await deliver(await signed());
 assert.equal(job().status,'pending');Object.assign(env,{WALLBOX_OUTBOX_ENABLED:'true',RESEND_API_KEY:'fake',WALLBOX_ALERT_EMAIL:'test@example.com'});
 globalThis.fetch=async()=>Response.json({id:pid});await processNotification(env,lead);assert.equal(job().status,'delivered');
});
test('sem segredo não aceita webhook; corpo grande é limitado',async()=>{
 const payload=await signed();delete env.RESEND_WEBHOOK_SECRET;assert.equal((await deliver(payload)).status,503);
 env.RESEND_WEBHOOK_SECRET=secret;assert.equal((await deliver({headers:payload.headers,raw:'x'.repeat(65537)})).status,413);
});
test('evento não suportado não altera estado nem mantém payload',async()=>{
 assert.equal((await deliver(await signed('email.opened'))).status,204);assert.equal(job().status,'accepted');assert.equal(sqlite.prepare('SELECT count(*) n FROM wallbox_notification_events').get().n,0);
});

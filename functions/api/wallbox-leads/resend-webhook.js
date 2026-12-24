import { reconcileNotification } from '../../lib/notification-outbox.js';
const TYPES=new Set(['email.sent','email.delivered','email.bounced','email.failed','email.complained','email.suppressed','email.delivery_delayed']);
const ID=/^[A-Za-z0-9_-]{1,128}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const response=status=>new Response(null,{status,headers:{'cache-control':'no-store'}});
function decode(value){return Uint8Array.from(atob(value),c=>c.charCodeAt(0));}
export async function verifySignature(raw,headers,secret,now=Math.floor(Date.now()/1000)){
  try{
    const id=headers.get('svix-id')||'',timestamp=headers.get('svix-timestamp')||'',signatures=headers.get('svix-signature')||'';
    if(!ID.test(id) || !/^\d{10}$/.test(timestamp) || Math.abs(now-Number(timestamp))>300 || signatures.length>2048 || !secret?.startsWith('whsec_'))return false;
    const key=await crypto.subtle.importKey('raw',decode(secret.slice(6)),{name:'HMAC',hash:'SHA-256'},false,['verify']);
    const content=new TextEncoder().encode(id+'.'+timestamp+'.'+raw);
    for(const signature of signatures.split(' ')){const [version,value]=signature.split(',');if(version==='v1' && value && await crypto.subtle.verify('HMAC',key,decode(value),content))return true;}
  }catch(_){}
  return false;
}
export async function onRequestPost({request,env}){
  if(!env.RESEND_WEBHOOK_SECRET || !env.WALLBOX_LEADS_DB)return response(503);
  let raw='';
  try{
    const reader=request.body?.getReader();if(!reader)return response(400);
    let length=0;const chunks=[];
    for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>65536){await reader.cancel();return response(413);}chunks.push(value);}
    const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    if(!await verifySignature(raw,request.headers,env.RESEND_WEBHOOK_SECRET))return response(401);
    const event=JSON.parse(raw);
    if(!TYPES.has(event.type))return response(204);
    const providerId=event.data?.email_id,occurred=Date.parse(event.created_at);
    if(!UUID.test(providerId||'') || !Number.isFinite(occurred) || occurred>Date.now()+300000)return response(400);
    // Guarda apenas metadados; nunca corpo, destinatário, cookies ou payload bruto.
    await env.WALLBOX_LEADS_DB.prepare('INSERT INTO wallbox_notification_events (event_id,provider_id,event_type,occurred_at,received_at) VALUES (?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING').bind(request.headers.get('svix-id'),providerId,event.type,occurred,Date.now()).run();
    await reconcileNotification(env.WALLBOX_LEADS_DB,providerId);
    return response(204);
  }catch(_){return response(503);}
}

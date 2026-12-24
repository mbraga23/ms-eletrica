import { buildWallboxEmail } from '../api/wallbox-leads/notify.js';
const RETRY_WINDOW=23*60*60; // Resend conserva chaves por 24 h; margem de segurança.
const MAX_ATTEMPTS=8;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clock=()=>Math.floor(Date.now()/1000);
export function outboxEnabled(env){return env.WALLBOX_OUTBOX_ENABLED==='true';}
export function queueStatement(db,id,createdAt){
  const now=Math.floor(Date.parse(createdAt)/1000);
  // Executado na mesma transação do INSERT. Não recria alertas de pedidos antigos.
  return db.prepare("INSERT INTO wallbox_notification_outbox (lead_id,created_at,updated_at) SELECT id,?,? FROM wallbox_leads WHERE id=? AND created_at=? ON CONFLICT(lead_id) DO NOTHING").bind(now,now,id,createdAt);
}
export async function reconcileNotification(db,providerId){
  const row=await db.prepare("SELECT event_type,occurred_at FROM wallbox_notification_events WHERE provider_id=? ORDER BY CASE WHEN event_type IN ('email.sent','email.delivery_delayed') THEN 0 ELSE 1 END DESC, occurred_at DESC, event_id DESC LIMIT 1").bind(providerId).first();
  if(!row)return;
  const status=row.event_type==='email.delivered'?'delivered':['email.bounced','email.failed','email.complained','email.suppressed'].includes(row.event_type)?'failed':'accepted';
  await db.prepare("UPDATE wallbox_notification_outbox SET status=?,last_event_at=?,last_event_type=?,updated_at=?,last_error=? WHERE provider_id=? AND last_event_at<=? AND (status NOT IN ('delivered','failed') OR ? IN ('delivered','failed'))").bind(status,row.occurred_at,row.event_type,clock(),status==='failed'?row.event_type:null,providerId,row.occurred_at,status).run();
}
function leadFromRow(row){
  return {submissionId:row.id,createdAt:row.created_at,name:row.name,phone:row.whatsapp,city:row.city,vehicle:row.vehicle,property:row.property,distance:row.distance,page:row.source_page,landingPage:row.landing_page,entryReferrer:row.entry_referrer_origin,utm:JSON.parse(row.utm_json||'{}'),clickIds:JSON.parse(row.click_ids_json||'{}')};
}
export async function processNotification(env,id,now=clock()){
  if(!outboxEnabled(env))return 'disabled';
  const db=env.WALLBOX_LEADS_DB;
  if(!env.RESEND_API_KEY || !env.WALLBOX_ALERT_EMAIL){
    await db.prepare("UPDATE wallbox_notification_outbox SET last_error='configuration_missing',next_attempt_at=?,updated_at=? WHERE lead_id=? AND status='pending'").bind(now+300,now,id).run();
    return 'configuration_missing';
  }
  const lease=crypto.randomUUID();
  const job=await db.prepare("UPDATE wallbox_notification_outbox SET status='sending',lease_token=?,lease_until=?,updated_at=? WHERE lead_id=? AND ((status='pending' AND next_attempt_at<=?) OR (status='sending' AND lease_until<=?)) RETURNING *").bind(lease,now+120,now,id,now,now).first();
  if(!job)return 'not_due';
  const finish=async(status,error,next=0)=>db.prepare("UPDATE wallbox_notification_outbox SET status=?,last_error=?,next_attempt_at=?,lease_token=NULL,lease_until=0,updated_at=? WHERE lead_id=? AND lease_token=?").bind(status,error,next,now,id,lease).run();
  if(job.attempts>=MAX_ATTEMPTS || (job.first_attempt_at!==null && now-job.first_attempt_at>=RETRY_WINDOW)){
    await finish('manual_review','retry_safety_limit');return 'manual_review';
  }
  let body=job.payload_json;
  if(!body){
    const lead=await db.prepare('SELECT * FROM wallbox_leads WHERE id=?').bind(id).first();
    if(!lead){await finish('manual_review','lead_missing');return 'manual_review';}
    body=JSON.stringify(buildWallboxEmail(env,leadFromRow(lead)));
  }
  // Congela destinatário e corpo antes da rede: retries usam exatamente a mesma requisição.
  await db.prepare("UPDATE wallbox_notification_outbox SET payload_json=?,attempts=attempts+1,first_attempt_at=COALESCE(first_attempt_at,?) WHERE lead_id=? AND lease_token=?").bind(body,now,id,lease).run();
  let response,providerId,error='network_error',retryAfter=0,retryConflict=false;
  try{
    response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'wallbox-lead/'+id},body,signal:AbortSignal.timeout(8000)});
    if(response.ok){const data=await response.json();if(uuid.test(data?.id||''))providerId=data.id;else error='invalid_provider_response';}
    else{
      error='http_'+response.status;
      const value=response.headers.get('retry-after')||'';
      retryAfter=/^\d+$/.test(value)?Number(value):Math.max(0,Math.ceil((Date.parse(value)-now*1000)/1000))||0;
      if(response.status===409){
        const data=await response.json().catch(()=>null);
        retryConflict=data?.name==='concurrent_idempotent_requests';
      }
    }
  }catch(_){}
  if(providerId){
    await db.prepare("UPDATE wallbox_notification_outbox SET status='accepted',provider_id=?,last_error=NULL,lease_token=NULL,lease_until=0,updated_at=? WHERE lead_id=? AND lease_token=?").bind(providerId,now,id,lease).run();
    await reconcileNotification(db,providerId);
    return 'accepted'; // Aceite do provedor, não entrega.
  }
  if(response && !response.ok && !retryConflict && ![408,429].includes(response.status) && response.status<500){
    const status=response.status===409?'manual_review':'failed';
    await finish(status,error);return status;
  }
  const delay=Math.max(Math.min(3600,30*2**job.attempts),Math.min(retryAfter,RETRY_WINDOW));
  if(job.attempts+1>=MAX_ATTEMPTS || now+delay-(job.first_attempt_at??now)>=RETRY_WINDOW){
    await finish('manual_review',error);return 'manual_review';
  }
  await finish('pending',error,now+delay);return 'pending';
}
export async function drainNotifications(env,now=clock()){
  if(!outboxEnabled(env))return {disabled:true};
  const db=env.WALLBOX_LEADS_DB;
  const due=await db.prepare("SELECT lead_id FROM wallbox_notification_outbox WHERE (status='pending' AND next_attempt_at<=?) OR (status='sending' AND lease_until<=?) ORDER BY created_at LIMIT 10").bind(now,now).all();
  const counts={};
  for(const row of due.results){
    try{const result=await processNotification(env,row.lead_id,now);counts[result]=(counts[result]||0)+1;}
    catch(_){counts.database_error=(counts.database_error||0)+1;}
  }
  // Recupera webhook que chegou antes do retorno da API ou cujo UPDATE foi interrompido.
  const accepted=await db.prepare("SELECT provider_id FROM wallbox_notification_outbox WHERE status='accepted' AND EXISTS (SELECT 1 FROM wallbox_notification_events e WHERE e.provider_id=wallbox_notification_outbox.provider_id AND e.occurred_at>wallbox_notification_outbox.last_event_at) LIMIT 50").bind().all();
  for(const row of accepted.results)await reconcileNotification(db,row.provider_id);
  return counts;
}

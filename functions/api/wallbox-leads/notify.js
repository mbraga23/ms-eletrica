import { wallboxCampaignLabel } from '../../../js/wallbox-campaign-label.js';

// Notificação assíncrona para o proprietário da MS Elétrica. Sem dados pessoais em logs.
const FROM = 'MS Eletrica & Tech <avisos@avisos.mseletricaetech.com.br>';
const DISTANCES = {
  ate_5m: 'Até 5 m',
  '5_a_10m': '5 a 10 m',
  '10_a_20m': '10 a 20 m',
  mais_20m: 'Mais de 20 m',
  nao_sei: 'Não informado'
};
const PROPERTIES = { casa: 'Casa', apartamento: 'Apartamento' };

function originDescription(lead, campaignLabel) {
  if (campaignLabel) return 'Campanha indicada na URL do formulário (origem declarada, não verificada)';
  // Click identifiers and explicit campaign tags are evidence, not a campaign name.

  const source = lead.utm?.utm_source || '';
  const medium = lead.utm?.utm_medium || '';
  if (source.toLowerCase() === 'google' && /^(cpc|ppc|paidsearch|paid_search)$/i.test(medium)) return 'Google Ads (origem declarada por parâmetros; não confirmada)';
  if (source.toLowerCase() === 'google' && /^organic$/i.test(medium)) return 'Pesquisa Google (orgânico declarado por parâmetros; não confirmado)';
  if (source && /^(social|social_media|social-media|organic_social|paid_social)$/i.test(medium)) return 'Rede social: ' + source + ' (declarada por parâmetros; não confirmada)';
  if (source) return source + (medium ? ' / ' + medium : '') + ' (declarada por parâmetros; não confirmada)';
  if (lead.clickIds?.gclid || lead.clickIds?.gbraid || lead.clickIds?.wbraid) return 'Não identificada (identificador publicitário declarado; não verificado)';
  if (lead.entryReferrer) {
    try {
      const referrer = new URL(lead.entryReferrer);
      const page = new URL(lead.page);
      // The www redirect is the same site, not an external referral.
      if (referrer.hostname.replace(/^www\./i, '') !== page.hostname.replace(/^www\./i, '')) return 'Referência: ' + referrer.hostname + ' (canal não confirmado)';
    } catch { /* A missing/invalid referrer is not evidence of organic traffic. */ }
  }
  return 'Não identificada';
}

function pagePath(value) {
  try { return new URL(value).pathname; } catch { return 'Não identificada'; }
}

function brazilTime(value) {
  try {
    if (!value || Number.isNaN(new Date(value).getTime())) return 'Não identificado';
    return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(value));
  } catch { return 'Não identificado'; }
}

export function buildWallboxEmail(env, lead) {
  const campaignLabel = wallboxCampaignLabel(lead.utm?.campaign_code);
  const body = [
    'NOVO PEDIDO DE ORÇAMENTO - WALLBOX',
    '',
    'Nome: ' + lead.name,
    'WhatsApp: ' + lead.phone,
    'Cidade: ' + (lead.city || 'Não informada'),
    'Veículo: ' + (lead.vehicle || 'Não informado'),
    'Imóvel: ' + (PROPERTIES[lead.property] || 'Não informado'),
    'Distância: ' + (DISTANCES[lead.distance] || 'Não informado'),
    '',
    'Origem do contato: ' + originDescription(lead, campaignLabel),
    'Campanha declarada: ' + (campaignLabel || lead.utm?.utm_campaign || 'Não identificada'),
    ...(!campaignLabel ? [
      'Origem UTM: ' + (lead.utm?.utm_source || 'Não identificada'),
      'Mídia UTM: ' + (lead.utm?.utm_medium || 'Não identificada'),
      'Conteúdo UTM: ' + (lead.utm?.utm_content || 'Não identificado'),
      'Termo UTM: ' + (lead.utm?.utm_term || 'Não identificado'),
      'Identificadores de clique declarados (não verificados): ' + (Object.keys(lead.clickIds || {}).join(', ') || 'Não identificados'),
    ] : []),
    'Página: ' + (lead.page || 'Não identificada'),
    'Página de entrada: ' + pagePath(lead.landingPage),
    'Página do formulário: ' + pagePath(lead.page),
    'Referência de entrada: ' + (lead.entryReferrer || 'Não identificada'),
    'Data e horário (Brasília): ' + brazilTime(lead.createdAt),
    '',
    'Conversar pelo WhatsApp: https://wa.me/55' + lead.phone,
    'ID do pedido: ' + lead.submissionId
  ].map(line=>String(line).replace(/[\r\n\u0000-\u001f\u007f]/g,' ')).join('\n');
  return {from:env.RESEND_FROM_EMAIL || FROM,to:[env.WALLBOX_ALERT_EMAIL],subject:'Novo pedido de orçamento de Wallbox - MS Elétrica',text:body};
}

export async function notifyWallboxLead(env, lead) {
  if (!env.RESEND_API_KEY || !env.WALLBOX_ALERT_EMAIL) return false;
  const response = await fetch('https://api.resend.com/emails', {
    method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'wallbox-lead/'+lead.submissionId},
    body:JSON.stringify(buildWallboxEmail(env,lead)),signal:AbortSignal.timeout(8000)
  });
  if(!response.ok)throw new Error('notification_send_failed');
  return true;
}

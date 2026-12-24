/* A atribuição só é coletada quando uma escolha explícita e válida é fornecida.
   Nenhuma interface ou autorização é presumida por este arquivo. */
(function (window) {
  'use strict';

  const KEY = 'ms-wallbox-attribution-v1';
  const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  const IDS = ['gclid', 'gbraid', 'wbraid'];
  const PATHS = new Set(['/', '/wallbox/', '/iluminacao/', '/automacao/', '/cftv/', '/contato/', '/cartao/']);
  const empty = () => ({ landing_page: '', entry_referrer_origin: '', referrer_origin: '', utm: {}, click_ids: {} });

  function clear() { try { window.sessionStorage.removeItem(KEY); } catch (_) {} }
  function ownPage() {
    try {
      const u = new URL(window.location.href);
      const host = u.hostname.toLowerCase();
      if (u.protocol !== 'https:' || (host !== 'mseletricaetech.com.br' && host !== 'www.mseletricaetech.com.br') || !PATHS.has(u.pathname)) return '';
      return u.origin + u.pathname;
    } catch (_) { return ''; }
  }
  function externalOrigin(raw) {
    try {
      const u = new URL(raw);
      if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.origin === window.location.origin || ['mseletricaetech.com.br', 'www.mseletricaetech.com.br'].includes(u.hostname.toLowerCase())) return '';
      return u.origin;
    } catch (_) { return ''; }
  }
  function safeUtm(value) {
    if (typeof value !== 'string') return '';
    const v = value.trim().replace(/\s+/g, ' ');
    if (!v || v.length > 120 || !/^[\p{L}\p{N} _.~+=|(),:-]+$/u.test(v) || /\d{9,}/.test(v) || /\d(?:[\s().-]*\d){9,14}/.test(v) || /(?:https?:|www\.)/i.test(v)) return '';
    return v;
  }
  function safeId(value) {
    if (typeof value !== 'string' || !value || value.length > 512 || !/^[A-Za-z0-9_.~+=-]+$/.test(value) || /^\d{10,15}$/.test(value)) return '';
    return value;
  }
  function parsedQuery() {
    const result = { utm: {}, click_ids: {} };
    try {
      const q = new URLSearchParams(window.location.search);
      UTM.forEach(k => { const v = safeUtm(q.get(k)); if (v) result.utm[k] = v; });
      IDS.forEach(k => { const v = safeId(q.get(k)); if (v) result.click_ids[k] = v; });
    } catch (_) {}
    return result;
  }
  function load() {
    try {
      const value = JSON.parse(window.sessionStorage.getItem(KEY) || 'null');
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
      const landing = new URL(value.landing_page);
      if (landing.protocol !== 'https:' || !['mseletricaetech.com.br','www.mseletricaetech.com.br'].includes(landing.hostname) || !PATHS.has(landing.pathname) || landing.search || landing.hash || landing.username || landing.password) return null;
      const result = { landing_page: landing.origin + landing.pathname, entry_referrer_origin: externalOrigin(value.entry_referrer_origin), referrer_origin: externalOrigin(value.entry_referrer_origin), utm: {}, click_ids: {} };
      UTM.forEach(k => { const v=safeUtm(value.utm?.[k]); if(v)result.utm[k]=v; });
      IDS.forEach(k => { const v=safeId(value.click_ids?.[k]); if(v)result.click_ids[k]=v; });
      return result;
    } catch (_) { return null; }
  }
  function save(value) { try { window.sessionStorage.setItem(KEY, JSON.stringify(value)); } catch (_) {} }
  function mergeCompatible(existing, incoming) {
    const oldUtm = existing.utm || {}, oldIds = existing.click_ids || {};
    const nextUtm = incoming.utm, nextIds = incoming.click_ids;
    const hasOld = Object.keys(oldUtm).length || Object.keys(oldIds).length;
    const hasNew = Object.keys(nextUtm).length || Object.keys(nextIds).length;
    if (!hasNew) return;
    if (!hasOld) { existing.utm = nextUtm; existing.click_ids = nextIds; return; }

    // Valores contraditórios podem ser visitas de campanhas diferentes na mesma aba.
    if (UTM.some(k => oldUtm[k] && nextUtm[k] && oldUtm[k] !== nextUtm[k]) ||
        IDS.some(k => oldIds[k] && nextIds[k] && oldIds[k] !== nextIds[k])) return;
    const sameCampaign = oldUtm.utm_campaign && nextUtm.utm_campaign && oldUtm.utm_campaign === nextUtm.utm_campaign;
    const sameClick = IDS.some(k => oldIds[k] && nextIds[k] && oldIds[k] === nextIds[k]);
    // Se só sabemos que a visita era do Google, um identificador posterior
    // pode completar essa informação, desde que não exista campanha anterior.
    const oldMedium = (oldUtm.utm_medium || '').toLowerCase();
    const googleOnly = (oldUtm.utm_source || '').toLowerCase() === 'google' &&
      (!oldMedium || ['cpc', 'ppc', 'paidsearch'].includes(oldMedium)) &&
      !oldUtm.utm_campaign && !oldUtm.utm_content && !oldUtm.utm_term && !Object.keys(oldIds).length &&
      !Object.keys(nextUtm).length && Object.keys(nextIds).length > 0;
    if (!sameCampaign && !sameClick && !googleOnly) return;
    UTM.forEach(k => { if (!oldUtm[k] && nextUtm[k]) oldUtm[k] = nextUtm[k]; });
    IDS.forEach(k => { if (!oldIds[k] && nextIds[k]) oldIds[k] = nextIds[k]; });
    existing.utm = oldUtm;
    existing.click_ids = oldIds;
  }
  function capture(consent) {
    if (consent !== true) { clear(); return empty(); }
    const page = ownPage();
    if (!page) return empty();
    let result = load();
    const incoming = parsedQuery();
    if (!result) {
      const ref = externalOrigin(window.document.referrer);
      result = { landing_page: page, entry_referrer_origin: ref, referrer_origin: ref, utm: incoming.utm, click_ids: incoming.click_ids };
    } else mergeCompatible(result, incoming);
    save(result);
    return result;
  }
  // Used only after Google measurement permission. This method does not store anything.
  window.MSLeadAttribution = Object.freeze({ capture, clear, currentSignals: parsedQuery });
})(window);

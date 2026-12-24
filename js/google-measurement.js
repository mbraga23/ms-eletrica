(function (window) {
  'use strict';
  const doc = window.document;
  const GA = 'G-BWRLT4XG1J';
  const ADS = 'AW-17634662738';
  const ADS_CONVERSION = ADS + '/ozZCCO7E2ewcENKy7thB';
  const KEY = 'ms-google-measurement-choice-v1';
  const settings = doc.getElementById('preferencias-de-medicao');
  const denied = { analytics: false, ads: false };
  function savedChoice() {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(KEY));
      if (typeof saved?.analytics === 'boolean' && typeof saved.ads === 'boolean') return saved;
    } catch {}
    return null;
  }
  let choice = savedChoice();
  const configured = new Set();
  let started = false;
  // As prévias em *.pages.dev não entram nos números do site oficial.
  const preview = /\.pages\.dev$/.test(window.location.hostname);
  const canTrack = kind => !settings && !preview && (choice === null || choice[kind] === true);

  function enqueue() {
    (window.dataLayer ||= []).push(arguments);
  }
  function consentState() {
    const analytics = canTrack('analytics');
    const ads = canTrack('ads');
    return {
      analytics_storage: analytics ? 'granted' : 'denied',
      ad_storage: ads ? 'granted' : 'denied',
      ad_user_data: ads ? 'granted' : 'denied',
      ad_personalization: 'denied',
    };
  }
  function pageContext() {
    const signals = (canTrack('analytics') || canTrack('ads') ? window.MSLeadAttribution?.currentSignals?.() : null)
      ?? { utm: {}, click_ids: {} };
    const query = new URLSearchParams();
    if (canTrack('analytics')) {
      for (const [key, value] of Object.entries(signals.utm)) query.set(key, value);
    }
    if (canTrack('ads')) {
      for (const [key, value] of Object.entries(signals.click_ids)) query.set(key, value);
    }
    const { origin, pathname } = window.location;
    let referrer = '';
    try {
      const ref = new URL(doc.referrer);
      if (['https:', 'http:'].includes(ref.protocol)) referrer = ref.origin;
    } catch {}
    return {
      page_location: origin + pathname + (query.size ? '?' + query : ''),
      page_referrer: referrer,
    };
  }
  function deleteCookies(pattern) {
    const domain = 'mseletricaetech.com.br';
    const owned = window.location.hostname === domain || window.location.hostname === 'www.' + domain;
    try {
      for (const cookie of (doc.cookie || '').split(';')) {
        const name = cookie.split('=', 1)[0].trim();
        if (!pattern.test(name)) continue;
        const remove = name + '=; Max-Age=0; Path=/; Secure';
        doc.cookie = remove;
        if (owned) doc.cookie = remove + '; Domain=' + domain;
      }
    } catch {}
  }
  function cleanDisabledCookies(state = choice) {
    if (state !== null && state.analytics !== true) deleteCookies(/^_(?:ga(?:_|$)|gid$|gat(?:_|$))/);
    if (state !== null && state.ads !== true) deleteCookies(/^_gcl_/);
  }
  function syncTags() {
    window['ga-disable-' + GA] = !canTrack('analytics');
    if (!started && !canTrack('analytics') && !canTrack('ads')) return;
    const first = !started;
    if (first) enqueue('consent', 'default', consentState());
    else enqueue('consent', 'update', consentState());
    const page = pageContext();
    enqueue('set', page);
    if (first) enqueue('js', new Date());
    if (canTrack('analytics') && !configured.has(GA)) {
      enqueue('config', GA, {
        ...page, allow_google_signals: false, allow_ad_personalization_signals: false,
      });
      configured.add(GA);
    }
    if (canTrack('ads') && !configured.has(ADS)) {
      enqueue('config', ADS, {
        ...page, allow_ad_personalization_signals: false,
      });
      configured.add(ADS);
    }
    if (first) {
      const loader = doc.createElement('script');
      loader.async = true;
      loader.src = 'https://www.googletagmanager.com/gtag/js?id=' + (canTrack('analytics') ? GA : ADS);
      doc.head.appendChild(loader);
      started = true;
    }
    cleanDisabledCookies();
  }

  window.MSGoogleMeasurement = Object.freeze({ canTrack });
  const analyticsEvents = new Set([
    'generate_lead', 'wallbox_form_submit', 'wallbox_whatsapp_click', 'cftv_whatsapp_click',
    'iluminacao_whatsapp_click', 'automacao_whatsapp_click',
  ]);
  window.gtag = (command, name, parameters = {}) => {
    if (command !== 'event') return false;
    const ads = name === 'conversion' && parameters.send_to === ADS_CONVERSION;
    if (!canTrack(ads ? 'ads' : 'analytics') || (!ads && !analyticsEvents.has(name))) return false;
    const safe = {
      send_to: ads ? ADS_CONVERSION : GA,
      page_location: window.location.origin + window.location.pathname,
    };
    for (const key of ['service', 'page_type', 'page', 'cta_id', 'cta_position', 'method']) {
      const value = parameters[key];
      if (typeof value === 'string' && /^[a-z0-9_-]{1,64}$/i.test(value)) safe[key] = value;
    }
    enqueue('event', name, safe);
    return true;
  };
  syncTags();

  function mountPreferences() {
    const panel = doc.createElement('div');
    panel.className = 'ms-privacy-panel';
    const inputs = {};
    for (const [key, caption] of [['analytics', 'Google Analytics'], ['ads', 'Google Ads']]) {
      const label = doc.createElement('label');
      const input = doc.createElement('input');
      input.type = 'checkbox';
      label.append(input, caption);
      panel.appendChild(label);
      inputs[key] = input;
    }
    const status = doc.createElement('p');
    status.setAttribute('role', 'status');
    function render() {
      for (const [key, input] of Object.entries(inputs)) input.checked = choice === null || choice[key] === true;
      status.textContent = choice === null || (choice.analytics && choice.ads)
        ? 'Medição ativa nesta aba (sem personalização de anúncios).'
        : choice.analytics || choice.ads ? 'Preferências de medição salvas nesta aba.'
          : 'Medição desativada nesta aba.';
    }
    function save(next) {
      try {
        if (next === null) window.sessionStorage.removeItem(KEY);
        else window.sessionStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        status.textContent = 'Não foi possível salvar as preferências nesta aba.';
        return;
      }
      choice = next;
      cleanDisabledCookies(choice);
      render();
    }
    for (const [label, read] of [
      ['Desativar medição', () => denied],
      ['Salvar preferências', () => ({ analytics: inputs.analytics.checked, ads: inputs.ads.checked })],
      ['Restaurar medição padrão', () => null],
    ]) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => save(read()));
      panel.appendChild(button);
    }
    panel.appendChild(status);
    settings.appendChild(panel);
    render();
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      choice = savedChoice();
      render();
    });
  }

  function mountPrivacyLink() {
    const link = doc.createElement('a');
    link.href = '/privacidade/';
    link.textContent = 'Aviso de privacidade';
    const shortcuts = doc.createElement('div');
    shortcuts.className = 'ms-privacy-shortcuts';
    shortcuts.appendChild(link);
    const footer = doc.querySelector('footer');
    if (footer) footer.before(shortcuts); else doc.body.appendChild(shortcuts);
  }
  if (settings) mountPreferences();
  else {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mountPrivacyLink, { once: true });
    else mountPrivacyLink();
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      const previous = choice;
      choice = savedChoice();
      const prevA = previous === null || previous.analytics === true;
      const prevAds = previous === null || previous.ads === true;
      const nextA = choice === null || choice.analytics === true;
      const nextAds = choice === null || choice.ads === true;
      if (prevA === nextA && prevAds === nextAds) return;
      syncTags();
    });
  }
})(window);

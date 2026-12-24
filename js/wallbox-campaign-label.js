const CAMPAIGNS = Object.freeze({
  pesquisa_wallbox_rmbh_2026_09: 'Pesquisa Wallbox RMBH',
});

export function wallboxCampaignLabel(code) {
  return typeof code === 'string' && Object.hasOwn(CAMPAIGNS, code) ? CAMPAIGNS[code] : '';
}

export function wallboxCampaignFromSearch(search) {
  const codes = new URLSearchParams(search).getAll('utm_campaign');
  return codes.length === 1 && wallboxCampaignLabel(codes[0]) ? codes[0] : '';
}

if (typeof window !== 'undefined') {
  window.MSWallboxCampaign = Object.freeze({ fromSearch: wallboxCampaignFromSearch });
}

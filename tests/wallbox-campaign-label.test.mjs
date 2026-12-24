import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wallboxCampaignLabel, wallboxCampaignFromSearch } from '../js/wallbox-campaign-label.js';

const code='pesquisa_wallbox_rmbh_2026_09';
test('lê apenas código conhecido da URL atual, sem aceitar texto avulso ou parâmetro repetido',()=>{
  assert.equal(wallboxCampaignFromSearch('?utm_campaign='+code+'&gclid=IGNORAR'),code);
  assert.equal(wallboxCampaignLabel(code),'Pesquisa Wallbox RMBH');
  for(const search of ['', '?gclid=IGNORAR', '?utm_campaign=Pessoa%20Teste', '?utm_campaign=__proto__',
    '?utm_campaign='+code+'&utm_campaign=injetado', '?utm_campaign='+code+'&utm_campaign='+code]){
    assert.equal(wallboxCampaignFromSearch(search),'',search);
  }
});

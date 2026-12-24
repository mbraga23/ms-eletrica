/* Escolha separada para atribuição própria. Não altera as tags Google existentes. */
(function(window){
  'use strict';
  const KEY='ms-lead-consent-v1';
  const settings=window.MSPrivacyConfig;
  const enabled=settings?.attributionEnabled===true && settings.campaignLabelEnabled!==true;
  function savedChoice() {
    if (!enabled) return 'denied';
    try {
      const saved=window.sessionStorage.getItem(KEY);
      if(['granted','denied'].includes(saved))return saved;
    } catch(_){}
    return 'unknown';
  }
  let choice=savedChoice();
  function allowed(){return enabled && choice==='granted';}
  function capture(){return window.MSLeadAttribution?.capture(allowed());}
  function choose(value){
    choice=enabled && value==='granted'?'granted':'denied';
    try{window.sessionStorage.setItem(KEY,choice);}catch(_){}
    capture(); render();
  }
  const api={allowed,status:()=>choice,grant:()=>choose('granted'),deny:()=>choose('denied'),revoke:()=>choose('denied')};
  window.MSLeadConsent=Object.freeze(api);
  capture();
  let panel,button;
  function render(){
    if(!panel)return;
    panel.hidden=choice!=='unknown';
    button.textContent=allowed()?'Revogar identificação de origem':'Preferências de origem';
  }
  function mount(){
    if(!enabled || !window.document.body)return;
    const controls=window.document.createElement('div');
    // Keep the controls in the page flow above the footer and clear of the floating WhatsApp link.
    controls.setAttribute('style','max-width:54rem;margin:1rem auto;padding:0 5rem 0 1rem');
    panel=window.document.createElement('section');
    panel.setAttribute('aria-label','Preferência de identificação da origem');
    panel.className='ms-privacy-panel';
    const text=window.document.createElement('p');
    text.textContent='Permitir que a MS Elétrica guarde nesta aba a página de entrada, o site de referência e parâmetros de campanha? Se você enviar um orçamento, esses sinais podem acompanhá-lo para ajudar a identificar a divulgação. Esta escolha é opcional e independente da medição pelo Google.';
    panel.appendChild(text);
    for(const [label,value] of [['Permitir','granted'],['Não permitir','denied']]){
      const b=window.document.createElement('button'); b.type='button'; b.textContent=label;
      b.setAttribute('style','min-height:44px;margin:0 .5rem .5rem 0');
      b.addEventListener('click',()=>{choose(value);button.focus?.();});panel.appendChild(b);
    }
    button=window.document.createElement('button');button.type='button';
    button.setAttribute('style','min-height:44px');
    button.className='ms-privacy-settings';
    button.addEventListener('click',()=>{if(allowed())api.revoke();choice='unknown';render();panel.querySelector?.('button')?.focus();});
    const main=window.document.querySelector?.('main');
    if(main)main.before(panel);else controls.appendChild(panel);
    controls.appendChild(button);
    const footer=window.document.querySelector?.('footer');
    if(footer)footer.before(controls);else window.document.body.appendChild(controls);
    render();
  }
  if(window.document.readyState==='loading')window.document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
  window.addEventListener?.('pageshow',event=>{
    if(!event.persisted)return;
    // The Back/Forward cache can restore an older page after consent was revoked elsewhere in the tab.
    choice=savedChoice();
    capture();render();
  });
})(window);

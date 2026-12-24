import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const read=f=>readFileSync(new URL('../js/'+f,import.meta.url),'utf8');
function storage(){const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),m};}
function page(session,enabled,url='https://mseletricaetech.com.br/?utm_source=google&utm_campaign=Pesquisa%20%7C%20Wallbox'){
 const created=[];const node=()=>({children:[],hidden:false,setAttribute(){},appendChild(n){this.children.push(n);},addEventListener(type,fn){this[type]=fn;},textContent:''});
 const doc={referrer:'https://www.google.com/',readyState:'complete',body:node(),createElement(){const n=node();created.push(n);return n;}};
 const window={MSPrivacyConfig:{attributionEnabled:enabled},document:doc,location:new URL(url),sessionStorage:session,addEventListener(name,fn){this[name]=fn;}};
 const ctx={window,URL,URLSearchParams};vm.runInNewContext(read('lead-attribution.js'),ctx);vm.runInNewContext(read('lead-consent.js'),ctx);return {window,doc,created};
}
test('configuração entregue permanece desativada por padrão',()=>{
 const window={};vm.runInNewContext(read('privacy-config.js'),{window});assert.equal(window.MSPrivacyConfig.attributionEnabled,false);
 const s=storage(),p=page(s,false);p.window.MSLeadConsent.grant();assert.equal(p.window.MSLeadConsent.allowed(),false);assert.equal(s.getItem('ms-wallbox-attribution-v1'),null);assert.equal(p.doc.body.children.length,0);
});
test('escolha explícita concede e preserva entre páginas da mesma aba',()=>{
 const s=storage(),first=page(s,true);assert.equal(first.window.MSLeadConsent.allowed(),false);assert.equal(s.getItem('ms-wallbox-attribution-v1'),null);
 first.created.find(n=>n.textContent==='Permitir').click();
 const next=page(s,true,'https://mseletricaetech.com.br/wallbox/');assert.equal(next.window.MSLeadConsent.allowed(),true);
 const captured=next.window.MSLeadAttribution.capture(next.window.MSLeadConsent.allowed());assert.equal(captured.utm.utm_campaign,'Pesquisa | Wallbox');assert.equal(captured.landing_page,'https://mseletricaetech.com.br/');
});
test('negação e revogação apagam atribuição e não recapturam na próxima página',()=>{
 const s=storage(),first=page(s,true);first.window.MSLeadConsent.grant();first.window.MSLeadConsent.revoke();
 assert.equal(s.getItem('ms-wallbox-attribution-v1'),null);const next=page(s,true);assert.equal(next.window.MSLeadConsent.allowed(),false);assert.equal(s.getItem('ms-wallbox-attribution-v1'),null);
});
test('escolha negada pela interface mantém orçamento independente',()=>{
 const s=storage(),p=page(s,true);p.created.find(n=>n.textContent==='Não permitir').click();assert.equal(p.window.MSLeadConsent.status(),'denied');assert.equal(s.getItem('ms-wallbox-attribution-v1'),null);
});
test('armazenamento indisponível não impede escolha nem lança erro',()=>{
 const s={getItem(){throw Error();},setItem(){throw Error();},removeItem(){throw Error();}};
 const p=page(s,true);assert.doesNotThrow(()=>p.window.MSLeadConsent.deny());assert.equal(p.window.MSLeadConsent.allowed(),false);
});
test('voltar a uma página em cache após revogação não recupera a atribuição',()=>{
 const s=storage(),first=page(s,true);first.window.MSLeadConsent.grant();
 const next=page(s,true,'https://mseletricaetech.com.br/wallbox/');next.window.MSLeadConsent.revoke();
 first.window.pageshow({persisted:true});
 assert.equal(first.window.MSLeadConsent.allowed(),false);
 assert.equal(s.getItem('ms-wallbox-attribution-v1'),null);
});

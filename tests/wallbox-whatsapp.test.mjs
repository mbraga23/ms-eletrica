import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const pages={'index.html':15,'wallbox/index.html':7,'automacao/index.html':7,'cftv/index.html':6,'contato/index.html':3,'iluminacao/index.html':5,'cartao/index.html':1};
for(const [page,count] of Object.entries(pages))test('WhatsApp mantém destinos e eventos: '+page,()=>{
 const html=readFileSync(new URL('../'+page,import.meta.url),'utf8');
 const links=[...html.matchAll(/<a\b([^>]+)>/gi)].map(m=>Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map(x=>[x[1],x[2]]))).filter(a=>a.href?.includes('wa.me/')).map(attrs=>({attrs,dataset:Object.fromEntries(Object.entries(attrs).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),v])),handlers:[],addEventListener(type,fn){if(type==='click')this.handlers.push(fn);}}));
 assert.equal(links.length,count);const events=[],generic={addEventListener(){},querySelectorAll(){return[];},classList:{toggle(){},remove(){}},setAttribute(){}};
 const ctx={location:{href:'https://example.test/'+page,pathname:'/'+page},gtag:(...x)=>events.push(x),document:{querySelectorAll(s){return s.includes('wa.me/')?links:s==='.js-whatsapp'?links.filter(a=>a.attrs.class?.includes('js-whatsapp')):[];},querySelector(){return generic;}}};
 for(const script of [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(s=>s.includes('generate_lead')))vm.runInNewContext(script,ctx);
 for(const link of links){
  assert.equal(new URL(link.attrs.href.replaceAll('&amp;','&')).pathname,'/5531982573307');
  const start=events.length;link.handlers.forEach(fn=>fn({currentTarget:link}));const emitted=events.slice(start);
  if(page==='cartao/index.html'){assert.equal(emitted.length,0);continue;}
  assert.equal(link.handlers.length,1);assert.equal(emitted.filter(e=>e[1]==='generate_lead').length,1);
  assert.equal(emitted.filter(e=>e[1]==='conversion').length,1);
  assert.equal(emitted.find(e=>e[1]==='conversion')[2].send_to,'AW-17634662738/ozZCCO7E2ewcENKy7thB');
 }
});

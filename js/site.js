/* Menu, quadro de serviços e botão fixo da página inicial. Não mexe na medição. */
(function(){
  'use strict';
  const doc=document;
  doc.documentElement.classList.add('js');

  const botao=doc.querySelector('.menu-botao'),menu=doc.getElementById('menu');
  function abrir(aberto){
    menu.classList.toggle('aberto',aberto);
    botao.setAttribute('aria-expanded',String(aberto));
    botao.textContent=aberto?'Fechar':'Menu';
  }
  botao.addEventListener('click',()=>abrir(!menu.classList.contains('aberto')));
  menu.addEventListener('click',e=>{if(e.target.closest('a'))abrir(false);});
  doc.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&menu.classList.contains('aberto')){abrir(false);botao.focus();}
  });

  // Sem JavaScript os disjuntores são âncoras e todas as fichas ficam visíveis.
  const disjuntores=[...doc.querySelectorAll('.dj')],fichas=[...doc.querySelectorAll('.ficha')];
  function ligar(servico){
    for(const d of disjuntores){
      if(d.dataset.servico===servico)d.setAttribute('aria-current','true');else d.removeAttribute('aria-current');
    }
    for(const f of fichas)f.classList.toggle('ligada',f.dataset.servico===servico);
    // O traço de energia da ficha nasce embaixo do disjuntor ligado.
    const d=disjuntores.find(x=>x.dataset.servico===servico),base=doc.querySelector('.fichas');
    const a=d.getBoundingClientRect(),b=base.getBoundingClientRect();
    base.style.setProperty('--origem',(a.left+a.width/2-b.left)+'px');
  }
  for(const d of disjuntores)d.addEventListener('click',e=>{
    e.preventDefault();
    ligar(d.dataset.servico);
    // No celular a ficha fica abaixo dos trilhos: traz para a tela só se estiver escondida.
    doc.querySelector('.ficha.ligada').scrollIntoView({block:'nearest'});
  });
  // Links antigos, como /#ventilador-de-teto, abrem a ficha certa.
  function peloEndereco(){
    const ficha=fichas.find(f=>'#'+f.id===location.hash);
    if(!ficha)return false;
    ligar(ficha.dataset.servico);
    doc.getElementById('servicos').scrollIntoView();
    return true;
  }
  if(!peloEndereco())ligar(disjuntores[0].dataset.servico);
  window.addEventListener('hashchange',peloEndereco);

  const flutua=doc.querySelector('.zap-flutua');
  if('IntersectionObserver' in window){
    const visiveis=new Set();
    const vigia=new IntersectionObserver(itens=>{
      for(const i of itens){if(i.isIntersecting)visiveis.add(i.target);else visiveis.delete(i.target);}
      flutua.classList.toggle('guardado',visiveis.size>0);
    });
    doc.querySelectorAll('main .zap, .quadro').forEach(z=>vigia.observe(z));
  }
})();

# Atribuição de pedidos — correção local de 22/11/2026

A implementação reaproveita o coletor da proposta wallbox-atribuicao-local, sem modificar aquela pasta.

## Estado entregue

A coleta própria está desativada no cliente (js/privacy-config.js: attributionEnabled=false) e no servidor (WALLBOX_ATTRIBUTION_ENABLED precisa ser a string true). A API exige também attribution_consent === true no pedido. Esta escolha não autoriza a medição Google.

lead-consent.js prepara uma interface de escolha explícita, incluindo negar e revogar, habilitada somente pela configuração local. Não há autorização implícita por visita ou envio do formulário. A escolha fica no sessionStorage da aba. Negar/revogar elimina o contexto de atribuição dessa aba. Não remove retrospectivamente pedidos já aceitos no D1.

O candidato local adiciona escolhas independentes para Analytics e Ads em `google-measurement.js`. O carregamento das tags de medição fica bloqueado até que pelo menos uma das finalidades seja aceita. Configura somente os destinos aceitos e manteve os IDs existentes. Recusar ou revogar bloqueia novos eventos do site e não bloqueia o formulário. A revogação atualiza o estado do SDK já carregado e tenta remover cookies próprios conhecidos. Dados transmitidos previamente não são retirados, e complementos e configurações gerenciados na conta precisam ser revisados.

Antes de publicar: revisar o aviso, prazos de retenção, responsabilidades, transferências e configurações de GA4/Ads. Aprovar separadamente o código de consentimento e a ativação dos dois controles de atribuição. No preview, use destino de Google bloqueado ou uma propriedade de teste sem vínculo com Ads. Não exponha o site comercial a cliques de teste.

## Dados e limites

Com escolha válida, guarda UTMs filtradas, gclid/gbraid/wbraid separados, página de entrada sem query/fragmento e somente a origem do referrer externo. Mantém a primeira origem conhecida por aba; valores vazios não a apagam e campanhas contraditórias não são mescladas. Não persiste entre abas/dispositivos ou sessões.

A coleta só funciona nos hosts oficiais permitidos pelo coletor. Para homologar em outro hostname, adicionar explicitamente o host isolado à allowlist local antes do teste; não usar recursos de produção. A navegação anterior à escolha não é reconstruída: uma origem não coletada pode continuar desconhecida.

O horário do pedido é criado pelo servidor em UTC e apresentado no e-mail em America/Sao_Paulo. Página do formulário e UUID também vêm da validação do backend. Não são enviados dados de contato nem UUID do pedido ao GA4.

O e-mail informa origem/campanha declaradas, por exemplo, Google Ads por UTM cpc, Google orgânico declarado por UTM organic, social declarado, referência sem canal ou origem desconhecida. Gclid, UTM e referrer público não são prova de origem confirmada, e nenhum nome de campanha é recuperado do ID. Mostra apenas os nomes dos tipos de click ID presentes. O conteúdo é texto puro. UTMs com HTML, controles, URLs, e-mail e padrões evidentes de telefone são descartadas. Heurísticas podem descartar identificadores legítimos e não são um classificador universal de dados pessoais. Use o relatório autenticado do GA4 como evidência do canal da sessão em nível agregado, sem inferir o canal de uma linha do D1.

Migração 002 adiciona landing_page e entry_referrer_origin, sem preencher origens desconhecidas. A API precisa dessas colunas mesmo com a coleta desativada. Conferir o schema antes de executar a migração, que não deve ser repetida em colunas existentes.

## Idempotência

Novos pedidos usam hash v2 dos campos comerciais. Consentimento, referrer e UTMs podem mudar numa retentativa sem criar outro pedido ou sobrescrever a origem já salva. Hashes das versões anteriores continuam aceitos para o mesmo conteúdo anterior. Clientes de backend anterior não entendem o hash v2: rollback precisa conservar o backend corrigido ou aplicar uma correção compatível, conforme o runbook.

## Validação

Testes de coletor, interface mínima em VM, API, SQLite em memória e e-mail cobrem navegação, campos ausentes, campanha com espaço/barra vertical, negação, revogação, flags e conteúdo malicioso. Não equivalem a validação visual ou de rede no Brave/Cloudflare.

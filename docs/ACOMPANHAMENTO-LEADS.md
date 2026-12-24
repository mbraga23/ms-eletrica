# Acompanhamento comercial de Wallbox

Use uma planilha privada com uma linha por contato comercial e um registro separado por semana. O identificador interno do pedido do D1 pode servir para ligar o formulário ao atendimento. Para WhatsApp sem formulário, use um identificador interno próprio. Se uma pessoa enviar formulário e também falar no WhatsApp pelo mesmo orçamento, associe os dois registros ao mesmo contato. Mantenha o controle de produção separado do arquivo de homologação.

| Campo | Como preencher |
|---|---|
| Referência interna | ID do pedido ou referência local, sem copiar nome, telefone ou mensagens para a planilha de indicadores. |
| Competência | Data em Brasília, no padrão AAAA-MM-DD. Use o mesmo calendário ao comparar relatórios. |
| Natureza | Comercial, teste confirmado, duplicata do mesmo contato ou pendente de classificação. |
| Canal de atendimento | Formulário, WhatsApp recebido ou ambos. O clique no link é uma métrica técnica separada. |
| Evidência de origem | Declaração de campanha, identificador publicitário não verificado, referência, desconhecida ou fonte independente revisada. Guarde o tipo e o motivo da classificação. |
| Etapa | Recebido, qualificado, orçamento enviado, fechado, perdido. Registre a data de cada mudança. |
| Financeiro | Valor faturado, recebimento e custo direto, em colunas distintas. Serviço fechado e faturamento podem ocorrer em semanas diferentes. |

Na visão semanal, registre separadamente:

1. Pedidos aceitos no D1, teste confirmado, duplicatas verificadas e contatos comerciais deduplicados. Um pedido pode ser persistido sem evento do Google.
2. Eventos `wallbox_form_submit` no GA4. Use **event count** para eventos. Mostre aquisição de sessão em uma coluna separada e informe a data da extração. Limitações de consentimento, atraso e a definição de sessão explicam divergências potenciais.
3. Conversões no Google Ads por ação. Preserve as colunas **Conversões** e **Todas as conversões** como o Ads as define e informe se o relatório usa data da interação ou data de conversão. Mantenha o clique no WhatsApp separado da solicitação de orçamento.
4. Mensagens de WhatsApp efetivamente recebidas, contatos deduplicados, orçamentos enviados, fechamentos, faturamento, recebimento e custo direto. Contabilize a conversa quando a empresa a recebeu, sem copiar seu conteúdo para o Google.

O pedido de verificação de 22/11/2026 às 16h38 foi informado pelo operador como teste. Use o registro operacional e seu ID confirmado para excluí-lo somente da planilha comercial. Não apague a linha do D1, altere métricas históricas ou exclua registros por faixa de horário. Uma faixa pode incluir um pedido legítimo. Os exemplos A–F da homologação usam um banco descartável.

## Origem e custos

As UTMs, as referências do navegador e os identificadores da URL são sinais declarados. Uma campanha reconhecida em um relatório autenticado de GA4 ou Ads é uma evidência daquela dimensão do relatório. Sem uma conciliação autorizada com um identificador comum, a sessão do GA4 não é vinculada a um pedido específico. Mantenha resultados que só têm origem declarada em coluna própria. Pesquisa orgânica confirmada exige uma fonte confiável, como a dimensão de aquisição de sessão do GA4 para o agregado, e não é deduzida da ausência de UTMs.

- Custo por contato real atribuível = gasto da campanha no período dividido pelos contatos comerciais recebidos, únicos e atribuíveis à campanha conforme a regra registrada.
- Custo por aquisição = gasto dividido pelos serviços fechados atribuíveis na mesma coorte. Registre o atraso entre o clique e o fechamento.
- Rentabilidade = receita dos serviços atribuíveis menos custos diretos dos serviços e gasto de mídia. Informe se a base é faturamento ou recebimento.

Se o denominador for zero ou a origem não puder ser validada, deixe o indicador como indisponível. Atribuição declarada pode ser mostrada como uma estimativa separada, com limites explícitos. Não use taxa de clique no WhatsApp como taxa de recebimento de mensagens.

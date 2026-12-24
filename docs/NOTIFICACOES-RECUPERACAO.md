# Recuperação de notificações Wallbox

## Arquitetura preparada

Pages continua recebendo o formulário. Quando WALLBOX_OUTBOX_ENABLED=true, insere pedido e linha da outbox na mesma transação D1 batch. Não depende de waitUntil para preservar a pendência. A tentativa imediata é uma otimização; workers/notifications.js prepara um Worker separado com scheduled() para recuperar pendências em cron. Não foi criado serviço externo.

A opção D1 + cron mantém o banco existente e evita adicionar fila paga ou serviço de terceiros nesta etapa. Cloudflare Queues seria alternativa para maior volume, mas a publicação entre banco e fila ainda exigiria uma outbox para evitar perder jobs entre duas gravações.

Quando a flag está ausente/falsa, mantém o modo anterior de envio assíncrono Resend; não há garantia de recuperação nesse modo. A migração não faz backfill de pedidos antigos, pois eles podem já ter sido notificados.

## Estados e limites

- pending: persistido, aguardando configuração/tentativa.
- sending: lease exclusivo de 120 segundos; outro executor não envia simultaneamente.
- accepted: Resend respondeu com ID válido. Não significa entrega.
- delivered: webhook assinado email.delivered, entrega ao servidor do destinatário; não comprova leitura.
- failed: erro permanente HTTP ou evento de falha/bounce/complaint/suppression. Requer avaliação.
- manual_review: limite de tentativas, janela de segurança ou conflito. Não reenvia automaticamente.

O destinatário, corpo e remetente ficam congelados antes da primeira chamada. A chave é wallbox-lead/<UUID>. Até oito tentativas, backoff de 30 segundos até uma hora, respeito a Retry-After e parada antes de 23 horas desde a primeira tentativa. Resend documenta retenção de chave por 24 horas. Falha ambígua depois dessa janela exige conciliação, nunca reset automático da fila.

O Worker busca até dez pedidos por execução, sequencialmente, e concilia eventos já recebidos. Agenda sugerida: a cada cinco minutos, em UTC. Confirmar limites/custos da conta e configurar somente após aprovação. Sem cron operante, a tentativa imediata pode funcionar, mas não há recuperação garantida após a requisição terminar.

## Webhook

Rota Pages: POST /api/wallbox-leads/resend-webhook, já coberta por _routes.json.
Secret: RESEND_WEBHOOK_SECRET. Verifica HMAC-SHA256 sobre corpo bruto e headers Svix, tolerância temporal de cinco minutos, limite de 64 KiB e ID único do evento. Guarda somente IDs, tipo e horários, nunca payload bruto/destinatário. Eventos fora de ordem não fazem email.sent substituir delivered.

Configurar no Resend: email.sent, email.delivered, email.delivery_delayed, email.bounced, email.failed, email.complained e email.suppressed. Eventos podem chegar antes do retorno do envio; são guardados e conciliados após o ID do provedor ser persistido. Segredo ausente responde 503; assinatura inválida, 401.

## Preparação e publicação (somente após aprovação)

1. Conferir deploy atual, commit e schema D1 em leitura. Guardar referência de recuperação/backup.
2. Em homologação isolada, aplicar schema atual para banco novo ou migrações 001/002 conforme colunas existentes; aplicar 003.
3. Publicar Pages e Worker em homologação com banco, Turnstile, destinatário e segredos próprios. Bloquear hits Google ou usar propriedade de teste.
4. Aprovar migrações e repetir o procedimento no banco correto de produção antes do código dependente.
5. Configurar Pages e Worker com WALLBOX_LEADS_DB, RESEND_API_KEY, WALLBOX_ALERT_EMAIL e WALLBOX_OUTBOX_ENABLED=true. Worker usa o mesmo banco dos pedidos desse ambiente. Não duplicar o envio por outro agendador.
6. Configurar o secret do webhook no Pages e registrar a URL no Resend. Publicar o Worker com cron aprovado. Não há endpoint público de disparo no Worker (fetch retorna 404).
7. Verificar um pedido de teste em ambiente isolado; em produção, conciliar o próximo pedido real. Qualquer teste artificial de produção exige autorização específica.

O Worker deve ser empacotado com seus imports (functions/lib/notification-outbox.js e functions/api/wallbox-leads/notify.js) usando a ferramenta oficial de publicação, sem copiar somente o arquivo de entrada. Nenhuma ferramenta ou serviço pago foi instalado. Build/workerd e preview remoto ainda dependem do ambiente autorizado.

## Operação sem dados pessoais

Executar db/notification-health.sql em modo leitura. Alertas operacionais devem observar pending vencidos, sending com lease expirado, failed/manual_review e accepted sem evento final. O Worker registra somente contagens por resultado; não foi instalado monitor externo de incidentes.

Para falhas transitórias, a fila recupera automaticamente dentro dos limites. Para failed/manual_review, consultar o ID Resend no painel e decidir se o proprietário já recebeu o aviso. **Não** executar UPDATE para pending nem trocar UUID/chave indiscriminadamente. Se houve aceite ou entrega, reconciliar o estado por evidência do provedor. Se comprovadamente não houve envio, preparar uma ação específica, com registro e aprovação.

payload_json contém uma cópia da notificação com dados de contato, protegida pelo mesmo acesso do D1. Incluir essa tabela e os eventos na política de retenção/exclusão; não exportar para relatórios públicos. Consultas de saúde não retornam nomes, telefones ou conteúdo.

## Rollback

- Pausar novas tentativas desligando WALLBOX_OUTBOX_ENABLED no Worker; pedidos já pendentes permanecem no D1.
- Para interromper a criação de novos jobs, desligar a mesma flag no Pages. Isso retorna ao aviso assíncrono anterior para novos pedidos; pendências antigas precisam ser conciliadas.
- Preservar tabelas/colunas novas. Não executar DROP nem restaurar backup por cima de pedidos recentes.
- Preferir rollback do frontend e correção progressiva do backend. O backend anterior não reconhece hashes v2; restaurá-lo pode causar 409 em retries de pedidos criados pela nova versão. Não fazer rollback integral sem plano compatível para esses pedidos.
- Desativar somente o webhook não pausa envios; apenas impede confirmação de entrega.

## Referências verificadas

[D1 batch transacional](https://developers.cloudflare.com/d1/worker-api/d1-database/).
[Idempotência Resend por 24 horas](https://resend.com/docs/dashboard/emails/idempotency-keys).
[Eventos Resend e significado de entrega](https://resend.com/docs/webhooks/event-types).
[Assinatura de webhooks](https://resend.com/docs/webhooks/verify-webhooks-requests) e [verificação manual Svix](https://docs.svix.com/receiving/verifying-payloads/how-manual).
[Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).

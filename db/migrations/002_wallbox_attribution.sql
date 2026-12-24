-- Migração aditiva: execute uma única vez no banco correto, antes do deploy.
-- As solicitações antigas permanecem sem dados de entrada, que não podem ser recuperados.
ALTER TABLE wallbox_leads ADD COLUMN landing_page TEXT;
ALTER TABLE wallbox_leads ADD COLUMN entry_referrer_origin TEXT;

-- Executar somente após aprovação, antes de WALLBOX_OUTBOX_ENABLED=true.
-- Sem backfill: pedidos anteriores podem já ter sido notificados.
CREATE TABLE IF NOT EXISTS wallbox_notification_outbox (
  lead_id TEXT PRIMARY KEY REFERENCES wallbox_leads(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','accepted','delivered','failed','manual_review')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  first_attempt_at INTEGER,
  lease_token TEXT,
  lease_until INTEGER NOT NULL DEFAULT 0,
  provider_id TEXT UNIQUE,
  payload_json TEXT,
  last_error TEXT,
  last_event_at INTEGER NOT NULL DEFAULT 0,
  last_event_type TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wallbox_notification_due ON wallbox_notification_outbox(status,next_attempt_at,lease_until);
CREATE TABLE IF NOT EXISTS wallbox_notification_events (
  event_id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wallbox_notification_provider_events ON wallbox_notification_events(provider_id,occurred_at);

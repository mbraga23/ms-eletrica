-- Somente leitura. Não mostra cadastros, payload, tokens nem identificadores publicitários.
SELECT status,COUNT(*) AS total,MIN(created_at) AS oldest_created_epoch
FROM wallbox_notification_outbox GROUP BY status;

SELECT COUNT(*) AS overdue_pending
FROM wallbox_notification_outbox WHERE status='pending' AND next_attempt_at < unixepoch()-600;

SELECT COUNT(*) AS expired_leases
FROM wallbox_notification_outbox WHERE status='sending' AND lease_until < unixepoch();

SELECT COUNT(*) AS accepted_without_final_event_over_24h
FROM wallbox_notification_outbox WHERE status='accepted' AND updated_at < unixepoch()-86400;

SELECT last_error,COUNT(*) AS total
FROM wallbox_notification_outbox WHERE status IN ('failed','manual_review') GROUP BY last_error;

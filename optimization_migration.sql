-- ============================================================
-- OPTIMIZATION MIGRATION — Scale to 100k-300k blasts/day
-- Run this ONCE on your MySQL database
-- Compatible with MySQL 5.7+
-- ============================================================

-- ────────────────────────────────────────────────────────────
-- 1. COMPOSITE INDEXES on wa_queue
--    Removes full-table scans on the biggest operational table
-- ────────────────────────────────────────────────────────────
ALTER TABLE wa_queue ADD INDEX idx_queue_status_date (status, created_date);
ALTER TABLE wa_queue ADD INDEX idx_queue_uniqueid (uniqueid);
ALTER TABLE wa_queue ADD INDEX idx_queue_consumer (consumer_id, status);
ALTER TABLE wa_queue ADD INDEX idx_queue_batchid (batch_id);

-- ────────────────────────────────────────────────────────────
-- 2. INDEX on wa_messages
-- ────────────────────────────────────────────────────────────
ALTER TABLE wa_messages ADD INDEX idx_messages_batch (batch_id);
ALTER TABLE wa_messages ADD INDEX idx_messages_date (created_date);

-- ────────────────────────────────────────────────────────────
-- 3. INDEX on wa_message_status (webhook high-write table)
--    Webhook stores up to 900k status events/day
-- ────────────────────────────────────────────────────────────
ALTER TABLE wa_message_status ADD INDEX idx_msgstatus_waid (wa_message_id);

-- ────────────────────────────────────────────────────────────
-- 4. INDEX on wa_sent_log
--    Consumer dedup: SELECT id FROM wa_sent_log WHERE uniqueid=?
--    Webhook link:   SELECT uniqueid FROM wa_sent_log WHERE wa_message_id=?
-- ────────────────────────────────────────────────────────────
ALTER TABLE wa_sent_log ADD INDEX idx_sentlog_uniqueid (uniqueid);
ALTER TABLE wa_sent_log ADD INDEX idx_sentlog_waid (wa_message_id);

-- ────────────────────────────────────────────────────────────
-- 5. Add pre-stored progress counters to wa_batches
--    Replaces expensive live COUNT(*) subquery in GET /api/batches.
--    consumer.js will now atomically INCREMENT these on each sent/failed.
-- ────────────────────────────────────────────────────────────
ALTER TABLE wa_batches
  ADD COLUMN sent_count   INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN failed_count INT UNSIGNED NOT NULL DEFAULT 0;

-- ────────────────────────────────────────────────────────────
-- Done!
-- ────────────────────────────────────────────────────────────
SELECT 'Optimization migration complete!' AS status;

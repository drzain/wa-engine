-- ============================================================
-- WA BLAST SYSTEM - DATABASE MIGRATION
-- Database: wa_fifsim | MySQL 5.7+
-- ============================================================
-- STRATEGY: Tabel baru dibuat di samping tabel lama.
--           Trigger lama di-DROP karena menyebabkan cascading lock.
-- ============================================================

-- ------------------------------------------------------------
-- 1. DROP ALL OLD TRIGGERS (penyebab utama table lock)
-- ------------------------------------------------------------
DROP TRIGGER IF EXISTS `__before_wa_data`;
DROP TRIGGER IF EXISTS `__after_wa_data`;
DROP TRIGGER IF EXISTS `__after_insert_wa_bulk_sent`;
DROP TRIGGER IF EXISTS `__after_insert_wa_bulk_unsent`;

-- ------------------------------------------------------------
-- 2. wa_messages — Master data pesan (replaces wa_data + wa_temp)
--    Minimal index, hanya yang dipakai query
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_messages` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `uniqueid` VARCHAR(64) NOT NULL,
  `wanumber` VARCHAR(20) NOT NULL,
  `masking` VARCHAR(32) DEFAULT NULL,
  `template_name` VARCHAR(128) DEFAULT NULL,
  `message` TEXT NOT NULL COMMENT 'param1|param2|... separated by pipe',
  `image_url` VARCHAR(512) DEFAULT NULL,
  `client` VARCHAR(128) DEFAULT NULL,
  `created_by` VARCHAR(128) DEFAULT NULL,
  `source_file` VARCHAR(512) DEFAULT NULL,
  `created_date` DATE NOT NULL,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_uniqueid` (`uniqueid`),
  KEY `idx_created_date` (`created_date`),
  KEY `idx_client` (`client`),
  KEY `idx_template` (`template_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Master data pesan WA blast - satu row per pesan';

-- ------------------------------------------------------------
-- 3. wa_queue — Antrian pengiriman (replaces wa_bulk_queue)
--    Status flow: pending → claimed → sent / failed
--    Failed bisa retry → kembali ke pending
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_queue` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `uniqueid` VARCHAR(64) NOT NULL,
  `status` ENUM('pending','claimed','sent','failed') NOT NULL DEFAULT 'pending',
  `consumer_id` VARCHAR(64) DEFAULT NULL COMMENT 'ID consumer yg claim row ini',
  `attempt` TINYINT NOT NULL DEFAULT 0,
  `max_attempt` TINYINT NOT NULL DEFAULT 3,
  `claimed_at` DATETIME DEFAULT NULL,
  `processed_at` DATETIME DEFAULT NULL,
  `created_date` DATE NOT NULL,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_uniqueid` (`uniqueid`),
  -- Index utama untuk atomic claim query:
  -- UPDATE wa_queue SET status='claimed' WHERE status='pending' AND created_date=? LIMIT N
  KEY `idx_claim` (`status`, `created_date`),
  KEY `idx_consumer` (`consumer_id`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Queue antrian pengiriman - atomic claim, no trigger';

-- ------------------------------------------------------------
-- 4. wa_sent_log — Log sukses kirim (replaces wa_bulk_sent)
--    Juga berfungsi sebagai deduplication check
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_sent_log` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `uniqueid` VARCHAR(64) NOT NULL,
  `wa_message_id` VARCHAR(256) DEFAULT NULL COMMENT 'Message ID dari Meta API',
  `wanumber` VARCHAR(20) DEFAULT NULL,
  `respon_code` VARCHAR(32) DEFAULT NULL,
  `respon_body` TEXT DEFAULT NULL,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_uniqueid` (`uniqueid`),
  KEY `idx_created` (`created_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Log pesan berhasil dikirim - UNIQUE uniqueid untuk dedup';

-- ------------------------------------------------------------
-- 5. wa_error_log — Log gagal kirim (replaces wa_bulk_unsent + wa_response_error)
--    Satu tabel gabungan, support multiple attempt per uniqueid
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_error_log` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `uniqueid` VARCHAR(64) NOT NULL,
  `http_code` INT DEFAULT NULL,
  `error_message` TEXT DEFAULT NULL,
  `attempt` TINYINT NOT NULL DEFAULT 1,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_uniqueid` (`uniqueid`),
  KEY `idx_created` (`created_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Log error pengiriman - support multi attempt per uniqueid';

-- ------------------------------------------------------------
-- 6. wa_producer_logs — Log aktivitas producer (BARU)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_producer_logs` (
  `id` INT(11) NOT NULL AUTO_INCREMENT,
  `batch_id` VARCHAR(64) NOT NULL,
  `message_count` INT NOT NULL DEFAULT 0,
  `status` ENUM('sent','error') NOT NULL DEFAULT 'sent',
  `error_message` TEXT DEFAULT NULL,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_batch` (`batch_id`),
  KEY `idx_created` (`created_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Audit log producer Kafka batches';

-- ============================================================
-- VERIFY
-- ============================================================
-- Setelah migration, jalankan:
-- SHOW TABLES LIKE 'wa_%';
-- SHOW TRIGGERS;  -- harus kosong (0 triggers)

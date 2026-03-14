-- ============================================================
-- REPORTING & ARCHIVING TABLES (Phase 3)
-- Database: wa_fifsim
-- ============================================================

-- ------------------------------------------------------------
-- 1. wa_report_daily — Aggregated daily reporting
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_report_daily` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `report_date` DATE NOT NULL COMMENT 'Tanggal report (H-1)',
  `client` VARCHAR(128) NOT NULL COMMENT 'Nama klien',
  `template_name` VARCHAR(128) NOT NULL COMMENT 'Nama template',
  `total_processed` INT NOT NULL DEFAULT 0 COMMENT 'Total attempt ke API',
  `total_sent` INT NOT NULL DEFAULT 0 COMMENT 'Total sukses API (status=sent)',
  `total_failed` INT NOT NULL DEFAULT 0 COMMENT 'Total gagal API (status=failed)',
  `meta_delivered` INT NOT NULL DEFAULT 0 COMMENT 'Total webhook status = delivered',
  `meta_read` INT NOT NULL DEFAULT 0 COMMENT 'Total webhook status = read',
  `meta_failed` INT NOT NULL DEFAULT 0 COMMENT 'Total webhook status = failed',
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_report_daily` (`report_date`, `client`, `template_name`),
  KEY `idx_report_date` (`report_date`),
  KEY `idx_client` (`client`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Aggregated daily report untuk dashboard terpusat (Fast Query)';

-- ------------------------------------------------------------
-- 2. wa_messages_history — Cold Storage untuk Pesan > 7 Hari
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_messages_history` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `uniqueid` VARCHAR(128) NOT NULL,
  `wa_message_id` VARCHAR(256) DEFAULT NULL COMMENT 'ID dari Meta',
  `wanumber` VARCHAR(20) NOT NULL,
  `masking` VARCHAR(64) DEFAULT NULL,
  `template_name` VARCHAR(128) DEFAULT NULL,
  `message` TEXT DEFAULT NULL,
  `client` VARCHAR(128) DEFAULT NULL,
  `created_by` VARCHAR(64) DEFAULT NULL,
  `source_file` VARCHAR(256) DEFAULT NULL,
  `final_status` VARCHAR(32) NOT NULL COMMENT 'sent|failed',
  `meta_final_status` VARCHAR(32) DEFAULT NULL COMMENT 'delivered|read|failed',
  `error_message` TEXT DEFAULT NULL,
  `created_timestamp` DATETIME NOT NULL COMMENT 'Timestamp asal pesan dibuat',
  `processed_timestamp` DATETIME DEFAULT NULL COMMENT 'Timestamp selesai proses',
  `archived_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Kapan data ini dipindahkan ke history',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_uniqueid_hist` (`uniqueid`),
  KEY `idx_wanumber_hist` (`wanumber`),
  KEY `idx_client_hist` (`client`),
  KEY `idx_created_ts_hist` (`created_timestamp`),
  KEY `idx_archived_ts_hist` (`archived_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Cold Storage: Data pesan > 7 hari yang dihapus dari operasional';

-- ------------------------------------------------------------
-- 3. wa_incoming_history — Cold Storage untuk Pesan Masuk > 7 Hari
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_incoming_history` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `wa_message_id` VARCHAR(256) NOT NULL,
  `from_number` VARCHAR(20) NOT NULL,
  `from_name` VARCHAR(256) DEFAULT NULL,
  `message_type` VARCHAR(32) NOT NULL,
  `text_body` TEXT DEFAULT NULL,
  `media_id` VARCHAR(256) DEFAULT NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `event_timestamp` DATETIME DEFAULT NULL,
  `archived_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_wa_msg_id_hist` (`wa_message_id`),
  KEY `idx_from_hist` (`from_number`),
  KEY `idx_event_ts_hist` (`event_timestamp`),
  KEY `idx_archived_ts_hist` (`archived_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Cold Storage: Pesan masuk > 7 hari';

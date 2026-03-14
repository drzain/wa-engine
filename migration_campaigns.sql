-- ============================================================
-- CAMPAIGN BATCH TRACKING (Phase 5)
-- Database: wa_fifsim
-- ============================================================

-- 1. Create wa_batches table to track uploaded files
CREATE TABLE IF NOT EXISTS `wa_batches` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `batch_id` VARCHAR(64) NOT NULL,
  `campaign_type` VARCHAR(64) NOT NULL,
  `template_name` VARCHAR(128) NOT NULL,
  `source_file` VARCHAR(255) NOT NULL,
  `total_data` INT NOT NULL DEFAULT 0,
  `status` VARCHAR(32) NOT NULL DEFAULT 'paused' COMMENT 'paused | running | completed',
  `client_code` VARCHAR(64) NOT NULL,
  `created_by` VARCHAR(64) NOT NULL,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_batch_id` (`batch_id`),
  KEY `idx_batch_date` (`created_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. Add batch_id to wa_messages to link messages to a specific upload batch
--    We use IF NOT EXISTS concept via a safe alter script or just add it.
--    Normally in MySQL we can't do IF NOT EXISTS for ADD COLUMN easily, 
--    but we'll assume it's safe to just run. (If it fails, we ignore or wrap in SP)
ALTER TABLE `wa_messages` ADD COLUMN `batch_id` VARCHAR(64) DEFAULT NULL AFTER `uniqueid`;
ALTER TABLE `wa_messages` ADD INDEX `idx_wa_msgs_batch` (`batch_id`);

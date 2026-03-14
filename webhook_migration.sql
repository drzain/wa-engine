-- ============================================================
-- WEBHOOK TABLES — Meta WhatsApp Callback Storage
-- Database: wa_fifsim | MySQL 5.7+
-- ============================================================

-- ------------------------------------------------------------
-- 1. wa_webhook_log — Raw webhook payload log (audit trail)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_webhook_log` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `event_type` VARCHAR(64) NOT NULL COMMENT 'messages|statuses|template_status|account_alerts|errors',
  `payload` JSON DEFAULT NULL COMMENT 'Raw JSON payload dari Meta',
  `processed` TINYINT(1) NOT NULL DEFAULT 0,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_event_type` (`event_type`),
  KEY `idx_processed` (`processed`),
  KEY `idx_created` (`created_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Raw webhook payload log — semua request dari Meta disimpan di sini';

-- ------------------------------------------------------------
-- 2. wa_message_status — Status update per message
--    (sent → delivered → read / failed)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_message_status` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `wa_message_id` VARCHAR(256) NOT NULL COMMENT 'Message ID dari Meta (wamid.xxx)',
  `recipient` VARCHAR(20) DEFAULT NULL COMMENT 'Phone number penerima',
  `status` VARCHAR(32) NOT NULL COMMENT 'sent|delivered|read|failed',
  `error_code` INT DEFAULT NULL COMMENT 'Error code jika failed',
  `error_title` VARCHAR(256) DEFAULT NULL,
  `error_message` TEXT DEFAULT NULL,
  `conversation_id` VARCHAR(256) DEFAULT NULL COMMENT 'Conversation ID dari Meta',
  `conversation_origin` VARCHAR(64) DEFAULT NULL COMMENT 'business_initiated|user_initiated|referral_conversion',
  `pricing_model` VARCHAR(32) DEFAULT NULL,
  `billable` TINYINT(1) DEFAULT NULL,
  `event_timestamp` DATETIME DEFAULT NULL COMMENT 'Timestamp event dari Meta',
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_wa_msg_id` (`wa_message_id`),
  KEY `idx_recipient` (`recipient`),
  KEY `idx_status` (`status`),
  KEY `idx_event_ts` (`event_timestamp`),
  KEY `idx_created` (`created_timestamp`),
  KEY `idx_msg_status` (`wa_message_id`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Status update per message dari Meta webhook';

-- ------------------------------------------------------------
-- 3. wa_incoming_message — Pesan masuk dari customer
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_incoming_message` (
  `id` BIGINT NOT NULL AUTO_INCREMENT,
  `wa_message_id` VARCHAR(256) NOT NULL COMMENT 'Message ID dari Meta',
  `from_number` VARCHAR(20) NOT NULL COMMENT 'Sender phone number',
  `from_name` VARCHAR(256) DEFAULT NULL COMMENT 'Sender profile name',
  `message_type` VARCHAR(32) NOT NULL COMMENT 'text|image|video|document|audio|location|contacts|sticker|button|interactive|reaction',
  `text_body` TEXT DEFAULT NULL COMMENT 'Isi teks pesan',
  `media_id` VARCHAR(256) DEFAULT NULL COMMENT 'Media ID untuk image/video/doc/audio',
  `media_mime_type` VARCHAR(128) DEFAULT NULL,
  `media_sha256` VARCHAR(128) DEFAULT NULL,
  `media_caption` TEXT DEFAULT NULL,
  `media_filename` VARCHAR(512) DEFAULT NULL COMMENT 'Original filename untuk document',
  `latitude` DECIMAL(10,7) DEFAULT NULL COMMENT 'Untuk location message',
  `longitude` DECIMAL(10,7) DEFAULT NULL COMMENT 'Untuk location message',
  `location_name` VARCHAR(256) DEFAULT NULL,
  `location_address` TEXT DEFAULT NULL,
  `button_text` VARCHAR(256) DEFAULT NULL COMMENT 'Button reply text',
  `button_payload` VARCHAR(256) DEFAULT NULL COMMENT 'Button payload',
  `reaction_emoji` VARCHAR(16) DEFAULT NULL COMMENT 'Reaction emoji',
  `reaction_message_id` VARCHAR(256) DEFAULT NULL COMMENT 'Message ID yang di-react',
  `context_message_id` VARCHAR(256) DEFAULT NULL COMMENT 'Replied-to message ID',
  `context_forwarded` TINYINT(1) DEFAULT 0 COMMENT 'Apakah forwarded message',
  `is_read` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Sudah dibaca admin atau belum',
  `event_timestamp` DATETIME DEFAULT NULL COMMENT 'Timestamp dari Meta',
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_wa_msg_id` (`wa_message_id`),
  KEY `idx_from` (`from_number`),
  KEY `idx_type` (`message_type`),
  KEY `idx_read` (`is_read`),
  KEY `idx_event_ts` (`event_timestamp`),
  KEY `idx_created` (`created_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Pesan masuk dari customer via WhatsApp';

-- ------------------------------------------------------------
-- 4. wa_template_status — Template approval status updates
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_template_status` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `template_name` VARCHAR(128) NOT NULL,
  `event` VARCHAR(32) NOT NULL COMMENT 'APPROVED|REJECTED|PENDING_DELETION|DELETED|DISABLED|PAUSED|APPEAL_APPROVED',
  `reason` TEXT DEFAULT NULL COMMENT 'Rejection reason if any',
  `previous_category` VARCHAR(64) DEFAULT NULL,
  `new_category` VARCHAR(64) DEFAULT NULL,
  `wa_message_template_id` VARCHAR(128) DEFAULT NULL COMMENT 'Template ID dari Meta',
  `event_timestamp` DATETIME DEFAULT NULL,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_template` (`template_name`),
  KEY `idx_event` (`event`),
  KEY `idx_created` (`created_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Template status updates dari Meta — track approval/rejection';

-- ------------------------------------------------------------
-- 5. wa_account_alert — Account-level alerts
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_account_alert` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `alert_type` VARCHAR(64) NOT NULL COMMENT 'PHONE_NUMBER_QUALITY_UPDATE|ACCOUNT_UPDATE|etc',
  `details` JSON DEFAULT NULL,
  `event_timestamp` DATETIME DEFAULT NULL,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_type` (`alert_type`),
  KEY `idx_created` (`created_timestamp`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
COMMENT='Account-level alerts dan quality updates';

-- ============================================================
-- Link wa_message_status back to our wa_sent_log via wa_message_id
-- This allows tracking: our uniqueid → wa_message_id → delivery status
-- ============================================================

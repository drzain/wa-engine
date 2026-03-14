-- ============================================================
-- USER MANAGEMENT & RBAC TABLES (Phase 4)
-- Database: wa_fifsim
-- ============================================================

-- ------------------------------------------------------------
-- 1. wa_clients — Master Klien
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_clients` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `client_code` VARCHAR(64) NOT NULL,
  `client_name` VARCHAR(128) NOT NULL,
  `api_key` VARCHAR(128) DEFAULT NULL COMMENT 'For API Integration',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_client_code` (`client_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Insert Default Client
INSERT IGNORE INTO `wa_clients` (`client_code`, `client_name`) VALUES 
('internal_hq', 'Internal Headquarter'),
('client1', 'Client Alpha'),
('client2', 'Client Beta');

-- ------------------------------------------------------------
-- 2. wa_users — Data User & Role
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `wa_users` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(64) NOT NULL,
  `password_hash` VARCHAR(256) NOT NULL,
  `full_name` VARCHAR(128) NOT NULL,
  `role` VARCHAR(32) NOT NULL COMMENT 'superadmin | clientadmin | cs',
  `client_id` INT DEFAULT NULL COMMENT 'NULL for superadmin, otherwise tied to wa_clients',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `last_login` DATETIME DEFAULT NULL,
  `created_timestamp` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_username` (`username`),
  KEY `idx_client_role` (`client_id`, `role`),
  CONSTRAINT `fk_wa_users_client` FOREIGN KEY (`client_id`) REFERENCES `wa_clients` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Insert Default Users (Password is 'password123' for all)
-- bcrypt hash for 'password123': $2b$10$xyz... (Let's use a standard bcrypt hash or let the node app create it)
-- To make it easy to test right away without running register endpoint, we will insert raw MD5 or let Node Auth handle bcrypt.
-- For standard NextAuth + bcrypt, we will seed via a Node script to get proper hashes.

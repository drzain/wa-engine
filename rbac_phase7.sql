-- Create Roles Table
CREATE TABLE IF NOT EXISTS wa_roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role_name VARCHAR(50) UNIQUE NOT NULL,
  permissions JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Insert Default Legacy Roles so we don't break existing setups
INSERT IGNORE INTO wa_roles (id, role_name, permissions) VALUES 
(1, 'Super Admin', '["dashboard", "upload", "inbox", "templates", "users", "roles"]'),
(2, 'Client Admin', '["dashboard", "upload", "templates"]'),
(3, 'CS Operator', '["inbox"]');

-- Add role_id to wa_users if it doesn't exist
SET @dbname = 'wa_fifsim';
SET @tablename = 'wa_users';
SET @columnname = 'role_id';
SET @preparedStatement = (SELECT IF(
  (
    SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
    WHERE
      (table_name = @tablename)
      AND (table_schema = @dbname)
      AND (column_name = @columnname)
  ) > 0,
  "SELECT 1",
  "ALTER TABLE wa_users ADD COLUMN role_id INT NULL;"
));
PREPARE alterIfNotExists FROM @preparedStatement;
EXECUTE alterIfNotExists;
DEALLOCATE PREPARE alterIfNotExists;

-- Map legacy ENUM values to role_id
UPDATE wa_users SET role_id = 1 WHERE role = 'superadmin' AND role_id IS NULL;
UPDATE wa_users SET role_id = 2 WHERE role = 'clientadmin' AND role_id IS NULL;
UPDATE wa_users SET role_id = 3 WHERE role = 'operator' AND role_id IS NULL;

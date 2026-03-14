-- ============================================================
-- SEED DATA — 50 Dummy Messages + Queue for Testing
-- Database: wa_fifsim
-- ============================================================

-- Clear previous test data
DELETE FROM wa_error_log;
DELETE FROM wa_sent_log;
DELETE FROM wa_queue;
DELETE FROM wa_messages;

-- ============================================================
-- INSERT 50 dummy messages + queue entries
-- Template: redaksi_waofficialaaa, marketing_fifaaaa, redaksi_waofficial2aaaa
-- Masking: FIF, Long Number
-- ============================================================

INSERT INTO wa_messages (uniqueid, wanumber, masking, template_name, message, client, created_by, source_file, created_date, created_timestamp) VALUES
('WA-20260314-0001', '081234560001', 'FIF', 'redaksi_waofficialaaa', 'Ahmad Budiman|500000|2026-03-14|MOTOR-001', 'client1', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0002', '081234560002', 'FIF', 'marketing_fifaaaa', 'Siti Rahayu|750000|2026-03-20|MOTOR-002', 'client1', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0003', '081234560003', 'Long Number', 'redaksi_waofficial2aaaa', 'Budi Santoso|1200000|2026-03-25|MOTOR-003', 'client1', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0004', '081234560004', 'FIF', 'redaksi_waofficialaaa', 'Dewi Lestari|300000|2026-03-14|MOTOR-004', 'client2', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0005', '081234560005', 'FIF', 'marketing_fifaaaa', 'Andi Wijaya|450000|2026-03-18|MOTOR-005', 'client2', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0006', '081234560006', 'Long Number', 'redaksi_waofficialaaa', 'Rina Susanti|820000|2026-03-22|MOTOR-006', 'client1', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0007', '081234560007', 'FIF', 'redaksi_waofficial2aaaa', 'Joko Prasetyo|650000|2026-03-15|MOTOR-007', 'client1', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0008', '081234560008', 'FIF', 'marketing_fifaaaa', 'Mega Putri|980000|2026-03-19|MOTOR-008', 'client2', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0009', '081234560009', 'Long Number', 'redaksi_waofficialaaa', 'Hendra Gunawan|1100000|2026-03-28|MOTOR-009', 'client1', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0010', '081234560010', 'FIF', 'redaksi_waofficialaaa', 'Nur Hidayah|400000|2026-03-16|MOTOR-010', 'client2', 'admin', 'upload_20260314.xlsx', CURDATE(), NOW()),
('WA-20260314-0011', '082345670011', 'FIF', 'marketing_fifaaaa', 'Rudi Hartono|550000|2026-03-14|MOTOR-011', 'client1', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0012', '082345670012', 'Long Number', 'redaksi_waofficial2aaaa', 'Fitri Amalia|670000|2026-03-21|MOTOR-012', 'client1', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0013', '082345670013', 'FIF', 'redaksi_waofficialaaa', 'Doni Kusuma|890000|2026-03-17|MOTOR-013', 'client2', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0014', '082345670014', 'FIF', 'marketing_fifaaaa', 'Lina Marlina|320000|2026-03-23|MOTOR-014', 'client1', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0015', '082345670015', 'Long Number', 'redaksi_waofficialaaa', 'Yoga Prabowo|1450000|2026-03-26|MOTOR-015', 'client2', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0016', '082345670016', 'FIF', 'redaksi_waofficial2aaaa', 'Tari Wulandari|780000|2026-03-14|MOTOR-016', 'client1', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0017', '082345670017', 'FIF', 'marketing_fifaaaa', 'Fajar Nugroho|920000|2026-03-19|MOTOR-017', 'client2', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0018', '082345670018', 'Long Number', 'redaksi_waofficialaaa', 'Maya Sari|510000|2026-03-24|MOTOR-018', 'client1', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0019', '082345670019', 'FIF', 'redaksi_waofficialaaa', 'Irfan Maulana|630000|2026-03-15|MOTOR-019', 'client2', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0020', '082345670020', 'FIF', 'marketing_fifaaaa', 'Ratna Dewi|1050000|2026-03-27|MOTOR-020', 'client1', 'admin', 'upload_20260314_b.xlsx', CURDATE(), NOW()),
('WA-20260314-0021', '085678900021', 'Long Number', 'redaksi_waofficial2aaaa', 'Bayu Setiawan|480000|2026-03-14|MOTOR-021', 'client2', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0022', '085678900022', 'FIF', 'redaksi_waofficialaaa', 'Indah Permata|720000|2026-03-18|MOTOR-022', 'client1', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0023', '085678900023', 'FIF', 'marketing_fifaaaa', 'Arif Rahman|350000|2026-03-22|MOTOR-023', 'client2', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0024', '085678900024', 'Long Number', 'redaksi_waofficialaaa', 'Siska Amelia|1300000|2026-03-16|MOTOR-024', 'client1', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0025', '085678900025', 'FIF', 'redaksi_waofficial2aaaa', 'Eko Prasetya|560000|2026-03-20|MOTOR-025', 'client2', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0026', '085678900026', 'FIF', 'marketing_fifaaaa', 'Wati Suryani|870000|2026-03-25|MOTOR-026', 'client1', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0027', '085678900027', 'Long Number', 'redaksi_waofficialaaa', 'Dedi Kurniawan|440000|2026-03-14|MOTOR-027', 'client2', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0028', '085678900028', 'FIF', 'redaksi_waofficialaaa', 'Ani Nurhayati|990000|2026-03-19|MOTOR-028', 'client1', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0029', '085678900029', 'FIF', 'marketing_fifaaaa', 'Rizki Hidayat|610000|2026-03-23|MOTOR-029', 'client2', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0030', '085678900030', 'Long Number', 'redaksi_waofficial2aaaa', 'Putri Handayani|1150000|2026-03-28|MOTOR-030', 'client1', 'admin', 'upload_20260314_c.xlsx', CURDATE(), NOW()),
('WA-20260314-0031', '087890120031', 'FIF', 'redaksi_waofficialaaa', 'Agus Salim|530000|2026-03-15|MOTOR-031', 'client1', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0032', '087890120032', 'FIF', 'marketing_fifaaaa', 'Yuni Astuti|760000|2026-03-21|MOTOR-032', 'client2', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0033', '087890120033', 'Long Number', 'redaksi_waofficialaaa', 'Bambang Suryadi|380000|2026-03-17|MOTOR-033', 'client1', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0034', '087890120034', 'FIF', 'redaksi_waofficial2aaaa', 'Kartini Wahyu|1020000|2026-03-24|MOTOR-034', 'client2', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0035', '087890120035', 'FIF', 'marketing_fifaaaa', 'Surya Dharma|690000|2026-03-14|MOTOR-035', 'client1', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0036', '087890120036', 'Long Number', 'redaksi_waofficialaaa', 'Endah Kusuma|430000|2026-03-18|MOTOR-036', 'client2', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0037', '087890120037', 'FIF', 'redaksi_waofficialaaa', 'Wahyu Prakoso|1250000|2026-03-22|MOTOR-037', 'client1', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0038', '087890120038', 'FIF', 'marketing_fifaaaa', 'Dina Maharani|580000|2026-03-26|MOTOR-038', 'client2', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0039', '087890120039', 'Long Number', 'redaksi_waofficial2aaaa', 'Hadi Saputra|840000|2026-03-16|MOTOR-039', 'client1', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0040', '087890120040', 'FIF', 'redaksi_waofficialaaa', 'Nurul Aini|470000|2026-03-20|MOTOR-040', 'client2', 'admin', 'upload_20260314_d.xlsx', CURDATE(), NOW()),
('WA-20260314-0041', '089012340041', 'FIF', 'marketing_fifaaaa', 'Taufik Ismail|950000|2026-03-25|MOTOR-041', 'client1', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW()),
('WA-20260314-0042', '089012340042', 'Long Number', 'redaksi_waofficialaaa', 'Lia Anggraeni|620000|2026-03-14|MOTOR-042', 'client2', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW()),
('WA-20260314-0043', '089012340043', 'FIF', 'redaksi_waofficial2aaaa', 'Mulyadi Hasan|310000|2026-03-19|MOTOR-043', 'client1', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW()),
('WA-20260314-0044', '089012340044', 'FIF', 'marketing_fifaaaa', 'Sari Mulyani|1080000|2026-03-23|MOTOR-044', 'client2', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW()),
('WA-20260314-0045', '089012340045', 'Long Number', 'redaksi_waofficialaaa', 'Fikri Abdillah|790000|2026-03-28|MOTOR-045', 'client1', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW()),
('WA-20260314-0046', '089012340046', 'FIF', 'redaksi_waofficialaaa', 'Anisa Fitria|540000|2026-03-15|MOTOR-046', 'client2', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW()),
('WA-20260314-0047', '089012340047', 'FIF', 'marketing_fifaaaa', 'Galih Permana|1180000|2026-03-21|MOTOR-047', 'client1', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW()),
('WA-20260314-0048', '089012340048', 'Long Number', 'redaksi_waofficial2aaaa', 'Rosa Melati|660000|2026-03-17|MOTOR-048', 'client2', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW()),
('WA-20260314-0049', '089012340049', 'FIF', 'redaksi_waofficialaaa', 'Hendri Saputra|900000|2026-03-24|MOTOR-049', 'client1', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW()),
('WA-20260314-0050', '089012340050', 'FIF', 'marketing_fifaaaa', 'Citra Purnama|1350000|2026-03-26|MOTOR-050', 'client2', 'admin', 'upload_20260314_e.xlsx', CURDATE(), NOW());

-- Insert corresponding queue entries (all pending)
INSERT INTO wa_queue (uniqueid, status, created_date, created_timestamp) VALUES
('WA-20260314-0001', 'pending', CURDATE(), NOW()),
('WA-20260314-0002', 'pending', CURDATE(), NOW()),
('WA-20260314-0003', 'pending', CURDATE(), NOW()),
('WA-20260314-0004', 'pending', CURDATE(), NOW()),
('WA-20260314-0005', 'pending', CURDATE(), NOW()),
('WA-20260314-0006', 'pending', CURDATE(), NOW()),
('WA-20260314-0007', 'pending', CURDATE(), NOW()),
('WA-20260314-0008', 'pending', CURDATE(), NOW()),
('WA-20260314-0009', 'pending', CURDATE(), NOW()),
('WA-20260314-0010', 'pending', CURDATE(), NOW()),
('WA-20260314-0011', 'pending', CURDATE(), NOW()),
('WA-20260314-0012', 'pending', CURDATE(), NOW()),
('WA-20260314-0013', 'pending', CURDATE(), NOW()),
('WA-20260314-0014', 'pending', CURDATE(), NOW()),
('WA-20260314-0015', 'pending', CURDATE(), NOW()),
('WA-20260314-0016', 'pending', CURDATE(), NOW()),
('WA-20260314-0017', 'pending', CURDATE(), NOW()),
('WA-20260314-0018', 'pending', CURDATE(), NOW()),
('WA-20260314-0019', 'pending', CURDATE(), NOW()),
('WA-20260314-0020', 'pending', CURDATE(), NOW()),
('WA-20260314-0021', 'pending', CURDATE(), NOW()),
('WA-20260314-0022', 'pending', CURDATE(), NOW()),
('WA-20260314-0023', 'pending', CURDATE(), NOW()),
('WA-20260314-0024', 'pending', CURDATE(), NOW()),
('WA-20260314-0025', 'pending', CURDATE(), NOW()),
('WA-20260314-0026', 'pending', CURDATE(), NOW()),
('WA-20260314-0027', 'pending', CURDATE(), NOW()),
('WA-20260314-0028', 'pending', CURDATE(), NOW()),
('WA-20260314-0029', 'pending', CURDATE(), NOW()),
('WA-20260314-0030', 'pending', CURDATE(), NOW()),
('WA-20260314-0031', 'pending', CURDATE(), NOW()),
('WA-20260314-0032', 'pending', CURDATE(), NOW()),
('WA-20260314-0033', 'pending', CURDATE(), NOW()),
('WA-20260314-0034', 'pending', CURDATE(), NOW()),
('WA-20260314-0035', 'pending', CURDATE(), NOW()),
('WA-20260314-0036', 'pending', CURDATE(), NOW()),
('WA-20260314-0037', 'pending', CURDATE(), NOW()),
('WA-20260314-0038', 'pending', CURDATE(), NOW()),
('WA-20260314-0039', 'pending', CURDATE(), NOW()),
('WA-20260314-0040', 'pending', CURDATE(), NOW()),
('WA-20260314-0041', 'pending', CURDATE(), NOW()),
('WA-20260314-0042', 'pending', CURDATE(), NOW()),
('WA-20260314-0043', 'pending', CURDATE(), NOW()),
('WA-20260314-0044', 'pending', CURDATE(), NOW()),
('WA-20260314-0045', 'pending', CURDATE(), NOW()),
('WA-20260314-0046', 'pending', CURDATE(), NOW()),
('WA-20260314-0047', 'pending', CURDATE(), NOW()),
('WA-20260314-0048', 'pending', CURDATE(), NOW()),
('WA-20260314-0049', 'pending', CURDATE(), NOW()),
('WA-20260314-0050', 'pending', CURDATE(), NOW());

-- Verify
SELECT 'wa_messages' AS tabel, COUNT(*) AS jumlah FROM wa_messages
UNION ALL
SELECT 'wa_queue (pending)', COUNT(*) FROM wa_queue WHERE status = 'pending'
UNION ALL
SELECT 'wa_queue (total)', COUNT(*) FROM wa_queue;

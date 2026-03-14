import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { Worker } from 'worker_threads';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { v4 as uuidv4 } from 'uuid';
import logger from './services/loggerService.js';
import { query, getConnection } from './models/db.js';

dotenv.config();

const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.API_PORT || 3200;
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  logger.error('FATAL: JWT_SECRET is not set in .env! Exiting.');
  process.exit(1);
}

// Configure Multer for memory storage with 50MB file size limit
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max — prevents OOM on huge files
});

app.use(cors());
app.use(express.json());

// ============================
// MIDDLEWARE: Verify JWT & RBAC
// ============================
const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: 'No token provided' });

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded; // { id, username, role, client_id }
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
};

const requirePermission = (permission) => {
  return (req, res, next) => {
    if (!req.user || !req.user.permissions || !Array.isArray(req.user.permissions)) {
      return res.status(403).json({ error: 'Forbidden: No assigned permissions found in token' });
    }
    if (!req.user.permissions.includes(permission)) {
      return res.status(403).json({ error: `Forbidden: Missing required privilege '${permission}'` });
    }
    next();
  };
};

// ============================
// ROUTES: AUTHENTICATION
// ============================

// POST /auth/login
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  try {
    const users = await query(`
      SELECT u.*, r.permissions 
      FROM wa_users u 
      LEFT JOIN wa_roles r ON u.role_id = r.id 
      WHERE u.username = ? AND u.is_active = 1
    `, [username]);
    
    if (users.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials or inactive account' });
    }

    const user = users[0];
    const isMatch = await bcrypt.compare(password, user.password_hash);
    
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    await query('UPDATE wa_users SET last_login = NOW() WHERE id = ?', [user.id]);

    let perms = [];
    try {
      perms = typeof user.permissions === 'string' ? JSON.parse(user.permissions) : user.permissions;
    } catch(e) {}

    const payload = {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role_id: user.role_id,
      permissions: perms || [],
      client_id: user.client_id
    };

    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '12h' });

    res.json({
      message: 'Login successful',
      token,
      user: payload
    });

  } catch (err) {
    logger.error('Login error: ' + err.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /auth/me — Get current user info based on Token
app.get('/api/auth/me', authenticate, async (req, res) => {
  res.json({ user: req.user });
});

// NOTE: /api/auth/setup-admin removed — use direct database insert for initial admin setup:
// INSERT INTO wa_roles (name, permissions) VALUES ('superadmin', '["dashboard","upload","inbox","templates","users","roles"]');
// INSERT INTO wa_users (username, password_hash, full_name, role_id) VALUES ('admin', bcrypt_hash, 'Admin', 1);

// ============================
// ROUTES: DASHBOARD REPORT
// (Proxying existing webhook logic, but using auth & RBAC limitation)
// ============================
app.get('/api/report/summary', authenticate, requirePermission('dashboard'), async (req, res) => {
  let clientFilter = req.query.client;
  
  if (!req.user.permissions.includes('users') && req.user.client_id) {
    // Fetch client_code for the logged in user
    const clientRows = await query('SELECT client_code FROM wa_clients WHERE id = ?', [req.user.client_id]);
    if (clientRows.length === 0) return res.status(403).json({ error: 'Invalid client mapping' });
    clientFilter = clientRows[0].client_code;
  }

  // Reuse logic...
  let whereClauses = [];
  const params = [];

  if (clientFilter) {
    whereClauses.push('client = ?');
    params.push(clientFilter);
  }

  const { start_date, end_date } = req.query;
  if (start_date) {
    whereClauses.push('report_date >= ?');
    params.push(start_date);
  }
  if (end_date) {
    whereClauses.push('report_date <= ?');
    params.push(end_date);
  }

  const whereSQL = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';

  try {
    const rows = await query(`
      SELECT 
        MIN(report_date) as from_date,
        MAX(report_date) as to_date,
        client,
        template_name,
        SUM(total_processed) as total_processed,
        SUM(total_sent) as total_sent,
        SUM(total_failed) as total_failed,
        SUM(meta_delivered) as meta_delivered,
        SUM(meta_read) as meta_read,
        SUM(meta_failed) as meta_failed
      FROM wa_report_daily 
      ${whereSQL}
      GROUP BY client, template_name
      ORDER BY total_processed DESC
    `, params);
    res.json({ count: rows.length, data: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================
// ROUTES: TEMPLATES & UPLOADS
// ============================

// GET /api/templates — Fetch available templates with their latest Meta status
app.get('/api/templates', authenticate, requirePermission('templates'), async (req, res) => {
  try {
    const rows = await query(`
      SELECT t.template_name, t.type as body, 
             COALESCE(s.event, 'APPROVED') as status,
             s.reason, s.new_category, s.event_timestamp
      FROM wa_template t
      LEFT JOIN (
        SELECT template_name, event, reason, new_category, event_timestamp
        FROM wa_template_status
        WHERE id IN (
          SELECT MAX(id) FROM wa_template_status GROUP BY template_name
        )
      ) s ON t.template_name = s.template_name
      ORDER BY t.template_name ASC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/templates — Create new template (Simulates Meta API)
app.post('/api/templates', authenticate, requirePermission('templates'), async (req, res) => {
  const { template_name, body } = req.body;
  if (!template_name || !body) return res.status(400).json({ error: 'template_name and body are required' });

  // Format template name standard WhatsApp (lowercase, underscores)
  const formattedName = template_name.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');

  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    
    // Check if exists
    const [existing] = await conn.query('SELECT template_name FROM wa_template WHERE template_name = ?', [formattedName]);
    if (existing.length > 0) {
      throw new Error('Template with this name already exists');
    }

    // Extract category to simulate Meta webhook category response
    let category = 'MARKETING';
    try {
      const parsedBody = typeof body === 'string' ? JSON.parse(body) : body;
      if (parsedBody && parsedBody.category) {
        category = parsedBody.category;
      }
    } catch(e) {}

    // Insert to wa_template
    await conn.query('INSERT INTO wa_template (template_name, type) VALUES (?, ?)', [formattedName, typeof body === 'string' ? body : JSON.stringify(body)]);
    
    // Simulate auto-approval from Meta by inserting to wa_template_status with the specific category
    await conn.query("INSERT INTO wa_template_status (template_name, event, new_category, event_timestamp, created_timestamp) VALUES (?, 'APPROVED', ?, NOW(), NOW())", [formattedName, category]);
    
    await conn.commit();
    res.json({ message: 'Template created and automatically APPROVED by simulated Meta' });
  } catch (err) {
    if (conn) await conn.rollback();
    res.status(500).json({ error: err.message });
  }
});

// POST /api/messages/upload — Handle Excel file upload (FULLY ASYNC — 202 response)
// Architecture:
//   1. File received → immediately insert a 'uploading' batch record → respond 202
//   2. Worker Thread parses Excel (no event loop blocking)
//   3. Main thread does chunked bulk INSERT in background
//   4. Frontend polls GET /api/batches for status updates
app.post('/api/messages/upload', authenticate, requirePermission('upload'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const { template_name, campaign_type } = req.body;
  if (!template_name) return res.status(400).json({ error: 'Template name is required' });
  if (!campaign_type)  return res.status(400).json({ error: 'Campaign type is required' });

  // Resolve client code
  let client_code = 'unknown';
  try {
    const clients = await query('SELECT client_code FROM wa_clients WHERE id = ?', [req.user.client_id || 1]);
    if (clients.length > 0) client_code = clients[0].client_code;
  } catch (e) { logger.error('Failed to resolve client_code ' + e.message); }

  const batch_id = uuidv4();
  const filename  = req.file.originalname;

  // ── Step 1: Insert a placeholder batch record immediately ─────────────────
  try {
    await query(
      `INSERT INTO wa_batches (batch_id, campaign_type, template_name, source_file, total_data, status, client_code, created_by, created_timestamp)
       VALUES (?, ?, ?, ?, 0, 'uploading', ?, ?, NOW())`,
      [batch_id, campaign_type, template_name, filename, client_code, req.user.username]
    );
  } catch (err) {
    return res.status(500).json({ error: 'Failed to create batch record: ' + err.message });
  }

  // ── Step 2: Respond 202 immediately — client won't time out ───────────────
  res.status(202).json({
    message: 'File received. Processing in background — check the Broadcast Dashboard for live progress.',
    batch_id,
    status: 'uploading'
  });

  // ── Step 3: Background processing (does not block the response above) ─────
  processUploadBackground({
    fileBuffer: req.file.buffer,
    filename,
    template_name,
    campaign_type,
    client_code,
    username: req.user.username,
    batch_id
  });
});

// Background processor — runs after 202 is sent
async function processUploadBackground({ fileBuffer, filename, template_name, campaign_type, client_code, username, batch_id }) {
  logger.info(`[Upload BG] Starting background processing for batch ${batch_id}`);

  // ── Step 4: Parse Excel in a dedicated Worker Thread ──────────────────────
  let messagesRows, queueRows, total;
  try {
    const result = await new Promise((resolve, reject) => {
      const worker = new Worker(
        join(__dirname, 'workers', 'excelParser.js'),
        {
          workerData: {
            buffer: fileBuffer.buffer.slice(
              fileBuffer.byteOffset,
              fileBuffer.byteOffset + fileBuffer.byteLength
            ),
            template_name,
            client_code,
            username,
            filename,
            batch_id
          }
        }
      );
      worker.on('message', resolve);
      worker.on('error',   reject);
      worker.on('exit', (code) => {
        if (code !== 0) reject(new Error(`Worker exited with code ${code}`));
      });
    });

    if (result.error) throw new Error(result.error);
    ({ messagesRows, queueRows, total } = result);
  } catch (err) {
    logger.error(`[Upload BG] Worker parsing failed for ${batch_id}: ${err.message}`);
    await query(`UPDATE wa_batches SET status = 'error', source_file = ? WHERE batch_id = ?`,
      [`ERROR: ${err.message}`, batch_id]);
    return;
  }

  logger.info(`[Upload BG] Worker parsed ${total} rows for batch ${batch_id}. Starting bulk insert...`);

  // ── Step 5: Chunked bulk INSERT ────────────────────────────────────────────
  const CHUNK_SIZE = parseInt(process.env.UPLOAD_CHUNK_SIZE) || 2000;
  const conn = await getConnection();
  try {
    await conn.beginTransaction();

    // Bulk INSERT wa_messages
    for (let i = 0; i < messagesRows.length; i += CHUNK_SIZE) {
      const chunk = messagesRows.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => "(?, ?, ?, 'PT.PKP', ?, ?, ?, ?, ?, CURDATE(), NOW())").join(',');
      await conn.query(
        `INSERT INTO wa_messages (uniqueid, batch_id, wanumber, masking, template_name, message, client, created_by, source_file, created_date, created_timestamp) VALUES ${placeholders}`,
        chunk.flat()
      );
    }

    // Bulk INSERT wa_queue
    for (let i = 0; i < queueRows.length; i += CHUNK_SIZE) {
      const chunk = queueRows.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => "(?, ?, 'paused', CURDATE(), NOW())").join(',');
      await conn.query(
        `INSERT INTO wa_queue (uniqueid, batch_id, status, created_date, created_timestamp) VALUES ${placeholders}`,
        chunk.flat()
      );
    }

    // Update batch to ready
    await conn.query(
      `UPDATE wa_batches SET status = 'paused', total_data = ? WHERE batch_id = ?`,
      [total, batch_id]
    );

    await conn.commit();
    logger.info(`[Upload BG] Batch ${batch_id}: ${total} rows inserted successfully. Status → paused.`);

  } catch (err) {
    if (conn) await conn.rollback();
    logger.error(`[Upload BG] Bulk insert failed for ${batch_id}: ${err.message}`);
    await query(`UPDATE wa_batches SET status = 'error' WHERE batch_id = ?`, [batch_id]);
  } finally {
    if (conn) conn.release();
  }
}

// GET /api/batches — Fetch today's upload batches with progress
app.get('/api/batches', authenticate, requirePermission('upload'), async (req, res) => {
  try {
    let clientFilter = '1=1';
    const params = [];

    if (!req.user.permissions.includes('users') && req.user.client_id) {
      const clientRows = await query('SELECT client_code FROM wa_clients WHERE id = ?', [req.user.client_id]);
      if (clientRows.length > 0) {
        clientFilter = 'b.client_code = ?';
        params.push(clientRows[0].client_code);
      }
    }

    // Optimization: use pre-stored counters on wa_batches instead of expensive live COUNT(*) subquery
    const rows = await query(`
      SELECT 
        b.batch_id, b.campaign_type, b.template_name, b.source_file, 
        b.total_data, b.status, b.created_timestamp,
        COALESCE(b.sent_count, 0) + COALESCE(b.failed_count, 0) as processed_count,
        COALESCE(b.sent_count, 0) as sent_count,
        COALESCE(b.failed_count, 0) as failed_count
      FROM wa_batches b
      WHERE DATE(b.created_timestamp) = CURDATE() AND ${clientFilter}
      ORDER BY b.created_timestamp DESC
    `, params);

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/batches/:id/start
app.post('/api/batches/:id/start', authenticate, requirePermission('upload'), async (req, res) => {
  const { id } = req.params;
  try {
    await query("UPDATE wa_batches SET status = 'running' WHERE batch_id = ?", [id]);
    await query("UPDATE wa_queue SET status = 'pending' WHERE batch_id = ? AND status = 'paused'", [id]);
    res.json({ message: 'Batch started' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/batches/:id/stop
app.post('/api/batches/:id/stop', authenticate, requirePermission('upload'), async (req, res) => {
  const { id } = req.params;
  try {
    await query("UPDATE wa_batches SET status = 'paused' WHERE batch_id = ?", [id]);
    await query("UPDATE wa_queue SET status = 'paused' WHERE batch_id = ? AND status = 'pending'", [id]);
    res.json({ message: 'Batch paused' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================
// ROUTES: USERS & ROLES
// ============================

app.get('/api/roles', authenticate, requirePermission('roles'), async (req, res) => {
  try {
    const rows = await query('SELECT * FROM wa_roles ORDER BY id ASC');
    const enriched = rows.map(r => ({
      ...r,
      permissions: typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions
    }));
    res.json(enriched);
  } catch(err) { res.status(500).json({error: err.message}); }
});

app.post('/api/roles', authenticate, requirePermission('roles'), async (req, res) => {
  const { role_name, permissions } = req.body;
  try {
    await query('INSERT INTO wa_roles (role_name, permissions) VALUES (?, ?)', [role_name, JSON.stringify(permissions || [])]);
    res.json({message: 'Role created'});
  } catch(err) { res.status(500).json({error: err.message}); }
});

app.put('/api/roles/:id', authenticate, requirePermission('roles'), async (req, res) => {
  const { role_name, permissions } = req.body;
  try {
    await query('UPDATE wa_roles SET role_name=?, permissions=? WHERE id=?', [role_name, JSON.stringify(permissions || []), req.params.id]);
    res.json({message: 'Role updated'});
  } catch(err) { res.status(500).json({error: err.message}); }
});

app.delete('/api/roles/:id', authenticate, requirePermission('roles'), async (req, res) => {
  try {
    await query('DELETE FROM wa_roles WHERE id=?', [req.params.id]);
    res.json({message: 'Role deleted'});
  } catch(err) { res.status(500).json({error: err.message}); }
});

app.get('/api/users', authenticate, requirePermission('users'), async (req, res) => {
  try {
    const rows = await query(`
      SELECT u.id, u.username, u.full_name, u.role_id, u.client_id, u.is_active, r.role_name, c.client_code, c.client_name
      FROM wa_users u
      LEFT JOIN wa_roles r ON u.role_id = r.id
      LEFT JOIN wa_clients c ON u.client_id = c.id
      ORDER BY u.id DESC
    `);
    res.json(rows);
  } catch(err) { res.status(500).json({error: err.message}); }
});

app.post('/api/users', authenticate, requirePermission('users'), async (req, res) => {
  const { username, password, full_name, role_id, client_id, is_active } = req.body;
  try {
    const hash = await bcrypt.hash(password, 10);
    await query(`
      INSERT INTO wa_users (username, password_hash, full_name, role_id, client_id, is_active)
      VALUES (?, ?, ?, ?, ?, ?)
    `, [username, hash, full_name, role_id || null, client_id || null, is_active ? 1 : 0]);
    res.json({message: 'User created'});
  } catch(err) { res.status(500).json({error: err.message}); }
});

app.put('/api/users/:id', authenticate, requirePermission('users'), async (req, res) => {
  const { username, full_name, role_id, client_id, is_active, password } = req.body;
  try {
    let sql = 'UPDATE wa_users SET username=?, full_name=?, role_id=?, client_id=?, is_active=? WHERE id=?';
    let params = [username, full_name, role_id || null, client_id || null, is_active ? 1 : 0, req.params.id];
    
    if (password) {
      const hash = await bcrypt.hash(password, 10);
      sql = 'UPDATE wa_users SET username=?, full_name=?, role_id=?, client_id=?, is_active=?, password_hash=? WHERE id=?';
      params = [username, full_name, role_id || null, client_id || null, is_active ? 1 : 0, hash, req.params.id];
    }
    await query(sql, params);
    res.json({message: 'User updated'});
  } catch(err) { res.status(500).json({error: err.message}); }
});

app.delete('/api/users/:id', authenticate, requirePermission('users'), async (req, res) => {
  try {
    // Basic protection to avoid deleting yourself
    if (parseInt(req.params.id) === req.user.id) return res.status(400).json({error: 'Cannot delete own account'});
    await query('DELETE FROM wa_users WHERE id=?', [req.params.id]);
    res.json({message: 'User deleted'});
  } catch(err) { res.status(500).json({error: err.message}); }
});

app.get('/api/clients', authenticate, requirePermission('users'), async (req, res) => {
  try {
    const rows = await query('SELECT * FROM wa_clients ORDER BY id ASC');
    res.json(rows);
  } catch(err) { res.status(500).json({error: err.message}); }
});

// ============================
// ROUTES: LIVE INBOX CS
// ============================

// GET /api/inbox/threads
app.get('/api/inbox/threads', authenticate, requirePermission('inbox'), async (req, res) => {
  try {
    const rows = await query(`
      SELECT 
        from_number, 
        MAX(from_name) as from_name,
        SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) as unread_count,
        MAX(created_timestamp) as last_activity
      FROM wa_incoming_message
      GROUP BY from_number
      ORDER BY last_activity DESC
    `);
    res.json(rows);
  } catch(err) {
    res.status(500).json({error: err.message});
  }
});

// GET /api/inbox/messages/:number
app.get('/api/inbox/messages/:number', authenticate, requirePermission('inbox'), async (req, res) => {
  const number = req.params.number;
  try {
    const incomingRows = await query(`
      SELECT 'incoming' as direction, text_body as text, created_timestamp as timestamp, is_read
      FROM wa_incoming_message
      WHERE from_number = ?
    `, [number]);

    const outgoingRows = await query(`
      SELECT 'outgoing' as direction, 
             CASE WHEN template_name = 'NONE' THEN message ELSE CONCAT('[Template] ', template_name) END as text, 
             created_timestamp as timestamp,
             1 as is_read
      FROM wa_messages
      WHERE wanumber = ?
    `, [number]);

    const allMessages = [...incomingRows, ...outgoingRows].sort((a,b) => new Date(a.timestamp) - new Date(b.timestamp));
    res.json(allMessages);
  } catch(err) {
    res.status(500).json({error: err.message});
  }
});

// POST /api/inbox/reply/:number
app.post('/api/inbox/reply/:number', authenticate, requirePermission('inbox'), async (req, res) => {
  const number = req.params.number;
  const { text } = req.body;
  if(!text) return res.status(400).json({error: 'Message text is required'});
  
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    const uniqueid = uuidv4(); 

    await conn.query(`
      INSERT INTO wa_messages (uniqueid, wanumber, template_name, message, campaign_type, client, created_by, created_date, created_timestamp)
      VALUES (?, ?, 'NONE', ?, 'CS_REPLY', 'INBOX', ?, CURDATE(), NOW())
    `, [uniqueid, number, text, req.user.username || 'system']);

    await conn.query(`
      INSERT INTO wa_queue (uniqueid, status, created_date, created_timestamp)
      VALUES (?, 'pending', CURDATE(), NOW())
    `, [uniqueid]);

    await conn.query(`UPDATE wa_incoming_message SET is_read = 1 WHERE from_number = ?`, [number]);

    await conn.commit();
    res.json({message: 'Reply queued successfully', uniqueid});
  } catch(err) {
    if(conn) await conn.rollback();
    res.status(500).json({error: err.message});
  } finally {
    if(conn) conn.release();
  }
});

// POST /api/inbox/read/:number
app.post('/api/inbox/read/:number', authenticate, requirePermission('inbox'), async (req, res) => {
  try {
    await query(`UPDATE wa_incoming_message SET is_read = 1 WHERE from_number = ?`, [req.params.number]);
    res.json({success: true});
  } catch(err) {
    res.status(500).json({error: err.message});
  }
});

// ============================
// Start Server
// ============================
app.listen(PORT, () => {
  logger.info('=========================================');
  logger.info(`  WA Dashboard REST API (RBAC)`);
  logger.info('=========================================');
  logger.info(`✓ Running on http://localhost:${PORT}`);
});

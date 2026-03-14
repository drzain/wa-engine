// ============================================================
// WEBHOOK SERVER — Meta WhatsApp Callback Handler
// ============================================================
// Handles:
//   - GET  /webhook         → Meta verification challenge
//   - POST /webhook         → Receive all webhook events
//     - Message status      → sent/delivered/read/failed
//     - Incoming messages   → text/image/video/doc/location/etc
//     - Template status     → approved/rejected/etc
//     - Account alerts      → quality updates
//   - GET  /webhook/stats   → Dashboard
// ============================================================

import express from 'express';
import dotenv from 'dotenv';
import { parse } from 'json2csv';
import logger from './services/loggerService.js';
import { query, pool, closePool } from './models/db.js';

dotenv.config();

const app = express();
app.use(express.json());

const PORT = parseInt(process.env.WEBHOOK_PORT) || 3100;
const VERIFY_TOKEN = process.env.WEBHOOK_VERIFY_TOKEN || 'wa_fifsim_verify_token';

// Stats
let stats = { total: 0, statuses: 0, messages: 0, templates: 0, alerts: 0, errors: 0 };

// ============================
// Async Status Buffer (Bottleneck Fix)
// Instead of 1 INSERT per webhook event (900k/day!), we buffer in-memory
// and flush every FLUSH_INTERVAL_MS as a BULK INSERT.
// ============================
const FLUSH_INTERVAL_MS = parseInt(process.env.WEBHOOK_FLUSH_MS) || 1000; // 1 second
const MAX_BUFFER_SIZE   = parseInt(process.env.WEBHOOK_BUFFER_MAX) || 500;

let statusBuffer = [];

async function flushStatusBuffer() {
  if (statusBuffer.length === 0) return;
  const batch = statusBuffer.splice(0, statusBuffer.length); // atomic drain
  try {
    const placeholders = batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())').join(',');
    const values = batch.flatMap(r => [
      r.waMessageId, r.recipient, r.statusValue,
      r.errorCode, r.errorTitle, r.errorMessage,
      r.conversationId, r.origin, r.pricingModel, r.billable, r.timestamp
    ]);
    await query(
      `INSERT INTO wa_message_status
       (wa_message_id, recipient, status, error_code, error_title, error_message,
        conversation_id, conversation_origin, pricing_model, billable, event_timestamp, created_timestamp)
       VALUES ${placeholders}`,
      values
    );
    logger.info(`[Buffer] Flushed ${batch.length} status events to DB`);
  } catch (err) {
    logger.error(`[Buffer] Flush failed: ${err.message} — re-queuing ${batch.length} events`);
    statusBuffer.unshift(...batch); // put them back
  }
}

// Periodic flush
setInterval(flushStatusBuffer, FLUSH_INTERVAL_MS);


// ============================
// GET /webhook — Meta Verification
// Meta sends this to verify your webhook URL
// ============================
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    logger.info(`Webhook verified successfully`);
    return res.status(200).send(challenge);
  }

  logger.warn(`Webhook verification failed — invalid token`);
  return res.sendStatus(403);
});

// ============================
// POST /webhook — Receive Events
// ============================
app.post('/webhook', async (req, res) => {
  // Always respond 200 immediately (Meta expects fast response)
  res.sendStatus(200);

  try {
    const body = req.body;
    stats.total++;

    // Log raw payload
    await query(
      `INSERT INTO wa_webhook_log (event_type, payload, created_timestamp) VALUES (?, ?, NOW())`,
      [identifyEventType(body), JSON.stringify(body)]
    );

    // Meta webhook structure: body.entry[].changes[]
    if (!body.entry || !Array.isArray(body.entry)) {
      logger.warn('Webhook received but no entry array');
      return;
    }

    for (const entry of body.entry) {
      if (!entry.changes || !Array.isArray(entry.changes)) continue;

      for (const change of entry.changes) {
        const field = change.field;
        const value = change.value;

        if (!value) continue;

        switch (field) {
          case 'messages':
            await handleMessagesField(value);
            break;
          case 'message_template_status_update':
            await handleTemplateStatus(value);
            break;
          case 'account_alerts':
            await handleAccountAlert(value);
            break;
          default:
            logger.info(`Unknown webhook field: ${field}`);
        }
      }
    }
  } catch (err) {
    stats.errors++;
    logger.error(`Webhook processing error: ${err.message}`);
  }
});

// ============================
// Handle "messages" field
// Contains both message statuses AND incoming messages
// ============================
async function handleMessagesField(value) {
  const metadata = value.metadata || {};
  const phoneNumberId = metadata.phone_number_id || '';

  // --- Handle message STATUSES (sent/delivered/read/failed) ---
  if (value.statuses && Array.isArray(value.statuses)) {
    for (const status of value.statuses) {
      stats.statuses++;
      await handleMessageStatus(status);
    }
  }

  // --- Handle INCOMING messages ---
  if (value.messages && Array.isArray(value.messages)) {
    const contacts = value.contacts || [];

    for (const msg of value.messages) {
      stats.messages++;
      const contact = contacts.find(c => c.wa_id === msg.from) || {};
      await handleIncomingMessage(msg, contact);
    }
  }
}

// ============================
// Handle Message Status Update — BUFFERED (async bulk write)
// ============================
async function handleMessageStatus(status) {
  const waMessageId = status.id || '';
  const recipient = status.recipient_id || '';
  const statusValue = status.status || '';
  const timestamp = status.timestamp ? new Date(parseInt(status.timestamp) * 1000) : new Date();

  let errorCode = null, errorTitle = null, errorMessage = null;
  if (status.errors && status.errors.length > 0) {
    const err = status.errors[0];
    errorCode = err.code || null;
    errorTitle = err.title || null;
    errorMessage = JSON.stringify(err);
  }

  const conversation = status.conversation || {};
  const conversationId = conversation.id || null;
  const origin = conversation.origin?.type || null;
  const pricing = status.pricing || {};
  const pricingModel = pricing.pricing_model || null;
  const billable = pricing.billable !== undefined ? (pricing.billable ? 1 : 0) : null;

  // ── Push to buffer instead of direct INSERT ──────────────────────────────
  statusBuffer.push({ waMessageId, recipient, statusValue, errorCode, errorTitle, errorMessage, conversationId, origin, pricingModel, billable, timestamp });

  // Flush immediately if buffer is full (back-pressure safety)
  if (statusBuffer.length >= MAX_BUFFER_SIZE) {
    setImmediate(flushStatusBuffer);
  }

  // Update wa_queue on failed (still immediate — important for retry logic)
  if (statusValue === 'failed' && waMessageId) {
    const sentRows = await query('SELECT uniqueid FROM wa_sent_log WHERE wa_message_id = ?', [waMessageId]);
    if (sentRows.length > 0) {
      const uniqueid = sentRows[0].uniqueid;
      await query(
        `UPDATE wa_queue SET status = 'failed', processed_at = NOW() WHERE uniqueid = ? AND status = 'sent'`,
        [uniqueid]
      );
      logger.warn(`Message ${uniqueid} marked failed via webhook (wa_id: ${waMessageId})`);
    }
  }

  const logLevel = statusValue === 'failed' ? 'error' : 'info';
  logger[logLevel](`STATUS [buffered]: ${waMessageId} → ${statusValue} (to: ${recipient})`);
}

// ============================
// Handle Incoming Message
// ============================
async function handleIncomingMessage(msg, contact) {
  const waMessageId = msg.id || '';
  const fromNumber = msg.from || '';
  const fromName = contact.profile?.name || '';
  const messageType = msg.type || 'unknown';
  const timestamp = msg.timestamp ? new Date(parseInt(msg.timestamp) * 1000) : new Date();

  // Extract content based on message type
  let textBody = null;
  let mediaId = null, mediaMime = null, mediaSha = null, mediaCaption = null, mediaFilename = null;
  let lat = null, lng = null, locName = null, locAddr = null;
  let btnText = null, btnPayload = null;
  let reactionEmoji = null, reactionMsgId = null;
  let contextMsgId = null, contextForwarded = 0;

  switch (messageType) {
    case 'text':
      textBody = msg.text?.body || '';
      break;
    case 'image':
      mediaId = msg.image?.id || null;
      mediaMime = msg.image?.mime_type || null;
      mediaSha = msg.image?.sha256 || null;
      mediaCaption = msg.image?.caption || null;
      break;
    case 'video':
      mediaId = msg.video?.id || null;
      mediaMime = msg.video?.mime_type || null;
      mediaSha = msg.video?.sha256 || null;
      mediaCaption = msg.video?.caption || null;
      break;
    case 'audio':
      mediaId = msg.audio?.id || null;
      mediaMime = msg.audio?.mime_type || null;
      mediaSha = msg.audio?.sha256 || null;
      break;
    case 'document':
      mediaId = msg.document?.id || null;
      mediaMime = msg.document?.mime_type || null;
      mediaSha = msg.document?.sha256 || null;
      mediaCaption = msg.document?.caption || null;
      mediaFilename = msg.document?.filename || null;
      break;
    case 'sticker':
      mediaId = msg.sticker?.id || null;
      mediaMime = msg.sticker?.mime_type || null;
      mediaSha = msg.sticker?.sha256 || null;
      break;
    case 'location':
      lat = msg.location?.latitude || null;
      lng = msg.location?.longitude || null;
      locName = msg.location?.name || null;
      locAddr = msg.location?.address || null;
      break;
    case 'button':
      btnText = msg.button?.text || null;
      btnPayload = msg.button?.payload || null;
      break;
    case 'interactive':
      if (msg.interactive?.type === 'button_reply') {
        btnText = msg.interactive.button_reply?.title || null;
        btnPayload = msg.interactive.button_reply?.id || null;
      } else if (msg.interactive?.type === 'list_reply') {
        btnText = msg.interactive.list_reply?.title || null;
        btnPayload = msg.interactive.list_reply?.id || null;
      }
      break;
    case 'reaction':
      reactionEmoji = msg.reaction?.emoji || null;
      reactionMsgId = msg.reaction?.message_id || null;
      break;
  }

  // Context (reply-to)
  if (msg.context) {
    contextMsgId = msg.context.id || null;
    contextForwarded = msg.context.forwarded ? 1 : 0;
  }

  await query(
    `INSERT IGNORE INTO wa_incoming_message 
     (wa_message_id, from_number, from_name, message_type, text_body,
      media_id, media_mime_type, media_sha256, media_caption, media_filename,
      latitude, longitude, location_name, location_address,
      button_text, button_payload, reaction_emoji, reaction_message_id,
      context_message_id, context_forwarded, event_timestamp, created_timestamp)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [waMessageId, fromNumber, fromName, messageType, textBody,
     mediaId, mediaMime, mediaSha, mediaCaption, mediaFilename,
     lat, lng, locName, locAddr,
     btnText, btnPayload, reactionEmoji, reactionMsgId,
     contextMsgId, contextForwarded, timestamp]
  );

  logger.info(`INCOMING [${messageType}]: from ${fromNumber} (${fromName}) — ${textBody || mediaId || btnText || reactionEmoji || 'no content'}`);
}

// ============================
// Handle Template Status Update
// ============================
async function handleTemplateStatus(value) {
  stats.templates++;

  const templateName = value.message_template_name || '';
  const event = value.event || '';
  const reason = value.reason || null;
  const templateId = value.message_template_id?.toString() || null;
  const prevCategory = value.previous_category || null;
  const newCategory = value.new_category || null;

  await query(
    `INSERT INTO wa_template_status 
     (template_name, event, reason, previous_category, new_category, wa_message_template_id, event_timestamp, created_timestamp)
     VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())`,
    [templateName, event, reason, prevCategory, newCategory, templateId]
  );

  // Optionally update wa_template state
  const stateMap = {
    'APPROVED': 'Y',
    'REJECTED': 'D',
    'PENDING_DELETION': 'W',
    'DELETED': 'D',
    'DISABLED': 'N',
    'PAUSED': 'P',
  };
  const newState = stateMap[event];
  if (newState && templateName) {
    await query(
      `UPDATE wa_template SET state = ?, updated_timestamp = NOW() WHERE template_name = ?`,
      [newState, templateName]
    );
    logger.info(`Template "${templateName}" state updated to "${newState}" (event: ${event})`);
  }

  logger.info(`TEMPLATE: "${templateName}" → ${event}${reason ? ` (reason: ${reason})` : ''}`);
}

// ============================
// Handle Account Alert
// ============================
async function handleAccountAlert(value) {
  stats.alerts++;

  const alertType = value.type || value.event || 'unknown';

  await query(
    `INSERT INTO wa_account_alert (alert_type, details, event_timestamp, created_timestamp)
     VALUES (?, ?, NOW(), NOW())`,
    [alertType, JSON.stringify(value)]
  );

  logger.warn(`ACCOUNT ALERT: ${alertType}`);
}

// ============================
// Helper
// ============================
function identifyEventType(body) {
  try {
    const changes = body?.entry?.[0]?.changes || [];
    const fields = changes.map(c => c.field).join(',');
    return fields || 'unknown';
  } catch {
    return 'unknown';
  }
}

// ============================
// GET /webhook/stats
// ============================
app.get('/webhook/stats', (req, res) => {
  res.json({
    ...stats,
    uptime: process.uptime().toFixed(0) + 's',
  });
});

// ============================
// GET /webhook/messages — Recent incoming messages
// ============================
app.get('/webhook/messages', async (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const rows = await query(
    `SELECT id, wa_message_id, from_number, from_name, message_type, text_body, 
            button_text, reaction_emoji, event_timestamp, is_read
     FROM wa_incoming_message 
     ORDER BY id DESC LIMIT ?`,
    [limit]
  );
  res.json({ count: rows.length, messages: rows });
});

// ============================
// GET /webhook/delivery-report — Message delivery statuses
// ============================
app.get('/webhook/delivery-report', async (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const rows = await query(
    `SELECT ms.wa_message_id, ms.recipient, ms.status, ms.error_code, ms.error_title,
            ms.conversation_origin, ms.billable, ms.event_timestamp,
            sl.uniqueid
     FROM wa_message_status ms
     LEFT JOIN wa_sent_log sl ON ms.wa_message_id = sl.wa_message_id
     ORDER BY ms.id DESC LIMIT ?`,
    [limit]
  );
  res.json({ count: rows.length, statuses: rows });
});

// ============================
// POST /cron/maintenance — Triggered by OS Cron (Nightly)
// ============================
// 1. Aggregation (H-1): wa_messages + webhook status → wa_report_daily
// 2. Archiving (> 7 days): Move older messages to wa_messages_history & delete from fast storage
// ============================
app.post('/cron/maintenance', async (req, res) => {
  res.json({ status: 'started', message: 'Maintenance job running in background' });

  logger.info('========================================');
  logger.info('  NIGHTLY MAINTENANCE & ARCHIVING STARTED');
  logger.info('========================================');

  try {
    // --------------------------------------------------------
    // JOB 1: AGGREGATION (Data H-1)
    // --------------------------------------------------------
    logger.info('[JOB 1] Starting reporting aggregation for H-1...');
    
    // Using simple subqueries instead of complex JOINs for better performance on large tables
    // Get H-1 date
    const yestDateRow = await query(`SELECT DATE_SUB(CURDATE(), INTERVAL 1 DAY) as yest`);
    const dateH1 = yestDateRow[0].yest;

    // Aggregate from wa_messages & wa_queue
    const aggRows = await query(`
      SELECT 
        m.client, 
        m.template_name,
        COUNT(*) as total_processed,
        SUM(CASE WHEN q.status = 'sent' THEN 1 ELSE 0 END) as total_sent,
        SUM(CASE WHEN q.status = 'failed' THEN 1 ELSE 0 END) as total_failed
      FROM wa_messages m
      JOIN wa_queue q ON m.uniqueid = q.uniqueid
      WHERE m.created_date = ?
      GROUP BY m.client, m.template_name
    `, [dateH1]);

    let insertedReports = 0;
    
    for (const row of aggRows) {
      // Lookup delivery status from Meta Webhook (wa_message_status) for these specific messages
      const statusCounts = await query(`
        SELECT 
          SUM(CASE WHEN ms.status = 'delivered' THEN 1 ELSE 0 END) as meta_delivered,
          SUM(CASE WHEN ms.status = 'read' THEN 1 ELSE 0 END) as meta_read,
          SUM(CASE WHEN ms.status = 'failed' THEN 1 ELSE 0 END) as meta_failed
        FROM wa_messages m
        JOIN wa_sent_log sl ON m.uniqueid = sl.uniqueid
        JOIN wa_message_status ms ON sl.wa_message_id = ms.wa_message_id
        WHERE m.created_date = ? AND m.client = ? AND m.template_name = ?
      `, [dateH1, row.client, row.template_name]);

      const counts = statusCounts[0] || { meta_delivered: 0, meta_read: 0, meta_failed: 0 };

      // ON DUPLICATE KEY UPDATE in case cron runs twice
      await query(`
        INSERT INTO wa_report_daily 
        (report_date, client, template_name, total_processed, total_sent, total_failed, 
         meta_delivered, meta_read, meta_failed, created_timestamp)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
        ON DUPLICATE KEY UPDATE
          total_processed = VALUES(total_processed),
          total_sent = VALUES(total_sent),
          total_failed = VALUES(total_failed),
          meta_delivered = VALUES(meta_delivered),
          meta_read = VALUES(meta_read),
          meta_failed = VALUES(meta_failed)
      `, [
        dateH1, row.client, row.template_name, 
        row.total_processed, row.total_sent, row.total_failed,
        counts.meta_delivered || 0, counts.meta_read || 0, counts.meta_failed || 0
      ]);
      
      insertedReports++;
    }
    
    logger.info(`[JOB 1] Aggregation complete. Upserted ${insertedReports} rows to wa_report_daily.`);

    // --------------------------------------------------------
    // JOB 2: ARCHIVING (Data > 7 Days)
    // --------------------------------------------------------
    const RETENTION_DAYS = process.env.DATA_RETENTION_DAYS || 7;
    logger.info(`[JOB 2] Starting archiving for data older than ${RETENTION_DAYS} days...`);

    // Move completed messages (sent/failed) older than N days to history
    // We do this in chunks to avoid massive table locks
    let archivedCount = 0;
    let deletedCount = 0;
    let hasMore = true;

    while (hasMore) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();

        // 1. Select a small batch (LIMIT 500) to move
        const oldMessages = await conn.execute(`
          SELECT 
            m.uniqueid, m.wanumber, m.masking, m.template_name, m.message, m.client, m.created_by, m.source_file,
            q.status as final_status, q.processed_at as processed_timestamp,
            m.created_timestamp as created_timestamp,
            sl.wa_message_id,
            err.error_message
          FROM wa_queue q
          JOIN wa_messages m ON q.uniqueid = m.uniqueid
          LEFT JOIN wa_sent_log sl ON q.uniqueid = sl.uniqueid
          LEFT JOIN wa_error_log err ON q.uniqueid = err.uniqueid
          WHERE q.created_date < DATE_SUB(CURDATE(), INTERVAL ? DAY)
          AND q.status IN ('sent', 'failed')
          LIMIT 500
        `, [RETENTION_DAYS]);

        const rows = oldMessages[0];
        if (rows.length === 0) {
          hasMore = false;
          await conn.commit();
          break; // Exit while loop
        }

        // 2. Insert into history table
        for (const row of rows) {
          // Get Meta's final status from webhook data if we have wa_message_id
          let metaStatus = null;
          if (row.wa_message_id) {
            const msQuery = await conn.execute(
              `SELECT status FROM wa_message_status WHERE wa_message_id = ? ORDER BY id DESC LIMIT 1`,
              [row.wa_message_id]
            );
            if (msQuery[0].length > 0) metaStatus = msQuery[0][0].status;
          }

          await conn.execute(`
            INSERT IGNORE INTO wa_messages_history 
            (uniqueid, wa_message_id, wanumber, masking, template_name, message, client, created_by, source_file,
             final_status, meta_final_status, error_message, created_timestamp, processed_timestamp, archived_timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
          `, [
            row.uniqueid, row.wa_message_id || null, row.wanumber, row.masking, row.template_name, row.message, 
            row.client, row.created_by, row.source_file, row.final_status, metaStatus, row.error_message || null,
            row.created_timestamp, row.processed_timestamp
          ]);
          
          archivedCount++;

          // 3. DELETE from operational tables
          // Must delete dependent records first to maintain relational integrity (even without FKs)
          if (row.wa_message_id) {
            await conn.execute(`DELETE FROM wa_message_status WHERE wa_message_id = ?`, [row.wa_message_id]);
            await conn.execute(`DELETE FROM wa_sent_log WHERE wa_message_id = ?`, [row.wa_message_id]);
          }
          await conn.execute(`DELETE FROM wa_sent_log WHERE uniqueid = ?`, [row.uniqueid]); // fallback
          await conn.execute(`DELETE FROM wa_error_log WHERE uniqueid = ?`, [row.uniqueid]);
          await conn.execute(`DELETE FROM wa_queue WHERE uniqueid = ?`, [row.uniqueid]);
          await conn.execute(`DELETE FROM wa_messages WHERE uniqueid = ?`, [row.uniqueid]);
          
          deletedCount++;
        }

        await conn.commit();
        logger.info(`  ... archived & deleted chunk of ${rows.length} messages`);
      } catch (err) {
        await conn.rollback();
        logger.error(`[JOB 2] Chunk archiving error: ${err.message}`);
        hasMore = false; // Stop on error
      } finally {
        conn.release();
      }
    }

    logger.info(`[JOB 2] Archiving complete. Moved ${archivedCount} messages to history and deleted ${deletedCount} from fast storage.`);
    logger.info('========================================');
    logger.info('  NIGHTLY MAINTENANCE FINISHED SUCCESSFULLY');
    logger.info('========================================');

  } catch (err) {
    logger.error(`Maintenance job failed: ${err.message}`);
  }
});

// ============================
// GET /report/daily — View aggregated daily report (supports date range)
// ============================
// Example: /report/daily?start_date=2026-03-01&end_date=2026-03-31&client=client1
app.get('/report/daily', async (req, res) => {
  const { start_date, end_date, client } = req.query;
  let whereClauses = [];
  const params = [];

  if (client) {
    whereClauses.push('client = ?');
    params.push(client);
  }
  if (start_date) {
    whereClauses.push('report_date >= ?');
    params.push(start_date);
  }
  if (end_date) {
    whereClauses.push('report_date <= ?');
    params.push(end_date);
  }

  const whereSQL = whereClauses.length > 0 ? 'WHERE ' + whereClauses.join(' AND ') : '';
  const limit = parseInt(req.query.limit) || 100;
  params.push(limit);

  try {
    const rows = await query(
      `SELECT * FROM wa_report_daily ${whereSQL} ORDER BY report_date DESC LIMIT ?`,
      params
    );
    res.json({ count: rows.length, data: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================
// GET /report/summary — View TOTAL aggregated summary for a date range (e.g. 1 month)
// ============================
// Example: /report/summary?start_date=2026-03-01&end_date=2026-03-31
app.get('/report/summary', async (req, res) => {
  const { start_date, end_date, client } = req.query;
  let whereClauses = [];
  const params = [];

  if (client) {
    whereClauses.push('client = ?');
    params.push(client);
  }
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
// GET /report/download — Download Detailed Report (CSV)
// Cross-reference uploaded data (wa_messages) with Meta Webhook Status (wa_message_status)
// ============================
// Example: /report/download?date=2026-03-14&client=client1
app.get('/report/download', async (req, res) => {
  const { date, client } = req.query;
  
  if (!date) {
    return res.status(400).json({ error: 'Parameter "date" is required (YYYY-MM-DD)' });
  }

  let whereSQL = 'WHERE m.created_date = ?';
  const params = [date];

  if (client) {
    whereSQL += ' AND m.client = ?';
    params.push(client);
  }

  try {
    // Join wa_messages (upload data) -> wa_queue (app status) -> wa_sent_log (WA ID) -> wa_message_status (Meta status)
    const rows = await query(`
      SELECT 
        m.uniqueid as "ID Upload",
        m.wanumber as "No HP",
        m.client as "Klien",
        m.template_name as "Template",
        m.message as "Isi Pesan",
        m.created_timestamp as "Waktu Upload",
        m.source_file as "File Upload",
        COALESCE(q.status, 'pending') as "Status Aplikasi",
        COALESCE(ms.status, 'pending') as "Status Meta (Webhook)",
        ms.error_title as "Error Meta",
        ms.event_timestamp as "Waktu Update Meta"
      FROM wa_messages m
      LEFT JOIN wa_queue q ON m.uniqueid = q.uniqueid
      LEFT JOIN wa_sent_log sl ON m.uniqueid = sl.uniqueid
      LEFT JOIN wa_message_status ms ON sl.wa_message_id = ms.wa_message_id
         AND ms.id = (
             -- Subquery to get the LATEST status only (since a message can be sent -> delivered -> read)
             SELECT MAX(id) FROM wa_message_status WHERE wa_message_id = sl.wa_message_id
         )
      ${whereSQL}
      ORDER BY m.id DESC
    `, params);

    if (rows.length === 0) {
      return res.status(404).send('No data found for the selected date');
    }

    // Convert to CSV
    const csvFile = parse(rows);

    res.header('Content-Type', 'text/csv');
    res.attachment(`Report_WA_Blast_${client || 'All'}_${date}.csv`);
    return res.send(csvFile);

  } catch (err) {
    logger.error('Error generating CSV report: ' + err.message);
    res.status(500).send('Internal Server Error: ' + err.message);
  }
});

// ============================
// Start Server
// ============================
app.listen(PORT, () => {
  logger.info('========================================');
  logger.info('  WA Webhook Server v1.0 Starting...');
  logger.info('========================================');
  logger.info(`🟢 Webhook running on http://localhost:${PORT}`);
  logger.info(`   GET  /webhook                 → Meta verification`);
  logger.info(`   POST /webhook                 → Receive events`);
  logger.info(`   GET  /webhook/stats            → View stats`);
  logger.info(`   GET  /webhook/messages          → Incoming messages`);
  logger.info(`   GET  /webhook/delivery-report   → Delivery statuses`);
  logger.info(`   Verify token: ${VERIFY_TOKEN}`);
});

// ============================
// Graceful Shutdown
// ============================
async function shutdown(signal) {
  logger.info(`${signal} received. Shutting down webhook server...`);
  await closePool();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

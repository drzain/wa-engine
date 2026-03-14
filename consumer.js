// ============================================================
// CONSUMER — Kafka to WhatsApp (Meta API / Mock API)
// ============================================================
// Features:
//   - Parallel processing with configurable concurrency
//   - Rate limiter to respect Meta API limits (80 msg/sec default)
//   - Deduplication check before API call
//   - Retry mechanism with max attempts
//   - Proper await on all async operations
//   - Graceful shutdown
// ============================================================

import { Kafka } from 'kafkajs';
import dotenv from 'dotenv';
import axios from 'axios';
import logger from './services/loggerService.js';
import { query, getConnection, closePool } from './models/db.js';

dotenv.config();

// ============================
// Config
// ============================
const KAFKA_BROKER = process.env.KAFKA_BROKER || '147.139.171.223:9092';
const KAFKA_TOPIC = process.env.KAFKA_TOPIC || 'whatsapp-simfif-rev3';
const KAFKA_CLIENT_ID = process.env.KAFKA_CLIENT_ID || 'wa-fifsim';
const KAFKA_GROUP_ID = process.env.KAFKA_GROUP_ID || 'whatsapp-simfif-rev3';
const MAX_RETRY = parseInt(process.env.MAX_RETRY) || 3;

// Parallel processing config
const CONCURRENCY = parseInt(process.env.CONSUMER_CONCURRENCY) || 10;
const RATE_LIMIT = parseInt(process.env.RATE_LIMIT_PER_SEC) || 80; // Meta default: 80 msg/sec

// API config — supports mock API toggle
const USE_MOCK = process.env.USE_MOCK_API === 'true';
const META_TOKEN = process.env.META_TOKEN || '';
const WA_NUMBERID = process.env.WA_NUMBERID || '';
const META_API_URL = process.env.META_API_URL || 'https://graph.facebook.com/v19.0';
const MOCK_API_URL = process.env.MOCK_API_URL || 'http://localhost:3099';

function getApiUrl() {
  if (USE_MOCK) {
    return `${MOCK_API_URL}/${WA_NUMBERID || 'mock'}/messages`;
  }
  return `${META_API_URL}/${WA_NUMBERID}/messages`;
}

function getApiHeaders() {
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${META_TOKEN}`,
  };
}

// ============================
// Rate Limiter — Token Bucket Algorithm
// ============================
class RateLimiter {
  constructor(maxPerSecond) {
    this.maxTokens = maxPerSecond;
    this.tokens = maxPerSecond;
    this.lastRefill = Date.now();
  }

  refill() {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000; // seconds
    this.tokens = Math.min(this.maxTokens, this.tokens + elapsed * this.maxTokens);
    this.lastRefill = now;
  }

  async acquire() {
    this.refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return;
    }
    // Wait until a token is available
    const waitMs = Math.ceil((1 - this.tokens) / this.maxTokens * 1000);
    await new Promise(resolve => setTimeout(resolve, waitMs));
    this.refill();
    this.tokens -= 1;
  }
}

const rateLimiter = new RateLimiter(RATE_LIMIT);

// ============================
// Concurrency Pool
// ============================
class ConcurrencyPool {
  constructor(maxConcurrent) {
    this.max = maxConcurrent;
    this.running = 0;
    this.queue = [];
  }

  async acquire() {
    if (this.running < this.max) {
      this.running++;
      return;
    }
    // Wait for a slot
    await new Promise(resolve => this.queue.push(resolve));
    this.running++;
  }

  release() {
    this.running--;
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      next();
    }
  }

  get active() {
    return this.running;
  }

  get waiting() {
    return this.queue.length;
  }
}

const pool = new ConcurrencyPool(CONCURRENCY);

// ============================
// Kafka Consumer
// ============================
const kafka = new Kafka({
  clientId: `${KAFKA_CLIENT_ID}-consumer`,
  brokers: [KAFKA_BROKER],
  connectionTimeout: 5000,
  requestTimeout: 30000,
  retry: { initialRetryTime: 500, retries: 10 },
});

const consumer = kafka.consumer({
  groupId: KAFKA_GROUP_ID,
  sessionTimeout: 30000,
  heartbeatInterval: 3000,
  maxWaitTimeInMs: 5000,
});

// ============================
// Phone number formatter
// ============================
function formatPhoneNumber(phone) {
  if (!phone) return '';
  const cleaned = phone.replace(/\D/g, '');
  if (cleaned.startsWith('0')) {
    return '62' + cleaned.substring(1);
  }
  return cleaned;
}

// ============================
// Build WA template payload
// ============================
function buildWaPayload(data) {
  const wanumber = formatPhoneNumber(data.wanumber);
  const template = data.templatename;
  const message = data.message || '';
  const imageurl = (data.imageurl || '').trim();

  if (template === 'NONE' || !template) {
    return {
      wanumber,
      payload: {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: wanumber,
        type: 'text',
        text: { preview_url: false, body: message },
      },
    };
  }

  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: wanumber,
    type: 'template',
    template: {
      name: template,
      language: { code: 'ID' },
      components: [],
    },
  };

  // Add header image if exists
  if (imageurl) {
    payload.template.components.push({
      type: 'header',
      parameters: [{ type: 'image', image: { link: imageurl } }],
    });
  }

  // Add body parameters if message has pipe-separated params
  if (message.length > 0) {
    payload.template.components.push({
      type: 'body',
      parameters: message.split('|').map((param) => ({
        type: 'text',
        text: param.trim(),
      })),
    });
  }

  return { wanumber, payload };
}

// ============================
// Process single message (called in parallel)
// ============================
async function processMessage(data) {
  const { uniqueid, batch_id } = data;

  // --- DEDUP CHECK: already sent? ---
  const existing = await query(
    'SELECT id FROM wa_sent_log WHERE uniqueid = ?',
    [uniqueid]
  );
  if (existing.length > 0) {
    logger.warn(`SKIP (already sent): ${uniqueid}`);
    return;
  }

  // --- Rate limit: wait for token ---
  await rateLimiter.acquire();

  // --- Build WA payload ---
  const { wanumber, payload } = buildWaPayload(data);

  // --- Call WA API (AWAIT — not fire & forget!) ---
  try {
    const response = await axios.post(getApiUrl(), payload, {
      headers: getApiHeaders(),
      timeout: 30000,
    });

    const waMessageId = response.data?.messages?.[0]?.id || '';
    const messageStatus = response.data?.messages?.[0]?.message_status || '';

    // Use transaction: INSERT sent_log + UPDATE queue + INCREMENT batch counter
    const conn = await getConnection();
    try {
      await conn.beginTransaction();

      await conn.execute(
        `INSERT IGNORE INTO wa_sent_log (uniqueid, wa_message_id, wanumber, respon_code, respon_body, created_timestamp)
         VALUES (?, ?, ?, '200', ?, NOW())`,
        [uniqueid, waMessageId, wanumber, JSON.stringify(messageStatus)]
      );

      await conn.execute(
        `UPDATE wa_queue SET status = 'sent', processed_at = NOW() WHERE uniqueid = ?`,
        [uniqueid]
      );

      // ── Increment pre-stored sent counter on wa_batches ─────────────────────
      if (batch_id) {
        await conn.execute(
          `UPDATE wa_batches SET sent_count = sent_count + 1 WHERE batch_id = ?`,
          [batch_id]
        );
      }

      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    logger.info(`SENT: ${uniqueid} → ${wanumber} (wa_id: ${waMessageId})`);

  } catch (error) {
    // --- ERROR HANDLING ---
    let httpCode = 0;
    let errorMessage = '';

    if (error.response) {
      httpCode = error.response.status;
      errorMessage = JSON.stringify(error.response.data || error.response.headers?.['www-authenticate'] || '');

      // Handle Meta rate limit (HTTP 429) — back off
      if (httpCode === 429) {
        const retryAfter = parseInt(error.response.headers?.['retry-after']) || 60;
        logger.warn(`RATE LIMITED by Meta API! Backing off ${retryAfter}s...`);
        await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
      }
    } else if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      httpCode = 408;
      errorMessage = `Timeout: ${error.message}`;
    } else {
      httpCode = 0;
      errorMessage = error.message || 'Unknown error';
    }

    logger.error(`FAILED: ${uniqueid} → HTTP ${httpCode}: ${errorMessage}`);

    // Get current attempt count
    const queueRows = await query(
      'SELECT attempt, max_attempt FROM wa_queue WHERE uniqueid = ?',
      [uniqueid]
    );
    const currentAttempt = queueRows.length > 0 ? queueRows[0].attempt : 0;
    const maxAttempt = queueRows.length > 0 ? queueRows[0].max_attempt : MAX_RETRY;
    const newAttempt = currentAttempt + 1;

    // Use transaction: INSERT error_log + UPDATE queue
    const conn = await getConnection();
    try {
      await conn.beginTransaction();

      await conn.execute(
        `INSERT INTO wa_error_log (uniqueid, http_code, error_message, attempt, created_timestamp)
         VALUES (?, ?, ?, ?, NOW())`,
        [uniqueid, httpCode, errorMessage, newAttempt]
      );

      if (newAttempt < maxAttempt) {
        await conn.execute(
          `UPDATE wa_queue SET status = 'pending', attempt = ?, consumer_id = NULL, claimed_at = NULL 
           WHERE uniqueid = ?`,
          [newAttempt, uniqueid]
        );
        logger.warn(`RETRY queued: ${uniqueid} (attempt ${newAttempt}/${maxAttempt})`);
      } else {
        await conn.execute(
          `UPDATE wa_queue SET status = 'failed', attempt = ?, processed_at = NOW() 
           WHERE uniqueid = ?`,
          [newAttempt, uniqueid]
        );
        // ── Increment pre-stored failed counter on wa_batches ───────────────────
        if (batch_id) {
          await conn.execute(
            `UPDATE wa_batches SET failed_count = failed_count + 1 WHERE batch_id = ?`,
            [batch_id]
          );
        }
        logger.error(`PERMANENT FAIL: ${uniqueid} after ${newAttempt} attempts`);
      }

      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      logger.error(`Transaction error for ${uniqueid}: ${txErr.message}`);
    } finally {
      conn.release();
    }
  }
}

// ============================
// Stats logging (periodic)
// ============================
let stats = { processed: 0, sent: 0, failed: 0, skipped: 0, startTime: Date.now() };

function logStats() {
  const elapsed = ((Date.now() - stats.startTime) / 1000).toFixed(0);
  const msgPerSec = stats.processed > 0 ? (stats.processed / (elapsed || 1)).toFixed(1) : '0';
  logger.info(`📊 Stats: ${stats.processed} processed (${stats.sent} sent, ${stats.failed} failed, ${stats.skipped} skipped) | ${msgPerSec} msg/s | Pool: ${pool.active}/${CONCURRENCY} active | Elapsed: ${elapsed}s`);
}

// ============================
// Startup
// ============================
async function start() {
  logger.info('========================================');
  logger.info('  WA Blast Consumer v2.0 Starting...');
  logger.info(`  Mode: ${USE_MOCK ? '🧪 MOCK API' : '🟢 LIVE META API'}`);
  logger.info(`  Concurrency: ${CONCURRENCY} parallel workers`);
  logger.info(`  Rate limit: ${RATE_LIMIT} msg/sec`);
  logger.info('========================================');

  await consumer.connect();
  logger.info(`Kafka consumer connected to ${KAFKA_BROKER}`);

  await consumer.subscribe({ topic: KAFKA_TOPIC, fromBeginning: false });
  logger.info(`Subscribed to topic: ${KAFKA_TOPIC}`);

  // Stats logger every 10 seconds
  const statsInterval = setInterval(logStats, 10000);

  await consumer.run({
    // Use eachBatch for parallel processing
    eachBatchAutoResolve: false,
    eachBatch: async ({ batch, resolveOffset, heartbeat, isRunning, isStale }) => {
      const messages = batch.messages;
      logger.info(`Batch received: ${messages.length} messages from partition ${batch.partition}`);

      // Process messages in parallel with concurrency limit
      const promises = messages.map(async (message) => {
        if (!isRunning() || isStale()) return;

        const raw = message.value.toString();
        let data;
        try {
          data = JSON.parse(raw);
        } catch (parseErr) {
          logger.error(`Invalid JSON at offset ${message.offset}: ${parseErr.message}`);
          resolveOffset(message.offset);
          stats.skipped++;
          return;
        }

        // Acquire concurrency slot
        await pool.acquire();
        try {
          await processMessage(data);
          stats.processed++;
          stats.sent++;
        } catch (err) {
          stats.processed++;
          stats.failed++;
          logger.error(`Unhandled error processing ${data.uniqueid}: ${err.message}`);
        } finally {
          pool.release();
        }

        // Resolve offset after processing
        resolveOffset(message.offset);

        // Send heartbeat to prevent consumer timeout during long batches
        await heartbeat();
      });

      // Wait for all parallel tasks to complete
      await Promise.all(promises);
    },
  });

  logger.info('Consumer is running. Waiting for messages...');
}

// ============================
// Graceful Shutdown
// ============================
async function shutdown(signal) {
  logger.info(`${signal} received. Shutting down consumer...`);

  logStats(); // Final stats

  // Wait for active workers to finish (max 30s)
  let waitCount = 0;
  while (pool.active > 0 && waitCount < 60) {
    logger.info(`Waiting for ${pool.active} active workers to finish...`);
    await new Promise(r => setTimeout(r, 500));
    waitCount++;
  }

  await consumer.disconnect();
  logger.info('Kafka consumer disconnected');

  await closePool();
  logger.info('Database pool closed');

  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Start
start().catch((err) => {
  logger.error(`Fatal startup error: ${err.message}`);
  process.exit(1);
});

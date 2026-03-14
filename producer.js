// ============================================================
// PRODUCER — WA Blast Queue to Kafka
// ============================================================
// Flow:
//   1. Connect Kafka (once at startup)
//   2. Every N seconds:
//      a. Check wa_config.state
//      b. Atomic claim: UPDATE wa_queue SET status='claimed'
//      c. SELECT claimed rows + JOIN wa_messages & wa_template
//      d. Send batch to Kafka
//      e. On success: UPDATE status='sent' (producer side done)
//      f. On error: rollback claimed → 'pending'
//   3. Graceful shutdown
// ============================================================

import { Kafka } from 'kafkajs';
import cron from 'node-cron';
import dotenv from 'dotenv';
import { v4 as uuidv4 } from 'uuid';
import logger from './services/loggerService.js';
import { query, getConnection, closePool } from './models/db.js';

dotenv.config();

// ============================
// Config
// ============================
const KAFKA_BROKER = process.env.KAFKA_BROKER || '147.139.171.223:9092';
const KAFKA_TOPIC = process.env.KAFKA_TOPIC || 'whatsapp-simfif-rev3';
const KAFKA_CLIENT_ID = process.env.KAFKA_CLIENT_ID || 'wa-fifsim';
const QUEUE_LIMIT = parseInt(process.env.QUEUE_LIMIT) || 100;
const INTERVAL_SEC = parseInt(process.env.PRODUCER_INTERVAL_SEC) || 2;

// ============================
// Kafka Producer (persistent — connect once)
// ============================
const kafka = new Kafka({
  clientId: `${KAFKA_CLIENT_ID}-producer`,
  brokers: [KAFKA_BROKER],
  connectionTimeout: 5000,
  requestTimeout: 30000,
  retry: { initialRetryTime: 500, retries: 5 },
});

const producer = kafka.producer();
let isRunning = false;
let isShuttingDown = false;

// ============================
// Main Service Loop
// ============================
async function runService() {
  // Guard: prevent overlapping runs
  if (isRunning || isShuttingDown) {
    return;
  }
  isRunning = true;

  try {
    // 1. Check service state
    const configRows = await query(
      "SELECT state FROM wa_config WHERE config = 'state'"
    );
    if (!configRows.length || configRows[0].state !== 'Y') {
      logger.info('Service is stopped (wa_config.state != Y)');
      return;
    }

    // 2. Generate unique batch/consumer ID
    const batchId = uuidv4();

    // 3. ATOMIC CLAIM — single UPDATE, no race condition
    //    This is the key: UPDATE first, then SELECT what was claimed
    const claimResult = await query(
      `UPDATE wa_queue 
       SET status = 'claimed', consumer_id = ?, claimed_at = NOW() 
       WHERE status = 'pending' AND created_date = CURDATE() 
       LIMIT ?`,
      [batchId, QUEUE_LIMIT]
    );

    const claimedCount = claimResult.affectedRows;
    if (claimedCount === 0) {
      logger.info('No pending messages in queue');
      return;
    }

    logger.info(`Claimed ${claimedCount} messages (batch: ${batchId})`);

    // 4. SELECT claimed rows + JOIN message data & template
    const rows = await query(
      `SELECT 
         q.uniqueid,
         q.batch_id,
         m.wanumber,
         m.message,
         m.template_name,
         m.masking,
         m.image_url,
         t.linkimage
       FROM wa_queue q
       INNER JOIN wa_messages m ON q.uniqueid = m.uniqueid
       LEFT JOIN wa_template t ON m.template_name = t.template_name
       WHERE q.consumer_id = ? AND q.status = 'claimed'`,
      [batchId]
    );

    if (rows.length === 0) {
      logger.warn('Claimed rows but no matching messages found — data integrity issue');
      return;
    }

    // 5. Build Kafka messages array (batch_id included for counter updates)
    const kafkaMessages = rows.map((row) => ({
      key: row.uniqueid, // Use uniqueid as key for partitioning
      value: JSON.stringify({
        uniqueid: row.uniqueid,
        batch_id: row.batch_id,
        wanumber: row.wanumber,
        message: row.message,
        templatename: row.template_name,
        masking: row.masking,
        imageurl: row.image_url || row.linkimage || '',
      }),
    }));

    // 6. Send to Kafka
    try {
      await producer.send({
        topic: KAFKA_TOPIC,
        messages: kafkaMessages,
      });

      logger.info(`Sent ${kafkaMessages.length} messages to Kafka topic [${KAFKA_TOPIC}]`);

      // 7. Log producer batch
      await query(
        `INSERT INTO wa_producer_logs (batch_id, message_count, status, created_timestamp) 
         VALUES (?, ?, 'sent', NOW())`,
        [batchId, kafkaMessages.length]
      );

    } catch (kafkaErr) {
      // Kafka send failed — ROLLBACK: set claimed → pending
      logger.error(`Kafka send failed: ${kafkaErr.message}. Rolling back ${claimedCount} claimed rows.`);

      await query(
        `UPDATE wa_queue 
         SET status = 'pending', consumer_id = NULL, claimed_at = NULL 
         WHERE consumer_id = ? AND status = 'claimed'`,
        [batchId]
      );

      await query(
        `INSERT INTO wa_producer_logs (batch_id, message_count, status, error_message, created_timestamp) 
         VALUES (?, ?, 'error', ?, NOW())`,
        [batchId, claimedCount, kafkaErr.message]
      );
    }

  } catch (err) {
    logger.error(`Producer error: ${err.message}`);
  } finally {
    isRunning = false;
  }
}

// ============================
// Startup
// ============================
async function start() {
  logger.info('========================================');
  logger.info('  WA Blast Producer v2.0 Starting...');
  logger.info('========================================');

  // Connect Kafka ONCE
  await producer.connect();
  logger.info(`Kafka producer connected to ${KAFKA_BROKER}`);

  // Schedule cron (every N seconds)
  const cronExpr = `*/${INTERVAL_SEC} * * * * *`;
  cron.schedule(cronExpr, () => {
    runService();
  });

  logger.info(`Cron scheduled: every ${INTERVAL_SEC}s | Queue limit: ${QUEUE_LIMIT}`);
}

// ============================
// Graceful Shutdown
// ============================
async function shutdown(signal) {
  logger.info(`${signal} received. Shutting down gracefully...`);
  isShuttingDown = true;

  // Wait for current run to finish (max 10s)
  let waitCount = 0;
  while (isRunning && waitCount < 20) {
    await new Promise((r) => setTimeout(r, 500));
    waitCount++;
  }

  await producer.disconnect();
  logger.info('Kafka producer disconnected');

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

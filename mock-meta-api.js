// ============================================================
// MOCK META WHATSAPP API SERVER
// Simulates https://graph.facebook.com/v19.0/{numberid}/messages
// ============================================================
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
app.use(express.json());

const PORT = parseInt(process.env.MOCK_API_PORT) || 3099;

// Stats tracking
let stats = { total: 0, success: 0, failed: 0 };

// ============================
// POST /:numberid/messages
// Simulates Meta WhatsApp Cloud API send message
// ============================
app.post('/:numberid/messages', (req, res) => {
  stats.total++;

  const { to, template, messaging_product } = req.body;

  // Validate required fields
  if (!messaging_product || messaging_product !== 'whatsapp') {
    stats.failed++;
    return res.status(400).json({
      error: {
        message: 'Invalid messaging_product. Must be "whatsapp".',
        type: 'OAuthException',
        code: 100,
        fbtrace_id: uuidv4(),
      },
    });
  }

  if (!to) {
    stats.failed++;
    return res.status(400).json({
      error: {
        message: 'Parameter "to" is required.',
        type: 'OAuthException',
        code: 100,
        fbtrace_id: uuidv4(),
      },
    });
  }

  // Simulate random failures (10% chance)
  const shouldFail = Math.random() < 0.1;

  if (shouldFail) {
    stats.failed++;
    const errorCodes = [
      { status: 400, code: 131026, message: 'Message undeliverable' },
      { status: 400, code: 131047, message: 'Re-engagement message required' },
      { status: 429, code: 130429, message: 'Rate limit hit' },
      { status: 500, code: 131000, message: 'Internal server error' },
    ];
    const error = errorCodes[Math.floor(Math.random() * errorCodes.length)];
    
    return res.status(error.status).json({
      error: {
        message: `(#${error.code}) ${error.message}`,
        type: 'OAuthException',
        code: error.code,
        error_data: {
          messaging_product: 'whatsapp',
          details: error.message,
        },
        fbtrace_id: uuidv4(),
      },
    });
  }

  // Success response — matches real Meta API format
  stats.success++;
  const messageId = `wamid.${uuidv4().replace(/-/g, '').toUpperCase()}`;

  const response = {
    messaging_product: 'whatsapp',
    contacts: [
      {
        input: to,
        wa_id: to,
      },
    ],
    messages: [
      {
        id: messageId,
        message_status: 'accepted',
      },
    ],
  };

  // Simulate realistic latency (50-300ms)
  const latency = Math.floor(Math.random() * 250) + 50;
  setTimeout(() => {
    res.status(200).json(response);
  }, latency);
});

// ============================
// GET /stats — Dashboard for monitoring mock
// ============================
app.get('/stats', (req, res) => {
  res.json({
    ...stats,
    success_rate: stats.total > 0 ? ((stats.success / stats.total) * 100).toFixed(1) + '%' : '0%',
    uptime: process.uptime().toFixed(0) + 's',
  });
});

// ============================
// POST /reset-stats — Reset counters
// ============================
app.post('/reset-stats', (req, res) => {
  stats = { total: 0, success: 0, failed: 0 };
  res.json({ message: 'Stats reset', stats });
});

// ============================
// Start server
// ============================
app.listen(PORT, () => {
  console.log(`\n🟢 Mock Meta WA API running on http://localhost:${PORT}`);
  console.log(`   POST http://localhost:${PORT}/:numberid/messages  → Send message`);
  console.log(`   GET  http://localhost:${PORT}/stats               → View stats`);
  console.log(`   POST http://localhost:${PORT}/reset-stats          → Reset stats\n`);
});

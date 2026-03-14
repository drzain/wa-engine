// ============================================================
// WORKER THREAD: Excel Parser
// ============================================================
// Runs in a SEPARATE V8 isolate so heavy xlsx.read() does NOT
// block the main API event loop.
//
// Main thread sends:  { buffer: ArrayBuffer, filename: string }
// Worker replies:     { rows: Array }  or  { error: string }
// ============================================================

import { workerData, parentPort } from 'worker_threads';
import * as xlsx from 'xlsx';
import { v4 as uuidv4 } from 'uuid';

const { buffer, template_name, client_code, username, filename, batch_id } = workerData;

try {
  // 1. Parse Excel (CPU-bound — safe here in worker thread)
  const workbook = xlsx.read(Buffer.from(buffer), { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  const data = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

  if (data.length === 0) {
    parentPort.postMessage({ error: 'Excel file is empty' });
    process.exit(0);
  }

  // 2. Pre-process rows into flat arrays (no DB access here)
  const messagesRows = [];
  const queueRows = [];

  for (const row of data) {
    const numberKey = Object.keys(row).find(k =>
      k.toLowerCase().replace(/[^a-z]/g, '') === 'nohp' ||
      k.toLowerCase().includes('phone') ||
      k.toLowerCase().includes('wa')
    );
    if (!numberKey || !row[numberKey]) continue;

    let wanumber = String(row[numberKey]).replace(/[^0-9]/g, '');
    if (wanumber.startsWith('0')) wanumber = '62' + wanumber.substring(1);

    let paramsArr = [];
    const paramKeys = Object.keys(row).filter(k => k.toLowerCase().startsWith('param')).sort();
    if (paramKeys.length > 0) {
      paramsArr = paramKeys.map(k => row[k]);
    } else {
      paramsArr = Object.keys(row).filter(k => k !== numberKey).slice(0, 3).map(k => row[k]);
    }

    const messageStr = paramsArr.join('|');
    const uniqueid = uuidv4();

    messagesRows.push([uniqueid, batch_id, wanumber, template_name, messageStr, client_code, username, filename]);
    queueRows.push([uniqueid, batch_id]);
  }

  // 3. Reply to main thread with processed data
  parentPort.postMessage({ messagesRows, queueRows, total: messagesRows.length });

} catch (err) {
  parentPort.postMessage({ error: err.message });
}

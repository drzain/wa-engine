import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

// Connection pool — reuse connections, no per-query overhead
export const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'wa_fifsim',
  waitForConnections: true,
  connectionLimit: parseInt(process.env.DB_POOL_SIZE) || 10,
  queueLimit: 0,
  // Prevent zombie connections
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
});

/**
 * Execute a parameterized query (SAFE from SQL injection)
 * @param {string} sql - SQL with ? placeholders
 * @param {Array} params - Parameter values
 * @returns {Promise<Array>} Query results
 * 
 * Usage:
 *   const rows = await query('SELECT * FROM wa_queue WHERE status = ? AND created_date = ?', ['pending', '2026-03-14']);
 *   const result = await query('UPDATE wa_queue SET status = ? WHERE id = ?', ['claimed', 123]);
 */
export async function query(sql, params = []) {
  const [results] = await pool.execute(sql, params);
  return results;
}

/**
 * Get a dedicated connection for transactions
 * @returns {Promise<Connection>}
 * 
 * Usage:
 *   const conn = await getConnection();
 *   try {
 *     await conn.beginTransaction();
 *     await conn.execute('UPDATE ...', [...]);
 *     await conn.execute('INSERT ...', [...]);
 *     await conn.commit();
 *   } catch (err) {
 *     await conn.rollback();
 *     throw err;
 *   } finally {
 *     conn.release();
 *   }
 */
export async function getConnection() {
  return pool.getConnection();
}

/**
 * Close all pool connections (for graceful shutdown)
 */
export async function closePool() {
  await pool.end();
}



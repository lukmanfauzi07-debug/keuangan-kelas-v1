const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;
const isLocal = !connectionString || connectionString.includes('localhost') || connectionString.includes('127.0.0.1');

const pool = new Pool({
  connectionString,
  ssl: isLocal ? false : { rejectUnauthorized: false }
});

let initPromise = null;

// Inisialisasi tabel sekali saat cold start serverless maupun saat server lokal dijalankan
async function ensureDbReady() {
  if (!connectionString) {
    throw new Error('Environment variable DATABASE_URL belum dikonfigurasi.');
  }

  if (!initPromise) {
    initPromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS students (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          nis TEXT UNIQUE NOT NULL
        );

        CREATE TABLE IF NOT EXISTS transactions (
          id SERIAL PRIMARY KEY,
          type TEXT CHECK(type IN ('income', 'expense')) NOT NULL,
          category TEXT NOT NULL,
          amount INTEGER NOT NULL,
          description TEXT,
          student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
          date TEXT NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS weekly_payments (
          id SERIAL PRIMARY KEY,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          month TEXT NOT NULL,
          week INTEGER CHECK(week IN (1, 2, 3, 4)) NOT NULL,
          amount INTEGER NOT NULL,
          transaction_id INTEGER REFERENCES transactions(id) ON DELETE CASCADE,
          paid_at TEXT NOT NULL,
          UNIQUE(student_id, month, week)
        );
      `);

      const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM students');
      if (rows[0].count === 0) {
        await pool.query(`
          INSERT INTO students (name, nis) VALUES
          ('Ahmad Fauzan', '1001'),
          ('Budi Santoso', '1002'),
          ('Citra Lestari', '1003'),
          ('Dewi Anggraini', '1004')
          ON CONFLICT (nis) DO NOTHING
        `);
      }
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }

  return initPromise;
}

module.exports = { pool, ensureDbReady };
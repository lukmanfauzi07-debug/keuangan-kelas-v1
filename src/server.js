const express = require('express');
const path = require('path');
const { pool, ensureDbReady } = require('./db');
const { generateMonthlyReportPDF } = require('./pdfReport');

const app = express();
const PORT = process.env.PORT || 3000;
const publicDir = path.resolve(__dirname, '..', 'public');

app.use(express.json());
app.use(express.static(publicDir));

app.get('/', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.use('/api', async (req, res, next) => {
  try {
    await ensureDbReady();
    next();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function getLocalDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDefaultMonth() {
  return getLocalDateString().slice(0, 7);
}

app.get('/api/summary', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0)::int AS total_income,
        COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0)::int AS total_expense
      FROM transactions
    `);

    const summary = rows[0];
    res.json({
      total_income: summary.total_income,
      total_expense: summary.total_expense,
      balance: summary.total_income - summary.total_expense
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/transactions', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT t.*, s.name AS student_name
      FROM transactions t
      LEFT JOIN students s ON t.student_id = s.id
      ORDER BY t.date DESC, t.id DESC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/transactions', async (req, res) => {
  const { type, category, amount, description, student_id, date } = req.body;

  if (!type || !category || !amount || amount <= 0 || !date) {
    return res.status(400).json({ error: 'Data transaksi tidak valid' });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO transactions (type, category, amount, description, student_id, date)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [type, category, parseInt(amount, 10), description || '', student_id || null, date]
    );
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/transactions/:id', async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM transactions WHERE id = $1', [req.params.id]);
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Transaksi tidak ditemukan' });
    }
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/students', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT s.id, s.name, s.nis,
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0)::int AS total_paid
      FROM students s
      LEFT JOIN transactions t ON s.id = t.student_id
      GROUP BY s.id, s.name, s.nis
      ORDER BY s.name ASC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/students', async (req, res) => {
  const { name, nis } = req.body;
  if (!name || !nis) {
    return res.status(400).json({ error: 'Nama dan NIS wajib diisi' });
  }

  try {
    const { rows } = await pool.query(
      'INSERT INTO students (name, nis) VALUES ($1, $2) RETURNING id',
      [name, nis]
    );
    res.status(201).json({ id: rows[0].id, name, nis });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(400).json({ error: 'NIS sudah terdaftar' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/weekly-kas', async (req, res) => {
  const month = req.query.month || getDefaultMonth();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'Format bulan harus YYYY-MM' });
  }

  try {
    const [studentsRes, paymentsRes] = await Promise.all([
      pool.query('SELECT id, name, nis FROM students ORDER BY name ASC'),
      pool.query('SELECT student_id, week, amount FROM weekly_payments WHERE month = $1', [month])
    ]);

    const paymentMap = new Map();
    paymentsRes.rows.forEach((p) => {
      if (!paymentMap.has(p.student_id)) {
        paymentMap.set(p.student_id, {});
      }
      paymentMap.get(p.student_id)[p.week] = p.amount;
    });

    const data = studentsRes.rows.map((s) => {
      const studentWeeks = paymentMap.get(s.id) || {};
      const weeks = {
        1: Boolean(studentWeeks[1]),
        2: Boolean(studentWeeks[2]),
        3: Boolean(studentWeeks[3]),
        4: Boolean(studentWeeks[4])
      };
      const paid_count = Object.values(weeks).filter(Boolean).length;
      return { ...s, weeks, paid_count };
    });

    res.json({ month, students: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/weekly-kas/toggle', async (req, res) => {
  const { student_id, month, week, amount } = req.body;
  const weekNum = parseInt(week, 10);
  const nominal = parseInt(amount, 10) || 5000;

  if (!student_id || !/^\d{4}-\d{2}$/.test(month) || ![1, 2, 3, 4].includes(weekNum) || nominal <= 0) {
    return res.status(400).json({ error: 'Parameter pembayaran mingguan tidak valid' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: existing } = await client.query(
      'SELECT id, transaction_id FROM weekly_payments WHERE student_id = $1 AND month = $2 AND week = $3',
      [student_id, month, weekNum]
    );

    if (existing.length > 0) {
      await client.query('DELETE FROM weekly_payments WHERE id = $1', [existing[0].id]);
      if (existing[0].transaction_id) {
        await client.query('DELETE FROM transactions WHERE id = $1', [existing[0].transaction_id]);
      }
      await client.query('COMMIT');
      return res.json({ paid: false });
    }

    const today = getLocalDateString();
    const { rows: txRows } = await client.query(
      `INSERT INTO transactions (type, category, amount, description, student_id, date)
       VALUES ('income', 'Kas Mingguan', $1, $2, $3, $4) RETURNING id`,
      [nominal, `Kas Minggu ${weekNum} (${month})`, student_id, today]
    );

    await client.query(
      `INSERT INTO weekly_payments (student_id, month, week, amount, transaction_id, paid_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [student_id, month, weekNum, nominal, txRows[0].id, today]
    );

    await client.query('COMMIT');
    res.json({ paid: true });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.get('/api/reports/monthly/pdf', async (req, res) => {
  const month = req.query.month || getDefaultMonth();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'Format bulan harus YYYY-MM' });
  }

  try {
    const [summaryRes, txRes] = await Promise.all([
      pool.query(
        `SELECT
          COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0)::int AS total_income,
          COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0)::int AS total_expense
        FROM transactions
        WHERE LEFT(date, 7) = $1`,
        [month]
      ),
      pool.query(
        `SELECT t.*, s.name AS student_name
        FROM transactions t
        LEFT JOIN students s ON t.student_id = s.id
        WHERE LEFT(t.date, 7) = $1
        ORDER BY t.date ASC, t.id ASC`,
        [month]
      )
    ]);

    generateMonthlyReportPDF(res, {
      month,
      summary: summaryRes.rows[0],
      transactions: txRes.rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;

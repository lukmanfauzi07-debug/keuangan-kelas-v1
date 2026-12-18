const express = require('express');
const path = require('path');
const db = require('./db');
const { generateMonthlyReportPDF } = require('./pdfReport');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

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

app.get('/api/summary', (req, res) => {
  const summary = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS total_income,
      COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense
    FROM transactions
  `).get();

  res.json({
    total_income: summary.total_income,
    total_expense: summary.total_expense,
    balance: summary.total_income - summary.total_expense
  });
});

app.get('/api/transactions', (req, res) => {
  const rows = db.prepare(`
    SELECT t.*, s.name AS student_name
    FROM transactions t
    LEFT JOIN students s ON t.student_id = s.id
    ORDER BY t.date DESC, t.id DESC
  `).all();
  res.json(rows);
});

app.post('/api/transactions', (req, res) => {
  const { type, category, amount, description, student_id, date } = req.body;

  if (!type || !category || !amount || amount <= 0 || !date) {
    return res.status(400).json({ error: 'Data transaksi tidak valid' });
  }

  const stmt = db.prepare(`
    INSERT INTO transactions (type, category, amount, description, student_id, date)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(
    type,
    category,
    parseInt(amount, 10),
    description || '',
    student_id || null,
    date
  );

  res.status(201).json({ id: result.lastInsertRowid });
});

app.delete('/api/transactions/:id', (req, res) => {
  const result = db.prepare('DELETE FROM transactions WHERE id = ?').run(req.params.id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Transaksi tidak ditemukan' });
  }
  res.json({ deleted: true });
});

app.get('/api/students', (req, res) => {
  const students = db.prepare(`
    SELECT s.id, s.name, s.nis,
      COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS total_paid
    FROM students s
    LEFT JOIN transactions t ON s.id = t.student_id
    GROUP BY s.id
    ORDER BY s.name ASC
  `).all();
  res.json(students);
});

app.post('/api/students', (req, res) => {
  const { name, nis } = req.body;
  if (!name || !nis) {
    return res.status(400).json({ error: 'Nama dan NIS wajib diisi' });
  }

  try {
    const result = db.prepare('INSERT INTO students (name, nis) VALUES (?, ?)').run(name, nis);
    res.status(201).json({ id: result.lastInsertRowid, name, nis });
  } catch (err) {
    res.status(400).json({ error: 'NIS sudah terdaftar' });
  }
});

// Mengambil matriks status pembayaran kas 4 minggu untuk semua siswa pada bulan tertentu
app.get('/api/weekly-kas', (req, res) => {
  const month = req.query.month || getDefaultMonth();
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'Format bulan harus YYYY-MM' });
  }

  const students = db.prepare('SELECT id, name, nis FROM students ORDER BY name ASC').all();
  const payments = db.prepare('SELECT student_id, week, amount FROM weekly_payments WHERE month = ?').all(month);

  const paymentMap = new Map();
  payments.forEach((p) => {
    if (!paymentMap.has(p.student_id)) {
      paymentMap.set(p.student_id, {});
    }
    paymentMap.get(p.student_id)[p.week] = p.amount;
  });

  const data = students.map((s) => {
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
});

// Toggle status bayar mingguan sekaligus mencatat atau menghapus transaksi kas terkait
app.post('/api/weekly-kas/toggle', (req, res) => {
  const { student_id, month, week, amount } = req.body;
  const weekNum = parseInt(week, 10);
  const nominal = parseInt(amount, 10) || 5000;

  if (!student_id || !/^\d{4}-\d{2}$/.test(month) || ![1, 2, 3, 4].includes(weekNum) || nominal <= 0) {
    return res.status(400).json({ error: 'Parameter pembayaran mingguan tidak valid' });
  }

  const toggleTransaction = db.transaction(() => {
    const existing = db.prepare(`
      SELECT id, transaction_id FROM weekly_payments
      WHERE student_id = ? AND month = ? AND week = ?
    `).get(student_id, month, weekNum);

    if (existing) {
      db.prepare('DELETE FROM weekly_payments WHERE id = ?').run(existing.id);
      if (existing.transaction_id) {
        db.prepare('DELETE FROM transactions WHERE id = ?').run(existing.transaction_id);
      }
      return { paid: false };
    }

    const today = getLocalDateString();
    const txResult = db.prepare(`
      INSERT INTO transactions (type, category, amount, description, student_id, date)
      VALUES ('income', 'Kas Mingguan', ?, ?, ?, ?)
    `).run(nominal, `Kas Minggu ${weekNum} (${month})`, student_id, today);

    db.prepare(`
      INSERT INTO weekly_payments (student_id, month, week, amount, transaction_id, paid_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(student_id, month, weekNum, nominal, txResult.lastInsertRowid, today);

    return { paid: true };
  });

  const result = toggleTransaction();
  res.json(result);
});

app.get('/api/reports/monthly/pdf', (req, res) => {
  const month = req.query.month || getDefaultMonth();

  if (!/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'Format bulan harus YYYY-MM' });
  }

  const summary = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS total_income,
      COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense
    FROM transactions
    WHERE strftime('%Y-%m', date) = ?
  `).get(month);

  const transactions = db.prepare(`
    SELECT t.*, s.name AS student_name
    FROM transactions t
    LEFT JOIN students s ON t.student_id = s.id
    WHERE strftime('%Y-%m', t.date) = ?
    ORDER BY t.date ASC, t.id ASC
  `).all(month);

  generateMonthlyReportPDF(res, { month, summary, transactions });
});

app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
});
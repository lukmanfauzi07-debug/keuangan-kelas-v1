const express = require('express');
const path = require('path');
const db = require('./db');
const { generateMonthlyReportPDF } = require('./pdfReport');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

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

// Mengambil daftar siswa beserta total iuran kas yang telah dibayarkan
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

app.get('/api/reports/monthly/pdf', (req, res) => {
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const month = req.query.month || defaultMonth;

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
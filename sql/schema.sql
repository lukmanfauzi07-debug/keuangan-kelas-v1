CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  nis TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  category TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  description TEXT DEFAULT '',
  student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Relasi CASCADE ke transactions memastikan hapus transaksi otomatis menghapus status kas minggu terkait
CREATE TABLE IF NOT EXISTS weekly_payments (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  week INTEGER NOT NULL CHECK (week IN (1, 2, 3, 4)),
  amount INTEGER NOT NULL CHECK (amount > 0),
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE CASCADE,
  paid_at TEXT NOT NULL,
  UNIQUE (student_id, month, week)
);

CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_transactions_student_id ON transactions(student_id);
CREATE INDEX IF NOT EXISTS idx_weekly_payments_month ON weekly_payments(month);

INSERT INTO students (name, nis) VALUES
  ('Ahmad Fauzan', '1001'),
  ('Budi Santoso', '1002'),
  ('Citra Lestari', '1003'),
  ('Dewi Anggraini', '1004')
ON CONFLICT (nis) DO NOTHING;

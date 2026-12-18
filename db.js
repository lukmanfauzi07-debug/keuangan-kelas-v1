const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, '..', 'kas_kelas.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    nis TEXT UNIQUE NOT NULL
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT CHECK(type IN ('income', 'expense')) NOT NULL,
    category TEXT NOT NULL,
    amount INTEGER NOT NULL,
    description TEXT,
    student_id INTEGER,
    date TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL
  );
`);

// Seed data siswa awal jika tabel masih kosong
const studentCount = db.prepare('SELECT COUNT(*) as count FROM students').get().count;
if (studentCount === 0) {
  const insertStudent = db.prepare('INSERT INTO students (name, nis) VALUES (?, ?)');
  const seedStudents = [
    ['Ahmad Fauzan', '1001'],
    ['Budi Santoso', '1002'],
    ['Citra Lestari', '1003'],
    ['Dewi Anggraini', '1004']
  ];
  const insertMany = db.transaction((rows) => {
    for (const row of rows) insertStudent.run(row[0], row[1]);
  });
  insertMany(seedStudents);
}

module.exports = db;
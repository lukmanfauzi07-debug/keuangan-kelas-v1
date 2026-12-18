const formatRupiah = (angka) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0
  }).format(angka);
};

const today = new Date();
const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
document.getElementById('date').valueAsDate = today;
document.getElementById('report-month').value = currentMonth;
document.getElementById('kas-month').value = currentMonth;

let weeklyKasCache = [];

function showError(message) {
  const banner = document.getElementById('error-banner');
  if (!message) {
    banner.style.display = 'none';
    banner.textContent = '';
    return;
  }
  banner.textContent = message;
  banner.style.display = 'block';
}

async function loadData() {
  const kasMonth = document.getElementById('kas-month').value || currentMonth;

  try {
    const [summaryRes, txRes, studentsRes, weeklyRes] = await Promise.all([
      fetch('/api/summary'),
      fetch('/api/transactions'),
      fetch('/api/students'),
      fetch(`/api/weekly-kas?month=${encodeURIComponent(kasMonth)}`)
    ]);

    const summary = await summaryRes.json();
    const transactions = await txRes.json();
    const students = await studentsRes.json();
    const weeklyData = await weeklyRes.json();

    if (!summaryRes.ok) {
      showError(summary.error || 'Gagal memuat data dari database.');
      return;
    }

    showError('');
    document.getElementById('total-balance').textContent = formatRupiah(summary.balance);
    document.getElementById('total-income').textContent = formatRupiah(summary.total_income);
    document.getElementById('total-expense').textContent = formatRupiah(summary.total_expense);

    weeklyKasCache = weeklyData.students || [];
    renderStudents(Array.isArray(students) ? students : []);
    renderTransactions(Array.isArray(transactions) ? transactions : []);
    renderWeeklyKas();
  } catch (err) {
    showError('Tidak dapat terhubung ke server API: ' + err.message);
  }
}

function renderWeeklyKas() {
  const tbody = document.getElementById('weekly-kas-list');
  const filter = document.getElementById('kas-filter').value;
  tbody.innerHTML = '';

  const filtered = weeklyKasCache.filter((s) => {
    if (filter === 'paid') return s.paid_count === 4;
    if (filter === 'unpaid') return s.paid_count < 4;
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-center">Tidak ada data siswa.</td></tr>';
    return;
  }

  filtered.forEach((s) => {
    const isComplete = s.paid_count === 4;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${s.nis}</td>
      <td>${s.name}</td>
      ${[1, 2, 3, 4].map((w) => `
        <td class="text-center">
          <button type="button"
            class="btn-week ${s.weeks[w] ? 'paid' : 'unpaid'}"
            onclick="toggleWeeklyKas(${s.id}, ${w})">
            ${s.weeks[w] ? 'Sudah' : 'Belum'}
          </button>
        </td>
      `).join('')}
      <td class="text-center">
        <span class="status-pill ${isComplete ? 'complete' : 'incomplete'}">
          ${s.paid_count}/4 (${isComplete ? 'Lunas' : 'Belum Lunas'})
        </span>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

async function toggleWeeklyKas(studentId, week) {
  const month = document.getElementById('kas-month').value || currentMonth;
  const amount = document.getElementById('kas-nominal').value || 5000;

  const res = await fetch('/api/weekly-kas/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ student_id: studentId, month, week, amount })
  });

  if (res.ok) {
    loadData();
  } else {
    const err = await res.json();
    alert(err.error || 'Gagal memperbarui status kas');
  }
}

function renderStudents(students) {
  const select = document.getElementById('student_id');
  const tbody = document.getElementById('student-list');

  select.innerHTML = '<option value="">-- Umum / Bukan Siswa --</option>';
  tbody.innerHTML = '';

  students.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.name} (${s.nis})`;
    select.appendChild(opt);

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${s.nis}</td>
      <td>${s.name}</td>
      <td>${formatRupiah(s.total_paid)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function renderTransactions(transactions) {
  const tbody = document.getElementById('transaction-list');
  tbody.innerHTML = '';

  transactions.forEach((t) => {
    const isIncome = t.type === 'income';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${t.date}</td>
      <td class="${isIncome ? 'badge-income' : 'badge-expense'}">
        ${isIncome ? 'Masuk' : 'Keluar'}
      </td>
      <td>${t.category}</td>
      <td>${t.student_name || '-'}</td>
      <td>${t.description || '-'}</td>
      <td>${formatRupiah(t.amount)}</td>
      <td><button class="btn-delete" onclick="deleteTransaction(${t.id})">Hapus</button></td>
    `;
    tbody.appendChild(tr);
  });
}

document.getElementById('kas-month').addEventListener('change', loadData);
document.getElementById('kas-filter').addEventListener('change', renderWeeklyKas);

document.getElementById('transaction-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    type: document.getElementById('type').value,
    category: document.getElementById('category').value,
    student_id: document.getElementById('student_id').value || null,
    amount: document.getElementById('amount').value,
    date: document.getElementById('date').value,
    description: document.getElementById('description').value
  };

  const res = await fetch('/api/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (res.ok) {
    e.target.reset();
    document.getElementById('date').valueAsDate = new Date();
    loadData();
  }
});

document.getElementById('student-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    name: document.getElementById('student-name').value,
    nis: document.getElementById('student-nis').value
  };

  const res = await fetch('/api/students', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (res.ok) {
    e.target.reset();
    loadData();
  } else {
    const err = await res.json();
    alert(err.error);
  }
});

document.getElementById('download-pdf-btn').addEventListener('click', () => {
  const month = document.getElementById('report-month').value;
  if (!month) {
    alert('Silakan pilih bulan terlebih dahulu.');
    return;
  }
  window.location.href = `/api/reports/monthly/pdf?month=${encodeURIComponent(month)}`;
});

async function deleteTransaction(id) {
  if (!confirm('Hapus transaksi ini?')) return;
  const res = await fetch(`/api/transactions/${id}`, { method: 'DELETE' });
  if (res.ok) loadData();
}

loadData();
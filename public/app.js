const formatRupiah = (angka) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0
  }).format(angka || 0);
};

const escapeHtml = (str) => {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const getInitials = (name) => {
  const parts = String(name || '').trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || '?';
};

const today = new Date();
const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
document.getElementById('date').valueAsDate = today;
document.getElementById('report-month').value = currentMonth;
document.getElementById('kas-month').value = currentMonth;

let weeklyKasCache = [];
let studentsCache = [];
let transactionsCache = [];
let cashflowChart = null;
let kasChart = null;

function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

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

function initTheme() {
  const saved = localStorage.getItem('kaskelas-theme') || 'light';
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('kaskelas-theme', theme);
  const isDark = theme === 'dark';
  document.getElementById('theme-icon-moon').style.display = isDark ? 'none' : 'block';
  document.getElementById('theme-icon-sun').style.display = isDark ? 'block' : 'none';
  if (transactionsCache.length || weeklyKasCache.length) {
    renderCharts();
  }
}

document.getElementById('theme-toggle').addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  applyTheme(current === 'dark' ? 'light' : 'dark');
});

function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-content').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.querySelectorAll('[data-go-tab]').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.goTab));
});

const txModal = document.getElementById('tx-modal');
const openTxModal = () => {
  txModal.classList.add('open');
  txModal.setAttribute('aria-hidden', 'false');
};
const closeTxModal = () => {
  txModal.classList.remove('open');
  txModal.setAttribute('aria-hidden', 'true');
};

document.getElementById('open-tx-modal-btn').addEventListener('click', openTxModal);
document.getElementById('close-tx-modal-btn').addEventListener('click', closeTxModal);
document.getElementById('cancel-tx-modal-btn').addEventListener('click', closeTxModal);
txModal.addEventListener('click', (e) => {
  if (e.target === txModal) closeTxModal();
});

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
    studentsCache = Array.isArray(students) ? students : [];
    transactionsCache = Array.isArray(transactions) ? transactions : [];

    renderStudentSelect();
    renderStudents();
    renderTransactions();
    renderRecentTransactions();
    renderWeeklyKas();
    renderCharts();
  } catch (err) {
    showError('Tidak dapat terhubung ke server API: ' + err.message);
  }
}

function renderStudentSelect() {
  const select = document.getElementById('student_id');
  select.innerHTML = '<option value="">-- Umum / Bukan Siswa --</option>';
  studentsCache.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = `${s.name} (${s.nis})`;
    select.appendChild(opt);
  });
}

function renderStudents() {
  const tbody = document.getElementById('student-list');
  const query = document.getElementById('student-search').value.trim().toLowerCase();
  const filtered = studentsCache.filter((s) =>
    s.name.toLowerCase().includes(query) || s.nis.toLowerCase().includes(query)
  );

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="3" class="empty-state">Tidak ada siswa yang sesuai.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((s) => `
    <tr>
      <td>${escapeHtml(s.nis)}</td>
      <td>
        <div class="student-cell">
          <span class="avatar">${escapeHtml(getInitials(s.name))}</span>
          <span>${escapeHtml(s.name)}</span>
        </div>
      </td>
      <td class="text-right"><strong>${formatRupiah(s.total_paid)}</strong></td>
    </tr>
  `).join('');
}

function renderRecentTransactions() {
  const tbody = document.getElementById('recent-tx-list');
  const recent = transactionsCache.slice(0, 5);

  if (recent.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Belum ada transaksi tercatat. Klik "+ Catat Transaksi" untuk memulai.</td></tr>';
    return;
  }

  tbody.innerHTML = recent.map((t) => {
    const isIncome = t.type === 'income';
    const detail = [t.student_name, t.description].filter(Boolean).join(' • ') || '-';
    return `
      <tr>
        <td>${escapeHtml(t.date)}</td>
        <td><span class="${isIncome ? 'badge-income' : 'badge-expense'}">${isIncome ? 'Masuk' : 'Keluar'}</span></td>
        <td>${escapeHtml(t.category)}</td>
        <td>${escapeHtml(detail)}</td>
        <td class="text-right"><strong>${formatRupiah(t.amount)}</strong></td>
      </tr>
    `;
  }).join('');
}

function renderTransactions() {
  const tbody = document.getElementById('transaction-list');
  const typeFilter = document.getElementById('tx-type-filter').value;
  const query = document.getElementById('tx-search').value.trim().toLowerCase();

  const filtered = transactionsCache.filter((t) => {
    if (typeFilter !== 'all' && t.type !== typeFilter) return false;
    if (!query) return true;
    const text = [t.category, t.student_name, t.description, t.date].join(' ').toLowerCase();
    return text.includes(query);
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Belum ada transaksi yang cocok dengan filter.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((t) => {
    const isIncome = t.type === 'income';
    return `
      <tr>
        <td>${escapeHtml(t.date)}</td>
        <td><span class="${isIncome ? 'badge-income' : 'badge-expense'}">${isIncome ? 'Masuk' : 'Keluar'}</span></td>
        <td>${escapeHtml(t.category)}</td>
        <td>${escapeHtml(t.student_name || '-')}</td>
        <td>${escapeHtml(t.description || '-')}</td>
        <td class="text-right"><strong>${formatRupiah(t.amount)}</strong></td>
        <td class="text-center">
          <button type="button" class="btn-delete" onclick="deleteTransaction(${t.id})">Hapus</button>
        </td>
      </tr>
    `;
  }).join('');
}

function renderWeeklyKas() {
  const tbody = document.getElementById('weekly-kas-list');
  const filter = document.getElementById('kas-filter').value;
  const query = document.getElementById('kas-search').value.trim().toLowerCase();

  const totalStudents = weeklyKasCache.length;
  const paidStudents = weeklyKasCache.filter((s) => s.paid_count === 4).length;
  const pct = totalStudents > 0 ? Math.round((paidStudents / totalStudents) * 100) : 0;

  document.getElementById('kas-progress-label').textContent = `${paidStudents} dari ${totalStudents} siswa lunas 4 minggu (${pct}%)`;
  document.getElementById('kas-progress-fill').style.width = `${pct}%`;

  const filtered = weeklyKasCache.filter((s) => {
    if (filter === 'paid' && s.paid_count !== 4) return false;
    if (filter === 'unpaid' && s.paid_count === 4) return false;
    if (query && !s.name.toLowerCase().includes(query) && !s.nis.toLowerCase().includes(query)) return false;
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state">Tidak ada data siswa yang cocok.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((s) => {
    const isComplete = s.paid_count === 4;
    return `
      <tr>
        <td>${escapeHtml(s.nis)}</td>
        <td>
          <div class="student-cell">
            <span class="avatar">${escapeHtml(getInitials(s.name))}</span>
            <span>${escapeHtml(s.name)}</span>
          </div>
        </td>
        ${[1, 2, 3, 4].map((w) => `
          <td class="text-center">
            <button type="button"
              class="btn-week ${s.weeks[w] ? 'paid' : 'unpaid'}"
              onclick="toggleWeeklyKas(this, ${s.id}, ${w})">
              ${s.weeks[w] ? '✓ Sudah' : '— Belum'}
            </button>
          </td>
        `).join('')}
        <td class="text-center">
          <span class="status-pill ${isComplete ? 'complete' : 'incomplete'}">
            ${s.paid_count}/4 (${isComplete ? 'Lunas' : 'Belum'})
          </span>
        </td>
      </tr>
    `;
  }).join('');
}

function renderCharts() {
  if (typeof Chart === 'undefined') return;

  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const textColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.06)';

  // Agregasi arus kas per bulan dari data transaksi
  const monthlyMap = new Map();
  transactionsCache.forEach((tx) => {
    const m = String(tx.date || '').slice(0, 7);
    if (!m) return;
    if (!monthlyMap.has(m)) monthlyMap.set(m, { income: 0, expense: 0 });
    const bucket = monthlyMap.get(m);
    if (tx.type === 'income') bucket.income += tx.amount;
    else bucket.expense += tx.amount;
  });

  const sortedMonths = Array.from(monthlyMap.keys()).sort().slice(-6);
  const labels = sortedMonths.length ? sortedMonths : [currentMonth];
  const incomeSeries = labels.map((m) => monthlyMap.get(m)?.income || 0);
  const expenseSeries = labels.map((m) => monthlyMap.get(m)?.expense || 0);

  if (cashflowChart) cashflowChart.destroy();
  const cfCtx = document.getElementById('cashflow-chart').getContext('2d');
  cashflowChart = new Chart(cfCtx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Pemasukan', data: incomeSeries, backgroundColor: '#22c55e', borderRadius: 6 },
        { label: 'Pengeluaran', data: expenseSeries, backgroundColor: '#ef4444', borderRadius: 6 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: textColor } } },
      scales: {
        x: { ticks: { color: textColor }, grid: { display: false } },
        y: { ticks: { color: textColor }, grid: { color: gridColor } }
      }
    }
  });

  const paidCount = weeklyKasCache.filter((s) => s.paid_count === 4).length;
  const unpaidCount = Math.max(weeklyKasCache.length - paidCount, 0);
  document.getElementById('kas-chart-subtitle').textContent =
    `${paidCount} lunas penuh, ${unpaidCount} belum lunas (${document.getElementById('kas-month').value || currentMonth})`;

  if (kasChart) kasChart.destroy();
  const kasCtx = document.getElementById('kas-chart').getContext('2d');
  kasChart = new Chart(kasCtx, {
    type: 'doughnut',
    data: {
      labels: ['Lunas (4/4)', 'Belum Lunas'],
      datasets: [{
        data: [paidCount, unpaidCount],
        backgroundColor: ['#22c55e', isDark ? '#334155' : '#e2e8f0'],
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '68%',
      plugins: { legend: { position: 'bottom', labels: { color: textColor } } }
    }
  });
}

async function toggleWeeklyKas(btn, studentId, week) {
  const month = document.getElementById('kas-month').value || currentMonth;
  const amount = document.getElementById('kas-nominal').value || 5000;
  btn.disabled = true;

  try {
    const res = await fetch('/api/weekly-kas/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ student_id: studentId, month, week, amount })
    });

    if (res.ok) {
      const result = await res.json();
      showToast(result.paid ? `Kas Minggu ${week} ditandai lunas` : `Status Kas Minggu ${week} dibatalkan`);
      await loadData();
    } else {
      const err = await res.json();
      showToast(err.error || 'Gagal memperbarui status kas', 'error');
    }
  } finally {
    btn.disabled = false;
  }
}

document.getElementById('copy-wa-btn').addEventListener('click', async () => {
  const month = document.getElementById('kas-month').value || currentMonth;
  const unpaid = weeklyKasCache.filter((s) => s.paid_count < 4);

  if (unpaid.length === 0) {
    showToast('Semua siswa sudah lunas untuk bulan ini!');
    return;
  }

  const lines = unpaid.map((s, idx) => {
    const missingWeeks = [1, 2, 3, 4].filter((w) => !s.weeks[w]).map((w) => `M${w}`).join(', ');
    return `${idx + 1}. ${s.name} (kurang: ${missingWeeks})`;
  });

  const text = `*Reminder Kas Kelas (${month})*\nBerikut daftar teman-teman yang belum melunasi kas bulan ini:\n\n${lines.join('\n')}\n\nTerima kasih!`;

  try {
    await navigator.clipboard.writeText(text);
    showToast('Daftar tagihan WhatsApp berhasil disalin!');
  } catch {
    showToast('Gagal menyalin ke clipboard browser.', 'error');
  }
});

document.getElementById('kas-month').addEventListener('change', loadData);
document.getElementById('kas-filter').addEventListener('change', renderWeeklyKas);
document.getElementById('kas-search').addEventListener('input', renderWeeklyKas);
document.getElementById('tx-type-filter').addEventListener('change', renderTransactions);
document.getElementById('tx-search').addEventListener('input', renderTransactions);
document.getElementById('student-search').addEventListener('input', renderStudents);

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
    closeTxModal();
    showToast('Transaksi berhasil disimpan');
    loadData();
  } else {
    const err = await res.json();
    showToast(err.error || 'Gagal menyimpan transaksi', 'error');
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
    showToast('Siswa baru berhasil ditambahkan');
    loadData();
  } else {
    const err = await res.json();
    showToast(err.error || 'Gagal menambahkan siswa', 'error');
  }
});

document.getElementById('download-pdf-btn').addEventListener('click', () => {
  const month = document.getElementById('report-month').value;
  if (!month) {
    showToast('Silakan pilih bulan terlebih dahulu.', 'error');
    return;
  }
  window.location.href = `/api/reports/monthly/pdf?month=${encodeURIComponent(month)}`;
});

async function deleteTransaction(id) {
  if (!confirm('Hapus transaksi ini?')) return;
  const res = await fetch(`/api/transactions/${id}`, { method: 'DELETE' });
  if (res.ok) {
    showToast('Transaksi dihapus');
    loadData();
  } else {
    showToast('Gagal menghapus transaksi', 'error');
  }
}

initTheme();
loadData();

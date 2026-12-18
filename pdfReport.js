const PDFDocument = require('pdfkit');

function formatRupiah(amount) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0
  }).format(amount);
}

function formatMonthLabel(monthStr) {
  const [year, month] = monthStr.split('-').map(Number);
  const date = new Date(year, month - 1, 1);
  return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(date);
}

function generateMonthlyReportPDF(res, { month, summary, transactions }) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="laporan-keuangan-${month}.pdf"`);
  doc.pipe(res);

  const periodLabel = formatMonthLabel(month);
  const netBalance = summary.total_income - summary.total_expense;

  // Header Dokumen
  doc.fontSize(18).font('Helvetica-Bold').text('LAPORAN KEUANGAN KELAS', { align: 'center' });
  doc.fontSize(11).font('Helvetica').text(`Periode: ${periodLabel}`, { align: 'center' });
  doc.moveDown(1.5);

  // Ringkasan Bulanan
  doc.fontSize(11).font('Helvetica-Bold').text('Ringkasan Bulan Ini');
  doc.moveDown(0.3);
  doc.font('Helvetica').fontSize(10);
  doc.text(`Total Pemasukan   : ${formatRupiah(summary.total_income)}`);
  doc.text(`Total Pengeluaran : ${formatRupiah(summary.total_expense)}`);
  doc.font('Helvetica-Bold').text(`Selisih Kas       : ${formatRupiah(netBalance)}`);
  doc.moveDown(1.5);

  // Pengaturan kolom tabel (total lebar 495pt sesuai margin A4)
  const colX = { date: 50, type: 120, category: 170, detail: 260, amount: 395 };
  const colW = { date: 65, type: 45, category: 85, detail: 130, amount: 100 };

  const drawTableHeader = (y) => {
    doc.rect(50, y, 495, 20).fill('#f1f5f9');
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9);
    doc.text('Tanggal', colX.date + 4, y + 6, { width: colW.date });
    doc.text('Jenis', colX.type, y + 6, { width: colW.type });
    doc.text('Kategori', colX.category, y + 6, { width: colW.category });
    doc.text('Siswa / Keterangan', colX.detail, y + 6, { width: colW.detail });
    doc.text('Nominal', colX.amount, y + 6, { width: colW.amount - 4, align: 'right' });
    return y + 24;
  };

  let currentY = drawTableHeader(doc.y);

  if (transactions.length === 0) {
    doc.font('Helvetica-Oblique').fontSize(10).fillColor('#64748b');
    doc.text('Tidak ada transaksi pada periode bulan ini.', 50, currentY + 8);
  } else {
    transactions.forEach((tx) => {
      const detailText = [tx.student_name, tx.description].filter(Boolean).join(' - ') || '-';
      doc.font('Helvetica').fontSize(9);

      // Hitung tinggi baris dinamis agar teks panjang tidak menumpuk baris berikutnya
      const detailHeight = doc.heightOfString(detailText, { width: colW.detail });
      const categoryHeight = doc.heightOfString(tx.category, { width: colW.category });
      const rowHeight = Math.max(detailHeight, categoryHeight, 14) + 8;

      if (currentY + rowHeight > doc.page.height - 60) {
        doc.addPage();
        currentY = drawTableHeader(50);
      }

      const isIncome = tx.type === 'income';
      doc.fillColor('#1e293b').text(tx.date, colX.date + 4, currentY, { width: colW.date });
      doc.fillColor(isIncome ? '#16a34a' : '#dc2626')
        .text(isIncome ? 'Masuk' : 'Keluar', colX.type, currentY, { width: colW.type });
      doc.fillColor('#1e293b').text(tx.category, colX.category, currentY, { width: colW.category });
      doc.text(detailText, colX.detail, currentY, { width: colW.detail });
      doc.text(formatRupiah(tx.amount), colX.amount, currentY, { width: colW.amount - 4, align: 'right' });

      currentY += rowHeight;
      doc.moveTo(50, currentY - 4).lineTo(545, currentY - 4).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
    });
  }

  doc.moveDown(2);
  doc.font('Helvetica').fontSize(8).fillColor('#64748b')
    .text(`Dicetak pada: ${new Date().toLocaleString('id-ID')}`, 50, doc.y);

  doc.end();
}

module.exports = { generateMonthlyReportPDF };
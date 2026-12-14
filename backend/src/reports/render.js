// Report renderers: CSV (no dependency), Excel (exceljs), PDF (pdfkit). All run on our own server.
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

// report = { title, period:{from,to}, organization, sections:[{ title, columns:[..], rows:[[..]] , note? }], suggestions:[..] }
const cell = (v) => (v == null ? 'n/a' : v);

export function toCsv(report) {
  const esc = (v) => { const s = String(cell(v)); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const out = [[report.title], [`Period`, `${report.period.from} to ${report.period.to}`], [`Organization`, report.organization]];
  for (const sec of report.sections) { out.push([], [sec.title], sec.columns, ...sec.rows); }
  if (report.suggestions?.length) out.push([], ['Suggestions'], ...report.suggestions.map((s) => [s]));
  return out.map((r) => r.map(esc).join(',')).join('\n') + '\n';
}

export async function toXlsx(report) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SampBuzz';
  const sum = wb.addWorksheet('Summary');
  sum.addRows([[report.title], ['Period', `${report.period.from} to ${report.period.to}`], ['Organization', report.organization], [], ['Suggestions'], ...(report.suggestions || []).map((s) => [s])]);
  sum.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF1D4ED8' } };
  sum.getColumn(1).width = 90;
  for (const sec of report.sections) {
    const ws = wb.addWorksheet(sec.title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
    ws.addRow(sec.columns).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };
    sec.rows.forEach((r) => ws.addRow(r.map(cell)));
    ws.columns.forEach((c, i) => { c.width = Math.min(40, Math.max(12, String(sec.columns[i] || '').length + 4)); });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    if (sec.note) ws.addRow([]).getCell(1).value = sec.note;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function toPdf(report) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: report.title, Producer: 'SampBuzz' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
    doc.rect(0, 0, doc.page.width, 70).fill('#1d4ed8');
    doc.fill('#ffffff').font('Helvetica-Bold').fontSize(18).text(report.title, 48, 26);
    doc.fill('#0f172a').font('Helvetica').fontSize(10).text(`${report.organization} · ${report.period.from} to ${report.period.to}`, 48, 90);
    doc.moveDown(1.5);
    for (const sec of report.sections) {
      if (doc.y > 700) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(13).fill('#1e3a8a').text(sec.title).moveDown(0.4);
      const w = (doc.page.width - 96) / sec.columns.length;
      const row = (vals, bold) => {
        if (doc.y > 760) doc.addPage();
        const y = doc.y;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fill('#0f172a');
        vals.forEach((v, i) => doc.text(String(cell(v)), 48 + i * w, y, { width: w - 6, align: i ? 'right' : 'left' }));
        doc.moveTo(48, doc.y + 3).lineTo(doc.page.width - 48, doc.y + 3).strokeColor('#e4e8f0').stroke();
        doc.y += 6;
      };
      row(sec.columns, true);
      sec.rows.forEach((r) => row(r));
      if (sec.note) doc.font('Helvetica-Oblique').fontSize(8).fill('#5b6478').text(sec.note, 48);
      doc.moveDown(1);
    }
    if (report.suggestions?.length) {
      doc.font('Helvetica-Bold').fontSize(13).fill('#1e3a8a').text('Rule-based suggestions').moveDown(0.3);
      report.suggestions.forEach((s) => doc.font('Helvetica').fontSize(10).fill('#0f172a').text('• ' + s));
    }
    doc.end();
  });
}

// Report period helper.
export function periodFor(type, now = new Date()) {
  const d = (x) => x.toISOString().slice(0, 10);
  const back = (n) => { const x = new Date(now); x.setUTCDate(x.getUTCDate() - n); return x; };
  const days = { daily: 1, weekly: 7, monthly: 30, quarterly: 91, annual: 365 }[type] || 30;
  return { from: d(back(days)), to: d(back(1)) };
}

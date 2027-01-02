// PDFs made on our own server with pdfkit: GST tax invoices and proof-of-ads reports.
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const inr = (micros) => '₹' + (Math.round(micros / 1e4) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n) => Number(n || 0).toLocaleString('en-IN');
const FONT_DIRS = ['/usr/share/fonts/truetype/dejavu', '/usr/share/fonts/dejavu', '/usr/share/fonts/TTF'];
// The built-in PDF fonts have no ₹ sign; use DejaVu when the server has it, else write "Rs.".
function fonts(doc) {
  for (const d of FONT_DIRS) {
    const r = path.join(d, 'DejaVuSans.ttf'), b = path.join(d, 'DejaVuSans-Bold.ttf');
    if (fs.existsSync(r) && fs.existsSync(b)) { doc.registerFont('R', r); doc.registerFont('B', b); return true; }
  }
  doc.registerFont('R', 'Helvetica'); doc.registerFont('B', 'Helvetica-Bold');
  return false;
}
const toBuffer = (doc) => new Promise((ok, bad) => { const parts = []; doc.on('data', (c) => parts.push(c)); doc.on('end', () => ok(Buffer.concat(parts))); doc.on('error', bad); doc.end(); });

// Same state (first two GSTIN digits) → CGST + SGST; different state → IGST. No buyer GSTIN → seller's state.
export function gstSplit(sellerGstin, buyerGstin, gstMicros, supply = 'auto') {
  const s = String(sellerGstin || '').slice(0, 2), b = String(buyerGstin || '').slice(0, 2) || s;
  if (supply === 'inter') return { intra: false, cgst: 0, sgst: 0, igst: gstMicros };
  if (supply === 'intra' || !s || s === b) { const half = Math.round(gstMicros / 2); return { intra: true, cgst: half, sgst: gstMicros - half, igst: 0 }; }
  return { intra: false, cgst: 0, sgst: 0, igst: gstMicros };
}

// inv = invoice doc, adv = advertiser, seller = { name, gstin, address, email, sac }
export async function invoicePdf(inv, adv, seller = {}) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Tax invoice ${inv.number}`, Author: seller.name || 'SampBuzz' } });
  const rupee = fonts(doc); const money = (m) => (rupee ? inr(m) : inr(m).replace('₹', 'Rs. '));
  const W = doc.page.width - 96;
  doc.font('B').fontSize(20).fillColor('#1e3a8a').text('TAX INVOICE', 48, 48);
  doc.font('R').fontSize(10).fillColor('#334155').text(`Invoice no. ${inv.number}`, 48, 52, { width: W, align: 'right' })
    .text(`Date ${new Date(inv.createdAt || Date.now()).toLocaleDateString('en-IN')}`, { width: W, align: 'right' })
    .text(`Period ${inv.period}`, { width: W, align: 'right' });
  const top = 118;
  doc.font('B').fontSize(10).fillColor('#0f172a').text('From', 48, top).font('R').fillColor('#334155').text(seller.name || '—', 48, top + 14, { width: W / 2 - 10 }).text(seller.address || '', { width: W / 2 - 10 }).text(seller.gstin ? `GSTIN ${seller.gstin}` : 'GSTIN —').text(seller.email || '');
  doc.font('B').fillColor('#0f172a').text('Bill to', 48 + W / 2, top).font('R').fillColor('#334155').text(adv.name || '—', 48 + W / 2, top + 14, { width: W / 2 }).text(adv.billingAddress || '', { width: W / 2 }).text(adv.gstin ? `GSTIN ${adv.gstin}` : 'GSTIN not provided').text(adv.billingEmail || '');
  let y = Math.max(doc.y, top + 90) + 18;
  const cols = [['Description', 0, 230], ['SAC', 230, 60], ['Impressions', 290, 80], ['Clicks', 370, 55], ['Amount', 425, W - 425]];
  doc.rect(48, y, W, 22).fill('#1e3a8a');
  doc.font('B').fontSize(9.5).fillColor('#fff');
  for (const [t, x, w] of cols) doc.text(t, 54 + x, y + 7, { width: w - 10, align: t === 'Description' ? 'left' : 'right' });
  y += 22;
  doc.font('R').fillColor('#0f172a');
  for (const [i, l] of (inv.lines || []).entries()) {
    if (y > doc.page.height - 200) { doc.addPage(); y = 48; }
    if (i % 2) doc.rect(48, y, W, 22).fill('#f1f5f9').fillColor('#0f172a');
    const cells = [`Advertising — ${l.name || 'Campaign'}`, inv.sac ?? seller.sac ?? '', num(l.impressions), num(l.clicks), money(l.amountMicros)];
    cols.forEach(([t, x, w], k) => doc.text(cells[k], 54 + x, y + 7, { width: w - 10, align: t === 'Description' ? 'left' : 'right', lineBreak: false, ellipsis: true }));
    y += 22;
  }
  const g = gstSplit(seller.gstin, adv.gstin, inv.gstMicros || 0, inv.supply);
  const pct = Math.round((inv.gstRate ?? 0.18) * 1000) / 10;
  const totals = [['Taxable value', inv.subtotalMicros], ...(pct === 0 ? [['GST 0%', 0]] : g.intra ? [[`CGST ${pct / 2}%`, g.cgst], [`SGST ${pct / 2}%`, g.sgst]] : [[`IGST ${pct}%`, g.igst]]), ['Total', inv.totalMicros]];
  y += 10;
  for (const [k, v] of totals) {
    const last = k === 'Total';
    if (last) doc.rect(48 + W - 240, y - 4, 240, 24).fill('#e0e7ff');
    doc.font(last ? 'B' : 'R').fontSize(last ? 11 : 10).fillColor('#0f172a').text(k, 48 + W - 232, y, { width: 120 }).text(money(v || 0), 48 + W - 120, y, { width: 112, align: 'right' });
    y += last ? 26 : 18;
  }
  doc.font('R').fontSize(9).fillColor('#64748b').text(`Status: ${String(inv.status || 'due').toUpperCase()}. Amounts are from SampBuzz delivery records for the period. ${g.intra ? 'Intra-state supply.' : 'Inter-state supply.'}`, 48, y + 20, { width: W })
    .text('This is a computer-generated invoice.', { width: W });
  if (inv.notes) doc.moveDown(0.6).fontSize(9.5).fillColor('#334155').text(inv.notes, { width: W });
  return toBuffer(doc);
}

const ZONE_NAME = { topbar: 'Top strip', hbanner: 'Header banner', hero: 'After hero', inline1: 'In-content 1', inline2: 'In-content 2', sideL: 'Left sidebar', sideR: 'Right sidebar', footer: 'Above footer', sticky: 'Sticky bottom', corner: 'Floating corner', popup: 'Center popup', inter: 'Full-screen', app_feed: 'App feed card', app_chat: 'App chat list', app_story: 'App story', app_open: 'App open', flat: 'Flat-rate day' };
// data = { advertiser, from, to, campaigns:[{ name, model, status, creative:{ name, file, headline }, rows:[{ day, where, zone, impressions, clicks }], sends:{channel:count}, posts:[{platform,url,at}] }] }
export async function proofPdf(data) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Proof of ads — ${data.advertiser}`, Author: 'SampBuzz' } });
  fonts(doc);
  const W = doc.page.width - 96;
  doc.font('B').fontSize(20).fillColor('#1e3a8a').text('Proof of ads', 48, 48);
  doc.font('R').fontSize(10).fillColor('#334155').text(`${data.advertiser} · ${data.from} to ${data.to}`).text(`Generated ${new Date().toLocaleString('en-IN')} from SampBuzz delivery logs. Counts exclude bots and repeated events.`, { width: W });
  for (const c of data.campaigns) {
    if (doc.y > doc.page.height - 260) doc.addPage();
    doc.moveDown(1.2).font('B').fontSize(13).fillColor('#0f172a').text(c.name).font('R').fontSize(9.5).fillColor('#64748b').text(`${c.model} · ${c.status}`);
    const y0 = doc.y + 6;
    let img = false;
    if (c.creative?.file) { try { doc.image(c.creative.file, 48, y0, { fit: [160, 120] }); img = true; } catch { /* unsupported image type */ } }
    const tx = img ? 220 : 48;
    doc.font('R').fontSize(10).fillColor('#334155').text(c.creative?.headline || c.creative?.name || '', tx, y0, { width: W - (tx - 48) });
    const tot = c.rows.reduce((a, r) => ({ i: a.i + r.impressions, k: a.k + r.clicks }), { i: 0, k: 0 });
    doc.text(`Impressions ${num(tot.i)} · Clicks ${num(tot.k)}${tot.i ? ` · CTR ${((100 * tot.k) / tot.i).toFixed(2)}%` : ''}`, tx);
    for (const [ch, n] of Object.entries(c.sends || {})) doc.text(`${{ email: 'Emails', wa: 'WhatsApp messages', sc: 'In-app messages' }[ch] || ch} delivered: ${num(n)}`, tx);
    for (const p of c.posts || []) doc.fillColor('#2563eb').text(`${p.platform} post: ${p.url}`, tx, undefined, { link: p.url, underline: true }).fillColor('#334155');
    let y = Math.max(doc.y, img ? y0 + 128 : 0) + 8;
    if (c.rows.length) {
      const cols = [['Day', 0, 80], ['Where', 80, 230], ['Position', 310, 90], ['Impr.', 400, 55], ['Clicks', 455, W - 455]];
      doc.rect(48, y, W, 18).fill('#e0e7ff'); doc.font('B').fontSize(9).fillColor('#1e3a8a');
      for (const [t, x, w] of cols) doc.text(t, 52 + x, y + 5, { width: w - 8, align: x >= 400 ? 'right' : 'left' });
      y += 18; doc.font('R').fillColor('#0f172a');
      for (const r of c.rows.slice(0, 60)) {
        if (y > doc.page.height - 60) { doc.addPage(); y = 48; }
        const cells = [r.day, r.where || '—', ZONE_NAME[r.zone] || r.zone || '—', num(r.impressions), num(r.clicks)];
        cols.forEach(([, x, w], k) => doc.text(String(cells[k]), 52 + x, y + 4, { width: w - 8, align: x >= 400 ? 'right' : 'left', lineBreak: false, ellipsis: true }));
        y += 16;
      }
      if (c.rows.length > 60) doc.fontSize(8.5).fillColor('#64748b').text(`…and ${c.rows.length - 60} more rows (download CSV from Reports).`, 52, y + 4);
      doc.y = y + 10;
    }
  }
  if (!data.campaigns.length) doc.moveDown().fontSize(11).text('No delivery in this period.');
  return toBuffer(doc);
}

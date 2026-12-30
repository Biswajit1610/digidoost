import * as XLSX from 'xlsx';
import { adminApi, extractAdminError } from '../services/adminApi';

export type ExportFormat = 'csv' | 'xlsx' | 'pdf';

export interface PdfKpi {
  label: string;
  value: string;
  sub?: string;
}

export interface PdfSection {
  title: string;
  subtitle?: string;
  headers: string[];
  rows: Array<Array<unknown>>;
  emptyText?: string;
}

export interface PdfReportOptions {
  title: string;
  subtitle?: string;
  meta?: Array<{ label: string; value: string }>;
  kpis?: PdfKpi[];
  sections: PdfSection[];
  filename: string;
}

export interface ExcelSheetInput {
  name: string;
  headers: string[];
  rows: Array<Array<unknown>>;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeFileSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9\-_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || 'digidoost-report'
  );
}

function sanitizeSheetName(name: string, used: Set<string>): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
  if (!used.has(cleaned)) {
    used.add(cleaned);
    return cleaned;
  }
  let idx = 2;
  while (idx < 99) {
    const suffix = ` ${idx}`;
    const candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
    idx++;
  }
  return cleaned;
}

function safeSpreadsheetText(value: unknown): string {
  const str = String(value ?? '');
  if (!str) return '';
  if (/^[=+\-@\t\r]/.test(str) && !/^-?\d+(\.\d+)?$/.test(str.trim())) {
    return `'${str}`;
  }
  return str;
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function formatShortDate(value: unknown): string {
  if (!value) return '';
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatInr(value: unknown): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '₹0.00';
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const csvCell = (val: unknown) => {
    const raw = safeSpreadsheetText(formatCellValue(val));
    return `"${raw.replace(/"/g, '""')}"`;
  };
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((_, idx) => csvCell(row[idx])).join(','));
  }
  // UTF-8 BOM guarantees Microsoft Excel displays Bengali, Hindi, and ₹ properly.
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const finalName = `${sanitizeFileSlug(filename)}.csv`;
  triggerDownload(blob, finalName);
}

export function exportToExcel(filename: string, sheets: ExcelSheetInput[]) {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();

  for (const sheet of sheets) {
    const safeName = sanitizeSheetName(sheet.name, used);
    const aoa: string[][] = [sheet.headers.map((h) => String(h))];
    for (const row of sheet.rows) {
      aoa.push(sheet.headers.map((_, idx) => safeSpreadsheetText(formatCellValue(row[idx]))));
    }
    if (sheet.rows.length === 0) {
      aoa.push(sheet.headers.map((_, idx) => (idx === 0 ? 'No records available' : '')));
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = sheet.headers.map((h, colIdx) => {
      let maxLen = h.length;
      for (let r = 0; r < Math.min(sheet.rows.length, 200); r++) {
        const len = formatCellValue(sheet.rows[r]?.[colIdx]).length;
        if (len > maxLen) maxLen = len;
      }
      return { wch: Math.min(54, Math.max(12, maxLen + 3)) };
    });
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, `${sanitizeFileSlug(filename)}.xlsx`);
}

function buildPrintableHtml(opts: PdfReportOptions): string {
  const generatedAt = new Date().toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  const metaHtml = (opts.meta || [])
    .map(
      (m) =>
        `<span class="meta-pill"><strong>${escapeHtml(m.label)}:</strong> ${escapeHtml(m.value)}</span>`
    )
    .join('');

  const kpiHtml =
    opts.kpis && opts.kpis.length > 0
      ? `<div class="kpi-grid">${opts.kpis
          .map(
            (k) => `
          <div class="kpi-card">
            <div class="kpi-label">${escapeHtml(k.label)}</div>
            <div class="kpi-val">${escapeHtml(k.value)}</div>
            ${k.sub ? `<div class="kpi-sub">${escapeHtml(k.sub)}</div>` : ''}
          </div>`
          )
          .join('')}</div>`
      : '';

  const sectionsHtml = opts.sections
    .map((sec) => {
      const ths = sec.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
      const body =
        sec.rows.length > 0
          ? sec.rows
              .map(
                (row) =>
                  `<tr>${sec.headers
                    .map((_, idx) => `<td>${escapeHtml(formatCellValue(row[idx]))}</td>`)
                    .join('')}</tr>`
              )
              .join('')
          : `<tr><td colspan="${sec.headers.length}" class="empty">${escapeHtml(
              sec.emptyText || 'No records found.'
            )}</td></tr>`;

      return `
      <section class="section">
        <div class="section-head">
          <h2>${escapeHtml(sec.title)}</h2>
          <span class="count-pill">${sec.rows.length} rows</span>
        </div>
        ${sec.subtitle ? `<p class="section-sub">${escapeHtml(sec.subtitle)}</p>` : ''}
        <div class="table-wrap">
          <table>
            <thead><tr>${ths}</tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      </section>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(opts.filename)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=Noto+Sans+Bengali:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet" />
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: 'Plus Jakarta Sans', 'Hind Siliguri', 'Noto Sans Bengali', 'Noto Sans Devanagari', sans-serif;
    color: #0f172a;
    background: #f8fafc;
    font-size: 11px;
    line-height: 1.45;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .toolbar {
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 20px;
    background: #0f172a;
    color: #f8fafc;
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.25);
  }
  .toolbar button {
    border: 0;
    border-radius: 8px;
    padding: 8px 16px;
    font-weight: 700;
    font-size: 12px;
    cursor: pointer;
    background: linear-gradient(135deg, #4f46e5, #0d9488);
    color: #fff;
  }
  .toolbar .close-btn { background: #334155; margin-left: 6px; }
  .page { max-width: 1160px; margin: 18px auto; padding: 24px; background: #ffffff; border-radius: 14px; box-shadow: 0 4px 24px rgba(15, 23, 42, 0.08); }
  .hero {
    border-radius: 12px;
    padding: 18px 22px;
    background: linear-gradient(135deg, #312e81 0%, #4f46e5 55%, #0d9488 100%);
    color: #ffffff;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }
  .hero h1 { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
  .hero p { margin: 4px 0 0; font-size: 11.5px; opacity: 0.92; }
  .brand-tag {
    display: inline-block;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(255,255,255,0.2);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    margin-bottom: 6px;
  }
  .hero-right { text-align: right; font-size: 10.5px; opacity: 0.92; }
  .meta-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
  .meta-pill {
    background: #eef2ff;
    border: 1px solid #c7d2fe;
    color: #312e81;
    border-radius: 999px;
    padding: 3px 10px;
    font-size: 10.5px;
  }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 10px;
    margin-top: 16px;
  }
  .kpi-card {
    border: 1px solid #e2e8f0;
    background: #f8fafc;
    border-radius: 10px;
    padding: 11px 13px;
  }
  .kpi-label { font-size: 9.5px; font-weight: 700; text-transform: uppercase; color: #64748b; letter-spacing: 0.05em; }
  .kpi-val { margin-top: 4px; font-size: 17px; font-weight: 800; color: #0f172a; }
  .kpi-sub { margin-top: 2px; font-size: 10px; color: #0f766e; font-weight: 600; }
  .section { margin-top: 20px; page-break-inside: auto; }
  .section-head { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #e2e8f0; padding-bottom: 5px; }
  .section-head h2 { margin: 0; font-size: 13.5px; font-weight: 800; color: #1e293b; }
  .section-sub { margin: 4px 0 0; font-size: 10.5px; color: #64748b; }
  .count-pill { font-size: 10px; font-weight: 700; color: #4338ca; background: #e0e7ff; border-radius: 999px; padding: 2px 8px; }
  .table-wrap { margin-top: 8px; overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; table-layout: auto; }
  thead { display: table-header-group; }
  th {
    background: #1e293b;
    color: #f8fafc;
    font-weight: 700;
    text-align: left;
    padding: 7px 8px;
    font-size: 9.5px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    border: 1px solid #334155;
    white-space: nowrap;
  }
  td {
    padding: 6.5px 8px;
    border: 1px solid #e2e8f0;
    vertical-align: top;
    word-break: break-word;
    white-space: pre-wrap;
    font-size: 10.5px;
    color: #1e293b;
  }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  tbody tr { page-break-inside: avoid; }
  .empty { text-align: center; color: #94a3b8; padding: 18px; font-style: italic; }
  .footer {
    margin-top: 24px;
    padding-top: 10px;
    border-top: 1px solid #e2e8f0;
    display: flex;
    justify-content: space-between;
    font-size: 9.5px;
    color: #64748b;
  }
  @media print {
    body { background: #ffffff; }
    .toolbar { display: none !important; }
    .page { margin: 0; padding: 0; max-width: none; box-shadow: none; border-radius: 0; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div><strong>${escapeHtml(opts.title)}</strong> — Ready to save as PDF (Bengali, Hindi, English &amp; ₹ supported)</div>
    <div>
      <button type="button" onclick="window.print()">Print / Save PDF</button>
      <button type="button" class="close-btn" onclick="window.close()">Close</button>
    </div>
  </div>
  <div class="page">
    <div class="hero">
      <div style="display:flex;align-items:center;gap:14px;">
        <div style="background:#ffffff;border-radius:12px;padding:6px;flex-shrink:0;">
          <img src="${typeof window !== 'undefined' ? window.location.origin : ''}/icons/app-icon.png" alt="Digidoost" style="height:44px;width:44px;object-fit:contain;display:block;" />
        </div>
        <div>
          <div class="brand-tag">Digidoost Report</div>
          <h1>${escapeHtml(opts.title)}</h1>
          ${opts.subtitle ? `<p>${escapeHtml(opts.subtitle)}</p>` : ''}
        </div>
      </div>
      <div class="hero-right">
        <div><strong>Generated</strong></div>
        <div>${escapeHtml(generatedAt)}</div>
        <div style="margin-top:4px;opacity:0.8;">Private &amp; Confidential</div>
      </div>
    </div>
    ${metaHtml ? `<div class="meta-row">${metaHtml}</div>` : ''}
    ${kpiHtml}
    ${sectionsHtml}
    <div class="footer">
      <span>Digidoost • Official Console Export</span>
      <span>Report ID: ${escapeHtml(sanitizeFileSlug(opts.filename))} • ${escapeHtml(generatedAt)}</span>
    </div>
  </div>
  <script>
    (function () {
      var printed = false;
      function trigger() {
        if (printed) return;
        printed = true;
        try { window.focus(); window.print(); } catch (e) {}
      }
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () { setTimeout(trigger, 280); });
      }
      setTimeout(trigger, 900);
    })();
  </script>
</body>
</html>`;
}

export function exportToPdfReport(opts: PdfReportOptions): 'popup' | 'iframe' {
  const html = buildPrintableHtml(opts);
  const win = window.open('', '_blank', 'width=1200,height=840');
  if (win && !win.closed) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return 'popup';
  }

  // Fallback for strict popup blockers: print via hidden iframe so download/print still works.
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => iframe.remove(), 60_000);
      }
    }, 800);
  }
  return 'iframe';
}

export function buildResourceTable(
  resource: string,
  rows: Array<Record<string, unknown>>
): { headers: string[]; dataRows: Array<Array<unknown>> } {
  if (resource === 'ai_searches') {
    return {
      headers: ['Date', 'User', 'Email', 'Role', 'Channel', 'Conversation', 'Model', 'Query / Message'],
      dataRows: rows.map((r) => [
        formatShortDate(r.createdAt),
        r.userName || '',
        r.userEmail || '',
        r.role || '',
        r.channel || '',
        r.conversationTitle || '',
        r.model || r.provider || '',
        r.content || '',
      ]),
    };
  }
  if (resource === 'transactions') {
    return {
      headers: ['Date', 'User', 'Email', 'Direction', 'Title', 'Amount (INR)', 'Mode', 'Status'],
      dataRows: rows.map((r) => [
        formatShortDate(r.occurredAt || r.createdAt),
        r.userName || '',
        r.userEmail || '',
        r.direction || '',
        r.title || '',
        r.amount ?? '',
        r.paymentMode || '',
        r.paymentStatus || '',
      ]),
    };
  }
  if (resource === 'debts') {
    return {
      headers: ['Created', 'User', 'Email', 'Direction', 'Principal', 'Paid', 'Remaining', 'Status', 'Due Date'],
      dataRows: rows.map((r) => [
        formatShortDate(r.createdAt),
        r.userName || '',
        r.userEmail || '',
        r.direction || '',
        r.principalAmount ?? '',
        r.paidAmount ?? '',
        r.remainingAmount ?? '',
        r.status || '',
        r.dueDate ? formatShortDate(r.dueDate) : '',
      ]),
    };
  }
  if (resource === 'reminders') {
    return {
      headers: ['Scheduled', 'User', 'Email', 'Title', 'Category', 'Priority', 'Status'],
      dataRows: rows.map((r) => [
        formatShortDate(r.scheduledAt || r.createdAt),
        r.userName || '',
        r.userEmail || '',
        r.title || '',
        r.category || '',
        r.priority || '',
        r.status || '',
      ]),
    };
  }
  if (resource === 'notes') {
    return {
      headers: ['Created', 'User', 'Email', 'Title', 'Category', 'Pinned', 'Content'],
      dataRows: rows.map((r) => [
        formatShortDate(r.createdAt),
        r.userName || '',
        r.userEmail || '',
        r.title || '',
        r.category || '',
        r.isPinned ? 'Yes' : 'No',
        r.content || '',
      ]),
    };
  }

  const ignore = new Set(['id', 'userId', 'userName', 'userEmail', 'updatedAt', 'passwordHash']);
  const keys: string[] = [];
  for (const r of rows.slice(0, 30)) {
    for (const k of Object.keys(r)) {
      if (!ignore.has(k) && !keys.includes(k) && keys.length < 7) keys.push(k);
    }
  }
  const headers = ['User', 'Email', ...keys];
  return {
    headers,
    dataRows: rows.map((r) => [
      r.userName || '',
      r.userEmail || '',
      ...keys.map((k) => {
        if (/(At|Date)$/.test(k) && r[k]) return formatShortDate(r[k]);
        return r[k] ?? '';
      }),
    ]),
  };
}

interface UserDossierPayload {
  generatedAt: string;
  user: {
    id: string;
    email: string;
    displayName: string;
    phone: string;
    status: string;
    referralCode: string;
    timezone: string;
    currency: string;
    planCode: string;
    planStatus: string;
    expiresAt: string | null;
    createdAt: string;
  };
  ai_searches: Array<Record<string, unknown>>;
  notes: Array<Record<string, unknown>>;
  reminders: Array<Record<string, unknown>>;
  tasks: Array<Record<string, unknown>>;
  calendar_events: Array<Record<string, unknown>>;
  routines: Array<Record<string, unknown>>;
  transactions: Array<Record<string, unknown>>;
  debts: Array<Record<string, unknown>>;
  contacts: Array<Record<string, unknown>>;
  family_care_profiles: Array<Record<string, unknown>>;
  family_care_items: Array<Record<string, unknown>>;
  wellness_daily_logs: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  referrals: Array<Record<string, unknown>>;
}

export async function downloadUserDossier(
  userId: string,
  format: ExportFormat,
  onNotice?: (msg: string, isErr?: boolean) => void
) {
  try {
    const res = await adminApi.get(`/data/export/user-dossier/${userId}`);
    const d = res.data.data as UserDossierPayload;
    const slug = sanitizeFileSlug(`digidoost-dossier-${d.user.displayName || d.user.email}`);

    const profileSheet: ExcelSheetInput = {
      name: 'Profile',
      headers: ['Field', 'Value'],
      rows: [
        ['Name', d.user.displayName],
        ['Email', d.user.email],
        ['Phone', d.user.phone || '—'],
        ['Status', d.user.status],
        ['Plan Code', d.user.planCode],
        ['Plan Status', d.user.planStatus],
        ['Expires At', d.user.expiresAt ? formatShortDate(d.user.expiresAt) : 'Lifetime / Active'],
        ['Referral Code', d.user.referralCode || '—'],
        ['Timezone', d.user.timezone],
        ['Currency', d.user.currency],
        ['Joined', formatShortDate(d.user.createdAt)],
        ['AI Messages', d.ai_searches.length],
        ['Notes', d.notes.length],
        ['Reminders', d.reminders.length],
        ['Transactions', d.transactions.length],
        ['Debts', d.debts.length],
        ['Tasks', d.tasks.length],
        ['Payments', d.payments.length],
      ],
    };

    const aiRows = d.ai_searches.map((m) => [
      formatShortDate(m.createdAt),
      m.role || '',
      m.channel || '',
      m.conversationTitle || '',
      m.model || m.provider || '',
      m.content || '',
    ]);
    const noteRows = d.notes.map((n) => [
      formatShortDate(n.createdAt),
      n.title || '',
      n.category || '',
      n.forDate || '',
      n.content || '',
    ]);
    const remRows = d.reminders.map((r) => [
      formatShortDate(r.scheduledAt),
      r.title || '',
      r.category || '',
      r.priority || '',
      r.status || '',
    ]);
    const taskRows = d.tasks.map((t) => [
      t.title || '',
      t.priority || '',
      t.status || '',
      t.dueAt ? formatShortDate(t.dueAt) : '',
    ]);
    const calRows = d.calendar_events.map((e) => [
      formatShortDate(e.startsAt),
      e.title || '',
      e.eventType || '',
      e.location || '',
    ]);
    const routineRows = d.routines.map((r) => [
      r.title || '',
      r.type || '',
      r.targetTime || '',
      r.isActive ? 'Active' : 'Paused',
    ]);
    const txRows = d.transactions.map((t) => [
      formatShortDate(t.occurredAt),
      t.direction || '',
      t.title || '',
      t.amount ?? '',
      t.paymentMode || '',
      t.paymentStatus || '',
    ]);
    const debtRows = d.debts.map((x) => [
      x.contactName || '',
      x.direction || '',
      x.principalAmount ?? '',
      x.paidAmount ?? '',
      x.remainingAmount ?? '',
      x.status || '',
    ]);
    const contactRows = d.contacts.map((c) => [
      c.name || '',
      c.phone || '',
      c.circleGroup || '',
      c.notes || '',
    ]);
    const famProfileRows = d.family_care_profiles.map((f) => [
      f.name || '',
      f.roleType || '',
      f.ageGroup || '',
      f.zeroUiEnabled ? 'Enabled' : 'Off',
    ]);
    const famItemRows = d.family_care_items.map((f) => [
      f.itemType || '',
      f.title || '',
      f.status || '',
      f.visibilityScope || '',
    ]);
    const wellnessRows = d.wellness_daily_logs.map((w) => [
      w.logDate || '',
      w.stepsCount ?? 0,
      w.waterGlasses ?? 0,
      w.workoutMinutes ?? 0,
      w.sleepHours ?? 0,
      w.stressLevel ?? '',
    ]);
    const payRows = d.payments.map((p) => [
      formatShortDate(p.createdAt),
      p.planCode || '',
      p.originalAmount ?? '',
      p.couponCode || '',
      p.discountAmount ?? '',
      p.finalAmount ?? '',
      p.utrReference || '',
      p.invoiceNumber || '',
      p.status || '',
      p.reviewNote || '',
    ]);
    const refRows = d.referrals.map((r) => [
      formatShortDate(r.createdAt),
      r.uplineName || '',
      r.downlineName || '',
      r.planCode || '',
      r.planAmount ?? '',
      `${r.commissionRate ?? 0}%`,
      r.commissionAmount ?? '',
      r.status || '',
      r.payoutStatus || '',
      r.payoutReference || '',
    ]);

    if (format === 'xlsx') {
      exportToExcel(slug, [
        profileSheet,
        { name: 'AI Searches', headers: ['Date', 'Role', 'Channel', 'Conversation', 'Model', 'Message'], rows: aiRows },
        { name: 'Notes', headers: ['Date', 'Title', 'Category', 'For Date', 'Content'], rows: noteRows },
        { name: 'Reminders', headers: ['Scheduled', 'Title', 'Category', 'Priority', 'Status'], rows: remRows },
        { name: 'Tasks', headers: ['Title', 'Priority', 'Status', 'Due At'], rows: taskRows },
        { name: 'Calendar', headers: ['Start', 'Title', 'Type', 'Location'], rows: calRows },
        { name: 'Routines', headers: ['Title', 'Type', 'Time', 'State'], rows: routineRows },
        { name: 'Transactions', headers: ['Date', 'Direction', 'Title', 'Amount (INR)', 'Mode', 'Status'], rows: txRows },
        { name: 'Debts', headers: ['Contact', 'Direction', 'Principal', 'Paid', 'Remaining', 'Status'], rows: debtRows },
        { name: 'Contacts', headers: ['Name', 'Phone', 'Group', 'Notes'], rows: contactRows },
        { name: 'Family Profiles', headers: ['Name', 'Role', 'Age Group', 'Care Link'], rows: famProfileRows },
        { name: 'Family Items', headers: ['Type', 'Title', 'Status', 'Scope'], rows: famItemRows },
        { name: 'Wellness', headers: ['Date', 'Steps', 'Water', 'Workout Min', 'Sleep Hrs', 'Stress'], rows: wellnessRows },
        { name: 'Payments', headers: ['Date', 'Plan', 'Original', 'Coupon', 'Discount', 'Final', 'UTR', 'Invoice', 'Status', 'Note'], rows: payRows },
        { name: 'Referrals', headers: ['Date', 'Upline', 'Downline', 'Plan', 'Sale Amt', 'Rate', 'Commission', 'Status', 'Payout', 'Ref'], rows: refRows },
      ]);
      onNotice?.(`Downloaded full Excel dossier for ${d.user.displayName}`);
      return;
    }

    if (format === 'csv') {
      const combinedRows: Array<Array<unknown>> = [
        ...aiRows.map((r) => ['AI_SEARCH', r[0], `${r[1]} (${r[2]})`, r[3], r[5]]),
        ...noteRows.map((r) => ['NOTE', r[0], r[2], r[1], r[4]]),
        ...remRows.map((r) => ['REMINDER', r[0], r[2], r[1], `${r[3]} / ${r[4]}`]),
        ...taskRows.map((r) => ['TASK', r[3], r[1], r[0], r[2]]),
        ...txRows.map((r) => ['TRANSACTION', r[0], r[1], r[2], `INR ${r[3]} (${r[4]} / ${r[5]})`]),
        ...debtRows.map((r) => ['DEBT', '', r[1], r[0], `Remaining INR ${r[4]} / ${r[5]}`]),
        ...payRows.map((r) => ['PAYMENT', r[0], r[1], r[7] || r[6], `INR ${r[5]} / ${r[8]}`]),
        ...refRows.map((r) => ['REFERRAL', r[0], r[7], `${r[1]} -> ${r[2]}`, `INR ${r[6]} / ${r[8]}`]),
      ];
      exportToCsv(slug, ['Module', 'Date', 'Type / Role', 'Title / Subject', 'Details'], combinedRows);
      onNotice?.(`Downloaded combined CSV dossier for ${d.user.displayName}`);
      return;
    }

    const totalExpense = d.transactions
      .filter((t) => t.direction === 'EXPENSE')
      .reduce((acc, t) => acc + Number(t.amount || 0), 0);
    const totalIncome = d.transactions
      .filter((t) => t.direction === 'INCOME')
      .reduce((acc, t) => acc + Number(t.amount || 0), 0);

    exportToPdfReport({
      filename: slug,
      title: `Customer Dossier — ${d.user.displayName}`,
      subtitle: `Complete personal activity, AI search history, finance, reminders, payments & referral ledger`,
      meta: [
        { label: 'Email', value: d.user.email },
        { label: 'Phone', value: d.user.phone || 'Not provided' },
        { label: 'Plan', value: `${d.user.planCode} (${d.user.planStatus})` },
        { label: 'Account Status', value: d.user.status },
        { label: 'Referral Code', value: d.user.referralCode || '—' },
      ],
      kpis: [
        { label: 'AI Messages', value: String(d.ai_searches.length), sub: `${d.ai_searches.filter((x) => x.role === 'USER').length} user searches` },
        { label: 'Notes & Alarms', value: `${d.notes.length} / ${d.reminders.length}`, sub: `${d.tasks.length} tasks` },
        { label: 'Total Income', value: formatInr(totalIncome), sub: `${d.transactions.length} transactions` },
        { label: 'Total Expense', value: formatInr(totalExpense), sub: `${d.debts.length} debt entries` },
        { label: 'Payments', value: String(d.payments.length), sub: `${d.referrals.length} referral events` },
      ],
      sections: [
        { title: 'AI Searches & Chat History', headers: ['Date', 'Role', 'Channel', 'Conversation', 'Model', 'Message'], rows: aiRows },
        { title: 'Personal Notes', headers: ['Date', 'Title', 'Category', 'For Date', 'Content'], rows: noteRows },
        { title: 'Alarms & Reminders', headers: ['Scheduled', 'Title', 'Category', 'Priority', 'Status'], rows: remRows },
        { title: 'Tasks', headers: ['Title', 'Priority', 'Status', 'Due At'], rows: taskRows },
        { title: 'Finance Transactions', headers: ['Date', 'Direction', 'Title', 'Amount (INR)', 'Mode', 'Status'], rows: txRows },
        { title: 'Debts & Repayments', headers: ['Contact', 'Direction', 'Principal', 'Paid', 'Remaining', 'Status'], rows: debtRows },
        { title: 'Subscription Payments', headers: ['Date', 'Plan', 'Original', 'Coupon', 'Discount', 'Final', 'UTR', 'Invoice', 'Status', 'Note'], rows: payRows },
        { title: 'Referral Commissions', headers: ['Date', 'Upline', 'Downline', 'Plan', 'Sale Amt', 'Rate', 'Commission', 'Status', 'Payout', 'Ref'], rows: refRows },
      ],
    });
    onNotice?.(`Opened printable PDF dossier for ${d.user.displayName}`);
  } catch (err) {
    onNotice?.(extractAdminError(err), true);
  }
}

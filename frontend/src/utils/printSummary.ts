function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDate(val: unknown): string {
  if (!val) return '';
  const d = new Date(String(val));
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtMoney(val: unknown): string {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return '₹0.00';
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface ViewerExportPayload {
  exportedAt?: string;
  profile?: { displayName?: string; phoneNumber?: string | null } | null;
  preferences?: { timezone?: string; currency?: string } | null;
  notes?: Array<{ title?: string; category?: string; content?: string; createdAt?: string }>;
  reminders?: Array<{ title?: string; category?: string; priority?: string; status?: string; scheduledAt?: string }>;
  tasks?: Array<{ title?: string; priority?: string; status?: string; dueAt?: string | null }>;
  routines?: Array<{ title?: string; type?: string; targetTime?: string }>;
  transactions?: Array<{ direction?: string; title?: string; amount?: string | number; paymentMode?: string; occurredAt?: string }>;
  debts?: Array<{ direction?: string; principalAmount?: string | number; paidAmount?: string | number; remainingAmount?: string | number; status?: string }>;
}

function renderTable(title: string, headers: string[], rows: Array<Array<unknown>>): string {
  const th = headers.map((h) => `<th>${esc(h)}</th>`).join('');
  const body =
    rows.length > 0
      ? rows.map((r) => `<tr>${headers.map((_, i) => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${headers.length}" class="empty">No entries recorded yet.</td></tr>`;
  return `<section><h2>${esc(title)} <span>(${rows.length})</span></h2><table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></section>`;
}

export function openPrintableLifeSummary(data: ViewerExportPayload) {
  const name = data.profile?.displayName || 'Digidoost Member';
  const notes = data.notes || [];
  const reminders = data.reminders || [];
  const tasks = data.tasks || [];
  const routines = data.routines || [];
  const txs = data.transactions || [];
  const debts = data.debts || [];

  const totalIncome = txs.filter((t) => t.direction === 'INCOME').reduce((a, t) => a + Number(t.amount || 0), 0);
  const totalExpense = txs.filter((t) => t.direction === 'EXPENSE').reduce((a, t) => a + Number(t.amount || 0), 0);

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Digidoost Personal Summary</title>
<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700&family=Noto+Sans+Devanagari:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet" />
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Plus Jakarta Sans', 'Hind Siliguri', 'Noto Sans Bengali', 'Noto Sans Devanagari', sans-serif; color: #0f172a; background: #f8fafc; font-size: 11px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .bar { position: sticky; top: 0; background: #0f172a; color: #fff; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; }
  .bar button { border: 0; border-radius: 8px; padding: 7px 14px; background: linear-gradient(135deg,#4f46e5,#0d9488); color: #fff; font-weight: 700; cursor: pointer; }
  .wrap { max-width: 900px; margin: 16px auto; background: #fff; border-radius: 14px; padding: 22px; box-shadow: 0 4px 20px rgba(15,23,42,.08); }
  .hero { border-radius: 12px; padding: 18px; background: linear-gradient(135deg,#312e81,#4f46e5,#0d9488); color: #fff; }
  .hero h1 { margin: 0; font-size: 20px; }
  .hero p { margin: 4px 0 0; font-size: 11.5px; opacity: .92; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit,minmax(140px,1fr)); gap: 10px; margin-top: 14px; }
  .kpi { border: 1px solid #e2e8f0; background: #f8fafc; border-radius: 10px; padding: 10px 12px; }
  .kpi b { display: block; font-size: 16px; margin-top: 2px; }
  .kpi small { color: #64748b; text-transform: uppercase; font-size: 9.5px; font-weight: 700; }
  section { margin-top: 18px; }
  h2 { font-size: 13px; margin: 0 0 6px; padding-bottom: 4px; border-bottom: 2px solid #e2e8f0; }
  h2 span { color: #4f46e5; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #1e293b; color: #fff; text-align: left; padding: 6px 7px; font-size: 9.5px; text-transform: uppercase; border: 1px solid #334155; }
  td { padding: 6px 7px; border: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; white-space: pre-wrap; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  .empty { text-align: center; color: #94a3b8; font-style: italic; padding: 12px; }
  @media print { .bar { display: none !important; } body { background: #fff; } .wrap { margin: 0; padding: 0; box-shadow: none; } }
</style>
</head>
<body>
  <div class="bar">
    <strong>Digidoost Personal Life Summary — Save as PDF</strong>
    <button type="button" onclick="window.print()">Print / Save PDF</button>
  </div>
  <div class="wrap">
    <div class="hero" style="display:flex;align-items:center;justify-content:space-between;gap:14px;">
      <div>
        <h1>${esc(name)} — Personal Summary</h1>
        <p>Generated ${esc(fmtDate(data.exportedAt || new Date().toISOString()))} • Timezone: ${esc(data.preferences?.timezone || 'Asia/Kolkata')}</p>
      </div>
      <div style="background:#ffffff;border-radius:12px;padding:6px 8px;flex-shrink:0;">
        <img src="${typeof window !== 'undefined' ? window.location.origin : ''}/icons/logo-light.png" alt="Digidoost" style="height:56px;width:auto;display:block;" />
      </div>
    </div>
    <div class="kpis">
      <div class="kpi"><small>Income</small><b>${esc(fmtMoney(totalIncome))}</b></div>
      <div class="kpi"><small>Expenses</small><b>${esc(fmtMoney(totalExpense))}</b></div>
      <div class="kpi"><small>Notes</small><b>${notes.length}</b></div>
      <div class="kpi"><small>Alarms &amp; Tasks</small><b>${reminders.length} / ${tasks.length}</b></div>
    </div>
    ${renderTable('Finance Transactions', ['Date', 'Type', 'Title', 'Amount', 'Mode'], txs.slice(0, 150).map((t) => [fmtDate(t.occurredAt), t.direction, t.title, fmtMoney(t.amount), t.paymentMode]))}
    ${renderTable('Debts & Repayments', ['Direction', 'Principal', 'Paid', 'Remaining', 'Status'], debts.map((d) => [d.direction, fmtMoney(d.principalAmount), fmtMoney(d.paidAmount), fmtMoney(d.remainingAmount), d.status]))}
    ${renderTable('Alarms & Reminders', ['Scheduled', 'Title', 'Category', 'Priority', 'Status'], reminders.slice(0, 100).map((r) => [fmtDate(r.scheduledAt), r.title, r.category, r.priority, r.status]))}
    ${renderTable('Medicines & Routines', ['Title', 'Type', 'Time'], routines.map((r) => [r.title, r.type, r.targetTime]))}
    ${renderTable('Tasks', ['Title', 'Priority', 'Status', 'Due'], tasks.slice(0, 100).map((t) => [t.title, t.priority, t.status, t.dueAt ? fmtDate(t.dueAt) : '']))}
    ${renderTable('Personal Notes', ['Date', 'Title', 'Category', 'Content'], notes.slice(0, 100).map((n) => [fmtDate(n.createdAt), n.title, n.category, n.content]))}
  </div>
  <script>
    setTimeout(function () { try { window.focus(); window.print(); } catch (e) {} }, 600);
  </script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=960,height=800');
  if (win && !win.closed) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    return;
  }
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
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
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => iframe.remove(), 60_000);
      }
    }, 800);
  }
}

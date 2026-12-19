(function (root) {
  'use strict';
  const ledger = root.Ledger || require('./ledger.js');
  const isRecovery = row => ['refund', 'reimbursement'].includes(row.kind);

  // A refund is a negative expense in the arrival month, even on a filtered screen.
  function flow(row) {
    if (row.kind === 'transfer') return 'transfer';
    return isRecovery(row) ? 'recovery' : row.type;
  }
  function selectRows(book, {month, filter = 'all', category = 'all', source = 'all', search = '', date = '', through = ''}) {
    const query = search.trim().toLowerCase();
    return ledger.forMonth(book, month).filter(row => {
      if ((date && row.date !== date) || (through && row.date > through)) return false;
      const kind = flow(row);
      if (filter === 'net' ? !['expense', 'recovery'].includes(kind) : filter !== 'all' && filter !== kind) return false;
      if (source !== 'all' && source !== originOf(row)) return false;
      if (category !== 'all' && category !== row.category) return false;
      return !query || [row.note, row.category, row.date, row.sourceId, row.legacySourceId].some(value => value?.toLowerCase().includes(query));
    }).reverse().sort((a,b) => b.date.localeCompare(a.date));
  }
  function originOf(row) {
    return row.source || (row.templateId ? 'recurring' : 'manual');
  }
  const bucket = () => ({income: 0, gross: 0, recovery: 0, expense: 0, balance: 0, count: 0});
  function add(total, row) {
    const kind = flow(row);
    if (kind === 'transfer') return;
    if (kind === 'expense') total.gross += row.amount;
    else total[kind] += row.amount;
    total.expense = total.gross - total.recovery;
    total.balance = total.income - total.expense;
    total.count++;
  }
  function totals(rows) {
    const sum = bucket();
    for (const row of rows) add(sum, row);
    return sum;
  }

  // Build all chart series in one pass. Keep the original integer cents until display.
  function report(book, month, today = ledger.localDate()) {
    const [year, number] = month.split('-').map(Number);
    const days = new Date(year, number, 0).getDate();
    const months = Array.from({length: 12}, (_, i) => ({key: ledger.shiftMonth(month, i-11), ...bucket()}))
      .filter(item => ledger.validMonth(item.key));
    const byMonth = new Map(months.map(item => [item.key, item]));
    const daily = Array.from({length: days}, (_, i) => ({key: month+'-'+String(i+1).padStart(2,'0'), ...bucket()}));
    const categories = new Map(ledger.categories.expense.map((name, index) => [name, {name, color: ledger.colors[index], ...bucket()}]));
    let transfers = 0, futureCount = 0;
    for (const row of book.entries) {
      const key = row.date.slice(0,7);
      if (byMonth.has(key)) add(byMonth.get(key), row);
      if (key !== month) continue;
      if (row.kind === 'transfer') { transfers++; continue; }
      if (row.date > today) futureCount++;
      add(daily[Number(row.date.slice(-2)) - 1], row);
      if (flow(row) !== 'income') add(categories.get(row.category), row);
    }
    const current = byMonth.get(month);
    const items = [...categories.values()].filter(c => c.count).sort((a,b) => b.expense - a.expense);
    const positive = items.reduce((sum, c) => sum + Math.max(0, c.expense), 0);
    let elapsed = days;
    if (month > today.slice(0,7)) elapsed = 0;
    if (month === today.slice(0,7)) elapsed = Number(today.slice(-2));
    const throughToday = daily.slice(0, elapsed).reduce((sum, day) => sum + day.expense, 0);
    // Match the local statistics query's rounding, including negative half cents.
    const average = elapsed ? (Math.round(throughToday / elapsed) || 0) : null;
    return {months, daily, current, previous: months.at(-2), items, positive, elapsed, transfers, futureCount, average};
  }
  const api = {selectRows, flow, originOf, totals, report};
  if (typeof module !== 'undefined') module.exports = api;
  else root.MoonInsights = api;
})(globalThis);

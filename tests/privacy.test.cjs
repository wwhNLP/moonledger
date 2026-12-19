const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../dist/ledger.js');
const P = require('../dist/privacy.js');

test('review packets contain no transaction identifiers, exact dates, notes or names', () => {
  const book = { entries: [{ id: 'private-id-ABCDE', date: '2026-09-12', type: 'expense', category: '餐饮美食', amount: 3800, note: '张三 13812345678 jane@example.com 星巴克' }], budgets: { '2026-09': 200000 } };
  const result = P.packet(book, '2026-09'), text = JSON.stringify(result.payload);
  for (const privateText of ['private-id', '2026-09', '09-12', '张三', '13812345678', 'jane@example.com', '星巴克', 'note']) assert.ok(!text.includes(privateText), privateText);
  assert.equal(result.payload.data.periods[0].expense, 3800);
  assert.equal(result.sourceRows[0].note, book.entries[0].note);
});
test('natural-language questions become bounded queries without forwarding the original text', () => {
  const query = P.parseQuestion('最近三个月餐饮平均花多少？', '2026-09');
  assert.deepEqual(query.months, ['2026-09', '2026-08', '2026-07']);
  assert.equal(query.category, '餐饮美食'); assert.equal(query.focus, 'average'); assert.equal(query.measure, 'expense');
  assert.equal(P.parseQuestion('去掉房租，这个月花了多少？', '2026-09').excludeRent, true);
  assert.equal(P.parseQuestion('这个月为什么比上个月花得多？', '2026-09').months.length, 2);
  assert.equal(P.parseQuestion('本月哪些分类花得最多？', '2026-09').focus, 'ranking');
});
test('daily food questions accept ordinary phrasing and use calendar days including zero-spend days', () => {
  const entries = [
    { id: 'a', date: '2026-09-01', type: 'expense', category: '餐饮美食', amount: 13000, note: '合成午餐' },
    { id: 'future', date: '2026-09-20', type: 'expense', category: '餐饮美食', amount: 90000, note: '未来计划' },
    { id: 'income', date: '2026-09-01', type: 'income', category: '工资薪酬', amount: 800000, note: '' }
  ];
  for (const text of ['平均每天的伙食支出', '我想询问平均每天的伙食支出', '帮我算一下每日伙食费平均多少钱？', '每天吃饭的开销大概多少']) {
    const q = P.parseQuestion(text, '2026-09');
    assert.equal(q.noteKeyword, '', text);
    assert.equal(q.category, '餐饮美食'); assert.equal(q.averageUnit, 'day'); assert.equal(q.measure, 'expense');
    const result = P.packet({ entries, budgets: {} }, '2026-09', q, '2026-09-13');
    assert.equal(result.payload.data.facts.find(f => f.metric === 'average').value, 1000);
    assert.equal(result.payload.data.facts.find(f => f.metric === 'days').value, 13);
    assert.deepEqual(result.sourceRows.map(r => r.id), ['a']);
    assert.ok(!JSON.stringify(result.payload).includes(text));
  }
});
test('daily averages cover leap years and combine complete and partial months', () => {
  const book = { entries: [{ id: 'a', date: '2024-02-01', type: 'expense', category: '餐饮美食', amount: 4200, note: '' }], budgets: {} };
  const q = P.parseQuestion('最近两个月日均伙食支出', '2024-03');
  const data = P.packet(book, '2024-03', q, '2024-03-13').payload.data;
  assert.equal(data.facts.find(f => f.metric === 'days').value, 42);
  assert.equal(data.facts.find(f => f.metric === 'average').value, 100);
  assert.equal(P.packet(book, '2024-02', P.parseQuestion('每天伙食支出', '2024-02'), '2026-09-13').payload.data.periods[0].days, 29);
});
test('monthly and per-entry averages keep distinct denominators and balance works', () => {
  const book = { entries: [{ id: 'a', date: '2026-08-01', type: 'expense', category: '餐饮美食', amount: 900, note: '' }, { id: 'b', date: '2026-08-02', type: 'expense', category: '餐饮美食', amount: 300, note: '' }], budgets: {} };
  const value = text => P.packet(book, '2026-09', P.parseQuestion(text, '2026-09'), '2026-09-13').payload.data.facts.find(f => f.metric === 'average').value;
  assert.equal(value('最近三个月伙食月均支出'), 400);
  assert.equal(value('最近三个月伙食每笔平均支出'), 600);
  assert.equal(value('最近三个月月均结余'), -400);
  assert.equal(value('本月笔均支出'), 0);
});
test('merchant and amount conditions filter locally without sending names, notes or identifiers', () => {
  const privateNote = '合成商户张三 13812345678 example@example.com';
  const book = { entries: [10000, 10001, 20000].map((amount, i) => ({ id: 'secret-' + i, date: '2026-09-01', type: 'expense', category: '餐饮美食', amount, note: i === 2 ? '另一家' : privateNote })), budgets: { '2026-09': 90000 } };
  const q = P.parseQuestion('本月“合成商户张三”超过100元的支出有多少', '2026-09');
  const result = P.packet(book, '2026-09', q), encoded = JSON.stringify(result.payload);
  assert.equal(result.payload.data.periods[0].expense, 10001);
  assert.equal(result.payload.data.periods[0].budget, null);
  assert.equal(result.payload.data.filtered, true);
  for (const secret of ['合成商户张三', '13812345678', 'example@example.com', 'secret-', 'noteKeyword', '2026-09']) assert.ok(!encoded.includes(secret), secret);
  const coffee = P.parseQuestion('本月咖啡花多少', '2026-09');
  assert.equal(coffee.noteKeyword, '咖啡');
  assert.equal(P.parseQuestion('本月星巴克花了多少钱', '2026-09').noteKeyword, '星巴克');
  const inclusive = P.packet(book, '2026-09', P.parseQuestion('本月100元以上的支出', '2026-09')).payload.data;
  assert.equal(inclusive.periods[0].expense, 40001);
});
test('explicit month comparisons and multiple categories retain their complete scope', () => {
  assert.deepEqual(P.parseQuestion('2026年7月和2026年9月支出比较', '2026-09').months, ['2026-09', '2026-07']);
  assert.deepEqual(P.parseQuestion('2026年7月到2026年9月餐饮平均支出', '2026-09').months, ['2026-09', '2026-08', '2026-07']);
  assert.deepEqual(P.parseQuestion('本月餐饮和交通支出', '2026-09').categories, ['餐饮美食', '交通出行']);
  assert.deepEqual(P.parseQuestion('2026年8月和上月伙食支出对比', '2026-09').months, ['2026-08', '2026-07']);
  assert.throws(() => P.parseQuestion('最近99个月支出多少', '2026-09'));
  assert.throws(() => P.parseQuestion('2026年13月支出多少', '2026-09'));
});
test('expense-only questions do not send income values', () => {
  const entries = [
    { id: 'meal', date: '2026-09-01', type: 'expense', category: '餐饮美食', amount: 3800, note: '午餐' },
    { id: 'salary', date: '2026-09-02', type: 'income', category: '工资薪酬', amount: 9876543, note: '工资' }
  ];
  const packet = P.packet({ entries, budgets: {} }, '2026-09', P.parseQuestion('这个月花了多少？', '2026-09')).payload;
  assert.equal(packet.data.measure, 'expense'); assert.equal(packet.data.periods[0].income, 0);
  assert.ok(packet.data.periods.every(p => p.categories.every(c => L.categories.expense.includes(c.category))));
  assert.deepEqual(packet.data.facts.map(f => [f.metric, f.value]), [['expense', 3800], ['category', 3800], ['count', 1]]);
  assert.doesNotMatch(JSON.stringify(packet), /9876543|98,?765\.43|工资薪酬/);
});
test('smart entry keeps amounts, exact dates and original labels out of AI classification requests', () => {
  const rows = P.parseEntries('昨天和张三午饭38元，打车26元，今天收到工资18000元', '2026-09-12');
  assert.equal(rows.length, 3); assert.equal(rows[0].date, '2026-09-11'); assert.equal(rows[2].date, '2026-09-12');
  assert.deepEqual(rows.map(e => e.amount), [3800, 2600, 1800000]);
  const packet = P.categoryPacket(rows);
  assert.deepEqual(packet, { task: 'categorize', data: { candidates: [
    { id: 'T0', hints: ['餐饮'], typeHint: 'expense' },
    { id: 'T1', hints: ['交通'], typeHint: 'expense' },
    { id: 'T2', hints: ['工资'], typeHint: 'income' }
  ] } });
  const text = JSON.stringify(packet);
  for (const privateText of ['张三', '38', '26', '18000', '2026', '昨天', '"note"', '"amount"', '"date"']) assert.ok(!text.includes(privateText), privateText);
});
test('quantities, phone numbers and order identifiers are not extra expenses', () => {
  assert.deepEqual(P.parseEntries('午饭2份共38元', '2026-09-12').map(e => e.amount), [3800]);
  assert.deepEqual(P.parseEntries('买书3本60元', '2026-09-12').map(e => e.amount), [6000]);
  assert.deepEqual(P.parseEntries('咖啡38元，订单号12345678，电话13812345678', '2026-09-12').map(e => e.amount), [3800]);
  assert.throws(() => P.parseEntries('午饭38.001元', '2026-09-12'));
  assert.throws(() => P.parseEntries('午饭-38元', '2026-09-12'));
});
test('drafts keep grouped amounts intact and reject ambiguous or partially parsed amounts', () => {
  const parse = text => P.parseEntries(text, '2026-09-01');
  assert.deepEqual(parse('工资1,234元，午饭25.50元').map(e => [e.type, e.amount]), [['income', 123400], ['expense', 2550]]);
  assert.equal(parse('3月12日 工资1,234,567.89元')[0].amount, 123456789);
  for (const text of ['工资1,23元', '工资3月1234元', '工资3月12元', '午饭38元打车26.555元']) {
    assert.throws(() => parse(text), /金额/, text);
  }
});
test('a date applies to its own clause and following entries, never earlier ones', () => {
  const dates = text => P.parseEntries(text, '2026-09-01').map(e => e.date);
  assert.deepEqual(dates('午饭38元，昨天打车26元'), ['2026-09-01', '2026-08-31']);
  assert.deepEqual(dates('昨天午饭38元，今天打车26元，晚餐50元'), ['2026-08-31', '2026-09-01', '2026-09-01']);
  assert.deepEqual(dates('2024-02-29午饭38元，晚餐50元'), ['2024-02-29', '2024-02-29']);
});
test('explicit phone prices survive identifier redaction and scaled units cannot shrink silently', () => {
  const rows = P.parseEntries('午饭38元，手机3000元，电话13812345678', '2026-03-20');
  assert.deepEqual(rows.map(e=>[e.amount,e.category]), [[3800,'餐饮美食'],[300000,'购物消费']]);
  assert.equal(P.parseEntries('手机2,999.99元')[0].amount,299999);
  assert.ok(!P.redactIdentifiers('手机13812345678').includes('13812345678'));
  for(const text of ['工资1.5万元','薪水8千','午饭38元，房租3k']) {
    assert.throws(()=>P.parseEntries(text),/换算为元/);
  }
  assert.throws(()=>P.parseQuestion('本月支出超过1.5万元','2026-03'),/换算为元/);
});
test('a day-only clause inherits the prior month and validates its calendar date', () => {
  const dates = text => P.parseEntries(text,'2026-03-20').map(e=>e.date);
  assert.deepEqual(dates('3月12日午饭38元，13日打车26元'),['2026-03-12','2026-03-13']);
  assert.deepEqual(dates('2024年2月28日午饭38元，29号打车26元'),['2024-02-28','2024-02-29']);
  assert.throws(()=>dates('2月28日午饭38元，29日打车26元'),/无效日期/);
});
test('negated bounds include equality, mixed categories retain both flows and comparisons require two months', () => {
  const meal = {date:'2026-12-01',type:'expense',category:'餐饮美食',note:''};
  const entries = [9999,10000,10001].map(amount=>({...meal,id:String(amount),amount}));
  entries.push({...meal,id:'salary',amount:500000,type:'income',category:'工资薪酬'});
  const query = text => P.parseQuestion(text,'2026-12');
  const data = text => P.packet({entries,budgets:{}},'2026-12',query(text)).payload.data;
  for(const op of ['不超过','不大于','不小于']){
    const text = '本月支出'+op+'100元';
    assert.equal(query(text).noteKeyword,'');
    assert.equal(data(text).periods[0].expense,op==='不小于'?20001:19999);
  }
  const both=data('本月工资和餐饮');
  assert.equal(both.measure,'all');
  assert.deepEqual([both.periods[0].income,both.periods[0].expense],[500000,30000]);
  assert.deepEqual(query('最近三个月支出变化').months,['2026-12','2026-11','2026-10']);
  assert.throws(()=>data('最近三个月支出变化'),/两个月/);
});
test('only month separators expand a range, and a named year applies to its endpoints', () => {
  const months = text => P.parseQuestion(text, '2026-12').months;
  assert.deepEqual(months('1月和3月支出至少100元'), ['2026-03', '2026-01']);
  assert.deepEqual(months('1月和3月支出100元以上'), ['2026-03', '2026-01']);
  assert.deepEqual(months('去年3月支出'), ['2025-03']);
  assert.deepEqual(months('2025年1月至3月支出'), ['2025-03', '2025-02', '2025-01']);
  assert.deepEqual(months('去年12月到今年2月支出'), ['2026-02', '2026-01', '2025-12']);
});
test('bounds retain the strictest limits, and quoted note text cannot select a category', () => {
  const query = text => P.parseQuestion(text, '2026-09');
  const q = query('本月支出大于100元且至少200元且大于200元且至多500元且小于500元');
  assert.deepEqual(q.bounds, [{op:'gt', amount:20000}, {op:'lt', amount:50000}]);
  assert.equal(q.noteKeyword, '');
  assert.throws(() => query('支出超过12.345元'), /两位小数/);
  assert.throws(() => query('支出12.345元以上'), /两位小数/);
  assert.throws(() => query('早餐和午餐花了多少'), /分开查询/);
  const entry = { id:'phone', date:'2026-09-02', type:'expense', category:'居家生活', note:'手机话费', amount:5900 };
  const packet = P.packet({entries:[entry], budgets:{}}, '2026-09', query('备注包含“手机”支出'));
  assert.equal(packet.payload.data.periods[0].expense, 5900);
  assert.ok(!JSON.stringify(packet.payload).includes('手机'));
});
test('income ranking and comparisons use income facts without treating a budget as unspent', () => {
  const entries = [
    {id:'jan',date:'2026-01-01',type:'income',category:'工资薪酬',amount:10000,note:''},
    {id:'feb',date:'2026-02-01',type:'income',category:'工资薪酬',amount:12000,note:''},
    {id:'extra',date:'2026-02-01',type:'income',category:'兼职收入',amount:3000,note:''},
    {id:'meal',date:'2026-02-01',type:'expense',category:'餐饮美食',amount:6000,note:''}
  ];
  const book = {entries, budgets:{'2026-02':6000}};
  const data = text => P.packet(book, '2026-02', P.parseQuestion(text, '2026-02')).payload.data;
  const review = data('本月收入分析');
  assert.equal(review.periods[0].budget, null);
  assert.ok(!review.facts.some(f => ['remaining','budget','expense'].includes(f.metric)));
  const ranked = data('本月收入排行').facts.filter(f => f.metric==='category');
  assert.deepEqual(ranked.map(f => [f.category,f.value]), [['工资薪酬',12000],['兼职收入',3000]]);
  const compared = data('本月和上月收支对比').facts.slice(0,6);
  assert.deepEqual(compared.map(f => [f.metric,f.value]), [
    ['income',15000],['income',10000],['difference',5000],
    ['expense',6000],['expense',0],['difference',6000]
  ]);
});
test('two tabs adding different records merge without overwriting, while conflicting edits reject', () => {
  const base = { entries: [], budgets: {} };
  const a = { id: 'a', date: '2026-09-12', type: 'expense', category: '餐饮美食', amount: 100, note: 'A' };
  const b = { ...a, id: 'b', note: 'B' };
  const first = L.mergeChanges(base, { entries: [a], budgets: {} }, base);
  const second = L.mergeChanges(base, { entries: [b], budgets: {} }, first);
  assert.deepEqual(second.entries.map(e => e.id).sort(), ['a', 'b']);
  const edit1 = { entries: [{ ...a, amount: 200 }], budgets: {} };
  const edit2 = { entries: [{ ...a, amount: 300 }], budgets: {} };
  assert.throws(() => L.mergeChanges(first, edit2, edit1), /另一个页面修改/);
});
test('income-only filters cannot produce a misleading expense budget', () => {
  const b = L.demoBook('2026-09');
  const q = P.parseQuestion('本月预算', '2026-09');
  assert.throws(() => P.packet(b, '2026-09', {...q, measure:'income'}), /仅适用于支出/);
  assert.throws(() => P.packet(b, '2026-09', {...q, categories:['工资薪酬']}), /仅适用于支出/);
  assert.throws(() => P.packet(b, '2026-09', {...q, category:'工资薪酬', categories:[]}), /仅适用于支出/);
  assert.throws(() => P.packet(b, '2026-09', {...q, categories:['餐饮美食','工资薪酬']}), /仅适用于支出/);
  assert.equal(P.packet(b, '2026-09', q).payload.data.periods[0].expense, L.summarize(b, '2026-09').expense);
});
test('an uncertain draft requires a decision and recovered money cannot inflate income', () => {
  const [draft] = P.parseEntries('收到退款30元', '2026-09-05');
  assert.throws(() => P.draftEntry(draft), /确认/);
  const entries = ['refund','reimbursement','transfer'].map(choice =>
    P.draftEntry({...draft,choice,category:'购物消费'}));
  assert.deepEqual(entries.map(e => [e.kind,e.type,L.summarize({entries:[e]},'2026-09').expense]), [
    ['refund','income',-3000], ['reimbursement','income',-3000], ['transfer','expense',0]
  ]);
  const s = L.summarize({entries},'2026-09');
  assert.equal(s.income,0);
  assert.equal(s.expense,-6000);
});

// Exercise the real draft event handlers with in-memory form controls and a local API stub.
async function draftDialog(status = {configured:true, csrfToken:'test-token'}, ok = true, entries = []) {
  const controls = new Map(), calls = [], nav = {hidden:true};
  const element = () => ({
    listeners:{}, value:'', innerHTML:'', dataset:{},
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    emit(type, target) { return Promise.all(this.listeners[type].map(fn => fn({target, preventDefault(){}}))); },
    setAttribute(){}, focus(){}, showModal(){this.open=true;}, close(){this.open=false;}
  });
  function $(key) {
    if (!controls.has(key)) controls.set(key, element());
    return controls.get(key);
  }
  let rows = [], saved;
  const document = Object.assign(element(), {
    createElement: element,
    querySelectorAll: selector => selector === '.smart-draft' ? rows : [nav],
    body: { appendChild(node){controls.set('#'+node.id,node);}, classList:{toggle(){}} }
  });
  const fetch = async (path, options) => {
    if (path === '/api/status') return {ok, json:async()=>status};
    calls.push(JSON.parse(options.body));
    return {ok:true, json:async()=>({result:{items:[{id:'T0', type:'expense', category:'交通出行'}]}})};
  };
  const settle = () => new Promise(done => setImmediate(done));
  const click = async dataset => {
    await document.emit('click',{closest:()=>({dataset})});
    await settle();
  };
  require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../dist/ai.js'),'utf8'), {
    document, window:{MoonPrivacy:P,MoonChat:{stop(){}}}, state:{mode:'own',month:'2026-12'}, L, $, fetch, location:{hostname:'localhost', protocol:'http:'},
    AbortController, setTimeout, clearTimeout, icon:()=>'', esc:String, toast(){}, book:()=>({entries,budgets:{}}),fmt:n=>(n/100).toFixed(2),
    commit:async next=>{saved=next;return true;},setMonth(){}
  });
  await click({aiAction:'smart'});
  return {
    $, nav, calls, click, saved:()=>saved,
    async parse(text) {
      $('#smart-raw').value=text;
      await click({aiAction:'parse'});
      const articles=$('#smart-preview').innerHTML.split('<article class="smart-draft"').slice(1);
      rows=articles.map((html,i)=>{
        const inputs={};
        for (const [,key,value] of html.matchAll(/<input data-draft-field="(\w+)"[^>]*value="([^"]*)"/g)) {
          inputs[key]={dataset:{draftField:key},value};
        }
        inputs.choice={dataset:{draftField:'choice'},value:html.match(/<option value="([^"]*)" selected>/)[1]};
        inputs.category={dataset:{draftField:'category'},value:html.match(/<option selected>([^<]+)/)[1]};
        return {dataset:{draftIndex:String(i)},inputs,querySelector:()=>inputs.category,querySelectorAll:()=>Object.values(inputs)};
      });
      return rows.map(row=>row.inputs);
    },
    choice(i,value) {
      rows[i].inputs.choice.value=value;
      return document.emit('change',{value, matches:()=>true, closest:()=>rows[i]});
    },
    save:()=>document.emit('submit',{id:'smart-save-form'})
  };
}
test('unavailable JSON endpoints stay hidden but a local settings error allows configuration', async () => {
  assert.equal((await draftDialog({error:'Not found'}, false)).nav.hidden,true);
  assert.equal((await draftDialog({configured:true, csrfToken:' '})).nav.hidden,true);
  assert.equal((await draftDialog({error:'配置错误', csrfToken:'test-token'}, false)).nav.hidden,false);
});
test('local evidence names the effective category and distinguishes recoveries from ordinary income', async () => {
  const meal={id:'meal',date:'2026-12-01',amount:10000,type:'expense',category:'餐饮美食',note:'午饭'};
  const recovery={...meal,relatedId:'meal',amount:1000,type:'income',category:'其他支出',note:'回款'};
  const entries=[meal,{...recovery,id:'a',kind:'refund'},{...recovery,id:'b',kind:'reimbursement'}];
  const d=await draftDialog(undefined,true,entries);
  await d.click({aiAction:'tab-question'});
  d.$('#ai-question').value='本月餐饮支出';
  await d.click({aiAction:'prepare'});
  const html=d.$('#ai-body').innerHTML;
  assert.match(html,/餐饮美食 · 退款冲减/);
  assert.match(html,/餐饮美食 · 报销冲减/);
  assert.match(html,/¥80\.00/);
  assert.equal((html.match(/\+10\.00/g)||[]).length,2);
  assert.equal(d.calls.length,0);
});
test('refund drafts require a manual choice and survive source edits without stale saves', async () => {
  const d=await draftDialog(), text='收到退款30元';
  const [row]=await d.parse(text);
  const preview=d.$('#smart-preview');
  assert.match(preview.innerHTML, /<option value="" selected>请选择性质/);
  assert.match(preview.innerHTML, /<option selected>其他支出/);
  await d.save();
  assert.equal(d.saved(),undefined);
  assert.match(d.$('#smart-error').textContent,/确认/);
  await d.choice(0,'refund');
  row.category.value='购物消费';
  row.amount.value='18.50';
  await d.click({aiAction:'classify'});
  assert.equal(d.calls.length,0);
  const input=d.$('#smart-raw');
  input.value='收到退款50元';
  await input.emit('input');
  assert.equal(d.$('#smart-fields').disabled,true);
  await d.save();
  assert.equal(d.saved(),undefined);
  input.value=text+' ';
  await input.emit('input');
  assert.equal(d.$('#smart-fields').disabled,false);
  await d.save();
  const [entry]=d.saved().entries;
  assert.deepEqual([entry.kind,entry.category,entry.amount],['refund','购物消费',1850]);
});
test('only confirmed ordinary drafts participate in classification, preserving original positions', async () => {
  const d=await draftDialog();
  await d.parse('收到退款30元，转给朋友打车26元');
  await d.choice(1,'expense');
  await d.click({aiAction:'classify'});
  assert.equal(d.calls.length,1);
  assert.deepEqual(d.calls[0].data.candidates.map(c=>[c.id,c.typeHint]),[['T0','expense']]);
  const [,first,second]=d.$('#smart-preview').innerHTML.split('<article class="smart-draft"');
  assert.match(first,/<option selected>其他支出/);
  assert.match(second,/<option selected>交通出行/);
});
test('removing an incomplete row preserves an empty amount on another row', async () => {
  const d=await draftDialog(),rows=await d.parse('午饭38元，打车26元');
  for(const row of rows)row.amount.value='';
  await d.click({aiRemove:'0'});
  const html=d.$('#smart-preview').innerHTML;
  assert.match(html,/待确认 · 1 笔/);
  assert.match(html,/data-draft-field="amount"[^>]*value=""/);
  assert.match(html,/<option selected>交通出行/);
});

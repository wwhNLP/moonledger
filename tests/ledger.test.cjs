const test=require('node:test');
const assert=require('node:assert/strict');
const L=require('../dist/ledger.js');
const entry=(overrides={})=>({id:'test-1',date:'2026-09-12',type:'expense',category:'餐饮美食',amount:100,note:'测试',...overrides});
test('money is calculated as integer cents and rejects invalid amounts',()=>{
  assert.equal(L.cents('0.10')+L.cents('0.20'),30);
  for(const value of ['',0,-1,'1.001','NaN','Infinity','1e3','01','1000000000'])assert.throws(()=>L.cents(value));
  assert.equal(L.cents('999999999.99'),99999999999);
});
test('calendar dates, leap years and year boundaries are exact',()=>{
  assert.equal(L.validDate('2024-02-29'),true);
  for(const date of ['2026-02-29','2026-04-31','2026-00-01','2026-01-00','2026-1-1','1899-01-01'])assert.equal(L.validDate(date),false);
  assert.equal(L.shiftMonth('2026-01',-1),'2025-12');
  assert.deepEqual(Array.from({length:6},(_,i)=>L.shiftMonth('2026-02',i-5)),['2025-09','2025-10','2025-11','2025-12','2026-01','2026-02']);
});
test('monthly totals, zero income, negative balance and category amounts',()=>{
  const book={entries:[entry(),entry({id:'2',amount:10}),entry({id:'3',date:'2026-08-31',amount:999}),entry({id:'4',type:'income',category:'工资薪酬',amount:50})],budgets:{}};
  assert.deepEqual(L.summarize(book,'2026-09'),{income:50,expense:110,balance:-60,rate:-120,count:3});
  assert.equal(L.breakdown(book,'2026-09').reduce((sum,c)=>sum+c.amount,0),110);
  assert.equal(L.summarize(book,'2026-08').rate,null);
  assert.equal(L.summarize(book,'2025-01').count,0);
});
test('CSV round trip preserves commas, quotes, line breaks and spreadsheet-safe notes',()=>{
  const notes=['一份午餐','两人,晚餐','一个"小"愿望','第一行\n第二行','=1+1',"'=1+1",'+123','@SUM(A1:A2)','  保留空格  ','\t开头'];
  const entries=notes.map((note,i)=>entry({id:String(i),note,amount:10+i}));
  const csv=L.exportCSV(entries),parsed=L.importCSV(csv);
  assert.deepEqual(parsed.map(({id,...e})=>e),entries.map(({id,...e})=>e));
  const [header,...rows]=L.parseCSV(csv),column=header.indexOf('备注');
  assert.equal(rows[notes.indexOf('=1+1')][column],"'=1+1");
  assert.equal(rows[notes.indexOf("'=1+1")][column],"''=1+1");
});
test('CSV errors reject complete batch and identify the invalid row',()=>{
  assert.throws(()=>L.importCSV('日期,类型,分类,金额,备注\n2026-09-01,支出,餐饮美食,10,午餐\n2026-02-30,支出,餐饮美食,1,晚餐'),/第 3 行/);
  assert.throws(()=>L.importCSV('日期,类型,金额\n2026-09-01,支出,1'),/表头/);
  assert.throws(()=>L.parseCSV('a,"unclosed'),/引号/);
  assert.throws(()=>L.importCSV('日期,类型,分类,金额,备注\n2026-09-01,未知,餐饮美食,10,午餐'),/第 2 行/);
});
test('backup validation rejects duplicate identifiers and invalid budgets',()=>{
  assert.throws(()=>L.validateBook({entries:[entry(),entry()]}),/重复/);
  assert.throws(()=>L.validateBook({entries:[],budgets:{'2026-13':1}}),/预算/);
  assert.throws(()=>L.validateBook({entries:[],budgets:{'2026-09':-1}}),/预算/);
  assert.deepEqual(L.validateBook({entries:[entry()],budgets:{'2026-09':100000}}).entries,[entry()]);
});
test('six-month demo is valid and all categories reconcile with expense',()=>{
  const demo=L.validateBook(L.demoBook('2026-09'));
  for(let offset=-5;offset<=0;offset++){
    const month=L.shiftMonth('2026-09',offset),summary=L.summarize(demo,month);
    assert.ok(summary.count>0,month);
    assert.equal(L.breakdown(demo,month).reduce((a,c)=>a+c.amount,0),summary.expense);
  }
  assert.equal(L.summarize({entries:[],budgets:{}},'2026-09').count,0);
});
test('reject ambiguous backup types and normalize payment IDs before deduplication',()=>{
  assert.throws(()=>L.validateEntry(entry({type:['expense']})),/类型/);
  const imported = entry({source:'wechat',sourceId:' 001123 '});
  assert.equal(L.validateEntry(imported).sourceId,'001123');
  assert.throws(()=>L.validateBook({entries:[imported,{...imported,id:'2',sourceId:'001123'}]}),/重复/);
});
test('ambiguous CSV columns never silently change amounts or lose transfers',()=>{
  assert.throws(()=>L.importCSV('日期,类型,分类,金额, 金额 ,备注\n2026-01-02,支出,居家生活,1,100,茶'),/重复列/);
  assert.throws(()=>L.importCSV('日期,类型,分类,金额,备注,性质\n2026-01-02,支出,居家生活,1,转出,内部转账'),/缺少账单编号/);
});
test('ordinary monthly export keeps the ID for next month’s linked refund',()=>{
  const original=entry(), refund=entry({id:'back',date:'2026-10-01',kind:'refund',type:'income',relatedId:original.id});
  const entries=[...L.importCSV(L.exportCSV([original])),...L.importCSV(L.exportCSV([refund]))];
  assert.deepEqual(L.validateBook({entries}).entries,[original,refund]);
  assert.equal(L.parseCSV(L.exportCSV([{...original,id:undefined}]))[0].length,5);
});
test('malformed backup flags, sources, template dates and repeated edit IDs are rejected',()=>{
  assert.throws(()=>L.validateEntry(entry({pendingReimbursement:'false'})),/待报销/);
  assert.throws(()=>L.validateEntry(entry({source:'',sourceId:'123'})),/来源/);
  assert.throws(()=>L.validateTemplate({...entry(),name:'租金',startMonth:['2026-01'],day:1,active:true}),/开始月份/);
  const base=L.validateBook({entries:[]});
  assert.throws(()=>L.mergeChanges(base,{...base,entries:[entry(),entry({amount:999})]},base),/重复/);
});
test('reject extended files missing a transfer kind, retaining plain five-column templates',()=>{
  const csv=L.exportCSV([entry({kind:'transfer'})]);
  assert.throws(()=>L.importCSV(csv.replace(',"性质"','').replace(',"内部转账"','')),/缺少性质/);
  assert.throws(()=>L.importCSV(csv.replace('"内部转账"','""')),/性质不能为空/);
  assert.equal(L.importCSV('日期,类型,分类,金额,备注\n2026-09-01,支出,餐饮美食,1,午餐').length,1);
});

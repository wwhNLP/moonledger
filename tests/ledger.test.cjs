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
test('CSV preserves opaque purchase, recovery and template IDs including surrounding spaces',()=>{
  const entries=[
    entry({id:'a',category:'居家生活'}),entry({id:' a ',templateId:' +plan ',templateMonth:'2026-09'}),
    entry({id:"'=refund ",date:'2026-10-01',kind:'refund',type:'income',relatedId:' a '})
  ];
  const csv=L.exportCSV(entries);
  const restored=L.validateBook({entries:L.importCSV(csv)});
  assert.deepEqual(restored.entries,entries);
  assert.equal(L.breakdown(restored,'2026-10')[0].name,'餐饮美食');
});
test('both source headers are required together, but an unknown individual order ID remains valid',()=>{
  const rows=L.parseCSV(L.exportCSV([entry({source:'wechat',sourceId:'X'})]));
  for(const key of ['来源','来源编号']){
    const broken=rows.map(row=>row.filter((_,i)=>i!==rows[0].indexOf(key)).join(',')).join('\n');
    assert.throws(()=>L.importCSV(broken),/来源/);
  }
  const unknown=L.importCSV(L.exportCSV([entry({source:'wechat',sourceId:''})]));
  assert.equal(unknown[0].source,'wechat');
  assert.equal(unknown[0].sourceId,'');
});
test('an absent legacy kind is valid while false, zero, null and empty values are rejected',()=>{
  const legacy={entries:[entry()],budgets:null,categoryBudgets:null,recurring:null,ignoredDuplicates:null};
  assert.deepEqual(L.validateBook(legacy).entries,[entry()]);
  for(const kind of [false,0,null,''])assert.throws(()=>L.validateBook({entries:[entry({kind})]}),/性质/);
});
test('concurrent merges preserve template IDs that coincide with inherited object properties',()=>{
  const base=L.validateBook({entries:[]});
  const recurring=['__proto__','constructor','toString'].map(id=>({
    id,name:'计划',day:1,type:'expense',category:'餐饮美食',amount:100,startMonth:'2026-01',endMonth:'',active:true
  }));
  const saved=L.mergeChanges(base,{...base,recurring},base);
  assert.deepEqual(saved.recurring,recurring);
  const edited=saved.recurring.map(t=>({...t,amount:200}));
  assert.deepEqual(L.mergeChanges(saved,{...saved,recurring:edited},saved).recurring,edited);
  assert.deepEqual(L.mergeChanges(saved,base,saved).recurring,[]);
  assert.throws(()=>L.mergeChanges(saved,base,{...saved,recurring:edited}),/固定账单模板/);
});
test('demo book respects the lower bound of the date range including budget months',()=>{
  const january=L.validateBook(L.demoBook('1900-01'));
  assert.deepEqual(Object.keys(january.budgets),['1900-01']);
  assert.ok(january.entries.length>0&&january.entries.every(e=>e.date.startsWith('1900-01')));
});

test('only restore migrates distinct legacy whitespace variants without losing rows or future deduplication',()=>{
  const plain=entry({id:'a',source:'wechat',sourceId:'001123'});
  const padded=entry({...plain,id:'b',sourceId:' 001123 ',amount:250});
  for(const entries of [[plain,padded],[padded,plain]]){
    const raw={entries};
    assert.throws(()=>L.validateBook(raw),/重复/);
    const migrated=L.restoreBook(raw);
    assert.equal(migrated.entries.length,2);
    assert.equal(L.summarize(migrated,'2026-09').expense,350);
    assert.equal(migrated.entries.find(e=>e.id==='a').sourceId,plain.sourceId);
    const flagged=migrated.entries.find(e=>e.id==='b');
    assert.equal(flagged.sourceId,'');
    assert.equal(flagged.legacySourceId,padded.sourceId);
    assert.equal(padded.sourceId,' 001123 ');
    assert.deepEqual(L.restoreBook(JSON.parse(JSON.stringify(migrated))),migrated);
    assert.deepEqual(L.validateBook({entries:L.importCSV(L.exportCSV(migrated.entries))}),migrated);
    assert.throws(()=>L.validateBook({entries:[...migrated.entries,{...plain,id:'new'}]}),/重复/);
    const retained=L.validateBook({entries:[flagged]});
    assert.equal(retained.entries[0].sourceId,plain.sourceId);
    assert.equal(retained.entries[0].legacySourceId,undefined);
  }
  assert.throws(()=>L.restoreBook({entries:[plain,padded,{...padded,id:'same'}]}),/重复/);
  assert.throws(()=>L.restoreBook({entries:[plain,{...plain,id:'same'}]}),/重复/);
  const unrelated=L.restoreBook({entries:[plain,{...padded,source:'alipay'}]});
  assert.ok(unrelated.entries.every(e=>!e.legacySourceId&&e.sourceId==='001123'));
  assert.equal(L.parseCSV(L.exportCSV(unrelated.entries))[0].includes('旧版来源编号'),false);
});

test('invalid migration fields cannot disguise an active source ID',()=>{
  const raw=entry({source:'wechat',sourceId:''});
  for(const legacySourceId of [null,12,'','order','   ',' / ',' '+'x'.repeat(200)]){
    assert.throws(()=>L.validateEntry({...raw,legacySourceId}),/旧版来源编号/);
  }
  assert.throws(()=>L.validateEntry({...raw,sourceId:'a',legacySourceId:' a '}),/旧版来源编号/);
  assert.throws(()=>L.validateEntry(entry({legacySourceId:' a '})),/旧版来源编号/);
});

test('a dedicated refund number and its original payment number survive CSV and JSON round trips',()=>{
  const raw=entry({type:'income',kind:'refund',source:'alipay',sourceId:'refund-A',sourceEvent:'refund:0',paymentId:'000136'});
  const valid=L.validateBook({entries:[raw]});
  assert.deepEqual(L.restoreBook(JSON.parse(JSON.stringify(valid))),valid);
  assert.deepEqual(L.importCSV(L.exportCSV([raw])),[raw]);
  assert.equal(L.parseCSV(L.exportCSV([entry()]))[0].includes('原交易号'),false);
  for(const override of [{source:'csv'},{sourceId:''},{sourceEvent:'payment'},{paymentId:false},{paymentId:' '},{paymentId:'x'.repeat(201)}]){
    assert.throws(()=>L.validateEntry({...raw,...override}),/原交易号/);
  }
});

function changedColumn(entries,name,value){
  const [header,...rows]=L.parseCSV(L.exportCSV(entries));
  const index=header.indexOf(name);
  assert.ok(index>=0);
  if(value===undefined){
    for(const row of [header,...rows])row.splice(index,1);
  }else rows[0][index]=value;
  return [header,...rows].map(row=>row.join(',')).join('\n');
}
test('extended CSV flags and IDs report invalid cells at the original worksheet line',()=>{
  for(const id of ['','  ']){
    assert.throws(()=>L.importCSV(changedColumn([entry()],'账单编号',id),[37]),/第 37 行.*账单编号/);
  }
  const pending=[entry({pendingReimbursement:true})];
  for(const invalid of ['true','1','未知'])assert.throws(()=>L.importCSV(changedColumn(pending,'待报销',invalid)),/第 2 行.*待报销/);
  for(const valid of ['', '否'])assert.equal(L.importCSV(changedColumn(pending,'待报销',valid))[0].pendingReimbursement,undefined);
  assert.equal(L.importCSV(L.exportCSV(pending))[0].pendingReimbursement,true);
});

test('CSV cannot silently discard refund links, platform event numbers or recurring identities',()=>{
  for(const kind of ['refund','reimbursement']){
    const row=entry({type:'income',kind,relatedId:'original'});
    assert.throws(()=>L.importCSV(changedColumn([row],'关联账单')),/关联账单/);
    assert.equal(L.importCSV(changedColumn([row],'关联账单',''))[0].relatedId,undefined);
  }
  const rows=['10','15'].map(hour=>entry({id:hour,kind:'refund',type:'income',
    source:'wechat',sourceId:'order',sourceEvent:`refund:2026-09-12:${hour}:00:00:100`}));
  assert.deepEqual(L.importCSV(L.exportCSV(rows)),rows);
  for(const value of [undefined,'',' '])assert.throws(()=>L.importCSV(changedColumn(rows,'来源事件',value)),/来源事件/);
  const plan=[entry({templateId:'fixed',templateMonth:'2026-09'})];
  for(const field of ['模板编号','模板月份'])assert.throws(()=>L.importCSV(changedColumn(plan,field)),/模板编号/);
  assert.throws(()=>L.importCSV(changedColumn(plan,'模板编号','')),/模板编号/);
});

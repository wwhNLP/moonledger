const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../dist/ledger.js');
const I = require('../dist/insights.js');
const P = require('../dist/privacy.js');
const month = '2024-02';
test('imported five-column template rows belong to the CSV filter and extended exports preserve manual origin',()=>{
  const sample={date:month+'-01',type:'expense',category:'餐饮美食',amount:2800,note:'午餐'};
  const imported=L.importCSV(L.exportCSV([sample]));
  const manual=L.importCSV(L.exportCSV([{...sample,id:'manual'}]));
  const saved=L.validateBook({entries:[...imported,...manual]});
  assert.deepEqual(I.selectRows(saved,{month,source:'csv'}),imported);
  assert.deepEqual(I.selectRows(saved,{month,source:'manual'}),manual);
});
const day = (id, date, amount, extra={}) => ({id,date,amount,type:'expense',category:'餐饮美食',note:'',...extra});
const book = L.validateBook({entries:[
  day('a','2024-01-31',4000,{category:'购物消费'}),
  day('b','2024-02-01',1001,{type:'income',kind:'refund',relatedId:'a'}),
  day('c','2024-02-02',300,{type:'income',kind:'reimbursement',relatedId:'a'}),
  day('d','2024-02-02',1000,{source:'alipay',sourceId:'abc123'}),
  day('e','2024-02-03',200,{type:'income',category:'工资薪酬'}),
  day('f','2024-02-04',5000,{kind:'transfer'}),
  day('g','2024-02-29',50)
]});
test('category drilldown and daily series reconcile to ledger, including negative categories',()=>{
  const r = I.report(book,month,'2024-02-02');
  assert.equal(r.current.expense,-251);
  assert.equal(r.current.balance,451);
  assert.equal(r.positive,1050);
  assert.equal(r.previous.expense,4000);
  assert.equal(r.transfers,1);
  assert.equal(r.futureCount,2);
  assert.equal(r.average,-150);
  assert.equal(r.daily.length,29);
  assert.equal(r.daily.reduce((sum,d)=>sum+d.expense,0),r.current.expense);
  assert.deepEqual(r.daily.map(d=>d.expense),[-1001,700,...Array(26).fill(0),50]);
  assert.deepEqual(r.items.map(c=>[c.name,c.expense]),[['餐饮美食',1050],['购物消费',-1301]]);
  for(const c of r.items) {
    const rows = I.selectRows(book,{month,category:c.name,filter:'net'});
    assert.equal(I.totals(rows).expense,c.expense);
    assert.equal(c.expense,L.breakdown(book,month).find(x=>x.name===c.name).amount);
  }
});
test('daily net expense agrees with the query after a prior-month refund, including half cents',()=>{
  const today='2024-02-02';
  const query={focus:'average',averageUnit:'day',measure:'expense',category:'all',months:[month]};
  for(const [amount, expected] of [[1001,-500],[1002,-501],[1,0]]){
    const refunded=L.validateBook({entries:[
      day('purchase','2024-01-31',amount),
      day('refund','2024-02-01',amount,{kind:'refund',type:'income',relatedId:'purchase'})
    ]});
    const average=I.report(refunded,month,today).average;
    const {facts}=P.packet(refunded,month,query,today).payload.data;
    assert.equal(average,expected);
    assert.ok(average === facts.find(f=>f.metric==='average').value);
  }
});
test('distinct filters include every entry exactly once and respect source and query',()=>{
  const ids = filter => I.selectRows(book,{month,filter}).map(row=>row.id);
  assert.equal(I.selectRows(book,{month,search:'XYZ',source:'alipay'}).length,0);
  assert.deepEqual(ids('income'),['e']);
  assert.deepEqual(ids('recovery'),['c','b']);
  assert.deepEqual(ids('transfer'),['f']);
  assert.deepEqual(ids('expense'),['g','d']);
  assert.equal(I.selectRows(book,{month,search:'ABC',source:'alipay'})[0].id,'d');
  assert.equal(I.selectRows(book,{month,search:'ABC',source:'wechat'}).length,0);
  assert.equal(I.totals(I.selectRows(book,{month})).expense,L.summarize(book,month).expense);
});
test('empty, zero-net and earliest supported months are distinguishable',()=>{
  const empty = I.report({entries:[]},'1900-01');
  assert.equal(empty.months.length,1);
  const future=I.report(book,month,'2024-01-30');
  assert.equal(future.average,null);
  assert.equal(future.elapsed,0);
  assert.equal(empty.current.count,0);
  const r=I.report({entries:[day('1','2024-02-01',10),day('2','2024-02-01',10,{kind:'refund',type:'income'})]},month);
  assert.equal(r.items.length,1);
  assert.equal(r.items[0].count,2);
  assert.equal(r.positive,0);
  assert.equal(r.current.expense,0);
});
test('daily and through-today totals use the date field even if notes mention another day',()=>{
  const labelled={entries:[...book.entries,day('x','2024-02-05',306,{note:'2024-02-02 餐费'})]};
  const rows=I.selectRows(labelled,{month,date:'2024-02-02'});
  assert.equal(I.totals(rows).expense,700);
  assert.equal(I.totals(I.selectRows(labelled,{month,through:'2024-02-02'})).expense,-301);
});

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../dist/ledger.js');
const F = require('../dist/features-core.js');

const wechat = ['交易时间','交易类型','交易对方','商品','收/支','金额(元)','支付方式','当前状态','交易单号','商户单号','备注'];
const alipay = ['交易时间','交易分类','交易对方','对方账号','商品说明','收/支','金额','收/付款方式','交易状态','交易订单号','商家订单号','备注'];
function transaction(changes={}) {
  return ['2026-06-13 18:05:06','商户消费','春山餐厅','晚餐','支出','¥12.40','零钱','支付成功','000123','shop','/']
    .map((value,i)=>changes[wechat[i]]??value);
}
const parse=(...rows)=>F.importRows([wechat,...rows]);
const check=(preview,entries=[])=>F.markDuplicates(preview,{entries});

test('scan reordered full-width columns, preamble, grouped cents and IDs without numeric coercion',()=>{
  const id='000123456789012345678901234567890123';
  const preview=F.importText('\uFEFF微信支付账单明细\r\n---\r\n交易单号,收 ／ 支,商品描述,金额（元）,交易日期,交易对方,当前状态\r\n'+
    `'${id}\t,支出,"外卖,午餐","￥ 1,234.56",2024年2月29日 9:05,测试商户,支付成功\r\n`);
  const [row]=preview.rows;
  assert.equal(preview.provider,'wechat');
  assert.equal(row.entry.date,'2024-02-29');
  assert.equal(row.rowNumber,4);
  assert.equal(row.entry.sourceId,id);
  assert.equal(row.entry.amount,123456);
  assert.equal(row.entry.note,'测试商户 · 外卖,午餐');
  assert.equal(row.selected,true);
  assert.equal(row.merchant,'测试商户');
  assert.match(row.categoryReason,/商品/);
  assert.equal(row.entry.merchant,undefined);
});

test('legacy Alipay chooses payment over creation date, warns about refunds and avoids merchant order IDs',()=>{
  const preview=F.importText('交易号,商家订单号,交易创建时间,付款时间 ,最近修改时间,交易来源地,类型,交易对方,商品名称 ,金额（元）,收/支,交易状态 ,服务费（元）,成功退款（元）,备注,资金状态,\n'+
    '00123\t,order,2024/1/31 23:59,2024/2/1 0:01,,,,美团,酒店,100.02,支出,交易成功,0,19.20,,,\n'+
    '/,order,2024/2/3 11:05,, ,,,美团,打车,3.01,支出,交易成功,0,0.00,,,');
  assert.equal(preview.provider,'alipay');
  const [purchase,ride]=preview.rows;
  assert.equal(purchase.entry.date,'2024-02-01');
  assert.equal(purchase.entry.sourceId,'00123');
  assert.equal(purchase.entry.amount,10002);
  assert.equal(purchase.entry.category,'休闲娱乐');
  assert.match(purchase.warning,/退款/);
  assert.equal(purchase.selected,false);
  assert.equal(ride.entry.sourceId,'');
  assert.equal(ride.entry.category,'交通出行');
  assert.equal(ride.selected,true);
});

test('classify from platform category, flag conflicting or inconclusive evidence and avoid generic marketplace guesses',()=>{
  const preview=F.importRows([alipay,...[
    ['教育培训','天猫','会员'],['交通出行','春山餐厅','早餐'],['其他','美团','商户订单'],
    ['其他','美团','药店买药'],['其他','京东','会员'],['工资','某公司','代发工资']
  ].map(([label,merchant,product],i)=>['2026-06-13',label,merchant,'/',product,i===5?'收入':'支出','8.80','卡','交易成功',String(i)])]);
  const rows=preview.rows;
  assert.deepEqual(rows.map(r=>r.entry.category),['学习成长','交通出行','其他支出','医疗健康','购物消费','工资薪酬']);
  assert.deepEqual(rows.map(r=>r.lowConfidence),[false,true,true,false,true,false]);
  assert.deepEqual(rows.map(r=>r.selected),[true,false,false,true,false,true]);
  assert.match(rows[0].categoryReason,/平台分类.*教育培训/);
  assert.match(rows[1].categoryReason,/早餐/);
  assert.equal(rows[2].warning,'');
});

test('refund, reimbursement, internal movement and real transfers are accounted for separately',()=>{
  const preview=F.importRows([alipay,
    ['2026-06-01','服饰装扮','商家','/','衬衫','支出','50','卡','已全额退款','1'],
    ['2026-06-02 1:05','退款','商家','/','退款','不计收支','20','卡','退款成功','1'],
    ['2026-06-03','转账红包','公司','/','出差报销','收入','8','卡','交易成功','2'],
    ['2026-06-04','信用借还','银行','/','信用卡还款','支出','1000','余额','还款成功','3'],
    ['2026-06-05','转账红包','房东','/','房租','支出','1000','余额','交易成功','4'],
    ['2026-06-06','投资理财','平台','/','余额宝收益','收入','0.02','余额','交易成功','5']
  ]);
  const rows=check(preview).rows;
  assert.deepEqual(rows.map(r=>r.entry.kind||'normal'),['normal','refund','reimbursement','transfer','normal','normal']);
  assert.deepEqual(rows.map(r=>r.selected),[false,false,false,false,true,true]);
  assert.equal(rows[1].entry.type,'income');
  assert.equal(rows[5].entry.category,'投资收益');
  assert.equal(rows[4].entry.category,'居家生活');
  assert.equal(rows[0].entry.sourceEvent,'payment');
  assert.equal(rows[1].entry.sourceEvent,'refund:2026-06-02:01:05:2000');
  assert.equal(rows[1].duplicate,undefined);
  const selected=rows.filter(r=>r.selected&&!r.duplicate).map(row=>L.validateEntry(row.entry));
  const confirmed=L.validateBook({entries:selected});
  assert.deepEqual(confirmed.entries.map(e=>e.sourceId),['4','5']);
  const june=L.summarize(confirmed,'2026-06');
  assert.deepEqual([june.expense,june.income],[100000,2]);
  const book=L.validateBook({entries:rows.map(r=>r.entry)});
  assert.deepEqual([L.summarize(book,'2026-06').expense,L.summarize(book,'2026-06').income],[102200,2]);
});

test('bad and unknown status, pending payments, damaged IDs and invalid directions are never selected by default',()=>{
  const statuses=['支付未成功','等待付款','已退还','交易取消','待处理','未知','用户已支付，等待收款','处理中','付款失败','交易关闭'];
  const {rows}=parse(...statuses.map(当前状态=>transaction({当前状态})),transaction({'收/支':'??'}),
    transaction({交易单号:'1.234E+19'}),transaction({交易单号:1e18}));
  assert.equal(rows.length,statuses.length+3);
  assert.ok(rows.every(r=>!r.selected&&r.warning));
  for(const row of rows.slice(-2)){
    assert.equal(row.entry.sourceId,'');
    assert.match(row.warning,/精度/);
  }
});

test('invalid dates and amounts stay visible as row errors, including malformed thousands grouping',()=>{
  const preview=parse(transaction({交易时间:'2024-02-29T12:15:33.000'}),
    ...['2024-02-30','2024/1/1xyz','2024-1-311','2024-01-01 29:20'].map(交易时间=>transaction({交易时间})),
    ...['0','1,2','2.003','-9','1 2','1￥1'].map(amount=>transaction({'金额(元)':amount})));
  assert.equal(preview.rows.length,1);
  assert.deepEqual(preview.errors.map(e=>e.rowNumber),[3,4,5,6,7,8,9,10,11,12]);
  assert.throws(()=>F.importRows([['汇总'],['本月消费','200']]),{code:'NO_HEADER'});
  assert.throws(()=>F.importRows([[...wechat,'金额'],transaction()]),/多个/);
  assert.throws(()=>parse(transaction({交易时间:'2023-02-29'})),/第 2 行/);
});

test('distinguish known payment IDs, flag cross-platform or unidentified transactions, block same event twice',()=>{
  const existing=parse(transaction()).rows[0].entry;
  const preview=parse(transaction(),transaction({交易单号:'002'}),transaction({交易单号:'002'}),
    transaction({交易单号:'/'}),transaction({交易单号:'-'}));
  const {rows}=check(preview,[existing]);
  assert.deepEqual(rows.map(r=>!!r.duplicate),[true,false,true,false,false]);
  assert.deepEqual(rows.map(r=>r.suspectedDuplicate),[false,false,false,true,true]);
  assert.deepEqual(rows.map(r=>r.selected),[false,true,false,false,false]);
  assert.equal(rows[0].duplicateOf,existing.id);
  assert.equal(rows[2].duplicateOf,rows[1].entry.id);
  assert.equal(rows[3].baseWarning,'');
  const otherPlatform=check(parse(transaction()),[{...existing,source:'alipay'}]).rows[0];
  assert.equal(otherPlatform.suspectedDuplicate,true);
  assert.equal(otherPlatform.selected,false);
  assert.equal(F.maybeDuplicate(otherPlatform.entry,rows[1].entry),false);
});

test('prevent duplicate local IDs in extended MoonLedger CSVs, including duplicate IDs within one file',()=>{
  const entry={...parse(transaction()).rows[0].entry,sourceId:''};
  const csv=L.exportCSV([entry,entry]);
  const preview=check(F.importText(csv));
  assert.equal(preview.rows[0].selected,true);
  assert.equal(preview.rows[1].duplicate,true);
  assert.match(preview.rows[1].warning,/账单编号/);
  assert.ok(check(F.importText(csv),[entry]).rows.every(r=>r.duplicate&&!r.selected));
});

test('completed events win against failed or pending rows regardless of input order',()=>{
  const failed=transaction({当前状态:'交易失败'}),paid=transaction({当前状态:'交易成功'});
  for(const rows of [[failed,paid],[paid,failed]]){
    const preview=check(parse(...rows));
    assert.equal(preview.rows.find(r=>r.status==='交易失败').duplicate,true);
    assert.equal(preview.rows.find(r=>r.status==='交易成功').selected,true);
  }
  const noIds=check(parse(transaction({交易单号:'/',当前状态:'待支付'}),transaction({交易单号:'/'})));
  assert.equal(noIds.rows[1].selected,true);
});

test('serial timestamps match exact text dates, while incomplete time precision needs review',()=>{
  const refund=交易时间=>transaction({交易时间,交易类型:'退款','收/支':'收入',当前状态:'退款成功'});
  const preview=check(parse(refund('45292.5'),refund('45292.75'),refund('2024-1-1 12:00:00'),refund('2024-1-1 12:00')));
  const [first,second,repeat,coarse]=preview.rows;
  assert.equal(first.entry.sourceEvent,'refund:2024-01-01:12:00:00:1240');
  assert.equal(second.entry.sourceEvent,'refund:2024-01-01:18:00:00:1240');
  assert.equal(second.suspectedDuplicate,false);
  assert.equal(repeat.duplicate,true);
  assert.ok(!coarse.duplicate&&coarse.suspectedDuplicate&&!coarse.selected);
  const legacy=L.validateEntry({...first.entry,sourceEvent:undefined});
  const matched=check(parse(refund('45292.5')),[legacy]).rows[0];
  assert.equal(matched.suspectedDuplicate,true);
  assert.match(matched.warning,/时间/);
  assert.equal(matched.selected,false);
});

const book=(...entries)=>({entries});
const payment=(id,sourceId='')=>({id,date:'2026-11-03',type:'expense',amount:5000,category:'购物消费',note:'文具',
  ...(sourceId?{source:'wechat',sourceId}:{})});
const refund=(id,relatedId)=>({...payment(id),amount:1000,type:'income',kind:'refund',relatedId,note:'退回'});

test('backup merge reserves IDs first, regardless of incoming order or identical notes',()=>{
  const current=book(payment('A'));
  for(const incoming of [book(payment('A'),payment('B')),book(payment('B'),payment('A'))]){
    const merged=F.mergeBackup(current,incoming);
    assert.deepEqual(merged.next.entries.map(e=>e.id),['A','B']);
    assert.equal(merged.skipped,1);
  }
});

test('backup merge retains distinct provider IDs and links a refund to its actual original',()=>{
  const current=book(payment('A','first'));
  const incoming=book(refund('R','B'),payment('B','second'),payment('new-A','first'));
  const merged=F.mergeBackup(current,incoming);
  assert.equal(merged.added,2);
  assert.equal(merged.next.entries.find(e=>e.id==='R').relatedId,'B');
  assert.equal(F.remaining(merged.next,'A'),5000);
  assert.equal(F.remaining(merged.next,'B'),4000);
  assert.throws(()=>F.mergeBackup(current,book(payment('A','second'))),/冲突/);
});

test('backup merge compares refund signatures only after mapping their original expense IDs',()=>{
  const current=book(payment('A','first'),payment('B','second'),refund('R1','A'));
  const incoming=book(refund('R2','Y'),refund('R3','X'),payment('X','first'),payment('Y','second'));
  const merged=F.mergeBackup(current,incoming);
  assert.equal(merged.added,1);
  assert.equal(merged.next.entries.find(e=>e.id==='R2').relatedId,'B');
  assert.equal(merged.next.entries.some(e=>e.id==='R3'),false);
  assert.equal(F.remaining(merged.next,'A'),4000);
  assert.equal(F.remaining(merged.next,'B'),4000);
});

test('actual payment timestamp and explicit provider outrank generic header hints',()=>{
  const table=[
    ['交易创建时间','支付时间','商品','当前状态','收/支','金额','支付宝交易号'],
    ['2024-01-31','2024-02-01','新能源汽车充电费','支付成功','支出','21.00','A'],
    ['2024-01-31','','电费','支付成功','支出','22.00','B'],
    ['45688.999999','','电费','支付成功','支出','22.00','C']
  ];
  const preview=F.importRows(table);
  assert.equal(preview.provider,'alipay');
  assert.deepEqual(preview.rows.map(r=>r.entry.date),['2024-02-01','2024-01-31','2025-01-31']);
  assert.deepEqual(preview.rows.map(r=>r.entry.category),['交通出行','居家生活','居家生活']);
  assert.ok(preview.rows.every(r=>r.selected));
});

test('a refunded receipt stays a receipt, and date-only equal partial refunds require confirmation',()=>{
  const receipt=transaction({交易类型:'收款','收/支':'收入',当前状态:'已全额退款'});
  const partial=transaction({交易时间:'2026-06-13',交易类型:'退款','收/支':'收入',当前状态:'退款成功'});
  const rows=check(parse(receipt,partial,partial)).rows;
  assert.equal(rows[0].entry.type,'income');
  assert.equal(rows[0].entry.kind,undefined);
  assert.match(rows[0].warning,/退款/);
  assert.ok(rows.every(r=>!r.selected));
  assert.ok(!rows[2].duplicate&&rows[2].suspectedDuplicate);
  const accepted=L.validateBook({entries:rows.slice(1).map(r=>r.entry)});
  assert.equal(L.summarize(accepted,'2026-06').expense,-2480);
  const again=check(parse(partial),accepted.entries).rows[0];
  assert.ok(!again.selected&&again.suspectedDuplicate);
  const withIds=check(F.importRows([[...wechat,'退款单号'],[...partial,'ref1'],[...partial,'ref2'],[...partial,'ref1']]));
  assert.deepEqual(withIds.rows.map(r=>r.entry.sourceId),['ref1','ref2','ref1']);
  assert.deepEqual(withIds.rows.map(r=>!!r.duplicate),[false,false,true]);
});

test('cross-month refund offsets the receipt month only and cannot be counted again',()=>{
  const purchase=transaction({交易时间:'2026-05-31 23:59','金额(元)':'100.00'});
  const partial=transaction({交易时间:'2026-06-01 12:30:00',交易类型:'退款','收/支':'不计收支',当前状态:'退款成功'});
  const [paid,recovered]=check(parse(purchase,partial)).rows;
  recovered.entry.relatedId=paid.entry.id;
  const confirmed=L.validateBook({entries:[paid.entry,recovered.entry]});
  const may=L.summarize(confirmed,'2026-05'),june=L.summarize(confirmed,'2026-06');
  assert.deepEqual([may.expense,may.income,june.expense,june.income],[10000,0,-1240,0]);
  const again=check(parse(partial),confirmed.entries).rows[0];
  assert.ok(again.duplicate&&!again.selected);
  assert.throws(()=>L.validateBook({entries:[...confirmed.entries,again.entry]}),/同一平台交易/);
});

test('multi-file preview flags same-day amount matches across platforms in both orders before saving',()=>{
  for(const wechatFirst of [true,false]){
    const wx=parse(transaction()).rows[0];
    const ali=F.importRows([alipay,['2026-06-13','餐饮美食','春山餐厅','/','晚餐','支出','12.40','卡','交易成功','000123']]).rows[0];
    const rows=check({rows:wechatFirst?[wx,ali]:[ali,wx]}).rows;
    assert.deepEqual(rows.map(r=>r.suspectedDuplicate),[false,true]);
    assert.deepEqual(rows.map(r=>r.selected),[true,false]);
    assert.ok(rows.every(r=>!r.duplicate));
  }
});

test('dedicated refund numbers survive time precision changes and expose conflicting amounts',()=>{
  const row=(交易时间,amount)=>[...transaction({交易时间,交易类型:'退款','收/支':'收入',当前状态:'退款成功','金额(元)':amount}),'refund-1'];
  const header=[...wechat,'退款单号'];
  const first=F.importRows([header,row('2026-06-13 12:00:31','8.00')]).rows[0].entry;
  const preview=F.importRows([header,row('2026-06-13 12:00','8.00'),row('2026-06-13','9.00')]);
  const [same,conflict]=check(preview,[first]).rows;
  assert.ok(same.duplicate&&conflict.duplicate);
  assert.equal(same.duplicateOf,first.id);
  assert.equal(conflict.duplicateOf,undefined);
  assert.match(conflict.warning,/金额/);
  assert.equal(F.mergeBackup(book(first),book(same.entry)).added,0);
  assert.throws(()=>F.mergeBackup(book(first),book(conflict.entry)),/不一致/);
});

test('a refunded purchase remains available for review even if a failed or pending order precedes it',()=>{
  for(const failed of ['交易失败','待付款']){
    for(const status of ['已退款','部分退款']){
      const good=transaction({当前状态:status}),bad=transaction({当前状态:failed});
      for(const pair of [[good,bad],[bad,good]]){
        const rows=check(parse(...pair)).rows;
        const purchase=rows.find(r=>r.status===status);
        assert.ok(!purchase.selected&&!purchase.duplicate);
        assert.match(purchase.warning,/退款/);
        assert.ok(rows.find(r=>r.status===failed).duplicate);
      }
    }
  }
});

test('backup merge rejects conflicting financial values before remapping a linked refund',()=>{
  const original=payment('A','id1');
  for(const conflict of [{amount:6000},{date:'2026-11-02'},{kind:'transfer'},{type:'income',category:'其他收入'}]){
    assert.throws(()=>F.mergeBackup(book(original),book({...original,...conflict})),/不一致/);
  }
  assert.throws(()=>F.mergeBackup(book(original),book({...original,id:'B',amount:6000},refund('R','B'))),/不一致/);
});

test('backup merge rejects uncertain legacy refunds and ambiguous original purchases in either order',()=>{
  const legacy={...refund('R','A'),source:'wechat',sourceId:'order'};
  const timed={...legacy,id:'R2',sourceEvent:'refund:2026-11-03:12:00:00:1000'};
  const local=book(payment('A'),legacy),incoming=book(payment('A'),timed);
  assert.throws(()=>F.mergeBackup(local,incoming),/精确时间/);
  assert.throws(()=>F.mergeBackup(incoming,local),/精确时间/);
  const two=book(payment('A'),payment('B'),refund('R1','A'));
  const other=book(payment('X'),payment('Y'),refund('R2','X'));
  assert.throws(()=>F.mergeBackup(two,other),/无法确定原单/);
  assert.throws(()=>F.mergeBackup(book(payment('Z')),two),/无法确定原单/);
  assert.throws(()=>F.mergeBackup(two,book(payment('Z'))),/无法确定原单/);
  assert.equal(F.mergeBackup(two,two).added,0);
});

test('workbook epoch affects only unformatted payment dates, never amounts or already converted dates',()=>{
  const row=交易时间=>transaction({交易时间,交易类型:'退款','收/支':'收入',当前状态:'退款成功','金额(元)':'44226.50'});
  const {rows}=F.importRows([wechat,row(0),row('44226.5'),row('44226.9999999999999999'),row('2025-01-31 12:00:00')],{date1904:true});
  assert.equal(rows[0].entry.date,'1904-01-01');
  assert.equal(rows[1].entry.sourceEvent,'refund:2025-01-31:12:00:00:4422650');
  assert.equal(rows[2].entry.sourceEvent,'refund:2025-01-31:23:59:59:4422650');
  assert.equal(rows[3].entry.sourceEvent,rows[1].entry.sourceEvent);
  assert.equal(parse(row('45688.5')).rows[0].entry.sourceEvent,rows[1].entry.sourceEvent);
});

test('merge compares matched recovery links after resolving original IDs, including missing links',()=>{
  for(const kind of ['refund','reimbursement']){
    const paymentA={...payment('A','first'),pendingReimbursement:true};
    const paymentB={...payment('B','second'),pendingReimbursement:true};
    const record=relatedId=>({...refund('R',relatedId),kind});
    const current=book(paymentA,paymentB,record('A'));
    const unlinked=book(paymentA,paymentB,record(undefined));
    assert.throws(()=>F.mergeBackup(current,book(paymentA,paymentB,record('B'))),/关联的原支出不一致/);
    assert.throws(()=>F.mergeBackup(current,unlinked),/关联的原支出不一致/);
    assert.throws(()=>F.mergeBackup(unlinked,current),/关联的原支出不一致/);
    const remapped=book(record('X'),{...paymentA,id:'X'});
    assert.equal(F.mergeBackup(current,remapped).added,0);
  }
});

test('two partial refunds reported to the minute require review, while exact seconds remain blocked',()=>{
  const row=交易时间=>transaction({交易时间,交易类型:'退款','收/支':'收入',当前状态:'退款成功','金额(元)':'10.00'});
  const stamp='2026-12-01 10:30';
  const [first,second]=check(parse(row(stamp),row(stamp))).rows;
  assert.ok(!first.selected&&!second.selected);
  assert.ok(!second.duplicate&&second.suspectedDuplicate);
  assert.match(second.warning,/时间/);
  assert.notEqual(first.entry.sourceEvent,second.entry.sourceEvent);
  assert.equal(F.maybeDuplicate(first.entry,second.entry),true);
  const confirmed=L.validateBook({entries:[first.entry,second.entry]});
  assert.equal(L.summarize(confirmed,'2026-12').expense,-2000);
  const again=check(parse(row(stamp)),confirmed.entries).rows[0];
  assert.ok(!again.selected&&!again.duplicate&&again.suspectedDuplicate);
  assert.equal(again.entry.sourceEvent,first.entry.sourceEvent+'/3');
  assert.ok(check(F.importText(L.exportCSV(confirmed.entries)),confirmed.entries).rows.every(r=>r.duplicate&&!r.selected));
  assert.equal(F.mergeBackup(confirmed,confirmed).added,0);
  for(const seconds of [':00',':44']){
    const exact=row(stamp+seconds);
    const duplicate=check(parse(exact,exact)).rows[1];
    assert.ok(duplicate.duplicate&&!duplicate.selected);
  }
});

test('ambiguous refund precision survives CSV and blocks silent backup merges in either direction',()=>{
  const refund=time=>parse(transaction({交易时间:'2026-06-02 '+time,交易类型:'退款','收/支':'收入',当前状态:'退款成功'})).rows[0].entry;
  const minute=refund('20:30'),later=refund('20:30:59'),exact=refund('20:30:00');
  for(const other of [later,exact,refund('20:30')]){
    for(const [first,second] of [[minute,other],[other,minute]]){
      assert.equal(F.maybeDuplicate(first,second),true);
      const duplicate=check(F.importText(L.exportCSV([second])),[first]).rows[0];
      assert.ok(!duplicate.selected&&!duplicate.duplicate&&duplicate.suspectedDuplicate);
      assert.match(duplicate.warning,/精确时间/);
      assert.throws(()=>F.mergeBackup(book(first),book(second)),/精确时间/);
    }
  }
  for(const [first,second] of [[exact,later],[minute,refund('20:31')],[later,refund('20:31')]]){
    assert.equal(F.maybeDuplicate(first,second),false);
    const distinct=check(F.importText(L.exportCSV([second])),[first]).rows[0];
    assert.ok(distinct.selected&&!distinct.suspectedDuplicate);
    assert.equal(F.mergeBackup(book(first),book(second)).added,1);
  }
});

test('an unquoted thousands separator cannot silently turn 1,234.56 into 1 yuan',()=>{
  const header='交易时间,交易类型,商品,收/支,当前状态,交易单号,金额(元)';
  const row='2026-05-31,商户消费,晚餐,支出,支付成功,P01,';
  const preview=F.importText([header,row+'1,234.56',row+'"1,234.56"'].join('\n'));
  assert.deepEqual(preview.errors.map(e=>e.rowNumber),[2]);
  assert.match(preview.errors[0].message,/列数/);
  assert.deepEqual(preview.rows.map(r=>r.entry.amount),[123456]);
  assert.throws(()=>F.importText(header+',备注\n'+row+'1,234.56,'),/列数/);
  assert.throws(()=>parse([...transaction(),'unexpected']),/列数/);
  assert.equal(parse([...transaction(),'','']).rows[0].entry.amount,1240);
});
test('resolving an unsourced local ID restores platform duplicate detection without overwriting edits',()=>{
  const row=transaction();
  const original=parse(row).rows[0].entry;
  const local={...original,note:'改过的备注'};
  delete local.source;delete local.sourceId;delete local.sourceEvent;
  const merged=F.mergeBackup(book(local),book(original));
  assert.equal(merged.added,0);
  assert.equal(local.source,undefined);
  assert.equal(merged.next.entries[0].note,local.note);
  const again=check(parse(row),merged.next.entries).rows[0];
  assert.ok(again.duplicate&&!again.selected);
  assert.equal(again.duplicateOf,original.id);
  const other={...local,source:'alipay',sourceId:''};
  assert.throws(()=>F.mergeBackup(book(other),book(original)),/交易来源/);
});
test('Excel fractional days round to the nearest event second without changing the posting date',()=>{
  const row=交易时间=>transaction({交易时间,交易类型:'退款','收/支':'收入',当前状态:'退款成功'});
  const fromExcel=parse(row('45658.49999999')).rows[0].entry;
  const fromText=parse(row('2025-01-01 12:00:00')).rows[0].entry;
  assert.equal(fromExcel.sourceEvent,fromText.sourceEvent);
  assert.equal(F.mergeBackup(book(fromExcel),book(fromText)).added,0);
  assert.equal(parse(row('45658.99999999')).rows[0].entry.sourceEvent,'refund:2025-01-01:23:59:59:1240');
  assert.equal(parse(row('45658.00000001')).rows[0].entry.sourceEvent,'refund:2025-01-01:00:00:00:1240');
});
test('dismissals survive remapping the original and related IDs, but edits require fresh confirmation',()=>{
  const a=payment('A','x'),b=payment('B','x'),c=payment('C','y');
  const r1=refund('R1','A'),r2=refund('R2','C');
  const incoming={...book(a,c,r1,r2),ignoredDuplicates:[F.duplicateKey(a,c),F.duplicateKey(r1,r2)]};
  const restored=F.mergeBackup(book(b),incoming).next;
  assert.deepEqual(restored.ignoredDuplicates,[F.duplicateKey(b,c),F.duplicateKey({...r1,relatedId:'B'},r2)]);
  assert.deepEqual(F.duplicatePairs(restored),[]);
  assert.deepEqual(F.mergeBackup(restored,incoming).next.ignoredDuplicates,restored.ignoredDuplicates);
  const edited=F.mergeBackup(book({...b,note:'已核对'}),incoming).next;
  assert.equal(F.duplicatePairs(edited).length,1);
  const changed=F.mergeBackup(book({...b,category:'居家生活'}),incoming).next;
  assert.deepEqual(changed.ignoredDuplicates,[]);
  assert.equal(F.duplicatePairs(changed).length,2);
});
test('amount columns use one-based worksheet indexes and ignore non-transaction metadata',()=>{
  assert.equal(F.amountColumn(['金额','摘要']),0);
  assert.equal(F.amountColumn(['交易日期','收/支','交易金额（元）']),3);
  assert.equal(F.amountColumn(['金额','日期','类型','分类','备注']),1);
});

test('neutral refunds, separate transaction types and reimbursement notes override misleading products',()=>{
  const rows=F.importRows([
    ['交易时间','交易分类','交易类型','商品说明','收/支','金额','交易状态','备注'],
    ['2026-06-01','餐饮美食','其他','退款-晚餐','不计收支','32','交易成功',''],
    ['2026-06-01','其他','信用卡还款','晚餐','支出','72','交易成功',''],
    ['2026-06-01','其他','转账','工资','收入','50','交易成功','差旅报销'],
    ['2026-06-01','餐饮美食','其他','退款-晚餐','支出','32','已退款',''],
    ['2026-06-01','交通出行','商户消费','车票','支出','22','交易成功','']
  ]).rows;
  assert.deepEqual(rows.map(r=>r.entry.kind),['refund','transfer','reimbursement',undefined,undefined]);
  assert.deepEqual(rows.map(r=>r.selected),[false,false,false,false,true]);
  assert.equal(rows[0].entry.category,'餐饮美食');
  assert.equal(rows[4].entry.category,'交通出行');
  assert.match(rows[2].warning,/报销/);
});

test('both word orders for internal savings movements work in type and product fields',()=>{
  for(const field of ['交易类型','商品']){
    for(const product of ['余额宝','零钱通']){
      for(const phrase of ['转入'+product,product+'转入','转出'+product,product+'转出']){
        const row=parse(transaction({[field]:phrase,备注:'房租备用金'})).rows[0];
        assert.equal(row.entry.kind,'transfer',phrase);
        assert.equal(row.selected,false);
      }
    }
  }
});

test('provider preambles identify generic exports, unknown sources require review',()=>{
  const lines='交易时间,商品描述,收/支,金额,支付状态,交易流水号\n2026-06-13,晚餐,支出,12.40,支付成功,000123';
  const wx=F.importText('微信支付账单明细\n'+lines);
  assert.equal(wx.provider,'wechat');
  assert.ok(check(wx,[parse(transaction()).rows[0].entry]).rows[0].duplicate);
  assert.equal(F.importText('支付宝交易明细\n'+lines).provider,'alipay');
  const [unknown]=F.importText(lines).rows;
  assert.equal(unknown.entry.source,'csv');
  assert.equal(unknown.selected,false);
  assert.match(unknown.warning,/支付平台/);
});

test('unstyled Excel serials honor the 1900 leap anomaly and leave short CSV years alone',()=>{
  const preview=parse(...[1,59,60,61,9999,'仅时间'].map(交易时间=>transaction({交易时间})));
  assert.deepEqual(preview.rows.map(r=>r.entry.date),['1900-01-01','1900-02-28','1900-03-01','1927-05-17']);
  assert.deepEqual(preview.errors.map(r=>r.rowNumber),[4,7]);
  assert.match(preview.errors[0].message,/1900-02-29/);
  assert.match(preview.errors[1].message,/时间/);
  assert.throws(()=>F.importText('交易时间,收/支,金额\n2026,支出,1'),/日期/);
});

test('sparse worksheet notes and blank lines retain source positions without weakening CSV checks',()=>{
  const header=['日期','类型','分类','金额','备注'],row=['2026-03-01','支出','餐饮美食','6.70'];
  const preview=F.importRows([header,[],row,['',''],[...row,'茶']]);
  assert.deepEqual(preview.rows.map(r=>[r.rowNumber,r.entry.note]),[[3,''],[5,'茶']]);
  assert.throws(()=>F.importRows([header,[],[...row.slice(0,3),'?']]),/第 3 行/);
  assert.throws(()=>F.importText(header.join(',')+'\n'+row.join(',')),/列数/);
});

test('missing amounts in reordered statement rows are reported even when the row starts with 支出',()=>{
  const preview=F.importText('收/支,交易时间,金额,交易单号\n支出,2026-06-01,,A\n收入,2026-06-01,,\n支出,2026-06-02,4,B\n共 3 笔');
  assert.deepEqual(preview.errors.map(r=>r.rowNumber),[2,3]);
  assert.ok(preview.errors.every(r=>r.message.includes('金额')));
  assert.equal(preview.rows.length,1);
});

test('subsecond refund events survive text and serial imports, with canonical legacy hours',()=>{
  const row=交易时间=>transaction({交易时间,交易类型:'退款','收/支':'收入',当前状态:'退款成功'});
  const [first,later,repeat]=check(parse(row('2025-01-01 12:00:00.100'),row('2025-01-01 12:00:00.900'),row('45658.5000011574074'))).rows;
  assert.equal(first.entry.sourceEvent,'refund:2025-01-01:12:00:00.1:1240');
  assert.equal(later.entry.sourceEvent,'refund:2025-01-01:12:00:00.9:1240');
  assert.ok(!later.duplicate&&repeat.duplicate);
  const legacy=sourceEvent=>F.sourceKey({...first.entry,sourceEvent:'refund:2025-01-01:'+sourceEvent+':1240'});
  assert.equal(legacy('9:05:06.100'),legacy('09:05:06.1'));
  assert.equal(legacy('9:05:06.000'),legacy('09:05:06'));
  assert.notEqual(legacy('9:05'),legacy('09:05:00'));
});

test('dedicated refunds retain a reliable original ID and distrust 16 digit numeric worksheet IDs',()=>{
  const row=transaction({交易类型:'退款','收/支':'收入',当前状态:'退款成功',交易单号:'0012345678901234'});
  const refund=[...row,'R1'],numeric=[...row,'R2'],badRefund=[...row,'1234567890123456'];
  numeric.numericIdColumns=new Set([wechat.indexOf('交易单号')]);
  badRefund.numericIdColumns=new Set([wechat.length]);
  const [literal,damaged,unreliable]=F.importRows([[...wechat,'退款单号'],refund,numeric,badRefund]).rows;
  assert.equal(literal.entry.paymentId,'0012345678901234');
  assert.equal(literal.entry.sourceId,'R1');
  assert.equal(damaged.entry.paymentId,undefined);
  assert.match(damaged.warning,/精度/);
  assert.equal(unreliable.entry.sourceId,'');
  assert.match(unreliable.warning,/精度/);
});

test('a suspected split amount in a CSV note needs review, without treating short order IDs as amounts',()=>{
  const prefix='交易时间,收/支,交易分类,交易状态,金额,';
  const row='\n2026-12-01,支出,餐饮美食,交易成功,';
  const parse=(column,values)=>F.importText(prefix+column+row+values).rows[0];
  const suspect=parse('备注','1,234.56');
  assert.equal(suspect.selected,false);
  assert.match(suspect.warning,/千位/);
  assert.equal(parse('交易订单号','1,234').selected,true);
  assert.equal(parse('备注','"1,234.56",午餐').entry.amount,123456);
  assert.equal(parse('备注','1.00,234.56').selected,true);
});

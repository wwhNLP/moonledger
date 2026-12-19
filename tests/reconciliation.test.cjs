'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../dist/ledger.js');
const F = require('../dist/features-core.js');

const book = (...entries) => L.validateBook({entries});
const manual = {id:'manual',date:'2026-06-13',type:'expense',amount:5000,category:'购物消费',note:'钢笔'};
const payment = {...manual,id:'paid',source:'wechat',sourceId:'A',sourceEvent:'payment'};
const refund = (id, time) => ({...payment,id,type:'income',kind:'refund',amount:1240,
  sourceEvent:`refund:2026-06-13:${time}:1240`});
const dedicated = id => ({...refund(id,''),sourceId:id,sourceEvent:'refund:0',paymentId:'A'});
const preview = (local, candidate) => F.markDuplicates(F.importText(L.exportCSV([candidate])),book(local)).rows[0];

test('legacy timestamps reconcile with padded hours and normalized fractions in either direction', () => {
  for (const [a,b] of [['9:05:06','09:05:06'],['9:05:06.100','09:05:06.1'],['09:05:06.00','09:05:06']]) {
    for (const [local,incoming] of [[refund('a',a),refund('b',b)],[refund('b',b),refund('a',a)]]) {
      const row=preview(local,incoming);
      assert.ok(row.duplicate && !row.selected);
      assert.equal(row.duplicateOf,local.id);
      assert.equal(F.mergeBackup(book(local),book(incoming)).added,0);
    }
  }
});

test('a single saved minute-only refund does not lock a second refund in another file', () => {
  const csv='交易时间,交易类型,收/支,金额(元),当前状态,交易单号\n2026-06-13 10:30,退款,收入,12.40,退款成功,A';
  const first=F.importText(csv).rows[0].entry;
  const saved=book(first);
  const second=F.markDuplicates(F.importText(csv),saved).rows[0];
  assert.ok(second.suspectedDuplicate && !second.duplicate && !second.selected);
  assert.notEqual(second.entry.sourceEvent,first.sourceEvent);
  assert.equal(book(first,second.entry).entries.length,2);
  assert.throws(()=>F.mergeBackup(saved,book(second.entry)),/精确时间/);
});

test('different precision or refund ID coverage triggers review, never a silent addition', () => {
  const exact=refund('timed','09:05:06');
  for(const other of [refund('legacy','9:05'),refund('precise','09:05:06.1'),dedicated('R')]) {
    for (const [local,incoming] of [[exact,other],[other,exact]]) {
      const row=preview(local,incoming);
      assert.ok(F.maybeDuplicate(local,incoming));
      assert.ok(!row.duplicate && row.suspectedDuplicate && !row.selected);
      assert.throws(()=>F.mergeBackup(book(local),book(incoming)),/精确时间|退款单号/);
    }
  }
});

test('distinct refund numbers or distinct fractions stay separate for one order', () => {
  for(const [a,b] of [[dedicated('R1'),dedicated('R2')],[refund('a','09:05:06.1'),refund('b','09:05:06.9')]]) {
    const row=preview(a,b);
    assert.ok(!row.suspectedDuplicate && !row.duplicate && row.selected);
    assert.equal(F.maybeDuplicate(a,b),false);
    assert.equal(F.mergeBackup(book(a),book(b)).added,1);
  }
  const known=dedicated('R1');
  const older={...known,id:'older',paymentId:undefined};
  assert.equal(F.mergeBackup(book(older),book(known)).next.entries[0].paymentId,'A');
  assert.throws(()=>F.mergeBackup(book(known),book({...known,paymentId:'B'})),/原交易号/);
});

test('mixed manual and sourced copies need review unless an exact ID resolves them', () => {
  for (const [local,incoming] of [[payment,manual],[manual,payment]]) {
    assert.throws(()=>F.mergeBackup(book(local),book(incoming)),/平台交易号/);
    assert.equal(F.mergeBackup(book(local),book({...incoming,note:'另一笔'})).added,1);
  }
  assert.equal(F.mergeBackup(book(payment),book({...payment,id:'second',sourceId:'B'})).added,1);
  assert.equal(F.mergeBackup(book(manual),book({...payment,id:manual.id})).next.entries[0].sourceId,'A');
});

test('backup conflicts on claims and recurring bill identity must be resolved first', () => {
  const planned={...payment,templateId:'t1',templateMonth:'2026-06'};
  for (const [a,b] of [[payment,{...payment,pendingReimbursement:true}],[planned,payment],
    [planned,{...planned,templateId:'t2'}],[planned,{...planned,templateMonth:'2026-07'}]]) {
    assert.throws(()=>F.mergeBackup(book(a),book({...b,id:'copy'})),/待报销|模板/);
    assert.throws(()=>F.mergeBackup(book(b),book(a)),/待报销|模板/);
  }
  assert.equal(F.mergeBackup(book(planned),book(planned)).added,0);
});

test('classified completed payments cannot override a conflicting completed amount', () => {
  const header='交易时间,交易类型,商品,收/支,金额(元),当前状态,交易单号';
  const unknown='2026-06-13,商户消费,物品,支出,50,支付成功,A';
  const meal='2026-06-13,商户消费,晚餐,支出,5,支付成功,A';
  for (const pair of [[unknown,meal],[meal,unknown]]) {
    const {rows}=F.markDuplicates(F.importText([header,...pair].join('\n')),book());
    assert.equal(rows.filter(row=>!row.duplicate).length,1);
    assert.ok(rows.every(row=>!row.selected && /不一致/.test(row.warning)));
  }
});

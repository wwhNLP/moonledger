'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const L=require('../dist/ledger.js');
const F=require('../dist/features-core.js');

const script=fs.readFileSync(require.resolve('../dist/features-ui.js'),'utf8');
const file=(text,name='账单.csv')=>({name,size:Buffer.byteLength(text),arrayBuffer:async()=>Buffer.from(text)});
const expense=(id,amount,extra={})=>({id,date:'2026-05-01',type:'expense',amount,category:'餐饮美食',note:id,...extra});

// Drive the real dialog event handlers with in-memory controls. Browser layout,
// file selection and persistence are outside the scope of these tests.
function fixture(entries=[],{mode='own',switchFails=false,writeLock}={}){
  const controls=new Map(),state={mode,month:'2026-06'};
  let ledger=L.validateBook({entries});
  let saved;
  let checkedType='expense';
  function $(selector){
    if(selector==='#entry-form input[name="type"]:checked')return {value:checkedType};
    if(!controls.has(selector))controls.set(selector,element());
    return controls.get(selector);
  }
  function element(){
    const listeners=new Map();
    return {
      dataset:{},value:'',innerHTML:'',textContent:'',get options(){return this.innerHTML.match(/<option/g)||[];},
      classList:{add(){},remove(){}},querySelector:$,querySelectorAll:()=>[],
      setAttribute(){},insertAdjacentHTML(){},replaceChildren(){},focus(){this.focused=true;},
      prepend(child){this.firstChild=child;},
      showModal(){this.open=true;},close(){this.open=false;},
      addEventListener(name,fn){listeners.set(name,fn);},
      emit(name,target,details={}){return listeners.get(name)({target,...details});}
    };
  }
  const related=$('#entry-related');
  let optionsMarkup='';
  Object.defineProperty(related,'innerHTML',{
    get:()=>optionsMarkup,
    set(markup){
      optionsMarkup=markup;
      const options=[...markup.matchAll(/<option value="([^"]*)"(.*?)>/g)];
      this.value=(options.find(m=>m[2].includes('selected'))||options[0])?.[1]||'';
    }
  });
  for(const type of ['income','expense']){
    Object.defineProperty($(`#entry-form input[name="type"][value="${type}"]`),'checked',{
      get:()=>checkedType===type,
      set:value=>{if(value)checkedType=type;}
    });
  }
  const document=element();
  document.createElement=element;
  document.body={appendChild(node){controls.set('#'+node.id,node);}};
  const window={MoonFeatures:F};
  vm.runInNewContext(script,{
    document,window,state,L,$,titles:{},icon:()=>'',TextDecoder,fmt:n=>(n/100).toFixed(2),
    monthLabel:key=>key,compact:n=>String(n/100),catIcon:()=>'',
    book:()=>ledger,
    populateCategories(type,category){
      const categories=L.categories[window.MoonFeaturesUI.entryCategoryType(type)];
      $('#entry-category').value=categories.includes(category)?category:categories[0];
    },
    render(){},setView(){},esc:s=>String(s).replaceAll('<','&lt;'),
    setMode:async mode=>{if(!switchFails)state.mode=mode;},
    commit:async(next,message,options={})=>{
      if(writeLock){
        await writeLock;
        if(options.expectedMode&&state.mode!==options.expectedMode)throw Error('账本已切换');
        if(options.replace&&JSON.stringify(options.expectedBook)!==JSON.stringify(ledger))throw Error('账本已更新');
      }
      saved=next;return true;
    },
    openEntry(){window.MoonFeaturesUI.populateEntry();}
  });
  const dialog=$('#smart-import-dialog'),preview=$('#smart-import-preview');
  window.MoonFeaturesUI.openImport();
  const click=dataset=>dialog.emit('click',{closest:()=>({dataset})});
  const change=(i,field,value)=>{
    const target={dataset:{[field]:String(i)},value,checked:value,
      nextElementSibling:element(),setAttribute(){},closest:()=>({dataset:{row:String(i)}})};
    if(field==='importAmount')preview.emit('input',target);
    return dialog.emit('change',target);
  };
  return {
    $,state,document,preview,click,change,editor:window.MoonFeaturesUI,
    reload:next=>{ledger=L.validateBook({entries:next});},
    load:files=>window.MoonFeaturesUI.handleImportFile(files),
    save(){
      assert.match(preview.innerHTML,/data-feature="commit-import"/);
      assert.equal($('[data-feature="commit-import"]').disabled,false);
      return click({feature:'commit-import'});
    },
    forceDisabledSave(){
      assert.equal($('[data-feature="commit-import"]').disabled,true);
      return click({feature:'commit-import'});
    },
    saved:()=>saved,
    error:()=>$('#smart-import-error').textContent,
    result:()=>$('#imp-results').innerHTML,
    count:()=>$('[data-feature="commit-import"]').textContent
  };
}

test('monthly CSV reuses the original platform payment and keeps its link when switching recovery kinds',async()=>{
  const original=expense('local',2000,{source:'wechat',sourceId:'wx1',sourceEvent:'payment'});
  const recovery={id:'refund',relatedId:'export',kind:'refund',date:'2026-06-01',type:'income',amount:600,category:'餐饮美食',note:'退款'};
  const f=fixture([original]);
  await f.load([file(L.exportCSV([{...original,id:'export'}])),file(L.exportCSV([recovery]))]);
  assert.equal(f.error(),'');
  assert.match(f.result(),/value="local" selected/);
  f.change(1,'importKind','reimbursement');
  await f.save();
  assert.equal(f.error(),'');
  const saved=f.saved();
  assert.equal(saved.entries.length,2);
  assert.equal(saved.entries[1].relatedId,'local');
  assert.equal(saved.entries[1].kind,'reimbursement');
  assert.equal(L.summarize(saved,'2026-06').expense,-600);
  assert.equal(F.remaining(saved,'local'),1400);
});

test('selecting a suspected duplicate does not approve a new collision after editing the amount',async()=>{
  const f=fixture([expense('a',1000),expense('b',2000)]);
  await f.load(file(L.exportCSV([expense('item',1000)])));
  assert.equal(f.count(),'确认导入 0 笔');
  f.change(0,'importSelect',true);
  assert.equal(f.count(),'确认导入 1 笔');
  await f.click({importFilter:'selected'});
  f.change(0,'importAmount','20.00');
  assert.equal(f.count(),'确认导入 0 笔');
  assert.match(f.result(),/没有符合条件/);
  await f.click({importFilter:'duplicate'});
  assert.match(f.result(),/修改后与其他账单同日同额/);
  f.change(0,'importAmount','20.01');
  assert.match(f.result(),/没有符合条件/);
  await f.click({feature:'select-safe-import'});
  await f.click({importFilter:'selected'});
  assert.match(f.result(),/data-import-amount="0"/);
  f.change(0,'importAmount','20.015');
  await f.forceDisabledSave();
  assert.match(f.error(),/金额/);
  assert.equal(f.saved(),undefined);
  f.change(0,'importAmount','20.01');
  await f.save();
  assert.equal(f.saved().entries.at(-1).amount,2001);
});

test('simultaneous platform imports keep manual classification separate from selection and skip hard duplicates',async()=>{
  const wx='交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号\n2026-05-01,商户消费,春山餐厅,晚餐,支出,12.40,支付成功,1234';
  const ali='交易时间,交易分类,交易对方,商品说明,收/支,金额,交易状态,交易订单号\n2026-05-01,餐饮美食,春山餐厅,晚餐,支出,12.40,交易成功,5678';
  for(const files of [[wx,ali,wx],[ali,wx,ali]]){
    const f=fixture();
    const extra=wx.replace('12.40','9.60').replace('1234','9012');
    await f.load([...files,extra].map((text,i)=>file(text,i+'.csv')));
    assert.equal(f.error(),'');
    assert.equal(f.count(),'确认导入 2 笔');
    assert.match(f.result(),/同日同额/);
    assert.match(f.result(),/同平台交易号已存在/);
    await f.click({importBatch:'0'});
    f.$('#imp-batch select').value='其他支出';
    await f.click({importApply:'0'});
    await f.click({feature:'select-safe-import'});
    await f.save();
    assert.equal(f.saved().entries.length,2);
    assert.equal(f.saved().entries[0].sourceId,files[0]===wx?'1234':'5678');
    assert.equal(f.saved().entries[1].sourceId,'9012');
    assert.ok(f.saved().entries.every(e=>e.category==='其他支出'));
  }
});

test('the ledger selected on open remains the target, including while a file is read',async()=>{
  const f=fixture();
  const csv=file(L.exportCSV([expense('item',400)]));
  f.state.mode='demo';
  await f.load(csv);
  assert.match(f.error(),/切换/);
  assert.equal(f.saved(),undefined);
  const pending=fixture();
  await pending.load({...csv,arrayBuffer:async()=>{pending.state.mode='demo';return csv.arrayBuffer();}});
  assert.match(pending.error(),/切换/);
  assert.equal(pending.saved(),undefined);
  const ready=fixture();
  await ready.load(csv);
  assert.equal(ready.count(),'确认导入 1 笔');
  ready.state.mode='demo';
  await ready.save();
  assert.match(ready.error(),/切换/);
  assert.equal(ready.saved(),undefined);
});

test('old expenses are searchable in the preview and included when opening a pending claim',async()=>{
  const old=expense('old',4000,{pendingReimbursement:true});
  const entries=[old,...Array.from({length:510},(_,i)=>expense('later'+i,100,{date:'2026-05-20'}))];
  const f=fixture(entries);
  const recovery={id:'r',kind:'refund',date:'2026-06-01',type:'income',amount:150,category:'餐饮美食',note:'退款'};
  await f.load(file(L.exportCSV([recovery])));
  assert.doesNotMatch(f.result(),/value="old"/);
  const select={};
  f.preview.emit('input',{dataset:{relatedSearch:'0'},value:'old',nextElementSibling:select});
  assert.match(select.innerHTML,/value="old"/);
  f.change(0,'importRelated','old');
  await f.save();
  assert.equal(f.saved().entries[entries.length].relatedId,'old');
  await f.document.emit('click',{closest:()=>({dataset:{recover:'old'}})});
  assert.match(f.$('#entry-related').innerHTML,/value="old" selected/);
  const search=f.$('#entry-relation-area').firstChild;
  search.value='later509';
  search.emit('input',search);
  assert.match(f.$('#entry-related').innerHTML,/value="later509"/);
  assert.doesNotMatch(f.$('#entry-related').innerHTML,/value="later0"/);
  assert.equal(f.editor.entryExtras().relatedId,'old');
  let prevented=0;
  const enter={key:'Enter',preventDefault(){prevented++;}};
  search.emit('keydown',search,{...enter,isComposing:true});
  search.emit('keydown',search,{...enter,keyCode:229});
  assert.equal(prevented,0);
  assert.ok(!f.$('#entry-related').focused);
  search.emit('keydown',search,enter);
  assert.equal(prevented,1);
  assert.equal(f.$('#entry-related').focused,true);
  assert.equal(f.editor.entryExtras().relatedId,'old');
});

test('separate same-amount refunds without times require review and explicit selection',async()=>{
  const f=fixture();
  const header='交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号';
  const row='2026-06-01,退款,春山餐厅,晚餐退款,收入,2.00,退款成功,1234';
  await f.load(file([header,row,row].join('\n')));
  assert.equal(f.error(),'');
  assert.equal(f.count(),'确认导入 0 笔');
  assert.match(f.result(),/精确时间/);
  f.change(0,'importSelect',true);
  f.change(1,'importSelect',true);
  await f.save();
  assert.equal(f.error(),'');
  assert.equal(f.saved().entries.length,2);
  assert.equal(L.summarize(f.saved(),'2026-06').expense,-400);
});

test('duplicate manual original keeps its claim and a conflicting copy requires a new link',async()=>{
  const original=expense('old',1200,{pendingReimbursement:true});
  const recovery={id:'new',relatedId:'old',kind:'reimbursement',date:'2026-06-01',type:'income',amount:200,category:'餐饮美食',note:'报销'};
  const f=fixture([original]);
  await f.load(file(L.exportCSV([original,recovery])));
  assert.match(f.result(),/value="old" selected/);
  assert.equal(f.count(),'确认导入 1 笔');
  await f.save();
  assert.equal(f.error(),'');
  assert.equal(F.remaining(f.saved(),'old'),1000);

  const conflict=fixture([original]);
  await conflict.load(file(L.exportCSV([{...original,amount:1800},recovery])));
  assert.equal(conflict.count(),'确认导入 0 笔');
  assert.match(conflict.result(),/编号存在冲突/);
  conflict.change(1,'importSelect',true);
  await conflict.forceDisabledSave();
  assert.equal(conflict.saved(),undefined);
  assert.match(conflict.error(),/冲突/);
});

test('missing or unchecked linked expenses block auto-selection and unlinking preserves the displayed category',async()=>{
  const original=expense('old',1200);
  const recovery={id:'new',relatedId:'old',kind:'refund',date:'2026-06-01',type:'income',amount:200,category:'餐饮美食',note:'退款'};
  const f=fixture();
  await f.load(file(L.exportCSV([recovery])));
  await f.click({feature:'select-safe-import'});
  assert.equal(f.count(),'确认导入 0 笔');
  await f.click({importFilter:'review'});
  assert.match(f.result(),/原支出未导入/);

  const linked=fixture();
  await linked.load(file(L.exportCSV([recovery,original])));
  linked.change(1,'importSelect',false);
  assert.match(linked.$('#imp-selected').textContent,/原单关联有误/);
  assert.equal(linked.$('[data-feature="commit-import"]').disabled,true);
  linked.change(1,'importSelect',true);
  linked.change(1,'importCategory','居家生活');
  linked.change(0,'importRelated','');
  assert.equal(linked.count(),'确认导入 1 笔');
  await linked.click({importFilter:'review'});
  assert.match(linked.result(),/已解除关联/);
  assert.match(linked.result(),/selected>居家生活/);
  linked.change(0,'importSelect',true);
  await linked.save();
  assert.equal(linked.saved().entries[0].category,'居家生活');
  assert.equal(linked.saved().entries[0].relatedId,undefined);
});

test('a blur-time collision cannot submit a reduced selection on the pending click',async()=>{
  const f=fixture([expense('prior',1000)]);
  await f.load(file(L.exportCSV([expense('one',2000),expense('two',3000)])));
  assert.equal(f.count(),'确认导入 2 笔');
  f.change(0,'importAmount','10');
  await f.save();
  assert.equal(f.saved(),undefined);
  assert.match(f.error(),/再次确认/);
  assert.equal(f.count(),'确认导入 1 笔');
  await f.save();
  assert.deepEqual(Array.from(f.saved().entries,e=>e.amount),[1000,3000]);
});

test('storage events only invalidate a preview when its destination book actually changes',async()=>{
  for(const changed of [false,true]){
    const f=fixture();
    await f.load(file(L.exportCSV([expense('one',2000)])));
    f.reload(changed?[expense('other',3000)]:[]);
    await f.save();
    if(changed){
      assert.match(f.error(),/更新/);
      assert.equal(f.saved(),undefined);
    }else assert.equal(f.saved().entries.length,1);
  }
});

test('returning from recovery mode restores the original direction, category and pending flag',()=>{
  const f=fixture();
  const kind=f.$('#entry-kind');
  kind.id='entry-kind';
  function switchKind(value){
    kind.value=value;
    f.document.emit('change',kind);
  }
  for(const [type,category] of [['expense','交通出行'],['income','兼职收入']]){
    const pendingReimbursement=type==='expense';
    f.editor.populateEntry({type,category,pendingReimbursement});
    f.$(`#entry-form input[name="type"][value="${type}"]`).checked=true;
    f.$('#entry-category').value=category;
    switchKind('refund');
    assert.equal(f.$('#entry-form input[name="type"][value="income"]').checked,true);
    f.$('#entry-category').value='医疗健康';
    switchKind('reimbursement');
    assert.equal(f.$('#entry-category').value,'医疗健康');
    switchKind('normal');
    assert.equal(f.$(`#entry-form input[name="type"][value="${type}"]`).checked,true);
    assert.equal(f.$('#entry-category').value,category);
    assert.equal(f.editor.entryExtras().pendingReimbursement,pendingReimbursement);
  }
});

test('turning a linked refund into an expense keeps the visible category and requires confirmation',async()=>{
  const f=fixture();
  const original=expense('original',10000);
  const refund={id:'refund',relatedId:'original',kind:'refund',date:'2026-06-01',type:'income',amount:2000,category:'餐饮美食',note:'退款'};
  await f.load(file(L.exportCSV([original,refund])));
  assert.equal(f.count(),'确认导入 2 笔');
  f.change(0,'importCategory','居家生活');
  f.change(1,'importKind','expense');
  await f.click({feature:'select-safe-import'});
  assert.equal(f.count(),'确认导入 1 笔');
  await f.click({importFilter:'review'});
  assert.match(f.result(),/已解除关联/);
  assert.match(f.result(),/selected>居家生活/);
  f.change(1,'importSelect',true);
  await f.save();
  const posted=f.saved().entries[1];
  assert.equal(posted.type,'expense');
  assert.equal(posted.kind,undefined);
  assert.equal(posted.relatedId,undefined);
  assert.equal(posted.category,'居家生活');
});

const returned=(id,relatedId,amount,kind='refund')=>expense(id,amount,{date:'2026-06-01',relatedId,type:'income',kind});
test('amount changes refresh the visible original and flag a now excessive refund before submission',async()=>{
  const f=fixture();
  await f.load(file(L.exportCSV([expense('first',10000),returned('r','first',1200)])));
  f.change(0,'importAmount','10.001');
  assert.match(f.$('#imp-original-1').innerHTML,/金额待核对/);
  f.change(0,'importAmount','10');
  assert.match(f.$('#imp-original-1').innerHTML,/value="first" selected>[^<]*¥10\.00</);
  assert.match(f.$('#imp-selected').textContent,/原单关联有误/);
  await f.forceDisabledSave();
  assert.match(f.error(),/第 3 行.*超过/);
  await f.click({importFilter:'review'});
  assert.match(f.result(),/超过原支出/);
  f.change(1,'importAmount','10');
  assert.match(f.result(),/没有符合条件/);
  await f.save();
  assert.equal(F.remaining(f.saved(),'first'),0);
});

test('transfer selection retains the direction of the imported payment',async()=>{
  for(const type of ['income','expense']){
    const f=fixture();
    const original=expense('move',1500,{type,category:type==='income'?'工资薪酬':'餐饮美食'});
    await f.load(file(L.exportCSV([original])));
    f.change(0,'importKind','transfer');
    assert.match(f.result(),type==='income'?/selected>内部转账（转入）/:/selected>内部转账（转出）/);
    await f.save();
    const [entry]=L.importCSV(L.exportCSV(f.saved().entries));
    assert.equal(entry.kind,'transfer');
    assert.equal(entry.type,type);
    assert.equal(entry.category,original.category);
  }
});

test('resolving a collision refreshes peers without silently selecting them',async()=>{
  for(const [field,value] of [['importAmount','11'],['importKind','transfer']]){
    const f=fixture();
    await f.load(file(L.exportCSV([expense('a',1000),expense('b',1000),expense('c',2000)])));
    f.change(2,'importSelect',false);
    f.change(0,field,value);
    assert.equal(f.count(),'确认导入 1 笔');
    await f.click({importFilter:'duplicate'});
    assert.match(f.result(),/没有符合条件/);
    await f.click({feature:'select-safe-import'});
    assert.equal(f.count(),'确认导入 3 笔');
  }
});

test('existing and newly selected recoveries share one limit during bulk selection and edits',async()=>{
  const f=fixture([expense('original',10000),returned('old','original',8000)]);
  await f.load(file(L.exportCSV([returned('large','original',3000),returned('one','original',1500),returned('two','original',800,'reimbursement')])));
  assert.equal(f.count(),'确认导入 1 笔');
  await f.click({feature:'select-safe-import'});
  assert.equal(f.count(),'确认导入 1 笔');
  await f.click({importFilter:'review'});
  assert.match(f.result(),/large/);
  assert.match(f.result(),/two/);
  assert.doesNotMatch(f.result(),/<strong>one<\/strong>/);
  f.change(2,'importSelect',true);
  assert.match(f.$('#imp-selected').textContent,/2 笔原单关联有误/);
  await f.forceDisabledSave();
  assert.equal(f.saved(),undefined);
  f.change(1,'importSelect',false);
  await f.click({importFilter:'all'});
  f.change(1,'importAmount','12');
  await f.click({feature:'select-safe-import'});
  assert.equal(f.count(),'确认导入 2 笔');
  await f.save();
  assert.deepEqual(Array.from(f.saved().entries,e=>e.id),['original','old','one','two']);
  assert.equal(F.remaining(f.saved(),'original'),0);
});

test('a queued import cannot overwrite a changed destination or duplicate a concurrent CSV import',async()=>{
  const text='日期,类型,分类,金额,备注\n2026-06-01,支出,餐饮美食,28,午餐';
  for(const change of ['mode','book','unrelated']){
    let release;
    const writeLock=new Promise(resolve=>{release=resolve;});
    const f=fixture([],{writeLock});
    await f.load(file(text));
    assert.match(f.result(),/通用账单/);
    const save=f.save();
    assert.equal(f.count(),'正在保存…');
    if(change==='mode')f.state.mode='demo';
    if(change==='book')f.reload(L.importCSV(text));
    if(change==='unrelated')f.reload([]);
    release();
    await save;
    if(change==='unrelated')assert.equal(f.saved().entries.length,1);
    else{
      assert.equal(f.saved(),undefined);
      assert.match(f.error(),/切换|更新/);
    }
  }
});

test('a monthly occurrence is blocked both in the saved book and across files, without blocking other rows',async()=>{
  const plan={templateId:'fixed',templateMonth:'2026-05'};
  const current=expense('replacement',3200,plan),old=expense('stale',4200,plan);
  for(const alreadyPosted of [true,false]){
    const f=fixture(alreadyPosted?[current]:[]);
    const files=[file(L.exportCSV([old,expense('manual',1000)]))];
    if(!alreadyPosted)files.unshift(file(L.exportCSV([current])));
    await f.load(files);
    await f.click({importFilter:'duplicate'});
    assert.match(f.result(),/同一固定账单/);
    assert.match(f.result(),/<strong>stale<\/strong>/);
    await f.click({feature:'select-safe-import'});
    await f.save();
    assert.deepEqual(Array.from(f.saved().entries,e=>e.id),['replacement','manual']);
  }
});

test('preview category search follows the linked original, including edits',async()=>{
  const f=fixture();
  await f.load(file(L.exportCSV([expense('purchase',2000),returned('back','purchase',300)])));
  f.change(0,'importCategory','居家生活');
  const query=f.$('#imp-query');
  query.value='居家生活';
  query.emit('input',query);
  assert.match(f.result(),/data-row="0"/);
  assert.match(f.result(),/data-row="1"/);
  query.value='餐饮美食';
  query.emit('input',query);
  assert.match(f.result(),/没有符合条件/);
  await f.save();
  assert.equal(f.saved().entries[1].category,'居家生活');
});

test('switching from the demo preserves pasted statements whether or not the switch succeeds',async()=>{
  for(const switchFails of [false,true]){
    const f=fixture([],{mode:'demo',switchFails});
    f.$('#import-paste').value='日期,类型,分类,金额,备注\n2026-06-01,支出,餐饮美食,28,午餐';
    f.$('#imp-paste-area').open=true;
    await f.click({feature:'own-import'});
    assert.equal(f.state.mode,switchFails?'demo':'own');
    assert.equal(f.$('#imp-paste-area').open,true);
    assert.match(f.$('#import-paste').value,/午餐/);
    if(switchFails)assert.match(f.error(),/切换账本失败/);
  }
});

test('linked refunds and reimbursements use the original category until unlinked or changed to normal',()=>{
  const payment=expense('income',1500,{category:'医疗健康'});
  const f=fixture([payment]);
  const category=f.$('#entry-category'),original=f.$('#entry-related'),kind=f.$('#entry-kind');
  original.id='entry-related';
  kind.id='entry-kind';
  for(const type of ['refund','reimbursement']){
    f.editor.populateEntry(returned('r',payment.id,500,type));
    assert.equal(category.disabled,true);
    original.value='';
    f.document.emit('change',original);
    assert.equal(category.disabled,false);
    original.value=payment.id;
    f.document.emit('change',original);
    assert.equal(category.disabled,true);
    assert.equal(category.value,'医疗健康');
    kind.value='normal';
    f.document.emit('change',kind);
    assert.equal(category.disabled,false);
  }
  f.editor.populateEntry(payment);
  assert.equal(category.disabled,false);
});

test('calendar shows income and recovered payments separately on the same day',()=>{
  const f=fixture([expense('p',3000),returned('refund','p',500),
    expense('salary',123456,{date:'2026-06-01',type:'income',category:'工资薪酬'})]);
  const firstDay=f.editor.views.calendar().split('data-calendar-date="2026-06-01"')[1].split('</button>')[0];
  assert.match(firstDay,/<small>\+5<span> 收回<\/span><\/small>/);
  assert.match(firstDay,/<small>\+1234\.56<span> 收入<\/span><\/small>/);
});

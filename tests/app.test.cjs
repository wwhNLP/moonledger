'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const Ledger=require('../dist/ledger.js');
const script=fs.readFileSync(require.resolve('../dist/app.js'),'utf8');

const book=id=>Ledger.validateBook({entries:id?[{id,date:'2026-01-01',amount:1200,type:'expense',category:'餐饮美食',note:id}]:[]});
const snapshot=(own,demo)=>({version:2,mode:'own',own,demo});

// Drive app.js through its actual event listeners. Only the DOM, browser
// services and chart rendering are simulated. No user storage is accessed.
function fixture(initial,{blocked=false}={}){
  const stored=new Map([['moonledger.v1',JSON.stringify(initial)]]),nodes=new Map();
  const localStorage={
    getItem(key){if(blocked)throw Error('Access denied');return stored.get(key)??null;},
    setItem(key,value){stored.set(key,value);}
  };
  function element(){
    const events=new Map();
    return {
      dataset:{},matches:()=>false,classList:{contains:()=>false,add(){},remove(){}},
      addEventListener:(name,handler)=>events.set(name,handler),
      emit:(name,event)=>events.get(name)(event),
      showModal(){this.open=true;},close(){this.open=false;events.get('close')?.();},
      insertAdjacentHTML(){},click(){},remove(){},focus(){},
      setSelectionRange(start,end){this.selection=[start,end];}
    };
  }
  function $(selector){
    if(!nodes.has(selector))nodes.set(selector,element());
    return nodes.get(selector);
  }
  let renders=0;
  const document={...element(),querySelector:$,querySelectorAll:()=>[],createElement:element,
    body:{appendChild(){}},dispatchEvent(){renders++;}};
  vm.runInNewContext(script,{
    document,localStorage,window:{Ledger,addEventListener(){},scrollTo(){}},
    navigator:{locks:{request:async(name,action)=>action()}},overview:()=>'',transactions:()=>'',
    CustomEvent:class {},Blob,URL:{createObjectURL:()=>'blob:test'},clearTimeout(){},setTimeout(){}
  });
  const click=id=>document.emit('click',{target:{closest:()=>({...element(),id})}});
  async function load(backup){
    await click('data-button');
    const input=$('#import-file');
    input.files=[{name:'backup.json',size:Buffer.byteLength(backup),text:async()=>backup}];
    await input.emit('change',{target:input});
    assert.equal($('#import-error').textContent,'');
    assert.equal($('#import-preview').hidden,false);
    return $('#import-preview').innerHTML;
  }
  async function replace(backup){
    await load(JSON.stringify({app:'moonledger',version:2,...backup}));
    await click('replace-import');
    assert.equal($('#confirm-dialog').open,true);
    await $('#confirm-action').onclick();
    assert.equal($('#confirm-dialog').open,false);
  }
  return {$,document,click,load,replace,renders:()=>renders,read:()=>JSON.parse(stored.get('moonledger.v1'))};
}

test('recovering two damaged books preserves the untouched original until its own confirmation',async()=>{
  const damaged={entries:[{id:'unreadable',note:'保留原文'}],unknown:['原始数据']};
  const f=fixture(snapshot(damaged,{entries:null}));
  assert.match(f.$('#demo-banner').innerHTML,/示例账本无法读取/);
  await f.replace(book('demo'));
  assert.deepEqual(f.read(),snapshot(damaged,book('demo')));
  assert.match(f.$('#demo-banner').innerHTML,/继续恢复我的账本/);
  assert.equal(f.$('#demo-banner').hidden,false);
  await f.replace(book('own'));
  assert.deepEqual(f.read(),snapshot(book('own'),book('demo')));
  assert.equal(f.$('#demo-banner').hidden,true);
});

test('the exported empty book can replace a populated one only after confirmation, with merge disabled',async()=>{
  const empty=fixture(snapshot(book(),book('demo')));
  await empty.click('export-json');
  const original=snapshot(book('own'),book('demo')),f=fixture(original);
  const preview=await f.load(empty.$('#export-content').value);
  assert.match(preview,/空备份/);
  assert.match(preview,/id="merge-import"[^>]*disabled/);
  assert.match(preview,/id="replace-import">/);
  await f.click('replace-import');
  assert.equal(f.$('#confirm-dialog').open,true);
  assert.deepEqual(f.read(),original);
  await f.$('#confirm-action').onclick();
  assert.deepEqual(f.read(),snapshot(book(),book('demo')));
});

test('storage denial explains how to restore access and disables destructive actions',async()=>{
  const original=snapshot(book('own'),book()),f=fixture(original,{blocked:true});
  assert.match(f.$('#demo-banner').innerHTML,/不允许访问本地存储/);
  await f.click('data-button');
  assert.match(f.$('#data-context').textContent,/允许此站点保存数据/);
  assert.equal(f.$('#choose-import').disabled,true);
  assert.equal(f.$('#clear-book').disabled,true);
  assert.deepEqual(f.read(),original);
});

test('Chinese search renders once after composition, without dropping the caret',async()=>{
  const f=fixture(snapshot(book(),book()));
  await f.click('transactions');
  const before=f.renders(),target={id:'search-transactions',value:'can',selectionStart:3,selectionEnd:3};
  f.document.emit('input',{target,isComposing:true});
  assert.equal(f.renders(),before);
  Object.assign(target,{value:'餐',selectionStart:1,selectionEnd:1});
  f.document.emit('compositionend',{target});
  f.document.emit('input',{target,isComposing:false});
  assert.equal(f.renders(),before+1);
  assert.deepEqual(f.$('#search-transactions').selection,[1,1]);
});

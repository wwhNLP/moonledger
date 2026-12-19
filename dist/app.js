'use strict';
const L=window.Ledger;
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',chart:'<path d="M4 3v17h17M8 15v-4m5 4V7m5 8V4"/>',wallet:'<path d="M20 8H5a2 2 0 0 1 0-4h13v4M3 6v13a1 1 0 0 0 1 1h16V8M20 12h-5v4h5"/>',shield:'<path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6L12 3Z"/><path d="m8 11 3 3 5-5"/>',database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 4 16 4 16 0V5M4 12v7c0 4 16 4 16 0v-7"/>',lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/>',chevronDown:'<path d="m6 9 6 6 6-6"/>',chevronLeft:'<path d="m14 6-6 6 6 6"/>',chevronRight:'<path d="m10 6 6 6-6 6"/>',plus:'<path d="M12 5v14M5 12h14"/>',arrowRight:'<path d="M4 12h16m-6-6 6 6-6 6"/>',arrowUp:'<path d="M7 17 17 7M7 7h10v10"/>',arrowDown:'<path d="m7 7 10 10M7 17h10V7"/>',x:'<path d="m6 6 12 12M6 18 18 6"/>',upload:'<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',download:'<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',sparkles:'<path d="m12 3 2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3ZM20 2v4m-2-2h4"/>',leaf:'<path d="M20 3C10 3 3 5 3 12a7 7 0 0 0 7 7c7 0 10-7 10-16ZM3 21 15 9"/>',food:'<path d="M4 3v6c0 3 6 3 6 0V3M7 3v18M17 3c-4 4-4 10 1 10V3Zm1 10v8"/>',home:'<path d="m3 10 9-7 9 7M5 9v12h14V9M10 21v-7h4v7"/>',bag:'<path d="M5 7h14l2 14H3L5 7Zm3 0V6a4 4 0 0 1 8 0v1"/>',car:'<path d="m5 5-2 7v6h18v-6l-2-7H5ZM3 12h18M6 15h2m8 0h2M5 18v3m14-3v3"/>',film:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4m-4 8h4M17 8h4m-4 8h4"/>',heart:'<path d="M20 5c-3-3-6-1-8 1-2-2-5-4-8-1-4 4 1 10 8 15 7-5 12-11 8-15Z"/>',book:'<path d="M12 5v16M12 5C8 2 3 3 3 3v16s5-1 9 2c4-3 9-2 9-2V3s-5-1-9 2Z"/>',briefcase:'<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V3h8v4M3 12c6 4 12 4 18 0M12 11v5"/>',edit:'<path d="m15 4 5 5M4 20l5-1L21 7l-5-5L4 14v6Z"/>',trash:'<path d="M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7m4-7v7"/>',search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',percent:'<path d="M5 19 19 5"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',inbox:'<path d="m7 3-5 11v7h20v-7L17 3H7ZM2 14h6l2 3h4l2-3h6"/>'};
Object.assign(paths,{
  receipt:'<path d="M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21Z"/><path d="M9 8h6m-6 4h4"/>',
  pie:'<path d="M10 3a9 9 0 1 0 11 11H10V3Z"/><path d="M14 2a9 9 0 0 1 8 8h-8Z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 14h.1m4 0h.1m4 0h.1M8 17h.1m4 0h.1"/>',
  tools:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/><path d="M17.5 3v7M14 6.5h7"/>',
  repeat:'<path d="m15 2 4 4-4 4M19 6H8a5 5 0 0 0-5 5m6 11-4-4 4-4m-4 4h11a5 5 0 0 0 5-5"/>',
  settings:'<circle cx="12" cy="12" r="4"/><path d="M4 7l8-5 8 5v10l-8 5-8-5z"/>',
  ledger:'<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 3v18m4-13h4"/>',
  swap:'<path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/>',
  incoming:'<path d="M18 6 6 18M6 7v11h11" stroke-width="2.2"/>',
  outgoing:'<path d="M6 18 18 6M7 6h11v11" stroke-width="2.2"/>',
  rise:'<path d="m3 17 7-7 4 4 7-8m-6 0h6v6" stroke-width="2.2"/>',
  fall:'<path d="m3 7 7 7 4-4 7 8m-6 0h6v-6" stroke-width="2.2"/>',
  wechat:'<path stroke="none" fill="#16b970" d="M12 2C6 2 1 6 1 11c0 3 1.7 5.4 4.5 7L5 22l4.1-2.5c.9.3 2 .4 2.9.4 6 0 11-4 11-9S18 2 12 2Z"/><path stroke="white" stroke-width="2.4" d="M7 10.5 10 14l7-6"/>',
  alipay:'<rect x="1" y="1" width="22" height="22" rx="5" fill="#1689ef" stroke="none"/><path d="M5 7h13m-7-3v6m-5 0h10c-1 5-5 9-9 9s-4-6 1-6c4 0 9 4 15 5" stroke="white" stroke-width="1.55"/>',
  manual:paths.edit,csv:paths.list
});
paths.recurring=paths.calendar;
function icon(name){return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name]||paths.wallet}</svg>`;}
function hydrateIcons(){document.querySelectorAll('[data-icon]').forEach(el=>el.replaceWith(Object.assign(document.createElement('span'),{innerHTML:icon(el.dataset.icon)})));}
const fmt=n=>(n/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const compact=n=>(n/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
const monthLabel=m=>`${m.slice(0,4)} 年 ${Number(m.slice(5))} 月`;
const STORAGE='moonledger.v1';
let storageProblem='', initialized=false, recoveryMode='', recoverySnapshot;
const unavailableNotice='浏览器不允许访问本地存储。请允许此站点保存数据，然后刷新页面。';
function readStorage(){
  try{return localStorage.getItem(STORAGE);}
  catch{throw Error(unavailableNotice);}
}
const emptyBook=()=>L.validateBook({entries:[],budgets:{}});
function readInitialBooks(){
  const books={mode:'demo',own:emptyBook(),demo:L.validateBook(L.demoBook())};
  try {
    const raw=readStorage();
    if(raw===null)return books;
    recoverySnapshot=raw;
    initialized=true;
    const parsed=JSON.parse(raw);
    if(![1,2].includes(parsed.version))throw Error('版本不支持');
    books.mode=parsed.mode==='own'?'own':'demo';
    for(const key of ['own','demo']){
      try {books[key]=L.restoreBook(parsed[key]);}
      catch {
        recoveryMode=key;
        storageProblem=(key==='demo'?'示例账本':'我的账本')+'无法读取，保存已暂停。请导出原始数据，再恢复此账本。';
      }
    }
    if(recoveryMode)books.mode=recoveryMode;
    else recoverySnapshot=undefined;
  } catch(error) {
    storageProblem=error.message===unavailableNotice?unavailableNotice:'本地账本无法读取，保存已暂停。请先导出原始数据，再恢复备份。';
  }
  return books;
}
const state={...readInitialBooks(),month:L.monthNow(),view:'overview',filter:'all',search:'',category:'all',source:'all',date:'',through:'',page:1};
const book=()=>state[state.mode];
const removedNotice='本地账本已在另一个页面移除。请先导出当前账本，然后刷新。';
function storedBooks(){
  const raw=readStorage();
  if(raw===null){
    if(initialized)throw Error(removedNotice);
    return {own:state.own,demo:state.demo};
  }
  const parsed=JSON.parse(raw);
  if(![1,2].includes(parsed.version))throw Error('本地账本版本不支持，请先导出备份。');
  return {own:L.restoreBook(parsed.own),demo:L.restoreBook(parsed.demo)};
}
function storageLock(action){
  if(!navigator.locks?.request)return Promise.reject(Error('当前浏览器不支持安全保存，请使用新版 Chrome、Edge 或 Safari。'));
  return navigator.locks.request('moonledger:write',action);
}
function saveBooks(mode,books){
  localStorage.setItem(STORAGE,JSON.stringify({version:2,mode,...books}));
  initialized=true;
  Object.assign(state,books,{mode});
  $('#save-status').textContent='已保存到当前浏览器';
}
async function commit(next,message,options={}){
  const recovering=options.recoverRaw!==undefined;
  if(storageProblem&&!recovering){toast(storageProblem);return false;}
  const mode=state.mode,base=options.expectedBook||book();
  try {
    return await storageLock(()=>{
      if(state.mode!==mode||options.expectedMode&&mode!==options.expectedMode)throw Error('账本已切换，请重新核对。');
      let latest;
      if(recovering){
        if(readStorage()!==options.recoverRaw)throw Error('原始数据已变化，请重新检查后恢复。');
        latest={own:state.own,demo:state.demo};
        if (options.recoverRaw) {
          const other=mode==='demo'?'own':'demo';
          let snapshot;
          try { snapshot=JSON.parse(options.recoverRaw); } catch { /* An unreadable file was downloaded before recovery. */ }
          if (snapshot && Object.hasOwn(snapshot, other)) {
            try { latest[other]=L.restoreBook(snapshot[other]); }
            catch {
              // Repair one book at a time. Keep the other payload intact and
              // block normal writes until its own replacement is confirmed.
              if(!options.replace||JSON.stringify(book())!==JSON.stringify(base))throw Error('账本已变化，请重新核对。');
              const restored=L.validateBook(next);
              const repaired=JSON.stringify({...snapshot,version:2,mode:other,[mode]:restored});
              localStorage.setItem(STORAGE,repaired);
              recoverySnapshot=repaired;
              initialized=true;
              state[mode]=restored;
              state.mode=recoveryMode=other;
              storageProblem='已恢复一个账本。请继续恢复'+(other==='own'?'我的账本':'示例账本')+'，完成前保存仍暂停。';
              render();
              toast(storageProblem);
              return true;
            }
          }
        }
      } else latest=storedBooks();
      if(options.expectedEntry&&JSON.stringify(latest[mode].entries.find(e=>e.id===options.expectedEntry.id))!==JSON.stringify(options.expectedEntry)){
        throw Error('这笔账单已在另一个页面修改或删除，请关闭表单并重新核对。');
      }
      if(options.replace&&JSON.stringify(latest[mode])!==JSON.stringify(base))throw Error('账本已在其他页面更改，请重新核对后再替换或清空。');
      latest[mode]=options.replace?L.validateBook(next):L.mergeChanges(base,next,latest[mode]);
      saveBooks(mode,latest);
      if(recovering){storageProblem='';recoveryMode='';recoverySnapshot=undefined;}
      render();
      if(message)toast(message);
      return true;
    });
  } catch(e) {
    const error=e.name==='QuotaExceededError'?'存储空间不足，请导出备份后整理账本。':e.message||'保存失败，请先导出备份。';
    const open=document.querySelector('dialog[open] .form-error');
    if(open)open.textContent=error;
    if($('#confirm-dialog').open)$('#confirm-message').textContent=error;
    toast(error);
    return false;
  }
}
let toastTimer;
function toast(message){$('#toast').textContent=message;$('#toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),5000);}
const catIcon=name=>({'餐饮美食':'food','居家生活':'home','购物消费':'bag','交通出行':'car','休闲娱乐':'film','医疗健康':'heart','学习成长':'book','工资薪酬':'briefcase','兼职收入':'briefcase'})[name]||'wallet';
const titles={overview:['收支概览'],transactions:['账单明细'],analysis:['消费分析'],budget:['月度预算']};
function render(){
  const demo=state.mode==='demo', name=demo?'示例账本':'我的账本';
  $('#page-title').textContent=titles[state.view][0];
  $('#month-label').textContent=state.month.slice(0,4)+'年'+Number(state.month.slice(5))+'月';
  $('#book-switch').innerHTML=icon('ledger')+'<span>'+name+'</span>'+icon('swap');
  $('#mobile-switch').innerHTML=name+icon('swap');
  $('#book-switch').title=demo?'切换到我的账本':'切换到示例账本';
  $('#start-own').hidden=!demo||!!storageProblem;
  const conflicts=book().entries.filter(e=>e.legacySourceId);
  $('#demo-banner').hidden=!storageProblem&&!conflicts.length;
  if(storageProblem){
    $('#demo-banner').innerHTML=esc(storageProblem)+' <button class="text-button" data-action="data-button">数据恢复</button>';
    $('#save-status').textContent='本地数据读取失败，保存已暂停';
  }else if(conflicts.length){
    $('#demo-banner').innerHTML=`旧账本有 ${conflicts.length} 笔交易的编号去掉空格后与其他记录相同。所有记录均已保留，请核对是否重复。
      <button class="text-button" data-action="check-legacy">核对首笔</button>`;
  }
  document.querySelectorAll('nav [data-view]').forEach(b=>{
    const active=b.dataset.view===state.view;
    b.classList.toggle('active',active);
    if(active)b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  });
  let content;
  switch(state.view) {
    case 'overview': content=overview();break;
    case 'transactions': content=transactions(true);break;
    case 'analysis': content=analysis();break;
    default: content=window.MoonFeaturesUI.views[state.view]();
  }
  $('#view-content').innerHTML=content;
  $('#previous-month').disabled=state.month==='1900-01';
  $('#next-month').disabled=state.month==='2100-12';
  document.dispatchEvent(new CustomEvent('ledger:render'));
}
hydrateIcons();
render();

function setView(view,filters={}){
  if(!Object.hasOwn(titles,view))return;
  Object.assign(state,{view,filter:'all',search:'',category:'all',source:'all',date:'',through:'',page:1},filters);
  render();
  window.scrollTo({top:0,behavior:'instant'});
}
function setMonth(month){
  if(!L.validMonth(month)){toast('请选择 1900—2100 年的有效月份。');return;}
  if(state.month!==month)Object.assign(state,{month,date:'',through:'',page:1});
  render();
}
let switching=false;
async function setMode(mode){
  if(switching||mode===state.mode)return;
  switching=true;
  try {
    if(storageProblem)state.mode=mode;
    else await storageLock(()=>saveBooks(mode,storedBooks()));
    if($('#data-dialog').open)$('#data-dialog').close();
    Object.assign(state,{search:'',date:'',through:'',source:'all',category:'all',filter:'all',page:1});
    render();
    toast(mode==='own'?'已切换到我的账本，示例数据不会混入。':'已切换到示例账本');
  }catch(e){toast(e.message||'切换失败，请先导出备份。');}
  finally{switching=false;}
}
function populateCategories(type,selected){$('#entry-category').innerHTML=L.categories[window.MoonFeaturesUI?.entryCategoryType(type)||type].map(c=>`<option ${c===selected?'selected':''}>${c}</option>`).join('');}
let entryBase=null;
function openEntry(id){if(entrySaving)return;const entry=id?book().entries.find(e=>e.id===id):null;if(id&&!entry)return;entryBase={mode:state.mode,entry:entry?{...entry}:null};$('#entry-form').reset();$('#entry-error').textContent='';$('#entry-id').value=entry?.id||'';$('#entry-title').textContent=(entry?'编辑账单':'记一笔')+(state.mode==='demo'?' · 示例账本':'');$('#entry-amount').value=entry?(entry.amount/100).toFixed(2):'';$('#entry-date').value=entry?.date||(state.month===L.monthNow()?L.localDate():`${state.month}-01`);$('#entry-note').value=entry?.note||'';window.MoonFeaturesUI?.populateEntry(entry);const type=entry?.type||'expense';$(`#entry-form input[name="type"][value="${type}"]`).checked=true;populateCategories(type,entry?.category);$('#entry-dialog').showModal();$('#entry-amount').focus();}
function showConfirm(title,message,label,action){$('#confirm-title').textContent=title;$('#confirm-message').textContent=message;$('#confirm-action').textContent=label;$('#confirm-action').onclick=async()=>{$('#confirm-action').disabled=true;try{const result=await action();if(result!==false)$('#confirm-dialog').close();}finally{$('#confirm-action').disabled=false;}};$('#confirm-dialog').showModal();}
function download(name,content,type){const blob=new Blob([content],{type}),url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function exportFallback(name,content){$('#export-fallback').hidden=false;$('#export-filename').textContent=name;$('#export-content').value=content;}
function exportJSON(){const name=`月见-${state.mode==='demo'?'示例':'我的账本'}-${L.localDate()}.json`,content=JSON.stringify({app:'moonledger',version:2,exportedAt:new Date().toISOString(),...book()});download(name,content,'application/json;charset=utf-8');exportFallback(name,content);toast('备份已生成；如果下载未开始，可使用备用保存方式。');}
function exportCSV(){const name=`月见-${state.mode==='demo'?'示例-':''}${state.month}.csv`,content=L.exportCSV(L.forMonth(book(),state.month).sort((a,b)=>b.date.localeCompare(a.date)));download(name,content,'text/csv;charset=utf-8');if(!$('#data-dialog').open)openData();exportFallback(name,content);toast('CSV 已生成；如果下载未开始，可使用备用保存方式。');}
let pendingImport=null;
function openData(){
  pendingImport=null;
  $('#export-fallback').hidden=true;
  $('#export-content').value='';
  $('#import-preview').hidden=true;
  $('#import-error').textContent='';
  $('#import-file').value='';
  const unavailable=storageProblem===unavailableNotice||storageProblem===removedNotice;
  $('#choose-import').disabled=unavailable;
  $('#clear-book').disabled=!!storageProblem;
  $('#data-context').textContent=storageProblem||`当前是${state.mode==='demo'?'「示例账本」':'「我的账本」'}，共 ${book().entries.length} 笔账单。导入和导出只影响当前账本。`;
  if(storageProblem&&!unavailable)$('#data-context').insertAdjacentHTML('beforeend',' <button class="text-button" id="export-raw">导出原始数据</button>');
  $('#data-dialog').showModal();
}
async function mergeImport(){if(!pendingImport)return false;if(storageProblem){$('#import-error').textContent='当前原始数据损坏，请选择完整 JSON 备份并使用替换恢复。';return false;}try{const result=window.MoonFeatures.mergeBackup(book(),pendingImport);if(await commit(result.next,`已导入 ${result.added} 笔，跳过 ${result.skipped} 笔重复记录，并合并模板与预算。`)){$('#data-dialog').close();pendingImport=null;return true;}}catch(error){$('#import-error').textContent=error.message;}return false;}
document.addEventListener('click',async event=>{
  const button=event.target.closest('button,a.brand');if(!button)return;
  if(button.classList.contains('close-dialog'))return button.closest('dialog').close();
  if(switching)return;
  if(button.matches('a.brand')){event.preventDefault();return setView('overview');}
  if(button.dataset.view)return setView(button.dataset.view);
  if(button.dataset.filter){state.filter=button.dataset.filter;state.page=1;render();return;}
  if(button.dataset.edit)return openEntry(button.dataset.edit);
  if(button.dataset.delete){const entry=book().entries.find(e=>e.id===button.dataset.delete);if(!entry)return;return showConfirm('删除这笔账单？',`${entry.date} · ${entry.note||entry.category} · ¥${fmt(entry.amount)}。删除后统计将同步更新。`,'删除账单',async()=>{const mode=state.mode;const next={...book(),entries:book().entries.filter(e=>e.id!==entry.id)};if(!await commit(next,'账单已删除',{expectedEntry:entry}))return false;$('#toast').innerHTML='账单已删除 <button id="undo-delete" class="text-button" style="color:#d8edac;margin-left:14px">撤销</button>';$('#undo-delete').onclick=()=>{if(state.mode!==mode)return toast('请切回删除时的账本后再撤销。');if(!book().entries.some(e=>e.id===entry.id))commit({...book(),entries:[...book().entries,entry]},'账单已恢复');};clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('visible'),12000);return true;});}
  if(button.dataset.category){return setView('transactions',{category:button.dataset.category,filter:'net'});}
  if(button.dataset.page){state.page=Number(button.dataset.page);render();return;}
  const action=button.dataset.action||button.id;
  if(['overview','transactions','analysis','budget'].includes(action))return setView(action);
  if(action==='add'||action==='add-button')return openEntry();
  if(action==='previous-month')return setMonth(L.shiftMonth(state.month,-1));
  if(action==='next-month')return setMonth(L.shiftMonth(state.month,1));
  if(action==='start-own')return setMode('own');
  if(action==='book-switch')return setMode(state.mode==='demo'?'own':'demo');
  if(action==='data-button')return openData();
  if(action==='check-legacy'){
    const first=book().entries.find(e=>e.legacySourceId);
    if(first){
      state.month=first.date.slice(0,7);
      setView('transactions',{search:first.legacySourceId.trim()});
    }
    return;
  }
  if(action==='copy-export'){navigator.clipboard?.writeText($('#export-content').value).then(()=>toast('文件内容已复制')).catch(()=>{$('#export-content').select();toast('请按 Ctrl+C 或 ⌘C 复制选中内容。');});if(!navigator.clipboard){$('#export-content').select();toast('请按 Ctrl+C 或 ⌘C 复制选中内容。');}return;}
  if(action==='export-json')return exportJSON();
  if(action==='export-csv')return exportCSV();
  if(action==='choose-import')return $('#import-file').click();
  if(action==='download-template'){const sample={date:`${state.month}-01`,type:'expense',category:'餐饮美食',amount:2800,note:'午餐'};download('月见-账单导入模板.csv',L.exportCSV([sample]),'text/csv;charset=utf-8');return;}
  if(action==='merge-import')return mergeImport();
  if(action==='replace-import'||action==='clear-book'){
    const replace=action==='replace-import', expectedMode=state.mode, expectedBook=book();
    if(replace&&!pendingImport)return;
    if(storageProblem&&(!replace||recoveryMode&&recoveryMode!==expectedMode)){
      $('#import-error').textContent='请先切换到需要恢复的账本，再使用备份替换。';
      return;
    }
    const incoming=replace?pendingImport:emptyBook();
    if(storageProblem&&recoverySnapshot==null){
      $('#import-error').textContent=storageProblem;
      return;
    }
    const recoverRaw=storageProblem?recoverySnapshot:undefined;
    const target=expectedMode==='demo'?'示例账本':'我的账本';
    const label=replace?'替换':'清空';
    return showConfirm(`确定${label}「${target}」？`,`当前 ${expectedBook.entries.length} 笔记录、预算和模板将被${label}。建议先导出完整备份。`,'确认'+label,async()=>{
      if(recoverRaw)download('月见-恢复前原始数据.txt',recoverRaw,'text/plain;charset=utf-8');
      const ok=await commit(incoming,replace?'账本已从备份恢复':'当前账本已清空',{replace:true,recoverRaw,expectedMode,expectedBook});
      if(ok){$('#data-dialog').close();pendingImport=null;}
      else $('#confirm-message').textContent=$('#toast').textContent;
      return ok;
    });
  }
  if(action==='export-raw'){
    try{
      const raw=readStorage();
      if(raw!==null)download('月见-原始数据恢复.txt',raw,'text/plain;charset=utf-8');
      else $('#import-error').textContent='本地存储中没有原始数据。';
    }catch(error){$('#import-error').textContent=error.message;}
    return;
  }
});
document.addEventListener('change',event=>{
  if(event.target.name==='type')populateCategories(event.target.value);
  if(event.target.id==='category-filter'){state.category=event.target.value;state.page=1;render();}
});
function updateTransactionSearch(event){
  const input=event.target;
  if(input.id!=='search-transactions'||event.isComposing||state.search===input.value)return;
  state.search=input.value;
  state.page=1;
  const {selectionStart,selectionEnd}=input;
  render();
  $('#search-transactions').focus();
  $('#search-transactions').setSelectionRange(selectionStart,selectionEnd);
}
document.addEventListener('input',updateTransactionSearch);
document.addEventListener('compositionend',updateTransactionSearch);
let entrySaving=false;
$('#entry-form').addEventListener('submit',async event=>{event.preventDefault();if(entrySaving)return;entrySaving=true;$('#entry-form button[type="submit"]').disabled=true;try{if(state.mode!==entryBase?.mode)throw Error('账本已切换，请重新打开记账表单。');const id=$('#entry-id').value,type=$('#entry-form input[name="type"]:checked').value;const entry=L.validateEntry({...entryBase.entry,...(window.MoonFeaturesUI?.entryExtras()||{}),id:id||L.uid(),type,amount:L.cents($('#entry-amount').value),date:$('#entry-date').value,category:$('#entry-category').value,note:$('#entry-note').value.trim()});const entries=id?book().entries.map(e=>e.id===id?entry:e):[...book().entries,entry];if(await commit({...book(),entries},id?'账单已更新':'账单已保存',{expectedEntry:entryBase.entry})){$('#entry-dialog').close();setMonth(entry.date.slice(0,7));}}catch(e){$('#entry-error').textContent=e.message;}finally{entrySaving=false;$('#entry-form button[type="submit"]').disabled=false;}});
let readVersion=0;
$('#data-dialog').addEventListener('close',()=>{readVersion++;pendingImport=null;});
$('#import-file').addEventListener('change',async event=>{
  const file=event.target.files[0], version=++readVersion;
  if(!file)return;
  pendingImport=null;
  $('#import-error').textContent='';
  $('#import-preview').hidden=true;
  try{
    if(!/\.json$/i.test(file.name)){
      window.MoonFeaturesUI.openImport();
      await window.MoonFeaturesUI.handleImportFile(file);
      return;
    }
    if(file.size>32*1024*1024)throw Error('文件过大，请选择 32 MB 以内的备份。');
    const content=await file.text();
    if(version!==readVersion)return;
    const raw=JSON.parse(content);
    if(raw.app!=='moonledger'||![1,2].includes(raw.version))throw Error('不是受支持的月见备份。');
    const b=L.restoreBook(raw);
    const empty=!b.entries.length&&!Object.keys(b.budgets).length&&!Object.keys(b.categoryBudgets).length&&!b.recurring.length&&!b.ignoredDuplicates.length;
    pendingImport=b;
    $('#import-preview').innerHTML=`<strong>读取成功 · ${b.entries.length} 笔账单 · ${b.recurring.length} 个固定模板 · ${Object.keys(b.budgets).length} 个月预算</strong>
      ${b.entries.some(e=>e.legacySourceId)?'<p>部分交易编号仅空格不同，恢复后请核对重复记录。</p>':''}
      <p>${empty?'这是一份空备份，替换会清空当前账本的账单、预算和模板。':'合并会核对编号和平台交易，保留已有设置。请另行核对手记和平台流水是否重叠。'}</p>
      <button class="button primary" id="merge-import" ${empty||storageProblem?'disabled':''}>合并导入</button>
      <button class="button secondary" id="replace-import">替换当前账本</button>`;
    $('#import-preview').hidden=false;
  }catch(error){
    if(version!==readVersion)return;
    pendingImport=null;
    $('#import-error').textContent=error instanceof SyntaxError?'JSON 文件格式不正确，请使用完整备份文件。':error.message;
  }finally{if(version===readVersion)event.target.value='';}
});
window.addEventListener('storage',event=>{
  if(event.key!==null&&event.key!==STORAGE)return;
  try{
    if(event.storageArea!==localStorage)return;
    recoverySnapshot=readStorage();
    if(recoverySnapshot===null){
      storageProblem=removedNotice;
      recoveryMode='';
    }else{
      Object.assign(state,storedBooks());
      initialized=true;
      storageProblem='';
      recoveryMode='';
      recoverySnapshot=undefined;
      $('#save-status').textContent='已保存到当前浏览器';
    }
  }catch(error){
    storageProblem=error.message===unavailableNotice||error.name==='SecurityError'?unavailableNotice:'检测到无效的外部账本数据，已暂停保存。请先导出备份再刷新。';
  }
  render();
  toast(storageProblem||'账本已与另一个页面同步');
});
// Optional browser-agent integration uses exactly the same month selector and state.
if(document.modelContext?.registerTool){const controller=new AbortController();const tools=[{name:'get_monthly_summary',title:'读取月度收支',description:'Read income, expense, balance and budget for a calendar month in the currently selected ledger. Does not change data.',inputSchema:{type:'object',properties:{month:{type:'string',description:'YYYY-MM'}},required:['month'],additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:false},execute(input){if(!L.validMonth(input?.month))throw Error('Invalid month. Use YYYY-MM within 1900–2100.');return{mode:state.mode,month:input.month,currency:'CNY',unit:'cents',...L.summarize(book(),input.month),budget:book().budgets[input.month]||null};}},{name:'navigate_to_month',title:'查看指定月份',description:'Navigate the visible dashboard to a calendar month without modifying ledger records.',inputSchema:{type:'object',properties:{month:{type:'string'}},required:['month'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:false},execute(input){if(!L.validMonth(input?.month))throw Error('Invalid month. Use YYYY-MM within 1900–2100.');setMonth(input.month);return{month:state.month,view:state.view};}}];for(const tool of tools){try{Promise.resolve(document.modelContext.registerTool(tool,{signal:controller.signal})).catch(()=>{});}catch(e){/* Feature support is optional; the visible interface remains available. */}}window.addEventListener('pagehide',()=>controller.abort(),{once:true});}

(function(root){
  'use strict';
  const categories={expense:['餐饮美食','居家生活','购物消费','交通出行','休闲娱乐','医疗健康','学习成长','其他支出'],income:['工资薪酬','兼职收入','投资收益','其他收入']};
  const colors=['#ff9a60','#7060e5','#4ac4af','#62a8f8','#e78cb7','#e58080','#d5a542','#aab1cb'];
  const pad=n=>String(n).padStart(2,'0');
  const localDate=(d=new Date())=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const monthNow=()=>localDate().slice(0,7);
  function shiftMonth(month,offset){const [y,m]=month.split('-').map(Number);const d=new Date(y,m-1+offset,1);return `${d.getFullYear()}-${pad(d.getMonth()+1)}`;}
  function validMonth(month){return typeof month==='string'&&/^(19\d{2}|20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(month);}
  function validDate(date){if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!validMonth(date.slice(0,7)))return false;const [y,m,d]=date.split('-').map(Number);return d>0&&d<=new Date(y,m,0).getDate();}
  function cents(value){if(!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(String(value)))throw Error('金额须为大于 0、最多两位小数的数字。');const n=Math.round(Number(value)*100);if(n<=0)throw Error('金额须大于 0。');return n;}
  function validateEntry(raw){
    if(!raw||typeof raw!=='object')throw Error('账单格式不正确。');
    if(!validDate(raw.date))throw Error('请填写有效日期（1900—2100 年）。');
    if(!['income','expense'].includes(raw.type))throw Error('类型须为收入或支出。');
    const kind=raw.kind===undefined?'normal':raw.kind,recovery=['refund','reimbursement'].includes(kind);
    if(!['normal','refund','reimbursement','transfer'].includes(kind))throw Error('账单性质无效。');
    if(recovery&&raw.type!=='income')throw Error('退款或报销到账须为收款。');
    if(!categories[recovery?'expense':raw.type].includes(raw.category))throw Error(`未知分类「${String(raw.category).slice(0,30)}」，请使用标准分类。`);
    if(!Number.isSafeInteger(raw.amount)||raw.amount<=0||raw.amount>99999999999)throw Error('金额无效，最多支持 999,999,999.99 元。');
    if(typeof raw.note!=='string'||raw.note.length>100)throw Error('备注最多 100 字。');
    if(raw.id!==undefined&&raw.id!==null&&(typeof raw.id!=='string'||raw.id.length>100))throw Error('账单编号格式不正确。');
    const entry={id:raw.id||uid(),date:raw.date,type:raw.type,category:raw.category,amount:raw.amount,note:raw.note};
    if(kind!=='normal')entry.kind=kind;
    if(raw.relatedId){if(!recovery||typeof raw.relatedId!=='string'||raw.relatedId.length>100)throw Error('关联账单无效。');entry.relatedId=raw.relatedId;}
    if(raw.pendingReimbursement!==undefined&&typeof raw.pendingReimbursement!=='boolean')throw Error('待报销标志格式不正确。');
    if(!raw.source&&(raw.sourceId||raw.sourceEvent))throw Error('缺少账单来源，无法校验重复记录。');
    if(raw.pendingReimbursement){if(raw.type!=='expense'||kind!=='normal')throw Error('仅普通支出可标记待报销。');entry.pendingReimbursement=true;}
    if(raw.source){if(!['wechat','alipay','csv'].includes(raw.source)||typeof raw.sourceId!=='string'||raw.sourceId.length>200)throw Error('账单来源无效。');entry.source=raw.source;entry.sourceId=['/','-','—','无'].includes(raw.sourceId.trim())?'':raw.sourceId.trim();entry.sourceEvent=raw.sourceEvent||(kind==='refund'?`refund:${raw.date}:${raw.amount}`:'payment');if(typeof entry.sourceEvent!=='string'||entry.sourceEvent.length>100||!/^payment$|^refund:[\d T:./-]+$/.test(entry.sourceEvent))throw Error('原始交易事件编号无效。');}
    if(raw.legacySourceId!==undefined){
      const previous=raw.legacySourceId;
      if(!entry.source||raw.sourceId!==''||typeof previous!=='string'||previous.length>200||
          previous.trim()===previous||['','/','-','—','无'].includes(previous.trim())){
        throw Error('旧版来源编号无效，请核对原始备份。');
      }
      entry.legacySourceId=previous;
    }
    if(raw.paymentId!==undefined){
      const order=raw.paymentId;
      if(!['wechat','alipay'].includes(entry.source)||entry.sourceEvent!=='refund:0'||!(entry.sourceId||entry.legacySourceId)||
          typeof order!=='string'||order.length>200||['','/','-','—','无'].includes(order.trim())){
        throw Error('退款对应的原交易号无效。');
      }
      entry.paymentId=order.trim();
    }
    if(raw.templateId){if(typeof raw.templateId!=='string'||raw.templateId.length>100||!validMonth(raw.templateMonth))throw Error('固定账单来源无效。');entry.templateId=raw.templateId;entry.templateMonth=raw.templateMonth;}
    return entry;
  }
  function uid(){return globalThis.crypto?.randomUUID?.()||`entry-${Date.now()}-${Math.random().toString(36).slice(2)}`;}
  const sourceKey=(e,id=e.sourceId)=>JSON.stringify([e.source,id,e.sourceEvent]);
  function restoreBook(raw){
    // Older books allowed "001" and " 001 " as separate platform events.
    // Migrate only those collisions. An exact repeat was never a valid book.
    if(!Array.isArray(raw?.entries)||raw.entries.length>50000||
        !raw.entries.some(e=>typeof e?.sourceId==='string'&&e.sourceId!==e.sourceId.trim()))return validateBook(raw);
    const entries=raw.entries.map(validateEntry),seen=new Set(),owners=new Map();
    for(const [i,e] of entries.entries()){
      if(!e.sourceId)continue;
      const original=raw.entries[i].sourceId,oldKey=sourceKey(e,original),key=sourceKey(e);
      if(seen.has(oldKey))throw Error('同一平台交易已经入账，已阻止重复保存。');
      seen.add(oldKey);
      if(!owners.has(key)){owners.set(key,i);continue;}
      // Prefer the originally unpadded ID as the canonical match for re-imports.
      const conflict=original===e.sourceId?owners.get(key):i;
      if(conflict!==i)owners.set(key,i);
      entries[conflict].legacySourceId=raw.entries[conflict].sourceId;
      entries[conflict].sourceId='';
    }
    return validateBook({...raw,entries});
  }
  function validateBook(raw){
    if(!raw||!Array.isArray(raw.entries)||raw.entries.length>50000)throw Error('备份必须包含有效账单，最多 50,000 笔。');
    const entries=raw.entries.map(validateEntry),byId=new Map(entries.map(e=>[e.id,e]));
    if(byId.size!==entries.length)throw Error('备份中存在重复账单编号。');
    const returned=new Map(),occurrences=new Set(),sources=new Set();
    for(const e of entries){
      if(e.sourceId||e.legacySourceId){
        const key=sourceKey(e,e.sourceId||e.legacySourceId);
        if(sources.has(key))throw Error('同一平台交易已经入账，已阻止重复保存。');
        sources.add(key);
      }
      if(e.relatedId){const original=byId.get(e.relatedId);if(!original||original.type!=='expense'||original.kind)throw Error('关联的原支出不存在，或不是普通支出。请先处理关联的退款或报销记录。');if(e.date<original.date)throw Error('到账日期不能早于原支出。');e.category=original.category;returned.set(original.id,(returned.get(original.id)||0)+e.amount);if(returned.get(original.id)>original.amount)throw Error('退款与报销合计不能超过原支出金额。');}
      if(e.templateId){const key=JSON.stringify([e.templateId,e.templateMonth]);if(occurrences.has(key))throw Error('这个月的固定账单已经入账，请刷新后查看。');occurrences.add(key);}
    }
    // Keep blocking a repeated import even after the user removes the original.
    for(const e of entries){
      if(!e.legacySourceId)continue;
      const id=e.legacySourceId.trim(),key=sourceKey(e,id);
      if(!sources.has(key)){
        e.sourceId=id;
        delete e.legacySourceId;
        sources.add(key);
      }
    }
    const budgets={};
    if(raw.budgets!==undefined&&raw.budgets!==null){if(typeof raw.budgets!=='object'||Array.isArray(raw.budgets))throw Error('预算格式不正确。');for(const [month,amount]of Object.entries(raw.budgets)){if(!validMonth(month)||!Number.isSafeInteger(amount)||amount<0||amount>99999999999)throw Error('预算月份或金额无效。');budgets[month]=amount;}}
    const categoryBudgets={};
    if(raw.categoryBudgets!==undefined&&raw.categoryBudgets!==null){if(typeof raw.categoryBudgets!=='object'||Array.isArray(raw.categoryBudgets))throw Error('分类预算格式不正确。');for(const [month,values]of Object.entries(raw.categoryBudgets)){if(!validMonth(month)||!values||typeof values!=='object'||Array.isArray(values))throw Error('分类预算月份无效。');categoryBudgets[month]={};for(const [cat,amount]of Object.entries(values)){if(!categories.expense.includes(cat)||!Number.isSafeInteger(amount)||amount<0||amount>99999999999)throw Error('分类预算金额或分类无效。');if(amount)categoryBudgets[month][cat]=amount;}}}
    if(raw.recurring!==undefined&&raw.recurring!==null&&(!Array.isArray(raw.recurring)||raw.recurring.length>500))throw Error('固定账单模板最多 500 个。');
    const recurring=(raw.recurring||[]).map(validateTemplate);
    if(new Set(recurring.map(t=>t.id)).size!==recurring.length)throw Error('固定账单模板编号重复。');
    if(raw.ignoredDuplicates!==undefined&&raw.ignoredDuplicates!==null&&(!Array.isArray(raw.ignoredDuplicates)||raw.ignoredDuplicates.length>5000||raw.ignoredDuplicates.some(s=>typeof s!=='string'||s.length>1200)))throw Error('重复账单确认记录无效。');
    return {entries,budgets,categoryBudgets,recurring,ignoredDuplicates:[...new Set(raw.ignoredDuplicates||[])]};
  }
  function validateTemplate(raw){
    if(!raw||typeof raw!=='object'||typeof raw.id!=='string'||!raw.id||raw.id.length>100||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>60)throw Error('请填写有效的固定账单名称。');
    if(!validMonth(raw.startMonth))throw Error('固定账单开始月份无效。');
    const entry=validateEntry({id:raw.id,date:`${raw.startMonth}-01`,type:raw.type,category:raw.category,amount:raw.amount,note:raw.name});
    if(!Number.isInteger(raw.day)||raw.day<1||raw.day>31||typeof raw.active!=='boolean')throw Error('每月日期须为 1—31 日。');
    if(raw.endMonth&&(!validMonth(raw.endMonth)||raw.endMonth<raw.startMonth))throw Error('结束月份不能早于开始月份。');
    return {id:entry.id,name:raw.name.trim(),type:entry.type,category:entry.category,amount:entry.amount,day:raw.day,startMonth:raw.startMonth,endMonth:raw.endMonth||'',active:raw.active};
  }
  const forMonth=(book,month)=>book.entries.filter(e=>e.date.slice(0,7)===month);
  function accountingEntries(book,rows=book.entries){
    // Keep cross-month links while indexing only the originals used by this view.
    const originals=new Map();
    for(const row of rows)if(row.relatedId)originals.set(row.relatedId,null);
    if(originals.size){
      for(const e of book.entries)if(originals.has(e.id))originals.set(e.id,e.category);
    }
    return rows.filter(e=>e.kind!=='transfer').map(e=>['refund','reimbursement'].includes(e.kind)?
      {...e,type:'expense',category:originals.get(e.relatedId)||e.category,amount:-e.amount}:e);
  }
  function summarize(book,month){
    const rows=forMonth(book,month),entries=accountingEntries(book,rows);
    const income=entries.filter(e=>e.type==='income').reduce((a,e)=>a+e.amount,0);
    const expense=entries.filter(e=>e.type==='expense').reduce((a,e)=>a+e.amount,0);
    return{income,expense,balance:income-expense,rate:income?((income-expense)/income*100):null,count:rows.length};
  }
  function breakdown(book,month){
    const rows=accountingEntries(book,forMonth(book,month)).filter(e=>e.type==='expense');
    const result=categories.expense.map((name,i)=>({name,amount:rows.filter(e=>e.category===name).reduce((a,e)=>a+e.amount,0),color:colors[i]})).filter(c=>c.amount!==0).sort((a,b)=>b.amount-a.amount);
    const positive=result.reduce((a,c)=>a+Math.max(c.amount,0),0);
    return result.map(c=>({...c,percent:positive?Math.max(c.amount,0)/positive*100:0}));
  }
  function demoBook(month=monthNow()) {
    const entries=[], budgets={};
    const lastDay=month===monthNow()?Number(localDate().slice(-2)):28;
    for(let i=0;i<6;i++){
      const mo=shiftMonth(month,i-5);
      if(!validMonth(mo))continue;
      budgets[mo]=1200000;
      const add=(day,category,amount,note,source)=>{
        const id=`demo-${mo}-${entries.length}`;
        const date=mo+'-'+pad(i===5?Math.min(lastDay,day):day);
        const type=categories.income.includes(category)?'income':'expense';
        const origin=source?{source,sourceId:id,sourceEvent:'payment'}:{};
        entries.push({id,date,category,type,amount:Math.round(amount*100),note,...origin});
      };
      add(1,'居家生活',2850,'房租');
      add(2,'购物消费',[690,1099,733,1410,865,1109][i],'换季衣物','alipay');
      add(3,'餐饮美食',[530,896,715,960,845,883][i],'日常餐食','wechat');
      add(4,'交通出行',[442,612,560,724,660,545][i],'通勤打车','alipay');
      add(5,'工资薪酬',[12400,16900,13700,18300,15500,17100][i],'每月工资');
      add(6,'居家生活',236.50,'水电与宽带','alipay');
      add(7,'休闲娱乐',[280,1638,220,930,1160,386][i],'周末出游','wechat');
      add(8,'餐饮美食',[450,808,518,746,673,591][i],'聚餐','alipay');
      add(9,'兼职收入',[1600,2500,1360,3200,1700,1350][i],'项目尾款','wechat');
      add(10,'学习成长',238,'专业书籍','alipay');
      add(11,'购物消费',269,'运动装备','wechat');
      add(12,'餐饮美食',138.8,'日料晚餐','alipay');
      add(14,'休闲娱乐',86,'电影票','wechat');
      add(16,'购物消费',128.6,'盒马鲜生','alipay');
      add(17,'交通出行',32.8,'滴滴出行','wechat');
      add(18,'餐饮美食',24.5,'瑞幸咖啡','alipay');
      add(19,'餐饮美食',46.8,'美团外卖','wechat');
      if(i<5)add(24,'餐饮美食',599.9,'下半月餐食','alipay');
    }
    return {entries,budgets};
  }
  function parseCSV(text){const rows=[];let row=[],field='',quoted=false,closed=false;const s=text.replace(/^\uFEFF/,'');for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(c==='"'){if(s[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;}else if(c==='"'){if(field||closed)throw Error('CSV 引号格式不正确。');quoted=true;}else if(c===','||c==='\n'||c==='\r'){row.push(field);field='';closed=false;if(c!==','){if(c==='\r'&&s[i+1]==='\n')i++;if(row.some(v=>v.trim()))rows.push(row);row=[];}}else{if(closed)throw Error('CSV 引号后有多余字符。');field+=c;}}if(quoted)throw Error('CSV 中存在未闭合的引号。');if(field||row.length||closed){row.push(field);if(row.some(v=>v.trim()))rows.push(row);}return rows;}
  function importCSV(text,rowNumbers=[]){const rows=parseCSV(text);const header=rows.shift()?.map(c=>c.trim());const expected=['日期','类型','分类','金额','备注'];if(!header||expected.some(c=>!header.includes(c)))throw Error('CSV 缺少表头，请使用「日期、类型、分类、金额、备注」。');if(new Set(header).size!==header.length)throw Error('CSV 表头存在重复列，请核对后重试。');
    const extra=['性质','关联账单','待报销','来源','来源编号','来源事件','模板编号','模板月份','旧版来源编号','原交易号'];
    if(!header.includes('账单编号')&&extra.some(k=>header.includes(k)))throw Error('扩展 CSV 缺少账单编号，请重新导出账单。');
    if(header.includes('账单编号')&&!header.includes('性质'))throw Error('扩展 CSV 缺少性质列，请重新导出账单。');
    if(header.includes('来源编号')!==header.includes('来源'))throw Error('CSV 的交易来源和来源编号列必须同时提供，才能校验重复记录。');
    if(header.includes('模板月份')!==header.includes('模板编号'))throw Error('CSV 的模板编号和模板月份列必须同时提供。');
    if(rows.length>50000)throw Error('一次最多导入 50,000 笔。');
    return rows.map((row,i)=>{
      try{
        if(row.length!==header.length)throw Error('列数与表头不一致。');
        // Local and template IDs are opaque: surrounding spaces can distinguish
        // two purchases, so undo spreadsheet escaping before any normalization.
        const exact=k=>(row[header.indexOf(k)]||'').replace(/^'(?=[=+\-@\t\r'])/,'');
        const get=k=>exact(k).trim();
        const extended=header.includes('账单编号'),label=get('性质');
        const kind=({'普通收支':'normal','退款':'refund','报销到账':'reimbursement','内部转账':'transfer'})[label]||label;
        if(extended&&!get('账单编号'))throw Error('扩展 CSV 的账单编号不能为空。');
        if(extended&&!kind)throw Error('扩展 CSV 的账单性质不能为空。');
        if(!['','是','否'].includes(get('待报销')))throw Error('待报销只能填「是」「否」或留空。');
        if(['refund','reimbursement'].includes(kind)&&!header.includes('关联账单'))throw Error('退款或报销缺少关联账单列。');
        if(kind==='refund'&&get('来源')&&!get('来源事件'))throw Error('平台退款缺少来源事件，无法区分多笔退款。');
        if(get('模板月份')&&!get('模板编号'))throw Error('模板月份对应的模板编号不能为空。');
        return validateEntry({
          date:get('日期'),type:({'收入':'income','支出':'expense'})[get('类型')],
          category:get('分类'),amount:cents(get('金额')),note:exact('备注'),
          ...(extended?{
            id:exact('账单编号'),kind,
            relatedId:exact('关联账单'),pendingReimbursement:get('待报销')==='是',
            source:get('来源'),sourceId:get('来源编号'),sourceEvent:get('来源事件'),
            legacySourceId:exact('旧版来源编号')||undefined,paymentId:exact('原交易号')||undefined,
            templateId:exact('模板编号'),templateMonth:get('模板月份')
          }:{source:'csv',sourceId:''})
        });
      }catch(e){throw Error(`第 ${rowNumbers[i]??i+2} 行：${e.message}`);}
    });
  }
  function exportCSV(entries){
    const escape=value=>{let s=String(value??'');if(/^[=+\-@\t\r']/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
    const extended=entries.some(e=>e.id||e.kind||e.pendingReimbursement||e.source||e.templateId);
    const extras=[];
    if(entries.some(e=>e.legacySourceId))extras.push(['旧版来源编号','legacySourceId']);
    if(entries.some(e=>e.paymentId))extras.push(['原交易号','paymentId']);
    const header=['日期','类型','分类','金额','备注',...(extended?['账单编号','性质','关联账单','待报销','来源','来源编号','来源事件','模板编号','模板月份']:[]),...extras.map(([name])=>name)];
    const names={normal:'普通收支',refund:'退款',reimbursement:'报销到账',transfer:'内部转账'};
    return '\uFEFF'+[header,...entries.map(e=>[e.date,e.type==='income'?'收入':'支出',e.category,(e.amount/100).toFixed(2),e.note,...(extended?[e.id,names[e.kind||'normal'],e.relatedId||'',e.pendingReimbursement?'是':'',e.source||'',e.sourceId||'',e.sourceEvent||'',e.templateId||'',e.templateMonth||'']:[]),...extras.map(([,key])=>e[key]||'')])].map(row=>row.map(escape).join(',')).join('\r\n');
  }
  function mergeChanges(base,next,latest){
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const baseline=new Map(base.entries.map(e=>[e.id,e]));
    const proposed=new Map(next.entries.map(e=>[e.id,e]));
    if(proposed.size!==next.entries.length)throw Error('账单编号重复，保存已取消。');
    const merged=new Map(latest.entries.map(e=>[e.id,e]));
    for(const [id,oldEntry]of baseline){
      const replacement=proposed.get(id);
      if(same(oldEntry,replacement))continue;
      if(!same(merged.get(id),oldEntry)&&!same(merged.get(id),replacement))throw Error('同一笔账单已在另一个页面修改，请刷新后重试。');
      if(replacement)merged.set(id,replacement);else merged.delete(id);
    }
    for(const [id,entry]of proposed){
      if(baseline.has(id))continue;
      if(merged.has(id)&&!same(merged.get(id),entry))throw Error('账单编号冲突，请刷新后重试。');
      merged.set(id,entry);
    }
    const budgets={...latest.budgets};
    for(const month of new Set([...Object.keys(base.budgets),...Object.keys(next.budgets)])){
      if(base.budgets[month]===next.budgets[month])continue;
      if(latest.budgets[month]!==base.budgets[month]&&latest.budgets[month]!==next.budgets[month])throw Error('本月预算已在另一个页面修改，请刷新后重试。');
      if(next.budgets[month]!==undefined)budgets[month]=next.budgets[month];else delete budgets[month];
    }
    function mergeMap(oldMap,newMap,latestMap,label){
      const before=new Map(Object.entries(oldMap)),after=new Map(Object.entries(newMap)),result=new Map(Object.entries(latestMap));
      for(const key of new Set([...before.keys(),...after.keys()])){
        if(same(before.get(key),after.get(key)))continue;
        if(!same(result.get(key),before.get(key))&&!same(result.get(key),after.get(key)))throw Error(`${label}已在另一个页面修改，请刷新后重试。`);
        if(!after.has(key))result.delete(key);else result.set(key,after.get(key));
      }
      return Object.fromEntries(result);
    }
    const categoryBudgets=mergeMap(base.categoryBudgets||{},next.categoryBudgets??base.categoryBudgets??{},latest.categoryBudgets||{},'分类预算');
    const asMap=rows=>Object.fromEntries((rows||[]).map(row=>[row.id,row]));
    const recurring=Object.values(mergeMap(asMap(base.recurring),asMap(next.recurring??base.recurring),asMap(latest.recurring),'固定账单模板'));
    const asSetMap=rows=>Object.fromEntries((rows||[]).map(key=>[key,true]));
    const ignoredDuplicates=Object.keys(mergeMap(asSetMap(base.ignoredDuplicates),asSetMap(next.ignoredDuplicates??base.ignoredDuplicates),asSetMap(latest.ignoredDuplicates),'重复账单确认'));
    return validateBook({entries:[...merged.values()],budgets,categoryBudgets,recurring,ignoredDuplicates});
  }
  root.Ledger={categories,colors,localDate,monthNow,shiftMonth,validMonth,validDate,cents,validateEntry,restoreBook,validateBook,validateTemplate,uid,forMonth,accountingEntries,summarize,breakdown,demoBook,parseCSV,importCSV,exportCSV,mergeChanges};
  if(typeof module!=='undefined')module.exports=root.Ledger;
})(globalThis);

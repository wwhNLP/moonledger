(function(root){
  'use strict';
  const L=root.Ledger||require('./ledger.js');
  const kindNames={normal:'普通收支',refund:'退款',reimbursement:'报销到账',transfer:'内部转账'};
  function timeOfDay(hour,minute,second,fraction=''){
    const digits=fraction.replace(/0+$/,'');
    return hour.padStart(2,'0')+':'+minute+(second?':'+second:'')+(digits?'.'+digits:'');
  }
  function sourceKey(e){
    if(!e.source||!e.sourceId)return '';
    const fallback=e.kind==='refund'?`refund:${e.date}:${e.amount}`:'payment';
    // Match older exports with single-digit hours and trailing fractional zeros.
    const event=(e.sourceEvent||fallback).replace(
      /^(refund:\d{4}-\d\d-\d\d:)(\d{1,2}):(\d\d)(?::(\d\d)(?:\.(\d+))?)?(?=:\d+(?:\/\d+)?$)/,
      (_,prefix,h,m,s,frac)=>prefix+timeOfDay(h,m,s,frac));
    return JSON.stringify([e.source,e.sourceId,event]);
  }
  // A platform's actual category carries more information than a marketplace name.
  const categoriesByLabel=new Map([
    ['餐饮美食',/^(餐饮美食|美食餐饮|餐饮|食品酒水|食品饮料)$/],
    ['居家生活',/^(居家生活|住房物业|生活缴费|充值缴费|家居家装|水电煤|通讯物流)$/],
    ['购物消费',/^(购物消费|服饰装扮|日用百货|数码电器|美容美发|运动户外|母婴亲子|宠物|网购)$/],
    ['交通出行',/^(交通出行|出行交通|爱车养车|交通工具)$/],
    ['休闲娱乐',/^(休闲娱乐|文化休闲|酒店旅游|旅游度假)$/],
    ['医疗健康',/^(医疗健康|医疗保健|医疗美容)$/],
    ['学习成长',/^(学习成长|教育培训|文化教育|学习教育)$/],
    ['工资薪酬',/^(工资薪酬|工资|薪资|工资收入|奖金)$/],
    ['兼职收入',/^(兼职收入|兼职|稿费|劳务报酬)$/],
    ['投资收益',/^(投资收益|理财收益|利息收入|分红)$/]
  ]);
  const categoryRules=[
    ['医疗健康',/医院|药房|大药|药店|买药|挂号|医疗|体检|门诊|诊所|药品|医药|口腔|牙科|医保|就诊/],
    ['交通出行',/打车|出租车|网约车|滴滴|地铁|公交|火车|铁路|高铁|机票|航班|航空|加油|停车|出行|乘车|单车|骑行|顺风车|过路费|通行费|12306|充电桩|汽车充电|车辆充电|洗车|油费/],
    ['居家生活',/房租|租房|水电|租金|水费|(?<!充)电费|燃气|物业|宽带|话费|中国移动|中国联通|中国电信|供暖|家政|保洁|日用品/],
    ['学习成长',/书店|书籍|图书|书城|教材|课程|学费|培训|教育|网课|考试费|报名费|知识付费/],
    ['休闲娱乐',/电影|影院|游戏|视频|音乐|演出|演唱会|旅行|旅游|景区|门票|酒店|民宿|住宿|娱乐|健身|球馆|展览|KTV/i],
    ['餐饮美食',/餐饮|餐厅|午餐|晚餐|早餐|午饭|晚饭|早饭|吃饭|饭店|饭堂|食堂|聚餐|餐费|外卖|咖啡|奶茶|火锅|小吃|面馆|快餐|汉堡|面包|蛋糕|烘焙|烧烤|茶饮|甜品|麦当劳|肯德基|星巴克|瑞幸|蜜雪冰城|喜茶|饿了么/],
    ['购物消费',/购物|百货|商场|便利店|超市|服饰|数码|衣服|运动鞋|文具|化妆品|生鲜|菜市场|水果店/],
    ['工资薪酬',/工资|薪酬|月薪|薪资|代发薪|奖金|年终奖/],
    ['兼职收入',/兼职|稿费|项目款|劳务费|设计费|顾问费/],
    ['投资收益',/利息|分红|理财收益|基金收益|余额宝收益|零钱通收益|股息/]
  ];
  function classify({label='',product='',merchant='',note=''},type){
    const valid=category=>L.categories[type].includes(category);
    const hits=[];
    for(const [category,pattern] of categoriesByLabel){
      if(valid(category)&&pattern.test(label))hits.push({category,reason:`平台分类「${label}」`});
    }
    for(const [name,value] of [['商品',product],['备注',note],['商户',merchant],['交易类型',label]]){
      if(!value)continue;
      for(const [category,pattern] of categoryRules){
        if(!valid(category))continue;
        const match=value.match(pattern);
        if(match)hits.push({category,reason:`${name}含「${match[0]}」`});
      }
    }
    if(!hits.length){
      const platform=type==='expense'&&[product,merchant].join(' ').match(/淘宝|天猫|京东|拼多多/);
      if(platform)return {category:'购物消费',categoryReason:`仅识别到「${platform[0]}」，请核对用途`,lowConfidence:true};
      return {category:type==='income'?'其他收入':'其他支出',categoryReason:'未识别到明确用途',lowConfidence:true};
    }
    const {category,reason}=hits[0],conflict=hits.find(hit=>hit.category!==category);
    return {category,categoryReason:conflict?`${reason}，但${conflict.reason}`:reason,lowConfidence:!!conflict};
  }
  function inferCategory(text,type){return classify({product:text},type).category;}
  function remaining(book,originalId,exceptId){const e=book.entries.find(e=>e.id===originalId);return e?e.amount-book.entries.filter(x=>x.relatedId===originalId&&x.id!==exceptId).reduce((s,x)=>s+x.amount,0):0;}
  function pendingClaims(book){
    const recovered=new Map();
    for(const e of book.entries){
      if(e.relatedId)recovered.set(e.relatedId,(recovered.get(e.relatedId)||0)+e.amount);
    }
    return book.entries.filter(e=>e.pendingReimbursement&&!e.kind)
      .map(e=>({...e,remaining:e.amount-(recovered.get(e.id)||0)})).filter(e=>e.remaining>0);
  }
  function templateDate(template,month){const [year,m]=month.split('-').map(Number);return `${month}-${String(Math.min(template.day,new Date(year,m,0).getDate())).padStart(2,'0')}`;}
  function occurrences(book,month,today=L.localDate()){
    return (book.recurring||[]).filter(t=>t.active&&t.startMonth<=month&&(!t.endMonth||month<=t.endMonth)).map(t=>{
      const date=templateDate(t,month),existing=book.entries.find(e=>e.templateId===t.id&&e.templateMonth===month);
      return {template:t,date,existing,due:date<=today};
    }).sort((a,b)=>a.date.localeCompare(b.date)||a.template.name.localeCompare(b.template.name));
  }
  function templateEntry(template,month){return L.validateEntry({id:L.uid(),date:templateDate(template,month),type:template.type,category:template.category,amount:template.amount,note:template.name,templateId:template.id,templateMonth:month});}
  function fingerprint(e){return JSON.stringify([e.id,e.date,e.type,e.category,e.amount,e.note,e.kind||'',e.relatedId||'']);}
  function duplicateKey(a,b){return JSON.stringify([fingerprint(a),fingerprint(b)].sort());}
  function duplicatePairs(book,limit=100){
    const ignored=new Set(book.ignoredDuplicates||[]),buckets=new Map(),result=[];
    const entries=[...book.entries].sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
    for(const e of entries){
      if(e.kind==='transfer')continue;
      const key=JSON.stringify([e.date,e.type,e.kind||'normal',e.amount]);
      const matches=buckets.get(key)||[];
      for(const other of matches){const pairKey=duplicateKey(e,other);if(!ignored.has(pairKey)){const exact=e.note.trim()===other.note.trim()&&e.category===other.category;result.push({a:e,b:other,key:pairKey,reason:exact?'同日、同额，备注与分类相同':'同日、同额，请核对是否为两次真实消费'});if(result.length>=limit)return result;}}
      matches.push(e);buckets.set(key,matches);
    }
    return result;
  }
  function yearSummary(book,year){
    const months=Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`);
    const rows=months.map(month=>({month,...L.summarize(book,month)}));
    const income=rows.reduce((s,r)=>s+r.income,0),expense=rows.reduce((s,r)=>s+r.expense,0);
    const end=String(year)===L.monthNow().slice(0,4)?Number(L.monthNow().slice(5)):12;
    const average=Math.round(rows.slice(0,end).reduce((s,r)=>s+r.expense,0)/end);
    const totals=new Map();
    for(const month of months){
      for(const category of L.breakdown(book,month)){
        totals.set(category.name,(totals.get(category.name)||0)+category.amount);
      }
    }
    const categories=L.categories.expense.map((name,i)=>({name,color:L.colors[i],amount:totals.get(name)||0})).sort((a,b)=>b.amount-a.amount);
    return {rows,income,expense,balance:income-expense,average,averageMonths:end,categories,count:rows.reduce((s,r)=>s+r.count,0),peak:rows.filter(r=>r.count).sort((a,b)=>b.expense-a.expense)[0]||null};
  }
  function budgetRows(book,month,today=L.localDate()){
    const breakdown=L.breakdown(book,month),[y,m]=month.split('-').map(Number),days=new Date(y,m,0).getDate();
    let remainingDays=days;
    if(month<today.slice(0,7))remainingDays=0;
    else if(month===today.slice(0,7))remainingDays=days-Number(today.slice(8))+1;
    return L.categories.expense.map((category,i)=>{const amount=book.categoryBudgets?.[month]?.[category]||0,spent=breakdown.find(c=>c.name===category)?.amount||0;return {category,color:L.colors[i],amount,spent,remaining:amount-spent,percent:amount?Math.max(0,spent/amount*100):0,daily:amount&&remainingDays?Math.floor(Math.max(0,amount-spent)/remainingDays):null,remainingDays};});
  }
  function parseDate(value,{date1904,csv}){
    if(value.startsWith('仅时间'))throw Error('交易时间仅显示时间，请提供完整日期和时间。');
    const match=value.match(/^(\d{4})([-/.年])(\d{1,2})([-/.月])(\d{1,2})(日?)(?:[T\s]+([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d+))?)?)?$/);
    if(match&&(match[2]==='年'?match[4]==='月':match[2]===match[4]&&!match[6])){
      const [,y,,m,,d,,h,min,sec,fraction]=match;
      const date=`${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
      if(L.validDate(date))return {date,time:h?timeOfDay(h,min,sec,fraction):''};
    }
    if(/^\d{1,5}(?:\.\d+)?$/.test(value)&&(!csv||/^\d{5}/.test(value))){
      const [dayText,fraction='0']=value.split('.'),day=Number(dayText);
      if(!date1904&&day===60)throw Error('Excel 日期序号 60 对应不存在的 1900-02-29。');
      const epoch=date1904?Date.UTC(1904,0,1):Date.UTC(1899,11,day<60?31:30);
      // Preserve partial refunds posted within one second. Normalize tiny
      // spreadsheet rounding errors without rolling over to the next day.
      let ms=Math.round(Number('0.'+fraction)*86400000);
      const nearest=Math.round(ms/1000)*1000;
      if(Math.abs(ms-nearest)<=1)ms=Math.min(86399000,nearest);
      const iso=new Date(epoch+day*86400000+ms).toISOString();
      const date=iso.slice(0,10);
      if(L.validDate(date))return {date,time:/[1-9]/.test(fraction)?iso.slice(11,23).replace(/0+$/,'').replace(/\.$/,''):''};
    }
    throw Error('无法识别交易日期或时间，请核对原文件。');
  }
  const normalized=value=>String(value??'').normalize('NFKC').replace(/\s/g,'');
  const clean=value=>/^(?:\/|-+|—|无)$/.test(value)?'':value;
  const columnAliases={
    date:['付款时间','支付时间','交易时间','交易日期','交易创建时间','日期'],
    amount:['金额(元)','金额','交易金额(元)','交易金额','金额(人民币)'],
    direction:['收/支','收支','收支类型','收支方向','收入/支出'],
    category:['交易分类'],label:['交易类型','类型'],merchant:['交易对方','对方名称','商户名称','商家名称'],
    product:['商品','商品说明','商品名称','商品描述'],status:['当前状态','交易状态','支付状态'],
    id:['交易单号','交易订单号','交易号','微信支付订单号','支付宝交易号','交易流水号'],
    refundId:['退款单号','退款订单号','退款交易号','退款流水号','微信退款单号','支付宝退款单号'],
    note:['备注','交易备注'],refunded:['成功退款(元)','成功退款','退款金额(元)','退款金额']
  };
  function isHeader(row){
    const keys=new Set(row.map(normalized));
    return ['date','amount','direction'].every(key=>columnAliases[key].some(name=>keys.has(name)))||
      ['日期','类型','分类','金额'].every(name=>keys.has(name));
  }
  function amountColumn(row){
    if(!isHeader(row))return 0;
    return row.findIndex(cell=>columnAliases.amount.includes(normalized(cell)))+1;
  }
  function platformOf(header,preamble){
    if(header.includes('微信支付订单号')||header.includes('微信退款单号'))return 'wechat';
    if(header.includes('支付宝交易号')||header.includes('支付宝退款单号'))return 'alipay';
    const title=normalized(preamble.map(row=>row.join('')).join(''));
    const wechat=/微信(?:支付|账单)/.test(title),alipay=title.includes('支付宝');
    if(wechat!==alipay)return wechat?'wechat':'alipay';
    if(header.some(h=>['交易订单号','交易号'].includes(h)))return 'alipay';
    if(header.some(h=>['交易单号','当前状态'].includes(h)))return 'wechat';
    if(header.some(h=>['交易分类','交易创建时间','商品说明'].includes(h)))return 'alipay';
    return 'csv';
  }
  function parseAmount(raw){
    const value=raw.replace(/^[¥￥]/,'').replace(/元$/,'').trim().replaceAll('，',',');
    if(value.includes(',')&&!/^[1-9]\d{0,2}(,\d{3})+(\.\d{1,2})?$/.test(value))throw Error('金额千位分隔符不正确，请核对原文件。');
    return L.cents(value.replaceAll(',',''));
  }

  // A refunded purchase and a separately posted refund are two different events.
  // Never manufacture a refund from the purchase's status or subtract it twice.
  function transactionKind({direction,label,category,product,note,status,refunded}){
    const neutral=['/','-','—','不计收支','不计支出','不计收入','其他'].includes(direction);
    const received=['收入','收','收款'].includes(direction);
    const paid=['支出','支','付款'].includes(direction);
    const refund=(received||neutral)&&(/退款|退货|退费/.test(label+' '+category)||/^(退款|退费)(成功|到账|完成)$/.test(status)||
      (/^(退款|退货|退费)/.test(product)&&!/(已|部分|全额)退款/.test(status)));
    const reimbursement=received&&!refund&&[label,category,product,note].some(v=>/报销/.test(v));
    const internal=neutral||[label,category,product].some(v=>
      /信用卡还款|花呗还款|借呗还款|白条还款|零钱提现|余额提现|转[入出](?:余额宝|零钱通)|(?:余额宝|零钱通)转[入出]|^(提现|信用借还|内部转账)$/.test(v));
    const type=received||refund?'income':'expense';
    let kind='normal';
    if(refund)kind='refund';
    else if(reimbursement)kind='reimbursement';
    else if(internal)kind='transfer';
    const completed=/^(?:(?:支付|交易|收款|付款|转账|充值|提现|入账|扣款|转入|转出|还款|汇款)?成功|(?:朋友|对方)?已收钱|已收款|已到账|已入账|已存入(?:零钱|零钱通|余额)?|(?:交易)?完成|已完成|已支付|已转账|已转入零钱)$/.test(status)||
      (refund&&/^(退款|退费)(成功|到账|完成)$/.test(status));
    const incomplete=/关闭|失败|撤销|取消|待支付|未支付|待付款|未付款|待处理|待收款|待领取|等待|处理中|退款中|已退还|已退回|已过期|未完成|未成功/.test(status);
    let warning='';
    if(incomplete){
      warning='交易未完成或已退回，请核对是否实际收付';
    }else if(!paid&&!received&&!neutral){
      warning='收支方向未知，请核对';
    }else if(refund||reimbursement){
      warning=`疑似${refund?'退款':'报销'}到账，请核对金额并关联原支出`;
    }else if(/退款|退货|退费/.test(status)||!!refunded&&!/^0+(\.0+)?$/.test(refunded)){
      warning='原订单含退款信息，保留支付金额，请核对退款流水';
    }else if(internal){
      warning='疑似内部转账或还款，默认不计收支，请确认';
    }else if(!completed){
      warning='交易状态未识别，请确认是否已完成';
    }
    return {kind,type,warning,completed,incomplete};
  }

  function platformRow(raw,columns,provider,rowNumber,options){
    const get=key=>String(raw[columns[key]]??'').trim();
    const dateValue=columns.dates.map(index=>clean(String(raw[index]??'').trim())).find(Boolean)||'';
    const {date,time}=parseDate(dateValue,options);
    const amount=parseAmount(get('amount'));
    const label=normalized(get('label')),status=normalized(get('status')),direction=normalized(get('direction'));
    const product=clean(get('product')),merchant=clean(get('merchant')),note=clean(get('note'));
    const category=clean(normalized(get('category')));
    const {kind,type,warning,completed,incomplete}=transactionKind({label,category,status,direction,product,note,refunded:clean(get('refunded'))});
    const recovery=kind==='refund'||kind==='reimbursement';
    const classification=classify({label:category||label,product,merchant,note},recovery?'expense':type);
    const description=[...new Set([merchant,product,note].filter(Boolean))].join(' · ');
    const warnings=[warning];
    // A misplaced comma can also consume a missing free-text field, leaving
    // the row width unchanged. Never apply this heuristic to an order number.
    const next=columns.amount+1;
    if(options.csv&&[columns.note,columns.product,columns.merchant].includes(next)&&
        /^[¥￥]?\s*[1-9]\d{0,2}$/.test(get('amount'))&&/^\d{3}(?:\.\d{1,2})?元?$/.test(String(raw[next]).trim())){
      warnings.push('金额后的数字可能是未加引号的千位分隔，请核对金额和列位置');
    }
    function identifier(field){
      const id=clean(get(field).replace(/^'+/,'').replace(/^="(\d+)"$/,'$1'));
      const column=columns[field],numberCell=typeof raw[column]==='number';
      if(/^\d+(?:\.\d+)?[eE][+-]?\d+$/.test(id)||(numberCell&&!Number.isSafeInteger(raw[column]))||
          (/^\d{16,}$/.test(id)&&(numberCell||raw.numericIdColumns?.has(column)))){
        warnings.push('交易号精度可能已丢失，无法可靠去重，请重新导出');
        return '';
      }
      return id;
    }
    const order=identifier('id'),dedicated=kind==='refund'&&!!clean(get('refundId'));
    let sourceId=dedicated?identifier('refundId'):order;
    if(provider==='csv'){
      sourceId='';
      warnings.push('无法确认支付平台，将按通用账单导入，请核对交易来源和重复记录');
    }
    const paymentId=dedicated&&sourceId&&order?order:undefined;
    // A dedicated refund number identifies one event even if exports disagree
    // on time precision. Only a shared order number needs time disambiguation.
    let sourceEvent='payment';
    if(kind==='refund')sourceEvent=dedicated?'refund:0':`refund:${date}:${time}:${amount}`;
    const entry=L.validateEntry({id:L.uid(),date,type,category:classification.category,amount,
      note:(description||category||label||'导入账单').slice(0,100),kind,source:provider,sourceId,sourceEvent,paymentId});
    const message=[...new Set(warnings.filter(Boolean))].join('；');
    return {entry,rowNumber,status:status||'未知',warning:message,merchant,completed,incomplete,sourceKey:sourceKey(entry),
      categoryReason:classification.categoryReason,lowConfidence:classification.lowConfidence,
      selected:!message&&!classification.lowConfidence,suspectedDuplicate:false};
  }
  function importRows(rows,{date1904=false,csv=false}={}){
    if(!Array.isArray(rows)||rows.length>50050)throw Error('一次最多读取 50,000 笔账单。');
    const headerIndex=rows.findIndex(isHeader);
    if(headerIndex<0)throw Object.assign(Error('没有识别到交易表头。请选择微信／支付宝对账 CSV、XLSX，或月见 CSV 模板。'),{code:'NO_HEADER'});
    const header=rows[headerIndex].map(normalized);
    if(header.includes('日期')&&header.includes('类型')&&header.includes('分类')){
      const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
      const rowNumbers=[],lines=[rows[headerIndex].map(quote).join(',')];
      for(let i=headerIndex+1;i<rows.length;i++){
        const row=rows[i];
        if(!row.some(v=>String(v??'').trim()))continue;
        rowNumbers.push(i+1);
        // Missing trailing worksheet cells are blank. CSV widths must be exact.
        const length=csv?row.length:Math.max(row.length,header.length);
        lines.push(Array.from({length},(_,j)=>quote(row[j])).join(','));
      }
      const entries=L.importCSV(lines.join('\n'),rowNumbers);
      if(!entries.length)throw Error('文件中没有交易记录。');
      return {provider:'csv',headerIndex,rows:entries.map((entry,i)=>({entry,rowNumber:rowNumbers[i],
        selected:true,status:'标准账单',warning:'',sourceKey:sourceKey(entry),merchant:'',
        categoryReason:'月见原分类',lowConfidence:false,suspectedDuplicate:false})),errors:[]};
    }
    const provider=platformOf(header,rows.slice(0,headerIndex)),columns={};
    for(const [key,names] of Object.entries(columnAliases)){
      const matches=names.filter(name=>header.includes(name));
      if(!matches.length)continue;
      if(matches.some(name=>header.indexOf(name)!==header.lastIndexOf(name))||
          (['amount','direction','id','refundId','status'].includes(key)&&matches.length>1))throw Error(`存在多个「${matches[0]}」列，请核对表头。`);
      if(key==='date')columns.dates=matches.map(name=>header.indexOf(name));
      else columns[key]=header.indexOf(matches[0]);
    }
    const result={provider,headerIndex,rows:[],errors:[]};
    for(let i=headerIndex+1;i<rows.length;i++){
      const raw=rows[i];
      if(!raw.some(v=>String(v??'').trim()))continue;
      if(!raw[columns.amount]&&!raw[columns.id]&&!raw[columns.refundId]&&
          !columns.dates.some(index=>/^\s*\d/.test(raw[index]))&&
          /^(?:-{2,}|共\s*\d|说明|注[：:]|导出|收入|支出)/.test(raw.join('').trim()))continue;
      try{
        // An unquoted thousands separator can split 1,234.56 into two fields.
        // Sparse worksheets may legitimately contain trailing empty cells.
        if(raw.length>header.length&&(csv||raw.slice(header.length).some(v=>String(v??'').trim()))){
          throw Error('列数超过表头，请核对是否有未用双引号包住的逗号。');
        }
        result.rows.push(platformRow(raw,columns,provider,i+1,{date1904,csv}));
      }catch(error){result.errors.push({rowNumber:i+1,message:error.message});}
    }
    if(result.rows.length>50000)throw Error('一次最多读取 50,000 笔账单。');
    if(!result.rows.length)throw Error(result.errors.length?`未找到有效账单。第 ${result.errors[0].rowNumber} 行：${result.errors[0].message}`:'文件中没有交易记录。');
    return result;
  }
  function importText(text){return importRows(L.parseCSV(text),{csv:true});}

  const dayKey=e=>JSON.stringify([e.date,e.type,e.amount,e.kind||'normal']);
  // Backups created before timed refund events can have either one or two
  // colons between the day and amount. Preserve uncertainty about those rows.
  function refundIdentity(e){
    if(!e.sourceId)return;
    if(e.sourceEvent==='refund:0'){
      return {key:JSON.stringify([e.source,e.paymentId||e.sourceId,e.date,String(e.amount)]),dedicated:true};
    }
    const match=e.sourceEvent?.match(/^refund:(\d{4}-\d\d-\d\d):(?:(?:(\d{1,2}:\d\d)(?::(\d\d)(?:\.(\d+))?)?)?:)?(\d+)(?:\/\d+)?$/);
    if(match)return {key:JSON.stringify([e.source,e.sourceId,match[1],match[5]]),
      minute:match[2]?.padStart(5,'0'),second:match[3],fraction:match[4]?.replace(/0+$/,'')||''};
  }
  // Group by order, date and amount, then by minute. Missing seconds are
  // significant: 20:30 can refer to 20:30:59 as well as 20:30:00.
  function trackRefund(refunds,entry){
    const refund=refundIdentity(entry);
    if(!refund)return;
    const group=refunds.get(refund.key)||{dateOnly:false,minutes:new Map()};
    refunds.set(refund.key,group);
    // Distinct dedicated refund numbers may legitimately refer to one payment.
    if(refund.dedicated){group.dedicated=true;return;}
    group.shared=true;
    if(!refund.minute)group.dateOnly=true;
    else {
      const minute=group.minutes.get(refund.minute)||{seconds:new Map()};
      group.minutes.set(refund.minute,minute);
      if(!refund.second)minute.coarse=true;
      else {
        const precision=minute.seconds.get(refund.second)||{};
        if(refund.fraction)precision.fractional=true;
        else precision.whole=true;
        minute.seconds.set(refund.second,precision);
      }
    }
  }
  function ambiguousRefund(refunds,entry){
    const refund=refundIdentity(entry);
    const group=refund&&refunds.get(refund.key);
    if(!group)return false;
    if(refund.dedicated)return !!group.shared;
    if(group.dedicated)return true;
    if(!refund.minute||group.dateOnly)return true;
    const minute=group.minutes.get(refund.minute);
    if(!minute)return false;
    if(!refund.second||minute.coarse)return true;
    const precision=minute.seconds.get(refund.second);
    return !!(refund.fraction?precision?.whole:precision?.fractional);
  }
  function maybeDuplicate(a,b){
    if(dayKey(a)!==dayKey(b))return false;
    if(!a.sourceId||!b.sourceId||a.source!==b.source)return true;
    const left=refundIdentity(a),right=refundIdentity(b);
    if(left&&right&&!!left.dedicated!==!!right.dedicated)return left.key===right.key;
    if(a.sourceId!==b.sourceId)return false;
    if(!left||!right||!left.minute||!right.minute)return true;
    if(left.minute!==right.minute)return false;
    if(!left.second||!right.second)return true;
    return left.second===right.second&&(!left.fraction||!right.fraction||left.fraction===right.fraction);
  }
  function markDuplicates(preview,book){
    const byId=new Map(),bySource=new Map(),byDay=new Map(),refunds=new Map();
    function remember(e){
      byId.set(e.id,e);
      const key=sourceKey(e);
      if(key)bySource.set(key,e);
      trackRefund(refunds,e);
      // Different payment IDs from one platform are distinct. Keep at most one
      // example per platform and one unidentified row, even for large batches.
      const day=dayKey(e),samples=byDay.get(day)||new Map();
      samples.set(e.sourceId?e.source:'',e);
      byDay.set(day,samples);
    }
    book.entries.forEach(remember);
    // Check valid payments before pending or failed versions of the same order,
    // without changing the order shown in the preview.
    const priority=row=>row.incomplete?-1:Number(!!row.selected)*2+Number(!!row.completed);
    const nextRefundNumber=new Map(),accepted=new Map();
    for(const row of [...preview.rows].sort((a,b)=>priority(b)-priority(a))){
      row.baseWarning=row.warning;
      const refund=refundIdentity(row.entry);
      if(refund&&!refund.dedicated&&!refund.second&&!byId.has(row.entry.id)&&bySource.has(sourceKey(row.entry))){
        // A shared order number cannot distinguish two partial refunds when
        // both timestamps are only dates or only precise to the same minute.
        const original=row.entry.sourceEvent.replace(/\/\d+$/,'');
        const baseKey=sourceKey({...row.entry,sourceEvent:original});
        let sequence=nextRefundNumber.get(baseKey)||2;
        do{row.entry.sourceEvent=`${original}/${sequence++}`;}while(bySource.has(sourceKey(row.entry)));
        nextRefundNumber.set(baseKey,sequence);
        row.sourceKey=sourceKey(row.entry);
      }
      const e=row.entry,byNumber=byId.get(e.id),duplicate=byNumber||bySource.get(sourceKey(e));
      if(duplicate){
        row.selected=false;row.duplicate=true;
        const conflict=dayKey(e)!==dayKey(duplicate)||!!(e.paymentId&&duplicate.paymentId&&e.paymentId!==duplicate.paymentId);
        if(sourceKey(e)&&sourceKey(e)===sourceKey(duplicate)&&!conflict)row.duplicateOf=duplicate.id;
        const reason=byNumber?'相同账单编号':'同平台交易号';
        row.warning=conflict?`${reason}的金额、日期、性质或原交易号不一致，请核对已有账单`:`${reason}已存在，默认跳过`;
        const survivor=accepted.get(duplicate);
        if(conflict&&survivor&&!row.incomplete&&!survivor.incomplete&&!survivor.conflict){
          survivor.conflict=true;
          survivor.selected=false;
          survivor.warning=[survivor.warning,row.warning].filter(Boolean).join('；');
          survivor.baseWarning=survivor.warning;
        }
        continue;
      }
      const samples=byDay.get(dayKey(e)),uncertain=ambiguousRefund(refunds,e);
      if(uncertain||samples&&Array.from(samples.values()).some(other=>maybeDuplicate(e,other))){
        row.selected=false;row.suspectedDuplicate=true;
        const warning=uncertain?'同一订单有同日同额退款，缺少精确时间或退款单号，请核对':'已有同日同额账单，请核对后选择';
        row.warning=[row.warning,warning].filter(Boolean).join('；');
      }
      remember(e);
      accepted.set(e,row);
    }
    return preview;
  }
  function mergeDismissals(current,incoming,remap,entries){
    const ignored=new Set(current.ignoredDuplicates);
    if(!incoming.ignoredDuplicates.length)return [...ignored];
    const byId=new Map(entries.map(e=>[e.id,e])),translated=new Map();
    for(const e of incoming.entries){
      const id=remap.get(e.id)||e.id,relatedId=remap.get(e.relatedId)||e.relatedId;
      const local=byId.get(id);
      // A linked recovery takes the surviving purchase's category on validation.
      const category=byId.get(local.relatedId)?.category||local.category;
      if(fingerprint({...e,id,relatedId})===fingerprint({...local,category})){
        translated.set(fingerprint(e),local);
      }
    }
    for(const key of incoming.ignoredDuplicates){
      let pair;
      try{pair=JSON.parse(key);}catch{continue;}
      if(!Array.isArray(pair)||pair.length!==2)continue;
      const [a,b]=pair.map(value=>translated.get(value));
      if(a&&b&&a!==b)ignored.add(duplicateKey(a,b));
    }
    return [...ignored];
  }
  function mergeBackup(current,incoming){
    current=L.validateBook(current);incoming=L.validateBook(incoming);
    const ids=new Map(current.entries.map(e=>[e.id,e]));
    const sources=new Map(current.entries.filter(e=>sourceKey(e)).map(e=>[sourceKey(e),e]));
    const used=new Set(),remap=new Map(),available=new Map(),refunds=new Map();
    for(const e of current.entries)trackRefund(refunds,e);
    // Reserve exact IDs and source events before matching unsourced entries.
    for(const e of incoming.entries){
      const key=sourceKey(e),byId=ids.get(e.id),bySource=sources.get(key),match=byId||bySource;
      // Different local IDs cannot disambiguate matching coarse timestamps.
      const refund=refundIdentity(e);
      if(!byId&&refund&&(!bySource||!refund.second&&!refund.dedicated)&&ambiguousRefund(refunds,e)){
        throw Error(`${e.date} 同一订单有同额退款，缺少精确时间或退款单号，无法合并。请先核对退款记录。`);
      }
      if(!match)continue;
      if(used.has(match.id)||(byId&&bySource&&byId!==bySource)||(key&&sourceKey(match)&&key!==sourceKey(match))){
        throw Error('备份中的账单编号与平台交易号冲突，请先核对。');
      }
      if(dayKey(e)!==dayKey(match))throw Error(`${e.date} 同一编号的金额、日期或收支性质不一致，请核对后再合并。`);
      if(e.pendingReimbursement!==match.pendingReimbursement||e.templateId!==match.templateId||e.templateMonth!==match.templateMonth){
        throw Error(`${e.date} 同一笔账单的待报销标记或固定账单模板不一致，请先核对。`);
      }
      if(e.paymentId&&match.paymentId&&e.paymentId!==match.paymentId){
        throw Error(`${e.date} 同一退款单号对应的原交易号不一致，请先核对。`);
      }
      if(key&&!sourceKey(match)){
        if(match.source&&match.source!==e.source)throw Error('同一账单编号的交易来源不一致，请先核对。');
        // validateBook created a private copy. Keep the local edits and recover
        // the order identity so future platform imports can detect the payment.
        Object.assign(match,{source:e.source,sourceId:e.sourceId,sourceEvent:e.sourceEvent});
      }
      if(e.paymentId&&!match.paymentId)match.paymentId=e.paymentId;
      remap.set(e.id,match.id);
      used.add(match.id);
    }
    function signature(e,relatedId){
      return JSON.stringify([e.date,e.type,ids.get(relatedId)?.category||e.category,e.amount,e.note,
        e.kind||'',relatedId||'',!!e.pendingReimbursement,e.templateId||'',e.templateMonth||'']);
    }
    const linkedIds=new Set();
    for(const book of [current,incoming]){
      for(const e of book.entries)if(e.relatedId)linkedIds.add(e.relatedId);
    }
    const linkedSignatures=new Set(),incomingCounts=new Map(),sourced=new Set();
    for(const e of current.entries){
      if(used.has(e.id))continue;
      const key=signature(e,e.relatedId);
      if(sourceKey(e)){sourced.add(key);continue;}
      const candidates=available.get(key)||[];
      if(linkedIds.has(e.id))linkedSignatures.add(key);
      candidates.push(e.id);
      available.set(key,candidates);
    }
    // If a recovery points at one of several identical purchases, guessing a
    // match can attach it to the wrong purchase or apply the recovery twice.
    for(const e of incoming.entries){
      if(remap.has(e.id)||sourceKey(e)||e.kind||e.type!=='expense')continue;
      const key=signature(e);
      if(linkedIds.has(e.id))linkedSignatures.add(key);
      incomingCounts.set(key,(incomingCounts.get(key)||0)+1);
    }
    for(const key of linkedSignatures){
      const localCount=available.get(key)?.length,otherCount=incomingCounts.get(key);
      if(localCount&&otherCount&&(localCount>1||otherCount>1)){
        throw Error('多笔内容相同的支出关联了退款或报销，无法确定原单。请先用备注区分原单再合并。');
      }
    }
    // Match originals first, so a refund can only match a refund of that same purchase.
    for(const linked of [false,true]){
      for(const e of incoming.entries){
        if(!!e.relatedId!==linked||remap.has(e.id))continue;
        const target=remap.get(e.relatedId)||e.relatedId;
        const key=signature(e,target),hasSource=!!sourceKey(e);
        if(hasSource?available.has(key):sourced.has(key)){
          throw Error(`${e.date} 两笔账单内容相同，但只有一笔有平台交易号。请核对是否重复，或修改备注以区分。`);
        }
        if(hasSource)continue;
        const match=available.get(key)?.pop();
        if(match)remap.set(e.id,match);
      }
    }
    // An exact recovery ID does not guarantee that both books applied it to
    // the same expense. Compare links only after all originals are resolved.
    for(const e of incoming.entries){
      if(!remap.has(e.id)||!['refund','reimbursement'].includes(e.kind))continue;
      const target=remap.get(e.relatedId)||e.relatedId;
      if(ids.get(remap.get(e.id)).relatedId!==target){
        throw Error(`${e.date} 同一笔退款或报销关联的原支出不一致，请核对后再合并。`);
      }
    }
    const additions=incoming.entries.filter(e=>!remap.has(e.id)).map(e=>({...e}));
    for(const e of additions)if(e.relatedId)e.relatedId=remap.get(e.relatedId)||e.relatedId;
    const categoryBudgets={...incoming.categoryBudgets};for(const [month,values]of Object.entries(current.categoryBudgets))categoryBudgets[month]={...categoryBudgets[month],...values};
    const recurring=[...current.recurring,...incoming.recurring.filter(t=>!current.recurring.some(old=>old.id===t.id))];
    const entries=[...current.entries,...additions];
    const next=L.validateBook({...current,entries,budgets:{...incoming.budgets,...current.budgets},categoryBudgets,recurring,ignoredDuplicates:mergeDismissals(current,incoming,remap,entries)});
    return {next,added:additions.length,skipped:incoming.entries.length-additions.length};
  }
  root.MoonFeatures={kindNames,sourceKey,inferCategory,remaining,pendingClaims,occurrences,templateDate,templateEntry,fingerprint,duplicateKey,duplicatePairs,yearSummary,budgetRows,amountColumn,importRows,importText,markDuplicates,maybeDuplicate,mergeBackup};
  if(typeof module!=='undefined')module.exports=root.MoonFeatures;
})(globalThis);

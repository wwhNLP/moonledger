(function(){
  'use strict';
  const F=window.MoonFeatures;
  const ui={calendarDate:'',template:null,templateMode:null,import:null,importPage:1,importMode:null,importBusy:false,templateBusy:false,actionBusy:false};
  Object.assign(titles,{
    calendar:['消费日历','日常花费，一目了然','每天的消费与收回款项，都有迹可循。'],
    annual:['年度总览','把一年的生活，慢慢看清','从每个月的变化，看见长期的积累。'],
    tools:['账本工具','少一点操作，多一点清楚','把导入、固定账单和日常核对放在一起。'],
    recurring:['固定账单','规律的收支，轻松记下','每月先生成待确认记录，核对后才入账。'],
    duplicates:['重复检查','让每一笔，只被记一次','这里只提示疑似重复，由你决定保留哪笔。'],
    claims:['报销与退款','那些待收回的钱','待报销不会提前冲减支出，到账后再记录。']
  });
  const go=(view,label,description,iconName='arrowRight')=>`<button class="feature-tile" data-view="${view}"><span class="feature-tile-icon">${icon(iconName)}</span><strong>${label}</strong><span>${description}</span>${icon('chevronRight')}</button>`;
  const note=text=>`<p class="accounting-note">${icon('shield')}<span>${text}</span></p>`;
  const empty=(title,description)=>`<div class="empty-state">${icon('inbox')}<strong>${title}</strong><p>${description}</p></div>`;
  function recordLine(e,actions=''){
    return `<div class="feature-record"><span class="category-icon ${e.type}">${icon(catIcon(e.category))}</span><div class="feature-record-label"><strong>${esc(e.note||e.category)}</strong><small>${e.date} · ${esc(e.category)} · ${F.kindNames[e.kind||'normal']}</small></div><strong class="feature-money ${e.type}">${e.kind==='transfer'?'↔':e.type==='income'?'+':'−'}¥${fmt(e.amount)}</strong>${actions}</div>`;
  }
  function toolsView(){
    const due=F.occurrences(book(),state.month).filter(r=>r.due&&!r.existing).length,claims=F.pendingClaims(book());
    return `<div class="tools-intro"><span class="feature-kicker">YOUR EVERYDAY SHORTCUTS</span><h2>账单管理与核对</h2><p>导入账单和固定账单都需要你确认后才会记入账本。</p></div><div class="feature-tiles"><button class="feature-tile import-tile" data-feature="import"><span class="feature-tile-icon">${icon('upload')}</span><strong>智能导入账单</strong><span>微信、支付宝 CSV / XLSX<br>自动识别，先核对再入账</span>${icon('chevronRight')}</button>${go('recurring','固定账单',due?`本月 ${due} 笔到期，等待确认`:'工资、房租、订阅费，一次设置','wallet')}${go('duplicates','疑似重复检查','比较同日同额账单，保留真实消费','list')}${go('claims','报销与退款',claims.length?`${claims.length} 笔待报销 · ¥${fmt(claims.reduce((s,e)=>s+e.remaining,0))}`:'记录待报销，关联每次到账','arrowDown')}${go('calendar','消费日历','按天查看消费和收回款项','grid')}${go('annual','年度总览','全年结余、月均与分类变化','chart')}</div>${note('导入时，CSV 和 XLSX 文件只在当前浏览器解析。只有勾选并确认的交易才会写入账本。')}`;
  }
  const calendarAmount=value=>compact(value).replaceAll(",","");
  function calendarView(){
    const today=L.localDate(),month=state.month,[year,m]=month.split('-').map(Number),days=new Date(year,m,0).getDate(),offset=(new Date(year,m-1,1).getDay()+6)%7;
    if(!ui.calendarDate.startsWith(month))ui.calendarDate=month===today.slice(0,7)?today:L.forMonth(book(),month).map(e=>e.date).sort().at(-1)||`${month}-01`;
    const daily=Array.from({length:days},(_,i)=>{const date=`${month}-${String(i+1).padStart(2,'0')}`,rows=book().entries.filter(e=>e.date===date),gross=rows.filter(e=>e.type==='expense'&&!e.kind).reduce((s,e)=>s+e.amount,0),recovered=rows.filter(e=>['refund','reimbursement'].includes(e.kind)).reduce((s,e)=>s+e.amount,0),income=rows.filter(e=>e.type==='income'&&!e.kind).reduce((s,e)=>s+e.amount,0);return{date,rows,gross,recovered,income};});
    const max=Math.max(1,...daily.map(d=>d.gross)),selected=daily.find(d=>d.date===ui.calendarDate),s=L.summarize(book(),month);
    return `<div class="calendar-layout"><section class="panel calendar-panel"><div class="panel-heading"><div><h2>${monthLabel(month)}</h2><p class="panel-subtitle">颜色越深，当天消费越多。收回款项另列</p></div><span class="tag">${s.count} 笔记录</span></div><div class="calendar-week">${['一','二','三','四','五','六','日'].map(d=>`<span>${d}</span>`).join('')}</div><div class="calendar-grid">${'<span class="calendar-blank"></span>'.repeat(offset)}${daily.map((d,i)=>`<button class="calendar-day ${d.date===ui.calendarDate?'selected':''} ${d.date===today?'today':''}" style="--heat:${d.gross?0.06+d.gross/max*0.21:0}" data-calendar-date="${d.date}" ${d.date===today?'aria-current="date"':''} aria-label="${d.date}，消费 ${fmt(d.gross)} 元，收回 ${fmt(d.recovered)} 元，收入 ${fmt(d.income)} 元，${d.rows.length} 笔"><span>${i+1}</span>${d.gross?`<strong>−${calendarAmount(d.gross)}</strong>`:'<strong class="calendar-zero">—</strong>'}${d.recovered?`<small>+${calendarAmount(d.recovered)}<span> 收回</span></small>`:''}${d.income?`<small>+${calendarAmount(d.income)}<span> 收入</span></small>`:''}</button>`).join('')}</div><div class="calendar-legend"><span>消费少</span><i></i><i></i><i></i><i></i><span>消费多</span></div></section><section class="panel day-panel"><div class="panel-heading"><div><h2>${selected.date.slice(5).replace('-',' 月 ')} 日</h2><p class="panel-subtitle">净支出 ¥${fmt(selected.gross-selected.recovered)} · ${selected.rows.length} 笔</p>${selected.rows.length?`<p class="panel-subtitle">消费 ¥${fmt(selected.gross)} · 收回 ¥${fmt(selected.recovered)} · 收入 ¥${fmt(selected.income)}</p>`:''}</div></div><div class="day-records">${selected.rows.length?selected.rows.map(e=>recordLine(e,`<button class="icon-button" data-edit="${esc(e.id)}" aria-label="编辑 ${esc(e.note||e.category)}">${icon('edit')}</button>`)).join(''):empty('这一天还没有记录','点击另一个日期，或记下今天的日常。')}</div><button class="button secondary calendar-add" data-feature="calendar-add">${icon('plus')}记在这一天</button></section></div>${note('内部转账保留在当天明细中，不计入消费、收入或预算。退款和报销按实际到账日冲减支出。')}`;
  }
  function annualView(){
    const year=state.month.slice(0,4),s=F.yearSummary(book(),year),max=Math.max(1,...s.rows.flatMap(r=>[r.income,Math.abs(r.expense)])),positive=Math.max(1,...s.categories.map(c=>Math.abs(c.amount)));
    const prior=F.yearSummary(book(),String(Number(year)-1));
    return `<div class="annual-head"><div><span class="feature-kicker">A YEAR IN PERSPECTIVE</span><h2>${year} <span>年度账本</span></h2></div><label class="field">查看年份<input id="annual-year" type="number" min="1900" max="2100" value="${year}" aria-label="查看年份"></label></div><div class="stats-grid annual-stats"><article class="stat-card featured"><div class="stat-top">全年结余</div><div class="stat-amount">¥${fmt(s.balance)}</div><p>全年收入 − 全年净支出</p></article><article class="stat-card"><div class="stat-top">全年收入</div><div class="stat-amount">¥${fmt(s.income)}</div><p>不包含退款、报销与内部转账</p></article><article class="stat-card"><div class="stat-top">全年净支出</div><div class="stat-amount">¥${fmt(s.expense)}</div><p>${s.count} 笔记录</p></article><article class="stat-card"><div class="stat-top">月均净支出</div><div class="stat-amount">¥${fmt(s.average)}</div><p>${s.averageMonths===12?'全年 12 个月':'截至本月，共 '+s.averageMonths+' 个月'}，包含无记录月份</p></article></div><section class="panel annual-chart"><div class="panel-heading"><div><h2>每月收支</h2><p class="panel-subtitle">${s.peak?`净支出最高：${Number(s.peak.month.slice(5))} 月 · ¥${fmt(s.peak.expense)}`:'记录收支后即可查看月度变化'} · 点击月份查看账单</p></div><div class="legend"><span><i style="background:#7062e7"></i>收入</span><span><i style="background:#f59557"></i>净支出</span></div></div><div class="annual-bars">${s.rows.map(r=>`<button class="annual-month" data-annual-month="${r.month}" aria-label="${r.month} 收入 ${fmt(r.income)} 元，净支出 ${fmt(r.expense)} 元，结余 ${fmt(r.balance)} 元"><span class="annual-bar-pair"><i class="annual-income" style="height:${r.income/max*100}%"></i><i class="annual-expense ${r.expense<0?'negative':''}" style="height:${Math.abs(r.expense)/max*100}%"></i></span><span>${Number(r.month.slice(5))}月</span></button>`).join('')}</div><p class="chart-caption">斜纹柱表示净支出为负（当月收回款项更多）；金额以表格中的正负号为准。</p></section><div class="annual-bottom"><section class="panel"><div class="panel-heading"><div><h2>全年消费分类</h2><p class="panel-subtitle">对比上一完整年度的净支出</p></div></div><div class="annual-categories">${s.categories.filter(c=>c.amount!==0||prior.categories.find(p=>p.name===c.name)?.amount).map(c=>{const old=prior.categories.find(p=>p.name===c.name)?.amount||0,diff=c.amount-old;return `<div class="annual-category"><span>${c.name}</span><strong>¥${fmt(c.amount)}</strong><div class="budget-track"><div style="width:${Math.abs(c.amount)/positive*100}%;background:${c.color}"></div></div><small>${old?`较去年 ${diff>=0?'+':'−'}¥${fmt(Math.abs(diff))}`:'去年无该分类净支出'}</small></div>`;}).join('')||empty('还没有消费记录','新增记录后自动按分类汇总。')}</div></section><section class="panel"><div class="panel-heading"><h2>十二个月的明细</h2></div><div class="table-scroll"><table class="annual-table"><thead><tr><th>月份</th><th>收入</th><th>净支出</th><th>结余</th></tr></thead><tbody>${s.rows.map(r=>`<tr><td><button class="text-button" data-annual-month="${r.month}">${Number(r.month.slice(5))}月</button></td><td>${fmt(r.income)}</td><td>${fmt(r.expense)}</td><td>${fmt(r.balance)}</td></tr>`).join('')}</tbody></table></div></section></div>${note('全年合计覆盖所选年份 1—12 月的已记账单。当前年的月均只统计截至本月的记录；未来日期账单仍会出现在全年合计中。')}`;
  }
  function budgetView(){
    const month=state.month,rows=F.budgetRows(book(),month),total=book().budgets[month]||0,spent=L.summarize(book(),month).expense,assigned=rows.reduce((s,r)=>s+r.amount,0),alerts=rows.filter(r=>r.amount&&r.percent>=80);
    return `<section class="panel budget-top"><div><span class="feature-kicker">MAKE ROOM FOR WHAT MATTERS</span><h2>${monthLabel(month)} · 预算</h2><p>月度总预算与分类预算分别设置；退款和报销会补回额度。</p></div><div><small>本月净支出</small><strong>¥${fmt(spent)}</strong><span>${total?'总预算还剩 ¥'+fmt(total-spent):'尚未设置总预算'}</span></div></section>${alerts.length?`<div class="budget-alerts" role="status">${icon('wallet')}<span>${alerts.map(r=>`${r.category}${r.remaining<0?'已超支 ¥'+fmt(-r.remaining):'已用 '+r.percent.toFixed(0)+'%'}`).join('；')}</span></div>`:''}<form id="category-budget-form" class="panel category-budget-editor"><div class="panel-heading"><div><h2>分类预算</h2><p class="panel-subtitle">填写 0 或留空取消对应预算；各个月份独立保存。</p></div><button type="button" class="text-button" data-feature="copy-budgets">沿用上月</button></div><label class="total-budget-field field">本月总预算（元）<input id="feature-total-budget" type="number" min="0" max="999999999.99" step="0.01" value="${total?(total/100).toFixed(2):''}" placeholder="例如 8000"></label><div class="category-budget-grid">${rows.map(r=>`<article class="category-budget-card"><div class="category-budget-name"><span class="category-icon">${icon(catIcon(r.category))}</span><strong>${r.category}</strong><span>${r.amount?(r.percent>100?'已超支':r.percent>=80?'接近预算':'预算内'):'未设置'}</span></div><label class="field">分类预算（元）<input type="number" min="0" max="999999999.99" step="0.01" data-category-budget="${r.category}" aria-label="${r.category}预算" value="${r.amount?(r.amount/100).toFixed(2):''}" placeholder="不限"></label><div class="budget-line"><span>已花 ¥${fmt(r.spent)}</span><strong>${r.amount?'剩余 ¥'+fmt(r.remaining):'—'}</strong></div><div class="budget-track"><div class="${r.percent>100?'over-budget':''}" style="width:${Math.min(r.percent,100)}%"></div></div><p>${r.daily!==null?`含今天，还可安排 ¥${fmt(r.daily)} / 天`:r.remainingDays===0?'该月份已结束':'设置后显示每日可用额度'}</p></article>`).join('')}</div><div class="feature-form-footer"><p>已保存分类额度合计 ¥${fmt(assigned)}${total&&assigned>total?'，高于总预算；两者将分别提醒。':'。分类额度不自动改变总预算。'}</p><button class="button primary" type="submit">保存全部预算</button></div><p id="category-budget-error" class="form-error" role="alert"></p></form>`;
  }
  function recurringView(){
    const items=F.occurrences(book(),state.month),templates=book().recurring||[],due=items.filter(r=>r.due&&!r.existing);
    return `<div class="feature-toolbar"><div><h2>${monthLabel(state.month)} · 固定收支</h2><p>${due.length?`${due.length} 笔已到期，确认后记入当前账本。`:'没有到期待确认的记录。'}</p></div><button class="button primary" data-feature="new-template">${icon('plus')}新建模板</button></div><section class="panel occurrence-panel"><div class="panel-heading"><h2>本月待办</h2><span class="tag">${items.length} 笔计划</span></div>${items.length?items.map(({template:t,date,existing,due})=>`<div class="occurrence-row"><span class="occurrence-date">${date.slice(8)}<small>日</small></span><div><strong>${esc(t.name)}</strong><small>${t.category} · ${existing?'已入账':due?'已到期待确认':'尚未到期'}</small></div><b class="feature-money">${t.type==='income'?'+':'−'}¥${fmt(t.amount)}</b>${existing?`<button class="text-button" data-edit="${esc(existing.id)}">查看记录</button>`:`<button class="button ${due?'primary':'secondary'}" data-occurrence="${esc(t.id)}">${due?'确认入账':'提前记入'}</button>`}</div>`).join(''):empty('本月还没有固定账单','新建工资、房租或订阅模板，每月在这里确认入账。')}</section><section class="panel template-panel"><div class="panel-heading"><h2>我的模板</h2><span class="tag">${templates.length} 个</span></div>${templates.length?templates.map(t=>`<div class="template-row"><span class="category-icon">${icon(catIcon(t.category))}</span><div><strong>${esc(t.name)}</strong><small>每月 ${t.day} 日 · ${t.startMonth} 起${t.endMonth?' · 至 '+t.endMonth:''} · ${t.active?'使用中':'已暂停'}</small></div><b>¥${fmt(t.amount)}</b><button class="icon-button" data-template-edit="${esc(t.id)}" aria-label="编辑模板 ${esc(t.name)}">${icon('edit')}</button><button class="icon-button" data-template-delete="${esc(t.id)}" aria-label="删除模板 ${esc(t.name)}">${icon('trash')}</button></div>`).join(''):empty('让重复发生的事，简单一点','模板可随时编辑、暂停或删除，已入账记录仍会保留。')}</section>${note('模板日期超出当月天数时使用当月最后一天。每个模板每月只能入账一次；不会在后台自动扣款或写入账单。')}`;
  }
  function duplicatesView(){
    const pairs=F.duplicatePairs(book()),ignored=book().ignoredDuplicates||[];
    return `<div class="feature-toolbar"><div><h2>疑似重复 · ${pairs.length}${pairs.length===100?'＋':''} 组</h2><p>检查整个当前账本，按最近日期排列。相同金额也可能是两次真实消费。</p></div>${ignored.length?'<button class="text-button" data-feature="reset-duplicates">重新显示已确认项</button>':''}</div><div class="duplicate-list">${pairs.map((pair,i)=>`<section class="panel duplicate-pair"><div class="duplicate-heading"><span class="tag">${String(i+1).padStart(2,'0')}</span><strong>${pair.reason}</strong></div>${recordLine(pair.a,`<button class="text-button danger-text" data-delete="${esc(pair.a.id)}">删除这笔</button>`)}${recordLine(pair.b,`<button class="text-button danger-text" data-delete="${esc(pair.b.id)}">删除这笔</button>`)}<div class="duplicate-footer"><button class="button secondary" data-keep-pair="${i}">确实是两笔，都保留</button></div></section>`).join('')||`<section class="panel">${empty('暂未发现疑似重复','新增或修改账单后会重新检查；已确认的同一组不再提示。')}</section>`}</div>`;
  }
  function claimsView(){
    const claims=F.pendingClaims(book()),recoveries=book().entries.filter(e=>['refund','reimbursement'].includes(e.kind)).sort((a,b)=>b.date.localeCompare(a.date));
    return `<div class="claims-summary"><span class="feature-kicker">MONEY COMING BACK</span><h2>待报销 <strong>¥${fmt(claims.reduce((s,e)=>s+e.remaining,0))}</strong></h2><p>编辑原支出，勾选“待报销”；收到款项后，在这里关联到账。</p></div><section class="panel"><div class="panel-heading"><h2>等待报销</h2><span class="tag">${claims.length} 笔</span></div>${claims.length?claims.map(e=>`<div class="claim-row"><div><strong>${esc(e.note||e.category)}</strong><small>${e.date} · 原支出 ¥${fmt(e.amount)} · 待收 ¥${fmt(e.remaining)}</small></div><button class="button secondary" data-recover="${esc(e.id)}">报销到账</button><button class="icon-button" data-edit="${esc(e.id)}" aria-label="编辑 ${esc(e.note||e.category)}">${icon('edit')}</button></div>`).join(''):empty('没有等待报销的账单','可在普通支出的编辑窗口标记待报销。')}</section><section class="panel recoveries-panel"><div class="panel-heading"><div><h2>已收到的退款与报销</h2><p class="panel-subtitle">按实际到账月份冲减支出，最多显示最近 50 笔。</p></div><button class="text-button" data-feature="new-refund">记录退款</button></div>${recoveries.length?recoveries.slice(0,50).map(e=>recordLine(e,`<button class="icon-button" data-edit="${esc(e.id)}" aria-label="编辑 ${esc(e.note||e.category)}">${icon('edit')}</button>`)).join(''):empty('还没有到账记录','支持部分退款和多次报销到账。')}</section>${note('同一原支出的累计退款与报销不能超过原金额。未关联的到账记录可单独记录；请在备注中保留便于核对的信息。')}`;
  }

  // Extend the existing entry dialog so all entry paths use the same validation.
  $('.type-toggle').insertAdjacentHTML('afterend',`<label class="field">账单性质<select id="entry-kind"><option value="normal">普通收支</option><option value="refund">退款到账 · 冲减支出</option><option value="reimbursement">报销到账 · 冲减支出</option><option value="transfer">自己的账户间转账 · 不计收支</option></select></label><div id="entry-relation-area" hidden><label class="field">关联原支出<select id="entry-related"></select></label><p class="entry-relation-note">可以部分到账；原支出未记在本账本时可暂不关联。</p></div><label class="entry-check" id="entry-pending-label"><input id="entry-pending" type="checkbox">这笔支出待报销</label>`);
  const entrySearch=document.createElement('input');
  entrySearch.type='search';
  entrySearch.placeholder='搜索日期、金额、备注或交易号';
  entrySearch.setAttribute('aria-label','搜索原支出');
  $('#entry-relation-area').prepend(entrySearch);
  entrySearch.addEventListener('input',()=>{
    $('#entry-related').innerHTML=recoveryOptions($('#entry-related').value,$('#entry-id').value,entrySearch.value);
  });
  entrySearch.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing||event.keyCode===229)return;
    event.preventDefault();
    $('#entry-related').focus();
  });
  function matchesExpense(e,query){
    return !query||`${e.date} ${e.note} ${e.category} ${(e.amount/100).toFixed(2)} ${e.sourceId||''}`.toLowerCase().includes(query);
  }
  function recoveryOptions(selected='',exclude='',search=''){
    const query=search.trim().toLowerCase();
    let entries=book().entries.filter(e=>e.type==='expense'&&!e.kind&&e.id!==exclude).sort((a,b)=>b.date.localeCompare(a.date));
    const recovered=new Map();
    for(const e of book().entries){
      if(e.relatedId&&e.id!==exclude)recovered.set(e.relatedId,(recovered.get(e.relatedId)||0)+e.amount);
    }
    const chosen=entries.find(e=>e.id===selected);
    entries=entries.filter(e=>matchesExpense(e,query)).slice(0,500);
    if(chosen&&!entries.includes(chosen))entries.push(chosen);
    return `<option value="">暂不关联（原单未记录）</option>${entries.map(e=>`<option value="${esc(e.id)}" ${e.id===selected?'selected':''}>${e.date} · ${esc(e.note||e.category)} · 可收回 ¥${fmt(e.amount-(recovered.get(e.id)||0))}</option>`).join('')}`;
  }
  let beforeRecovery=null;
  function refreshEntryExtras(){
    const kind=$('#entry-kind').value,recovery=['refund','reimbursement'].includes(kind);
    const wasRecovery=!$('#entry-relation-area').hidden;
    let type=$('#entry-form input[name="type"]:checked').value,category=$('#entry-category').value;
    if(recovery&&!wasRecovery){
      beforeRecovery={type,category,pending:$('#entry-pending').checked};
    }else if(!recovery&&wasRecovery&&beforeRecovery){
      ({type,category}=beforeRecovery);
      $(`#entry-form input[name="type"][value="${type}"]`).checked=true;
      $('#entry-pending').checked=beforeRecovery.pending;
      beforeRecovery=null;
    }
    if(recovery){
      $('#entry-form input[name="type"][value="income"]').checked=true;
      if(!$('#entry-related').options.length)$('#entry-related').innerHTML=recoveryOptions('',$('#entry-id').value);
      const relatedId=$('#entry-related').value;
      if(relatedId)category=book().entries.find(e=>e.id===relatedId)?.category||category;
    }
    $('#entry-form input[name="type"][value="expense"]').disabled=recovery;
    $('#entry-category').disabled=recovery&&!!$('#entry-related').value;
    $('#entry-relation-area').hidden=!recovery;
    $('#entry-pending-label').hidden=kind!=='normal'||type!=='expense';
    if(kind!=='normal'||type!=='expense')$('#entry-pending').checked=false;
    return category;
  }
  function populateEntry(entry){
    beforeRecovery=null;
    entrySearch.value='';
    $('#entry-kind').value=entry?.kind||'normal';$('#entry-pending').checked=Boolean(entry?.pendingReimbursement);
    const recovery=['refund','reimbursement'].includes(entry?.kind);
    $('#entry-related').innerHTML=recovery?recoveryOptions(entry.relatedId||'',entry.id):'';
    $('#entry-category').disabled=recovery&&!!$('#entry-related').value;
    $('#entry-form input[name="type"][value="expense"]').disabled=recovery;
    $('#entry-relation-area').hidden=!recovery;$('#entry-pending-label').hidden=Boolean(entry?.kind)||(entry?.type||'expense')!=='expense';
  }
  function entryExtras(){const kind=$('#entry-kind').value;return {kind:kind==='normal'?undefined:kind,relatedId:['refund','reimbursement'].includes(kind)?$('#entry-related').value:undefined,pendingReimbursement:kind==='normal'&&$('#entry-form input[name="type"][value="expense"]').checked&&$('#entry-pending').checked};}
  function entryBadge(e){return e.kind?`<small class="entry-kind-badge">${F.kindNames[e.kind]}</small>`:e.pendingReimbursement?'<small class="entry-kind-badge">待报销</small>':e.templateId?'<small class="entry-kind-badge">固定账单</small>':'';}
  window.MoonFeaturesUI={views:{tools:toolsView,calendar:calendarView,annual:annualView,budget:budgetView,recurring:recurringView,duplicates:duplicatesView,claims:claimsView},populateEntry,entryExtras,entryBadge,entryCategoryType:type=>['refund','reimbursement'].includes($('#entry-kind').value)?'expense':type,openImport,handleImportFile};

  const templateDialog=document.createElement('dialog');templateDialog.id='template-dialog';templateDialog.setAttribute('aria-labelledby','template-title');
  templateDialog.innerHTML=`<form id="template-form"><div class="dialog-heading"><div><span class="eyebrow">EVERY MONTH, A LITTLE EASIER</span><h2 id="template-title">固定账单模板</h2></div><button type="button" class="icon-button close-dialog" aria-label="关闭固定账单模板">${icon('x')}</button></div><label class="field">模板名称<input id="template-name" maxlength="60" required placeholder="例如：每月房租"></label><div class="form-grid"><label class="field">收支类型<select id="template-type"><option value="expense">支出</option><option value="income">收入</option></select></label><label class="field">分类<select id="template-category"></select></label></div><div class="form-grid"><label class="field">金额（元）<input id="template-amount" type="number" min="0.01" max="999999999.99" step="0.01" required></label><label class="field">每月几日<input id="template-day" type="number" min="1" max="31" step="1" value="1" required></label></div><div class="form-grid"><label class="field">开始月份<input id="template-start" type="month" min="1900-01" max="2100-12" required></label><label class="field">结束月份（可留空）<input id="template-end" type="month" min="1900-01" max="2100-12"></label></div><label class="entry-check"><input id="template-active" type="checkbox" checked>启用此模板</label><p id="template-error" class="form-error" role="alert"></p><div class="dialog-footer"><button class="button secondary close-dialog" type="button">取消</button><button class="button primary" type="submit">保存模板</button></div></form>`;document.body.appendChild(templateDialog);
  function templateCategories(selected){$('#template-category').innerHTML=L.categories[$('#template-type').value].map(c=>`<option ${c===selected?'selected':''}>${c}</option>`).join('');}
  function openTemplate(id){
    if(ui.templateBusy)return;const t=(book().recurring||[]).find(t=>t.id===id);ui.template=t?{...t}:null;ui.templateMode=state.mode;
    $('#template-form').reset();$('#template-error').textContent='';$('#template-name').value=t?.name||'';$('#template-type').value=t?.type||'expense';templateCategories(t?.category);$('#template-amount').value=t?(t.amount/100).toFixed(2):'';$('#template-day').value=t?.day||1;$('#template-start').value=t?.startMonth||state.month;$('#template-end').value=t?.endMonth||'';$('#template-active').checked=t?.active??true;templateDialog.showModal();
  }
  const importDialog=document.createElement('dialog');
  importDialog.id='smart-import-dialog';
  importDialog.className='smart-import-dialog';
  importDialog.setAttribute('aria-labelledby','smart-import-title');
  importDialog.innerHTML=`
    <header class="imp-header">
      <h2 id="smart-import-title">导入账单</h2>
      <span id="imp-target"></span>
      <button class="icon-button close-dialog" aria-label="关闭导入">${icon('x')}</button>
    </header>
    <div id="imp-start">
      <button class="imp-drop" data-feature="choose-smart-import">
        ${icon('upload')}<strong>选择文件或拖到这里</strong>
        <span>微信、支付宝或月见账单</span><small>CSV / XLSX · 可多选，合计不超过 10 MB</small>
      </button>
      <input id="smart-import-file" type="file" accept=".csv,.xlsx" multiple hidden>
      <p class="imp-private">${icon('shield')}文件只在当前浏览器解析，核对后再入账。</p>
      <div class="imp-guide">
        <strong>如何导出账单</strong>
        <div role="group" aria-label="查看导出步骤">
          <button data-guide="wechat" aria-pressed="true">微信支付</button>
          <button data-guide="alipay" aria-pressed="false">支付宝</button>
          <button data-guide="csv" aria-pressed="false">月见</button>
        </div>
      </div>
      <div id="imp-steps" aria-live="polite"></div>
      <details id="imp-paste-area">
        <summary>粘贴 CSV 内容</summary>
        <textarea id="import-paste" aria-label="粘贴 CSV 内容" spellcheck="false" rows="4" placeholder="交易时间,交易类型,交易对方,商品,收/支,金额(元),当前状态,交易单号"></textarea>
        <button class="button secondary" data-feature="parse-import-text">识别并预览</button>
      </details>
    </div>
    <div id="smart-import-preview" hidden></div>
    <p id="smart-import-error" role="alert"></p>`;
  document.body.appendChild(importDialog);
  const picker=$('#imp-start'),previewPane=$('#smart-import-preview'),importError=$('#smart-import-error');
  const providers={wechat:'微信支付',alipay:'支付宝',csv:'通用账单'};
  const entryKinds={expense:'普通支出',income:'普通收入',refund:'退款到账',reimbursement:'报销到账',transfer:'内部转账'};
  const importLimit=10*1024*1024;
  const pageSize=20;
  const categoryType=e=>['refund','reimbursement'].includes(e.kind)?'expense':e.type;
  const bookName=()=>ui.importMode==='demo'?'示例账本':'我的账本';
  function showGuide(source){
    for(const tab of picker.querySelectorAll('[data-guide]'))tab.setAttribute('aria-pressed',String(tab.dataset.guide===source));
    const steps={
      wechat:'微信「我」› 服务 › 钱包 › 账单，点右上角菜单，选择「下载账单」或「开具交易流水证明」。',
      alipay:'支付宝「我的」› 账单，点右上角菜单，选择「开具交易流水证明」。',
    };
    $('#imp-steps').innerHTML=source==='csv'
      ?`<p>在「数据与备份」中导出当月 CSV。也可以按模板填写日期、类型、分类、金额和备注。</p><button class="text-button" data-action="download-template">${icon('download')}下载 CSV 模板</button>`
      :`<p>${steps[source]}选「用于个人对账」，设置时间范围并提交申请。</p><p>收到邮件后先解压，直接导入原始表格。用 Excel 另存可能会改变交易号。</p>`;
  }
  function resetImport(keepPaste=false){
    ui.import=null;
    ui.importMode=state.mode;
    ui.importPage=1;
    importError.textContent='';
    picker.hidden=false;
    dropZone.classList.remove('imp-dragging');
    previewPane.hidden=true;
    previewPane.replaceChildren();
    importDialog.classList.remove('imp-wide');
    $('#smart-import-title').textContent='导入账单';
    $('#imp-target').innerHTML=bookName()+(state.mode==='demo'?' <button class="text-button" data-feature="own-import">切换到我的账本</button>':'');
    $('#smart-import-file').value='';
    if(!keepPaste){
      $('#import-paste').value='';
      $('#imp-paste-area').open=false;
    }
    showGuide('wechat');
  }
  function openImport(){
    if(ui.importBusy||ui.actionBusy)return;
    if($('#data-dialog').open)$('#data-dialog').close();
    resetImport();
    importDialog.showModal();
  }
  importDialog.addEventListener('close',()=>{if(!importDialog.open)resetImport();});
  importDialog.addEventListener('cancel',event=>{if(ui.actionBusy)event.preventDefault();});

  async function readPaymentFile(file){
    if(/\.xlsx$/i.test(file.name)){
      const options=[];
      for(const sheet of await window.MoonXlsx.read(file)){
        try{options.push({...F.importRows(sheet.rows,{date1904:sheet.date1904}),sheet:sheet.name});}
        catch(error){
          if(error.code!=='NO_HEADER')throw Error(`工作表「${sheet.name}」${error.message}`);
        }
      }
      if(!options.length)throw Error('没有识别到交易工作表，请使用个人对账文件。');
      if(options.length>1)throw Error('发现多个交易工作表，请分别导出后一起选择。');
      return options[0];
    }
    if(!/\.csv$/i.test(file.name))throw Error('只支持 CSV 和 XLSX。ZIP 请先解压，JSON 备份请到「数据与备份」恢复。');
    const bytes=await file.arrayBuffer();
    let text;
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch{
      try{text=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
      catch{throw Error('无法解码，请使用 UTF-8 或 GBK 编码的 CSV。');}
    }
    return F.importText(text);
  }
  async function handleImportFile(file){
    if(ui.importBusy||ui.actionBusy||ui.import||!importDialog.open)return;
    const files=Array.isArray(file)?file:[file];
    if(!files.length)return;
    ui.importBusy=true;
    picker.inert=true;
    const mode=ui.importMode,merged={rows:[],errors:[],files:[]};
    try{
      if(mode!==state.mode)throw Error('账本已切换，请重新核对目标账本。');
      if(files.reduce((total,item)=>total+item.size,0)>importLimit)throw Error('文件合计超过 10 MB，请分批导入。');
      for(const item of files){
        $('#imp-target').textContent=`正在读取 ${merged.files.length+1} / ${files.length}`;
        importError.textContent='';
        let parsed;
        try{parsed=await readPaymentFile(item);}
        catch(error){throw Error(`「${item.name}」${error.message}`);}
        if(!importDialog.open)return;
        if(state.mode!==mode)throw Error('账本已切换，请重新打开导入窗口。');
        if(merged.rows.length+merged.errors.length+parsed.rows.length+parsed.errors.length>50000)throw Error('一次最多读取 50,000 行账单，请分批导入。');
        const source={name:item.name,provider:providers[parsed.provider],sheet:parsed.sheet,index:merged.files.length+1};
        merged.files.push(source);
        for(const row of parsed.rows)merged.rows.push({...row,file:source});
        for(const row of parsed.errors)merged.errors.push({...row,file:source});
      }
      if(!merged.rows.length)throw Error('文件中没有可导入的交易记录。');
      ui.import=F.markDuplicates(merged,book());
      showPreview();
    }catch(error){
      resetImport(true);
      importError.textContent=error.message||'文件读取失败，请检查格式。';
    }finally{
      ui.importBusy=false;
      picker.inert=false;
      $('#smart-import-file').value='';
    }
  }
  const dropZone=$('.imp-drop');
  importDialog.addEventListener('dragover',event=>{
    if(!event.dataTransfer.types.includes('Files'))return;
    event.preventDefault();
    if(!ui.import&&!ui.importBusy)dropZone.classList.add('imp-dragging');
  });
  importDialog.addEventListener('dragleave',event=>{
    if(!importDialog.contains(event.relatedTarget))dropZone.classList.remove('imp-dragging');
  });
  importDialog.addEventListener('drop',event=>{
    if(!event.dataTransfer.types.includes('Files'))return;
    event.preventDefault();
    dropZone.classList.remove('imp-dragging');
    if(!ui.import)void handleImportFile([...event.dataTransfer.files]);
  });

  const rowLabel=row=>`${ui.import.files.length>1?'文件 '+row.file.index+' · ':''}第 ${row.rowNumber} 行`;
  function addRecovery(entry){
    const {relatedId,amount}=entry;
    const totals=ui.import.recovered;
    if(relatedId)totals.set(relatedId,(totals.get(relatedId)||0)+amount);
  }
  function refreshRecoveries(){
    const preview=ui.import;
    preview.recovered=new Map(preview.savedRecoveries);
    for(const row of preview.rows)if(row.selected&&!row.duplicate&&!row.amountError)addRecovery(row.entry);
  }
  function relationIssue(row){
    if(row.relationWarning)return row.relationWarning;
    const id=row.entry.relatedId;
    if(!id)return '';
    const original=ui.import.originals.get(id);
    if(!original)return '原支出未导入，请选择原单或解除关联';
    if(original.type!=='expense'||original.kind)return '关联的原单不再是普通支出';
    if(original.date>row.entry.date)return '原支出晚于到账日期';
    const source=ui.import.incoming.get(id);
    if(source&&!source.selected)return '关联原支出未勾选';
    if(source?.amountError)return '请先修正原支出金额';
    const selectedAmount=ui.import.recovered.get(id)||0;
    if(!row.amountError&&selectedAmount+(row.selected?0:row.entry.amount)>original.amount){
      return '退款与报销合计超过原支出金额';
    }
    return '';
  }
  const review=row=>!row.duplicate&&(row.warning||row.lowConfidence||row.amountError||row.editedDuplicate||relationIssue(row));
  const merchantKey=row=>row.merchant&&!row.duplicate&&!row.entry.kind?JSON.stringify([row.merchant,row.entry.type]):null;
  // A monthly CSV can refer to a transaction already saved under a different ID.
  // Never redirect the refund when multiple files disagree on that ID.
  function remapRecoveries(preview){
    const targets=new Map();
    for(const {entry,duplicate,duplicateOf} of preview.rows){
      if(!duplicate)continue;
      const existing=preview.originals.get(entry.id);
      const sameManual=existing&&!entry.sourceId&&!existing.sourceId&&entry.type==='expense'&&!entry.kind&&
        JSON.stringify(existing)===JSON.stringify(entry);
      const target=duplicateOf||(sameManual?entry.id:null);
      targets.set(entry.id,targets.has(entry.id)&&targets.get(entry.id)!==target?null:target);
    }
    for(const row of preview.rows){
      const id=row.entry.relatedId;
      if(!id||!targets.has(id)||row.duplicate)continue;
      const target=targets.get(id);
      if(target&&(!preview.originals.has(id)||id===target))row.entry.relatedId=target;
      else{
        delete row.entry.relatedId;
        row.selected=false;
        row.relationWarning='原支出编号存在冲突，请重新核对关联';
      }
    }
  }
  function refreshLookup(){
    const preview=ui.import;
    preview.incoming=new Map();
    preview.merchants=new Map();
    preview.originals=new Map(preview.base.entries.map(e=>[e.id,e]));
    for(const [index,row] of preview.rows.entries()){
      row.index=index;
      if(!row.duplicate){
        preview.incoming.set(row.entry.id,row);
        preview.originals.set(row.entry.id,row.entry);
      }
      const key=merchantKey(row);
      if(key){
        if(!preview.merchants.has(key))preview.merchants.set(key,[]);
        preview.merchants.get(key).push(row);
      }
    }
    preview.expenses=[...preview.originals.values()].filter(e=>e.type==='expense'&&!e.kind).sort((a,b)=>b.date.localeCompare(a.date));
  }
  function showPreview(){
    const preview=ui.import;
    preview.filter='all';
    preview.base=book();
    // A regenerated recurring payment can have a new ID and a new amount.
    // Treat its template and month as a single occurrence across all files.
    const occurrenceKey=e=>JSON.stringify([e.templateId,e.templateMonth]);
    const occurrences=new Set(preview.base.entries.filter(e=>e.templateId).map(occurrenceKey));
    for(const row of preview.rows){
      if(row.duplicate||!row.entry.templateId)continue;
      const key=occurrenceKey(row.entry);
      if(occurrences.has(key)){
        row.duplicate=true;
        row.selected=false;
        row.warning='同一固定账单在该月已有记录，请核对';
      }else occurrences.add(key);
    }
    refreshLookup();
    remapRecoveries(preview);
    preview.recovered=new Map();
    for(const entry of preview.base.entries)addRecovery(entry);
    preview.savedRecoveries=new Map(preview.recovered);
    // Reserve the remaining amount for each valid recovery in import order.
    for(const row of preview.rows){
      if(!row.selected||!row.entry.relatedId)continue;
      row.selected=false;
      if(!relationIssue(row)){
        row.selected=true;
        addRecovery(row.entry);
      }
    }
    picker.hidden=true;
    $('#import-paste').value='';
    previewPane.hidden=false;
    importDialog.classList.add('imp-wide');
    $('#smart-import-title').textContent='核对账单';
    $('#imp-target').innerHTML=`${bookName()} <button class="text-button" data-feature="replace-import-file">重新选择</button>`;
    const first=preview.files[0];
    previewPane.innerHTML=`
      <div class="imp-file-line">${preview.files.length===1
        ?`<strong>${first.provider}</strong> <span title="${esc(first.name)}">${esc(first.name)}${first.sheet?' · '+esc(first.sheet):''}</span>`
        :`<details><summary>${preview.files.length} 个文件 · ${[...new Set(preview.files.map(f=>f.provider))].join('、')}</summary>${preview.files.map(f=>`<p>文件 ${f.index} · ${esc(f.name)}${f.sheet?' · '+esc(f.sheet):''}</p>`).join('')}</details>`}
        <span>${preview.rows.length} 笔可预览</span>
      </div>
      <div id="imp-stats" aria-live="polite"></div>
      <div class="imp-filters">
        <div id="imp-tabs" role="group" aria-label="筛选导入记录"></div>
        <label class="imp-search">${icon('search')}<input type="search" id="imp-query" aria-label="搜索商户、日期、分类或备注" placeholder="商户、日期、分类或备注"></label>
      </div>
      <div id="imp-results"></div>
      <div id="imp-batch" hidden></div>
      <div id="imp-footer">
        <div class="imp-actions"><button class="text-button" data-feature="select-safe-import">勾选全部无疑问项</button><button class="text-button" data-feature="clear-import">清空勾选</button></div>
        <div class="imp-save"><p id="imp-selected"></p><button class="button primary" data-feature="commit-import"></button></div>
      </div>`;
    renderImport(true);
    importDialog.scrollTop=0;
    $('#imp-query').addEventListener('input',()=>{ui.importPage=1;renderImport(true);});
  }
  // Build options only for visible refund rows. Always keep an existing link in view.
  function importRelatedOptions(row){
    const entry=row.entry,query=(row.relatedSearch||'').trim().toLowerCase(),choices=[];
    const {expenses,incoming,originals}=ui.import;
    for(const expense of expenses){
      if(expense.date>entry.date)continue;
      if(!matchesExpense(expense,query))continue;
      choices.push(expense);
      if(choices.length===100)break;
    }
    const related=originals.get(entry.relatedId);
    if(related&&!choices.includes(related))choices.unshift(related);
    const prompt=row.relationWarning?'<option selected disabled>请重新核对关联</option>':
      entry.relatedId&&!related?'<option selected disabled>原支出未导入</option>':'';
    return `<option value="">暂不关联</option>${prompt}`+choices.map(e=>{
      const source=incoming.get(e.id);
      const hint=source?`${source.selected?'':'未勾选 · '}${rowLabel(source)} · `:'';
      const amount=source?.amountError?'金额待核对':'¥'+fmt(e.amount);
      return `<option value="${esc(e.id)}" ${e.id===entry.relatedId?'selected':''}>${hint}${e.date} · ${esc(e.note||e.category)} · ${amount}</option>`;
    }).join('');
  }
  function rowWarning(row){
    const original=ui.import.originals.get(row.entry.relatedId);
    return [row.warning,relationIssue(row),row.editedDuplicate?'修改后与其他账单同日同额，请核对':'',
      row.lowConfidence&&!original?'分类待确认':''].filter(Boolean).join(' · ');
  }
  function renderImportRow(row){
    const {entry:e,index:i}=row;
    const locked=row.duplicate?'disabled':'',label=rowLabel(row),kind=e.kind||e.type;
    const original=ui.import.originals.get(e.relatedId);
    const explanation=original?'沿用关联支出的分类':row.categoryReason;
    const warning=rowWarning(row);
    const batch=ui.import.merchants.get(merchantKey(row));
    const kinds={...entryKinds,transfer:e.type==='income'?'内部转账（转入）':'内部转账（转出）'};
    return `<div class="imp-row ${row.duplicate?'imp-blocked':''}" data-row="${i}">
      <label class="imp-check"><input type="checkbox" data-import-select="${i}" aria-label="选择${label}" ${row.selected?'checked':''} ${locked}></label>
      <div class="imp-description">
        <strong>${esc(e.note||e.category)}</strong>
        <span>${e.date} · ${row.file.provider} · ${esc(row.status)} · ${label}</span>
        ${explanation?`<span>${esc(explanation)}</span>`:''}
        <span class="imp-warning">${esc(warning)}</span>
        ${['refund','reimbursement'].includes(e.kind)?`<div class="imp-original">
          <label for="imp-original-${i}">关联原支出</label>
          <input type="search" data-related-search="${i}" aria-label="${label}搜索原支出" placeholder="搜索日期、金额、备注或交易号" value="${esc(row.relatedSearch||'')}" ${locked}>
          <select id="imp-original-${i}" data-import-related="${i}" aria-label="${label}关联原支出" ${locked}>${importRelatedOptions(row)}</select>
        </div>`:''}
      </div>
      <select data-import-kind="${i}" aria-label="${label}性质" ${locked}>${Object.entries(kinds).map(([v,t])=>`<option value="${v}" ${kind===v?'selected':''}>${t}</option>`).join('')}</select>
      <div class="imp-category">
        <select data-import-category="${i}" aria-label="${label}分类" ${locked||original?'disabled':''}>${L.categories[categoryType(e)].map(c=>`<option ${c===(original?.category||e.category)?'selected':''}>${c}</option>`).join('')}</select>
        ${batch?.length>1?`<button class="text-button" data-import-batch="${i}">同商户批量修改</button>`:''}
      </div>
      <label class="imp-amount"><input type="text" inputmode="decimal" data-import-amount="${i}" aria-label="${label}金额（元）" aria-invalid="${!!row.amountError}" value="${esc(row.amountInput??(e.amount/100).toFixed(2))}" ${locked}>
        <span>${row.amountError?'请核对金额':''}</span>
      </label>
    </div>`;
  }

  function updateSummary(){
    let count=0,income=0,paid=0,returned=0,transfers=0,invalid=0,flagged=0,brokenLinks=0;
    for(const row of ui.import.rows){
      if(!row.selected||row.duplicate)continue;
      count++;
      if(review(row))flagged++;
      if(relationIssue(row))brokenLinks++;
      if(row.amountError){invalid++;continue;}
      const e=row.entry;
      if(e.kind==='transfer')transfers++;
      else if(e.kind)returned+=e.amount;
      else if(e.type==='income')income+=e.amount;
      else paid+=e.amount;
    }
    $('#imp-stats').innerHTML=[['已选收入',income],['原始支出',paid],['退款与报销',returned],['净支出',paid-returned]]
      .map(([name,total])=>`<div>${name}<strong>${invalid?'—':'¥'+fmt(total)}</strong></div>`).join('');
    const selection=$('#imp-selected');
    if(invalid)selection.textContent=`${invalid} 笔已选金额有误`;
    else if(brokenLinks)selection.textContent=`${brokenLinks} 笔原单关联有误，请查看待核对`;
    else selection.textContent=`记入${bookName()}${flagged?' · 含 '+flagged+' 笔待核对':''}${transfers?' · '+transfers+' 笔转账不计收支':''}`;
    const save=previewPane.querySelector('[data-feature="commit-import"]');
    save.disabled=ui.actionBusy||!!invalid||!!brokenLinks||!count;
    save.textContent=ui.actionBusy?'正在保存…':`确认导入 ${count} 笔`;
  }
  function renderImport(resetScroll=false,editedRow=null){
    const preview=ui.import;
    if(!preview)return;
    refreshRecoveries();
    const results=$('#imp-results'),position=resetScroll?0:results.scrollTop;
    const active=document.activeElement;
    const focusKey=active?.getAttribute('aria-label');
    const query=$('#imp-query').value.trim().toLowerCase(),filter=preview.filter;
    const matches=[],counts={all:0,review:0,unknown:0,duplicate:0,selected:0,errors:0};
    const search=row=>{
      if(!query)return true;
      const category=preview.originals.get(row.entry?.relatedId)?.category||row.entry?.category;
      return `${row.entry?.note||''} ${row.merchant||''} ${row.entry?.date||''} ${category||''} ${row.file.name} ${row.message||''}`.toLowerCase().includes(query);
    };
    for(const row of preview.rows){
      if(!search(row))continue;
      counts.all++;
      const pending=review(row),unknown=!row.duplicate&&row.lowConfidence,duplicate=row.duplicate||row.suspectedDuplicate||row.editedDuplicate;
      if(pending)counts.review++;
      if(unknown)counts.unknown++;
      if(duplicate)counts.duplicate++;
      if(row.selected)counts.selected++;
      if(filter==='all'||filter==='review'&&pending||filter==='unknown'&&unknown||
         filter==='duplicate'&&duplicate||filter==='selected'&&row.selected)matches.push(row);
    }
    for(const row of preview.errors){
      if(!search(row))continue;
      counts.errors++;
      if(filter==='errors')matches.push(row);
    }
    const labels={all:'全部',review:'待核对',unknown:'分类待定',duplicate:'重复检查',selected:'已选'};
    if(preview.errors.length)labels.errors='无法导入';
    const pages=Math.max(1,Math.ceil(matches.length/pageSize));
    ui.importPage=Math.min(ui.importPage,pages);
    const page=ui.importPage,start=(page-1)*pageSize,rows=matches.slice(start,start+pageSize);
    // Amount changes fire on blur. Keep the pending click target mounted when
    // the page still contains the same rows, including warnings on peer rows.
    if(editedRow&&preview.pages===pages&&rows.length===preview.visibleRows.length&&
        rows.every((row,i)=>row===preview.visibleRows[i])){
      for(const [value,label] of Object.entries(labels)){
        previewPane.querySelector(`[data-import-filter="${value}"]`).textContent=`${label} ${counts[value]}`;
      }
      for(const row of rows){
        const container=results.querySelector(`[data-row="${row.index}"]`);
        container.querySelector('[data-import-select]').checked=row.selected;
        container.querySelector('.imp-warning').textContent=rowWarning(row);
        if(['refund','reimbursement'].includes(row.entry.kind)){
          $('#imp-original-'+row.index).innerHTML=importRelatedOptions(row);
        }
      }
      updateSummary();
      return;
    }
    $('#imp-tabs').innerHTML=Object.entries(labels).map(([value,name])=>
      `<button data-import-filter="${value}" aria-pressed="${value===filter}">${name} ${counts[value]}</button>`).join('');
    preview.pages=pages;
    preview.visibleRows=rows;
    const pagination=pages>1?`<div class="imp-pages">
      <button data-import-page="${page-1}" ${page===1?'disabled':''}>上一页</button>
      <label>第 <input id="imp-page" type="number" min="1" max="${pages}" value="${page}" aria-label="跳转到第几页"> / ${pages} 页</label>
      <button data-import-page="${page+1}" ${page===pages?'disabled':''}>下一页</button></div>`:'';
    if(!rows.length)results.innerHTML='<p class="imp-empty">没有符合条件的记录</p>';
    else if(filter==='errors')results.innerHTML=rows.map(row=>
      `<p class="imp-failed"><strong>${rowLabel(row)}</strong> ${esc(row.message)}</p>`).join('')+pagination;
    else results.innerHTML=`<div class="imp-row imp-legend" aria-hidden="true"><span>选入</span><span>交易详情与分类依据</span><span>性质</span><span>分类</span><span>金额（元）</span></div>`
      +rows.map(renderImportRow).join('')+pagination;
    results.scrollTop=position;
    $('#imp-batch').hidden=true;
    if(active?.dataset.importFilter)previewPane.querySelector(`[data-import-filter="${filter}"]`)?.focus({preventScroll:true});
    if(focusKey&&!active.isConnected)[...results.querySelectorAll('[aria-label]')].find(el=>el.getAttribute('aria-label')===focusKey)?.focus({preventScroll:true});
    updateSummary();
  }
  function classify(row,category,reason){
    row.entry.category=category;
    row.categoryReason=reason;
    row.lowConfidence=false;
  }
  function goToImportPage(page){
    ui.importPage=Math.max(1,Math.floor(Number(page))||1);
    renderImport(true);
    // On short or narrow screens the dialog scrolls instead of the list.
    if(importDialog.scrollTop>0){
      const resultsTop=$('#imp-results').getBoundingClientRect().top;
      const offset=resultsTop-importDialog.getBoundingClientRect().top;
      if(offset<0)importDialog.scrollTop+=offset;
    }
  }
  function unlinkImport(row){
    const e=row.entry,prior=ui.import.originals.get(e.relatedId);
    if(prior&&prior.type==='expense'&&!prior.kind)e.category=prior.category;
    delete e.relatedId;
    delete row.relatedSearch;
    delete row.relationWarning;
    row.categoryReason='已解除关联，请核对分类';
    row.lowConfidence=true;
    row.selected=false;
  }
  function batchCategory(index){
    const row=ui.import.rows[index],group=ui.import.merchants.get(merchantKey(row));
    if(!group||group.length<2)return;
    const batch=$('#imp-batch'),e=row.entry;
    batch.hidden=false;
    batch.innerHTML=`<p>将本批「${esc(row.merchant)}」的 ${group.length} 笔${entryKinds[e.type]}统一改为</p>
      <select aria-label="批量设置分类">${L.categories[e.type].map(c=>`<option ${c===e.category?'selected':''}>${c}</option>`).join('')}</select>
      <button class="button secondary" data-import-cancel>取消</button>
      <button class="button primary" data-import-apply="${index}">应用分类</button>
      <small>会覆盖已改分类，保留勾选状态。</small>`;
    batch.querySelector('select').focus();
  }
  function checkDuplicate(row){
    // Recheck same-day warnings against the unchanged payments first. The
    // edited row comes last so it cannot displace a previously safe payment.
    const {base,incoming}=ui.import,date=row.entry.date;
    const entries=base.entries.filter(e=>e.date===date),peers=[];
    for(const other of incoming.values()){
      if(other===row||other.entry.date!==date)continue;
      if(other.suspectedDuplicate||other.editedDuplicate)peers.push(other);
      else entries.push(other.entry);
    }
    peers.push(row);
    const checks=peers.map(peer=>({entry:{...peer.entry},sourceKey:peer.sourceKey,warning:peer.baseWarning}));
    F.markDuplicates({rows:checks},{entries});
    for(const [index,peer] of peers.entries()){
      const check=checks[index];
      const collision=!!check.suspectedDuplicate;
      peer.editedDuplicate=collision&&(peer===row||!!peer.editedDuplicate);
      peer.suspectedDuplicate=collision&&!peer.editedDuplicate;
      peer.warning=peer.suspectedDuplicate?check.warning:peer.baseWarning;
      if(peer===row&&collision)peer.selected=false;
    }
  }
  // Keep the amount field mounted while typing, even on the last page of a filter.
  previewPane.addEventListener('input',event=>{
    const el=event.target;
    if(el.dataset.relatedSearch!==undefined){
      const row=ui.import.rows[Number(el.dataset.relatedSearch)];
      row.relatedSearch=el.value;
      el.nextElementSibling.innerHTML=importRelatedOptions(row);
      return;
    }
    if(el.dataset.importAmount===undefined)return;
    const row=ui.import.rows[Number(el.dataset.importAmount)];
    row.amountInput=el.value.trim();
    try{
      row.entry.amount=L.cents(row.amountInput);
      row.amountError=false;
    }catch{row.amountError=true;}
    el.setAttribute('aria-invalid',String(row.amountError));
    el.nextElementSibling.textContent=row.amountError?'正数，最多两位小数':'';
    refreshRecoveries();
    updateSummary();
  });
  importDialog.addEventListener('change',event=>{
    const el=event.target;
    if(el.id==='smart-import-file')return void handleImportFile([...el.files]);
    if(!ui.import||ui.actionBusy)return;
    if(el.id==='imp-page')return goToImportPage(el.value);
    if(el.dataset.relatedSearch!==undefined)return;
    const container=el.closest('[data-row]');
    if(!container)return;
    importError.textContent='';
    const row=ui.import.rows[Number(container.dataset.row)],e=row.entry;
    if(row.duplicate)return;
    if(el.dataset.importSelect!==undefined){
      row.selected=el.checked;
      ui.import.recheckSelection=false;
    }
    if(el.dataset.importCategory!==undefined)classify(row,el.value,'手动分类');
    if(el.dataset.importKind!==undefined){
      const previousType=categoryType(e);
      if(!['refund','reimbursement'].includes(el.value)&&(e.relatedId||row.relationWarning))unlinkImport(row);
      if(['income','expense'].includes(el.value)){delete e.kind;e.type=el.value;}
      else{e.kind=el.value;if(e.kind!=='transfer')e.type='income';}
      if(e.kind||e.type!=='expense')delete e.pendingReimbursement;
      if(previousType!==categoryType(e)){
        e.category=F.inferCategory(e.note,categoryType(e));
        row.categoryReason='性质已修改，请确认分类';
        row.lowConfidence=true;
        row.selected=false;
      }
      refreshLookup();
      checkDuplicate(row);
    }
    if(el.dataset.importRelated!==undefined){
      const original=ui.import.originals.get(el.value);
      delete row.relationWarning;
      if(original){
        e.relatedId=el.value;
        classify(row,original.category,'沿用关联支出的分类');
      }else unlinkImport(row);
    }
    if(el.dataset.importAmount!==undefined){
      const wasSelected=row.selected;
      if(!row.amountError)checkDuplicate(row);
      if(wasSelected&&!row.selected){
        // A pointer press on Confirm can cause the amount field to lose focus.
        // That pending click must not submit a smaller selection.
        ui.import.recheckSelection=true;
        importError.textContent='金额修改后发现疑似重复，已取消勾选该笔。请核对导入笔数。';
        return renderImport();
      }
      return renderImport(false,row);
    }
    renderImport();
  });
  async function saveImport(){
    const base=ui.import.base;
    if(state.mode!==ui.importMode||(book()!==base&&JSON.stringify(L.validateBook(book()))!==JSON.stringify(L.validateBook(base)))){
      throw Error('账本已切换或更新，请重新导入并核对。');
    }
    if(ui.import.recheckSelection){
      ui.import.recheckSelection=false;
      throw Error('金额修改后已取消勾选疑似重复项，请再次确认导入笔数。');
    }
    const selected=ui.import.rows.filter(row=>row.selected&&!row.duplicate);
    if(!selected.length)return;
    if(selected.some(row=>row.amountError))throw Error('请修正已勾选账单中标记的金额。');
    const additions=selected.map(row=>L.validateEntry(row.entry));
    const ids=new Set(book().entries.map(e=>e.id)),sources=new Set(book().entries.filter(e=>e.sourceId).map(F.sourceKey));
    for(const e of additions){
      if(ids.has(e.id)||e.sourceId&&sources.has(F.sourceKey(e)))throw Error('所选交易已存在，请重新导入并核对。');
      ids.add(e.id);
      if(e.sourceId)sources.add(F.sourceKey(e));
    }
    for(const row of selected){
      const issue=relationIssue(row);
      if(issue)throw Error(`${rowLabel(row)} · ${issue}`);
    }
    const next=L.validateBook({...book(),entries:[...book().entries,...additions]});
    ui.actionBusy=true;
    previewPane.inert=true;
    importDialog.querySelector('.close-dialog').disabled=true;
    updateSummary();
    try{
      // Check this exact preview again inside the write lock. Independently
      // parsed five-column CSVs have random IDs and cannot be safely merged.
      const options={replace:true,expectedBook:base,expectedMode:ui.importMode};
      if(!await commit(next,`已导入 ${additions.length} 笔账单`,options))throw Error($('#toast').textContent||'保存失败，请重试。');
      importDialog.close();
      state.month=additions.reduce((last,e)=>e.date>last?e.date:last,'').slice(0,7);
      setView('transactions');
    }finally{
      ui.actionBusy=false;
      previewPane.inert=false;
      importDialog.querySelector('.close-dialog').disabled=false;
      if(importDialog.open)updateSummary();
    }
  }
  importDialog.addEventListener('click',async event=>{
    const button=event.target.closest('button');
    if(!button||ui.importBusy||ui.actionBusy)return;
    const {feature,guide,importFilter,importPage,importBatch,importCancel,importApply}=button.dataset;
    if(guide)return showGuide(guide);
    if(feature==='choose-smart-import')return $('#smart-import-file').click();
    if(feature==='own-import'){
      ui.importBusy=true;
      picker.inert=true;
      try{
        await setMode('own');
        resetImport(true);
        if(state.mode!=='own')importError.textContent=$('#toast').textContent||'切换账本失败。';
      }finally{ui.importBusy=false;picker.inert=false;}
      return;
    }
    if(feature==='parse-import-text'){
      const pasted=$('#import-paste').value;
      if(pasted.length>importLimit){importError.textContent='CSV 内容超过 10 MB。';return;}
      return void handleImportFile(new File([pasted],'粘贴内容.csv',{type:'text/csv'}));
    }
    if(!ui.import)return;
    importError.textContent='';
    if(feature==='replace-import-file')return resetImport();
    if(feature==='commit-import'){
      try{await saveImport();}
      catch(error){importError.textContent=error.message;}
      return;
    }
    if(importFilter){ui.import.filter=importFilter;ui.importPage=1;return renderImport(true);}
    if(importPage)return goToImportPage(importPage);
    if(importBatch!==undefined)return batchCategory(Number(importBatch));
    if(importCancel!==undefined){$('#imp-batch').hidden=true;return;}
    if(importApply!==undefined){
      const row=ui.import.rows[Number(importApply)],category=$('#imp-batch select').value;
      const group=ui.import.merchants.get(merchantKey(row));
      for(const other of group)classify(other,category,'按同一商户批量修改');
      renderImport();
    }
    if(feature==='select-safe-import'||feature==='clear-import'){
      ui.import.recheckSelection=false;
      // Transactions and their recoveries can arrive in either order.
      for(const row of ui.import.rows){
        if(feature==='clear-import')row.selected=false;
        else if(!row.entry.relatedId&&!row.duplicate&&!review(row))row.selected=true;
      }
      if(feature==='select-safe-import'){
        for(const row of ui.import.rows){
          if(row.entry.relatedId&&!row.selected&&!row.duplicate&&!review(row)){
            row.selected=true;
            addRecovery(row.entry);
          }
        }
      }
      renderImport();
    }
  });

  document.addEventListener('change',event=>{
    const el=event.target;
    if(el.id==='entry-kind'){
      const category=refreshEntryExtras();
      populateCategories($('#entry-form input[name="type"]:checked').value,category);
    }
    if(el.name==='type'){refreshEntryExtras();}
    if(el.id==='entry-related'){
      const original=book().entries.find(e=>e.id===el.value);
      $('#entry-category').disabled=!!original;
      if(original)$('#entry-category').value=original.category;
    }
    if(el.id==='template-type')templateCategories();
    if(el.id==='annual-year'){const year=Number(el.value);if(!Number.isInteger(year)||year<1900||year>2100){toast('年份须为 1900—2100。');return;}setMonth(`${year}-${state.month.slice(5)}`);}
  });
  document.addEventListener('click',async event=>{
    const button=event.target.closest('button');if(!button)return;
    if(button.dataset.calendarDate){ui.calendarDate=button.dataset.calendarDate;render();return;}
    if(button.dataset.annualMonth){state.month=button.dataset.annualMonth;setView('transactions');return;}
    if(button.dataset.templateEdit){openTemplate(button.dataset.templateEdit);return;}
    if(button.dataset.templateDelete){const t=(book().recurring||[]).find(t=>t.id===button.dataset.templateDelete);if(!t)return;const expected=JSON.stringify(t);showConfirm('删除这个固定账单模板？',`“${t.name}”将不再生成待办。已入账的历史记录保留。`,'删除模板',()=>{if(JSON.stringify((book().recurring||[]).find(x=>x.id===t.id))!==expected){toast('模板已在另一页修改，请重新核对后删除。');return false;}return commit({...book(),recurring:book().recurring.filter(x=>x.id!==t.id)},'模板已删除');});return;}
    if(button.dataset.occurrence){
      const item=F.occurrences(book(),state.month).find(x=>x.template.id===button.dataset.occurrence);if(!item||item.existing)return;
      const mode=state.mode,month=state.month,template={...item.template};
      showConfirm('确认这笔固定账单？',`${item.date} · ${template.name} · ${template.type==='income'?'收入':'支出'} ¥${fmt(template.amount)}。确认后记入${mode==='demo'?'示例账本':'我的账本'}。`,'确认入账',()=>{if(state.mode!==mode||JSON.stringify((book().recurring||[]).find(t=>t.id===template.id))!==JSON.stringify(template)){toast('账本或模板已改变，请重新确认。');return false;}return commit({...book(),entries:[...book().entries,F.templateEntry(template,month)]},'固定账单已入账');});return;
    }
    if(button.dataset.keepPair!==undefined){const pair=F.duplicatePairs(book())[Number(button.dataset.keepPair)];if(pair)await commit({...book(),ignoredDuplicates:[...(book().ignoredDuplicates||[]),pair.key]},'已确认两笔都保留');return;}
    if(button.dataset.recover){const e=book().entries.find(e=>e.id===button.dataset.recover);if(!e)return;openEntry();$('#entry-kind').value='reimbursement';$('#entry-related').innerHTML=recoveryOptions(e.id);refreshEntryExtras();populateCategories('income',e.category);$('#entry-amount').value=(F.remaining(book(),e.id)/100).toFixed(2);$('#entry-date').value=L.localDate();$('#entry-note').value=('报销到账 · '+(e.note||e.category)).slice(0,100);return;}
    const action=button.dataset.feature;
    if(action==='import')openImport();
    if(action==='new-template')openTemplate();
    if(action==='calendar-add'){openEntry();$('#entry-date').value=ui.calendarDate;}
    if(action==='new-refund'){openEntry();$('#entry-kind').value='refund';refreshEntryExtras();populateCategories('income');}
    if(action==='copy-budgets'){const prev=L.shiftMonth(state.month,-1);$('#feature-total-budget').value=book().budgets[prev]?(book().budgets[prev]/100).toFixed(2):'';document.querySelectorAll('[data-category-budget]').forEach(input=>{const value=book().categoryBudgets?.[prev]?.[input.dataset.categoryBudget]||0;input.value=value?(value/100).toFixed(2):'';});toast('已填入上月预算，点击保存后生效。');}
    if(action==='reset-duplicates')showConfirm('重新检查已确认项？','之前选择“两笔都保留”的记录将重新参与检查。账单不会删除。','重新检查',()=>commit({...book(),ignoredDuplicates:[]},'已重新检查重复项'));
  });
  $('#template-form').addEventListener('submit',async event=>{
    event.preventDefault();if(ui.templateBusy)return;
    try{
      if(state.mode!==ui.templateMode)throw Error('账本已切换，请重新打开模板。');
      if(ui.template&&JSON.stringify((book().recurring||[]).find(t=>t.id===ui.template.id))!==JSON.stringify(ui.template))throw Error('模板已在另一页修改，请关闭后重新打开。');
      const template=L.validateTemplate({id:ui.template?.id||L.uid(),name:$('#template-name').value.trim(),type:$('#template-type').value,category:$('#template-category').value,amount:L.cents($('#template-amount').value),day:Number($('#template-day').value),startMonth:$('#template-start').value,endMonth:$('#template-end').value,active:$('#template-active').checked});
      const recurring=[...(book().recurring||[]).filter(t=>t.id!==template.id),template];ui.templateBusy=true;$('#template-form button[type="submit"]').disabled=true;
      if(await commit({...book(),recurring},'固定账单模板已保存'))templateDialog.close();
    }catch(error){$('#template-error').textContent=error.message;}
    finally{ui.templateBusy=false;$('#template-form button[type="submit"]').disabled=false;}
  });
  document.addEventListener('submit',async event=>{
    if(event.target.id!=='category-budget-form')return;event.preventDefault();if(ui.actionBusy)return;
    try{
      const money=input=>!input.value.trim()||Number(input.value)===0?0:L.cents(input.value),budgets={...book().budgets},categoryBudgets={...book().categoryBudgets},values={};
      const total=money($('#feature-total-budget'));if(total)budgets[state.month]=total;else delete budgets[state.month];
      document.querySelectorAll('[data-category-budget]').forEach(input=>{const value=money(input);if(value)values[input.dataset.categoryBudget]=value;});if(Object.keys(values).length)categoryBudgets[state.month]=values;else delete categoryBudgets[state.month];
      ui.actionBusy=true;event.target.querySelector('button[type="submit"]').disabled=true;await commit({...book(),budgets,categoryBudgets},'本月总预算和分类预算已保存');
    }catch(error){$('#category-budget-error').textContent=error.message;}
    finally{ui.actionBusy=false;const submit=$('#category-budget-form button[type="submit"]');if(submit)submit.disabled=false;}
  });
  document.addEventListener('ledger:render',()=>{
    if(['duplicates','claims'].includes(state.view))document.querySelector('[data-view="tools"]').classList.add('active');
  });
  $('#data-dialog .import-area p').textContent='支持月见 JSON、微信／支付宝 CSV 与 XLSX';
  $('#import-file').accept='.json,.csv,.xlsx';
  $('#data-dialog .import-hint').textContent='支付账单会先打开智能预览，可改分类、检查退款和重复项；JSON 用于完整备份恢复。';
  render();
})();

'use strict';
const Insights = window.MoonInsights;
const sources = {wechat:'微信支付', alipay:'支付宝', csv:'月见 CSV', recurring:'固定账单', manual:'手动记账'};
const flowTabs = {all:'全部',expense:'支出',income:'收入',recovery:'退款与报销',transfer:'内部转账',net:'净支出'};
let chartRange = '6';

function amountLabel(cents) {
  return (cents < 0 ? '−' : '') + '¥' + fmt(Math.abs(cents));
}
function summaryValue(amount) {
  return `<strong class="value" style="--digits:${fmt(amount).length}">${amount<0?'−':''}<span>¥</span>${fmt(Math.abs(amount))}</strong>`;
}
function comparison(current, previous, key) {
  if (!previous?.count || previous[key] <= 0) return '<span>上月无可比数据</span>';
  const diff = current[key] - previous[key];
  if (!diff) return '<span>与上月持平</span>';
  const better = key === 'expense' ? diff < 0 : diff > 0;
  const change = Math.abs(diff / previous[key] * 100);
  return `<span>较上月</span><b class="${better?'favorable':'higher'}" title="上月 ${amountLabel(previous[key])}">${icon(diff>0?'rise':'fall')}${change<.05?'&lt;0.1':change.toFixed(1)}%</b>`;
}
function smoothLine(points) {
  return points.map(([x,y],i)=>{
    if (!i) return `M${x} ${y}`;
    const [x0,y0] = points[i-1], dx = (x-x0)*.43;
    return `C${x0+dx} ${y0} ${x-dx} ${y} ${x} ${y}`;
  }).join(' ');
}
function sparkline(months,key) {
  if (months.filter(m=>m.count).length < 2) return '';
  const data = months.map(m=>m[key]);
  const lo = Math.min(...data), span = Math.max(...data)-lo || 1;
  const path = smoothLine(data.map((n,i)=>[1+i*78/(data.length-1),24-20*(n-lo)/span]));
  return `<svg class="micro" viewBox="0 0 80 30" aria-hidden="true">
    <defs><linearGradient id="mini-${key}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <path d="${path}V30H1Z" fill="url(#mini-${key})"/><path d="${path}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
}
function summaryCards(report) {
  const {current:c,previous:p,months} = report;
  const budget = book().budgets[state.month] || 0;
  const used = budget ? Math.max(0,c.expense) / budget * 100 : 0;
  let budgetTitle='月度预算';
  if(budget)budgetTitle=c.expense>budget?'预算超支':'预算剩余';
  const balanceRate = c.income ? (c.balance/c.income*100).toFixed(1)+'%' : '—';
  return `<div class="overview-stats">
    <button class="metric balance" data-action="analysis">
      <span class="metric-title">本月结余</span>${summaryValue(c.balance)}
      <span class="metric-base">结余率 <strong>${balanceRate}</strong></span>
    </button>
    ${[['income','本月收入','incoming'],['expense','本月净支出','outgoing']].map(([key,label,glyph])=>`
      <button class="metric metric-${key}" data-flow="${key==='income'?'income':'net'}">
        <span class="metric-title"><i>${icon(glyph)}</i>${label}</span>${summaryValue(c[key])}
        <span class="metric-base">${comparison(c,p,key)}${sparkline(months.slice(-6),key)}</span>
      </button>`).join('')}
    <button class="metric metric-budget" data-action="budget">
      <span class="metric-title"><i>${icon('wallet')}</i>${budgetTitle}</span>
      ${budget?summaryValue(Math.abs(budget-c.expense)):'<strong class="budget-none">设置预算</strong>'}
      <span class="meter"><span style="width:${Math.min(used,100)}%;${used>100?'background:var(--orange)':''}"></span></span>
      <span class="budget-caption">${budget?`<span>已用 ${used.toFixed(1)}%</span><span>共 ¥${compact(budget)}</span>`:'设置本月支出上限'}</span>
    </button>
  </div>`;
}

function axisScale(values) {
  const low = Math.min(0,...values), high = Math.max(0,...values);
  const step = Math.max(1,(high-low)/4);
  const unit = 10**Math.floor(Math.log10(step));
  const size = [1,1.25,1.5,2,2.5,3,4,5,6,7.5,8,10].map(v=>Math.ceil(v*unit)).find(v=>v>=step);
  const floor = Math.floor(low/size)*size;
  const ceiling = Math.max(floor+4*size, Math.ceil(high/size)*size);
  return {floor,ceiling,steps:(ceiling-floor)/size,size};
}
function trend(report) {
  const isDaily = chartRange === 'daily';
  const series = isDaily ? report.daily : report.months.slice(-Number(chartRange));
  const {floor,ceiling,steps,size} = axisScale(series.flatMap(m=>[m.income,m.expense]));
  const left = i=>series.length===1?50:i*100/(series.length-1);
  const top = value=>(ceiling-value)/(ceiling-floor)*100;
  const line = (key, color) => {
    if(series.length===1)return ''; // The point markers already show the only observation.
    const pts = series.map((v,i)=>[left(i)*6,top(v[key])*2]);
    const d = isDaily?'M'+pts.map(p=>p.join(' ')).join(' L'):smoothLine(pts);
    return `<defs><linearGradient id="trend-${key}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".16"/><stop offset="1" stop-color="${color}" stop-opacity=".01"/></linearGradient></defs>
      <path d="${d} L600 ${top(0)*2} H0 Z" fill="url(#trend-${key})"/>
      <path d="${d}" stroke="${color}" stroke-width="2.6" vector-effect="non-scaling-stroke" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  };
  const showTick = i => isDaily ? (i===0||i===series.length-1||(i%5===0 && series.length-1-i>=3)) : true;
  let axisWidth = 0;
  const ticks = Array.from({length:steps+1},(_,i)=>{
    const n = ceiling-i*size;
    const label = Math.abs(n)>=10000000 ? (n/1000000).toLocaleString('zh-CN')+'万' : compact(n);
    axisWidth = Math.max(axisWidth, label.length);
    return `<div class="tick ${n===0?'zero':''}" style="top:${top(n)}%"><span>${label}</span></div>`;
  }).join('');
  const points = series.map((m,i)=>{
    let align='';
    if(left(i)>62)align='align-left';
    if(left(i)<38)align='align-right';
    const desc = `${m.key} 收入 ${amountLabel(m.income)}，净支出 ${amountLabel(m.expense)}`;
    return `<button class="probe ${i%2?'odd':''}" data-period="${m.key}" aria-label="查看 ${desc} 的账单" style="left:${left(i)}%;width:${100/Math.max(1,series.length-1)}%">
      ${['income','expense'].map(k=>`<i class="dot-${k}" style="top:${top(m[k])}%"></i>`).join('')}
      ${showTick(i)?`<span class="x-label">${Number(m.key.slice(-2))}${isDaily?'日':'月'}</span>`:''}
      <span class="point-tip ${align}" style="--plot-center:${50+(50-left(i))*Math.max(1,series.length-1)}%">
        <strong>${m.key}</strong><span>收入　 ${amountLabel(m.income)}</span><span>净支出 ${amountLabel(m.expense)}</span><span>结余　 ${amountLabel(m.balance)}</span>
      </span>
    </button>`;
  }).join('');
  return `<section class="panel graph-panel">
    <div class="panel-heading"><h2>收支趋势</h2>
      <div class="line-legend"><span>收入</span><span>净支出</span></div>
      <select aria-label="趋势范围" id="range">${[['6','近 6 个月'],['12','近 12 个月'],['daily','本月每日']].map(([val,label])=>`<option value="${val}" ${chartRange===val?'selected':''}>${label}</option>`).join('')}</select>
    </div>
    ${series.some(m=>m.count)?`<div class="plot ${({daily:'daily','12':'year'})[chartRange]||''}" style="--axis-width:${axisWidth}">${ticks}
      <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">${line('income','#7062e7')}${line('expense','#f59557')}</svg>
      ${points}</div>`:noChart('这段时间没有收支记录')}
  </section>`;
}
function noChart(label) {
  return `<div class="no-chart">${icon('chart')}${label}<button class="text-button" data-feature="import">导入账单</button></div>`;
}

function distribution(report) {
  const {items,positive,current} = report;
  const segments = items.filter(c=>c.expense>0);
  if (segments.length>5) {
    const rest=segments.splice(4);
    segments.push({name:'其余分类',expense:rest.reduce((a,c)=>a+c.expense,0),color:'#b8bfd6',group:true});
  }
  let start = 0;
  const rings = segments.map(c=>{
    const pct = c.expense/positive*100, gap = segments.length>1?Math.min(.65,pct*.12):0;
    const result = `<circle cx="90" cy="90" r="75" fill="none" stroke="${c.color}" stroke-width="25" pathLength="100"
      stroke-dasharray="${pct-gap} ${100-pct+gap}" stroke-dashoffset="${-start}" transform="rotate(-90 90 90)"><title>${c.name} ${amountLabel(c.expense)}</title></circle>`;
    start += pct;
    return result;
  }).join('');
  const rows = segments.map(c=>`<button class="slice" ${c.group?'data-action="analysis"':`data-category="${c.name}"`}>
    <i style="background:${c.color}"></i><span>${c.name}</span><b>${(c.expense/positive*100).toFixed(1)}%</b>
  </button>`).join('');
  const excluded = positive-current.expense;
  return `<section class="panel share-panel">
    <div class="panel-heading"><h2>支出分类</h2><button class="text-button" data-action="analysis">查看分析 ${icon('chevronRight')}</button></div>
    ${positive?`<div class="share-body">
      <div class="ring"><svg viewBox="0 0 180 180" role="img" aria-label="分类正净支出占比">${rings}</svg>
      <div><span>${excluded?'正向净支出':'本月净支出'}</span><strong style="--length:${fmt(positive).length}">¥${fmt(positive)}</strong></div></div>
      <div class="slices">${rows}</div></div>`:noChart('本月没有净支出为正的分类')}
    ${excluded?`<p class="deducted">另有 ¥${fmt(excluded)} 净冲减，未计入占比</p>`:''}
  </section>`;
}
function charts(r) {
  return `<div class="charts-grid">${trend(r)}${distribution(r)}</div>`;
}
function overview() {
  const r = Insights.report(book(),state.month);
  return summaryCards(r)+charts(r)+transactions(false);
}
function analysis() {
  const r = Insights.report(book(),state.month), c=r.current;
  const mini = [
    ['消费总额',amountLabel(c.gross),'expense'],['退款与报销',amountLabel(c.recovery),'recovery'],
    ['净支出',amountLabel(c.expense),'net'],['日均净支出',r.average===null?'—':amountLabel(r.average),'average']
  ];
  return `<section class="panel analysis-sum">${mini.map(([title,value,key])=>`<button data-flow="${key}" ${key==="average"&&!r.elapsed?"disabled":""}><span>${title}</span><strong>${value}</strong></button>`).join('')}
    <p>净支出按到账日期扣除退款和报销，已排除 ${r.transfers} 笔内部转账。${r.elapsed?`日均按已过的 ${r.elapsed} 个自然日计算，包含零消费日。`:'未来月份暂不计算日均。'}${r.futureCount?`月合计含 ${r.futureCount} 笔未来账单。`:''}</p></section>
    ${charts(r)}
    <section class="panel analysis-table">
      <div class="panel-heading"><h2>分类明细</h2><span class="table-hint">占比仅统计净支出为正的分类</span></div>
      <div class="table-scroll"><table><thead><tr><th>分类</th><th>笔数</th><th>消费总额</th><th>退款与报销</th><th>净支出</th><th>占比</th></tr></thead><tbody>
      ${r.items.map(row=>`<tr><td><button class="text-button" data-category="${row.name}"><i style="background:${row.color}"></i>${row.name}</button></td>
        <td>${row.count}</td><td>${amountLabel(row.gross)}</td><td>${amountLabel(row.recovery)}</td><td>${amountLabel(row.expense)}</td><td>${row.expense>0?(row.expense/r.positive*100).toFixed(1)+'%':'—'}</td></tr>`).join('')}
      </tbody></table></div>${r.items.length?'':noChart('暂无分类记录')}
    </section>`;
}

function selectBox(id,title,values,current) {
  return `<select class="category-filter" id="${id}" aria-label="${title}">${Object.entries(values).map(([key,label])=>
    `<option value="${key}" ${key===current?'selected':''}>${esc(label)}</option>`).join('')}</select>`;
}
function transactions(full) {
  const rows = Insights.selectRows(book(), full ? state : {month: state.month});
  const pageSize=10, pages=Math.max(1,Math.ceil(rows.length/pageSize));
  state.page=Math.min(state.page,pages);
  const visible=full?rows.slice((state.page-1)*pageSize,state.page*pageSize):rows.slice(0,5);
  const totals = Insights.totals(rows);
  const toolbar = `<div class="transactions-toolbar">
    ${state.date||state.through?`<button class="text-button" id="clear-day">${state.date||"截至 "+state.through}${icon("x")}</button>`:""}
    <label class="search-input">${icon('search')}<input id="search-transactions" placeholder="搜索备注、日期或交易号" aria-label="搜索账单" value="${esc(state.search)}"></label>
    ${selectBox('flow-filter','收支类型',flowTabs,state.filter)}
    ${selectBox('category-filter','账单分类',{all:'所有分类',...Object.fromEntries(Object.values(L.categories).flat().map(v=>[v,v]))},state.category)}
    ${selectBox('source-filter','账单来源',{all:'所有来源',...sources},state.source)}
    <button class="text-button" data-view="transactions">重置</button>
  </div>`;
  const body = visible.map(e=>{
    const origin=Insights.originOf(e), kind=Insights.flow(e);
    const title=e.note||e.category;
    const category=catIcon(e.category);
    let sign='';
    if(kind!=='transfer')sign=e.type==='income'?'+':'−';
    return `<tr>
      <td><button class="transaction-name" data-edit="${esc(e.id)}" title="${esc(title)}">
        <span class="category-icon glyph-${category}">${icon(category)}</span><span class="row-title">${esc(title)}${window.MoonFeaturesUI?.entryBadge(e)||''}<small>${e.date} · ${esc(e.category)} · ${sources[origin]}${e.legacySourceId?' · 旧交易号待核对':''}</small></span></button></td>
      <td><span class="tag">${esc(e.category)}</span></td>
      <td><span class="origin ${origin}">${icon(origin)}${sources[origin]}</span></td>
      <td>${e.date}</td><td class="money-cell ${kind}">${sign}¥${fmt(e.amount)}</td>
      <td><div class="row-actions"><button class="icon-button" data-edit="${esc(e.id)}" aria-label="编辑 ${esc(title)}">${icon('edit')}</button>
        <button class="icon-button" data-delete="${esc(e.id)}" aria-label="删除 ${esc(title)}">${icon('trash')}</button></div></td>
    </tr>`;
  }).join('');
  const nothing=L.forMonth(book(),state.month).length===0;
  return `${full?toolbar:''}<section class="panel transactions-panel">
    <div class="panel-heading"><h2>${full?'账单明细':'最近账单'}</h2>
      ${full?`<span class="table-hint">${rows.length} 笔</span><button class="text-button" data-action="export-csv">${icon('download')}导出整月</button>`:
        `<button class="text-button" data-action="transactions">查看全部 ${icon('chevronRight')}</button>`}
    </div>
    ${visible.length?`<div class="table-scroll"><table class="records"><thead><tr><th>账单名称</th><th>分类</th><th>来源</th><th>日期</th><th>金额</th><th>操作</th></tr></thead><tbody>${body}</tbody></table></div>`:
      `<div class="empty-state">${icon('inbox')}<strong>${nothing?'本月还没有账单':'没有符合条件的账单'}</strong>
        ${nothing?'<button class="button secondary" data-feature="import">导入账单</button>':'<button class="text-button" data-view="transactions">清除筛选</button>'}</div>`}
    ${full?`<div class="table-bottom"><span>筛选合计　收入 ${amountLabel(totals.income)}　净支出 ${amountLabel(totals.expense)}</span>
      ${pages>1?`<div class="pagination"><button data-page="${state.page-1}" ${state.page===1?'disabled':''} aria-label="上一页">${icon('chevronLeft')}</button>${state.page} / ${pages}<button data-page="${state.page+1}" ${state.page===pages?'disabled':''} aria-label="下一页">${icon('chevronRight')}</button></div>`:''}</div>`:''}
  </section>`;
}

function renderMonthOptions(year) {
  const active=Number(state.month.slice(0,4));
  $('#picker-year').value=year;
  $('[data-year="-1"]').disabled=year<=1900;
  $('[data-year="1"]').disabled=year>=2100;
  const options=$('#month-options');
  if(!options.children.length)options.innerHTML=Array.from({length:12},(_,i)=>`<button data-month="${i+1}">${i+1} 月</button>`).join('');
  for(const button of options.children){
    button.classList.toggle('selected',year===active&&Number(button.dataset.month)===Number(state.month.slice(5)));
  }
}
document.addEventListener('click',event=>{
  const b=event.target.closest('button');
  if (!b) return;
  const menu=$('#month-dialog');
  if (b.id==='period-open') {
    renderMonthOptions(Number(state.month.slice(0,4)));
    menu.showModal();
  }
  if (b.dataset.year || b.dataset.month) {
    const year=Number($('#picker-year').value);
    if (!$('#picker-year').validity.valid) return $('#picker-year').reportValidity();
    if (b.dataset.year) renderMonthOptions(Math.min(2100,Math.max(1900,year+Number(b.dataset.year))));
    else {
      setMonth(year+'-'+b.dataset.month.padStart(2,'0'));
      menu.close();
    }
  }
  if (b.id==='this-month') {setMonth(L.monthNow()); menu.close();}
  if (b.dataset.period) {
    const date = b.dataset.period;
    state.month=date.slice(0,7);
    setView('transactions',{date:date.length>7?date:''});
  }
  if(b.id==='clear-day'){state.date='';state.through='';state.page=1;render();}
  if(b.dataset.flow==='average') return setView('transactions',{filter:'net',through:state.month===L.monthNow()?L.localDate():''});
  if (b.dataset.flow) setView('transactions',{filter:b.dataset.flow});
});
document.addEventListener('change',event=>{
  if (event.target.id==='range') {
    chartRange=event.target.value;
    const chart=$('.graph-panel');
    chart.outerHTML=trend(Insights.report(book(),state.month));
    $('#range').focus({preventScroll:true});
  }
  if (event.target.id==='picker-year' && event.target.validity.valid) renderMonthOptions(Number(event.target.value));
  if (event.target.id==='flow-filter'||event.target.id==='source-filter') {
    state[event.target.id==='flow-filter'?'filter':'source']=event.target.value;
    state.page=1;
    render();
  }
});

/* Inventory workspace interface. */
(function(){
  'use strict';
  const $=s=>document.querySelector(s);
  const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const e=escapeHTML;
  const paths={
    grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    box:'m12 3 9 5v9l-9 5-9-5V8l9-5Zm0 10 9-5m-9 5L3 8m9 5v9M7 5.8l9 5',
    truck:'M1 4h13v13H1zM14 9h5l3 4v4h-8M5 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm13 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    move:'M3 7h17m-5-5 5 5-5 5M21 17H4m5-5-5 5 5 5',
    history:'M3 11a9 9 0 1 1 2 7M3 4v7h7m2-5v6l4 2',
    chart:'M4 3v18h17M9 17v-5m5 5V7m5 10v-7',
    alert:'m12 3 10 18H2L12 3Zm0 6v5m0 3v.5',
    search:'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15Zm5.5-2 5 5',
    arrow:'M4 12h16m-6-6 6 6-6 6',plus:'M12 5v14M5 12h14',
    down:'M12 3v14m-5-5 5 5 5-5M4 18v3h16v-3',up:'M12 21V4m-5 5 5-5 5 5',
    edit:'m15 4 5 5M3 21l5-1L21 7l-5-5L3 15v6Z',
    chevron:'m9 5 7 7-7 7',close:'m6 6 12 12M6 18 18 6',
    info:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-12v7m0-11v.5',
    calendar:'M4 5h16v16H4zM4 10h16M8 2v6m8-6v6',
    logout:'M9 3H3v18h6m5-15 6 6-6 6M8 12h12',
    menu:'M3 6h18M3 12h18M3 18h18',check:'m5 12 4 4L19 6',
    leaf:'M20 3C6 2 2 10 7 17c7 5 15 1 13-14ZM4 21l12-13',
    bottle:'M9 2h6v5l3 4v11H6V11l3-4V2Zm-3 12h12',
    pin:'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Zm-7 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    print:'M6 9V2h12v7M6 18H2V9h20v9h-4M6 14h12v8H6z',
    reset:'M4 9a9 9 0 1 1 0 7M4 3v6h6',
    file:'M14 2H4v20h16V8l-6-6Zm0 0v6h6M8 13h8m-8 4h8',
    lock:'M5 10h14v12H5zM8 10V6a4 4 0 0 1 8 0v4m-4 5v3',
    eye:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    stop:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20ZM5 5l14 14'
  };
  const icon=name=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]||paths.box}"/></svg>`;
  const quantity=n=>n==null?'—':Number(n).toLocaleString('en-GB',{maximumFractionDigits:3});
  const unit=(p,n=p.quantity)=>p.unit==='kg'?'kg':p.unit+(Number(n)===1?'':'s');
  const units=(p,n=p.quantity)=>n==null?'—':`${quantity(n)} ${e(unit(p,n))}`;
  const signed=n=>(n>0?'+':'')+quantity(n);
  const when=iso=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/St_Lucia',hour:'2-digit',minute:'2-digit'}).format(new Date(iso));
  const dateLabel=iso=>new Intl.DateTimeFormat('en-GB',{timeZone:'America/St_Lucia',day:'numeric',month:'short'}).format(new Date(iso));
  const localDay=InventoryTime.day;
  let calendarDay=localDay(),historyTracksToday=false,reportTracksToday=false;
  const freshHistory=()=>({q:'',type:'',product:'',from:'',to:'',page:1});
  const service=InventoryAPI;
  let user=null;
  let data=service.snapshot();
  let route='dashboard';
  let productFilters={q:'',status:'active',supplier:'',page:1};
  let supplierFilters={q:'',status:'active',page:1};
  let historyFilters=freshHistory();
  let reportFilters={type:'current',supplier:'',location:'',from:'',to:''};
  let stockType='RECEIVE',stockProduct='',activeReceiptDraft=null;
  let modalContext=null,toastTimer;
  const pageSize=8;
  const titles={dashboard:'Overview',products:'Products',suppliers:'Suppliers',stock:'Stock movements',low:'Low stock',history:'Movement history',reports:'Reports'};
  const can=action=>!!user&&profileCan(user.role,action);
  const supplierName=id=>data.suppliers.find(s=>s.id===id)?.name||'No supplier';
  const productById=id=>data.products.find(p=>p.id===id);
  const userName=id=>id===user?.id?user.name:data.transactions.find(t=>t.actorId===id)?.actorName||'Unknown user';
  const activeProducts=()=>data.products.filter(p=>p.active);
  const lowProducts=()=>activeProducts().filter(p=>p.quantity<=p.reorder);
  const status=p=>!p.active?'inactive':p.quantity===0?'out':p.quantity<=p.reorder?'low':'ok';
  const badge=p=>`<span class="badge ${status(p)}"><span class="dot"></span>${{inactive:'Inactive',out:'Out of stock',low:'Low stock',ok:'In stock'}[status(p)]}</span>`;
  const typeLabel=t=>({RECEIVE:'Received',ISSUE:'Issued',ADJUSTMENT:'Adjusted'}[t]);
  const typeBadge=t=>`<span class="badge ${t.toLowerCase()}">${typeLabel(t)}</span>`;
  const art=p=>`<span class="product-art" data-cat="${e(p.category)}">${icon(p.category==='Produce'?'leaf':p.unit==='bottle'?'bottle':'box')}</span>`;
  const productCell=p=>`<div class="product-cell">${art(p)}<div><button class="product-title" data-action="product-detail" data-id="${e(p.id)}">${e(p.name)}</button><div class="sub">${e(p.code)} <span aria-hidden="true">·</span> ${e(p.category)}</div></div></div>`;
  const option=(value,label,selected)=>`<option value="${e(value)}" ${String(value)===String(selected)?'selected':''}>${e(label)}</option>`;
  const empty=(title,message,action='')=>`<div class="empty">${icon('box')}<h3>${e(title)}</h3><p>${e(message)}</p>${action}</div>`;
  const btn=(text,action,ico='plus',primary=false,extra='')=>`<button type="button" class="btn ${primary?'primary':''}" data-action="${action}" ${extra}>${icon(ico)}${text}</button>`;
  function notify(message){clearTimeout(toastTimer);$('#toast').textContent=message;$('#toast').classList.add('show');toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),5500);}
  function navLink(key,label,ico,count=''){return `<a class="nav-link ${route===key?'active':''}" ${route===key?'aria-current="page"':''} href="#${key}">${icon(ico)}${label}${count!==''?`<span class="nav-count">${count}</span>`:''}</a>`;}
  function shell(){
    $('#app').innerHTML=`<div class="overlay" data-action="menu-close"></div><aside class="sidebar" aria-label="Main navigation">
      <a class="brand" href="#dashboard"><img src="assets/mark.svg" alt=""><div><div class="brand-name">Island Stock</div><div class="brand-sub">Inventory workspace</div></div></a>
      <nav><div class="nav-label">Workspace</div>${navLink('dashboard','Overview','grid')}${navLink('products','Products','box')}${navLink('suppliers','Suppliers','truck')}${navLink('stock','Stock movements','move')}
      <div class="nav-label second">Insights</div>${navLink('low','Low stock','alert',lowProducts().length)}${navLink('history','Movement history','history')}${can('report')?navLink('reports','Reports','chart'):''}</nav>
      <div class="sidebar-bottom"><button class="side-help" data-action="refresh-inventory">${icon('reset')}Refresh inventory</button><a class="side-help" href="guide.html">${icon('file')}User guide</a><button class="side-help" data-action="guide">${icon('info')}About Island Stock</button>
      <button class="profile" data-action="profiles" aria-label="Account: ${e(user.name)}"><span class="avatar">${e(user.initials)}</span><span><span class="profile-name">${e(user.name)}</span><br><span class="role">${e(user.label)}</span></span>${icon('chevron')}</button></div></aside>
      <div class="shell"><header class="topbar"><button class="mobile-toggle" data-action="menu" aria-label="Open navigation" aria-expanded="false">${icon('menu')}</button><div class="breadcrumb">Workspace ${icon('chevron')}<span class="current">${titles[route]}</span></div><div class="top-actions"><form class="search-global" id="global-search" role="search">${icon('search')}<input name="search" aria-label="Search all products" placeholder="Find a product…"><span class="key-hint">/</span></form><span class="day-label">${icon('calendar')}<span data-current-date>${InventoryTime.date()}</span> <span class="badge inactive">Saint Lucia</span></span></div></header>
      <main class="main" id="main" tabindex="-1"><div id="screen"></div><footer class="footer"><span>Island Stock <span aria-hidden="true">/</span> Inventory Management System</span><span>Date: <span data-current-date>${InventoryTime.date()}</span></span></footer></main></div>`;
  }
  function heading(title,description,actions='',eyebrow='Inventory workspace'){
    return `<div class="page-heading"><div><div class="eyebrow">${e(eyebrow)}</div><h1>${e(title)}</h1><p class="subtitle">${e(description)}</p></div>${actions?`<div class="heading-actions">${actions}</div>`:''}</div>`;
  }
  function tableProducts(list,{compact=false,report=false}={}){
    if(!list.length)return empty('No products found','Try a different search or filter.');
    return `<div class="table-scroll" role="region" aria-label="Scrollable results" tabindex="0"><table class="table"><thead><tr><th scope="col">Product</th>${!compact?'<th scope="col">Supplier</th><th scope="col">Location</th>':''}<th scope="col" class="num">Available</th><th scope="col" class="num">Reorder</th><th scope="col">Status</th>${!report?'<th scope="col"><span class="sr-only">Actions</span></th>':''}</tr></thead><tbody>${list.map(p=>`<tr><td>${productCell(p)}</td>${!compact?`<td>${e(supplierName(p.supplierId))}</td><td><span class="muted">${e(p.location)}</span></td>`:''}<td class="num"><span class="strong ${p.quantity===0?'negative':''}">${quantity(p.quantity)}</span> <span class="muted small">${e(unit(p))}</span></td><td class="num muted">${quantity(p.reorder)}</td><td>${badge(p)}</td>${!report?`<td><div class="row-actions">${can('maintain')&&!compact?`<button class="icon-button" data-action="edit-product" data-id="${e(p.id)}" aria-label="Edit ${e(p.name)}">${icon('edit')}</button>`:''}<button class="icon-button" data-action="${compact&&can('move')?'receive-product':'product-detail'}" data-id="${e(p.id)}" aria-label="${compact&&can('move')?'Receive stock for':'View'} ${e(p.name)}">${icon(compact&&can('move')?'plus':'chevron')}</button></div></td>`:''}</tr>`).join('')}</tbody></table></div>`;
  }
  function activityRows(list){return list.map(t=>{const p=productById(t.productId);return `<div class="activity-row"><span class="activity-icon ${t.type.toLowerCase()}">${icon(t.type==='RECEIVE'?'down':t.type==='ISSUE'?'up':'edit')}</span><div class="activity-copy"><div class="activity-title">${typeLabel(t.type)} ${quantity(t.quantity)} ${e(unit(p,t.quantity))}</div><div class="activity-detail">${e(p.name)}</div><div class="activity-meta">${dateLabel(t.createdAt)} · ${when(t.createdAt)} · ${e(userName(t.actorId).split(' ')[0])} · ${e(t.id)}</div></div></div>`;}).join('');}
  function renderDashboard(){
    const active=activeProducts(),low=lowProducts(),out=active.filter(p=>p.quantity===0),today=data.transactions.filter(t=>localDay(t.createdAt)===localDay());
    const healthy=active.length-low.length,lowOnly=low.length-out.length;
    $('#screen').innerHTML=heading('A clear view of your inventory.','Monitor stock, spot shortages, and keep every movement in view.',can('move')?btn('Issue stock','issue','up')+btn('Receive stock','receive','plus',true):'','Your workspace, at a glance')+
      `<div class="stats">${[
        ['Active products',active.length,'box','',`Across ${data.suppliers.filter(s=>s.active).length} active suppliers`,'all-products'],
        ['Low stock',low.length,'alert','amber','At or below the reorder level','low'],
        ['Out of stock',out.length,'box','red','Included in the low-stock count','out'],
        ['Movements today',today.length,'move','','Receipts, issues & adjustments','history']
      ].map(([label,value,ico,color,note,action])=>`<button class="stat" data-action="${action}"><span class="stat-head">${label}<span class="stat-icon ${color}">${icon(ico)}</span></span><div class="stat-number mono">${value}</div><div class="stat-note">${note}</div></button>`).join('')}</div>
      <div class="dashboard-grid"><section class="panel"><div class="panel-head"><div><h2>Items needing attention <span class="mini-count">${low.length}</span></h2><p>Replenish these products to stay above their reorder levels.</p></div><a class="text-button" href="#low">View all ${icon('arrow')}</a></div>${low.length?tableProducts(low.slice(0,4),{compact:true}):empty('Stock levels look healthy','All active products are above their reorder levels.')}
      <div class="panel-foot"><span>Quantities are shown in each product’s own unit.</span></div></section>
      <section class="panel"><div class="panel-head"><div><h2>Recent activity</h2><p>Latest movements in your workspace</p></div><span class="badge inactive">Latest</span></div><div class="activity">${activityRows([...data.transactions].reverse().slice(0,4))}</div><div class="panel-foot"><a class="text-button" href="#history">View movement history ${icon('arrow')}</a></div></section></div>
      <div class="overview-bottom"><section class="panel"><div class="panel-head"><div><h2>Stock health</h2><p>A breakdown of active products, rather than mixed-unit quantities.</p></div><span class="badge">${active.length?Math.round(healthy/active.length*100):0}% above reorder</span></div><div class="panel-body"><div class="health-bar" role="img" aria-label="${healthy} healthy, ${lowOnly} low with stock, ${out.length} out of stock"><span class="ok" style="width:${healthy/(active.length||1)*100}%"></span><span class="low" style="width:${lowOnly/(active.length||1)*100}%"></span><span class="out" style="width:${out.length/(active.length||1)*100}%"></span></div><div class="health-legend"><span><i class="legend-dot" style="background:#77ac92"></i>Healthy <strong>${healthy}</strong></span><span><i class="legend-dot" style="background:#e8bb73"></i>Low, with stock <strong>${lowOnly}</strong></span><span><i class="legend-dot" style="background:#cc7771"></i>Out of stock <strong>${out.length}</strong></span></div></div></section>
      <aside class="quick-panel">${icon('file')}<h2>Every movement tells a story.</h2><p>See what changed, who recorded it, and the resulting stock balance.</p><a class="text-button" href="#history">Explore the audit trail ${icon('arrow')}</a></aside></div>`;
  }
  function pager(total,page,kind){const max=Math.max(1,Math.ceil(total/pageSize));return `<div class="results-bar"><span>${total?`${(page-1)*pageSize+1}–${Math.min(page*pageSize,total)} of ${total}`:'0'} records</span><div class="pagination"><button class="icon-button" data-action="page" data-kind="${kind}" data-page="${page-1}" ${page<=1?'disabled':''} aria-label="Previous page">${icon('chevron').replace('class="icon"','class="icon" style="transform:rotate(180deg)"')}</button><span>${page} / ${max}</span><button class="icon-button" data-action="page" data-kind="${kind}" data-page="${page+1}" ${page>=max?'disabled':''} aria-label="Next page">${icon('chevron')}</button></div></div>`;}
  function filteredProducts(){const f=productFilters;return data.products.filter(p=>(route==='low'?p.active&&p.quantity<=p.reorder:f.status==='all'||(f.status==='inactive'?!p.active:f.status==='out'?p.active&&p.quantity===0:f.status==='low'?p.active&&p.quantity<=p.reorder:p.active))&&(!f.supplier||p.supplierIds.map(String).includes(f.supplier))&&`${p.code} ${p.name} ${p.category}`.toLowerCase().includes(f.q.toLowerCase()));}
  function renderProducts(){
    const isLow=route==='low';
    $('#screen').innerHTML=heading(isLow?'A little attention goes a long way.':'Products',isLow?'Products at or below their reorder level, including items with no stock.':'Manage your product catalogue and see exactly what is available.',can('maintain')&&!isLow?btn('Add product','add-product','plus',true):'',isLow?'Replenishment':'Inventory catalogue')+
      `<section class="panel"><div class="toolbar"><div class="toolbar-group"><label class="input-search">${icon('search')}<input aria-label="Search products" data-filter="products.q" value="${e(productFilters.q)}" placeholder="Search product or code…"></label>${!isLow?`<select class="filter-select" data-filter="products.status" aria-label="Product status">${[['active','Active products'],['all','All products'],['low','Low stock'],['out','Out of stock'],['inactive','Inactive products']].map(o=>option(...o,productFilters.status)).join('')}</select>`:''}</div><select class="filter-select" data-filter="products.supplier" aria-label="Filter products by supplier">${option('','All suppliers',productFilters.supplier)}${data.suppliers.map(s=>option(s.id,s.name,productFilters.supplier)).join('')}</select></div><div id="product-results"></div></section>`;
    updateProductResults();
  }
  function updateProductResults(){const list=filteredProducts();productFilters.page=Math.min(productFilters.page,Math.max(1,Math.ceil(list.length/pageSize)));$('#product-results').innerHTML=tableProducts(list.slice((productFilters.page-1)*pageSize,productFilters.page*pageSize))+pager(list.length,productFilters.page,'products');}
  function renderSuppliers(){
    $('#screen').innerHTML=heading('Suppliers','Keep supplier contacts and their linked products in one place.',can('maintain')?btn('Add supplier','add-supplier','plus',true):'','Your supply network')+
      `<section class="panel"><div class="toolbar"><label class="input-search">${icon('search')}<input aria-label="Search suppliers" data-filter="suppliers.q" value="${e(supplierFilters.q)}" placeholder="Search supplier or contact…"></label><select class="filter-select" data-filter="suppliers.status" aria-label="Supplier status">${[['active','Active suppliers'],['all','All suppliers'],['inactive','Inactive suppliers']].map(o=>option(...o,supplierFilters.status)).join('')}</select></div><div id="supplier-results"></div></section>`;
    updateSupplierResults();
  }
  function updateSupplierResults(){
    const f=supplierFilters,list=data.suppliers.filter(s=>(f.status==='all'||s.active===(f.status==='active'))&&`${s.name} ${s.contact} ${s.id}`.toLowerCase().includes(f.q.toLowerCase()));
    f.page=Math.min(f.page,Math.max(1,Math.ceil(list.length/pageSize)));
    $('#supplier-results').innerHTML=(list.length?`<div class="table-scroll" role="region" aria-label="Scrollable results" tabindex="0"><table class="table"><thead><tr><th>Supplier</th><th>Contact</th><th>Address</th><th class="num">Active products</th><th>Status</th><th></th></tr></thead><tbody>${list.slice((f.page-1)*pageSize,f.page*pageSize).map(s=>`<tr><td><button class="product-title" data-action="supplier-detail" data-id="${e(s.id)}">${e(s.name)}</button><div class="sub">${e(s.id)}</div></td><td>${e(s.contact)||'—'}</td><td class="mono">${e(s.address)||'—'}</td><td class="num">${data.products.filter(p=>p.active&&p.supplierIds.map(String).includes(s.id)).length}</td><td><span class="badge ${s.active?'':'inactive'}">${s.active?'Active':'Inactive'}</span></td><td><div class="row-actions">${can('maintain')?`<button class="icon-button" data-action="edit-supplier" data-id="${e(s.id)}" aria-label="Edit ${e(s.name)}">${icon('edit')}</button>`:''}<button class="icon-button" data-action="supplier-detail" data-id="${e(s.id)}" aria-label="View ${e(s.name)}">${icon('chevron')}</button></div></td></tr>`).join('')}</tbody></table></div>`:empty('No suppliers found','Try a different search or filter.'))+pager(list.length,f.page,'suppliers');
  }
  function movementsTable(list,detail=true){
    if(!list.length)return empty('No movements found','Try a different date range, product, or movement type.');
    return `<div class="table-scroll" role="region" aria-label="Scrollable results" tabindex="0"><table class="table"><thead><tr><th>Movement / time</th><th>Product</th><th>Type</th><th class="num">Change</th><th class="num">Before</th><th class="num">After</th><th>Recorded by</th>${detail?'<th></th>':''}</tr></thead><tbody>${list.map(t=>{const p=productById(t.productId);return `<tr><td><span class="strong">${e(t.id)}</span><div class="sub">${dateLabel(t.createdAt)} · ${when(t.createdAt)}</div></td><td><span class="strong">${e(p.name)}</span><div class="sub">${e(t.reference||t.reason)}</div></td><td>${typeBadge(t.type)}</td><td class="num ${t.delta>0?'positive':'negative'} strong">${signed(t.delta)} <span class="small">${e(unit(p,t.quantity))}</span></td><td class="num muted">${quantity(t.before)}</td><td class="num strong">${quantity(t.after)}</td><td>${e(userName(t.actorId))}</td>${detail?`<td><button class="icon-button" data-action="transaction-detail" data-id="${e(t.id)}" aria-label="View movement ${e(t.id)}">${icon('chevron')}</button></td>`:''}</tr>`;}).join('')}</tbody></table></div>`;
  }
  function filteredHistory(){const f=historyFilters;if(f.from&&f.to&&f.from>f.to)return [];return [...data.transactions].reverse().filter(t=>(!f.type||t.type===f.type)&&(!f.product||t.productId===f.product)&&(!f.from||localDay(t.createdAt)>=f.from)&&(!f.to||localDay(t.createdAt)<=f.to)&&`${t.id} ${t.reference} ${t.reason} ${productById(t.productId).name} ${userName(t.actorId)}`.toLowerCase().includes(f.q.toLowerCase()));}
  function renderHistory(){
    $('#screen').innerHTML=heading('Movement history','Review receipts, issues, adjustments, and their resulting balances.','','Trace every change')+
      `<section class="panel"><div class="toolbar"><div class="toolbar-group"><label class="input-search">${icon('search')}<input aria-label="Search movements" data-filter="history.q" placeholder="Search reference or product…" value="${e(historyFilters.q)}"></label><select class="filter-select" data-filter="history.type" aria-label="Movement type">${option('','All movements',historyFilters.type)}${['RECEIVE','ISSUE','ADJUSTMENT'].map(t=>option(t,typeLabel(t),historyFilters.type)).join('')}</select><select class="filter-select" data-filter="history.product" aria-label="Filter history by product">${option('','All products',historyFilters.product)}${data.products.map(p=>option(p.id,p.name,historyFilters.product)).join('')}</select></div><div class="toolbar-group"><label class="filter-label">From <input type="date" class="filter-select" data-filter="history.from" value="${e(historyFilters.from)}"></label><label class="filter-label">To <input type="date" class="filter-select" data-filter="history.to" value="${e(historyFilters.to)}"></label><button class="text-button" data-action="all-history">All dates</button></div></div><div id="history-results"></div></section>`;
    updateHistoryResults();
  }
  function updateHistoryResults(){const list=filteredHistory(),f=historyFilters;f.page=Math.min(f.page,Math.max(1,Math.ceil(list.length/pageSize)));$('#history-results').innerHTML=(f.from&&f.to&&f.from>f.to?'<div class="form-error" role="alert" style="margin:20px">The start date must be on or before the end date.</div>':movementsTable(list.slice((f.page-1)*pageSize,f.page*pageSize)))+pager(list.length,f.page,'history');}
  function field(label,name,value='',type='text',extra='',hint=''){return `<label class="field">${label}<input type="${type}" name="${name}" value="${e(value)}" ${extra}>${hint?`<small>${hint}</small>`:''}</label>`;}
  function renderStock(){
    activeReceiptDraft=null;
    if(!can('move')){$('#screen').innerHTML=heading('Stock movements','Your Management profile can review movements but cannot post stock changes.','','Inventory operations')+`<section class="panel"><div class="panel-head"><div><h2>Recent movements</h2><p>Receiving and issuing require an inventory account.</p></div><button class="text-button" data-action="profiles">Account ${icon('arrow')}</button></div>${movementsTable([...data.transactions].reverse().slice(0,8))}</section>`;return;}
    const products=activeProducts();if(!products.some(p=>p.id===stockProduct))stockProduct=products[0]?.id||'';
    if(stockType==='ADJUSTMENT'&&!can('adjust'))stockType='RECEIVE';
    const draft=data.receiptDrafts?.[user.id];
    const draftBanner=stockType==='RECEIVE'&&draft?`<div class="receipt-draft"><div><strong>Receipt draft on this browser</strong><p>${e(productById(draft.productId)?.name||'Product unavailable')} · ${e(draft.reference||'No reference yet')} · Stock has not changed.</p></div><div class="heading-actions">${btn('Continue draft','restore-receipt','file')}${btn('Discard draft','discard-receipt','close')}</div></div>`:'';
    const saved=service.pending();
    const pendingBanner=saved?`<div class="receipt-draft" role="status"><div><strong>Movement awaiting confirmation</strong><p>${e(saved.request.type)} · ${e(productById(String(saved.request.body.itemId))?.name || saved.request.body.itemId)} · ${e(saved.request.body.quantity ?? saved.request.body.quantityChanged)} units · ${e(saved.request.body.reference || 'No reference')}</p></div>${btn('Retry pending movement','retry-pending','reset')}</div>`:'';
    const verb={RECEIVE:'Receive stock',ISSUE:'Issue stock',ADJUSTMENT:'Adjust stock'}[stockType];
    $('#screen').innerHTML=heading(verb,'Record a movement and keep product balances and history in sync.','','Inventory operations')+
      pendingBanner+draftBanner+`<div class="stock-grid"><section class="panel"><form id="stock-form" class="stock-form"><div class="tab-group" aria-label="Movement type">${[['RECEIVE','Receive','down'],['ISSUE','Issue','up'],...(can('adjust')?[['ADJUSTMENT','Adjust','edit']]:[])].map(([type,label,ico])=>`<button type="button" class="tab ${stockType===type?'active':''}" aria-pressed="${stockType===type}" data-action="stock-type" data-type="${type}">${icon(ico)}${label}</button>`).join('')}</div>
      ${!products.length?'<div class="callout">Add an active product before recording a movement.</div>':''}<div class="form-grid"><label class="field full">Product <select name="productId" required aria-label="Select product for stock movement">${products.map(p=>option(p.id,p.code+' — '+p.name,stockProduct)).join('')}</select></label>
      ${field('Quantity '+(stockType==='RECEIVE'?'received':stockType==='ISSUE'?'issued':'to adjust'),'quantity','','number','required min="1" max="2147483647" step="1" placeholder="Enter quantity"','Enter a positive whole number.')}
      ${stockType==='ADJUSTMENT'?'<label class="field">Direction<select name="direction"><option value="INCREASE">Increase stock</option><option value="DECREASE">Decrease stock</option></select></label>':`<label class="field">Unit<input id="stock-unit" value="${e(productById(stockProduct)?.unit||'')}" disabled><small>Defined by the selected product.</small></label>`}
      ${field('Reference (optional)','reference','','text','maxlength="100" placeholder="e.g. DEL-042"')}
      ${stockType==='ADJUSTMENT'?field('Adjustment reason','reason','','text','required maxlength="2000"'):''}
      ${stockType==='RECEIVE'?`<label class="field">Receipt supplier (optional)<select name="supplierId"><option value="">Choose if known</option>${data.suppliers.filter(s=>s.active).map(s=>option(s.id,s.name,'')).join('')}</select></label>`:''}</div><div id="stock-preview" aria-live="polite"></div><div class="form-error" id="stock-error" role="alert"></div><div class="form-actions"><button type="button" class="btn" data-action="clear-stock">Clear form</button>${stockType==='RECEIVE'?btn('Save draft','save-receipt-draft','file'):""}<button class="btn primary" type="submit" ${!products.length||saved?'disabled':''}>${icon('check')}Post ${stockType==='RECEIVE'?'receipt':stockType==='ISSUE'?'issue':'adjustment'}</button></div><p class="form-note">Review the balance before posting. Posted movements are retained in history.</p></form></section>
      <aside class="stock-aside"><section class="panel" id="stock-product-card"></section><div class="note-panel"><h3>${icon('info')} A clear stock trail</h3><ol><li>Select a product and quantity.</li><li>Add a reference or adjustment reason.</li><li>Post once and review the new balance.</li></ol><p style="margin-top:12px">Posting date: <span data-current-date="long">${InventoryTime.longDate()}</span>.</p></div></aside></div>
      <section class="panel section-space"><div class="panel-head"><div><h2>Recent movements</h2><p>The latest changes, including anything you add here.</p></div><a class="text-button" href="#history">View all ${icon('arrow')}</a></div>${movementsTable([...data.transactions].reverse().slice(0,3))}</section>`;
    updateStockPreview();
  }
  function restoreReceiptDraft(){
    const draft=data.receiptDrafts?.[user.id],form=$('#stock-form');
    if(!draft||!form)return;
    if(!activeProducts().some(p=>p.id===draft.productId)){notify('This product is inactive. Edit or discard the saved draft.');return;}
    for(const key of ['productId','quantity','reference','supplierId']) if (form.elements[key]) form.elements[key].value=draft[key]||'';
    activeReceiptDraft=draft.id;updateStockPreview();form.elements.quantity.focus();
  }
  function updateStockPreview(){
    const form=$('#stock-form');if(!form)return;const f=new FormData(form);stockProduct=f.get('productId');const p=productById(stockProduct);if(!p)return;
    if($('#stock-unit'))$('#stock-unit').value=p.unit;
    const amount=Number(f.get('quantity')||0),negative=stockType==='ISSUE'||(stockType==='ADJUSTMENT'&&f.get('direction')==='DECREASE');
    const after=p.quantity+(negative?-amount:amount);
    $('#stock-preview').innerHTML=`<div class="balance-preview ${after<0?'invalid':''}"><div><small>Current balance</small><strong>${quantity(p.quantity)}</strong> <span class="unit">${e(unit(p))}</span></div>${icon('arrow')}<div style="text-align:right"><small>Estimated after ${{RECEIVE:'receipt',ISSUE:'issue',ADJUSTMENT:'adjustment'}[stockType]}</small><strong>${Number.isFinite(after)?quantity(after):'—'}</strong> <span class="unit">${e(unit(p,after))}</span></div></div>${after<0?'<p class="form-note negative">The requested quantity exceeds the available stock.</p>':''}`;
    $('#stock-product-card').innerHTML=`<div class="selected-product">${art(p)}<div class="eyebrow">Selected product</div><h2>${e(p.name)}</h2><p class="muted small" style="margin:7px 0 15px">${e(p.code)} · ${e(p.category)}</p>${badge(p)}<dl class="definition"><div><dt>Location</dt><dd>${e(p.location)}</dd></div><div><dt>Reorder level</dt><dd>${units(p,p.reorder)}</dd></div><div style="grid-column:1/-1"><dt>Primary supplier</dt><dd>${e(supplierName(p.supplierId))}</dd></div></dl></div>`;
  }
  function reportRows(){const f=reportFilters;if(f.type==='movements')return [...data.transactions].reverse().filter(t=>(!f.from||localDay(t.createdAt)>=f.from)&&(!f.to||localDay(t.createdAt)<=f.to));return activeProducts().filter(p=>(f.type!=='low'||p.quantity<=p.reorder)&&(!f.supplier||p.supplierIds.map(String).includes(f.supplier))&&(!f.location||p.location===f.location));}
  function reportValid(){return !(reportFilters.type==='movements'&&reportFilters.from&&reportFilters.to&&reportFilters.from>reportFilters.to);}
  function renderReports(){
    if(!can('report')){route='dashboard';location.hash='dashboard';return;}
    const f=reportFilters;
    $('#screen').innerHTML=heading('Reports','Turn your stock records into a clear, shareable snapshot.',btn('Print report','print','print')+btn('Export CSV','export','down',true),'Inventory insights')+
      `<div class="report-options">${[['current','Current stock','Available balances by product','box'],['low','Low stock','Items needing replenishment','alert'],['movements','Stock movements','Receipts, issues, and adjustments','move']].map(([type,label,desc,ico])=>`<button class="report-option ${f.type===type?'active':''}" data-action="report-type" data-type="${type}" aria-pressed="${f.type===type}">${icon(ico)}<span><strong>${label}</strong><small>${desc}</small></span></button>`).join('')}</div>
      <section class="panel"><div class="toolbar"><div class="toolbar-group">${f.type==='movements'?`<label class="filter-label">From <input class="filter-select" type="date" data-filter="reports.from" value="${e(f.from)}"></label><label class="filter-label">To <input class="filter-select" type="date" data-filter="reports.to" value="${e(f.to)}"></label>`:`<select class="filter-select" data-filter="reports.supplier" aria-label="Report supplier">${option('','All suppliers',f.supplier)}${data.suppliers.map(s=>option(s.id,s.name,f.supplier)).join('')}</select><select class="filter-select" data-filter="reports.location" aria-label="Report location">${option('','All locations',f.location)}${[...new Set(data.products.map(p=>p.location))].sort().map(l=>option(l,l,f.location)).join('')}</select>`}</div><span class="muted small">Updates as you change filters</span></div><div id="report-results"></div></section>`;
    updateReportResults();
  }
  function updateReportResults(){
    for(const action of ['print','export']) $('#screen button[data-action='+action+']').disabled=!reportValid();
    if(!reportValid()){$('#report-results').innerHTML='<div class="form-error" role="alert" style="margin:20px">The start date must be on or before the end date.</div>';return;}
    const f=reportFilters,list=reportRows(),title={current:'Current stock',low:'Low stock',movements:'Stock movements'}[f.type];
    const filters=f.type==='movements'?`${f.from||'Any date'} to ${f.to||'Any date'}`:`${f.supplier?supplierName(f.supplier):'All suppliers'} · ${f.location||'All locations'}`;
    $('#report-results').innerHTML=`<div class="report-meta"><strong>${title}</strong> · ${list.length} records<br>${e(filters)} · Generated ${e(new Date().toLocaleString('en-GB',{timeZone:'America/St_Lucia'}))} (Saint Lucia)</div>${f.type==='movements'?movementsTable(list,false):tableProducts(list,{report:true})}<div class="panel-foot">Quantities retain their own units. No mixed-unit total or inventory valuation is included.</div>`;
  }
  function render(){
    data=service.snapshot();
    if(!user){renderLogin();return;}
    const desired=location.hash.slice(1).split('?')[0]||'dashboard';route=titles[desired]?desired:'dashboard';
    if(route==='reports'&&!can('report'))route='dashboard';
    document.title=`${titles[route]} — Island Stock`;
    shell();
    if (service.warning()) {
      const banner=document.createElement('p');
      banner.className='form-error'; banner.setAttribute('role','status');
      banner.textContent=service.warning(); $('#screen').before(banner);
    }
    ({dashboard:renderDashboard,products:renderProducts,low:renderProducts,suppliers:renderSuppliers,stock:renderStock,history:renderHistory,reports:renderReports}[route])();
  }
  function go(page){if(location.hash==='#'+page)render();else location.hash=page;}
  function openDialog(title,subtitle,body,submit){
    const dialog=$('#dialog');const previousFocus=document.activeElement;
    if(dialog.open)dialog.close();
    modalContext={submit,dirty:false,previousFocus};
    dialog.innerHTML=`<div class="modal-head"><div><h2 id="dialog-title">${e(title)}</h2><p>${e(subtitle)}</p></div><button class="icon-button" data-action="close-dialog" aria-label="Close dialog">${icon('close')}</button></div><div class="modal-body">${body}</div>`;
    dialog.showModal();
  }
  function closeDialog(force=false){if(!force&&modalContext?.dirty&&!window.confirm('Discard the unsaved changes in this form?'))return;if(!force && $('#modal-form')?.dataset.busy)return;const target=modalContext?.previousFocus;$('#dialog').close();modalContext=null;target?.focus();}
  const formEnd=(label='Save changes')=>`<div class="form-error" role="alert" id="modal-error"></div><div class="form-actions"><button type="button" class="btn" data-action="close-dialog">Cancel</button><button type="submit" class="btn primary">${icon('check')}${label}</button></div></form>`;
  function productForm(id){
    if(!can('maintain'))return;
    const p=productById(id)||{code:'',name:'',unit:'bag',supplierId:data.suppliers.find(s=>s.active)?.id,location:'',reorder:0,category:'Dry goods'};
    const locked=!!id&&data.transactions.some(t=>t.productId===id);
    openDialog(id?'Edit product':'Add a product',id?'Update catalogue information. Use stock movements to change the balance.':'New products start at zero stock. Receive stock after saving.',
      `<form id="modal-form"><div class="form-grid">${field('Product code','code',p.code,'text','required maxlength="30" placeholder="e.g. P009"')}${field('Product name','name',p.name,'text','required maxlength="100" placeholder="e.g. Island Tea 100 g"')}<label class="field">Unit<select name="unit" ${locked?'disabled':''}>${[...new Set([p.unit,'bag','bottle','tin','bar','kg'])].map(u=>option(u,u,p.unit)).join('')}</select>${locked?'<small>Unit is locked because stock history exists.</small>':''}</label>${field('Reorder level','reorder',p.reorder,'number','required min="0" max="2147483647" step="1"')}<label class="field">Primary supplier<select name="supplierId"><option value="">No supplier</option>${data.suppliers.filter(s=>s.active||s.id===p.supplierId).map(s=>option(s.id,s.name,p.supplierId)).join('')}</select></label>${field('Location','location',p.location,'text','required maxlength="30" placeholder="e.g. A-04"')}<label class="field">Category<select name="category">${[...new Set([p.category,'Dry goods','Beverages','Canned goods','Household','Produce','General'])].map(c=>option(c,c,p.category)).join('')}</select></label>${id?`<label class="field">Current stock<input value="${e(units(p))}" disabled><small>Change through a stock movement.</small></label>`:''}</div>${formEnd(id?'Save product':'Create product')}`,
      async values=>{const record=await service.saveProduct({...values,id,unit:locked?p.unit:values.unit});closeDialog(true);render();notify(`${record.name} ${id?'updated':'created at zero stock'}.`);});
  }
  function supplierForm(id){
    if(!can('maintain'))return;const s=data.suppliers.find(s=>s.id===id)||{};
    openDialog(id?'Edit supplier':'Add a supplier','Maintain supplier contacts and linked products.',
      `<form id="modal-form"><div class="form-grid">${field('Supplier name','name',s.name,'text','required maxlength="100"')}${field('Contact details (optional)','contact',s.contact,'text','maxlength="100"')}<label class="field full">Address (optional)<textarea name="address" maxlength="250">${e(s.address)}</textarea></label></div>${formEnd('Save supplier')}`,
      async values=>{const record=await service.saveSupplier({...values,id});closeDialog(true);render();notify(`${record.name} saved.`);});
  }
  function showProduct(id){
    const p=productById(id);if(!p)return;
    const last=data.transactions.filter(t=>t.productId===id).slice(-3).reverse();
    openDialog(p.name,`${p.code} · ${p.category}`,`<div class="detail-balance"><div><small>Current balance</small><br><strong>${quantity(p.quantity)}</strong> <span class="muted">${e(unit(p))}</span></div>${badge(p)}</div><dl class="definition"><div><dt>Reorder level</dt><dd>${units(p,p.reorder)}</dd></div><div><dt>Location</dt><dd>${e(p.location)}</dd></div><div style="grid-column:1/-1"><dt>Primary supplier</dt><dd>${e(supplierName(p.supplierId))}</dd></div></dl><div class="guide-section"><h3>Latest movements</h3>${last.length?`<div class="activity" style="padding:0">${activityRows(last)}</div>`:'<p>No movements yet. The product starts at zero stock.</p>'}</div><div class="form-actions" style="flex-wrap:wrap">${can('maintain')?`${can('productStatus')?`<button class="btn small ${p.active?'danger':''}" data-action="toggle-product" data-id="${e(id)}">${p.active?'Deactivate':'Reactivate'}</button>`:''}${btn('Edit product','edit-product','edit',false,`data-id="${e(id)}"`)}`:''}${can('move')&&p.active?btn('Receive stock','receive-product','plus',true,`data-id="${e(id)}"`):''}</div>`);
  }
  function showSupplier(id){const s=data.suppliers.find(s=>s.id===id);if(!s)return;const linked=data.products.filter(p=>p.supplierIds.map(String).includes(id));openDialog(s.name,`${s.id} · ${s.active?'Active supplier':'Inactive supplier'}`,`<dl class="definition"><div><dt>Contact</dt><dd>${e(s.contact)||'—'}</dd></div><div style="grid-column:1/-1"><dt>Address</dt><dd>${e(s.address)||'—'}</dd></div></dl><div class="guide-section"><h3>Linked products (${linked.length})</h3><ul class="guide-list">${linked.map(p=>`<li><strong>${e(p.name)}</strong> — ${e(units(p))}${!p.active?' (inactive)':''}</li>`).join('')||'<li>No linked products yet.</li>'}</ul></div>${can('maintain')?`<div class="form-actions"><button class="btn ${s.active?'danger':''}" data-action="toggle-supplier" data-id="${e(id)}">${s.active?'Deactivate':'Reactivate'}</button>${btn('Edit supplier','edit-supplier','edit',true,`data-id="${e(id)}"`)}</div>`:''}`);}
  function showTransaction(id){const t=data.transactions.find(t=>t.id===id);if(!t)return;const p=productById(t.productId);openDialog(`Movement ${t.id}`,`${typeLabel(t.type)} · ${InventoryTime.date(t.createdAt)} at ${when(t.createdAt)} (Saint Lucia)`,`<div class="detail-balance"><div><small>${e(p.name)}</small><br><strong class="${t.delta>0?'positive':'negative'}">${signed(t.delta)}</strong> ${e(unit(p,t.quantity))}</div>${typeBadge(t.type)}</div><dl class="definition"><div><dt>Balance before</dt><dd>${units(p,t.before)}</dd></div><div><dt>Balance after</dt><dd>${units(p,t.after)}</dd></div><div><dt>Recorded by</dt><dd>${e(userName(t.actorId))}</dd></div><div><dt>Reference</dt><dd>${e(t.reference)||'—'}</dd></div><div style="grid-column:1/-1"><dt>Reason / notes</dt><dd>${e(t.reason)||'—'}</dd></div></dl><p class="form-note">Posted movements cannot be edited or deleted individually. Corrections use a new adjustment.</p>`);}
  function toggleRecord(kind,id){const item=data[kind].find(p=>p.id===id);if(!item||!can(kind==='products'?'productStatus':'maintain'))return;const active=!item.active;openDialog(`${active?'Reactivate':'Deactivate'} ${kind==='products'?'product':'supplier'}?`,item.name,`<form id="modal-form"><p class="muted small">${active?'This record will become available again.':'The record and its history will be retained. '+(kind==='products'?'Products must have zero stock before deactivation.':'Reassign all active linked products first.')}</p>${formEnd(active?'Reactivate':'Deactivate')}</form>`,async ()=>{await service.setActive(kind,id,active);closeDialog(true);render();notify(`${item.name} ${active?'reactivated':'deactivated'}.`);});}
  function showProfiles(){
    openDialog('Your account', user.name + ' · ' + user.label,
      `<div class="form-actions">${btn('Sign out','signout','logout')}</div>`);
  }
  function signInForm() {
    return `<h1 id="login-title">Sign in</h1>
      <p>Use your Island Stock username and password.</p>
      <form id="profile-signin" class="signin-form" method="post">
        <label class="field">Username<input name="username" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>
        <label class="field">Password<input name="password" type="password" required autocomplete="current-password"></label>
        <div id="signin-error" class="form-error" role="alert"></div>
        <button class="btn primary" type="submit">Sign in</button>
      </form>`;
  }
  async function submitSignIn(form) {
    if (form.dataset.busy) return;
    const {username,password}=form.elements;
    const button=form.querySelector('[type=submit]');
    form.dataset.busy='true'; button.disabled=true;
    try {
      const account=await service.login(username.value,password.value);
      user=account;
      form.reset(); go('dashboard');
      notify('Signed in as '+user.name+'.');
    } catch(err) {
      const error=form.querySelector('#signin-error');
      error.textContent=err.message;
      password.value='';password.focus();
    } finally {delete form.dataset.busy;button.disabled=false;}
  }

  function renderLogin() {
    document.title = 'Sign in — Island Stock';
    $('#app').innerHTML = `<main class="login" id="main" tabindex="-1" aria-labelledby="login-title">
      <header class="login-identity">
        <div class="brand login-brand">
          <img src="assets/mark.svg" alt="">
          <span class="brand-name">Island Stock</span>
        </div>
        <div class="login-project">
          <p>Inventory<br>Management System</p>
        </div>
      </header>
      <section class="login-workspace" aria-labelledby="login-title">
        ${signInForm()}
      </section>
    </main>`;
  }
  function guide() {
    openDialog('About Island Stock', 'Inventory management system',
      `<p>Use Island Stock to track products and suppliers, record stock movements, and review inventory reports.</p>
       <div class="guide-section"><h3>Workspace storage</h3>
         <p>Inventory changes are saved in the shared database. Receipt drafts stay in this browser under the account that saved them. Dates and times are shown in Saint Lucia time.</p>
       </div>
       <div class="form-actions" style="justify-content:space-between;flex-wrap:wrap">
         <a class="text-button" href="guide.html" target="_blank" rel="noopener">Open user guide ↗</a>
       </div>`);
  }
  function exportReport(){
    if(!can('report'))return;if(!reportValid()){notify('Correct the report date range before exporting.');return;}
    const f=reportFilters,rows=reportRows();let table;
    if(f.type==='movements')table=[['Movement','Date (Saint Lucia)','Time','Product code','Product','Type','Quantity','Unit','Change','Before','After','Recorded by','Reference','Reason'],...rows.map(t=>{const p=productById(t.productId);return[t.id,localDay(t.createdAt),when(t.createdAt),p.code,p.name,t.type,t.quantity,p.unit,t.delta,t.before,t.after,userName(t.actorId),t.reference,t.reason];})];
    else table=[['Code','Product','Supplier','Location','Available','Unit','Reorder level','Status'],...rows.map(p=>[p.code,p.name,supplierName(p.supplierId),p.location,p.quantity,p.unit,p.reorder,status(p)])];
    // Treat text as text when a spreadsheet opens it; preserve numeric cells.
    const csv=table.map(row=>row.map(value=>{let s=String(value??'');if(typeof value!=='number'&&/^(?:[\t\r\n]|[\s]*[=+@\-＝＋＠－])/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}).join(',')).join('\r\n');
    const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8;'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`Island_Stock_${f.type}.csv`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);notify(`Exported ${rows.length} records to CSV.`);
  }
  async function action(name,target){
    const id=target.dataset.id;
    switch(name){
      case'menu':$('.sidebar').classList.add('open');$('.overlay').classList.add('open');target.setAttribute('aria-expanded','true');break;
      case'menu-close':$('.sidebar')?.classList.remove('open');$('.overlay')?.classList.remove('open');$('.mobile-toggle')?.setAttribute('aria-expanded','false');$('.mobile-toggle')?.focus();break;
      case'guide':guide();break;case'profiles':showProfiles();break;
      case 'signout':
        await service.logout();
        user = null;
        closeDialog(true);
        renderLogin();
        $('#main').focus();
        notify('Signed out.');
        break;
      case'close-dialog':closeDialog();break;
      case'receive':case'issue':stockType=name==='receive'?'RECEIVE':'ISSUE';go('stock');break;
      case'receive-product':closeDialog(true);stockProduct=id;stockType='RECEIVE';go('stock');break;
      case'stock-type':stockType=target.dataset.type;renderStock();break;
      case'clear-stock':renderStock();break;
      case'retry-pending':{
        target.disabled=true;
        try{const t=await service.retryPending();render();notify('Movement '+t.id+' confirmed.');}
        catch(error){if(user)render();throw error;}
        finally{target.disabled=false;}
        break;
      }
      case'save-receipt-draft':{
        if(stockType!=='RECEIVE')break;
        await service.saveReceiptDraft(Object.fromEntries(new FormData($('#stock-form'))));
        render();restoreReceiptDraft();notify('Receipt draft saved. Stock has not changed.');break;
      }
      case'restore-receipt':restoreReceiptDraft();notify('Draft loaded. Review the quantity and reference before posting.');break;
      case'discard-receipt':await service.discardReceiptDraft();render();notify('Receipt draft discarded. Stock has not changed.');break;
      case'all-products':productFilters={q:'',status:'active',supplier:'',page:1};go('products');break;
      case'low':productFilters={q:'',status:'active',supplier:'',page:1};go('low');break;
      case'out':productFilters={q:'',status:'out',supplier:'',page:1};go('products');break;
      case'history':historyFilters={...freshHistory(),from:localDay(),to:localDay()};historyTracksToday=true;go('history');break;
      case'all-history':historyTracksToday=false;historyFilters.from='';historyFilters.to='';historyFilters.page=1;renderHistory();break;
      case'add-product':productForm();break;case'edit-product':productForm(id);break;
      case'add-supplier':supplierForm();break;case'edit-supplier':supplierForm(id);break;
      case'product-detail':showProduct(id);break;case'supplier-detail':showSupplier(id);break;case'transaction-detail':showTransaction(id);break;
      case'toggle-product':toggleRecord('products',id);break;case'toggle-supplier':toggleRecord('suppliers',id);break;
      case'refresh-inventory':if(($('#stock-form') || modalContext?.dirty) && !window.confirm('Refresh inventory and clear the open form?')) break;try{await service.refresh();}catch(error){service.markStale();render();throw error;}
        render();notify('Inventory refreshed.');break;
      case'page':{const group=target.dataset.kind;({products:productFilters,suppliers:supplierFilters,history:historyFilters}[group]).page=Number(target.dataset.page);({products:updateProductResults,suppliers:updateSupplierResults,history:updateHistoryResults}[group])();break;}
      case'report-type':reportFilters.type=target.dataset.type;renderReports();break;
      case'export':exportReport();break;
      case'print':if(can('report')&&reportValid())window.print();else notify('Correct the report date range before printing.');break;
    }
  }
  document.addEventListener('click',async event=>{if(event.target.closest('.skip-link')){event.preventDefault();$('#main')?.focus();return;}const target=event.target.closest('[data-action]');if(target){try{await action(target.dataset.action,target);}catch(err){notify(err.message);}}});
  function handleFilter(target){if(!target.dataset.filter)return;const[group,key]=target.dataset.filter.split('.');const filters={products:productFilters,suppliers:supplierFilters,history:historyFilters,reports:reportFilters}[group];filters[key]=target.value;if(key==='from'||key==='to'){if(group==='history')historyTracksToday=false;if(group==='reports')reportTracksToday=false;}if('page'in filters)filters.page=1;({products:updateProductResults,suppliers:updateSupplierResults,history:updateHistoryResults,reports:updateReportResults}[group])();}
  document.addEventListener('input',event=>{const target=event.target;if(target.matches('input[data-filter]'))handleFilter(target);if(target.closest('#stock-form')){ $('#stock-error').textContent=''; updateStockPreview(); }if(target.closest('#modal-form')&&modalContext)modalContext.dirty=true;});
  document.addEventListener('change',event=>{const target=event.target;if(target.matches('select[data-filter]'))handleFilter(target);if(target.closest('#stock-form')){ $('#stock-error').textContent=''; updateStockPreview(); }if(target.closest('#modal-form')&&modalContext)modalContext.dirty=true;});
  document.addEventListener('submit',async event=>{
    const form=event.target;event.preventDefault();
    if (form.id === 'profile-signin') {
      await submitSignIn(form);
      return;
    }
    if(form.id==='global-search'){productFilters={q:form.elements.search.value,status:'all',supplier:'',page:1};go('products');return;}
    if(form.id==='modal-form'&&modalContext?.submit){
      if(form.dataset.busy) return;
      const button=form.querySelector('[type=submit]');form.dataset.busy='true';button.disabled=true;
      try{await modalContext.submit(Object.fromEntries(new FormData(form)));}
      catch(err){form.querySelector('#modal-error').textContent=err.message;}
      finally{delete form.dataset.busy;button.disabled=false;}
      return;
    }
    if(form.id==='stock-form'){
      const button=form.querySelector('button[type="submit"]');if(button.disabled) return;button.disabled=true;
      const fields={...Object.fromEntries(new FormData(form)),type:stockType,draftId:activeReceiptDraft};
      try{const t=await service.postMovement(fields);render();notify(`Movement ${t.id} saved. Recorded balance: ${quantity(t.after)}.`);}
      catch(err){const error=form.querySelector('#stock-error');if (!user) return;
        if (service.pending()) {render();notify(err.message);return;}
        error.textContent=err.message;error.tabIndex=-1;error.focus();button.disabled=false;}
    }
  });
  $('#dialog').addEventListener('cancel',event=>{event.preventDefault();closeDialog();});
  let navigation=0;
  window.addEventListener('hashchange',async()=>{
    const current=++navigation;
    if($('#dialog').open) closeDialog(true);
    if(user) {
      try { await service.refresh(); }
      catch(err) { if(current===navigation){service.markStale();notify(err.message);} }
    }
    if(current!==navigation) return;
    render();$('#main')?.focus({preventScroll:true});window.scrollTo(0,0);
  });
  window.addEventListener('inventory-session-ended',()=>{
    user=null;
    if($('#dialog').open) closeDialog(true);
    renderLogin();notify('Your session ended. Sign in again.');
  });
  document.addEventListener('keydown',event=>{if(event.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)&&!$('#dialog').open){const input=$('#global-search input');if(input){event.preventDefault();input.focus();}}});
  function refreshCalendar(){
    const now=new Date(),nextDay=localDay(now);
    document.querySelectorAll('[data-current-date]').forEach(el=>{el.textContent=el.dataset.currentDate==='long'?InventoryTime.longDate(now):InventoryTime.date(now);});
    if(nextDay===calendarDay)return;
    calendarDay=nextDay;
    if(historyTracksToday){historyFilters.from=nextDay;historyFilters.to=nextDay;}
    if(reportTracksToday){reportFilters.from=nextDay;reportFilters.to=nextDay;}
    if(!user)return;
    if(route==='dashboard')renderDashboard();
    if(route==='history'){
      for(const key of ['from','to']){const input=$(`[data-filter="history.${key}"]`);if(input)input.value=historyFilters[key];}
      updateHistoryResults();
    }
    if(route==='reports'){
      for(const key of ['from','to']){const input=$(`[data-filter="reports.${key}"]`);if(input)input.value=reportFilters[key];}
      updateReportResults();
    }
  }
  window.setInterval(refreshCalendar,30000);
  window.addEventListener('focus',refreshCalendar);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshCalendar();});
  render();refreshCalendar();
})();

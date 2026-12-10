'use strict';
const api=new IslandAPI(),$=s=>document.querySelector(s);
let user=null,products=[],suppliers=[],history=[],pending=null;
const say=m=>{$('#status').textContent=m;};
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const maintain=()=>['Administrator','Inventory Manager'].includes(user?.role);
const movable=()=>['Administrator','Inventory Manager','Inventory Staff'].includes(user?.role);
const pendingKey=()=> 'island-pending-movement-'+user.id;
function loadPending(){try{pending=JSON.parse(localStorage.getItem(pendingKey())||'null');}catch{pending=null;}updatePending();}
function updatePending(){
 $('#retry').hidden=!pending;$('#post').disabled=!!pending;
 $('#pending-status').textContent=pending?'A previous stock request is unconfirmed. Retry it unchanged with the original key before starting another.':'';
 // Pending requests are not recorded as stock; they are only a safe retry envelope.
}
function renderProducts(){
 const q=$('#search').value.toLowerCase();
 $('#products').innerHTML='<div class="rows">'+products.filter(p=>(p.code+' '+p.name).toLowerCase().includes(q)).map(p=>'<article class="record"><strong>'+esc(p.code)+' · '+esc(p.name)+'</strong><p>ID '+p.id+' · '+p.quantity+' '+esc(p.unit)+' · '+(p.active?'Active':'Inactive')+'</p><p>Reorder '+p.reorder+' · '+esc(p.location)+'</p><p>'+(p.active&&p.quantity<=p.reorder?'Low stock':'')+'</p>'+(maintain()?'<button data-edit="'+p.id+'">Edit</button>':'')+(user.role==='Administrator'?'<button data-active="'+p.id+'" data-value="'+!p.active+'">'+(p.active?'Deactivate':'Reactivate')+'</button>':'')+'</article>').join('')+'</div>';
}
async function refresh(){
 // No browser demo fallback. A failure leaves a clearly identified stale view.
 const [pp,ss,hh,summary]=await Promise.all([api.products(),api.suppliers(),api.history(),api.summary()]);
 products=pp;suppliers=ss;history=hh;
 renderProducts();
 $('#summary').textContent=summary.activeProducts+' active products · '+summary.lowStock+' low-stock · '+summary.outOfStock+' out-of-stock · '+summary.transactions+' movements';
 $('#suppliers').innerHTML='<div class="rows">'+suppliers.map(s=>'<article class="record"><strong>'+esc(s.name)+'</strong><p>ID '+s.id+' · '+esc(s.contact)+' · '+(s.active?'Active':'Inactive')+'</p></article>').join('')+'</div>';
 $('#history').innerHTML='<div class="rows">'+[...history].reverse().map(t=>'<article class="record"><strong>#'+t.id+' '+esc(t.type)+'</strong><p>Product '+t.productId+' · '+t.quantity+' units · '+t.before+' → '+t.after+'</p><p>'+esc(t.reference)+' · '+esc(t.actorName)+' · '+esc(t.timestamp)+'</p></article>').join('')+'</div>';
 const opts=suppliers.filter(s=>s.active).map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join('');
 $('#product-supplier').innerHTML='<option value="">None</option>'+opts;
 $('#movement-supplier').innerHTML='<option value="">Not specified</option>'+opts;
 $('#movement-product').innerHTML=products.filter(p=>p.active).map(p=>'<option value="'+p.id+'">'+esc(p.code)+' · '+p.quantity+' '+esc(p.unit)+'</option>').join('');
 $('#movement-form select[name=type] option[value=adjustments]').hidden=!maintain();
}
async function run(fn){try{await fn();}catch(e){say(e.message+(user?' Displayed data may be stale; refresh after resolving the problem.':''));if(e.status===401){user=null;$('#workspace').hidden=true;$('#login-panel').hidden=false;}}}
$('#login').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
 const f=e.target;user=await api.login(f.username.value,f.password.value);f.password.value='';
 $('#identity').textContent=user.name+' · '+user.role;
 $('#workspace').hidden=false;$('#login-panel').hidden=true;
 $('#product-editor').hidden=!maintain();$('#supplier-form').hidden=!maintain();$('#stock-editor').hidden=!movable();
 loadPending();await refresh();say('Signed in. Shared PostgreSQL data loaded.');
});});
$('#refresh').addEventListener('click',()=>run(async()=>{await refresh();say('Shared data refreshed from the backend.');}));
$('#logout').addEventListener('click',()=>run(async()=>{await api.logout();user=null;products=[];suppliers=[];history=[];$('#workspace').hidden=true;$('#login-panel').hidden=false;say('Signed out; token revoked on the server.');}));
$('#search').addEventListener('input',renderProducts);
$('#products').addEventListener('click',e=>run(async()=>{
 const b=e.target;
 if(b.dataset.edit){
  const p=products.find(x=>x.id===Number(b.dataset.edit)),f=$('#product-form');
  for(const k of ['id','code','name','category','unit','location','reorder','unitPrice'])f.elements[k].value=p[k];
  f.elements.supplierId.value=p.supplierId||'';f.scrollIntoView({behavior:'smooth'});
 }
 if(b.dataset.active){await api.setProductActive(Number(b.dataset.active),b.dataset.value==='true');await refresh();say('Product status saved.');}
}));
$('#product-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
 const b=Object.fromEntries(new FormData(e.target)),id=b.id;delete b.id;
 b.reorder=Number(b.reorder);b.supplierIds=b.supplierId?[Number(b.supplierId)]:[];delete b.supplierId;
 await api.saveProduct(b,id);e.target.reset();await refresh();say('Product saved in PostgreSQL.');
});});
$('#supplier-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
 const b=Object.fromEntries(new FormData(e.target)),id=b.id;delete b.id;
 await api.saveSupplier(b,id);e.target.reset();await refresh();say('Supplier saved in PostgreSQL.');
});});
async function postPending(){
 $('#retry').disabled=true;
 try{
  const result=await api.postMovement(pending);
  pending=null;localStorage.removeItem(pendingKey());updatePending();
  say('Confirmed movement #'+result.transaction.id+'; recorded balance '+result.balance+(result.replayed?' (original save, not a duplicate).':'.'));
  await refresh().catch(()=>say('Movement #'+result.transaction.id+' is saved. Refresh failed; refresh again, do not post it as a new movement.'));
 }catch(e){
  // 4xx is a definite rejection; timeout/5xx is not proof of rollback.
  if(e.status>=400&&e.status<500){pending=null;localStorage.removeItem(pendingKey());updatePending();}
  throw e;
 }finally{$('#retry').disabled=false;}
}
$('#movement-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
 if(pending)throw Error('Resolve the pending movement first.');
 const b=Object.fromEntries(new FormData(e.target)),type=b.type;
 const body={itemId:Number(b.itemId),reference:b.reference};
 if(type==='adjustments'){body.quantityChanged=Number(b.quantity);body.adjustmentReason=b.adjustmentReason;}
 else body.quantity=Number(b.quantity);
 if(type==='receipts'&&b.supplierId)body.supplierId=Number(b.supplierId);
 pending=api.newMovement(type,body);
 // Persist envelope before sending. If storage fails, do not send a stock request.
 try{localStorage.setItem(pendingKey(),JSON.stringify(pending));}catch{pending=null;throw Error('Browser cannot retain the retry key. Stock request was not sent.');}
 updatePending();await postPending();
});});
$('#retry').addEventListener('click',()=>run(postPending));
$('#report-form').addEventListener('submit',e=>{e.preventDefault();run(async()=>{
 const f=Object.fromEntries(new FormData(e.target)),kind=f.kind;delete f.kind;
 for(const k of Object.keys(f))if(!f[k])delete f[k];
 const text=await api.report(kind,f,true),url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='island-stock-'+kind+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);say('CSV downloaded from the backend.');
});});

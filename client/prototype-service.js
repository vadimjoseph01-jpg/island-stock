/* Async bridge for Vadim's existing screen shapes.
   Load island-api.js and prototype-mapping.js first.
   Convert app.js callbacks to async/await as documented. No demo fallback. */
(function(root){
 function create(api){
  let me=null,state={revision:0,products:[],suppliers:[],transactions:[],receiptDrafts:{}},actors=[];
  const map=root.IslandMapping,clone=x=>structuredClone(x);
  const key=()=> 'island-stock-pending-'+me.id;
  const service={
   snapshot:()=>clone(state),
   users:()=>clone(actors),
   isPersistent:()=>false,
   notice:'Connected mode. Refresh loads server inventory; drafts are in memory only.',
   storageKey:'island-stock-connected-no-local-inventory',
   async login(username,password){me=map.user(await api.login(username,password));await service.refresh();return me;},
   async logout(){await api.logout();me=null;state={revision:0,products:[],suppliers:[],transactions:[],receiptDrafts:{}};actors=[];},
   async refresh(){
    const [pp,ss,tt]=await Promise.all([api.products(),api.suppliers(),api.history()]);
    state={...state,revision:state.revision+1,products:pp.map(map.product),suppliers:ss.map(map.supplier),transactions:tt.map(map.transaction)};
    const ids=new Map(tt.map(t=>[String(t.actorId),{id:String(t.actorId),name:t.actorName}]));
    if(me)ids.set(me.id,me);actors=[...ids.values()];return service.snapshot();
   },
   async saveProduct(f){
    const record=await api.saveProduct(map.productInput(f),f.id);
    await service.refresh().catch(()=>{service.notice='Product saved; refresh failed. Refresh before the next edit.';});
    return map.product(record);
   },
   async saveSupplier(f){
    const contact=[f.contact,f.phone,f.email].filter(Boolean).join(' | ');
    const record=await api.saveSupplier({name:f.name,address:f.address||'',contact},f.id);
    await service.refresh().catch(()=>{service.notice='Supplier saved; refresh failed.';});
    return map.supplier(record);
   },
   async setActive(kind,id,active){
    if(kind==='products')await api.setProductActive(id,active);else if(kind==='suppliers')await api.setSupplierActive(id,active);else throw Error('Unknown record type.');
    await service.refresh().catch(()=>{service.notice='Status saved; refresh failed.';});
   },
   saveReceiptDraft(f){
    if(!me)throw Error('Sign in first.');
    state.receiptDrafts[me.id]={...f,id:crypto.randomUUID()};
    return clone(state.receiptDrafts[me.id]);
   },
   discardReceiptDraft(){if(me)delete state.receiptDrafts[me.id];},
   async postMovement(f){
    if(!me)throw Error('Sign in first.');
    const types={RECEIVE:'receipts',ISSUE:'issues',ADJUSTMENT:'adjustments'};
    if(!types[f.type])throw Error('Choose a valid stock movement.');
    if(f.type!=='ADJUSTMENT'&&f.reason?.trim())throw Error('The backend contract has no receipt/issue notes field. Clear Notes or agree an extension.');
    const body={itemId:Number(f.productId),reference:f.reference||''};
    if(f.type==='ADJUSTMENT'){
     if(!['INCREASE','DECREASE'].includes(f.direction))throw Error('Choose an adjustment direction.');
     body.quantityChanged=Number(f.quantity)*(f.direction==='DECREASE'?-1:1);body.adjustmentReason=f.reason;
    }else body.quantity=Number(f.quantity);
    let pending;
    try{
     pending=JSON.parse(localStorage.getItem(key())||'null');
     if(pending){
      const prior={...pending.body};delete prior.idempotencyKey;
      if(pending.type!==types[f.type]||JSON.stringify(prior)!==JSON.stringify(body))throw Error('An earlier request is unconfirmed. Restore its exact original fields before retrying.');
     }else {pending=api.newMovement(types[f.type],body);localStorage.setItem(key(),JSON.stringify(pending));}
    }catch(e){throw Error('Cannot prepare a safe stock request: '+e.message);}
    let result;
    try {result=await api.postMovement(pending);localStorage.removeItem(key());}
    catch(e){if(e.status>=400&&e.status<500)localStorage.removeItem(key());throw e;}
    if(f.draftId)delete state.receiptDrafts[me.id];
    await service.refresh().catch(()=>{service.notice='Stock save confirmed; refresh failed. Do not post it again as a new movement.';});
    return map.transaction(result.transaction);
   },
   reset(){throw Error('Shared inventory cannot be reset from the browser.');}
  };
  return service;
 }
 root.ConnectedInventoryStore={create};
})(globalThis);

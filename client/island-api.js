/* Shared browser client for desktop web and mobile web.
   JWT stays in memory. Inventory is always fetched from PostgreSQL via the backend. */
(function(root){
 'use strict';
 class ApiError extends Error {
  constructor(message,status=0){super(message);this.name='ApiError';this.status=status;this.outcomeUnconfirmed=status===0||status>=500;}
 }
 class IslandAPI {
  constructor(baseURL='',timeoutMs=15000){this.base=baseURL.replace(/\/$/,'');this.timeoutMs=timeoutMs;this.token=null;}
  async request(path,{method='GET',body,response='json'}={}){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),this.timeoutMs);
   try{
    const r=await fetch(this.base+path,{method,signal:controller.signal,credentials:'omit',headers:{...(body?{'Content-Type':'application/json'}:{}),...(this.token?{Authorization:'Bearer '+this.token}:{})},...(body?{body:JSON.stringify(body)}:{})});
    if(r.status===401)this.token=null;
    if(!r.ok){const e=await r.json().catch(()=>({}));throw new ApiError(e.error||'Request failed.',r.status);}
    if(r.status===204)return null;
    return response==='text'?r.text():r.json();
   }catch(e){if(e instanceof ApiError)throw e;throw new ApiError('Connection failed or timed out. A stock request may have saved; retain and reuse its original key.',0);}
   finally{clearTimeout(timer);}
  }
  async login(username,password){const r=await this.request('/api/auth/login',{method:'POST',body:{username,password}});this.token=r.jwt;return r.user;}
  me(){return this.request('/api/auth/me');}
  async logout(){await this.request('/api/auth/logout',{method:'POST'});this.token=null;}
  products(query={}){return this.request('/api/products?'+new URLSearchParams(query));}
  product(id){return this.request('/api/products/'+encodeURIComponent(id));}
  saveProduct(fields,id){return this.request('/api/products'+(id?'/'+id:''),{method:id?'PUT':'POST',body:fields});}
  setProductActive(id,active){return this.request('/api/products/'+id+'/'+(active?'reactivate':'deactivate'),{method:'PATCH'});}
  suppliers(){return this.request('/api/suppliers');}
  saveSupplier(fields,id){return this.request('/api/suppliers'+(id?'/'+id:''),{method:id?'PUT':'POST',body:fields});}
  setSupplierActive(id,active){return this.request('/api/suppliers/'+id+'/'+(active?'reactivate':'deactivate'),{method:'PATCH'});}
  // Construct ONCE, keep until a definite response, and reuse unchanged on a retry.
  newMovement(type,fields){if(!['receipts','issues','adjustments'].includes(type))throw Error('Invalid movement type.');return {type,body:{...fields,idempotencyKey:crypto.randomUUID()}};}
  postMovement(pending){return this.request('/api/inventory/'+pending.type,{method:'POST',body:pending.body});}
  history(query={}){return this.request('/api/inventory/transactions?'+new URLSearchParams(query));}
  summary(){return this.request('/api/dashboard/summary');}
  report(kind,query={},asCSV=false){return this.request('/api/reports/'+kind+'?'+new URLSearchParams({...query,...(asCSV?{format:'csv'}:{})}),{response:asCSV?'text':'json'});}
 }
 root.IslandAPI=IslandAPI;root.IslandApiError=ApiError;
})(globalThis);

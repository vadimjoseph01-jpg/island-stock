'use strict';
const {profileCan: roleCan} = require('./public/profiles');
class InputError extends Error {
  constructor(message, status=400) { super(message); this.status=status; }
}
const fail=message=>{throw new InputError(message);};
  const clean=(v,max=120)=>String(v??'').trim().slice(0,max);
  const scaled=v=>Math.round(Number(v)*1000);
  function validateQuantity(value,unit,zero=false){
    const s=String(value).trim();
    if(!/^\d+(\.\d{1,3})?$/.test(s)) fail('Enter a valid quantity with no more than three decimal places.');
    const n=Number(s);
    if(!Number.isFinite(n)||n<0||(!zero&&n===0)||n>999999999.999)fail(zero?'Enter a nonnegative quantity within the supported range.':'Enter a quantity greater than zero within the supported range.');
    if(unit!=='kg'&&!Number.isInteger(n))fail('This unit requires a whole-number quantity.');
    return n;
  }
function inventory(state) {
  function update(change, expected) {
    if (state.revision !== expected) throw new InputError('Inventory changed. Refresh the inventory and reopen this form before saving.',409);
    const result=change(state);
    state.revision++;
    return result;
  }
    const requireRole=(user,action)=>{if(!user||!roleCan(user.role,action))fail('This profile does not have permission for this action.');};
    function saveProduct(fields,user,expected){
      requireRole(user,'maintain');
      return update(s=>{
        const old=s.products.find(p=>p.id===fields.id);
        if(fields.id&&!old)fail('Product not found.');
        const code=clean(fields.code,30).toUpperCase(),name=clean(fields.name),unit=fields.unit,location=clean(fields.location,30);
        if(!code||!name||!location)fail('Product code, name, and location are required.');
        if(!['bag','bottle','tin','bar','kg'].includes(unit))fail('Select a valid unit.');
        if(s.products.some(p=>p.code===code&&p.id!==old?.id))fail('That product code already exists. Choose a unique code.');
        if(old&&unit!==old.unit&&s.transactions.some(t=>t.productId===old.id))fail('The unit cannot change after stock history exists.');
        if(!s.suppliers.some(p=>p.id===fields.supplierId&&p.active))fail('Select an active supplier.');
        const reorder=validateQuantity(fields.reorder,unit,true);
        const record={id:old?.id||'P'+String(Math.max(0,...s.products.map(p=>Number(p.id.slice(1))||0))+1).padStart(3,'0'),code,name,unit,location,reorder,supplierId:fields.supplierId,category:clean(fields.category,40)||'General',quantity:old?.quantity??0,active:old?.active??true};
        if(old)s.products[s.products.indexOf(old)]=record;else s.products.push(record);
        return record;
      },expected);
    }
    function saveSupplier(fields,user,expected){
      requireRole(user,'maintain');
      return update(s=>{
        const old=s.suppliers.find(p=>p.id===fields.id);
        if(fields.id&&!old)fail('Supplier not found.');
        const name=clean(fields.name),email=clean(fields.email,254);
        if(!name)fail('Supplier name is required.');
        if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Enter a valid email address.');
        const record={id:old?.id||'S'+String(Math.max(0,...s.suppliers.map(p=>Number(p.id.slice(1))||0))+1).padStart(3,'0'),name,contact:clean(fields.contact,100),email,phone:clean(fields.phone,30),address:clean(fields.address,250),active:old?.active??true};
        if(old)s.suppliers[s.suppliers.indexOf(old)]=record;else s.suppliers.push(record);
        return record;
      },expected);
    }
    function setActive(kind,id,active,user,expected){
      requireRole(user,'maintain');
      return update(s=>{
        const item=s[kind].find(p=>p.id===id);if(!item)fail('Record not found.');
        if(kind==='products'&&!active&&item.quantity!==0)fail('A product must have zero stock before it can be deactivated.');
        if(kind==='products'&&active&&!s.suppliers.some(p=>p.id===item.supplierId&&p.active))fail('Assign an active supplier before reactivating this product.');
        if(kind==='suppliers'&&!active&&s.products.some(p=>p.supplierId===id&&p.active))fail('Reassign this supplier’s active products before deactivating it.');
        item.active=active;return item;
      },expected);
    }
    function postMovement(fields,user,expected){
      requireRole(user,fields.type==='ADJUSTMENT'?'adjust':'move');
      return update(s=>{
        if(fields.draftId&&s.receiptDrafts?.[user.id]?.id!==fields.draftId)fail('This receipt draft was changed or already posted. Reopen the receipt screen.');
        const p=s.products.find(p=>p.id===fields.productId&&p.active);if(!p)fail('Select an active product.');
        if(!['RECEIVE','ISSUE','ADJUSTMENT'].includes(fields.type))fail('Select a valid movement type.');
        if(fields.type==='ADJUSTMENT'&&!['INCREASE','DECREASE'].includes(fields.direction))fail('Choose increase or decrease.');
        const quantity=validateQuantity(fields.quantity,p.unit),reference=clean(fields.reference,80),reason=clean(fields.reason,250);
        if(fields.type!=='ADJUSTMENT'&&!reference)fail('A receipt or issue reference is required.');
        if(fields.type==='ADJUSTMENT'&&!reason)fail('An adjustment reason is required.');
        const delta=(fields.type==='ISSUE'||(fields.type==='ADJUSTMENT'&&fields.direction==='DECREASE'))?-quantity:quantity;
        const before=p.quantity,after=(scaled(before)+scaled(delta))/1000;
        if(after<0)fail(`Insufficient stock. Only ${before} ${p.unit}${p.unit==='kg'||before===1?'':'s'} available.`);
        if(after>999999999.999)fail('The resulting balance exceeds the supported quantity range.');
        const counter=s.nextTransaction++;
        const createdAt=new Date().toISOString();
        const tx={id:'T'+counter,productId:p.id,type:fields.type,quantity,delta,before,after,actorId:user.id,reference,reason,createdAt};
        p.quantity=after;s.transactions.push(tx);
        if(fields.draftId)delete s.receiptDrafts[user.id];
        return tx;
      },expected);
    }
    function saveReceiptDraft(fields,user,expected){
      requireRole(user,'move');
      return update(s=>{
        if(!s.products.some(p=>p.id===fields.productId&&p.active))fail('Select an active product.');
        const draft={id:'D'+(s.revision+1)+'-'+user.id,productId:fields.productId,quantity:clean(fields.quantity,30),reference:clean(fields.reference,80),reason:clean(fields.reason,250)};
        s.receiptDrafts??={};s.receiptDrafts[user.id]=draft;return draft;
      },expected);
    }
    function discardReceiptDraft(user,expected){
      requireRole(user,'move');
      return update(s=>{if(s.receiptDrafts)delete s.receiptDrafts[user.id];},expected);
    }
  return {saveProduct,saveSupplier,setActive,postMovement,saveReceiptDraft,discardReceiptDraft};
}
module.exports={inventory,InputError};

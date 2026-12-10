/* Use these mappings when replacing Vadim's synchronous store.js.
   A mapping is NOT a synchronous drop-in replacement for store.js. Await every write. */
(function(root){
 const roleMap={'Administrator':'admin','Inventory Manager':'inventory_manager','Inventory Staff':'inventory_staff','Management':'management'};
 root.IslandMapping={
  user:u=>({...u,id:String(u.id),role:roleMap[u.role],label:u.role,initials:u.name.slice(0,2).toUpperCase()}),
  product:p=>({...p,id:String(p.id),supplierId:p.supplierId===null?'':String(p.supplierId)}),
  supplier:s=>({...s,id:String(s.id),phone:s.contact,email:'',contact:s.contact}),
  transaction:t=>({...t,id:String(t.id),productId:String(t.productId),actorId:String(t.actorId),createdAt:t.timestamp,delta:t.quantity,quantity:Math.abs(t.quantity)}),
  // Product ID is a database key, NOT the display item code P001 / INTEGRATION-001.
  productInput:f=>({code:f.code,name:f.name,category:f.category||'General',unit:f.unit,location:f.location,reorder:Number(f.reorder),supplierId:Number(f.supplierId),...(f.unitPrice!==undefined?{unitPrice:f.unitPrice}:{})})
 };
})(globalThis);

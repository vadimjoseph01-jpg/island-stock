import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {transaction} from './db.js';
import {HttpError,reject,text,integer,fields,dates,csv} from './validation.js';
export const ROLES=['Administrator','Inventory Manager','Inventory Staff','Management'];
const MAINTAIN=ROLES.slice(0,2),MOVE=ROLES.slice(0,3);
const roleSlug={'Administrator':'admin','Inventory Manager':'inventory_manager','Inventory Staff':'inventory_staff','Management':'management'};
const userJSON=u=>({id:u.user_id,name:u.username,username:u.username,role:u.role_name});
const productJSON=p=>({
 id:p.product_id,code:p.item_code,name:p.product_name,description:p.description||'',category:p.category,
 unitPrice:Number(p.unit_price),quantity:p.quantity_available,unit:p.unit_of_measurement,
 location:p.storage_location,reorder:p.low_stock_level,active:p.status==='active',
 supplierId:p.supplier_ids?.[0]??null,supplierIds:p.supplier_ids||[]
});
const supplierJSON=s=>({id:s.supplier_id,name:s.supplier_name,address:s.address||'',contact:s.contact_information||'',active:s.status==='active'});
const movementJSON=t=>({
 id:t.transaction_id,productId:t.product_id,actorId:t.user_id,actorName:t.username,
 supplierId:t.supplier_id,type:({received:'RECEIVE',issued:'ISSUE',adjustment:'ADJUSTMENT'})[t.transaction_type],
 quantity:t.quantity_changed,before:t.balance_before,after:t.balance_after,
 reference:t.reference||'',reason:t.adjustment_reason||'',idempotencyKey:t.idempotency_key,
 timestamp:t.created_at instanceof Date?t.created_at.toISOString():t.created_at
});
const productSelect=`SELECT p.*, COALESCE((SELECT array_agg(ps.supplier_id ORDER BY ps.supplier_id) FROM product_suppliers ps WHERE ps.product_id=p.product_id),'{}'::integer[]) supplier_ids FROM products p`;
export async function createApp(pool,options={}) {
 const secret=options.secret||process.env.JWT_SECRET;
 if(!secret||secret.length<32||secret.startsWith('REPLACE_'))throw Error('Set JWT_SECRET to a random value of at least 32 characters.');
 const issuer=process.env.JWT_ISSUER||'island-stock',audience=process.env.JWT_AUDIENCE||'island-stock-clients';
 const app=express();
 app.disable('x-powered-by');
 const origins=(process.env.ALLOWED_ORIGINS||'').split(',').map(x=>x.trim()).filter(Boolean);
 app.use(helmet({contentSecurityPolicy:{directives:{"script-src":["'self'"],"style-src":["'self'","'unsafe-inline'"],"connect-src":["'self'",...origins]}},strictTransportSecurity:process.env.NODE_ENV==='production'?undefined:false}));
 app.use(cors({origin(origin,cb){cb(null,!origin||origins.includes(origin));},allowedHeaders:['Content-Type','Authorization'],methods:['GET','POST','PUT','PATCH','OPTIONS']}));
 app.use(express.json({limit:'32kb'}));
 app.use('/api',(_req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
 const wrap=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
 const dummyHash=await bcrypt.hash('not-a-real-account-password',12);
 async function auth(req,_res,next){
  const h=req.headers.authorization||'';
  if(!h.startsWith('Bearer '))reject(401,'Authentication required.');
  let claims;try{claims=jwt.verify(h.slice(7),secret,{algorithms:['HS256'],issuer,audience});}catch{reject(401,'Invalid or expired token.');}
  if(!claims.jti||!Number.isSafeInteger(Number(claims.sub)))reject(401,'Invalid token.');
  const u=(await pool.query('SELECT u.*,r.role_name FROM users u JOIN roles r USING(role_id) WHERE u.user_id=$1 AND NOT EXISTS(SELECT 1 FROM revoked_tokens WHERE jti=$2)',[Number(claims.sub),claims.jti])).rows[0];
  if(!u||u.status!=='active'||!ROLES.includes(u.role_name))reject(401,'Account is inactive or token was revoked.');
  // Reload account permissions on every request rather than trusting a stale token role.
  req.user=u;req.claims=claims;next();
 }
 const permit=roles=>(req,_res,next)=>{if(!roles.includes(req.user.role_name))reject(403,'Not permitted for your role.');next();};
 const route=(method,path,roles,fn)=>app[method]('/api'+path,wrap(auth),permit(roles),wrap(fn));
 const limiter=rateLimit({windowMs:60000,limit:30,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Too many sign-in attempts. Try later.'}});
 app.post('/api/auth/login',limiter,wrap(async(req,res)=>{
  fields(req.body,['username','password']);
  const username=text(req.body.username,'username',50,true),password=req.body.password;
  if(typeof password!=='string'||!password.length||password.length>200)reject(400,'password is required and must be at most 200 characters.');
  const outcome=await transaction(pool,async c=>{
   const u=(await c.query('SELECT u.*,r.role_name FROM users u JOIN roles r USING(role_id) WHERE username=$1 FOR UPDATE OF u',[username])).rows[0];
   const ok=await bcrypt.compare(password,u?.password_hash||dummyHash);
   if(!u||u.status!=='active'||!ROLES.includes(u.role_name))return {status:401};
   if(u.locked_until && new Date(u.locked_until)>new Date())return {status:429};
   if(!ok){
    const count=(u.locked_until?0:u.failed_attempts)+1;
    await c.query("UPDATE users SET failed_attempts=$2,locked_until=CASE WHEN $2>=5 THEN (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')+INTERVAL '15 minutes' ELSE NULL END WHERE user_id=$1",[u.user_id,count]);
    return {status:count>=5?429:401};
   }
   await c.query('UPDATE users SET failed_attempts=0,locked_until=NULL WHERE user_id=$1',[u.user_id]);
   return {u};
  });
  if(outcome.status)reject(outcome.status,outcome.status===429?'Account temporarily locked. Try later.':'Invalid username or password.');
  const u=outcome.u,token=jwt.sign({role:u.role_name,jti:randomUUID()},secret,{algorithm:'HS256',expiresIn:'1h',subject:String(u.user_id),issuer,audience});
  res.json({jwt:token,expiresIn:3600,user:userJSON(u)});
 }));
 route('get','/auth/me',ROLES,async(req,res)=>res.json({user:userJSON(req.user)}));
 route('post','/auth/logout',ROLES,async(req,res)=>{
  await pool.query('INSERT INTO revoked_tokens(jti,expires_at) VALUES($1,$2) ON CONFLICT(jti) DO NOTHING',[req.claims.jti,new Date(req.claims.exp*1000)]);
  res.sendStatus(204);
 });
 app.get('/health',wrap(async(_req,res)=>{await pool.query('SELECT 1');res.json({status:'ok',database:'reachable'});}));
 async function products(q={}){
  let list=(await pool.query(productSelect+' ORDER BY p.product_id')).rows.map(productJSON);
  if(q.active!==undefined){
   if(!['true','false'].includes(q.active))reject(400,'active must be true or false.');
   list=list.filter(p=>p.active===(q.active==='true'));
  }
  if(q.search!==undefined){const v=text(q.search,'search',100)?.toLowerCase()||'';list=list.filter(p=>(p.code+' '+p.name).toLowerCase().includes(v));}
  if(q.category!==undefined)list=list.filter(p=>p.category===q.category);
  return list;
 }
 route('get','/products/low-stock',ROLES,async(_req,res)=>res.json((await products({active:'true'})).filter(p=>p.quantity<=p.reorder)));
 route('get','/products',ROLES,async(req,res)=>res.json(await products(req.query)));
 route('get','/products/:id',ROLES,async(req,res)=>{
  const p=(await pool.query(productSelect+' WHERE p.product_id=$1',[integer(req.params.id,'id')])).rows[0];
  if(!p)reject(404,'Product not found.');res.json(productJSON(p));
 });
 async function saveProduct(req,res,updating){
  const b=req.body;fields(b,['code','name','description','category','unitPrice','unit','location','reorder','supplierId','supplierIds']);
  const id=updating?integer(req.params.id,'id'):null;
  const saved=await transaction(pool,async c=>{
   let old=id?(await c.query('SELECT * FROM products WHERE product_id=$1 FOR UPDATE',[id])).rows[0]:null;
   if(id&&!old)reject(404,'Product not found.');
   const val=(k,fallback)=>b[k]===undefined?fallback:b[k];
   const code=text(val('code',old?.item_code),'code',50,true).toUpperCase();
   const name=text(val('name',old?.product_name),'name',100,true);
   const desc=text(val('description',old?.description),'description',2000)||'';
   const cat=text(val('category',old?.category),'category',50,true);
   const unit=text(val('unit',old?.unit_of_measurement),'unit',30,true);
   const location=text(val('location',old?.storage_location),'location',100,true);
   const reorder=integer(val('reorder',old?.low_stock_level??0),'reorder',{min:0});
   const rawPrice=val('unitPrice',old?.unit_price??0);
   if(!/^\d+(\.\d{1,2})?$/.test(String(rawPrice))||Number(rawPrice)>99999999.99)reject(400,'unitPrice must be nonnegative with at most two decimals.');
   if(old&&unit!==old.unit_of_measurement&&(await c.query('SELECT 1 FROM stock_transactions WHERE product_id=$1 LIMIT 1',[id])).rowCount)reject(409,'The unit cannot change after stock history exists.');
   const ids=b.supplierIds!==undefined?b.supplierIds:b.supplierId!==undefined?[b.supplierId]:null;
   if(ids!==null&&(!Array.isArray(ids)||ids.length>25))reject(400,'supplierIds must be an array of up to 25 IDs.');
   const supplierIds=ids===null?null:[...new Set(ids.map(x=>integer(x,'supplierId')))];
   if(supplierIds?.length){
    const r=await c.query("SELECT supplier_id FROM suppliers WHERE supplier_id=ANY($1::integer[]) AND status='active' FOR SHARE",[supplierIds]);
    if(r.rowCount!==supplierIds.length)reject(400,'Select active existing suppliers.');
   }
   const vals=[code,name,desc,cat,String(rawPrice),unit,location,reorder];
   let pid=id;
   if(old)await c.query('UPDATE products SET item_code=$1,product_name=$2,description=$3,category=$4,unit_price=$5,unit_of_measurement=$6,storage_location=$7,low_stock_level=$8 WHERE product_id=$9',[...vals,id]);
   else pid=(await c.query('INSERT INTO products(item_code,product_name,description,category,unit_price,unit_of_measurement,storage_location,low_stock_level) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING product_id',vals)).rows[0].product_id;
   if(supplierIds!==null){
    await c.query('DELETE FROM product_suppliers WHERE product_id=$1',[pid]);
    for(const sid of supplierIds)await c.query('INSERT INTO product_suppliers VALUES($1,$2)',[pid,sid]);
   }
   return productJSON((await c.query(productSelect+' WHERE p.product_id=$1',[pid])).rows[0]);
  });
  res.status(updating?200:201).json(saved);
 }
 route('post','/products',MAINTAIN,(req,res)=>saveProduct(req,res,false));
 route('put','/products/:id',MAINTAIN,(req,res)=>saveProduct(req,res,true));
 async function activeProduct(req,res,active){
  const id=integer(req.params.id,'id');
  await transaction(pool,async c=>{
   const p=(await c.query('SELECT * FROM products WHERE product_id=$1 FOR UPDATE',[id])).rows[0];
   if(!p)reject(404,'Product not found.');
   if(!active&&p.quantity_available!==0)reject(409,'Use a documented adjustment to zero before deactivating.');
   await c.query('UPDATE products SET status=$2 WHERE product_id=$1',[id,active?'active':'inactive']);
  });
  res.json(productJSON((await pool.query(productSelect+' WHERE p.product_id=$1',[id])).rows[0]));
 }
 route('patch','/products/:id/deactivate',[ROLES[0]],(req,res)=>activeProduct(req,res,false));
 route('patch','/products/:id/reactivate',[ROLES[0]],(req,res)=>activeProduct(req,res,true));
 route('get','/suppliers',ROLES,async(_req,res)=>res.json((await pool.query('SELECT * FROM suppliers ORDER BY supplier_id')).rows.map(supplierJSON)));
 async function saveSupplier(req,res,updating){
  fields(req.body,['name','address','contact']);
  const id=updating?integer(req.params.id,'id'):null;
  const s=await transaction(pool,async c=>{
   const old=id?(await c.query('SELECT * FROM suppliers WHERE supplier_id=$1 FOR UPDATE',[id])).rows[0]:null;
   if(id&&!old)reject(404,'Supplier not found.');
   const b=req.body;
   const name=text(b.name??old?.supplier_name,'name',100,true);
   const address=text(b.address??old?.address,'address',2000)||'';
   const contact=text(b.contact??old?.contact_information,'contact',100)||'';
   return (await c.query(id?'UPDATE suppliers SET supplier_name=$1,address=$2,contact_information=$3 WHERE supplier_id=$4 RETURNING *':'INSERT INTO suppliers(supplier_name,address,contact_information) VALUES($1,$2,$3) RETURNING *',id?[name,address,contact,id]:[name,address,contact])).rows[0];
  });
  res.status(id?200:201).json(supplierJSON(s));
 }
 route('post','/suppliers',MAINTAIN,(req,res)=>saveSupplier(req,res,false));
 route('put','/suppliers/:id',MAINTAIN,(req,res)=>saveSupplier(req,res,true));
 for(const [name,active] of [['deactivate',false],['reactivate',true]]){
  route('patch','/suppliers/:id/'+name,MAINTAIN,async(req,res)=>{
   const id=integer(req.params.id,'id');
   const s=await transaction(pool,async c=>{
    const old=(await c.query('SELECT * FROM suppliers WHERE supplier_id=$1 FOR UPDATE',[id])).rows[0];
    if(!old)reject(404,'Supplier not found.');
    if(!active&&(await c.query("SELECT 1 FROM product_suppliers ps JOIN products p USING(product_id) WHERE ps.supplier_id=$1 AND p.status='active' LIMIT 1",[id])).rowCount)reject(409,'Reassign active linked products first.');
    return (await c.query('UPDATE suppliers SET status=$2 WHERE supplier_id=$1 RETURNING *',[id,active?'active':'inactive'])).rows[0];
   });
   res.json(supplierJSON(s));
  });
 }
 async function movement(req,res,type){
  fields(req.body,['itemId','quantity','quantityChanged','adjustmentReason','supplierId','reference','idempotencyKey']);
  const b=req.body,item=integer(b.itemId,'itemId');
  const change=type==='adjustment'?integer(b.quantityChanged,'quantityChanged',{min:-2147483647}):integer(b.quantity,'quantity')*(type==='issued'?-1:1);
  if(!change)reject(400,'Quantity must not be zero.');
  if(type==='adjustment'&&b.quantity!==undefined||type!=='adjustment'&&b.quantityChanged!==undefined)reject(400,'Use the quantity field specified for this route.');
  const reason=text(b.adjustmentReason,'adjustmentReason',2000,type==='adjustment');
  if(type!=='adjustment'&&reason)reject(400,'adjustmentReason is only valid for adjustments.');
  const supplier=b.supplierId==null?null:integer(b.supplierId,'supplierId');
  if(type!=='received'&&supplier!==null)reject(400,'supplierId is only valid on receipts.');
  const reference=text(b.reference,'reference',100);
  const key=text(b.idempotencyKey,'idempotencyKey',100,true);
  const result=await transaction(pool,async c=>{
   // Serialize the request key even when there is not yet a row to lock.
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
   const prior=(await c.query('SELECT t.*,u.username FROM stock_transactions t JOIN users u USING(user_id) WHERE idempotency_key=$1',[key])).rows[0];
   if(prior){
    if(prior.product_id!==item||prior.user_id!==req.user.user_id||prior.transaction_type!==type||prior.quantity_changed!==change||prior.supplier_id!==supplier||(prior.reference||null)!==reference||(prior.adjustment_reason||null)!==reason)reject(409,'Idempotency key is already used for a different request.');
    if(prior.balance_after===null)reject(409,'Historical request cannot be replayed; review its outcome.');
    return {transaction:movementJSON(prior),balance:prior.balance_after,replayed:true};
   }
   const product=(await c.query('SELECT * FROM products WHERE product_id=$1 FOR UPDATE',[item])).rows[0];
   if(!product)reject(404,'Product not found.');
   if(product.status!=='active')reject(409,'Product is inactive.');
   if(supplier!==null&&!(await c.query("SELECT 1 FROM suppliers WHERE supplier_id=$1 AND status='active' FOR SHARE",[supplier])).rowCount)reject(400,'Select an active existing supplier.');
   const balance=product.quantity_available+change;
   if(!Number.isSafeInteger(balance)||balance<0||balance>2147483647)reject(409,'Stock change would exceed the available quantity or supported range.');
   await c.query('UPDATE products SET quantity_available=$2 WHERE product_id=$1',[item,balance]);
   const t=(await c.query("INSERT INTO stock_transactions(product_id,user_id,supplier_id,transaction_type,quantity_changed,adjustment_reason,idempotency_key,reference,balance_before,balance_after) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",[item,req.user.user_id,supplier,type,change,reason,key,reference,product.quantity_available,balance])).rows[0];
   t.username=req.user.username;
   return {transaction:movementJSON(t),balance,replayed:false};
  });
  res.status(result.replayed?200:201).json(result);
 }
 route('post','/inventory/receipts',MOVE,(req,res)=>movement(req,res,'received'));
 route('post','/inventory/issues',MOVE,(req,res)=>movement(req,res,'issued'));
 route('post','/inventory/adjustments',MAINTAIN,(req,res)=>movement(req,res,'adjustment'));
 async function history(q){
  const [from,to]=dates(q);
  let item=null;if(q.itemId!==undefined)item=integer(q.itemId,'itemId');
  let type=q.type||null;
  const map={RECEIVE:'received',ISSUE:'issued',ADJUSTMENT:'adjustment'};
  type=map[type]||type;
  if(type&&!['received','issued','adjustment'].includes(type))reject(400,'Invalid transaction type.');
  return (await pool.query("SELECT t.*,u.username FROM stock_transactions t JOIN users u USING(user_id) WHERE ($1::integer IS NULL OR t.product_id=$1) AND ($2::text IS NULL OR t.transaction_type=$2) AND ($3::date IS NULL OR t.created_at >= $3::date) AND ($4::date IS NULL OR t.created_at < $4::date + INTERVAL '1 day') ORDER BY t.transaction_id",[item,type,from,to])).rows.map(movementJSON);
 }
 route('get','/inventory/transactions',ROLES,async(req,res)=>res.json(await history(req.query)));
 for(const kind of ['stock','low-stock','movements']){
  route('get','/reports/'+kind,ROLES,async(req,res)=>{
   if(req.query.format!==undefined&&!['csv','json'].includes(req.query.format))reject(400,'format must be csv or json.');
   let rows=kind==='movements'?await history(req.query):await products(req.query);
   if(kind==='low-stock')rows=rows.filter(p=>p.active&&p.quantity<=p.reorder);
   if(req.query.format==='csv')res.type('text/csv').attachment('island-stock-'+kind+'.csv').send(csv(rows));
   else res.json(rows);
  });
 }
 route('get','/dashboard/summary',ROLES,async(_req,res)=>{
  const list=await products({active:'true'});
  res.json({activeProducts:list.length,lowStock:list.filter(p=>p.quantity<=p.reorder).length,outOfStock:list.filter(p=>p.quantity===0).length,transactions:Number((await pool.query('SELECT count(*) n FROM stock_transactions')).rows[0].n)});
 });
 app.use('/api',(_req,_res,next)=>next(new HttpError(404,'Endpoint not found.')));
 if(options.staticRoot!==false){
  app.use(express.static(options.staticRoot||fileURLToPath(new URL('../public',import.meta.url)),{dotfiles:'deny',index:'index.html'}));
  app.use('/client',express.static(fileURLToPath(new URL('../client',import.meta.url)),{dotfiles:'deny'}));
 }
 app.use((err,_req,res,_next)=>{
  let status=err.status||500,message=err.message;
  if(err.type==='entity.parse.failed'){status=400;message='Invalid JSON.';}
  else if(err.code==='23505'){status=409;message='A unique code or key already exists.';}
  else if(['23503','23514','23502','22P02','22003','22007','22008'].includes(err.code)){status=400;message='Invalid data or related record.';}
  else if(!err.status){status=503;message='Service temporarily unavailable. The outcome of a stock request may be unconfirmed; retain its key.';}
  if(status>=500)console.error(JSON.stringify({event:'request_failed',code:err.code||'INTERNAL'}));
  res.status(status).json({error:message});
 });
 return app;
}
export {roleSlug,productJSON,movementJSON};

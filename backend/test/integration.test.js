import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import {createApp} from '../app.js';
import {csv} from '../validation.js';
// Only a named disposable database. Tests create/drop their own random schema.
const url=process.env.TEST_DATABASE_URL;
if(!url||!new URL(url).pathname.endsWith('_test')||!['localhost','127.0.0.1'].includes(new URL(url).hostname))throw Error('TEST_DATABASE_URL must point to a loopback database ending _test.');
test('PostgreSQL + HTTP integration checks',async t=>{
 const schema='test_'+randomUUID().replaceAll('-','');
 const adminPool=new pg.Pool({connectionString:url,ssl:false});
 await adminPool.query('CREATE SCHEMA '+schema);
 const pool=new pg.Pool({connectionString:url,ssl:false,max:10,options:'-c search_path='+schema+' -c timezone=UTC'});
 let server;
 try{
  await pool.query(await readFile(new URL('../sql/001_fresh_database.sql',import.meta.url),'utf8'));
  const password='Local fixture password 27!';
  const hash=await bcrypt.hash(password,12);
  const roles=['Administrator','Inventory Manager','Inventory Staff','Management'];
  for(let i=0;i<roles.length;i++){
   await pool.query('INSERT INTO roles(role_name) VALUES($1)',[roles[i]]);
   await pool.query('INSERT INTO users(username,password_hash,role_id) VALUES($1,$2,$3)',['u'+i,hash,i+1]);
  }
  const app=await createApp(pool,{secret:'test-only-32-plus-character-signing-key-0123456789',staticRoot:false});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  const req=async(path,method='GET',body,token)=>{
   const r=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
   const txt=await r.text();let data;try{data=JSON.parse(txt);}catch{data=txt;}
   return {status:r.status,data,headers:r.headers};
  };
  const tokens=[];
  for(let i=0;i<4;i++){const r=await req('/api/auth/login','POST',{username:'u'+i,password});assert.equal(r.status,200);tokens.push(r.data.jwt);}
  const token=tokens[0];
  const supplier=(await req('/api/suppliers','POST',{name:'Sample',contact:'sample@example.invalid'},token)).data;
  let product;
  const key=()=>randomUUID();
  const receipt=(id,qty=5,k=key())=>({itemId:id,quantity:qty,reference:'FIXTURE',idempotencyKey:k});
  const make=async()=>{
   const r=await req('/api/products','POST',{code:'T'+key(),name:'Sample',category:'General',unit:'bottle',location:'Shelf',reorder:5,supplierId:supplier.id},token);
   assert.equal(r.status,201);
   await req('/api/inventory/receipts','POST',receipt(r.data.id,10),token);
   return r.data.id;
  };
  const balance=async id=>(await req('/api/products/'+id,'GET',undefined,token)).data.quantity;
  const count=async id=>Number((await pool.query('SELECT count(*) n FROM stock_transactions WHERE product_id=$1',[id])).rows[0].n);
  await t.test('Unauthenticated requests get 401',async()=>assert.equal((await req('/api/products')).status,401));
  await t.test('JWT tampering gets 401',async()=>assert.equal((await req('/api/products','GET',undefined,token.slice(0,-6)+'broken')).status,401));
  await t.test('All four roles read products',async()=>{for(const x of tokens)assert.equal((await req('/api/products','GET',undefined,x)).status,200);});
  await t.test('Staff cannot create products',async()=>assert.equal((await req('/api/products','POST',{name:'x'},tokens[2])).status,403));
  await t.test('Management cannot post stock',async()=>assert.equal((await req('/api/inventory/receipts','POST',receipt(1),tokens[3])).status,403));
  await t.test('New product starts at zero',async()=>{const r=await req('/api/products','POST',{code:'ZERO',name:'Zero',category:'General',unit:'bottle',location:'Shelf'},token);product=r.data.id;assert.equal(r.status,201);assert.equal(r.data.quantity,0);});
  await t.test('Direct quantity edit is rejected',async()=>assert.equal((await req('/api/products/'+product,'PUT',{quantity:100},token)).status,400));
  await t.test('Duplicate item code rejected',async()=>assert.equal((await req('/api/products','POST',{code:'ZERO',name:'Dup',category:'General',unit:'bag',location:'Shelf'},token)).status,409));
  await t.test('10 + 5 = 15 with one added movement, fresh connection',async()=>{
   const id=await make(),before=await count(id);
   assert.equal((await req('/api/inventory/receipts','POST',receipt(id),token)).status,201);
   const fresh=new pg.Client({connectionString:url,ssl:false,options:'-c search_path='+schema});await fresh.connect();
   try{assert.equal((await fresh.query('SELECT quantity_available FROM products WHERE product_id=$1',[id])).rows[0].quantity_available,15);}finally{await fresh.end();}
   assert.equal(await count(id),before+1);
  });
  await t.test('B01 concurrent duplicate receipt saves once and replays 200',async()=>{
   const id=await make(),b=receipt(id),n=await count(id);
   const rs=await Promise.all([req('/api/inventory/receipts','POST',b,token),req('/api/inventory/receipts','POST',b,token)]);
   assert.deepEqual(rs.map(x=>x.status).sort(),[200,201]);assert.equal(await balance(id),15);assert.equal(await count(id),n+1);
  });
  await t.test('B02 changed quantity on same key gets 409',async()=>{
   const id=await make(),b=receipt(id);await req('/api/inventory/receipts','POST',b,token);
   assert.equal((await req('/api/inventory/receipts','POST',{...b,quantity:6},token)).status,409);assert.equal(await balance(id),15);
  });
  await t.test('B02 changed product on same key gets 409',async()=>{
   const id=await make(),other=await make(),b=receipt(id);await req('/api/inventory/receipts','POST',b,token);
   assert.equal((await req('/api/inventory/receipts','POST',{...b,itemId:other},token)).status,409);assert.equal(await balance(other),10);
  });
  await t.test('B03 simultaneous issues cannot overdraw',async()=>{
   const id=await make(),n=await count(id);
   const rs=await Promise.all([req('/api/inventory/issues','POST',receipt(id,8),tokens[1]),req('/api/inventory/issues','POST',receipt(id,8),tokens[2])]);
   assert.deepEqual(rs.map(x=>x.status).sort(),[201,409]);assert.equal(await balance(id),2);assert.equal(await count(id),n+1);
  });
  await t.test('Invalid issue changes neither quantity nor history',async()=>{
   const id=await make(),n=await count(id);assert.equal((await req('/api/inventory/issues','POST',receipt(id,11),token)).status,409);assert.equal(await balance(id),10);assert.equal(await count(id),n);
  });
  await t.test('Zero and fractional quantities rejected',async()=>{
   const id=await make(),n=await count(id);for(const qty of [0,-1,1.5])assert.equal((await req('/api/inventory/receipts','POST',receipt(id,qty),token)).status,400);
   assert.equal(await balance(id),10);assert.equal(await count(id),n);
  });
  await t.test('Missing key rejected',async()=>assert.equal((await req('/api/inventory/receipts','POST',{itemId:product,quantity:5},token)).status,400));
  await t.test('Adjustments require reason and manager permission',async()=>{
   const id=await make();assert.equal((await req('/api/inventory/adjustments','POST',{itemId:id,quantityChanged:-1,idempotencyKey:key()},token)).status,400);
   const b={itemId:id,quantityChanged:-1,adjustmentReason:'Sample correction',idempotencyKey:key()};
   assert.equal((await req('/api/inventory/adjustments','POST',b,tokens[2])).status,403);
   assert.equal((await req('/api/inventory/adjustments','POST',b,tokens[1])).status,201);assert.equal(await balance(id),9);
  });
  await t.test('Nonzero balance prevents deactivation',async()=>assert.equal((await req('/api/products/'+await make()+'/deactivate','PATCH',undefined,token)).status,409));
  await t.test('B06 inactive products reject changes',async()=>{
   assert.equal((await req('/api/products/'+product+'/deactivate','PATCH',undefined,token)).status,200);
   assert.equal((await req('/api/inventory/receipts','POST',receipt(product),token)).status,409);
   assert.equal((await req('/api/products/'+product+'/reactivate','PATCH',undefined,token)).status,200);
  });
  await t.test('Unit is locked after history',async()=>assert.equal((await req('/api/products/'+await make(),'PUT',{unit:'kg'},token)).status,409));
  await t.test('Supplier edit and linked supplier deactivation',async()=>{
   assert.equal((await req('/api/suppliers/'+supplier.id,'PUT',{contact:'updated'},token)).status,200);
   assert.equal((await req('/api/suppliers/'+supplier.id+'/deactivate','PATCH',undefined,token)).status,409);
  });
  await t.test('Low stock inclusive threshold',async()=>{const a=(await req('/api/products/low-stock','GET',undefined,token)).data;assert(a.some(x=>x.id===product));});
  await t.test('Invalid report date range rejected',async()=>assert.equal((await req('/api/reports/movements?from=2026-12-01&to=2026-11-01','GET',undefined,token)).status,400));
  await t.test('Invalid calendar day rejected',async()=>assert.equal((await req('/api/inventory/transactions?from=2026-02-30','GET',undefined,token)).status,400));
  await t.test('Reports and summary return server data',async()=>{
   for(const path of ['/api/reports/stock','/api/reports/low-stock','/api/reports/movements','/api/dashboard/summary'])assert.equal((await req(path,'GET',undefined,token)).status,200);
  });
  await t.test('B07 formula-like CSV cells escaped',async()=>{
   assert.match(csv([{name:'=1+1'}]),/"'=1\+1"/);
   await req('/api/products','POST',{code:'FORMULA',name:'=1+1',category:'General',unit:'bottle',location:'Shelf'},token);
   const r=await req('/api/reports/stock?format=csv','GET',undefined,token);
   assert.equal(r.status,200);assert.match(r.data,/'=1\+1/);assert.match(r.headers.get('content-type'),/text\/csv/);
  });
  await t.test('Parameterised product search treats SQL payload as text',async()=>assert.deepEqual((await req('/api/products?search='+encodeURIComponent("' OR 1=1 --"),'GET',undefined,token)).data,[]));
  await t.test('B04 five failures trigger 15-minute lockout',async()=>{
   await pool.query('INSERT INTO users(username,password_hash,role_id) VALUES($1,$2,1)',['lock-fixture',hash]);
   for(let i=0;i<4;i++)assert.equal((await req('/api/auth/login','POST',{username:'lock-fixture',password:'wrong'})).status,401);
   assert.equal((await req('/api/auth/login','POST',{username:'lock-fixture',password:'wrong'})).status,429);
   assert.equal((await req('/api/auth/login','POST',{username:'lock-fixture',password})).status,429);
   await pool.query("UPDATE users SET locked_until=(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')-INTERVAL '1 second' WHERE username='lock-fixture'");
   assert.equal((await req('/api/auth/login','POST',{username:'lock-fixture',password})).status,200);
  });
  await t.test('B05 token rejected after logout',async()=>{
   const r=await req('/api/auth/login','POST',{username:'u1',password}),tok=r.data.jwt;
   assert.equal((await req('/api/auth/me','GET',undefined,tok)).status,200);
   assert.equal((await req('/api/auth/logout','POST',undefined,tok)).status,204);
   assert.equal((await req('/api/auth/me','GET',undefined,tok)).status,401);
  });
  await t.test('Server applies role change to existing token',async()=>{
   await pool.query('UPDATE users SET role_id=4 WHERE username=$1',['u2']);
   assert.equal((await req('/api/inventory/receipts','POST',receipt(product),tokens[2])).status,403);
  });
  await t.test('Additive legacy migration preserves stock/history and is repeatable',async()=>{
   const legacy='legacy_'+randomUUID().replaceAll('-','');
   await adminPool.query('CREATE SCHEMA '+legacy);
   const lp=new pg.Pool({connectionString:url,ssl:false,options:'-c search_path='+legacy+' -c timezone=UTC'});
   try{
    await lp.query(await readFile(new URL('../sql/001_fresh_database.sql',import.meta.url),'utf8'));
    await lp.query('ALTER TABLE stock_transactions DROP COLUMN supplier_id, DROP COLUMN idempotency_key, DROP COLUMN reference, DROP COLUMN balance_before, DROP COLUMN balance_after, DROP COLUMN created_at');
    await lp.query('ALTER TABLE users DROP COLUMN failed_attempts, DROP COLUMN locked_until');
    await lp.query('DROP TABLE revoked_tokens');
    await lp.query("INSERT INTO roles(role_name) VALUES('Administrator')");
    await lp.query('INSERT INTO users(username,password_hash,role_id) VALUES($1,$2,1)',['legacy',hash]);
    await lp.query("INSERT INTO products(item_code,product_name,category,storage_location,quantity_available) VALUES('LEGACY','Old sample','General','Shelf',10)");
    await lp.query("INSERT INTO stock_transactions(product_id,user_id,transaction_type,quantity_changed) VALUES(1,1,'received',10)");
    const sql=await readFile(new URL('../sql/002_review_existing_database.sql',import.meta.url),'utf8');
    await lp.query(sql);await lp.query(sql);
    assert.equal((await lp.query('SELECT quantity_available FROM products')).rows[0].quantity_available,10);
    const r=await lp.query('SELECT * FROM stock_transactions');assert.equal(r.rowCount,1);assert.equal(r.rows[0].idempotency_key,'legacy:1');assert.equal(r.rows[0].balance_before,null);
    assert.equal((await lp.query('SELECT count(*) n FROM revoked_tokens')).rows[0].n,'0');
   }finally{await lp.end();await adminPool.query('DROP SCHEMA '+legacy+' CASCADE');}
  });
  await t.test('Restricted runtime account can log in and post but cannot delete history',async()=>{
   const role='runtime_'+randomUUID().replaceAll('-','');
   await adminPool.query('CREATE ROLE '+role+' LOGIN PASSWORD '+"'runtime-fixture-password'");
   try {
    await adminPool.query('GRANT USAGE ON SCHEMA '+schema+' TO '+role);
    await adminPool.query('GRANT SELECT ON ALL TABLES IN SCHEMA '+schema+' TO '+role);
    await adminPool.query('GRANT INSERT,UPDATE ON '+schema+'.products,'+schema+'.suppliers TO '+role);
    await adminPool.query('GRANT INSERT,DELETE ON '+schema+'.product_suppliers TO '+role);
    await adminPool.query('GRANT INSERT ON '+schema+'.stock_transactions,'+schema+'.revoked_tokens TO '+role);
    await adminPool.query('GRANT UPDATE(failed_attempts,locked_until) ON '+schema+'.users TO '+role);
    await adminPool.query('GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA '+schema+' TO '+role);
    const conn=new URL(url);conn.username=role;conn.password='runtime-fixture-password';
    const rp=new pg.Pool({connectionString:conn.href,ssl:false,options:'-c search_path='+schema+' -c timezone=UTC'});
    const aa=await createApp(rp,{secret:'test-only-32-plus-character-signing-key-0123456789',staticRoot:false});
    const ss=aa.listen(0,'127.0.0.1');await new Promise(r=>ss.once('listening',r));
    try {
     const root='http://127.0.0.1:'+ss.address().port;
     const login=await fetch(root+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'u0',password})});
     assert.equal(login.status,200);const tok=(await login.json()).jwt;
     const id=await make();
     const result=await fetch(root+'/api/inventory/receipts',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+tok},body:JSON.stringify(receipt(id))});
     assert.equal(result.status,201);assert.equal(await balance(id),15);
     await assert.rejects(()=>rp.query('DELETE FROM stock_transactions'),e=>e.code==='42501');
    }finally{ss.closeAllConnections();await new Promise(r=>ss.close(r));await rp.end();}
   }finally{await adminPool.query('DROP OWNED BY '+role);await adminPool.query('DROP ROLE '+role);}
  });
  await t.test('B08 unavailable database returns safe 503',async()=>{
   const broken={query:async()=>{const e=Error('secret connection string');e.code='ECONNREFUSED';throw e;}};
   const a=await createApp(broken,{secret:'test-only-32-plus-character-signing-key-0123456789',staticRoot:false});
   const s=a.listen(0,'127.0.0.1');await new Promise(r=>s.once('listening',r));
   try{const r=await fetch('http://127.0.0.1:'+s.address().port+'/api/products',{headers:{Authorization:'Bearer '+token}});assert.equal(r.status,503);assert(!(await r.text()).includes('secret'));}finally{await new Promise(r=>s.close(r));}
  });
 }finally{
  if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
  await pool.end();await adminPool.query('DROP SCHEMA '+schema+' CASCADE');await adminPool.end();
 }
});

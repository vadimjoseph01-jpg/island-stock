'use strict';
const {readFile} = require('node:fs/promises');
const path = require('node:path');
const {Pool, types} = require('pg');
const {randomBytes, scrypt, timingSafeEqual} = require('node:crypto');
const {promisify} = require('node:util');
const {profiles} = require('./public/profiles');
const seed = require('./seed');
const derive = promisify(scrypt);
const passwordEnv = {admin:'ADMIN_PASSWORD', inventory_manager:'MANAGER_PASSWORD', inventory_staff:'STAFF_PASSWORD', management:'MANAGEMENT_PASSWORD'};
types.setTypeParser(1700, Number);
const pool = new Pool({connectionString:process.env.DATABASE_URL, options:'-c search_path=island_stock', max:5, connectionTimeoutMillis:8000});
pool.on('error', err => console.error('Database connection error', err.code || err.name));

async function transaction(fn, readOnly=false) {
  const client = await pool.connect();
  try {
    await client.query(readOnly ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
    const value = await fn(client);
    await client.query('COMMIT');
    return value;
  } catch (err) {
    await client.query('ROLLBACK').catch(()=>{});
    throw err;
  } finally { client.release(); }
}
async function digest(password, salt) {
  return derive(password, salt, 64, {N:131072,r:8,p:1,maxmem:192*1024*1024});
}
async function checkPassword(password, stored) {
  const [salt, hex] = stored.split('.');
  return timingSafeEqual(await digest(password, salt), Buffer.from(hex, 'hex'));
}
const columns = {
  suppliers:['id','name','contact','email','phone','address','active'],
  products:['id','code','name','unit','supplierId','location','quantity','reorder','category','active'],
  stock_movements:['id','productId','type','quantity','delta','before','after','actorId','reference','reason','createdAt'],
  receipt_drafts:['user_id','id','productId','quantity','reference','reason']
};
// Tables and columns come exclusively from the fixed lists above.
async function writeRow(client, table, record) {
  const keys = columns[table];
  const names = keys.map(key=>'"'+key+'"');
  const params = keys.map((_,index)=>'$'+(index+1));
  const updates = names.slice(1).map(name=>name+' = EXCLUDED.'+name);
  const conflict = table === 'stock_movements' ? '' : ' ON CONFLICT ('+names[0]+') DO UPDATE SET '+updates.join(',');
  await client.query('INSERT INTO '+table+' ('+names.join(',')+') VALUES ('+params.join(',')+')'+conflict, keys.map(key=>record[key]));
}
async function initialize() {
  if (!process.env.DATABASE_URL || (process.env.JWT_SECRET || '').length < 32)
    throw new Error('Set DATABASE_URL and a JWT_SECRET of at least 32 characters.');
  const ddl = await readFile(path.join(__dirname,'schema.sql'),'utf8');
  await transaction(async client=>{
    await client.query('SELECT pg_advisory_xact_lock(641027338)');
    await client.query(ddl);
    for (const user of profiles) {
      const key = passwordEnv[user.role], password = process.env[key];
      if (!password || password.length<8 || password.length>256) throw new Error('Set '+key+' to 8–256 characters.');
      const existing = (await client.query('SELECT password_hash FROM users WHERE id=$1',[user.id])).rows[0];
      if (existing && await checkPassword(password,existing.password_hash)) continue;
      const salt = randomBytes(16).toString('hex');
      const hash = salt+'.'+(await digest(password,salt)).toString('hex');
      await client.query('INSERT INTO users(id,username,name,role,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT (id) DO UPDATE SET password_hash=EXCLUDED.password_hash',
        [user.id,user.username,user.name,user.role,hash]);
      await client.query('DELETE FROM sessions WHERE user_id=$1',[user.id]);
    }
    if (!(await client.query('SELECT id FROM inventory_meta WHERE id=1')).rowCount) {
      const initial=seed();
      for(const row of initial.suppliers) await writeRow(client,'suppliers',row);
      for(const row of initial.products) await writeRow(client,'products',row);
      for(const row of initial.transactions) await writeRow(client,'stock_movements',row);
      await client.query('INSERT INTO inventory_meta VALUES(1,$1,$2)',[initial.revision,initial.nextTransaction]);
    }
    await client.query('DELETE FROM sessions WHERE expires_at<=now()');
  });
}
async function snapshot(client, userId, lock=false) {
  const meta=(await client.query('SELECT revision, "nextTransaction" FROM inventory_meta WHERE id=1'+(lock?' FOR UPDATE':''))).rows[0];
  const suppliers=(await client.query('SELECT * FROM suppliers ORDER BY id')).rows;
  const products=(await client.query('SELECT * FROM products ORDER BY id')).rows;
  const transactions=(await client.query('SELECT * FROM stock_movements ORDER BY "createdAt", id')).rows;
  const draft=(await client.query('SELECT id,"productId",quantity,reference,reason FROM receipt_drafts WHERE user_id=$1',[userId])).rows[0];
  return {...meta,products,suppliers,transactions,receiptDrafts:draft?{[userId]:draft}:{}};
}
module.exports={pool,initialize,checkPassword,transaction,snapshot,writeRow};


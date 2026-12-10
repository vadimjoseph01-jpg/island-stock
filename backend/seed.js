import bcrypt from 'bcryptjs';
import {createPool,transaction} from './db.js';
const pw=process.env.SEED_PASSWORD;
if(!pw||pw.length<12||pw.startsWith('REPLACE_'))throw Error('Set a unique temporary SEED_PASSWORD (12+ characters).');
const roles=['Administrator','Inventory Manager','Inventory Staff','Management'];
const names=['admin','manager','staff','management'];
const pool=createPool();
try{
 const hash=await bcrypt.hash(pw,12);
 await transaction(pool,async c=>{
  for(let i=0;i<roles.length;i++){
   const r=await c.query('INSERT INTO roles(role_name) VALUES($1) ON CONFLICT(role_name) DO UPDATE SET role_name=excluded.role_name RETURNING role_id',[roles[i]]);
   // Existing accounts and passwords are deliberately preserved.
   await c.query('INSERT INTO users(username,password_hash,role_id) VALUES($1,$2,$3) ON CONFLICT(username) DO NOTHING',[names[i],hash,r.rows[0].role_id]);
  }
  const supplier=await c.query("INSERT INTO suppliers(supplier_name,contact_information) SELECT 'Integration Sample Supplier','sample@example.invalid' WHERE NOT EXISTS(SELECT 1 FROM suppliers WHERE supplier_name='Integration Sample Supplier') RETURNING supplier_id");
  const sid=supplier.rows[0]?.supplier_id||(await c.query("SELECT supplier_id FROM suppliers WHERE supplier_name='Integration Sample Supplier' ORDER BY supplier_id LIMIT 1")).rows[0].supplier_id;
  let p=(await c.query("SELECT product_id FROM products WHERE item_code='INTEGRATION-001'")).rows[0];
  if(!p){
   p=(await c.query("INSERT INTO products(item_code,product_name,category,unit_price,unit_of_measurement,storage_location,low_stock_level) VALUES('INTEGRATION-001','Sample Hair Oil','General',5,'bottle','Sample shelf',5) RETURNING product_id")).rows[0];
   await c.query('INSERT INTO product_suppliers VALUES($1,$2)',[p.product_id,sid]);
   const uid=(await c.query("SELECT user_id FROM users WHERE username='admin'")).rows[0].user_id;
   await c.query('UPDATE products SET quantity_available=10 WHERE product_id=$1',[p.product_id]);
   await c.query("INSERT INTO stock_transactions(product_id,user_id,supplier_id,transaction_type,quantity_changed,idempotency_key,reference,balance_before,balance_after) VALUES($1,$2,$3,'received',10,'seed-opening-integration-001','OPENING',0,10)",[p.product_id,uid,sid]);
  }
 });
 console.log('Seed complete. Usernames: admin, manager, staff, management. Password: your local SEED_PASSWORD. Existing passwords preserved.');
}finally{await pool.end();}

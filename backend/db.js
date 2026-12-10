import pg from 'pg';
import fs from 'node:fs';
// Submitted TIMESTAMP columns are UTC by contract, independent of the Node host timezone.
pg.types.setTypeParser(1114,s=>new Date(s.replace(' ','T')+'Z'));
export function createPool() {
 if(!process.env.DATABASE_URL) throw Error('DATABASE_URL is required.');
 const url=new URL(process.env.DATABASE_URL);
 for(const name of ['sslmode','sslcert','sslkey','sslrootcert']) {
  if(url.searchParams.has(name)) throw Error('Remove SSL URL parameters; use DB_SSL and DB_CA_PATH.');
 }
 const secure=process.env.DB_SSL!=='off';
 if(!secure && !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) {
  throw Error('DB_SSL=off is restricted to loopback development.');
 }
 const ssl=secure?{rejectUnauthorized:true,...(process.env.DB_CA_PATH?{ca:fs.readFileSync(process.env.DB_CA_PATH,'utf8')}:{})}:false;
 const pool=new pg.Pool({connectionString:url.href,ssl,max:10,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,statement_timeout:10000,options:'-c timezone=UTC'});
 pool.on('error',e=>console.error(JSON.stringify({event:'database_pool',code:e.code||'DB_ERROR'})));
 return pool;
}
export async function transaction(pool,fn) {
 const c=await pool.connect();
 try {await c.query('BEGIN');const value=await fn(c);await c.query('COMMIT');return value;}
 catch(e){try{await c.query('ROLLBACK');}catch{}throw e;}
 finally{c.release();}
}

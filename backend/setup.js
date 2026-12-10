import {readFile} from 'node:fs/promises';
import {createPool} from './db.js';
const pool=createPool();
try{await pool.query(await readFile(new URL('./sql/001_fresh_database.sql',import.meta.url),'utf8'));console.log('Seven-table schema created.');}
finally{await pool.end();}

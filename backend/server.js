import {createPool} from './db.js';
import {createApp} from './app.js';
const pool=createPool(),app=await createApp(pool);
const server=app.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>console.log('Island Stock listening on configured HOST and PORT.'));
const stop=()=>server.close(()=>pool.end().then(()=>process.exit(0)));
process.on('SIGINT',stop);process.on('SIGTERM',stop);

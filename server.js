'use strict';
const express=require('express');
const {rateLimit}=require('express-rate-limit');
const jwt=require('jsonwebtoken');
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const {pool,initialize,checkPassword,transaction,snapshot,writeRow}=require('./db');
const {inventory,InputError}=require('./domain');
const {profiles,profileCan}=require('./public/profiles');

const app=express(), api=express.Router();
app.disable('x-powered-by');
if (process.env.RENDER) app.set('trust proxy',1);
app.use(express.json({limit:'16kb'}));
app.use('/api/v1',api);
api.use((req,res,next)=>{res.set('Cache-Control','no-store');next();});
const badLogin='The username or password does not match this profile.';
const signInLimit=rateLimit({windowMs:15*60*1000,limit:15,skipSuccessfulRequests:true,
  standardHeaders:'draft-7', legacyHeaders:false, message:{error:'Too many sign-in attempts. Try again in 15 minutes.'}});
let signInsRunning=0;
api.post('/login',signInLimit,async(req,res)=>{
  const {username,password,profileId}=req.body||{};
  if (typeof username!=='string'||typeof password!=='string'||password.length>256||typeof profileId!=='string') throw new InputError(badLogin,401);
  if(signInsRunning>=2) throw new InputError('Sign-in is busy. Try again in a moment.',429);
  signInsRunning++;
  try {
    const account=(await pool.query('SELECT * FROM users WHERE username=$1 AND id=$2',[username.trim().toLowerCase(),profileId])).rows[0];
    if(!account || !await checkPassword(password,account.password_hash)) throw new InputError(badLogin,401);
    const jti=randomUUID();
    await pool.query("INSERT INTO sessions VALUES($1,$2,now()+interval '4 hours')",[jti,account.id]);
    const token=jwt.sign({},process.env.JWT_SECRET,{algorithm:'HS256',subject:account.id,jwtid:jti,issuer:'island-stock',expiresIn:'4h'});
    res.json({token,user:profiles.find(p=>p.id===account.id)});
  } finally { signInsRunning--; }
});
api.use(async(req,res,next)=>{
  const auth=req.get('authorization')||'';
  let claims;
  try {claims=jwt.verify(auth.startsWith('Bearer ')?auth.slice(7):'',process.env.JWT_SECRET,{algorithms:['HS256'],issuer:'island-stock'});}
  catch {throw new InputError('Please sign in to continue.',401);}
  const session=(await pool.query('SELECT u.id,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND u.id=$2 AND s.expires_at>now()',[claims.jti,claims.sub])).rows[0];
  if(!session) throw new InputError('Please sign in to continue.',401);
  req.account=session;req.sessionId=claims.jti;next();
});
api.post('/logout',async(req,res)=>{await pool.query('DELETE FROM sessions WHERE id=$1',[req.sessionId]);res.sendStatus(204);});
api.get('/inventory',async(req,res)=>res.json(await transaction(c=>snapshot(c,req.account.id),true)));

function permit(user, action) {
  if(!profileCan(user.role,action)) throw new InputError('Your profile does not have permission for this action.',403);
}
function change(route, permission, apply) {
  api.post(route,async(req,res)=>{
    const {fields={},revision}=req.body||{};
    if(!fields || typeof fields!=='object'||Array.isArray(fields)||!Number.isSafeInteger(revision)) throw new InputError('Reload the inventory and submit a valid form.');
    const user=req.account;
    permit(user,typeof permission==='function'?permission(fields):permission);
    const outcome=await transaction(async c=>{
      const state=await snapshot(c,user.id,true);
      const result=await apply({c,state,ops:inventory(state),fields,revision,user,req});
      if(!result.replay) await c.query('UPDATE inventory_meta SET revision=$1,"nextTransaction"=$2 WHERE id=1',[state.revision,state.nextTransaction]);
      return {...result,state};
    });
    res.status(outcome.created?201:200).json(outcome);
  });
}
change('/products','maintain',async({c,ops,fields,user,revision})=>{
  const record=ops.saveProduct(fields,user,revision); await writeRow(c,'products',record); return {record};
});
change('/suppliers','maintain',async({c,ops,fields,user,revision})=>{
  const record=ops.saveSupplier(fields,user,revision); await writeRow(c,'suppliers',record); return {record};
});
change('/active','maintain',async({c,ops,fields,user,revision})=>{
  if(!['products','suppliers'].includes(fields.kind)||typeof fields.active!=='boolean') throw new InputError('Invalid record or status.');
  const record=ops.setActive(fields.kind,fields.id,fields.active,user,revision);
  await writeRow(c,fields.kind,record);return {record};
});
change('/receipt-draft','move',async({c,ops,fields,user,revision})=>{
  if(fields.discard===true) {
    ops.discardReceiptDraft(user,revision);await c.query('DELETE FROM receipt_drafts WHERE user_id=$1',[user.id]);return {};
  }
  const record=ops.saveReceiptDraft(fields,user,revision);await writeRow(c,'receipt_drafts',{...record,user_id:user.id});return {record};
});
change('/transactions',f=>f.type==='ADJUSTMENT'?'adjust':'move',async({c,state,ops,fields,user,revision,req})=>{
  const key=req.get('Idempotency-Key')||'';
  if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(key)) throw new InputError('A valid submission key is required.');
  const existing=(await c.query('SELECT movement_id, payload=$3::jsonb AS matches FROM movement_requests WHERE user_id=$1 AND request_id=$2',[user.id,key,JSON.stringify(fields)])).rows[0];
  if(existing) {
    if(!existing.matches) throw new InputError('This submission key belongs to a different movement.',409);
    return {replay:true,record:state.transactions.find(t=>t.id===existing.movement_id)};
  }
  const record=ops.postMovement(fields,user,revision);
  await writeRow(c,'products',state.products.find(p=>p.id===record.productId));
  await writeRow(c,'stock_movements',record);
  if(fields.draftId) await c.query('DELETE FROM receipt_drafts WHERE user_id=$1',[user.id]);
  await c.query('INSERT INTO movement_requests VALUES($1,$2,$3,$4)',[user.id,key,JSON.stringify(fields),record.id]);
  return {record,created:true};
});
api.use((req,res)=>res.status(404).json({error:'Unknown API route.'}));
app.get('/health',async(req,res)=>{await pool.query('SELECT revision FROM inventory_meta WHERE id=1');res.json({status:'ok'});});
app.use(express.static(path.join(__dirname,'public')));
app.use((err,req,res,next)=>{
  const code=err.status || 503;
  if(code>=500) console.error('Request failed',err.code||err.name);
  res.status(code).json({error:code>=500?'The database request could not be confirmed. Check history or retry the same submission.':err.message});
});
async function start() {
  await initialize();
  const server=app.listen(Number(process.env.PORT||3000),'0.0.0.0',()=>console.log('Island Stock is ready.'));
  process.on('SIGTERM',()=>server.close(()=>pool.end()));
}
start().catch(err=>{console.error('Startup failed:',err.message);process.exit(1);});


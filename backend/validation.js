export class HttpError extends Error {constructor(status,message){super(message);this.status=status;}}
export const reject=(n,message)=>{throw new HttpError(n,message);};
export function text(v,name,max,required=false){
 if(v===undefined||v===null){if(required)reject(400,name+' is required.');return null;}
 if(typeof v!=='string'||v.length>max)reject(400,name+' must be text within '+max+' characters.');
 const x=v.trim();if(required&&!x)reject(400,name+' is required.');return x||null;
}
export function integer(v,name,{min=1,max=2147483647}={}){
 if((typeof v!=='number'&&typeof v!=='string')||v===''||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max)reject(400,name+' must be a whole number between '+min+' and '+max+'.');
 return Number(v);
}
export function fields(body,allowed){
 if(!body||Array.isArray(body)||typeof body!=='object')reject(400,'Expected a JSON object.');
 for(const k of Object.keys(body))if(!allowed.includes(k))reject(400,'Unexpected field: '+k);
}
export function dates(q){
 const result=[];
 for(const k of ['from','to']){
  const v=q[k];if(v!==undefined && (typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))reject(400,'Invalid '+k+' date.');
  result.push(v||null);
 }
 if(result[0]&&result[1]&&result[0]>result[1])reject(400,'The start date must be on or before the end date.');
 return result;
}
export function csv(rows){
 if(!rows.length)return '';
 const keys=Object.keys(rows[0]);
 const cell=v=>{
  let s=v===null||v===undefined?'':typeof v==='object'?JSON.stringify(v):String(v);
  if(/^[\s]*[=+@-]/.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
 };
 return [keys.map(cell).join(','),...rows.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n');
}

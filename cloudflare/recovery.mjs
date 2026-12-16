import {json,readJson,token} from './checkout.mjs';
import {verify,fingerprint} from './security.mjs';
const origin='https://mehrabessentials.com';
const ready=e=>!!(e.RESEND_API_KEY && e.RECOVERY_FROM && e.TURNSTILE_SECRET);
const enabled=async e=>ready(e)&&!!(await e.DB.prepare('SELECT enabled FROM reminder_settings WHERE id=1').first()).enabled;
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x);
const bad=()=>json({error:'Reminder unavailable.'},400);
const text=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const active="state='Pending' AND seen>unixepoch()-259200 AND recipient NOT IN (SELECT recipient FROM reminder_stop)";
async function digest(email){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email))),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function recovery(req,e,path,catalog){
 const db=e.DB;
 if(path==='/checkout/reminders'&&req.method==='GET')return json({enabled:await enabled(e)});
 if(path.startsWith('/checkout/unsubscribe/')){
  const secret=path.split('/').pop();
  if(!/^[a-f0-9]{48}$/.test(secret)||!['GET','POST'].includes(req.method))return bad();
  const row=await db.prepare('SELECT recipient FROM reminders WHERE secret=?').bind(secret).first();
  const post=req.method==='POST';
  if(row&&post)await db.batch([
   db.prepare('INSERT OR IGNORE INTO reminder_stop VALUES(?)').bind(row.recipient),
   db.prepare("UPDATE reminders SET state='Unsubscribed',email='',customer='',city='',items='[]' WHERE recipient=?").bind(row.recipient)
  ]);
  return new Response('<!doctype html><meta name="viewport" content="width=device-width"><title>Mehrab Essentials</title><center><h1>MEHRAB</h1>'+
   (!row?'This link has expired.':post?'Checkout reminders have been turned off.':'<form method="post"><button>Unsubscribe from checkout reminders</button></form>')+
   '<p><a href="/">Back to the store</a></p></center>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }
 if(req.method!=='POST')return bad();
 const b=await readJson(req);
 if(path==='/checkout/restore'){
  if(!/^[a-f0-9]{48}$/.test(b?.secret))return bad();
  const row=await db.prepare("SELECT id,items FROM reminders WHERE secret=? AND state IN ('Pending','Finished','Failed') AND seen>unixepoch()-604800").bind(b.secret).first();
  if(row&&uuid(b.checkout))await db.prepare('INSERT OR IGNORE INTO reminder_resumes(checkout,reminder) VALUES(?,?)').bind(b.checkout,row.id).run();
  return row?json({items:JSON.parse(row.items).map(({slug,size,qty})=>({slug,size,qty}))}):bad();
 }
 if(!uuid(b?.id))return bad();
 if(b.cancel===true){
  const client='reminder-stop:'+await fingerprint(e.TURNSTILE_SECRET,req.headers.get('CF-Connecting-IP')||'local');
  const rate=await db.prepare('INSERT INTO cloud_login_attempts(client,window,attempts) VALUES(?,?,1) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END,window=excluded.window RETURNING attempts').bind(client,Math.floor(Date.now()/900000)).first();
  if(rate.attempts>60)return bad();
  await db.batch([db.prepare('INSERT OR IGNORE INTO reminder_cancel(id) VALUES(?)').bind(b.id),
   db.prepare("DELETE FROM reminders WHERE id=? AND step=0").bind(b.id),
   db.prepare("UPDATE reminders SET state='Stopped',email='',customer='',city='',items='[]' WHERE id=?").bind(b.id)]);
  return json({ok:true});
 }
 if(!(await enabled(e)))return bad();
 const email=text(b.email,255).toLowerCase();
 if(b.consent!==true||!uuid(b.checkout)||email.length>254||!/^[-a-z0-9._+]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)||!Array.isArray(b.items)||!b.items.length||b.items.length>30)return bad();
 const recipient=await digest(email);
 const known=await db.prepare("SELECT id FROM reminders WHERE id=? AND checkout=? AND recipient=? AND state='Pending' AND step=0 AND consent>unixepoch()-3600").bind(b.id,b.checkout,recipient).first();
 if(!known){
  const denied=await verify(req,e,'reminder',b.verification);
  if(denied)return denied;
  const client='reminder:'+await fingerprint(e.TURNSTILE_SECRET,req.headers.get('CF-Connecting-IP')||'local');
  const rate=await db.prepare('INSERT INTO cloud_login_attempts(client,window,attempts) VALUES(?,?,1) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END,window=excluded.window RETURNING attempts').bind(client,Math.floor(Date.now()/900000)).first();
  if(rate.attempts>6)return bad();
 }
 const products=new Map((await catalog(db)).catalog.map(p=>[p.slug,p])), lines=[];
 for(const i of b.items){
  const p=products.get(i?.slug),size=i?.size??'';
  if(!p?.inStock||!Number.isInteger(i.qty)||i.qty<1||i.qty>20||typeof size!=='string'||(size&&!p.sizes.includes(size))||p.soldOutSizes.includes(size))return bad();
  lines.push({slug:p.slug,size,qty:i.qty,name:p.name,price:p.price,image:p.images?.[0]||''});
 }
 const args=[text(b.customer,100),text(b.city,60),JSON.stringify(lines)];
 if(known)await db.prepare("UPDATE reminders SET customer=?,city=?,items=?,seen=unixepoch() WHERE id=? AND state='Pending' AND step=0").bind(...args,b.id).run();
 else await db.prepare(`INSERT OR IGNORE INTO reminders(id,checkout,secret,email,recipient,customer,city,items)
 SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM reminder_stop WHERE recipient=?)
 AND NOT EXISTS(SELECT 1 FROM reminder_cancel WHERE id=?)
 AND NOT EXISTS(SELECT 1 FROM orders WHERE request_id=? OR (lower(trim(email))=? AND created>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')))
 AND NOT EXISTS(SELECT 1 FROM reminders WHERE recipient=? AND (state='Pending' OR sent>unixepoch()-259200))`)
 .bind(b.id,b.checkout,token(),email,recipient,...args,recipient,b.id,b.checkout,email,recipient).run();
 return json({ok:true});
}

const subjects=['You left something behind 👀','Your favourite look is waiting','One last look at your Mehrab bag'];
const due="CASE step WHEN 0 THEN 3600 WHEN 1 THEN 86400 ELSE 172800 END";
const eligible=active+" AND step<3 AND retry<=unixepoch() AND sent<=unixepoch()-72000 AND attempts<3";
async function deliver(e,id,manual=false){
 const db=e.DB;
 if(!await enabled(e))return false;
 // Compare-and-set lease shared by scheduled and owner sends. Never accelerate follow-ups.
 const row=await db.prepare(`UPDATE reminders SET retry=unixepoch()+900,attempts=attempts+1
 WHERE id=? AND ${eligible} AND seen<=unixepoch()-${manual?'1800 AND step=0':due}
 RETURNING *`).bind(id).first();
 if(!row)return false;
 const budget=await db.prepare("INSERT INTO reminder_budget(day,used) VALUES(date('now'),1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<30 RETURNING used").first();
 if(!budget){
  await db.prepare("UPDATE reminders SET attempts=attempts-1,retry=unixepoch('now','+1 day','start of day') WHERE id=?").bind(id).run();
  return false;
 }
 const link=origin+'/checkout#resume='+row.secret;
 const stop=origin+'/checkout/unsubscribe/'+row.secret;
 const subject=subjects[row.step];
 const copy=['We saved your selection. Come back whenever you’re ready.','Still thinking it over? Review your sizes and colours before ordering.','This is your final reminder. Check today’s prices and availability before you order.'][row.step];
 const body=JSON.stringify({from:e.RECOVERY_FROM,to:[row.email],subject,
  text:'MEHRAB ESSENTIALS\n\n'+copy+'\nReview bag '+link+'\nUnsubscribe '+stop,
  html:`<div style="max-width:500px;margin:auto;padding:36px;font:16px/1.6 Arial;color:#182125"><p style="letter-spacing:5px">MEHRAB</p><h1 style="font:32px Georgia">${subject}</h1><p>${copy}</p><p><a style="display:inline-block;background:#182125;color:white;text-decoration:none;padding:13px 24px" href="${link}">Review my bag</a></p><small>Items are subject to availability. You requested checkout reminders from Mehrab Essentials. <a href="${stop}">Unsubscribe</a></small></div>`});
 if(!await db.prepare(`SELECT id FROM reminders WHERE id=? AND step=? AND ${active} AND (SELECT enabled FROM reminder_settings WHERE id=1)=1`).bind(id,row.step).first())return false;
 try{
  const res=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{Authorization:'Bearer '+e.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'mehrab/'+id+'/'+row.step},body});
  if(!res.ok||!(await res.json()).id)throw Error();
  await db.prepare("UPDATE reminders SET step=step+1,sent=unixepoch(),retry=0,attempts=0,state=CASE WHEN step=2 THEN 'Finished' ELSE state END WHERE id=? AND state='Pending' AND step=?").bind(id,row.step).run();
  return true;
 }catch{
  await db.prepare("UPDATE reminders SET state=CASE WHEN attempts>=3 THEN 'Failed' ELSE state END WHERE id=? AND state='Pending'").bind(id).run();
  return false;
 }
}
export async function tick(e){
 const db=e.DB;
 await db.batch(["UPDATE reminders SET state='Expired' WHERE state='Pending' AND seen<=unixepoch()-259200",
 "DELETE FROM reminders WHERE seen<unixepoch()-2592000","DELETE FROM reminder_resumes WHERE at<unixepoch()-604800","DELETE FROM reminder_cancel WHERE at<unixepoch()-86400",
 "DELETE FROM reminder_budget WHERE day<date('now','-7 days')"].map(q=>db.prepare(q)));
 if(!await enabled(e))return;
 const {results}=await db.prepare(`SELECT id FROM reminders WHERE ${eligible} AND seen<=unixepoch()-${due} ORDER BY seen LIMIT 5`).all();
 for(const r of results)await deliver(e,r.id);
}
export async function recoveryAdmin(req,e){
 const db=e.DB;
 if(req.method==='POST'){
  const b=await readJson(req);
  if(typeof b?.enabled==='boolean'&&(!b.enabled||ready(e))){
   await db.prepare('UPDATE reminder_settings SET enabled=? WHERE id=1').bind(+b.enabled).run();
   return json({ok:true});
  }
  if(uuid(b?.id)&&await deliver(e,b.id,true))return json({ok:true});
  return json({error:'No email confirmed. Check configuration, send limit and reminder status.'},409);
 }
 if(req.method!=='GET')return bad();
 const days=[1,7,30].includes(+new URL(req.url).searchParams.get('days'))?+new URL(req.url).searchParams.get('days'):30;
 const {results}=await db.prepare(`SELECT id,email,customer,city,items,seen,step,state,sent,attempts,
 (${eligible} AND step=0) AS manual FROM reminders WHERE seen<=unixepoch()-1800 AND seen>=unixepoch()-? AND email<>'' ORDER BY seen DESC LIMIT 100`).bind(days*86400).all();
 return json({ready:ready(e),enabled:await enabled(e),rows:results});
}

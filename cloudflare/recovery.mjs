import {selection} from './fit.mjs';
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
const cookie='__Host-mehrab-list';
function setBrowser(value){
 return {'Set-Cookie':cookie+'='+value+'; Path=/; Max-Age='+(value?2592000:0)+'; HttpOnly; Secure; SameSite=Lax'};
}
async function subscriber(req,db){
 const key=(req.headers.get('Cookie')||'').split('; ').find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1);
 if(!/^[a-f0-9]{48}$/.test(key||''))return null;
 return db.prepare('SELECT * FROM email_signups WHERE browser=? AND consent>unixepoch()-2592000 AND recipient NOT IN (SELECT recipient FROM reminder_stop)').bind(await digest(key)).first();
}
async function signup(req,e,b){
 const db=e.DB;
 if(b?.leave===true){
  const sub=await subscriber(req,db);
  if(sub)await db.batch([
   db.prepare('DELETE FROM email_signups WHERE browser=?').bind(sub.browser),
   db.prepare("UPDATE reminders SET state='Unsubscribed',email='',customer='',city='',items='[]' WHERE id=?").bind(sub.journey)
  ]);
  return json({ok:true},200,setBrowser(''));
 }
 const email=text(b?.email,255).toLowerCase();
 if(b?.consent!=='welcome-v1'||email.length>254||!/^[-a-z0-9._+]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)||!(await enabled(e)))return bad();
 const denied=await verify(req,e,'signup',b.verification);
 if(denied)return denied;
 const client='signup:'+await fingerprint(e.TURNSTILE_SECRET,req.headers.get('CF-Connecting-IP')||'local');
 const rate=await db.prepare('INSERT INTO cloud_login_attempts(client,window,attempts) VALUES(?,?,1) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END,window=excluded.window RETURNING attempts').bind(client,Math.floor(Date.now()/900000)).first();
 if(rate.attempts>6)return bad();
 const browser=token(),recipient=await digest(email);
 const browserId=await digest(browser);
 await db.batch([
  db.prepare('INSERT INTO email_signups(browser,recipient,email,journey) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM reminder_stop WHERE recipient=?)')
   .bind(browserId,recipient,email,crypto.randomUUID(),recipient),
  // One welcome per normalized address, even across concurrent signup sessions.
  db.prepare(`INSERT INTO order_mail(order_id,kind,state,recipient,number,total,tracking)
   SELECT 'welcome:'||recipient,'Welcome','Queued',email,?,0,'' FROM email_signups WHERE browser=?
   ON CONFLICT(order_id,kind) DO NOTHING`).bind(token(),browserId)
 ]);
 return json({ok:true},200,setBrowser(browser));
}
export async function recovery(req,e,path,catalog){
 const db=e.DB;
 if(path==='/checkout/signup'&&req.method==='GET')return json({enabled:await enabled(e),joined:!!await subscriber(req,db)});
 if(path==='/checkout/reminders'&&req.method==='GET')return json({enabled:await enabled(e)});
 if(path.startsWith('/checkout/unsubscribe/')){
  const secret=path.split('/').pop();
  if(!/^[a-f0-9]{48}$/.test(secret)||!['GET','POST'].includes(req.method))return bad();
  const row=await db.prepare(`SELECT recipient FROM reminders WHERE secret=?
    UNION ALL SELECT substr(order_id,9) AS recipient FROM order_mail WHERE kind='Welcome' AND number=? LIMIT 1`).bind(secret,secret).first();
  const post=req.method==='POST';
  if(row&&post)await db.batch([
   db.prepare('INSERT OR IGNORE INTO reminder_stop VALUES(?)').bind(row.recipient),
   db.prepare("UPDATE reminders SET state='Unsubscribed',email='',customer='',city='',items='[]' WHERE recipient=?").bind(row.recipient)
  ]);
  return new Response('<!doctype html><meta name="viewport" content="width=device-width"><title>Mehrab Essentials</title><center><h1>MEHRAB</h1>'+
   (!row?'This link has expired.':post?'You have unsubscribed from Mehrab marketing emails.':'<form method="post"><button>Unsubscribe from Mehrab marketing emails</button></form>')+
   '<p><a href="/">Back to the store</a></p></center>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 }
 if(req.method!=='POST')return bad();
 const b=await readJson(req);
 if(path==="/checkout/signup")return signup(req,e,b);
 if(path==='/checkout/restore'){
  if(!/^[a-f0-9]{48}$/.test(b?.secret))return bad();
  const row=await db.prepare("SELECT id,items FROM reminders WHERE secret=? AND state IN ('Pending','Finished','Failed') AND seen>unixepoch()-604800").bind(b.secret).first();
  if(row&&uuid(b.checkout))await db.prepare('INSERT OR IGNORE INTO reminder_resumes(checkout,reminder) VALUES(?,?)').bind(b.checkout,row.id).run();
  return row?json({items:JSON.parse(row.items).map(({slug,size,qty})=>({slug,size,qty}))}):bad();
 }
 const sub=b?.fromPopup===true?await subscriber(req,db):null;
 if(b?.fromPopup===true){
  if(!sub||!uuid(b.checkout)||!await enabled(e))return bad();
  b.id=sub.journey;b.email=sub.email;b.consent=true;
  if(b.empty===true){
   await db.batch([
    db.prepare("UPDATE reminders SET state='Stopped' WHERE id=? AND state='Pending'").bind(b.id),
    db.prepare("UPDATE email_signups SET journey=? WHERE browser=? AND journey=?").bind(crypto.randomUUID(),sub.browser,b.id)
   ]);
   return json({ok:true});
  }
  if(b.cancel)return bad();
 }
 if(!sub&&!uuid(b?.id))return bad();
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
 if(!known&&!sub){
  const denied=await verify(req,e,'reminder',b.verification);
  if(denied)return denied;
  const client='reminder:'+await fingerprint(e.TURNSTILE_SECRET,req.headers.get('CF-Connecting-IP')||'local');
  const rate=await db.prepare('INSERT INTO cloud_login_attempts(client,window,attempts) VALUES(?,?,1) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END,window=excluded.window RETURNING attempts').bind(client,Math.floor(Date.now()/900000)).first();
  if(rate.attempts>6)return bad();
 }
 const products=new Map((await catalog(db)).catalog.map(p=>[p.slug,p])), lines=[];
 for(const i of b.items){
  const p=products.get(i?.slug),size=i?.size??'';
  const fit=p&&selection(p,size);
  if(!p?.inStock||!Number.isInteger(i.qty)||i.qty<1||i.qty>20||typeof size!=='string'||!fit||p.soldOutSizes.includes(fit.size))return bad();
  lines.push({slug:p.slug,size,qty:i.qty,name:p.name,price:p.price,image:p.images?.[0]||''});
 }
 const args=[text(b.customer,100),text(b.city,60),JSON.stringify(lines)];
 if(sub){
  const bucket=Math.floor(Date.now()/900000);
  const counter=await db.prepare("INSERT INTO cloud_login_attempts(client,window,attempts) VALUES(?,?,1) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END,window=excluded.window RETURNING attempts").bind("bag:"+sub.browser,bucket).first();
  if(counter.attempts>120)return bad();
  await db.batch([
   db.prepare(`UPDATE reminders SET checkout=?,items=?,seen=unixepoch(),
   customer=CASE WHEN ?='' THEN customer ELSE ? END,city=CASE WHEN ?='' THEN city ELSE ? END
   WHERE id=? AND recipient=? AND state='Pending' AND retry<=unixepoch() AND EXISTS(SELECT 1 FROM email_signups WHERE journey=reminders.id)`)
   .bind(b.checkout,args[2],args[0],args[0],args[1],args[1],b.id,recipient),
   db.prepare('INSERT OR IGNORE INTO reminder_resumes(checkout,reminder) VALUES(?,?)').bind(b.checkout,b.id)
  ]);
 }
 if(known&&!sub)await db.prepare("UPDATE reminders SET customer=?,city=?,items=?,seen=unixepoch() WHERE id=? AND state='Pending' AND step=0").bind(...args,b.id).run();
 else await db.prepare(`INSERT OR IGNORE INTO reminders(id,checkout,secret,email,recipient,customer,city,items)
 SELECT ?,?,?,?,?,?,?,? WHERE (?=0 OR EXISTS(SELECT 1 FROM email_signups WHERE journey=?)) AND NOT EXISTS(SELECT 1 FROM reminder_stop WHERE recipient=?)
 AND NOT EXISTS(SELECT 1 FROM reminder_cancel WHERE id=?)
 AND NOT EXISTS(SELECT 1 FROM orders WHERE request_id=? OR (lower(trim(email))=? AND created>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour')))
 AND NOT EXISTS(SELECT 1 FROM reminders WHERE recipient=? AND (state='Pending' OR sent>unixepoch()-259200))`)
 .bind(b.id,b.checkout,token(),email,recipient,...args,sub?1:0,b.id,recipient,b.id,b.checkout,email,recipient).run();
 return json({ok:true});
}

const subjects=['You left something behind 👀','Your favourite look is waiting','One last look at your Mehrab bag'];
const due="CASE step WHEN 0 THEN 3600 WHEN 1 THEN 86400 ELSE 172800 END";
const eligible=active+" AND step<3 AND retry<=unixepoch() AND sent<=unixepoch()-72000 AND attempts<3";
const retryFirst="state='Failed' AND step=0 AND retry<=unixepoch() AND seen>unixepoch()-82800 AND recipient NOT IN (SELECT recipient FROM reminder_stop)";
function mailProblem(status,body){
 const code=/^[a-z_]{2,48}$/.test(body?.name||'')?body.name:'request_error';
 const msg=String(body?.message||'');
 const hint=/domain.*verif/i.test(msg)?'Check the verified sending domain.':
 /from.*field|sender address/i.test(msg)?'Check RECOVERY_FROM format.':
 /testing emails/i.test(msg)?'Resend is restricting test recipients.':
 status===401?'Check RESEND_API_KEY.':status===403?'Check key permissions and sender domain.':
 status===429?'Check the Resend rate limit or quota.':status===409?'Check the previous send in Resend before retrying.':'Check Resend logs.';
 return 'Resend HTTP '+status+' · '+code+' · '+hint;
}
async function deliver(e,id,manual=false){
 const db=e.DB;
 if(!await enabled(e))return 'Reminders are paused or email configuration is incomplete.';
 const record=detail=>db.prepare('INSERT INTO reminder_delivery(reminder,detail) VALUES(?,?) ON CONFLICT(reminder) DO UPDATE SET detail=excluded.detail,updated=unixepoch()').bind(id,detail);
 if(manual)await db.prepare(`UPDATE reminders SET state='Pending',attempts=2 WHERE id=? AND ${retryFirst}`).bind(id).run();
 // Compare-and-set lease shared by scheduled and owner sends. Never accelerate follow-ups.
 const row=await db.prepare(`UPDATE reminders SET retry=unixepoch()+900,attempts=attempts+1
 WHERE id=? AND ${eligible} AND seen<=unixepoch()-${manual?'1800 AND step=0':due}
 RETURNING *`).bind(id).first();
 if(!row)return 'Not eligible yet, already sent or in progress. Refresh the dashboard for the next retry time.';
 const budget=await db.prepare("INSERT INTO reminder_budget(day,used) VALUES(date('now'),1) ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<30 RETURNING used").first();
 if(!budget){
  await db.prepare("UPDATE reminders SET attempts=attempts-1,retry=unixepoch('now','+1 day','start of day') WHERE id=?").bind(id).run();
  const detail='Daily limit reached. Resumes at 05:00 Pakistan time.';
  await record(detail).run();return detail;
 }
 const link=origin+'/checkout#resume='+row.secret;
 const stop=origin+'/checkout/unsubscribe/'+row.secret;
 const subject=subjects[row.step];
 const copy=['We saved your selection. Come back whenever you’re ready.','Still thinking it over? Review your sizes and colours before ordering.','This is your final reminder. Check today’s prices and availability before you order.'][row.step];
 const body=JSON.stringify({from:e.RECOVERY_FROM.trim(),to:[row.email],subject,
  text:'MEHRAB ESSENTIALS\n\n'+copy+'\nReview bag '+link+'\nUnsubscribe '+stop,
  html:`<div style="max-width:500px;margin:auto;padding:36px;font:16px/1.6 Arial;color:#182125"><p style="letter-spacing:5px">MEHRAB</p><h1 style="font:32px Georgia">${subject}</h1><p>${copy}</p><p><a style="display:inline-block;background:#182125;color:white;text-decoration:none;padding:13px 24px" href="${link}">Review my bag</a></p><small>Items are subject to availability. You signed up for Mehrab emails. <a href="${stop}">Unsubscribe</a></small></div>`});
 if(!await db.prepare(`SELECT id FROM reminders WHERE id=? AND step=? AND ${active} AND (SELECT enabled FROM reminder_settings WHERE id=1)=1`).bind(id,row.step).first())return 'Reminder stopped or paused.';
 let detail;
 try{
  const res=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),
   headers:{Authorization:'Bearer '+e.RESEND_API_KEY.trim(),'User-Agent':'MehrabEssentials/1.0','Content-Type':'application/json','Idempotency-Key':'mehrab/'+id+'/'+row.step},body});
  const result=await res.json().catch(()=>null);
  if(!res.ok)detail=mailProblem(res.status,result);
  else if(!result?.id)detail='Resend returned no message ID. Check Resend logs.';
  else{
   const accepted='Accepted by Resend · '+String(result.id).replace(/[^a-zA-Z0-9-]/g,'').slice(0,64);
   await db.batch([db.prepare("UPDATE reminders SET step=step+1,sent=unixepoch(),retry=0,attempts=0,state=CASE WHEN step=2 THEN 'Finished' ELSE state END WHERE id=? AND state='Pending' AND step=?").bind(id,row.step),record(accepted)]);
   return true;
  }
 }catch(error){
  detail=error.name==='TimeoutError'?'Resend timed out. Check Resend logs.':'Send status unknown. Check Resend logs before retrying.';
 }
 await db.batch([db.prepare("UPDATE reminders SET state=CASE WHEN attempts>=3 THEN 'Failed' ELSE state END WHERE id=? AND state='Pending' AND step=?").bind(id,row.step),record(detail)]);
 return detail;
}
export async function tick(e){
 const db=e.DB;
 await db.batch(["DELETE FROM reminder_delivery WHERE updated<unixepoch()-2592000","DELETE FROM email_signups WHERE consent<=unixepoch()-2592000","UPDATE reminders SET state='Expired' WHERE state='Pending' AND seen<=unixepoch()-259200",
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
  if(uuid(b?.id)||(typeof b?.id==='string'&&/^[a-f0-9]{32}$/.test(b.id))){
   const result=await deliver(e,b.id,true);
   return result===true?json({ok:true}):json({error:result},409);
  }
  return json({error:'No email confirmed. Check configuration, send limit and reminder status.'},409);
 }
 if(req.method!=='GET')return bad();
 const days=[1,7,30].includes(+new URL(req.url).searchParams.get('days'))?+new URL(req.url).searchParams.get('days'):30;
 const {results}=await db.prepare(`SELECT id,email,customer,city,items,seen,step,state,sent,attempts,retry,
 (SELECT detail FROM reminder_delivery WHERE reminder=reminders.id) AS detail,
 ((${eligible} AND step=0) OR (${retryFirst})) AS manual FROM reminders WHERE seen<=unixepoch()-1800 AND seen>=unixepoch()-? AND email<>'' ORDER BY seen DESC LIMIT 100`).bind(days*86400).all();
 const signups=await db.prepare("SELECT email,max(consent) AS joined FROM email_signups WHERE consent>unixepoch()-2592000 GROUP BY recipient ORDER BY joined DESC LIMIT 100").all();
 return json({ready:ready(e),enabled:await enabled(e),rows:results,signups:signups.results});
}

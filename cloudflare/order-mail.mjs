const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function message(row,from){
 const delivered=row.kind==='Delivered';
 const number=row.number.replace(/[\r\n]/g,' ').slice(0,90);
 const subject='Mehrab Essentials · Order '+number+' '+row.kind.toLowerCase();
 const title=delivered?'Your order has been delivered.':'Your order is confirmed.';
 const copy=delivered?'Thank you for choosing Mehrab. If your parcel hasn’t arrived, please contact us through our website.':'We’re preparing your order. You can follow its progress using the link below.';
 const total='Rs '+row.total.toLocaleString('en-PK');
 const url='https://mehrabessentials.com/'+(/^[a-zA-Z0-9_-]{32}$/.test(row.tracking)?'track/'+row.tracking:'');
 const label=url.endsWith('/')?'Visit Mehrab':'View order';
 return JSON.stringify({from,to:[row.recipient],subject,
  text:['MEHRAB ESSENTIALS',title,'Order '+number,'Status · '+row.kind,'Order total · '+total,copy,label+' '+url].join('\n\n'),
  html:`<div style="background:#f6f5f0;padding:24px 12px"><div style="max-width:480px;margin:auto;background:white;color:#152720;font:16px/1.6 Arial;padding:30px"><div style="letter-spacing:5px;font:18px Georgia">M E H R A B</div><h1 style="font:32px/1.2 Georgia">${title}</h1><p>${copy}</p><div style="border-block:1px solid #deded7;padding:18px 0">Order <b>${escape(number)}</b><br>Status · <b>${row.kind}</b><br>Order total · <b>${total}</b></div><p><a style="display:inline-block;background:#152720;color:white;padding:12px 22px;text-decoration:none" href="${url}">${label}</a></p><small>Mehrab Essentials · Order updates</small></div></div>`});
}
async function send(env,job){
 const db=env.DB;
 const row=await db.prepare(`UPDATE order_mail SET due=unixepoch()+300,attempts=attempts+1
 WHERE order_id=? AND kind=? AND state='Queued' AND due<=unixepoch() AND attempts<4
 AND created>unixepoch()-82800 RETURNING *`).bind(job.order_id,job.kind).first();
 if(!row)return;
 let state='Queued',detail='Resend request unconfirmed';
 const from=env.RECOVERY_FROM?.trim(),key=env.RESEND_API_KEY?.trim();
 if(!from||!key)detail='Check RECOVERY_FROM and RESEND_API_KEY';
 else if(!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(row.recipient)){
  state='Failed';detail='Invalid email address';
 }else{
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.order_id));
  const id=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  if(!await db.prepare("SELECT 1 FROM order_mail WHERE order_id=? AND kind=? AND state='Queued'").bind(job.order_id,job.kind).first())return;
  try{
   const res=await fetch('https://api.resend.com/emails',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','User-Agent':'MehrabEssentials/1.0','Idempotency-Key':'order/'+id+'/'+row.kind},
    body:message(row,from)});
   const data=await res.json().catch(()=>null);
   if(res.ok&&data?.id){
    state='Accepted by Resend';detail=String(data.id).replace(/[^a-zA-Z0-9-]/g,'').slice(0,64);
   }else detail='Resend HTTP '+res.status+(/^[a-z_]{2,48}$/.test(data?.name||'')?' · '+data.name:'');
  }catch{detail='Network error or timeout. Check Resend logs.'}
 }
 if(state==='Queued'&&row.attempts>=4)state='Failed';
 await db.prepare(`UPDATE order_mail SET state=?,detail=?,recipient=CASE WHEN ?='Queued' THEN recipient ELSE '' END,
 tracking=CASE WHEN ?='Queued' THEN tracking ELSE '' END WHERE order_id=? AND kind=? AND state='Queued'`)
 .bind(state,detail,state,state,row.order_id,row.kind).run();
}
export async function sendOrders(env){
 const db=env.DB;
 await db.prepare("UPDATE order_mail SET state='Failed',detail='Retry window expired',recipient='',tracking='' WHERE state='Queued' AND due<=unixepoch() AND (attempts>=4 OR created<=unixepoch()-82800)").run();
 const {results}=await db.prepare("SELECT order_id,kind FROM order_mail WHERE state='Queued' AND due<=unixepoch() ORDER BY due LIMIT 5").all();
 for(const job of results)await send(env,job);
}

const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function message(row,from){
 if(row.kind==='Welcome'){
  const shop='https://mehrabessentials.com/shop';
  const stop='https://mehrabessentials.com/checkout/unsubscribe/'+row.number;
  const subject='Welcome to Mehrab Essentials';
  const copy='Thank you for signing up. We’ll share new arrivals, occasional offers and reminders about pieces you leave in your bag.';
  return JSON.stringify({from,to:[row.recipient],subject,
   text:[subject,copy,'Explore the collection '+shop,'Unsubscribe '+stop].join('\n\n'),
   html:`<div style="max-width:500px;margin:auto;padding:32px;background:#f7f5ef;color:#162b25;font:16px/1.6 Arial"><small>MEHRAB ESSENTIALS</small><h1 style="font:32px Georgia">Welcome to Mehrab.</h1><p>${copy}</p><p>Discover our ready-to-wear shalwar kameez or choose unstitched fabric for your own tailor.</p><p><a style="background:#162b25;color:white;padding:12px 18px;display:inline-block" href="${shop}">Explore the collection</a></p><small><a href="${stop}">Unsubscribe from marketing emails</a></small></div>`});
 }
 const delivered=row.kind==='Delivered';
 const number=row.number.replace(/[\r\n]/g,' ').slice(0,90);
 const subject='Mehrab Essentials · Order '+number+' '+row.kind.toLowerCase();
 const title=delivered?'Your order has been delivered.':'Your order is confirmed.';
 const copy=delivered?'Thank you for choosing Mehrab. If your parcel hasn’t arrived, please contact us through our website.':'We’re preparing your order. You can follow its progress using the link below.';
 const total='Rs '+row.total.toLocaleString('en-PK');
 if(row.kind==='New order'||row.kind==='Received'){
  const data=JSON.parse(row.tracking);
  const items=Array.isArray(data)?data:data.items;
  const count=items.reduce((sum,item)=>sum+item.qty,0);
  const lines=items.map(i=>[i.name||i.slug,i.display_size||i.size,'× '+i.qty,'Rs '+(i.price*i.qty).toLocaleString('en-PK')].filter(Boolean).join(' · '));
  if(row.kind==='Received'){
   const link='https://mehrabessentials.com/track/'+encodeURIComponent(data.token);
   const fee=data.fee?'Rs '+data.fee.toLocaleString('en-PK'):'Free';
   const title='We’ve received your order';
   const copy='Thank you for choosing Mehrab. We’ll send another update when your order is confirmed.';
   return JSON.stringify({from,to:[row.recipient],subject:'Order received · '+number+' · Mehrab Essentials',
    text:['MEHRAB ESSENTIALS',title,number,copy,...lines,'Delivery · '+fee,'Cash on delivery · '+total,'Track your order '+link].join('\n'),
    html:`<div style="max-width:500px;margin:auto;padding:30px;color:#162b25;font:16px/1.6 Arial"><small>MEHRAB ESSENTIALS</small><h1 style="font:30px Georgia">${title}</h1><b>${escape(number)}</b><p>${copy}</p>${lines.map(line=>'<p>'+escape(line)+'</p>').join('')}<p>Delivery · ${fee}<br>Cash on delivery · <b>${total}</b></p><a style="display:inline-block;background:#162b25;color:white;padding:12px 18px" href="${link}">Track your order</a></div>`});
  }
  const admin='https://mehrabessentials.com/admin#orders';
  const title='New order '+number+' · '+total+' · '+count+(count===1?' item':' items');
  const money=n=>'Rs '+n.toLocaleString('en-PK');
  const sections=[];
  // Older jobs contain only the original line array.
  if(!Array.isArray(data)){
   const placed=new Date(data.created).toLocaleString('en-GB',{timeZone:'Asia/Karachi',dateStyle:'medium',timeStyle:'short'});
   sections.push(['Customer',[
    'Name · '+data.customer,'Phone · '+data.phone,'Email · '+(data.email||'Not provided'),
    'Address · '+data.address,'City · '+data.city
   ]],['Order details',['Placed · '+placed+' PKT','Payment method · Cash on delivery']]);
  }
  sections.push(['Items ('+count+')',lines.map((line,index)=>{
   const values=items[index].measurements;
   return values?line+' — Finished measurements (inches) · '+Object.entries(values).map(([key,n])=>key+' '+n).join(' · '):line;
  })]);
  const summary=[];
  if(!Array.isArray(data)){
   const discount=items.reduce((sum,i)=>sum+((i.original_price??i.price)-i.price)*i.qty,0);
   if(discount>0)summary.push('List price · '+money(data.subtotal+discount),'Discount · −'+money(discount));
   summary.push('Subtotal · '+money(data.subtotal),'Delivery · '+(data.fee?money(data.fee):'Free'));
  }
  summary.push('Order total · '+total);
  sections.push(['Summary',summary]);
  return JSON.stringify({from,to:['mehrabessentials@gmail.com'],subject:title,
   text:['MEHRAB ESSENTIALS',title,...sections.map(([heading,rows])=>[heading,...rows].join('\n')),'Open orders '+admin].join('\n\n'),
   html:`<div style="max-width:520px;margin:auto;padding:24px;font:16px/1.6 Arial;color:#142720;overflow-wrap:anywhere">
    <small>MEHRAB ESSENTIALS</small><h1 style="font:26px Georgia">New order · ${escape(number)}</h1>
    ${sections.map(([heading,rows])=>`<div style="border-top:1px solid #deded7;padding:14px 0">
     <strong>${heading}</strong>${rows.map(line=>'<p style="margin:6px 0">'+escape(line)+'</p>').join('')}</div>`).join('')}
    <a href="${admin}" style="display:inline-block;padding:12px 20px;background:#162b25;color:#fff">Open orders</a></div>`});
 }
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
 if(row.kind==='Welcome'||row.kind==='Received'){
  const eligible=row.kind==='Welcome'
   ?await db.prepare(`SELECT 1 FROM email_signups WHERE recipient=? AND consent>unixepoch()-2592000
     AND recipient NOT IN (SELECT recipient FROM reminder_stop) AND EXISTS(SELECT 1 FROM reminder_settings WHERE id=1 AND enabled=1)`).bind(row.order_id.slice(8)).first()
   :await db.prepare("SELECT 1 FROM orders WHERE id=? AND trim(email)=? AND status NOT IN ('Cancelled','Delivered')").bind(row.order_id,row.recipient).first();
  if(!eligible){
   await db.prepare("UPDATE order_mail SET state='Stopped',recipient='',tracking='',detail='Signup or order no longer eligible' WHERE order_id=? AND kind=? AND state='Queued'").bind(row.order_id,row.kind).run();
   return;
  }
 }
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

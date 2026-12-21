import {fitOptions,selection} from './fit.mjs';
import {readJson,json,discount} from './checkout.mjs';
import {fingerprint} from './security.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const sources=['Direct','Instagram','Facebook','Google','WhatsApp','Other'];
const empty=()=>new Response(null,{status:204});
const day="date('now','+5 hours')";
export async function collect(request,env){
  const db=env.DB;
  if(request.headers.get('Sec-GPC')==='1'||/bot|crawl|spider/i.test(request.headers.get('User-Agent')||''))return empty();
  const event=await readJson(request);
  if(!uuid(event?.visit)||!['view','cart','checkout','empty'].includes(event.stage))return empty();
  const {visit,bag,stage,version,items}=event;
  const ip=request.headers.get('CF-Connecting-IP');
  if(ip && env.TURNSTILE_SECRET){
    const key='metrics:'+await fingerprint(env.TURNSTILE_SECRET,ip);
    const bucket=Math.floor(Date.now()/900000);
    const counter=await db.prepare(`INSERT INTO cloud_login_attempts(client,window,attempts)
      VALUES(?,?,1) ON CONFLICT(client) DO UPDATE SET attempts=CASE WHEN window=excluded.window THEN attempts+1 ELSE 1 END,
      window=excluded.window RETURNING attempts`).bind(key,bucket).first();
    if(counter.attempts>180)return empty();
  }
  if(stage==='view'){
    const source=sources.includes(event.source)?event.source:'Other';
    await db.prepare(`INSERT INTO shop_visits(day,visit,source,views,seen) VALUES(${day},?,?,1,unixepoch())
      ON CONFLICT(day,visit) DO UPDATE SET views=views+1,seen=unixepoch()`).bind(visit,source).run();
    if(event.geo===true){
      const cf=request.cf||{};
      const country=/^[A-Z]{2}$/.test(cf.country||'')&&!['XX','T1'].includes(cf.country)?cf.country:'';
      const place=v=>typeof v==='string'?v.trim().slice(0,96):'';
      await db.prepare('INSERT OR IGNORE INTO shop_locations(visit,country,region,city) VALUES(?,?,?,?)')
        .bind(visit,country,place(cf.region),place(cf.city)).run();
    }
    if(Math.random()<0.03) await prune(db);
    return empty();
  }
  if(!uuid(bag)||!Number.isSafeInteger(version)||Math.abs(version-Date.now())>86400000)return empty();
  const lines=[];
  let total=0;
  if(stage!=='empty'){
    if(!Array.isArray(items)||!items.length||items.length>30||items.some(i=>!i||
      typeof i.slug!=='string'||!/^[a-z0-9-]{1,160}$/.test(i.slug)||!Number.isInteger(i.qty)||i.qty<1||i.qty>20))return empty();
    const {results}=await db.prepare(`SELECT p.slug,p.name,p.price,p.sizes,coalesce(d.rate,
      (SELECT value FROM config WHERE key='store_discount'),0) rate FROM products p
      LEFT JOIN product_discounts d USING(slug) WHERE p.slug IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(items.map(i=>i.slug))).all();
    for(const i of items){
      const p=results.find(p=>p.slug===i.slug);
      if(!p)return empty();
      const sizes=JSON.parse(p.sizes);
      const size=selection({sizes,...fitOptions({...p,sharedFit:true},sizes)},i.size)?i.size:'';
      lines.push({name:p.name,qty:i.qty,size});
      total+=discount(p.price,Number(p.rate))*i.qty;
    }
  }
  await db.prepare(`INSERT INTO shop_bags(bag,visit,stage,seen,version,items,subtotal)
    VALUES(?,?,?,unixepoch(),?,?,?) ON CONFLICT(bag) DO UPDATE SET
    visit=excluded.visit,stage=CASE WHEN shop_bags.stage='checkout' AND excluded.stage='cart' THEN 'checkout' ELSE excluded.stage END,
    seen=unixepoch(),version=excluded.version,items=excluded.items,subtotal=excluded.subtotal
    WHERE shop_bags.stage NOT IN ('ordered','empty') AND excluded.version>shop_bags.version`)
    .bind(bag,visit,stage,version,JSON.stringify(lines),total).run();
  return empty();
}

// Only a successful checkout may mark a bag ordered. A late event cannot reopen it.
export async function complete(db,metrics){
  if(!uuid(metrics?.bag)||!uuid(metrics.visit))return;
  await db.prepare(`INSERT INTO shop_bags(bag,visit,stage,seen,version,items,subtotal)
    VALUES(?,?,'ordered',unixepoch(),0,'[]',0) ON CONFLICT(bag) DO UPDATE SET
    stage='ordered',visit=excluded.visit,seen=unixepoch(),items='[]',subtotal=0 WHERE shop_bags.stage!='ordered'`)
    .bind(metrics.bag,metrics.visit).run();
}
async function prune(db){
  await db.batch(['shop_bags','shop_visits'].map(table=>db.prepare(`DELETE FROM ${table} WHERE seen<unixepoch()-2592000`)).concat(
    db.prepare("DELETE FROM cloud_login_attempts WHERE client LIKE 'metrics:%' AND window<unixepoch()/900-1")));
}
export async function insights(request,db){
  const days=Number(new URL(request.url).searchParams.get('days')||7);
  if(![1,7,30].includes(days))return json({error:'Invalid range'},400);
  const start=`date(${day},'-${days-1} days')`;
  // One row per session, even across midnight or with multiple bags.
  const locations=db.prepare(`WITH v AS (
    SELECT visit,max(seen) last_seen FROM shop_visits WHERE day>=${start} GROUP BY visit
  ), b AS (
    SELECT visit,sum(stage='cart' AND seen<=unixepoch()-1800) carts,
    sum(stage='checkout' AND seen<=unixepoch()-1800) checkouts,max(stage='ordered') converted
    FROM shop_bags WHERE seen>=unixepoch(${start},'-5 hours') AND stage!='empty' GROUP BY visit
  ), ids AS (SELECT visit FROM v UNION SELECT visit FROM b)
  SELECT coalesce(l.country,'') country,coalesce(l.region,'') region,coalesce(l.city,'') city,
    count(v.last_seen) sessions,sum(coalesce(v.last_seen>=unixepoch()-300,0)) recent,
    sum(coalesce(b.carts,0)) carts,sum(coalesce(b.checkouts,0)) checkouts,
    sum(CASE WHEN v.last_seen IS NOT NULL THEN coalesce(b.converted,0) ELSE 0 END) converted
    FROM ids LEFT JOIN v USING(visit) LEFT JOIN b USING(visit)
    LEFT JOIN shop_locations l ON ids.visit=l.visit AND l.recorded>=unixepoch()-2592000
    GROUP BY 1,2,3 HAVING count(v.last_seen)+sum(coalesce(b.carts,0))+sum(coalesce(b.checkouts,0))>0 ORDER BY sessions DESC,city`);
  if(new URL(request.url).searchParams.get('locations')==='1')return json({locations:(await locations.all()).results});
  await prune(db);
  const bags=`FROM shop_bags WHERE seen>=unixepoch(${start},'-5 hours')`;
  const inactive='seen<=unixepoch()-1800';
  const [visits,daily,sources,totals,rows,geo]=await db.batch([
    db.prepare(`SELECT count(distinct visit) sessions,coalesce(sum(views),0) views,
      count(distinct CASE WHEN seen>=unixepoch()-300 THEN visit END) recent FROM shop_visits WHERE day>=${start}`),
    db.prepare(`SELECT day,count(*) sessions,sum(views) views FROM shop_visits WHERE day>=${start} GROUP BY day ORDER BY day DESC`),
    db.prepare(`SELECT source,count(distinct visit) sessions FROM shop_visits WHERE day>=${start} GROUP BY source ORDER BY sessions DESC`),
    db.prepare(`SELECT stage,count(*) n,sum(subtotal) amount ${bags} AND (stage='ordered' OR (stage IN ('cart','checkout') AND ${inactive})) GROUP BY stage`),
    db.prepare(`SELECT stage,seen,items,subtotal ${bags} AND stage IN ('cart','checkout') AND ${inactive} ORDER BY seen DESC LIMIT 100`),locations
  ]);
  return json({...visits.results[0],daily:daily.results,sources:sources.results,totals:totals.results,bags:rows.results,locations:geo.results});
}

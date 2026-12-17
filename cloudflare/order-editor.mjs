import {InputError, json, discount} from './checkout.mjs';

// Retain the record and all issued numbers for audit and checkout replay protection.
export const visibleOrder = `orders.id NOT IN (SELECT order_id FROM order_changes WHERE json_extract(changes,'$.action')='delete_order')`;

export const displayNumber = 'COALESCE((SELECT number FROM order_numbers WHERE order_id=orders.id ORDER BY seq DESC LIMIT 1),orders.id)';

export async function choices(db) {
  const {results} = await db.prepare(`SELECT p.slug,p.name,p.price,p.sizes,
    json_extract(d.data,'$.collectionSlugs') AS collections,
    COALESCE(pd.rate,(SELECT value FROM config WHERE key='store_discount'),0) AS rate
    FROM products p LEFT JOIN product_details d USING(slug)
    LEFT JOIN product_discounts pd USING(slug) WHERE p.available=1 ORDER BY p.name`).all();
  return results.map(({collections,sizes,rate,...p})=>({...p,rate:Number(rate),
    sizes:/unstitched/i.test(p.name) || JSON.parse(collections||'[]').includes('unstitched') ? [] : JSON.parse(sizes)}));
}

const contacts = {customer:150,phone:30,address:500,city:60,email:254};
const locked = ['Dispatched','Delivered','Cancelled'];
const statusFields = ['status','payment','paid','delivery_fee','courier','tracking_number','tentative_delivery_date','delivery_time'];
export async function saveOrder(db, input) {
  const stale = ()=>json({error:'Order changed. Refresh before editing.'},409);
  const before = await db.prepare(`SELECT id,${displayNumber} AS order_number, customer,phone,address,city,email,
    status,payment,paid,delivery_fee,courier,tracking_number,tentative_delivery_date,subtotal,lines,
    coalesce((SELECT json_extract(changes,'$.after.delivery_time') FROM order_changes
      WHERE order_id=orders.id ORDER BY id DESC LIMIT 1),'') AS delivery_time
    FROM orders WHERE id=? AND revision=? AND ${visibleOrder}`).bind(input.id,input.revision).first();
  if (!before) return stale();
  const after = {...before};
  for (const field of statusFields) after[field]=input[field]??before[field];
  for(const [field,max] of Object.entries(contacts)){
    if(input[field]===undefined || input[field]===before[field]) continue;
    if(typeof input[field]!=='string') throw new InputError('Invalid '+field);
    const v=input[field].trim();
    if(v.length>max || /[\x00-\x08\x0b-\x1f]/.test(v.replaceAll('\r','')) ||
      (['customer','address'].includes(field)&&!v) ||
      (field==='phone'&&(!/^\+?[\d ()-]+$/.test(v)||v.replace(/\D/g,'').length<6)) ||
      (field==='email'&&v&&!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(v))) throw new InputError('Check '+field+'.');
    after[field]=v;
  }
  if(input.order_number!==undefined && input.order_number!==before.order_number){
    const n=String(input.order_number??'').trim().toUpperCase();
    if(typeof input.order_number!=='string'|| !/^[A-Z0-9][A-Z0-9_/-]{0,49}$/.test(n)) throw new InputError('Enter a number or use Generate.');
    if(n!==before.order_number.toUpperCase()) after.order_number=n;
  }
  const items=input.items;
  const lines=JSON.parse(before.lines);
  if(items!==undefined){
    if(!Array.isArray(items)||!items.length||items.length!==lines.length||items.length>30||
      lines.some(l=>l.source_row!=null)) throw new InputError('Historical items cannot be repriced.');
    const products=new Map((await choices(db)).map(p=>[p.slug,p]));
    const updated=items.map((item,i)=>{
      const old=lines[i], p=products.get(item?.slug);
      if(!p||!(p.sizes.length?p.sizes:['']).includes(item.size)||!Number.isInteger(item.qty)||item.qty<1||item.qty>20||
         !Number.isInteger(item.rate)||item.rate<0||item.rate>10000) throw new InputError('Check product, size, quantity and discount.');
      const price=old.slug===p.slug ? old.original_price??old.price : p.price;
      if(price!==item.base) throw new InputError('Price changed. Refresh and check the order.');
      return {slug:p.slug,name:p.name,size:item.size,qty:item.qty,original_price:price,discount_rate:item.rate,price:discount(price,item.rate)};
    });
    after.lines=JSON.stringify(updated);
    after.subtotal=updated.reduce((s,l)=>s+l.price*l.qty,0);
    if(input.expected!==after.subtotal+after.delivery_fee) throw new InputError('Review the updated total.');
  }
  if(locked.includes(before.status) && (Object.keys(contacts).some(k=>after[k]!==before[k])||
      after.delivery_fee!==before.delivery_fee||items!==undefined))
    throw new InputError('Only number and fulfillment updates are allowed on closed or dispatched orders.');
  if(after.lines!==before.lines && after.status==='Cancelled') throw new InputError('Cancel separately from item changes.');
  const guard=[input.id,input.revision];
  const batch=[];
  if(after.order_number!==before.order_number) batch.push(db.prepare(
    'INSERT INTO order_numbers(number,order_id) SELECT ?,id FROM orders WHERE id=? AND revision=?'
  ).bind(after.order_number,...guard));
  batch.push(db.prepare('INSERT INTO order_changes(order_id,changes) SELECT id,? FROM orders WHERE id=? AND revision=?')
    .bind(JSON.stringify({before,after}),...guard));
  if(after.lines!==before.lines) batch.push(db.prepare('UPDATE orders SET lines=?,subtotal=? WHERE id=? AND revision=?')
    .bind(after.lines,after.subtotal,...guard));
  const fields=[...Object.keys(contacts),...statusFields.filter(k=>k!=='delivery_time')];
  batch.push(db.prepare('UPDATE orders SET '+fields.map(k=>k+'=?').join(',')+',revision=revision+1 WHERE id=? AND revision=?')
    .bind(...fields.map(k=>after[k]),...guard));
  try {
    const result=await db.batch(batch);
    return result.at(-1).meta.changes ? json({saved:true,order_number:after.order_number}) : stale();
  } catch(e) {
    if(/number_taken|order_numbers.number/.test(String(e))) return json({error:'Order number already used. Generate another number.'},409);
    if(/mehrab_insufficient_stock|missing_stock_mapping/.test(String(e))) return json({error:'Insufficient stock or missing stock mapping. Nothing saved.'},409);
    throw e;
  }
}

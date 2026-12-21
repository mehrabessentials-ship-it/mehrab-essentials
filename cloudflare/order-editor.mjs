import {fitStock,fitOptions,selection,measuredFit} from './fit.mjs';
import {InputError, json, discount} from './checkout.mjs';

// Retain the record and all issued numbers for audit and checkout replay protection.
export const visibleOrder = `orders.id NOT IN (SELECT order_id FROM order_changes WHERE json_extract(changes,'$.action')='delete_order')`;

export const displayNumber = 'COALESCE((SELECT number FROM order_numbers WHERE order_id=orders.id ORDER BY seq DESC LIMIT 1),orders.id)';

export async function choices(db) {
  const {results} = await db.prepare(`SELECT p.slug,p.name,p.price,p.sizes,${fitStock},
    (SELECT sp.quantity*4 FROM stock s JOIN stock_pools sp ON sp.name=s.pool
      WHERE s.slug=p.slug AND s.size='-') AS free_m,
    json_extract(d.data,'$.collectionSlugs') AS collections,
    COALESCE(pd.rate,(SELECT value FROM config WHERE key='store_discount'),0) AS rate
    FROM products p LEFT JOIN product_details d USING(slug)
    LEFT JOIN product_discounts pd USING(slug) WHERE p.available=1 ORDER BY p.name`).all();
  return results.map(({collections,sizes,rate,...p})=>({...p,...fitOptions(p,JSON.parse(collections||"[]").includes("unstitched")?[]:JSON.parse(sizes)),rate:Number(rate),
    fabric:/unstitched/i.test(p.name)||JSON.parse(collections||'[]').includes('unstitched'),
    sizes:/unstitched/i.test(p.name) || JSON.parse(collections||'[]').includes('unstitched') ? [] : JSON.parse(sizes)}));
}

const contacts = {customer:150,phone:30,address:500,city:60,email:254};
const locked = ['Dispatched','Delivered','Cancelled'];
const statusFields = ['status','payment','paid','delivery_fee','courier','tracking_number','tentative_delivery_date','delivery_time'];
export async function saveOrder(db, input) {
  const stale = ()=>json({error:'Order changed. Refresh before editing.'},409);
  const creating=input.create===true;
  if(creating && (!/^MEH-[A-F0-9]{12}$/.test(input.order_number)||typeof input.order_number!=='string'||input.status!=='New'||typeof input.customer!=='string'||!input.customer.trim()||!input.items?.length||input.items.length>30))
    throw new InputError('Generate a number, enter a customer and save as New.');
  const before = creating ? {id:input.order_number,order_number:input.order_number,customer:'',phone:'',address:'',city:'',email:'',status:'New',lines:'[]'} : await db.prepare(`SELECT id,${displayNumber} AS order_number, customer,phone,address,city,email,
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
  if(creating&&!Array.isArray(items))throw new InputError('Choose fabric.');
  if(items!==undefined){
    if(!Array.isArray(items)||!items.length||items.length>30||
      lines.some(l=>l.source_row!=null)) throw new InputError('Historical items cannot be repriced.');
    const products=new Map((await choices(db)).map(p=>[p.slug,p]));
    const used=new Set();
    const updated=items.map((item,i)=>{
      const idx=creating?-1:item?.originalIndex??i;
      if(!Number.isInteger(idx)||idx< -1||idx>=lines.length||(idx>=0&&used.has(idx))) throw new InputError('Refresh the order items.');
      used.add(idx);
      const old=lines[idx]||{}, p=products.get(item?.slug);
      if(idx===-1&&!p?.fabric) throw new InputError('Choose an unstitched fabric.');
      const fit=p&&measuredFit(selection(p,item.size),item.measurements);
      if(!fit||!Number.isInteger(item.qty)||item.qty<1||item.qty>20||
         !Number.isInteger(item.rate)||item.rate<0||item.rate>10000) throw new InputError('Check product, size, quantity and discount.');
      const price=old.slug===p.slug ? old.suit_price??old.original_price??old.price : p.price;
      if(creating && (!p.fabric || item.rate!==p.rate)) throw new InputError('Refresh to use the active fabric discount.');
      if(item.meters!=null){
        const m=item.meters;
        if(!p.fabric||typeof m!=='number'||!Number.isInteger(m*2)||m<0.5||m>80||item.qty!==1)
          throw new InputError('Choose 0.5 to 80 metres in half-metre steps.');
        if(price!==item.base) throw new InputError('Price changed. Refresh.');
        const list=Math.round(price*m*25)/100;
        const final=item.override??Math.round(price*m*25*(10000-item.rate)/10000)/100;
        if(!Number.isFinite(final)||final<0||final>list||Math.abs(final*100-Math.round(final*100))>0.000001)
          throw new InputError('Enter a final amount from zero to the list price, with up to two decimals.');
        if(item.note!=null&&(typeof item.note!=='string'||item.note.length>120)) throw new InputError('Check fabric note.');
        return {slug:p.slug,name:p.name,size:'',qty:1,note:item.note||'',meters:m,suit_price:price,original_price:list,discount_rate:item.rate,override:item.override??null,price:final};
      }
      if(price!==item.base) throw new InputError('Price changed. Refresh and check the order.');
      return {slug:p.slug,name:p.name,...fit,qty:item.qty,original_price:price,discount_rate:item.rate,price:discount(price,item.rate)};
    });
    if(lines.some((l,i)=>!used.has(i)&&!products.get(l.slug)?.fabric))
      throw new InputError('Only fabric can be removed.');
    after.lines=JSON.stringify(updated);
    after.subtotal=updated.reduce((s,l)=>s+Math.round(l.price*100)*l.qty,0)/100;
    if(updated.some(l=>l.meters)&&!(await db.prepare("SELECT 1 FROM sqlite_master WHERE name='reserve_order_stock' AND sql LIKE '%$.meters%'").first())) throw new InputError('Apply fabric.sql first.');
    if(input.expected!==after.subtotal+after.delivery_fee) throw new InputError('Review the updated total.');
  }
  if(locked.includes(before.status) && (Object.keys(contacts).some(k=>after[k]!==before[k])||
      after.delivery_fee!==before.delivery_fee||items!==undefined))
    throw new InputError('Only number and fulfillment updates are allowed on closed or dispatched orders.');
  if(after.lines!==before.lines && after.status==='Cancelled') throw new InputError('Cancel separately from item changes.');
  if(creating){
    const id=after.id;
    try{
      await db.prepare(`INSERT INTO orders(id,request_id,created,customer,phone,address,city,email,lines,subtotal,initial_fee,delivery_fee,paid,payment,tracking_token)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id,'manual:'+id,new Date().toISOString(),after.customer,after.phone,after.address,after.city,after.email,after.lines,after.subtotal,after.delivery_fee,after.delivery_fee,after.paid,after.payment,crypto.randomUUID().replaceAll('-','')).run();
      return json({saved:true,id});
    }catch(e){
      if(/number_taken|orders.id|orders.request_id/.test(String(e)))return json({error:'Number already saved. Refresh orders.'},409);
      if(/mehrab_insufficient_stock|missing_stock_mapping/.test(String(e)))return json({error:'Insufficient fabric or missing stock mapping.'},409);
      throw e;
    }
  }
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

import {InputError,json,readJson} from './checkout.mjs';

export const reviewKey=slug=>slug.replace(/-(sherwani-collar|shirt-collar|round-neck)-shalwar-kameez$/,'').replace(/^mehrab-(formal|classic|essential)-/,'mehrab-');
const validToken=t=>/^[A-Za-z0-9_-]{32}$/.test(t);
const validSlug=s=>typeof s==='string'&&/^[a-z0-9-]{1,160}$/.test(s);
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const stars=n=>'★'.repeat(n)+'☆'.repeat(5-n);
const displayDate=d=>new Date(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Karachi'});
const privateHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"};

async function orderFor(db,code){
  if(!validToken(code))return null;
  return db.prepare('SELECT id,status,lines FROM orders WHERE tracking_token=?').bind(code).first();
}
async function eligible(db,order){
  if(!order||order.status!=='Delivered')return [];
  const lines=JSON.parse(order.lines);
  const slugs=[...new Set(lines.map(x=>x.slug).filter(validSlug))];
  if(!slugs.length)return [];
  const {results}=await db.prepare('SELECT slug,name FROM products WHERE slug IN ('+slugs.map(()=>'?').join(',')+')').bind(...slugs).all();
  const unique=new Map();
  for(const p of results)if(!unique.has(reviewKey(p.slug)))unique.set(reviewKey(p.slug),p);
  return [...unique.values()];
}
function privatePage(content,status=200){
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Review your order · Mehrab Essentials</title>
<link rel="stylesheet" href="/reviews.css"><script defer src="/reviews.js"></script></head><body class="review-private"><main><a href="/"><img src="/media/mehrab-logo.png" alt="Mehrab Essentials home" width="76" height="76"></a><h1>Review your order</h1>${content}<p><a href="/">Return to store</a></p></main></body></html>`,{status,headers:privateHeaders});
}
export async function orderReviews(request,db,code){
  const order=await orderFor(db,code);
  if(!order)return request.method==='GET'?privatePage('<p>This private review link was not found.</p>',404):json({error:'Order not found.'},404);
  if(order.status!=='Delivered')return request.method==='GET'?privatePage('<p>Reviews are available once your order has been delivered.</p>',403):json({error:'Reviews are available after delivery.'},403);
  const products=await eligible(db,order);
  if(request.method==='GET'){
    const {results}=await db.prepare('SELECT product_key,status FROM product_reviews WHERE order_id=?').bind(order.id).all();
    const statuses=new Map(results.map(x=>[x.product_key,x.status]));
    return privatePage(products.length?'<p>Share an honest review of your purchase. Both positive and negative feedback is welcome.</p>'+products.map(p=>{
      const status=statuses.get(reviewKey(p.slug));
      return '<section class="review-form-card"><h2>'+esc(p.name)+'</h2>'+(status?'<p>'+esc(status==='pending'?'Review submitted; awaiting moderation.':status==='approved'?'Review published.':'Review not published.')+'</p>':
        '<form class="review-form" data-slug="'+esc(p.slug)+'"><label>Rating<select name="rating" required><option value="">Choose a rating</option><option value="5">5 — Excellent</option><option value="4">4 — Good</option><option value="3">3 — Average</option><option value="2">2 — Poor</option><option value="1">1 — Very poor</option></select></label><label>Public display name<input name="author" required maxlength="60" autocomplete="off" placeholder="First name or nickname"></label><label>Your review<textarea name="body" required minlength="5" maxlength="1000" rows="4" placeholder="Tell us about the quality, fit or fabric."></textarea></label><label class="review-consent"><input type="checkbox" name="consent" required> I agree to publish the display name, rating and review on the product page after moderation. Do not include contact or order details.</label><button type="submit">Submit review</button><p class="review-result" role="status"></p></form>')+'</section>';
    }).join(''):'<p>No current catalog items are available for review on this order.</p>');
  }
  if(request.method!=='POST')return json({error:'Method not allowed.'},405);
  if(request.headers.get('Origin')!==new URL(request.url).origin)return json({error:'Open the review page before submitting.'},403);
  const {slug,author,body,rating,consent}=await readJson(request);
  if(!validSlug(slug)||typeof author!=='string'||typeof body!=='string'||!Number.isInteger(rating)||rating<1||rating>5||consent!==true||
    author.trim().length<1||author.trim().length>60||body.trim().length<5||body.trim().length>1000)throw new InputError('Enter your display name, 1–5 rating, review and consent.');
  const item=products.find(p=>p.slug===slug);
  if(!item)return json({error:'This product is not eligible for review on this order.'},403);
  // Prevent duplicate/racing submissions and recheck Delivered status atomically.
  const result=await db.prepare(`INSERT INTO product_reviews(order_id,product_key,product_slug,product_name,author,rating,body)
    SELECT id,?,?,?,?,?,? FROM orders WHERE id=? AND status='Delivered'
    ON CONFLICT(order_id,product_key) DO NOTHING`).bind(reviewKey(item.slug),item.slug,item.name,author.trim(),rating,body.trim(),order.id).run();
  return result.meta.changes?json({submitted:true},201):json({error:'A review for this product has already been submitted, or delivery status changed.'},409);
}
export async function publicReviews(db,slug){
  // Approval is about authenticity/safety, never score. Hide reviews of cancelled orders.
  const key=reviewKey(slug);
  const base=" FROM product_reviews r JOIN orders o ON o.id=r.order_id WHERE r.product_key=? AND r.status='approved' AND o.status='Delivered'";
  try {
    const [summary,{results}]=await Promise.all([
      db.prepare('SELECT COUNT(*) AS count, AVG(r.rating) AS average'+base).bind(key).first(),
      db.prepare('SELECT r.author,r.rating,r.body,r.created_at'+base+' ORDER BY r.created_at DESC,r.id DESC LIMIT 30').bind(key).all()
    ]);
    return {count:Number(summary?.count||0),average:Number(summary?.average||0),reviews:results};
  } catch(error){
    // Keep existing product pages usable if migration is not applied yet; do not emit false ratings.
    console.warn('Product reviews unavailable',String(error).slice(0,100));
    return {count:0,average:0,reviews:[],unavailable:true};
  }
}
export function reviewSchema(data){
  if(!data.count)return {};
  return {aggregateRating:{'@type':'AggregateRating',ratingValue:Number(data.average.toFixed(2)),reviewCount:data.count,bestRating:5,worstRating:1},
    review:data.reviews.map(r=>({'@type':'Review',author:{'@type':'Person',name:r.author},datePublished:r.created_at.slice(0,10),reviewBody:r.body,reviewRating:{'@type':'Rating',ratingValue:r.rating,bestRating:5,worstRating:1}}))};
}
export function reviewsHtml(data){
  const summary=data.count?'<div class="reviews-summary"><span aria-hidden="true" class="review-stars">'+stars(Math.round(data.average))+'</span><strong>'+data.average.toFixed(2)+' / 5</strong> · '+data.count+' verified purchase review'+(data.count===1?'':'s')+'</div>':'<p>No customer reviews yet.</p>';
  return '<section id="customer-reviews" class="product-reviews"><h2>Customer reviews</h2>'+summary+
    (data.unavailable?'<p>Reviews are temporarily unavailable.</p>':'')+
    data.reviews.map(r=>'<article class="review-entry"><div><span class="review-stars" aria-hidden="true">'+stars(r.rating)+'</span> <span class="review-score">'+r.rating+' / 5</span></div><strong>'+esc(r.author)+'</strong> <small>Verified purchase · '+esc(displayDate(r.created_at))+'</small><p>'+esc(r.body)+'</p></article>').join('')+
    (data.count>data.reviews.length?'<p>Showing the latest '+data.reviews.length+' reviews.</p>':'')+
    '<p class="review-help">Purchased this item? Open your private order tracking link after delivery to leave a review.</p></section>';
}
export async function reviewsAdmin(request,db){
  if(request.method==='GET'){
    const u=new URL(request.url),status=u.searchParams.get('status')||'pending';
    if(!['pending','approved','rejected','all'].includes(status))throw new InputError('Choose a valid review status.');
    const page=Number(u.searchParams.get('page')||0);
    if(!Number.isInteger(page)||page<0||page>10000)throw new InputError('Invalid page.');
    const filter=status==='all'?'':' WHERE status=?';
    const args=status==='all'?[]:[status];
    const {results}=await db.prepare('SELECT id,product_name,author,rating,body,status,created_at,moderated_at FROM product_reviews'+filter+' ORDER BY created_at DESC,id DESC LIMIT 51 OFFSET ?').bind(...args,page*50).all();
    return json({reviews:results.slice(0,50),more:results.length>50});
  }
  if(request.method!=='POST')return json({error:'Method not allowed.'},405);
  const {id,status}=await readJson(request);
  if(!Number.isSafeInteger(id)||id<1||!['approved','rejected','pending'].includes(status))throw new InputError('Select a valid review and action.');
  const r=await db.prepare("UPDATE product_reviews SET status=?,moderated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?").bind(status,id).run();
  return r.meta.changes?json({saved:true}):json({error:'Review not found.'},404);
}

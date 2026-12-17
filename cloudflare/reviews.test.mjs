import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {merchantShipping,merchantReturnPolicy,shippingCopy} from './merchant-data.mjs';
import {orderReviews,publicReviews,reviewSchema,reviewsHtml,reviewsAdmin} from './reviews.mjs';
import {orderPage} from './order-page.mjs';
import {storefront,indexing} from './seo.mjs';

const live='https://mehrabessentials.com';
const a='mehrab-c16-ink-blue-sherwani-collar-shalwar-kameez';
const b='mehrab-c16-ink-blue-round-neck-shalwar-kameez';
const u='mehrab-c16-ink-blue-unstitched-shalwar-kameez';
const code='A'.repeat(32),notDelivered='B'.repeat(32);
const catalog=[
 {slug:a,name:'Ink Blue Sherwani Collar Shalwar Kameez',price:4750,images:['media/test.webp'],inStock:true},
 {slug:b,name:'Ink Blue Round Neck Shalwar Kameez',price:4750,images:['media/test.webp'],inStock:true},
 {slug:u,name:'Ink Blue Unstitched Shalwar Kameez',price:3250,images:['media/test.webp'],inStock:true}
];
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE config(key TEXT PRIMARY KEY,value TEXT); CREATE TABLE products(slug TEXT PRIMARY KEY,name TEXT); CREATE TABLE orders(id TEXT PRIMARY KEY,status TEXT,lines TEXT,tracking_token TEXT UNIQUE);');
 const migration=readFileSync(new URL('./reviews.sql',import.meta.url),'utf8');
 sql.exec(migration);sql.exec(migration);
 for(const [key,value] of [['delivery_fee','250'],['city_fees','{"karachi":200,"lahore":350}'],['free_threshold','7000']])sql.prepare('INSERT INTO config VALUES (?,?)').run(key,value);
 for(const p of catalog)sql.prepare('INSERT INTO products VALUES(?,?)').run(p.slug,p.name);
 const lines=JSON.stringify([{slug:a},{slug:b}]);
 sql.prepare('INSERT INTO orders VALUES (?,?,?,?)').run('first','Delivered',lines,code);
 sql.prepare('INSERT INTO orders VALUES (?,?,?,?)').run('second','Confirmed',lines,notDelivered);
 function bind(query,args=[]){const stmt=sql.prepare(query);return {
   bind:(...a)=>bind(query,a),
   first:async()=>stmt.get(...args)||null,
   all:async()=>({results:stmt.all(...args)}),
   run:async()=>({meta:stmt.run(...args)})
 };}
 return {sql,db:{prepare:query=>bind(query)}};
}
const post=(path,payload,origin=live)=>new Request(live+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(payload)});
const author='<script>test</script>',body='A genuine review: <img src=x onerror=alert(1)>',payload={slug:a,author,body,rating:1,consent:true};
test('merchant fees and timing match checkout settings',async()=>{
 const {sql,db}=fixture();
 let shipping=await merchantShipping(db);
 const loose=shipping(3250,true),stitched=shipping(4750,false),free=shipping(7000,false);
 assert.deepEqual(loose.shippingRate,{'@type':'MonetaryAmount',currency:'PKR',maxValue:350});
 assert.equal(loose.shippingDestination.addressCountry,'PK');
 assert.equal(loose.deliveryTime.handlingTime.minValue,0);assert.equal(loose.deliveryTime.handlingTime.maxValue,1);
 assert.equal(stitched.deliveryTime.handlingTime.minValue,4);assert.equal(stitched.deliveryTime.handlingTime.maxValue,4);
 assert.equal(stitched.deliveryTime.transitTime.minValue,1);assert.equal(stitched.deliveryTime.transitTime.maxValue,5);
 assert.equal(free.shippingRate.value,0);
 assert.match(shippingCopy(loose),/same or next/);assert.match(shippingCopy(stitched),/4 working days/);
 sql.exec("UPDATE config SET value='{}' WHERE key='city_fees'");shipping=await merchantShipping(db);
 assert.equal(shipping(3250,true).shippingRate.value,250);
 assert.equal(merchantReturnPolicy(live).merchantReturnDays,7);
 assert.equal(merchantReturnPolicy(live,true).merchantReturnLink,live+'/returns');
 sql.close();
});
test('review is restricted to delivered purchased products; moderation and duplicate prevention',async()=>{
 const {sql,db}=fixture();
 const path='/review/'+code;
 const form=await orderReviews(new Request(live+path),db,code);
 assert.equal(form.status,200);assert.equal(form.headers.get('X-Robots-Tag'),'noindex, nofollow');
 assert.equal(form.headers.get('Referrer-Policy'),'no-referrer');
 const markup=await form.text();assert.equal((markup.match(/class="review-form"/g)||[]).length,1);
 const formSlug=markup.match(/data-slug="([^"]+)"/)[1];const valid={...payload,slug:formSlug};
 assert.equal((await orderReviews(new Request(live+'/review/fake'),db,'fake')).status,404);
 assert.equal((await orderReviews(new Request(live+'/review/'+notDelivered),db,notDelivered)).status,403);
 assert.equal((await orderReviews(post(path,{...valid,slug:u}),db,code)).status,403);
 assert.equal((await orderReviews(post(path,valid,'https://other.test'),db,code)).status,403);
 await assert.rejects(()=>orderReviews(post(path,{...valid,rating:6}),db,code));
 await assert.rejects(()=>orderReviews(post(path,{...valid,consent:false}),db,code));
 assert.deepEqual(reviewSchema(await publicReviews(db,a)),{});
 assert.equal((await orderReviews(post(path,valid),db,code)).status,201);
 assert.equal((await orderReviews(post(path,valid),db,code)).status,409);
 assert.equal((await publicReviews(db,b)).count,0);
 const pending=await (await reviewsAdmin(new Request(live+'/admin/reviews'),db)).json();
 assert.equal(pending.reviews.length,1);
 let id=pending.reviews[0].id;
 assert.equal((await reviewsAdmin(post('/admin/reviews',{id,status:'approved'}),db)).status,200);
 const ratings=await publicReviews(db,b);
 assert.equal(ratings.count,1);assert.equal(ratings.average,1);
 assert.equal(reviewSchema(ratings).aggregateRating.ratingValue,1);
 assert.equal(reviewSchema(ratings).review[0].reviewRating.ratingValue,1);
 assert.ok(!reviewsHtml(ratings).includes('<script>test</script>'));
 assert.match(reviewsHtml(ratings),/&lt;script&gt;test&lt;\/script&gt;/);
 assert.equal((await publicReviews(db,u)).count,0);
 const env={DB:db,ASSETS:{fetch:()=>new Response(readFileSync(new URL('../storefront/product.html',import.meta.url),'utf8'))}};
 const page=await storefront(new URL(live+'/products/ink-blue-shalwar-kameez'),env,async()=>({catalog}));
 const html=await page.text();assert.match(html,/1 verified purchase review/);
 const data=JSON.parse(html.match(/ld\+json">(.*?)<\/script>/)[1]);
 assert.equal(data.aggregateRating.reviewCount,1);
 assert.equal(data.offers.length,2);assert.equal(data.offers[0].shippingDetails.deliveryTime.handlingTime.maxValue,4);
 assert.equal(data.offers[0].hasMerchantReturnPolicy.merchantReturnDays,7);
 assert.ok(!html.includes('<script>test</script>'));
 const loose=await storefront(new URL(live+'/products/ink-blue-unstitched-shalwar-kameez'),env,async()=>({catalog}));
 const unstructured=JSON.parse((await loose.text()).match(/ld\+json">(.*?)<\/script>/)[1]);
 assert.equal(unstructured.offers[0].shippingDetails.deliveryTime.handlingTime.maxValue,1);
 assert.equal('review' in unstructured,false);assert.equal('aggregateRating' in unstructured,false);
 await reviewsAdmin(post('/admin/reviews',{id,status:'rejected'}),db);assert.equal((await publicReviews(db,a)).count,0);
 await reviewsAdmin(post('/admin/reviews',{id,status:'approved'}),db);
 sql.exec("UPDATE orders SET status='Cancelled' WHERE id='first'");assert.equal((await publicReviews(db,a)).count,0);
 sql.close();
});
test('tracking link appears only on delivery and private pages are noindex',async()=>{
 const order={id:'1',status:'Delivered',subtotal:4750,delivery_fee:250};
 assert.match(await orderPage(order,code,false).text(),/Review your purchase/);
 assert.doesNotMatch(await orderPage({...order,status:'Confirmed'},code,false).text(),/Review your purchase/);
 assert.match(indexing(new Request(live+'/review/'+code),new Response(),false).headers.get('X-Robots-Tag'),/noindex/);
});

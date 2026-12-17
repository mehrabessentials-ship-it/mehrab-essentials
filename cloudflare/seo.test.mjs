
import test from 'node:test';
import assert from 'node:assert/strict';
import {storefront,indexing} from './seo.mjs';
const live='https://mehrabessentials.com';
const preview='https://preview.workers.dev';
const env={
 DB:{prepare:sql=>({all:()=>({results:sql.includes('seo:')?[{key:'seo:google',value:JSON.stringify({ga:'G-1234567890',google:'test-token'})}]:[]}),bind:()=>({first:()=>({count:0,average:null}),all:()=>({results:[]})})})},
 ASSETS:{fetch:()=>new Response('<html><head><title>old</title></head><body>__PRODUCT_NAME__</body></html>')}
};
const catalog=['round-neck','sherwani-collar'].map(style=>({
 slug:`mehrab-c16-ink-blue-${style}-shalwar-kameez`,name:'Ink Blue Shalwar Kameez',images:['media/test.webp'],inStock:false,price:4133,originalPrice:4750
}));
async function get(path,base=live){
 const url=new URL(path,base);
 return indexing(new Request(url),await storefront(url,env,async()=>({catalog})),false);
}
test('only production receives Google IDs and allows indexing',async()=>{
 for(const base of [live,preview]){
   const result=await get('/',base);
   assert.equal(result.headers.has('X-Robots-Tag'),base===preview);
   const html=await result.text();
   for(const field of ['test-token','G-1234567890'])assert.equal(html.includes(field),base===live);
   assert.equal((await (await get('/robots.txt',base)).text()).includes('Sitemap:'),base===live);
 }
 for(const path of ['/admin','/checkout','/order-confirmed/abc','/track/abc']){
   assert.match(indexing(new Request(live+path),new Response(),true).headers.get('X-Robots-Tag'),/noindex/);
 }
});
test('one canonical URL per suit and offers reflect stock and price',async()=>{
 const path='/products/ink-blue-shalwar-kameez';
 const xml=await (await get('/sitemap.xml')).text();
 assert.equal(xml.split(path).length,2);
 for(const p of catalog)assert.equal((await get('/products/'+p.slug)).headers.get('Location'),live+path);
 const s=await (await get(path)).text();
 assert.ok(s.includes(live+path));
 const data=JSON.parse(s.match(/ld\+json">(.*?)<\/script>/)[1]);
 assert.equal(data.offers.length,2);
 assert.equal(data.offers[0].price,4133);
 assert.equal(data.offers[0].priceSpecification.price,4750);
 assert.match(data.offers[0].availability,/OutOfStock/);
 assert.equal((await get('/products/missing')).status,404);
});


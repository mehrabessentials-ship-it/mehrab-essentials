
import {feed} from './feed.mjs';
import {policy,retired} from './legacy.mjs';
import {pages} from './pages.mjs';
import {json,readJson,InputError} from './checkout.mjs';
import {merchantShipping,merchantReturnPolicy,shippingCopy} from './merchant-data.mjs';
import {publicReviews,reviewSchema,reviewsHtml} from './reviews.mjs';
const domain="https://mehrabessentials.com";
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const categories=['/shop','/collections/ready-to-wear','/collections/unstitched'];
const loose=p=>p.collectionSlugs?.includes("unstitched")||/unstitched/i.test(p.name);
const group=p=>p.slug.replace(/-(sherwani-collar|shirt-collar|round-neck)-shalwar-kameez$/,'').replace(/^mehrab-(formal|classic|essential)-/,'mehrab-');
export function productPath(slug){
 if(!slug.startsWith('mehrab-c16-'))return '/products/'+slug;
 return '/products/'+slug.slice('mehrab-c16-'.length).replace(/-(sherwani-collar|round-neck|shirt-collar)-shalwar-kameez$/, '-shalwar-kameez');
}
function groups(products){
 const map=new Map();
 for(const p of products){
   const key=group(p);
   if(!map.has(key))map.set(key,[]);
   map.get(key).push(p);
 }
 return [...map.values()].map(items=>{
   const p=items.find(x=>x.slug.endsWith('-sherwani-collar-shalwar-kameez'))||items.find(x=>x.inStock)||items[0];
   const title=p.name.replace(/^Mehrab /i,'').replace(/ (Sherwani Collar|Round Neck|Shirt Collar|Round Collar) /i,' ');
   const desc=[title+'.',p.fabric?p.fabric+'.':'',loose(p)?'Choose your fabric for tailoring.':'Check available sizes and styles.', 'Cash on delivery across Pakistan.'].filter(Boolean).join(' ');
   return {p,items,path:productPath(p.slug),title,desc};
 });
}
function defaults(path,g){
 const [title,desc]=g?[g.title,g.desc]:pages[path];
 return {path,title:title+' | Mehrab Essentials',desc};
}
export async function settings(db){
 const r=await db.prepare("SELECT key,value FROM config WHERE key LIKE 'seo:%'").all();
 return Object.fromEntries(r.results.map(x=>[x.key.slice(4),JSON.parse(x.value)]));
}
export async function seoAdmin(request,db){
 if(request.method==='GET'){
   const r=await db.prepare('SELECT p.slug,p.name,d.data FROM products p LEFT JOIN product_details d ON p.slug=d.slug WHERE p.available=1 ORDER BY p.slug').all();
   const all=groups(r.results.map(x=>({...JSON.parse(x.data||'{}'),slug:x.slug,name:x.name})));
   return json({fields:await settings(db),pages:[...Object.keys(pages).map(x=>defaults(x)),...all.map(g=>defaults(g.path,g))]});
 }
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 const {path,title,desc,ga,google,pixel}=await readJson(request)||{};
 if(pixel!==undefined&&(typeof pixel!=='string'||!/^(?:[0-9]{5,25})?$/.test(pixel)))throw new InputError('Check your Meta Pixel ID.');
 if([path,title,desc,ga,google].some(x=>typeof x!=='string')||!(Object.hasOwn(pages,path)||/^\/products\/[a-z0-9_-]+$/i.test(path))||title.length>100||desc.length>300||!/^(G-[A-Z0-9]{4,30})?$/.test(ga)||!/^[a-zA-Z0-9_-]{0,160}$/.test(google))throw new InputError('Check your SEO fields and Google IDs.');
 const save=(k,v)=>db.prepare("INSERT OR REPLACE INTO config(key,value) VALUES(?,?)").bind('seo:'+k,JSON.stringify(v));
 await db.batch([save(path,{title:title.trim(),desc:desc.trim()}),save('google',{ga,google,pixel:pixel??(await settings(db)).google?.pixel})]);
 return json({saved:true});
}
export function indexing(request,res,head){
 const u=new URL(request.url);
 const headers=new Headers(res.headers);
 if(u.origin!==domain||/^\/(admin|checkout|track|review|order-confirmed|cloud-admin|product\.html)(\/|\.|$)/.test(u.pathname)||res.status>=400)headers.set('X-Robots-Tag','noindex, nofollow');
 return new Response(head?null:res.body,{status:res.status,headers});
}


const image=(p,origin)=>new URL(p?.images?.[0]||'/media/campaign-stone.webp',origin).href;
function listing(path,all,origin){
 const selected=all.filter(({p})=>path==='/shop'||(path.endsWith('unstitched')?loose(p):!loose(p)&&!(/waist.?coat/i.test(p.name))));
 return `<section class="tiles">${selected.map(({path,p,title},i)=>`<a href="${esc(path)}"><img ${i>2?'loading="lazy"':''} src="${esc(image(p,origin))}" alt="${esc(title)}"><strong>${esc(title)}</strong><br>Rs ${Number(p.price).toLocaleString('en-US')}${p.inStock?'':' · Sold out'}</a>`).join('')}</section>`;
}
function shell(title,content){
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><style>
 .guide{width:min(92%,770px);margin:3rem auto;overflow-wrap:anywhere;line-height:1.7}
 .guide:has(.tiles){width:min(92%,1250px)}
 .guide h1{font-weight:300;letter-spacing:-.045em;font-size:clamp(36px,5vw,76px);line-height:1.08;margin:36px 0}
 .guide h2{font-weight:400;font-size:24px;margin:30px 0 8px}
 .guide p{margin:12px 0}.guide ul{padding-left:24px;list-style:disc}.guide a{text-decoration:underline}
 .guide nav{display:flex;flex-wrap:wrap;gap:20px;border-block:1px solid #ddd;padding:15px 0;font-size:14px}
 .guide .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,235px),1fr));gap:32px 20px;margin:32px 0}
 .tiles a{text-decoration:none;font-size:15px}.tiles img{width:100%;height:310px;object-fit:contain;display:block;margin-bottom:16px}
 </style></head><body><main class="guide"><a href="/"><img width="76" height="76" src="/media/mehrab-logo.png" alt="Mehrab Essentials home"></a>
 <nav><a href="/shop">Shop all</a><a href="/collections/ready-to-wear">Ready to wear</a><a href="/collections/unstitched">Unstitched</a><a href="/size-guide">Size guide</a></nav>
 <h1>${esc(title)}</h1>${content}<nav><a href="/">Home</a><a href="/shipping">Shipping</a><a href="/returns">Returns</a><a href="/contact">Contact</a><a href="/terms">Terms &amp; Conditions</a><a href="/privacy">Privacy Policy</a></nav></main></body></html>`;
}
const aliases={'/index.html':'/','/size-guide.html':'/size-guide','/collections':'/shop','/fabrics':categories[2],'/collections/wash-and-wear':'/shop','/collections/new-arrivals':'/shop','/collections/premium':'/shop','/collections/summer-heritage':'/shop'};
const html=(body,status=200)=>new Response(body,{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
export async function storefront(url,env,publicCatalog){
 const origin=url.origin;
 if(url.hostname==='www.mehrabessentials.com')return Response.redirect(domain+url.pathname+url.search,301);
 const redirect=path=>Response.redirect(origin+path+url.search,301);
 const path=url.pathname.replace(/\/+/g,'/').replace(/\/$/,'')||'/';
 if(path==='/robots.txt')return new Response('User-agent: *\nAllow: /\n'+(origin===domain?'Sitemap: '+domain+'/sitemap.xml\n':''));
 if(Object.hasOwn(aliases,path))return redirect(aliases[path]);
 if(['/product.html','/cloud-admin.html','/checkout.html'].includes(path))return new Response('Not found',{status:404});
 if(path==='/google-products.xml')return feed(groups((await publicCatalog(env.DB)).catalog),origin);
 const product=path.startsWith('/products/');
 if(!product&&!Object.hasOwn(pages,path)&&path!=='/sitemap.xml')return;
 const all=product||categories.includes(path)||path==='/sitemap.xml'?groups((await publicCatalog(env.DB)).catalog):[];
 if(path==='/sitemap.xml'){
   const paths=[...Object.keys(pages),...all.map(g=>g.path)];
   return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(p=>`<url><loc>${esc(origin+p)}</loc></url>`).join('')}</urlset>`,{headers:{'Content-Type':'application/xml','Cache-Control':'no-store'}});
 }
 const slug=path.slice(10);
 const g=product&&all.find(x=>x.path===path||x.items.some(p=>p.slug===slug));
 if(product&&!g){
   if(retired.has(slug)){
     if(slug==='mehrab-essential-charcoal-grey-unstitched-shalwar-kameez'){
       const exact=all.find(x=>x.p.slug==='mehrab-c16-charcoal-grey-unstitched-shalwar-kameez');
       if(exact)return redirect(exact.path);
     }
     return html(shell('This piece has been retired',`<p>We no longer carry this style. <a href="${slug.includes('unstitched')?categories[2]:slug.includes('waist-coat')?'/shop':categories[1]}">Explore the current collection</a>.</p>`),410);
   }
   return html(shell('Product not found','<a href="/shop">Browse available pieces</a>'),404);
 }
 if(g&&path!==g.path)return redirect(g.path);
 if(path!==url.pathname)return redirect(path);
 const fields=await settings(env.DB),auto=defaults(path,g);
 const title=fields[path]?.title||auto.title,desc=fields[path]?.desc||auto.desc;
 const canonical=origin+path,photo=image(g?.p,origin);
 let body;
 const shipping=g?await merchantShipping(env.DB):null;
 const shippingBySlug=g?Object.fromEntries(g.items.map(p=>[p.slug,shipping(p.price,loose(p))])):{};
 const ratings=g?await publicReviews(env.DB,g.p.slug):null;
 if(g||path==='/'||path==='/size-guide'){
   const file=g?'/product.html':path==='/'?'/index.html':'/size-guide.html';
   const r=await env.ASSETS.fetch(new URL(file,origin));
   if(!r.ok)return r;
   body=await r.text();
   if(g)body=body.replace('<body>',()=>`<body data-product="${esc(g.p.slug)}">`).replaceAll('__PRODUCT_NAME__' ,()=>esc(g.title)).replace('id="product-image"',()=>`id="product-image" src="${esc(photo)}"`).replace('<p id="product-price">',`<p id="product-price">Rs ${Number(g.p.price).toLocaleString('en-US')}`).replace('<p id="product-description">',()=>`<p id="product-description">${esc(g.p.description||desc)}`);
 }else body=shell(pages[path][0],categories.includes(path)?listing(path,all,origin):path==='/returns'?policy:pages[path][2]);
 if(g){
   const copy=Object.fromEntries(g.items.map(p=>[p.slug,shippingCopy(shippingBySlug[p.slug])]));
   const note='<div class="product-delivery-note"><p id="product-shipping-copy">'+esc(copy[g.p.slug])+'</p><p><a href="/shipping">Shipping details</a> · <a href="/returns">7-day eligible returns &amp; exchanges</a></p><script type="application/json" id="product-shipping-data">'+JSON.stringify(copy).replaceAll('<','\\u003c')+'</script></div>';
   body=body.replace('<!-- product-policy -->',()=>note).replace('<!-- product-reviews -->',()=>reviewsHtml(ratings));
 }
 if(path==='/privacy')body=body.replace('</main>','<h2>Optional product reviews</h2><p>After a delivered order, you may provide a public display name, rating and written review using your private tracking link. We store these with an internal order reference to verify purchase and prevent duplicates. Only the display name, rating, review and review date are shown on product pages after moderation; order and contact details remain private. Do not include personal contact details in a review.</p></main>');
 if(path==='/privacy')body=body.replace('</main>','<h2>Optional shop analytics</h2><p>With permission, Mehrab stores random visit and bag identifiers in this browser and measures page views, referral categories, approximate city, region and country inferred by Cloudflare from your network, items, sizes, quantities, estimated totals and checkout progress. Anonymous analytics does not record form entries. Activity is reported for up to 30 days. You can decline or change this choice under Analytics preferences. Declining does not affect shopping.</p><p>If enabled and allowed, Google Analytics measures product views, bag events, checkout and orders. A separate optional Meta Pixel choice allows advertising measurement and retargeting. These providers may receive browser and network identifiers, cookies, product IDs, quantities, order values and a transaction identifier. Their own retention policies apply. Change your choice in Analytics preferences.</p></main>');
 const schema=g?{'@type':'Product',name:g.title,image:[photo],description:desc,brand:{'@type':'Brand',name:'Mehrab Essentials'},color:g.p.colors?.[0],material:g.p.fabric,size:g.p.sizes?.length?g.p.sizes:undefined,...reviewSchema(ratings),offers:g.items.map(p=>({'@type':'Offer',name:p.name,sku:p.slug,url:canonical,priceCurrency:'PKR',price:p.price,shippingDetails:shippingBySlug[p.slug],hasMerchantReturnPolicy:merchantReturnPolicy(origin),availability:'https://schema.org/'+(p.inStock?'InStock':'OutOfStock'),priceSpecification:p.originalPrice>p.price?{'@type':'UnitPriceSpecification',priceType:'https://schema.org/StrikethroughPrice',price:p.originalPrice,priceCurrency:'PKR'}:undefined}))}:path==='/'?{'@type':'OnlineStore',name:'Mehrab Essentials',url:canonical,hasMerchantReturnPolicy:merchantReturnPolicy(origin,true),logo:origin+'/media/mehrab-logo.png',sameAs:['https://www.instagram.com/mehrabessentials/']}:{'@type':categories.includes(path)?'CollectionPage':'WebPage',name:title,description:desc,url:canonical};
 const {ga,google,pixel}=origin===domain?fields.google||{}:{};
 const head=`<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(canonical)}">
 ${Object.entries({title,description:desc,image:photo,url:canonical,type:g?'product':'website',site_name:'Mehrab Essentials'}).map(([k,v])=>`<meta property="og:${k}" content="${esc(v)}">`).join('\n')}
 <meta name="twitter:card" content="summary_large_image">
 <script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org',...schema}).replaceAll('<','\\u003c')}</script>
 ${google?`<meta name="google-site-verification" content="${esc(google)}">`:''}
 ${origin===domain?`<script defer src="/analytics.js?v=growth1" data-pixel="${esc(pixel||'')}" data-id="${esc(ga||'')}"></script>${g||path==='/'||categories.includes(path)?'<script defer src="/welcome.js"></script>':''}`:''}`;
 return html(body.replace(/<title>.*?<\/title>|<meta name="description"[^>]*>/gi,'').replace('</head>',()=>head+'</head>'));
}

const xml=value=>String(value).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const money=n=>Number(n).toFixed(2)+' PKR';
export function merchantId(slug,size){
  const key=slug+(size?'-'+size:'');
  if(key.length<=50)return key;
  let h=2166136261;
  for(const c of key)h=Math.imul(h^c.charCodeAt(0),16777619);
  return key.slice(0,40)+'-'+(h>>>0).toString(16);
}
export function feed(groups,origin){
  const rows=[];
  for(const {path,items,desc} of groups)for(const p of items){
    if(!p.images?.[0]||!(p.price>0))continue;
    const fabric=p.collectionSlugs?.includes('unstitched')||/unstitched/i.test(p.name);
    const sizes=!fabric&&p.sizes?.length?p.sizes:[''];
    const photo=p.images.find(x=>/\/(shirt-neck|round-neck|shirt|round)\.webp$/i.test(x))||p.images[0];
    let img;
    try{img=new URL(photo,origin)}catch{continue}
    if(img.protocol!=='https:')continue;
    for(const size of sizes){
      const url=new URL(path,origin);
      url.searchParams.set('variant',p.slug);
      if(size)url.searchParams.set('size',size);
      const data={
        id:merchantId(p.slug,size),title:(p.name+(size?' - '+size:'')).slice(0,150),
        description:(!p.description||p.description.startsWith('$')?desc:p.description).slice(0,5000),
        link:url.href,image_link:img.href,availability:p.inStock&&!p.soldOutSizes?.includes(size)?'in_stock':'out_of_stock',
        condition:'new',brand:'Mehrab Essentials',price:money(Math.max(p.price,p.originalPrice||0)),
        sale_price:p.originalPrice>p.price?money(p.price):null,product_type:fabric?'Unstitched fabric':"Men's shalwar kameez",
        color:p.colors?.[0],material:p.fabric,size,item_group_id:sizes.length>1?merchantId(p.slug,''):null,
        gender:fabric?null:'male',age_group:fabric?null:'adult',gtin:p.gtin,mpn:p.mpn
      };
      rows.push('<item>'+Object.entries(data).filter(([,v])=>v).map(([k,v])=>'<g:'+k+'>'+xml(v)+'</g:'+k+'>').join('')+'</item>');
    }
  }
  return new Response('<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>Mehrab Essentials</title><link>'+xml(origin)+'/</link><description>Mehrab Essentials Pakistan</description>'+rows.join('')+'</channel></rss>',{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
}

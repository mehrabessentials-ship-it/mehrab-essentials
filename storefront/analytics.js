(()=>{
  if(location.origin!=='https://mehrabessentials.com'||navigator.globalPrivacyControl)return;
  const ga=document.currentScript.dataset.id;
  const pixel=/^[0-9]{5,25}$/.test(document.currentScript.dataset.pixel)?document.currentScript.dataset.pixel:'';
  const key='mehrab.metrics.choice', sessionKey='mehrab.metrics.visit', cartKey='mehrab.metrics.bag';
  const safe=fn=>{try{return fn()}catch{return undefined}};
  // Ask previous opt-ins about the expanded scope. Preserve existing declines.
  if(safe(()=>localStorage.getItem(key)==='Allow'&&localStorage.getItem('mehrab.geo.v1')!=='yes')){
    safe(()=>{localStorage.removeItem(key);localStorage.removeItem(sessionKey);localStorage.removeItem(cartKey)});
  }
  const checkout=location.pathname==='/checkout';
  const allowed=()=>safe(()=>localStorage.getItem(key)==='Allow'&&localStorage.getItem('mehrab.geo.v1')==='yes');
  const preferences=document.createElement('button');
  preferences.type='button';
  preferences.textContent='Analytics preferences';
  preferences.style.cssText='display:block;margin:1em auto;padding:10px;text-decoration:underline';
  const panel=document.createElement('aside');
  panel.style.cssText='position:fixed;bottom:12px;left:12px;width:min(92vw,390px);box-sizing:border-box;background:white;color:#191919;padding:18px;box-shadow:0 2px 22px #0002;z-index:99999;font:14px/1.5 sans-serif';
  panel.textContent='Allow Mehrab to measure visits, approximate city, region and country from your network, bag contents and checkout progress for 30 days? Analytics excludes form details and GPS. This choice also covers Google Analytics when enabled. ';
  const policy=document.createElement('a');
  policy.href='/privacy';policy.textContent='Privacy policy';panel.append(policy,document.createElement('br'));
  panel.hidden=!!safe(()=>localStorage.getItem(key)||localStorage.getItem('mehrab.analytics')==='Decline');
  const ads=document.createElement('input');
  ads.type='checkbox';
  ads.checked=!!pixel&&safe(()=>localStorage.getItem('mehrab.ads')===pixel);
  if(pixel){
    const label=document.createElement('label');
    label.style.display='block';
    label.append(ads,' Also allow Meta Pixel to measure ads and retarget me using browsing, bag and purchase activity (optional).');
    panel.append(label);
    if(allowed()&&safe(()=>localStorage.getItem('mehrab.ads.choice'))!==pixel)panel.hidden=false;
  }
  preferences.onclick=()=>panel.hidden=false;
  for(const value of ['Allow','Decline']){
    const button=document.createElement('button');
    button.type='button';button.textContent=value;
    button.style.cssText='margin:10px 10px 0 0;padding:9px 14px;border:1px solid';
    button.onclick=()=>safe(()=>{
      const previous=allowed();
      localStorage.setItem('mehrab.geo.v1',value==='Allow'?'yes':'no');
      localStorage.setItem(key,value);
      if(pixel){
        localStorage.setItem('mehrab.ads.choice',pixel);
        if(value==='Allow'&&ads.checked)localStorage.setItem('mehrab.ads',pixel);
        else {ads.checked=false;localStorage.removeItem('mehrab.ads')}
      }
      revoke();
      panel.hidden=true;
      if(value==='Decline'){
        localStorage.removeItem(sessionKey);localStorage.removeItem(cartKey);
        if(ga)window['ga-disable-'+ga]=true;
       }else if(!previous)start();
      else if(ads.checked&&!metaReady)external();
    });
    panel.append(button);
  }
  document.body.append(preferences,panel);
  function source(){
    const tag=new URLSearchParams(location.search).get('utm_source')||'';
    const host=document.referrer?new URL(document.referrer).hostname:'';
    const ref=tag||host;
    if(!ref||ref===location.hostname)return 'Direct';
    for(const [pattern,label] of [[/instagram|^ig$/i,'Instagram'],[/facebook|^fb$/i,'Facebook'],[/google/i,'Google'],[/whatsapp|wa\.me/i,'WhatsApp']])
      if(pattern.test(ref))return label;
    return 'Other';
  }
  function session(){
    const old=JSON.parse(localStorage.getItem(sessionKey)||'null');
    const s=old&&Date.now()-old.seen<1800000?old:{visit:crypto.randomUUID(),source:source()};
    s.seen=Date.now();localStorage.setItem(sessionKey,JSON.stringify(s));
    return s;
  }
  function send(data){
    fetch('/shop-event',{method:'POST',keepalive:true,credentials:'omit',referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}).catch(()=>{});
  }
  function sync(){
    if(!allowed())return;
    const items=JSON.parse(localStorage.getItem('mehrab-bag')||'[]');
    let state=JSON.parse(localStorage.getItem(cartKey)||'null');
    if(!items.length&&!state)return;
    if(!state||Date.now()-state.version>2592000000)state={bag:crypto.randomUUID(),version:0};
    state.version=Math.max(Date.now(),state.version+1);
    if(items.length)localStorage.setItem(cartKey,JSON.stringify(state));else localStorage.removeItem(cartKey);
    send({...state,visit:session().visit,stage:!items.length?'empty':checkout?'checkout':'cart',
      items:items.map(({slug,qty,size})=>({slug,qty,size}))});
  }
  window.mehrabMetrics=()=>safe(()=>{
    if(!allowed())return;
    const state=JSON.parse(localStorage.getItem(cartKey)||'null');
    if(state)return {visit:session().visit,bag:state.bag};
  });
  window.addEventListener('mehrab:bag',()=>safe(sync));
  let last=0;
  if(checkout)document.addEventListener('input',()=>{
    if(Date.now()-last>60000){last=Date.now();safe(sync)}
  });
  function start(){
    const {visit,source}=session();
    send({visit,source,stage:'view',geo:true});
    safe(sync);
    safe(external);
  }
  const readBag=()=>safe(()=>JSON.parse(localStorage.getItem('mehrab-bag')||'[]'))||[];
  let previousBag=readBag(), googleReady=false, metaReady=false;
  const adsAllowed=()=>allowed()&&safe(()=>localStorage.getItem('mehrab.ads')===pixel);
  function gtag(){window.dataLayer.push(arguments)}
  function emit(name,metaName,lines,order){
    if(!allowed()||typeof catalog==='undefined')return;
    const items=[];
    for(const {slug,size,qty} of lines){
      const p=catalog.find(product=>product.slug===slug);
      if(!p||!Number.isInteger(qty)||qty<1)continue;
      const id=p.merchantIds?.[size]||p.merchantIds?.['']||slug;
      items.push({item_id:id,item_name:p.name,item_variant:size||'',price:p.price,quantity:qty});
    }
    if(!items.length)return;
    const value=order?.subtotal??items.reduce((sum,item)=>sum+item.price*item.quantity,0);
    if(googleReady&&!metaOnly)gtag('event',name,{currency:'PKR',value,items,...(order?{transaction_id:order.id,shipping:order.fee}: {})});
    if(metaReady&&adsAllowed()&&metaName){
      const contents=items.map(i=>({id:i.item_id,quantity:i.quantity,item_price:i.price}));
      const data={currency:'PKR',value,contents,content_ids:contents.map(i=>i.id),content_type:'product'};
      if(order)window.fbq('track',metaName,data,{eventID:order.id});
      else window.fbq('track',metaName,data);
    }
  }
  window.mehrabPurchase=(order,lines)=>safe(()=>{
    if(!order?.id||!allowed()||(!googleReady&&!metaReady))return;
    const k='mehrab.lastPurchase';
    if(sessionStorage.getItem(k)===order.id)return;
    emit('purchase','Purchase',lines,order);
    sessionStorage.setItem(k,order.id);
  });
  window.addEventListener('mehrab:bag',()=>safe(()=>{
    const next=readBag();
    for(const [from,to,add] of [[previousBag,next,true],[next,previousBag,false]]){
      const diff=to.map(line=>({...line,qty:line.qty-(from.find(x=>x.slug===line.slug&&x.size===line.size)?.qty||0)}));
      emit(add?'add_to_cart':'remove_from_cart',add?'AddToCart':null,diff);
    }
    previousBag=next;
  }));
  window.addEventListener('pageshow',()=>{previousBag=readBag()});
  let metaOnly=false;
  function external(){
    if(!allowed()||location.hash.startsWith('#resume='))return;
    metaOnly=googleReady;
    if(/^G-[A-Z0-9]+$/.test(ga)){
      window['ga-disable-'+ga]=false;
      if(!googleReady){
        googleReady=true;
        window.dataLayer=window.dataLayer||[];
        gtag('js',new Date());
        gtag('config',ga,{allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+location.pathname,page_referrer:'',...(session().source==='Direct'?{}:{campaign_source:session().source})});
        const script=document.createElement('script');
        script.src='https://www.googletagmanager.com/gtag/js?id='+ga;
        document.head.append(script);
      }
    }
    if(pixel&&adsAllowed()&&!metaReady){
      metaReady=true;
      const f=window.fbq=window._fbq=function(){f.callMethod?f.callMethod.apply(f,arguments):f.queue.push(arguments)};
      f.queue=[];f.push=f;f.loaded=true;f.version='2.0';
      f('set','autoConfig',false,pixel);
      f('init',pixel);f('track','PageView');
      const script=document.createElement('script');
      script.src='https://connect.facebook.net/en_US/fbevents.js';
      document.head.append(script);
    }
    if(checkout)emit('begin_checkout','InitiateCheckout',readBag());
    if(!checkout&&document.body.dataset.product){
      const slug=document.querySelector('#collar-tabs [aria-selected="true"]')?.dataset.slug||document.body.dataset.product;
      emit('view_item','ViewContent',[{slug,size:document.getElementById('product-size')?.value,qty:1}]);
    }
    metaOnly=false;
  }
  function revoke(){
    if(ga)window['ga-disable-'+ga]=!allowed();
    if(metaReady)window.fbq('consent',adsAllowed()?'grant':'revoke');
  }
  window.addEventListener('storage',revoke);
  window.addEventListener('pageshow',revoke);
  if(allowed())safe(start);
})();

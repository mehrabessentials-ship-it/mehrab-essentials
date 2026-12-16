(()=>{
  if(location.origin!=='https://mehrabessentials.com'||navigator.globalPrivacyControl)return;
  const ga=document.currentScript.dataset.id;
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
  preferences.onclick=()=>panel.hidden=false;
  for(const value of ['Allow','Decline']){
    const button=document.createElement('button');
    button.type='button';button.textContent=value;
    button.style.cssText='margin:10px 10px 0 0;padding:9px 14px;border:1px solid';
    button.onclick=()=>safe(()=>{
      const previous=allowed();
      localStorage.setItem('mehrab.geo.v1',value==='Allow'?'yes':'no');
      localStorage.setItem(key,value);
      panel.hidden=true;
      if(value==='Decline'){
        localStorage.removeItem(sessionKey);localStorage.removeItem(cartKey);
        if(ga)window['ga-disable-'+ga]=true;
      }else if(!previous)start();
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
    if(!/^G-[A-Z0-9]+$/.test(ga))return;
    window['ga-disable-'+ga]=false;
    window.dataLayer=window.dataLayer||[];
    function gtag(){window.dataLayer.push(arguments)}
    gtag('js',new Date());
    gtag('config',ga,{allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+location.pathname,page_referrer:''});
    const script=document.createElement('script');
    script.src='https://www.googletagmanager.com/gtag/js?id='+ga;
    document.head.append(script);
  }
  if(allowed())safe(start);
})();

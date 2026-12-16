(async()=>{
  const endpoint='/checkout/signup',key='mehrab.welcome.until';
  const post=(path,data)=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),keepalive:true});
  const later=days=>{try{localStorage.setItem(key,String(Date.now()+days*86400000))}catch{}};
  let state=await (await fetch(endpoint,{cache:'no-store'})).json();
  if(!state.enabled&&!state.joined)return;
  const link=document.createElement('button');
  link.type='button';link.textContent='Email preferences';
  link.style.cssText='display:block;margin:16px auto;padding:10px;background:none;border:none;color:inherit;text-decoration:underline;cursor:pointer';
  document.body.append(link);
  function sync(){
    if(!state.joined||!state.enabled)return;
    try{
      const items=JSON.parse(localStorage.getItem('mehrab-bag')||'[]');
      const checkout=sessionStorage.getItem('mehrab-checkout-id')||crypto.randomUUID();
      sessionStorage.setItem('mehrab-checkout-id',checkout);
      post('/checkout/reminders',{fromPopup:true,checkout,items,empty:!items.length}).catch(()=>{});
    }catch{}
  }
  window.addEventListener('mehrab:bag',sync);
  const dialog=document.createElement('dialog');
  dialog.id='mehrab-welcome';dialog.setAttribute('aria-labelledby','welcome-heading');
  const style=document.createElement('style');
  style.textContent=`
  #mehrab-welcome{padding:0;border:0;margin:auto;width:min(440px,94vw);max-height:92dvh;overflow:auto;background:#faf9f5;color:#1d2926;text-align:center;box-shadow:0 22px 90px #0003;font:15px/1.55 Arial,sans-serif}
  #mehrab-welcome::backdrop{background:#121c1b88;backdrop-filter:blur(3px)}
  #mehrab-welcome form{padding:36px clamp(15px,5vw,38px) 20px;display:block;margin:0}
  #mehrab-welcome h2{font:normal clamp(30px,7vw,39px)/1.08 Georgia,serif;letter-spacing:-.04em;margin:17px 0 12px}
  #mehrab-welcome p{margin:0 0 18px;color:#47534f}
  #mehrab-welcome small{display:block;font-size:12px;color:#52615c;margin:12px 0}
  #mehrab-welcome button{cursor:pointer;background:transparent;color:inherit;border:0;padding:10px;font:inherit}
  #mehrab-welcome button[type=submit],#mehrab-welcome input{display:block;width:100%;padding:14px 12px;box-sizing:border-box;font:16px Arial;background:#fff;color:#14251f;border:1px solid #bdbdb1;border-radius:0}
  #mehrab-welcome button[type=submit]{background:#172924;color:white;border:0;margin-top:10px}
  #mehrab-welcome button:disabled{opacity:.6;cursor:wait}
  #mehrab-welcome a{text-decoration:underline;color:inherit}
  #mehrab-welcome [hidden]{display:none!important}`;
  document.head.append(style);document.body.append(dialog);
  let widget;
  dialog.onclose=()=>{if(widget!==undefined)window.turnstile?.remove(widget);widget=undefined;later(state.joined?30:7)};
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
  async function open(){
    if(document.querySelector('dialog[open]'))return;
    const joined=state.joined;
    dialog.innerHTML=`<form>
    <button type="button" aria-label="Close" style="position:absolute;right:6px;top:0;font-size:24px">×</button>
    <div style="font:13px Georgia;letter-spacing:5px">MEHRAB</div>
    <h2 id="welcome-heading">${joined?'Email preferences':'Stay in the loop'}</h2>
    <p>${joined?'Manage the signup saved on this browser. To stop emails across devices, use the unsubscribe link in an email.':'Get new arrivals, offers and a reminder when you leave something in your bag.'}</p>
    ${joined?'':'<input aria-label="Email address" type="email" autocomplete="email" placeholder="Email address" required maxlength="254"><small>By signing up, you agree to emails including up to 3 reminders per unfinished bag. We link your bag and checkout details on this browser for 30 days. Unsubscribe anytime. <a href="/privacy" target="_blank" rel="noopener">Privacy policy</a></small><div class="check"></div>'}
    <div role="status"></div>
    <button type="submit">${joined?'Remove this signup':'Sign me up'}</button>
    <button type="button">${joined?'Close':'No thanks'}</button></form>`;
    const f=dialog.querySelector('form'),send=f.querySelector('[type=submit]'),note=f.querySelector('[role=status]');
    f.querySelectorAll('[type=button]').forEach(b=>b.onclick=()=>dialog.close());
    window.mehrabWelcomeShown=true;dialog.showModal();
    let verification='';
    f.onsubmit=async event=>{
      event.preventDefault();
      if(send.disabled)return;
      send.disabled=true;
      try{
        const res=await post(endpoint,joined?{leave:true}:{email:f.querySelector('input').value.trim(),verification,consent:'welcome-v1'});
        if(!res.ok)throw Error();
        state.joined=!joined;
        if(!joined&&JSON.parse(localStorage.getItem('mehrab-bag')||'[]').length)sync();
        send.hidden=true;
        f.querySelector('p').textContent=joined?'Signup removed on this browser.':'Thank you for joining Mehrab. Previous opt-outs are respected.';
        f.querySelectorAll('input,small,.check').forEach(n=>n.hidden=true);
        f.lastElementChild.textContent='Continue shopping';note.textContent='';
      }catch{
        note.textContent='We couldn’t save that. Please try again.';
        if(joined)send.disabled=false;
        else if(widget!==undefined)window.turnstile.reset(widget);
      }
    };
    if(joined)return;
    send.disabled=true;
    try{
      const {sitekey}=await import('/verify.js?v=reminder');
      if(!window.turnstile)await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.onload=resolve;script.onerror=reject;document.head.append(script);
      });
      if(!dialog.open||!f.isConnected)return;
      widget=window.turnstile.render(f.querySelector('.check'),{sitekey,action:'signup',size:dialog.clientWidth<350?'compact':'flexible','response-field':false,
        callback:value=>{verification=value;send.disabled=false;note.textContent=''},
        'expired-callback':()=>{send.disabled=true;window.turnstile.reset(widget)},
        'error-callback':()=>{send.disabled=true;note.textContent='Verification unavailable. You can still shop.';return true}});
    }catch{note.textContent='Verification unavailable. You can still shop.'}
  }
  link.onclick=open;
  if(!state.enabled||state.joined||Number(localStorage.getItem(key))>Date.now())return;
  setTimeout(()=>{if(!document.hidden&&!document.querySelector(".image-offer[open]")&&!document.querySelector('dialog[open]')&&!document.activeElement.matches('input,textarea,select'))open()},650);
})().catch(()=>{});

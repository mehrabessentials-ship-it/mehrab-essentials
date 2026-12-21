const get = id => document.getElementById(id);
const form = get('checkout');
const returnLink=document.querySelector('header a.checkout-back');
const originPage=document.referrer?new URL(document.referrer):null;
if(returnLink && originPage?.origin===location.origin &&
   (originPage.pathname==='/'||originPage.pathname.startsWith('/products/')||
    originPage.pathname==='/shop'||originPage.pathname.startsWith('/collections/'))){
  const fromBag=originPage.pathname==='/';
  returnLink.href=originPage.pathname+originPage.search+(fromBag?'#shop':'');
  returnLink.textContent=fromBag?'Back to bag':originPage.pathname.startsWith('/products/')?'Back to product':'Back to shop';
  returnLink.addEventListener('click',event=>{
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||history.length<2)return;
    event.preventDefault();history.back();
  });
}
window.addEventListener('pageshow',event=>{
  if(event.persisted&&JSON.stringify(read(localStorage,'mehrab-bag',[]))!==JSON.stringify(items))location.reload();
});
const message = get('message');
const button = get('place-order');
const amount = value => 'Rs ' + value.toLocaleString('en-PK');
const read = (storage, key, fallback) => {
  try { return JSON.parse(storage.getItem(key)) ?? fallback; }
  catch { return fallback; }
};
const savedBag = read(localStorage, 'mehrab-bag', []);
const items = Array.isArray(savedBag) ? savedBag : [];
const products = new Map(catalog.map(product => [product.slug, product]));
let subtotal,original;
function calculate(){
subtotal = items.reduce((sum, item) => sum + (products.get(item.slug)?.price ?? 0) * item.qty, 0);
original = items.reduce((sum, item) => {
  const product = products.get(item.slug);
  return sum + (product?.originalPrice ?? product?.price ?? 0) * item.qty;
}, 0);
}
calculate();
let check;
if (items.length) import('/verify.js').then(({setupCheck}) => {
  check = setupCheck(button,'checkout');
}).catch(() => { message.textContent = 'Verification unavailable. Refresh this page.'; });
const acceptance = form.elements.policy_acceptance;
const previous = read(sessionStorage, 'mehrab-checkout-receipt', null);
let fee;
let quoteNumber = 0;
let cityTimer;
let placing = false;

function confirmation(result) {
  get('confirmation-id').textContent = result.id;
  get('confirmation-total').textContent = amount(result.subtotal + result.fee);
  if (/^[A-Za-z0-9_-]{32}$/.test(result.tracking || '')) {
    const track = get('confirmation-track');
    track.href = '/track/' + result.tracking;
    track.hidden = false;
  }
  get('checkout-view').hidden = true;
  get('confirmation').hidden = false;
  get('confirmation-title').focus({preventScroll: true});
}

function changeQty(item,delta){
  if(placing)return;
  const idx=items.indexOf(item);
  if(idx<0)return;
  const next=delta===0?0:item.qty+delta;
  if(next>20&&delta>0)return;
  const updated=items.slice();
  if(next>0)updated[idx]={...item,qty:next};
  else updated.splice(idx,1);
  try{localStorage.setItem('mehrab-bag',JSON.stringify(updated))}
  catch{message.textContent='Could not update your bag. Please allow browser storage.';return}
  items.splice(0,items.length,...updated);
  clearTimeout(cityTimer);quoteNumber++;fee=undefined;button.disabled=true;
  message.textContent='';button.textContent='Place order';
  calculate();
  get('checkout-items').replaceChildren();
  get('checkout-discount-row').hidden=true;
  for(const id of ['checkout-delivery','checkout-total','checkout-subtotal'])get(id).textContent='—';
  window.dispatchEvent(new Event('mehrab:bag'));
  quoteOrder();
}
function showItems() {
  const available = items.every(item => products.get(item.slug)?.inStock && Number.isInteger(item.qty) && item.qty > 0);
  for (const item of items) {
    const product = products.get(item.slug);
    if (!product) {
      const remove=document.createElement('button');
      remove.type='button';remove.textContent='Remove unavailable item';
      remove.onclick=()=>changeQty(item,0);
      get('checkout-items').append(remove);continue;
    }
    const line = document.createElement('li');
    line.className = 'checkout-item';
    const image = document.createElement('img');
    image.src = product.images[0];
    image.alt = '';
    const description = document.createElement('div');
    description.textContent = product.name.replace(/^Mehrab\s+/i, '');
    const meta = document.createElement('small');
    meta.textContent = [item.size && 'Size ' + item.size, amount(product.price)+' each'].filter(Boolean).join(' · ');
    const tools=document.createElement('div');
    tools.className='qty-tools';
    function control(label,caption,delta){
      const btn=document.createElement('button');
      btn.type='button';btn.textContent=caption;
      btn.setAttribute('aria-label',label+' · '+product.name+' '+(item.size||''));
      btn.disabled=delta===1&&item.qty>=20;
      btn.onclick=()=>changeQty(item,delta);
      return btn;
    }
    const count=document.createElement('b');
    count.textContent=String(item.qty);
    tools.append(control('Decrease quantity','−',-1),count,control('Increase quantity','+',1),control('Remove item','Remove',0));
    description.append(meta,tools);
    const total = document.createElement('strong');
    total.textContent = amount(product.price * item.qty);
    line.append(image, description, total);
    if(item.size?.startsWith('Custom · ')){
      const details=document.createElement('details');
      details.style.gridColumn='1/-1';
      const title=document.createElement('summary');
      title.textContent='Review or edit measurements';
      const host=document.createElement('div');
      details.append(title,host);
      line.append(details);
      MehrabFit.panel(host,item.measurements,values=>{
        item.measurements=values;
        sessionStorage.removeItem('mehrab-checkout-id');
        try{localStorage.setItem('mehrab-bag',JSON.stringify(items))}catch{}
      });
      details.open=!!host.querySelector('input:invalid');
    }
    get('checkout-items').append(line);
  }
  return available;
}

async function quoteOrder(refresh = false) {
  if (!items.length && !savedBag.length && previous) return confirmation(previous);
  if (!items.length) {
    button.disabled=true;fee=undefined;
    get('checkout-subtotal').textContent=get('checkout-total').textContent=amount(0);
    message.textContent = 'Your bag is empty. Go back to the shop to add an item.';
    return;
  }
  if ((!refresh && !showItems()) || items.some(i=>!products.get(i.slug)?.inStock)) {
    message.textContent = 'An item is unavailable. Go back to your bag to update it.';
    return;
  }
  get('checkout-subtotal').textContent = amount(original);
  if (original > subtotal) {
    get('checkout-discount-row').hidden = false;
    get('checkout-discount').textContent = '−' + amount(original - subtotal);
  }
  try {
    const query = new URLSearchParams({city: form.elements.city.value.trim(), subtotal});
    const currentQuote = ++quoteNumber;
    button.disabled = true;
    const response = await fetch('/checkout/fee?' + query);
    if (currentQuote !== quoteNumber) return;
    if (!response.ok) throw Error();
    const quote = await response.json();
    if (currentQuote !== quoteNumber) return;
    fee = quote.fee;
    get('checkout-delivery').textContent = fee === 0 ? 'Free' : amount(fee);
    get('checkout-total').textContent = amount(subtotal + fee);
    button.textContent = 'Place order · ' + amount(subtotal + fee);
    button.disabled = placing || fee === undefined || !acceptance.checked;
  } catch {
    message.textContent = 'Could not load delivery pricing. Refresh the page to try again.';
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled || !acceptance.checked) return;
  const missing=get('checkout-items').querySelector('details input:invalid');
  if(missing){
    missing.closest('details').open=true;
    message.textContent='Complete the custom measurements before placing your order.';
    missing.reportValidity();
    return;
  }
  placing = true;
  button.disabled = true;
  message.textContent = 'Placing your order…';
  let submitted = false;
  const requestId = sessionStorage.getItem('mehrab-checkout-id') || crypto.randomUUID();
  sessionStorage.setItem('mehrab-checkout-id', requestId);
  try {
    const details = Object.fromEntries(new FormData(form));
    if (!check) throw new Error('Waiting for verification. Refresh if the check does not appear.');
    const verification = check.take();
    submitted = true;
    const response = await fetch('/checkout', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({...details, metrics:window.mehrabMetrics?.(), verification, items, expectedTotal: subtotal + fee, requestId})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Order could not be placed.');
    try { window.mehrabPurchase?.(result,items); } catch {}
    sessionStorage.setItem('mehrab-checkout-receipt', JSON.stringify(result));
    localStorage.removeItem('mehrab-bag');
    localStorage.removeItem('mehrab.metrics.bag');
    sessionStorage.removeItem('mehrab-checkout-id');
    if (/^[A-Za-z0-9_-]{32}$/.test(result.tracking || "")) {
      location.replace("/order-confirmed/"+result.tracking);
    } else confirmation(result);
  } catch (error) {
    if (check && submitted) check.reset();
    placing = false;
    message.textContent = error.message || 'Could not place your order. Please try again.';
    button.disabled = placing || fee === undefined || !acceptance.checked;
  }
});

form.elements.city.addEventListener('input', () => {
  button.disabled = true;
  fee = undefined;
  quoteNumber++;
  clearTimeout(cityTimer);
  cityTimer = setTimeout(() => quoteOrder(true), 200);
});
acceptance.addEventListener('change', () => { button.disabled = placing || fee === undefined || !acceptance.checked; });
quoteOrder();

async function reminders(){
  const endpoint='/checkout/reminders';
  const post=(body,path=endpoint)=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:true});
  const resume=location.hash.match(/^#resume=([a-f0-9]{48})$/);
  if(resume){
    history.replaceState(null,'','/checkout');
    const restoredId=crypto.randomUUID();
    const result=await post({secret:resume[1],checkout:restoredId},'/checkout/restore');
    if(!result.ok){message.textContent='Saved bag expired. Please select your items again.';return}
    const saved=(await result.json()).items;
    if(!items.length||confirm('Replace your current bag with the saved items? Prices will be refreshed.')){
      localStorage.setItem('mehrab-bag',JSON.stringify(saved));
      sessionStorage.setItem('mehrab-checkout-id',restoredId);
      location.reload();
    }
    return;
  }
  if(!items.length||!(await (await fetch('/checkout/signup')).json()).joined)return;
  const checkout=sessionStorage.getItem('mehrab-checkout-id')||crypto.randomUUID();
  sessionStorage.setItem('mehrab-checkout-id',checkout);
  let timer;
  function save(){
    if(placing)return;
    post({fromPopup:true,checkout,items:items.map(({slug,size,qty})=>({slug,size,qty})),empty:!items.length,customer:form.elements.customer.value,city:form.elements.city.value}).catch(()=>{});
  }
  save();
  window.addEventListener('mehrab:bag',()=>{clearTimeout(timer);save()});
  form.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(save,650)});
}
reminders().catch(()=>{if(location.hash.startsWith('#resume='))message.textContent='Unable to load saved bag.'});

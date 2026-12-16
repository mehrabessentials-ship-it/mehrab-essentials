const get = id => document.getElementById(id);
const form = get('checkout');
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
const subtotal = items.reduce((sum, item) => sum + (products.get(item.slug)?.price ?? 0) * item.qty, 0);
const original = items.reduce((sum, item) => {
  const product = products.get(item.slug);
  return sum + (product?.originalPrice ?? product?.price ?? 0) * item.qty;
}, 0);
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

function showItems() {
  const available = items.every(item => products.get(item.slug)?.inStock && Number.isInteger(item.qty) && item.qty > 0);
  for (const item of items) {
    const product = products.get(item.slug);
    if (!product) continue;
    const line = document.createElement('li');
    line.className = 'checkout-item';
    const image = document.createElement('img');
    image.src = product.images[0];
    image.alt = '';
    const description = document.createElement('div');
    description.textContent = product.name.replace(/^Mehrab\s+/i, '');
    const meta = document.createElement('small');
    meta.textContent = [item.size && 'Size ' + item.size, 'Qty ' + item.qty].filter(Boolean).join(' · ');
    description.append(meta);
    const total = document.createElement('strong');
    total.textContent = amount(product.price * item.qty);
    line.append(image, description, total);
    get('checkout-items').append(line);
  }
  return available;
}

async function quoteOrder(refresh = false) {
  if (!items.length && previous) return confirmation(previous);
  if (!items.length) {
    message.textContent = 'Your bag is empty. Go back to the shop to add an item.';
    return;
  }
  if (!refresh && !showItems()) {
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
  if(!items.length||!(await (await fetch(endpoint)).json()).enabled)return;
  const {sitekey}=await import('/verify.js?v=reminder');
  const box=get('remind'),note=get('reminder-note'),email=form.elements.email;
  let id,widget,saved=false,timer,busy=false,changed=false;
  const checkout=sessionStorage.getItem('mehrab-checkout-id')||crypto.randomUUID();
  sessionStorage.setItem('mehrab-checkout-id',checkout);
  box.checked=false;
  get('reminder-box').hidden=false;
  function stop(){
    clearTimeout(timer);
    if(widget!==undefined)window.turnstile.remove(widget);
    widget=undefined;
    const old=id;
    id=null;saved=false;busy=false;changed=false;note.textContent='';
    if(old)post({id:old,cancel:true}).then(r=>{if(!r.ok)throw Error()}).catch(()=>note.textContent='Unable to confirm cancellation. You can unsubscribe in any reminder.');
  }
  async function save(verification){
    if(!id||placing||!box.checked)return;
    if(busy){changed=true;return}
    const current=id;
    busy=true;changed=false;
    try{
      const result=await post({id,checkout,verification,consent:true,items,email:email.value.trim(),
        customer:form.elements.customer.value,city:form.elements.city.value});
      if(!result.ok)throw Error();
      if(current!==id)return;
      saved=true;busy=false;
      note.textContent='Request received. Previous unsubscribes are respected.';
      if(widget!==undefined)window.turnstile.remove(widget);
      widget=undefined;
      if(changed)save();
    }catch{
      if(current!==id)return;
      busy=false;
      note.textContent='Could not save reminders. You can still place your order.';
    }
  }
  function start(){
    if(!box.checked||placing)return;
    if(!email.value||!email.validity.valid){note.textContent='Enter your email to enable reminders.';return}
    if(!window.turnstile?.render){timer=setTimeout(start,500);return}
    id=crypto.randomUUID();
    note.textContent='Verifying reminder request…';
    widget=window.turnstile.render(get('reminder-check'),{sitekey,action:'reminder',size:'flexible','response-field':false,
      callback:save,'error-callback':()=>{note.textContent='Reminder verification failed. Checkout is still available.';return true}});
  }
  box.onchange=()=>box.checked?start():stop();
  email.addEventListener('input',()=>{stop();if(box.checked)timer=setTimeout(start,700)});
  for(const field of form.querySelectorAll('input:not([type=checkbox]),textarea')){
    if(field===email)continue;
    field.addEventListener('input',()=>{
      if(busy)changed=true;
      if(saved){clearTimeout(timer);timer=setTimeout(()=>save(),600)}
    });
  }
}
reminders().catch(()=>{if(location.hash.startsWith('#resume='))message.textContent='Unable to load saved bag.'});

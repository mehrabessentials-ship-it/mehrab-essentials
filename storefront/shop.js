const $ = id => document.getElementById(id);
const base = '';
const money = value => 'Rs ' + Number(value).toLocaleString('en-PK');
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const has = (product, collection) => product.collectionSlugs.includes(collection);
const find = slug => catalog.find(product => product.slug === slug);
const unstitched = product => /unstitched/i.test(product.name) || has(product, 'unstitched');
const coat = product => has(product, "waistcoat") || /waist\s*coat/i.test(product.name);
const filters = [
  ['all','All pieces', () => true],
  ['new','New arrivals', p => p.isNew],
  ['ready','Ready to wear', p => !unstitched(p) && !coat(p)],
  ['unstitched','Unstitched', unstitched],
  ['waistcoat','Waistcoats', coat],
  ['riwayat','Riwayat-e-Baaft', p => /signature textured/i.test(p.name)]
];
const promoRate = typeof storePromo !== 'undefined' && storePromo.ticker ? storePromo.rate : 0;
const onSale = p => p.inStock && p.originalPrice > p.price && (!promoRate || p.discountPercent === promoRate);
if (catalog.some(onSale)) filters.push(['sale', 'Sale', onSale]);
if (typeof adminCollections !== 'undefined') {
  for (const [slug, label] of Object.entries(adminCollections)) {
    filters.push(['custom-' + slug, label, p => has(p,'custom-' + slug)]);
  }
}
const collarLink = document.querySelector(".hero-charcoal a.cta");
if(collarLink){const active=groupProducts(catalog).find(p=>collarStyle(p)?.[0]==="sherwani-collar");collarLink.href=active?active.productPath||"/products/"+active.slug:"#shop";}
for(const [category,visible] of [["waistcoat",catalog.some(coat)],["riwayat",catalog.some(p=>has(p,"riwayat") || /signature textured/i.test(p.name))]]){
  if(!visible){
    for(const link of document.querySelectorAll('[data-category="'+category+'"]')){
      link.dataset.category="all";link.textContent="Shop all pieces";
      if(link.closest("nav"))link.hidden=true;
    }
    const i=filters.findIndex(f=>f[0]===category);if(i>=0)filters.splice(i,1);
  }
}
const featuredSlugs = [
  'mehrab-signature-textured-navy-blue-shirt-collar-shalwar-kameez',
  'mehrab-signature-textured-off-white-sherwani-collar-shalwar-kameez',
  'mehrab-signature-textured-navy-blue-unstitched-suit',
  'mehrab-signature-textured-off-white-unstitched-suit'
];
const load = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem('mehrab-' + key)) ?? fallback; }
  catch { return fallback; }
};
const save = (key, value) => {
  try { localStorage.setItem('mehrab-' + key, JSON.stringify(value)); if(key==='bag')window.dispatchEvent(new Event('mehrab:bag')); }
  catch { /* The shop still works in this tab. */ }
};
let wishlist = groupProducts(load('saved', []).map(find).filter(Boolean)).map(p=>p.slug);
let bag = load('bag', []).filter(line => find(line.slug));
const listingFields=['query','fabric','collar','sort'];
let category = 'all';
function restoreListing(){
  const saved=history.state?.mehrabListing;
  if(!saved)return;
  category=filters.some(([key])=>key===saved.category)?saved.category:'all';
  for(const field of listingFields)$(field).value=saved[field]||'';
}
document.addEventListener('click',event=>{
  const checkout=event.target.closest('.bag-view a[href="/checkout"]');
  const link=checkout||event.target.closest('#products a[href]');
  if(!link||event.defaultPrevented||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const saved={category,y:window.scrollY,bagOpen:!!checkout,bagScroll:panel.scrollTop};
  for(const field of listingFields)saved[field]=$(field).value;
  history.replaceState({...history.state,mehrabListing:saved},'');
},true);
window.addEventListener('popstate',()=>{
  if(!history.state?.mehrabListing)return;
  restoreListing();renderCatalog();
});
let toastTimer;
const panel = $('panel');
const panelContent = $('panel-content');
const productUrl = product => product.productPath || '/products/' + product.slug;
const title = groupTitle;
const priceDisplay = product => product.originalPrice > product.price
  ? `<del>${money(product.originalPrice)}</del> <strong>${money(product.price)}</strong>`
  : money(product.price);

function photoMask(image) {
  if (image.startsWith('media/uploads/') || image.startsWith('https://res.cloudinary.com/')) return 'none';
  const name = image.split('/').pop().replace(/\.[^.]+$/, '');
  return `url("media/masks/${name}.webp")`;
}

function productPhoto(image, alt, { studio = false, id = '', lazy = false } = {}) {
  return `<span class="product-photo${studio ? ' studio-photo' : ''}"><img ${id ? `id="${id}"` : ''} src="${image}" alt="${esc(alt)}" ${lazy ? 'loading="lazy"' : ''} ${studio ? `style='--product-mask: ${photoMask(image)}'` : ''}></span>`;
}

function card(p) {
  p = defaultSuit(p);
  const cover = suitPhotos(p)?.[0][0] || p.images[0];
  const saved = wishlist.includes(p.slug);
  return `<article class="card"><a class="photo" href="${productUrl(p)}" aria-label="View ${esc(title(p))}">${productPhoto(cover, p.name, {studio: true, lazy: true})}</a>${p.isNew ? '<span class="tag">New</span>' : ''}<button class="heart" data-save="${p.slug}" aria-label="${saved?'Remove from saved items':'Save item'}" aria-pressed="${saved}">${saved?'♥':'♡'}</button><div class="meta"><h3><a href="${productUrl(p)}">${esc(title(p))}</a></h3><p>${priceDisplay(p)}${p.inStock ? '' : ' · Sold out'}</p></div></article>`;
}

function renderFeatured() {
  $('featured-products').innerHTML = groupProducts([...featuredSlugs.map(find).filter(Boolean), ...catalog.filter(p=>p.isNew && !unstitched(p)), ...catalog]).slice(0,4).map(card).join('');
}

function renderCatalog() {
  const predicate = filters.find(item => item[0] === category)[2];
  const search = $('query').value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const fabric = $('fabric').value;
  const collar = $('collar').value;
  const matching = groupProducts(catalog.filter(p => {
    const text = [p.name,groupTitle(p),p.fabric,...(p.colors ?? []).map(color => color.name)].join(' ').toLowerCase();
    return predicate(p) && search.every(term => text.includes(term)) && (!fabric || p.fabric === fabric) && (!collar || (collarStyle(p)?.[1] || p.name).toLowerCase().includes(collar.toLowerCase()));
  }));
  if ($('sort').value) matching.sort((a,b) => $('sort').value === 'low' ? a.price-b.price : b.price-a.price);
  $('categories').innerHTML = filters.map(([key,label]) => `<button data-category="${key}" class="${category === key ? 'active' : ''}" aria-pressed="${category === key}">${esc(label)}</button>`).join('');
  $('products').innerHTML = matching.map(card).join('') || '<p>No pieces match these filters. <button data-category="all" data-reset>Clear filters</button></p>';
  $('results').textContent = matching.length + (matching.length === 1 ? ' piece' : ' pieces');
}

function openPanel(markup) {
  panelContent.innerHTML = markup;
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
}

function showProduct(p) {
  openPanel(`<article class="detail"><div>${productPhoto(p.images[0], p.name, {id: 'detail-img', studio: true})}<div class="thumbs">${p.images.map((image,i) => `<button data-image="${image}" data-primary="${i === 0}" aria-pressed="${i === 0}" aria-label="View photo ${i+1}">${productPhoto(image, '', {studio: i === 0})}</button>`).join('')}</div></div><div><p class="eyebrow">${esc(p.fabric || 'Mehrab Essentials')}</p><h2 id="panel-title">${esc(title(p))}</h2><p><strong>${priceDisplay(p)}</strong></p><p>${esc(p.description?.startsWith('$') ? '' : p.description)}</p>${p.inStock ? `<form id="add-form" data-slug="${p.slug}">${unstitched(p) || !p.sizes?.length ? '' : `${p.bottoms?'<label>Bottom style <select name="bottom"><option>Shalwar</option><option>Pajama</option></select></label><br>':''}<label>Size <select aria-label="Size" name="size" required><option value="">Select size</option>${p.sizes.map(size => `<option ${p.soldOutSizes?.includes(size) ? 'disabled' : ''}>${esc(size)}</option>`).join('')}${p.customFit?'<option value="Custom">Custom size</option>':''}</select></label>${p.customFit?'<div data-measurements hidden></div>':''}<a href="${base}/size-guide"  target="_blank" rel="noopener">Size guide</a><br>`}<div class="qty-tools"><button type="button" data-step="-1" aria-label="Decrease quantity" disabled>−</button><output>1</output><button type="button" data-step="1" aria-label="Increase quantity">+</button></div><p role="status"></p><button class="cta">Add to bag</button></form>` : '<p>Sold out</p>'}<p><a href="${productUrl(p)}" target="_blank" rel="noopener">Open product page</a></p></div></article>`);
  const host=panel.querySelector('[data-measurements]');
  if(host){
    const picker=panel.querySelector('select[name=size]');
    const fit=MehrabFit.panel(host);
    host.readFit=fit.read;
    picker.onchange=()=>fit.show(picker.value==='Custom');
    picker.onchange();
  }
}

function showSaved() {
  openPanel(`<section class="bag-view"><h2 id="panel-title">Saved pieces</h2>${wishlist.length ? '<div class="products" style="margin-top:20px">'+wishlist.map(find).filter(Boolean).map(card).join('')+'</div>' : '<p>Tap the heart on any piece to save it here.</p>'}</section>`);
}

function updateCount() {
  $('count').textContent = bag.reduce((total,line) => total + line.qty, 0);
}

function showBag() {
  const total = bag.reduce((sum,line) => sum+find(line.slug).price*line.qty,0);
  openPanel(`<section class="bag-view"><h2 id="panel-title">Your bag</h2>${bag.map((line,index) => {
    const p = find(line.slug);
    return `<article class="bag-line">${productPhoto(p.images[0], '', {studio: true})}<div><a href="${productUrl(p)}" target="_blank" rel="noopener">${esc(title(p))}</a><small>${line.size ? esc(line.size)+' · ' : ''}${priceDisplay(p)}</small>${line.measurements?"<small>"+esc(MehrabFit.summary(line.measurements))+"</small>":""}<div class="qty-tools"><button data-line="${index}" data-change="-1" aria-label="Decrease quantity">−</button><b>${line.qty}</b><button data-line="${index}" data-change="1" ${line.qty>=20?"disabled":""} aria-label="Increase quantity">+</button><button data-line="${index}" data-change="0">Remove</button></div></div><strong>${money(p.price*line.qty)}</strong></article>`;
  }).join('')}${bag.length ? `<p><strong>Subtotal ${money(total)}</strong></p><p>Delivery fees can be adjusted by Mehrab before dispatch.</p><a class="cta" href="/checkout">Continue to checkout</a>` : '<p>Your bag is empty.</p>'}</section>`);
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-category], [data-product], [data-save], [data-image], [data-line]');
  if (!button) return;
  const data = button.dataset;
  if (data.category) {
    const fromTabs = button.parentElement.id === 'categories';
    category = filters.some(item => item[0] === data.category) ? data.category : 'all';
    if (data.reset !== undefined || !fromTabs) for (const id of ['query','fabric','collar','sort']) $(id).value = '';
    renderCatalog();
    if (fromTabs) document.querySelector('#categories .active').focus();
  } else if (data.product) {
    showProduct(find(data.product));
  } else if (data.save) {
    wishlist = wishlist.includes(data.save) ? wishlist.filter(slug => slug !== data.save) : [...wishlist,data.save];
    save('saved',wishlist);
    const inPanel = panel.contains(button);
    const grid = button.closest('.products');
    renderCatalog();
    renderFeatured();
    if (inPanel) showSaved();
    const replacement = (inPanel ? panel : grid)?.querySelector('[data-save="'+data.save+'"]');
    (replacement || $('close')).focus();
  } else if (data.image) {
    const photo = $('detail-img');
    photo.src = data.image;
    photo.style.setProperty('--product-mask', photoMask(data.image));
    photo.parentElement.classList.toggle('studio-photo', data.primary === 'true');
    for (const thumbnail of panel.querySelectorAll('[data-image]')) {
      thumbnail.setAttribute('aria-pressed', String(thumbnail === button));
    }
  } else if (data.line !== undefined) {
    const line=bag[Number(data.line)];
    if(!line)return;
    line.qty=data.change==='0'?0:line.qty+Number(data.change);
    bag = bag.filter(line => line.qty > 0);
    save('bag',bag);
    updateCount();
    showBag();
  }
});

panel.addEventListener('click',event=>{
  const btn=event.target.closest('#add-form [data-step]');
  if(!btn)return;
  const output=btn.form.querySelector('output');
  const n=Math.min(20,Math.max(1,Number(output.value)+Number(btn.dataset.step)));
  output.value=n;
  btn.form.querySelector('[data-step="-1"]').disabled=n<=1;
  btn.form.querySelector('[data-step="1"]').disabled=n>=20;
});
panel.addEventListener('submit', event => {
  event.preventDefault();
  const slug = event.target.dataset.slug;
  const fields=new FormData(event.target);
  const size=(fields.get('size')||'')+(fields.has('bottom')?' · '+fields.get('bottom'):'');
  const measurements=event.target.querySelector("[data-measurements]")?.readFit();
  const existing = !measurements && bag.find(line => line.slug === slug && line.size === size);
  const qty=Number(event.target.querySelector('output').value);
  if((existing?.qty||0)+qty>20){
    event.target.querySelector('[role=status]').textContent='Maximum 20 per size, including items in your bag.';return;
  }
  if (existing) existing.qty+=qty;
  else bag.push({slug,size,qty,measurements});
  save('bag',bag);
  updateCount();
  panel.close();
  $('toast').textContent = 'Added to your bag';
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'),2200);
});

$('close').onclick = () => panel.close();
panel.setAttribute('aria-labelledby','panel-title');
$('saved').onclick = showSaved;
$('bag').onclick = showBag;
$('search-link').onclick = () => {
  location.hash = 'shop';
  $('query').focus();
};
$('query').addEventListener('input',renderCatalog);
for (const id of ['fabric','collar','sort']) $(id).addEventListener('change',renderCatalog);
for (const fabric of [...new Set(catalog.map(p => p.fabric).filter(Boolean))].sort()) $('fabric').add(new Option(fabric));
restoreListing();
updateCount();
renderCatalog();
renderFeatured();

window.addEventListener('pageshow',event=>{
  const saved=history.state?.mehrabListing;
  if(saved&&Number.isFinite(saved.y)){
    requestAnimationFrame(()=>window.scrollTo({top:saved.y,behavior:'instant'}));
  }
  if(saved?.bagOpen){
    bag=load('bag',[]).filter(line=>find(line.slug));
    updateCount();showBag();
    panel.scrollTop=saved.bagScroll;
    history.replaceState({...history.state,mehrabListing:{...saved,bagOpen:false}},'');
    return;
  }
  if(!event.persisted)return;
  bag=load('bag',[]).filter(line=>find(line.slug));
  updateCount();
  if(panel.open&&panelContent.querySelector('.bag-line'))showBag();
});

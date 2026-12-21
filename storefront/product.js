const getProductElement = id => document.getElementById(id);
const requested = catalog.find(item => item.slug === (document.body.dataset.product || location.pathname.split('/').pop()));
if (requested) {
  const back=document.querySelector('header a.checkout-back');
  const isFabric=requested.collectionSlugs?.includes('unstitched')||/unstitched/i.test(requested.name);
  const source=document.referrer?new URL(document.referrer):null;
  const fromStore=source?.origin===location.origin&&['/','/shop','/collections/ready-to-wear','/collections/unstitched'].includes(source.pathname);
  if(back){
    if(isFabric){
      back.href='/collections/unstitched';
      back.textContent='Back to Unstitched';
    }
    if(fromStore){
      if(source.pathname!=='/')back.href=source.pathname+source.search;
      back.addEventListener('click',event=>{
        if(history.length<2||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
        event.preventDefault();
        history.back();
      });
    }
  }
  let current = defaultSuit(requested);
  if (current !== requested) history.replaceState(history.state,'','/products/' + current.slug + location.search + location.hash);
  const image = getProductElement('product-image');
  const gallery = getProductElement('product-thumbnails');
  const picker = getProductElement('product-size');
  const bottom=getProductElement('bottom-style'), bottomLabel=getProductElement('bottom-label');
  const note=getProductElement('fit-note');
  const measurementsPanel=MehrabFit.panel(note);
  picker.addEventListener('change',()=>measurementsPanel.show(picker.value==='Custom'));
  const tabs = getProductElement('collar-tabs');
  const panel = getProductElement('collar-panel');
  const result = getProductElement('product-result');
  const group = variantGroup(requested);
  const shippingCopy = JSON.parse(getProductElement('product-shipping-data')?.textContent || '{}');
  const setImage = path => {
    if (path) image.src = mediaUrl(path);
    else image.removeAttribute('src');
  };

  let quantity=1, photoIndex=0;
  function showQuantity(){
    for(const stepper of document.querySelectorAll('.piece-stepper')){
      stepper.querySelector('output').textContent=quantity;
      stepper.querySelector('[data-step="-1"]').disabled=!current?.inStock||quantity<=1;
      stepper.querySelector('[data-step="1"]').disabled=!current?.inStock||quantity>=20;
    }
    getProductElement('piece-total').textContent=current?'Rs '+(quantity*current.price).toLocaleString('en-PK'):'';
  }
  for(const btn of document.querySelectorAll('.piece-stepper button')){
    btn.onclick=()=>{
      quantity=Math.min(20,Math.max(1,quantity+Number(btn.dataset.step)));
      result.textContent='';
      showQuantity();
    };
  }
  function selectProduct(product, showCollar = false) {
    current = product;
    showQuantity();
    panel.removeAttribute('aria-label');
    getProductElement('group-product-name').textContent = groupTitle(product);
    if (!document.querySelector("link[rel=canonical]")) document.title = groupTitle(product) + ' · Mehrab Essentials';
    image.alt = product.name;
    const shared = suitPhotos(product);
    const photos = shared || product.images.map((path,i) => [path, 'Product photo ' + (i+1)]);
    const focus = showCollar && shared ? photos.length - 1 : 0;
    gallery.replaceChildren();
    const choose = index => {
      photoIndex=index;
      setImage(photos[index][0]);
      image.alt = groupTitle(product) + ' · ' + photos[index][1];
      Array.from(gallery.children).forEach((button,i) => button.setAttribute('aria-pressed', String(index === i)));
    };
    for (const [index,[path,label]] of photos.entries()) {
      const thumb = document.createElement('button');
      thumb.type = 'button';
      thumb.setAttribute('aria-label', 'Show ' + label);
      const img = document.createElement('img');
      img.alt = '';
      img.src = mediaUrl(path);
      thumb.append(img);
      thumb.onclick = () => choose(index);
      gallery.append(thumb);
    }
    if (photos.length) choose(focus);
    getProductElement('product-fabric').textContent = product.fabric || '';
    const price = getProductElement('product-price');
    const amount = value => 'Rs ' + value.toLocaleString('en-PK');
    price.textContent = amount(product.price);
    const shipping = getProductElement('product-shipping-copy');
    if(shipping)shipping.textContent=shippingCopy[product.slug]||'Delivery fee confirmed at checkout.';
    if (product.originalPrice > product.price) {
      const original = document.createElement('del');
      original.textContent = amount(product.originalPrice);
      price.prepend(original,' ');
      price.append(' · ' + product.discountPercent + '% off');
    }
    getProductElement('product-description').textContent = product.description?.startsWith('$') ? '' : product.description || '';
    const sizes = product.collectionSlugs.includes('unstitched') || /unstitched/i.test(product.name) ? [] : product.sizes || [];
    getProductElement('product-size-label').hidden = !sizes.length;
    picker.required = Boolean(sizes.length);
    picker.replaceChildren();
    bottomLabel.hidden=!product.bottoms;
    measurementsPanel.show(false);
    if (sizes.length) {
      picker.add(new Option('Select size',''));
      for (const size of sizes) {
        const option = new Option(size,size);
        option.disabled = product.soldOutSizes?.includes(size) || false;
        picker.add(option);
      }
      if(product.customFit) picker.add(new Option('Custom size','Custom'));
    }
    getProductElement('product-add').disabled = !product.inStock;
    getProductElement('product-mobile-add').disabled = !product.inStock;
    result.textContent = product.inStock ? '' : 'Sold out';
    for (const tab of tabs.children) {
      const active = tab.dataset.slug === product.slug;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active) panel.setAttribute('aria-labelledby',tab.id);
    }
  }

  getProductElement('group-product-name').textContent = groupTitle(requested);
  if (!document.querySelector("link[rel=canonical]")) document.title = groupTitle(requested) + ' · Mehrab Essentials';
  if (collarStyle(requested)) {
    const colors = getProductElement('product-color');
    const alternatives = groupProducts(catalog.filter(item => collarStyle(item)));
    for (const item of alternatives) colors.add(new Option(groupTitle(item), item.slug));
    colors.value = alternatives.find(item => variantGroup(item) === group).slug;
    getProductElement('product-color-label').hidden = alternatives.length <= 1;
    colors.addEventListener('change', () => { location.href = catalog.find(p=>p.slug===colors.value)?.productPath || '/products/' + colors.value; });
    for (const [style,label] of collarStyles) {
      const variant = catalog.find(item => variantGroup(item) === group && collarStyle(item)?.[0] === style);
      if (!variant) continue;
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.id = 'collar-' + style;
      tab.dataset.slug = variant.slug;
      tab.textContent = label;
      tab.setAttribute('role','tab');
      tab.setAttribute('aria-controls',panel.id);
      tab.onclick = () => {
        selectProduct(variant, true);
        if (!document.body.dataset.product) history.replaceState(null,'','/products/' + variant.slug);
      };
      tabs.append(tab);
    }
    tabs.hidden = false;
    panel.setAttribute('role','tabpanel');
    tabs.addEventListener('keydown', event => {
      const buttons = Array.from(tabs.children).filter(tab => !tab.disabled);
      const index = buttons.indexOf(event.target);
      if (index < 0 || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length-1 :
        (index + (event.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next].click();
      buttons[next].focus();
    });
  }
  selectProduct(current);
  // A colour may have no listed Sherwani. Require an explicit collar choice.
  if (collarStyle(current) && collarStyle(current)[0] !== 'sherwani-collar') {
    const shared = suitPhotos(current);
    if (shared) gallery.lastElementChild?.remove();
    for (const tab of tabs.children) tab.setAttribute('aria-selected','false');
    panel.removeAttribute('aria-labelledby');
    panel.setAttribute('aria-label','Choose a collar');
    getProductElement('product-description').textContent = '';
    getProductElement('product-price').textContent = '';
    bottomLabel.hidden=true;measurementsPanel.show(false);
    getProductElement('product-size-label').hidden = true;
    getProductElement('product-add').disabled = true;
    getProductElement('product-mobile-add').disabled = true;
    result.textContent = 'Select a collar to see price and sizes.';
    current = null;showQuantity();
  }
  const params=new URLSearchParams(location.search);
  const advertised=catalog.find(item=>item.slug===params.get('variant')&&variantGroup(item)===group);
  if(advertised){
    selectProduct(advertised,advertised!==requested);
    const size=params.get('size');
    if(size&&[...picker.options].some(o=>o.value===size&&!o.disabled))picker.value=size;
  }
  const restore=history.state?.mehrabPiece;
  if(restore){
    const variant=catalog.find(p=>p.slug===restore.slug&&variantGroup(p)===group);
    if(variant){
      quantity=restore.qty;
      selectProduct(variant,true);
      if(restore.bottom)bottom.value=restore.bottom;
      if([...picker.options].some(o=>o.value===restore.size&&!o.disabled))picker.value=restore.size;
      gallery.children[restore.photo]?.click();
    }
  }
  document.querySelector('a[href="/checkout"]').addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    history.replaceState({...history.state,mehrabPiece:{slug:current?.slug,size:picker.value,bottom:bottom.value,qty:quantity,photo:photoIndex,y:scrollY}},'');
  });
  window.addEventListener('pageshow',()=>{
    const saved=history.state?.mehrabPiece;
    if(saved)requestAnimationFrame(()=>scrollTo({top:saved.y,behavior:'instant'}));
  });
  measurementsPanel.show(picker.value==='Custom');
  const mobileBuy = document.querySelector('.product-mobile-buy');
  mobileBuy.hidden = false;
  const primaryButton = getProductElement('product-add');
  const mobileButton = getProductElement('product-mobile-add');
  mobileButton.addEventListener('click', event => {
    if (picker.required && !picker.value) {
      event.preventDefault();
      picker.scrollIntoView({block:'center'});
      picker.focus({preventScroll:true});
      picker.reportValidity();
    }
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      mobileBuy.hidden = entry.isIntersecting;
    }).observe(primaryButton);
  }
  getProductElement('product-form').onsubmit = event => {
    event.preventDefault();
    if (!current?.inStock) return;
    let bag;
    try { bag = JSON.parse(localStorage.getItem('mehrab-bag') || '[]'); }
    catch { bag = []; }
    if (!Array.isArray(bag)) bag = [];
    const size = current.bottoms ? picker.value+' · '+bottom.value : picker.value;
    const measurements=measurementsPanel.read();
    const existing = !measurements && bag.find(item => item.slug === current.slug && item.size === size);
    if((existing?.qty||0)+quantity>20){
      result.textContent='Maximum 20 per size. Already in bag: '+(existing?.qty||0)+'.';
      result.scrollIntoView({block:'center'});return;
    }
    if (existing) existing.qty += quantity;
    else bag.push({slug:current.slug,size,qty:quantity,measurements});
    localStorage.setItem('mehrab-bag',JSON.stringify(bag));
    window.dispatchEvent(new Event('mehrab:bag'));
    result.textContent = quantity+' added to your bag.';
    mobileButton.textContent = 'Added to bag';
    setTimeout(() => { mobileButton.textContent = 'Add to bag'; }, 1600);
  };
}

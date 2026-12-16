function buildTicker(rate,message=""){
  const hero=document.querySelector(".hero-slider");
  if(!hero || (!rate && !message))return;
  const bar=document.createElement("div");
  bar.className="offer-strip discount-ticker";
  const link=document.createElement(message?"div":"a");
  if(message){
    link.className="ticker-info";
    link.setAttribute("role","note");
    link.setAttribute("aria-label",message);
  }else{
  link.href="#shop";link.dataset.category=catalog.some(p=>p.inStock && p.originalPrice>p.price && p.discountPercent===rate)?"sale":"all";
  link.setAttribute("aria-label","Shop the sale · "+rate+"% off");
  }
  const track=document.createElement("span");
  track.setAttribute("aria-hidden","true");track.className="ticker-track";
  for(let i=0;i<2;i++){
    const segment=document.createElement("span");
    for(let j=0;j<5;j++){
      const text=document.createElement("span");
      text.dir="auto";text.textContent=message || rate+"% OFF   ·   Shop the sale";
      segment.append(text);
    }
    track.append(segment);
  }
  link.append(track);
  const pause=document.createElement("button");
  pause.type="button";
  function setPaused(value){
    bar.classList.toggle("paused",value);
    pause.setAttribute("aria-label",value?"Play ticker":"Pause ticker");
    pause.textContent=value?"▶":"Ⅱ";
  }
  setPaused(matchMedia("(prefers-reduced-motion: reduce)").matches);
  pause.onclick=()=>setPaused(!bar.classList.contains("paused"));
  bar.append(link,pause);hero.before(bar);
  if(message){
    const adjust=()=>{track.style.animationDuration=Math.max(18,track.scrollWidth/100)+"s";};
    adjust();window.addEventListener("resize",adjust);
  }
}

function showBanner(banner){
  if(!banner || location.hash)return;
  const key="mehrab-popup-"+banner.version;
  try{if(sessionStorage.getItem(key))return;}catch{}
  const modal=document.createElement("dialog");
  modal.className="image-offer";modal.setAttribute("aria-label",banner.title);
  const close=document.createElement("button");
  close.type="button";close.setAttribute("aria-label","Close banner");close.textContent="×";
  const image=document.createElement("img");
  image.alt=banner.title;
  const content=document.createElement(banner.target==="none"?"div":"a");
  if(banner.target!=="none"){
    content.href="#shop";content.dataset.category=banner.target;
    content.onclick=()=>modal.close();
  }
  content.append(image);modal.append(close,content);
  close.onclick=()=>modal.close();
  modal.onclick=e=>{if(e.target===modal)modal.close();};
  modal.onclose=()=>modal.remove();
  image.onload=()=>setTimeout(()=>{
    if(window.mehrabWelcomeShown||location.hash||document.querySelector("dialog[open]"))return;
    document.body.append(modal);modal.showModal();
    try{sessionStorage.setItem(key,"1");}catch{}
  },1100);
  image.src="/popup-image/"+banner.id+"?v="+banner.version;
}
if(typeof storePromo!=="undefined"){
  if(storePromo.ticker)buildTicker(storePromo.rate,storePromo.message);
  showBanner(storePromo.popup);
}

const slider = document.querySelector('.hero-slider');
if (slider?.querySelector('.hero-controls')) {
  const slides = [...slider.querySelectorAll('.hero-slide')];
  const dots = slider.querySelector('#hero-dots');
  const buttons = slides.map((slide, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', 'Show ' + slide.getAttribute('aria-label') + ' banner');
    button.addEventListener('click', () => showSlide(index));
    dots.append(button);
    return button;
  });
  let current = 0;
  function showSlide(index, announce = true) {
    current = (index + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      slide.hidden = i !== current;
      buttons[i].setAttribute('aria-current', String(i === current));
    });
    if (announce) slider.querySelector('#hero-status').textContent = slides[current].getAttribute('aria-label');
  }
  slider.querySelector('#hero-prev').addEventListener('click', () => showSlide(current - 1));
  slider.querySelector('#hero-next').addEventListener('click', () => showSlide(current + 1));
  slider.querySelector('.hero-controls').addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    showSlide(current + (event.key === 'ArrowRight' ? 1 : -1));
  });
  let start;
  slider.addEventListener('touchstart', event => { start = event.changedTouches[0]; }, {passive:true});
  slider.addEventListener('touchend', event => {
    if (!start) return;
    const end = event.changedTouches[0];
    const dx = end.clientX - start.clientX;
    const dy = end.clientY - start.clientY;
    start = null;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.5) showSlide(current + (dx < 0 ? 1 : -1));
  }, {passive:true});
  slider.querySelector('.hero-controls').hidden = false;
  showSlide(0, false);
}

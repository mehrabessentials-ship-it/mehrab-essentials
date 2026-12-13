const promotion = document.getElementById('promo-modal');

if (promotion) {
  const key = 'mehrab-promotion-' + promotion.dataset.rate;
  let shown = false;
  try { shown = sessionStorage.getItem(key) === '1'; } catch {}
  const closePromotion = () => promotion.close();
  promotion.querySelector('.offer-close').addEventListener('click', closePromotion);
  promotion.querySelector('a').addEventListener('click', closePromotion);
  promotion.addEventListener('click', event => {
    if (event.target !== promotion) return;
    const bounds = promotion.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) closePromotion();
  });
  if (!shown) {
    setTimeout(() => {
      if (document.querySelector('dialog[open]') || location.hash) return;
      promotion.showModal();
      try { sessionStorage.setItem(key,'1'); } catch {}
    }, 1100);
  }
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

for (const preview of document.querySelectorAll('[data-mobile-preview]')) {
  const form = preview.closest('form');
  const image = preview.querySelector('img');
  const initial = image.getAttribute('src');
  const desktop = form.querySelector('.slide-preview[alt="Current banner image"]')?.getAttribute('src');
  let generation = 0;
  const update = () => {
    for (const [selector, name] of [['strong','title'],['p','description'],['span','label']]) {
      preview.querySelector(selector).textContent = form.elements[name].value;
    }
    const current = ++generation;
    const mobileRemoved = form.elements.remove_mobile?.checked;
    const mobileFile = form.querySelector('[data-photo-input="mobile_data"]').files[0];
    const desktopFile = form.querySelector('[data-photo-input="image_data"]').files[0];
    const useExistingMobile = initial && initial !== desktop && !mobileRemoved && !mobileFile;
    const file = mobileFile || (!useExistingMobile && desktopFile);
    if (file && file.size <= 3000000) {
      const reader = new FileReader();
      reader.onload = () => {
        if (generation !== current) return;
        image.src = reader.result;
        image.hidden = false;
      };
      reader.readAsDataURL(file);
      return;
    }
    const source = mobileRemoved ? desktop : initial;
    image.hidden = !source;
    if (source) image.src = source;
  };
  form.addEventListener('input', update);
}

for (const form of new Set([...document.querySelectorAll('[data-photo-input]')].map(input => input.form))) {
  const fields = [...form.querySelectorAll('[data-photo-input]')];
  let ready = false;
  let reading = false;

  for (const field of fields) {
    field.addEventListener('change', () => field.setCustomValidity(''));
  }

  form.addEventListener('submit', async event => {
    const selected = fields.filter(field => field.files.length);
    if (ready || !selected.length) return;
    event.preventDefault();
    if (reading) return;
    reading = true;
    try {
      for (const field of fields) {
        form.elements[field.dataset.photoInput || 'photo_data'].value = '';
      }
      for (const field of selected) {
        const file = field.files[0];
        if (file.size > 3000000) {
          field.setCustomValidity('Choose an image up to 3 MB.');
          field.reportValidity();
          return;
        }
        try {
          form.elements[field.dataset.photoInput || 'photo_data'].value = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        } catch {
          field.setCustomValidity('The image could not be read.');
          field.reportValidity();
          return;
        }
      }
      ready = true;
      form.requestSubmit();
    } finally {
      ready = false;
      reading = false;
    }
  });
}

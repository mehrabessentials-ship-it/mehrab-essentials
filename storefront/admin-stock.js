for (const form of document.querySelectorAll('[data-stock-form]')) {
  const {previous, quantity, mode} = form.elements;
  const preview = form.querySelector('[data-stock-preview]');
  form.addEventListener('input', () => {
    const entered = quantity.valueAsNumber;
    const current = Number(previous.value);
    const next = mode.value === 'add' ? current + entered : entered;
    preview.textContent = Number.isInteger(next) && next >= 0 && next <= 1000000
      ? 'Available stock: ' + current + ' → ' + next
      : 'Current quantity: ' + current;
  });
}

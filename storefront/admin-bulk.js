const form = document.getElementById('bulk-upload');
const picker = document.getElementById('bulk-file');
picker.addEventListener('change', () => picker.setCustomValidity(''));
form.addEventListener('submit', event => {
  if (form.elements.sheet.value) return;
  event.preventDefault();
  const file = picker.files[0];
  if (!file) return;
  if (file.size > 500000 || !/\.(csv|xlsx)$/i.test(file.name)) {
    picker.setCustomValidity('Choose a CSV or XLSX file up to 500 KB.');
    picker.reportValidity();
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    form.elements.sheet.value = reader.result.split(',')[1];
    form.elements.extension.value = file.name.split('.').pop().toLowerCase();
    form.requestSubmit();
    form.elements.sheet.value = '';
  };
  reader.onerror = () => {
    picker.setCustomValidity('This file could not be read.');
    picker.reportValidity();
  };
  reader.readAsDataURL(file);
});

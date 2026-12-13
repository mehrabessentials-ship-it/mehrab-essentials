const dismiss = document.querySelector('[data-dismiss-message]');
if (dismiss) {
  dismiss.addEventListener('click', () => {
    dismiss.closest('.message-toast').remove();
    const url = new URL(location.href);
    url.searchParams.delete('message');
    history.replaceState(null, '', url);
    document.querySelector('#messages button[type="submit"], #messages form button:not([type])')?.focus({preventScroll:true});
  });
}

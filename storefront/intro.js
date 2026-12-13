if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    try {
      if (!sessionStorage.getItem('mehrab-intro')) {
        sessionStorage.setItem('mehrab-intro', 'shown');
        document.documentElement.classList.add('show-intro');
      }
    } catch { /* The storefront works when session storage is unavailable. */ }
  }

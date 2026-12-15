const collarStyles = [
  ['sherwani-collar', 'Sherwani Collar'],
  ['shirt-collar', 'Shirt Collar'],
  ['round-neck', 'Round Collar'],
];

function collarStyle(product) {
  return collarStyles.find(([suffix]) => product.slug.endsWith('-' + suffix + '-shalwar-kameez'));
}

function variantGroup(product) {
  const style = collarStyle(product);
  if (!style) return product.slug;
  const fit = product.slug.replace(/-(sherwani-collar|shirt-collar|round-neck)-shalwar-kameez$/, '');
  return fit.replace(/^mehrab-(formal|classic|essential)-/, 'mehrab-');
}

function groupTitle(product) {
  const key = variantGroup(product);
  if (key === 'mehrab-smoky-grey' && /^Mehrab Formal Smoky Grey /i.test(product.name)) return 'Charcoal';
  const name = product.name.replace(/^Mehrab\s+/i, '').replace(/\s+Shalwar Kameez$/i, '');
  return collarStyle(product)
    ? name.replace(/^(Formal|Classic|Essential)\s+/i, '').replace(/\s+(Sherwani Collar|Shirt Collar|Round Neck|Round Collar)$/i, '')
    : name;
}

function groupProducts(products) {
  const groups = new Map();
  for (const p of products) {
    const key = variantGroup(p);
    if (!groups.has(key) || !groups.get(key).inStock && p.inStock) groups.set(key, p);
  }
  return Array.from(groups.values());
}

function mediaUrl(path) {
  return path.startsWith('https://res.cloudinary.com/') ? path : '/' + path;
}

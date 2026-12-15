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

function defaultSuit(product) {
  if (!collarStyle(product)) return product;
  const key = variantGroup(product);
  return catalog.find(p => collarStyle(p)?.[0] === 'sherwani-collar' && variantGroup(p) === key) || product;
}

// Match both the imported collection and Studio filenames, including older two-photo variants.
function suitPhotos(product) {
  if (!collarStyle(product)) return null;
  const all = catalog.filter(p => variantGroup(p) === variantGroup(product)).flatMap(p => p.images);
  const front = all.find(path => /\/(band|sherwani)-front\.webp$/i.test(path));
  const side = all.find(path => /\/(band-side|sherwani-three-quarter)\.webp$/i.test(path));
  const cuff = all.find(path => /\/(sherwani-)?cuff\.webp$/i.test(path));
  const neck = product.images.find(path => /\/(sherwani-neck|shirt-neck|round-neck|band|shirt|round)\.webp$/i.test(path));
  if (!neck) return null;
  return [[front,'Full suit front view'],[side,'Full suit side view'],[cuff,'Sleeves focused'],[neck,collarStyle(product)[1]]].filter(([path]) => path);
}

function groupProducts(products) {
  const groups = new Map();
  for (const p of products) {
    const key = variantGroup(p);
    if (!groups.has(key) || !groups.get(key).inStock && p.inStock) groups.set(key, p);
  }
  return Array.from(groups.values(), defaultSuit);
}

function mediaUrl(path) {
  return path.startsWith('https://res.cloudinary.com/') ? path : '/' + path;
}

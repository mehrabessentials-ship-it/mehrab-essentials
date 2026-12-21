// A custom cut can only consume shared fabric, never a size-specific unit.
export const fitStock = `(SELECT count(DISTINCT s.pool)=1 AND count(*)=json_array_length(p.sizes)
  FROM stock s WHERE s.slug=p.slug AND s.size IN (SELECT value FROM json_each(p.sizes))) AS sharedFit`;

export function fitOptions(p,sizes) {
  const bottoms=!!sizes.length && !/unstitched|waistcoat/i.test(p.name) &&
    /shalwar.kameez|stitched|kurta.pajama/i.test(p.name+' '+p.slug);
  return {bottoms,customFit:bottoms && !!p.sharedFit};
}

export function selection(p,value) {
  if ((p.sizes.length?p.sizes:['']).includes(value)) return {size:value};
  if (!p.bottoms || typeof value!=='string') return null;
  const match=/^(.+) · (Shalwar|Pajama)$/.exec(value);
  if (!match) return null;
  const size=match[1]==='Custom' && p.customFit ? p.sizes[0] : match[1];
  return p.sizes.includes(size) ? {size,display_size:value} : null;
}

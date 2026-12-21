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

const dimensions=['Length','Shoulder','Chest','Waist','Hip','Sleeve length','Armhole','Cuff','Neck',
  'Bottom length','Bottom waist','Seat','Thigh','Leg opening'];

export function measuredFit(fit,values){
  if(!fit?.display_size?.startsWith('Custom · '))return fit;
  if(!values || typeof values!=='object' || Array.isArray(values))return null;
  const measurements={};
  for(const key of dimensions){
    const n=values[key];
    if(!Number.isFinite(n)||n<1||n>120||Math.round(n*100)/100!==n)return null;
    measurements[key]=n;
  }
  return {...fit,measurements};
}

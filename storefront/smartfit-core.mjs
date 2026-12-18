// Experimental framing and pose checks. These are not tailoring measurements.
export const steps = ['front', 'right', 'left'];
export const edges = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,31],[28,32]];
const mid = (a,b) => (a+b)/2;
const visible = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility ?? 0) >= .55;
const result = (message, ok=false, metrics=null) => ({message,ok,metrics});
export function assess(poses, step, front, aspect=1) {
  if (!poses?.length) return result('Find a clear space and step into the frame.');
  if (poses.length > 1) return result('Only one person should be in the frame.');
  const p=poses[0];
  const near = [11,12].filter(i=>visible(p[i]));
  const legs = [27,28].filter(i=>visible(p[i]));
  const hips = [23,24].filter(i=>visible(p[i]));
  if (!visible(p[0]) || !near.length || !legs.length || !hips.length) return result('Make sure your head and both feet are in view.');
  const full = p.filter(visible);
  const top=Math.min(...full.map(v=>v.y)), bottom=Math.max(...full.map(v=>v.y));
  const left=Math.min(...full.map(v=>v.x)), right=Math.max(...full.map(v=>v.x));
  const height=bottom-top, center=mid(left,right);
  if(top<.055 || bottom>.945 || left<.04 || right>.96 || height>.86) return result('Move a little backwards.');
  if(height<.57) return result('Move a little closer.');
  if(center<.39 || center>.61) return result('Move towards the centre of the frame.');
  if(Math.abs(mid(p[11].x,p[12].x)-mid(p[23].x,p[24].x))>.10) return result('Stand upright without leaning.');
  const shoulderSpan=Math.abs(p[11].x-p[12].x)*aspect/height;
  const noseOffset=(p[0].x-mid(p[11].x,p[12].x))*aspect/height;
  const metrics={height,shoulderSpan,noseOffset,center};
  if(step==='front'){
    if(![11,12,15,16,23,24,27,28,31,32].every(i=>visible(p[i]))) return result('Keep your shoulders, arms and feet visible.');
    if(shoulderSpan<.18 || Math.abs(noseOffset)>.045) return result('Face the camera directly.');
    if(Math.abs(p[15].x-p[23].x)<.035 || Math.abs(p[16].x-p[24].x)<.035) return result('Move your arms slightly away from your body.');
  } else {
    if(!front || shoulderSpan>front.shoulderSpan*.62) return result(step==='right'?'Turn 90° to your right.':'Turn 90° to your left.');
    const direction=step==='right'?-1:1;
    if(noseOffset*direction<.019) return result(step==='right'?'Face your right, not the camera.':'Face your left, not the camera.');
    if(Math.abs(height-front.height)>.12) return result('Stay on the same spot as your first scan.');
  }
  return result('Perfect. Hold still.',true,metrics);
}
export function moved(previous, next) {
  if(!previous || !next) return true;
  return Math.abs(previous.center-next.center)>.018 ||
    Math.abs(previous.height-next.height)>.018 ||
    Math.abs(previous.noseOffset-next.noseOffset)>.018 ||
    Math.abs(previous.shoulderSpan-next.shoulderSpan)>.025;
}

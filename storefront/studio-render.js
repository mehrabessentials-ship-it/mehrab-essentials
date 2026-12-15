const templates=new Map();
export async function render(index,hex,strength,gain,light,finish){
 const k=index===7?1:index===8?2:index;
 const styleChoice={selectedIndex:Number(index>=7)},finishMode={selectedIndex:finish};
 const rgb=hex.slice(1).match(/../g).map(c=>parseInt(c,16)+light);
 if(!templates.has(index)&&templates.size>=4)templates.delete(templates.keys().next().value);
 if(!templates.has(index))templates.set(index,prepare('/studio/'+index+'.webp',index).catch(e=>{templates.delete(index);throw e}));
 const {src,m,tone,mid,w,h,base}=await templates.get(index);
 const canvas=document.createElement('canvas');
canvas.width=w;canvas.height=h;let ctx=canvas.getContext('2d'),out=new ImageData(new Uint8ClampedArray(src.data),w,h),d=out.data;
for(let j=0;j<m.length;j++){if(!m[j])continue;let t=((base[j]+strength*(tone[j]-base[j]))/mid-1)*gain,a=m[j]/255;
for(let l=0;l<3;l++){let v=Math.min(255,Math.max(0,rgb[l])),i=j*4+l;
let val=t<0?v*(1+Math.max(-1,t)):(v+(255-v)*(1-1/(1+t*(v+22)/Math.max(1,255-v))));
d[i]+=a*(val-d[i])}}
ctx.putImageData(out,0,0);{alignFront(ctx,out,k,w,h);hardware(ctx,k,w,h)}
 return canvas;
function fabricBase(m,tone,w,h,k,mid){
 const full=[1,2,7,8].includes(k);
 const small=w===496;
 const yScale=small?1:2;
 const mean=new Float32Array(m.length),weight=new Float32Array(m.length),tmp=new Float32Array(m.length);
 function box(a,out,stride,len,lines,step,r){
 for(let line=0;line<lines;line++){
 let offset=line*step,sum=0;
 for(let i=-r;i<len;i++){
 if(i+r<len)sum+=a[offset+(i+r)*stride];
 if(i>r)sum-=a[offset+(i-r-1)*stride];
 if(i>=0)out[offset+i*stride]=sum/(2*r+1)
 }}}
 function blur(a,r){box(a,tmp,1,w,h,w,r);box(tmp,a,w,h,w,1,r)}
 for(let i=0;i<m.length;i++){weight[i]=m[i]/255;mean[i]=weight[i]*tone[i]}
 const base=new Float32Array(m.length);
 let r=full?2*yScale:4*yScale;
 blur(weight,r);blur(mean,r);
 for(let i=0;i<m.length;i++)if(m[i])base[i]=mean[i]/weight[i];
 r=full?6*yScale:17*yScale;
 blur(weight,r);blur(mean,r);blur(weight,r);blur(mean,r);
 for(let i=0;i<m.length;i++){
 if(!m[i])continue;
 let broad=mean[i]/weight[i],local=base[i],raw=tone[i],diff=raw-local;
 let seam=Math.min(1,Math.max(0,(Math.abs(diff)-6)/14));
 let depth=Math.min(1,Math.abs(local-broad)/(full?14:22));
 let shade=broad+(local-broad)*depth+diff*seam*.88;
 let z=(shade-mid)/mid;
 let strength=(full?.5:.19)+Math.min(1,Math.abs(z)*4)*(full?.34:.58);
 if(z<0)strength*=1-.28*Math.min(1,-z*2);
 let x=(i%w)/w,y=i/m.length;let structure=small&&k>=3&&k<=5?Math.max(Math.min(1,Math.max(0,(.44-y)*14)),Math.min(1,Math.max(0,(.068-Math.abs(x-.506))*60))):0;let retain=structure*.62+.16*seam; base[i]=mid*(1+z*strength)*(1-retain)+raw*retain;
 }
 return base
}
function prepare(url,k){return new Promise((resolve,reject)=>{let im=new Image;im.onload=()=>{
let c=document.createElement('canvas'),w=c.width=im.width,h=c.height=im.height,x=c.getContext('2d');x.drawImage(im,0,0);
let src=x.getImageData(0,0,w,h),d=src.data,m=new Uint8Array(w*h),tone=new Float32Array(w*h),hist=new Uint32Array(256),count=0;
for(let j=0;j<m.length;j++){let i=j*4,r=d[i],g=d[i+1],b=d[i+2],y=j/m.length,v=(r*.3+g*.55+b*.15)|0;
if(([1,2,7,8].includes(k)&&y>.89)||v>180)continue;
let a=Math.min(1,(r-g-3)/15,(r-b-4)/17,(180-v)/35,(k==5?22:k==6||k==9?26:14)-(g-b)*.8);
if((k==6||k==9)&&y>.745&&(j%w)/w>.51&&y>.934-.255*(j%w)/w)continue;if((k===6||k===9)&&Math.abs((j%w)-410-(j/w-450)*.27)<30&&Math.abs(j/w-450+((j%w)-410)*.27)<61)continue;if(a<=0)continue;m[j]=255*a;tone[j]=v;if(a>.8){hist[v]++;count++}}
let mid=1;while(mid<254&&(count-=2*hist[mid])>0)mid++;
resolve({src,m,tone,mid,w,h,base:fabricBase(m,tone,w,h,k,mid)})};im.onerror=()=>reject(new Error("Photo could not load. Try again."));im.src=url})}
function alignFront(ctx,out,k,w,h){
 if(k<1||k>5)return;
 const shirt=styleChoice.selectedIndex;
 const [x,ys]=[null,shirt?[159,[56.2,70.5,85,100.9]]:[159,[53.4,70.5,85,100.9]],shirt?[149,[56,70.1,84.8,101]]:[149,[59.5,70.1,84.8,101]],[162,[125.5,221.5,297.5,371.5]],[162,[143,221.5,297.5,371.5]],[162,[151.5,222,298,371.5]]][k];
 const sx=w/320,sy=h/400,d=out.data;
 function remove(cx,cy,rx,ry,dx){
 for(let v=-ry;v<=ry;v++)for(let u=-rx;u<=rx;u++){
 let r=Math.hypot(u/rx,v/ry);if(r>=1)continue;
 let t=(v+ry)/(2*ry),a=Math.min(1,(1-r)*7);
 for(let c=0;c<3;c++){
 let i=((cy+v)*w+cx+u)*4+c;
 let top=d[((cy-ry)*w+cx+u-dx)*4+c],bottom=d[((cy+ry)*w+cx+u+dx)*4+c];
 d[i]+=a*(top*(1-t)+bottom*t-d[i]);
 }}}
 if(k===1&&!shirt)remove(560,204,9,8,0);
 if(k===3)remove(535,533,33,34,6);
 const src=d.slice(),step=(ys[3]-ys[0])/3;
 for(let y=Math.ceil(ys[0]*sy);y<ys[3]*sy;y++){
 let t=(y/sy-ys[0])/step,n=Math.floor(t),p=(ys[n]+(ys[n+1]-ys[n])*(t-n))*sy;
 let row=Math.floor(p),q=p-row,r=k>2?45:10;
 for(let j=Math.floor((x-r)*sx);j<(x+r)*sx;j++){
 let a=Math.min(1,Math.max(0,(1-Math.abs(j/sx-x)/r)*2.4));
 for(let c=0;c<3;c++){let i=(y*w+j)*4+c,b=(row*w+j)*4+c;
 d[i]+=a*(src[b]*(1-q)+src[b+w*4]*q-d[i]);}
 }}
 ctx.putImageData(out,0,0);

ctx.save();ctx.scale(w/320,h/400);
if(k===5){
ctx.fillStyle='white';
ctx.fill(new Path2D('M-1 -1 H91 Q89 3 84 5 L82 8 Q69 14 71 22 L72 25 L59 76 Q56 77 51 84 L-1 110 Z M155 -1 H321 V181 Q315 142 295 130 L193 95 L186 84 L181 32 Q191 23 173 14 L166 6 Z'))
}
ctx.restore()}
function hardware(ctx,k,w,h){if(finishMode.selectedIndex)return;
if(!k)return;
let shirt=styleChoice.selectedIndex;
let points=[[],shirt?[[160,56.2],[159.3,71.1],[159.3,86],[159.2,100.9]]:[[159.9,53.4],[159.3,69.23],[159.3,85.07],[159.2,100.9]],shirt?[[153.7,56],[149.3,71],[146.3,86],[144.5,101]]:[[152.3,59.5],[149.3,73.33],[146.3,87.17],[144.5,101]],[[144.5,125.5],[165,207.5],[174,289.5],[178,371.5]],[[147.4,143],[165,219.17],[174,295.33],[178,371.5]],[[152.5,151.5],[165,224.83],[174,298.17],[178,371.5]],[[133,180.5],[162,276.5]]][k];
ctx.save();ctx.scale(w/320,h/400);
for(let [x,y] of points){
ctx.save();ctx.translate(x,y);let r=k<3?1.45:k===6?6.9:k===4&&y===143?5.4:6.25;ctx.scale(r*(k===2?.72:.92),r);
let g=ctx.createLinearGradient(-.7,-.7,.7,.7);
['#765434','#fff1c8','#c8a471','#6a492d','#ffe6b3','#8e6741'].forEach((c,i)=>g.addColorStop(i/5,c));
function ring(rad,color,size){ctx.beginPath();ctx.arc(0,0,rad,0,Math.PI*2);ctx.lineWidth=size;ctx.strokeStyle=color;ctx.stroke()}
ctx.globalAlpha=.7;ring(.92,'#211d19',.19);ring(.92,g,.105);
ctx.restore()}
ctx.restore();
}
}

const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const pkTime=seconds=>new Date(seconds*1000+18000000).toISOString().slice(0,16);
const parsePK=value=>Math.floor(Date.parse(value+":00+05:00")/1000);
const metricText=data=>Object.entries(data).map(([key,value])=>key.replaceAll("_"," ")+": "+(value===null?"—":value)).join(" · ");
const dollars=n=>"\$"+(n/1000000).toFixed(2);
export function setupSocial(find,api,notice,withFeedback){
 const form=find("social-settings"),posts=find("social-posts"),metrics=find("social-metrics"),insights=find("social-insights");
 let generation=0;
 const mutate=async(action)=>{await api("/admin/social",action);await load();};
 const actionButton=(text,action)=>{const b=node("button",text);b.type="button";b.onclick=()=>withFeedback(b,action);return b;};
 async function load(){
  const ticket=++generation;const d=await api("/admin/social");if(ticket!==generation)return;
  for(const key of ["mode","channels","hour_pkt","days_per_week","ai_enabled"])form.elements[key].value=d.settings[key];
  form.elements.budget.value=(d.settings.budget_microusd/1e6).toFixed(2);
  const g=d.gates;
  find("social-gates").textContent="Scheduler: "+(d.scheduler?"enabled":"off")+" · Live publishing: "+(g.publish?"enabled":"locked")+" · Paid captions: "+(g.ai?"configured":"locked")+" · Image conversion: "+(g.images?"configured":"off")+" · Meta account configuration: Instagram "+(g.instagram?"present":"missing")+", Facebook "+(g.facebook?"present":"missing")+". Configuration is not proof of authorization.";
  metrics.replaceChildren(...[
    ["Drafts",d.posts.filter(p=>p.state==="draft").length],
    ["Published channel jobs",d.jobs.filter(j=>j.status==="published").length],
    ["Needs review",d.jobs.filter(j=>j.status==="review"||j.status==="publishing").length],
    ["AI budget reserved",dollars(d.budget?.reserved_microusd||0)+" / "+dollars(d.settings.budget_microusd)]
  ].map(([label,value])=>{const card=node("div",undefined,"social-metric");card.append(node("span",label),node("strong",value));return card;}));
  posts.replaceChildren();
  for(const p of d.posts){
   const card=node("article",undefined,"social-post");
   const img=node("img");img.src=p.image_path;img.alt=p.product_name;img.loading="lazy";
   const body=node("div",undefined,"social-post-body");
   body.append(node("h4",p.product_name),node("p",p.state+" · "+(p.ai_used?"AI caption":"Template caption")+" · "+pkTime(p.scheduled_at).replace("T"," ")+" PKT"));
   const jobs=d.jobs.filter(j=>j.post_id===p.id);
   for(const j of jobs)body.append(node("p",j.channel+": "+j.status+(j.issue?" — "+j.issue:"")+(j.provider_id?" · ID "+j.provider_id:""),"social-job"));
   const caption=node("textarea");caption.value=p.caption;caption.rows=6;caption.maxLength=2000;caption.setAttribute("aria-label","Caption");caption.readOnly=p.state!=="draft";body.append(caption);
   if(p.state==="draft"){
    const time=node("input");time.type="datetime-local";time.value=pkTime(Math.max(p.scheduled_at,Math.floor(Date.now()/1000)+120));time.setAttribute("aria-label","Scheduled Pakistan time");
    body.append(time,actionButton("Approve & schedule",()=>mutate({action:"approve",id:p.id,caption:caption.value,scheduled_at:parsePK(time.value)})));
   }
   if(["draft","approved"].includes(p.state))body.append(actionButton("Cancel queued publication",async()=>{if(confirm("Cancel all queued jobs for this post? Already published posts are not removed."))await mutate({action:"cancel",id:p.id});}));
   card.append(img,body);posts.append(card);
  }
  if(!d.posts.length)posts.append(node("p","No posts yet. Create a free draft to preview a product showcase."));
  insights.replaceChildren();
  for(const m of d.metrics){
   let data;try{data=JSON.parse(m.data);}catch{continue;}
   const title=m.subject==="account"?"Account":d.posts.find(p=>p.id===m.subject)?.product_name||"Post";
   insights.append(node("p",m.day+" · "+m.channel+" · "+title+" — "+(metricText(data)||"Unavailable")));
  }
  if(!d.metrics.length)insights.append(node("p","No snapshots yet. Enable the read-only analytics integration after authorization."));
 }
 form.onsubmit=e=>{e.preventDefault();withFeedback(form.querySelector("button"),async()=>{
  const f=form.elements;
  if(f.mode.value==="automatic"&&!confirm("Automatic mode may publish without approval once the external publishing switch is enabled. Continue?"))return;
  await mutate({action:"settings",mode:f.mode.value,channels:f.channels.value,hour_pkt:Number(f.hour_pkt.value),days_per_week:Number(f.days_per_week.value),ai_enabled:Number(f.ai_enabled.value),budget_microusd:Math.round(Number(f.budget.value)*1e6)});
 });};
 find("social-generate").onclick=e=>withFeedback(e.currentTarget,()=>mutate({action:"generate"}));
 return {load,clear(){generation++;form.reset();posts.replaceChildren();metrics.replaceChildren();insights.replaceChildren();find("social-gates").textContent="";}};
}

const el=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const money=n=>'Rs '+Number(n).toLocaleString('en-PK');
const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Karachi',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
let latest=0;
export async function renderTraffic(api){
  const root=document.getElementById('traffic-body'), request=++latest;
  const days=document.getElementById('traffic-range').value;
  root.textContent='Loading store activity…';
  let data;
  try{data=await api('/admin/traffic?days='+days)}
  catch(error){if(request===latest)root.textContent='Could not load store activity. Try Refresh.';throw error}
  if(request!==latest||document.getElementById('owner').hidden)return;
  const cards=el('div','','traffic-grid');
  function card(title,value,note){
    const box=el('div','','traffic-card');
    box.append(el('span',title),el('strong',value.toLocaleString('en-PK')),el('small',note));
    cards.append(box);
  }
  card('Sessions',data.sessions,'30 min inactivity starts a new session');
  card('Page views',data.views,'Storefront and checkout');
  card('Recent sessions',data.recent,'Page view in the last 5 minutes');
  const byStage=Object.fromEntries(data.totals.map(t=>[t.stage,t]));
  for(const [key,title] of [['cart','Abandoned carts'],['checkout','Abandoned checkouts']]){
    const total=byStage[key];
    card(title,total?.n||0,money(total?.amount||0)+' in items');
  }
  card('Converted bags',byStage.ordered?.n||0,'Order placed, including later cancellations');
  root.replaceChildren(el('p','Only opted-in visits are counted. Bags are grouped by last activity. After 30 minutes of inactivity each open bag appears in just one abandonment category. Values exclude delivery.'),cards);
  const charts=el('div','','traffic-charts');
  for(const [title,values,key] of [['Sessions by day',data.daily,'day'],['First visit source',data.sources,'source']]){
    const chart=el('details');
    chart.open=key==='source'||days!=='30';
    chart.append(el('summary',title));
    const max=Math.max(1,...values.map(x=>x.sessions));
    for(const row of values){
      const line=el('div','','traffic-line');
      const bar=el('progress');
      bar.max=max;bar.value=row.sessions;
      line.append(el('span',row[key]),bar,el('b',String(row.sessions)));
      chart.append(line);
    }
    if(!values.length)chart.append(el('p','No measured visits yet.'));
    charts.append(chart);
  }
  root.append(charts);
  geography(root,data.locations||[],api,days,request);
  root.append(el('h2','Abandoned bags'));
  const filter=el('select');
  filter.setAttribute('aria-label','Abandonment stage');
  for(const [label,value] of [['All stages',''],['Cart only','cart'],['Checkout started','checkout']])filter.add(new Option(label,value));
  const list=el('div');
  root.append(filter,el('p','Latest 100 across both stages · Pakistan time'),list);
  filter.onchange=()=>{
    list.replaceChildren();
    for(const row of data.bags){
      if(filter.value&&row.stage!==filter.value)continue;
      const entry=el('article','','traffic-entry');
      entry.append(el('strong',row.stage==='cart'?'Cart only':'Checkout started'),
        el('span',time.format(new Date(row.seen*1000))),
        el('span',JSON.parse(row.items).map(x=>[x.name,x.size,'× '+x.qty].filter(Boolean).join(' · ')).join(' / ')),
        el('b',money(row.subtotal)));
      list.append(entry);
    }
    if(!list.children.length)list.append(el('p','No matching abandoned bags.'));
  };
  filter.onchange();
  await reminderPanel(root,api,days,request);
}

async function reminderPanel(root,api,days,request){
  const panel=el('section','','traffic-card');
  root.append(panel);
  async function refresh(openId){
    const data=await api('/admin/reminders?days='+days);
    if(request!==latest||document.getElementById('owner').hidden)return;
    panel.replaceChildren(el('h2','Email signup & reminders'));
    const toggle=el('button',data.enabled?'Pause reminders':'Enable reminders');
    toggle.type='button';toggle.disabled=!data.ready;
    panel.append(el('p',data.ready?'Optional email consent · 1h, 24h and 48h · up to 30 attempts per UTC day. Pausing stops new captures and sends.':'Set RESEND_API_KEY, RECOVERY_FROM and Turnstile before enabling.'),toggle);
    function action(button,body,prompt){
      button.onclick=async()=>{
        if(!confirm(prompt))return;
        button.disabled=true;
        const note=el('p',body.id?'Requesting email…':'Saving…');
        note.setAttribute('role','status');button.after(note);
        let feedback;
        try{await api('/admin/reminders',body);feedback=body.id?'Accepted by Resend. Check delivery in Resend Emails.':'Saved.'}
        catch(error){feedback=error.message}
        try{await refresh(body.id)}catch{button.disabled=false}
        note.textContent=feedback;
        const target=[...panel.querySelectorAll('details')].find(d=>d.dataset.id===body.id&&body.id);
        if(target)target.querySelector('summary').after(note);else panel.prepend(note);
      };
    }
    action(toggle,{enabled:!data.enabled},data.enabled?'Pause new popup signups and reminders?':'Enable signup popup and automatic emails for opted-in bags, including pending reminders?');
    const signups=el("details");signups.append(el("summary","Popup signups · latest 100 ("+(data.signups||[]).length+")"));
    for(const s of data.signups||[])signups.append(el("p",s.email+" · "+time.format(s.joined*1000)));
    panel.append(signups);
    panel.append(el('p','Latest 100 opted-in bags inactive for 30+ minutes · Pakistan time · excludes delivery. A manual send replaces the first reminder.'));
    if(!data.rows.length)panel.append(el('p','No matching bags yet.'));
    for(const row of data.rows){
      const card=el('details','','traffic-card'),items=JSON.parse(row.items);
      card.dataset.id=row.id;card.open=row.id===openId;card.style.overflowWrap='anywhere';
      const total=items.reduce((sum,i)=>sum+i.price*i.qty,0);
      card.append(el('summary',[row.customer||'Guest',row.city,money(total),row.state,row.step+'/3 accepted'].filter(Boolean).join(' · ')),
        el('p',row.email+' · Last activity '+time.format(row.seen*1000)+(row.sent?' · Last sent '+time.format(row.sent*1000):'')));
      if(row.detail)card.append(el('p',row.detail));
      if(row.retry>Date.now()/1000&&row.step===0&&['Pending','Failed'].includes(row.state))card.append(el('p','Retry available from '+time.format(row.retry*1000)+' PKT'));
      for(const i of items){
        const line=el('p',[i.name,i.size,'× '+i.qty,money(i.qty*i.price)].filter(Boolean).join(' · '));
        if(i.image){
          const img=el('img');img.src=i.image;img.width=50;img.loading='lazy';img.alt='';
          img.style.verticalAlign='middle';img.style.marginRight='12px';line.prepend(img);
        }
        card.append(line);
      }
      if(data.enabled&&row.manual){
        const send=el('button',row.state==='Failed'?'Retry first reminder':'Send first reminder now');send.type='button';
        action(send,{id:row.id},'Send the first reminder to '+row.email+' now?');card.append(send);
      }
      panel.append(card);
    }
  }
  try{await refresh()}catch{panel.textContent='Email signup & reminders unavailable. Check recovery database setup.'}
}

// Static overview outline from github.com/johan/world.geo.json, countries/PAK.geo.json.
// Public city centres only. No visitor coordinates or third-party mapping requests.
const outline='303,20 318,31 324,48 357,58 337,77 315,80 285,75 275,85 282,105 289,120 305,132 288,145 288,161 269,185 256,208 236,232 212,230 190,254 203,265 206,282 217,294 221,314 177,314 164,329 149,323 143,307 127,289 91,294 58,294 30,297 37,270 66,259 65,248 55,244 55,224 35,214 27,200 17,188 51,200 71,196 83,199 87,194 101,196 127,187 128,167 139,154 154,154 156,148 171,145 179,147 186,140 185,126 194,113 206,107 199,92 218,92 223,84 222,75 232,65 230,54 225,44 237,34 258,29 281,27 292,23 303,20';
const centres={
 karachi:[67,24.86],lahore:[74.34,31.52],islamabad:[73.05,33.73],rawalpindi:[73.04,33.57],
 multan:[71.47,30.2],hyderabad:[68.36,25.39],peshawar:[71.58,34.01],quetta:[67,30.18],
 faisalabad:[73.08,31.42],gujranwala:[74.19,32.16],sialkot:[74.52,32.49],sukkur:[68.86,27.71],
 larkana:[68.21,27.56],bahawalpur:[71.68,29.4],sargodha:[72.67,32.08],abbottabad:[73.22,34.15],
 gilgit:[74.31,35.92],muzaffarabad:[73.47,34.37],gwadar:[62.32,25.13],mirpurkhas:[69,25.53],
 'mirpur khas':[69,25.53],nawabshah:[68.41,26.25],jhelum:[73.73,32.94],gujrat:[74.08,32.57],
 sahiwal:[73.11,30.67],mardan:[72.05,34.2],kasur:[74.45,31.12],mingora:[72.36,34.77],
 'rahim yar khan':[70.3,28.42],'dera ghazi khan':[70.64,30.05],bahawalnagar:[73.25,29.99],
 skardu:[75.63,35.3],khanewal:[71.93,30.3],okara:[73.45,30.81],wah:[72.75,33.77],
 jhang:[72.32,31.27],sheikhupura:[73.99,31.71],turbat:[63.05,26],chitral:[71.79,35.85]
};
let geoTimer;
function geography(root,rows,api,days,request){
 clearTimeout(geoTimer);
 const box=el('section','','traffic-card geo'),head=el('div','','geo-head'),stamp=el('small');
 const level=el('select'),search=el('input');
 level.setAttribute('aria-label','Group locations by');
 for(const [name,key] of [['City','city'],['Province / region','region'],['Country','country']])level.add(new Option(name,key));
 search.type='search';search.placeholder='Find city, region or country';search.setAttribute('aria-label',search.placeholder);
 head.append(el('h2','Visitor locations'),level,search);
 const live=el('div','','geo-live'),layout=el('div','','geo-layout'),map=el('div','','geo-map'),wrap=el('div','','geo-scroll');
 wrap.tabIndex=0;
 layout.append(map,wrap);
 box.append(head,live,stamp,layout,el('small','Network estimates, not delivery addresses. Unknown includes earlier sessions. Cart and checkout counts show bags inactive for 30+ minutes. Conversion = sessions with an order ÷ sessions, including later cancellations.'));
 root.append(box);
 const names=new Intl.DisplayNames(['en'],{type:'region'});
 const country=r=>r.country?names.of(r.country)||r.country:'Unknown';
 const rate=r=>r.sessions?(100*r.converted/r.sessions).toFixed(1)+'%':'—';
 function draw(){
  live.replaceChildren(el('b',rows.reduce((n,r)=>n+r.recent,0)+' recent sessions · last 5 min'));
  for(const r of rows.filter(r=>r.recent).sort((a,b)=>b.recent-a.recent)){
   live.append(el('span',[r.city||'Unknown',r.region,country(r)].filter(Boolean).join(', ')+' · '+r.recent));
  }
  const groups=new Map(),query=search.value.trim().toLowerCase();
  for(const r of rows){
   const parts=[r.city||'Unknown',r.region||'Unknown',country(r)];
   if(![...parts,r.country].join(' ').toLowerCase().includes(query))continue;
   const label=parts.slice(['city','region','country'].indexOf(level.value)).join(' · ');
   const g=groups.get(label)||{label,sessions:0,carts:0,checkouts:0,recent:0,converted:0};
   for(const k of ['sessions','carts','checkouts','recent','converted'])g[k]+=r[k];
   groups.set(label,g);
  }
  const table=el('table'),tr=el('tr');
  for(const col of ['Location','Sessions','Recent','Carts','Checkouts','Converted','Rate'])tr.append(el('th',col));
  table.append(tr);
  for(const g of [...groups.values()].sort((a,b)=>b.sessions-a.sessions)){
   const row=el('tr');
   for(const v of [g.label,g.sessions,g.recent,g.carts,g.checkouts,g.converted,rate(g)])row.append(el('td',String(v)));
   table.append(row);
  }
  wrap.replaceChildren(groups.size?table:el('p','No matching locations in this period.'));
  const pk=rows.filter(r=>r.country==='PK'&&r.sessions);
  const cities=pk.filter(r=>Object.hasOwn(centres,r.city.toLowerCase()));
  const info=el('div','Select a city to filter the table.'),reset=el('button','Show all');
  reset.type='button';reset.onclick=()=>{level.value='city';search.value='';draw()};
  const figure=el('div','','geo-figure');
  figure.innerHTML='<svg viewBox="0 0 370 345" aria-hidden="true"><polygon fill="#b9d8cc" stroke="#468272" stroke-width="1.4" points="'+outline+'"/></svg>';
  const max=Math.max(1,...cities.map(r=>r.sessions));
  for(const r of cities){
   const [lon,lat]=centres[r.city.toLowerCase()],dot=el('button','','geo-dot'),size=10+14*Math.sqrt(r.sessions/max);
   const label=r.city+' · '+r.sessions+' sessions · '+rate(r)+' converted';
   dot.type='button';dot.title=label;dot.setAttribute('aria-label',label);
   dot.style.cssText='left:'+((lon-60)*2000/370)+'%;top:'+((38-lat)*2300/345)+'%;width:'+size+'px;height:'+size+'px';
   dot.onfocus=dot.onmouseenter=()=>info.textContent=label;
   dot.onclick=()=>{level.value='city';search.value=r.city;draw();search.focus()};
   figure.append(dot);
  }
  map.replaceChildren(el('b','Pakistan · '+pk.reduce((n,r)=>n+r.sessions,0)+' sessions'),figure,info,reset,el('small','Selected city centres only. All locations appear in the table.'));
 }
 function update(){stamp.textContent='Updated '+time.format(Date.now())+' PKT · location data refreshes every minute';draw()}
 level.onchange=search.oninput=draw;
 update();
 async function poll(){
  if(request!==latest||!box.isConnected||document.getElementById('traffic').hidden)return;
  if(!document.hidden){
   try{
    const response=await api('/admin/traffic?locations=1&days='+days);
    if(request!==latest||!box.isConnected)return;
    rows=response.locations;update();
   }catch{stamp.textContent='Refresh failed. Showing the previous location data.'}
  }
  if(request===latest&&box.isConnected)geoTimer=setTimeout(poll,60000);
 }
 geoTimer=setTimeout(poll,60000);
}

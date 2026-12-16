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
  root.append(charts,el('h2','Abandoned bags'));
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
  async function refresh(){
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
        try{await api('/admin/reminders',body);await refresh()}
        catch(error){panel.prepend(el('p',error.message));button.disabled=false}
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
      card.style.overflowWrap='anywhere';
      const total=items.reduce((sum,i)=>sum+i.price*i.qty,0);
      card.append(el('summary',[row.customer||'Guest',row.city,money(total),row.state,row.step+'/3 sent'].filter(Boolean).join(' · ')),
        el('p',row.email+' · Last activity '+time.format(row.seen*1000)+(row.sent?' · Last sent '+time.format(row.sent*1000):'')+(row.attempts?' · Check send status on refresh':'')));
      for(const i of items){
        const line=el('p',[i.name,i.size,'× '+i.qty,money(i.qty*i.price)].filter(Boolean).join(' · '));
        if(i.image){
          const img=el('img');img.src=i.image;img.width=50;img.loading='lazy';img.alt='';
          img.style.verticalAlign='middle';img.style.marginRight='12px';line.prepend(img);
        }
        card.append(line);
      }
      if(data.enabled&&row.manual){
        const send=el('button','Send first reminder now');send.type='button';
        action(send,{id:row.id},'Send the first reminder to '+row.email+' now?');card.append(send);
      }
      panel.append(card);
    }
  }
  try{await refresh()}catch{panel.textContent='Email signup & reminders unavailable. Check recovery database setup.'}
}

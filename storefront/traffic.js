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
}

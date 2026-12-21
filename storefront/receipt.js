const money = n => 'Rs ' + n.toLocaleString('en-PK');
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};

export function openReceipt(order) {
  const dialog = el('dialog', null, 'bill-preview');
  dialog.setAttribute('aria-label','Print bill');
  const controls = el('div', null, 'bill-controls');
  const paper = el('select');
  paper.setAttribute('aria-label','Paper width');
  for (const width of ['58','80']) paper.add(new Option(width+' mm',width));
  try { if (localStorage.getItem('mehrab.paper')==='80') paper.value='80'; } catch {}
  const print = el('button','Print bill');
  const close = el('button','Close');
  print.type=close.type='button';
  controls.append(paper,print,close);
  const hint = el('p','Use the same roll width in printer settings. Set scale to 100%, margins to None and turn off headers and footers.','bill-hint');
  const bill = el('article',null,'bill-paper');
  const row = (label,value,cls='') => {
    const line = el('div', null, 'bill-line '+cls);
    line.append(el('span',label),el('span',value));
    return line;
  };
  const logo = el('img');
  logo.alt='Mehrab Essentials';
  logo.onerror=()=>logo.replaceWith(el('strong','MEHRAB ESSENTIALS','bill-center'));
  logo.src='/media/mehrab-logo.png';
  const date=new Date(order.created);
  bill.append(logo,el('strong','SALES BILL','bill-center'),
    el('div',order.order_number || order.id,'bill-center'),
    el('div',Number.isFinite(date.getTime())?date.toLocaleString('en-GB',{timeZone:'Asia/Karachi',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})+' PKT':'','bill-center'),
    el('hr'),el('strong',order.customer));
  for (const detail of [order.phone, [order.address,order.city].filter(Boolean).join(', ')]) {
    if (detail) bill.append(el('div',detail));
  }
  bill.append(row('Status',order.status),el('hr'));
  let meters=0,count=0, gross=0, net=0;
  for(const item of JSON.parse(order.lines)){
    const group=el('div',null,'bill-item');
    const size=item.size && item.size!=='-' ? ' · '+(item.display_size||item.size) : '';
    group.append(el('strong',(item.name||item.slug)+size),
      row(item.meters?item.meters+' m':item.qty+' × '+money(item.price),money(item.qty*item.price)));
    if(item.meters)meters+=item.meters;else count+=Number(item.qty);
    gross+=(item.original_price??item.price)*item.qty;
    net+=item.price*item.qty;
    bill.append(group);
  }
  const summary=el('div',null,'bill-summary');
  summary.append(el('hr'));
  if(count)summary.append(row('Pieces',count));
  if(meters)summary.append(row('Fabric',meters+' m'));
  if(gross>net && Math.abs(net-order.subtotal)<0.001){
    summary.append(row('List price',money(gross)),row('Discount','−'+money(gross-net)));
  }
  const total=order.subtotal+order.delivery_fee;
  const free = order.delivery_fee === 0;
  summary.append(row('Subtotal',money(order.subtotal)),row('Delivery',free?'FREE':money(order.delivery_fee)));
  if(free){
    const note=el('div','Delivery is on us. Thank you for being a valued Mehrab customer.','bill-center');
    note.style.cssText='font-size:9pt;line-height:1.4;margin:2mm 0';
    summary.append(note);
  }
  summary.append(
    row('Total',money(total),'bill-bold'),row('Payment',order.payment));
  if(order.payment!=='Refunded' && order.status!=='Cancelled'){
    summary.append(row('Paid',money(order.paid)));
    if(order.payment==='Paid' && order.paid!==total)summary.append(el('strong','Check recorded payment before collection.'));
    else summary.append(row(order.paid>total?'Credit':'Balance due',money(Math.abs(total-order.paid)),'bill-bold'));
  }
  summary.append(el('hr'),el('div','Thank you for choosing Mehrab.','bill-center'),
    el('div','mehrabessentials.com','bill-center'));
  bill.append(summary);
  const resize=()=>{ bill.style.width=paper.value==='80'?'72mm':'48mm'; };
  paper.onchange=()=>{
    resize();
    try {localStorage.setItem('mehrab.paper',paper.value)} catch {}
  };
  resize();
  dialog.append(controls,hint,bill);
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  close.onclick=()=>dialog.close();
  print.onclick=async()=>{
    print.disabled=true;
    try {await logo.decode()} catch {}
    print.disabled=false;
    if(dialog.open) window.print();
  };
  dialog.showModal();
}

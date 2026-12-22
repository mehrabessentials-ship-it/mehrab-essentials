const money = n => 'Rs ' + n.toLocaleString('en-PK');
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};

export function openReceipt(order) {
  const dialog = el('dialog', null, 'bill-preview');
  dialog.setAttribute('aria-label','Print or share bill');
  const controls = el('div', null, 'bill-controls');
  const paper = el('select');
  paper.setAttribute('aria-label','Paper width');
  for (const width of ['58','80']) paper.add(new Option(width+' mm',width));
  try { if (localStorage.getItem('mehrab.paper')==='80') paper.value='80'; } catch {}
  const print = el('button','Print bill');
  const close = el('button','Close');
  print.type=close.type='button';
  const share=el('button','Share bill');
  share.type='button';
  controls.append(paper,print,share,close);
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
  setupSharing(controls,share,bill,logo,order);
  dialog.showModal();
}

// Render only the customer-facing receipt. Its image width is independent of the printer.
async function billImage(bill,logo,number){
  try { await logo.decode(); } catch {}
  const canvas=el('canvas'),ctx=canvas.getContext('2d');
  const draw=[];
  let y=24;
  function text(value,x,width,align='left',bold=false,size=17){
    const font=(bold?'bold ':'')+size+'px Arial, sans-serif';
    ctx.font=font;
    const lines=[];
    let line='';
    for(const word of value.trim().split(/\s+/)){
      if(line && ctx.measureText(line+' '+word).width>width){lines.push(line);line='';}
      if(line)line+=' ';
      for(const char of word){
        if(ctx.measureText(line+char).width>width){lines.push(line);line='';}
        line+=char;
      }
    }
    if(line)lines.push(line);
    for(const part of lines){
      const top=y;
      draw.push(()=>{ctx.font=font;ctx.textAlign=align;ctx.fillText(part,x,top+size);});
      y+=size+7;
    }
    y+=4;
  }
  function render(node){
    const has=c=>node.classList.contains(c);
    if(node===logo){
      if(!logo.naturalWidth)return text('MEHRAB ESSENTIALS',230,404,'center',true);
      const w=Math.min(148,120*logo.naturalWidth/logo.naturalHeight);
      const h=w*logo.naturalHeight/logo.naturalWidth,top=y;
      draw.push(()=>{ctx.save();ctx.filter='brightness(0)';ctx.drawImage(logo,(460-w)/2,top,w,h);ctx.restore();});
      y+=h+12;
    }else if(node.tagName==='HR'){
      const top=y+13;
      draw.push(()=>{ctx.fillStyle='#b1bfb9';ctx.fillRect(28,top,404,1);ctx.fillStyle='#142720';});
      y+=28;
    }else if(has('bill-line')){
      const [left,right]=node.children,bold=has('bill-bold'),size=bold?20:17;
      if(bold)y+=6;
      const start=y;
      text(left.textContent,28,192,'left',bold,size);
      const end=y;
      y=start;
      text(right.textContent,432,202,'right',bold,size);
      y=Math.max(y,end);
    }else if(node.children.length){
      for(const child of node.children)render(child);
      if(has('bill-item'))y+=14;
    }else{
      const centered=has('bill-center');
      text(node.textContent,centered?230:28,404,centered?'center':'left',node.tagName==='STRONG');
    }
  }
  render(bill);
  const scale=Math.min(2,Math.floor(460*15000/(y+28))/460);
  canvas.width=Math.round(460*scale);
  canvas.height=Math.ceil((y+28)*scale);
  ctx.scale(scale,scale);
  ctx.fillStyle='white';ctx.fillRect(0,0,460,y+28);
  ctx.fillStyle='#142720';
  for(const paint of draw)paint();
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw Error('Image unavailable');
  return new File([blob],'Mehrab-'+String(number).replace(/[^a-z0-9_-]/gi,'-')+'.png',{type:'image/png'});
}

function setupSharing(controls,share,bill,logo,order){
  const menu=el('div',null,'bill-share'),wa=el('button','WhatsApp'),save=el('button','Download PNG');
  wa.type=save.type='button';
  const note=el('p'),chat=el('a','Open WhatsApp');
  note.setAttribute('role','status');
  let phone=String(order.phone||'').replace(/\D/g,'').replace(/^00/,'').replace(/^03(?=\d{9}$)/,'923');
  chat.href=/^[1-9]\d{7,14}$/.test(phone)?'https://wa.me/'+phone:'https://web.whatsapp.com/';
  chat.target='_blank';chat.rel='noopener noreferrer';
  menu.hidden=chat.hidden=true;
  menu.append(wa,save,note,chat);
  controls.append(menu);
  share.setAttribute('aria-expanded','false');
  let file;
  share.onclick=async()=>{
    menu.hidden=!menu.hidden;
    share.setAttribute('aria-expanded',String(!menu.hidden));
    if(menu.hidden||file)return;
    note.textContent='Preparing bill image…';
    share.disabled=wa.disabled=save.disabled=true;
    try{
      file=await billImage(bill,logo,order.order_number||order.id);
      note.textContent='Includes customer details. Check the recipient before sending.';
      wa.disabled=save.disabled=false;
    }catch{
      note.textContent='Could not prepare the image. Close and reopen Share bill to retry.';
    }finally{share.disabled=false;}
  };
  save.onclick=()=>{
    const a=el('a');
    a.href=URL.createObjectURL(file);
    a.download=file.name;
    menu.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  };
  wa.onclick=async()=>{
    try{
      const data={files:[file]};
      if(navigator.share && navigator.canShare?.(data)){
        note.textContent='Choose WhatsApp and the recipient in the share menu.';
        await navigator.share(data);
        return;
      }
    }catch(error){if(error.name==='AbortError')return;}
    save.click();
    note.textContent='Open WhatsApp and attach the downloaded PNG to the chat.';
    chat.hidden=false;
  };
}

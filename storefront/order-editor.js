const get=id=>document.getElementById(id);
const money=n=>'Rs '+n.toLocaleString('en-PK');
function node(tag,text=''){
  const el=document.createElement(tag);
  el.textContent=text;
  return el;
}
function control(parent,title,tag,props={}){
  const label=node('label',title), field=Object.assign(node(tag),props);
  label.append(field);
  parent.append(label);
  return field;
}
function describe(key,value){
  if(key==='lines') return JSON.parse(value).map(l=>[l.name||l.slug,l.display_size||l.size,MehrabFit.summary(l.measurements),l.meters?l.meters+' m':'×'+l.qty,money(l.price)].join(' ')).join(', ');
  return value===''?'—':String(value);
}
let read=()=>({}), generation=0;
export const itemChanges=()=>read();
export function editDetails(order,products,api){
  const current=++generation;
  const form=get('order-form'), fields=form.elements, fee=fields.delivery_fee;
  const closed=['Delivered','Dispatched','Cancelled'].includes(order.status);
  const lines=JSON.parse(order.lines).map(l=>({...l,size:l.display_size||l.size})), container=get('edit-lines');
  const fixed=closed||lines.some(l=>l.source_row!=null);
  get('edit-contact').disabled=closed;
  fee.readOnly=closed;
  container.replaceChildren();
  get('order-items').hidden=!fixed;
  if(fixed) container.append(node('small',closed?'Dispatched or closed order. Customer details, items and delivery fee are locked.':'Imported sale. Original items and prices are preserved.'));
  const fabrics=products.filter(p=>p.fabric);
  const add=node('button','+ Add another fabric');
  add.type='button';
  const rows=[];
  function appendLine(line,index){
    const fresh=index===-1;
    const options=fresh?fabrics:products;
    const box=node('fieldset');
    box.className='edit-grid';
    box.append(node('legend','Item '+(index+1)));
    container.insertBefore(box,add.parentNode?add:null);
    const product=control(box,'Product / colour / collar','select');
    product.parentNode.className='wide';
    const size=control(box,'Size','select');
    const host=node('div');
    box.append(host);
    const measurementsPanel=MehrabFit.panel(host,line.measurements);
    size.onchange=()=>measurementsPanel.show(size.value.startsWith('Custom · '));
    const qty=control(box,'Quantity','input',{type:'number',min:1,max:20,required:true,value:line.qty});
    const rate=control(box,'Discount %','input',{type:'number',step:'0.01',min:0,max:100,required:true});
    const unit=control(box,'Sell by','select');
    unit.add(new Option('Suit','suit'));
    unit.add(new Option('Metre','meter'));
    const length=control(box,'Metres','input',{type:'number',step:'0.5',min:0.5,max:80,value:line.meters||4*line.qty,required:true});
    const override=control(box,'Final line price (optional)','input',{type:'number',step:'0.01',min:0,placeholder:'Automatic'});
    const note=control(box,'Internal note','input',{maxLength:120,value:line.note||'',placeholder:'Father & son'});
    function toggle(field,on){field.disabled=!on;field.parentNode.hidden=!on;field.parentNode.style.display=on?'':'none'}
    const amount=node('strong');
    box.append(amount);
    for(const p of options) product.add(new Option(p.name+(p.fabric?' · '+(p.free_m==null?'Stock not linked':p.free_m+' m free') : ''),p.slug));
    if(!products.some(p=>p.slug===line.slug)) product.add(new Option((line.name||line.slug)+' (inactive)',line.slug));
    product.value=line.slug;
    let base;
    function select(){
      const same=product.value===line.slug;
      const p=products.find(x=>x.slug===product.value);
      toggle(unit,!!p?.fabric);
      unit.value=p?.fabric&&(same?line.meters:order.create||fresh)?'meter':'suit';
      override.value=same?line.override??'':'';
      rate.readOnly=!!order.create;
      base=same?line.suit_price??line.original_price??line.price:p.price;
      rate.value=(same?line.discount_rate??0:p.rate)/100;
      const sizes=p?.sizes.length?p.sizes:[same?line.size||'':''];
      const options=p?.bottoms ? [...sizes,...[...sizes,...(p.customFit?['Custom']:[])].flatMap(s=>[s+' · Shalwar',s+' · Pajama'])] : sizes;
      if(same && line.size && !options.includes(line.size)) options.push(line.size);
      size.replaceChildren(...options.map(v=>new Option(v||'One size',v)));
      if(same) size.value=line.size||'';
      size.onchange();
    }
    select();
    product.onchange=()=>{select();update()};
    const remove=node('button','Remove fabric');
    remove.type='button';
    box.append(remove);
    remove.onclick=()=>{
      rows.splice(rows.indexOf(readRow),1);
      box.remove();
      form.dispatchEvent(new Event('input'));
    };
    function readRow(){
      const item={originalIndex:index,slug:product.value,size:size.value,measurements:measurementsPanel.read(),qty:Number(qty.value),rate:Math.round(Number(rate.value)*100),base};
      const metered=unit.value==='meter';
      toggle(qty,!metered);toggle(length,metered);toggle(override,metered);toggle(note,metered);
      if(metered){
        item.qty=1;
        item.meters=Number(length.value);
        item.note=note.value;
        item.override=override.value===''?null:Number(override.value);
        const list=Math.round(base*item.meters*25)/100;
        override.max=list;
        const total=item.override??Math.round(base*item.meters*25*(10000-item.rate)/10000)/100;
        amount.textContent=money(base/4)+'/m · List '+money(list)+' · Discount '+money(list-total)+' · Final '+money(total);
        return {item,total};
      }
      const total=Math.floor((base*(10000-item.rate)+5000)/10000)*item.qty;
      amount.textContent=money(total);
      return {item,total};
    }
    Object.assign(readRow,{box,remove,product});
    rows.push(readRow);
  }
  if(!fixed){
    lines.forEach(appendLine);
    if(fabrics.length)container.append(add);
    add.onclick=()=>{
      if(rows.length>=30)return;
      const p=fabrics.find(p=>p.free_m>=4&&!rows.some(r=>r.product.value===p.slug))||fabrics[0];
      appendLine({slug:p.slug,qty:1,meters:4,suit_price:p.price,discount_rate:p.rate},-1);
      form.dispatchEvent(new Event('input'));
      rows.at(-1).product.focus();
    };
  }
  const start=JSON.stringify(rows.map(fn=>fn().item));
  function update(){
    const data=rows.map(fn=>fn()), items=data.map(d=>d.item);
    add.disabled=rows.length>=30;
    rows.forEach(({box,remove},i)=>{
      box.querySelector('legend').textContent='Item '+(i+1);
      remove.hidden=rows.length===1||!fabrics.some(p=>p.slug===items[i].slug);
    });
    const changed=order.create||JSON.stringify(items)!==start;
    const sub=changed?data.reduce((n,d)=>n+Math.round(d.total*100),0)/100:order.subtotal;
    const expected=sub+Number(fee.value);
    get('edit-total').textContent='Subtotal '+money(sub)+' · Total '+money(expected);
    return changed?{items,expected}:{};
  }
  read=update;
  update();
  form.oninput=()=>{
    update();
    for(const id of ['order-whatsapp','confirm-cod']) get(id).hidden=true;
  };
  get('new-number').onclick=()=>{
    fields.order_number.value='MEH-'+Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
    fields.order_number.dispatchEvent(new Event('input',{bubbles:true}));
    fields.order_number.focus();
  };
  const log=get('edit-log'), list=get('edit-events');
  log.open=false;
  list.replaceChildren();
  log.ontoggle=async()=>{
    if(!log.open||list.childNodes.length) return;
    list.textContent='Loading…';
    try{
      const {history}=await api('/admin/order-history',{id:order.id});
      if(current!==generation) return;
      list.textContent=history.length?'':'No edits yet.';
      for(const row of history){
        const {before={},after={}}=JSON.parse(row.changes);
        const entry=node('p',row.created+' UTC · '+row.actor);
        for(const key of Object.keys(before)){
          if(Object.hasOwn(after,key)&&before[key]!==after[key])
            entry.append(node('div',key.replaceAll('_',' ')+': '+describe(key,before[key])+' → '+describe(key,after[key])));
        }
        list.append(entry);
      }
    }catch(e){if(current===generation) list.textContent=e.message}
  };
}

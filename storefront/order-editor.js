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
  if(key==='lines') return JSON.parse(value).map(l=>[l.name||l.slug,l.size,'×'+l.qty,money(l.price)].join(' ')).join(', ');
  return value===''?'—':String(value);
}
let read=()=>({}), generation=0;
export const itemChanges=()=>read();
export function editDetails(order,products,api){
  const current=++generation;
  const form=get('order-form'), fields=form.elements, fee=fields.delivery_fee;
  const closed=['Delivered','Dispatched','Cancelled'].includes(order.status);
  const lines=JSON.parse(order.lines), container=get('edit-lines');
  const fixed=closed||lines.some(l=>l.source_row!=null);
  get('edit-contact').disabled=closed;
  fee.readOnly=closed;
  container.replaceChildren();
  get('order-items').hidden=!fixed;
  if(fixed) container.append(node('small',closed?'Dispatched or closed order. Customer details, items and delivery fee are locked.':'Imported sale. Original items and prices are preserved.'));
  const rows=fixed?[]:lines.map((line,index)=>{
    const box=node('fieldset');
    box.className='edit-grid';
    box.append(node('legend','Item '+(index+1)));
    container.append(box);
    const product=control(box,'Product / colour / collar','select');
    product.parentNode.className='wide';
    const size=control(box,'Size','select');
    const qty=control(box,'Quantity','input',{type:'number',min:1,max:20,required:true,value:line.qty});
    const rate=control(box,'Discount %','input',{type:'number',step:'0.01',min:0,max:100,required:true});
    const amount=node('strong');
    box.append(amount);
    for(const p of products) product.add(new Option(p.name,p.slug));
    if(!products.some(p=>p.slug===line.slug)) product.add(new Option((line.name||line.slug)+' (inactive)',line.slug));
    product.value=line.slug;
    let base;
    function select(){
      const same=product.value===line.slug;
      const p=products.find(x=>x.slug===product.value);
      base=same?line.original_price??line.price:p.price;
      rate.value=(same?line.discount_rate??0:p.rate)/100;
      const sizes=p?.sizes.length?p.sizes:[same?line.size||'':''];
      size.replaceChildren(...sizes.map(v=>new Option(v||'One size',v)));
      if(same) size.value=line.size||'';
    }
    select();
    product.onchange=()=>{select();update()};
    return ()=>{
      const item={slug:product.value,size:size.value,qty:Number(qty.value),rate:Math.round(Number(rate.value)*100),base};
      const total=Math.floor((base*(10000-item.rate)+5000)/10000)*item.qty;
      amount.textContent=money(total);
      return {item,total};
    };
  });
  const start=JSON.stringify(rows.map(fn=>fn().item));
  function update(){
    const data=rows.map(fn=>fn()), items=data.map(d=>d.item);
    const changed=JSON.stringify(items)!==start;
    const sub=changed?data.reduce((n,d)=>n+d.total,0):order.subtotal;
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

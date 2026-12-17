export function setupReviews(find,api){
  const list=find('review-admin-list'),filter=find('review-status-filter'),status=find('review-admin-status');
  const prev=find('review-prev'),next=find('review-next');
  let page=0,version=0;
  function el(tag,content){const node=document.createElement(tag);node.textContent=content;return node;}
  async function load(){
    const request=++version;
    list.replaceChildren();prev.disabled=true;next.disabled=true;status.textContent='Loading reviews…';
    try{
      const data=await api('/admin/reviews?status='+encodeURIComponent(filter.value)+'&page='+page);
      if(request!==version)return;
      prev.disabled=page===0;next.disabled=!data.more;
      status.textContent=data.reviews.length?'Page '+(page+1)+' · '+data.reviews.length+' reviews':'No reviews in this status.';
      for(const r of data.reviews){
        const card=document.createElement('article');card.style.cssText='border:1px solid #ddd;padding:16px;overflow-wrap:anywhere;background:#fff';
        const header=el('h3',r.product_name);header.style.margin='0';
        const rating=el('p',r.rating+' / 5 · '+r.author+' · '+r.status+' · '+new Date(r.created_at).toLocaleDateString('en-GB'));
        const text=el('p',r.body);text.style.whiteSpace='pre-wrap';
        const actions=document.createElement('div');actions.className='cloud-admin-actions';
        for(const [value,label] of [['approved','Publish'],['rejected','Reject / hide'],['pending','Move to pending']]){
          if(r.status===value)continue;
          const button=el('button',label);button.type='button';
          button.onclick=async()=>{
            if(value==='rejected'&&!confirm('Hide this review? Reject only spam, abuse, private details or invalid content, not an honest negative rating.'))return;
            for(const b of actions.querySelectorAll('button'))b.disabled=true;
            try{await api('/admin/reviews',{id:r.id,status:value});await load();}
            catch(error){status.textContent=error.message;for(const b of actions.querySelectorAll('button'))b.disabled=false;}
          };
          actions.append(button);
        }
        card.append(header,rating,text,actions);list.append(card);
      }
    }catch(e){if(request===version)status.textContent=e.message;}
  }
  filter.onchange=()=>{page=0;load();};prev.onclick=()=>{if(page){page--;load();}};next.onclick=()=>{page++;load();};
  return {load,clear(){version++;page=0;list.replaceChildren();status.textContent='';prev.disabled=next.disabled=true;}};
}

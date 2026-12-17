for(const form of document.querySelectorAll('.review-form')){
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('button'),out=form.querySelector('.review-result');
    const fields=new FormData(form);
    button.disabled=true;out.textContent='Submitting…';
    try{
      const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',body:JSON.stringify({slug:form.dataset.slug,author:String(fields.get('author')||''),body:String(fields.get('body')||''),rating:Number(fields.get('rating')),consent:fields.get('consent')==='on'})});
      const data=await r.json();
      if(!r.ok)throw new Error(data.error||'Unable to submit your review.');
      const message=document.createElement('p');message.setAttribute('role','status');message.textContent='Thank you! Your review was submitted for moderation.';form.replaceWith(message);
    }catch(error){out.textContent=error.message||'Please try again.';button.disabled=false;}
  });
}

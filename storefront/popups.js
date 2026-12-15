async function compress(file){
  if(file.size>12*1024*1024 || !["image/png","image/jpeg","image/webp"].includes(file.type))
    throw Error("Choose a JPG, PNG or WebP under 12 MB.");
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement("canvas");
  const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  for(const quality of [.92,.8,.65]){
    const blob=await new Promise(done=>canvas.toBlob(done,"image/webp",quality));
    if(blob?.type==="image/webp" && blob.size<=1500000)return blob;
  }
  throw Error("Try a smaller image in a browser with WebP support.");
}

export function setupPopups(find,api,notice,withFeedback){
  const list=find("popup-list"),dialog=find("popup-editor"),form=find("popup-form");
  const upload=find("popup-upload"),preview=find("popup-preview"),title=find("popup-title");
  const target=find("popup-target"),live=find("popup-live"),save=find("popup-save");
  const error=find("popup-error"),ticker=find("ticker-enabled");
  const imagePath=b=>"/admin/popups/"+b.id+"?v="+b.version;
  let editing,url,revision=0;
  function release(){if(url)URL.revokeObjectURL(url);url=null;}
  function edit(b){
    editing=b;
    form.reset();error.textContent="";upload.required=!b;
    find("popup-heading").textContent=b?"Edit banner":"Add banner";
    if(b){
      title.value=b.title;target.value=b.target;live.checked=b.active;
      preview.src=imagePath(b);
    }
    preview.hidden=!b;
    dialog.showModal();
  }
  find("new-popup").onclick=()=>edit(null);
  find("popup-cancel").onclick=()=>dialog.close();
  dialog.onclose=()=>{release();preview.removeAttribute("src");form.reset();editing=null;};
  dialog.oncancel=e=>{if(save.disabled)e.preventDefault()};
  upload.onchange=()=>{
    release();error.textContent="";
    const file=upload.files[0];
    if(!file){preview.hidden=!editing;if(editing)preview.src=imagePath(editing);return;}
    url=URL.createObjectURL(file);preview.src=url;preview.hidden=false;
    if(!title.value.trim())title.value=file.name.replace(/\.[^.]+$/,"").slice(0,100);
  };
  function card(b){
    const item=document.createElement("article");
    const photo=document.createElement("img");photo.src=imagePath(b);photo.alt=b.title;photo.loading="lazy";
    const name=document.createElement("h3");name.textContent=b.title;
    const state=document.createElement("small");state.textContent=b.active?"● Active":"Inactive";
    const actions=document.createElement("div");actions.className="promo-row";
    const change=document.createElement("button");change.textContent="Edit";change.onclick=()=>edit(b);
    const toggle=document.createElement("button");toggle.textContent=b.active?"Deactivate":"Activate";
    toggle.onclick=()=>withFeedback(toggle,async()=>{
      await api("/admin/popups",{id:b.id,active:!b.active});
      await load();notice(b.active?"Banner hidden.":"Banner activated.");
    });
    item.dataset.active=String(b.active);
    actions.append(change,toggle);item.append(photo,name,state,actions);return item;
  }
  const message=find("ticker-message"), sample=find("ticker-sample"), tickerForm=find("ticker-form");
  let rate=0, dirty=false;
  function previewTicker(){
    const custom=message.value.trim();
    sample.textContent=!ticker.checked?"Ticker off":custom || (rate>0?rate+"% OFF  ·  Shop the sale":"No announcement at 0% discount");
    sample.classList.toggle("running",ticker.checked && Boolean(custom || rate>0));
  }
  message.oninput=()=>{dirty=true;previewTicker();};
  tickerForm.onsubmit=e=>{
    e.preventDefault();
    const reset=e.submitter===find("ticker-reset");
    withFeedback(tickerForm.querySelector("button"),async()=>{
      const value=reset?"":message.value.trim();
      message.disabled=find("ticker-reset").disabled=true;
      try{
        await api("/admin/popups",{message:value});
        dirty=false;message.value=value;previewTicker();
        notice(ticker.checked?"Ticker saved.":"Saved. Enable the ticker to show it.");
      }finally{message.disabled=find("ticker-reset").disabled=false;}
    });
  };
  async function load(){
    const seq=++revision;
    const data=await api("/admin/popups");
    if(seq!==revision)return;
    ticker.checked=data.ticker;
    rate=data.rate;
    if(!dirty)message.value=data.message||"";
    previewTicker();
    list.replaceChildren(...data.banners.map(card));
    if(!data.banners.length)list.textContent="No banners yet. Add an image to get started.";
  }
  ticker.onchange=()=>withFeedback(ticker,async()=>{
    try{await api("/admin/popups",{ticker:ticker.checked});}
    catch(e){ticker.checked=!ticker.checked;previewTicker();throw e;}
    await load();notice("Ticker updated.");
  });
  form.onsubmit=async e=>{
    e.preventDefault();
    if(save.disabled)return;
    save.disabled=find("popup-cancel").disabled=true;
    error.textContent="Saving…";
    try{
      const data=new FormData();
      data.set("title",title.value.trim());data.set("target",target.value);data.set("active",live.checked?"1":"0");
      if(editing)data.set("id",editing.id);
      if(upload.files.length)data.set("image",await compress(upload.files[0]),"banner.webp");
      await api("/admin/popups",data);
      dialog.close();
      await load();notice("Banner saved.");
    }catch(e){if(dialog.open)error.textContent=e.message;else notice(e.message);}
    finally{save.disabled=find("popup-cancel").disabled=false;}
  };
  return {load,clear(){revision++;dirty=false;message.value="";dialog.close();list.replaceChildren();}};
}

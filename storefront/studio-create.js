import {render} from "./studio-render.js";
const colors={'Wash & wear beige':'dcc296','Forest green':'40594e','Midnight':'242f45','Black':'232223','Charcoal':'494849','Stone':'d3c9b8','Sand beige':'bda384','Camel':'976841','Cocoa':'65483d','Brick maroon':'763835','Ivory':'eee9de','Olive':'737350','Slate blue':'59758c','Silver grey':'b9b9bb','Rose taupe':'957572','Smoky brown':'574c46'};
const variants=[
 ["sherwani-collar","Sherwani collar",["band-front","band-side","band","cuff"]],
 ["shirt-collar","Shirt collar",["shirt-front","shirt-side","shirt","cuff"]],
 ["round-neck","Round collar",["round","cuff"]],
 ["unstitched","Unstitched",["fabric"]]
];
const images={"band-front":[1,"Sherwani · front"],"band-side":[2,"Sherwani · side"],band:[3,"Sherwani collar"],
 "shirt-front":[7,"Shirt · front"],"shirt-side":[8,"Shirt · side"],shirt:[4,"Shirt collar"],round:[5,"Round collar"],cuff:[6,"Cuff"],fabric:[0,"Unstitched"]};
export function openStudio(api,done){
 const modal=document.createElement("dialog");
 modal.id="create-studio";modal.setAttribute("aria-labelledby","create-title");
 modal.innerHTML=`
 <style>
 #create-studio{padding:0;width:min(1050px,96vw);max-height:94dvh;border:0;border-radius:14px;color:#18332f;background:#fff}
 #create-studio::backdrop{background:#122b29a8}
 #create-studio *{box-sizing:border-box}
 #create-studio form{margin:0;display:block;max-width:none}
 #create-studio fieldset{padding:0;margin:0;min-width:0;border:0}
 #create-studio header,#create-studio footer{position:sticky;background:white;z-index:2;padding:16px 22px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-bottom:1px solid #dde4df;top:0}
 #create-studio footer{bottom:0;top:auto;border-top:1px solid #dde4df}
 #create-studio h2{font:26px Georgia;margin:0}
 #create-studio h3{font-size:15px;margin:18px 0 10px}
 #create-studio button{border-radius:6px;background:#175344;color:white;padding:10px 15px;flex:none}
 #create-studio header button{background:#eef3f1;color:#18332f}
 #create-studio .studio-main{display:grid;grid-template-columns:minmax(320px,39%) 1fr}
 #create-studio .fields{padding:0 22px 20px}
 #create-studio .gallery{background:#f3f4ef;padding:0 18px 20px}
 #create-studio .gallery>div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:12px}
 #create-studio figure{margin:0;background:white;padding:6px;text-align:center;border-radius:9px;overflow:hidden}
 #create-studio canvas{width:100%;aspect-ratio:4/5;object-fit:contain}
 #create-studio figcaption,#create-studio small{font-size:12px;color:#52645f;line-height:1.45}
 #create-studio label{display:flex;align-items:center;gap:7px;font-size:14px;margin:6px 0}
 #create-studio input,#create-studio select{min-width:0;border-radius:6px;border:1px solid #c6d3cd;width:100%;height:40px;padding:7px;accent-color:#175344}
 #create-studio input[type=checkbox]{appearance:auto;position:static;opacity:1;pointer-events:auto;width:17px;height:17px;margin:0;flex:none}
 #create-studio input[type=color]{width:62px;flex:none;padding:3px}
 #create-studio .pair{display:flex;align-items:center;gap:10px;justify-content:space-between}
 #create-studio .pair input[type=number]{width:105px}
 #create-studio .chips{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}
 #create-studio .chips button{width:24px;height:24px;padding:0;border:1px solid #0002;border-radius:50%}
 #create-studio #studio-msg{font-size:14px;overflow-wrap:anywhere}
 @media(max-width:740px){#create-studio .studio-main{display:block}#create-studio .gallery{padding-top:1px}#create-studio .gallery>div{grid-template-columns:1fr 1fr}#create-studio footer{padding:10px}#create-studio #studio-msg{font-size:12px}}
 </style>
 <form><header><h2 id="create-title">Add product</h2><button type="button" id="dismiss">Cancel</button></header>
 <fieldset><div class="studio-main"><div class="fields">
 <h3>1 &nbsp; Fabric colour</h3>
 <div class="pair"><input type="color" id="colour" value="#dcc296" aria-label="Pick colour"><input id="code" aria-label="HEX code" maxlength="7" required pattern="#?[0-9a-fA-F]{6}" value="#DCC296"></div>
 <div class="chips"></div>
 <label for="new-name">Product or colour name</label><input id="new-name" required maxlength="75" placeholder="e.g. Warm Sand">
 <small>Mehrab and the style are added automatically.</small>
 <details><summary>Fabric adjustments</summary>
 <label>Texture<input type="range" id="grain" min="0" max="100" value="0"></label>
 <label>Lightness<input type="range" id="lightness" min="-40" max="40" value="0"></label>
 <label>Folds<input type="range" id="fold" min="30" max="170" value="100"></label>
 <select id="finish" aria-label="Button finish"><option>Soft champagne buttons</option><option>Original buttons</option></select></details>
 <h3>2 &nbsp; Variants & prices · PKR</h3>
 ${variants.map(([key,title],i)=>`<div class="pair"><label><input type="checkbox" name="variant" value="${key}" ${i===0?"checked":""}>${title}</label><input id="p-${key}" type="number" required min="1" max="1000000" aria-label="${title} price" value="${i===3?3250:4750}"></div>`).join("")}
 <small>Storewide discounts apply. Round collar includes neckline and cuff views.</small>
 <div id="sizebox"><h3>Stitched sizes</h3><div class="chips">${["XS","S","M","L","XL","XXL","3XL"].map((s,i)=>`<label><input type="checkbox" name="sz" value="${s}" ${i>=1&&i<=4?"checked":""}>${s}</label>`).join("")}</div></div>
 <h3>3 &nbsp; Stock & listing</h3>
 <label class="pair">Shared suit quantity<input type="number" id="units" min="0" max="100000" required value="0"></label>
 <small>All variants share this stock. Existing stock is kept for the same name and colour. Zero shows as sold out.</small>
 <label><input type="checkbox" id="visible" checked>Active on storefront</label></div>
 <div class="gallery"><h3>Product photos</h3><div id="shots"></div></div></div></fieldset>
 <footer><span id="studio-msg" role="status"></span><button id="publish">Create listings</button></footer></form>`;
 document.body.append(modal);
 const $=id=>modal.querySelector("#"+id),form=modal.querySelector("form"),fields=form.querySelector("fieldset");
 const checked=name=>[...form.querySelectorAll('input[name="'+name+'"]:checked')].map(el=>el.value);
 let timer,revision=0,saving=false,photos=new Map(),lastAuto="";
 const status=(msg,error=false)=>{$("studio-msg").textContent=msg;$("studio-msg").style.color=error?"#a23221":"#315850"};
 function selectColour(hex,name=""){
   $("colour").value=hex;$("code").value=hex.toUpperCase();
   if(!$("new-name").value||$("new-name").value===lastAuto)$("new-name").value=lastAuto=name;
   schedule();
 }
 for(const [name,c] of Object.entries(colors)){
   const b=document.createElement("button");b.type="button";b.title=name;b.setAttribute("aria-label",name);b.style.background="#"+c;
   b.onclick=()=>selectColour("#"+c,name);modal.querySelector(".chips").append(b)
 }
 $("colour").oninput=e=>selectColour(e.target.value);
 $("code").oninput=e=>{if(e.target.validity.valid)selectColour("#"+e.target.value.slice(-6));else{revision++;clearTimeout(timer);$("publish").disabled=true;status("Enter a six-digit HEX code.",true)}};
 function schedule(){
   const id=++revision,keys=checked("variant");
   clearTimeout(timer);$("publish").disabled=true;
   for(const [key] of variants)$("p-"+key).disabled=!keys.includes(key);
   $("sizebox").hidden=!keys.some(k=>k!=="unstitched");
   if(!keys.length){$("shots").replaceChildren();return status("Select at least one variant.",true)}
   if(!$("code").validity.valid)return status("Enter a valid colour.",true);
   const roles=[...new Set(variants.filter(([k])=>keys.includes(k)).flatMap(v=>v[2]))];
   status("Preparing photos…");
   timer=setTimeout(async()=>{
    try{
      const next=new Map(),nodes=[];
      for(const role of roles){
        const [index,title]=images[role];
        const canvas=await render(index,$("colour").value,$("grain").value/100,$("fold").value/100,Number($("lightness").value),$("finish").selectedIndex);
        if(id!==revision)return;
        const figure=document.createElement("figure"),caption=document.createElement("figcaption");caption.textContent=title;
        figure.append(canvas,caption);nodes.push(figure);next.set(role,canvas);
      }
      $("shots").replaceChildren(...nodes);photos=next;
      status(keys.length+" listing(s) · "+roles.length+" photos");$("publish").disabled=false;
    }catch(e){if(revision===id)status(e.message,true)}
   },140)
 }
 for(const n of form.querySelectorAll('[name=variant],input[type=range],select'))n.oninput=schedule;
 $("dismiss").onclick=()=>modal.close();
 modal.oncancel=e=>{if(saving)e.preventDefault()};
 modal.onclose=()=>{revision++;clearTimeout(timer);modal.remove()};
 form.onsubmit=async e=>{
  e.preventDefault();if(saving||$("publish").disabled)return;
  const name=$("new-name").value.trim(),sizes=checked("sz"),keys=checked("variant");
  if(!name)return status("Enter a product name.",true);
  if(!sizes.length&&!$("sizebox").hidden)return status("Select a stitched size.",true);
  const data=new FormData();
  data.set("details",JSON.stringify({name,hex:$("colour").value,quantity:Number($("units").value),active:$("visible").checked,sizes,
   variants:keys.map(key=>({key,price:Number($("p-"+key).value)}))}));
  saving=true;fields.disabled=$("publish").disabled=$("dismiss").disabled=true;
  try{
   status("Saving photos and products…");
   for(const [role,c] of photos){
    const file=await new Promise(resolve=>c.toBlob(resolve,"image/webp",.92));
    if(!file||file.type!=="image/webp")throw new Error("Use a browser with WebP support.");
    data.append(role,file,role+".webp")
   }
   const result=await api("/admin/products/create",data);
   modal.close();await done(result,name);
  }catch(error){status(error.message,true)}
  finally{saving=false;fields.disabled=$("publish").disabled=$("dismiss").disabled=false}
 };
 modal.showModal();schedule()
}

import {json,readJson,InputError} from "./checkout.mjs";

const prefix="popup:";
const pointer="active_popup";
const valid=id=>typeof id==="string" && /^[0-9a-f-]{36}$/.test(id);
const set=(db,key,value)=>db.prepare("INSERT INTO config(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key,value);
const clear=(db,id)=>db.prepare("DELETE FROM config WHERE key=? AND value=?").bind(pointer,id);
const get=async(db,id)=>{
  const row=await db.prepare("SELECT value FROM config WHERE key=?").bind(prefix+id).first();
  return row && JSON.parse(row.value);
};
export async function popupImage(db,id,admin=false) {
  const missing=()=>new Response(null,{status:404});
  if(!valid(id))return missing();
  if(!admin && !await db.prepare("SELECT 1 FROM config WHERE key=? AND value=?").bind(pointer,id).first())return missing();
  if(!await get(db,id))return missing();
  const row=await db.prepare("SELECT image FROM popup_images WHERE id=?").bind(id).first();
  return row ? new Response(new Uint8Array(row.image),{headers:{"Content-Type":"image/webp","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}}):missing();
}

export async function promotionsAdmin(request,db,path) {
  if(request.method==="GET" && path.startsWith("/admin/popups/"))return popupImage(db,path.slice(14),true);
  if(path!=="/admin/popups")return null;
  if(request.method==="GET"){
    const {results}=await db.prepare("SELECT key,value FROM config WHERE key GLOB 'popup:*' OR key IN ('active_popup','store_discount','ticker_enabled','ticker_message')").all();
    const cfg=Object.fromEntries(results.map(r=>[r.key,r.value]));
    return json({rate:Number(cfg.store_discount||0)/100,message:cfg.ticker_message||'',ticker:cfg.ticker_enabled!=="0",
      banners:results.filter(r=>r.key.startsWith(prefix)).map(r=>JSON.parse(r.value))
        .map(b=>({...b,active:cfg.active_popup===b.id})).sort((a,b)=>Number(b.active)-Number(a.active)||b.updated-a.updated)});
  }
  if(request.method!=="POST")return null;
  if(request.headers.get("content-type")?.startsWith("application/json")){
    const {id,active,ticker,message}=await readJson(request);
    if(message!==undefined){
      if(typeof message!=="string"||message.length>240)throw new InputError("Use up to 240 characters.");
      await set(db,"ticker_message",message.trim()).run();
    } else if(typeof ticker==="boolean")await set(db,"ticker_enabled",ticker?"1":"0").run();
    else {
      if(!valid(id)||typeof active!=="boolean"||!await get(db,id))throw new InputError("Choose a saved banner.");
      if(active){
        const banner=await get(db,id);
        banner.version=crypto.randomUUID();
        await db.batch([set(db,prefix+id,JSON.stringify(banner)),set(db,pointer,id)]);
      }else await clear(db,id).run();
    }
    return json({saved:true});
  }
  if(!request.headers.get("content-type")?.startsWith("multipart/form-data;"))throw new InputError("Invalid upload.");
  const reader=request.body?.getReader(), parts=[];
  if(!reader)throw new InputError("Choose an image.");
  let length=0;
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if((length+=value.length)>1600000){await reader.cancel();throw new InputError("Image too large.");}
    parts.push(value);
  }
  let data;
  try{data=await new Response(new Blob(parts),{headers:{"Content-Type":request.headers.get("content-type")}}).formData();}
  catch{throw new InputError("Invalid banner upload.");}
  const id=data.get("id")||crypto.randomUUID(),title=String(data.get("title")||"").trim();
  const target=data.get("target"),active=data.get("active")==="1";
  if(!valid(id)||!title||title.length>100||!["none","all","ready","unstitched"].includes(target))throw new InputError("Check banner name and link.");
  const old=await get(db,id);
  if(data.get("id")&&!old)throw new InputError("Banner not found.");
  const banner={id,title,target,version:crypto.randomUUID(),updated:Date.now()};
  const batch=[set(db,prefix+id,JSON.stringify(banner)),active?set(db,pointer,id):clear(db,id)];
  const file=data.get("image");
  if(file){
    if(file.type!=="image/webp"||file.size<32||file.size>1500000)throw new InputError("Choose a smaller image.");
    const bytes=await file.arrayBuffer(), header=new TextDecoder().decode(bytes.slice(0,16));
    if(!header.startsWith("RIFF")||!header.slice(8).startsWith("WEBPVP8")||new DataView(bytes).getUint32(4,true)!==file.size-8)
      throw new InputError("Invalid image.");
    await db.prepare("CREATE TABLE IF NOT EXISTS popup_images(id TEXT PRIMARY KEY,image BLOB NOT NULL)").run();
    batch.unshift(db.prepare("INSERT INTO popup_images(id,image) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET image=excluded.image").bind(id,bytes));
  }else if(!old)throw new InputError("Choose a banner image.");
  await db.batch(batch);
  return json({saved:true,id});
}

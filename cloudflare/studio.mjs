import {InputError,json} from "./checkout.mjs";

const styles = new Map([
  ["sherwani-collar",["Sherwani Collar",["band-front","band-side","band","cuff"]]],
  ["shirt-collar",["Shirt Collar",["band-front","band-side","shirt","cuff"]]],
  ["round-neck",["Round Neck",["band-front","band-side","round","cuff"]]],
  ["unstitched",["Unstitched",["fabric"]]]
]);
const sizesAllowed=["XS","S","M","L","XL","XXL","3XL"];
const maxBody=8200000;
const table="CREATE TABLE IF NOT EXISTS studio_images_v1 (path TEXT PRIMARY KEY, content BLOB NOT NULL)";
const invalid=message=>{throw new InputError(message)};
async function parse(request){
  if(!request.headers.get("content-type")?.startsWith("multipart/form-data;")||!request.body)invalid("Choose product photos.");
  if(Number(request.headers.get("content-length"))>maxBody)invalid("Image set too large.");
  const reader=request.body.getReader(),chunks=[];
  let size=0;
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if((size+=value.byteLength)>maxBody){await reader.cancel();invalid("Image set too large.")}
    chunks.push(value);
  }
  try{
    const data=await new Response(new Blob(chunks),{headers:{"Content-Type":request.headers.get("content-type")}}).formData();
    return [data,JSON.parse(data.get("details"))];
  }catch{invalid("Could not read product details.")}
}

export async function createListings(request,db){
  const [data,d]=await parse(request);
  const {name,hex,quantity,sizes,variants,active}=d||{};
  if(typeof name!=="string"||!name.trim()||name.length>75||/[<>\x00-\x1f]/.test(name)||/unstitched/i.test(name))
    invalid("Enter a colour or product name without the variant type.");
  if(typeof hex!=="string"||!/^#[0-9a-f]{6}$/i.test(hex)||typeof active!=="boolean"||
    !Number.isInteger(quantity)||quantity<0||quantity>100000)invalid("Check colour and stock.");
  if(!Array.isArray(variants)||!variants.length||variants.length>4||new Set(variants.map(v=>v?.key)).size!==variants.length)
    invalid("Choose at least one distinct variant.");
  const photos=new Set();
  for(const v of variants){
    if(!styles.has(v?.key)||!Number.isInteger(v.price)||v.price<1||v.price>1000000)invalid("Check variant prices.");
    for(const role of styles.get(v.key)[1])photos.add(role);
  }
  if(!Array.isArray(sizes)||new Set(sizes).size!==sizes.length||sizes.some(s=>!sizesAllowed.includes(s))||
    (!sizes.length&&variants.some(v=>v.key!=="unstitched")))invalid("Choose stitched sizes.");
  const label=name.trim().replace(/\s+/g," "),key=label.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  if(!key)invalid("Include English letters or digits in the product name.");
  const id="mehrab-studio-"+key+"-"+hex.slice(1).toLowerCase();
  const pool="Studio "+key+" "+hex.toUpperCase();
  const path=role=>"media/uploads/studio/"+id+"/"+role+".webp";
  await db.prepare(table).run();
  const batch=[];
  const current=await db.prepare("SELECT name FROM stock_pools WHERE name=?").bind(pool).first();
  if(!current)batch.push(db.prepare("INSERT INTO stock_pools(name,quantity) VALUES (?,?)").bind(pool,quantity));
  const slugs=[];
  for(const {key:variant,price} of variants){
    const [style,roles]=styles.get(variant);
    const slug=id+"-"+variant+"-shalwar-kameez",u=variant==="unstitched";
    const title=(/^mehrab /i.test(label)?label:"Mehrab "+label)+" "+style+" Shalwar Kameez";
    const chosen=u?[]:sizesAllowed.filter(s=>sizes.includes(s));
    if(await db.prepare("SELECT slug FROM products WHERE slug=? OR lower(name)=lower(?)").bind(slug,title).first())
      return json({error:style+" already exists. Edit that listing or untick it."},409);
    const details={slug,name:title,sizes:chosen,price,images:roles.map(path),collectionSlugs:[u?"unstitched":"ready"],colors:[label],hex,
      fabric:"Wash & Wear",isNew:true,description:label+" · "+style+" · Wash & Wear"};
    slugs.push(slug);
    batch.push(db.prepare("INSERT INTO products(slug,name,price,sizes,available) VALUES (?,?,?,?,?)").bind(slug,title,price,JSON.stringify(chosen),Number(active)),
      db.prepare("INSERT INTO product_details(slug,data) VALUES (?,?)").bind(slug,JSON.stringify(details)));
    for(const size of u?["-"]:chosen)batch.push(db.prepare("INSERT INTO stock(slug,size,pool) VALUES (?,?,?)").bind(slug,size,pool));
  }
  for(const role of photos){
    const file=data.get(role);
    if(!file||file.type!=="image/webp"||file.size<32||file.size>1500000)invalid("Invalid or oversized photo: "+role);
    const bytes=await file.arrayBuffer(),header=new TextDecoder().decode(bytes.slice(0,16));
    if(!header.startsWith("RIFF")||header.slice(8,12)!=="WEBP"||new DataView(bytes).getUint32(4,true)!==bytes.byteLength-8)
      invalid("Invalid WebP file.");
    batch.push(db.prepare("INSERT INTO studio_images_v1(path,content) VALUES (?,?) ON CONFLICT(path) DO NOTHING").bind(path(role),bytes));
  }
  try{await db.batch(batch)}catch(error){
    if(/unique constraint/i.test(error.message))return json({error:"This listing already exists. Refresh products."},409);
    throw error;
  }
  return json({slugs,quantity:current?.quantity??quantity,existingPool:Boolean(current)},201);
}

export async function studioImage(db,path){
  if(!/^\/media\/uploads\/studio\/[a-z0-9-]+\/[a-z-]+\.webp$/.test(path))return new Response(null,{status:404});
  const row=await db.prepare("SELECT content FROM studio_images_v1 WHERE path=?").bind(path.slice(1)).first();
  return row?new Response(new Uint8Array(row.content),{headers:{"Content-Type":"image/webp","X-Content-Type-Options":"nosniff","Cache-Control":"public, max-age=86400"}}):new Response(null,{status:404});
}

import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {generateDraft,publishDue,socialTick,socialAdmin,socialImage,pakistanSlot,validImage} from "../cloudflare/social-manager.mjs";
const schema=readFileSync(new URL("../cloudflare/migrations/0001_schema.sql",import.meta.url),"utf8");
const migration=readFileSync(new URL("../cloudflare/migrations/0007_social_manager.sql",import.meta.url),"utf8");
function makeDb(){
 const core=new DatabaseSync(":memory:");core.exec(schema);core.exec(migration);core.exec(migration);
 function wrap(query,params=[]){
  const st=()=>core.prepare(query),args=()=>params.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);
  return {bind(...v){return wrap(query,v)},async first(){return st().get(...args())??null},async all(){return {results:st().all(...args())}},async run(){return {meta:{changes:st().run(...args()).changes}}}};
 }
 const DB={prepare:wrap,async batch(statements){core.exec("BEGIN");try{const res=[];for(const s of statements)res.push(await s.run());core.exec("COMMIT");return res}catch(e){core.exec("ROLLBACK");throw e}}};
 core.exec("INSERT INTO products VALUES('a','Mehrab Navy',4750,'[\"M\"]',1),('b','Sold Out',4750,'[\"M\"]',1); INSERT INTO stock_pools(name,quantity) VALUES ('a',3),('b',0); INSERT INTO stock VALUES('a','M','a'),('b','M','b');");
 for(const slug of ["a","b"])core.prepare("INSERT INTO product_details VALUES(?,?)").run(slug,JSON.stringify({images:["media/"+slug+".jpg"]}));
 return {core,DB};
}
const req=body=>new Request("https://mehrabessentials.com/admin/social",{method:"POST",body:JSON.stringify(body)});
const epoch=Date.parse("2026-12-14T14:00:00Z")/1000;
test("Pakistan time and image allowlist",()=>{
 assert.deepEqual(pakistanSlot(epoch,19),{day:"2026-12-14",weekday:0,time:epoch});
 assert.equal(pakistanSlot(Date.parse("2026-12-14T20:00:00Z")/1000,19).day,"2026-12-15");
 assert.equal(validImage("media/a.webp"),"/media/a.webp");
 for(const x of ["https://evil.invalid/a.jpg","media/../secret.jpg","/private/a.jpg","media/a.svg"])assert.equal(validImage(x),null);
});
test("default pause and off switches make no network calls; manual draft is free",async()=>{
 const {DB,core}=makeDb();const env={DB};
 await socialTick(env,epoch);assert.equal(await generateDraft(env,{epoch}),null);
 const id=await generateDraft(env,{manual:true,epoch});
 assert.ok(id);const p=core.prepare("SELECT * FROM social_posts").get();
 assert.equal(p.slug,"a");assert.equal(p.state,"draft");assert.equal(p.ai_used,0);
 assert.equal(core.prepare("SELECT COUNT(*) n FROM social_budget").get().n,0);
 await publishDue(env,epoch+300);
 assert.equal(core.prepare("SELECT status FROM social_jobs").get().status,"queued");
});
test("automatic mode deduplicates daily slots and queues each selected channel",async()=>{
 const {DB,core}=makeDb();core.exec("UPDATE social_settings SET mode='automatic',channels='instagram,facebook',days_per_week=7");
 const env={DB};
 assert.ok(await generateDraft(env,{epoch}));assert.equal(await generateDraft(env,{epoch:epoch+300}),null);
 assert.equal(core.prepare("SELECT state FROM social_posts").get().state,"approved");
 assert.equal(core.prepare("SELECT COUNT(*) n FROM social_jobs").get().n,2);
});
test("approval edits and cancellation are state restricted",async()=>{
 const {DB,core}=makeDb();const env={DB};
 const id=await generateDraft(env,{manual:true});
 const due=Math.floor(Date.now()/1000)+200;
 assert.equal((await socialAdmin(req({action:"approve",id,caption:"Test",scheduled_at:due}),env,"/admin/social")).status,200);
 assert.equal((await socialAdmin(req({action:"approve",id,caption:"Again",scheduled_at:due}),env,"/admin/social")).status,409);
 assert.equal((await socialAdmin(req({action:"cancel",id}),env,"/admin/social")).status,200);
 assert.equal(core.prepare("SELECT status FROM social_jobs").get().status,"cancelled");
});
test("AI calls reserve budget atomically and cannot exceed configured limit",async()=>{
 const {DB,core}=makeDb();core.exec("UPDATE social_settings SET mode='approval',ai_enabled=1,budget_microusd=100,days_per_week=7");
 const old=globalThis.fetch;let calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({output:[{content:[{type:"output_text",text:"Refined traditional style."}]}]})};
 try{
  const env={DB,SOCIAL_AI_ENABLED:"1",OPENAI_API_KEY:"fake",SOCIAL_OPENAI_MODEL:"test",SOCIAL_AI_RESERVE_MICROUSD:"100"};
  await generateDraft(env,{epoch});await generateDraft(env,{epoch:epoch+86400});
  assert.equal(calls,1);assert.equal(core.prepare("SELECT reserved_microusd FROM social_budget").get().reserved_microusd,100);
  assert.equal(core.prepare("SELECT SUM(ai_used) n FROM social_posts").get().n,1);
 }finally{globalThis.fetch=old;}
});
test("mock publication separates channels and never retries an ambiguous failure",async()=>{
 const {DB,core}=makeDb();core.exec("UPDATE social_settings SET mode='automatic',channels='instagram,facebook',days_per_week=7");
 const env={DB,SOCIAL_PUBLISH_ENABLED:"1",META_GRAPH_VERSION:"v27.0",META_PAGE_TOKEN:"fake",META_IG_ID:"123",META_PAGE_ID:"456",ASSETS:{fetch:async()=>new Response(Uint8Array.of(255,216,255,217))}};
 const id=await generateDraft(env,{epoch});
 const old=globalThis.fetch;let calls=[];
 globalThis.fetch=async(url,options)=>{calls.push([String(url),options.method||"GET"]);
  if(String(url).endsWith("/123/media"))return Response.json({id:"789"});
  if(String(url).includes("/789?"))return Response.json({status_code:"FINISHED"});
  if(String(url).endsWith("/123/media_publish"))return Response.json({id:"987"});
  throw Error("Simulated ambiguous failure");
 };
 try{
  await publishDue(env,epoch+300);await publishDue(env,epoch+600);
  assert.equal(calls.length,4);
  const jobs=core.prepare("SELECT channel,status,provider_id FROM social_jobs ORDER BY channel").all();
  assert.equal(jobs[0].status,"review");assert.equal(jobs[1].status,"published");assert.equal(jobs[1].provider_id,"987");
  const result=await socialImage(env,"/social-media/image/"+id+".jpg");
  assert.equal(result.status,200);assert.equal(result.headers.get("content-type"),"image/jpeg");
 }finally{globalThis.fetch=old;}
});
test("stock changes stop queued jobs before external API",async()=>{
 const {DB,core}=makeDb();core.exec("UPDATE social_settings SET mode='automatic',days_per_week=7");
 const env={DB,SOCIAL_PUBLISH_ENABLED:"1",META_GRAPH_VERSION:"v27.0",META_PAGE_TOKEN:"fake",META_IG_ID:"123"};
 await generateDraft(env,{epoch});core.exec("UPDATE stock_pools SET quantity=0");
 await publishDue(env,epoch+300);
 assert.equal(core.prepare("SELECT status FROM social_jobs").get().status,"review");
});
test("settings reject invalid spend and channel values",async()=>{
 const {DB}=makeDb();const config={action:"settings",mode:"automatic",channels:"instagram",hour_pkt:19,days_per_week:4,ai_enabled:1,budget_microusd:100000001};
 assert.equal((await socialAdmin(req(config),{DB},"/admin/social")).status,400);
 config.budget_microusd=0;config.channels="untrusted";
 assert.equal((await socialAdmin(req(config),{DB},"/admin/social")).status,400);
});
test("automatic paid AI selects only an approved caption angle, never writes claims",async()=>{
 const {DB,core}=makeDb();core.exec("UPDATE social_settings SET mode='automatic',ai_enabled=1,budget_microusd=100");
 const old=globalThis.fetch;globalThis.fetch=async()=>Response.json({output:[{content:[{type:"output_text",text:"1"}]}]});
 try{
  await generateDraft({DB,SOCIAL_AI_ENABLED:"1",OPENAI_API_KEY:"fake",SOCIAL_OPENAI_MODEL:"test",SOCIAL_AI_RESERVE_MICROUSD:"100"},{epoch});
  const p=core.prepare("SELECT * FROM social_posts").get();
  assert.equal(p.ai_used,1);assert.equal(p.state,"approved");assert.match(p.caption,/quiet statement/);
 }finally{globalThis.fetch=old;}
});

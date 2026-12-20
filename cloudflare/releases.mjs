import {json, readJson} from './checkout.mjs';

const tagOf=v=>v?.annotations?.['workers/tag']||'';
const staged=v=>/^mehrab-[a-f0-9]{12}$/.test(tagOf(v));
const date=v=>v.metadata?.created_on||v.created_on;
function onlyVersion(d){
  return d?.versions?.length===1 && d.versions[0].percentage===100 ? d.versions[0].version_id : null;
}
export async function releases(request,env){
  if(!['https://mehrabessentials.com','https://www.mehrabessentials.com'].includes(new URL(request.url).origin))
    return json({error:'Use the production admin.'},403);
  if(!['GET','POST'].includes(request.method))return json({error:'Unsupported method.'},405);
  if(!/^[a-f0-9]{32}$/i.test(env.RELEASE_ACCOUNT_ID||'')||!env.RELEASE_TOKEN)
    return json({error:'Setup required. Configure RELEASE_ACCOUNT_ID and RELEASE_TOKEN in Cloudflare.'},503);
  const root='https://api.cloudflare.com/client/v4/accounts/'+env.RELEASE_ACCOUNT_ID+'/workers/scripts/mehrab-production';
  async function cf(path,body){
    const operation=body?'deployment update':path.slice(1);
    let res;
    try{
      res=await fetch(root+path,{method:body?'POST':'GET',redirect:'manual',cache:'no-store',
      headers:{Authorization:'Bearer '+env.RELEASE_TOKEN,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
    }catch(e){
      throw new Error('Cloudflare '+operation+' '+(e.name==='TimeoutError'?'timeout':'request failed'));
    }
    // Reject redirects before reading the response or forwarding credentials.
    if(!res.ok)throw new Error('Cloudflare '+operation+' HTTP '+res.status);
    const data=await res.json().catch(()=>null);
    if(!data?.success||!data.result)throw new Error('Cloudflare '+operation+' invalid response');
    return data.result;
  }
  const write=request.method==='POST';
  const input=write?await readJson(request):null;
  if(write&&(!['deploy','rollback'].includes(input?.action)||!input.current||!input.target))
    return json({error:'Select a release first.'},400);
  if(write){
    const lock=await env.DB.prepare(`INSERT INTO config(key,value) VALUES('release_lock',unixepoch()+45)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE CAST(config.value AS INTEGER)<=unixepoch()`).run();
    if(!lock.meta.changes)return json({error:'A release was just requested. Refresh and wait 45 seconds before another change.'},409);
  }
  try{
    const [history,list]=await Promise.all([cf('/deployments'),cf('/versions')]);
    const rows=Array.isArray(history)?history:history.deployments;
    const versions=Array.isArray(list)?list:list.items;
    if(!Array.isArray(rows)||!Array.isArray(versions))throw new Error("Cloudflare unexpected release format");
    const sorted=rows.sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on));
    const live=sorted[0], id=onlyVersion(live);
    if(!id)return json({error:'No single active version. Check Cloudflare Deployments.'},409);
    const find=id=>versions.find(v=>v.id===id);
    const previous=sorted.find(d=>onlyVersion(d)&&onlyVersion(d)!==id);
    const latest=versions[0], prior=find(onlyVersion(previous));
    // Never silently skip an unrecognised newer upload or promote a stale version.
    const next=staged(latest)&&latest.id!==id&&Date.parse(date(latest))>Date.parse(live.created_on)?latest:null;
    const back=staged(prior)&&staged(find(id))?prior:null;
    const info=v=>v?{id:v.id,commit:tagOf(v).slice(7),created:date(v)}:null;
    if(!write)return json({current:live.id,version:id,deployed:live.created_on,
      next:info(next),back:info(back),unmarked:!staged(latest)});
    const target=input.action==='deploy'?next:back;
    if(!target||target.id!==input.target||live.id!==input.current)
      return json({error:'Release changed or unavailable. Refresh and review again.'},409);
    const result=await cf('/deployments',{strategy:'percentage',
      versions:[{version_id:target.id,percentage:100}],
      annotations:{'workers/message':'Mehrab owner '+input.action+' '+tagOf(target)}});
    return json({accepted:true,deployment:result.id});
  }catch(e){
    const code=/^Cloudflare (?:(?:deployment update|versions|deployments) (?:HTTP \d+|request failed|timeout|invalid response)|unexpected release format)$/.test(e.message)?e.message:'Cloudflare unavailable';
    return json({error:code+'. Check permissions and deployment history before retrying.'},502);
  }
}

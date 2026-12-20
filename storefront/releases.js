export function setupReleases(api){
  const panel=document.querySelector('[data-panel="releases"]');
  const status=panel.querySelector('[role="status"]');
  const actions=panel.querySelector('[data-actions]');
  const date=s=>new Date(s).toLocaleString('en-PK',{timeZone:'Asia/Karachi'})+' PKT';
  let revision=0,busy=false;
  function clear(){revision++;status.textContent='';actions.replaceChildren()}
  async function load(expected){
    if(busy&&!expected)return;
    clear();
    const seq=revision;
    status.textContent='Checking Cloudflare…';
    try{
      const state=await api('/admin/releases');
      if(seq!==revision)return;
      status.textContent=(expected?(expected===state.version?'Change verified. ':'Change not yet verified. Refresh shortly. '):'')+
        'Live version '+state.version.slice(0,8)+' · '+date(state.deployed);
      const note=document.createElement('p');
      note.textContent=state.next?'Ready · '+state.next.commit+' · '+date(state.next.created):
        state.unmarked?'No tagged build ready. Check Workers Builds.':'No newer build ready.';
      actions.append(note);
      for(const [action,label,target] of [['deploy','Deploy latest changes',state.next],['rollback','Roll back to previous version',state.back]]){
        if(!target)continue;
        const button=document.createElement('button');
        button.type='button';
        button.textContent=label+' · '+target.commit;
        button.style.cssText='display:block;white-space:normal;width:100%;min-height:48px;margin:12px 0;padding:12px;overflow-wrap:anywhere';
        if(action==='rollback')button.style.background='#80372e';
        button.onclick=async()=>{
          if(busy||!confirm(label+' ('+target.commit+') for all visitors? Check database compatibility first. This does not change database records.'))return;
          busy=true;
          actions.replaceChildren();
          status.textContent='Requesting change…';
          try{
            await api('/admin/releases',{action,current:state.current,target:target.id});
            if(seq===revision)await load(target.id);
          }catch(e){if(seq===revision)status.textContent=e.message+' Refresh to check live status.'}
          finally{busy=false}
        };
        actions.append(button);
      }
      if(!state.back)actions.append('Rollback requires a previous tagged release.');
    }catch(e){if(seq===revision)status.textContent=e.message}
  }
  return {load,clear};
}

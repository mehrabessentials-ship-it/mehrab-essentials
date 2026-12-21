// Finished garment dimensions in inches, aligned with cloudflare/fit.mjs.
window.MehrabFit=(()=>{
  const groups=[
    ['Kameez',['Length','Shoulder','Chest','Waist','Hip','Sleeve length','Armhole','Cuff','Neck']],
    ['Bottom',['Bottom length','Bottom waist','Seat','Thigh','Leg opening']]
  ];
  const keys=groups.flatMap(([,fields])=>fields);
  function summary(values){
    return values?keys.map(k=>k+' '+values[k]+'″').join(' · '):'';
  }
  function panel(host,initial={},onEdit){
    const inputs={};
    host.style.cssText='grid-column:1/-1;min-width:0;width:100%;box-sizing:border-box;text-align:left;background:#f5f6f2;color:#162b25;border:1px solid #d5dbd4;border-radius:8px;padding:14px;margin:12px 0';
    function text(tag,value){
      const el=document.createElement(tag);
      el.textContent=value;
      el.style.cssText='display:block;margin:5px 0 10px;line-height:1.45;letter-spacing:normal;text-transform:none';
      host.append(el);
    }
    text('strong','Custom measurements · inches');
    text('small','Measure a well-fitting suit, not your body. Enter full circumferences for chest, waist, hip, armhole, cuff, neck, seat, thigh and leg opening. Double flat widths. Measure shoulder seam to seam.');
    text('small','These measurements apply to every piece in this line. Add another suit separately for a different fit.');
    for(const [section,fields] of groups){
      text('strong',section);
      const grid=document.createElement('div');
      grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(114px,100%),1fr));gap:12px;margin:0 0 16px';
      host.append(grid);
      for(const key of fields){
        const label=document.createElement('label');
        label.style.cssText='display:block;min-width:0;font:14px/1.4 Arial;text-transform:none;letter-spacing:normal;margin:0';
        label.textContent=key;
        const input=document.createElement('input');
        Object.assign(input,{type:'number',min:'1',max:'120',step:'0.01',inputMode:'decimal',autocomplete:'off',value:initial?.[key]??'',required:true});
        input.style.cssText='display:block;width:100%;box-sizing:border-box;min-height:44px;border:1px solid #adb8b2;border-radius:4px;background:white;color:#142720;padding:8px;margin-top:5px;font:16px Arial';
        label.append(input);
        grid.append(label);
        inputs[key]=input;
      }
    }
    const read=()=>host.hidden?undefined:Object.fromEntries(keys.map(k=>[k,inputs[k].value===''?null:Number(inputs[k].value)]));
    if(onEdit)host.addEventListener('input',()=>onEdit(read()));
    return {read,show(active){
      host.hidden=!active;
      host.style.display=active?'block':'none';
      for(const el of Object.values(inputs))el.disabled=!active;
    }};
  }
  return {panel,summary};
})();

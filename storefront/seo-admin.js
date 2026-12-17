
export function setupSeo(find,api){
 const el=k=>find('seo-'+k),list=el('page');
 let pages=[],fields={};
 function preview(){
   el('url').textContent='https://mehrabessentials.com'+list.value;
   el('preview').textContent=el('title').value||el('title').placeholder;
   el('copy').textContent=el('desc').value||el('desc').placeholder;
 }
 function select(){
   const page=pages.find(p=>p.path===list.value);
   el('status').textContent=page?'':'No matching listings';
   el('form').querySelector('button').disabled=!page;
   for(const k of ['title','desc']){
     el(k).placeholder=page?.[k]||'';
     el(k).value=fields[list.value]?.[k]||'';
   }
   preview();
 }
 function filter(){
   const q=el('filter').value.trim().toLowerCase();
   list.replaceChildren(...pages.filter(p=>p.title.toLowerCase().includes(q)).map(p=>new Option(p.title,p.path)));
   select();
 }
 el('filter').oninput=filter;
 list.onchange=select;
 el('desc').oninput=el('title').oninput=preview;
 el('form').onsubmit=async e=>{
   e.preventDefault();
   const data={path:list.value};
   for(const k of ['title','desc','ga','google','pixel'])data[k]=el(k).value.trim();
   try{
     await api('/admin/seo',data);
     fields[data.path]=data;
     el('status').textContent='SEO settings saved.';
   }catch(error){el('status').textContent=error.message}
 };
 return async()=>{
   ({pages,fields}=await api('/admin/seo'));
   for(const k of ['ga','google','pixel'])el(k).value=fields.google?.[k]||'';
   el('filter').value='';
   filter();
 };
}

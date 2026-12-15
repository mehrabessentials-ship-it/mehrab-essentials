
(()=>{
 const id=document.currentScript.dataset.id;
 if(location.origin!=='https://mehrabessentials.com'||!/^G-[A-Z0-9]+$/.test(id))return;
 const button=document.createElement('button');
 button.type='button';
 button.textContent='Analytics preferences';
 button.style.cssText='display:block;margin:1em auto;padding:10px;text-decoration:underline';
 const box=document.createElement('div');
 box.style.cssText='position:fixed;bottom:12px;left:12px;max-width:min(92vw,420px);background:white;color:#191919;padding:24px;box-shadow:0 2px 22px #0002;z-index:99999';
 box.textContent='May we use Google Analytics cookies to measure visits to the shop? You can change this choice in Analytics preferences.';
 const key='mehrab.analytics';
 const choice=localStorage.getItem(key);
 box.hidden=!!choice;
 button.onclick=()=>box.hidden=false;
 for(const value of ['Allow','Decline']){
   const b=document.createElement('button');
   b.textContent=value;
   b.style.cssText='margin:10px;padding:10px;border:1px solid';
   b.onclick=()=>{
     localStorage.setItem(key,value);
     if(value==='Decline')window['ga-disable-'+id]=true;
     location.reload();
   };
   box.append(b);
 }
 document.body.append(button,box);
 if(choice!=='Allow')return;
 window.dataLayer=window.dataLayer||[];
 function gtag(){window.dataLayer.push(arguments)}
 gtag('js',new Date());
 gtag('config',id,{allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+location.pathname,page_referrer:''});
 const script=document.createElement('script');
 script.src='https://www.googletagmanager.com/gtag/js?id='+id;
 document.head.append(script);
})();


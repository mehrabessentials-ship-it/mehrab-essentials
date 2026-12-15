// Private acceptance testing only. The public Worker uses worker.mjs directly.
import store from "./worker.mjs";
export default {
 async fetch(request, env) {
   const url=new URL(request.url);
   const path=url.pathname;
   const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"};
   if(url.hostname!=="mehrab-production.mehrabessentials.workers.dev")
     return new Response("Not available",{status:404,headers});
   const read=request.method==="GET"||request.method==="HEAD";
   const admin=path==="/admin"||path.startsWith("/admin/");
   const code=read && /^\/[a-z0-9-]+\.(js|css)$/.test(path) && path!=="/catalog.js";
   if(!admin&&!code){
     const session=await store.fetch(new Request(new URL("/admin/session",url),{
       headers:{cookie:request.headers.get("cookie")||""}
     }),env);
     if(!session.ok){
       if(read && path==="/")return new Response(null,{status:302,headers:{...headers,Location:"/admin"}});
       return new Response("Private checkout test",{status:403,headers});
     }
   }
   const response=await store.fetch(request,env);
   const h=new Headers(response.headers);
   for(const [k,v] of Object.entries(headers))h.set(k,v);
   // The test host alone needs the owner cookie on storefront requests.
   if(path==="/admin/login"||path==="/admin/logout"){
     const cookie=h.get("set-cookie");
     if(cookie)h.set("set-cookie",cookie.replace("Path=/admin;","Path=/;"));
   }
   return new Response(response.body,{status:response.status,headers:h});
 }
};

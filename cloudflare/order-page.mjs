const escape = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const steps = ["New","Confirmed","Packed","Dispatched","Delivered"];
const date = d => d ? new Date(d).toLocaleDateString("en-GB",{timeZone:"Asia/Karachi",day:"numeric",month:"short",year:"numeric"}) : "To be confirmed";
function time(value) {
  if (!/^\d\d:\d\d$/.test(value)) return "To be confirmed";
  const [h,m]=value.split(":");
  return (Number(h)%12 || 12)+":"+m+(Number(h)<12?" AM":" PM")+" PKT";
}
export function orderPage(order,code,confirmed) {
  const cancelled=order?.status==="Cancelled";
  const index=steps.indexOf(order?.status);
  const headline=!order?"Order not found":cancelled?"Order cancelled":confirmed?"Thank you for your order.":index===4?"Order delivered":"Track your order";
  const note=!order?"Check the private link in your order confirmation.":cancelled?"This order has been cancelled.":confirmed?
    "We’ve received your order. Save your tracking link for updates.":
    ["We’ve received your order.","Your order is confirmed.","Your order is packed and ready for dispatch.","Your parcel is on its way.","Thank you for choosing Mehrab."][index] || "";
  const row=(k,v)=>'<div><dt>'+k+'</dt><dd>'+escape(v)+'</dd></div>';
  const details=order ? row("Order number",order.id)+row("Placed on",date(order.created))+
    row("Order total","PKR "+(order.subtotal+order.delivery_fee).toLocaleString("en-PK"))+
    row("Status",order.status==="New"?"Order received":order.status)+
    (!cancelled && index!==4?row("Estimated delivery",date(order.tentative_delivery_date))+row("Estimated time",time(order.delivery_time)):"")+
    (!cancelled && order.courier?row("Courier",order.courier):"")+
    (!cancelled && order.tracking_number?row("Tracking number",order.tracking_number):""):"";
  const progress=order && !confirmed && !cancelled ? '<ol aria-label="Order progress">'+steps.map((s,i)=>
    '<li '+(i===index?'aria-current="step"':'')+' class="'+(i<=index?'done':'')+'">'+(i===0?'Received':s)+'</li>').join("")+'</ol>':"";
  const action=order?confirmed?'<a class="primary" href="/track/'+escape(code)+'">Track my order &nbsp; →</a>':
    '<a class="primary" href="/track/'+escape(code)+'">Refresh status</a>':"";
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${headline} · Mehrab Essentials</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#1a2926;background:#f8f7f3;font:15px/1.5 Arial,sans-serif;text-align:center}
header{background:white;border-bottom:1px solid #e7e4dc}img{display:block;margin:auto;object-fit:contain}
main{width:min(94%,670px);margin:32px auto;padding:34px clamp(14px,5vw,52px);background:white;border-top:3px solid #af8e54;box-shadow:0 12px 40px #31260709}
svg{color:#9d7a3d}h1{font:normal clamp(29px,5vw,42px)/1.15 Georgia,serif;margin:12px 0}
p{color:#596460;margin:0 auto 24px;max-width:400px}dl{margin:22px 0}dl div{display:flex;justify-content:space-between;gap:14px;padding:11px 0;border-bottom:1px solid #eeeae3}
dt{text-align:left;color:#58645e}dd{text-align:right;font-weight:600;margin:0;overflow-wrap:anywhere}
nav{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}nav a{color:#18342e;border:1px solid #d6ded9;padding:13px 18px;text-decoration:none;flex:1;min-width:174px}
.primary{background:#18342e;color:white;border-color:#18342e}nav a:hover{border-color:#ad874d}
ol{display:flex;padding:0;list-style:none;margin:30px 0;font-size:13px;color:#646e68}
li{flex:1;position:relative;isolation:isolate}li:before{content:"";display:block;border-radius:50%;width:11px;height:11px;margin:0 auto 8px;background:#dcded9;box-shadow:0 0 0 4px white}
li+li:after{content:"";position:absolute;right:50%;top:5px;width:100%;height:1px;background:#dcded9;z-index:-1}
.done:before,.done:after{background:#1c5143}[aria-current]{font-weight:bold;color:#174937}[aria-current]:before{box-shadow:0 0 0 3px white,0 0 0 5px #b99d68}
footer{letter-spacing:4px;font-size:11px;margin:24px auto;color:#67583b}
@media(max-width:540px){main{margin:14px auto;padding:22px 16px}ol{display:block;text-align:left;margin:12px 8px}li{padding:6px 0 6px 28px}li:before{position:absolute;left:0;top:10px}li+li:after{width:1px;height:100%;left:5px;top:auto;bottom:50%}body{font-size:14px}}
</style><header><a href="/"><img width="88" height="88" src="/media/mehrab-logo.png" alt="Mehrab Essentials home"></a></header>
<main><svg width="54" height="54" viewBox="0 0 50 50" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="25" cy="25" r="23"/><path d="${!order||cancelled?'M17 17L33 33M33 17L17 33':confirmed||index===4?'M13 25l8 8 16-17':'M25 10v15l10 6'}"/></svg>
<h1>${headline}</h1><p>${note}</p>${progress}${order?'<dl>'+details+'</dl>':''}
<nav>${action}${!confirmed&&index===4?'<a href="/review/'+escape(code)+'">Review your purchase</a>':""}<a href="/">Back to store</a></nav></main><footer>MEHRAB ESSENTIALS</footer></html>`,{status:order?200:404,headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer",
    "X-Robots-Tag":"noindex, nofollow","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'"
  }});
}

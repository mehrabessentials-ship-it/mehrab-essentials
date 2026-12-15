import {json} from "./checkout.mjs";

export async function verify(request, env, action, token) {
  if (!env.TURNSTILE_SECRET) return json({error:"Verification is not configured. Please contact the store."},503);
  const denied = () => json({error:"Verification failed or expired. Please verify again."},403);
  if (typeof token !== "string" || !token.trim() || token.length > 2048) return denied();
  try {
    const body = new URLSearchParams({secret:env.TURNSTILE_SECRET,response:token});
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) body.set("remoteip",ip);
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method:"POST", body, redirect:"error", signal:AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (result.success !== true || result.hostname !== new URL(request.url).hostname ||
        result.action !== action) return denied();
    return null;
  } catch {
    return json({error:"Verification unavailable. Please try again."},503);
  }
}

export async function fingerprint(secret, data) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig = await crypto.subtle.sign("HMAC",key,enc.encode(JSON.stringify(data)));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

export async function checkoutLimit(request,env) {
  if (!env.TURNSTILE_SECRET) return json({error:"Verification is not configured."},503);
  const client = "checkout:"+await fingerprint(env.TURNSTILE_SECRET,request.headers.get("CF-Connecting-IP") || "local");
  const interval = Math.floor(Date.now()/900000);
  const counter = await env.DB.prepare(`INSERT INTO cloud_login_attempts(client,window,attempts)
    VALUES(?,?,1) ON CONFLICT(client) DO UPDATE SET
    attempts=CASE WHEN window=excluded.window THEN MIN(attempts+1,13) ELSE 1 END,
    window=excluded.window RETURNING attempts`).bind(client,interval).first();
  if(counter.attempts>12) return json({error:"Too many checkout attempts. Please wait 15 minutes."},429,
    {"Retry-After":String(900-Math.floor(Date.now()/1000)%900)});
  if(counter.attempts===1) await env.DB.prepare("DELETE FROM cloud_login_attempts WHERE window < ?").bind(interval-1).run();
  return null;
}

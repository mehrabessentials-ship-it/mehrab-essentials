import {json} from "./checkout.mjs";

export async function verify(request, env, action, token) {
  if (!env.TURNSTILE_SECRET) return json({error:"Verification is not configured. Please contact the store."},503);
  const denied = () => json({error:"Verification failed or expired. Please verify again."},403);
  if (typeof token !== "string" || !token.trim() || token.length > 2048) return denied();
  const body = {secret:env.TURNSTILE_SECRET.trim(),response:token,idempotency_key:crypto.randomUUID()};
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) body.remoteip=ip;
  // Only retry transport/provider failures. Keep the verification key stable across attempts.
  for (let attempt=0;attempt<2;attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    let phase = "request";
    try {
      const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
        redirect:"manual", signal:controller.signal
      });
      phase = "response-" + response.status;
      if (!response.ok && response.status !== 400) throw new Error();
      const result = await response.json();
      if (result.success !== true) {
        const codes = result["error-codes"] || [];
        console.warn("Turnstile rejected",action,codes);
        if (codes.includes("internal-error") && !attempt) continue;
        if (codes.some(c=>c.includes("secret"))) return json({error:"Store verification needs attention. Please contact Mehrab."},503);
        return denied();
      }
      if (result.hostname !== new URL(request.url).hostname || result.action !== action) {
        console.warn("Turnstile hostname or action mismatch",action);
        return denied();
      }
      return null;
    } catch (error) {
      const code = controller.signal.aborted ? "timeout" : phase;
      console.error("Turnstile unavailable",action,code,error.name);
      if (!attempt) continue;
      return json({error:"Security check could not connect ("+code+"). Please retry. No submission was made."},503);
    } finally {
      clearTimeout(timer);
    }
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

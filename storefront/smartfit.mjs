import { assess, moved, steps, edges } from './smartfit-core.mjs';

// Preview is deliberately opt-in. Never expose an unvalidated size to checkout.
if (new URLSearchParams(location.search).get('smartfit') === '1') init();
function init(){
  const picker=document.querySelector('#product-size');
  const label=document.querySelector('#product-size-label');
  if(!picker || !label) return;
  const launch=document.createElement('button');
  launch.id='smartfit-launch';launch.type='button';launch.hidden=true;
  launch.innerHTML='<strong>Custom size · SmartFit test</strong><small>Try private camera-guided measurement capture</small>';
  label.insertAdjacentElement('afterend',launch);
  const updateVisibility=()=>{launch.hidden=label.hidden || picker.options.length<2 || document.querySelector('#product-add')?.disabled;};
  const observer=new MutationObserver(updateVisibility);
  observer.observe(label,{attributes:true,attributeFilter:['hidden']});
  observer.observe(picker,{childList:true});
  const add=document.querySelector('#product-add');
  if(add)observer.observe(add,{attributes:true,attributeFilter:['disabled']});
  updateVisibility();
  const dialog=document.createElement('dialog');dialog.id='smartfit-dialog';dialog.setAttribute('aria-labelledby','sf-title');
  dialog.innerHTML=`<header class="sf-header"><div><div class="sf-brand">MEHRAB · SMARTFIT</div><div class="sf-beta">PRIVATE PROTOTYPE</div></div><button type="button" class="sf-close" aria-label="Close SmartFit">×</button></header>
  <section class="sf-content" data-view="setup"><h2 id="sf-title">Prepare for your scan</h2>
  <p>Use a plain, well-lit space and fitted everyday clothes. Keep your shoes off. Set your phone upright on a stable stand at about waist height, with your full body in view. Leave room to turn safely.</p>
  <label>Height in centimetres<input id="sf-height" type="number" min="100" max="230" step=".1" placeholder="e.g. 173" required></label>
  <label>Camera<select id="sf-camera"><option value="user">Front (self scan)</option><option value="environment">Rear (with assistance)</option></select></label><label>Voice guidance<select id="sf-language"><option value="en">English</option><option value="ur">Urdu (if available)</option><option value="off">Off</option></select></label>
  <label class="sf-consent"><input id="sf-consent" type="checkbox">I agree to camera use for this test. Frames are processed in my browser; no images are saved or uploaded. The pose model downloads from external servers.</label>
  <p>This is a scan test only. It does not create an order or provide validated tailoring measurements.</p>
  <button type="button" class="sf-button" id="sf-start">Start camera</button><p id="sf-error" class="sf-error" role="alert"></p></section>
  <section class="sf-content" data-view="scan" hidden><div class="sf-stepbar"><span>Front</span><span>Right</span><span>Left</span></div>
  <div class="sf-stage"><video muted autoplay playsinline></video><canvas aria-hidden="true"></canvas></div>
  <p class="sf-guidance" id="sf-guide" aria-live="polite">Loading camera…</p><div class="sf-progress"><div></div></div><p class="sf-status" id="sf-status">Keep your phone still.</p>
  <button type="button" class="sf-button sf-secondary" id="sf-stop">Cancel scan</button></section>
  <section class="sf-content" data-view="results" hidden><h2>Scan complete</h2><p>Body landmarks from all three poses have been captured in memory. No tailoring measurements have been calculated yet. The results are for camera and posture validation only.</p>
  <div class="sf-results"></div><button type="button" class="sf-button sf-secondary" id="sf-copy">Copy scan diagnostics</button><p id="sf-copy-status" role="status"></p><button type="button" class="sf-button" id="sf-repeat">Scan again</button><button type="button" class="sf-button sf-secondary" id="sf-finish">Return to product</button></section>`;
  document.body.append(dialog);
  const $=s=>dialog.querySelector(s), video=$('video'), canvas=$('canvas'), ctx=canvas.getContext('2d');
  let token=0,stream,model,raf,stage=0,captures=[],front=null,prev=null,held=0,lastFrame=0,lastVideo=-1,lastGuide='',lastSpeech=0,turnUntil=0;
  const show=v=>dialog.querySelectorAll('[data-view]').forEach(el=>{el.hidden=el.dataset.view!==v;});
  const progress=p=>$('.sf-progress div').style.width=(Math.min(1,p)*100)+'%';
  const cancelVoice=()=>{if('speechSynthesis' in window)window.speechSynthesis.cancel();};
  function cleanup(){
    token++;cancelAnimationFrame(raf);stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;
    if(model){try{model.close();}catch{}model=null;}
    ctx.clearRect(0,0,canvas.width,canvas.height);cancelVoice();
  }
  function setup(){cleanup();show('setup');$('#sf-error').textContent='';$('#sf-start').disabled=false;captures=[];front=null;}
  function close(){setup();if(dialog.open)dialog.close();}
  launch.addEventListener('click',()=>{setup();dialog.showModal();});
  $('.sf-close').onclick=close;$('#sf-finish').onclick=close;$('#sf-stop').onclick=setup;$('#sf-repeat').onclick=setup;
  $('#sf-copy').onclick=async()=>{
    try {
      const report={version:1,heightCm:Number($('#sf-height').value),poses:captures.map(({name,metrics})=>({name,metrics}))};
      await navigator.clipboard.writeText(JSON.stringify(report,null,2));
      $('#sf-copy-status').textContent='Diagnostics copied (no photos or raw landmarks).';
    }catch{$('#sf-copy-status').textContent='Clipboard unavailable on this device.';}
  };
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('close',cleanup);
  window.addEventListener('pagehide',cleanup);
  document.addEventListener('visibilitychange',()=>{if(document.hidden && dialog.open && !$( '[data-view="scan"]').hidden)setup();});
  const Urdu={
    'Move a little backwards.':'تھوڑا پیچھے ہٹیں۔','Move a little closer.':'تھوڑا آگے آئیں۔',
    'Move towards the centre of the frame.':'کیمرے کے درمیان میں کھڑے ہوں۔','Perfect. Hold still.':'بالکل ٹھیک۔ اپنی جگہ رکیں۔',
    'Turn 90° to your right.':'اپنی دائیں طرف مڑیں۔','Turn 90° to your left.':'اپنی بائیں طرف مڑیں۔',
    'Face the camera directly.':'کیمرے کی طرف سیدھا دیکھیں۔','Scan complete.':'اسکین مکمل ہو گیا۔',
    'Move your arms slightly away from your body.':'اپنے بازو جسم سے تھوڑے دور رکھیں۔',
    'Make sure your head and both feet are in view.':'سر اور دونوں پاؤں کیمرے میں دکھائیں۔',
    'Find a clear space and step into the frame.':'صاف جگہ پر کیمرے کے سامنے کھڑے ہوں۔',
    'Face your right, not the camera.':'کیمرے کے بجائے اپنی دائیں طرف دیکھیں۔',
    'Face your left, not the camera.':'کیمرے کے بجائے اپنی بائیں طرف دیکھیں۔'
  };
  function guide(message,force=false){
    if(message===$('#sf-guide').textContent&&!force)return;
    $('#sf-guide').textContent=message;
    const language=$('#sf-language').value, now=performance.now();
    if(language==='off'||!('speechSynthesis' in window)||(!force&&(message===lastGuide||now-lastSpeech<1800)))return;
    const voices=window.speechSynthesis.getVoices();
    const ur=voices.find(v=>v.lang.toLowerCase().startsWith('ur'));
    if(language==='ur'&&(!ur||!Urdu[message]))return;
    cancelVoice();const voice=new SpeechSynthesisUtterance(language==='ur'?Urdu[message]:message);
    voice.lang=language==='ur'?'ur-PK':'en-GB';if(language==='ur')voice.voice=ur;
    window.speechSynthesis.speak(voice);lastGuide=message;lastSpeech=now;
  }
  function draw(points,ok){
    if(canvas.width!==video.videoWidth||canvas.height!==video.videoHeight){canvas.width=video.videoWidth;canvas.height=video.videoHeight;}
    const w=canvas.width,h=canvas.height;if(!w||!h)return;
    ctx.clearRect(0,0,w,h);ctx.strokeStyle=ok?'#55e4a1':'#e4c58b';ctx.lineWidth=Math.max(2,w/260);
    ctx.setLineDash([w*.014,w*.014]);ctx.strokeRect(w*.12,h*.055,w*.76,h*.89);ctx.setLineDash([]);
    if(!points)return;
    for(const [a,b] of edges){const p=points[a],q=points[b];if((p.visibility??0)<.5||(q.visibility??0)<.5)continue;ctx.beginPath();ctx.moveTo(p.x*w,p.y*h);ctx.lineTo(q.x*w,q.y*h);ctx.stroke();}
    ctx.fillStyle=ctx.strokeStyle;
    for(const p of points){if((p.visibility??0)<.55)continue;ctx.beginPath();ctx.arc(p.x*w,p.y*h,Math.max(3,w/180),0,Math.PI*2);ctx.fill();}
  }
  function setStep(){
    dialog.querySelectorAll('.sf-stepbar span').forEach((el,i)=>{el.classList.toggle('done',i<stage);el.classList.toggle('active',i===stage);});
    prev=null;held=0;lastFrame=0;progress(0);turnUntil=performance.now()+1400;
    const text=['Face the camera directly.','Turn 90° to your right.','Turn 90° to your left.'][stage];guide(text,true);
  }
  function finish(){
    cleanup();show('results');
    const list=$('.sf-results');list.replaceChildren();
    for(const item of captures){const row=document.createElement('div'),a=document.createElement('span'),b=document.createElement('strong');a.textContent=item.name;b.textContent='Captured ✓';row.append(a,b);list.append(row);}
    const row=document.createElement('div');row.textContent='Entered height: '+$('#sf-height').value+' cm';list.append(row);
    // No frame, image or landmarks are stored persistently or sent to checkout.
    $('#sf-copy-status').textContent='';guide('Scan complete.',true);
  }
  function loop(id){
    if(id!==token||!model)return;
    try{
      const now=performance.now();
      if(video.readyState>=2&&video.currentTime!==lastVideo&&now-lastFrame>=100){
        lastVideo=video.currentTime;
        const dt=lastFrame?Math.min(now-lastFrame,160):0;lastFrame=now;
        const poses=model.detectForVideo(video,now).landmarks;
        const check=assess(poses,steps[stage],front,video.videoWidth/video.videoHeight);
        draw(poses?.[0],check.ok);
        if(now>=turnUntil){
          guide(check.message);held=check.ok&&!moved(prev,check.metrics)?held+dt:0;prev=check.ok?check.metrics:null;
          progress(held/1800);$('#sf-status').textContent=check.ok?'Auto-capture in '+Math.max(1,Math.ceil((1800-held)/1000))+'…':'Waiting for correct position';
          if(held>=1800){
            if(stage===0)front={...check.metrics};
            captures.push({name:['Front','Right','Left'][stage],metrics:{...check.metrics},landmarks:poses[0].slice(11).map(p=>({x:p.x,y:p.y,z:p.z,visibility:p.visibility}))});stage++;
            if(stage===3){finish();return;}setStep();
          }
        }
      }
      raf=requestAnimationFrame(()=>loop(id));
    }catch(error){fail('Pose detection stopped. Please retry in a supported browser.');}
  }
  function fail(message){setup();$('#sf-error').textContent=message;}
  $('#sf-start').onclick=async()=>{
    const height=$('#sf-height'), consent=$('#sf-consent');
    if(!height.reportValidity())return;
    if(!consent.checked){$('#sf-error').textContent='Please consent to camera access first.';return;}
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){fail('Camera access requires HTTPS or localhost.');return;}
    cleanup();const id=token;show('scan');$('#sf-guide').textContent='Loading camera and pose model…';$('#sf-status').textContent='First launch may take a minute.';stage=0;captures=[];front=null;held=0;lastVideo=-1;progress(0);lastGuide='';lastSpeech=0;
    try{
      const newStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:$('#sf-camera').value,width:{ideal:720},height:{ideal:1280}}});
      if(id!==token){newStream.getTracks().forEach(t=>t.stop());return;}
      stream=newStream;video.srcObject=stream;await video.play();
      if(id!==token)return;
      const base='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
      const {FilesetResolver,PoseLandmarker}=await import(base+'/vision_bundle.mjs');
      if(id!==token)return;
      const vision=await FilesetResolver.forVisionTasks(base+'/wasm');
      if(id!==token)return;
      const options={baseOptions:{modelAssetPath:'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',delegate:'CPU'},runningMode:'VIDEO',numPoses:2,minPoseDetectionConfidence:.55,minPosePresenceConfidence:.55,minTrackingConfidence:.55};
      const created=await PoseLandmarker.createFromOptions(vision,options);
      if(id!==token){created.close();return;}
      model=created;setStep();loop(id);
    }catch(error){if(id===token)fail(error.name==='NotAllowedError'?'Camera permission was denied. Allow it in browser settings and retry.':'Camera or pose model could not load. Check your connection and browser, then retry.');}
  };
}

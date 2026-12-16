// Public site key for the Mehrab preview hostname. The private key stays in the Worker.
export const sitekey = '0x4AAAAAAGxKkgFraM3As4tn';
export function setupCheck(button,action) {
  let id, token = '';
  const box = document.createElement('div');
  const note = document.createElement('small');
  note.setAttribute('role','status');
  button.before(box,note);
  const loading = 'Waiting for verification…';
  const failure = 'Verification unavailable. Allow challenges.cloudflare.com and refresh the page.';
  note.textContent = loading;
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onerror = () => { note.textContent = failure; };
  script.onload = () => {
    id = window.turnstile.render(box,{
      sitekey,action,size:'flexible',theme:'light','response-field':false,
      callback(value){token=value;note.textContent='';},
      'expired-callback'(){token='';note.textContent=loading;},
      'timeout-callback'(){token='';note.textContent=loading;},
      'error-callback'(){token='';note.textContent=failure;return true;}
    });
  };
  document.head.append(script);
  return {
    take(){
      if(!token) throw new Error('Complete the security check before continuing.');
      const value=token;
      token='';
      return value;
    },
    reset(){
      token='';
      if(id!==undefined){note.textContent=loading;window.turnstile.reset(id);}
    },
    remove(){
      if(id!==undefined)window.turnstile.remove(id);
      script.onload=null;
      box.remove();
      note.remove();
    }
  };
}

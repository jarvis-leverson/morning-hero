/* Morning Hero: website signup that hands people straight into the app */
(function(){
var CFG={url:'https://avxwdbjzvwlzzswvihbx.supabase.co',key:'sb_publishable_wcb8BYzW4gzSJyazDWQ8ig_6FWz71Z9',app:'https://morning-hero-app.netlify.app'};
var LIVE=!/^__/.test(CFG.url);
var sb=null;function client(){if(!sb&&LIVE&&window.supabase)sb=window.supabase.createClient(CFG.url,CFG.key,{auth:{persistSession:false}});return sb}
window.mhLead=function(name,email,source){var c=client();if(!c)return Promise.resolve();return c.from('leads').insert({name:name,email:email,source:source||'website'}).then(function(){},function(){})};
var css='.su-bg{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center}.su-bg[hidden]{display:none}'+
'.su{width:100%;max-width:460px;background:var(--bg,#f6f4ef);color:var(--ink,#141414);border-radius:24px 24px 0 0;padding:26px 22px calc(84px + env(safe-area-inset-bottom));position:relative}'+
'@media(min-width:600px){.su-bg{align-items:center}.su{border-radius:24px}}'+
'.su h2{font-size:30px;margin:0 0 6px}.su .soft{margin:0 0 18px}.su label{display:block;font-size:14px;font-weight:600;margin:0 0 4px}'+
'.su input{width:100%;min-height:52px;border-radius:12px;border:1.5px solid var(--line,#e4e3dd);background:var(--grey,#fff);color:inherit;padding:0 14px;font:16px Inter,sans-serif;margin-bottom:12px}'+
'.su input:focus{outline:none;border-color:var(--or,#f26b1d)}.su .err{min-height:20px;font-size:14px;color:#c0392b;margin:-2px 0 8px}'+
'.su .x{position:absolute;top:14px;right:14px;width:40px;height:40px;border-radius:50%;border:0;background:transparent;font-size:24px;color:inherit;cursor:pointer}'+
'.su .fine{font-size:13px;margin-top:12px;text-align:center}.su .fine a{color:inherit}';
var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);
var w=document.createElement('div');w.className='su-bg';w.hidden=true;w.innerHTML=
'<div class="su" role="dialog" aria-modal="true" aria-labelledby="suH"><button class="x" type="button" aria-label="Close">×</button>'+
'<div class="kick">Free 7 Day Challenge</div><h2 id="suH">Start winning your mornings.</h2><p class="soft">Create your free account. You will land right inside the Morning Hero app.</p>'+
'<form novalidate><label for="suN">First name</label><input id="suN" autocomplete="given-name" placeholder="Your first name">'+
'<label for="suE">Email</label><input id="suE" type="email" inputmode="email" autocomplete="email" placeholder="you@email.com">'+
'<label for="suP">Create a password</label><input id="suP" type="password" autocomplete="new-password" placeholder="At least 6 characters">'+
'<p class="err" role="alert"></p><button class="btn or" type="submit">Start my free challenge</button></form>'+
'<p class="fine soft">Already a Morning Hero? <a href="'+CFG.app+'">Sign in</a></p></div>';
document.body.appendChild(w);
var f=w.querySelector('form'),er=w.querySelector('.err'),bt=f.querySelector('button'),src='website';
function close(){w.hidden=true;document.body.style.overflow=''}
w.querySelector('.x').onclick=close;w.addEventListener('click',function(e){if(e.target===w)close()});
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!w.hidden)close()});
window.mhSignup=function(source){src=source||'website';var l={};try{l=JSON.parse(localStorage.getItem('mh_lead')||'{}')}catch(e){}
 if(l.name&&!f.suN.value)f.suN.value=l.name;if(l.email&&!f.suE.value)f.suE.value=l.email;er.textContent='';w.hidden=false;document.body.style.overflow='hidden';
 setTimeout(function(){(f.suN.value?(f.suE.value?f.suP:f.suE):f.suN).focus()},60)};
document.addEventListener('click',function(e){var a=e.target.closest('[data-signup]');if(!a||!LIVE)return;e.preventDefault();window.mhSignup(a.getAttribute('data-signup')||'website')});
f.addEventListener('submit',function(e){e.preventDefault();var n=f.suN.value.trim(),em=f.suE.value.trim(),pw=f.suP.value;
 if(!n){er.textContent='Add your first name.';return}if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){er.textContent='Check that email address.';return}
 if(pw.length<6){er.textContent='Your password needs at least 6 characters.';return}
 var c=client();if(!c){location.href=CFG.app+'/?signup';return}
 bt.disabled=true;bt.textContent='Creating your account…';er.textContent='';
 c.auth.signUp({email:em,password:pw,options:{data:{name:n,source:src}}}).then(function(r){
  if(r.error&&/registered/i.test(r.error.message))return c.auth.signInWithPassword({email:em,password:pw}).then(function(r2){if(r2.error)throw new Error('You already have an account with that email. Tap Sign in below.');return r2});
  if(r.error)throw r.error;if(!r.data.session)return c.auth.signInWithPassword({email:em,password:pw}).then(function(r2){return r2.error?r:r2});return r}).then(function(r){var s=r.data.session;
  if(!s){er.textContent='Check your email to confirm your account, then sign in.';return}
  bt.textContent='Opening your app…';location.href=CFG.app+'/#access_token='+encodeURIComponent(s.access_token)+'&refresh_token='+encodeURIComponent(s.refresh_token)})
 .catch(function(x){er.textContent=String(x.message||x)}).then(function(){bt.disabled=false;if(bt.textContent!=='Opening your app…')bt.textContent='Start my free challenge'})});
})();

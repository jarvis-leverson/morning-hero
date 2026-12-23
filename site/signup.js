/* Morning Hero: website signup that hands people straight into the app */
/* Which channel sent this visitor (?from=youtube, or the site they came from). Kept 30 days, saved with the signup. */
(function(){try{var own=/themorninghero\.com$/,q=new URLSearchParams(location.search),c=function(v){return String(v||'').toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)},
 ch=c(q.get('from')||q.get('utm_source')),ep=c(q.get('ep')||q.get('utm_campaign'));if(!ch&&q.get('ref'))ch='friend';
 if(!ch&&document.referrer){var h=new URL(document.referrer).hostname;if(!own.test(h)){var m=[[/youtube|youtu\.be/,'youtube'],[/instagram/,'instagram'],[/tiktok/,'tiktok'],[/facebook|fb\.com/,'facebook'],[/linkedin|lnkd/,'linkedin'],[/spotify/,'podcast'],[/podcasts\.apple/,'podcast'],[/mail\./,'email'],[/google|bing|duckduckgo|yahoo/,'search']].filter(function(x){return x[0].test(h)})[0];if(m)ch=m[1]}}
 if(ch)document.cookie='mh_src='+ch+(ep?'~'+ep:'')+(own.test(location.hostname)?'; domain=.themorninghero.com; secure':'')+'; path=/; max-age=2592000; samesite=lax'}catch(e){}
 window.mhSrc=function(btn){var m=document.cookie.match(/(?:^|;\s*)mh_src=([a-z0-9~-]+)/);return m?m[1].replace('~',' / ')+' / '+btn:btn}})();
(function(){
var CFG={url:'https://avxwdbjzvwlzzswvihbx.supabase.co',key:'sb_publishable_wcb8BYzW4gzSJyazDWQ8ig_6FWz71Z9',app:'https://app.themorninghero.com'};
var LIVE=!/^__/.test(CFG.url);
var sb=null;function client(){if(!sb&&LIVE&&window.supabase)sb=window.supabase.createClient(CFG.url,CFG.key,{auth:{persistSession:false}});return sb}
window.mhLead=function(name,email,source){var c=client();if(!c)return Promise.resolve();return c.from('leads').insert({name:name,email:email,source:source||'website'}).then(function(){},function(){})};
var css='.su-bg{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center}.su-bg[hidden]{display:none}'+
'.su{width:100%;max-width:460px;background:var(--bg,#f6f4ef);color:var(--ink,#141414);border-radius:24px 24px 0 0;padding:26px 22px calc(24px + env(safe-area-inset-bottom));position:relative}'+
'@media(min-width:600px){.su-bg{align-items:center}.su{border-radius:24px}}'+
'.su h2{font-size:30px;margin:0 0 6px}.su .soft{margin:0 0 18px}.su label{display:block;font-size:14px;font-weight:600;margin:0 0 4px}'+
'.su input{width:100%;min-height:52px;border-radius:12px;border:1.5px solid var(--line,#e4e3dd);background:var(--grey,#fff);color:inherit;padding:0 14px;font:16px Inter,sans-serif;margin-bottom:12px}'+
'.su input:focus{outline:none;border-color:var(--or,#f26b1d)}.su .err{min-height:20px;font-size:14px;color:#c0392b;margin:-2px 0 8px}'+
'.su .x{position:absolute;top:14px;right:14px;width:40px;height:40px;border-radius:50%;border:0;background:transparent;font-size:24px;color:inherit;cursor:pointer}'+
'.su .fine{font-size:13px;margin-top:12px;text-align:center}.su .fine a{color:inherit}';
var st=document.createElement('style');st.textContent=css;document.head.appendChild(st);
var w=document.createElement('div');w.className='su-bg';w.hidden=true;w.innerHTML=
'<div class="su" role="dialog" aria-modal="true" aria-labelledby="suH"><button class="x" type="button" aria-label="Close">×</button>'+
'<div class="kick" id="suK">Free 7 Day Challenge</div><h2 id="suH">Start winning your mornings.</h2><p class="soft" id="suS">Create your free account. You will land right inside the Morning Hero app.</p>'+
'<form novalidate><div id="suNW"><label for="suN">First name</label><input id="suN" autocomplete="given-name" placeholder="Your first name"></div>'+
'<label for="suE">Email</label><input id="suE" type="email" inputmode="email" autocomplete="email" placeholder="you@email.com">'+
'<label for="suP" id="suPL">Create a password</label><input id="suP" type="password" autocomplete="new-password" placeholder="At least 6 characters">'+
'<p class="err" role="alert"></p><button class="btn or" type="submit">Start my free challenge</button></form>'+
'<p class="fine soft" id="suFg" hidden><a href="#" data-su="forgot">Forgot your password?</a></p><p class="fine soft" id="suSw"></p></div>';
document.body.appendChild(w);
var f=w.querySelector('form'),er=w.querySelector('.err'),bt=f.querySelector('button'),src='website',mode='up';
function $i(id){return w.querySelector('#'+id)}
function setMode(m){mode=m;var up=m==='up';$i('suK').textContent=up?'Free 7 Day Challenge':'Welcome back';$i('suH').textContent=up?'Start winning your mornings.':'Log in to Morning Hero.';
 $i('suS').textContent=up?'Create your free account. You will land right inside the Morning Hero app.':'Pick up right where you left off.';$i('suNW').hidden=!up;
 $i('suPL').textContent=up?'Create a password':'Password';f.suP.autocomplete=up?'new-password':'current-password';f.suP.placeholder=up?'At least 6 characters':'Your password';
 bt.textContent=up?'Start my free challenge':'Log in';$i('suFg').hidden=up;er.textContent='';er.style.color='';
 $i('suSw').innerHTML=up?'Already a Morning Hero? <a href="#" data-su="in">Log in</a>':'New here? <a href="#" data-su="up">Create your free account</a>'}
w.addEventListener('click',function(e){var a=e.target.closest('[data-su]');if(!a)return;e.preventDefault();var m=a.getAttribute('data-su');
 if(m==='forgot'){var em=f.suE.value.trim();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){er.textContent='Enter your email above, then tap Forgot your password.';f.suE.focus();return}
  var c=client();if(!c)return;c.auth.resetPasswordForEmail(em,{redirectTo:CFG.app}).then(function(){er.style.color='#2e8b3a';er.textContent='Check your email for a link to reset your password.'});return}
 setMode(m);setTimeout(function(){(m==='up'?f.suN:(f.suE.value?f.suP:f.suE)).focus()},30)});
function handoff(s){bt.textContent='Opening your app…';location.href=CFG.app+'/#access_token='+encodeURIComponent(s.access_token)+'&refresh_token='+encodeURIComponent(s.refresh_token)}
function close(){w.hidden=true;document.body.style.overflow=''}
w.querySelector('.x').onclick=close;w.addEventListener('click',function(e){if(e.target===w)close()});
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!w.hidden)close()});
window.mhSignup=function(source,m){setMode(m||'up');src=source||'website';var l={};try{l=JSON.parse(localStorage.getItem('mh_lead')||'{}')}catch(e){}
 if(l.name&&!f.suN.value)f.suN.value=l.name;if(l.email&&!f.suE.value)f.suE.value=l.email;er.textContent='';w.hidden=false;document.body.style.overflow='hidden';
 setTimeout(function(){(mode==='in'?(f.suE.value?f.suP:f.suE):(f.suN.value?(f.suE.value?f.suP:f.suE):f.suN)).focus()},60)};
window.mhLogin=function(){window.mhSignup('login','in')};
var IN=/(?:^|;\s*)mh_in=1/.test(document.cookie),INI=(document.cookie.match(/(?:^|;\s*)mh_ini=([^;]*)/)||[])[1];
document.addEventListener('click',function(e){var lg=e.target.closest('[data-login]');if(lg){if(!LIVE)return;e.preventDefault();if(IN){location.href=CFG.app;return}window.mhLogin();return}
 var a=e.target.closest('[data-signup]');if(!a||!LIVE)return;e.preventDefault();if(IN){location.href=CFG.app;return}window.mhSignup(a.getAttribute('data-signup')||'website')});
/* Header: Log in link, or Open my app for people already signed in */
(function(){var nav=document.querySelector('.nav');if(!nav)return;var last=nav.lastElementChild;if(!last||last.classList.contains('logo'))return;
 var css2='.nav .logo{white-space:nowrap}.nav-r .btn{white-space:nowrap}@media(max-width:430px){.nav-r{gap:10px!important}.nav-r .btn.sm{padding:0 13px;font-size:14px;min-height:40px}.nav .logo{font-size:16px}.nav-li{font-size:14px!important}}.nav-r{display:flex;align-items:center;gap:14px;flex:none}.nav-li{font:600 15px Inter,sans-serif;color:inherit;text-decoration:none;opacity:.85;white-space:nowrap}.nav-li:hover{opacity:1;text-decoration:underline;text-underline-offset:3px}'+
  '.nav-me{width:40px;height:40px;border-radius:50%;background:#f26b1d;color:#fff;display:flex;align-items:center;justify-content:center;font:700 16px Inter,sans-serif;text-decoration:none}';
 var s2=document.createElement('style');s2.textContent=css2;document.head.appendChild(s2);
 var r=document.createElement('div');r.className='nav-r';nav.insertBefore(r,last);
 if(IN){last.textContent='Open my app';last.setAttribute('href',CFG.app);last.removeAttribute('data-signup');
  var me=document.createElement('a');me.className='nav-me';me.href=CFG.app;me.setAttribute('aria-label','Open my Morning Hero app');me.textContent=decodeURIComponent(INI||'')||'Me';r.appendChild(last);r.appendChild(me);
  document.querySelectorAll('[data-signup]').forEach(function(b){if(/start|free|join|begin|challenge|win/i.test(b.textContent)&&b.children.length===0)b.textContent='Open my app'})}
 else{var li=document.createElement('a');li.className='nav-li';li.href=CFG.app;li.setAttribute('data-login','');li.textContent='Log in';r.appendChild(li);r.appendChild(last)}})();
f.addEventListener('submit',function(e){e.preventDefault();var n=f.suN.value.trim(),em=f.suE.value.trim(),pw=f.suP.value;er.style.color='';
 if(mode==='in'){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){er.textContent='Check that email address.';return}if(!pw){er.textContent='Enter your password.';return}
  var c0=client();if(!c0){location.href=CFG.app;return}bt.disabled=true;bt.textContent='Logging in…';er.textContent='';
  c0.auth.signInWithPassword({email:em,password:pw}).then(function(r){if(r.error)throw new Error(/invalid/i.test(r.error.message)?'That email and password don’t match. Try again or reset your password.':r.error.message);handoff(r.data.session)})
   .catch(function(x){er.textContent=String(x.message||x);bt.disabled=false;bt.textContent='Log in'});return}
 if(!n){er.textContent='Add your first name.';return}if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){er.textContent='Check that email address.';return}
 if(pw.length<6){er.textContent='Your password needs at least 6 characters.';return}
 var c=client();if(!c){location.href=CFG.app+'/?signup';return}
 bt.disabled=true;bt.textContent='Creating your account…';er.textContent='';
 c.auth.signUp({email:em,password:pw,options:{data:{name:n,source:window.mhSrc(src)}}}).then(function(r){
  if(r.error&&/registered/i.test(r.error.message))return c.auth.signInWithPassword({email:em,password:pw}).then(function(r2){if(r2.error)throw new Error('You already have an account with that email. Tap Sign in below.');return r2});
  if(r.error)throw r.error;if(!r.data.session)return c.auth.signInWithPassword({email:em,password:pw}).then(function(r2){return r2.error?r:r2});return r}).then(function(r){var s=r.data.session;
  if(!s){er.textContent='Check your email to confirm your account, then sign in.';return}
  handoff(s)})
 .catch(function(x){er.textContent=String(x.message||x)}).then(function(){bt.disabled=false;if(bt.textContent!=='Opening your app…')bt.textContent='Start my free challenge'})});
})();

/* Opt-in notifications, sent by the ʻOhana reminders service (Cloudflare Worker).
   PushOpt.render(el, {app, api, title, prefs:[{id,label,hint}], favs?:()=>[...]}) draws the controls into el. */
(function(){
  const ub64=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';return Uint8Array.from(atob(s),c=>c.charCodeAt(0))};
  const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const isIOS=()=>/iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  const post=(api,path,body)=>fetch(api+path,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify(body)}).then(r=>r.json());
  function state(app){try{return JSON.parse(localStorage.getItem('pushopt-'+app))||{}}catch(e){return {}}}
  function save(app,s){try{localStorage.setItem('pushopt-'+app,JSON.stringify(s))}catch(e){}}
  async function subscription(api,make){
    const reg=await navigator.serviceWorker.ready;let sub=await reg.pushManager.getSubscription();
    if(make){const {key}=await (await fetch(api+'/vapid')).json(),want=ub64(key);
      const have=sub&&sub.options&&sub.options.applicationServerKey?new Uint8Array(sub.options.applicationServerKey):null;
      if(sub&&!(have&&have.length===want.length&&have.every((b,i)=>b===want[i]))){await sub.unsubscribe();sub=null} // made for another service: start fresh
      if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:want})}
    return sub;
  }
  const PushOpt={
    render(el,cfg){
      const st=state(cfg.app),on=!!st.on&&st.api===cfg.api&&('Notification' in window)&&Notification.permission==='granted';
      const prefs=st.prefs||Object.fromEntries(cfg.prefs.map(p=>[p.id,true]));
      let h='<div class="pushopt">';
      if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){
        h+=`<p class="po-note">${isIOS()&&!standalone()?'On iPhone, notifications only work from the Home Screen app: open this page in Safari, tap Share, then Add to Home Screen, and open it from there.':'This browser can\u2019t show notifications. On Android use Chrome; on iPhone add the app to the Home Screen from Safari.'}</p></div>`;
        el.innerHTML=h;return;
      }
      if(Notification.permission==='denied'){el.innerHTML='<div class="pushopt"><p class="po-note">Notifications are blocked for this app. Turn them on in your phone\u2019s settings for it, then come back.</p></div>';return}
      h+=cfg.prefs.map(p=>`<label class="po-row"><input type="checkbox" data-po="${p.id}" ${prefs[p.id]?'checked':''}><span><b>${esc(p.label)}</b>${p.hint?`<small>${esc(p.hint)}</small>`:''}</span></label>`).join('');
      h+=`<div class="po-btns">${on?'<button type="button" class="po-main" data-act="save">Save</button><button type="button" data-act="test">Send a test</button><button type="button" data-act="off">Turn off</button>':'<button type="button" class="po-main" data-act="on">Turn on notifications</button>'}</div>`;
      h+=`<p class="po-msg" role="status">${on?'Notifications are on for this phone.':'Nothing is sent until you turn them on. You can change or stop them any time.'}</p></div>`;
      el.innerHTML=h;
      const msg=t=>{const m=el.querySelector('.po-msg');if(m)m.textContent=t};
      const chosen=()=>Object.fromEntries(cfg.prefs.map(p=>[p.id,!!el.querySelector(`[data-po="${p.id}"]`).checked]));
      el.querySelector('.po-btns').onclick=async e=>{
        const act=e.target.dataset&&e.target.dataset.act;if(!act)return;
        try{
          if(act==='on'||act==='save'){
            msg('Turning on\u2026');
            if((await Notification.requestPermission())!=='granted'){msg('Notifications weren\u2019t allowed.');return}
            const sub=await subscription(cfg.api,true),p=chosen();
            const r=await post(cfg.api,`/${cfg.app}/subscribe`,{sub:sub.toJSON(),prefs:p,favs:cfg.favs?cfg.favs():[]});
            if(r.error)throw new Error(r.error);
            save(cfg.app,{on:true,prefs:p,api:cfg.api});PushOpt.render(el,cfg);
            if(act==='on')post(cfg.api,`/${cfg.app}/test`,{endpoint:sub.endpoint}).catch(()=>{});else el.querySelector('.po-msg').textContent='Saved.';
          }
          if(act==='test'){const sub=await subscription(cfg.api,false);if(sub){const r=await post(cfg.api,`/${cfg.app}/test`,{endpoint:sub.endpoint});msg(r.sent?'Test sent.':'The test didn\u2019t reach this phone. Try turning notifications off and on again.')}}
          if(act==='off'){const sub=await subscription(cfg.api,false);if(sub){post(cfg.api,`/${cfg.app}/unsubscribe`,{endpoint:sub.endpoint}).catch(()=>{});await sub.unsubscribe()}save(cfg.app,{on:false,prefs:chosen()});PushOpt.render(el,cfg)}
        }catch(err){msg('Couldn\u2019t reach the notification service. Check your connection and try again.')}
      };
    },
    // keep the service's copy of favorites in step (Aloha ʻĪlio)
    async syncFavs(cfg){try{const st=state(cfg.app);if(!st.on||st.api!==cfg.api)return;const sub=await subscription(cfg.api,false);if(sub)await post(cfg.api,`/${cfg.app}/favs`,{endpoint:sub.endpoint,favs:cfg.favs()})}catch(e){}}
  };
  window.PushOpt=PushOpt;
})();

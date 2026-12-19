{
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pad=n=>String(n).padStart(2,'0');
const rid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const UA=navigator.userAgent;
const DEVICE=/iPhone|iPod|Android.+Mobile/.test(UA)?'phone':(/iPad/.test(UA)||(/Macintosh/.test(UA)&&navigator.maxTouchPoints>1))?'tablet':'laptop';
const MIN=60000, HOUR=3600000, DAY=86400000;
const ls={get(k){try{return JSON.parse(localStorage.getItem(k))}catch{return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}},del(k){try{localStorage.removeItem(k)}catch{}}};
/* one daily goal for the whole app: ag.goal, also set from the account page */
if(ls.get('ag.goal')==null){const d=(ls.get('lockin.settings')||{}).dailyGoal;if(d!=null)ls.set('ag.goal',d)}
const DEVICE_ID=ls.get('lockin.dev')||(()=>{const d=rid();ls.set('lockin.dev',d);return d})();

const fmtClock=ms=>{ms=Math.max(0,ms);const t=Math.floor(ms/1000),h=Math.floor(t/3600),m=Math.floor(t%3600/60),s=t%60;return h?`${h}:${pad(m)}:${pad(s)}`:`${pad(m)}:${pad(s)}`};
const fmtDur=ms=>{if(ms<MIN)return Math.round(ms/1000)+'s';const m=Math.round(ms/MIN),h=Math.floor(m/60);return h?(m%60?`${h}h ${m%60}m`:`${h}h`):`${m}m`};
const fmtHrs=ms=>{const h=ms/HOUR;return h>=10?Math.round(h)+'h':h>=1?h.toFixed(1).replace(/\.0$/,'')+'h':Math.round(ms/MIN)+'m'};
const dayKey=ts=>{const d=new Date(ts);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`};
const dayStart=ts=>{const d=new Date(ts);d.setHours(0,0,0,0);return d.getTime()};
const addDays=(ts,n)=>{const d=new Date(ts);d.setDate(d.getDate()+n);return d.getTime()};
const fmtTime=ts=>new Date(ts).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
const fmtDay=ts=>{const t=dayStart(Date.now()),d=dayStart(ts);if(d===t)return 'Today';if(d===addDays(t,-1))return 'Yesterday';return new Date(ts).toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'})};
const MODES={stopwatch:'Stopwatch',goal:'Goal',pomo:'Pomodoro'};
const ICON_CAMOFF='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>';
const ICON_CAM='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.5" r="3.5"/></svg>';

/* ---------- small UI helpers ---------- */
let toastT;
const toast=msg=>{const t=$('#toast');t.textContent=msg;t.hidden=false;
  clearTimeout(toastT);toastT=setTimeout(()=>t.hidden=true,3200)};
const ask=(msg,yes='OK',no='Cancel')=>new Promise(res=>{const d=$('#dlg');$('#dlgTxt').textContent=msg;$('#dlgYes').textContent=yes;$('#dlgNo').textContent=no;d.hidden=false;const done=v=>{d.hidden=true;$('#dlgYes').onclick=$('#dlgNo').onclick=null;res(v)};$('#dlgYes').onclick=()=>done(true);$('#dlgNo').onclick=()=>done(false);$('#dlgYes').focus()});

/* ---------- IndexedDB (this device) ---------- */
const IDB={p:null,
  open(){return this.p||=new Promise((res,rej)=>{let r;try{r=indexedDB.open('lockin',1)}catch(e){return rej(e)}r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('sessions',{keyPath:'id'});d.createObjectStore('clips')};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})},
  async run(st,mode,fn){const d=await this.open();return new Promise((res,rej)=>{const t=d.transaction(st,mode);const q=fn(t.objectStore(st));t.oncomplete=()=>res(q&&q.result);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)})},
  get(st,k){return this.run(st,'readonly',s=>s.get(k))},
  all(st){return this.run(st,'readonly',s=>s.getAll())},
  put(st,v,k){return this.run(st,'readwrite',s=>k===undefined?s.put(v):s.put(v,k))},
  del(st,k){return this.run(st,'readwrite',s=>s.delete(k))}
};

/* ---------- Store: Claude sync when available, this device otherwise ---------- */
const DEF={subjects:['Math','Science','Writing'],subject:'',pomoFocus:25,pomoBreak:5,pomoRounds:4,goalMin:60,camera:true,sound:true,dailyGoal:60,mode:'stopwatch',lapseSec:10,mirror:true,darkAuto:true,actCheck:true,
  checklist:true,checkItems:['Water bottle','Phone on silent, out of reach','Washroom','Snack if you need one','Books and notes open'],shortBreak:true,shortEvery:45,shortLen:5,sched:[]};
function cleanSubjects(v){
  if(!Array.isArray(v))return null;const out=[];
  for(const x of v.slice(0,60)){if(typeof x!=='string')continue;const t=x.trim().replace(/\s+/g,' ').slice(0,40);if(t&&!out.some(y=>y.toLowerCase()===t.toLowerCase()))out.push(t);if(out.length>=40)break}
  return out;
}
const Store={
  mode:'connecting',sessions:new Map(),settings:{...DEF,...(ls.get('lockin.settings')||{})},
  col:null,assets:null,downloads:null,subs:[],q:{},
  fixSettings(){const a=cleanSubjects(this.settings.subjects);this.settings.subjects=a||DEF.subjects.slice();if(typeof this.settings.subject!=='string')this.settings.subject=''},
  on(f){this.subs.push(f)},emit(){for(const f of this.subs)try{f()}catch(e){console.error(e)}},
  inClaude(){return !!(window.claude&&typeof window.claude.use==='function')},
  async init(){
    this.fixSettings();
    try{for(const s of await IDB.all('sessions'))this.sessions.set(s.id,s)}catch(e){}
    if(!this.inClaude()){this.mode='local';this.emit();GH.boot();return}
    this.emit();
    window.claude.use('downloads').then(d=>{this.downloads=d}).catch(()=>{});
    const ok=await Promise.race([this.connect(),sleep(15000).then(()=>false)]);
    if(!ok){this.mode='local';this.emit();this.connect().then(()=>this.emit())}
  },
  connect(){return this._c||=(async()=>{try{
    const [db,user]=await Promise.all([window.claude.use('db'),window.claude.use('user')]);
    if(!db||!user)return false;
    const uid=await user.id();if(!uid)return false;
    this.col=db.collection('data/users/'+uid);
    window.claude.use('assets').then(a=>{this.assets=a;this.emit()}).catch(()=>{});
    return await new Promise(res=>{let done=false;
      this.col.onSnapshot(snap=>{
        const m=new Map();let st=null;
        for(const d of snap.docs){const v=d.data();if(!v)continue;if(d.id==='settings')st=v;else if(d.id.startsWith('s_')&&v.id)m.set(v.id,v)}
        for(const [id,s] of this.sessions)if(s._local&&!m.has(id))m.set(id,s);
        this.sessions=m;
        if(st&&!this.dirtySettings){this.settings={...DEF,...st};this.fixSettings()}
        if(!snap.metadata.fromCache&&!done){done=true;this.mode='cloud';res(true);this.flushLocal()}
        this.emit();
      },err=>{console.warn('db',err);if(!done){done=true;res(false)}this.mode='local';this.emit()});
    })}catch(e){console.warn(e);return false}})()},
  write(id,fn){return this.q[id]=(this.q[id]||Promise.resolve()).then(fn).catch(e=>{console.warn(e);throw e})},
  async save(s){
    s.updated=Date.now();if(GH.on())s._dirty=1;this.sessions.set(s.id,s);this.emit();
    if(this.mode==='cloud'){
      try{const c={...s};delete c._local;await this.write(s.id,()=>this.col.doc('s_'+s.id).set(c));if(s._local){delete s._local;IDB.del('sessions',s.id).catch(()=>{})}return}
      catch(e){if(e&&e.code==='quota_exceeded')toast('Your sync storage is full.')}
    }
    if(this.inClaude())s._local=true;
    try{await IDB.put('sessions',s)}catch(e){toast("Couldn't save on this device.")}
    if(s._dirty&&GH.on())GH.push(s.id);
  },
  async remove(s){
    this.sessions.delete(s.id);this.emit();
    if(GH.on())GH.del(s);
    else if(s.clip)this.dropClip(s.clip);
    try{await IDB.del('sessions',s.id)}catch(e){}
    if(this.col&&!s._local){try{await this.write(s.id,()=>this.col.doc('s_'+s.id).delete())}catch(e){toast("Couldn't delete that everywhere yet.")}}
  },
  async dropClip(c){
    if(c.kind==='gh'){if(c.local)IDB.del('clips',c.local).catch(()=>{});IDB.del('clips',GH.key(c)).catch(()=>{});return}
    if(c.kind==='asset'&&this.assets){try{await this.assets.delete(c.id)}catch(e){}}
    if(c.kind==='local'){try{await IDB.del('clips',c.id)}catch(e){}}
  },
  async putClip(blob){
    const type=(blob.type||'video/mp4').split(';')[0];
    if(this.mode==='cloud'&&this.assets){
      for(let i=0;i<2;i++){try{const r=await this.assets.upload(blob,{type});return {kind:'asset',id:r.id,type}}catch(e){console.warn('upload',e);if(!e||e.code!=='store_unavailable')break;await sleep(1500)}}
    }
    const id='c'+rid();
    await IDB.put('clips',blob,id);
    return {kind:'local',id,type,dev:DEVICE_ID};
  },
  async clipURL(c){
    if(!c)return null;
    if(c.kind==='asset')return '/_blob/'+c.id;
    if(c.kind==='gh'){const b=await GH.clipBlob(c);return b?URL.createObjectURL(b):null}
    try{const b=await IDB.get('clips',c.id);return b?URL.createObjectURL(b):null}catch(e){return null}
  },
  async clipBlob(c){
    if(!c)return null;
    if(c.kind==='asset'){try{const r=await fetch('/_blob/'+c.id);return r.ok?await r.blob():null}catch(e){return null}}
    if(c.kind==='gh')return GH.clipBlob(c);
    try{return await IDB.get('clips',c.id)||null}catch(e){return null}
  },
  async flushLocal(){
    for(const s of [...this.sessions.values()].filter(s=>s._local)){
      try{
        if(s.clip&&s.clip.kind==='local'&&this.assets){const b=await IDB.get('clips',s.clip.id);if(b){const c=await this.putClip(b);if(c.kind==='asset'){IDB.del('clips',s.clip.id).catch(()=>{});s.clip=c}}}
        await this.save(s);
      }catch(e){console.warn(e)}
    }
  },
  setSettings(p){
    Object.assign(this.settings,p);ls.set('lockin.settings',this.settings);if('dailyGoal' in p)ls.set('ag.goal',p.dailyGoal);this.emit();
    if(GH.on()&&Object.keys(p).some(k=>GH.SET.includes(k)))GH.saveSettings();
    if(this.col){this.dirtySettings=true;clearTimeout(this._st);this._st=setTimeout(()=>{this.write('settings',()=>this.col.doc('settings').set({...this.settings})).finally(()=>{this.dirtySettings=false})},700)}
  },
  list(){return [...this.sessions.values()].sort((a,b)=>b.start-a.start)}
};

/* ---------- GitHub sync (camera copy only): sessions and videos in your own private repo ---------- */
const useGoal=()=>{const g=ls.get('ag.goal');if(g!=null)Store.settings.dailyGoal=g};
useGoal();
addEventListener('storage',e=>{if(e.key==='ag.goal'){useGoal();Store.emit()}});
const GH={cfg:ls.get('lockin.gh')||null,state:'off',msg:'',q:Promise.resolve(),n:0,err:null,shas:new Map(),last:0,setT:0,pulling:false,
  SET:['pomoFocus','pomoBreak','pomoRounds','goalMin','dailyGoal','mode','lapseSec','sound','actCheck','subjects','checklist','checkItems','shortBreak','shortEvery','shortLen','sched'],
  on(){return !Store.inClaude()&&!!(this.cfg&&this.cfg.token&&this.cfg.repo&&this.cfg.branch)},
  set(st,msg){this.state=st;this.msg=msg||'';Store.emit()},
  key(c){return 'gh_'+String(c.path||'').replace(/^clips\//,'').replace(/\.\w+$/,'')},
  async api(path,o={}){
    const h={Accept:o.raw?'application/vnd.github.raw':'application/vnd.github+json',Authorization:'Bearer '+this.cfg.token};
    if(o.body)h['Content-Type']='application/json';
    const r=await fetch('https://api.github.com/repos/'+this.cfg.repo+path,{method:o.method||'GET',headers:h,body:o.body?JSON.stringify(o.body):undefined,cache:'no-store'});
    if(r.status===401)throw {gh:401};
    return r;
  },
  ref(){return 'ref='+encodeURIComponent(this.cfg.branch)},
  b64(blob){return blobToDataURL(blob).then(u=>u.slice(u.indexOf(',')+1))},
  b64t(str){const b=new TextEncoder().encode(str);let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));return btoa(s)},
  run(fn){
    this.n++;if(this.state!=='error')this.set('syncing');
    const p=this.q.then(fn);
    this.q=p.then(()=>{},e=>{console.warn('gh',e);this.err=e&&e.gh===401?'key':e&&e.gh===403?'write':'net'}).then(()=>{
      if(--this.n===0){if(this.err){const m=this.err;this.err=null;this.set('error',m)}else{this.last=Date.now();this.set('ok')}}});
    return this.q;
  },
  async connect(repo,token){
    repo=String(repo||'').trim().replace(/^https?:\/\/(www\.)?github\.com\//i,'').replace(/\.git$/i,'').replace(/\/+$/,'');token=String(token||'').trim();
    if(!/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repo)||/\.\./.test(repo))return 'Type the repo as owner/name, like yourname/lockin-data.';
    if(!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,255}$/.test(token))return "That doesn't look like a GitHub key. It should start with github_pat_.";
    let r;
    try{r=await fetch('https://api.github.com/repos/'+repo,{headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token},cache:'no-store'})}
    catch(e){return "Couldn't reach GitHub. Check your internet and try again."}
    if(r.status===401)return "GitHub didn't accept that key. Make a new one and paste it again.";
    if(r.status===404||r.status===403)return "That key can't open "+repo+". Check the repo name, and that the key was made for this repo.";
    if(!r.ok)return 'GitHub said no ('+r.status+'). Try again in a minute.';
    let j;try{j=await r.json()}catch(e){return 'GitHub sent back something odd. Try again.'}
    if(!j||j.private!==true)return repo+' is public. Afterglow only syncs to a private repo, since it holds videos of you.';
    this.cfg={repo:j.full_name&&j.full_name.toLowerCase()===repo.toLowerCase()?j.full_name:repo,token,branch:typeof j.default_branch==='string'&&/^[\w.\/-]{1,100}$/.test(j.default_branch)?j.default_branch:'main'};
    ls.set('lockin.gh',this.cfg);this.shas.clear();this.err=null;this.state='ok';
    this.sync();return '';
  },
  disconnect(){this.cfg=null;ls.del('lockin.gh');this.shas.clear();this.set('off')},
  boot(){
    if(this.on())this.sync();
    setInterval(()=>{if(this.on()&&document.visibilityState==='visible'&&Date.now()-this.last>110000)this.sync()},30000);
    document.addEventListener('visibilitychange',()=>{if(this.on()&&document.visibilityState==='visible'&&Date.now()-this.last>15000)this.sync()});
    window.addEventListener('online',()=>{if(this.on())this.sync()});
  },
  sync(){
    if(!this.on()||this.pulling)return this.q;
    this.pulling=true;
    return this.run(async()=>{try{await this.pull()}finally{this.pulling=false}});
  },
  clean(x,id){
    const s=cleanSession(x);if(!s||s.id!==id)return null;delete s.imported;
    const c=x.clip;
    if(c&&typeof c==='object'&&c.kind==='gh'&&typeof c.path==='string'&&new RegExp('^clips/'+id+'\\.(mp4|webm)$').test(c.path)&&/^video\/(mp4|webm)$/.test(c.type))s.clip={kind:'gh',path:c.path,type:c.type};
    return s;
  },
  async pull(){
    if(!this.on())return;
    const repo=this.cfg.repo;
    const r=await this.api('/git/trees/'+encodeURIComponent(this.cfg.branch)+'?recursive=1');
    let tree=[];
    if(r.ok){const j=await r.json();tree=Array.isArray(j.tree)?j.tree:[]}
    else if(r.status===409||r.status===404)tree=[];
    else throw {gh:r.status};
    this.shas.clear();const remote=new Map();let setSha=null;
    for(const e of tree){
      if(!e||e.type!=='blob'||typeof e.path!=='string'||typeof e.sha!=='string')continue;
      this.shas.set(e.path,e.sha);
      const m=/^sessions\/([a-z0-9]{6,40})\.json$/i.exec(e.path);if(m)remote.set(m[1],e.sha);
      if(e.path==='settings.json')setSha=e.sha;
    }
    let changed=false;
    for(const [id,sha] of remote){
      const loc=Store.sessions.get(id);
      if(loc&&((loc._gh===sha&&loc._ghr===repo)||loc._dirty))continue;
      const rr=await this.api('/contents/sessions/'+id+'.json?'+this.ref(),{raw:true});if(!rr.ok)continue;
      let x;try{x=await rr.json()}catch(e){continue}
      const s=this.clean(x,id);if(!s)continue;
      if(loc){for(const k of ['sheet','sheetN','sent'])if(loc[k]!==undefined)s[k]=loc[k];if(s.clip&&loc.clip&&loc.clip.local)s.clip.local=loc.clip.local}
      s._gh=sha;s._ghr=repo;Store.sessions.set(id,s);IDB.put('sessions',s).catch(()=>{});changed=true;
    }
    for(const s of [...Store.sessions.values()])
      if(s._ghr===repo&&s._gh&&!s._dirty&&!remote.has(s.id)){Store.sessions.delete(s.id);IDB.del('sessions',s.id).catch(()=>{});if(s.clip)Store.dropClip(s.clip);changed=true}
    if(setSha&&setSha!==this.cfg.setSha&&!this.setT){
      try{const g=await this.api('/contents/settings.json?'+this.ref(),{raw:true});
        if(g.ok){const v=await g.json();const p={};
          for(const k of this.SET)if(k==='subjects'){const a=cleanSubjects(v&&v[k]);if(a)p[k]=a}else if(v&&typeof v[k]===typeof DEF[k]&&(typeof DEF[k]!=='number'||(isFinite(v[k])&&v[k]>=0&&v[k]<=1440))&&(k!=='mode'||MODES[v[k]]))p[k]=v[k];
          Object.assign(Store.settings,p);ls.set('lockin.settings',Store.settings);this.cfg.setSha=setSha;ls.set('lockin.gh',this.cfg);changed=true}}catch(e){if(e&&e.gh)throw e}
    }
    if(changed)Store.emit();
    for(const s of [...Store.sessions.values()])if(s._dirty||s._ghr!==repo)this.push(s.id);
  },
  async shaOf(path){
    const dir=path.slice(0,path.lastIndexOf('/')),name=path.slice(path.lastIndexOf('/')+1);
    const r=await this.api('/contents/'+(dir||'')+'?'+this.ref());if(!r.ok)return null;
    const j=await r.json();const f=Array.isArray(j)?j.find(x=>x&&x.name===name):null;
    if(f)this.shas.set(path,f.sha);return f?f.sha:null;
  },
  async put(path,content,message){
    for(let i=0;i<4;i++){
      const sha=this.shas.get(path);
      const r=await this.api('/contents/'+path,{method:'PUT',body:{message,content,branch:this.cfg.branch,...(sha?{sha}:{})}});
      if(r.ok){const j=await r.json();this.shas.set(path,j.content.sha);return j}
      if(r.status===409||r.status===422){this.shas.delete(path);await this.shaOf(path);await sleep(500*(i+1));continue}
      if(r.status===403){let m='';try{m=(await r.json()).message||''}catch(e){}throw {gh:/rate limit/i.test(m)?'rate':403}}
      throw {gh:r.status};
    }
    throw {gh:'conflict'};
  },
  push(id){
    return this.run(async()=>{
      if(!this.on())return;
      const s=Store.sessions.get(id);if(!s)return;
      const repo=this.cfg.repo;
      if(s.clip&&s.clip.kind==='local'){
        const b=await IDB.get('clips',s.clip.id).catch(()=>null);
        if(b&&b.size<=40*1048576){
          const type=/webm/.test(b.type||s.clip.type||'')?'video/webm':'video/mp4',path='clips/'+s.id+'.'+(type==='video/webm'?'webm':'mp4');
          await this.put(path,await this.b64(b),'Lockin video '+s.id);
          s.clip={kind:'gh',path,type,local:s.clip.id};
        }
      }
      const out={};for(const k of ['id','topic','start','end','focusMs','mode','label','subject','segs','device','camera','goalMin','pomo','completed','thumb'])if(s[k]!==undefined)out[k]=s[k];
      out.clip=s.clip&&s.clip.kind==='gh'?{kind:'gh',path:s.clip.path,type:s.clip.type}:null;
      const j=await this.put('sessions/'+s.id+'.json',this.b64t(JSON.stringify(out)),'Lockin session '+s.id);
      s._gh=j.content.sha;s._ghr=repo;delete s._dirty;
      if(Store.sessions.get(id)===s){IDB.put('sessions',s).catch(()=>{});Store.emit()}
    });
  },
  del(s){
    return this.run(async()=>{
      if(!this.on()){if(s.clip)Store.dropClip(s.clip);return}
      const paths=['sessions/'+s.id+'.json'];if(s.clip&&s.clip.kind==='gh')paths.push(s.clip.path);
      for(const p of paths){
        for(let i=0;i<3;i++){
          const sha=this.shas.get(p)||await this.shaOf(p);if(!sha)break;
          const r=await this.api('/contents/'+p,{method:'DELETE',body:{message:'Delete '+s.id,sha,branch:this.cfg.branch}});
          if(r.ok||r.status===404){this.shas.delete(p);break}
          if(r.status===409||r.status===422){this.shas.delete(p);await sleep(500*(i+1));continue}
          if(r.status===403)throw {gh:403};
          throw {gh:r.status};
        }
      }
      if(s.clip)Store.dropClip(s.clip);
    });
  },
  saveSettings(){
    clearTimeout(this.setT);
    this.setT=setTimeout(()=>{this.run(async()=>{
      if(!this.on())return;const v={};for(const k of this.SET)v[k]=Store.settings[k];
      const j=await this.put('settings.json',this.b64t(JSON.stringify(v)),'Lockin settings');
      this.cfg.setSha=j.content.sha;ls.set('lockin.gh',this.cfg);
    }).finally(()=>{this.setT=0})},1500);
  },
  async clipBlob(c){
    if(c.local){const b=await IDB.get('clips',c.local).catch(()=>null);if(b)return b}
    const key=this.key(c);
    const b=await IDB.get('clips',key).catch(()=>null);if(b)return b;
    if(!this.on()||!/^clips\/[a-z0-9]{6,40}\.(mp4|webm)$/i.test(c.path))return null;
    try{
      const r=await this.api('/contents/'+c.path+'?'+this.ref(),{raw:true});if(!r.ok)return null;
      const blob=new Blob([await r.arrayBuffer()],{type:c.type||'video/mp4'});
      IDB.put('clips',blob,key).catch(()=>{});return blob;
    }catch(e){return null}
  }
};

/* ---------- saving files ---------- */
async function saveFile(blob,name){
  if(Store.inClaude()){
    const d=Store.downloads||await window.claude.use('downloads');
    if(!d){toast('Saving files is not available here.');return}
    try{await d.save({filename:name,data:blob})}catch(e){if(e&&e.code!=='declined')toast(e.code==='host_unavailable'?'Open this in a browser to save files.':"Couldn't save that file.")}
    return;
  }
  const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000);
}

/* ---------- timing (worker ticks keep running in background tabs) ---------- */
let tick=()=>{};
try{const w=new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),250)'],{type:'text/javascript'})));w.onmessage=()=>tick()}catch(e){setInterval(()=>tick(),250)}

let actx=null;
function chime(n=2){
  if(!Store.settings.sound||!actx)return;
  try{const t0=actx.currentTime;for(let i=0;i<n;i++){const o=actx.createOscillator(),g=actx.createGain();o.type='sine';o.frequency.value=i%2?1046.5:784;g.gain.setValueAtTime(0,t0+i*.22);g.gain.linearRampToValueAtTime(.25,t0+i*.22+.02);g.gain.exponentialRampToValueAtTime(.001,t0+i*.22+.6);o.connect(g).connect(actx.destination);o.start(t0+i*.22);o.stop(t0+i*.22+.65)}}catch(e){}
}

/* ---------- camera ---------- */
const Cam={stream:null,state:'idle',why:'',slow:false,_p:null,_gen:0,
  get ok(){return this.state==='live'},
  changed(){if(S&&S.camera&&!S.live&&this.live()){S.live=true;persist()}try{cancelAnimationFrame(rq);rq=requestAnimationFrame(()=>{render();if(S)previewCam()})}catch(e){}},
  set(st,why){this.state=st;this.why=why||'';if(st!=='starting')this.slow=false;
    this.changed()},
  start(){
    if(this._p)return this._p;
    if(this.live()){if(this.state!=='live')this.set('live');return Promise.resolve(true)}
    this._p=this._start().finally(()=>{this._p=null});
    return this._p;
  },
  async _start(){
    const gen=++this._gen,v=$('#cam');
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){this.set('error','nocam');return false}
    this.set('starting');
    const slowT=setTimeout(()=>{if(gen===this._gen&&this.state==='starting'){this.slow=true;this.changed()}},4000);
    try{
      let t=this.stream&&this.stream.getVideoTracks()[0];
      if(!t||t.readyState!=='live'){
        this.stop(true);
        let st;
        try{st=await withTimeout(navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:720}},audio:false}),20000,'timeout')}
        catch(e){if(e&&e.name==='OverconstrainedError')st=await withTimeout(navigator.mediaDevices.getUserMedia({video:true,audio:false}),20000,'timeout');else throw e}
        if(gen!==this._gen){st.getTracks().forEach(x=>x.stop());return false}
        this.stream=st;t=st.getVideoTracks()[0];
        if(!t)throw Object.assign(new Error('no track'),{name:'NotFoundError'});
        t.addEventListener('ended',()=>{if(this.stream===st){this.stream=null;v.srcObject=null;this.set('error','ended')}});
        t.addEventListener('mute',()=>this.changed());
        t.addEventListener('unmute',()=>this.changed());
      }
      if(v.srcObject!==this.stream)v.srcObject=this.stream;
      v.muted=true;
      const pl=v.play();if(pl&&pl.catch)pl.catch(()=>{});
      await waitVideo(v,t,10000);
      if(gen!==this._gen)return false;
      this.set('live');return true;
    }catch(e){
      if(gen!==this._gen)return false;
      const why=(e&&(e.name||e.message))||'err';
      if(why==='timeout')this.stop(true);
      this.set('error',why);return false;
    }finally{clearTimeout(slowT)}
  },
  retry(){this._gen++;this._p=null;this.stop(true);return this.start()},
  stop(quiet){if(this.stream){for(const t of this.stream.getTracks())t.stop();this.stream=null}const v=$('#cam');v.srcObject=null;
    if(!quiet){this._gen++;this._p=null;this.state='idle';this.why='';this.slow=false}},
  live(){const t=this.stream&&this.stream.getVideoTracks()[0];const v=$('#cam');return !!(t&&t.readyState==='live'&&!t.muted&&v.readyState>=2&&v.videoWidth)}
};
function withTimeout(p,ms,why){return new Promise((res,rej)=>{const id=setTimeout(()=>{rej(Object.assign(new Error(why),{name:why}));p.then(st=>{if(st&&st.getTracks)st.getTracks().forEach(x=>x.stop())},()=>{})},ms);p.then(x=>{clearTimeout(id);res(x)},e=>{clearTimeout(id);rej(e)})})}
function waitVideo(v,t,ms){
  return new Promise((res,rej)=>{
    const ok=()=>v.readyState>=2&&v.videoWidth>0&&t.readyState==='live'&&!t.muted;
    if(ok())return res();
    const evs=['loadedmetadata','loadeddata','canplay','playing','resize'];
    const done=(f)=>{clearInterval(iv);clearTimeout(to);evs.forEach(e=>v.removeEventListener(e,chk));t.removeEventListener('unmute',chk);t.removeEventListener('ended',end);f()};
    const chk=()=>{if(v.paused){const pl=v.play();if(pl&&pl.catch)pl.catch(()=>{})}if(ok())done(res)};
    const end=()=>done(()=>rej(Object.assign(new Error('ended'),{name:'ended'})));
    evs.forEach(e=>v.addEventListener(e,chk));t.addEventListener('unmute',chk);t.addEventListener('ended',end);
    const iv=setInterval(chk,250);
    const to=setTimeout(()=>done(()=>rej(Object.assign(new Error('timeout'),{name:'timeout'}))),ms);
  });
}

/* ---------- session engine ---------- */
let S=null; // active session
let agTopic=null; // the Afterglow topic this time counts toward
let frames=[],capEvery=1000,lastCap=-1e9,capBusy=false,wake=null;
const capCanvas=document.createElement('canvas');
const focusMs=()=>S?S.segs.reduce((a,[s,e])=>a+(e-s),0)+(S.cur?Date.now()-S.cur:0):0;
function persist(){if(S)ls.set('lockin.active',{...S,frames:frames.length})}

async function startSession(){
  if(!actx){try{actx=new (window.AudioContext||window.webkitAudioContext)()}catch(e){}}
  else if(actx.state==='suspended')actx.resume().catch(()=>{});
  const st=Store.settings;
  S={id:rid(),start:Date.now(),mode:st.mode,label:$('#label').value.trim(),subject:st.subject||'',camera:!!st.camera,segs:[],cur:Date.now(),paused:false,phase:'focus',round:1,roundBase:0,breakLeft:0,breakEnd:0,breakKind:'',breakName:'',breakMark:0,fired:[],
     goalMs:st.goalMin*MIN,pomo:{focus:st.pomoFocus,brk:st.pomoBreak,rounds:st.pomoRounds},device:DEVICE,topic:agTopic?agTopic.key:''};
  if(agTopic&&!S.label)S.label=agTopic.name;
  frames=[];capEvery=1000;lastCap=-1e9;
  if(S.camera&&!Cam.live()){const p=Cam.start();await Promise.race([p,new Promise(r=>setTimeout(r,3000))])}
  S.live=S.camera&&Cam.live();
  try{wake=await navigator.wakeLock?.request('screen')}catch(e){wake=null}
  Dark.last=Date.now();
  $('#note').textContent=!wake&&DEVICE==='phone'?'If your phone locks itself mid-session, set a longer Screen timeout in your phone\'s Display settings.':'';
  persist();renderFocus();
}
function pauseResume(){
  if(!S)return;
  if(S.phase==='break'){ // pause the break countdown
    if(S.paused){S.breakEnd=Date.now()+S.breakLeft;S.paused=false}else{S.breakLeft=S.breakEnd-Date.now();S.paused=true}
  }else if(S.paused){S.cur=Date.now();S.paused=false}
  else{S.segs.push([S.cur,Date.now()]);S.cur=null;S.paused=true}
  persist();renderFocus();
}
function closeSeg(){if(S&&S.cur){S.segs.push([S.cur,Date.now()]);S.cur=null}}

function startBreak(kind,name,end){
  closeSeg();chime(2);Dark.hide();
  if(S.phase==='break'&&S.breakKind==='pomo'){S.round++;S.roundBase=focusMs()} // a set time arrived during a Pomodoro break
  S.phase='break';S.breakKind=kind;S.breakName=name;S.breakEnd=end;S.paused=false;persist();renderFocus();
}
// short breaks and Pomodoro breaks carry straight on; after a set time it waits until you say you're back
function endBreak(skipped){
  const kind=S.breakKind;
  if(kind==='pomo'||(!kind&&S.mode==='pomo')){S.round++;S.roundBase=focusMs()}
  S.phase='focus';S.breakKind='';S.breakName='';S.breakMark=focusMs();
  if(kind==='sched'&&!skipped){S.paused=true;S.cur=null}else{S.paused=false;S.cur=Date.now()}
  persist();renderFocus();
}
function setTimeBreak(now){
  for(const b of Store.settings.sched||[]){
    const [h,m]=String(b.at).split(':').map(Number),t=new Date(now);t.setHours(h,m,0,0);
    const at=+t,end=at+Math.min(30,+b.min||0)*MIN,key=b.id+dayKey(now);
    if(at>=S.start&&at<=now&&now<end&&!(S.fired||[]).includes(key)){(S.fired||=[]).push(key);startBreak('sched',b.name,end);return true}
  }
  return false;
}
tick=()=>{
  if(!S){return}
  const f=focusMs(),now=Date.now();
  if(S.mode==='goal'&&f>=S.goalMs&&!S.paused){chime(3);endSession(true);return}
  const inSet=S.phase==='break'&&S.breakKind==='sched';
  if(!inSet&&!(S.paused&&S.phase==='focus')&&setTimeBreak(now))return;
  if(S.phase==='break'){
    if(!S.paused&&now>=S.breakEnd){chime(1);Dark.hide();endBreak(false)}
  }else if(!S.paused){
    const st=Store.settings;
    if(S.mode==='pomo'){
      if(f-S.roundBase>=S.pomo.focus*MIN){
        if(S.round>=S.pomo.rounds){closeSeg();chime(2);endSession(true);return}
        startBreak('pomo','',now+S.pomo.brk*MIN);
      }
    }else if(st.shortBreak&&f-(S.breakMark||0)>=st.shortEvery*MIN&&!(S.mode==='goal'&&S.goalMs-f<5*MIN)){
      startBreak('short','',now+st.shortLen*MIN);
    }
  }
  if(S.live&&!S.paused&&S.phase==='focus'&&f-lastCap>=capEvery&&!capBusy&&Cam.live()&&(document.visibilityState==='visible'||DEVICE==='laptop'))capture(f);
  drawClock();Dark.tick();
};

function capture(f){
  const v=$('#cam'),w=v.videoWidth,h=v.videoHeight;if(!w)return;
  const sc=Math.min(1,640/Math.max(w,h));capCanvas.width=Math.round(w*sc);capCanvas.height=Math.round(h*sc);
  const c=capCanvas.getContext('2d');c.save();if(Store.settings.mirror){c.translate(capCanvas.width,0);c.scale(-1,1)}c.drawImage(v,0,0,capCanvas.width,capCanvas.height);c.restore();
  capBusy=true;lastCap=f-lastCap>capEvery*2?f:lastCap+capEvery;
  capCanvas.toBlob(b=>{capBusy=false;if(!b||!S)return;frames.push({b,ms:f});
    if(frames.length>=600){frames=frames.filter((_,i)=>i%2===0);capEvery*=2}
  },'image/jpeg',.72);
}

async function endSession(auto){
  if(!S)return;
  closeSeg();
  const s=S,fr=frames;S=null;frames=[];ls.del('lockin.active');Dark.hide();$('#note').textContent='';
  try{wake&&wake.release()}catch(e){}wake=null;
  const total=s.segs.reduce((a,[x,y])=>a+(y-x),0);
  renderFocus();
  if(total<10000){Cam.stop();previewCam();toast('That was under 10 seconds, so it wasn\'t saved.');return}
  const rec={id:s.id,topic:s.topic||'',start:s.start,end:Date.now(),focusMs:total,mode:s.mode,label:s.label,subject:s.subject||'',segs:s.segs.map(([a,b])=>[a,b]),device:s.device,camera:s.camera,
    goalMin:s.mode==='goal'?Math.round(s.goalMs/MIN):null,pomo:s.mode==='pomo'?{...s.pomo,done:s.round}:null,completed:!!auto,thumb:null,clip:null};
  await Store.save(rec);
  openSheet(rec,{fresh:true,frames:fr});
  previewCam();
}

/* ---------- timelapse rendering ---------- */
function pickMime(){
  if(typeof MediaRecorder==='undefined')return null;
  for(const m of ['video/mp4;codecs=avc1.42E01E','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'])if(MediaRecorder.isTypeSupported(m))return m;
  return '';
}
async function makeThumb(blob){
  try{const bm=await createImageBitmap(blob);const c=document.createElement('canvas');const sc=200/Math.max(bm.width,bm.height);c.width=Math.round(bm.width*sc);c.height=Math.round(bm.height*sc);c.getContext('2d').drawImage(bm,0,0,c.width,c.height);bm.close&&bm.close();return c.toDataURL('image/jpeg',.7)}catch(e){return null}
}
/* Smooth timelapse: every output frame is one captured frame, shown for the same time.
   WebCodecs + MP4 when the browser has it (fast, exact timing), otherwise MediaRecorder in real time. */
async function encodeMp4(c,W,H,N,durUs,draw,onProg){
  if(typeof VideoEncoder!=='function'||typeof VideoFrame!=='function'||!window.Mp4Muxer)return null;
  const fps=Math.max(1,Math.round(1e6/durUs));let cfg=null;
  for(const codec of ['avc1.640028','avc1.4d0028','avc1.42e028','avc1.42e01f']){
    const t={codec,width:W,height:H,bitrate:W*H>400000?5e6:3e6,framerate:fps,avc:{format:'avc'}};
    try{const r=await VideoEncoder.isConfigSupported(t);if(r&&r.supported){cfg=t;break}}catch(e){}
  }
  if(!cfg)return null;
  const target=new Mp4Muxer.ArrayBufferTarget();
  const mux=new Mp4Muxer.Muxer({target,video:{codec:'avc',width:W,height:H,frameRate:fps},fastStart:'in-memory',firstTimestampBehavior:'offset'});
  let err=null;
  const enc=new VideoEncoder({output:(ch,meta)=>{try{mux.addVideoChunk(ch,meta)}catch(e){err=e}},error:e=>{err=e||new Error('encode')}});
  try{
    enc.configure(cfg);
    for(let i=0;i<N;i++){
      if(err)throw err;
      await draw(i);
      const f=new VideoFrame(c,{timestamp:i*durUs,duration:durUs});
      try{enc.encode(f,{keyFrame:i%60===0})}finally{f.close()}
      while(enc.encodeQueueSize>6&&!err)await sleep(4);
      onProg&&onProg(i/N);
    }
    await enc.flush();
  }finally{try{enc.close()}catch(e){}}
  if(err)throw err;
  mux.finalize();
  const blob=new Blob([target.buffer],{type:'video/mp4'});
  return blob.size>500?blob:null;
}
async function renderLapse(fr,totalMs,startTs,onProg,endTs){
  const want=Math.max(2,Math.round((Store.settings.lapseSec||10)*30));
  const N=Math.max(2,Math.min(want,fr.length));
  const durUs=Math.round(Math.max(1e6/30,2e6/N));
  const pick=i=>fr.length<2?0:Math.round(i*(fr.length-1)/(N-1));
  const first=await createImageBitmap(fr[0].b);
  const sc=Math.min(1,720/Math.max(first.width,first.height));
  const W=Math.max(2,Math.round(first.width*sc/2)*2),H=Math.max(2,Math.round(first.height*sc/2)*2);
  const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
  try{await document.fonts.ready}catch(e){}
  const bms=new Map([[0,Promise.resolve(first)]]);let lastBm=first;
  const getBm=k=>{if(!bms.has(k))bms.set(k,createImageBitmap(fr[k].b));return bms.get(k)};
  const freeAll=()=>{for(const p of bms.values())p.then(b=>b&&b.close&&b.close(),()=>{});bms.clear()};
  const draw=async i=>{
    const k=pick(i);let bm;
    try{bm=await getBm(k)}catch(e){bm=lastBm}
    for(let j=1;j<=3&&i+j<N;j++)getBm(pick(i+j)).catch(()=>{});
    for(const [kk,p] of bms)if(kk<k){bms.delete(kk);p.then(b=>{if(b&&b!==bm&&b.close)b.close()},()=>{})}
    lastBm=bm;
    x.drawImage(bm,0,0,W,H);
    // sized from the short side, so an upright phone video gets the same small text as a wide one
    const u=Math.min(W,H),m=Math.round(u*.05),font=(wt,f)=>{x.font=`${wt} ${Math.round(u*f)}px "Schibsted Grotesk",system-ui,sans-serif`};
    const clk=t=>{const d=new Date(t);return `${(d.getHours()+11)%12+1}:${String(d.getMinutes()).padStart(2,'0')}`};
    const g=x.createLinearGradient(0,H-u*.34,0,H);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,'rgba(0,0,0,.6)');x.fillStyle=g;x.fillRect(0,H-u*.34,W,u*.34);
    x.textBaseline='alphabetic';x.textAlign='left';
    font(500,.058);x.fillStyle='#fff';x.fillText(`${fmtDur(totalMs)} studied`,m,H-m-u*.058);
    font(400,.042);x.fillStyle='rgba(255,255,255,.8)';x.fillText(`${clk(startTs)}–${clk(endTs||startTs+totalMs)}`,m,H-m);
    font(500,.036);x.textAlign='right';x.fillStyle='rgba(255,255,255,.85)';x.fillText('Afterglow',W-m,H-m);
    x.fillStyle='#f0b45a';x.beginPath();x.arc(W-m-x.measureText('Afterglow').width-u*.026,H-m-u*.013,u*.011,0,7);x.fill();
  };
  try{
    try{const b=await encodeMp4(c,W,H,N,durUs,draw,onProg);if(b)return b}catch(e){console.warn('webcodecs',e)}
    const mime=pickMime();if(mime===null)throw new Error('norec');
    await draw(0);
    const stream=c.captureStream(30);
    const rec=new MediaRecorder(stream,mime?{mimeType:mime,videoBitsPerSecond:4e6}:{videoBitsPerSecond:4e6});
    const chunks=[];rec.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data)};
    const stopped=new Promise(r=>rec.onstop=r);
    rec.start(500);
    const t0=performance.now();
    for(let i=0;i<N;i++){
      await draw(i);
      onProg&&onProg(i/N);
      const wait=t0+(i+1)*durUs/1000-performance.now();
      if(wait>0)await sleep(wait);
    }
    await sleep(120);rec.stop();await stopped;
    for(const t of stream.getTracks())t.stop();
    const type=(rec.mimeType||mime||'video/webm').split(';')[0];
    return new Blob(chunks,{type});
  }finally{freeAll()}
}

/* frames from an existing video file (e.g. the phone camera's Time-lapse mode) */
async function framesFromFile(file,totalMs,onProg,maxN=300){
  const v=document.createElement('video');v.muted=true;v.playsInline=true;v.preload='auto';
  const u=URL.createObjectURL(file);v.src=u;
  try{
    await new Promise((res,rej)=>{v.onloadedmetadata=res;v.onerror=()=>rej(new Error('decode'));setTimeout(()=>rej(new Error('timeout')),20000)});
    await v.play().catch(()=>{});v.pause();
    const d=v.duration;if(!isFinite(d)||d<=0||!v.videoWidth)throw new Error('decode');
    const n=Math.max(2,Math.min(maxN,Math.round(d*15)));
    const sc=Math.min(1,640/Math.max(v.videoWidth,v.videoHeight));
    const c=document.createElement('canvas');c.width=Math.round(v.videoWidth*sc);c.height=Math.round(v.videoHeight*sc);const x=c.getContext('2d');
    const out=[];
    for(let i=0;i<n;i++){
      const t=Math.min(d-0.05,(i+.5)*d/n);
      await new Promise(res=>{const done=()=>{v.removeEventListener('seeked',done);res()};v.addEventListener('seeked',done);v.currentTime=t;setTimeout(done,3000)});
      x.drawImage(v,0,0,c.width,c.height);
      const b=await new Promise(r=>c.toBlob(r,'image/jpeg',.75));if(b)out.push({b,ms:totalMs*i/(n-1)});
      onProg&&onProg(i/n);
    }
    return out;
  }finally{URL.revokeObjectURL(u)}
}

/* ---------- sticker ---------- */
async function makeSticker(s){
  const W=900,H=900,c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
  try{await document.fonts.ready}catch(e){}
  const R=70,m=40;x.beginPath();x.roundRect?x.roundRect(m,m,W-2*m,H-2*m,R):x.rect(m,m,W-2*m,H-2*m);x.fillStyle='#0b0b0b';x.fill();x.lineWidth=10;x.strokeStyle='#f0b45a';x.stroke();
  let y=s.thumb?150:235;
  if(s.thumb){try{const img=new Image();img.src=s.thumb;await img.decode();const r=120,cx=W/2,cy=y+r-20;x.save();x.beginPath();x.arc(cx,cy,r,0,7);x.clip();const sc=Math.max(2*r/img.width,2*r/img.height);x.drawImage(img,cx-img.width*sc/2,cy-img.height*sc/2,img.width*sc,img.height*sc);x.restore();x.lineWidth=8;x.strokeStyle='#f0b45a';x.beginPath();x.arc(cx,cy,r,0,7);x.stroke();y=cy+r+40}catch(e){}}
  else{x.fillStyle='#f0b45a';x.beginPath();x.arc(W/2,y+60,70,0,7);x.fill();x.fillStyle='#0b0b0b';x.beginPath();x.arc(W/2,y+60,40,0,7);x.fill();x.fillStyle='#f0b45a';x.beginPath();x.arc(W/2,y+60,16,0,7);x.fill();y+=170}
  x.textAlign='center';x.fillStyle='#f0b45a';x.font='700 190px "Schibsted Grotesk",system-ui,sans-serif';x.textBaseline='top';
  x.fillText(fmtDur(s.focusMs),W/2,y);y+=200;
  x.fillStyle='#f4f1ec';x.font='600 54px "Schibsted Grotesk",system-ui,sans-serif';
  let lab=s.label||'Locked in';while(x.measureText(lab).width>W-180&&lab.length>3)lab=lab.slice(0,-2);if(lab!==(s.label||'Locked in'))lab+='…';
  x.fillText(lab,W/2,y);y+=74;
  x.fillStyle='#8f8b85';x.font='500 40px "Schibsted Grotesk",system-ui,sans-serif';
  x.fillText(new Date(s.start).toLocaleDateString([],{weekday:'long',month:'short',day:'numeric'})+', Afterglow',W/2,y);
  return await new Promise(r=>c.toBlob(r,'image/png'));
}

/* ---------- sheet (finished session / history detail) ---------- */
let cur=null,curURL=null,building=false;
function setClipMsg(html){const o=$('#shOff');o.innerHTML=html;o.hidden=false;$('#shVid').hidden=true}
async function showClip(s){
  const v=$('#shVid');if(curURL&&curURL.startsWith('blob:'))URL.revokeObjectURL(curURL);curURL=null;
  if(!s.clip){setClipMsg(ICON_CAMOFF+'<span>'+(s.camera?'No timelapse for this session.':'Camera was off for this session.')+'</span>');return}
  const u=await Store.clipURL(s.clip);
  if(!u){setClipMsg(ICON_CAM+'<span>'+(s.clip.kind==='gh'?(GH.on()?"Couldn't download this video right now. Check your internet and open it again.":'This video is in your GitHub sync. Turn on GitHub sync in Settings to watch it here.'):'This video is saved on your other device.')+'</span>');return}
  curURL=u;v.muted=true;v.defaultMuted=true;v.loop=true;v.src=u;v.hidden=false;$('#shOff').hidden=true;playSoon(v);
  v.onerror=()=>setClipMsg(ICON_CAM+"<span>This browser can't play this video.</span>");
}
function sheetButtons(){
  const s=cur;if(!s)return;
  $('#shQuiz').hidden=building||!s.topic||window.parent===window;
  $('#shSaveVid').hidden=!s.clip;$('#shSaveVid').disabled=building;
  $('#shAttach').hidden=!!s.clip||building;
  $('#shDel').hidden=building;
  $('#shSticker').disabled=building;
  $('#shCheck').hidden=building||actBusy||!s.clip||!!s.activity||!Smp;
  $('#shSend').hidden=building||Store.inClaude();$('#shSend').textContent=s.sent?'Send again':'Export';
}
function openSheet(s,opt={}){
  cur=s;$('#scrim').hidden=false;
  $('#shTitle').textContent=opt.fresh?'Nice, you locked in':fmtDay(s.start);
  $('#shDur').textContent=fmtDur(s.focusMs);
  const bits=[`${fmtTime(s.start)} – ${fmtTime(s.end)}`,MODES[s.mode]||'Focus'];
  if(s.mode==='pomo'&&s.pomo)bits.push(`${s.pomo.done} of ${s.pomo.rounds} rounds`);
  if(s.mode==='goal'&&s.goalMin)bits.push(`${s.goalMin} min goal${s.completed?' reached':''}`);
  bits.push(s.device==='phone'?'on phone':s.device==='tablet'?'on tablet':'on laptop');
  $('#shMeta').textContent=bits.join(', ');
  $('#shLabel').value=s.label||'';drawSubj($('#shSubj'),s.subject||'');
  $('#shPlace').value=s.place||'';const pl=new Set();for(const x of Store.sessions.values())if(x.place)pl.add(x.place);$('#placeList').innerHTML=[...pl].slice(0,30).map(p=>`<option value="${esc(p)}">`).join('');
  renderAct(s);
  if(opt.fresh&&opt.frames&&opt.frames.length>1)buildClip(s,opt.frames);
  else if(opt.fresh&&s.camera){setClipMsg(ICON_CAM+'<span>Filmed it with your Camera app? Tap <b>Add a clip</b> to turn it into this session\'s timelapse.</span>');sheetButtons()}
  else{showClip(s);sheetButtons()}
  $('#sheet').scrollTop=0;
  setTimeout(()=>$('#shClose').focus({preventScroll:true}),50);
}
async function buildClip(s,fr,label='Making your timelapse'){
  building=true;sheetButtons();
  setClipMsg(`<span>${esc(label)}…</span><div class="prog"><i id="pg"></i></div>`);
  try{
    if(!s.thumb){s.thumb=await makeThumb(fr[Math.floor(fr.length/2)].b)}
    const blob=await renderLapse(fr,s.focusMs,s.start,p=>{const g=$('#pg');if(g)g.style.width=Math.round(p*100)+'%'},s.end);
    if(!blob.size)throw new Error('empty');
    setClipMsg('<span>Saving video…</span>');
    const clip=await Store.putClip(blob);
    s.clip=clip;await Store.save(s);
    if(cur&&cur.id===s.id){building=false;await showClip(s)}
    if(clip.kind==='local'&&Store.mode==='cloud')toast('Video kept on this device. It will sync when it can.');
    if(!Store.inClaude()){let g=null;try{g=await contactSheet(fr,16);if(g){s.sheet=await blobToDataURL(g.blob);s.sheetN=g.count;await Store.save(s)}}catch(e){}
      if(g&&Store.settings.actCheck!==false&&!s.activity&&await getSample()){building=false;sheetButtons();runActivity(s,null,g)}}
    else if(Store.settings.actCheck!==false&&!s.activity){building=false;sheetButtons();runActivity(s,fr)}
  }catch(e){console.error(e);if(cur&&cur.id===s.id)setClipMsg(ICON_CAM+"<span>Couldn't make the video in this browser. Your time is still saved.</span>");await Store.save(s)}
  building=false;sheetButtons();
}
$('#shClose').onclick=closeSheet;
function playSoon(v){let n=0;const go=()=>{if(!v.src||!v.isConnected)return;const p=v.play();if(p&&p.catch)p.catch(()=>{if(++n<4)setTimeout(go,400)})};if(v.readyState>=2)go();else{v.addEventListener('canplay',go,{once:true});go()}}
function saveName(){const s=cur;if(!s)return;const l=$('#shLabel').value.trim();if(l!==(s.label||'')){s.label=l;Store.save(s)}}
$('#shLabel').addEventListener('change',saveName);
$('#shLabel').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#shLabel').blur()}});
$('#shVid').addEventListener('click',()=>{if(cur&&cur.clip&&!building)Feed.open(cur.id)});
$('#scrim').onclick=e=>{if(e.target.id==='scrim'&&!building)closeSheet()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#scrim').hidden&&!building&&$('#dlg').hidden&&$('#feed').hidden&&!(e.target&&e.target.closest&&e.target.closest('.subj')))closeSheet()});
function closeSheet(){
  if(building){toast('Hang on, the video is still being made.');return}
  const v=$('#shVid');v.pause();v.removeAttribute('src');v.load();
  if(curURL&&curURL.startsWith('blob:'))URL.revokeObjectURL(curURL);curURL=null;
  const s=cur;cur=null;$('#scrim').hidden=true;
  if(s){const l=$('#shLabel').value.trim(),p=$('#shPlace').value.trim().replace(/\s+/g,' ').slice(0,40);if(l!==(s.label||'')||p!==(s.place||'')){s.label=l;s.place=p;Store.save(s)}}
}
$('#shPlace').addEventListener('change',()=>{const s=cur;if(!s)return;const p=$('#shPlace').value.trim().replace(/\s+/g,' ').slice(0,40);if(p!==(s.place||'')){s.place=p;Store.save(s)}});
$('#shPlace').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('#shPlace').blur()}});
$('#shSaveVid').onclick=async()=>{const s=cur;if(!s||!s.clip)return;const b=await Store.clipBlob(s.clip);if(!b){toast("That video isn't on this device.");return}const ext=/mp4/.test(b.type||s.clip.type)?'mp4':'webm';saveFile(b,`afterglow-${dayKey(s.start)}-${fmtDur(s.focusMs).replace(/\s/g,'')}.${ext}`)};
$('#shSticker').onclick=async()=>{const s=cur;if(!s)return;s.label=$('#shLabel').value.trim();const b=await makeSticker(s);if(b)saveFile(b,`afterglow-sticker-${dayKey(s.start)}.png`)};
$('#shDel').onclick=async()=>{const s=cur;if(!s)return;if(!await ask(`Delete this ${fmtDur(s.focusMs)} session${s.clip?' and its video':''}? This can't be undone.`,'Delete'))return;cur=null;$('#scrim').hidden=true;$('#shVid').removeAttribute('src');await Store.remove(s);toast('Session deleted.')};
$('#shAttach').onclick=()=>$('#clipFile').click();
$('#clipFile').onchange=async e=>{
  const f=e.target.files&&e.target.files[0];e.target.value='';const s=cur;if(!f||!s)return;
  building=true;sheetButtons();setClipMsg('<span>Reading your clip…</span><div class="prog"><i id="pg"></i></div>');
  let fr;
  try{fr=await framesFromFile(f,s.focusMs,p=>{const g=$('#pg');if(g)g.style.width=Math.round(p*100)+'%'})}
  catch(err){building=false;sheetButtons();setClipMsg(ICON_CAM+"<span>This browser can't read that video. Try adding it from the device that filmed it.</span>");return}
  building=false;
  if(!fr||fr.length<2){sheetButtons();setClipMsg(ICON_CAM+"<span>That clip was too short.</span>");return}
  s.thumb=null;await buildClip(s,fr,'Making your timelapse');
};

/* ---------- Focus view ---------- */
function camMsg(){
  const w=Cam.why,inC=Store.inClaude();
  const keep='<span>Your time still counts, and you can add a clip at the end.</span>';
  if(inC&&(w==='NotAllowedError'||w==='SecurityError'||w==='nocam'))
    return {t:'Live camera is blocked here',d:'<span>Your time still counts. Film yourself with your phone\'s Camera app (Video, then Time lapse), then tap Add a clip when you finish.</span>',r:false};
  if(w==='NotAllowedError'||w==='SecurityError')return {t:'Your browser is blocking the camera',d:'<span>Open the icon left of the address, set Camera to Allow, then retry.</span>',r:true};
  if(w==='NotReadableError'||w==='AbortError'||w==='TrackStartError')return {t:'The camera is busy',d:'<span>Close any app using it (Camera, Meet, Zoom), then press Retry.</span>',r:true};
  if(w==='NotFoundError'||w==='nocam'||w==='DevicesNotFoundError'||w==='OverconstrainedError')return {t:'No camera found',d:keep,r:true};
  if(w==='ended')return {t:'The camera stopped',d:'<span>Another app may have taken it. Press Retry.</span>',r:true};
  if(w==='timeout')return {t:'The camera didn\'t start',d:'<span>Press Retry. If it still won\'t start, reload the page.</span>',r:true};
  return {t:'The camera didn\'t start',d:'<span>Press Retry, or reload the page.</span>',r:true};
}
function previewCam(){
  const st=Store.settings,off=$('#stageOff'),v=$('#cam');
  v.classList.toggle('mir',!!st.mirror);
  if(S&&S.live&&Cam.live()){off.hidden=true;return}
  if(!st.camera&&!S){Cam.stop();off.hidden=false;off.innerHTML=ICON_CAMOFF+'<b>Camera off</b><span>Just the timer this time.</span>';return}
  if(S&&!S.camera){off.hidden=false;off.innerHTML=ICON_CAMOFF+'<b>Camera off</b><span>Just the timer this time.</span>';return}
  if(Cam.live()){off.hidden=true;return}
  let html;
  if(Cam.state==='error'){const m=camMsg();html=ICON_CAM+'<b>'+m.t+'</b>'+m.d+(m.r?'<button class="retry" id="camRetry">Retry</button>':'')}
  else if(Cam.state==='live'&&S&&S.live){html=ICON_CAM+'<b>Camera paused</b><span>It picks up again when the camera comes back.</span>'}
  else{
    if(Cam.state==='idle'||(Cam.state==='live'&&!Cam.live()))Cam.start();
    html=ICON_CAM+'<b>Camera</b>'+(Cam.slow?'<span>Still starting. If Chrome asks, tap Allow.</span><button class="retry" id="camRetry">Retry</button>':'<span>Starting the camera…</span>');
  }
  off.hidden=false;if(off.innerHTML!==html)off.innerHTML=html;
}
function drawClock(){
  const el=$('#clock'),sub=$('#csub');
  if(!S){
    const st=Store.settings;
    el.textContent=st.mode==='goal'?fmtClock(st.goalMin*MIN):st.mode==='pomo'?fmtClock(st.pomoFocus*MIN):'00:00';
    sub.textContent=st.mode==='goal'?`${st.goalMin} minute goal`:st.mode==='pomo'?`${st.pomoRounds} rounds of ${st.pomoFocus} min, ${st.pomoBreak} min breaks`:'Counts up until you stop';
    return;
  }
  const f=focusMs();
  if(S.phase==='break'){
    el.textContent=fmtClock(Math.max(0,S.paused?S.breakLeft:S.breakEnd-Date.now()));
    sub.textContent=S.breakKind==='sched'?`${S.breakName} break`:S.mode==='pomo'?`Break, next is round ${S.round+1} of ${S.pomo.rounds}`:'Short break';
  }
  else if(S.mode==='goal'){el.textContent=fmtClock(S.goalMs-f);sub.textContent=`${fmtDur(f)} of ${Math.round(S.goalMs/MIN)} min`}
  else if(S.mode==='pomo'){el.textContent=fmtClock(S.pomo.focus*MIN-(f-S.roundBase));sub.textContent=`Round ${S.round} of ${S.pomo.rounds}, ${fmtDur(f)} total`}
  else{el.textContent=fmtClock(f);sub.textContent=S.label?S.label:'Focus'}
  if(S.paused)sub.textContent='Paused. '+sub.textContent;
  const rec=$('#rec');
  if(S.live){rec.style.display='flex';const going=!S.paused&&S.phase==='focus'&&Cam.live();rec.classList.toggle('paused',!going);$('#recTxt').textContent=going?'REC':S.phase==='break'?'Break':!Cam.live()?'Camera paused':'Paused'}
  else rec.style.display='none';
}
function renderFocus(){
  const st=Store.settings,on=!!S;
  $('#setup').hidden=on;
  $('#startBtn').hidden=on;$('#pauseBtn').hidden=!on;$('#endBtn').hidden=!on;$('#darkRow').hidden=!on;
  if(on)$('#pauseBtn').textContent=S.paused?'Resume':(S.phase==='break'?'Pause break':'Pause');
  $('#skipBtn').hidden=!(on&&S.phase==='break');
  drawBreaks();
  for(const b of $$('#modes button'))b.setAttribute('aria-pressed',b.dataset.mode===st.mode);
  $('#optGoal').hidden=st.mode!=='goal';$('#optPomo').hidden=st.mode!=='pomo';
  for(const b of $$('#optGoal [data-goal]'))b.setAttribute('aria-pressed',st.goalMin===+b.dataset.goal);
  setVal('#gm',st.goalMin);setVal('#pf',st.pomoFocus);setVal('#pb',st.pomoBreak);setVal('#pr',st.pomoRounds);
  $('#camT').checked=!!st.camera;
  $('#camSmall').textContent=st.camera?'Films you and makes a timelapse':'Timer only';
  const ph=$('#phase');
  if(on&&S.mode==='pomo'){ph.style.display='block';ph.textContent=S.phase==='break'?'Break':'Focus';ph.classList.toggle('brk',S.phase==='break')}else ph.style.display='none';
  const labels=[];for(const s of Store.list()){if(s.label&&!labels.includes(s.label))labels.push(s.label);if(labels.length>=6)break}
  drawSubj($('#subjRow'),st.subject||'');
  $('#recent').innerHTML=labels.map(l=>`<button class="chip" data-lab="${esc(l)}">${esc(l)}</button>`).join('');
  const t=todayMs(),g=st.dailyGoal*MIN;
  $('#todayBar').style.width=Math.min(100,g?t/g*100:0)+'%';
  $('#todayTxt').textContent=`Today ${fmtDur(t)}`;$('#todayGoal').textContent=g?`Goal ${fmtDur(g)}`:'';
  previewCam();drawClock();
}
function setVal(sel,v){const el=$(sel);if(el&&document.activeElement!==el)el.value=v}
$('#optGoal').innerHTML=[25,45,60,90,120].map(m=>`<button class="chip" data-goal="${m}" aria-pressed="false">${m<60?m+' min':(m/60)+' hr'}</button>`).join('')+
  `<div class="step"><button data-k="goalMin" data-d="-5" aria-label="Shorter goal">−</button><input id="gm" inputmode="numeric" aria-label="Goal minutes"><button data-k="goalMin" data-d="5" aria-label="Longer goal">+</button></div>`;
const clampK={pomoFocus:[5,120],pomoBreak:[1,60],pomoRounds:[1,12],goalMin:[5,600],dailyGoal:[0,960],lapseSec:[5,60],shortEvery:[15,120],shortLen:[5,10]};
const setNum=(k,v)=>{const [a,b]=clampK[k];v=Math.round(+v);if(!isFinite(v))return;Store.setSettings({[k]:Math.max(a,Math.min(b,v))})};
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.k&&b.dataset.d){setNum(b.dataset.k,(Store.settings[b.dataset.k]||0)+ +b.dataset.d);return}
  if(b.dataset.goal){Store.setSettings({goalMin:+b.dataset.goal});return}
  if(b.dataset.mode&&!S){Store.setSettings({mode:b.dataset.mode});return}
  if(b.dataset.lab){$('#label').value=b.dataset.lab;return}
});
document.addEventListener('change',e=>{
  const id=e.target.id,map={pf:'pomoFocus',pb:'pomoBreak',pr:'pomoRounds',gm:'goalMin',dg:'dailyGoal',ls:'lapseSec',se:'shortEvery',sl:'shortLen'};
  if(map[id])setNum(map[id],e.target.value);
  if(id==='sbT'){Store.setSettings({shortBreak:e.target.checked});renderFocus()}
  if(id==='clT')Store.setSettings({checklist:e.target.checked});
  if(id==='camT')Store.setSettings({camera:e.target.checked});
  if(id==='mirT')Store.setSettings({mirror:e.target.checked});
  if(id==='sndT')Store.setSettings({sound:e.target.checked});
  if(id==='darkT')Store.setSettings({darkAuto:e.target.checked});
  if(id==='actT')Store.setSettings({actCheck:e.target.checked});
});
function drawBreaks(){
  const st=Store.settings,sc=[...(st.sched||[])].sort((a,b)=>a.at.localeCompare(b.at)),pomo=st.mode==='pomo';
  $('#sbT').checked=!!st.shortBreak;$('#clT').checked=!!st.checklist;
  $('#shortRow').hidden=pomo;$('#optShort').hidden=pomo||!st.shortBreak;
  setVal('#se',st.shortEvery);setVal('#sl',st.shortLen);
  $('#brkSum').textContent=[pomo?'Pomodoro sets the short ones':st.shortBreak?`${st.shortLen} min every ${st.shortEvery}`:'Short breaks off',sc.length?`${sc.length} set time${sc.length>1?'s':''}`:''].filter(Boolean).join(', ');
  $('#schedList').innerHTML=sc.map(b=>`<div class="sc"><span>${esc(b.at)}, ${esc(b.name)}, ${Math.min(30,+b.min||0)} min</span><button data-sc="${esc(b.id)}" aria-label="Remove ${esc(b.name)}">×</button></div>`).join('');
}
$('#scAdd').onclick=()=>{
  const name=$('#scName').value.trim(),at=$('#scAt').value,min=Math.round(+$('#scMin').value);
  if(!name||!/^\d\d:\d\d$/.test(at)||!(min>=5)){$('#scErr').textContent='Add a name, a time and at least 5 minutes.';return}
  $('#scErr').textContent='';
  Store.setSettings({sched:[...(Store.settings.sched||[]),{id:rid(),name,at,min:Math.min(30,min)}].slice(0,12)});
  $('#scName').value='';$('#scAt').value='';renderFocus();
};
$('#schedList').onclick=e=>{const id=e.target.dataset.sc;if(id){Store.setSettings({sched:Store.settings.sched.filter(b=>b.id!==id)});renderFocus()}};
$('#skipBtn').onclick=()=>{if(S&&S.phase==='break')endBreak(true)};

/* before a session: a short checklist, then an optional five quiet minutes */
let mindEnd=0,mindT=0;
function drawCheck(){$('#ck').innerHTML=(Store.settings.checkItems||[]).map((t,i)=>`<li><label><input type="checkbox"><span>${esc(t)}</span></label><button class="del" data-ck="${i}" aria-label="Remove ${esc(t)}">×</button></li>`).join('')}
function closePre(){clearInterval(mindT);mindEnd=0;$('#pre').hidden=true}
function editCk(on){$('#ckEdit').hidden=!on;$('#ck').classList.toggle('editing',on);$('#ckToggle').textContent=on?'Done':'Edit list';$('#ckToggle').setAttribute('aria-expanded',on)}
$('#ckToggle').onclick=()=>editCk($('#ckEdit').hidden);
function openPre(){window.AGHint&&AGHint.hide();editCk(false);drawCheck();$('#preList').hidden=false;$('#preMindBox').hidden=true;$('#pre').hidden=false;$('#preGo').focus()}
function begin(){closePre();startSession()}
$('#preGo').onclick=begin;$('#mindGo').onclick=begin;$('#preNo').onclick=closePre;$('#mindNo').onclick=closePre;
$('#preOff').onclick=()=>{Store.setSettings({checklist:false});begin()};
$('#ck').onclick=e=>{const i=e.target.dataset.ck;if(i!==undefined){Store.setSettings({checkItems:Store.settings.checkItems.filter((_,n)=>n!==+i)});drawCheck()}};
$('#ckAdd').onclick=()=>{const t=$('#ckNew').value.trim();if(t){Store.setSettings({checkItems:[...(Store.settings.checkItems||[]),t].slice(0,12)});$('#ckNew').value='';drawCheck()}};
$('#ckNew').onkeydown=e=>{if(e.key==='Enter')$('#ckAdd').click()};
$('#preMind').onclick=()=>{
  if(!actx){try{actx=new (window.AudioContext||window.webkitAudioContext)()}catch(e){}}
  $('#preList').hidden=true;$('#preMindBox').hidden=false;$('#mindGo').textContent='Skip and start';
  mindEnd=Date.now()+5*MIN;
  const draw=()=>{const left=Math.max(0,mindEnd-Date.now());$('#mindClock').textContent=fmtClock(left);if(!left){clearInterval(mindT);chime(1);$('#mindGo').textContent='Start studying'}};
  draw();mindT=setInterval(draw,500);
};
$('#startBtn').onclick=()=>{if(S)return;Store.settings.checklist?openPre():startSession()};
$('#pauseBtn').onclick=pauseResume;
$('#endBtn').onclick=async()=>{if(!S)return;const f=focusMs();if(f>=5*MIN||await ask(`End this session at ${fmtDur(f)}?`,'End'))endSession(false)};
document.addEventListener('visibilitychange',async()=>{if(document.visibilityState==='visible'&&S){if(!wake){try{wake=await navigator.wakeLock?.request('screen')}catch(e){}}if(S.live&&!Cam.live())Cam.start()}});
window.addEventListener('pagehide',persist);

/* recover a session the page lost (reload or closed tab) */
function checkRecover(){
  const a=ls.get('lockin.active');const box=$('#recover');
  if(!a||S){box.hidden=true;return}
  const segs=a.segs.slice();const last=a.cur?Math.max(a.cur,a.seen||a.cur):null;if(a.cur)segs.push([a.cur,last]);
  const total=segs.reduce((x,[s,e])=>x+(e-s),0);
  box.hidden=false;
  if(total<10000){ls.del('lockin.active');box.hidden=true;return}
  box.innerHTML=`<div>A session from ${esc(fmtTime(a.start))} didn't finish (${esc(fmtDur(total))} counted).${a.camera&&a.frames?' The video from it was lost.':''}</div><div class="acts"><button class="btn s" id="rvNo">Discard</button><button class="btn s p" id="rvYes">Save the time</button></div>`;
  $('#rvNo').onclick=()=>{ls.del('lockin.active');box.hidden=true};
  $('#rvYes').onclick=async()=>{ls.del('lockin.active');box.hidden=true;if(total<10000)return;
    await Store.save({id:a.id,topic:a.topic||'',start:a.start,end:last||segs.at(-1)[1],focusMs:total,mode:a.mode,label:a.label,subject:a.subject||'',segs,device:a.device,camera:a.camera,goalMin:a.mode==='goal'?Math.round(a.goalMs/MIN):null,pomo:a.mode==='pomo'?{...a.pomo,done:a.round}:null,completed:false,thumb:null,clip:null});toast('Saved.')};
}
setInterval(()=>{if(S){S.seen=Date.now();persist()}},15000);

/* ---------- stats ---------- */
function segsOf(s){return (s.segs&&s.segs.length)?s.segs:[[s.end-s.focusMs,s.end]]}
function dayTotals(){
  const m=new Map();
  for(const s of Store.sessions.values())for(let [a,b] of segsOf(s)){
    while(a<b){const nd=addDays(dayStart(a),1),e=Math.min(b,nd),k=dayKey(a);m.set(k,(m.get(k)||0)+(e-a));a=e}
  }
  return m;
}
function todayMs(){const k=dayKey(Date.now());let t=0;for(const s of Store.sessions.values())for(const [a,b] of segsOf(s)){const ds=dayStart(Date.now()),de=addDays(ds,1);t+=Math.max(0,Math.min(b,de)-Math.max(a,ds))}return t+(S?focusMs():0)}
function streaks(dt){
  const has=k=>(dt.get(k)||0)>=MIN;
  let d=dayStart(Date.now());if(!has(dayKey(d)))d=addDays(d,-1);
  let cur=0;while(has(dayKey(d))){cur++;d=addDays(d,-1)}
  const keys=[...dt.keys()].filter(has).sort();let best=0,run=0,prev=null;
  for(const k of keys){const t=new Date(k+'T12:00').getTime();run=(prev!==null&&Math.round((t-prev)/DAY)===1)?run+1:1;best=Math.max(best,run);prev=t}
  return {cur,best:Math.max(best,cur)};
}
let range='7';
function heatColor(v,max){if(!v||!max)return 'var(--s2)';const r=v/max;return r>.8?'#f0b45a':`rgba(240,180,90,${(.22+r*.7).toFixed(2)})`}
function renderStats(){
  const dt=dayTotals(),{cur,best}=streaks(dt);
  const all=[...Store.sessions.values()];
  const total=all.reduce((a,s)=>a+s.focusMs,0);
  const ws=(()=>{const d=new Date(dayStart(Date.now()));const off=(d.getDay()+6)%7;return addDays(d.getTime(),-off)})();
  let week=0;for(let i=0;i<7;i++)week+=dt.get(dayKey(addDays(ws,i)))||0;
  $('#v-stats').classList.toggle('none',!all.length);
  $('#statTitle').textContent='Stats';
  $('#cards').innerHTML=[
    [cur+(cur===1?' day':' days'),'Current streak','a'],[best+(best===1?' day':' days'),'Best streak',''],
    [fmtDur(dt.get(dayKey(Date.now()))||0),'Today',''],[fmtDur(week),'This week',''],
    [fmtHrs(total),'All time',''],[String(all.length),all.length===1?'Session':'Sessions','']
  ].map(([v,l,c])=>`<div class="card"><b class="${c}">${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  // bars
  let cols=[];const today=dayStart(Date.now());
  if(range==='12w'){for(let i=11;i>=0;i--){const s=addDays(ws,-7*i);let v=0;for(let j=0;j<7;j++)v+=dt.get(dayKey(addDays(s,j)))||0;cols.push({v,l:i===0?'Now':new Date(s).toLocaleDateString([],{month:'numeric',day:'numeric'}),on:i===0})}}
  else{const n=+range;for(let i=n-1;i>=0;i--){const d=addDays(today,-i);const dd=new Date(d);cols.push({v:dt.get(dayKey(d))||0,l:n===7?dd.toLocaleDateString([],{weekday:'short'}):(i%5===0?String(dd.getDate()):''),on:i===0})}}
  const max=Math.max(...cols.map(c=>c.v),1);
  $('#bars').innerHTML=cols.map(c=>`<div><i class="${c.on?'on':''}" style="height:${Math.max(2,c.v/max*100)}%">${c.v&&(cols.length<=12||c.v===max)?`<em>${esc(fmtHrs(c.v))}</em>`:''}</i><small>${esc(c.l)}</small></div>`).join('');
  // calendar heatmap
  const w=$('#calwrap').clientWidth||320;const weeks=Math.max(10,Math.min(53,Math.floor((w-20)/17)));
  const startW=addDays(ws,-7*(weeks-1));const cells=[];let cmax=1;
  for(let i=0;i<weeks*7;i++){const d=addDays(startW,i);const v=d>today?-1:(dt.get(dayKey(d))||0);if(v>cmax)cmax=v;cells.push([d,v])}
  $('#cal').style.gridTemplateColumns=`repeat(${weeks},minmax(0,1fr))`;
  $('#cal').innerHTML=cells.map(([d,v])=>v<0?'<i style="visibility:hidden"></i>':`<i title="${esc(new Date(d).toLocaleDateString([],{month:'short',day:'numeric'}))}: ${esc(fmtDur(v))}" style="background:${heatColor(v,cmax)}"></i>`).join('');
  // hour x weekday
  const hm=Array.from({length:7},()=>Array(24).fill(0));
  for(const s of all)for(let [a,b] of segsOf(s)){while(a<b){const d=new Date(a);const nh=new Date(a);nh.setMinutes(60,0,0);const e=Math.min(b,nh.getTime());hm[(d.getDay()+6)%7][d.getHours()]+=e-a;a=e}}
  const hmax=Math.max(1,...hm.flat());const dn=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  let h='';for(let r=0;r<7;r++)for(let c=0;c<24;c++)h+=`<i title="${dn[r]} ${c}:00, ${esc(fmtDur(hm[r][c]))}" style="background:${heatColor(hm[r][c],hmax)}"></i>`;
  $('#hrs').innerHTML=h;
  $('#hlab').innerHTML=Array.from({length:24},(_,i)=>`<span>${i%6===0?(i===0?'12a':i===12?'12p':i<12?i+'a':(i-12)+'p'):''}</span>`).join('');
  renderActStats(all);
  // subjects
  const subs=Store.settings.subjects||[];
  const since=sRange==='all'?0:dayStart(Date.now())-(+sRange-1)*DAY;
  const lm=new Map();let stot=0;
  for(const s of all){if(s.start<since)continue;let k=s.subject;
    if(!k&&s.label){const m=subs.find(t=>t.toLowerCase()===s.label.trim().toLowerCase());if(m)k=m}
    k=k||'No subject';lm.set(k,(lm.get(k)||0)+s.focusMs);stot+=s.focusMs}
  const top=[...lm].sort((a,b)=>(a[0]==='No subject')-(b[0]==='No subject')||b[1]-a[1]).slice(0,12);const lmax=Math.max(1,...top.map(t=>t[1]));
  $('#lbls').innerHTML=top.length&&!(top.length===1&&top[0][0]==='No subject')?top.map(([k,v])=>`<div><span title="${esc(k)}">${esc(k)}</span><i style="width:${Math.max(3,v/lmax*100)}%"></i><em>${esc(fmtHrs(v))}${stot?', '+Math.round(v/stot*100)+'%':''}</em></div>`).join(''):`<p class="small">${top.length?'None of these sessions has a subject yet. ':''}Pick a subject when you start a session, or tap a session in History to set one.</p>`;
}
let sRange='all';
$('#subjTabs').onclick=e=>{const b=e.target.closest('button');if(!b)return;sRange=b.dataset.sr;for(const x of $$('#subjTabs button'))x.setAttribute('aria-pressed',x===b);renderStats()};
$('#rangeTabs').onclick=e=>{const b=e.target.closest('button');if(!b)return;range=b.dataset.r;for(const x of $$('#rangeTabs button'))x.setAttribute('aria-pressed',x===b);renderStats()};
new ResizeObserver(()=>{if(!$('#v-stats').hidden)renderStats()}).observe($('#calwrap'));

/* ---------- subjects ---------- */
function subjList(extra){const a=(Store.settings.subjects||[]).slice();if(extra&&!a.some(x=>x.toLowerCase()===extra.toLowerCase()))a.push(extra);return a}
function drawSubj(el,sel,del){
  if(!el||el.querySelector('input'))return;
  el.innerHTML=(del?subjList():subjList(sel)).map(t=>`<button class="chip${del?' del':''}" data-subj="${esc(t)}" aria-pressed="${!del&&t===sel}"${del?` aria-label="Remove ${esc(t)}"`:''}>${esc(t)}</button>`).join('')+'<button class="chip add" data-subjnew="1">+ New</button>';
}
function addSubject(t){t=String(t||'').trim().replace(/\s+/g,' ').slice(0,40);if(!t)return '';const a=subjList();const ex=a.find(x=>x.toLowerCase()===t.toLowerCase());if(ex)return ex;Store.setSettings({subjects:[...a,t]});return t}
function pickSubj(el,t){
  if(el.id==='subjPrefs'){if(t)Store.setSettings({subjects:subjList().filter(x=>x!==t)});drawSubj(el,'',true);return}
  if(el.id==='subjRow'){const v=t&&t!==Store.settings.subject?t:'';Store.setSettings({subject:v});drawSubj(el,v);return}
  if(el.id==='shSubj'&&cur){const s=cur,v=t&&t!==(s.subject||'')?t:'';s.subject=v;Store.save(s);drawSubj(el,v)}
}
for(const id of ['subjRow','shSubj','subjPrefs']){
  const el=$('#'+id);
  el.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.subjnew){
      const i=document.createElement('input');i.maxLength=40;i.placeholder='New subject';i.setAttribute('aria-label','New subject');i.autocomplete='off';
      b.replaceWith(i);i.focus();let done=false;
      const fin=ok=>{if(done)return;done=true;const t=ok?addSubject(i.value):'';i.remove();
        if(t&&id==='subjRow'&&Store.settings.subject!==t){Store.setSettings({subject:t})}
        if(t&&id==='shSubj'&&cur&&cur.subject!==t){cur.subject=t;Store.save(cur)}
        drawSubj(el,id==='subjRow'?Store.settings.subject:id==='shSubj'&&cur?cur.subject||'':'',id==='subjPrefs')};
      i.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();fin(true)}else if(ev.key==='Escape'){ev.stopPropagation();fin(false)}});
      i.addEventListener('blur',()=>fin(true));
      return;
    }
    if(b.dataset.subj!==undefined)pickSubj(el,b.dataset.subj);
  });
}

/* ---------- full-screen timelapse feed: swipe up for the next one, each plays by itself ---------- */
const Feed={urls:[],active:null,raf:0,
  open(startId){
    const list=Store.list().filter(s=>s.clip);if(!list.length){toast('No timelapses yet.');return}
    const sv=$('#shVid');if(sv&&!sv.paused)sv.pause();
    const f=$('#feed');
    f.innerHTML=list.map(s=>`<div class="fi" data-sid="${esc(s.id)}"><video playsinline muted loop preload="none"></video><div class="cap"><b>${esc(s.label||s.subject||'Focus session')}</b><span>${esc([s.label&&s.subject,fmtDay(s.start)+' '+fmtTime(s.start),fmtDur(s.focusMs)].filter(Boolean).join(', '))}</span></div><p class="fmsg" hidden></p><span class="fpz" hidden><svg width="30" height="30" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z"/></svg></span></div>`).join('');
    f.hidden=false;$('#feedX').hidden=false;$('#feedHint').hidden=list.length<2;document.documentElement.style.overflow='hidden';
    const startEl=startId&&/^[a-z0-9]{6,40}$/i.test(startId)?f.querySelector(`[data-sid="${startId}"]`):null;
    this.active=null;f.scrollTop=startEl?startEl.offsetTop:0;
    for(const el of f.children)el.querySelector('video').muted=true;
    f.onscroll=()=>{cancelAnimationFrame(this.raf);this.raf=requestAnimationFrame(()=>this.update())};
    requestAnimationFrame(()=>this.update());
    setTimeout(()=>{$('#feedHint').hidden=true},3500);
    $('#feedX').focus();
  },
  async load(el){
    if(el._p)return el._p;
    return el._p=(async()=>{
      const s=Store.sessions.get(el.dataset.sid),v=el.querySelector('video'),m=el.querySelector('.fmsg');
      const u=s&&s.clip?await Store.clipURL(s.clip):null;
      if(!u){m.textContent=s&&s.clip&&s.clip.kind==='gh'?(GH.on()?"Couldn't download this video right now. Check your internet.":'Turn on GitHub sync in Settings to watch this one here.'):'This video is saved on your other device.';m.hidden=false;return null}
      if($('#feed').hidden){if(u.startsWith('blob:'))URL.revokeObjectURL(u);return null}
      if(u.startsWith('blob:'))this.urls.push(u);
      v.muted=true;v.defaultMuted=true;v.src=u;v.onerror=()=>{m.textContent="This browser can't play this video.";m.hidden=false};
      return u;
    })();
  },
  update(){
    const f=$('#feed');if(f.hidden)return;
    const on=[...f.children].find(el=>this.isOn(el));if(!on||on===this.active)return;
    if(this.active)this.vis(this.active,false);
    this.active=on;this.vis(on,true);
  },
  async vis(el,on){
    const v=el.querySelector('video');
    if(!on){if(!v.paused)v.pause();return}
    el._paused=false;el.querySelector('.fpz').hidden=true;
    const u=await this.load(el);
    const nx=el.nextElementSibling;if(nx)this.load(nx);
    if(u&&!$('#feed').hidden&&this.active===el){try{v.currentTime=0}catch(e){}playSoon(v)}
  },
  isOn(el){const f=$('#feed'),r=el.getBoundingClientRect(),fr=f.getBoundingClientRect();const vis=Math.min(r.bottom,fr.bottom)-Math.max(r.top,fr.top);return vis>=Math.min(r.height,fr.height||r.height)*.5||!fr.height},
  close(){
    const f=$('#feed');if(f.hidden)return;
    f.onscroll=null;cancelAnimationFrame(this.raf);this.active=null;
    for(const v of f.querySelectorAll('video')){v.pause();v.removeAttribute('src');try{v.load()}catch(e){}}
    for(const u of this.urls)URL.revokeObjectURL(u);this.urls=[];
    f.innerHTML='';f.hidden=true;$('#feedX').hidden=true;$('#feedHint').hidden=true;document.documentElement.style.overflow='';
    const sv=$('#shVid');if(cur&&sv&&sv.src&&!$('#scrim').hidden)playSoon(sv);
  }
};
$('#feedX').onclick=()=>Feed.close();
$('#feed').addEventListener('click',e=>{const el=e.target.closest('.fi');if(!el)return;const v=el.querySelector('video');if(!v.src)return;
  if(v.paused){playSoon(v);el.querySelector('.fpz').hidden=true}else{v.pause();el.querySelector('.fpz').hidden=false}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#feed').hidden){e.stopImmediatePropagation();Feed.close()}},true);

/* ---------- history ---------- */
function renderHistory(){
  const list=Store.list();
  $('#watchBtn').hidden=!list.some(s=>s.clip);
  if(!list.length){$('#hist').innerHTML=`<div class="empty">${Store.mode==='connecting'?'Loading your sessions…':'No sessions yet. Start one from Focus.'}</div>`;return}
  const dt=dayTotals();let out='',lastDay='';
  for(const s of list){
    const k=dayKey(s.start);
    if(k!==lastDay){if(lastDay)out+='</div>';out+=`<div class="day"><h4><span>${esc(fmtDay(s.start))}</span><span>${list.filter(x=>dayKey(x.start)===k).length>1?esc(fmtDur(dt.get(k)||0)):''}</span></h4>`;lastDay=k}
    const th=s.thumb&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s.thumb)?`<img class="th" alt="" src="${s.thumb}">`:`<span class="th">${s.camera?ICON_CAM:ICON_CAMOFF}</span>`;
    out+=`<button class="item" data-sid="${esc(s.id)}">${th}<span class="m"><b>${esc(s.label||s.subject||'Focus session')}</b><small>${s.label&&s.subject?esc(s.subject)+', ':''}${actMost(s)?esc(MOST[actMost(s)].toLowerCase())+', ':''}${esc(fmtTime(s.start))}, ${esc(MODES[s.mode]||'Focus')}${s.clip?' · video':''}${s._local||(GH.on()&&(s._dirty||s._ghr!==GH.cfg.repo))?' · not synced yet':''}</small></span><span class="d">${esc(fmtDur(s.focusMs))}</span></button>`;
  }
  $('#hist').innerHTML=out+'</div>';
}
$('#watchBtn').onclick=()=>Feed.open();
$('#hist').onclick=e=>{const b=e.target.closest('[data-sid]');if(!b)return;const s=Store.sessions.get(b.dataset.sid);if(s)openSheet(s)};

/* ---------- settings ---------- */
async function renderPrefs(){
  drawSubj($('#subjPrefs'),'',true);
  const st=Store.settings;setVal('#dg',st.dailyGoal);setVal('#ls',st.lapseSec);$('#mirT').checked=!!st.mirror;$('#sndT').checked=!!st.sound;$('#darkT').checked=st.darkAuto!==false;$('#actT').checked=st.actCheck!==false;
  $('#sendAllRow').hidden=Store.inClaude();if(!Store.inClaude()){const n=[...Store.sessions.values()].filter(x=>!x.sent).length;$('#sendAllBtn').disabled=!n;$('#sendAllBtn').textContent=n?`Export ${n}`:Store.sessions.size?'All exported':'Nothing yet'}
  if(!Store.inClaude()){const on=GH.on(),b=$('#ghBtn');$('#ghRow').hidden=false;$('#ghEdit').hidden=!on;let t;
    if(!on){t='Save your sessions and videos to your private GitHub repo, so your phone and laptop both see them.';b.textContent='Set up'}
    else if(GH.state==='error'){t=GH.msg==='key'?"GitHub didn't accept your key. It may have expired. Tap Fix and paste a new one.":GH.msg==='write'?'Your key can read but not save. Make one with Contents set to Read and write, then tap Fix.':"Couldn't reach GitHub just now. Afterglow will try again.";b.textContent=GH.msg==='key'||GH.msg==='write'?'Fix':'Sync now'}
    else if(GH.state==='syncing'){t='Syncing with '+GH.cfg.repo+'…';b.textContent='Sync now'}
    else{t='On. Sessions and videos save to '+GH.cfg.repo+(GH.last?'. Last synced '+fmtTime(GH.last)+'.':'.');b.textContent='Sync now'}
    $('#ghInfo').textContent=t}
  $('#syncInfo').textContent=!Store.inClaude()&&GH.on()?'GitHub sync keeps your sessions, stats and videos the same on every device you set it up on.':Store.mode==='cloud'?'On. Sessions, stats and settings sync through your Claude account to every device you open this on.':Store.mode==='connecting'?'Connecting…':Store.inClaude()?'Not connected right now, so new sessions are kept on this device and will sync when it reconnects.':'Sessions stay on this device for now.';
  if(Store.assets){try{const {usage:u}=await Store.assets.list();$('#storeInfo').textContent=`${u.files} video${u.files===1?'':'s'}, ${(u.bytes/1048576).toFixed(1)} MB of ${(u.maxBytes/1048576/1024).toFixed(u.maxBytes>=1073741824?1:2)} GB used.`}catch(e){}}
  else $('#storeInfo').textContent=!Store.inClaude()&&GH.on()?'Videos save to your GitHub repo. Each one downloads the first time you open it on another device.':Store.mode==='cloud'?'Videos sync when the storage connects.':'Videos are kept on this device.';
  if(Store.inClaude()&&DEVICE==='laptop'){try{const dk=await window.claude.use('desktop');const st=dk&&dk.install?await dk.install.state():null;
    const b=$('#instBtn');$('#instRow').hidden=!(st==='available'||st==='installed');
    b.textContent=st==='installed'?'Open':'Install';b.onclick=async()=>{try{st==='installed'?await dk.install.open?.():await dk.install.request()}catch(e){toast("Couldn't install it from here.")}}}catch(e){}}
}

/* ---------- dark screen ---------- */
const Dark={on:false,last:Date.now(),moved:0,tipT:null,
  show(){
    if(!S||this.on)return;this.on=true;const d=$('#dark');d.hidden=false;toApp({type:'ag:dark',on:true});
    const tip=$('#darkTip');tip.style.opacity=1;clearTimeout(this.tipT);this.tipT=setTimeout(()=>tip.style.opacity=0,3000);
    this.move();this.tick();
    if(!wake){navigator.wakeLock?.request('screen').then(w=>wake=w).catch(()=>{})}
  },
  hide(){if(this.on){this.on=false;$('#dark').hidden=true;toApp({type:'ag:dark',on:false})}this.last=Date.now()},
  move(){const c=$('#darkClock');c.style.left=(25+Math.random()*50)+'%';c.style.top=(20+Math.random()*55)+'%';this.moved=Date.now()},
  tick(){
    if(this.on){if(!S){this.hide();return}$('#darkClock').textContent=$('#clock').textContent+(S.paused?' paused':'');if(Date.now()-this.moved>60000)this.move();return}
    if(S&&Store.settings.darkAuto!==false&&Date.now()-this.last>15000&&!$('#v-focus').hidden&&$('#scrim').hidden&&$('#dlg').hidden&&document.visibilityState==='visible')this.show();
  }
};
for(const ev of ['pointerdown','keydown','wheel','touchstart'])document.addEventListener(ev,e=>{
  if(Dark.on){e.preventDefault();e.stopPropagation();Dark.woke=Date.now();setTimeout(()=>Dark.hide(),250);return}
  if(Date.now()-(Dark.woke||0)<900&&ev!=='keydown'){e.preventDefault();e.stopPropagation();return}
  Dark.last=Date.now();
},{capture:true,passive:false});
document.addEventListener('click',e=>{if(Dark.on||Date.now()-(Dark.woke||0)<900){e.preventDefault();e.stopPropagation()}},true);
$('#darkBtn').onclick=()=>Dark.show();

/* ---------- activity check ---------- */
const ACT=[['study','Studying','#f0b45a'],['phone','On phone','#c9674a'],['eat','Eating','#e6bd82'],['goof','Off task','#7d8ea3'],['away','Away','#4a4744']];
const ACTK=Object.fromEntries(ACT.map(a=>[a[0],a]));
const MOST={study:'Mostly studying',phone:'Mostly on your phone',eat:'Mostly eating',goof:'Mostly off task',away:'Mostly away from the desk'};
let Smp=null,actBusy=false;
// outside Claude, the check runs through the student's own Claude server set up in the main app (Courses)
const parentSample=()=>{try{return window.parent!==window&&window.parent.AG&&window.parent.AG.sample?window.parent.AG.sample():null}catch(e){return null}};
const canCheck=()=>Store.inClaude();
async function getSample(){
  if(Smp)return Smp;
  if(!Store.inClaude())return null;
  try{const fn=await window.claude.use('sample');if(!fn)return null;const lim=await fn.limits().catch(()=>null);if(!lim||!lim.images||!lim.images.maxCount)return null;Smp=fn;return Smp}catch(e){return null}
}
async function contactSheet(fr,n=16){
  const pick=[];const k=Math.min(n,fr.length);for(let i=0;i<k;i++)pick.push(fr[Math.round(i*(fr.length-1)/Math.max(1,k-1))]);
  const bms=[];for(const f of pick){try{bms.push(await createImageBitmap(f.b))}catch(e){}}
  if(!bms.length)return null;
  const cols=Math.ceil(Math.sqrt(bms.length)),rows=Math.ceil(bms.length/cols);
  const tw=320,th=Math.round(tw*bms[0].height/bms[0].width);
  const c=document.createElement('canvas');c.width=cols*tw;c.height=rows*th;const x=c.getContext('2d');
  x.fillStyle='#000';x.fillRect(0,0,c.width,c.height);
  bms.forEach((b,i)=>{const cx=(i%cols)*tw,cy=Math.floor(i/cols)*th;x.drawImage(b,cx,cy,tw,th);
    x.fillStyle='#000';x.fillRect(cx,cy,34,26);x.fillStyle='#fff';x.font='bold 18px sans-serif';x.textBaseline='middle';x.fillText(String(i+1),cx+6,cy+13);
    x.strokeStyle='#000';x.lineWidth=2;x.strokeRect(cx,cy,tw,th);b.close&&b.close()});
  const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.8));
  return blob?{blob,count:bms.length}:null;
}
function actPrompt(n){
  return `This picture is a grid of ${n} numbered webcam snapshots (1 to ${n}, left to right, top to bottom). They were taken in order across one study session by the person's own focus timer app, with the camera pointed at them at their desk.
For each numbered snapshot, say what the person is doing, using exactly one of these words:
study: reading, writing, typing, or looking at notes, a book, a tablet or a computer screen
phone: holding, scrolling or looking at a phone
eat: eating or drinking anything
goof: anything else, like talking to someone, playing, messing around, stretching, staring away or sleeping
away: no person in the snapshot
If a snapshot is too dark or blurry to tell but a person is there, use study.
Reply with only a JSON array of ${n} of those words in snapshot order, for example ["study","study","phone"].`;
}
async function runActivity(s,fr,ready){
  if(actBusy)return false;const fn=await getSample();if(!fn){sheetButtons();return false}
  actBusy=true;sheetButtons();if(cur&&cur.id===s.id)$('#shAct').innerHTML='<p class="actnote">Checking what you were doing…</p>';
  try{
    if(!ready&&(!fr||fr.length<2)){const b=await Store.clipBlob(s.clip);if(!b)throw {code:'noclip'};fr=await framesFromFile(b,s.focusMs,null,32)}
    const sheet=ready||await contactSheet(fr,16);if(!sheet)throw {code:'noframes'};
    const out=await fn.json(actPrompt(sheet.count),{images:[sheet.blob],modelTier:'default'});
    const seq=Array.isArray(out)?out.map(v=>String(v).toLowerCase().trim()).map(v=>ACTK[v]?v:'goof').slice(0,sheet.count):[];
    if(seq.length<Math.min(4,sheet.count))throw {code:'invalid_json'};
    const live=Store.sessions.get(s.id)||s;live.activity={seq,at:Date.now()};s.activity=live.activity;await Store.save(live);
  }catch(e){
    const c=e&&e.code;
    if(c==='not_granted'||c==='sampling_disabled'||c==='not_declared'||c==='capability_disabled'||c==='capability_removed'||c==='images_unavailable'){Smp=null;toast('Activity check needs Claude to be allowed for this page.')}
    else if(c==='rate_limited')toast('Claude is busy right now. Try Check activity again later.');
    else if(c==='noclip')toast("This session's video isn't on this device.");
    else toast("Couldn't check activity this time. Your session is saved.");
  }
  actBusy=false;if(cur&&cur.id===s.id)renderAct(Store.sessions.get(s.id)||s);sheetButtons();
  return !!s.activity;
}
function actShares(seq){const c={};for(const k of seq)c[k]=(c[k]||0)+1;return ACT.filter(a=>c[a[0]]).map(([k,l,col])=>[k,l,col,c[k]/seq.length])}
const actSeq=s=>s&&s.activity&&Array.isArray(s.activity.seq)?s.activity.seq.filter(k=>ACTK[k]):[];
// the activity that took most of the session (ties go to studying, then the list order)
const actMost=s=>{const sh=actShares(actSeq(s));if(!sh.length)return '';return sh.slice().sort((a,b)=>b[3]-a[3]||(b[0]==='study')-(a[0]==='study'))[0][0]};
function renderAct(s){
  const el=$('#shAct');if(!el)return;
  if(actBusy&&!s.activity){el.innerHTML='<div class="actsum"><p class="actnote">Checking what you were doing…</p></div>';return}
  const seq=actSeq(s);
  if(!seq.length){el.innerHTML='';return}
  const sh=actShares(seq).sort((a,b)=>b[3]-a[3]);
  el.innerHTML=`<div class="actsum"><p class="most">${esc(MOST[actMost(s)])}</p><ul>${sh.map(([k,l,,f])=>`<li><span>${esc(l)}</span><b>${esc(fmtDur(s.focusMs*f))}</b></li>`).join('')}</ul></div>`;
}
$('#shCheck').onclick=()=>{const s=cur;if(s&&s.clip)runActivity(s,null)};
function renderActStats(all){
  const tot={};let n=0;
  for(const s of all){const seq=s.activity&&Array.isArray(s.activity.seq)?s.activity.seq.filter(k=>ACTK[k]):[];if(!seq.length)continue;n++;for(const [k,,,f] of actShares(seq))tot[k]=(tot[k]||0)+s.focusMs*f}
  const el=$('#actStats');
  if(!n){el.innerHTML='<p class="small">Film a session and Claude will tell you how much of it was studying, phone, eating, goofing off or away.</p>';return}
  const sum=Object.values(tot).reduce((a,b)=>a+b,0)||1;
  el.innerHTML=`<div class="act">${ACT.filter(a=>tot[a[0]]).map(([k,l,col])=>`<i style="background:${col};flex:${(tot[k]/sum).toFixed(4)}" title="${esc(l)}"></i>`).join('')}</div><div class="actk">${ACT.filter(a=>tot[a[0]]).map(([k,l,col])=>`<span><b style="background:${col}"></b>${esc(l)} ${Math.round(tot[k]/sum*100)}%, ${esc(tot[k]<HOUR?fmtDur(tot[k]):fmtHrs(tot[k]))}</span>`).join('')}</div><p class="small">From ${n} filmed session${n===1?'':'s'}.</p>`;
}
setTimeout(()=>{getSample().then(()=>{if(cur)sheetButtons()})},1500);
/* desktop app icon (only inside the installed Lockin window) */
setTimeout(async()=>{try{if(!Store.inClaude())return;const dk=await window.claude.use('desktop');if(!dk||!dk.app||!dk.app.dock)return;
  const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d');
  x.fillStyle='#f0b45a';x.beginPath();x.roundRect?x.roundRect(0,0,256,256,64):x.rect(0,0,256,256);x.fill();
  x.strokeStyle='#000';x.lineWidth=24;x.beginPath();x.arc(128,128,68,0,Math.PI*2);x.stroke();
  x.fillStyle='#000';x.beginPath();x.arc(128,128,27,0,Math.PI*2);x.fill();
  await dk.app.dock.setIcon(c.toDataURL('image/png'));
  dk.window&&dk.window.setOptions({backgroundColor:'#000000',width:480,height:860,minWidth:380,minHeight:600}).catch(()=>{});
}catch(e){}},800);

/* ---------- camera copy <-> synced Lockin ---------- */
const blobToDataURL=b=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsDataURL(b)});
function dataURLToBlob(u,want,max){
  const m=/^data:([a-z0-9]+\/[a-z0-9.+-]+)(?:;[a-z0-9=.+-]+)*;base64,([A-Za-z0-9+/=]+)$/i.exec(u||'');if(!m)return null;
  const type=m[1].toLowerCase();if(!want.includes(type))return null;
  if(m[2].length*0.75>max)return null;
  const bin=atob(m[2]);const a=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);
  return new Blob([a],{type});
}
const SESSION_KEYS=['id','topic','start','end','focusMs','mode','label','subject','segs','device','camera','goalMin','pomo','completed','thumb'];
async function exportSessions(list){
  const items=[];
  for(const s of list){
    const it={session:Object.fromEntries(SESSION_KEYS.map(k=>[k,s[k]??null]))};
    if(s.clip){const b=await Store.clipBlob(s.clip);if(b)it.clip=await blobToDataURL(b)}
    if(!s.sheet&&s.clip){try{const b=await Store.clipBlob(s.clip);if(b){const fr=await framesFromFile(b,s.focusMs,null,32);const g=await contactSheet(fr,16);if(g){s.sheet=await blobToDataURL(g.blob);s.sheetN=g.count}}}catch(e){}}
    if(s.sheet){it.sheet=s.sheet;it.sheetN=s.sheetN||16}
    items.push(it);
  }
  const blob=new Blob([JSON.stringify({app:'lockin',v:1,made:Date.now(),items})],{type:'application/json'});
  const d=new Date();await saveFile(blob,`afterglow-sessions-${dayKey(d)}-${pad(d.getHours())}${pad(d.getMinutes())}.json`);
  for(const s of list){s.sent=Date.now();await Store.save(s)}
  toast(list.length===1?'Saved. Now open Afterglow where you want it and import it from History.':`Saved ${list.length} sessions. Now open Afterglow where you want them and import from History.`);
}
$('#shSend').onclick=async()=>{const s=cur;if(!s)return;$('#shSend').disabled=true;try{await exportSessions([s])}catch(e){toast("Couldn't make the file.")}$('#shSend').disabled=false;sheetButtons()};
$('#sendAllBtn').onclick=async()=>{const list=[...Store.sessions.values()].filter(x=>!x.sent);if(!list.length)return;$('#sendAllBtn').disabled=true;try{await exportSessions(list)}catch(e){toast("Couldn't make the file.")}renderPrefs()};

const num=(v,a,b)=>typeof v==='number'&&isFinite(v)&&v>=a&&v<=b;
function cleanSession(x){
  if(!x||typeof x!=='object')return null;
  const now=Date.now(),yr=365*DAY;
  if(typeof x.id!=='string'||!/^[a-z0-9]{6,40}$/i.test(x.id))return null;
  if(!num(x.start,now-5*yr,now+DAY)||!num(x.end,x.start,now+DAY)||!num(x.focusMs,10000,x.end-x.start+1000))return null;
  const segs=Array.isArray(x.segs)?x.segs.filter(g=>Array.isArray(g)&&num(g[0],x.start-1000,x.end+1000)&&num(g[1],g[0],x.end+1000)).slice(0,500).map(g=>[g[0],g[1]]):[];
  const pomo=x.pomo&&typeof x.pomo==='object'&&['focus','brk','rounds','done'].every(k=>num(x.pomo[k],0,600))?{focus:x.pomo.focus,brk:x.pomo.brk,rounds:x.pomo.rounds,done:x.pomo.done}:null;
  return {id:x.id,topic:typeof x.topic==='string'?x.topic.slice(0,160):'',start:x.start,end:x.end,focusMs:x.focusMs,mode:MODES[x.mode]?x.mode:'stopwatch',label:typeof x.label==='string'?x.label.slice(0,60):'',subject:typeof x.subject==='string'?x.subject.trim().slice(0,40):'',place:typeof x.place==='string'?x.place.trim().slice(0,40):'',
    segs:segs.length?segs:[[x.end-x.focusMs,x.end]],device:['phone','laptop','tablet'].includes(x.device)?x.device:'phone',camera:x.camera===true,
    goalMin:num(x.goalMin,1,600)?x.goalMin:null,pomo,completed:x.completed===true,
    thumb:typeof x.thumb==='string'&&x.thumb.length<200000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(x.thumb)?x.thumb:null,clip:null,imported:true};
}
async function importFile(f){
  if(f.size>400*1048576){toast('That file is too big.');return}
  let data;try{data=JSON.parse(await f.text())}catch(e){toast("That isn't an Afterglow file.");return}
  if(!data||data.app!=='lockin'||!Array.isArray(data.items)){toast("That isn't an Afterglow file.");return}
  let added=0,dup=0,bad=0;const checks=[];
  toast('Importing…');
  for(const it of data.items.slice(0,500)){
    const s=cleanSession(it&&it.session);if(!s){bad++;continue}
    if(Store.sessions.has(s.id)){dup++;continue}
    const clip=dataURLToBlob(it.clip,['video/mp4','video/webm'],32*1048576);
    if(clip){try{s.clip=await Store.putClip(clip)}catch(e){}}
    const g=dataURLToBlob(it.sheet,['image/jpeg'],3*1048576);
    if(!Store.inClaude()&&g&&num(it.sheetN,1,16)&&typeof it.sheet==='string'){s.sheet=it.sheet;s.sheetN=Math.round(it.sheetN)}
    await Store.save(s);added++;
    if(g&&num(it.sheetN,1,16))checks.push([s,{blob:g,count:Math.round(it.sheetN)}]);
  }
  toast(added?`Added ${added} session${added===1?'':'s'}${dup?`, ${dup} already here`:''}.${GH.on()?' Uploading to GitHub now.':''}`:dup?'Those sessions are already here.':"Nothing in that file could be added.");
  if(Store.settings.actCheck!==false&&checks.length&&await getSample()){for(const [s,g] of checks.slice(0,10)){const ok=await runActivity(s,null,g);if(!ok&&!Smp)break}}
}
$('#impBtn').onclick=()=>$('#impFile').click();
$('#impFile').onchange=e=>{const f=e.target.files&&e.target.files[0];e.target.value='';if(f)importFile(f)};

/* ---------- together: school board and weekly challenges (server/growth.sql) ---------- */
const T=window.AGT;let schOrder='week';const tg={schools:null,groups:null,err:'',busy:false};
const allSessions=()=>[...Store.sessions.values()];
let pubT=0;Store.on(()=>{if(window.parent!==window||!T||!T.me())return;clearTimeout(pubT);pubT=setTimeout(()=>T.publish(allSessions()).catch(()=>{}),2000)});  // inside the main app, it publishes
const tgErr=e=>{const m=String(e&&e.message||'');return e&&e.status===404||/function|schema cache/i.test(m)?'setup':/no such group/.test(m)?"No challenge has that code. Check it with your friend.":/full/.test(m)?'That challenge is full (30 people).':/too many/.test(m)?"You're in as many challenges as you can be. Leave one first.":"Couldn't reach the board just now. Try again in a minute."};
async function loadTogether(){
  if(!T||!T.on||!T.me()){renderTogether();return}
  tg.busy=true;renderTogether();
  try{await T.publish(allSessions());const [s,g]=await Promise.all([T.schools(schOrder),T.groups()]);tg.schools=s||[];tg.groups=g||[];tg.err=''}
  catch(e){tg.err=tgErr(e)}
  tg.busy=false;renderTogether();
}
function rankRows(rows,meIdx){
  return `<ol class="rank">${rows.map((r,i)=>`<li class="${i===meIdx?'me':''}"><span class="n">${i+1}</span><span class="who"><b>${esc(r.name)}</b>${r.sub?`<small>${esc(r.sub)}</small>`:''}${r.hook?`<span class="hook">${esc(r.hook)}</span>`:''}</span><span class="h">${esc(fmtHrs(r.ms))}</span></li>`).join('')}</ol>`;
}
function schoolHtml(m){
  const sug=m.school||T.schoolFromEmail();
  const form=`<p class="small">Your checked hours add to your school's total.</p>
    <div class="ckadd" style="margin-top:10px"><input class="txt" id="schIn" list="schList" maxlength="60" placeholder="Search for your school" aria-label="Your school" autocomplete="off" value="${esc(sug)}"><button class="btn s ${m.school?'':'p'}" id="schSave" style="flex:none;padding:0 22px">Save</button></div>
    <datalist id="schList">${T.SCHOOLS.map(([n])=>`<option value="${esc(n)}">`).join('')}</datalist>`;
  let out=m.school&&!tg.editSchool?`<div class="mine"><b>${esc(m.school)}</b><button class="lnk" id="schEdit">Change</button></div>`:form;
  if(tg.err==='setup')return out+`<p class="note" style="text-align:left">The school board switches on once the database update is in.</p>`;
  out+=`<div class="tabs2" id="schTabs" style="margin-top:16px"><button class="chip" data-o="week" aria-pressed="${schOrder==='week'}">This week</button><button class="chip" data-o="all" aria-pressed="${schOrder==='all'}">All time</button></div>`;
  if(!tg.schools)return out+`<p class="small">${tg.busy?'Loading…':esc(tg.err||'')}</p>`;
  const key=schOrder==='all'?'total_ms':'week_ms',list=tg.schools.filter(r=>+r[key]>0).sort((a,b)=>b[key]-a[key]);
  if(!list.length)return out+`<p class="small">No school has checked hours ${schOrder==='week'?'this week':'yet'}. Yours could be first.</p>`;
  const mi=m.school?list.findIndex(r=>r.school.toLowerCase()===m.school.toLowerCase()):-1;
  const rows=list.map(r=>({name:r.school,sub:`${r.students} ${r.students===1?'student':'students'}`,ms:+r[key]}));
  let shown=rows.slice(0,10),html=rankRows(shown,mi<10?mi:-1);
  if(mi>=10)html+=`<p class="small" style="margin-top:10px">${esc(m.school)} is ${mi+1}th with ${esc(fmtHrs(rows[mi].ms))}.</p>`;
  return out+html;
}
function groupsHtml(){
  if(tg.err==='setup')return `<p class="note" style="text-align:left">Challenges switch on once the database update is in.</p>`;
  const by=new Map();for(const r of tg.groups||[]){if(!by.has(r.grp))by.set(r.grp,{code:r.grp,name:r.gname,forfeit:r.forfeit,mine:r.mine,people:[]});by.get(r.grp).people.push(r)}
  const mon=T.week();let out='';
  for(const g of by.values()){
    const ppl=g.people.slice().sort((a,b)=>b.week_ms-a.week_ms);
    const rows=ppl.map((p,i)=>({name:p.me?p.name+' (you)':p.name,ms:+p.week_ms,hook:ppl.length>1&&i===ppl.length-1&&ppl[0].week_ms>0?'On the hook so far':''}));
    const was=g.people.filter(p=>p.joined<mon),low=was.length>1?was.slice().sort((a,b)=>a.last_ms-b.last_ms)[0]:null;
    const last=low&&was.some(p=>p.last_ms>0)?`<p class="last">${low.me?`Last week you had the fewest hours. This one's on you: ${esc(g.forfeit)}.`:`Last week ${esc(low.name)} had the fewest hours, so ${esc(low.name)} ${esc(g.forfeit)}.`}</p>`:'';
    out+=`<div class="grp"><div class="gh"><b>${esc(g.name)}</b><button class="lnk" data-copy="${esc(g.code)}" aria-label="Copy the code ${esc(g.code)}">Code ${esc(g.code)}</button></div>
      <p class="rule">Fewest focus hours by Sunday night ${esc(g.forfeit)}.</p>${rankRows(rows,ppl.findIndex(p=>p.me))}${last}
      <div class="foot"><span>${ppl.length} ${ppl.length===1?'person so far. Send friends the code.':'people'}</span><button class="lnk" data-leave="${esc(g.code)}">Leave</button></div></div>`;
  }
  if(!by.size&&tg.groups)out+=`<p class="small">Start one or join a friend's. Each week, whoever studies least pays the forfeit you pick.</p>`;
  if(!tg.groups&&tg.busy)out+='<p class="small">Loading…</p>';
  return out+`<div class="tgform"><div class="ckadd"><input class="txt" id="gCode" maxlength="8" placeholder="A friend's challenge code" aria-label="A friend's challenge code" autocapitalize="characters" autocomplete="off"><button class="btn s" id="gJoin" style="flex:none;padding:0 22px">Join</button></div>
    <details class="brk" id="gNew"${tg.openNew?' open':''}><summary><b>Start a new challenge</b><span>You get a code to send</span></summary>
      <label class="flab" for="gName">Group name</label><input class="txt" id="gName" maxlength="40" placeholder="Floor 3 study crew" autocomplete="off">
      <label class="flab" for="gForfeit">Forfeit</label><input class="txt" id="gForfeit" maxlength="60" value="buys dinner" autocomplete="off">
      <div class="acts" style="margin-top:4px"><button class="btn s p" id="gMake">Start challenge</button></div></details>
    <p class="note" id="gErr" role="alert" style="text-align:left"></p></div>`;
}
function renderTogether(){
  const box=$('#tgBody');if(!box)return;
  if(box.contains(document.activeElement)&&/INPUT|SUMMARY/.test(document.activeElement.tagName))return;  // don't wipe what's being typed
  if(!T||!T.on){box.innerHTML='<p class="small">Challenges aren\'t switched on for this copy of Afterglow.</p>';return}
  const m=T.me();
  if(!m){
    box.innerHTML=`<h3>Join in</h3><p class="small">Choose a display name. Friends see it next to your focus hours, and never see your marks or videos.</p>
      <div class="ckadd" style="margin-top:12px"><input class="txt" id="tgName" maxlength="24" placeholder="Your name" aria-label="Your name" autocomplete="nickname"><button class="btn s p" id="tgJoin" style="flex:none;padding:0 22px">Join</button></div><p class="note" id="tgErr" role="alert" style="text-align:left"></p>`;
    $('#tgJoin').onclick=()=>{const n=$('#tgName').value.trim();if(!n){$('#tgErr').textContent='Type a name first.';return}T.join(n);$('#tgName').blur();loadTogether()};
    $('#tgName').onkeydown=e=>{if(e.key==='Enter')$('#tgJoin').click()};
    return;
  }
  box.innerHTML=`<h3>Weekly challenge</h3>${groupsHtml()}`;
  const se=$('#schSave');if(se)se.onclick=()=>{const v=$('#schIn').value.trim().replace(/\s+/g,' ');if(v&&(v.length<2||v.length>60)){toast('That school name is too short.');return}
    const hit=T.SCHOOLS.find(([n])=>n.toLowerCase()===v.toLowerCase());T.setMe({school:hit?hit[0]:v});tg.editSchool=false;$('#schIn').blur();loadTogether()};
  const si=$('#schIn');if(si)si.onkeydown=e=>{if(e.key==='Enter')$('#schSave').click()};
  const ed=$('#schEdit');if(ed)ed.onclick=()=>{tg.editSchool=true;renderTogether();$('#schIn')?.focus()};
  const tb=$('#schTabs');if(tb)tb.onclick=e=>{const b=e.target.closest('button');if(!b)return;schOrder=b.dataset.o;tg.schools=null;loadTogether()};
  box.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);toast('Code copied. Send it to your friends.')}catch(e){toast('The code is '+b.dataset.copy)}});
  box.querySelectorAll('[data-leave]').forEach(b=>b.onclick=async()=>{if(!await ask('Leave this challenge? You can join again with the code.','Leave'))return;try{await T.leave(b.dataset.leave)}catch(e){toast(tgErr(e))}loadTogether()});
  const err=t=>{const el=$('#gErr');if(el)el.textContent=t};
  const gn=$('#gNew');if(gn)gn.ontoggle=()=>{tg.openNew=gn.open};
  $('#gJoin').onclick=async()=>{const c=$('#gCode').value.trim().toUpperCase();if(!/^[A-Z0-9]{8}$/.test(c)){err('A challenge code is 8 letters and numbers.');return}
    $('#gJoin').disabled=true;try{await T.publish(allSessions());const n=await T.joinGroup(c);$('#gCode').value='';$('#gCode').blur();toast(`You joined ${n}.`);loadTogether()}catch(e){err(tgErr(e)==='setup'?'Challenges switch on once the database update is in.':tgErr(e))}$('#gJoin')&&($('#gJoin').disabled=false)};
  $('#gCode').onkeydown=e=>{if(e.key==='Enter')$('#gJoin').click()};
  $('#gMake').onclick=async()=>{const n=$('#gName').value.trim(),f=$('#gForfeit').value.trim();if(!n||!f){err('Give the group a name and a forfeit.');return}
    $('#gMake').disabled=true;try{await T.publish(allSessions());const code=await T.create(n,f);tg.openNew=false;document.activeElement?.blur();toast(`Started. Send friends the code ${code}.`);loadTogether()}catch(e){err(tgErr(e)==='setup'?'Challenges switch on once the database update is in.':tgErr(e))}$('#gMake')&&($('#gMake').disabled=false)};
}

/* ---------- Wrapped: a story-sized picture of the year ---------- */
const LVC=['#6f7f99','#c4604a','#d98a3d','#eccb6a','#f8e6b0','#fffaf0'];
function brightest(){
  // levels come from the main app's own model, so they match the Sky exactly
  try{const P=window.parent;if(P===window||typeof P.compute!=='function')return [];const st=ls.get('afterglow.v2');const out=[];
    for(const c of Object.values(st&&st.courses||{})){if(c.example)continue;const s=P.compute(c).st;for(const t of c.topics||[]){const x=s[t.id];if(x&&x.level)out.push({name:t.name,level:x.level,S:x.S})}}
    return out.sort((a,b)=>b.level-a.level||b.S-a.S).slice(0,3)}catch(e){return []}
}
function topicName(key){const i=String(key).lastIndexOf('|');const st=ls.get('afterglow.v2');const c=Object.values(st&&st.courses||{}).find(c=>c.title===key.slice(0,i));const t=c&&c.topics.find(t=>t.id===key.slice(i+1));return t?t.name:''}
function favTime(list){
  const parts=[[5,12,'mornings'],[12,17,'afternoons'],[17,21,'evenings']],m=new Map();
  for(const s of list)for(let [a,b] of segsOf(s))while(a<b){const nh=new Date(a);nh.setMinutes(60,0,0);const e=Math.min(b,nh.getTime()),d=new Date(a),h=d.getHours(),p=(parts.find(([x,y])=>h>=x&&h<y)||[0,0,'nights'])[2],k=d.toLocaleDateString('en-US',{weekday:'long'})+' '+p;m.set(k,(m.get(k)||0)+e-a);a=e}
  const top=[...m].sort((a,b)=>b[1]-a[1])[0];return top?top[0]:'';
}
const star4=(x,cx,cy,R,col)=>{const w=R*.24;x.fillStyle=col;x.beginPath();x.moveTo(cx,cy-R);x.lineTo(cx+w,cy-w);x.lineTo(cx+R,cy);x.lineTo(cx+w,cy+w);x.lineTo(cx,cy+R);x.lineTo(cx-w,cy+w);x.lineTo(cx-R,cy);x.lineTo(cx-w,cy-w);x.closePath();x.fill()};
async function makeWrapped(p){
  const W=1080,H=1920,c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
  const SER='"Instrument Serif",Georgia,serif',SAN='"Schibsted Grotesk",system-ui,sans-serif';
  try{await Promise.all([document.fonts.load(`300px ${SER}`),document.fonts.load(`500 40px ${SAN}`),document.fonts.load(`400 30px ${SAN}`)])}catch(e){}
  const now=Date.now(),yr=new Date().getFullYear();
  const from=p==='year'?new Date(yr,0,1).getTime():p==='30'?addDays(dayStart(now),-29):0;
  const list=[...Store.sessions.values()].filter(s=>s.end>=from);
  const dt=new Map();for(const s of list)for(let [a,b] of segsOf(s)){a=Math.max(a,from);while(a<b){const e=Math.min(b,addDays(dayStart(a),1)),k=dayKey(a);dt.set(k,(dt.get(k)||0)+e-a);a=e}}
  const total=[...dt.values()].reduce((a,b)=>a+b,0),daysOn=[...dt.values()].filter(v=>v>=MIN).length,best=streaks(dt).best;
  // background: the app's warm graphite with a little star dust
  x.fillStyle='#141312';x.fillRect(0,0,W,H);
  let sd=yr*7+(p==='30'?3:p==='all'?5:1);const rnd=()=>(sd=(sd*16807+1)%2147483647)/2147483647;
  for(let i=0;i<240;i++){x.globalAlpha=.08+rnd()*.32;x.fillStyle='#ddd6cc';x.beginPath();x.arc(rnd()*W,rnd()*H,.6+rnd()*1.3,0,7);x.fill()}x.globalAlpha=1;
  const L=96,Rt=W-96;x.textBaseline='alphabetic';
  // header
  star4(x,L+22,122,24,'#f0b45a');x.fillStyle='#f2eee8';x.font=`500 38px ${SAN}`;x.textAlign='left';x.fillText('Afterglow',L+62,136);
  x.fillStyle='#b9b3aa';x.font=`400 34px ${SAN}`;x.textAlign='right';x.fillText('Wrapped',Rt,136);x.textAlign='left';
  // title and hero number
  x.fillStyle='#f2eee8';x.font=`96px ${SER}`;x.fillText(p==='year'?`Your ${yr}`:p==='30'?'Your last 30 days':'Your time so far',L,310);
  const h=total/HOUR,big=h>=1?(h>=10?String(Math.round(h)):h.toFixed(1).replace(/\.0$/,'')):String(Math.round(total/MIN));
  x.fillStyle='#f0b45a';x.font=`300px ${SER}`;x.fillText(big,L-8,600);
  x.fillStyle='#b9b3aa';x.font=`400 40px ${SAN}`;x.fillText(h>=1?(big==='1'?'hour focused':'hours focused'):'minutes focused',L,670);
  // one dot per day, brighter with more focus; days over two hours become stars
  const gy=790,cells=[];let rows,cols,lab=[];
  if(p==='30'){rows=3;cols=10;for(let i=0;i<30;i++)cells.push({r:Math.floor(i/10),c:i%10,t:addDays(dayStart(now),i-29)})}
  else{rows=12;cols=31;const y0=yr,m0=p==='year'?0:new Date().getMonth()-11;  // all time shows the last 12 months
    for(let r=0;r<12;r++){const d0=new Date(y0,m0+r,1);lab.push(d0.toLocaleDateString('en-US',{month:'narrow'}));const n=new Date(d0.getFullYear(),d0.getMonth()+1,0).getDate();for(let d=1;d<=n;d++)cells.push({r,c:d-1,t:new Date(d0.getFullYear(),d0.getMonth(),d).getTime()})}}
  const gx0=p==='30'?L+20:L+56,gx1=Rt-12,sx=(gx1-gx0)/(cols-1),sy=p==='30'?120:34,base=p==='30'?7:3.2;
  const vmax=Math.max(HOUR,...dt.values());
  x.font=`400 24px ${SAN}`;x.fillStyle='#8f8a83';lab.forEach((t,r)=>x.fillText(t,L,gy+r*sy+8));
  for(const q of cells){const cx=gx0+q.c*sx,cy=gy+q.r*sy,v=q.t>now?-1:(dt.get(dayKey(q.t))||0);
    if(v<MIN){x.globalAlpha=v<0?.25:.6;x.fillStyle='#3a3633';x.beginPath();x.arc(cx,cy,base*.8,0,7);x.fill();x.globalAlpha=1;continue}
    const f=Math.min(1,v/vmax);x.globalAlpha=.5+.5*f;
    if(v>=2*HOUR)star4(x,cx,cy,base*(2.6+f*1.4),'#f0b45a');else{x.fillStyle='#f0b45a';x.beginPath();x.arc(cx,cy,base*(1+f*.6),0,7);x.fill()}x.globalAlpha=1}
  // facts
  // shrink a line to fit its column, then cut it short if it still doesn't
  const fit=(t,max,size,face=SER,wt='',least=.6)=>{let s=size;const set=()=>{x.font=`${wt} ${s}px ${face}`.trim()};set();while(x.measureText(t).width>max&&s>size*least){s-=2;set()}
    if(x.measureText(t).width<=max)return t;let o=t;while(x.measureText(o+'…').width>max&&o.length>3)o=o.slice(0,-1);return o.trimEnd()+'…'};
  const spots=new Map();for(const s of list)if(s.place)spots.set(s.place,(spots.get(s.place)||0)+s.focusMs);const spot=[...spots].sort((a,b)=>b[1]-a[1])[0];
  const longest=list.reduce((a,s)=>Math.max(a,s.focusMs),0);
  const facts=[['Days studied',String(daysOn)],['Best streak',best+(best===1?' day':' days')],['Favourite time',favTime(list)||'Not yet'],spot?['Favourite spot',spot[0]]:['Longest session',longest?fmtDur(longest):'Not yet']];
  const fy=gy+rows*sy+(p==='30'?40:70),colW=(Rt-L)/2;
  facts.forEach(([k,v],i)=>{const fx=L+(i%2)*colW,yy=fy+Math.floor(i/2)*170;x.fillStyle='#b9b3aa';x.font=`400 30px ${SAN}`;x.fillText(k,fx,yy);x.fillStyle='#f2eee8';const t=fit(v,colW-40,64);x.fillText(t,fx,yy+72)});
  // what the time went to, and the brightest stars from the Sky
  const subj=new Map();for(const s of list){const k=s.subject||(s.topic&&topicName(s.topic))||s.label||'';if(k)subj.set(k,(subj.get(k)||0)+s.focusMs)}
  const top=[...subj].sort((a,b)=>b[1]-a[1]).slice(0,3),stars=brightest(),ly=fy+370;
  const listAt=(fx,w,title,items)=>{x.fillStyle='#b9b3aa';x.font=`400 30px ${SAN}`;x.fillText(title,fx,ly);
    items.forEach((it,i)=>{const yy=ly+64+i*58;let tx=fx;if(it.level){if(it.level>=4)star4(x,fx+14,yy-12,16,LVC[it.level]);else{x.fillStyle=LVC[it.level];x.beginPath();x.arc(fx+14,yy-12,8,0,7);x.fill()}tx=fx+42}
      x.fillStyle='#f2eee8';const nm=fit(it.name,w-(tx-fx)-(it.ms?130:30),36,SAN,'400',1);x.fillText(nm,tx,yy);
      if(it.ms){x.fillStyle='#b9b3aa';x.font=`400 34px ${SAN}`;x.textAlign='right';x.fillText(fmtHrs(it.ms),fx+w-30,yy);x.textAlign='left'}})};
  if(top.length)listAt(L,stars.length?colW:Rt-L,'Most time on',top.map(([name,ms])=>({name,ms})));
  if(stars.length)listAt(top.length?L+colW:L,top.length?colW:Rt-L,'Brightest stars',stars);
  return await new Promise(r=>c.toBlob(r,'image/png'));
}
let wrapP='year',wrapBlob=null,wrapURL=null,wrapN=0;
async function drawWrapped(){
  const n=++wrapN,b=await makeWrapped(wrapP);if(n!==wrapN||!b)return;
  wrapBlob=b;if(wrapURL)URL.revokeObjectURL(wrapURL);wrapURL=URL.createObjectURL(b);
  const img=$('#wrapImg');img.src=wrapURL;img.alt=`Afterglow Wrapped: ${$('#wrapTabs [aria-pressed=true]').textContent}`;
  const f=new File([b],'afterglow-wrapped.png',{type:'image/png'});$('#wrapShare').hidden=!(navigator.canShare&&navigator.canShare({files:[f]}));
}
$('#wrapName').textContent=`Your ${new Date().getFullYear()}, wrapped`;
$('#wrapBtn').onclick=()=>{$('#wrapScrim').hidden=false;drawWrapped();setTimeout(()=>$('#wrapSave').focus(),50)};
$('#wrapTabs').onclick=e=>{const b=e.target.closest('button');if(!b)return;wrapP=b.dataset.p;for(const x of $$('#wrapTabs button'))x.setAttribute('aria-pressed',x===b);drawWrapped()};
$('#wrapSave').onclick=()=>{if(wrapBlob)saveFile(wrapBlob,`afterglow-wrapped-${wrapP==='year'?new Date().getFullYear():dayKey(Date.now())}.png`)};
$('#wrapShare').onclick=async()=>{if(!wrapBlob)return;try{await navigator.share({files:[new File([wrapBlob],'afterglow-wrapped.png',{type:'image/png'})],title:'My Afterglow Wrapped'})}catch(e){}};
const closeWrap=()=>{$('#wrapScrim').hidden=true};
$('#wrapClose').onclick=closeWrap;$('#wrapScrim').onclick=e=>{if(e.target.id==='wrapScrim')closeWrap()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#wrapScrim').hidden)closeWrap()});
$('#tipsBtn').onclick=()=>{window.AGHint&&AGHint.replay();toast('Tips will show again.');location.replace('#focus');route()};
// first-run tips on this page, one at a time
function focusTips(v){
  const H=window.AGHint;if(!H||!$('#scrim').hidden||!$('#pre').hidden)return;
  if(v==='focus'&&!S){
    if(Store.sessions.size)H.show('f-together',$('nav.tb a[data-v=together]'),'Put your hours toward your school, or start a weekly challenge with friends.');return}
  if(v==='stats'&&Store.sessions.size)H.show('f-wrap',$('#wrapBtn'),'Your year as one picture you can save or share.');
}

/* ---------- routing + render ---------- */
const VIEWS=['focus','history','stats','together','prefs'];
function route(){
  const v=VIEWS.includes(location.hash.slice(1))?location.hash.slice(1):'focus';
  for(const x of VIEWS)$('#v-'+x).hidden=x!==v;
  for(const a of $$('nav.tb a'))a.toggleAttribute('aria-current',a.dataset.v===v),a.dataset.v===v&&a.setAttribute('aria-current','page');
  render();
  if(v==='together')loadTogether();
}
window.addEventListener('hashchange',route);
function render(){
  const p=$('#pill'),gon=GH.on();p.className='pill '+(Store.mode==='cloud'||(gon&&GH.state!=='error')?'ok':(Store.mode==='local'&&Store.inClaude())||(gon&&GH.state==='error')?'warn':'');
  p.lastElementChild.textContent=Store.mode==='cloud'?'Synced':Store.mode==='connecting'?'Connecting':Store.inClaude()?'Offline':gon?(GH.state==='error'?'Sync problem':GH.state==='syncing'?'Syncing':'Synced'):'This device';
  if(!$('#v-focus').hidden){if(!S)renderFocus();else drawClock();checkRecover();const t=todayMs(),g=Store.settings.dailyGoal*MIN;$('#todayBar').style.width=Math.min(100,g?t/g*100:0)+'%';$('#todayTxt').textContent=`Today ${fmtDur(t)}`}
  $('#impRow').hidden=false;$('#impBtn').hidden=false;$('#impBtn').textContent=Store.inClaude()?'Import sessions':'Import from file';
  if(!$('#v-history').hidden)renderHistory();
  if(!$('#v-stats').hidden)renderStats();
  if(!$('#v-prefs').hidden)renderPrefs();
  if(!$('#v-together').hidden)renderTogether();
  checkRows();
  const v=VIEWS.find(x=>!$('#v-'+x).hidden);setTimeout(()=>focusTips(v),300);
}
function openGH(){$('#ghRepo').value=GH.cfg?GH.cfg.repo:'';$('#ghKey').value='';$('#ghErr').hidden=true;$('#ghOff').hidden=!GH.on();$('#ghDlg').hidden=false;setTimeout(()=>$('#ghKey').focus(),50)}
$('#ghBtn').onclick=()=>{if(!GH.on()||(GH.state==='error'&&GH.msg!=='net'))openGH();else{GH.sync();toast('Syncing with GitHub…')}};
$('#ghEdit').onclick=openGH;
$('#ghCancel').onclick=()=>{$('#ghKey').value='';$('#ghDlg').hidden=true};
$('#ghGo').onclick=async()=>{const b=$('#ghGo');b.disabled=true;b.textContent='Checking…';let err;try{err=await GH.connect($('#ghRepo').value,$('#ghKey').value)}catch(e){err='Something went wrong. Try again.'}b.disabled=false;b.textContent='Connect';
  if(err){$('#ghErr').textContent=err;$('#ghErr').hidden=false;return}
  $('#ghKey').value='';$('#ghDlg').hidden=true;toast('GitHub sync is on. Your sessions and videos are uploading.')};
$('#ghOff').onclick=async()=>{$('#ghDlg').hidden=true;if(!await ask('Turn off GitHub sync on this device? Your sessions stay here and in your repo, and this device forgets the key.','Turn off'))return;GH.disconnect();toast('GitHub sync is off on this device.')};
$('#stageOff').addEventListener('click',e=>{if(e.target.closest('#camRetry')){Cam.retry()}});
const toApp=m=>{if(window.parent!==window)window.parent.postMessage(m,location.origin)};
let sv=0;Store.on(()=>{clearTimeout(sv);sv=setTimeout(()=>toApp({type:'ag:saved'}),800)});
const drawTopic=()=>{$('#agRow').hidden=!agTopic;$('#agName').textContent=agTopic?agTopic.name:''};
window.agSetTopic=t=>{if(S){if(t)toast('Finish this session before changing its topic.');return}agTopic=t||null;drawTopic()};
window.agBusy=()=>!!S||building||!$('#scrim').hidden||!!mindEnd;
window.agShow=()=>Dark.hide();
window.agSaving=()=>!S&&building;
window.agLeave=()=>{if(!$('#dlg').hidden)$('#dlgNo').click();$('#ghDlg').hidden=true;if(!$('#feed').hidden)$('#feedX').click();if(!$('#scrim').hidden&&!building)closeSheet()};
$('#agClear').onclick=()=>{agTopic=null;drawTopic()};
if(window.parent!==window){document.documentElement.classList.add('in-ag');$('.app').prepend($('nav.tb'))}
$('#shQuiz').onclick=()=>{const s=cur;if(!s||!s.topic||building){if(building)toast('Hang on, the video is still being made.');return}closeSheet();toApp({type:'ag:check',topic:s.topic})};
for(const a of $$('nav.tb a'))a.addEventListener('click',e=>{e.preventDefault();location.replace('#'+a.dataset.v);route()});
// the camera check only runs inside Claude
function checkRows(){const on=canCheck();$('#actT').closest('.row').hidden=!on;const h=[...$$('#v-stats h3')].find(x=>x.textContent==='What you were doing');if(h){h.hidden=!on;$('#actStats').hidden=!on}}
checkRows();
let rq=0;Store.on(()=>{cancelAnimationFrame(rq);rq=requestAnimationFrame(render)});
setInterval(()=>{if(S&&!$('#v-focus').hidden){const t=todayMs(),g=Store.settings.dailyGoal*MIN;$('#todayBar').style.width=Math.min(100,g?t/g*100:0)+'%';$('#todayTxt').textContent=`Today ${fmtDur(t)}`}},5000);
route();
Store.init();
window.__lockin={IDB,GH,importFile,exportSessions,cleanSession,Store,get S(){return S},get frames(){return frames},renderLapse,framesFromFile,makeSticker,endSession};
}

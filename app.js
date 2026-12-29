import {URL_,KEY} from './config.js';
import {FIG,fig} from './fig.js';
import {shrink,shrinkPhoto,thumb,MAX_SECONDS} from './video.js';

// Refuse to run inside another site's frame.
if(window.top!==window.self){document.documentElement.innerHTML='';throw Error('Framing is not allowed')}

const sb=window.supabase.createClient(URL_,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
const $=q=>document.querySelector(q),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';');
const ls={get(k){try{return JSON.parse(localStorage.getItem(k))}catch{return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}},del(k){try{localStorage.removeItem(k)}catch{}}};
const uid=()=>crypto.randomUUID(),now=()=>new Date().toISOString();

/* ---------- data ---------- */
const TABLES={profiles:'created_at',exercises:'name',workouts:'created_at',sessions:'finished_at',checkins:'created_at',messages:'created_at',measurements:'created_at',photos:'created_at',reflections:'month',bookings:'starts_at',lessons:'created_at',settings:null,activity:'at'};
const NEWEST=['sessions','checkins','messages','measurements','photos','reflections','bookings','activity'];
let D=null,me=null,offline=false,queue=[],ses=null;
const kD=()=>'bbe:data:'+me.id,kQ=()=>'bbe:queue:'+me.id,kS=()=>'bbe:session:'+me.id;
async function run(p){const {data,error}=await p;if(error)throw error;return data}
// These lists hold the newest rows of each client, so one busy client can't push out the others.
const RECENT=['sessions','checkins','messages','measurements','photos','bookings'];
async function fetchTable(t){
 const o=TABLES[t],src=RECENT.includes(t)?'recent_'+t:t,all=[];
 for(let i=0;i<20;i++){let q=sb.from(src).select('*');if(o)q=q.order(o,{ascending:!NEWEST.includes(t)});if(RECENT.includes(t))q=q.order('id');const r=await run(q.range(i*1000,i*1000+999));all.push(...r);if(r.length<1000||!RECENT.includes(t))break}
 return NEWEST.includes(t)?all.reverse():all}
async function load(){
 try{const k=Object.keys(TABLES),r=await Promise.allSettled(k.map(fetchTable)),bad=k.filter((t,i)=>r[i].status=='rejected');
  if(bad.includes('profiles')||bad.length>3)throw r.find(x=>x.status=='rejected').reason;
  // One list failing must not stop the whole app: use its last saved copy.
  const old=ls.get(kD())||{};D=Object.fromEntries(k.map((t,i)=>[t,bad.includes(t)?old[t]||[]:r[i].value]));offline=false;ls.set(kD(),D);if(bad.length)setTimeout(()=>say("Some things didn't load. Pull up the app again in a minute."),300)}
 catch(e){D=ls.get(kD());offline=true;if(!D)throw e}
 merge();
}
// A broken workout record must never stop a page from opening.
const okLog=l=>Array.isArray(l)&&l.every(x=>x&&typeof x.name=='string'&&/^[0-9a-f-]{36}$/.test(x.ex)&&Array.isArray(x.sets)&&x.sets.every(s=>s&&typeof s=='object'));
const merge=()=>{D.sessions=D.sessions.filter(s=>okLog(s.log));for(const s of queue)if(!D.sessions.some(x=>x.id==s.id))D.sessions.push(s)};
async function refresh(...t){const r=await Promise.all(t.map(fetchTable));t.forEach((x,i)=>D[x]=r[i]);merge();ls.set(kD(),D)}
async function flush(){let bad;for(const s of [...queue]){const {error}=await sb.from('sessions').upsert(s,{onConflict:'id',ignoreDuplicates:true});if(error){if(error.code=='23503'&&s.workout_id){s.workout_id=null;ls.set(kQ(),queue);return flush()}bad=error;continue}queue=queue.filter(x=>x.id!=s.id);ls.set(kQ(),queue)}if(bad)throw bad}
async function access(body){
 const {data,error}=await sb.functions.invoke('access',{body});
 if(error){let m='No connection. Please try again.';try{m=(await error.context.json()).error||m}catch{}throw Error(m)}return data}

const coach=()=>me?.role=='coach',ex=id=>D.exercises.find(e=>e.id==id),live=()=>D.exercises.filter(e=>!e.archived);
const clients=()=>D.profiles.filter(p=>p.role=='client'),who=id=>D.profiles.find(p=>p.id==id),set=()=>D.settings[0]||{};
const of=(t,c)=>D[t].filter(x=>x.client_id==c),first=n=>(n||'').split(' ')[0];

/* ---------- helpers ---------- */
const day=(t,o={weekday:'short',day:'numeric',month:'short'})=>new Date(t).toLocaleDateString('en-GB',o),same=(a,b)=>new Date(a).toDateString()==new Date(b).toDateString();
const when=t=>day(t,{weekday:'long',day:'numeric',month:'long'})+', '+new Date(t).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
const say=x=>{const t=$('#toast');t.textContent=x;t.hidden=false;clearTimeout(say.t);say.t=setTimeout(()=>t.hidden=true,3600)};
const DN=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],OD=[1,2,3,4,5,6,0];
const pr=i=>`${i.sets} ${i.sets==1?'set':'sets'} of ${i.reps}${i.weight?`, ${i.weight} lb`:''}`;
const items=w=>(w.items||[]).filter(i=>ex(i.ex));
const pic=(e,t=1)=>e.video_path&&e.thumb_path?`<img data-file="videos/${esc(e.thumb_path)}" alt="">`:FIG[e.fig]&&!e.video_path?`<svg class="fig" viewBox="0 -18 240 190" aria-hidden="true">${fig(FIG[e.fig],t)}</svg>`:`<span class="none">${e.video_path?'Video':'No demo yet'}</span>`;
const heroPic=e=>e.video_path?e.thumb_path?`<div class="still">${pic(e)}</div>`:'':FIG[e.fig]?pic(e,.85):'';
const row=(e,sub,go='ex-'+e.id)=>`<button class="row" data-go="${go}"><span class="pic">${pic(e)}</span><span><b>${esc(e.name)}</b><span class="sub">${esc(sub)}</span></span><span class="gold" aria-hidden="true">›</span></button>`;
const demo=(e,h)=>e.video_path?`<div class="stage"><video class="vid" data-file="videos/${esc(e.video_path)}" ${e.thumb_path?`data-poster="videos/${esc(e.thumb_path)}"`:''} controls playsinline loop preload="metadata" aria-label="${esc(e.name)} demo"></video></div>`:FIG[e.fig]?`<div class="stage"><svg class="fig" id="demo" data-fig="${esc(e.fig)}" viewBox="0 -18 240 190" role="img" aria-label="Moving demonstration, working area in gold" ${h?`style="height:${h}px"`:''}></svg>${h?'':`<div class="scrub"><button data-a="play" id="play">${playing?'Pause':'Play'}</button><input type="range" id="scrub" min="0" max="100" value="0" aria-label="Move through the exercise"></div>`}</div>`:`<div class="stage" style="height:120px"><span class="none">No demo yet</span></div>`;
const list=(a,t='ul')=>`<${t}>${a.map(x=>`<li>${esc(x)}</li>`).join('')}</${t}>`;
const field=(id,l,v='',a='')=>`<label for="${id}">${l}</label><input id="${id}" type="text" value="${esc(v)}" ${a}>`;
const area=(id,l,v='',a='')=>`<label for="${id}">${l}</label><textarea id="${id}" ${a}>${esc(v)}</textarea>`;
const val=id=>$('#'+id).value.trim(),lines=id=>val(id).split('\n').map(x=>x.trim()).filter(Boolean);
const waLink=(n,t)=>`https://wa.me/${n||''}?text=${encodeURIComponent(t)}`;
const base=()=>location.origin+location.pathname;
let half=false,two=false,enr=null,wait=null;
let playing=!matchMedia('(prefers-reduced-motion:reduce)').matches,q='',cat='All',lift='',dr={e:3,s:3,b:3},P=null,made=null,rest=0,restT,raf,video=null,install=null,dirty={},busy=false;
const clock=()=>`${rest/60|0}:${String(rest%60).padStart(2,'0')}`;
const urls={};
async function hydrate(){
 const els=[...document.querySelectorAll('[data-file]')],need={};
 for(const f of els.flatMap(el=>[el.dataset.file,el.dataset.poster]).filter(Boolean)){if(!(urls[f]?.t>Date.now())){const i=f.indexOf('/');(need[f.slice(0,i)]??=new Set).add(f.slice(i+1))}}
 for(const b in need){const {data}=await sb.storage.from(b).createSignedUrls([...need[b]],3600);for(const x of data||[])if(x.signedUrl)urls[b+'/'+x.path]={u:x.signedUrl,t:Date.now()+3e6}}
 for(const el of els){const u=urls[el.dataset.file]?.u,ps=urls[el.dataset.poster]?.u;if(ps&&!el.poster)el.poster=ps;if(u&&el.isConnected&&!el.src)el.src=u+(el.tagName=='VIDEO'?'#t=0.1':'')}
}

/* ---------- shared pieces ---------- */
const thread=c=>{const m=of('messages',c);return`${m.length?m.slice(-60).map(x=>`<div class="msg ${x.sender_id==me.id?'me':''}">${esc(x.body)}<small>${x.sender_id==me.id?'You':esc(first(who(x.sender_id)?.name)||'Coach')}, ${day(x.created_at)}</small></div>`).join(''):`<p class="sub">No messages yet.</p>`}<form id="fmsg" data-c="${c}" style="display:grid;grid-template-columns:1fr 78px;gap:8px;margin-top:12px"><input type="text" id="mt" maxlength="4000" aria-label="Message" placeholder="Write a message" autocomplete="off"><button class="btn" style="min-height:48px;padding:0">Send</button></form>`};
const lifts=c=>{const m={};for(const s of of('sessions',c))for(const l of s.log){const w=Math.max(0,...l.sets.map(x=>+x.w||0));if(w)(m[l.ex]??={n:ex(l.ex)?.name||l.name,p:[]}).p.push({t:s.finished_at,w})}return m};
function chart(c){
 const m=lifts(c),k=Object.keys(m);if(!k.length)return`<p class="sub">Weights show here after the first workout logged with weight.</p>`;
 if(!m[lift])lift=k.sort((a,b)=>m[b].p.length-m[a].p.length)[0];
 const h=m[lift].p.slice(-7),v=h.map(x=>x.w),mx=Math.max(...v)*1.25,x=i=>h.length<2?180:28+i*304/(h.length-1),y=n=>140-n/mx*112;
 return`<label for="lift" style="margin-top:0">Exercise</label><select id="lift">${k.map(i=>`<option value="${esc(i)}" ${i==lift?'selected':''}>${esc(m[i].n)}</option>`).join('')}</select><svg viewBox="0 0 360 172" style="width:100%;display:block" role="img" aria-label="Heaviest set per session: ${v.join(', ')} pounds"><path d="M24 140H336" stroke="#56524a"/><path d="M${v.map((n,i)=>x(i)+' '+y(n)).join('L')}" fill="none" stroke="#B89A57" stroke-width="3"/>${v.map((n,i)=>`<circle cx="${x(i)}" cy="${y(n)}" r="5" fill="#EAE5DA"/><text x="${x(i)}" y="${y(n)-12}" text-anchor="middle" fill="#EAE5DA" font-size="14" font-weight="600">${n}</text>${i==0||i==v.length-1?`<text x="${x(i)}" y="162" text-anchor="middle" fill="#b3ada1" font-size="13">${day(h[i].t,{day:'numeric',month:'short'})}</text>`:''}`).join('')}</svg><p class="sub">Heaviest set each session, in pounds.</p>`}
const setsOf=s=>s.log.reduce((a,l)=>a+l.sets.length,0);
const history=c=>{const h=of('sessions',c).slice(-30).reverse();return h.length?h.map(s=>`<details class="line" style="display:block"><summary><b>${esc(s.name)}</b>, ${day(s.finished_at)}${queue.some(x=>x.id==s.id)?' (waiting to send)':''}</summary>${s.log.map(l=>`<p style="margin:8px 0 0"><b>${esc(l.name)}</b><br><span class="sub">${l.sets.map(x=>`${+x.w?x.w+' lb × ':''}${x.r}`).map(esc).join(', ')}</span></p>`).join('')}</details>`).join(''):`<p class="sub">No workouts logged yet.</p>`};
const photos=c=>of('photos',c).map(p=>`<img data-file="photos/${esc(p.path)}" data-photo="${p.id}" alt="Progress photo, ${day(p.created_at)}" tabindex="0" role="button">`).join('');
const measures=c=>{const m=of('measurements',c);if(!m.length)return`<p class="sub">Nothing recorded yet.</p>`;const f=(k,u)=>{const x=m.filter(a=>a[k]!=null);return x.length?`${k=='weight'?'Weight':'Waist'} ${x.length>1?`${+x[0][k]} to `:''}${+x.at(-1)[k]} ${u}`:''};return`<p>${[f('weight','lb'),f('waist','in')].filter(Boolean).join(', ')}, since ${day(m[0].created_at,{day:'numeric',month:'short',year:'numeric'})}.</p>`};
const streak=c=>{const wk=t=>{const d=new Date(t);d.setHours(12,0,0,0);d.setDate(d.getDate()-(d.getDay()+6)%7);return Math.round(d/6048e5)},s=new Set(of('sessions',c).map(x=>wk(x.finished_at)));let n=0,w=wk(Date.now());if(!s.has(w))w--;while(s.has(w--))n++;return n};
const ciText=c=>`Energy ${c.energy}, sleep ${c.sleep}, body ${c.body} out of 5`;
const booking=(b,mine)=>`<div class="card"><b>${when(b.starts_at)}</b><p class="sub" style="margin:4px 0 0">${{requested:mine?'Waiting for your coach to confirm':'Waiting for you',confirmed:'Confirmed',declined:'Not available'}[b.status]}</p>${mine?`<button class="link" data-a="unbook" data-id="${b.id}">${b.status=='declined'?'Clear':'Cancel'}</button>`:b.status=='requested'?`<div class="two" style="margin-top:10px"><button class="btn" data-a="bk" data-id="${b.id}" data-s="confirmed">Confirm</button><button class="btn alt" data-a="bk" data-id="${b.id}" data-s="declined">Decline</button></div>`:''}</div>`;
const upcoming=c=>of('bookings',c).filter(b=>new Date(b.starts_at)>Date.now()-36e5);
const plans=(c)=>{const w=D.workouts.filter(x=>x.client_id==c);return w.map(x=>`<button class="line" style="width:100%" data-go="plan-${x.id}"><span><b>${esc(x.name)}</b><br><span class="sub">${items(x).length} exercises${x.days.length?', '+OD.filter(d=>x.days.includes(d)).map(d=>DN[d]).join(', '):''}</span></span><span class="gold">Edit</span></button>`).join('')||`<p class="sub">Nothing yet.</p>`};

/* ---------- screens ---------- */
const V={
login:()=>`<div class="welcome"><img src="logo.webp" alt="Beast By Example, Quality Personal Training"><h1>Welcome back</h1><form id="flogin" class="auth" style="margin-top:18px"><label for="le">Email</label><input type="email" id="le" autocomplete="username" required><label for="lp">Password</label><input type="password" id="lp" autocomplete="current-password" required><p class="err" role="alert"></p><button class="btn" style="margin-top:16px">Sign in</button></form><button class="btn alt" data-go="join" style="margin-top:10px">I have an invite code</button><p style="font-size:14px">New here, or forgot your password? Ask your coach for a link.</p></div>`,
code:()=>`<h1>Two-step login</h1><p style="margin-top:8px">Open your authenticator app and enter the 6-digit code for Beast By Example.</p><form id="fcode"><label for="tc">Code</label><input type="text" id="tc" inputmode="numeric" pattern="[0-9 ]{6,7}" maxlength="7" autocomplete="one-time-code" required><p class="err" role="alert"></p><button class="btn" style="margin-top:16px">Continue</button></form><button class="btn alt" data-a="nocode" style="margin-top:10px">Use another account</button>`,
join:c=>`<h1>Create your account</h1><p style="margin-top:8px">Use the invite your coach sent you.</p><form id="fjoin">${c?`<input type="hidden" id="jc" value="${esc(c)}">`:field('jc','Invite code','','required autocapitalize="characters" autocomplete="off"')}${field('jn','Your name','','required maxlength="80" autocomplete="name"')}<label for="je">Email</label><input type="email" id="je" autocomplete="username" required><label for="jp">Password, at least 8 characters</label><input type="password" id="jp" minlength="8" maxlength="72" autocomplete="new-password" required><p class="sub" style="margin-top:14px">Your coach can see your workouts, check-ins, messages, measurements and photos. Other clients can't. You can delete your account at any time.</p><p class="err" role="alert"></p><button class="btn" style="margin-top:14px">Create account</button></form><button class="btn alt" data-go="login" style="margin-top:10px">I already have an account</button>`,
reset:c=>`<h1>Choose a new password</h1><form id="freset" data-c="${esc(c)}"><label for="rp">New password, at least 8 characters</label><input type="password" id="rp" minlength="8" maxlength="72" autocomplete="new-password" required><p class="err" role="alert"></p><button class="btn" style="margin-top:16px">Save password</button></form>`,

today(){
 const n=new Date,mon=new Date(n);mon.setDate(n.getDate()-(n.getDay()+6)%7);const mine=D.workouts.filter(w=>w.client_id==me.id),hs=of('sessions',me.id);
 const wk=OD.map((_,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);const nw=same(d,n),dn=hs.some(h=>same(h.finished_at,d)),pl=(nw||d>n)&&mine.some(w=>w.days.includes(d.getDay()));return`<div class="${nw?'now ':''}${dn?'d':pl?'s':''}" aria-label="${day(d)}${dn?', done':pl?', planned':''}">${day(d,{weekday:'narrow'})}<b>${d.getDate()}</b><i></i></div>`}).join('');
 const td=mine.find(w=>w.days.includes(n.getDay())),done=hs.some(h=>same(h.finished_at,n)),next=[1,2,3,4,5,6].map(k=>({k,w:mine.find(w=>w.days.includes((n.getDay()+k)%7))})).find(x=>x.w);
 const show=td||(!mine.some(w=>w.days.length)?mine[0]:null),it=show?items(show):[],lc=of('checkins',me.id).at(-1),nb=set();
 return`<h1>${n.getHours()<12?'Good morning':n.getHours()<18?'Good afternoon':'Good evening'}, ${esc(first(me.name))}</h1><div class="week">${wk}</div>
 <section class="hero">${ses?`<h2 style="margin:0 0 4px">${esc(ses.name)}</h2><p>You're part way through this one.</p><button class="btn" data-go="workout">Continue workout</button>`
 :show?`${it[0]?heroPic(ex(it[0].ex)):''}<h2 style="margin:8px 0 4px">${esc(show.name)}</h2><p>${it.length} ${it.length==1?'exercise':'exercises'}, about ${Math.round(it.reduce((a,x)=>a+x.sets*2.5+2,0))} minutes${done?'. You trained today':''}</p><button class="btn" data-a="start" data-id="${show.id}" ${it.length?'':'disabled'}>${done?'Train again':'Start workout'}</button>`
 :mine.length?`<h2 style="margin:0 0 4px">Rest day</h2><p>${next?`Next up is ${esc(next.w.name)} on ${DN[(n.getDay()+next.k)%7]}.`:'Nothing planned today.'} Recovery is part of the programme.</p>`
 :`<h2 style="margin:0 0 4px">Your plan is on the way</h2><p>Your coach is setting up your first workout. Look through the library while you wait.</p><button class="btn" data-go="library">Open the library</button>`}</section>
 ${show?.note&&!ses?`<h2>From your coach</h2><p style="white-space:pre-line">${esc(show.note)}</p>`:''}${it.length&&!ses?`<h2>Today's exercises</h2>${it.map(x=>row(ex(x.ex),pr(x))).join('')}`:''}
 ${mine.length>1||mine.length&&!show?`<h2>Your workouts</h2>${mine.map(w=>`<div class="line"><span><b>${esc(w.name)}</b><br><span class="sub">${OD.filter(d=>w.days.includes(d)).map(d=>DN[d]).join(', ')||'Any day'}</span></span><button class="link" data-a="start" data-id="${w.id}" ${ses||!items(w).length?'disabled':''}>Start</button></div>`).join('')}`:''}
 ${nb.news_title?`<h2>From the community</h2><div class="card"><h3>${esc(nb.news_title)}</h3><p style="margin:6px 0 0;white-space:pre-line">${esc(nb.news_body)}</p></div>`:''}
 ${lc&&same(lc.created_at,n)?'':`<h2>How are you feeling?</h2><button class="btn alt" data-go="coach">Send a check-in</button>`}`},

library:()=>`<h1>${coach()?'Exercises':'Workout library'}</h1>${coach()?`<button class="btn" data-go="edit-new" style="margin-top:14px">Add an exercise</button>`:''}<label for="q">Search exercises</label><input type="search" id="q" value="${esc(q)}" placeholder="Try squat, glutes or bodyweight"><div class="chips">${['All',...new Set(live().map(e=>e.grp))].map(c=>`<button data-cat="${esc(c)}" aria-pressed="${c==cat}">${esc(c)}</button>`).join('')}</div><div id="res">${res()}</div>
 ${coach()?`<h2>Programmes for everyone</h2><p class="sub">Any client can follow these by themselves.</p>${plans(null)}<button class="btn alt" data-go="plan-new" style="margin-top:12px">Add a programme</button>${D.exercises.some(e=>e.archived)?`<h2>Hidden exercises</h2>${D.exercises.filter(e=>e.archived).map(e=>`<div class="line"><b>${esc(e.name)}</b><button class="link" data-a="unhide" data-id="${e.id}">Bring back</button></div>`).join('')}`:''}`
 :D.workouts.some(w=>!w.client_id)?`<h2>Programmes to follow yourself</h2>${D.workouts.filter(w=>!w.client_id).map(w=>`<div class="card"><h3>${esc(w.name)}</h3>${w.note?`<p class="sub" style="margin:4px 0 6px">${esc(w.note)}</p>`:''}<p>${items(w).map(i=>esc(ex(i.ex).name)).join(', ')}</p><button class="btn alt" data-a="start" data-id="${w.id}" ${ses||!items(w).length?'disabled':''}>Start session</button></div>`).join('')}`:''}`,

ex(id){const e=ex(id);if(!e)return V.library();const a=ex(e.alt_id);return`<h1>${esc(e.name)}</h1><p class="sub" style="margin:6px 0">${esc([e.grp,e.equipment].filter(Boolean).join(', '))}</p>${coach()?`<button class="btn" data-go="edit-${id}" style="margin:12px 0">Edit exercise</button>`:''}${demo(e)}
 ${e.why?`<div class="why"><h3>Why we use it</h3><p>${esc(e.why)}</p></div>`:''}${e.muscles?`<h2>Muscles involved</h2><p>${esc(e.muscles)}</p>`:''}${e.how.length?`<h2>How to do it</h2>${list(e.how,'ol')}`:''}${e.cues.length?`<h2>Coaching cues</h2>${e.cues.map(x=>`<div class="card" style="margin-bottom:8px"><h3>${esc(x)}</h3></div>`).join('')}`:''}${e.mistakes.length?`<h2>Common mistakes</h2>${list(e.mistakes)}`:''}
 ${e.easier||e.harder?`<h2>Make it fit you</h2><div class="two">${[['Easier',e.easier],['Harder',e.harder]].filter(x=>x[1]).map(x=>`<div class="card"><b class="gold">${x[0]}</b><p style="margin:4px 0 0">${esc(x[1])}</p></div>`).join('')}</div>`:''}${e.alt_when||a?`<h2>When to use an alternative</h2><p>${esc(e.alt_when)}</p>${a&&!a.archived?`<button class="btn alt" data-go="ex-${a.id}">See ${esc(a.name)}</button>`:''}`:''}`},

workout(){if(!ses)return V.today();const p=ses.plan[ses.i],e=ex(p.ex)||{name:p.name,cues:[]},n=ses.plan.length,a=ex(e.alt_id);
 return`<div class="bar" role="img" aria-label="Exercise ${ses.i+1} of ${n}"><i style="width:${(ses.i+1)/n*100}%"></i></div><p class="sub">Exercise ${ses.i+1} of ${n}. Target: ${esc(pr(p))}</p><h1>${esc(e.name)}</h1>${demo(e,150)}<p class="gold" style="margin:12px 0">${esc(e.cues[0]||'')}</p>
 <div class="set sub"><span>Set</span><span style="text-align:center">Weight, lb</span><span style="text-align:center">Reps</span><span></span></div>${p.log.map((l,i)=>`<div class="set"><b>${i+1}</b><input type="number" inputmode="decimal" min="0" step="any" id="w${i}" data-l="w" data-i="${i}" value="${esc(l.w)}" aria-label="Set ${i+1} weight in pounds"><input type="number" inputmode="numeric" min="0" id="r${i}" data-l="r" data-i="${i}" value="${esc(l.r)}" aria-label="Set ${i+1} reps"><button data-set="${i}" aria-pressed="${!!l.d}">${l.d?'Done':'Log'}</button></div>`).join('')}
 <button class="link" data-a="addset">Add a set</button><div class="rest" id="rest" ${rest?'':'hidden'}><span>Rest</span><b id="rt">${clock()}</b><button data-a="skip">Skip</button></div>
 <button class="btn" data-a="next" style="margin-top:16px">${ses.i<n-1?'Next exercise':'Finish workout'}</button><div class="two" style="margin-top:10px">${ex(p.ex)?`<button class="btn alt" data-go="ex-${p.ex}">Why this one?</button>`:''}${a&&!a.archived&&!ses.plan.some(x=>x.ex==a.id)?`<button class="btn alt" data-a="swap">Swap exercise</button>`:''}${ses.i?`<button class="btn alt" data-a="prev">Previous</button>`:''}<button class="btn alt" data-a="quit">Leave workout</button></div>`},
done(){const h=of('sessions',me.id),s=h.at(-1);if(!s)return V.today();const n=setsOf(s);return`<h1>Workout done</h1><p style="margin-top:8px">You logged ${n} ${n==1?'set':'sets'}. That's session number ${h.length} on your record.</p>${queue.length?`<p class="off">Saved on this phone. It will send when you're back online.</p>`:''}<section class="hero"><h2 style="margin:0 0 8px">What did you learn today?</h2><form id="flearn"><label for="learn" class="sub" style="color:#d3e2d8">Tell your coach what clicked, or what felt off</label><textarea id="learn" maxlength="4000" required></textarea><button class="btn" style="margin-top:12px">Send to coach</button></form></section><button class="btn alt" data-go="progress" style="margin-top:16px">See my progress</button>`},

progress(){const h=of('sessions',me.id),n=h.length,wk=h.filter(x=>Date.now()-new Date(x.finished_at)<7*864e5).length,st=streak(me.id),mo=monthKey(),rf=D.reflections.find(r=>r.client_id==me.id&&r.month==mo);
 return`<h1>My progress</h1><div class="two" style="margin-top:16px"><div class="card"><div class="big">${n}</div>${n==1?'session':'sessions'} logged</div><div class="card"><div class="big">${wk}</div>in the last 7 days</div></div><p>${st>1?`You've trained ${st} weeks in a row.`:st?'You trained this week or last. Keep it going.':'Your first week starts with one workout.'}</p>
 <h2>Strength over time</h2>${chart(me.id)}<h2>Milestones</h2>${[[1,'First session','The beast wakes up'],[5,'Five sessions',"You're building a habit"],[10,'Ten sessions','This is who you are now'],[25,'Twenty-five sessions','Quality, over and over'],[50,'Fifty sessions','Beast by example']].map(([k,t,d])=>`<div class="ms ${n>=k?'on':''}"><i><svg viewBox="0 0 24 24"><path d="M5 13l4 4 10-11"/></svg></i><span><b>${t}</b><br><span class="sub">${n>=k?d:`${k-n} to go`}</span></span></div>`).join('')}
 <h2>Measurements</h2>${measures(me.id)}<form id="fmeas"><div class="two"><div><label for="mw" style="margin-top:0">Weight, lb</label><input type="number" inputmode="decimal" step="0.1" min="1" max="1500" id="mw"></div><div><label for="ma" style="margin-top:0">Waist, in</label><input type="number" inputmode="decimal" step="0.1" min="1" max="200" id="ma"></div></div><button class="btn alt" style="margin-top:10px">Save measurements</button></form>${of('measurements',me.id).length?`<button class="link" data-a="delmeas">Delete the last entry</button>`:''}
 <h2>Progress photos</h2><div class="photos">${photos(me.id)}<label class="add"><input type="file" id="ph" accept="image/*">Add photo</label></div><p class="sub" style="margin-top:8px">Only you and your coach can see these. Tap one to view or delete it.</p>
 <h2>This month's reflection</h2><form id="frefl"><label for="rf" class="sub" style="margin-top:0">What feels easier than it did a month ago?</label><textarea id="rf" maxlength="4000" required>${esc(rf?.body||'')}</textarea><button class="btn alt" style="margin-top:10px">Save reflection</button></form><h2>Training history</h2>${history(me.id)}`},

learn:()=>`<h1>${coach()?'Lessons':'Learn and understand'}</h1>${coach()?`<button class="btn" data-go="write-new" style="margin:14px 0">Add a lesson</button>`:`<p style="margin:8px 0 18px">Short lessons that make your training make sense.</p>`}${D.lessons.map((l,i)=>`<button class="card" data-go="lesson-${l.id}" style="width:100%;display:block;${i?'':'background:var(--e)'}"><span class="gold">${esc(l.topic)}</span><h3 style="margin-top:4px">${esc(l.title)}</h3></button>`).join('')||'<p class="sub">No lessons yet.</p>'}`,
lesson(id){const l=D.lessons.find(x=>x.id==id);if(!l)return V.learn();const e=ex(l.exercise_id);return`<p class="gold" style="margin:0 0 6px">${esc(l.topic)}</p><h1>${esc(l.title)}</h1>${coach()?`<button class="btn" data-go="write-${id}" style="margin:14px 0">Edit lesson</button>`:''}<p style="font-size:18px;margin-top:16px;white-space:pre-line">${esc(l.body)}</p>${l.tips.length?`<h2>Try this</h2>${list(l.tips)}`:''}${e?`<h2>See it in action</h2>${row(e,e.equipment)}`:''}${coach()?'':`<button class="btn alt" data-go="coach" style="margin-top:20px">Ask the coach about this</button>`}`},

coach(){const c=of('checkins',me.id).at(-1),s=set(),up=upcoming(me.id);const sg=(k,t,a,b)=>`<label id="l${k}">${t}</label><div class="seg" role="group" aria-labelledby="l${k}">${[1,2,3,4,5].map(n=>`<button type="button" data-seg="${k}" data-n="${n}" aria-pressed="${dr[k]==n}">${n}</button>`).join('')}</div><div class="ends"><span>${a}</span><span>${b}</span></div>`;
 return`<h1>Coach's corner</h1><h2>Check-in</h2>${c&&same(c.created_at,Date.now())?`<div class="why" style="margin:0"><h3>Sent today</h3><p>${ciText(c)}.</p></div>`:`<form class="card" id="fcheck">${sg('e','Energy','Low','High')}${sg('s','Sleep','Poor','Great')}${sg('b','How your body feels','Sore','Fresh')}${area('cx','Anything your coach should know?','','maxlength="2000"')}<button class="btn" style="margin-top:12px">Send check-in</button></form>`}
 <h2>Messages</h2>${thread(me.id)}${s.whatsapp?`<a class="btn em" href="${waLink(s.whatsapp,"Hi Coach, I'm messaging from the Beast By Example app.")}" target="_blank" rel="noopener" style="margin-top:12px">Chat on WhatsApp</a>`:''}
 <h2>Video consultation</h2>${up.map(b=>booking(b,1)).join('')}<form id="fbook"><label for="slot" style="margin-top:0">Ask for a time</label><input type="datetime-local" id="slot" required><button class="btn alt" style="margin-top:10px">Request this time</button></form>`},

account(){const s=set(),st=matchMedia('(display-mode:standalone)').matches||navigator.standalone,ios=/iPhone|iPad/.test(navigator.userAgent);return`<h1>Account</h1><p style="margin-top:8px">Signed in as ${esc(me.name)}</p>${!coach()&&s.plan_name?`<div class="card"><h3>${esc(s.plan_name)}</h3><p class="big" style="margin:10px 0">${esc(s.plan_price)}</p><p style="margin:0">${esc(s.plan_text)}</p></div>`:''}
 ${st?'':`<div class="card"><h3>Put it on your home screen</h3><p style="margin:6px 0 0">${ios?'In Safari, tap Share, then Add to Home Screen.':'In your browser menu, tap Install app or Add to home screen.'}</p>${install?`<button class="btn" data-a="install" style="margin-top:12px">Install app</button>`:''}</div>`}
 ${coach()?`<h2>App settings</h2><form id="fset">${field('sw','WhatsApp number, with country code',s.whatsapp,'inputmode="tel"')}${field('sn','Service name',s.plan_name)}${field('sp','Price shown to clients',s.plan_price)}${area('st','What it includes',s.plan_text)}${field('nt','Announcement or challenge title',s.news_title)}${area('nb','Announcement details',s.news_body)}<p class="sub" style="margin-top:8px">Clear the title to hide the announcement.</p><button class="btn" style="margin-top:12px">Save settings</button></form>`:''}
 ${coach()?coachTools():''}<h2>Password</h2><form id="fpass"><label for="op" style="margin-top:0">Current password</label><input type="password" id="op" autocomplete="current-password" required><label for="np">New password, at least 8 characters</label><input type="password" id="np" minlength="8" maxlength="72" autocomplete="new-password" required><p class="err" role="alert"></p><button class="btn alt" style="margin-top:10px">Change password</button></form><button class="btn alt" data-a="out" style="margin-top:28px">Sign out</button>
 <details style="margin-top:28px"><summary class="link" style="padding:10px 0">Delete my account</summary><form id="fdel"><p style="margin-top:8px">${coach()?'This removes your login and coach access. Clients, exercises, lessons and your messages stay for the other coach.':'This removes your login, workouts, check-ins, messages, measurements and photos for good. It can\'t be undone.'}</p><label for="dp">Enter your password to confirm</label><input type="password" id="dp" autocomplete="current-password" required><p class="err" role="alert"></p><button class="btn bad" style="margin-top:12px">Delete my account</button></form></details>`},

clients(){const c=clients(),un=i=>of('messages',i).filter(m=>m.sender_id==i&&!m.read_at).length,bk=i=>upcoming(i).filter(b=>b.status=='requested').length,score=p=>Math.max(0,...['messages','checkins','sessions'].map(t=>+new Date(of(t,p.id).at(-1)?.[TABLES[t]]||0)));
 const card=p=>{const k=of('checkins',p.id).at(-1),s=of('sessions',p.id).at(-1),u=un(p.id),b=bk(p.id);return`<button class="card" data-go="client-${p.id}" style="width:100%;display:block;${u||b?'background:var(--e)':''}"><span style="display:flex;justify-content:space-between;gap:10px"><h3>${esc(p.name)}</h3>${u?`<span class="badge">${u} new</span>`:b?`<span class="badge">Call request</span>`:''}</span><p style="margin:6px 0 0">${k?`Checked in ${day(k.created_at)}: energy ${k.energy}, sleep ${k.sleep}, body ${k.body}`:'No check-in yet'}</p><p style="margin:4px 0 0">${s?`Last trained ${day(s.finished_at)}`:D.workouts.some(w=>w.client_id==p.id)?'No workouts logged yet':'Needs a workout plan'}</p></button>`};
 const on=c.filter(p=>p.active).sort((a,b)=>score(b)-score(a)),off=c.filter(p=>!p.active);
 return`<h1>Your clients</h1><button class="btn" data-go="invite" style="margin:14px 0">Invite a client</button>${on.map(card).join('')||`<p>Invite your first client and send them the link on WhatsApp. They'll show up here once they've joined.</p>`}${off.length?`<h2>Paused</h2>${off.map(card).join('')}`:''}`},
invite:()=>made?.join?`<h1>Invite for ${esc(made.name)}</h1><p style="margin-top:8px">Send this to them. It works once and expires in 14 days.</p>${share(`Hi ${first(made.name)}, here's your invite to the Beast By Example app: ${made.join}`,made.join)}<button class="btn alt" data-a="another" style="margin-top:10px">Invite someone else</button>`:`<h1>Invite a client</h1><form id="finv">${field('in',"Client's name",'','required maxlength="80" autocomplete="off"')}<p class="err" role="alert"></p><button class="btn" style="margin-top:14px">Make invite link</button></form>${wait?.length?`<h2>Waiting to be used</h2>${wait.map(i=>`<div class="line"><span><b>${esc(i.kind=='reset'?`Password link for ${who(i.user_id)?.name||'a client'}`:i.role=='coach'?'Coach invite':i.name||'Invite')}</b><br><span class="sub">Runs out ${day(i.expires_at)}</span></span><button class="link" data-a="uninvite" data-id="${esc(i.id)}">Cancel</button></div>`).join('')}`:''}`,
client(id){const p=who(id);if(!p||p.role!='client')return V.clients();const c=of('checkins',id).slice(-5).reverse(),up=upcoming(id),rf=of('reflections',id).at(-1),ph=photos(id);
 return`<h1>${esc(p.name)}</h1>${p.active?'':`<p class="off" style="margin-top:12px">Paused. ${esc(first(p.name))} can't open the app right now.</p>`}<div class="two" style="margin-top:14px"><div class="card"><div class="big">${of('sessions',id).length}</div>sessions logged</div><div class="card"><div class="big">${streak(id)}</div>weeks in a row</div></div>${up.length?`<h2>Video consultations</h2>${up.map(b=>booking(b)).join('')}`:''}
 <h2>Check-ins</h2>${c.map(x=>`<div class="card"><b>${day(x.created_at)}</b><p style="margin:4px 0 0">${ciText(x)}</p>${x.note?`<p style="margin:8px 0 0;white-space:pre-line">${esc(x.note)}</p>`:''}</div>`).join('')||'<p class="sub">None yet.</p>'}<h2>Workouts</h2>${plans(id)}<button class="btn" data-go="plan-new_${id}" style="margin-top:12px">Add a workout</button><h2>Messages</h2>${thread(id)}
 <h2>Strength over time</h2>${chart(id)}<h2>Measurements</h2>${measures(id)}${ph?`<h2>Progress photos</h2><div class="photos">${ph}</div>`:''}${rf?`<h2>Reflection, ${day(rf.month+'T12:00',{month:'long'})}</h2><p style="white-space:pre-line">${esc(rf.body)}</p>`:''}<h2>Training history</h2>${history(id)}
 <h2>Access</h2>${made?.reset&&made.id==id?`<p>This link lets ${esc(first(p.name))} set a new password. It works once and expires in 2 days.</p>${share(`Hi ${first(p.name)}, use this link to set a new password for the Beast By Example app: ${made.reset}`,made.reset)}`:`<button class="btn alt" data-a="rlink" data-id="${id}">Make a password reset link</button>`}<button class="btn alt" data-a="pause" data-id="${id}" style="margin-top:10px">${p.active?'Pause access':'Give access back'}</button><button class="btn bad" data-a="delclient" data-id="${id}">Delete client and all their data</button>`},

plan(arg){
 if(!P||P.arg!=arg){const [n,c]=arg.split('_'),w=D.workouts.find(x=>x.id==arg);if(n!='new'&&!w)return coach()?V.clients():V.today();P=w?{arg,...structuredClone(w)}:{arg,client_id:c||null,name:'',note:'',days:[],items:[]}}
 const c=who(P.client_id);
 return`<h1>${c?`${esc(first(c.name))}'s workout`:'Programme for everyone'}</h1><form id="fplan">${field('pn','Name',P.name,'required maxlength="120" data-pf="name" placeholder="Full body strength"')}${c?`<label>Days</label><div class="days">${OD.map(d=>`<button type="button" data-day="${d}" aria-pressed="${P.days.includes(d)}" aria-label="${DN[d]}">${DN[d][0]}</button>`).join('')}</div>`:''}
 <h2>Exercises</h2>${P.items.map((i,k)=>`<div class="it"><div class="top"><b>${esc(ex(i.ex)?.name||'Deleted exercise')}</b><button type="button" data-mv="${k}" aria-label="Move up" ${k?'':'disabled'}>↑</button><button type="button" data-rm="${k}" aria-label="Remove">×</button></div><div class="three"><div><label for="is${k}">Sets</label><input type="number" inputmode="numeric" min="1" max="20" id="is${k}" data-it="sets" data-k="${k}" value="${esc(i.sets)}" required></div><div><label for="ir${k}">Reps or time</label><input type="text" maxlength="30" id="ir${k}" data-it="reps" data-k="${k}" value="${esc(i.reps)}" required></div><div><label for="iw${k}">Weight, lb</label><input type="number" inputmode="decimal" min="0" step="any" id="iw${k}" data-it="weight" data-k="${k}" value="${esc(i.weight||'')}"></div></div></div>`).join('')}
 <label for="addx">Add an exercise</label><select id="addx"><option value="">Choose one</option>${live().filter(e=>!P.items.some(i=>i.ex==e.id)).map(e=>`<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select>${area('pnt',c?'Note for the client':'Short description',P.note,'maxlength="2000" data-pf="note"')}<button class="btn" style="margin-top:18px">Save workout</button></form>${P.id?`<button class="btn bad" data-a="delplan" style="margin-top:10px">Delete workout</button>`:''}`},

edit(id){const nw=id=='new',e=nw?{name:'',grp:'Legs',equipment:'',why:'',muscles:'',how:[],cues:[],mistakes:[],easier:'',harder:'',alt_when:'',alt_id:null}:ex(id);if(!e)return V.library();
 return`<h1>${nw?'New exercise':'Edit '+esc(e.name)}</h1><h2>Your video</h2><div id="vp">${e.video_path?`<video class="vid" data-file="videos/${esc(e.video_path)}" controls playsinline preload="metadata"></video>`:'<p class="sub">No video yet.</p>'}</div><label class="btn alt pick"><input type="file" id="vf" accept="video/*">Choose video</label><p class="sub" style="margin-top:8px">Up to ${MAX_SECONDS} seconds. The app shrinks it on your phone before sending, so keep the app open while it saves.</p>${e.video_path?`<button class="link" data-a="rmvid" data-id="${id}">Remove video</button>`:''}
 <form id="fex" data-id="${id}">${field('en','Exercise name',e.name,'required maxlength="120"')}<label for="eg">Type</label><select id="eg">${[...new Set(['Legs','Push','Pull','Core','Mobility','Cardio',e.grp])].map(g=>`<option ${g==e.grp?'selected':''}>${esc(g)}</option>`).join('')}</select>${field('ee','Equipment',e.equipment)}${area('ew','Why we use it',e.why)}${area('em','Muscles involved',e.muscles)}${area('eh','How to do it, one step per line',e.how.join('\n'))}${area('ec','Coaching cues, one per line',e.cues.join('\n'))}${area('eb','Common mistakes, one per line',e.mistakes.join('\n'))}${field('es','Easier version',e.easier)}${field('ex','Harder version',e.harder)}<label for="ea">Alternative exercise</label><select id="ea"><option value="">None</option>${live().filter(x=>x.id!=id).map(x=>`<option value="${x.id}" ${x.id==e.alt_id?'selected':''}>${esc(x.name)}</option>`).join('')}</select>${area('et','When to use the alternative',e.alt_when)}<p class="err" role="alert"></p><button class="btn" style="margin-top:18px">Save exercise</button></form>${nw?'':`<button class="btn alt" data-a="hide" data-id="${id}" style="margin-top:10px">Hide from the library</button>`}`},
write(id){const nw=id=='new',l=nw?{topic:'',title:'',body:'',tips:[]}:D.lessons.find(x=>x.id==id);if(!l)return V.learn();return`<h1>${nw?'New lesson':'Edit lesson'}</h1><form id="fles" data-id="${id}">${field('lt','Topic',l.topic,'maxlength="60" placeholder="Training, nutrition, recovery"')}${field('ln','Title',l.title,'required maxlength="160"')}${area('lb','Lesson',l.body,'style="min-height:200px"')}${area('li','Things to try, one per line',l.tips.join('\n'))}<label for="lx">Show an exercise</label><select id="lx"><option value="">None</option>${live().map(x=>`<option value="${x.id}" ${x.id==l.exercise_id?'selected':''}>${esc(x.name)}</option>`).join('')}</select><button class="btn" style="margin-top:18px">Save lesson</button></form>${nw?'':`<button class="btn bad" data-a="delles" data-id="${id}" style="margin-top:10px">Delete lesson</button>`}`}
};
const ACT={invited:'made an invite',cancelled_invite:'cancelled an invite',joined:'joined',coach_joined:'joined as a coach',reset_link:'made a password link for',password_reset:'set a new password with a link',paused:'paused',unpaused:'gave access back to',deleted_client:'deleted a client',left:'A client deleted their account',coach_left:'A coach deleted their account'};
const actLine=x=>{const n=i=>esc(who(i)?.name||'someone'),t=ACT[x.action]||esc(x.action);return/left$/.test(x.action)?t:`${x.actor_id?n(x.actor_id):'Someone'} ${t}${['reset_link','paused','unpaused'].includes(x.action)?' '+(x.subject_id?n(x.subject_id):'a client since deleted'):''}`};
const coachTools=()=>`<h2>Two-step login</h2>${enr?`<ol><li>Install an authenticator app, such as Google Authenticator.</li><li>On this phone, tap the button below. On a computer, scan the picture with your phone.</li><li>Enter the 6-digit code it shows.</li></ol><a class="btn alt" href="${esc(enr.uri)}">Open my authenticator app</a><p style="margin:12px 0"><img src="${esc(enr.qr)}" alt="QR code for your authenticator app" width="180" height="180" style="background:#fff;border-radius:12px;padding:8px"></p><p class="sub">Or type in this key. Keep a copy somewhere safe, because it's how you get back in on a new phone.</p><p class="code">${esc(enr.secret)}</p><button class="btn alt" data-a="copy" data-t="${esc(enr.secret)}">Copy key</button><form id="fmfa"><label for="mc">6-digit code</label><input type="text" id="mc" inputmode="numeric" pattern="[0-9 ]{6,7}" maxlength="7" autocomplete="one-time-code" required><p class="err" role="alert"></p><button class="btn" style="margin-top:12px">Turn on</button></form>`
 :two?`<p>On. You need your password and a code from your authenticator app to sign in.</p><button class="btn alt" data-a="mfaoff">Turn off</button>`:`<p>Your account can open every client's records, so protect it with a code from your phone as well as your password.</p><button class="btn" data-a="mfaon">Set up two-step login</button>`}
 <h2>Backup</h2><p>Save a copy of all the text and numbers: clients, workouts, check-ins, messages, exercises and lessons. Videos and photos aren't included, so keep your original clips.</p><button class="btn alt" data-a="backup">Download a backup</button><p class="sub" style="margin-top:8px">It holds private client details. Store it somewhere only you can open.</p>
 <h2>Recent activity</h2>${(D.activity||[]).slice(-15).reverse().map(x=>`<div class="line"><span>${actLine(x)}</span><span class="sub">${day(x.at)}</span></div>`).join('')||'<p class="sub">Nothing yet.</p>'}`;
const share=(text,link)=>`<p class="code">${esc(link)}</p><a class="btn em" href="${waLink('',text)}" target="_blank" rel="noopener">Send on WhatsApp</a><button class="btn alt" data-a="copy" data-t="${esc(text)}" style="margin-top:10px">Copy message</button>`;
const monthKey=()=>{const d=new Date;return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`};
function res(){const s=q.trim().toLowerCase(),r=live().filter(e=>(cat=='All'||e.grp==cat)&&(e.name+' '+e.grp+' '+e.equipment+' '+e.muscles).toLowerCase().includes(s));return r.length?r.map(e=>row(e,e.equipment)).join(''):`<p>No match. Try a muscle or a piece of equipment.</p>`}

/* ---------- drawing ---------- */
const IC={today:['Today','M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10'],library:['Library','M5 4v16M10 4v16M14 5l5 14'],progress:['Progress','M4 19V5M4 19h16M8 15l4-5 3 3 5-7'],learn:['Learn','M12 6c-2-2-5-2-8-2v14c3 0 6 0 8 2 2-2 5-2 8-2V4c-3 0-6 0-8 2zM12 6v14'],coach:['Coach','M4 5h16v11H10l-5 4v-4H4z']};
const CT={clients:['Clients','M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-5 3-7 7-7s7 2 7 7M16 4a4 4 0 010 7M18 14c3 1 4 3 4 7'],library:['Exercises',IC.today[1]],learn:['Lessons',IC.learn[1]]};
const PAR={ex:'library',edit:'library',lesson:'learn',write:'learn',workout:'today',done:'today',client:'clients',invite:'clients',plan:'clients'};
const OPEN=['login','join','reset','code'],CO=['clients','client','invite','plan','edit','write'],CL=['today','workout','done','progress','coach'];
let last='',route=['login',''];
function draw(){
 if(me&&!D)return;
 const h=location.hash.slice(1),i=h.indexOf('-');let v=i<0?h:h.slice(0,i),a=i<0?'':h.slice(i+1);const home=coach()?'clients':'today';
 if(!me){if(half&&v!='reset'&&v!='join'){v='code';a=''}else if(!OPEN.includes(v)||v=='code')v='login'}else if(!Object.hasOwn(V,v)||OPEN.includes(v)&&v!='reset'||(coach()?CL:CO).includes(v)){v=home;a=''}
 const key=v+'-'+a,main=$('#main'),y=main.scrollTop,f=document.activeElement?.id,moved=key!=last;
 if(moved){dirty={};if(v!='plan')P=null;if(!['edit'].includes(v))video=null;if(!['invite','client'].includes(v))made=null;if(v!='account')enr=null;if(v!='invite')wait=null}
 cancelAnimationFrame(raf);route=[v,a];
 const out=!me||v=='reset',par=v=='plan'?(P?.client_id||a.split('_')[1]||D?.workouts.find(w=>w.id==a)?.client_id?'client-'+(D.workouts.find(w=>w.id==a)?.client_id||a.split('_')[1]):'library'):v=='edit'&&a!='new'?'ex-'+a:v=='write'&&a!='new'?'lesson-'+a:v=='ex'&&ses&&back=='workout'?'workout':PAR[v]||(v=='account'?home:'');
 $('#top').hidden=$('#tabs').hidden=out;
 if(!out){const un=coach()?D.messages.filter(m=>m.sender_id==m.client_id&&!m.read_at).length:D.messages.filter(m=>m.sender_id!=me.id&&!m.read_at).length;
  $('#top').innerHTML=`${par?`<button data-go="${esc(par)}">Back</button>`:'<img src="icons/192.png" alt="">'}<b>${par?'':coach()?'Coach view':'Beast By Example'}</b>${v=='account'?'':'<button data-go="account">Account</button>'}`;
  $('#tabs').innerHTML=Object.entries(coach()?CT:IC).map(([k,[n,d]])=>`<button data-go="${k}" ${(PAR[v]||v)==k?'aria-current="page"':''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg><span>${n}${un&&['clients','coach'].includes(k)?` <span class="badge" aria-label="${un} unread">${un}</span>`:''}</span></button>`).join('')}
 main.innerHTML=(offline&&me&&!out?`<p class="off">You're offline. Showing what was last saved.</p>`:'')+V[v](a);
 for(const k in dirty){const el=document.getElementById(k);if(el&&el.type!='file')el.value=dirty[k]}
 main.scrollTop=moved?0:y;if(moved&&last)main.focus({preventScroll:true});else if(f)document.getElementById(f)?.focus({preventScroll:true});last=key;
 const d=$('#demo');if(d){const e=FIG[d.dataset.fig];let p=0,t0=performance.now();const sc=$('#scrub'),put=t=>d.innerHTML=fig(e,t);put(playing?0:1);if(sc)sc.value=playing?0:100;
  const step=n=>{const dt=Math.min(60,n-t0);t0=n;if(playing){p+=dt/3400;const t=(1-Math.cos(p*2*Math.PI))/2;put(t);if(sc)sc.value=t*100}raf=requestAnimationFrame(step)};raf=requestAnimationFrame(step);
  if(sc)sc.oninput=()=>{playing=false;$('#play').textContent='Play';const t=sc.value/100;p=Math.acos(1-2*t)/2/Math.PI;put(t)}}
 if(me&&!out){hydrate().catch(()=>{});markRead();if(v=='invite'&&!wait&&!offline){wait=[];access({action:'invites'}).then(x=>{wait=x.invites;if(route[0]=='invite')draw()}).catch(()=>{})}}
}
let back='';
const nav=h=>{back=route[0];if(location.hash.slice(1)==h)draw();else location.hash=h};
function markRead(){const c=route[0]=='client'?route[1]:route[0]=='coach'?me.id:'';if(!c||offline)return;const m=of('messages',c).filter(x=>x.sender_id!=me.id&&!x.read_at);if(!m.length)return;const t=now();m.forEach(x=>x.read_at=t);sb.from('messages').update({read_at:t}).in('id',m.map(x=>x.id)).then(()=>{})}

/* ---------- workout ---------- */
const keep=()=>ses?ls.set(kS(),ses):ls.del(kS());
const stopRest=()=>{clearInterval(restT);rest=0;const r=$('#rest');if(r)r.hidden=true};
const startRest=()=>{clearInterval(restT);const end=Date.now()+6e4;rest=60;restT=setInterval(()=>{rest=Math.max(0,Math.round((end-Date.now())/1e3));const t=$('#rt');if(t)t.textContent=clock();if(!rest){stopRest();say("Rest is up. Next set when you're ready.")}},500)};
const lastW=id=>{for(const s of of('sessions',me.id).slice().reverse()){const l=s.log.find(x=>x.ex==id);if(l)return l.sets.at(-1)?.w}};
const tidy=v=>Math.min(5000,Math.max(0,Math.round((+v||0)*100)/100));
const blank=(id,i)=>({w:lastW(id)||i.weight||'',r:parseInt(i.reps)||'',d:0});

const A={
play(b){playing=!playing;b.textContent=playing?'Pause':'Play'},skip:stopRest,
start(b){if(ses)return nav('workout');const w=D.workouts.find(x=>x.id==b.dataset.id);stopRest();ses={wid:w.id,name:w.name,i:0,plan:items(w).map(i=>({...i,name:ex(i.ex).name,log:Array.from({length:i.sets},()=>blank(i.ex,i))}))};keep();nav('workout')},
addset(){const l=ses.plan[ses.i].log;if(l.length>=50)return say('That is the most sets one exercise can have.');l.push({...l.at(-1)||{w:'',r:''},d:0});keep();draw()},
prev(){ses.i--;stopRest();keep();draw();$('#main').scrollTop=0},
quit(){if(ses.plan.some(p=>p.log.some(l=>l.d))&&!confirm('Leave this workout? The sets you logged will be lost.'))return;ses=null;stopRest();keep();nav('today')},
swap(){const p=ses.plan[ses.i],a=ex(ex(p.ex).alt_id);p.ex=a.id;p.name=a.name;p.weight='';p.log=p.log.map(()=>blank(a.id,p));keep();draw();say(`Swapped to ${a.name}`)},
async next(){stopRest();if(ses.i<ses.plan.length-1){ses.i++;keep();draw();$('#main').scrollTop=0;return}
 const log=ses.plan.map(p=>({ex:p.ex,name:p.name,sets:p.log.filter(l=>l.d).map(l=>({w:tidy(l.w),r:tidy(l.r)}))})).filter(p=>p.sets.length);
 if(!log.length)return say('Log at least one set before you finish.');
 const s={id:uid(),client_id:me.id,workout_id:ses.wid,name:ses.name,log,finished_at:now()};queue.push(s);ls.set(kQ(),queue);D.sessions.push(s);ses=null;keep();ls.set(kD(),D);
 try{await flush()}catch{}nav('done')},
async delmeas(){const m=of('measurements',me.id).at(-1);await run(sb.from('measurements').delete().eq('id',m.id));await refresh('measurements');draw()},
async unbook(b){await run(sb.from('bookings').delete().eq('id',b.dataset.id));await refresh('bookings');draw()},
async bk(b){await run(sb.from('bookings').update({status:b.dataset.s}).eq('id',b.dataset.id));await refresh('bookings');draw()},
async copy(b){try{await navigator.clipboard.writeText(b.dataset.t);say('Copied')}catch{say('Press and hold the link to copy it.')}},
another(){made=null;draw()},
async rlink(b){const id=b.dataset.id,{code}=await access({action:'reset_link',user_id:id});made={id,reset:base()+'#reset-'+code};draw()},
async pause(b){const p=who(b.dataset.id);if(p.active&&!confirm(`Pause ${p.name}? They won't be able to use the app until you give access back.`))return;await run(sb.from('profiles').update({active:!p.active}).eq('id',p.id));await refresh('profiles');draw()},
async delclient(b){const p=who(b.dataset.id);if(!confirm(`Delete ${p.name} for good? This removes their workouts, messages, measurements and photos, and can't be undone.`))return;await access({action:'delete_client',user_id:p.id});await load();nav('clients');say('Client deleted')},
async delplan(){if(!confirm('Delete this workout?'))return;const c=P.client_id;await run(sb.from('workouts').delete().eq('id',P.id));await refresh('workouts','sessions');nav(c?'client-'+c:'library')},
async hide(b){await run(sb.from('exercises').update({archived:true}).eq('id',b.dataset.id));await refresh('exercises');nav('library');say('Hidden from new workouts and the library')},
async unhide(b){await run(sb.from('exercises').update({archived:false}).eq('id',b.dataset.id));await refresh('exercises');draw()},
async rmvid(b){if(!confirm('Remove this video?'))return;const e=ex(b.dataset.id);await run(sb.from('exercises').update({video_path:null,thumb_path:null}).eq('id',e.id));await sb.storage.from('videos').remove([e.video_path,e.thumb_path].filter(Boolean));await refresh('exercises');draw()},
async delles(b){if(!confirm('Delete this lesson?'))return;await run(sb.from('lessons').delete().eq('id',b.dataset.id));await refresh('lessons');nav('learn')},
async install(){await install.prompt();install=null;draw()},
async nocode(){half=false;await sb.auth.signOut({scope:'local'});nav('login')},
async mfaon(){const {data:f,error:e}=await sb.auth.mfa.listFactors();if(e)throw e;for(const x of f.all.filter(x=>x.status!='verified'))await sb.auth.mfa.unenroll({factorId:x.id});const {data,error}=await sb.auth.mfa.enroll({factorType:'totp',issuer:'Beast By Example',friendlyName:'Phone'});if(error)throw error;enr={id:data.id,secret:data.totp.secret,uri:data.totp.uri,qr:data.totp.qr_code};draw()},
async mfaoff(){if(!confirm('Turn off two-step login? Your password alone will open every client record.'))return;const {data:f,error:e}=await sb.auth.mfa.listFactors();if(e)throw e;for(const x of f.all){const {error}=await sb.auth.mfa.unenroll({factorId:x.id});if(error)throw error}two=false;await sb.auth.refreshSession();draw();say('Two-step login is off')},
async uninvite(b){const x=await access({action:'cancel_invite',id:b.dataset.id});wait=wait.filter(i=>i.id!=b.dataset.id);draw();say(x.unused===false?'That link had just been used. Check your client list.':'Cancelled. That link no longer works.')},
async backup(){const o={app:'Beast By Example',saved:now()};for(const t of Object.keys(TABLES)){const k={reflections:'client_id,month'}[t]||'id',rows=[];for(let i=0;;i+=1000){let q=sb.from(t).select('*');for(const c of k.split(','))q=q.order(c);const r=await run(q.range(i,i+999));rows.push(...r);if(r.length<1000)break}o[t]=rows}
 const u=URL.createObjectURL(new Blob([JSON.stringify(o,null,1)],{type:'application/json'})),l=document.createElement('a'),d=new Date;l.href=u;l.download=`beast-backup-${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}.json`;document.body.append(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(u),6e4);say('Backup saved to your downloads')},
async out(){if(queue.length&&!confirm("A workout hasn't been sent yet and will be lost if you sign out. Sign out anyway?"))return;await leave()}
};
async function leave(){const k=[kD(),kQ(),kS()];sb.removeAllChannels();await sb.auth.signOut({scope:'local'});k.forEach(ls.del);me=D=ses=null;queue=[];dirty={};stopRest();nav('login')}
const F={
async fdel(){const password=$('#dp').value;if(!confirm('Delete your account for good?'))return;await access({action:'delete_me',password});await leave();say('Your account has been deleted')},
async flogin(){const {error}=await sb.auth.signInWithPassword({email:val('le'),password:$('#lp').value});if(error)throw Error(error.code=='invalid_credentials'?"That email and password don't match.":error.message);await boot()},
async fjoin(){const email=val('je'),password=$('#jp').value;await access({action:'join',code:val('jc'),name:val('jn'),email,password});const {error}=await sb.auth.signInWithPassword({email,password});if(error)throw error;location.hash='';await boot()},
async freset(f){await access({action:'reset',code:f.dataset.c,password:$('#rp').value});nav(me?'account':'login');say('Password saved. Sign in with it.')},
async fcode(){const {data:f,error:e}=await sb.auth.mfa.listFactors();if(e)throw e;const {error}=await sb.auth.mfa.challengeAndVerify({factorId:f.totp[0].id,code:val('tc').replace(/\s/g,'')});if(error)throw Error(/invalid|expired/i.test(error.message)?"That code didn't work. Check for the newest one.":error.message);half=false;dirty={};await boot()},
async fmfa(){const {error}=await sb.auth.mfa.challengeAndVerify({factorId:enr.id,code:val('mc').replace(/\s/g,'')});if(error)throw Error(/invalid|expired/i.test(error.message)?"That code didn't work. Check for the newest one.":error.message);enr=null;two=true;dirty={};draw();say('Two-step login is on')},
async fpass(){const current_password=$('#op').value,password=$('#np').value;await access({action:'check_password',password:current_password});const {error}=await sb.auth.updateUser({password,current_password});if(error)throw error;dirty={};$('#np').value=$('#op').value='';say('Password changed')},
async fmsg(f){const body=val('mt');if(!body)return;await run(sb.from('messages').insert({client_id:f.dataset.c,body}));dirty={};await refresh('messages');draw()},
async flearn(){await run(sb.from('messages').insert({client_id:me.id,body:val('learn')}));dirty={};await refresh('messages');nav('coach');say('Sent to your coach')},
async fcheck(){await run(sb.from('checkins').insert({energy:dr.e,sleep:dr.s,body:dr.b,note:val('cx')}));dirty={};await refresh('checkins');draw();say('Check-in sent')},
async fbook(){const d=new Date($('#slot').value);if(!(d>Date.now()))throw Error('Choose a time in the future.');await run(sb.from('bookings').insert({starts_at:d.toISOString()}));dirty={};await refresh('bookings');draw();say('Request sent')},
async fmeas(){const w=+$('#mw').value||null,a=+$('#ma').value||null;if(!w&&!a)throw Error('Enter a weight or a waist measurement.');await run(sb.from('measurements').insert({weight:w,waist:a}));dirty={};await refresh('measurements');draw();say('Measurements saved')},
async frefl(){await run(sb.from('reflections').upsert({client_id:me.id,month:monthKey(),body:val('rf'),updated_at:now()}));dirty={};await refresh('reflections');draw();say('Reflection saved')},
async finv(){const name=val('in'),{code}=await access({action:'invite',name});made={name,join:base()+'#join-'+code};dirty={};draw()},
async fset(){const w=val('sw').replace(/\D/g,'');if(w.length>15||w&&w.length<8)throw Error('Check the WhatsApp number.');await run(sb.from('settings').update({whatsapp:w,plan_name:val('sn'),plan_price:val('sp'),plan_text:val('st'),news_title:val('nt'),news_body:val('nb')}).eq('id',true));dirty={};await refresh('settings');draw();say('Settings saved')},
async fplan(){if(!P.items.length)throw Error('Add at least one exercise.');const v={client_id:P.client_id,name:P.name.trim(),note:P.note.trim(),days:P.days,items:P.items.map(i=>({ex:i.ex,sets:Math.min(20,Math.max(1,Math.round(+i.sets)||1)),reps:String(i.reps).trim()||'10',weight:+i.weight||0}))};
 await run(P.id?sb.from('workouts').update(v).eq('id',P.id):sb.from('workouts').insert(v));const c=P.client_id;await refresh('workouts');nav(c?'client-'+c:'library');say('Workout saved')},
async fex(f,btn){let id=f.dataset.id;const o={name:val('en'),grp:$('#eg').value,equipment:val('ee'),why:val('ew'),muscles:val('em'),how:lines('eh'),cues:lines('ec'),mistakes:lines('eb'),easier:val('es'),harder:val('ex'),alt_id:$('#ea').value||null,alt_when:val('et')};
 const old=[ex(id)?.video_path,ex(id)?.thumb_path].filter(Boolean);let path;
 if(video){const b=await shrink(video,p=>btn.textContent=`Shrinking video, ${Math.round(p*100)}%`);btn.textContent='Sending video';path=`${uid()}.${{'video/webm':'webm','video/quicktime':'mov'}[b.type]||'mp4'}`;const {error}=await sb.storage.from('videos').upload(path,b,{contentType:b.type,cacheControl:'31536000'});if(error)throw error;o.video_path=path;o.thumb_path=await saveThumb(b,path)}
 try{if(id=='new')id=(await run(sb.from('exercises').insert(o).select('id').single())).id;else await run(sb.from('exercises').update(o).eq('id',id))}catch(e){if(path)await sb.storage.from('videos').remove([path,o.thumb_path].filter(Boolean));throw e}
 if(path&&old.length)await sb.storage.from('videos').remove(old);video=null;dirty={};await refresh('exercises');nav('ex-'+id);say('Saved. Your clients see this version.')},
async fles(f){const id=f.dataset.id,o={topic:val('lt'),title:val('ln'),body:val('lb'),tips:lines('li'),exercise_id:$('#lx').value||null};await run(id=='new'?sb.from('lessons').insert(o):sb.from('lessons').update(o).eq('id',id));dirty={};await refresh('lessons');nav(id=='new'?'learn':'lesson-'+id);say('Lesson saved')}
};
const fail=(e,f)=>{const m=/fetch|network|load failed/i.test(e?.message||'')?'No connection. Please try again.':e?.message||'Something went wrong. Please try again.';const p=f?.querySelector('.err');if(p)p.textContent=m;else say(m);console.warn(e)};
async function guard(fn,btn,f){if(busy)return;busy=true;const t=btn?.textContent;if(btn)btn.disabled=true;try{await fn()}catch(e){fail(e,f)}finally{busy=false;if(btn?.isConnected){btn.disabled=false;if(f)btn.textContent=t}}}

document.addEventListener('click',ev=>{
 const ph=ev.target.closest('[data-photo]');if(ph)return photo(ph);
 const b=ev.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.go){if(!busy)nav(d.go)}else if(d.a){const r=()=>A[d.a](b);A[d.a].constructor.name=='AsyncFunction'?guard(r,b):r()}
 else if(d.cat){cat=d.cat;draw()}else if(d.seg){dr[d.seg]=+d.n;draw()}
 else if(d.set){const l=ses.plan[ses.i].log[d.set];l.d=l.d?0:1;l.d?startRest():stopRest();keep();draw()}
 else if(d.day){const n=+d.day;P.days=P.days.includes(n)?P.days.filter(x=>x!=n):[...P.days,n];draw()}
 else if(d.rm){P.items.splice(+d.rm,1);draw()}else if(d.mv){const k=+d.mv;[P.items[k-1],P.items[k]]=[P.items[k],P.items[k-1]];draw()}});
document.addEventListener('keydown',ev=>{if(ev.key=='Enter'&&ev.target.dataset?.photo)photo(ev.target)});
function photo(el){const p=D.photos.find(x=>x.id==el.dataset.photo),v=document.createElement('div');v.className='shot';v.innerHTML=`<div><button>Close</button>${p.client_id==me.id?'<button>Delete photo</button>':''}</div><img alt="">`;v.querySelector('img').src=el.src;const [c,x]=v.querySelectorAll('button');c.onclick=e=>{e.stopPropagation();v.remove()};if(x)x.onclick=e=>{e.stopPropagation();if(confirm('Delete this photo?'))guard(async()=>{const {error}=await sb.storage.from('photos').remove([p.path]);if(error)throw error;await run(sb.from('photos').delete().eq('id',p.id));await refresh('photos');v.remove();draw()},x)};$('#app').append(v);c.focus()}
document.addEventListener('input',ev=>{const t=ev.target,d=t.dataset;
 if(t.id=='q'){q=t.value;$('#res').innerHTML=res()}
 else if(d.l){ses.plan[ses.i].log[d.i][d.l]=t.value;keep()}else if(d.it)P.items[d.k][d.it]=t.value;else if(d.pf)P[d.pf]=t.value;
 else if(t.id&&!['file','range'].includes(t.type)&&!['lift','addx'].includes(t.id))dirty[t.id]=t.value});
document.addEventListener('change',ev=>{const t=ev.target;
 if(t.id=='lift'){lift=t.value;draw()}
 if(t.id=='addx'&&t.value){P.items.push({ex:t.value,sets:3,reps:'10',weight:0});draw()}
 if(t.id=='vf'&&t.files[0]){video=t.files[0];$('#vp').innerHTML='<video class="vid" controls playsinline></video><p class="sub" style="margin-top:8px">Ready. Tap Save exercise below to send it.</p>';$('#vp video').src=URL.createObjectURL(video)}
 if(t.id=='ph'&&t.files[0]){const file=t.files[0];say('Adding photo');guard(async()=>{const b=await shrinkPhoto(file),path=`${me.id}/${uid()}.jpg`;const {error}=await sb.storage.from('photos').upload(path,b,{contentType:'image/jpeg'});if(error)throw error;try{await run(sb.from('photos').insert({path}))}catch(e){await sb.storage.from('photos').remove([path]);throw e}await refresh('photos');draw();say('Photo saved')})}});
document.addEventListener('submit',ev=>{ev.preventDefault();const f=ev.target,b=f.querySelector('button:not([type=button])'),p=f.querySelector('.err');if(p)p.textContent='';guard(()=>F[f.id](f,b),b,f)});
addEventListener('hashchange',()=>{draw();if(route[0]=='library')backfill().catch(()=>{})});
addEventListener('beforeinstallprompt',e=>{e.preventDefault();install=e});

/* ---------- video stills ---------- */
async function saveThumb(blob,path){try{const j=await thumb(blob);if(!j)return null;const t=path.replace(/\.\w+$/,'')+'.jpg';const {error}=await sb.storage.from('videos').upload(t,j,{contentType:'image/jpeg',cacheControl:'31536000'});return error?null:t}catch(e){console.warn('No still',e);return null}}
const tried=new Set;
async function backfill(){ // videos added before stills existed
 if(!coach()||offline)return;let n=0;
 for(const e of D.exercises.filter(e=>e.video_path&&!e.thumb_path&&!tried.has(e.video_path))){tried.add(e.video_path);
  try{const b=await run(sb.storage.from('videos').download(e.video_path)),t=await saveThumb(b,e.video_path);if(t){await run(sb.from('exercises').update({thumb_path:t}).eq('id',e.id).eq('video_path',e.video_path));n++}}catch(x){console.warn(x)}}
 if(n&&me){await refresh('exercises');if(!busy&&!['workout','plan','edit','write','reset'].includes(route[0]))draw()}
}

/* ---------- start ---------- */
let pending;
const soon=t=>{(soon.t??=new Set).add(t);clearTimeout(pending);pending=setTimeout(async()=>{const x=[...soon.t];soon.t.clear();if(!me)return;try{await refresh(...x);offline=false;if(!busy&&!['workout','plan','edit','write','reset'].includes(route[0]))draw()}catch{}},400)};
async function sync(){if(!me||busy)return;const was=offline;try{await flush()}catch{}try{await load()}catch{}if(!['workout','plan','edit','write','reset'].includes(route[0])||was!=offline&&route[0]=='workout')draw()}
const purge=()=>{try{for(const k of Object.keys(localStorage))if(k.startsWith('bbe:data:'))localStorage.removeItem(k)}catch{}};
sb.auth.onAuthStateChange(e=>{if(e=='SIGNED_OUT')setTimeout(()=>{purge();if(me&&!busy){me=D=ses=null;half=false;queue=[];stopRest();draw()}},0)});
async function boot(){
 const {data:{session},error}=await sb.auth.getSession();
 // No signal and an old login: carry on with what's saved. No login at all: saved client data goes.
 const user=session?.user||(error&&/Retryable/.test(error.name)?ls.get(`sb-${new URL(URL_).hostname.split('.')[0]}-auth-token`)?.user:null);
 if(!user){purge();me=D=null;half=false;return draw()}
 if(session){const {data:l}=await sb.auth.mfa.getAuthenticatorAssuranceLevel();two=l?.nextLevel=='aal2';half=two&&l.currentLevel!='aal2';if(half){me=D=null;return draw()}}
 const id=user.id;me={id};queue=ls.get(kQ())||[];ses=ls.get(kS());
 try{await flush()}catch{}
 try{await load()}catch(e){me=null;draw();return fail(Error('No connection. Please try again.'),$('#flogin'))}
 const p=who(id);
 if(!p?.active){if(!p||!offline){ls.del(kD());await sb.auth.signOut({scope:'local'});me=null;D=null;draw();return fail(Error('This account is paused. Message your coach.'),$('#flogin'))}}
 me=p;if(ses&&!ses.plan?.length)ses=null;
 sb.removeAllChannels();let ch=sb.channel('live');for(const table of['messages','workouts','checkins','bookings','sessions'])ch=ch.on('postgres_changes',{event:'*',schema:'public',table},()=>soon(table));ch.subscribe();
 draw();backfill().catch(()=>{});
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});addEventListener('online',sync);addEventListener('offline',()=>{offline=true;if(me&&!['workout','plan','edit','write'].includes(route[0]))draw()});
boot().catch(e=>{me=null;draw();fail(e)});
// An installed app can stay open for days, so look for a new version whenever it comes back, and reload when nothing would be lost.
let fresh=false;
const EDIT=['login','join','reset','code','workout','plan','edit','write','invite','account'];
const swapIn=()=>{if(!fresh||busy||EDIT.includes(route[0])||Object.values(dirty).some(Boolean)||video)return;fresh=false;location.reload()};
if('serviceWorker' in navigator){
 const had=!!navigator.serviceWorker.controller;
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(had){fresh=true;swapIn()}});
 navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>document.addEventListener('visibilitychange',()=>{if(!document.hidden)r.update().catch(()=>{})})).catch(()=>{});
 addEventListener('hashchange',()=>setTimeout(swapIn,0));
}

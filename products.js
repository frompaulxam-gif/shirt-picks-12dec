'use strict';
let data,links,store,secret,key,vault,busy=false,ready=false,route,rev=0;
const $=s=>document.querySelector(s),page=$('main'),dialog=$('dialog'),utf=new TextEncoder(),dec=new TextDecoder(),cache=new Map();
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const cipher=(iv,name)=>({name:'AES-GCM',iv,additionalData:utf.encode(name)});
const decrypt=(buf,name)=>crypto.subtle.decrypt(cipher(buf.slice(0,12),name),key,buf.slice(12));
async function get(url,opts={}){
 const a=new AbortController(),timer=setTimeout(()=>a.abort(),35000);
 try{let r=await fetch(url,{...opts,credentials:'omit',referrerPolicy:'no-referrer',signal:a.signal});if(!r.ok)throw Error('network');return new Uint8Array(await r.arrayBuffer())}finally{clearTimeout(timer)}
}
const asset=async name=>decrypt(await get(name),name);
async function readVault(){
 let d=JSON.parse(dec.decode(await get(store+'?t='+Date.now(),{cache:'no-store'})));
 let records=JSON.parse(dec.decode(await decrypt(bytes(d.data),'answers')));
 if(!records||Array.isArray(records)||Object.keys(records).length<193)throw Error();
 return records
}
const poseKey=s=>'@pose:'+s.options[0].id;
function applyRecords(records){
 let updated=false;
 for(let s of data.shirts.filter(s=>s.options.length>1)){
   const picked=records[poseKey(s)]?.[0],o=s.options.find(x=>x.id===picked);
   if(picked&&!o)throw Error();
   if(o&&s.pose?.id!==o.id){s.pose=o;updated=true}
 }
 vault=records;ready=true;return updated
}
function allowed(o){return ready&&['S','K'].includes(vault[o.id]?.[0])&&vault[o.original]?.[0]!=='D'}
function updateButtons(){
 for(let btn of document.querySelectorAll('.option')){
  const s=data.shirts.find(x=>x.id===btn.dataset.set),o=s.options.find(x=>x.id===btn.dataset.id);
  btn.disabled=busy||!allowed(o)||btn.classList.contains('chosen')||!btn.parentNode.querySelector('img').naturalWidth;
  if(ready&&!allowed(o))btn.textContent='No longer kept';
 }
}
function message(t){$('#state').textContent=t;$('#state').classList.toggle('ok',t.startsWith('Saved')||t.startsWith('Checking'))}
async function refresh(){
 if(busy||!data)return;
 const epoch=rev;
 try{
  const r=await readVault();if(busy||epoch!==rev)return;
  let changed=applyRecords(r);if(changed)draw();
  message('');updateButtons()
 }catch{if(!busy&&epoch===rev){ready=false;message('Unable to sync. Check your connection and retry.');updateButtons()}}
}
async function selectPose(s,id){
 let o=s.options.find(x=>x.id===id);
 if(busy||!o||s.options.length!==2||!allowed(o)||s.pose?.id===id)return;
 busy=true;rev++;updateButtons();message('Saving…');
 try{
  const k=poseKey(s),latest=await readVault();
  if((latest[k]?.[1]||0)!==(vault[k]?.[1]||0)||!['S','K'].includes(latest[id]?.[0])||latest[o.original]?.[0]==='D'){
    applyRecords(latest);draw();message('Your picks changed on another device. Check the selection.');return
  }
  latest[k]=[id,Math.max(Date.now(),(latest[k]?.[1]||0)+1)];
  const iv=crypto.getRandomValues(new Uint8Array(12)),encrypted=await crypto.subtle.encrypt(cipher(iv,'answers'),key,utf.encode(JSON.stringify(latest)));
  const body=JSON.stringify({data:btoa(String.fromCharCode(...iv,...new Uint8Array(encrypted)))});
  await get(store,{method:'POST',body,headers:{'Content-Type':'application/json'},keepalive:true});
  const check=await readVault();
  if(check[k]?.[0]!==id||check[k][1]!==latest[k][1])throw Error();
  applyRecords(check);draw();message('Saved online · '+s.short+' · '+o.title)
 }catch{message('Save unconfirmed. Check your connection and retry.')}
 finally{busy=false;updateButtons()}
}
function src(f){
 if(!cache.has(f)){
   const entry={};
   entry.promise=asset(f).then(bytes=>{entry.url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));return entry.url}).catch(e=>{cache.delete(f);throw e});
   cache.set(f,entry)
 }
 return cache.get(f).promise
}
async function populate(im){
 const f=im.dataset.key;if(!f)return;
 try{
   const url=await src(f);if(!im.isConnected)return;
   im.src=url;await im.decode();im.classList.remove('error');updateButtons();
 }catch{if(im.isConnected){im.classList.add('error');message('A photo could not load. Tap Retry.');stop()}}
}
function draw(){
 render();
 const mounted=new Set();
 for(let im of page.querySelectorAll('img[data-key]')){mounted.add(im.dataset.key);populate(im)}
 for(let [k,v] of cache)if(!mounted.has(k)&&v.url){URL.revokeObjectURL(v.url);cache.delete(k)}
 updateButtons();
 for(let a of document.querySelectorAll('a[href^="#"]')){if(a.id==='spinNav')a.dataset.go=selected;else if(!a.dataset.go)a.dataset.go=a.getAttribute('href').slice(1);a.href='#'+marker(a.dataset.go)+secret}
}
function marker(go){return go==='poses'?'p':go==='caps'?'h':String(data.shirts.findIndex(x=>x.id===go)+1)}
function go(name){
 route=name;
 history.replaceState(null,'','#'+marker(name)+secret);
 draw();window.scrollTo(0,0)
}

const align=[
[[151,184],[163,181],[162,166],[164,181],[168,175],[167,190],[167,187],[162,176]],
[[150,183],[163,154],[163,155],[166,163],[170,178],[170,177],[170,184],[165,173]],
[[149,179],[187,158],[185,151],[185,170],[184,183],[187,193],[189,183],[188,189]],
[[149,179],[176,157],null,[183,165],[185,166],[186,180],[183,185],[182,176]],
[[150,180],[186,164],null,[187,163],[191,179],[192,197],[189,185],[185,178]]];
let interval,move,active,selected='set0',view='',frames=[];
const pending=()=>data.shirts.filter(s=>!s.pose),optionSrc=o=>o.file;
function stop(){clearInterval(interval);interval=null;if($('#play'))$('#play').textContent='Play'}
function photo(file,label,caption='',fit=''){
 return '<figure><button data-full="'+file+'" aria-label="Enlarge '+label+'"><img class="'+fit+'" data-key="'+file+'" alt="'+label+'"></button><figcaption>'+label+'<small>'+caption+'</small></figcaption></figure>'
}
function pose(s,decision){
 let title=s.title.split(' · ')[0],allow=s.options.length>1;
 let a='<section class="pose '+(s.pose&&!decision?'single':'')+'"><div class="row"><h2>'+(decision?(s.poseTitle):'Pose')+'</h2>';
 if(!decision&&allow)a+='<a href="#poses" class="light">'+(s.pose?'Change':'Choose pose')+'</a>';
 a+='</div>';
 if(!decision){
  if(s.pose)return a+photo(s.pose.file,s.pose.title,allow?'Selected':s.pose.decision,'full')+'</section>';

  return a+'<div class="options">'+s.options.map(o=>photo(optionSrc(o),o.title)).join('')+'</div></section>'
 }

 return a+'<div class="options">'+s.options.map(o=>{const chosen=s.pose?.id===o.id;return '<div>'+photo(o.file,o.title,'Keep')+'<button class="action option '+(chosen?'chosen':'')+'" data-id="'+o.id+'" data-set="'+s.id+'" '+(chosen?'disabled':'')+'>'+(chosen?'Selected':'Use this pose')+'</button></div>'}).join('')+'</div></section>'
}
function counter(){$('#poseNav').textContent='Poses'+(pending().length?' · '+pending().length:'')}
function render(){
 stop();move=null;counter();view=route;const choice=view==='poses',caps=view==='caps';
 for(let [id,b] of [['poseNav',choice],['capNav',caps],['spinNav',!choice&&!caps]])$('#'+id).setAttribute('aria-current',b);
 if(choice){
  page.innerHTML='<span class="eyebrow">Product photos · 12 Dec</span><h1>'+(pending().length?'Choose one pose per shirt':'Poses selected')+'</h1><p class="sub">Choose one for each shirt. Your earlier votes stay unchanged.</p><p id="msg" role="status"></p><div class="choose">'+data.shirts.filter(s=>s.options.length>1).map(s=>pose(s,true)).join('')+'</div>';return
 }
 if(caps){page.innerHTML='<span class="eyebrow">12 Dec · Saved Keeps</span><h1>Headwear</h1><div class="caps">'+data.caps.map(c=>photo(c.file,c.kind,'Keep')).join('')+'</div>';return}
 let s=data.shirts.find(s=>s.id===view)||data.shirts[0];selected=s.id;$('#spinNav').href='#'+s.id;
 let n=data.shirts.indexOf(s),count=s.frames.filter(Boolean).length;
 page.innerHTML='<div class="tabs">'+data.shirts.map(x=>'<a href="#'+x.id+'" aria-current="'+(s===x)+'">'+x.short+'</a>').join('')+'</div><div class="split"><div><div class="stage" tabindex="0" aria-label="Drag or use arrow keys to rotate"><div class="lens"></div><span class="upright"></span><button class="floating">Zoom</button></div><div class="control row"><button id="prev" aria-label="Previous angle">←</button><p>Drag to turn</p><button id="play">Play</button><button id="next" aria-label="Next angle">→</button></div><div class="strip">'+s.frames.map((p,i)=>'<button data-angle="'+i+'" '+(!p?'disabled title="Unavailable"':'')+'>'+i*45+'°</button>').join('')+'</div>'+(count<8?'<div class="note">90° unavailable. You passed on both frames. Playback jumps from 45° to 135°.</div>':'')+'</div><div><div class="eyebrow">'+s.title.split(' · ')[1]+' · '+(count===8?'360° · 8 angles':'7 of 8 angles')+'</div><h1>'+s.title.split(' · ')[0]+'</h1><div class="stills">'+photo(s.frames[0].still,'Front','0°')+photo(s.frames[4].still,'Back','180°')+(s.flat?'<div><p>Flat lay</p><p class="muted">On Mac only</p></div>':'<div><p>Flat lay</p><p class="note">No matching photo</p></div>')+'</div>'+pose(s,false)+'</div></div>';
 const stage=$('.stage'),lens=$('.lens');active=0;
 frames=s.frames.map((p,i)=>{if(!p)return null;let im=new Image(),[top,x]=align[n][i];im.dataset.key=p.file;im.alt=s.short+' '+i*45+'°';im.style.left=(148-x)*100/296+'%';im.style.top=(85-top)*100/520+'%';im.hidden=i!==0;lens.append(im);return im});
 function show(i){active=i;frames.forEach((im,j)=>{if(im)im.hidden=i!==j});$('.upright').textContent=i*45+'°';$('.floating').dataset.full=s.frames[i].file;document.querySelectorAll('.strip button').forEach((b,k)=>b.setAttribute('aria-current',i===k))}
 show(0);move=dir=>{let i=active;do{i=(i+dir+8)%8}while(!s.frames[i]);show(i)};
 for(let b of document.querySelectorAll('[data-angle]'))b.onclick=()=>{stop();show(+b.dataset.angle)};
 $('#play').onclick=async()=>{if(interval)return stop();const current=frames;if(current.some(f=>f&&!f.naturalWidth)){let b=$('#play');b.disabled=true;b.textContent='Loading…';try{await Promise.all(current.filter(Boolean).map(async f=>{f.src=await src(f.dataset.key);await f.decode()}))}catch{message('Photo unavailable. Tap Retry.');b.disabled=false;b.textContent='Play';return}if(current!==frames)return;b.disabled=false;}$('#play').textContent='Pause';move(1);interval=setInterval(()=>move(1),530)};
 $('#prev').onclick=()=>{stop();move(-1)};$('#next').onclick=()=>{stop();move(1)};
 let down=null;
 stage.onpointerdown=e=>{if(e.target.closest('button'))return;stop();down=e.clientX;stage.setPointerCapture(e.pointerId)};
 stage.onpointermove=e=>{if(down===null)return;let d=e.clientX-down;if(Math.abs(d)>Math.min(48,stage.clientWidth/7)){move(d<0?1:-1);down=e.clientX}};
 stage.onpointercancel=stage.onpointerup=stage.onlostpointercapture=()=>down=null;
 document.querySelector('.tabs [aria-current=true]').scrollIntoView({inline:'nearest',block:'nearest'})
}

document.onclick=async e=>{
 const a=e.target.closest('[data-go]');if(a){e.preventDefault();go(a.dataset.go);return}
 let btn=e.target.closest('button');if(!btn)return;
 if(btn.id==='retry'){draw();refresh();return}
 if(btn.dataset.full){
   stop();try{let url=await src(btn.dataset.full);const im=$('dialog img');im.className='';im.src=url;dialog.showModal()}catch{message('Could not load this photo. Tap Retry.')}return
 }
 if(btn.dataset.id)selectPose(data.shirts.find(s=>s.id===btn.dataset.set),btn.dataset.id)
};
$('dialog button').onclick=()=>dialog.close();$('dialog img').onclick=e=>{let im=e.target,x=e.offsetX/im.clientWidth,y=e.offsetY/im.clientHeight;im.classList.toggle('big');im.parentElement.scrollTo(im.clientWidth*x-innerWidth/2,im.clientHeight*y-innerHeight/2)};
onkeydown=e=>{if(!dialog.open&&move&&['ArrowLeft','ArrowRight'].includes(e.key)&&e.target.tagName!=='SELECT'){e.preventDefault();stop();move(e.key==='ArrowRight'?1:-1)}};
async function start(){
 const match=location.hash.match(/^#([ph12345])([a-zA-Z0-9_-]{43})$/);
 if(!match){page.textContent='Private review · Open the full link in Apple Notes.';return}
 try{
   secret=match[2];key=await crypto.subtle.importKey('raw',bytes(secret),'AES-GCM',false,['encrypt','decrypt']);
   const [manifest,review]=await Promise.all(['products.bin','review.bin'].map(async n=>JSON.parse(dec.decode(await asset(n)))));
   store=review.store;data=manifest;
   links=Object.fromEntries(['g','r','c'].map(mode=>[mode,'./#'+mode+secret]));
   $('#review').onchange=e=>{const k=e.target.value;e.target.value='';if(k)location.assign(links[k])};
   $('nav strong').textContent=data.name;$('header').hidden=false;
   route=match[1]==='p'?'poses':match[1]==='h'?'caps':data.shirts[Number(match[1])-1].id;
   message('Checking saved choices…');draw();await refresh();
   document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else refresh()});
   window.ononline=refresh;window.onpageshow=e=>{if(e.persisted)refresh()};
 }catch{page.textContent='Private review unavailable. Open the complete link and reload.'}
}
window.onhashchange=()=>location.reload();start()

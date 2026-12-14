'use strict';
const $=s=>document.getElementById(s),feed=$('feed'),sheet=$('sheet'),zoom=$('zoom'),labels={S:'Superlike',K:'Keep',D:'Pass','':'Cleared'};
const enc=new TextEncoder(),dec=new TextDecoder(),cache=new Map(),loading=new Map(),allowed=new Set(),base='studio12.v1.';
let closeView=false;
// Encrypted list of IDs assigned to a separate batch. Leave the full catalog and sync allowlist intact.
let omitted=new Set();
let key,data,records={},pending={},items=[],index=0,mode,undo=[],posting=false,online=false,timer,toast,locked=false,version=0,serial=Promise.resolve();
function el(tag,parent,txt,cls){let b=document.createElement(tag);if(txt)b.textContent=txt;if(cls)b.className=cls;parent.append(b);return b}
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const opt=(iv,name)=>({name:'AES-GCM',iv,additionalData:enc.encode(name)});
function unseal(b,name){return crypto.subtle.decrypt(opt(b.slice(0,12),name),key,b.slice(12))}
async function seal(value,name){
 let iv=crypto.getRandomValues(new Uint8Array(12)),buf=await crypto.subtle.encrypt(opt(iv,name),key,enc.encode(JSON.stringify(value)));
 return btoa(String.fromCharCode(...iv,...new Uint8Array(buf)))
}
async function request(url,opts={}){
 const c=new AbortController(),t=setTimeout(()=>c.abort(),25000);
 try{let r=await fetch(url,{...opts,signal:c.signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw Error('Unavailable');return new Uint8Array(await r.arrayBuffer())}finally{clearTimeout(t)}
}
async function asset(f){return unseal(await request(f),f)}
async function remote(){
 let obj=JSON.parse(dec.decode(await request(data.store+'?t='+Date.now(),{cache:'no-store'})));
 return JSON.parse(dec.decode(await unseal(bytes(obj.data),'answers')))
}
function merge(remote){
 for(let [id,v] of Object.entries(remote)){
  if(id.startsWith('@pose:')&&allowed.has(id.slice(6))&&Array.isArray(v)&&allowed.has(v[0])&&Number.isSafeInteger(v[1])){
    if(!records[id]||v[1]>records[id][1])records[id]=v;
    continue
  }
  if(!allowed.has(id)||!Array.isArray(v)||!Object.hasOwn(labels,v[0])||!Number.isSafeInteger(v[1]))throw Error('Invalid record');
  if(!records[id]||v[1]>records[id][1]){records[id]=v;delete pending[id]}
 }
}
function persist(){
 const s=JSON.stringify({records,pending});serial=serial.catch(()=>{}).then(async()=>{localStorage.setItem(base+'cache',await seal(JSON.parse(s),'cache'))}).catch(()=>{if(!online)notify('Keep this page open to sync')})
}
function status(){
 const n=Object.keys(pending).length;
 $('status').textContent=n?(online?'Saving…':'Waiting to sync'):(online?'Saved online':'Offline · showing saved picks');
 $('sync').textContent=n?(online?'Saving…':'Sync pending'):(online?'':'Offline');
}
async function sync(){
 if(!data||posting)return;posting=true;
 try{
  const r=await remote();merge(r);online=true;
  for(const [id,v] of Object.entries(records))if(!r[id]||r[id][1]<v[1])pending[id]=v;
  const delta={...pending};if(Object.keys(delta).length){
   const d=JSON.stringify({data:await seal(records,'answers')});
   await request(data.store,{method:'POST',headers:{'Content-Type':'application/json'},body:d,keepalive:true});
   const checked=await remote();merge(checked);
   for(let [id,v] of Object.entries(delta))if(pending[id]===v&&checked[id]?.[1]===v[1]&&checked[id][0]===v[0])delete pending[id]
  }
 }catch{online=false}
 finally{posting=false;persist();refresh();if(online&&Object.keys(pending).length)setTimeout(sync,450)}
}
function notify(s){clearTimeout(toast);$('notice').hidden=false;$('notice').textContent=s;toast=setTimeout(()=>$('notice').hidden=true,2800)}
function choice(i){return records[i.id]?.[0]||''}
function mark(id,v){
 const a=[v,Math.max(Date.now(),1+(records[id]?.[1]||0))];pending[id]=records[id]=a;
 persist();refresh();sync()
}
function loaded(){return feed.children[index]?.classList.contains('loaded')}
function refresh(){
 if(!items.length)return;
 let v=items.map(choice),n=v.filter(Boolean).length;
 $('tally').textContent=n+' / '+items.length;$('undo').hidden=!undo.length;
 $('summary').textContent=['S','K','D'].map(k=>v.filter(a=>a===k).length+' '+labels[k].toLowerCase()).join(' · ');
 $('batch').textContent=(items.length-n)+' to go · '+(mode==='r'?'Original frames':'Graded photos');
 $('tag').textContent=labels[v[index]]&&v[index]?labels[v[index]]:'';$('tag').className=v[index];status();
 for(let b of document.querySelectorAll('.vb')){b.setAttribute('aria-pressed',String(v[index]===b.dataset.v));b.disabled=!loaded()||locked}
 $('inspect').disabled=!loaded();
 if(sheet.open)for(let b of $('gallery').querySelectorAll('button')){let i=Number(b.dataset.index);b.lastChild.className=v[i];b.lastChild.textContent=v[i]?labels[v[i]]:'Unrated';b.setAttribute('aria-current',String(i===index))}
}
function choose(v){
 if(locked||!loaded()||sheet.open||zoom.open)return;
 const item=items[index],old=choice(item);if(old===v)v='';undo.push([item.id,old]);locked=true;mark(item.id,v);
 $('stamp').textContent=labels[v];$('stamp').className=v;$('stamp').hidden=false;
 timer=setTimeout(()=>{locked=false;$('stamp').hidden=true;refresh();if(!v||items[index]!==item||sheet.open||zoom.open)return;
 if(index+1<items.length)jump(index+1,true);else{let i=items.findIndex(v=>!choice(v));if(i>=0)jump(i);else notify('All reviewed')}},230)
}
function cancel(){clearTimeout(timer);locked=false;$('stamp').hidden=true}
$('undo').onclick=()=>{cancel();const [id,v]=undo.pop();mark(id,v);jump(items.findIndex(x=>x.id===id))};
for(let b of document.querySelectorAll('.vb'))b.onclick=()=>choose(b.dataset.v);
async function imageURL(f){
 if(cache.has(f)){let url=cache.get(f);cache.delete(f);cache.set(f,url);return url}
 if(!loading.has(f))loading.set(f,asset(f).then(buf=>{
  const url=URL.createObjectURL(new Blob([buf],{type:new Uint8Array(buf)[0]===137?'image/png':'image/jpeg'}));
  cache.set(f,url);const full=[...cache.keys()].filter(k=>k.startsWith('m/'));
  while(full.length>14){let k=full.shift();if([...document.images].some(i=>i.src===cache.get(k)))continue;URL.revokeObjectURL(cache.get(k));cache.delete(k)}
  return url
 }).finally(()=>loading.delete(f)));
 return loading.get(f)
}
function inspect(im){if(!im?.naturalWidth||locked)return;points.clear();zoom.showModal();detail.onload=()=>transform(1);detail.src=im.src;if(detail.naturalWidth)transform(1)}
$('inspect').onclick=()=>inspect([...feed.children[index].querySelectorAll('img')].at(-1));$('fit').onclick=()=>zoom.close();
async function fill(j){
 const row=items[j],box=feed.children[j];if(!box||box.children.length)return;
 const pair=mode==='c',v=pair?data.studio[row.compare]:null,ref=$('ref').selectedIndex;
 const files=pair?[ref?data.refs[ref-1]:v.before,v.after]:[row.key];
 const myVersion=version;
 try{
  await Promise.all(files.map(async(f,n)=>{
   const parent=pair?el('div',box,'','pane'):box;
   const im=el('img',parent);im.draggable=false;
   if(pair){
    const point=n===0&&ref?(ref===1?[935,260,680]:[1030,270,680]):n===1&&[0,13,27,41,54].includes(row.compare)?[1075,768,898]:v.crop;
    const [cx,cy,w]=point;
    im.style.setProperty('--width',100*(n===0&&ref?1920:2160)/w+'%');
    im.style.setProperty('--left',(50-100*cx/w)+'%');im.style.setProperty('--top',-80*cy/w+'%')
   }im.alt=pair?(n?'Studio grade':$('ref').selectedOptions[0].text):row.label+' · '+row.angle;
   im.onclick=()=>inspect(im);let url=await imageURL(f);if(!im.isConnected)return;im.src=url;await im.decode()
  }));
  if(myVersion===version&&box.isConnected&&box.children.length&&[...box.querySelectorAll('img')].every(i=>i.naturalWidth)){box.classList.add('loaded');if(index===j)refresh()}
 }catch{if(myVersion===version&&box.isConnected&&box.children.length){box.replaceChildren();const b=el('button',box,'Retry photo','btn');b.style.zIndex=2;b.onclick=()=>{box.replaceChildren();fill(j)}}}
}
function show(j,force=false){
 if(!items[j]||(!force&&j===index))return;index=j;
 const row=items[j],s=row.group;
 try{sessionStorage.setItem(base+mode,'id:'+items[index].id)}catch{}
 if(force||$('shirt').value!==String(s.first)||$('chips').dataset.set!==String(s.first)){
  $('shirt').value=String(s.first);$('chips').dataset.set=String(s.first);$('chips').replaceChildren();
  for(let [a,k] of s.angles){let b=el('button',$('chips'),a);b.onclick=()=>jump(k)}
 }
 for(let b of $('chips').children){
  let on=b.textContent===row.angle;b.setAttribute('aria-current',String(on));
  if(on)$('chips').scrollLeft=b.offsetLeft-$('chips').offsetLeft-($('chips').clientWidth-b.offsetWidth)/2
 }
 $('angle').textContent=row.label;
 $('variant').textContent=mode==='r'?row.angle+' · '+row.variant:s.id==='fronts'?'Front':row.angle;
 fill(j);fill(j+1);fill(j-1);
 for(let i=0;i<items.length;i++)if(Math.abs(i-j)>2&&feed.children[i].children.length){feed.children[i].replaceChildren();feed.children[i].classList.remove('loaded')}
 refresh()
}
function jump(i,animate=false){
 if(!items[i])return;
 if(!animate)show(i,true);
 feed.scrollTo({top:i*feed.clientHeight,behavior:animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'});
 if(!animate)refresh()
}
$('shirt').onchange=()=>jump(+$('shirt').value);
feed.onscroll=()=>{if(feed.clientHeight)show(Math.round(feed.scrollTop/feed.clientHeight))};
new ResizeObserver(()=>{if(items.length)feed.scrollTop=index*feed.clientHeight}).observe(feed);
function use(m,select){
 cancel();undo=[];mode=m;version++;items=[];feed.replaceChildren();$('shirt').replaceChildren();$('chips').replaceChildren();
 $('app').dataset.mode=m;$('comparison').hidden=m!=='c';$('empty').hidden=true;$('rail').hidden=$('inspect').hidden=false;
 for(let b of document.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===m));
 const sets=m==='r'?data.raw.shirts:m==='g'?data.grades.shirts:[];
 if(m==='c')data.studio.forEach((r,i)=>{
  if(sets.at(-1)?.name!==r.shirt)sets.push({name:r.shirt,items:[]});
  sets.at(-1).items.push({id:r.id,key:r.after,label:r.shirt,angle:r.label,compare:i})
 });
 let pos;try{pos=sessionStorage.getItem(base+m)}catch{}
 // Restore old numeric positions against the complete list, before filtering.
 if(!select&&pos!==null&&pos!==undefined){
  select=pos.startsWith('id:')?pos.slice(3):sets.flatMap(s=>s.items)[Number(pos)]?.id;
 }
 for(let s of sets){
  const visible=s.items.filter(row=>!omitted.has(row.id));
  if(!visible.length)continue;
  const group={first:items.length,angles:new Map(),id:s.id,name:s.name};
  $('shirt').add(new Option(s.name,group.first));
  for(let v of visible){if(!group.angles.has(v.angle))group.angles.set(v.angle,items.length);items.push({...v,group});el('div',feed,'',m==='c'?'slide dual':'slide')}
 }
 let j=items.findIndex(i=>i.id===select);
 if(j<0&&m==='g')j=items.findIndex(i=>!choice(i));
 jump(items[j]?j:0)
}
for(let b of document.querySelectorAll('[data-view]'))b.onclick=()=>{
 if(mode===b.dataset.view)return;
 const retain=mode!=='r'&&b.dataset.view!=='r'?items[index]?.id:null;use(b.dataset.view,retain)
};
$('crop').onclick=()=>{closeView=!closeView;feed.classList.toggle('close',closeView);$('crop').textContent=closeView?'Full pair':'Detail';$('crop').setAttribute('aria-pressed',String(closeView))};
$('ref').onchange=()=>use('c',items[index].id);
const pan=$('pan'),detail=$('detail'),points=new Map();
let scale=1,x=0,y=0;
function transform(s=scale,px=0,py=0,dx=0,dy=0){
 const w=pan.clientWidth,h=pan.clientHeight,k=Math.min(w/detail.naturalWidth,h/detail.naturalHeight);
 const clamp=(v,limit)=>Math.min(Math.max(0,limit),Math.max(Math.min(0,-limit),v));
 s=Math.min(10,Math.max(1,s));
 x=clamp(px+(x-px)*s/scale+dx,(detail.naturalWidth*k*s-w)/2);
 y=clamp(py+(y-py)*s/scale+dy,(detail.naturalHeight*k*s-h)/2);
 scale=s;detail.style.transform='translate('+x+'px,'+y+'px) scale('+s+')';
 $('ratio').textContent=scale===1?'Fit':scale.toFixed(1)+'×';$('less').disabled=s===1;$('more').disabled=s===10
}
zoom.onclose=()=>{detail.removeAttribute('src');points.clear()};
$('more').onclick=()=>transform(scale*1.6);$('less').onclick=()=>transform(scale/1.6);$('ratio').onclick=()=>transform(1);
function measure(){
 const [a,b=a]=points.values();
 return [(a.clientX+b.clientX-pan.clientWidth)/2,(a.clientY+b.clientY-pan.clientHeight)/2,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)||1]
}
pan.onpointerdown=e=>{pan.setPointerCapture(e.pointerId);points.set(e.pointerId,e)};
pan.onpointerup=pan.onpointercancel=pan.onlostpointercapture=e=>points.delete(e.pointerId);
pan.onpointermove=e=>{
 if(!points.has(e.pointerId))return;
 const [a,b,c]=measure();points.set(e.pointerId,e);const [u,v,w]=measure();
 transform(scale*w/c,a,b,u-a,v-b)
};
pan.ondblclick=e=>transform(scale===1?2.5:1,e.clientX-pan.clientWidth/2,e.clientY-pan.clientHeight/2);
pan.onwheel=e=>{e.preventDefault();transform(scale*Math.exp(-e.deltaY/400),e.clientX-pan.clientWidth/2,e.clientY-pan.clientHeight/2)};
const lazy=new IntersectionObserver(entries=>{for(let entry of entries)if(entry.isIntersecting){
 const im=entry.target;lazy.unobserve(im);imageURL(im.dataset.f).then(url=>{if(im.isConnected)im.src=url}).catch(()=>im.alt='Open photo')
}},{root:sheet,rootMargin:'180px'});
$('picks').onclick=()=>{
 let list=$('gallery');list.replaceChildren();let group;
 for(let [j,r] of items.entries()){
  if(j===r.group.first){el('h3',list,r.group.name);group=el('div',list,'','thumbs')}
  let b=el('button',group);b.dataset.index=j;
  const im=el('img',b);im.alt=r.angle;im.dataset.f='t/'+r.key.slice(2);lazy.observe(im);
  el('strong',b,r.angle+(mode==='r'?' · '+r.variant:''));el('span',b);
  b.onclick=()=>{sheet.close();jump(j)}
 }
 sheet.showModal();refresh();let current=list.querySelector('[aria-current=true]');if(current)current.scrollIntoView({block:'center'});if(index<5)sheet.scrollTop=0
};
$('close').onclick=()=>sheet.close();sheet.onclose=()=>{lazy.disconnect();$('gallery').replaceChildren()};
let swipe;
feed.addEventListener('touchstart',e=>{swipe=e.touches.length===1?e.touches[0]:null},{passive:true});
feed.addEventListener('touchend',e=>{if(!swipe||mode!=='c')return;const dx=e.changedTouches[0].clientX-swipe.clientX,dy=e.changedTouches[0].clientY-swipe.clientY;if(Math.abs(dx)>Math.max(60,Math.abs(dy)*2))jump(index+(dx<0?1:-1));swipe=null},{passive:true});
document.onkeydown=e=>{
 if(!data||e.metaKey||e.ctrlKey||e.altKey||e.repeat||zoom.open||sheet.open||e.target.tagName==='SELECT')return;
 if(['ArrowDown','ArrowUp','ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();jump(index+(['ArrowDown','ArrowRight'].includes(e.key)?1:-1))}
 else if(['s','k','d'].includes(e.key))choose(e.key.toUpperCase());else if(e.key==='z')$('inspect').click()
};
async function start(){
 const match=location.hash.match(/^#([grc])([a-zA-Z0-9_-]{43})$/);
 if(!match){$('lock').textContent='Private review · Open the complete link in Apple Notes.';return}
 try{
  key=await crypto.subtle.importKey('raw',bytes(match[2]),'AES-GCM',false,['encrypt','decrypt']);
  data=JSON.parse(dec.decode(await asset('review.bin')));
  for(let s of [...data.grades.shirts,...data.raw.shirts])for(let row of s.items)allowed.add(row.id);
  omitted=new Set(JSON.parse(dec.decode(await unseal(bytes('j+ePSMjISrtErXaCWoXQe/D2d3GAl6njmrDuskuu9kgl7Eiblhc5AfKus9LnKMGwIQzpiziJJ0qsQ4rv39qxPMFSVA3N2Jm2jTfUMgx/+oJWOsrjoy+emfpuyB0wyh5bROtOUBXTlFX9jexgYwvMLx8DYa3TjuC23Pnrk5mokfOpbbHriKM4Zv7uy32dwz3bbzuviBTTf7zbRJByHDE7uR4J0UtQcfMx2/HW3TjCB6HuTeyZFvWCknwszLRwxq/+XGApDMvodoqO7mJ1XMWnGbcLo6cH4WqE5QgUXqot61+qtlBD0KZhf/w/bowQEEXMkDuOWB+Hzj6lDAa8Fv7vzzqJnCOhR0R/umo4YCShoISyR9mOkZuKCfE6npb/OuMc/qBSAa2Ad7Rxpzd/7UipCesM8Jrw/FzPNjVln+UvpgRgFBkLQ1U6vkhLY6oyspXSDlizla2MwNbCUH+JB67xn1IK6gM/vHvI0/2/bIoDUcuhvUv/f+LakOSFDxtnaEAG/b7AalG4r9QtivENiS3K5tVg5ClgNGygy37/N4oU1WkybyBqlClJvxBfVbaA/zZIN5u5exWcxGb96n4MK+4OUadDEvk9w/q9IMciB5B7sQDyVW5mupQoH6z7bLyYd2Zhl8/+bRvAeRiU4xCXoizW13P1dm2srxlgJcVAZAEZenYhQ1FV+29uopeIKEGIi9fNkja+A6v87xqT6qbME32MbV/P+IZgD565Mney2ymnn3Y6I5xDijgsynP2c7bVJDHT9ZVWYb3djFyBKPJmAmRgkY4jX5QUjXPh840bBxEvN6A9MTmJg+7xJjFefqwUz0WOshqEzp1dtECOZOrgB0Z+oh5QbRQGcC6rUPl0uqy4qjTiSJInDCxNwLFK1NGJmEw1sQH8Mw7eMOk8JfOOQajjrJ+wdSuz+7QdqY0rr9xyRrC6/8PduDs6sMtenTsf1TBf13vbqPcl4NdSjgmT6VmnLOF36aTXCvPUsq8jAkS9KBTHvf1c6uU1yGkGKAErseCnYfyrHqAB93RSmzNMq8PVUL/SD0+Dd4ERQdcIS+yAqVr6NDF62hB+8Mu2xeX0B2oilcUIHNMcgbTES5H4VyNgedOHEftQ1zcaNho6oU2YpUTa8fycbZrHqht0BZHVjf4EDhdAHN7JTtubre5grDL1OvPus0Hjabyn8E2IyLgwStUfoLhr5et5eKDawwNUG25IGadPLsvN9jK4qxwudqFsyyg7DvHw1gMiu6yrvbthXap+cHQwTolL+mu0ejok8GxVU29SIL+ZgaYGjumJknIWYPBLgI8QZitDbzdIA6tBvDPgfEv0A3/Rq3czZqnjfPYahjE75tGG5ncLH0Mp+TnjDGk2vX3ubgD1ba0ciBq4rXbDU5E2lm4DlavYDXFKJXri4eZiaGNEcmfw/UcSQosSO5EHG3pgj/v160/4sa89uFgm17v4JZESkd6pgsp+TJ4LWd5/jWHOZYY7aqqHzFg7aBQjargCJ3p0Qty8PrvqkO0+XR2/q0KZcoWAyyHUV1kUWG1NcAyyXz7pqyeawCXublBhS8ZnjqE+vkOfNi/MNPh/NeCO7YfLLsNnp/EoBfR0bnZAwgHj3yDZcFgs8afNuzPogYkAnSpdxix2bScRoZSvFL0lConVHTw49IwG7IBQSUfS3vHiDWlwP+jqYnyK+jZMgnjSmVoMD1ugZ/bHgX0MgUQxwUIt/g=='),'omit-v1'))));
  $('products').onclick=()=>location.assign('products.html#p'+match[2]);
  merge(data.initial);
  try{let local=JSON.parse(dec.decode(await unseal(bytes(localStorage.getItem(base+'cache')),'cache')));merge(local.records);pending=local.pending}catch{}
  let r=remote().then(result=>{merge(result);online=true;refresh()}).catch(()=>{online=false;refresh()});
  await Promise.race([r,new Promise(ok=>setTimeout(ok,2200))]);
  $('lock').hidden=true;$('app').hidden=false;use(match[1]);if(Object.keys(pending).length)sync();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});window.ononline=sync;
  setInterval(()=>{if(!document.hidden)sync()},20000)
 }catch{$('lock').textContent='Review unavailable. Check the complete private link and reload.'}
}
window.onhashchange=()=>location.reload();start()

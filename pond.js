'use strict';
const { Engine, Bodies, Body, Composite, Events, Vertices, Sleeping } = Matter;
const canvas = document.querySelector('canvas');
// The frame's drawing context. While a phone makes a stone's kept picture (drawStone) it
// stands for that picture's context, and devX, devY are where that picture sits on the
// frame in device pixels (drawing in device pixels takes them off).
let ctx = canvas.getContext('2d'), devX = 0, devY = 0;
const names = ['Pebble','Carnelian','Jade','Amethyst','Amber','Lapis','Rose quartz','Serpentine','Moonstone'];
// Sizes follow the Watermelon Game's proportions (an 8x spread from smallest to
// largest, each piece's diameter relative to the square root of the play area),
// scaled to this basin below the waterline (about 360,000 px², so a root of ~600).
// Every stone 30% larger than the first tuning (38 ... 308). (A 10% shrink was tried and
// undone: the deeper basin has room for them.)
const STONE_SCALE = 1.3;
const widths = [38,50,65,84,109,141,183,237,308].map(w=>Math.round(w*STONE_SCALE));
// The background is shown 25% taller than painted (BG_STRETCH), stretched about the row
// BG_ANCHOR, the bottom of the desktop view: the floor stays where it was, the surface
// rises and the water gets deeper. Everything traced on the picture (rock faces, floor,
// waterline, foam, plants, fish depths, gulls) is written in picture rows and placed in the
// world through py(); ipy() goes back. Stones, plants and other sprites keep their size.
const BG_STRETCH = 1.25, BG_ANCHOR = 900;
const py = y => BG_ANCHOR+(y-BG_ANCHOR)*BG_STRETCH, ipy = y => BG_ANCHOR+(y-BG_ANCHOR)/BG_STRETCH;
// W, H: the lake picture (art/lake.webp) in picture units. The stone is held a little
// closer to the risen water than before (100 instead of 111), which leaves room for it under
// the scores on a desktop screen.
const W = 1672, H = 941, water = py(381), origin = {x:835,y:water-100};
// Danger timing at 60 steps per second: a settled stone above the waterline turns the
// line slowly red over the whole three seconds it may stay there; then the game ends.
const DANGER_WARN = 0, DANGER_END = 180;
const SPLASH_FRAMES = 16, SPLASH_FRAME_TIME = .035, SPLASH_W = 315, SPLASH_H = 292, SPLASH_BASE = 278;
// art/bubbles.webp: three painted bubbles (small, medium, large) side by side, 128 px each,
// already see-through. Each bubble is a particle of its own.
// A phone (a touch pointer) keeps at most half as many bubbles, and lets half as many go
// on a plunge (BUBBLE_PHONE).
const BUBBLE_PHONE = matchMedia('(pointer: coarse)').matches ? .5 : 1;
const BUBBLE_CELL = 128, BUBBLE_LIMIT = Math.round(600*BUBBLE_PHONE);
// A stone's first plunge into the lake drags a gulp of air down with it: PLUNGE.base +
// PLUNGE.perTier bubbles, let go over PLUNGE.frames frames once it is most of the way in (only the first
// time it enters, not after a skip or when it bobs back in).
const PLUNGE={base:110,perTier:14,frames:16,width:.55,carry:[.6,.9],edge:.3,size:[2.2,11]};
// Bubbles belong to the upper water: none start deeper than BUBBLE_DEEP below the surface,
// and they fade out over the band that ends there.
const BUBBLE_DEEP = 170, BUBBLE_FADE = 110;
// Some bubbles last until they reach the surface and burst there (POP_CHANCE of a bubble
// of radius r, from POP_MIN_R up; the bigger, the likelier). art/bubble-pop.webp: the burst,
// 9 frames of POP_W x POP_H (3 x 3), made see-through like the bubbles; POP_BASE is the
// row of a frame that sits on the surface, POP_DOME the bubble's width in the first frame,
// which is drawn POP_GROW times the bubble's own width. It plays fast, POP_FRAME_TIME a frame.
const POP_FRAMES = 9, POP_W = 246, POP_H = 135, POP_BASE = 126, POP_DOME = 116, POP_GROW = 1.3;
const POP_FRAME_TIME = .035, POP_MIN_R = 2, POP_LIMIT = 40, POP_CHANCE = r => Math.min(.45, .05 + .05 * r);
// Traced in lake-image pixels after aligning the annotated screenshot to the original.
const LEFT_PIC = [[-80,-1400],[-80,-240],[35,0],[145,86],[296,174],[350,205],[404,363],[408,496],[440,539],[450,681],[467,721],[486,869]];
const RIGHT_PIC = [[1730,-1400],[1730,-240],[1640,0],[1510,125],[1409,185],[1321,271],[1215,523],[1180,565],[1165,682],[1144,731],[1113,866]];
const left = LEFT_PIC.map(([x,y])=>[x,py(y)]), right = RIGHT_PIC.map(([x,y])=>[x,py(y)]);
const bedHeight = x => py(869-(x-486)*3/627);
// The floor's slope, steeper by the stretch.
const FLOOR_TILT = Math.atan2(-3*BG_STRETCH,627);
let engine, stones, queue, current, next, score, aim, ready, over, splashes, ripples, bubbles, pops=[], best=0;
let lineRed=0, dragging=null, pendingCast=false;
let view, audio, effectsBus;
const soundtrack=document.querySelector('#soundtrack');
soundtrack.volume=.19;
function preference(key){
  try{return localStorage.getItem('stillwater.'+key)!=='off'}catch{return true}
}
let enabled=preference('effects'),musicEnabled=preference('music');
function updateControl(id,on,icon,label,key){
  const button=document.querySelector('#'+id);
  button.setAttribute('aria-pressed',String(on));
  button.title=(on?'Mute ':'Unmute ')+label;
  button.querySelector('img').src='art/'+icon+(on?'':'-off')+'.svg';
  try{localStorage.setItem('stillwater.'+key,on?'on':'off')}catch{}
}
function playMusic(){
  if(musicEnabled&&soundtrack.paused)soundtrack.play().catch(()=>{});
}
try { best=Number(localStorage.stillwaterBest)||0 } catch {}
const loadImage = src => new Promise((resolve,reject)=>{
  const image=new Image(); image.onload=()=>resolve(image); image.onerror=reject; image.src=src;
});
// Desktops (a fine pointer) get the background at twice the resolution; phones keep the
// lighter one. BG is the picture's pixels per world unit, so sources are read in its scale.
// (From 3 to 4 December 2026 the background was another picture with a looping video of the
// lake; both were taken out, the video to lighten the game on phones.)
const BG_HQ=matchMedia('(pointer: fine)').matches;
let BG=1;
let lake, lakeTop, lakeBottom, foamA, foamB, sprites, models, gullSheet, distantFish, closeFish, channelMask, heldAngle, splashSheet, bubbleSheet, popSheet;
// The sound engine (Web Audio) is made and started only inside a tap the browser counts as
// one (SOUND_TAPS: on iOS a finger lifting, a click or a key, not a finger touching down);
// Safari keeps one made or started outside such a tap stopped, even after later taps. If
// one has still not started SOUND_RETRY ms after a tap asked it to, the next tap replaces
// it with a new one.
const SOUND_TAPS=['pointerup','touchend','click','keydown'],SOUND_RETRY=600;
let soundSessionSet=false,soundAsked=0;
function unlock(){
  if(!enabled)return;
  const Engine=window.AudioContext||window.webkitAudioContext;
  if(!Engine||(audio&&audio.state==='running'))return;
  const now=performance.now();
  if(audio&&now-soundAsked<SOUND_RETRY)return;
  if(audio){try{audio.close()}catch{}audio=null;soundStats.remade++}
  // Sound plays even with a phone's silent switch on, like the music (iOS 17 and later).
  if(!soundSessionSet){soundSessionSet=true;try{if(navigator.audioSession)navigator.audioSession.type='playback'}catch{}}
  audio=new Engine();effectsBus=audio.createGain();effectsBus.gain.value=1.85;
  const limiter=audio.createDynamicsCompressor();limiter.threshold.value=-8;
  effectsBus.connect(limiter);limiter.connect(audio.destination);
  soundAsked=now;soundStats.starts++;
  audio.resume().catch(e=>{soundStats.error='resume: '+(e&&e.name||e)});
  // iOS lets sound out of a page only after it has played something inside a tap: one
  // silent sample.
  try{const quiet=audio.createBufferSource();quiet.buffer=audio.createBuffer(1,1,22050);quiet.connect(audio.destination);quiet.start(0)}catch{}
  loadSampleBuffers();
}
for(const type of SOUND_TAPS)
  document.addEventListener(type,()=>{soundStats.taps++;unlock()},{capture:true,passive:true});
function tone(freq,end,length,volume,type='sine',delay=0){
  if(!audio||!enabled)return;
  const time=audio.currentTime+delay,osc=audio.createOscillator(),gain=audio.createGain();
  osc.type=type;osc.frequency.setValueAtTime(freq,time);osc.frequency.exponentialRampToValueAtTime(end,time+length);
  gain.gain.setValueAtTime(.0001,time);gain.gain.exponentialRampToValueAtTime(volume,time+.009);gain.gain.exponentialRampToValueAtTime(.0001,time+length);
  osc.connect(gain);gain.connect(effectsBus);osc.start(time);osc.stop(time+length+.01);
}
const samplePools=new Map();
// Stone knocks (Kenney Impact Sounds): two stones meet with a rock blow and a little
// crumble, a stone against the cliff with one clean dry knock, the sandy floor with a
// soft gritty thud.
// Merging rings one metal note, climbing a major scale with the size of the new stone:
// two Pebbles give the base note, and a chain of merges plays up the scale.
const MERGE_NOTE='impactMetal_heavy_003.ogg',MERGE_SCALE=[0,2,4,5,7,9,11,12,14];
function playMergeNote(t){playSample(MERGE_NOTE,.5,2**(MERGE_SCALE[Math.min(MERGE_SCALE.length-1,t-1)]/12))}
// One knock per size band, smallest stones first (tiers 0-1, 2-3, 4-5, 6-7, 8).
const STONE_KNOCKS=[1,0,2,3,4].map(i=>'impactMining_00'+i+'.ogg');
const knockFor=tier=>STONE_KNOCKS[Math.min(STONE_KNOCKS.length-1,Math.floor(tier*STONE_KNOCKS.length/names.length))];
// The least speed into a cliff that counts as knocking a stone against it.
const CLIFF_HIT_SPEED=2.5;
const CLIFF_KNOCKS=[0,1,2,3,4].map(i=>'impactGeneric_light_00'+i+'.ogg');
const FLOOR_THUDS=['footstep_concrete_001.ogg','footstep_concrete_002.ogg'];
const anyOf=list=>list[Math.floor(Math.random()*list.length)];
for(const file of ['cast.wav','bubble_02.ogg','splash_03.ogg',...STONE_KNOCKS,...CLIFF_KNOCKS,...FLOOR_THUDS,'impactGlass_light_003.ogg',MERGE_NOTE]){
  const clip=new Audio('sounds/'+file);
  clip.preload='auto';samplePools.set(file,[clip]);
}
// The effects play through Web Audio once each is fetched and decoded: on iOS an <audio>
// element playing the music keeps the effects' own <audio> elements silent. Opened as a
// file (no fetching there), or for a sound the browser cannot decode, they play through
// <audio> elements as before. At most SAMPLE_VOICES of one sound at a time.
// A browser that cannot read Ogg here (older iPhones) gets the WAV copy in sounds/wav/.
const sampleBuffers=new Map(),sampleVoices=new Map(),SAMPLE_VOICES=4;
const soundStats={decoded:0,wav:0,failed:[],webAudio:0,element:0,last:'',taps:0,starts:0,remade:0,error:''};
let samplesRequested=false;
function decodeSample(path){
  return fetch(path).then(r=>r.ok?r.arrayBuffer():Promise.reject(r.status))
    .then(data=>new Promise((resolve,reject)=>audio.decodeAudioData(data,resolve,reject)));
}
function loadSampleBuffers(){
  if(samplesRequested||!audio||location.protocol==='file:')return;
  samplesRequested=true;
  const oggFirst=new window.Audio().canPlayType('audio/ogg; codecs="vorbis"')!=='';
  for(const file of samplePools.keys()){
    const wav=file.endsWith('.ogg')?'sounds/wav/'+file.replace(/.ogg$/,'.wav'):null;
    const first=!oggFirst&&wav?wav:'sounds/'+file,second=first===wav?'sounds/'+file:wav;
    decodeSample(first).then(b=>[b,first],e=>second?decodeSample(second).then(b=>[b,second]):Promise.reject(e))
      .then(([buffer,path])=>{sampleBuffers.set(file,buffer);soundStats.decoded++;if(path.endsWith('.wav')&&file.endsWith('.ogg'))soundStats.wav++})
      .catch(()=>soundStats.failed.push(file));
  }
}
function playSample(file,volume,rate=1){
  if(!enabled)return;
  const buffer=sampleBuffers.get(file);
  soundStats.last=file;
  if(buffer&&audio&&audio.state==='running'){
    soundStats.webAudio++;
    if((sampleVoices.get(file)||0)>=SAMPLE_VOICES)return;
    if(audio.state!=='running')audio.resume().catch(()=>{});
    const source=audio.createBufferSource(),gain=audio.createGain();
    source.buffer=buffer;source.playbackRate.value=rate;gain.gain.value=Math.min(1,volume);
    source.connect(gain);gain.connect(audio.destination);
    sampleVoices.set(file,(sampleVoices.get(file)||0)+1);
    source.onended=()=>sampleVoices.set(file,sampleVoices.get(file)-1);
    source.start();return;
  }
  soundStats.element++;
  const pool=samplePools.get(file);
  let clip=pool.find(a=>a.paused||a.ended);
  if(!clip){
    if(pool.length>=4)return;
    clip=pool[0].cloneNode();pool.push(clip);
  }
  clip.currentTime=0;clip.volume=Math.min(1,volume);
  clip.preservesPitch=false;clip.playbackRate=rate;
  clip.play().catch(e=>{soundStats.error='element: '+(e&&e.name||e)});
}
document.querySelector('#sound').onclick=()=>{
  enabled=!enabled;unlock();
  if(!enabled)for(const pool of samplePools.values())for(const clip of pool)clip.pause();
  if(effectsBus)effectsBus.gain.setTargetAtTime(enabled?1.85:0,audio.currentTime,.008);
  updateControl('sound',enabled,'volume','sound effects','effects');playMusic();
};
document.querySelector('#music').onclick=()=>{
  musicEnabled=!musicEnabled;
  if(musicEnabled)playMusic();else soundtrack.pause();
  updateControl('music',musicEnabled,'music','music','music');
};
updateControl('sound',enabled,'volume','sound effects','effects');
updateControl('music',musicEnabled,'music','music','music');
playMusic();
// With ?sound-check in the address, a line at the top shows what the sound is doing, to
// read on a phone where there is no console.
if(new URLSearchParams(location.search).has('sound-check')){
  const line=document.createElement('pre');
  line.style.cssText='position:fixed;left:8px;right:8px;top:8px;z-index:9;margin:0;padding:8px;background:#000c;color:#fff;font:12px/1.4 monospace;white-space:pre-wrap;pointer-events:none';
  document.body.append(line);
  setInterval(()=>{
    const ogg=new window.Audio().canPlayType('audio/ogg; codecs="vorbis"')||'no';
    line.textContent=`context: ${audio?audio.state:'none'}  session: ${navigator.audioSession?navigator.audioSession.type:'n/a'}  ogg: ${ogg}
decoded: ${soundStats.decoded}/${samplePools.size} (wav ${soundStats.wav})  failed: ${soundStats.failed.join(', ')||'none'}
played: web audio ${soundStats.webAudio}, element ${soundStats.element}  last: ${soundStats.last||'-'}
effects: ${enabled?'on':'off'}  music: ${musicEnabled?(soundtrack.paused?'paused':'playing'):'off'}
taps: ${soundStats.taps}  engines: ${soundStats.starts} (replaced ${soundStats.remade})  error: ${soundStats.error||'none'}
${(navigator.userAgent.match(/OS [0-9_]+|Version.[0-9.]+|Chrome.[0-9]+/g)||[]).join(' ')}`;
  },400);
}
// New stones come from the four smallest tiers, as the Watermelon Game drops its smallest fruits.
let spawnTiers=4;
const pick=()=>Math.floor(Math.random()*spawnTiers);
function updateScore(){
  if(score>best){best=score;try{localStorage.stillwaterBest=best}catch{}}
  document.querySelector('#best').textContent=best;document.querySelector('#score').textContent=score;
  document.querySelector('#next').innerHTML='<small>Next</small><img src="art/next-'+next+'.webp" alt="'+names[next]+'">';
}
function bank(points,outer){
  for(let i=1;i<points.length;i++){
    const [ax,ay]=points[i-1],[bx,by]=points[i];
    const vertices=[{x:outer,y:ay},{x:ax,y:ay},{x:bx,y:by},{x:outer,y:by}];
    const center=Vertices.centre(vertices);
    Composite.add(engine.world,Bodies.fromVertices(center.x,center.y,[vertices],{isStatic:true,label:"Cliff",friction:.015,frictionStatic:0,restitution:.08}));
  }
}
function reset(){
  // Sleeping: a stone that has stayed still for a second is left out of the physics until
  // something knocks it, so a settled pile stops for good instead of creeping.
  engine=Engine.create({enableSleeping:true});engine.gravity.y=2.4;
  bank(left,-300);bank(right,W+300);
  Composite.add(engine.world,Bodies.rectangle(W/2,bedHeight(W/2)+35,W,70,{isStatic:true,angle:FLOOR_TILT}));
  tally=null;tallies=[];startChain();noteRunStart();
  stones=[];splashes=[];ripples=[];bubbles=[];pops=[];bursts=[];shards=[];cavities=[];queue=[];aim=null;dragging=null;pendingCast=false;lineRed=0;ready=score=0;over=false;current=pick();heldAngle=Math.random()*Math.PI*2;next=pick();updateScore();
  document.querySelector('.panel').hidden=true;document.body.classList.remove('over');
  const lastImpact={stone:-Infinity,cliff:-Infinity,bed:-Infinity};
  Events.on(engine,'collisionStart',({pairs})=>{
    for(const {bodyA:a,bodyB:b,collision} of pairs){
      if(a.tier!==undefined&&a.tier===b.tier)queue.push([a,b]);
      // Touching anything under water ends the free spin (a brush with the cliff in the air does not).
      for(const s of [a,b])if(s.wet>.3)s.landed=true;
      const kind=a.label==='Cliff'||b.label==='Cliff'?'cliff':a.isStatic||b.isStatic?'bed':'stone';
      const normal=collision.normal;
      const speed=Math.abs((a.velocity.x-b.velocity.x)*normal.x+(a.velocity.y-b.velocity.y)*normal.y);
      const now=engine.timing.timestamp;
      if(speed<.45||now-lastImpact[kind]<55)continue;
      lastImpact[kind]=now;
      // A real knock on the cliff (not a stone leaning on it) counts for the journal.
      // The stone remembers the throw it knocked on and which cliffs it knocked this throw.
      if(kind==='cliff'&&speed>=CLIFF_HIT_SPEED){
        const s=a.label==='Cliff'?b:a;
        if(s.tier!==undefined)s.knockThrow=throwId;
        noteCliff();
      }
      // A knock under water shakes a few small bubbles loose from between the stones.
      if(kind==='stone'&&speed>1.1){const c=collision.supports&&collision.supports[0]||{x:(a.position.x+b.position.x)/2,y:(a.position.y+b.position.y)/2};
        if(c.y>water+8)emitAt(c.x,c.y,2+Math.floor(Math.random()*2+Math.min(2,speed/4)),3.2);
        // A hard knock (two different stones: matching ones merge) strikes sparks.
        if(speed>=KNOCK_SPARKS.speed&&a.tier!==b.tier)addKnockSparks(Math.min(a.tier,b.tier),c.x,c.y,speed)}
      const gain=.035+Math.min(1,speed/12)*.13;
      // On the cliff and floor bigger stones knock lower; a little random pitch keeps repeats from sounding alike.
      const big=Math.max(a.tier||0,b.tier||0),wobble=.94+.12*Math.random();
      // Two stones: always the smaller one's knock.
      if(kind==='stone')playSample(knockFor(Math.min(a.tier,b.tier)),.14+gain*2.2,.97+.06*Math.random());
      else if(kind==='cliff')playSample(anyOf(CLIFF_KNOCKS),.2+gain*3.4,(1.05-.04*big)*wobble);
      else playSample(anyOf(FLOOR_THUDS),.18+gain*3,(.78-.025*big)*wobble);
    }
  });
}
function add(t,x,y){
  const b=Bodies.fromVertices(x,y,[models[t].points.map(p=>({...p}))],{friction:.8,frictionStatic:.8,restitution:.12});
  Object.assign(b,{tier:t,age:0,danger:0,wet:y>=water,puffTimer:6});stones.push(b);Composite.add(engine.world,b);noteFound(t);return b;
}
// v3: the lake was made deeper (BG_STRETCH); v4: the stones were made larger again. A run
// saved before either is not restored: its stones would no longer fit where they lay.
const runKey='stillwater.run.v4';
const restartDialog=document.querySelector('#confirm-restart');
function saveRun(){
  if(!engine)return;
  const bodies=stones.map(b=>({tier:b.tier,x:b.position.x,y:b.position.y,angle:b.angle,
    vx:b.velocity.x,vy:b.velocity.y,spin:b.angularVelocity,age:b.age,danger:b.danger,
    wet:Number(b.wet),thrown:!!b.thrown}));
  try{localStorage.setItem(runKey,JSON.stringify({current,next,score,ready,over,heldAngle,bodies}))}catch{}
}
function restoreRun(){
  try{
    const data=JSON.parse(localStorage.getItem(runKey));
    const tier=n=>Number.isInteger(n)&&n>=0&&n<names.length;
    const count=n=>Number.isSafeInteger(n)&&n>=0;
    if(!data||!tier(data.current)||!tier(data.next)||!count(data.score)||!count(data.ready)||
       !Number.isFinite(data.heldAngle)||typeof data.over!=='boolean'||!Array.isArray(data.bodies))return;
    if(!data.bodies.every(b=>b&&tier(b.tier)&&count(b.age)&&count(b.danger)&&
      [b.x,b.y,b.vx,b.vy,b.angle,b.spin,b.wet].every(Number.isFinite)))return;
    ({current,next,score,ready,over,heldAngle}=data);
    for(const saved of data.bodies){
      const b=add(saved.tier,saved.x,saved.y);
      Body.setAngle(b,saved.angle);Body.setVelocity(b,{x:saved.vx,y:saved.vy});Body.setAngularVelocity(b,saved.spin);
      Object.assign(b,{age:saved.age,danger:saved.danger,wet:saved.wet,thrown:!!saved.thrown});
    }
    updateScore();
    if(over)showResult();
  }catch{}
}
function showResult(){
  document.body.classList.add('over');
  document.querySelector('#result').textContent='Score '+score+' · Best '+best;
  document.querySelector('.panel').hidden=false;
}
function newRun(){reset();saveRun()}
window.addEventListener('pagehide',saveRun);
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveRun()});
function position(e){return {x:(e.clientX-view.x)/view.sx,y:(e.clientY-view.y)/view.sy}}
// The stone in hand floats while it waits: it rises and sinks HELD_FLOAT.rise world rows
// either way over HELD_FLOAT.period seconds and turns HELD_FLOAT.turn radians either way
// over HELD_FLOAT.turnPeriod. While aiming (the dotted line and the arrow showing) it stops
// rising and sinking; a finger on the screen also stills its turning (both easing,
// HELD_FLOAT.ease a frame). Each new stone starts from rest. heldBob: this frame's offset,
// which the stone, its reflection, the dotted line and the throw all use.
const HELD_FLOAT={rise:5,period:3.4,turn:.022,turnPeriod:5.3,ease:.06};
let heldBob={y:0,turn:0},heldRise=1,heldTurn=1,heldSince=0;
function updateHeldBob(seconds){
  if(ready||over){heldSince=seconds;heldBob={y:0,turn:0};return}
  heldRise+=((aim?0:1)-heldRise)*HELD_FLOAT.ease;
  heldTurn+=((dragging===null?1:0)-heldTurn)*HELD_FLOAT.ease;
  const t=seconds-heldSince;
  heldBob={y:-HELD_FLOAT.rise*Math.sin(2*Math.PI*t/HELD_FLOAT.period)*heldRise,
    turn:HELD_FLOAT.turn*Math.sin(2*Math.PI*t/HELD_FLOAT.turnPeriod)*heldTurn};
}
function aimedAngle(){
  if(!aim)return heldAngle+heldBob.turn;
  const dx=aim.x-origin.x,dy=aim.y-origin.y;
  // The stone turns with the pointer exactly: as the aim goes round the throwing point, the
  // stone turns by the same angle, keeping its random orientation when aimed straight down.
  if(!dx&&!dy)return heldAngle+heldBob.turn;
  return heldAngle+heldBob.turn+Math.atan2(dy,dx)-Math.PI/2;
}
const AIM_MAX_SPEED=30;
function aimVelocity(){
  const dx=aim.x-origin.x,dy=aim.y-origin.y,length=Math.hypot(dx,dy);
  if(length<.01)return {x:0,y:0};
  const speed=Math.min(AIM_MAX_SPEED,length*.09);
  return {x:speed*dx/length,y:speed*dy/length};
}
function cast(){
  const v=aimVelocity(),b=add(current,origin.x,origin.y+heldBob.y);
  startChain();noteCast();
  b.thrown=true;Body.setAngle(b,aimedAngle());Body.setVelocity(b,v);Body.setAngularVelocity(b,-v.x*.007);
  playSample('cast.wav',.08+.07*Math.hypot(v.x,v.y)/30,1.04);
  ready=33;current=next;heldAngle=Math.random()*Math.PI*2;next=pick();updateScore();saveRun();
}
const journalOpen=()=>document.querySelector('#journal').open;
// The credits: who made the game, and the sounds, code and icons it uses.
const creditsDialog=document.querySelector('#credits');
document.querySelector('#credits-open').addEventListener('click',()=>{aim=null;creditsDialog.showModal()});
document.querySelector('#credits-close').addEventListener('click',()=>creditsDialog.close());
creditsDialog.addEventListener('click',e=>{if(e.target===creditsDialog)creditsDialog.close()});
// On a touch screen the game opens with "Tap to start": a phone's browser lets sound start
// only from a plain tap (a stone cast by dragging does not count), so that tap starts the
// sound and the music. With a mouse the first click is such a tap already.
const startTap=document.querySelector('#start-tap');
if(matchMedia('(pointer:coarse)').matches)startTap.hidden=false;
startTap.addEventListener('click',()=>{unlock();playMusic();startTap.hidden=true});
const blocked=()=>!view||over||restartDialog.open||journalOpen()||creditsDialog.open||!startTap.hidden;
function setHint(){
  const touch=matchMedia('(pointer: coarse)').matches;
  document.querySelector('#hint').textContent='Collide matching stones to merge them. '+(touch?'Drag and release to cast.':'Click to cast.');
}
setHint();addEventListener('resize',setHint);matchMedia('(pointer: coarse)').addEventListener('change',setHint);
// Mouse: hover to aim, click to cast. Touch and pen: press, drag towards the
// target (the dots follow the finger), lift to cast.
canvas.onpointerdown=e=>{
  if(blocked()||!e.isPrimary)return;
  if(e.pointerType==='mouse'){
    if(e.button!==0||ready)return;
    playMusic();aim=position(e);cast();return;
  }
  playMusic();
  dragging=e.pointerId;pendingCast=false;aim=position(e);
  try{canvas.setPointerCapture(e.pointerId)}catch{}
};
canvas.onpointermove=e=>{
  if(!view)return;
  if(dragging!==null){if(e.pointerId===dragging)aim=position(e);return}
  if(e.pointerType==='mouse'&&e.isPrimary)aim=position(e);
};
canvas.onpointerup=e=>{
  if(e.pointerId!==dragging)return;
  dragging=null;
  if(blocked()){aim=null;return}
  aim=position(e);
  if(ready)pendingCast=true;else{cast();aim=null}
};
canvas.onpointercancel=e=>{if(e.pointerId===dragging)dragging=null;pendingCast=false;aim=null};
canvas.onpointerleave=e=>{if(e.pointerType==='mouse')aim=null};
// Buoyancy is added together with gravity, after Matter has decided which stones sleep:
// a force put on a body before that wakes it, so a stone resting in the water could never
// fall asleep.
const applyGravity=Engine._bodiesApplyGravity;
Engine._bodiesApplyGravity=(bodies,gravity)=>{
  applyGravity(bodies,gravity);
  for(const b of stones)if(b.wet&&!b.isSleeping)b.force.y-=b.mass*.00175*b.wet;
};
// Matter gives a pair the larger static friction of its two bodies, so the stones' grip
// (.8, for settling piles) also held them on the slick cliffs: a stone that met a steep face
// at the surface stuck there and ended the game. Against a cliff there is none.
const updatePair=Matter.Pair.update;
Matter.Pair.update=function(pair){
  updatePair.apply(this,arguments);
  if(pair.bodyA.label==='Cliff'||pair.bodyB.label==='Cliff')pair.frictionStatic=0;
};
const WAKE_MARGIN=12;
// Speed from which a stone counts as fast in the water, speed at which fully so, and how
// much of the entry loss and of the water drag a fully fast stone is spared.
const WATER_FAST=[6,24,.4,.4];
// A thrown stone glides on after it goes in: for WATER_GLIDE[0] steps it is spared most of
// the entry loss and drag (WATER_GLIDE[2], [3]), then the water takes hold over the next
// WATER_GLIDE[1] steps. Hitting anything ends the glide.
const WATER_GLIDE=[10,22,.6,.7];
// Chains: the merges one throw sets off, as the stones knock on into one another by
// themselves, make that throw's chain; the next throw starts a new one. A skip off the water
// counts as a step of the chain too, scoring nothing itself, so a throw that skips starts its
// merges one step up. The n-th step of a chain scores n times its merge's points, up to
// CHAIN_MAX. Every step up the chain has its own colour (CHAIN_COLOURS, from ×2 on), which
// the throw's tally takes.
const CHAIN_MAX=10;
const CHAIN_COLOURS=[[255,255,255],[255,255,255],[255,214,110],[255,158,74],[255,98,118],[236,104,255],[126,156,255],[84,226,255],[150,255,160],[214,255,110],[255,246,196]];
const chainColour=n=>CHAIN_COLOURS[Math.min(n,CHAIN_COLOURS.length-1)];
// throwId: which throw this is (a stone that knocks a cliff remembers it).
let chain=0,throwId=0;
// A new throw: a new chain, and a new tally (the last one fades where it is).
function startChain(){chain=0;tally=null;throwId++}
// One step (a merge or a skip) of the current chain; returns its multiplier.
function chainStep(){chain++;return Math.min(CHAIN_MAX,chain)}
// The throw's tally: one label for everything a throw does (its skips and every merge it
// sets off). It shows the throw's total so far with the chain under it (a skip alone shows
// SKIP); at each new step it glides over to just above it, pops, and takes the chain's
// colour and a larger size. Like a bubble it never stops: it rises, faster and faster
// (TALLY_RISE: starting speed and gain a second, in picture units), swaying a little, and
// TALLY_STAY seconds after the last step it fades over TALLY_FADE as it goes on rising. A
// later step of the same throw brings it back; the next throw lets it go.
const TALLY_STAY=.9,TALLY_FADE=.9,TALLY_RISE=[22,70],TALLY_SWAY=[4,3.2];
let tally=null,tallies=[],tallyClock=0;
function tallyAdd(x,y,points,note){
  const now=performance.now()/1000;
  if(!tally){tally={x,y,tx:x,ty:y,total:0,n:1,note:'',skip:'',last:now,pop:now};tallies.push(tally)}
  if(!tallies.includes(tally))tallies.push(tally);
  Object.assign(tally,{tx:x,ty:y,last:now,pop:now});tally.total+=points;
  if(note)tally.skip=note;
  tally.n=Math.max(tally.n,Math.min(CHAIN_MAX,chain));
  tally.note=tally.n>=2||tally.skip?'CHAIN ×'+tally.n:'';
}
function drawTallies(t){
  const dt=Math.min(.1,Math.max(0,t-(tallyClock||t)));tallyClock=t;
  tallies=tallies.filter(f=>t-f.last<TALLY_STAY+TALLY_FADE);
  if(!tallies.length)return;
  ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  const k=pixelScale()*view.sx;
  for(const f of tallies){
    // Glides to its latest step while that point rises like a bubble.
    const age=t-f.last,since=t-f.pop,pop=1+.4*Math.max(0,1-since/.18);
    f.ty-=(TALLY_RISE[0]+TALLY_RISE[1]*age)*dt;
    const ease=Math.min(1,dt*9);f.x+=(f.tx-f.x)*ease;f.y+=(f.ty-f.y)*ease;
    const x=f.x+TALLY_SWAY[0]*Math.min(1,age/.4)*Math.sin(age*TALLY_SWAY[1]);
    const size=(1+.2*Math.min(6,f.n-1))*pop,c=f.n>=2?chainColour(f.n):[255,255,255];
    ctx.globalAlpha=Math.min(1,since/.06+.4)*(1-Math.max(0,(age-TALLY_STAY)/TALLY_FADE));
    const y=f.y,main=f.total?'+'+f.total:f.skip;
    // No outline: a soft dark shadow behind it keeps it readable on bright water and pale
    // stones. Each line is filled twice, which deepens the shadow and leaves the figures as
    // they are.
    ctx.shadowColor='rgba(6,24,30,.8)';ctx.shadowBlur=11*k;ctx.shadowOffsetY=2*k;
    // The same plain sans-serif as the Score and Best labels.
    ctx.letterSpacing='0px';ctx.font='600 '+Math.round(38*size)+'px system-ui, sans-serif';
    if(!f.total){ctx.font='600 '+Math.round(26*size)+'px system-ui, sans-serif';ctx.letterSpacing=Math.round(3*size)+'px'}
    ctx.fillStyle=f.total?rgba(c,1):'#ffd27a';ctx.fillText(main,x,y);ctx.fillText(main,x,y);
    if(f.note){
      const ny=y+(f.total?32:26)*size;ctx.font='600 '+Math.round(17*size)+'px system-ui, sans-serif';ctx.letterSpacing=Math.round(3*size)+'px';
      ctx.fillStyle=rgba(c,1);ctx.fillText(f.note,x,ny);ctx.fillText(f.note,x,ny);
    }
  }
  ctx.restore();
}
// Matter calls a body still below a motion of .08 (speed about .28 a frame); with this
// lake's strong gravity that stopped stones still sliding. Speed about .1 a frame instead.
Sleeping._motionSleepThreshold=.01;
function step(){
  if(over||restartDialog.open||journalOpen()||creditsDialog.open)return;ready=Math.max(0,ready-1);
  if(pendingCast&&!ready&&aim){pendingCast=false;cast();aim=null}
  for(const b of stones){
    b.age++;const wet=Math.max(0,Math.min(1,(b.bounds.max.y-water)/(b.bounds.max.y-b.bounds.min.y)));
    // Skipping: a fast stone meeting the water at a shallow angle bounces off the surface.
    if(wet&&!b.wet&&skips(b))continue;
    if(wet&&!b.wet){
      // Keeps turning under water, far slower than in the air (see below).
      if(b.thrown&&!b.landed)b.waterSpin=b.angularVelocity*.3;
      if(b.velocity.y>1.2){addSplash(b);emitBubbles(b,8+2*b.tier,1.3,.35);b.puffTimer=4;if(b.thrown&&!b.plunged){b.plungeLeft=PLUNGE.frames;b.plungeAt=b.age;startCavity(b)}}
      b.plunged=true;
      playSample('bubble_02.ogg',.58,1.1-.04*b.tier);playSample('splash_03.ogg',.12+Math.min(.18,b.speed*.006),1.08);
    }
    // A fast stone cuts into the water and keeps more of its speed: both the loss on entry
    // and the drag in the water ease off with speed (WATER_FAST), and come back as it slows.
    const fast=Math.max(0,Math.min(1,(b.speed-WATER_FAST[0])/(WATER_FAST[1]-WATER_FAST[0])));
    b.waterAge=wet?(b.waterAge||0)+1:0;
    const glide=b.thrown&&!b.landed&&wet?Math.max(0,Math.min(1,1-(b.waterAge-WATER_GLIDE[0])/WATER_GLIDE[1])):0;
    const spareEntry=Math.max(WATER_FAST[2]*fast,WATER_GLIDE[2]*glide),spareDrag=Math.max(WATER_FAST[3]*fast,WATER_GLIDE[3]*glide);
    const entering=Math.max(0,wet-Number(b.wet));
    if(entering>0){
      const retained=Math.exp(-1.85*(1-spareEntry)*entering);
      Body.setVelocity(b,{x:b.velocity.x*retained,y:b.velocity.y*retained});
      Body.setAngularVelocity(b,b.angularVelocity*retained);
    }
    // (Given up if the stone is held near the top and never gets that far in soon.)
    if(b.plungeLeft>0&&wet>.75&&b.age-b.plungeAt<40){emitPlunge(b);b.plungeLeft--}
    // A sinking stone leaves bubbles behind it until it slows down.
    // Deeper down a moving stone still lets a small bubble go now and then.
    if(wet>.6&&b.speed>.9&&b.position.y>=water+BUBBLE_DEEP&&Math.random()<.03)emitAt(b.position.x+(Math.random()-.5)*widths[b.tier]*.5,b.bounds.min.y+4,1+(Math.random()<.35),2.8);
    if(wet>.6&&b.speed>1.4&&b.position.y<water+BUBBLE_DEEP&&--b.puffTimer<=0){emitBubbles(b,1+Math.round(Math.random()*(1+b.tier/3)),.7,.15);b.puffTimer=3}
    // Water drag would stop the turn at once; instead it keeps a slow spin that winds
    // down as the stone sinks, gone by the floor, until it first touches anything.
    if(b.waterSpin!==undefined&&!b.landed&&wet>.3){
      const depth=Math.max(0,Math.min(1,(b.position.y-water)/Math.max(1,bedHeight(b.position.x)-water)));
      b.waterSpin*=.997;Body.setAngularVelocity(b,b.waterSpin*(1-depth)**1.3);
    }
    b.wet=wet;b.frictionAir=.003+.105*wet*(1-spareDrag);
    // A stone reaching above the waterline never sleeps. On a steep cliff face at the
    // surface the water holds a stone almost still while it still creeps down; asleep there
    // it would stay above the line for good and end the game.
    if(aboveLine(b)){b.sleepCounter=0;if(b.isSleeping)Sleeping.set(b,false)}
  }
  Engine.update(engine,1000/60);
  for(const b of stones)keepOutOfCliffs(b);
  stepBubbles();
  for(const [a,b] of queue){
    if(!stones.includes(a)||!stones.includes(b))continue;
    const t=a.tier+1,x=(a.position.x+b.position.x)/2,y=(a.position.y+b.position.y)/2;
    Composite.remove(engine.world,[a,b]);stones=stones.filter(s=>s!==a&&s!==b);
    // Whatever rested on the pair has lost its support: wake the stones around it. Matter
    // passes the wake on to whatever those knock as they settle; waking the whole pile at
    // once would let it all sag a little on every merge.
    const lo={x:Math.min(a.bounds.min.x,b.bounds.min.x)-WAKE_MARGIN,y:Math.min(a.bounds.min.y,b.bounds.min.y)-WAKE_MARGIN},hi={x:Math.max(a.bounds.max.x,b.bounds.max.x)+WAKE_MARGIN,y:Math.max(a.bounds.max.y,b.bounds.max.y)+WAKE_MARGIN};
    for(const s of stones)if(s.bounds.max.x>lo.x&&s.bounds.min.x<hi.x&&s.bounds.max.y>lo.y&&s.bounds.min.y<hi.y)Sleeping.set(s,false);
    // The new stone comes out at a random angle, not always the same way up. Two
    // Moonstones make nothing: they shatter.
    if(t<names.length){Body.setAngle(add(t,x,y),Math.random()*Math.PI*2);addBurst(t,x,y)}else addBurst(MOON,x,y,true);
    const times=chainStep(),points=2**t*times;
    score+=points;updateScore();playMergeNote(Math.min(t,MOON));
    tallyAdd(x,y-widths[Math.min(t,MOON)]*.25,points,'');
    noteMerge(t,points,times,!!(a.skips||b.skips),lineRed,a.knockThrow===throwId||b.knockThrow===throwId);
  }
  queue=[];
  stepShards();stepCavities();
  let worst=0;
  for(const b of stones){
    // A settled stone counts while any part of it pokes above the painted waterline.
    b.danger=b.age>60&&b.speed<3&&aboveLine(b)?b.danger+1:0;
    worst=Math.max(worst,b.danger);
    if(b.danger>=DANGER_END){over=true;aim=null;dragging=null;pendingCast=false;showResult();saveRun();noteGameOver();break}
  }
  const target=Math.max(0,Math.min(1,(worst-DANGER_WARN)/(DANGER_END-DANGER_WARN)));
  lineRed=target>=lineRed?target:Math.max(target,lineRed-.04);
  noteDanger(lineRed);
}
// The flatter the stone meets the water, the less speed it needs to skip; a steep one
// never does. From the throwing point the flattest entries are about 20 degrees.
const SKIP_MIN_SPEED=22,SKIP_DEG_PER_SPEED=1.1,SKIP_BASE_DEG=16,SKIP_MAX=2;
function skips(b){
  const v=b.velocity,sp=Math.hypot(v.x,v.y);
  if(!b.thrown||v.y<=0||sp<SKIP_MIN_SPEED||(b.skips||0)>=SKIP_MAX)return false;
  const deg=Math.atan2(v.y,Math.abs(v.x))*180/Math.PI;
  if(deg>SKIP_BASE_DEG+(sp-SKIP_MIN_SPEED)*SKIP_DEG_PER_SPEED)return false;
  b.skips=(b.skips||0)+1;
  Body.setPosition(b,{x:b.position.x,y:b.position.y-(b.bounds.max.y-water)-1});
  Body.setVelocity(b,{x:v.x*.78,y:-v.y*.5});
  Body.setAngularVelocity(b,b.angularVelocity*.6);
  addSplash(b);splashes[splashes.length-1].width*=.6;emitBubbles(b,4,1.2,.1);
  // The same sound as a stone going in, at half the volume, with a glassy slap.
  playSample('bubble_02.ogg',.58*.5,1.1-.04*b.tier);playSample('splash_03.ogg',(.12+Math.min(.18,sp*.006))*.5,1.08);
  playSample('impactGlass_light_003.ogg',.125);
  // A skip scores nothing itself: it puts the throw's chain one step up.
  chainStep();
  tallyAdd(b.position.x,water-widths[b.tier]*.6-14,0,b.skips>1?'DOUBLE SKIP':'SKIP');
  noteSkip(b.skips,0);
  return true;
}
// Each cliff is a stack of pieces, one per outline segment. A fast throw can drive a stone
// through the face into the seam between two pieces, where both push it sideways and it
// stays stuck inside the rock above the water. A stone whose centre ends up inside a cliff
// is put back out in front of the face, no longer moving into it.
function keepOutOfCliffs(b){
  const y=b.position.y,half=(b.bounds.max.x-b.bounds.min.x)/2;
  const l=edgeAt(left,y),r=edgeAt(right,y);
  const side=b.position.x<l?1:b.position.x>r?-1:0;
  if(!side)return;
  Sleeping.set(b,false);Body.setPosition(b,{x:side>0?l+half:r-half,y});
  Body.setVelocity(b,{x:side>0?Math.max(0,b.velocity.x):Math.min(0,b.velocity.x),y:b.velocity.y});
}
function aboveLine(b){
  if(b.bounds.min.y>=waterlineTop)return false;
  for(const v of b.vertices)if(v.y<lineAt(v.x))return true;
  return false;
}
// Released from the side of the stone its motion is leaving, carried along a little at
// first, then rising: bigger bubbles rise faster and sway more. Most are small.
function emitBubbles(b,n,spread,carry){
  const sp=Math.max(.001,b.speed),r=widths[b.tier]*.42,bx=-b.velocity.x/sp,by=-b.velocity.y/sp;
  for(let i=0;i<n&&bubbles.length<BUBBLE_LIMIT;i++){
    const turn=(Math.random()-.5)*2*spread,cx=bx*Math.cos(turn)-by*Math.sin(turn),cy=bx*Math.sin(turn)+by*Math.cos(turn);
    const reach=r*(.45+.6*Math.random()),size=1.6+Math.pow(Math.random(),2.2)*(4+widths[b.tier]*.035);
    bubbles.push({x:b.position.x+cx*reach,y:Math.max(water+5,b.position.y+cy*reach),
      vx:b.velocity.x*carry*Math.random()+cx*.6,vy:b.velocity.y*carry*Math.random()+cy*.6,
      r:size,cell:size<3.2?0:size<5.5?1:2,phase:Math.random()*6.28,age:0,life:100+Math.random()*90,spin:Math.random()<.5?-1:1});
  }
}
// A stone going in fast drags a pocket of air down behind it: a smooth hollow following its
// path from the surface. At the stone it is exactly as wide as the stone is across its path
// (at whatever angle the stone lies), and that end goes wherever the stone goes. Once the
// stone slows (below CAVITY.keep, or after CAVITY.grow frames), the tail lets go of the
// surface and draws in after the stone over CAVITY.close frames, fading, its air left
// behind as bubbles where the tail passes, until nothing is left at the stone. Only on a
// thrown stone's first plunge, and only from CAVITY.min (px a frame; a stone dropped
// without a throw goes in at about 7, the hardest throw at about 30). air: bubbles let go
// per px of tail drawn in.
const CAVITY={min:16,keep:6,grow:12,close:13,air:.09,edgeSoft:.45};
let cavities=[];
function startCavity(b){
  if(b.speed<CAVITY.min)return;
  // The opening at the surface lies on the line the stone came in along, so the hollow
  // does not kink where it meets the surface.
  const v=b.velocity,top=water-10,x=b.position.x-v.x/Math.max(1,v.y)*(b.position.y-top);
  cavities.push({b,age:0,end:0,q:0,cut:0,pts:[{x,y:top}]});
}
// The pocket's centre line from its tail to the stone, as it stands: the path the stone
// has taken, up to where it is now, less what the tail has drawn in (c.cut px of it).
function cavityLine(c){
  const P=c.pts.concat([{x:c.b.position.x,y:c.b.position.y}]);
  let cut=c.cut;
  for(let i=0;i<P.length-1;i++){
    const d=Math.hypot(P[i+1].x-P[i].x,P[i+1].y-P[i].y);
    if(cut<d){const k=cut/d;return [{x:P[i].x+(P[i+1].x-P[i].x)*k,y:P[i].y+(P[i+1].y-P[i].y)*k}].concat(P.slice(i+1))}
    cut-=d;
  }
  return P.slice(-1);
}
const lineLength=P=>{let L=0;for(let i=1;i<P.length;i++)L+=Math.hypot(P[i].x-P[i-1].x,P[i].y-P[i-1].y);return L};
function stepCavities(){
  for(const c of cavities){
    c.age++;const b=c.b;
    if(!stones.includes(b)){c.q=1;continue}
    // The path keeps following the stone, a point every few px.
    const last=c.pts[c.pts.length-1];
    if(Math.hypot(b.position.x-last.x,b.position.y-last.y)>4)c.pts.push({x:b.position.x,y:b.position.y});
    if(!c.end){
      if(c.age>CAVITY.grow||b.speed<CAVITY.keep){c.end=c.age;c.length=lineLength(cavityLine(c))}
      continue;
    }
    // The tail draws in: what is left of the length at the end shrinks to nothing (eased),
    // on top of whatever the stone has gone on since.
    c.q=Math.min(1,(c.age-c.end)/CAVITY.close);
    const before=c.cut,whole=lineLength(c.pts.concat([{x:b.position.x,y:b.position.y}]));
    c.cut=Math.max(before,whole-c.length*(1-smoothstep(c.q)));
    const tail=cavityLine(c)[0];
    for(let i=Math.floor((c.cut-before)*CAVITY.air*(1+widths[b.tier]/150)+Math.random());i>0;i--)
      if(tail.y>water+6)emitAt(tail.x+(Math.random()-.5)*widths[b.tier]*.5,tail.y,1,Math.min(6.5,2.6+widths[b.tier]*.025));
  }
  cavities=cavities.filter(c=>c.q<1);
}
// Its outline along the path, u from the stone (0) to the tail (1): the stone's own width
// at the stone and a neck towards the tail; once the tail has let go of the surface it
// rounds off.
const cavityProfile=u=>1-.3*Math.exp(-(((u-.65)/.25)**2));
const smoothstep=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
// The points of the stone's outline furthest out either side of its path (n: the unit
// normal), and how far out they are from its centre.
function stoneSpan(b,nx,ny){
  let lo=Infinity,hi=-Infinity,vlo,vhi;
  for(const v of b.vertices){const d=(v.x-b.position.x)*nx+(v.y-b.position.y)*ny;if(d<lo){lo=d;vlo=v}if(d>hi){hi=d;vhi=v}}
  return [lo,hi,vlo,vhi];
}
// Seen from the water an air pocket is a bright, silvery hollow: a pale light inside and a
// thin bright edge where the light glances off its wall. The path is smoothed and finely
// resampled, and the widths smoothed along it, so the outline has no corners.
function drawCavities(t){
  if(!cavities.length)return;
  ctx.save();ctx.clip(surfacePath(t,1,true));ctx.lineJoin='round';
  for(const c of cavities){
    let P=cavityLine(c);if(P.length<3)continue;
    // Smooth the path (ends held), then put 4 points on every step of it (Catmull-Rom).
    for(let pass=0;pass<2;pass++)P=P.map((p,i)=>i===0||i===P.length-1?p:{x:(P[i-1].x+2*p.x+P[i+1].x)/4,y:(P[i-1].y+2*p.y+P[i+1].y)/4});
    const S=[];
    for(let i=0;i<P.length-1;i++){
      const p0=P[Math.max(0,i-1)],p1=P[i],p2=P[i+1],p3=P[Math.min(P.length-1,i+2)];
      for(let j=0;j<4;j++){const u=j/4,u2=u*u,u3=u2*u;
        S.push({x:.5*(2*p1.x+(-p0.x+p2.x)*u+(2*p0.x-5*p1.x+4*p2.x-p3.x)*u2+(-p0.x+3*p1.x-3*p2.x+p3.x)*u3),
                y:.5*(2*p1.y+(-p0.y+p2.y)*u+(2*p0.y-5*p1.y+4*p2.y-p3.y)*u2+(-p0.y+3*p1.y-3*p2.y+p3.y)*u3)});}
    }
    S.push(P[P.length-1]);
    const n=S.length,open=c.end?1-smoothstep((c.age-c.end)/4):1;
    // Arc length from the stone back, for the profile.
    const back=new Array(n).fill(0);for(let i=n-2;i>=0;i--)back[i]=back[i+1]+Math.hypot(S[i+1].x-S[i].x,S[i+1].y-S[i].y);
    const L=Math.max(1,back[0]);
    // The stone's reach either side of its path, at the end of the path.
    const e=S[Math.max(0,n-6)],z=S[n-1];let ex=z.x-e.x,ey=z.y-e.y;const el=Math.hypot(ex,ey)||1;ex/=el;ey/=el;
    const [lo,hi,vlo,vhi]=stoneSpan(c.b,-ey,ex),half=(hi-lo)/2,mid=(hi+lo)/2,reach=Math.max(1,half*1.5);
    let hw=S.map((_,i)=>{
      const u=back[i]/L,round=open+(1-open)*Math.sqrt(Math.min(1,(1-u)/.3));
      return half*cavityProfile(u)*round;
    });
    for(let pass=0;pass<3;pass++)hw=hw.map((v,i)=>i===0||i===n-1?v:(hw[i-1]+2*v+hw[i+1])/4);
    const L2=[],R2=[];
    for(let i=0;i<n;i++){
      const p=S[Math.max(0,i-2)],r=S[Math.min(n-1,i+2)];let dx=r.x-p.x,dy=r.y-p.y;const l=Math.hypot(dx,dy)||1;dx/=l;dy/=l;
      // Near the stone the hollow is centred on the stone's own span, so its walls meet the
      // stone where it reaches out furthest either side.
      const shift=mid*smoothstep(1-back[i]/reach),x=S[i].x-dy*shift,y=S[i].y+dx*shift,h=hw[i];
      L2.push([x-dy*h,y+dx*h]);R2.push([x+dy*h,y-dx*h]);
    }
    // Each wall ends on the stone itself, at the point of it furthest out on its side: cut
    // short where that point lies behind the stone's centre, carried on to it where it lies
    // ahead. dist: how far each point of the wall is from where it ends.
    const pos=c.b.position,walls=[];
    for(const [wall,v] of [[L2,vhi],[R2,vlo]]){
      const ahead=(v.x-pos.x)*ex+(v.y-pos.y)*ey;let k=n;
      if(ahead<0){k=0;while(k<n&&back[k]>-ahead)k++}
      const pts=wall.slice(0,k).concat([[v.x,v.y]]),dist=back.slice(0,k).map(d=>d+ahead).concat([0]),tail=back.slice(0,k).concat([0]);
      walls.push({pts,dist,tail});
    }
    if(walls.some(w=>w.pts.length<3))continue;
    const path=new Path2D();walls[0].pts.forEach(([x,y],i)=>i?path.lineTo(x,y):path.moveTo(x,y));for(let i=walls[1].pts.length-1;i>=0;i--)path.lineTo(walls[1].pts[i][0],walls[1].pts[i][1]);path.closePath();
    // It fades as it draws in.
    const fade=Math.min(1,c.age/2)*(1-smoothstep((c.q-.2)/.8));
    // The light inside fades out like its edge: softly over the back half towards the tail,
    // and quickly over the short stretch before the stone.
    const glow=ctx.createLinearGradient(S[0].x,S[0].y,S[n-1].x,S[n-1].y),front=Math.min(.3,half*CAVITY.edgeSoft/L);
    for(const [o,k] of [[0,0],[.12,.1],[.25,.5],[.38,.9],[.5,1],[1-front,1],[1-front*.5,.5],[1,0]])glow.addColorStop(Math.max(0,Math.min(1,o)),'rgba(170,220,232,'+(.26*fade*k)+')');
    ctx.globalCompositeOperation='screen';ctx.fillStyle=glow;ctx.fill(path);
    // The edge: a thin bright line like a bubble's rim, with only a slight glow round it,
    // along its two walls only (no line across its end, which lies under the stone and would
    // show through a glass one). It fades out towards the tail over half the length, so it
    // never turns round the tail, and over a short stretch (EDGE_SOFT of the stone's
    // half-width) before the stone. Drawn as short pieces, grouped by strength.
    for(const w of walls)w.strength=w.dist.map((d,i)=>smoothstep(Math.min(1,(1-w.tail[i]/L)*2))*smoothstep(d/(half*CAVITY.edgeSoft)));
    for(const [lw,al] of [[1.8,.04],[.6,.35]]){
      const groups=new Map();
      for(const {pts:wall,strength} of walls)for(let i=0;i<wall.length-1;i++){
        const a=Math.round((strength[i]+strength[i+1])*8);if(!a)continue;
        let g=groups.get(a);if(!g)groups.set(a,g=new Path2D());g.moveTo(wall[i][0],wall[i][1]);g.lineTo(wall[i+1][0],wall[i+1][1]);
      }
      ctx.lineWidth=lw;ctx.lineCap='butt';
      for(const [a,g] of groups){ctx.strokeStyle='rgba(240,252,255,'+(al*fade*a/16)+')';ctx.stroke(g)}
    }
  }
  ctx.restore();
}
// The gulp of air of a first plunge: larger bubbles than the trail, let go from the stone's
// leading face (the side it is going towards) and drawn over it, carried down with it
// (PLUNGE.carry of its speed) so they stream back over it and keep close behind it, then
// rising. Across its path most come out within PLUNGE.width of its half-width either side of
// its line of travel, PLUNGE.edge of them near its two sides (where the walls of the air
// pocket meet it). They show at once (no slow fade in) and at any depth (free), so they are seen where
// they come out and never seem to start further up as they rise into the upper water.
function emitPlunge(b){
  const n=Math.ceil((PLUNGE.base+PLUNGE.perTier*b.tier)*BUBBLE_PHONE/PLUNGE.frames),sp=Math.max(.001,b.speed),r=widths[b.tier]*.45,fx=b.velocity.x/sp,fy=b.velocity.y/sp,nx=-fy,ny=fx;
  const [lo,hi]=stoneSpan(b,nx,ny),mid=(lo+hi)/2,V=b.vertices,px=b.position.x,py0=b.position.y;
  // How far ahead the stone's outline reaches at a given distance across its path.
  const leading=side=>{
    let best=-Infinity;
    for(let i=0;i<V.length;i++){
      const p=V[i],q=V[(i+1)%V.length],ap=(p.x-px)*nx+(p.y-py0)*ny,aq=(q.x-px)*nx+(q.y-py0)*ny;
      if((ap-side)*(aq-side)>0||ap===aq)continue;
      const k=(side-ap)/(aq-ap),f=((p.x-px)+(q.x-p.x)*k)*fx+((p.y-py0)+(q.y-p.y)*k)*fy;
      if(f>best)best=f;
    }
    return best===-Infinity?0:best;
  };
  for(let i=0;i<n&&bubbles.length<BUBBLE_LIMIT;i++){
    const side=Math.random()<PLUNGE.edge?(Math.random()<.5?lo:hi)*(.8+.15*Math.random()):mid+(Math.random()-.5)*2*r*PLUNGE.width;
    const size=PLUNGE.size[0]+Math.pow(Math.random(),1.7)*(PLUNGE.size[1]+widths[b.tier]*.02-PLUNGE.size[0]);
    // On the face, sunk in by about its own radius so it sits on the outline.
    const ahead=leading(side)-size*(.5+.8*Math.random());
    const carry=PLUNGE.carry[0]+Math.random()*(PLUNGE.carry[1]-PLUNGE.carry[0]);
    bubbles.push({x:px+fx*ahead+nx*side,y:Math.max(water+4,py0+fy*ahead+ny*side),
      vx:b.velocity.x*carry+(Math.random()-.5)*.5,vy:b.velocity.y*carry+(Math.random()-.5)*.5,front:true,fadeIn:1.5,free:true,
      r:size,cell:size<3.2?0:size<5.5?1:2,phase:Math.random()*6.28,age:0,life:90+Math.random()*90,spin:Math.random()<.5?-1:1});
  }
}
// A few loose small bubbles at a point; these are not limited to the upper water.
function emitAt(x,y,n,maxSize){
  for(let i=0;i<n&&bubbles.length<BUBBLE_LIMIT;i++){
    const size=1.3+Math.pow(Math.random(),1.6)*(maxSize-1.3);
    bubbles.push({x:x+(Math.random()-.5)*8,y:y+(Math.random()-.5)*6,vx:(Math.random()-.5)*.8,vy:-Math.random()*.6,r:size,cell:size<3.2?0:1,
      phase:Math.random()*6.28,age:0,life:120+Math.random()*120,free:true});
  }
}
// Two stones merging under water let out a cloud of bubbles from all round the new
// stone (they start about its outline, since the stone hides what is behind it), pushed
// outwards, then rising; more and larger the larger the stone. They show at any depth,
// like the knocked-loose ones.
const MERGE_BUBBLES={base:40,perTier:10,push:2.6};
function emitMergeBubbles(t,x,y){
  const w=widths[t],n=MERGE_BUBBLES.base+MERGE_BUBBLES.perTier*t,now=performance.now()/1000;
  for(let i=0;i<n&&bubbles.length<BUBBLE_LIMIT;i++){
    const dir=Math.random()*Math.PI*2,out=.65+.45*Math.sqrt(Math.random()),bx=x+Math.cos(dir)*w*.45*out,by=y+Math.sin(dir)*w*.4*out;
    if(by<lineDisplay(bx,now)+6)continue;
    const size=1.4+Math.pow(Math.random(),1.8)*(4+w*.03),push=MERGE_BUBBLES.push*(.4+.6*Math.random())*out;
    bubbles.push({x:bx,y:by,vx:Math.cos(dir)*push,vy:Math.sin(dir)*push-.4,r:size,cell:size<3.2?0:size<5.5?1:2,
      phase:Math.random()*6.28,age:0,life:110+Math.random()*130,free:true});
  }
}
function stepBubbles(){
  for(const p of bubbles){
    // Decided once: one that will reach the surface no longer dissolves on the way.
    if(p.reach===undefined){p.reach=p.r>=POP_MIN_R&&Math.random()<POP_CHANCE(p.r);if(p.reach)p.life=Infinity}
    p.age++;
    p.vx*=.9;p.vy=p.vy*.9-(.05+.014*p.r);p.vy=Math.max(p.vy,-(.7+.17*p.r));
    p.x+=p.vx+Math.sin(p.age*(.09+.012*p.r)+p.phase)*(.12+.05*p.r);p.y+=p.vy;
  }
  // They pop at the surface (the lasting ones visibly) or simply dissolve after a while.
  const now=performance.now()/1000;
  bubbles=bubbles.filter(p=>{
    if(p.age>=p.life)return false;
    if(p.y>lineDisplay(p.x,now)+p.r*.6)return true;
    if(p.reach&&pops.length<POP_LIMIT)pops.push({x:p.x,r:p.r,start:now,flip:Math.random()<.5?-1:1});
    return false;
  });
}
function addSplash(b){
  // Grows with the stone: a pebble throws a small crown, the moonstone a tall one.
  const width=(14+widths[b.tier]*1.3)*(.8+.2*Math.min(1,b.speed/14)),start=performance.now()/1000;
  splashes.push({x:b.position.x,start,width,flip:Math.random()<.5?-1:1});
  addRipple(b.position.x,widths[b.tier],start);
}
let litStones;
// The lit pictures bleach and grey the stones' colours. Over each one goes, in turn: a
// share of the stone's own painting (STONE_MIX), then its hue and saturation, a little
// richer than painted (STONE_COLOUR, STONE_SAT), keeping the lit brightness.
const STONE_COLOUR=1,STONE_MIX=.35,STONE_SAT=1.3;
// A stone's picture for its current turn: two neighbouring frames of the lit atlas blended.
// Each stone keeps its own copy and redraws it only when it turns, so a resting pile costs
// one image per stone; sharing one canvas per kind made every stone redraw it each frame.
function paint(x,y,t,angle=0,holder=null){
  const atlas=litStones[t], m=models[t];
  const turn=angle/(2*Math.PI);
  const phase=Math.round((turn-Math.floor(turn))*32*16)/16%32,index=Math.floor(phase)%32,weight=phase-Math.floor(phase);
  const w=atlas.width/8,h=atlas.height/4;
  let cache=holder&&holder.litCache;
  if(SHADED[t]&&stoneShader&&holder)return paintShaded(x,y,t,angle,holder);
  if(holder&&(!cache||cache.tier!==t||cache.res)){cache=holder.litCache={tier:t,phase:-1,canvas:document.createElement('canvas')};cache.canvas.width=w;cache.canvas.height=h}
  const target=cache?cache.canvas:m.light,last=cache?cache.phase:m.lastPhase;
  if(last!==phase){
    // Add two weighted premultiplied images on a transparent surface.
    // Blending directly onto the lake would let it leak through opaque stone.
    const blend=target.getContext('2d');
    blend.globalCompositeOperation='source-over';blend.globalAlpha=1;blend.clearRect(0,0,w,h);
    blend.globalCompositeOperation='lighter';
    for(const [frame,opacity] of [[index,1-weight],[(index+1)%32,weight]]){
      if(opacity===0)continue;
      blend.globalAlpha=opacity;
      blend.drawImage(atlas,(frame%8)*w,Math.floor(frame/8)*h,w,h,0,0,w,h);
    }
    // The baked light bleaches the highlights and greys the shade. The stone's own picture
    // gives back its hue and saturation (the 'color' blend keeps the lit brightness), and the
    // lit frame's outline is put back so no edge of the plain picture shows.
    if(STONE_MIX){blend.globalAlpha=STONE_MIX;blend.globalCompositeOperation='source-atop';blend.drawImage(sprites[t],0,0,w,h)}
    blend.globalAlpha=STONE_COLOUR;blend.globalCompositeOperation='color';
    if(STONE_SAT!==1)blend.filter='saturate('+STONE_SAT+')';
    blend.drawImage(sprites[t],0,0,w,h);blend.filter='none';
    blend.globalAlpha=1;blend.globalCompositeOperation='destination-in';
    blend.drawImage(atlas,(index%8)*w,Math.floor(index/8)*h,w,h,0,0,w,h);
    blend.globalCompositeOperation='source-over';
    if(cache)cache.phase=phase;else m.lastPhase=phase;
  }
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);
  ctx.drawImage(target,-m.center.x,-m.center.y,widths[t],m.height);
  ctx.restore();
}
// The painted white waterline, measured from art/lake.webp every 24 px from x=264.
const WATERLINE=[380.5,381.5,381.5,381.5,381.5,382.5,380.5,378.5,377.5,376.5,377.5,377.5,379.5,378.5,379.5,381.5,381.5,381.5,380.5,379.5,380.5,381.5,383.5,383.5,383.5,381.5,380.5,380.5,379.5,379.5,379.5,381.5,380.5,379.5,379.5,378.5,377.5,376.5,375.5,376.5,376.5,377.5,380.5,381.5,380.5,382.5,381.5,380.5,380.5,380.5,379.5];
const waterlineTop=py(Math.max(...WATERLINE))+1;
function lineAt(x){
  const f=(x-264)/24,n=WATERLINE.length-1;
  if(f<=0)return py(WATERLINE[0]);if(f>=n)return py(WATERLINE[n]);
  const i=Math.floor(f);return py(WATERLINE[i]+(WATERLINE[i+1]-WATERLINE[i])*(f-i));
}
// The one wave. Everything that shows where the surface is reads it from lineDisplay:
// the stretched surface in drawWater, the foam on the rocks, the underwater tint, the
// masks of the ripples and bubbles, splashes, glints, shards and the danger line. It runs
// across the whole width, over the rocks too, so they all move together.
const swell=(x,t)=>3.6*Math.sin(x*.013+t*2.05)+2.2*Math.sin(x*.034-t*1.6)+.9*Math.sin(x*.081+t*3.1);
const SURFACE_TOP=py(292);
function lineDisplay(x,t){return SURFACE_TOP+(lineAt(x)-SURFACE_TOP)*(105+swell(x,t))/105}
// The region above or below the moving surface across the visible width, shifted by dy.
function surfacePath(t,dy,below){
  const x0=-view.x/view.sx-20,x1=(canvas.clientWidth-view.x)/view.sx+20,edge=below?(canvas.clientHeight-view.y)/view.sy+20:py(250);
  const p=new Path2D();p.moveTo(x0,edge);
  for(let x=x0;x<=x1+8;x+=8){const px=Math.min(x,x1);p.lineTo(px,lineDisplay(px,t)+dy)}
  p.lineTo(x1,edge);p.closePath();return p;
}
// Drawn over the rocks and the painted line, running past both screen edges and
// fading out towards them.
function drawDangerLine(t){
  if(lineRed<=.01)return;
  const x0=-view.x/view.sx-30,x1=(canvas.clientWidth-view.x)/view.sx+30,span=x1-x0;
  ctx.save();ctx.beginPath();
  for(let x=x0;x<=x1+8;x+=8){const px=Math.min(x,x1),y=lineDisplay(px,t);x===x0?ctx.moveTo(px,y):ctx.lineTo(px,y)}
  const pulse=lineRed>=1?.78+.22*Math.sin(t*12):1;
  const fade=(r,g,b,a)=>{const gr=ctx.createLinearGradient(x0,0,x1,0),c=o=>'rgba('+r+','+g+','+b+','+(a*o)+')';
    gr.addColorStop(0,c(0));gr.addColorStop(.2,c(1));gr.addColorStop(.8,c(1));gr.addColorStop(1,c(0));return gr};
  ctx.lineCap='round';ctx.lineJoin='round';
  ctx.strokeStyle=fade(255,40,30,.18*lineRed*pulse);ctx.lineWidth=22;ctx.stroke();
  ctx.strokeStyle=fade(255,44,34,.35*lineRed*pulse);ctx.lineWidth=12;ctx.stroke();
  ctx.strokeStyle=fade(236,38,30,lineRed);ctx.lineWidth=6;ctx.stroke();
  ctx.strokeStyle=fade(255,160,140,.7*lineRed);ctx.lineWidth=1.6;ctx.stroke();
  ctx.restore();
}
// Only the upper water shows bubbles: they fade out over the band ending BUBBLE_DEEP below
// the surface, so none are seen near the floor.
// Each bubble cell copied ahead at BUBBLE_SIZES px (halving down from the cell), made once:
// a bubble is drawn from the smallest copy at least its size on the screen.
const BUBBLE_SIZES=[64,32,16,8];
let bubbleSizes=null;
function makeBubbleSizes(){
  const cells=Math.round(bubbleSheet.width/BUBBLE_CELL);
  bubbleSizes=BUBBLE_SIZES.map(size=>{
    const c=document.createElement('canvas');c.width=size*cells;c.height=size;
    const g=c.getContext('2d');g.imageSmoothingQuality='high';
    g.drawImage(bubbleSheet,0,0,cells*BUBBLE_CELL,BUBBLE_CELL,0,0,size*cells,size);return {size,c};
  });
}
function drawBubbles(t,front=false){
  if(!bubbles.length)return;
  if(!bubbleSizes)makeBubbleSizes();
  const toScreen=pixelScale()*view.sx;
  ctx.save();ctx.clip(surfacePath(t,2,true));
  for(const p of bubbles){
    if(!p.front!==!front)continue;
    const depth=p.free?1:Math.max(0,Math.min(1,(water+BUBBLE_DEEP-p.y)/BUBBLE_FADE));
    const a=Math.min(1,p.age/(p.fadeIn||6))*Math.min(1,(p.life-p.age)/30)*depth;
    if(a<=.01)continue;
    // A slight wobble of the outline as it rises.
    const wob=.06*Math.sin(p.age*.3+p.phase),d=p.r*2;
    ctx.globalAlpha=.9*a;
    const need=d*1.06*toScreen;let pick=null;
    for(const level of bubbleSizes)if(level.size>=need)pick=level;
    if(pick)ctx.drawImage(pick.c,p.cell*pick.size,0,pick.size,pick.size,p.x-d*(1+wob)/2,p.y-d*(1-wob)/2,d*(1+wob),d*(1-wob));
    else ctx.drawImage(bubbleSheet,p.cell*BUBBLE_CELL,0,BUBBLE_CELL,BUBBLE_CELL,p.x-d*(1+wob)/2,p.y-d*(1-wob)/2,d*(1+wob),d*(1-wob));
  }
  ctx.restore();
}
// Rings spreading over the surface where a stone went in. No drawn lines: one soft
// texture holds a short train of waves (a bright crest, a dark trough, then smaller ones
// behind), and it is blended into the water with overlay, so it lightens and darkens the
// painted surface itself. The surface is seen at a low angle, so each ring is a flat
// ellipse, and only the part above the line is water.
const RIPPLE_LIFE=2.4;
const makeRingTexture=()=>{
  const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d');
  const r=g.createRadialGradient(256,256,0,256,256,256);
  for(let i=0;i<=96;i++){
    const rr=i/96,u=(1-rr)/.42;let v=0;
    if(u>=0&&u<=1)v=Math.sin(u*Math.PI*5)*Math.exp(-2*u)*Math.min(1,u*7)*Math.min(1,(1-u)*5);
    r.addColorStop(rr,v>=0?'rgba(255,255,255,'+v.toFixed(3)+')':'rgba(0,0,0,'+(-v*.85).toFixed(3)+')');
  }
  g.fillStyle=r;g.fillRect(0,0,512,512);return c;
};
let ringTexture=makeRingTexture();
function addRipple(x,size,start){ripples.push({x,size,start})}
function drawRipples(t){
  ripples=ripples.filter(r=>t-r.start<RIPPLE_LIFE);
  if(!ripples.length)return;
  ctx.save();ctx.clip(surfacePath(t,-1,false));
  // Only on the open water, never over the cliffs either side.
  ctx.clip(waterMask);
  ctx.globalCompositeOperation='overlay';
  for(const r of ripples){
    const age=t-r.start,p=age/RIPPLE_LIFE,ease=1-(1-p)**2.4;
    const rx=r.size*(.45+2.8*ease),ry=rx*.075,cy=lineDisplay(r.x,t)-2-ry*.5;
    const strength=(1-p)**1.3*Math.min(1,age/.1)*Math.min(1,.55+r.size/160);
    // Twice over for a stronger mark from the bigger stones.
    for(let k=0;k<2;k++){ctx.globalAlpha=Math.min(1,strength*(k?.6:1));ctx.drawImage(ringTexture,r.x-rx,cy-ry,rx*2,ry*2)}
  }
  ctx.restore();
}
// A bubble bursting where it met the surface: the dome sits on the water and bursts into
// a little crown of drops, riding the waves.
function drawPops(t){
  if(!popSheet||!pops.length)return;
  const life=POP_FRAMES*POP_FRAME_TIME;
  pops=pops.filter(p=>t-p.start<life);
  for(const p of pops){
    const f=Math.max(0,Math.min(POP_FRAMES-1,Math.floor((t-p.start)/POP_FRAME_TIME))),k=2*p.r*POP_GROW/POP_DOME;
    ctx.save();ctx.globalAlpha=.9;ctx.translate(p.x,lineDisplay(p.x,t));ctx.scale(p.flip*k,k);
    ctx.drawImage(popSheet,(f%3)*POP_W,Math.floor(f/3)*POP_H,POP_W,POP_H,-POP_W/2,-POP_BASE,POP_W,POP_H);
    ctx.restore();
  }
}
function drawSplashes(t){
  const life=SPLASH_FRAMES*SPLASH_FRAME_TIME;
  splashes=splashes.filter(s=>t-s.start<life);
  for(const s of splashes){
    const f=Math.max(0,Math.min(SPLASH_FRAMES-1,Math.floor((t-s.start)/SPLASH_FRAME_TIME)));
    const k=s.width/SPLASH_W;
    // The foot of the crown sits on the surface, just above the painted line.
    ctx.save();ctx.translate(s.x,lineDisplay(s.x,t)-3);ctx.scale(s.flip*k,k);
    ctx.drawImage(splashSheet,(f%8)*SPLASH_W,Math.floor(f/8)*SPLASH_H,SPLASH_W,SPLASH_H,-SPLASH_W/2,-SPLASH_BASE-8,SPLASH_W,SPLASH_H);
    ctx.restore();
  }
}
// The background is one tall picture in three pieces that meet row for row:
// art/lake-top.webp (979 rows above y=0), art/lake.webp (the lake, y 0..H) and
// art/lake-bottom.webp (BOTTOM rows under it). Each screen shows a band of it, as wide as
// the picture when that leaves the play area room (desktop), centred on the picture's
// middle and moved only as far as needed to keep the play area in view. Play happens in
// the same place everywhere, so the game is the same on every screen.
const BOTTOM = 480;
const SKY_TOP = -979;
// Screens taller than the whole picture stretch only the open sky above SKY_FOLD (clouds,
// no cliffs), gently near the fold and more towards the top.
const SKY_FOLD = -600, SKY_STRETCH_MAX = 2;
// The cliffs stones can hit, with a margin: tall screens always show this width.
// Phones show about the basin and the cliff edges a stone can reach, no more.
const PLAY_SPAN = 920;
const TALL_ASPECT = 1.2;
// Upright screens come closer still: the basin's rim at the waterline (where the rock walls
// start) goes past the screen's sides (TALL_RIM_CROP of its width), so the tops of the walls
// are cut a little. The view is centred halfway between the rim's middle and the basin's
// middle at its floor, as the basin leans left as it deepens. (They showed PLAY_SPAN across
// until 4 December 2026, then the rim less 3% until 5 December.)
const TALL_RIM_CROP = .10;
const TALL_RIM = [edgeAt(left,water),edgeAt(right,water)];
const TALL_FLOOR = [edgeAt(left,bedHeight(W/2)),edgeAt(right,bedHeight(W/2))];
const TALL_SPAN = (TALL_RIM[1]-TALL_RIM[0])*(1-TALL_RIM_CROP), TALL_MIDDLE = (TALL_RIM[0]+TALL_RIM[1]+TALL_FLOOR[0]+TALL_FLOOR[1])/4;
// Rows that always stay on screen: the stone in hand with room to aim above it, and the
// floor the stones rest on.
// (World rows: the stone is held at origin.y.)
const PLAY_TOP = origin.y-120, PLAY_BOTTOM = 900;
// The whole picture's top, bottom and middle in world rows.
const PICTURE_TOP = py(SKY_TOP), PICTURE_BOTTOM = py(H+BOTTOM), PICTURE_MIDDLE = (PICTURE_TOP+PICTURE_BOTTOM)/2;
// The sky is put together once per stretch in its own canvas, one whole row at a time,
// then drawn as a single image. Pieces drawn side by side at fractional screen rows let
// the backdrop show through their joins as thin lines. Two extra rows of the painting's
// last line reach under the lake, so the join at y=0 is covered too.
let skyCache=null,skyCacheA=-1;
function skyCanvas(){
  const a=Math.min(SKY_STRETCH_MAX,Math.ceil(view.a*20)/20);
  if(skyCache&&skyCacheA===a)return skyCache;
  const fold=SKY_FOLD-SKY_TOP,below=-SKY_FOLD,above=Math.ceil(fold*(1+a));
  const R=BG,c=skyCache||document.createElement('canvas');c.width=W*R;c.height=(above+below+2)*R;
  const g=c.getContext('2d');g.imageSmoothingQuality='high';
  g.drawImage(lakeTop,0,fold*R,W*R,below*R,0,above*R,W*R,below*R);
  g.drawImage(lakeTop,0,lakeTop.height-1,W*R,1,0,(above+below)*R,W*R,2*R);
  if(!a)g.drawImage(lakeTop,0,0,W*R,fold*R,0,0,W*R,fold*R);
  else for(let y=0;y<above*R;y++){
    // Row y sits u of the band above the fold; source row v solves v+a*v² = u.
    const u=(above*R-y-.5)/(fold*R),v=Math.min(1,(-1+Math.sqrt(1+4*a*u))/(2*a));
    g.drawImage(lakeTop,0,Math.max(0,fold*R*(1-v)-.5),W*R,1,0,y,W*R,1);
  }
  skyCache=c;skyCacheA=a;return c;
}
// The average colour of the picture's very last two rows, to carry the depths on below it.
// Measured once from each picture and written down: reading pixels back from the picture
// is refused when the game is opened as a file, which stopped every frame on tall screens.
function depthColour(){return BG>1?'rgb(12,46,55)':'rgb(11,45,53)'}
function drawSky(){
  if(ipy(view.top)>=-.5)return;
  const c=skyCanvas();
  ctx.drawImage(c,0,-(c.height/BG-2),W,c.height/BG);
}
const nextEl=document.querySelector('#next'),titleEl=document.querySelector('h1'),pointsEl=document.querySelector('.points');
let placedNext='';
// Where the dotted line meets the water (aimEntry: the point and the line's direction
// there, and how hard the throw is: 0 to 1), if it reaches the water before it ends;
// drawAimArrow points on from it.
let aimEntry=null;
// The top of the stone in hand, in world rows, as it rests at heldAngle.
function heldStoneTop(){
  const m=models&&models[current];if(!m)return origin.y;
  const c=Math.cos(heldAngle),sn=Math.sin(heldAngle);
  let top=Infinity;for(const p of m.points)top=Math.min(top,(p.x-m.center.x)*sn+(p.y-m.center.y)*c);
  return origin.y+top;
}
// Each dot of the dotted line is one small picture of a dot and its soft shadow, made once
// for the current zoom (a blurred shadow drawn 18 times a frame is slow on phones).
let aimDot=null;
function aimDotPicture(k){
  if(aimDot&&aimDot.k===k)return aimDot;
  const r=3*k,pad=Math.ceil(r+14*k+2),c=document.createElement('canvas');c.width=c.height=2*pad;
  const g=c.getContext('2d');g.fillStyle='#fffee9';g.shadowColor='rgba(8,30,38,.38)';g.shadowBlur=12*k;g.shadowOffsetY=1.5*k;
  g.beginPath();g.arc(pad,pad,r,0,Math.PI*2);g.fill();
  return aimDot={k,canvas:c,pad};
}
function drawAim(){
  let {x:vx,y:vy}=aimVelocity();
  let x=origin.x,y=origin.y+heldBob.y;
  const gravity=engine.gravity.y*engine.gravity.scale*(1000/60)**2;
  // A soft dark shadow under each dot keeps them visible on the bright sky and water.
  const k=pixelScale()*view.sx;
  aimEntry=null;const power=Math.hypot(vx,vy)/AIM_MAX_SPEED;
  const dot=aimDotPicture(Math.round(k*100)/100),ds=dot.canvas.width/dot.k,dp=dot.pad/dot.k;
  for(let frame=1;frame<=36;frame++){
    vx*=.997;vy=vy*.997+gravity;
    if(y+vy>water&&y<=water){const f=(water-y)/vy;aimEntry={x:x+vx*f,y:water,vx,vy,power}}
    x+=vx;y+=vy;
    if(y>water||x<edgeAt(left,y)||x>edgeAt(right,y))break;
    if(frame%2===0)ctx.drawImage(dot.canvas,x-dp,y-dp,ds,ds);
  }
}
// A white arrow just under the water where the dotted line goes in, along the line, so the
// way a stone will go on is clear in the water too, where the dots end. It is drawn over
// the water's tint, and keeps its size on screen when the view is zoomed out (phones).
// Its length goes with how hard the throw is: length[0] for the softest, length[1] for
// the hardest.
const AIM_ARROW={gap:14,length:[16,62],head:11,width:3.2};
function drawAimArrow(){
  if(!aimEntry)return;
  const s=view.sx,u=Math.max(1,.8/s),{x,y,vx,vy,power}=aimEntry;
  ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(vy,vx));
  const [short,long]=AIM_ARROW.length;
  const g=AIM_ARROW.gap*u,l=(short+(long-short)*Math.min(1,power))*u,h=AIM_ARROW.head*u;
  ctx.strokeStyle='#ffffff';ctx.lineWidth=AIM_ARROW.width*u;ctx.lineCap='round';ctx.lineJoin='round';
  const k=pixelScale()*s*u;
  ctx.shadowColor='rgba(8,30,38,.45)';ctx.shadowBlur=10*k;ctx.shadowOffsetY=1.5*k;
  ctx.beginPath();ctx.moveTo(g,0);ctx.lineTo(g+l,0);
  ctx.moveTo(g+l-h,-h*.8);ctx.lineTo(g+l,0);ctx.lineTo(g+l-h,h*.8);ctx.stroke();
  ctx.restore();
}
function draw(){
  bounceBudget=PHONE?BOUNCE_PER_FRAME_PHONE:Infinity;
  stoneBudget=STONE_REBUILDS_PHONE;stoneFrame++;
  const w=canvas.clientWidth,h=canvas.clientHeight,d=pixelScale();
  if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
  // One uniform scale: the picture's full width where the play area fits (narrower only
  // on very wide screens). Tall screens (phones) show just TALL_SPAN across: the basin to
  // its rim, cropping the sky and the depths instead.
  // A screen counts as tall from TALL_ASPECT (height over width) on: every upright screen,
  // from a tablet held upright down to a phone, also when a page around the game (a site
  // showing it in a frame, with its own bars) leaves it less tall than the phone itself.
  const fitW=w/W,tall=h/w>TALL_ASPECT;
  let s=tall?w/TALL_SPAN:Math.min(fitW,w/PLAY_SPAN);
  if(h/s<PLAY_BOTTOM-PLAY_TOP)s=h/(PLAY_BOTTOM-PLAY_TOP);
  const rows=h/s;
  let top;
  // On tall screens the water, from the surface to the lake floor, sits in the middle of
  // the screen; below the picture the last row of its depths carries on.
  if(tall)top=Math.min(PLAY_TOP,(water+bedHeight(W/2))/2-rows/2);
  else top=Math.min(PICTURE_BOTTOM-rows,Math.min(PLAY_TOP,Math.max(PLAY_BOTTOM-rows,PICTURE_MIDDLE-rows/2)));
  if(rows<=PICTURE_BOTTOM-PICTURE_TOP)top=Math.max(top,PICTURE_TOP);
  // The sky stretch is worked out in picture rows.
  const a=Math.max(0,Math.min(SKY_STRETCH_MAX,(SKY_TOP-ipy(top))/(SKY_FOLD-SKY_TOP)));
  view={sx:s,sy:s,a,top,x:tall?w/2-TALL_MIDDLE*s:(w-W*s)/2,y:-top*s};
  ctx.setTransform(d*s,0,0,d*s,d*view.x,d*view.y);
  // Anything the picture does not reach (the sides of a very wide screen) is dark water.
  ctx.fillStyle='#163b43';ctx.fillRect(-view.x/s,top,w/s,rows);
  // The Next preview sits on the title's line, centred on the screen. When the title and
  // the scores leave no room between them (phones) it goes halfway between the bottom of
  // the hint and the top of the stone in hand (as it rests, not as it turns with the aim),
  // still centred across.
  const tr=titleEl.getBoundingClientRect(),pr=pointsEl.getBoundingClientRect(),nw=nextEl.offsetWidth,nh=nextEl.offsetHeight;
  let nTop=tr.top+tr.height/2,nLeft=w/2;
  if(nLeft-nw/2<tr.right+12||nLeft+nw/2>pr.left-12){
    const hintBottom=titleEl.parentElement.getBoundingClientRect().bottom;
    nTop=(hintBottom+view.y+heldStoneTop()*s)/2;
    nTop=Math.max(nTop,hintBottom+nh/2+4);
  }
  const place=Math.round(nTop)+'|'+Math.round(nLeft);
  if(place!==placedNext){placedNext=place;const [top,leftPx]=place.split('|');nextEl.style.top=top+'px';nextEl.style.left=leftPx+'px'}
  const seconds=performance.now()/1000;
  updateHeldBob(seconds);
  // The picture and the water painted from it are drawn in picture rows, stretched.
  ctx.save();ctx.translate(0,BG_ANCHOR*(1-BG_STRETCH));ctx.scale(1,BG_STRETCH);
  drawSky();
  ctx.drawImage(lake,0,0,W,H);
  const viewBottom=ipy((h-view.y)/s);
  if(viewBottom>H)ctx.drawImage(lakeBottom,0,H,W,lakeBottom.height/BG);
  if(viewBottom>H+BOTTOM){ctx.fillStyle=depthColour();ctx.fillRect(-view.x/s,H+BOTTOM-.5,w/s,viewBottom-H-BOTTOM+1)}
  drawWater(seconds);
  ctx.restore();
  drawHeldReflection(seconds);
  ctx.save();ctx.clip(waterMask);drawGlints(seconds);ctx.restore();
  drawFoam(seconds);
  drawHeldGlow(seconds);
  drawWeeds(seconds,'far');
  drawSwimmer(seconds,horizonSwimmer);
  drawWeeds(seconds,'mid');
  drawSwimmer(seconds,backSwimmer);
  drawGulls(seconds);
  drawDangerLine(seconds);
  drawBubbles(seconds);
  // Stones and their shadows stay put: the sway is for the water and what floats in it.
  for(const b of stones)drawShadow(b);
  const bounce=bounceLights();
  burstLights(bounce.on);
  drawGroundBounce(bounce.ground);
  drawMoonHalo(seconds);
  drawBursts(seconds);
  // Sparks go under the stones: the new stone hides where they start. So does the air
  // a fast stone drags down behind it.
  drawCavities(seconds);
  drawShards();
  frostReady=false;
  if(!PHONE&&(stones.some(b=>b.tier)||(!ready&&!over&&current)))takeFrost();
  for(const b of stones)drawStone(b,bounce.on.get(b));
  drawBubbles(seconds,true);
  drawRipples(seconds);
  drawSplashes(seconds);
  drawPops(seconds);
  if(!ready&&!over){
    if(aim)drawAim();
    const held=aimedAngle(),hy=origin.y+heldBob.y;paintStone(origin.x,hy,current,held,heldBody);clearEdges(origin.x,hy,current,held);rimLight(origin.x,hy,current,held);paintSeaLight(origin.x,hy,current,held);
  }
  drawMoonGlints(seconds);
  drawSwimmer(seconds,frontSwimmer);
  drawWeeds(seconds,'near');
  drawUnderwaterTint(seconds);
  if(!ready&&!over&&aim)drawAimArrow();
  drawTallies(seconds);
}
// A glow of the waiting stone's own colour on the water right under it: a soft flat oval
// on the surface, fading in when the stone appears and out after it is thrown.
// It is laid on the water in screen blend: it only lightens what is there, never covers it.
const HELD_GLOW_ALPHA=.55,HELD_GLOW_SIZE=1.4;
let heldGlow=0,heldGlowTier=0;
function drawHeldGlow(t){
  const showing=!ready&&!over;
  if(showing)heldGlowTier=current;
  heldGlow=showing?Math.min(1,heldGlow+.06):Math.max(0,heldGlow-.08);
  if(heldGlow<=.01)return;
  const x=origin.x,y=lineDisplay(x,t)-34,rx=(widths[heldGlowTier]*.9+35)*HELD_GLOW_SIZE,ry=(15+widths[heldGlowTier]*.06)*HELD_GLOW_SIZE;
  const c=BOUNCE[heldGlowTier].rgb;
  ctx.save();ctx.clip(surfacePath(t,1,false));ctx.globalCompositeOperation='screen';
  ctx.translate(x,y);ctx.scale(rx,ry);
  const g=ctx.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,rgba(c,HELD_GLOW_ALPHA*heldGlow));g.addColorStop(.5,rgba(c,.4*HELD_GLOW_ALPHA*heldGlow));g.addColorStop(1,rgba(c,0));
  ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);
  // A brighter core where the light lands, screened on top.
  const core=ctx.createRadialGradient(0,0,0,0,0,.55);core.addColorStop(0,rgba(c,.35*heldGlow));core.addColorStop(1,rgba(c,0));
  ctx.fillStyle=core;ctx.fillRect(-1,-1,2,2);ctx.restore();
}
// The waiting stone's reflection on the surface under it: the stone mirrored, its lowest
// point nearest the stone, so only that tip shows in the band of water, fading away
// downwards before the waterline. It is built on its own canvas one screen pixel row at a
// time (no rows overlap, so no stripes), each row moved sideways by the surface's own
// sway (surfaceSway) and a slow, wide ripple that grows away from the stone, so it moves
// with the waves; then faded towards the bottom and laid on the water once.
// depth: how far above the waterline it starts (never above the stone's tip); fade: the
// share of that band over which it fades out, from the top.
const HELD_REFLECTION={alpha:.5,depth:36,fade:.85,ripple:1.6,tint:[22,74,88],tintAlpha:.3};
const reflCanvas=document.createElement('canvas'),reflCtx=reflCanvas.getContext('2d');
const reflBand=document.createElement('canvas'),reflBandCtx=reflBand.getContext('2d');
function drawHeldReflection(t){
  if(ready||over||!current||heldGlow<=.01)return;
  const tier=current,m=models[tier],w=widths[tier],h=m.height,angle=aimedAngle(),x=origin.x;
  const q=pixelScale()*view.sx,cos=Math.cos(angle),sin=Math.sin(angle);
  let tip=-1e9;for(const p of m.points){const dx=p.x-m.center.x,dy=p.y-m.center.y;tip=Math.max(tip,dx*sin+dy*cos)}
  const size=Math.ceil(Math.hypot(w,h)*q)+2;
  if(reflCanvas.width<size||reflCanvas.height<size)reflCanvas.width=reflCanvas.height=Math.max(size,reflCanvas.width);
  const g=reflCtx;g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='source-over';g.globalAlpha=1;g.clearRect(0,0,reflCanvas.width,reflCanvas.height);
  g.setTransform(q,0,0,-q,size/2,size/2);g.rotate(angle);g.drawImage(sprites[tier],-m.center.x,-m.center.y,w,h);
  g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='source-atop';g.fillStyle=rgba(HELD_REFLECTION.tint,HELD_REFLECTION.tintAlpha);g.fillRect(0,0,size,size);
  const line=lineDisplay(x,t),top=Math.max(line-HELD_REFLECTION.depth,origin.y+tip),span=Math.max(1,line-top);
  const rows=Math.min(Math.ceil(span*q),Math.floor(size/2+tip*q)),row0=size/2-tip*q,pad=Math.ceil(8*q),bw=size+2*pad;
  if(rows<1)return;
  if(reflBand.width<bw||reflBand.height<rows){reflBand.width=Math.max(bw,reflBand.width);reflBand.height=Math.max(rows,reflBand.height)}
  const o=reflBandCtx;o.setTransform(1,0,0,1,0,0);o.globalAlpha=1;o.globalCompositeOperation='source-over';o.clearRect(0,0,reflBand.width,reflBand.height);
  const bob=Math.round(heldBob.y*q);
  for(let j=0;j<rows;j++){
    const y=top+(j+.5)/q,k=j/rows,r=row0+j+bob;
    if(r<0||r>=size)continue;
    const shift=surfaceSway(ipy(y),t)+HELD_REFLECTION.ripple*k*Math.sin(y*.18-t*1.5);
    o.drawImage(reflCanvas,0,r,size,1,pad+shift*q,j,size,1);
  }
  // Fading out downwards: full at the stone's tip, gone a little above the waterline.
  const fade=o.createLinearGradient(0,0,0,rows*HELD_REFLECTION.fade);
  fade.addColorStop(0,'rgba(0,0,0,1)');fade.addColorStop(.35,'rgba(0,0,0,.6)');fade.addColorStop(1,'rgba(0,0,0,0)');
  o.globalCompositeOperation='destination-in';o.fillStyle=fade;o.fillRect(0,0,bw,rows);
  ctx.save();ctx.clip(surfacePath(t,1,false));ctx.globalAlpha=HELD_REFLECTION.alpha*heldGlow;
  ctx.drawImage(reflBand,0,0,bw,rows,x-bw/(2*q),top,bw/q,rows/q);
  ctx.restore();
}
// A faint wash of lake water over everything below the surface line, stones included.
const UNDERWATER_TINT='rgba(18,125,144,.2)';
function drawUnderwaterTint(t){
  ctx.fillStyle=UNDERWATER_TINT;ctx.fill(surfacePath(t,1,true));
}
// The lapis, rose quartz, serpentine and moonstone come with their own normal maps at full size and are lit
// live by a small WebGL shader instead of baked pictures, by the same light as the other
// stones (from above, turning against the stone as it rolls). Most of the picture's soft
// painted shading is taken out first (it would turn with the stone) and the light from the
// normal map put in its place; the fine painted detail stays.
// The moonstone also shows adularescence: a glow from thin layers inside it that sits on
// the side facing the light, wanders over the stone as it turns and changes colour with
// the angle, mostly blue, through violet and cyan, to gold along the rim facing the light.
// detail: how much of the normal map's fine relief is kept (the rest is its blurred form).
// nacre: the moonstone's mother-of-pearl colours, which keep drifting while it lies still;
// body: how far its milky white is taken down where those colours show.
// unshine: how far the picture's own painted glints (near white) are taken down, since they
// would turn with the stone; the shader puts the highlight where the light is instead.
// peak: the most the light may brighten a point (1.45 unless given). The serpentine's pale
// yellow-green burnt out to white on the side facing the light, so its light is gentler.
const SHADED={0:{gloss:24,spec:.3,flatten:.4,relief:.42,detail:.48,sheen:0,lobe:10,unshine:0,fleck:0},3:{gloss:45,spec:.5,flatten:.45,relief:.7,detail:.5,sheen:0,lobe:10,unshine:0,fleck:0},4:{gloss:60,spec:.6,flatten:.5,relief:.55,detail:.4,sheen:0,lobe:10,unshine:0,fleck:0},5:{gloss:18,spec:.25,flatten:.55,relief:.9,detail:.8,sheen:0,lobe:10,unshine:0,fleck:1},6:{gloss:40,spec:.45,flatten:.5,relief:.75,detail:.7,sheen:0,lobe:10,unshine:0,fleck:0},7:{gloss:22,spec:.22,flatten:.6,relief:.6,peak:1.1,detail:1,sheen:0,lobe:10,unshine:0,fleck:0},8:{gloss:70,spec:.6,flatten:.2,relief:.5,detail:.3,sheen:.6,lobe:22,unshine:.6,fleck:0,nacre:.25,body:.5}};
const SHADE_LIGHT_Z=.75,SHADE_ATLAS=256;
let stoneShader=null;
const shadedNormals={};
function makeStoneShader(){
  const c=document.createElement('canvas');
  const gl=c.getContext('webgl',{premultipliedAlpha:true,alpha:true,antialias:false,preserveDrawingBuffer:true});
  if(!gl)return null;
  const compile=(type,src)=>{const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(sh));return sh};
  const prog=gl.createProgram();
  gl.attachShader(prog,compile(gl.VERTEX_SHADER,`attribute vec2 p;varying vec2 uv;
void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}`));
  gl.attachShader(prog,compile(gl.FRAGMENT_SHADER,`precision mediump float;
varying vec2 uv;
uniform sampler2D albedo,nmap,low,nblur;
uniform vec2 light,bias;
uniform float lightZ,flatten,meanLum,relief,spec,gloss,sheen,turn,detail,lobePow,unshine,fleck,nacre,drift,body,peak;
// Slow clocks for the moonstone, each wrapped to its own period on the page (a growing
// time would lose precision here): wave, sheen hue, two film ripples (radians).
uniform vec4 clock;
vec3 hue(float h){return .5+.5*cos(6.28318*(h+vec3(0.,.33,.67)));}
void main(){
  vec4 a=texture2D(albedo,uv);
  if(a.a<.003){gl_FragColor=vec4(0.);return;}
  vec3 c=a.rgb;
  // Painted soft shading out: divide by the blurred brightness around this point.
  vec3 lowC=texture2D(low,uv).rgb;
  float lowL=dot(lowC,vec3(.2126,.7152,.0722));
  float bright=dot(c,vec3(.2126,.7152,.0722)),chroma=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
  c=mix(c,lowC,unshine*smoothstep(.86,.97,bright)*(1.-smoothstep(.05,.2,chroma)));
  c*=mix(1.,clamp(meanLum/max(lowL,.04),.5,2.),flatten);
  vec4 nn=mix(texture2D(nblur,uv),texture2D(nmap,uv),detail);
  vec3 n=normalize(vec3(nn.r*2.-1.-bias.x,-(nn.g*2.-1.)-bias.y,max(.05,nn.b*2.-1.)));
  vec3 L=normalize(vec3(light,lightZ));
  float d=max(0.,dot(n,L));
  c*=clamp(1.+relief*(d-L.z)/L.z,.55,peak);
  vec3 H=normalize(L+vec3(0.,0.,1.));
  float sp=pow(max(0.,dot(n,H)),gloss)*spec;
  // Lapis: the gold flecks of pyrite catch the light on their own, sharp and bright.
  if(fleck>0.){float gold=smoothstep(.08,.25,(a.r+a.g)*.5-a.b)*smoothstep(.35,.6,a.r);sp+=fleck*gold*pow(max(0.,dot(n,H)),6.)*1.4;}
  c=1.-(1.-c)*(1.-sp*(.75+.25*c));
  if(sheen>0.){
    vec3 nl=normalize(n+vec3(0.,0.,.8));
    float lobe=pow(max(0.,dot(nl,H)),lobePow);
    float wave=sin(turn*6.28318+dot(uv,vec2(7.,4.))+3.*dot(n.xy,light)+clock.x);
    vec3 col=hue(.33+.09*sin(turn*12.566+clock.y)+.06*wave);
    float rim=smoothstep(.35,.85,length(n.xy))*max(0.,dot(normalize(n.xy+vec2(1e-4)),normalize(light)));
    col=mix(col,vec3(1.,.8,.4),.75*rim);
    float lum=dot(a.rgb,vec3(.3,.59,.11));
    c+=col*sheen*lobe*(.65+.35*wave+.5*rim)*(.4+.6*lum);
  }
  if(nacre>0.){
    // Mother of pearl: thin-film colours over the whole stone in soft rainbow bands that
    // follow the surface tilt, stronger towards the edges, and drift slowly by themselves.
    float lum=dot(a.rgb,vec3(.3,.59,.11));
    float film=1.5*dot(n.xy,vec2(1.,.7))+dot(uv,vec2(2.1,-1.5))+.4*sin(dot(uv,vec2(8.,5.))+clock.z)+.3*sin(dot(n.xy,vec2(-4.,3.))-clock.w)+drift+turn;
    // The colour moves, the brightness does not: only the film colour's difference from grey
    // is added, so a pale stone takes on soft colour without washing out to white.
    vec3 film3=hue(film);
    float amt=nacre*(.45+.55*smoothstep(.1,.7,length(n.xy)));
    // The milky body is taken down a little first, giving the colours room and the stone depth.
    c=c*(1.-body*amt)+(film3-dot(film3,vec3(.2126,.7152,.0722)))*amt;
  }
  gl_FragColor=vec4(min(c,vec3(1.))*a.a,a.a);
}`));
  gl.linkProgram(prog);
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const loc=gl.getAttribLocation(prog,'p');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
  const u={};for(const name of ['albedo','nmap','low','nblur','nacre','drift','body','peak','clock','detail','lobePow','unshine','fleck','light','bias','lightZ','flatten','meanLum','relief','spec','gloss','sheen','turn'])u[name]=gl.getUniformLocation(prog,name);
  gl.uniform1i(u.albedo,0);gl.uniform1i(u.nmap,1);gl.uniform1i(u.low,2);gl.uniform1i(u.nblur,3);
  const texture=src=>{const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src);
    for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,k,v);
    return t};
  const tiers={};
  const addTier=t=>{
    const sp=sprites[t],nm=shadedNormals[t];
    // The blurred picture, for taking out the painted shading, and its mean brightness.
    const lw=64,lh=Math.round(64*sp.height/sp.width),low=document.createElement('canvas');low.width=lw;low.height=lh;
    const lg=low.getContext('2d',{willReadFrequently:true});lg.filter='blur(5px)';lg.drawImage(sp,0,0,lw,lh);
    const ld=lg.getImageData(0,0,lw,lh).data;let sum=0,cnt=0;
    for(let i=0;i<ld.length;i+=4)if(ld[i+3]>128){sum+=(.2126*ld[i]+.7152*ld[i+1]+.0722*ld[i+2])/255;cnt++}
    // The normal map's average tilt over the stone, taken off so a flat face faces the viewer.
    const nb=document.createElement('canvas');nb.width=128;nb.height=Math.round(128*nm.height/nm.width);
    const ng=nb.getContext('2d',{willReadFrequently:true});ng.drawImage(nm,0,0,nb.width,nb.height);
    const nd=ng.getImageData(0,0,nb.width,nb.height).data;let bx=0,by=0,bn=0;
    for(let i=0;i<nd.length;i+=4)if(nd[i+3]>100){bx+=nd[i]/127.5-1;by+=-(nd[i+1]/127.5-1);bn++}
    // The normal map blurred: the stone's broad form without its fine relief.
    const bl=document.createElement('canvas');bl.width=256;bl.height=Math.round(256*nm.height/nm.width);
    const bg=bl.getContext('2d');bg.filter='blur(6px)';bg.drawImage(nm,0,0,bl.width,bl.height);
    tiers[t]={albedo:texture(sp),nmap:texture(nm),low:texture(low),nblur:texture(bl),meanLum:sum/cnt,bias:[bx/bn,by/bn]};
  };
  for(const t of Object.keys(SHADED))if(shadedNormals[t])addTier(t);
  c.addEventListener('webglcontextlost',()=>{stoneShader=null});
  return {tiers,addTier,render(target,t,angle,time=0){
    const T=tiers[t],S=SHADED[t];
    if(c.width!==target.width||c.height!==target.height){c.width=target.width;c.height=target.height}
    gl.viewport(0,0,c.width,c.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,T.albedo);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,T.nmap);
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,T.low);
    gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,T.nblur);
    gl.uniform1f(u.detail,S.detail);gl.uniform1f(u.lobePow,S.lobe);gl.uniform1f(u.unshine,S.unshine);gl.uniform1f(u.fleck,S.fleck);
    // The light is fixed in the world, so in the stone's own frame it turns the other way.
    gl.uniform2f(u.light,-Math.sin(angle),-Math.cos(angle));gl.uniform2f(u.bias,T.bias[0],T.bias[1]);
    gl.uniform1f(u.lightZ,SHADE_LIGHT_Z);gl.uniform1f(u.flatten,S.flatten);gl.uniform1f(u.meanLum,T.meanLum);
    gl.uniform1f(u.relief,S.relief);gl.uniform1f(u.peak,S.peak||1.45);gl.uniform1f(u.spec,S.spec);gl.uniform1f(u.gloss,S.gloss);gl.uniform1f(u.sheen,S.sheen);
    gl.uniform1f(u.turn,angle/(2*Math.PI));gl.uniform1f(u.nacre,S.nacre||0);gl.uniform1f(u.body,S.body||0);const TAU=2*Math.PI;gl.uniform1f(u.drift,time*.07%1);gl.uniform4f(u.clock,time*.6%TAU,time*.23%TAU,time*.45%TAU,time*.31%TAU);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    const g=target.getContext('2d');g.globalCompositeOperation='source-over';g.globalAlpha=1;g.clearRect(0,0,target.width,target.height);g.drawImage(c,0,0);
  }};
}
// Loads the normal maps of some kinds, starts the shader (first) or gives it these kinds,
// and makes what the rest of the game reads for the other stones: a 32-frame lit atlas
// (shards, and the fallback without WebGL) and the 16 facing masks for bounced light, both
// from the normal map.
async function prepareShadedStones(kinds,first){
  for(const t of kinds)shadedNormals[t]=await loadImage(SHADED_ART[t].normal);
  if(first){try{stoneShader=makeStoneShader()}catch(e){console.error(e);stoneShader=null}}
  else if(stoneShader)for(const t of kinds)stoneShader.addTier(t);
  for(const t of kinds){
    const sp=sprites[t],fw=SHADE_ATLAS,fh=Math.round(SHADE_ATLAS*sp.height/sp.width);
    const atlas=document.createElement('canvas');atlas.width=fw*8;atlas.height=fh*4;const ag=atlas.getContext('2d');
    const frame=document.createElement('canvas');frame.width=fw;frame.height=fh;
    for(let k=0;k<32;k++){
      if(stoneShader)stoneShader.render(frame,t,k/32*2*Math.PI);
      else{const g=frame.getContext('2d');g.clearRect(0,0,fw,fh);g.drawImage(sp,0,0,fw,fh)}
      ag.drawImage(frame,(k%8)*fw,Math.floor(k/8)*fh);
    }
    litStones[t]=atlas;
    const nm=shadedNormals[t],nc=document.createElement('canvas');nc.width=fw;nc.height=fh;
    const ng=nc.getContext('2d',{willReadFrequently:true});ng.drawImage(nm,0,0,fw,fh);const N=ng.getImageData(0,0,fw,fh).data;
    ng.clearRect(0,0,fw,fh);ng.drawImage(sp,0,0,fw,fh);const A=ng.getImageData(0,0,fw,fh).data;
    const bias=stoneShader?stoneShader.tiers[t].bias:[0,0];
    const out=new ImageData(fw*8,fh*2);
    for(let k=0;k<16;k++){
      const phi=k/16*Math.PI*2;let D=[Math.cos(phi),Math.sin(phi),.45];const dl=Math.hypot(...D);D=D.map(v=>v/dl);
      const ox=(k%8)*fw,oy=Math.floor(k/8)*fh;
      for(let y=0;y<fh;y++)for(let x=0;x<fw;x++){
        const p=(y*fw+x)*4,q=((oy+y)*fw*8+ox+x)*4;
        let nx=N[p]/127.5-1-bias[0],ny=-(N[p+1]/127.5-1)-bias[1],nz=Math.max(.05,N[p+2]/127.5-1);const l=Math.hypot(nx,ny,nz);
        const f=Math.max(0,(nx*D[0]+ny*D[1]+nz*D[2])/l);
        out.data[q]=out.data[q+1]=out.data[q+2]=255;out.data[q+3]=Math.round(255*Math.pow(f,1.4)*A[p+3]/255);
      }
    }
    const fc=document.createElement('canvas');fc.width=fw*8;fc.height=fh*2;fc.getContext('2d').putImageData(out,0,0);facing[t]=fc;
  }
}
// Frosted stones: every stone but the pebble is a little see-through (FROST_ALPHA), and
// what shows through it is blurred, like frosted glass. Before the stones are painted, the
// frame so far is copied once into a small canvas (FROST_SCALE of the screen), which blurs
// it; each stone then takes that copy, clipped to its outline, and is painted over it. Only
// drawing is used, never reading the frame back, so it works the same on a page opened
// straight from a file.
// Towards the rim the glass grows clearer: after a stone is painted, the blurred view is laid
// over it once more through its edge mask, strongest at the outline (FROST_EDGE) and gone
// FROST_EDGE_DEPTH of the stone's smaller side inside it, so the middle stays as it is.
const FROST_ALPHA=.8,FROST_SCALE=1/8,FROST_BLUR=1.5,FROST_EDGE=.45,FROST_EDGE_DEPTH=.12;
const frost=document.createElement('canvas'),frostCtx=frost.getContext('2d');
// A phone has no frosted glass: its stones are drawn solid, as copying and blurring the
// frame is costly there.
let frostReady=false;
function takeFrost(){
  const w=Math.max(1,Math.round(canvas.width*FROST_SCALE)),h=Math.max(1,Math.round(canvas.height*FROST_SCALE));
  if(frost.width!==w||frost.height!==h){frost.width=w;frost.height=h}
  frostCtx.filter='blur('+FROST_BLUR+'px)';frostCtx.imageSmoothingQuality='high';
  frostCtx.clearRect(0,0,w,h);frostCtx.drawImage(canvas,0,0,w,h);frostCtx.filter='none';
  frostReady=true;
}
function paintStone(x,y,t,angle,holder){
  if(!t||!frostReady)return paint(x,y,t,angle,holder);
  const m=models[t];
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.beginPath();
  for(const p of m.points)ctx.lineTo((p.x-m.center.x)*.98,(p.y-m.center.y)*.98);
  ctx.closePath();ctx.clip();ctx.setTransform(1,0,0,1,-devX,-devY);ctx.drawImage(frost,0,0,canvas.width,canvas.height);ctx.restore();
  ctx.save();ctx.globalAlpha=FROST_ALPHA;paint(x,y,t,angle,holder);ctx.restore();
}
// A kind's edge mask: its outline, less the outline blurred (so 0 well inside, about half
// at the rim), doubled. Drawing only, no reading back.
const edgeMasks={};
function edgeMask(t){
  if(edgeMasks[t])return edgeMasks[t];
  const sp=sprites[t],k=256/Math.max(sp.width,sp.height),w=Math.round(sp.width*k),h=Math.round(sp.height*k);
  const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');
  g.drawImage(sp,0,0,w,h);
  g.globalCompositeOperation='destination-out';g.filter='blur('+Math.round(FROST_EDGE_DEPTH*Math.min(w,h)/2)+'px)';g.drawImage(sp,0,0,w,h);
  g.filter='none';g.globalCompositeOperation='lighter';g.drawImage(c,0,0);
  return edgeMasks[t]=c;
}
// Clears a painted glass stone towards its rim (see FROST_EDGE).
const edgeTmp=document.createElement('canvas'),edgeCtx=edgeTmp.getContext('2d');
// A stone's layers: frosted glass and paint, bounced light, clear rim, rim light.
function paintStoneLayers(b,lights){
  const {x,y}=b.position;
  paintStone(x,y,b.tier,b.angle,b);paintBounce(b,lights);clearEdges(x,y,b.tier,b.angle);rimLight(x,y,b.tier,b.angle);
}
// On a phone a stone at rest is drawn from its kept picture (b.stoneCache: a square of
// device pixels round it, made at the place and turn it had then), set at its place and
// turn now. It is made again when the stone has moved or turned more than STONE_SHIFT
// (world px, radians) since, its neighbours' light changes (their place and size in steps
// of STONE_LIGHT_STEP px), or a moonstone's colours drift. A moving stone is drawn from it too; one that has turned
// STONE_TURN_NOW (radians) since is made again at once (every other frame at most), so its
// rim light stays on the side the light comes from.
// The light counts in steps: its colour in STONE_COLOUR_STEP, its strength in
// STONE_STRENGTH_STEP, and a light fainter than STONE_FAINT not at all. At most
// STONE_REBUILDS_PHONE pictures are made again a frame, each at most once in STONE_MIN_AGE
// frames; one left waiting STONE_MAX_AGE frames is made again whatever the count. The rest
// keep their picture a little longer. A new size (the screen turned or zoomed) is made at once.
const STONE_SHIFT=[1.5,.02],STONE_LIGHT_STEP=4;
const STONE_COLOUR_STEP=32,STONE_STRENGTH_STEP=.1,STONE_FAINT=.06;
const STONE_REBUILDS_PHONE=2,STONE_MIN_AGE=4,STONE_MAX_AGE=12,STONE_TURN_NOW=.15;
let stoneBudget=Infinity,stoneFrame=0;
const stoneKeyOf=lights=>lights?lights.filter(l=>l.k>=STONE_FAINT).map(l=>Math.round(l.x/STONE_LIGHT_STEP)+','+Math.round(l.y/STONE_LIGHT_STEP)+','+Math.round(l.r/STONE_LIGHT_STEP)+','+l.rgb.map(v=>Math.round(v/STONE_COLOUR_STEP))+','+Math.round(l.k/STONE_STRENGTH_STEP)).join(';'):'';
function drawStone(b,lights){
  if(!PHONE||!b.tier){paintStoneLayers(b,lights);return}
  const t=b.tier,m=models[t],d=pixelScale(),q=d*view.sx,half=Math.ceil(Math.hypot(widths[t],m.height)/2*q)+3,size=2*half;
  const {x,y}=b.position;
  let c=b.stoneCache;
  if(!c){c=b.stoneCache={key:'',canvas:document.createElement('canvas')};c.ctx=c.canvas.getContext('2d')}
  const fixed=t+'|'+size+'|'+q,key=fixed+'|'+stoneKeyOf(lights)+'|'+BOUNCE_GAIN+'|'+BOUNCE_STRENGTH+'|'+(SHADED[t]&&SHADED[t].nacre?Math.floor(performance.now()/50):0);
  const M=ctx.getTransform(),nx=M.a*x+M.c*y+M.e,ny=M.b*x+M.d*y+M.f;
  const stale=c.key!==key||Math.hypot(x-c.x,y-c.y)>STONE_SHIFT[0]||Math.abs(b.angle-c.angle)>STONE_SHIFT[1];
  const age=stoneFrame-(c.frame||0);
  const turned=Math.abs(b.angle-c.angle)>STONE_TURN_NOW&&age>=2;
  if(c.fixed!==fixed||turned||stale&&(age>=STONE_MAX_AGE||age>=STONE_MIN_AGE&&stoneBudget>0)){
    stoneBudget--;c.frame=stoneFrame;c.fixed=fixed;
    if(c.canvas.width!==size)c.canvas.width=c.canvas.height=size;
    const g=c.ctx;g.setTransform(1,0,0,1,0,0);g.globalAlpha=1;g.globalCompositeOperation='source-over';g.clearRect(0,0,size,size);
    const frame=ctx;devX=Math.floor(nx-half);devY=Math.floor(ny-half);
    // The layers go over a copy of the frame behind the stone, as they would on the frame
    // itself; then all but the stone's own shape is cut away.
    g.drawImage(canvas,devX,devY,size,size,0,0,size,size);
    g.setTransform(M.a,M.b,M.c,M.d,M.e-devX,M.f-devY);
    Object.assign(c,{key,x,y,angle:b.angle,dx:devX,dy:devY,cx:nx,cy:ny});
    ctx=g;
    try{paintStoneLayers(b,lights)}finally{ctx=frame;devX=devY=0}
    g.save();g.globalCompositeOperation='destination-in';g.globalAlpha=1;g.translate(x,y);g.rotate(b.angle);
    g.drawImage(sprites[t],-m.center.x,-m.center.y,widths[t],m.height);g.restore();
    g.setTransform(1,0,0,1,0,0);
  }
  // Moved along by whole pixels while it has not turned (kept sharp), else turned with it.
  const turn=b.angle-c.angle;
  ctx.save();ctx.setTransform(1,0,0,1,0,0);
  if(Math.abs(turn)<.002)ctx.drawImage(c.canvas,Math.round(c.dx+nx-c.cx),Math.round(c.dy+ny-c.cy));
  else{ctx.translate(nx,ny);ctx.rotate(turn);ctx.drawImage(c.canvas,c.dx-c.cx,c.dy-c.cy)}
  ctx.restore();
}
function clearEdges(x,y,t,angle){
  if(!t||!frostReady)return;
  const m=models[t],d=pixelScale(),q=d*view.sx,half=Math.ceil(Math.hypot(widths[t],m.height)/2*q)+2;
  const cx=d*(view.sx*x+view.x),cy=d*(view.sy*y+view.y),bx=Math.floor(cx-half),by=Math.floor(cy-half),size=2*half;
  const tmp=edgeTmp,g=edgeCtx;
  if(tmp.width<size||tmp.height<size)tmp.width=tmp.height=size;g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='source-over';g.clearRect(0,0,size,size);
  g.drawImage(frost,-bx,-by,canvas.width,canvas.height);
  g.globalCompositeOperation='destination-in';g.setTransform(q,0,0,q,cx-bx,cy-by);g.rotate(angle);
  g.drawImage(edgeMask(t),-m.center.x,-m.center.y,widths[t],m.height);
  ctx.save();ctx.setTransform(1,0,0,1,-devX,-devY);ctx.globalAlpha=FROST_EDGE;ctx.drawImage(tmp,0,0,size,size,bx,by,size,size);ctx.restore();
}
// Rim light: a thin line of light along each stone's edge on the side facing the light
// (from the upper left, RIM_DIR) only, added onto the stone so it shines, and fading slowly
// inwards. One layer is the stone's outline less the same outline moved a little away from
// that side, which leaves a crescent; two such crescents, for light turned RIM_SPREAD
// either way, are kept only where they meet, so the light covers a narrow stretch of the
// edge, and the result is blurred (RIM_SOFT of its width) and cut back to the outline. The
// rim is several layers added together (RIM_LAYERS: width as a share of the stone's smaller
// side, and weight); each is blurred in proportion to its width, so the thin one makes the
// bright edge and the wider ones carry the light further in. RIM_ALPHA keeps the edge as
// bright as the single thin line this replaced (2 for that line alone). The light stays put as the stone turns: each kind keeps RIM_STEPS rims,
// for light from every direction round it (RIM_RES px across), each made the first time it
// is needed; a stone draws the two nearest its light, blended, turned with it. Drawing
// only, no reading back.
const RIM_DIR=[-.6,-.8],RIM_SOFT=.6,RIM_ALPHA=1.5,RIM_SPREAD=.7,RIM_COLOUR='#fffdf0',RIM_STEPS=16,RIM_RES=320;
const RIM_LAYERS=[[.02,.4],[.04,.25],[.07,.2],[.12,.15]];
const rimSets={};
function rimMask(t,i){
  const set=rimSets[t]||(rimSets[t]=[]);
  if(set[i])return set[i];
  const sp=sprites[t],m=models[t],k=RIM_RES/Math.max(widths[t],m.height),w=Math.round(widths[t]*k),h=Math.round(m.height*k);
  const crescent=(a,shift)=>{
    const c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');
    g.drawImage(sp,0,0,w,h);g.globalCompositeOperation='source-in';g.fillStyle=RIM_COLOUR;g.fillRect(0,0,w,h);
    g.globalCompositeOperation='destination-out';g.drawImage(sp,-Math.cos(a)*shift,-Math.sin(a)*shift,w,h);return c};
  const a=i/RIM_STEPS*Math.PI*2,c=document.createElement('canvas');c.width=w;c.height=h;const g=c.getContext('2d');
  g.globalCompositeOperation='lighter';
  for(const [width,weight] of RIM_LAYERS){
    const shift=width*Math.min(w,h),sharp=crescent(a-RIM_SPREAD,shift),sg=sharp.getContext('2d');
    sg.globalCompositeOperation='destination-in';sg.drawImage(crescent(a+RIM_SPREAD,shift),0,0);
    g.globalAlpha=weight;g.filter='blur('+(RIM_SOFT*shift).toFixed(1)+'px)';g.drawImage(sharp,0,0);
  }
  g.filter='none';g.globalAlpha=1;g.globalCompositeOperation='destination-in';g.drawImage(sp,0,0,w,h);
  return set[i]=c;
}
function rimLight(x,y,t,angle){
  const m=models[t],c=Math.cos(angle),s=Math.sin(angle);
  // The light's direction as the stone sees it.
  const lx=c*RIM_DIR[0]+s*RIM_DIR[1],ly=-s*RIM_DIR[0]+c*RIM_DIR[1];
  const f=((Math.atan2(ly,lx)/(Math.PI*2)*RIM_STEPS)%RIM_STEPS+RIM_STEPS)%RIM_STEPS,i=Math.floor(f),w=f-i;
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.globalCompositeOperation='lighter';
  for(const [k,alpha] of [[i,RIM_ALPHA*(1-w)],[i+1,RIM_ALPHA*w]]){
    // RIM_ALPHA may pass 1: the crescent is then added more than once.
    for(let left=alpha;left>.01;left--){ctx.globalAlpha=Math.min(1,left);ctx.drawImage(rimMask(t,k%RIM_STEPS),-m.center.x,-m.center.y,widths[t],m.height)}
  }
  ctx.restore();
}
// A serpentine or moonstone in play: drawn by the shader at about the size it shows on
// screen, again only when it has turned.
function paintShaded(x,y,t,angle,holder){
  if(!stoneShader.tiers[t])return;
  const sp=sprites[t],m=models[t];
  const need=widths[t]*view.sx*pixelScale();
  const res=Math.min(sp.width,Math.max(128,Math.ceil(need/64)*64));
  const turn=angle/(2*Math.PI),phase=Math.round((turn-Math.floor(turn))*512)/512;
  let cache=holder.litCache;
  if(!cache||cache.tier!==t||cache.res!==res){
    cache=holder.litCache={tier:t,phase:-1,res,canvas:document.createElement('canvas')};
    cache.canvas.width=res;cache.canvas.height=Math.round(res*sp.height/sp.width);
  }
  // A stone with drifting colours is drawn again 20 times a second even at rest.
  const tick=SHADED[t].nacre?Math.floor(performance.now()/50):0;
  if(cache.phase!==phase||cache.tick!==tick){stoneShader.render(cache.canvas,t,phase*2*Math.PI,tick/20);cache.phase=phase;cache.tick=tick}
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);
  ctx.drawImage(cache.canvas,-m.center.x,-m.center.y,widths[t],m.height);
  ctx.restore();
}
// The shaded kinds made only by merging (SHADED_LATE) are loaded once the game is up (or
// before, if a saved game holds one). Until then each has a stand-in of the right size that
// draws nothing, so the rest of the game can read it as usual.
function standInShaded(t){
  const [w,h]=SHADED_SIZE[t],fw=SHADE_ATLAS,fh=Math.round(SHADE_ATLAS*h/w);
  const blank=(cw,ch)=>{const c=document.createElement('canvas');c.width=cw;c.height=ch;return c};
  sprites[t]=Object.assign(blank(w,h),{src:''});litStones[t]=blank(fw*8,fh*4);facing[t]=blank(fw*8,fh*2);
}
let lateStones=null;
function loadLateStones(){
  return lateStones||(lateStones=(async()=>{
    await new Promise((resolve,reject)=>{const el=document.createElement('script');el.src='art/shaded-stones-late'+(window.STONE_ART_LOW?'-low':'')+'.js?v=10';el.onload=resolve;el.onerror=reject;document.head.append(el)});
    const kinds=SHADED_LATE.map(String).filter(t=>SHADED_ART[t]);
    const pictures=await Promise.all(kinds.map(t=>loadImage(SHADED_ART[t].albedo)));
    kinds.forEach((t,i)=>sprites[t]=pictures[i]);
    await prepareShadedStones(kinds,false);
    // Whatever was made from the stand-ins is made again.
    for(const t of kinds){delete edgeMasks[t];delete rimSets[t];models[t].lastPhase=-1}
    for(const b of [...stones,heldBody])if(b&&kinds.includes(String(b.tier))){b.litCache=null;b.bounceCache=null;b.stoneCache=null}
  })().catch(e=>{console.error(e);lateStones=null}));
}
async function start(){
  const popLoading=loadImage('art/bubble-pop.webp');
  const images=await Promise.all([loadImage(BG_HQ?'art/lake-hq.webp':'art/lake.webp'),loadImage('art/gulls.webp'),loadImage('art/fish-distant.webp'),loadImage('art/fish-close.webp'),loadImage('art/fish-channel.png'),loadImage('art/splash.webp'),loadImage('art/seaweed.webp'),loadImage('art/seaweed-near.webp'),loadImage('art/bubbles.webp'),loadImage(BG_HQ?'art/lake-top-hq.webp':'art/lake-top.webp'),loadImage(BG_HQ?'art/lake-bottom-hq.webp':'art/lake-bottom.webp'),loadImage('art/foam-a.webp'),loadImage('art/foam-b.webp'),
    ...names.map((_,i)=>SHADED[i]?(SHADED_ART[i]?loadImage(SHADED_ART[i].albedo):null):loadImage('art/'+i+'.webp')),...names.map((_,i)=>SHADED[i]?null:loadImage('art/lit-'+i+'.webp')),...names.map((_,i)=>SHADED[i]?null:loadImage('art/facing-'+i+'.webp'))]);
  [lake,gullSheet,distantFish,closeFish,channelMask,splashSheet,weedSheet,nearWeedSheet,bubbleSheet,lakeTop,lakeBottom,foamA,foamB]=images;
  popSheet=await popLoading;
  BG=lake.width/W;surfCanvas.width=W*BG;surfCanvas.height=158*BG;
  sprites=images.slice(13,13+names.length);litStones=images.slice(13+names.length,13+2*names.length);facing=images.slice(13+2*names.length);
  for(const t of SHADED_LATE)if(!SHADED_ART[t])standInShaded(t);
  await prepareShadedStones(Object.keys(SHADED).filter(t=>SHADED_ART[t]),true);
  prepareWeeds();
  gullSource=gullSheet;glazeGulls();
  // A picture may be smaller than the one its outline was traced on (phones): SHADED_SIZE.
  models=sprites.map((im,i)=>{const [pw,ph]=SHADED_SIZE[i]||[im.width,im.height],s=widths[i]/pw,points=outlines[i].map(([x,y])=>({x:x*s,y:y*s}));const light=document.createElement('canvas');light.width=litStones[i].width/8;light.height=litStones[i].height/4;return{points,center:Vertices.centre(points),height:ph*s,light}});
  reset();restoreRun();
  const needLate=[current,next,...stones.map(b=>b.tier)].some(t=>SHADED_LATE.includes(t));
  if(needLate)await loadLateStones();
  draw();
  if(!needLate)setTimeout(loadLateStones,0);
  const restart=document.querySelector('#restart');
  restart.disabled=false;
  restart.onclick=()=>{aim=null;restartDialog.returnValue='';restartDialog.showModal()};
  restartDialog.addEventListener('close',()=>{if(restartDialog.returnValue==='restart')newRun()});
  document.querySelector('#again').onclick=newRun;
  setInterval(()=>{if(!document.hidden&&!over)saveRun()},1000);
  let prev=performance.now(),acc=0,lastDraw=0;
  // The next frame is booked first, so one failed frame never stops the game; a frame that
  // failed halfway may leave a clip or transform behind, which reset() clears.
  let reported=false;
  function frame(now){
    requestAnimationFrame(frame);
    try{acc+=Math.min(80,now-prev);prev=now;while(acc>=1000/60){step();acc-=1000/60}
      // The game moves 60 times a second, so it is drawn at most that often: a 120 Hz
      // screen would otherwise draw every picture twice. On a phone, while nothing in the
      // game moves fast (calm()), it is drawn CALM_FPS times a second, which keeps it cooler.
      const quiet=PHONE&&calm();
      if(now-lastDraw>=1000/(quiet?CALM_FPS:60)-3){const t0=performance.now();draw();lastDraw=now;watchSpeed(now,performance.now()-t0,quiet)}}
    catch(e){if(!reported){reported=true;console.error(e)}acc=0;if(ctx.reset)ctx.reset()}
  }
  // If the browser drops the canvases' contents (GPU memory runs short, a driver resets),
  // everything drawn once and kept is drawn again.
  canvas.addEventListener('contextrestored',rebuildCaches);
  requestAnimationFrame(frame);
}
// The canvas has up to renderScale pixels per screen pixel (2 to start). If the screen keeps
// falling behind (most of SPEED_WINDOW frames come later than SPEED_SLOW ms after the one
// before) it draws with fewer pixels, one step of RENDER_SCALES at a time, and stays there
// for the rest of the visit. With ?perf in the address a line shows the frame rate.
// A phone (a touch pointer) starts a step down, at 1.5, and may go down to 1.
const PHONE=matchMedia('(pointer: coarse)').matches;
const RENDER_SCALES=[2,1.5,1.25,1],SPEED_WINDOW=120,SPEED_SLOW=21;
let renderScale=RENDER_SCALES[PHONE?1:0],speedLog=[],speedLast=0,perfLine=null,drawTimes=[],drawGaps=[],perfShown=0,lastSlow=0;
const pixelScale=()=>Math.min(devicePixelRatio,renderScale);
// ?perf=deep: the line shows each drawing step's cost instead (see below).
const deepPerf=new URLSearchParams(location.search).get('perf')==='deep';
// Calm: no throw being aimed, no stone moving fast, no splash, burst or spark under way.
// CALM_FPS: how often a phone draws then.
const CALM_FPS=30;
function calm(){
  if(aim||dragging!==null||pendingCast||splashes.length||bursts.length||shards.length)return false;
  for(const b of stones)if(b.speed>.6)return false;
  return true;
}
function watchSpeed(now,drawMs,quiet){
  const gap=now-speedLast;speedLast=now;
  if(perfLine&&!deepPerf){
    drawTimes.push(drawMs);drawGaps.push(gap);if(drawTimes.length>60){drawTimes.shift();drawGaps.shift()}
    if(now-perfShown>1000){
      perfShown=now;const mean=a=>a.reduce((x,y)=>x+y,0)/Math.max(1,a.length);
      perfLine.textContent=`${(1000/mean(drawGaps)).toFixed(0)} fps${quiet?' calm':''}  draw ${mean(drawTimes).toFixed(1)} ms  scale ${pixelScale()}  slow ${Math.round(lastSlow*100)}%`;
    }
  }
  // Only while playing in view at the full rate: not while hidden, loading, behind a window,
  // after a pause, drawing calm frames or measuring step by step (the waiting is slow itself).
  if(deepPerf||quiet||document.hidden||gap>200||!startTap.hidden||blocked()){speedLog=[];return}
  speedLog.push(gap);if(speedLog.length<SPEED_WINDOW)return;
  const slow=lastSlow=speedLog.filter(g=>g>SPEED_SLOW).length/speedLog.length;
  speedLog=[];
  const i=RENDER_SCALES.indexOf(renderScale);
  if(slow>.6&&i<RENDER_SCALES.length-1&&devicePixelRatio>RENDER_SCALES[i+1])renderScale=RENDER_SCALES[i+1];
}
if(new URLSearchParams(location.search).has('perf')){
  perfLine=document.createElement('pre');
  perfLine.style.cssText='position:fixed;left:8px;bottom:8px;z-index:9;margin:0;padding:6px 8px;background:#000c;color:#fff;font:12px monospace;pointer-events:none';
  perfLine.textContent='measuring';document.body.append(perfLine);
}
// ?perf=deep: each drawing step's real cost, the graphics chip's work included. Before and
// after each step the page waits for everything drawn so far (reading one pixel back), and
// the line lists the costliest steps in ms a frame. The waiting slows the game itself.
if(deepPerf){
  const total={},calls={};let frames=0,since=performance.now();
  const wait=()=>{try{ctx.getImageData(0,0,1,1)}catch{}};
  for(const name of ['drawSky','drawStone','drawWater','drawHeldReflection','drawGlints','drawFoam','drawHeldGlow','drawWeeds','drawSwimmer','drawGulls','drawDangerLine','drawBubbles','drawShadow','bounceLights','burstLights','drawGroundBounce','drawMoonHalo','drawBursts','drawCavities','drawShards','takeFrost','paintStone','paintShaded','paintBounce','clearEdges','rimLight','drawRipples','drawSplashes','drawPops','drawAim','drawAimArrow','paintSeaLight','drawMoonGlints','drawSwimmer','drawUnderwaterTint','drawTallies','step']){
    const f=window[name];if(typeof f!=='function')continue;
    window[name]=function(...a){wait();const t0=performance.now();try{return f.apply(this,a)}finally{wait();total[name]=(total[name]||0)+performance.now()-t0;calls[name]=(calls[name]||0)+1}};
  }
  const draw0=window.draw;
  window.draw=function(...a){draw0.apply(this,a);frames++;
    const now=performance.now();if(now-since<2000||!perfLine)return;
    const top=Object.entries(total).sort((x,y)=>y[1]-x[1]).slice(0,12).map(([k,v])=>k+' '+(v/frames).toFixed(1)+(k==='paintStone'||k==='paintShaded'?' x'+(calls[k]/frames).toFixed(1):'')).join('\n');
    perfLine.textContent=(frames*1000/(now-since)).toFixed(0)+' fps measuring  scale '+pixelScale()+'\n'+top;
    since=now;frames=0;for(const k in total){total[k]=0;calls[k]=0}
  };
}
function rebuildCaches(){
  skyCache=null;skyCacheA=-1;foamCanvas=null;
  ringTexture=makeRingTexture();glintSprite=makeGlintSprite();glazeGulls();prepareWeeds();bubbleSizes=null;
  for(const m of models){m.lastPhase=-1;const c=document.createElement('canvas');c.width=m.light.width;c.height=m.light.height;m.light=c}
  for(const b of [...stones,heldBody]){if(b){b.litCache=null;b.bounceCache=null;b.stoneCache=null}}
}
start().then(()=>{
  // A page opened with a touch pointer (a phone, or a desktop browser emulating one) starts
  // on the lighter background; once a mouse takes over it switches to the sharp one.
  const fine=matchMedia('(pointer: fine)');
  if(!BG_HQ)fine.addEventListener('change',function upgrade(e){
    if(!e.matches)return;fine.removeEventListener('change',upgrade);
    Promise.all(['art/lake-hq.webp','art/lake-top-hq.webp','art/lake-bottom-hq.webp'].map(loadImage)).then(([l,t,b])=>{
      lake=l;lakeTop=t;lakeBottom=b;BG=lake.width/W;surfCanvas.width=W*BG;surfCanvas.height=158*BG;
      skyCache=null;skyCacheA=-1;
    }).catch(console.error);
  });
}).catch(e=>{document.querySelector('#hint').textContent='Lake artwork could not load.';console.error(e)});
function edgeAt(bank,y){
  for(let i=1;i<bank.length;i++){
    const [x1,y1]=bank[i-1],[x2,y2]=bank[i];
    if(y<=y2)return x1+(x2-x1)*(y-y1)/(y2-y1);
  }
  return bank[bank.length-1][0];
}
function drawShadow(b){
  const bottom=Math.max(...b.vertices.map(v=>v.y));
  const ground=bedHeight(b.position.x), near=1-Math.min(1,Math.max(0,(ground-bottom)/(100+widths[b.tier]*.45)));
  if(!near)return;
  ctx.save();
  ctx.translate(b.position.x,ground);ctx.rotate(FLOOR_TILT);
  ctx.scale((b.bounds.max.x-b.bounds.min.x)*(.68-.19*near),14-6*near);
  const shade=ctx.createRadialGradient(0,0,0,0,0,1);
  shade.addColorStop(0,'rgba(24,49,56,'+(.49*near*near)+')');shade.addColorStop(.5,'rgba(24,49,56,'+(.3*near*near)+')');shade.addColorStop(1,'rgba(24,49,56,0)');
  ctx.fillStyle=shade;ctx.fillRect(-1,-1,2,2);ctx.restore();
}
// The open water: the far surface between the cliffs, and everything below the line. One
// in picture rows (drawWater) and one in the world (ripples, glints).
function waterMaskPath(L,Rb,m){
  const p=new Path2D(),wl=m(381);
  p.moveTo(edgeAt(L,m(309)),m(309));p.quadraticCurveTo(830,m(278),edgeAt(Rb,m(309)),m(309));
  p.lineTo(edgeAt(Rb,wl),wl);p.lineTo(W,wl);p.lineTo(W,m(H));p.lineTo(0,m(H));p.lineTo(0,wl);
  p.lineTo(edgeAt(L,wl),wl);p.closePath();return p;
}
const waterMaskPic=waterMaskPath(LEFT_PIC,RIGHT_PIC,y=>y),waterMask=waterMaskPath(left,right,py);
// The surface: the painted reflection is stretched by a rolling swell column by column,
// then laid down row by row with a sideways sway that grows towards the viewer, so the
// reflection breaks up and shimmers like moving water. Glints of sun come and go on it.
const surfCanvas=document.createElement('canvas');surfCanvas.width=W;surfCanvas.height=158;// resized to BG in start()
const surfCtx=surfCanvas.getContext('2d');
function surfaceSway(y,t){
  const near=Math.max(0,(y-292)/89),fade=1-Math.max(0,Math.min(1,(y-352)/24));
  return 4.2*near**1.3*fade*(.65*Math.sin(y*.45-t*2.6)+.35*Math.sin(y*.17+t*1.7));
}
const SWAY_EDGE=40;
// UNDER_ROWS: the rows of each band of water under the surface and the slices it eases off
// in, [desktop, phone]: a phone's small, dense screen does not show the difference, and
// draws about a fifth as many pieces.
const UNDER_ROWS=[[8,5],[24,2]];
// FISH_PIECES: the distant fish's columns (of 320) and rows (of 96) a piece, [desktop, phone].
const FISH_PIECES=[[8,4],[16,8]];
// The water drawn on the graphics chip. For each pixel of the water (picture rows 292 to H)
// it finds the lake picture's pixel the strip drawing below would put there:
// - the surface (rows 292..450): each column stretched by the rolling swell (the reflection
//   above the crest, the rest below it), then the row moved sideways by surfaceSway;
// - under it: moved sideways by underwaterShift between the rock faces (LEFT_PIC,
//   RIGHT_PIC), easing off to nothing over SWAY_EDGE px towards either face;
// and only inside the water's outline (waterMaskPic, made once as a picture). The strips
// sway in bands of rows and slices; here every row and column has its own, a touch smoother.
const WATER_GL=new URLSearchParams(location.search).get('water')!=='strips';
let waterGL=null,waterGLFailed=!WATER_GL;
function makeWaterGL(){
  const c=document.createElement('canvas');
  const gl=c.getContext('webgl',{premultipliedAlpha:true,alpha:true,antialias:false,preserveDrawingBuffer:true});
  if(!gl)return null;
  const compile=(type,src)=>{const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(sh));return sh};
  const prog=gl.createProgram();
  gl.attachShader(prog,compile(gl.VERTEX_SHADER,`attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`));
  gl.attachShader(prog,compile(gl.FRAGMENT_SHADER,`precision highp float;
uniform sampler2D lakeTex,maskTex;
// region: where this picture sits on the frame (device px: left, top, width, height);
// toPic: device px to picture units (x scale, x offset, y scale, y offset).
uniform vec4 region,toPic;
uniform float t,W,H,anchor,stretch,swayEdge;
uniform vec2 L[12],R[12];
float edgeL(float y){for(int i=1;i<12;i++){vec2 a=L[i-1],b=L[i];if(y<=b.y)return a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y);}return L[11].x;}
float edgeR(float y){for(int i=1;i<12;i++){vec2 a=R[i-1],b=R[i];if(y<=b.y)return a.x+(b.x-a.x)*(y-a.y)/(b.y-a.y);}return R[11].x;}
float swell(float x){return 3.6*sin(x*.013+t*2.05)+2.2*sin(x*.034-t*1.6)+.9*sin(x*.081+t*3.1);}
float surfaceSway(float y){
  float near=max(0.,(y-292.)/89.),fade=1.-clamp((y-352.)/24.,0.,1.);
  return 4.2*pow(near,1.3)*fade*(.65*sin(y*.45-t*2.6)+.35*sin(y*.17+t*1.7));
}
float py(float y){return anchor+(y-anchor)*stretch;}
float underwaterShift(float y){
  float fade=clamp((y-py(450.))/(40.*stretch),0.,1.);
  return fade*(2.35*sin(y*.027+t*.74)+1.55*sin(y*.013-t*.49));
}
void main(){
  float dx=region.x+gl_FragCoord.x,dy=region.y+region.w-gl_FragCoord.y;
  float x=(dx-toPic.y)/toPic.x,y=(dy-toPic.w)/toPic.z;
  if(y<292.||y>H){gl_FragColor=vec4(0.);return;}
  float m=texture2D(maskTex,vec2(x/W,y/H)).a;
  if(m<.002){gl_FragColor=vec4(0.);return;}
  float sx=x,sy=y;
  if(y<450.){
    float shift=surfaceSway(floor(y/2.)*2.);
    sx=x-shift;
    float crest=397.+swell(sx);
    sy=y<crest?292.+(y-292.)*105./(crest-292.):397.+(y-crest)*53./(450.-crest);
  }else{
    float lo=edgeL(y),hi=edgeR(y);
    float k=clamp(min(x-lo,hi-x)/swayEdge,0.,1.);
    sx=x-underwaterShift(py(y))*k;
  }
  vec4 c=texture2D(lakeTex,vec2(sx/W,sy/H));
  gl_FragColor=vec4(c.rgb*m,m);
}`));
  gl.linkProgram(prog);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const at=gl.getAttribLocation(prog,'p');gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,2,gl.FLOAT,false,0,0);
  const u=name=>gl.getUniformLocation(prog,name);
  const texture=(unit,source)=>{const tx=gl.createTexture();gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tx);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);return tx};
  // The water's outline as a picture, one pixel a picture unit.
  const mask=document.createElement('canvas');mask.width=W;mask.height=H;
  const mg=mask.getContext('2d');mg.fillStyle='#fff';mg.fill(waterMaskPic);
  texture(1,mask);gl.uniform1i(u('maskTex'),1);
  gl.uniform1i(u('lakeTex'),0);
  gl.uniform1f(u('W'),W);gl.uniform1f(u('H'),H);gl.uniform1f(u('anchor'),BG_ANCHOR);gl.uniform1f(u('stretch'),BG_STRETCH);gl.uniform1f(u('swayEdge'),SWAY_EDGE);
  gl.uniform2fv(u('L'),LEFT_PIC.flat());gl.uniform2fv(u('R'),RIGHT_PIC.flat());
  let lakeIn=null,lakeTx=null;
  c.addEventListener('webglcontextlost',()=>{waterGL=null});
  return {canvas:c,draw(time,region,toPic){
    if(lakeIn!==lake){if(lakeTx)gl.deleteTexture(lakeTx);lakeTx=texture(0,lake);lakeIn=lake}
    if(c.width!==region[2]||c.height!==region[3]){c.width=region[2];c.height=region[3]}
    gl.viewport(0,0,c.width,c.height);
    gl.uniform1f(u('t'),time);gl.uniform4fv(u('region'),region);gl.uniform4fv(u('toPic'),toPic);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }};
}
function drawWater(t){
  if(!waterGLFailed){
    try{
      if(!waterGL)waterGL=makeWaterGL();
      if(waterGL){
        // The frame's transform here maps picture units to device px (stretched rows).
        const M=ctx.getTransform();
        const x0=Math.max(0,Math.floor(M.e)),x1=Math.min(canvas.width,Math.ceil(M.a*W+M.e));
        const y0=Math.max(0,Math.floor(M.d*292+M.f)),y1=Math.min(canvas.height,Math.ceil(M.d*H+M.f));
        if(x1<=x0||y1<=y0)return;
        waterGL.draw(t,[x0,y0,x1-x0,y1-y0],[M.a,M.e,M.d,M.f]);
        ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(waterGL.canvas,x0,y0);ctx.restore();
        return;
      }
      waterGLFailed=true;
    }catch(e){console.error(e);waterGLFailed=true;waterGL=null}
  }
  drawWaterStrips(t);
}
// The span of world columns the screen shows, with pad columns to spare on either side
// (on a phone the basin only, on a desktop the whole picture).
function shownColumns(pad){
  if(!view)return [0,W];
  return [Math.max(0,-view.x/view.sx-pad),Math.min(W,(canvas.clientWidth-view.x)/view.sx+pad)];
}
function drawWaterStrips(t){
  const R=BG;surfCtx.clearRect(0,0,surfCanvas.width,surfCanvas.height);
  // Only what the screen shows is drawn (the sway moves rows a few px at most).
  const [shownLo,shownHi]=shownColumns(12),from=Math.floor(shownLo/7)*7,to=Math.min(W,Math.ceil((shownHi-from)/7)*7+from);
  for(let x=from;x<to;x+=7){
    const strip=Math.min(7,W-x),crest=397+swell(x+strip/2,t);
    surfCtx.drawImage(lake,x*R,292*R,strip*R,105*R,x*R,0,(strip+.2)*R,(crest-292)*R);
    surfCtx.drawImage(lake,x*R,397*R,strip*R,53*R,x*R,(crest-292)*R,(strip+.2)*R,(450-crest+.3)*R);
  }
  ctx.save();ctx.clip(waterMaskPic);
  for(let y=292;y<450;y+=2){
    const shift=surfaceSway(y,t);
    ctx.drawImage(surfCanvas,from*R,(y-292)*R,(to-from)*R,2*R,from+shift,y,to-from,2.25);
  }
  // Below the surface the water sways sideways, but only between the rock faces (the
  // collision outline): the rocks stay put. Each row is drawn between the two faces, and
  // over the last SWAY_EDGE px towards either face the sway eases off to nothing in a few
  // narrow slices, so the moving water meets the still rock without a seam.
  const [rows,slices]=UNDER_ROWS[PHONE?1:0];
  for(let y=450;y<H;y+=rows){
    const shift=underwaterShift(py(y+rows/2),t);if(!shift)continue;
    const lo=edgeAt(LEFT_PIC,y+rows/2),hi=edgeAt(RIGHT_PIC,y+rows/2),step=SWAY_EDGE/slices;
    const row=(x0,x1,k)=>{x0=Math.max(x0,shownLo);x1=Math.min(x1,shownHi);if(x1>x0)ctx.drawImage(lake,(x0-shift*k)*R,y*R,(x1-x0)*R,rows*R,x0,y,x1-x0+.25,rows+.25)};
    for(let i=0;i<slices;i++){const k=(i+.5)/slices;row(lo+i*step,lo+(i+1)*step,k);row(hi-(i+1)*step,hi-i*step,k)}
    row(lo+SWAY_EDGE,hi-SWAY_EDGE,1);
  }
  ctx.restore();
}
// Sun glints: brief sparks, most of them in the sun's path down the middle of the lake.
// Each is a small lens flare: a bright core with a long thin streak across it, a shorter
// one up and down and two faint diagonal rays. GLINT_RAYS: length (share of the sprite's
// half side), thickness (share of the length) and strength of each ray.
const GLINT_RAYS=[[0,1,.035,1],[Math.PI/2,.55,.05,.75],[Math.PI/4,.3,.05,.3],[-Math.PI/4,.3,.05,.3]];
const makeGlintSprite=()=>{const S=192,C=S/2,c=document.createElement('canvas');c.width=c.height=S;const g=c.getContext('2d');
  g.globalCompositeOperation='lighter';
  for(const [turn,length,thick,a] of GLINT_RAYS){
    const r=C*length;g.save();g.translate(C,C);g.rotate(turn);g.scale(1,thick);
    const gr=g.createRadialGradient(0,0,0,0,0,r);gr.addColorStop(0,'rgba(255,253,242,'+a+')');gr.addColorStop(.2,'rgba(255,250,232,'+a*.45+')');gr.addColorStop(1,'rgba(255,248,225,0)');
    g.fillStyle=gr;g.beginPath();g.arc(0,0,r,0,2*Math.PI);g.fill();g.restore();
  }
  const core=g.createRadialGradient(C,C,0,C,C,C*.2);core.addColorStop(0,'rgba(255,255,250,1)');core.addColorStop(.35,'rgba(255,252,235,.55)');core.addColorStop(1,'rgba(255,250,230,0)');
  g.fillStyle=core;g.fillRect(0,0,S,S);return c};
// Draws one flare of half width s at (x,y), squashed to squash of its height.
const flare=(x,y,s,squash)=>ctx.drawImage(glintSprite,x-s,y-s*squash,2*s,2*s*squash);
let glintSprite=makeGlintSprite();
// GLINT_RATE: new glints a second; GLINT_LIFE: shortest life in seconds and the random part
// on top (quick sparks: they flash up and are gone).
const GLINT_RATE=30,GLINT_LIFE=[.2,.28];
let glints=[],glintClock=0;
function drawGlints(t){
  const dt=Math.min(.1,Math.max(0,t-(glintClock||t)));glintClock=t;
  for(let n=Math.floor(dt*GLINT_RATE+Math.random());n>0;n--){
    const sun=Math.random()<.7,x=sun?835+(Math.random()+Math.random()+Math.random()-1.5)*150:470+Math.random()*730;
    const row=300+Math.random()**1.4*72;
    glints.push({x,y:py(row),born:t,life:GLINT_LIFE[0]+Math.random()*GLINT_LIFE[1],size:(3+Math.random()*7)*(.6+.8*(row-292)/89)});
  }
  glints=glints.filter(p=>t-p.born<p.life);
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(const p of glints){
    const k=Math.sin(Math.PI*(t-p.born)/p.life),yy=Math.min(p.y,lineDisplay(p.x,t)-3);
    ctx.globalAlpha=.75*k;flare(p.x,yy,p.size*4,.6);
  }
  ctx.restore();
}
// Foam where the water meets the rock faces either side of the lake. Waves of foam come in
// one after another, the two strips (art/foam-a.webp, art/foam-b.webp) taking turns: each
// rises out of the water, runs up against the stone, then falls well back down into the
// water as it fades, and while it falls the next one rises over it to the rock. Each is squashed into a thin
// band along the surface line and turned upside down; the left one starts at the left
// edge of the picture and the right one, mirrored, at the right edge, and each fades out
// softly where the rock gives way to the open water. The band is drawn in narrow slices
// that ride the same swell as the water surface (lineDisplay).
const FOAM_TOP=Math.round(py(340)),FOAM_ROWS=84,FOAM_RES=3,FOAM_HEIGHT=18,FOAM_FADE=60,FOAM_SLICE=4;
// A new wave every FOAM_EVERY seconds, each lasting FOAM_LIFE: it comes up from FOAM_DROP
// below its rest to FOAM_SURGE above it, then falls back to FOAM_DROP.
const FOAM_EVERY=3.5,FOAM_LIFE=6,FOAM_SURGE=4,FOAM_DROP=12;
let foamCanvas=null;
// Small crowns of spray (the stone splash, much smaller) where a wave breaks on the rock:
// a few at random points along the stretch each wave touches, a little apart in time, as
// it rises against the rock (about two thirds of the way up its run-up, so the crown is
// already up when the wave arrives), riding the swell where the band meets the stone.
const FOAM_SPRAY_EACH=4,FOAM_SPRAY_AT=.12,FOAM_SPRAY_SPREAD=.2,FOAM_SPRAY_FOOT=6;
let foamSprays=[],sprayedWave=-Infinity;
function drawFoamSpray(t){
  if(!splashSheet)return;
  const life=SPLASH_FRAMES*SPLASH_FRAME_TIME;
  foamSprays=foamSprays.filter(s=>t-s.start<life);
  for(const s of foamSprays){
    if(t<s.start)continue;
    const f=Math.min(SPLASH_FRAMES-1,Math.floor((t-s.start)/SPLASH_FRAME_TIME)),k=s.width/SPLASH_W;
    ctx.save();ctx.globalAlpha=.9;ctx.translate(s.x,lineDisplay(s.x,t)-FOAM_SPRAY_FOOT);ctx.scale(s.flip*k,k);
    ctx.drawImage(splashSheet,(f%8)*SPLASH_W,Math.floor(f/8)*SPLASH_H,SPLASH_W,SPLASH_H,-SPLASH_W/2,-SPLASH_BASE-8,SPLASH_W,SPLASH_H);
    ctx.restore();
  }
}
function foamWave(q){
  // s: 0 down in the water, 1 at the top of the run-up. Quick up, slower back.
  const s=q<.35?1-(1-q/.35)**2:1-((r=>r*r*(3-2*r))((q-.35)/.65));
  const alpha=q<.12?q/.12:q<.6?1:Math.max(0,(1-q)/.4);
  return {s,alpha};
}
function drawFoam(t){
  if(!foamA)return;
  if(!foamCanvas){foamCanvas=document.createElement('canvas');foamCanvas.width=W*FOAM_RES;foamCanvas.height=FOAM_ROWS*FOAM_RES}
  const g=foamCanvas.getContext('2d'),l=edgeAt(left,water),r=edgeAt(right,water);
  // The older wave first, so the newer one passes over it.
  const newest=Math.floor(t/FOAM_EVERY);
  for(let k=newest-Math.ceil(FOAM_LIFE/FOAM_EVERY)+1;k<=newest;k++){
    const q=(t-k*FOAM_EVERY)/FOAM_LIFE;
    if(q<0||q>=1)continue;
    const img=k%2?foamB:foamA,{s,alpha}=foamWave(q);
    if(q>=FOAM_SPRAY_AT&&k>sprayedWave){
      sprayedWave=k;
      for(const [from,to] of [[20,l+5],[r-5,W-20]])for(let i=0;i<FOAM_SPRAY_EACH;i++)
        foamSprays.push({x:from+Math.random()*(to-from),start:t+Math.random()*FOAM_SPRAY_SPREAD,width:14+Math.random()*12,flip:Math.random()<.5?-1:1});
    }
    if(alpha<=.01)continue;
    const iw=img.width,ih=img.height,lift=FOAM_DROP*(1-s)-FOAM_SURGE*s,h=FOAM_HEIGHT*(.9+.2*s);
    g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='source-over';g.clearRect(0,0,foamCanvas.width,foamCanvas.height);
    const [shownLo,shownHi]=shownColumns(FOAM_SLICE+12);
    for(const [side,from,to] of [[0,0,l+10],[1,r-10,W]]){
      const len=to-from;
      for(let u=0;u<len;u+=FOAM_SLICE){
        const w=Math.min(FOAM_SLICE,len-u),x=side?to-u-w:from+u,cx=x+w/2;
        if(x+w<shownLo||x>shownHi)continue;
        // Turned over, the dense edge is on top, so the band hangs across the line with that edge just above it.
        const bottom=lineDisplay(cx,t)+.55*FOAM_HEIGHT+lift,top=bottom-h;
        // Each slice is sheared to follow the slope of the swell across it, so the band stays smooth.
        const slope=(lineDisplay(x+w,t)-lineDisplay(x,t))/w;
        // The strip starts at the outer edge of each rock; on the right it is mirrored.
        const sx=u/len*iw,sw2=w/len*iw;
        // Every slice upside down within the band; on the right also mirrored about its centre.
        const f=(top+bottom-FOAM_TOP)*FOAM_RES;
        if(side)g.setTransform(-FOAM_RES,-slope*FOAM_RES,0,-FOAM_RES,2*cx*FOAM_RES,f+slope*cx*FOAM_RES);
        else g.setTransform(FOAM_RES,slope*FOAM_RES,0,-FOAM_RES,0,f-slope*cx*FOAM_RES);
        g.drawImage(img,sx,0,sw2,ih,x-.3,top,w+.6,h);
      }
    }
    // Soft ends over the open water.
    g.setTransform(FOAM_RES,0,0,FOAM_RES,0,-FOAM_TOP*FOAM_RES);
    g.globalCompositeOperation='destination-in';
    const fade=g.createLinearGradient(0,0,W,0);
    fade.addColorStop(0,'#000');fade.addColorStop((l+10-FOAM_FADE)/W,'#000');fade.addColorStop((l+10)/W,'#0000');
    fade.addColorStop((r-10)/W,'#0000');fade.addColorStop((r-10+FOAM_FADE)/W,'#000');fade.addColorStop(1,'#000');
    g.fillStyle=fade;g.fillRect(0,FOAM_TOP,W,FOAM_ROWS);g.globalCompositeOperation='source-over';
    ctx.save();ctx.globalAlpha=alpha;ctx.drawImage(foamCanvas,0,FOAM_TOP,W,FOAM_ROWS);ctx.restore();
  }
  drawFoamSpray(t);
}
let flight=null, nextFlight=performance.now()/1000+2.5;
// Opening between the two painted cliffs, including the treetop on the left.
const skyOpening=new Path2D();
const rim=[[525,78],[530,91],[528,98],[531,110],[531,123],[533,133],[534,145],[535,158],[537,180],[542,180],[542,171],[545,161],[546,170],[551,180],[1121,180],[1125,166],[1129,151],[1134,143],[1137,129],[1142,115],[1147,105],[1150,94],[1153,78]].map(([x,y])=>[x,py(y)]);
rim.forEach(([x,y],i)=>i?skyOpening.lineTo(x,y):skyOpening.moveTo(x,y));
skyOpening.closePath();
// Flights cross the opening low in the sky: most further off (smaller, slower, fainter),
// some nearer (y: a band of world rows). A flight is one bird, a few, or now and then
// (FLOCK.chance) a big loose flock of FLOCK.size birds.
const GULL_FLIGHTS={far:{y:[py(148),py(140)],size:[12,14],speed:[35,41],alpha:.74},mid:{y:[py(128),py(120)],size:[18,22],speed:[48,56],alpha:.86}};
const FLOCK={chance:.3,size:[10,24],spread:[170,46]};
function wingFrame(step){const phase=step%14;return phase<=7?phase:14-phase}
function drawGulls(t){
  if(!flight&&t>=nextFlight){
    const kind=GULL_FLIGHTS[Math.random()<.65?'far':'mid'],pick=([a,b])=>a+Math.random()*(b-a),flock=Math.random()<FLOCK.chance;
    const n=flock?Math.round(pick(FLOCK.size)):Math.random()<.5?1:3+Math.floor(Math.random()*4),size=pick(kind.size);
    // A flock is a loose cloud, not a line: each bird somewhere in it, a little smaller or larger.
    const birds=Array.from({length:n},(_,i)=>flock?{lag:Math.random()*FLOCK.spread[0]*size/15,rise:(Math.random()-.5)*FLOCK.spread[1]*size/15,phase:Math.random()*8,s:.8+Math.random()*.35}
      :{lag:i*size*.65+Math.random()*7,rise:Math.floor((i+1)/2)*size*.15*(i%2?1:-1),phase:Math.random()*8,s:1});
    birds.sort((a,b)=>a.lag-b.lag);
    flight={start:t,dir:Math.random()<.5?1:-1,speed:pick(kind.speed),y:pick(kind.y),size,alpha:kind.alpha,birds};
  }
  if(!flight)return;
  const f=flight,travel=(t-f.start)*f.speed;
  ctx.save();ctx.clip(skyOpening);
  for(const bird of f.birds){
    const x=f.dir>0?490+travel-bird.lag:1210-travel+bird.lag;
    const y=f.y+bird.rise+2*Math.sin(t*.92+bird.phase);
    const frame=wingFrame(Math.floor((t-f.start)*10*(.8+.2*f.size/25)+bird.phase));
    const sz=f.size*bird.s;
    ctx.save();ctx.translate(x,y);ctx.scale(f.dir,1);ctx.globalAlpha=f.alpha;
    ctx.drawImage(gullSheet,frame*256,0,256,256,-sz/2,-sz/2,sz,sz);ctx.restore();
  }
  ctx.restore();
  if(travel>790+f.birds[f.birds.length-1].lag){flight=null;nextFlight=t+8+Math.random()*16}
}

const closeFishBuffer=document.createElement('canvas');closeFishBuffer.width=320;closeFishBuffer.height=176;
const fishBuffer=document.createElement('canvas');
fishBuffer.width=128;fishBuffer.height=96;
const backSwimmer={close:false,next:performance.now()/1000+1.5,pass:null,deck:[],depthMin:.30,depthMax:.77};
const horizonSwimmer={close:false,next:performance.now()/1000+5,pass:null,deck:[],depthMin:.70,depthMax:1};
function underwaterShift(y,t){
  const fade=Math.max(0,Math.min(1,(y-py(450))/(40*BG_STRETCH)));
  return fade*(2.35*Math.sin(y*.027+t*.74)+1.55*Math.sin(y*.013-t*.49));
}
const frontSwimmer={close:true,next:performance.now()/1000+14,pass:null,deck:[]};
// Now and then (SCHOOL.chance) a distant pass is a school of the same kind: SCHOOL.size
// fish, strung out behind the first over SCHOOL.spread (px a fish, and rows), each a little
// smaller or larger and out of step. The close fish always passes alone.
const SCHOOL={chance:.35,size:[5,11],spread:[.9,26]};
function drawSwimmer(t,layer){
  const near=layer.close;
  const lo=near?-view.x/view.sx:480,hi=near?(canvas.clientWidth-view.x)/view.sx:1180;
  if(!layer.pass){
    if(t<layer.next)return;
    if(!layer.deck.length)layer.deck=Array.from({length:9},(_,i)=>i);
    const species=layer.deck.splice(Math.floor(Math.random()*layer.deck.length),1)[0];
    const depth=near?0:layer.depthMin+Math.random()*(layer.depthMax-layer.depthMin);
    const width=near?580+Math.random()*180:(105-86*depth)*(.9+.2*Math.random());
    const dir=Math.random()<.5?-1:1;
    const n=!near&&Math.random()<SCHOOL.chance?SCHOOL.size[0]+Math.floor(Math.random()*(SCHOOL.size[1]-SCHOOL.size[0]+1)):1;
    const school=Array.from({length:n},(_,i)=>i?{lag:(i*.45+Math.random()*.9)*width*SCHOOL.spread[0],dy:(Math.random()-.5)*2*SCHOOL.spread[1]*(1-.5*depth),s:.78+Math.random()*.32,ph:Math.random()*6.28}:{lag:0,dy:0,s:1,ph:0});
    const tail=Math.max(...school.map(m=>m.lag));
    layer.pass={species,width,dir,depth,school,tail,x:dir>0?lo-width/2:hi+width/2,last:t,flee:false,
      y:near?H-width*(.035+Math.random()*.07):py(660-154*depth)+(Math.random()-.5)*40,
      speed:near?155+Math.random()*45:61-42*depth,phase:Math.random()*6.28};
  }
  const f=layer.pass,dt=Math.min(.08,Math.max(0,t-f.last));
  f.last=t;
  if(!f.flee){
    for(const stone of stones){
      if(!stone.thrown||stone.speed<.45)continue;
      const dx=f.x-stone.position.x,dy=f.y-stone.position.y;
      const radius=widths[stone.tier]/2;
      const rx=radius+f.width*.42+64,ry=radius+f.width*.11+62;
      if((dx/rx)**2+(dy/ry)**2>1)continue;
      if(dx*stone.velocity.x+dy*stone.velocity.y<=0)continue;
      f.dir=Math.sign(dx)||f.dir;
      f.flee=true;
      break;
    }
  }
  const pace=f.flee?(near?3.1:6):1;
  f.x+=f.dir*f.speed*pace*dt;
  f.phase+=dt*(f.flee?10:3.25);
  if((f.dir>0&&f.x>hi+f.width/2+f.tail)||(f.dir<0&&f.x<lo-f.width/2-f.tail)){
    layer.pass=null;layer.next=t+(near?23+Math.random()*30:3+Math.random()*7);return;
  }
  for(const m of f.school)drawFish(t,f,near,f.x-f.dir*m.lag,f.y+m.dy,f.width*m.s,f.phase+m.ph);
}
function drawFish(t,f,near,x,fy,width,beat){
  const target=near?ctx:fishBuffer.getContext('2d');
  // The close fish is bent strip by strip into its own buffer at the picture's scale, on
  // whole pixels, then drawn as one image: strips drawn straight onto the scaled lake left
  // thin seams through its blurred edges on small screens.
  const strips=near?closeFishBuffer.getContext('2d'):target;
  if(near){strips.setTransform(1,0,0,1,0,0);strips.clearRect(0,0,320,176)}
  const bx=Math.floor(x)-64,by=Math.floor((fy-48)/4)*4;
  target.save();
  if(!near){target.clearRect(0,0,128,96);target.translate(-bx,-by)}
  target.translate(x,fy+Math.sin(beat*.45)*(near?8:4));
  target.scale(f.dir*width/320,width/320);
  target.rotate(.017*Math.cos(beat*.45));
  target.globalAlpha=near?1:.99-.66*f.depth;
  const atlas=near?closeFish:distantFish,sx=f.species%3*320,sy=Math.floor(f.species/3)*160;
  // The tail flexes much more than the head. Keep the source strips contiguous.
  const [cols,rowsEach]=near?[8,4]:FISH_PIECES[PHONE?1:0];
  for(let u=0;u<320;u+=cols){
    const bend=(1-u/320)**2;
    const dy=7*bend*Math.sin(beat+u*.014);
    if(near)strips.drawImage(atlas,sx+u,sy,8,160,u,dy+8,8,160);
    else target.drawImage(atlas,sx+u,sy,cols,160,u-160,dy-80,cols+.05,160);
  }
  if(near)target.drawImage(closeFishBuffer,0,0,320,176,-160,-88,320,176);
  target.restore();
  if(!near){
    target.save();target.globalCompositeOperation='destination-in';
    // The mask is traced on the picture, so it is stretched with it. Only the part under
    // the buffer is drawn (in mask pixels: kx a world column, ky a world row).
    const kx=channelMask.width/W,ky=channelMask.height/(H*BG_STRETCH);
    target.drawImage(channelMask,bx*kx,(by-py(0))*ky,128*kx,96*ky,0,0,128,96);target.restore();
    for(let row=0;row<96;row+=rowsEach){
      const y=by+row;
      ctx.drawImage(fishBuffer,0,row,128,rowsEach,bx+underwaterShift(y,t),y,128,rowsEach+.25);
    }
  }
}

// Seaweed. Distant plants sit higher on the receding floor, smaller and mixed into the
// water colour; two blurred plants pass very close to the camera on the rock at the sides,
// never over the basin. All of them bend slowly with the swell.
let weedSheet, nearWeedSheet, weeds;
// Pieces in art/seaweed.webp: x, y, w, h, base x (stem foot). Order: kelp, frilly leaf,
// branching brown, fern, bladder wrack, feathery green, broad leafy.
const WEED_PIECES=[[0,0,166,400,57],[170,0,318,400,77],[492,0,436,400,216],[932,0,479,400,254],[1415,0,167,400,64],[1586,0,311,400,164],[1901,0,495,400,256]];
// art/seaweed-near.webp (blurred, lightly tinted): x, y, w, h, base x, padding.
const NEAR_WEEDS=[[0,0,264,568,98,24],[264,0,462,568,124,24]];
// How far each is pushed out at the narrowest view; the right plant is the wider one.
let NEAR_WEED_PUSH=[120,230];
// Floor plants are scattered at random over the back of the basin floor, more of them
// further back, where stones rarely cover them. Depth sets each plant's place, size and
// colour: further back it sits higher on the receding floor, smaller and more of the
// water colour. They sway by a share of their own height, so tall and short ones lean
// alike. A fixed seed keeps the same garden on every load.
const WEED_FLOOR={back:py(655),front:py(800),count:34,seed:7,
  far:{tint:[8,132,156,.62],alpha:.9,amp:.42},near:{tint:[70,165,168,.4],alpha:.95,amp:.48}};
function scatterWeeds(){
  let seed=WEED_FLOOR.seed;
  const rand=()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
  const placed=[];
  for(let tries=0;placed.length<WEED_FLOOR.count&&tries<4000;tries++){
    const d=rand()**1.6,y=WEED_FLOOR.back+(WEED_FLOOR.front-WEED_FLOOR.back)*d;
    const lo=575-55*d,hi=1080+30*d,x=lo+(hi-lo)*rand();
    const h=(28+72*d)*(.7+.55*rand());
    // Keep neighbours on about the same row apart, so no two plants grow into one.
    if(placed.some(p=>Math.abs(p.y-y)<10+8*d&&Math.abs(p.x-x)<14+.35*Math.max(h,p.h)))continue;
    placed.push({piece:Math.floor(rand()*WEED_PIECES.length),x,y,h,d});
  }
  return placed.sort((p,q)=>p.y-q.y);
}
// Glaze the feathers with the blue of the distant sky, preserving transparent pixels.
let gullSource;
function glazeGulls(){
  const glazed=document.createElement('canvas');glazed.width=gullSource.width;glazed.height=gullSource.height;
  const painter=glazed.getContext('2d');painter.drawImage(gullSource,0,0);
  painter.globalCompositeOperation='source-atop';painter.fillStyle='rgba(170,200,233,.24)';
  painter.fillRect(0,0,glazed.width,glazed.height);gullSheet=glazed;
}
function prepareWeeds(){
  // The two blurred plants right in front of the camera are placed against the screen
  // edges every frame (drawWeeds), so they never reach over the basin.
  weeds={near:[{img:nearWeedSheet,rect:NEAR_WEEDS[0],side:-1,y:H+260,h:780,amp:62,flip:1,phase:0,freq:.36},
                {img:nearWeedSheet,rect:NEAR_WEEDS[1],side:1,y:H+260,h:720,amp:56,flip:-1,phase:2.4,freq:.31}]};
  weeds.far=[];weeds.mid=[];
  const mix=(p,q,d)=>p+(q-p)*d,{far,near}=WEED_FLOOR;
  for(const {piece,x,y,h,d} of scatterWeeds()){
    const [px,pyy,pw,ph,base]=WEED_PIECES[piece],k=Math.min(1,h*2.2/ph);
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(pw*k));c.height=Math.max(1,Math.round(ph*k));
    const g=c.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(weedSheet,px,pyy,pw,ph,0,0,c.width,c.height);
    const tint=far.tint.map((v,i)=>mix(v,near.tint[i],d));
    g.globalCompositeOperation='source-atop';g.fillStyle='rgba('+tint.slice(0,3).map(Math.round).join(',')+','+tint[3]+')';g.fillRect(0,0,c.width,c.height);
    // Each plant keeps its own tempo and timing, so they never sway in step.
    (y<py(705)?weeds.far:weeds.mid).push({img:c,rect:[0,0,c.width,c.height,base*k,0],x,y,h,
      amp:mix(far.amp,near.amp,d)*h*(.8+.4*Math.random()),alpha:mix(far.alpha,near.alpha,d),
      flip:Math.random()<.5?-1:1,phase:Math.random()*6.28,freq:.26+.18*Math.random()});
  }
}
// Bent in horizontal bands. Band edges fall on whole device pixels, so neighbouring
// bands neither overlap (a darker line through soft edges) nor leave a gap.
function drawWeeds(t,layer){
  if(!weeds)return;
  if(layer==='near'){
    const lo=-view.x/view.sx,hi=(canvas.clientWidth-view.x)/view.sx;
    // They stay against the screen edges; as the screen narrows they are pushed further
    // out, so only their tips reach in beside the basin and never cover it.
    const narrow=Math.max(0,Math.min(1,lo/(W/2-PLAY_SPAN/2)));
    weeds.near[0].x=lo+40-NEAR_WEED_PUSH[0]*narrow;weeds.near[1].x=hi+18+NEAR_WEED_PUSH[1]*narrow;
  }
  const m=ctx.getTransform();
  for(const wd of weeds[layer]){
    const [sx,sy,sw,sh,base,pad]=wd.rect,baseY=sh-pad,k=wd.h/(baseY-pad);
    const top=wd.y-baseY*k,dTop=m.d*top+m.f,dBot=m.d*(top+sh*k)+m.f;
    // Bands of a few device pixels: the bend changes slowly up the stem, and the big blurred
    // plants in front need even fewer, which keeps the draw calls down (a phone: twice as tall).
    const n=Math.max(4,Math.round((dBot-dTop)/((layer==='near'?8:4)*(PHONE?2:1))));
    ctx.save();ctx.globalAlpha=wd.alpha||1;ctx.translate(wd.x,wd.y);ctx.scale(wd.flip,1);
    let prev=Math.round(dTop);
    for(let i=1;i<=n;i++){
      const cur=Math.round(dTop+(dBot-dTop)*i/n);if(cur<=prev)continue;
      const ya=(prev-m.f)/m.d,yb=(cur-m.f)/m.d,v0=Math.max(0,(ya-top)/k),v1=Math.min(sh,(yb-top)/k);
      prev=cur;if(v1<=v0)continue;
      const rel=Math.max(0,Math.min(1,(baseY-(v0+v1)/2)/(baseY-pad)));
      // One long, slow swing that travels up the stem, with a gentler ripple on top.
      const sway=wd.amp*(rel**1.4*Math.sin(t*wd.freq+wd.phase-rel*1.6)+.18*rel*Math.sin(t*wd.freq*2.3+wd.phase*1.7-rel*2.4));
      // Floor plants also drift with the water around them (underwaterShift), as the lake
      // behind them does; the blurred plants in front sit on the rock and do not.
      const drift=layer==='near'?0:underwaterShift((ya+yb)/2,t)*wd.flip;
      ctx.drawImage(wd.img,sx,sy+v0,sw,v1-v0,-base*k+sway*wd.flip+drift,ya-wd.y,sw*k,yb-ya);
    }
    ctx.restore();
  }
}

// Bounced light. A stone lit by the sun throws a little of its own colour onto whatever
// is close to it: neighbouring stones (most strongly where they touch), the lake floor
// under it and the cliff beside it. Colours are the average paint of each stone.
const STONE_PAINT=[[148,138,135],[212,89,46],[116,141,101],[177,114,199],[232,141,32],[63,89,183],[240,176,184],[144,155,71],[209,214,224]];
// The light keeps the hue of the paint, pushed to a much stronger saturation, at full
// brightness. What shows is colour, so a strongly coloured stone gives more than a white one.
function vivid(c){
  const [r,g,b]=c.map(v=>v/255),mx=Math.max(r,g,b),mn=Math.min(r,g,b),chroma=mx-mn;
  let h=0;if(chroma>0)h=mx===r?((g-b)/chroma+6)%6:mx===g?(b-r)/chroma+2:(r-g)/chroma+4;
  const sat=Math.min(1,chroma/mx*1.9+.08),f=n=>{const k=(n+h)%6;return 1-sat*Math.max(0,Math.min(k,4-k,1))};
  return [f(5),f(3),f(1)].map(v=>Math.round(v*255));
}
// At most BOUNCE_MAX: the amber, the most strongly coloured, gave 1.37 and burnt its
// neighbours' faces out to white where they touched it.
const BOUNCE_MAX=.95;
const BOUNCE=STONE_PAINT.map(c=>{const chroma=(Math.max(...c)-Math.min(...c))/255;return {rgb:vivid(c),gives:Math.min(BOUNCE_MAX,.35+1.3*chroma)}});
let BOUNCE_STRENGTH=1.5,BOUNCE_GAIN=2.4;
const rgba=(c,a)=>'rgba('+c[0]+','+c[1]+','+c[2]+','+a+')';
let bankSolid=null;
// The moonstone lights its surroundings more strongly and further than any other stone,
// in moving iridescent colours: the hue drifts round the wheel by itself (speed: turns a
// second), turns with the stone, and differs with the direction the light goes, so the
// stones around it, the floor, the rock and the water behind it each catch another shade.
// gives: its strength (in place of BOUNCE); reach: how much further it reaches; sat: how
// strong the colours are; halo: the glow on the water around it, haloSize its reach and
// haloSpread how far its three pools circle from the stone (both in stone widths).
const MOON=8,MOON_LIGHT={gives:1.5,reach:2,speed:.08,sat:.9,halo:.5,haloSize:1.4,haloSpread:.55};
function moonRgb(b,direction){
  const turn=performance.now()/1000*MOON_LIGHT.speed+b.angle/(2*Math.PI)*.5+direction/(2*Math.PI);
  const h=((turn%1)+1)%1*6,s=MOON_LIGHT.sat;
  const f=n=>{const k=(n+h)%6;return 1-s*Math.max(0,Math.min(k,4-k,1))};
  return [f(5),f(3),f(1)].map(v=>Math.round(v*255));
}
// A soft glow round the moonstone on whatever is behind it: three overlapping pools of
// colour circling it slowly, each a third of the wheel apart.
function drawMoonHalo(t){
  for(const b of stones){
    if(b.tier!==MOON)continue;
    const r=widths[MOON]*MOON_LIGHT.haloSize,o=widths[MOON]*MOON_LIGHT.haloSpread;
    ctx.save();ctx.globalCompositeOperation='screen';
    for(let i=0;i<3;i++){
      const a=t*.35+i*2.094,x=b.position.x+Math.cos(a)*o,y=b.position.y+Math.sin(a)*o,c=moonRgb(b,i*2.094);
      const g=ctx.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,rgba(c,MOON_LIGHT.halo));g.addColorStop(.45,rgba(c,MOON_LIGHT.halo*.45));g.addColorStop(1,rgba(c,0));
      ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
    }
    ctx.restore();
  }
}
// The moonstone sparkles with the same flares, as large as the water's: born at random
// points on its face, most of them right on its outline and a few further in, and carried
// with it as it moves and turns. rate: flares a second; size: their half width; rim: how
// far out from the middle towards the outline they may be born (1: on it); spread: how
// strongly they keep to the outline, by area (1: even over the face; 12: nearly nine in
// ten within the outer tenth).
const MOON_GLINTS={rate:9,size:[8,26],alpha:1,rim:.99,spread:12,life:[.2,.28]};
let moonGlints=[],moonClock=0;
// A point on a stone's outline, evenly by length along it (its corners are not even).
function rimPoint(m){
  if(!m.rimLengths){let sum=0;m.rimLengths=m.points.map((p,i)=>{const q=m.points[(i+1)%m.points.length];return sum+=Math.hypot(q.x-p.x,q.y-p.y)})}
  const L=m.rimLengths,at=Math.random()*L[L.length-1];let i=0;while(L[i]<at)i++;
  const p=m.points[i],q=m.points[(i+1)%m.points.length],f=(at-(L[i-1]||0))/((L[i]-(L[i-1]||0))||1);
  return {x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f};
}
function drawMoonGlints(t){
  const dt=Math.min(.1,Math.max(0,t-(moonClock||t)));moonClock=t;
  const m=models[MOON];
  for(const b of stones){
    if(b.tier!==MOON)continue;
    for(let n=Math.floor(dt*MOON_GLINTS.rate+Math.random());n>0;n--){
      const p=rimPoint(m),k=MOON_GLINTS.rim*Math.sqrt(1-Math.random()**MOON_GLINTS.spread);
      moonGlints.push({b,lx:(p.x-m.center.x)*k,ly:(p.y-m.center.y)*k,born:t,life:MOON_GLINTS.life[0]+Math.random()*MOON_GLINTS.life[1],size:MOON_GLINTS.size[0]+Math.random()*(MOON_GLINTS.size[1]-MOON_GLINTS.size[0])});
    }
  }
  moonGlints=moonGlints.filter(p=>t-p.born<p.life&&p.b.tier===MOON&&stones.includes(p.b));
  if(!moonGlints.length)return;
  ctx.save();ctx.globalCompositeOperation='lighter';
  for(const p of moonGlints){
    const c=Math.cos(p.b.angle),sn=Math.sin(p.b.angle);
    ctx.globalAlpha=MOON_GLINTS.alpha*Math.sin(Math.PI*(t-p.born)/p.life);
    flare(p.b.position.x+p.lx*c-p.ly*sn,p.b.position.y+p.lx*sn+p.ly*c,p.size,.6);
  }
  ctx.restore();
}
function bounceLights(){
  const on=new Map(),ground=[];
  const add=(b,l)=>{if(!on.has(b))on.set(b,[]);on.get(b).push(l)};
  const R=b=>widths[b.tier]*.45;
  for(let i=0;i<stones.length;i++){
    const a=stones[i],ra=R(a),A=BOUNCE[a.tier];
    for(let j=i+1;j<stones.length;j++){
      const b=stones[j],rb=R(b);
      const dx=b.position.x-a.position.x,dy=b.position.y-a.position.y,dist=Math.hypot(dx,dy)||1;
      const moonA=a.tier===MOON,moonB=b.tier===MOON;
      const reach=(Math.min(ra,rb)*.7+10)*(moonA||moonB?MOON_LIGHT.reach:1),gap=dist-ra-rb;
      if(gap>reach)continue;
      const near=1-Math.max(0,gap)/reach,ux=dx/dist,uy=dy/dist,B=BOUNCE[b.tier];
      // A big neighbour lights a small stone more than the other way round.
      add(b,{x:b.position.x-ux*rb,y:b.position.y-uy*rb,r:moonA?rb*1.2:Math.min(rb*.8,72),rgb:moonA?moonRgb(a,Math.atan2(uy,ux)):A.rgb,k:near*(moonA?MOON_LIGHT.gives:A.gives)*Math.min(1.2,.55+.45*ra/rb)});
      add(a,{x:a.position.x+ux*ra,y:a.position.y+uy*ra,r:moonB?ra*1.2:Math.min(ra*.8,72),rgb:moonB?moonRgb(b,Math.atan2(-uy,-ux)):B.rgb,k:near*(moonB?MOON_LIGHT.gives:B.gives)*Math.min(1.2,.55+.45*rb/ra)});
    }
    const moon=a.tier===MOON,wide=moon?1.5:1,gives=moon?MOON_LIGHT.gives:A.gives,colour=d=>moon?moonRgb(a,d):A.rgb;
    const reach=(ra*.8+12)*(moon?MOON_LIGHT.reach:1);
    const floor=bedHeight(a.position.x)-a.bounds.max.y;
    if(floor<reach)ground.push({x:a.position.x,y:bedHeight(a.position.x)-ra*.1,rx:ra*1.1*wide,ry:ra*.38*wide,rgb:colour(Math.PI/2),k:(1-Math.max(0,floor)/reach)*gives,clip:false});
    const y=a.position.y,lg=a.bounds.min.x-edgeAt(left,y),rg=edgeAt(right,y)-a.bounds.max.x;
    if(lg<reach)ground.push({x:edgeAt(left,y),y,rx:ra*.5*wide,ry:ra*.95*wide,rgb:colour(Math.PI),k:(1-Math.max(0,lg)/reach)*gives,clip:true});
    if(rg<reach)ground.push({x:edgeAt(right,y),y,rx:ra*.5*wide,ry:ra*.95*wide,rgb:colour(0),k:(1-Math.max(0,rg)/reach)*gives,clip:true});
  }
  return {on,ground};
}
// Glow on the floor and the cliffs, drawn before the stones so they sit on top of it.
// GROUND_GLOW: its strength.
const GROUND_GLOW=.6;
function drawGroundBounce(list){
  if(!list.length)return;
  if(!bankSolid){
    bankSolid=new Path2D();
    for(const [bank,outer] of [[left,-2*W],[right,3*W]]){
      bank.forEach(([x,y],i)=>i?bankSolid.lineTo(x,y):bankSolid.moveTo(x,y));
      bankSolid.lineTo(outer,bank[bank.length-1][1]);bankSolid.lineTo(outer,bank[0][1]);bankSolid.closePath();
    }
  }
  for(const l of list){
    ctx.save();
    if(l.clip)ctx.clip(bankSolid);
    ctx.translate(l.x,l.y);ctx.scale(l.rx,l.ry);
    const k=Math.min(1,l.k*BOUNCE_STRENGTH)*GROUND_GLOW,gr=ctx.createRadialGradient(0,0,0,0,0,1);
    gr.addColorStop(0,rgba(l.rgb,k));gr.addColorStop(.3,rgba(l.rgb,k*.65));gr.addColorStop(1,rgba(l.rgb,0));
    ctx.fillStyle=gr;
    // On the floor it is laid on normally: the colour also darkens a light floor a little,
    // so the glow reads partly as the stone's coloured shadow. On the cliffs (clipped to
    // the rock) it is screened: it only lightens the rock, never covers it.
    if(l.clip)ctx.globalCompositeOperation='screen';
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
  }
}
// Two stones becoming one: a wide wash of the new stone's colour spreads over its
// surroundings and fades, lighting the stones nearby, and sparks of the new stone's colour
// shoot out from behind it (shards: the name is kept from the pieces they replace). In the water they
// are braked hard, cool from white-hot through the stone's colour to dark and go out,
// letting off a few small bubbles as they cool.
// SPARKS: count (base + per tier, and for the moonstone's shatter), speed in px a frame,
// life in frames, how much water brakes them a frame, and the chance a frame that a
// cooling spark lets off a bubble.
const SPARKS={base:16,perTier:3,shatter:70,speed:[13,13],life:[16,20],drag:.86,bubble:.3};
let bursts=[],shards=[];
// Sparks struck where two different stones knock together at KNOCK_SPARKS.speed (px a
// frame, along the line between them) or faster, drawn under the stones like the merge
// sparks: base, plus perSpeed for each px a frame past that, up to most; in the smaller
// stone's colour. Their speed (px a frame: least, random part) grows with the knock's, up to
// twice; they live as long as the merge sparks.
const KNOCK_SPARKS={speed:4,base:6,perSpeed:1.5,most:20,sparkSpeed:[7,9]};
function addKnockSparks(t,x,y,speed){
  const n=Math.min(KNOCK_SPARKS.most,Math.round(KNOCK_SPARKS.base+KNOCK_SPARKS.perSpeed*(speed-KNOCK_SPARKS.speed))),c=BOUNCE[t].rgb;
  const k=Math.min(2,speed/KNOCK_SPARKS.speed);
  for(let i=0;i<n;i++){
    const dir=Math.random()*Math.PI*2,v=(KNOCK_SPARKS.sparkSpeed[0]+Math.random()*KNOCK_SPARKS.sparkSpeed[1])*k*(.4+.6*Math.random());
    shards.push({x,y,vx:Math.cos(dir)*v,vy:Math.sin(dir)*v,px:null,py:null,
      rgb:c,width:1.2+Math.random()*1.6,age:0,life:SPARKS.life[0]+Math.random()*SPARKS.life[1]});
  }
}
const BURST_LIFE=1.1;
function addBurst(t,x,y,shatter=false){
  bursts.push({t,x,y,start:performance.now()/1000});
  emitMergeBubbles(t,x,y);if(shatter)emitMergeBubbles(t,x,y);
  const w=widths[t],n=shatter?SPARKS.shatter:SPARKS.base+SPARKS.perTier*t,c=BOUNCE[t].rgb;
  for(let i=0;i<n;i++){
    const dir=Math.random()*Math.PI*2,speed=(SPARKS.speed[0]+Math.random()*SPARKS.speed[1]+w*.012)*(shatter?1.4:1)*(.35+.65*Math.random());
    shards.push({x:x+Math.cos(dir)*w*.4,y:y+Math.sin(dir)*w*.36,vx:Math.cos(dir)*speed,vy:Math.sin(dir)*speed,px:null,py:null,
      rgb:c,width:1.6+Math.random()*2.2,age:0,life:(SPARKS.life[0]+Math.random()*SPARKS.life[1])*(shatter?1.5:1)});
  }
}
function stepShards(){
  const now=performance.now()/1000;
  for(const p of shards){
    p.age++;p.px=p.x;p.py=p.y;
    const wet=p.y>lineDisplay(p.x,now);
    if(wet){p.vx*=SPARKS.drag;p.vy=p.vy*SPARKS.drag+.02}else{p.vx*=.98;p.vy+=.3}
    p.x+=p.vx;p.y+=p.vy;
    const bed=bedHeight(p.x)-2;if(p.y>bed){p.y=bed;p.vy=-Math.abs(p.vy)*.25;p.vx*=.6}
    // Cooling in the water, it gives off a little gas.
    if(wet&&p.age>p.life*.3&&Math.random()<SPARKS.bubble)emitAt(p.x,p.y,1,2.6);
  }
  shards=shards.filter(p=>p.age<p.life);
  bursts=bursts.filter(b=>performance.now()/1000-b.start<BURST_LIFE);
}
// The colour wash, under the stones, over the water, floor and cliffs.
function drawBursts(t){
  for(const b of bursts){
    const p=(t-b.start)/BURST_LIFE;if(p<0||p>=1)continue;
    const w=widths[b.t],r=burstReach(b.t,p),k=Math.min(1,p/.08)*(1-p)**1.4,c=BOUNCE[b.t].rgb;
    ctx.save();
    // First the surroundings take on the colour, then it shines.
    for(const [mode,peak,stops] of [['color',.75,[1,.8,.45,0]],['screen',1,[1,.7,.3,0]]]){
      const gr=ctx.createRadialGradient(b.x,b.y,0,b.x,b.y,r);
      [0,.3,.65,1].forEach((o,i)=>gr.addColorStop(o,rgba(c,k*peak*stops[i])));
      ctx.globalCompositeOperation=mode;ctx.fillStyle=gr;ctx.fillRect(b.x-r,b.y-r,2*r,2*r);
    }
    ctx.restore();
  }
}
const burstReach=(t,p)=>widths[t]*(1.6+3.4*(1-(1-p)**2));
// The light the wash throws on the stones around it (added to their bounced light).
function burstLights(on){
  const t=performance.now()/1000;
  for(const b of bursts){
    const p=(t-b.start)/BURST_LIFE;if(p<0||p>=1)continue;
    const reach=burstReach(b.t,p),k=Math.min(1,p/.08)*(1-p)**1.5*1.1;
    for(const s of stones){
      const dx=b.x-s.position.x,dy=b.y-s.position.y,dist=Math.hypot(dx,dy);
      if(dist<4||dist>reach)continue;
      const rs=widths[s.tier]*.45,ux=dx/dist,uy=dy/dist;
      if(!on.has(s))on.set(s,[]);
      on.get(s).push({x:s.position.x+ux*rs,y:s.position.y+uy*rs,r:rs*1.3,rgb:BOUNCE[b.t].rgb,k:k*(1-dist/reach)});
    }
  }
}
// A spark is a short streak along its path, fading towards its tail: white-hot at first,
// then the stone's colour, then darker and gone. While hot it glows softly around its head
// (a small soft disc of its colour, made once per colour, added to the light).
const sparkGlows=new Map();
function sparkGlow(c){
  let g=sparkGlows.get(c);if(g)return g;
  g=document.createElement('canvas');g.width=g.height=64;const x=g.getContext('2d'),gr=x.createRadialGradient(32,32,0,32,32,32);
  gr.addColorStop(0,rgba(c,1));gr.addColorStop(.35,rgba(c,.45));gr.addColorStop(1,rgba(c,0));x.fillStyle=gr;x.fillRect(0,0,64,64);
  sparkGlows.set(c,g);return g;
}
function drawShards(){
  if(!shards.length)return;
  ctx.save();ctx.lineCap='round';
  for(const p of shards){
    const f=p.age/p.life,c=p.rgb,hot=Math.max(0,1-f/.35);
    // White-hot to the stone's colour by a third of its life, then down to a quarter of it.
    const dim=1-.75*Math.max(0,(f-.3)/.7),rgb=c.map(v=>Math.round((v+(255-v)*hot)*dim));
    const tail=1+2*(1-f),x0=p.x-(p.x-(p.px??p.x))*tail,y0=p.y-(p.y-(p.py??p.y))*tail;
    const a=Math.min(1,(1-f)/.25),gr=ctx.createLinearGradient(x0,y0,p.x,p.y);
    gr.addColorStop(0,rgba(rgb,0));gr.addColorStop(.6,rgba(rgb,a*.7));gr.addColorStop(1,rgba(rgb,a));
    ctx.strokeStyle=gr;ctx.lineWidth=p.width*(1-.4*f);
    ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(p.x+.01,p.y);ctx.stroke();
    if(hot>0){const r=p.width*5;ctx.globalCompositeOperation='lighter';ctx.globalAlpha=.8*hot*a;ctx.drawImage(sparkGlow(c),p.x-r,p.y-r,2*r,2*r);ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1}
  }
  ctx.restore();
}
// The stone waiting to be thrown takes a cool blue light from the lake below it.
const SEA_LIGHT=[30,160,255];
const heldBody={position:{x:0,y:0},angle:0,tier:0};
function paintSeaLight(x,y,t,angle){
  const r=widths[t]*.45;
  Object.assign(heldBody,{position:{x,y},angle,tier:t});
  paintBounce(heldBody,[-1,0,1].map(side=>({x:x+side*r*.5,y:y+r,r:r*2,rgb:SEA_LIGHT,k:.15})));
}
// The glow on a stone follows its surface: art/facing-N.webp holds, for 16 directions in
// the stone's own frame (8x2 frames), how much each pixel faces that way (from the normal
// map). The two frames nearest the light's direction are blended into a mask.
let facing;
const glowCanvas=document.createElement('canvas'),glowCtx=glowCanvas.getContext('2d');
const headCanvas=document.createElement('canvas'),headCtx=headCanvas.getContext('2d');
const BOUNCE_HEADROOM=.7;
const maskCanvas=document.createElement('canvas'),maskCtx=maskCanvas.getContext('2d');
// The result is kept on the stone and only drawn again when the lights, as seen from the
// stone, or its turn change; a stone at rest costs one image per frame. BOUNCE_STEPS: how
// fine a change counts, [desktop, phone]: steps of a turn per radian, and px of a light's
// place and size (a phone draws it again less often while stones move).
const BOUNCE_STEPS=[[60,1],[24,3]];
// A phone works a stone's bounced light out again at most every BOUNCE_EVERY_PHONE ms; in
// between it shows the last one, which turns and moves with the stone.
const BOUNCE_EVERY_PHONE=70;
// At most BOUNCE_PER_FRAME_PHONE stones' light is worked out anew in one phone frame; the
// rest wait a frame or two with the light they have (bounceBudget, set as a frame begins).
const BOUNCE_PER_FRAME_PHONE=3;
let bounceBudget=Infinity;
function paintBounce(b,lights){
  if(!lights)return;
  const m=models[b.tier],w=widths[b.tier],h=m.height,q=pixelScale()*view.sx;
  const cw=Math.ceil(w*q),ch=Math.ceil(h*q);
  const cos=Math.cos(-b.angle),sin=Math.sin(-b.angle);
  const local=lights.map(l=>{const dx=l.x-b.position.x,dy=l.y-b.position.y;return {lx:dx*cos-dy*sin,ly:dx*sin+dy*cos,r:l.r,rgb:l.rgb,k:Math.min(1,l.k*BOUNCE_STRENGTH)}});
  const [turnSteps,px]=BOUNCE_STEPS[PHONE?1:0];
  const key=b.tier+'|'+cw+'|'+ch+'|'+BOUNCE_GAIN+'|'+Math.round(b.angle*turnSteps)+'|'+local.map(l=>Math.round(l.lx/px)+','+Math.round(l.ly/px)+','+Math.round(l.r/px)+','+l.rgb+','+Math.round(l.k*40)).join(';');
  let cache=b.bounceCache;
  const now=performance.now();
  const sizeOk=cache&&cache.canvas.width===cw&&cache.canvas.height===ch;
  const wait=PHONE&&sizeOk&&cache.key&&(now-cache.at<BOUNCE_EVERY_PHONE||bounceBudget<=0);
  if(!cache||(cache.key!==key&&!wait)){
    if(!cache){cache=b.bounceCache={key:'',at:0,canvas:document.createElement('canvas'),baked:document.createElement('canvas')}}
    cache.at=now;bounceBudget--;
    const out=cache.canvas;if(out.width!==cw||out.height!==ch){out.width=cw;out.height=ch}
    renderBounce(out.getContext('2d'),m,b.litCache&&b.litCache.tier===b.tier?b.litCache.canvas:m.light,b.tier,local,w,h,cw,ch,q);cache.key=key;
    // The light added BOUNCE_GAIN times over (1, 1, then the rest), kept as one picture:
    // added onto the frame it gives the same as adding the light that many times.
    const bk=cache.baked;if(bk.width!==cw||bk.height!==ch){bk.width=cw;bk.height=ch}
    const g=bk.getContext('2d');g.globalCompositeOperation='source-over';g.globalAlpha=1;g.clearRect(0,0,cw,ch);
    g.globalCompositeOperation='lighter';
    for(let gain=BOUNCE_GAIN;gain>0;gain--){g.globalAlpha=Math.min(1,gain);g.drawImage(out,0,0)}
  }
  ctx.save();ctx.translate(b.position.x,b.position.y);ctx.rotate(b.angle);
  ctx.globalCompositeOperation='lighter';
  ctx.drawImage(cache.baked,0,0,cw,ch,-m.center.x,-m.center.y,w,h);
  ctx.restore();
}
function renderBounce(out,m,lit,tier,local,w,h,cw,ch,q){
  for(const c of [glowCanvas,maskCanvas])if(c.width<cw||c.height<ch){c.width=Math.max(cw,c.width);c.height=Math.max(ch,c.height)}
  const fa=facing[tier],fw=fa.width/8,fh=fa.height/2;
  // Light is gathered on black, so the field is opaque: colour times strength.
  out.setTransform(1,0,0,1,0,0);out.globalAlpha=1;out.globalCompositeOperation='source-over';out.fillStyle='#000';out.fillRect(0,0,cw,ch);out.globalCompositeOperation='lighter';
  for(const l of local){
    const turn=(Math.atan2(l.ly,l.lx)/(2*Math.PI)+1)%1*16,k0=Math.floor(turn)%16,k1=(k0+1)%16,wt=turn-Math.floor(turn);
    maskCtx.setTransform(1,0,0,1,0,0);maskCtx.globalCompositeOperation='source-over';maskCtx.clearRect(0,0,cw,ch);
    maskCtx.globalCompositeOperation='lighter';
    for(const [k,o] of [[k0,1-wt],[k1,wt]]){maskCtx.globalAlpha=o;maskCtx.drawImage(fa,(k%8)*fw,Math.floor(k/8)*fh,fw,fh,0,0,cw,ch)}
    maskCtx.globalAlpha=1;
    const g=glowCtx;g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='source-over';g.clearRect(0,0,cw,ch);
    g.setTransform(q,0,0,q,0,0);
    // Strong where the stones touch, then a slow fall-off across the face.
    const px=l.lx+m.center.x,py=l.ly+m.center.y,k=l.k,gr=g.createRadialGradient(px,py,0,px,py,l.r);
    gr.addColorStop(0,rgba(l.rgb,k));gr.addColorStop(.18,rgba(l.rgb,k*.8));gr.addColorStop(.5,rgba(l.rgb,k*.3));gr.addColorStop(1,rgba(l.rgb,0));
    g.fillStyle=gr;g.fillRect(0,0,w,h);
    g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='destination-in';g.drawImage(maskCanvas,0,0,cw,ch,0,0,cw,ch);
    out.drawImage(glowCanvas,0,0,cw,ch,0,0,cw,ch);
  }
  // Light received, partly times the stone's own paint, added on top: a pale face takes
  // the neighbour's colour fully, a dark one still clearly but less.
  out.globalCompositeOperation='multiply';out.globalAlpha=.5;out.drawImage(lit,0,0,lit.width,lit.height,0,0,cw,ch);out.globalAlpha=1;
  // Headroom: the light is scaled down where the face is already pale (by BOUNCE_HEADROOM
  // of its brightness), so it shows clearly on darker paint and cannot burn a pale face out.
  if(headCanvas.width<cw||headCanvas.height<ch){headCanvas.width=Math.max(cw,headCanvas.width);headCanvas.height=Math.max(ch,headCanvas.height)}
  headCtx.setTransform(1,0,0,1,0,0);headCtx.globalAlpha=1;headCtx.globalCompositeOperation='source-over';headCtx.fillStyle='#fff';headCtx.fillRect(0,0,cw,ch);
  headCtx.globalCompositeOperation='difference';headCtx.globalAlpha=BOUNCE_HEADROOM;headCtx.drawImage(lit,0,0,lit.width,lit.height,0,0,cw,ch);
  out.globalCompositeOperation='multiply';out.drawImage(headCanvas,0,0,cw,ch,0,0,cw,ch);
  out.globalCompositeOperation='destination-in';out.drawImage(lit,0,0,lit.width,lit.height,0,0,cw,ch);
}

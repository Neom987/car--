/* npm install --no-save playwright
 * npx playwright install chromium
 * node tests/paw-placement.cjs
 * Optional: CHROMIUM_EXECUTABLE=/path/to/chromium
 * Uses two isolated browsers with an in-memory transport at the existing send /
 * onData boundary; no production rooms, scores, or credentials are touched.
 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
(async()=>{
 let launch={headless:true};
 if(process.env.CHROMIUM_EXECUTABLE)launch.executablePath=process.env.CHROMIUM_EXECUTABLE;
 if(process.env.CHROMIUM_SERVERLESS_ARGS)launch.args=JSON.parse(process.env.CHROMIUM_SERVERLESS_ARGS);
 const browser=await chromium.launch(launch),errors=[],results=[];
 const check=(label,fn)=>{assert.ok(fn,label);results.push(label)};
 async function page(mobile=false){
  const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:850},isMobile:mobile,hasTouch:mobile});
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.request().url()==='http://game.test/'?r.fulfill({contentType:'text/html',body:html}):r.abort());
  await p.goto('http://game.test/');await p.waitForFunction(()=>pawImage.complete&&pawImage.naturalWidth>0);
  return p;
 }
 async function setup(p,seat=0,mode='host'){
  return p.evaluate(({seat,mode})=>{
   PREF.anim=true;PREF.sound=false;PREF.bgm=false;MODE=mode;ME=seat;
   restoreGame(42,{exps:[],limit:0},[]);netUp=true;needsSync=false;COIN=false;enterGameUI();cancelViewAnimation();
   if(followFrame){cancelAnimationFrame(followFrame);followFrame=0}
   window.sent=[];send=m=>sent.push({m:JSON.parse(JSON.stringify(m)),n:G.acts.length});
   return G.turn;
  },{seat,mode});
 }
 async function advance(p,ms){return p.evaluate(ms=>{
  const e=pawFX.active;if(!e)return null;cancelAnimationFrame(pawFX.raf);tickPawPlacement(e.started+ms);cancelAnimationFrame(pawFX.raf);
  return {active:!!pawFX.active,released:e.released,queue:pawFX.queue.length,children:$('pawLayer').children.length,phase:G.phase};
 },ms)}
 async function place(p){return p.evaluate(()=>{
  const k=Object.keys(G.legal)[0],[x,y]=k.split(',').map(Number);localPlace(x,y,G.legal[k][0]);cancelAnimationFrame(pawFX.raf);
  return {event:sent.at(-1),k,direction:$('pawLayer').dataset.direction,hidden:pawHidden(k),id:pawFX.active?.id};
 })}
 try{
  const a=await page(),b=await page(true);
  const first=await setup(a,0);await setup(b,1);
  const owner=first===0?a:b,other=first===0?b:a;
  const placed=await place(owner);
  await other.evaluate(event=>{onData(event);cancelAnimationFrame(pawFX.raf)},placed.event);
  check('own bottom / opponent top on isolated desktop and mobile clients',placed.direction==='bottom'&&await other.evaluate(()=>$('pawLayer').dataset.direction==='top'));
  check('stable actor and event IDs match on both clients',await other.evaluate(id=>pawFX.active.id===id,placed.id));
  check('board tile hidden before release',placed.hidden&&await other.evaluate(k=>getComputedStyle($('gTiles').querySelector(`[data-k="${k}"]`)).visibility==='hidden',placed.k));
  const before=await other.evaluate(()=>({n:G.acts.length,id:pawFX.active.id}));
  await other.evaluate(event=>onData(event),placed.event);
  check('duplicate server echo produces no action or animation',await other.evaluate(v=>G.acts.length===v.n&&pawFX.active.id===v.id&&pawFX.queue.length===0,before));
  check('invalid position does not animate',await owner.evaluate(()=>{const n=G.acts.length;return !doPlace(0,0,0)&&G.acts.length===n}));
  check('release occurs after press',!(await advance(owner,400)).released&&(await advance(owner,435)).released);
  check('only board tile visible after handoff',await owner.evaluate(k=>getComputedStyle($('gTiles').querySelector(`[data-k="${k}"]`)).visibility==='visible'&&pawFX.active.moving.style.display==='none',placed.k));
  await advance(owner,721);await advance(other,721);
  check('hand removed and meeple controls restored',await owner.evaluate(()=>!pawBlocking()&&!pawFX.active&&canAct()&&G.phase==='meeple'));
  await owner.evaluate(()=>localMeeple(null,false));const next=await owner.evaluate(()=>sent.at(-1));await other.evaluate(e=>onData(e),next);
  check('meeple skip and turn switch remain synchronized',await owner.evaluate(()=>G.acts.length)===await other.evaluate(()=>G.acts.length)&&await owner.evaluate(()=>G.turn)!==first);
  const second=await place(other);await owner.evaluate(event=>{onData(event);cancelAnimationFrame(pawFX.raf)},second.event);
  check('directions reverse when the other player places',second.direction==='bottom'&&await owner.evaluate(()=>$('pawLayer').dataset.direction==='top'));
  await advance(owner,721);await advance(other,721);

  const p=a;await setup(p,0,'local');
  const geometry=await p.evaluate(()=>{
   const out=[];const k=Object.keys(G.legal)[0],[x,y]=k.split(',').map(Number);
   const tile=makeTile(G.cur,G.legal[k][0],G.turn,true);
   for(const zoom of [.3,.95,1.9])for(const [px,py] of [[28,28],[28,550],[850,28],[850,550],[450,300]])for(let rot=0;rot<4;rot++){
    cancelPawPlacements();V.k=zoom;V.tx=px-(x*100+50)*zoom;V.ty=py-(y*100+50)*zoom;applyView();
    enqueuePawPlacement(x,y,{...tile,rot},{id:'geometry:'+out.length,actorId:G.players[0].id});
    const e=pawFX.active;cancelAnimationFrame(pawFX.raf);tickPawPlacement(e.started+340);cancelAnimationFrame(pawFX.raf);
    const box=$('pawLayer').getBoundingClientRect(),m=world.getScreenCTM(),q=new DOMPoint(x*100+50,y*100+50).matrixTransform(m);
    const c=new DOMPoint(50,50).matrixTransform(e.moving.transform.baseVal.consolidate().matrix);
    const rotation=e.moving.innerHTML.includes('rotate('+rot*90+' 50 50)');
    out.push(Math.hypot(c.x-(q.x-box.left),c.y-(q.y-box.top))<.01&&rotation);
    // Recompute again after a pan AND zoom while the hand remains active.
    V.tx+=17;V.ty-=11;V.k*=1.1;applyView();tickPawPlacement(e.started+340);cancelAnimationFrame(pawFX.raf);
    const m2=world.getScreenCTM(),q2=new DOMPoint(x*100+50,y*100+50).matrixTransform(m2),c2=new DOMPoint(50,50).matrixTransform(e.moving.transform.baseVal.consolidate().matrix);
    out.push(Math.hypot(c2.x-(q2.x-box.left),c2.y-(q2.y-box.top))<.01);
   }
   cancelPawPlacements();return out;
  });
  check('120 geometry checks: 5 positions × 3 zooms × 4 rotations, before and after pan/zoom',geometry.length===120&&geometry.every(Boolean));
  check('animation layer does not intercept mouse or touch',await p.evaluate(()=>getComputedStyle($('pawLayer')).pointerEvents==='none'));
  await setup(p,0,'local');
  await place(p);
  const queue=await p.evaluate(()=>{
   const field=G.opts.find(o=>G.board[o.x+','+o.y].feats[o.fi].kind==='field');
   doMeeple(field||G.opts[0]||null,false);const k=Object.keys(G.legal)[0],[x,y]=k.split(',').map(Number);doPlace(x,y,G.legal[k][0]);cancelAnimationFrame(pawFX.raf);
   return {length:pawFX.queue.length,hidden:pawHidden(k),arms:$('pawLayer').querySelectorAll('[data-paw-arm]').length,meeples:G.meeples.length,shown:$('gMeeples').children.length};
  });
  check('back-to-back accepted actions queue with one hand',queue.length===1&&queue.hidden&&queue.arms===1);
  check('early meeple is hidden until its tile is released',queue.meeples>0&&queue.shown===0);
  await advance(p,721);check('released tile reveals its queued meeple',await p.evaluate(()=>$('gMeeples').children.length>0));
  check('next queued hand starts after previous one ends',await p.evaluate(()=>!!pawFX.active&&pawFX.queue.length===0));
  await p.evaluate(()=>cancelPawPlacements());
  check('interruption restores every tile and input',await p.evaluate(()=>!pawFX.active&&!pawBlocking()&&[...$('gTiles').children].every(n=>getComputedStyle(n).visibility!=='hidden')));
  const acts=await p.evaluate(()=>G.acts);await p.evaluate(acts=>{restoreGame(42,{exps:[],limit:0},acts);render()},acts);
  check('history restoration never replays placement hands',await p.evaluate(()=>!pawFX.active&&!pawFX.queue.length));
  await p.emulateMedia({reducedMotion:'reduce'});await setup(p,0,'local');await place(p);
  check('reduced motion uses no arm and a short tile fade',await p.evaluate(()=>pawFX.active.simple&&!pawFX.active.arm));await advance(p,121);
  check('reduced-motion transition completes',await p.evaluate(()=>!pawFX.active&&!pawBlocking()));
  await p.emulateMedia({reducedMotion:'no-preference'});await setup(p,0,'local');
  await p.evaluate(()=>{window.originalSheet=pawImage.src;pawImage.src='data:image/png;base64,broken'});await p.waitForTimeout(50);await place(p);
  check('failed asset decode preserves valid game state',await p.evaluate(()=>!pawFX.active&&G.acts.length===1&&Object.keys(G.board).length===2&&!pawBlocking()));
  await p.emulateMedia({reducedMotion:'reduce'});await setup(p,0,'local');
  const complete=await p.evaluate(()=>{
   let safety=0;
   while(!G.over&&safety++<100){
    if(G.phase==='place'){
     const k=Object.keys(G.legal)[0];if(!k)break;
     const [x,y]=k.split(',').map(Number);doPlace(x,y,G.legal[k][0]);cancelPawPlacements();
    }
    if(G.phase==='meeple')doMeeple(G.opts[0]||null,false);
   }
   const scores=G.players.map(p=>p.score),acts=G.acts.slice(),board=Object.keys(G.board).length,over=G.over;
   restoreGame(42,{exps:[],limit:0},acts);
   return {over,board,scores,replayed:JSON.stringify(scores)===JSON.stringify(G.players.map(p=>p.score))&&board===Object.keys(G.board).length};
  });
  check('full game: meeples, scoring, final turn and deterministic replay remain correct',complete.over&&complete.board>60&&complete.scores.some(n=>n>0)&&complete.replayed);
  check('no browser runtime errors',errors.length===0);
  console.log(JSON.stringify({passed:results.length,checks:results,errors},null,2));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

// usage: node film.cjs <clips.cjs> <outdir> <width> <everyNth> clip1 clip2 ...
const {chromium,devices}=require('playwright');const fs=require('fs');const {execFileSync,spawn}=require('child_process');
const [cfile,out,W,every,...names]=process.argv.slice(2);const clips=require(require('path').resolve(cfile));fs.mkdirSync(out,{recursive:true});
const init=()=>{let vt=1000,q=new Map(),id=0;const raf=window.requestAnimationFrame.bind(window);window.__auto=true;
performance.now=()=>vt;const D0=Date.now();Date.now=()=>D0+vt;
let seed=7;Math.random=()=>(seed=(seed*16807)%2147483647)/2147483647;
window.requestAnimationFrame=f=>{q.set(++id,f);return id};window.cancelAnimationFrame=i=>q.delete(i);
const tick=()=>{vt+=1000/30;const c=[...q.values()];q.clear();for(const f of c)f(vt)};
const loop=()=>{if(window.__auto)tick();raf(loop)};raf(loop);
const mc=new MessageChannel();let r;mc.port1.onmessage=()=>r();const yieldy=()=>new Promise(k=>{r=k;mc.port2.postMessage(0)});
window.__step=async n=>{for(let i=0;i<n;i++){tick();await yieldy()}}};
(async()=>{const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
for(const n of names){const c=clips[n];const t0=Date.now();const w=+W,h=Math.round(w*(c.aspect||9/16));
 const ctx=await b.newContext(c.touch?{viewport:{width:400,height:Math.round(400*(c.aspect||9/16))},hasTouch:true,deviceScaleFactor:c.dsf||1,isMobile:true,userAgent:devices['iPhone 13'].userAgent}:{viewport:{width:400,height:Math.round(400*(c.aspect||9/16))}});
 const p=await ctx.newPage();p.on('pageerror',e=>console.log('ERR',String(e).slice(0,300)));p.on('console',m=>m.type()==='error'&&console.log('CON',m.text().slice(0,200)));
 await p.addInitScript(init);await p.addInitScript(c=>{try{localStorage.setItem('splat-squad:character',c)}catch{}},c.char||'whiskers');
 await p.goto(`http://localhost:5174/?testhooks&quality=${c.quality||'high'}&map=${c.map}${c.query||''}`);
 await p.waitForFunction(()=>window.__player&&window.__scene,null,{timeout:240000});
 await p.evaluate(ch=>window.__player.pick(ch),c.char||'whiskers');await p.waitForTimeout(3500);
 await p.addStyleTag({content:c.hud&&+W>900?(c.css||'x{}'):'.game-root > *:not(:first-child){display:none!important} #root > *:not(.game-root){display:none!important}'});
 await p.evaluate(({map,sp,ffa})=>{const m=window.__maps.find(x=>x.id===map);if(sp){m.spawnPoints=['pink','teal'].flatMap(t=>sp[t].map(([x,y,z,yaw],i)=>({id:t+i,team:t,position:[x,y,z],yaw})))}if(ffa)m.ffaSpawns=ffa.map(([x,y,z,yaw],i)=>({id:'f'+i,position:[x,y,z],yaw}))},{map:c.map,sp:c.spawns,ffa:c.ffa});
 if(c.match){await p.evaluate(m=>window.__match.start(m),c.match);await p.waitForTimeout(3000);await p.waitForFunction(()=>window.__m,null,{timeout:60000});
  await p.waitForFunction(()=>window.__match.state().running,null,{timeout:120000}).catch(()=>console.log('not running'));}
 else await p.evaluate(()=>window.__player.fakeLock());
 if(c.touch)await p.evaluate(()=>{});
 await p.evaluate(()=>{window.__auto=false;window.rivals=()=>window.__match.state().people.map((q,i)=>({...q,i}));
  window.aimAt=(q,up=.9)=>{const f=window.__player.state().camera,dx=q[0]-f[0],dz=q[2]-f[2],d=Math.hypot(dx,dz);const Y=Math.atan2(-dx,-dz),P=Math.atan2(q[1]+up-f[1],d)+d*(window.lift??.004);const s=(window.__aim??={y:Y,p:P});const e=Math.atan2(Math.sin(Y-s.y),Math.cos(Y-s.y));s.y+=Math.max(-.16,Math.min(.16,e*.3));s.p+=(P-s.p)*.3;window.__player.look(s.y,s.p);return d}});
 if(c.setup)await p.evaluate(`(${c.setup})()`);
 const tickSrc=c.tick?`(${c.tick})`:'null';await p.evaluate(`window.__tick=${tickSrc};window.__fr=0;window.__one=async()=>{const t=window.__fr/30;window.__t=t;if(window.__tick)window.__tick(t);await window.__step(1);window.__fr++}`);
 if(c.cam)await p.evaluate(`window.__cam=(cam)=>{(${c.cam})(cam,window.__t-${c.warm||0});cam.updateProjectionMatrix()}`);
 const warm=Math.round((c.warm||0)*30);for(let i=0;i<warm;i+=10)await p.evaluate(async n=>{for(let i=0;i<n;i++)await window.__one()},Math.min(10,warm-i));
 await p.setViewportSize({width:c.css_w||w,height:c.css_w?Math.round(c.css_w*(c.aspect||9/16)):h});await p.waitForTimeout(400);
 const N=Math.round(c.len*30),step=+every;let ff=null;
 if(step===1){ff=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-crf','14','-preset','veryfast','-pix_fmt','yuv420p',`${out}/${n}.tmp.mp4`],{stdio:['pipe','inherit','inherit']})}
 const imgs=[];
 for(let i=0;i<N;i++){await p.evaluate(()=>window.__one());if(i%step)continue;
  const buf=await p.screenshot({type:'jpeg',quality:step===1?93:80,timeout:180000});
  if(ff){if(!ff.stdin.write(buf))await new Promise(r=>ff.stdin.once('drain',r))}else fs.writeFileSync(`${out}/${n}-${String(i).padStart(3,'0')}.jpg`,buf)}
 if(ff){ff.stdin.end();const code=await new Promise(r=>ff.on('close',r));if(code===0)fs.renameSync(`${out}/${n}.tmp.mp4`,`${out}/${n}.mp4`)}
 console.log(n,'ok',((Date.now()-t0)/1000).toFixed(0)+'s',JSON.stringify(await p.evaluate(()=>window.__m?{s:window.__match.state().scores,feed:window.__match.state().feed.slice(-3)}:null)));
 await ctx.close()}
await b.close()})().catch(e=>{console.error(e);process.exit(1)})

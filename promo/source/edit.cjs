// overlays each filmed shot, one encoded file per shot, then joins them under the original soundtrack
const {chromium}=require('playwright');const {spawn,execFileSync}=require('child_process');const fs=require('fs');const L=require('./final.cjs').L;
const T=[['open_village',44,'MOUNTAIN PASS'],['open_downtown',45,'DOWNTOWN RUINS'],
['h_whiskers',18,'WHISKERS','POUNCE',{splat:1}],['h_bonk',17,'BIG BONK','GROUND STOMP'],['h_pip',15,'PIP','SUPER JUMP'],['h_glub',19,'CAPTAIN GLUB','BUBBLE SHIELD'],['h_zappy',17,'ZAPPY','OVERCLOCK'],['h_bloop',19,'BLOOP','BOUNCE PAD'],['h_waddles',15,'WADDLES','BELLY SLIDE'],
['g_buzz',40,'BUZZ BLASTER',0,{hud:1}],['g_hose',41,'HOSE SPRAYER',0,{hud:1}],['g_pump',39,'BLOOP PUMP',0,{hud:1}],
['c_grab',30,'CAPTURE THE FLAG',0],['c_run',30,'CAPTURE THE FLAG',0,{hold:1}],['c_score',30,'CAPTURE THE FLAG',0,{hold:1,score:.62}],
['ffa',30,'FREE-FOR-ALL','EVERY PLAYER FOR THEMSELVES',{hud:1}],
['m_station',30,'LUNAR STATION'],['m_training',30,'TRAINING GROUND'],['m_park',30,'RAINBOW PARK','NEW MAP'],['m_mall',30,'STARLIGHT MALL','NEW MAP'],
['phone',53,'PLAY ON PHONES','TILT TO MOVE',{dev:'phone'}],['tablet',37,'TABLETS',0,{dev:'tablet'}],['d_mall',23,'AND PCs',0,{dev:'pc'}],
['BLACK',7],['f_training',9],['f_park',9],['f_village',10],['g_buzz',9,0,0,{from:41}],['d_mall',23,0,0,{from:24}],['title',120,0,0,{logo:1}]];
const only=process.argv.slice(2);const V=['-c:v','libx264','-crf','16','-preset','medium','-pix_fmt','yuv420p','-r','30','-video_track_timescale','15360'];
const run=a=>execFileSync('ffmpeg',['-v','error','-y',...a]);
(async()=>{fs.mkdirSync('seg',{recursive:true});fs.mkdirSync('dv',{recursive:true});const b=await chromium.launch();const p=await b.newPage({viewport:{width:1920,height:1080}});await p.goto('file://'+process.cwd()+'/comp.html');await p.evaluate(()=>show('cap',1,{big:'X'}));
const seg=(i)=>`seg/${String(i+1).padStart(2,'0')}.mp4`;
if(!only.length)run(['-i',process.env.SOUNDTRACK||'../splat-squad-promo.mp4','-frames:v','31','-an',...V,'seg/00.mp4']);
for(let i=0;i<T.length;i++){const [n,f,big,sub,o={}]=T[i];if(only.length&&!only.includes(n))continue;const out=seg(i),tmp=out.replace('.mp4','.tmp.mp4');
 if(n==='BLACK'){run(['-f','lavfi','-i','color=black:s=1920x1080:r=30','-frames:v',f,...V,out]);continue}
 if(!big&&!o.logo){run(['-i',`fin/${n}.mp4`,'-vf',`trim=start_frame=${o.from||0},setpts=PTS-STARTPTS`,'-frames:v',f,...V,out]);continue}
 const args=o.dev?['-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-']:['-i',`fin/${n}.mp4`,'-f','image2pipe','-framerate','30','-c:v','png','-i','-','-filter_complex','[0:v][1:v]overlay=format=auto'];
 if(o.dev)run(['-i',`fin/${n}.mp4`,'-q:v','2',`dv/${n}-%03d.jpg`]);
 const ff=spawn('ffmpeg',['-v','error','-y',...args,'-frames:v',f,...V,tmp],{stdio:['pipe','inherit','inherit']});
 for(let k=0;k<f;k++){const t=k/30+(o.hold?1:0);
  if(o.dev)await p.evaluate(([d,t,a])=>show(d,t,a),[o.dev,t,{src:`dv/${n}-${String(k+1).padStart(3,'0')}.jpg`,big,sub}]);
  else if(o.logo)await p.evaluate(t=>show('logo',t),t);
  else await p.evaluate(([t,a])=>show('cap',t,a),[t,{big,sub,splat:o.splat,score:o.score&&o.score+1,top:o.hud}]);
  const buf=await p.screenshot(o.dev?{type:'jpeg',quality:93}:{omitBackground:true});if(!ff.stdin.write(buf))await new Promise(r=>ff.stdin.once('drain',r))}
 ff.stdin.end();const c=await new Promise(r=>ff.on('close',r));if(c)throw n;fs.renameSync(tmp,out)}
await b.close();
fs.writeFileSync('list.txt',[...Array(T.length+1).keys()].map(i=>`file 'seg/${String(i).padStart(2,'0')}.mp4'`).join('\n'));
run(['-f','concat','-safe','0','-i','list.txt','-i',process.env.SOUNDTRACK||'../splat-squad-promo.mp4','-map','0:v','-map','1:a','-c','copy','-movflags','+faststart','splat-squad-promo.mp4']);
console.log(T.reduce((s,x)=>s+x[1],31),'frames');})()

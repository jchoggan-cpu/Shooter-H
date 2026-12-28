const row=(xs,y,z,yaw)=>xs.map(x=>[x,y,z,yaw]);const col=(x,y,zs,yaw)=>zs.map(z=>[x,y,z,yaw]);
const N=0,So=Math.PI,E=-Math.PI/2,We=Math.PI/2;
const A={
 downtown:{pink:row([3,-2,7,-5],0,34,N),teal:row([0,4,7,-4],0,25.5,So)},
 mall:{pink:col(-20,0,[7.5,4.5,10,-6],E),teal:[[-11.5,0,6.2,We],[-11.5,0,8.4,We],[-8.5,0,5.2,We],[-6,0,8,We]]},
 station:{pink:row([5,8,1.5,11],0,24,N),teal:row([2.5,6,9,0],0,15.5,So)},
 park:{pink:row([-3,3,-7,7],0,27,N),teal:[[-6,0,20,So],[-4.6,0,18.5,So],[5,0,19,So],[-8,0,17,So]]},
 village:{pink:row([0,-4,4,7],0,31,N),teal:row([-2.5,1.5,4.5,-6],0,22,So)},
 training:{pink:row([-6,-10,-2,1],0,13,N),teal:[[-5,0,7.6,So],[-1.5,0,6,So],[-9.5,0,7.6,So],[1.5,0,5,So]]},
};
// autopilot: hero shoots the nearest rival; keys strafe
const pilot=(o={})=>`t=>{const W=${o.warm||4},go=t>W-(${o.lead||.7});if(!window.__go){if(go){window.__go=1;__match.holdBots(false)}else __match.holdBots(true)}const P=rivals();const me=P[0].feet;const R=__match.state().roster;let best=null,bd=1e9;for(const q of P){if(!q.i||(${!!o.ffa}?false:R[q.i].team==='pink')||q.status==='out')continue;const d=Math.hypot(q.feet[0]-me[0],q.feet[2]-me[2]);const s=d+(q.i===window.__last?-3:0);if(s<bd){bd=s;best=q}}
 if(best){window.__last=best.i;aimAt(best.feet,${o.up||0.8});if(go&&Math.round(t*30)%${o.rate||4}===0)__paint.fire(1)}
 const k=Math.floor(t/${o.per||1.1})%2;if(go)__player.keys(${o.still?'{}':`{right:k===0,left:k===1,forward:bd>${o.near||4}}`});${o.extra||''}}`;
const M=(o={})=>({teamSize:4,level:'tricky',matchMode:'splat',...o});
const fp=(map,gear,o={})=>({map,spawns:A[map],match:M(),hud:true,warm:o.warm||4,len:o.len,setup:`()=>{__match.protect(true);${gear?`__gear.give('${gear}');__gear.select('main');`:''}window.lift=${o.lift??.004}}`,tick:pilot(o),css:'.toast,.gear-toast{display:none!important}',...o.x});
const cine=(map,cam,o={})=>({map,char:o.char,spawns:o.spawns||A[map],match:M(o.match),hud:false,warm:o.warm||4,len:o.len,setup:`()=>{__match.protect(true);__player.thirdPerson(true)}`,tick:pilot({near:4,...o}),cam,...o.x});
// camera path a->b, looking at l0->l1
const chase=(o={})=>`(c,t)=>{const s=__player.state(),q=(window.__cs??={p:[...s.feet],y:s.yaw});for(let i=0;i<3;i++)q.p[i]+=(s.feet[i]-q.p[i])*.22;let dy=s.yaw-q.y;dy=Math.atan2(Math.sin(dy),Math.cos(dy));q.y+=dy*.1;const y=q.y+(${o.a||0})+t*(${o.spin||0}),f=[-Math.sin(y),-Math.cos(y)],r=[Math.cos(y),-Math.sin(y)],d=${o.d||3.2}-t*${o.push||.4},w=${o.w??1};
c.fov=${o.fov||62};c.position.set(q.p[0]-f[0]*d+r[0]*w,q.p[1]+${o.h||1.5},q.p[2]-f[1]*d+r[1]*w);c.up.set(0,1,0);c.lookAt(q.p[0]+f[0]*5+r[0]*w*.4,q.p[1]+${o.l||.9},q.p[2]+f[1]*5+r[1]*w*.4)}`;
// character + skill shots (practice scene, third person hero, front camera)
const hero=(char,map,x,y,z,yaw,len,o={})=>({map,char,hud:false,warm:1.2,len,setup:`()=>{__player.thirdPerson(true);__player.teleport(${x},${y},${z},${yaw});__player.look(${yaw},0)}`,
 tick:`t=>{if(Math.abs(t-${o.at||1.23})<.017)__player.skill();__player.keys(${o.keys||'{}'})}`,
 cam:`(c,t)=>{const f=__player.state().feet;window.__f0??=[...f];const F=${o.follow?'f':'window.__f0'};const a=${yaw}+${o.side??.45}+t*${o.spin??.25};const d=${o.d||4.2};c.fov=50;c.up.set(0,1,0);c.position.set(F[0]-Math.sin(a)*d,F[1]+${o.h||1.1},F[2]-Math.cos(a)*d);c.lookAt(F[0]+${o.lx||0},F[1]+${o.ly||1},F[2])}`,...o.x});
module.exports={
 open_village:cine('village',chase({a:.35,spin:-.15}),{len:1.47}),
 open_downtown:cine('downtown',chase({a:-.35,spin:.15,w:-1}),{len:1.5,char:'zappy'}),
 h_whiskers:hero('whiskers','park',1,0,29,2.6,.6,{follow:true,d:4.8,h:1.0,ly:.9}),
 h_bonk:hero('bigBonk','downtown',0,0,30,So,.57,{d:5,h:1.4,ly:1.2}),
 h_pip:hero('pip','station',0,0,22,So,.5,{d:6,ly:2.4}),
 h_glub:hero('glub','mall',-17,0,8.5,E,.63),
 h_zappy:hero('zappy','training',-4,0,10,So,.57,{d:3.6}),
 h_bloop:hero('bloop','park',-6,0,28,So,.63,{d:7,ly:2.6,side:-.5}),
 h_waddles:hero('waddles','village',0,0,30,1.9,.5,{keys:'{forward:true}',follow:true,d:4.5,h:.8,ly:.6}),
 g_buzz:fp('downtown','rapidSplatter',{len:1.34,rate:2}),
 g_hose:fp('mall','hoseSprayer',{len:1.37,rate:1,lift:.012}),
 g_pump:fp('station','bloopPump',{len:1.3,rate:12,near:5}),
 c_grab:{map:'station',match:M({matchMode:'flag'}),hud:false,warm:1.5,len:1,setup:`()=>{__match.protect(true);__match.holdBots(true);__player.thirdPerson(true);const h=__match.flags().teal.home;window.H=h;__player.teleport(h[0],h[1]+.05,h[2]+8,0);__player.look(0,0)}`,tick:`t=>{__player.look(0,0);__player.keys({forward:t>.9})}`,cam:`(c,t)=>{c.fov=58;c.up.set(0,1,0);c.position.set(H[0]+3.2-t*.6,H[1]+1.3,H[2]-3.4);c.lookAt(H[0]-.3,H[1]+1,H[2]+2.5)}`},
 c_run:{map:'downtown',spawns:{pink:row([0,-5,5,3],0,40,N),teal:row([-2.5,2.5,0,5],0,11,So)},match:M({matchMode:'flag'}),hud:false,warm:1.7,len:1,setup:`()=>{__match.protect(true);__player.thirdPerson(true);window.G=0}`,tick:`t=>{if(!G&&t>.5){G=1;__player.teleport(0,.05,15.5,Math.PI)}if(G===1&&t>.8){G=2;__match.giveFlag('teal',0)}__player.look(Math.PI,0);__player.keys({forward:G===2&&t>1})}`,cam:`(c,t)=>{const f=__player.state().feet;c.fov=62;c.up.set(0,1,0);c.position.set(f[0]+1.6,f[1]+1.2,f[2]+3.6);c.lookAt(f[0]-.2,f[1]+1.1,f[2]-2)}`},
 c_score:{map:'park',match:M({matchMode:'flag'}),hud:false,warm:3,len:1,setup:`()=>{__match.protect(true);__player.thirdPerson(true);const h=__match.flags().pink.home;window.H=h;window.G=0}`,tick:`t=>{if(!G&&t>1){G=1;__player.teleport(H[0],H[1]+.05,H[2]-9,Math.PI)}if(G===1&&t>1.4){G=2;__match.giveFlag('teal',0)}__player.look(Math.PI,0);const z=__player.state().feet[2];__player.keys({forward:G===2&&t>1.9&&z<H[2]-.2})}`,cam:`(c,t)=>{c.fov=58;c.up.set(0,1,0);c.position.set(H[0]-2.8+t*.5,H[1]+1.2,H[2]+3.2);c.lookAt(H[0]+.2,H[1]+1.1,H[2]-2.5)}`},
 ffa:{map:'village',ffa:[[0,0,32.5,0],[3.5,0,30,We],[-3.5,0,30,E],[4.5,0,26,We],[-4.5,0,26,E],[2.5,0,22.5,So],[-2.5,0,22.5,So],[0,0,25.5,So]],match:{ffaSize:8,level:'tricky',matchMode:'ffa'},hud:true,warm:4,len:1,setup:`()=>{__match.protect(true)}`,tick:pilot({ffa:true})},
 m_station:cine('station',chase({a:.3,spin:-.2,h:1.7}),{len:1,char:'glub'}),
 m_training:cine('training',chase({a:.3,h:1.9,d:3.2}),{len:1,char:'pip'}),
 m_park:cine('park',chase({a:.3,spin:-.2}),{len:1,char:'bloop'}),
 m_mall:cine('mall',chase({a:-.3,spin:.2,w:-1}),{len:1,char:'whiskers'}),
 f_training:fp('training',null,{len:.4,rate:3}),
 f_park:fp('park','rapidSplatter',{len:.4,rate:2}),
 f_village:fp('village','longDrip',{len:.4,rate:12}),
 d_mall:fp('mall',null,{len:.8,rate:3}),
};

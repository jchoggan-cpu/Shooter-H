const P=Math.PI;const c=require('./clips.cjs');
const rigs=[
 {id:'whiskers',x:.05,y:.8,z:14.3,yaw:P+.12,pitch:-.05,inp:{grounded:false,vy:3,vz:4,aiming:true,face:'happy'}},
 {id:'bigBonk',x:-2.9,y:0,z:12.2,yaw:P-.3,inp:{special:'stomp'}},
 {id:'waddles',x:-1.25,y:0.02,z:14.2,yaw:P-1.0,inp:{special:'slide',vx:4,vz:3}},
 {id:'glub',x:3.0,y:0,z:12.6,yaw:P+.55,paint:'#ff4fa3',inp:{shielded:false}},
 {ball:'#ff7fbd',opacity:.28,x:3.0,y:.98,z:12.6,scale:[1.0,1.25,1.0]},
 {id:'pip',x:1.7,y:2.0,z:10.8,yaw:P+.25,pitch:-.2,inp:{special:'hover',grounded:false}},
 {id:'zappy',x:1.15,y:0,z:11.2,yaw:P-.5,inp:{aiming:true,shots:3}},
 {id:'bloop',x:-4.6,y:2.2,z:9.6,yaw:P-.45,inp:{grounded:false,vy:3,special:'dance'}},
 ...[['#ff4fa3',.9,1.7,14.4,.09],['#ff4fa3',1.25,1.95,14.0,.06],['#16b8b0',-1.9,1.5,14.6,.1],['#16b8b0',-1.5,1.9,14.2,.06],['#ffcf3a',2.1,1.2,14.6,.08],['#ff8a2a',-.9,2.3,13.8,.07],['#8f4dff',1.7,2.4,13.2,.08],['#16b8b0',.55,.7,14.9,.06],['#ff4fa3',-2.6,2.1,13.8,.09],['#ffcf3a',-.5,.6,15.2,.05]].map(([b,x,y,z,s])=>({ball:b,x,y,z,scale:[s*1.35,s,s]})),
];
module.exports={...c,
 title:{map:'park',hud:false,warm:1.1,len:4,setup:`()=>{__player.teleport(30,.05,38,0);window.__scene.fog&&0;__setRigs(${JSON.stringify(rigs)})}`,
  tick:`t=>{if(t>.72)window.__rigHold=true}`,
  cam:`(c,t)=>{const k=Math.max(0,t)/4;c.fov=47;c.up.set(.04,1,0);c.position.set(-.5+k*.9,1.05,18.6-k*.7);c.lookAt(0,1.85,10)}`},
 phone:{map:'village',touch:true,aspect:390/844,css_w:844,dsf:2,quality:'medium',query:'&controls=thumbs',spawns:c.g_pump&&c.open_village.spawns,match:{teamSize:4,level:'tricky',matchMode:'splat'},hud:true,warm:4,len:1.78,setup:c.f_training.setup,tick:c.f_training.tick},
 tablet:{map:'park',touch:true,aspect:3/4,css_w:1120,dsf:1.25,quality:'medium',query:'&controls=thumbs',spawns:c.open_village&&c.m_park.spawns,match:{teamSize:4,level:'tricky',matchMode:'splat'},hud:true,warm:4,len:1.25,setup:c.f_park.setup,tick:c.f_park.tick},
};

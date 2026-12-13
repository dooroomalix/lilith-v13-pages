// Tests actual input -> Hero.attack -> rig bone pose; namespace requires no WebGL.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const G={COMBO_INPUT:{buffer:.34,gate:.45,cancel:.11,cancelCap:.82},COOP:{hitGain:1},clamp:(x,a,b)=>Math.max(a,Math.min(x,b)),inFront:(x,y,f,r)=>(y-x)*f>0&&(y-x)*f<=r,inLane:(a,b,r)=>Math.abs(a-b)<=r};
const ctx=vm.createContext({G,window:{G},console,document:{},PIXI:{}});
for(const k of ['mocap','rig','audio','actors','battle'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',k+'.js'),'utf8'),ctx,{filename:k+'.js'});
const noop=()=>{};
const roots=()=>({pivot:{set:noop},scale:{set:noop}});
function hero(char='kael',z=0){
 const h=Object.assign(Object.create(G.Hero.prototype),{state:'idle',char:{key:char,voice:{}},z,vz:0,x:300,y:590,weaponGlow:{},facing:1,mainArm:'far',hurtT:0,sprite:{},rim:{},sdSprite:{},game:{kaelQuickTempo:true,kaelRemaster:true,_remasterCue:()=>true}});
 h.rig=Object.assign(Object.create(G.Rig.prototype),{key:char+'_basic',body:roots(),root:roots(),def:{bodyH:330},scale:.5,t:1,spr:{head:0,headV:0,cloth:0,clothV:0},yawTarget:1,artFacing:1,facing:1,turnLog:[],turnT:1,turnDur:.14,mainArm:'far',steps:0,
  _solveWorld:noop,_footIK:noop,_skin:noop,_limitStretch:noop});
 return h;
}
G.Sfx={playVoice:noop,slash:noop,step:noop,hit:noop};
const snapshots=[];
for (let i=0;i<2;i++){
 const h=hero(),r=h.rig,key='atk'+(i+1),m=G.MOCAP.moves[key];
 r.boneByName=Object.fromEntries(Array.from(m.bones,k=>[k,{}]));
 assert.equal(h.attack(i),true);
 assert.equal(h._mocapTrack,m);
 h.stateT=h.atkCfg.hit+.029;h._mocapContact=true;
 h._driveRig(1/60);
 assert.equal(r.state,key);
 assert.ok(Math.abs(r.stateCfg.mocapP-m.hit/m.total)<1e-8);
 const hitData=m.frames[m.hit].r;
 m.bones.forEach((key,j)=>assert.ok(Math.abs(r.boneByName[key].rot-hitData[j])<1e-6,key));
 assert.equal(h._mocapContact,false);
 snapshots.push(JSON.stringify(hitData));
 h.stateT=h.atkCfg.dur;h._driveRig(1/60);
 assert.ok(r.stateCfg.mocapP>0.99);
}
assert.equal(new Set(snapshots).size,2);
const air=hero('kael',110);air.attack(0);assert.equal(air._mocapTrack,null);
const ria=hero('ria');ria.attack(0);assert.equal(ria._mocapTrack,null);
const f=hero('kael',85), boss={alive:true,x:580,y:590,centerY:420,hp:1000,takeDamage(p){this.hp-=p;}};
f.atk=100;f.x=140;f.ghost=noop;
let game=Object.assign(Object.create(G.Game.prototype),{kael:f,boss:null,enemies:[boss],phase:'wave',paused:false,time:0,kaelParkour:true,keys:{},
 fx:new Proxy({}, {get:()=>noop}),stats:{damage:0,maxCombo:0},combo:0,scene:{contactPush:noop},showPrompt:noop,_coopGain:noop,_feel:noop,_remasterCue:()=>true});
f.game=game;
game.enableDuelLab();
assert.equal(game.queueKaelSkill('silver_rush'),true);
assert.equal(game.queueKaelSkill('iron_wedge'),false);
assert.equal(game.queueKaelSkill('gate_collapse'),false);
assert.equal(game._parkJump(-1),true);assert.equal(game._parkJump(-1),false);
assert.equal(game._parkDash(1,0),true);
game._parkTick(.05);
assert.ok(f.x>140&&f.x<250);
assert.equal(game._parkAttack(),true);
assert.equal(game._parkAttack(),false);
f.x=460;boss.y=760;
game.heroStrike(f,f.atkCfg);
assert.equal(boss.hp,1000);
f._parkStrike={dir:1};boss.y=590;f.z=49;
game.heroStrike(f,f.atkCfg);
assert.equal(boss.hp,830);
console.log('PASS: two different CMU poses actually reach the driving rig at the damage frame; unaltered other-character/air selection, wave controls, parkour repeat lock, off-lane miss and contact.');
// Different weapon and leg paths, not just names or tint.
const styles=['streak','wedge','diagonal','fountain','afterimage'];
const motions=styles.map(style=>[.22,.46,.63,.82].map(q=>{
 const a=G.Rigs.pose('duelPose',0,q,{style,mainArm:'far'});
 return [a.shFar,a.elFar,a.wrFar,a.shNear,a.elNear,a.torso.rot,a.hipNear,a.kneeNear,a.kneeFar,a.rootY];
}));
assert.equal(new Set(motions.map(JSON.stringify)).size,5);
assert.ok(motions.flat(2).every(Number.isFinite));
const spin=hero(),sr=spin.rig;
sr.boneByName={};
spin.state='duelSkill';spin._duelPose='wheel';spin._duelPhase=.42;spin.z=110;
spin._driveRig(1/60);
assert.equal(sr.state,'kaelSpin');assert.ok(sr.root.rotation>Math.PI*.8&&sr.root.rotation<Math.PI*1.2);
spin._duelPhase=.75;spin.z=0;spin._driveRig(1/60);
assert.ok(Math.abs(sr.root.rotation-2*Math.PI)<1e-8);
assert.equal(G.DuelSkills.wheel_impact.beats[0],29);
assert.equal(G.KaelWaveSkills.includes('wheel_impact'),true);
console.log('PASS: five separate arm/leg trajectories; wheel: half rotation airborne, full rotation and floor by contact F29.');

// The same dispatcher behind PC J and the mobile basic-attack HUD path.
for(const facing of [1,-1]){
 const h=hero(),names=[];
 const g=Object.assign(Object.create(G.Game.prototype),{kael:h,phase:'wave',time:0,enemies:[],comboStep:0,attackBuffer:0,hud:{},_faceForAttack:noop,_remasterCue:()=>true,showPrompt:(title)=>names.push(title)});
 h.obj={};h.hp=100;h.facing=facing;h.game=g;h.rig.boneByName={};
 g._tryAttack();assert.equal(h.atkIdx,0);
 h.stateT=4/60;g._tryAttack();assert.equal(h.atkIdx,0);assert.ok(g.attackBuffer>0);
 h.stateT=8/60;h.hitDone=true;g._tryAttack(true);assert.equal(h.atkIdx,1);
 h.stateT=5/60;g._tryAttack();assert.equal(h.atkIdx,1);
 h.stateT=9/60;h.hitDone=true;g._tryAttack(true);assert.equal(h.atkIdx,2);
 assert.equal(h._spinFinish,true);assert.equal(h._mocapTrack,null);
 assert.equal(h.atkCfg.hit*60,21);assert.equal(h.atkCfg.dur*60,29);
 h.stateT=13/60;h.z=158;h._driveRig(1/60);
 assert.equal(h.rig.state,'kaelSpin');assert.ok(Math.abs(h.rig.root.rotation-facing*Math.PI)<1e-7);
 h.stateT=21/60;h.z=0;h._driveRig(1/60);
 assert.ok(Math.abs(h.rig.root.rotation-facing*2*Math.PI)<1e-7);
 assert.equal(names.at(-1),'회전 내려찍기');
}
console.log('PASS: normal three-press chain selects original 360° third strike in both facings; 180° at F13 and 360° at F21, no menu/skill input.');

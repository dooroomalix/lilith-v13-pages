// No renderer required: exercise actual battle methods with sampled geometry and instrumented outputs.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.join(__dirname,'..'), noop=()=>{};
class Graphic{};for(const k of ['clear','moveTo','lineTo','quadraticCurveTo','stroke','circle','fill','destroy'])Graphic.prototype[k]=function(){return this;};
const G={clamp:(x,a,b)=>Math.max(a,Math.min(x,b)),inFront:(x,y,f,r)=>(y-x)*f>0&&(y-x)*f<=r,inLane:(a,b,r)=>Math.abs(a-b)<=r};
const ctx=vm.createContext({G,PIXI:{Graphics:Graphic},window:{},document:{},console});
for(const k of ['audio','actors','battle','kael-controls']) vm.runInContext(fs.readFileSync(path.join(root,'js',k+'.js'),'utf8'),ctx,{filename:k+'.js'});
function fixture(gap=153,dy=0,hero='kael'){
 const calls=[],timers=[], fx=new Proxy({layer:{addChild:noop}}, {get(o,k){return o[k]??((...args)=>calls.push([k,...args]));}});
 const boss={x:450+gap,y:590+dy,centerY:459+dy,alive:true,hp:10000,takeDamage(n){this.hp-=n;}};
 const kael={x:450,y:590,centerY:462,z:0,hp:1000,mp:100,atk:100,facing:1,state:'idle',hurtT:0,invuln:0,char:{key:hero},rig:{},weaponGlow:{},ghost:noop,hurt(n){this.hp-=n;return false;}};
 const g=Object.assign(Object.create(G.Game.prototype),{phase:'boss',time:10,fx,boss,kael,enemies:[],stats:{damage:0},scene:{contactPush:noop},combo:0,keys:{},cooldowns:{skill2:0},skillMax:{},showPrompt:noop,_feel:noop,_faceForAttack:noop,flashImpact:noop,after:(n,f)=>timers.push(f)});
 g._remasterCue=(...args)=>{calls.push(['sound', ...args]);return true;};
 g.enableDuelLab();
 return {g,boss,kael,calls,timers};
}
const spec=Object.values(G.DuelSkills);
assert.equal(spec.length,13);
const ids=[...spec.map(s=>s.id),'gate_collapse'];
for(const id of ids)for(const phase of ['_wind','','_tail'])assert.ok(G.CombatCueData[id+phase].layers.length>=10,id+phase);
assert.equal(G.KaelSkillForKey.x,'gate_collapse');
assert.equal(G.KaelSkillForKey.p,undefined);
function cast(f,s,withTrigger=true){
 let {g,kael,timers}=f;
 if(withTrigger&&s.trigger!=='free')kael._profileWindow={id:s.trigger==='parry'?'gate_riposte':'low_tide',till:12};
 const ok=g.queueKaelSkill(s.id);
 for(let i=0;i<65;i++){g.time+=1/60;g._duelAdvance(1/60,0,0);while(timers.length)timers.shift()();}
 return ok;
}
for(const s of spec){
 let hit=null; for(let d=85;d<=580;d+=10){const f=fixture(d);cast(f,s);if(f.g.stats.damage>0){hit=f;break;}}
 assert.ok(hit,'contact '+s.id);
 assert.ok(hit.calls.some(c=>c[0]==='hitSpark'),'effect '+s.id);
 for(const phase of ['_wind','','_tail'])assert.ok(hit.calls.some(c=>c[0]==='sound'&&c[1]===s.id&&c[2]===phase),'sound '+s.id+phase);
 const miss=fixture(820,360);cast(miss,s);
 assert.equal(miss.g.stats.damage,0,'out of range '+s.id);
 assert.ok(!miss.calls.some(c=>c[0]==='sound'&&c[1]===s.id&&c[2]===''),'miss sound '+s.id);
 if(s.trigger!=='free'){const blocked=fixture();cast(blocked,s,false);assert.equal(blocked.g.stats.damage,0,'trigger '+s.id);}
}
for(const mode of ['lobby','wave','bossIntro','victory']){
 const f=fixture();f.g.phase=mode;assert.equal(cast(f,spec[0]),false,mode);}
assert.equal(cast(fixture(140,0,'ria'),spec[0]),false);
const f=fixture();
assert.ok(f.g.queueKaelSkill('gate_collapse'));f.g._kaelFinisherPoll();
assert.equal(f.kael.mp,60);assert.equal(f.g.cooldowns.skill2,13);while(f.timers.length)f.timers.shift()();
assert.ok(f.boss.hp<10000);assert.equal(f.g._gateNova(f.kael,G.TrialGateCollapse),false);
const d=fixture();d.g.touchGuard=true;
d.g._tickGuard(1/60);assert.equal(d.g.damageHero(100,d.boss.x,d.boss),'parry');assert.equal(d.kael.hp,1000);
d.g._tickGuard(.15);assert.equal(d.g.damageHero(100,d.boss.x,d.boss),'guard');assert.equal(d.kael.hp,978);
d.g.touchGuard=false;d.g._tickGuard(1/60);assert.equal(d.kael._guard,false);
console.log('PASS: all 13 real skill state/geometry paths; 13 misses; hit VFX + three-phase cues; conditional counters, touch guard/parry, finisher resource/cooldown, phase/character keyboard gates.');
for(const id of G.KaelWaveSkills){
 const s=G.DuelSkills[id]; let hit=null;
 for(let d=85;d<=580;d+=10){
  const f=fixture(d);f.g.phase='wave';f.g.enemies=[f.boss];f.g.boss=null;
  cast(f,s);
  if(f.g.stats.damage>0){hit=f;break;}
 }
 assert.ok(hit,'wave contact '+id);
}
console.log('PASS: opening-wave attacks hit real wave targets with no boss object.');

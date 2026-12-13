const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const D=path.resolve(__dirname,'..');
const noop=()=>{};
const G={clamp:(x,a,b)=>Math.max(a,Math.min(x,b)),inFront:(x,y,f,r)=>(y-x)*f>0&&(y-x)*f<=r,inLane:(a,b,r)=>Math.abs(a-b)<=r,COMBO_INPUT:{buffer:.34,gate:.45,cancel:.11,cancelCap:.82}};
const ctx=vm.createContext({G,window:{G},console,document:{},PIXI:{}});
for(const f of ['mocap','audio','actors','battle','kael-controls'])vm.runInContext(fs.readFileSync(path.join(D,'js',f+'.js'),'utf8'),ctx);
G.Sfx={slash:noop,magic:noop};
function fixture(){
 const h=Object.assign(Object.create(G.Hero.prototype),{state:'idle',char:{key:'kael',voice:{}},rig:{},z:0,vz:0,x:300,y:590,baseH:260,weaponGlow:{},obj:{},facing:1,hurtT:0,hp:1000,mp:100,atk:100});
 const boss={alive:true,x:475,y:590,hp:10000,takeDamage(n){this.hp-=n;}};
 const game=Object.assign(Object.create(G.Game.prototype),{kael:h,phase:'boss',time:0,paused:false,boss,enemies:[],cooldowns:{skill1:0,skill2:0},skillMax:{},stats:{damage:0,maxCombo:0},combo:0,comboStep:0,heroChar:{skill:{name:'성문의 참격',kind:'cleave',cd:7,mp:25},colors:{slash:1},voice:{}},fx:new Proxy({}, {get:()=>noop}),scene:{contactPush:noop},timers:[],_faceForAttack:noop,_remasterCue:()=>true,_feel:noop,showPrompt:noop,flashImpact:noop});
 h.game=game;game.enableDuelLab();return game;
}
const x=fixture();x.queueKaelSkill('gate_collapse');x._kaelFinisherPoll();
assert.equal(x.kael.state,'ult');
x._tryAttack();
assert.equal(x.kael.state,'ult');
{
  x.kael.state='idle'; // Simulates interrupted visual state while the timer still owns the attack.
  x._tryAttack(); assert.equal(x.kael.state,'idle');
  assert.equal(x.useSkill1(),false);
  assert.equal(x._duelStart(G.DuelSkills.silver_rush,0,0),false);
  assert.equal(x.queueKaelSkill('silver_rush'),true);
  x._duelAdvance(1/60,0,0); assert.equal(x.duelLab.active,null);
 }
 const hp=x.boss.hp;
assert.ok(x.timers.some(a=>Math.abs(a.t-32/60)<1e-7));
x.timers.find(a=>Math.abs(a.t-32/60)<1e-7).fn();
assert.equal(hp-x.boss.hp,1400,'the stored X timer still deals damage');
const k=fixture();assert.equal(k.useSkill1(),true);assert.equal(k.kaelSkillActive,3);
k.kael.state='idle';k.time=.62;
assert.equal(k.queueKaelSkill('silver_rush'),true);
assert.equal(k._duelStart(G.DuelSkills.silver_rush,0,0),false);
assert.equal(!!k.duelLab.active&&k.kaelSkillActive>0,false);
{ k._tryAttack();assert.equal(k.kael.state,'idle');assert.equal(k._gateNova(k.kael,G.TrialGateCollapse),false); }
const q=fixture();q.queueKaelSkill('silver_rush');q.queueKaelSkill('iron_wedge');assert.equal(q.duelLab.queue.id,'silver_rush');
console.log('PASS: Kael finisher and delayed impact cannot be overlapped by J or a second skill, K excludes concurrent offense, and the first queued input is retained.');

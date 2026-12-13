const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[2]||path.join(__dirname,'..');
const G={};const ctx=vm.createContext({G,window:{G},document:{},PIXI:{},console});
for(const file of ['util','audio','actors','battle','kael-controls'])
 vm.runInContext(fs.readFileSync(path.join(root,'js',file+'.js'),'utf8'),ctx,{filename:file});
const noop=()=>{};
function setup(changes={},phase='boss'){
 const boss={x:645,y:600,alive:true,state:'idle',stagger:0};
 const h={x:500,y:600,z:0,vz:0,facing:1,rig:{},hp:500,mp:80,char:{key:'kael'},hurtT:0,state:'idle',weaponGlow:{},...changes};
 const moves=[];
 h.move=(vx,vy)=>moves.push({vx,vy});
 const game=Object.assign(Object.create(G.Game.prototype),{boss:phase==='boss'?boss:null,enemies:phase==='wave'?[boss]:[],kael:h,time:5,phase,comboStep:1,comboWindow:.5,
  cooldowns:{skill1:0,skill2:0},atkCD:0,fx:new Proxy({}, {get:()=>noop}),showPrompt:noop,_remasterCue:noop,useSkill1:()=>true,useSkill2:()=>true});
 game.enableDuelLab();
 return {game,h,boss,moves};
}
const cases=[
 ['silver_rush',{},.9,0,false],
 ['iron_wedge',{},-.9,0,false],
 ['crescent_cast',{},0,-.9,false],
 ['return_moon',{},0,.9,false],
 ['cross_step',{},.8,-.8,false],
 ['sky_split',{z:28,vz:200},0,0,false],
 ['falling_star',{z:28,vz:-200},0,0,false],
 ['wheel_impact',{z:28},-.9,0,false],
 ['gate_answer',{_guard:true,_profileWindow:{id:'gate_riposte',till:6}},0,0,false],
 ['afterimage_turn',{state:'dodge',_profileWindow:{id:'low_tide',till:6}},0,0,false],
 ['chain_lock',{_guard:true},0,0,false],
 ['fault_seal',{_guard:true},.9,0,false],
 ['dawn_break',{_guard:true},0,.9,false],
 ['gate_collapse',{_guard:true},0,0,true],
];
for(const [id,st,mx,my,jump] of cases){
 const {game,h}=setup(st);
 assert.equal(game._tryKaelCombination(mx,my,jump),true,id);
 assert.equal(game.duelLab.queue.id,id);
 assert.equal(game.duelLab.queue.aim,1,'forward towards target for '+id);
 assert.equal(h._guard||false,false);
 if (id!=='gate_collapse'){
  game._duelAdvance(0,mx,my);
  assert.equal(game.duelLab.active?.s.id,id,'observable action started');
  assert.equal(h.state,'duelSkill');
  assert.ok(h.z >= 0);
 }
}
for(const [mx,my] of [[-.9,0],[.8,-.8]]){
 const {game,h}=setup({_guard:true});
 let applied=0;game.useSkill1=()=>{applied=1;return true;};game.useSkill2=()=>{applied=2;return true;};
 assert.ok(game._tryKaelCombination(mx,my,false));assert.equal(applied,my?2:1);assert.equal(h._guardComboConsumed,true);
}
{
 const {game}=setup();assert.equal(game._tryKaelCombination(0,0,false),false,'normal three strikes untouched');
 game.comboStep=0;assert.equal(game._tryKaelCombination(.9,0,false),false,'holding forward alone does not consume neutral opener');
}
{
 const {game}=setup({},'wave');assert.equal(game._tryKaelCombination(-.9,0,false),false,'boss-only chain never eats wave attack');
 assert.equal(game._tryKaelCombination(.9,0,false),true);
}
{
 const {game,h,boss,moves}=setup();h.x=1040;boss.x=865;
 for(let i=0;i<3;i++){game.time=5+3*i;assert.ok(game._autoBossBeat(game._autoTarget()));game._autoMove(1/60);}
 assert.ok(moves.every(x=>x.vx<=0),'right-wall feints do not push outward');
 assert.ok(moves.some(x=>x.vy!==0),'depth movement is not collapsed into wall-facing swings');
 boss.state='windup';const t=game._autoTarget();
 assert.equal(game._autoBossBeat(t),false,'telegraph remains eligible for original evasion');
}
assert.deepEqual(Object.keys(G.KaelSkillForKey),['x']);
console.log('PASS: fourteen named actions started via shared input chains, former two direct skills preserved as guard chains, no palette/1–0 casts, base combo remains, native follow-through, boss spacing does not drive into wall.');

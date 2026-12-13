const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const G={};const env=vm.createContext({G,PIXI:{},window:{},document:{},console});
for(const file of ['util','actors','battle','hud'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..','js',file+'.js'),'utf8'),env,{filename:file});
function at(x,f,enemy) {
 const attacks=[], moves=[];
 const h={x,y:600,z:0,vx:0,state:'move',facing:f,char:{key:'kael'},mp:0,hp:100,hpMax:100,
    move(vx,vy,dt){moves.push([vx,vy]); this.x=G.clamp(this.x+vx*dt,120,1040); this.y=G.clamp(this.y+vy*dt,492,664);}};
 const g=Object.assign(Object.create(G.Game.prototype),{kael:h,enemies:enemy,boss:null,comboStep:0,atkCD:0,time:5,coopState:()=>({ready:false}),cooldowns:{skill1:10,skill2:10},autoMode:'full',
  _tryAttack(buf,target){this._faceForAttack(target);attacks.push([h.facing,target]);}});
 return {g,h,attacks,moves};
}
for(const [wall,facing] of [[1040,1],[120,-1]]) {
 const inner={x:wall-facing*177,y:600,alive:true}, offLane={x:wall+facing*30,y:504,alive:true};
 const {g,h,attacks,moves}=at(wall,facing,[offLane,inner]);
 g._autoAI(1/60); assert.equal(attacks.length,1);assert.equal(attacks[0][0],-facing);assert.equal(attacks[0][1],inner);
 g.enemies=[offLane];h.facing=facing;
 for(let i=0;i<29;i++){g._autoAI(1/60);g._autoMove(1/60);}
 assert.equal(attacks.length,1,'no cuts while target depth is out of range');
 assert.ok(moves.some(([vx,vy])=>vx===0 && vy<0),'align depth without driving further into wall');
 g.enemies=[];g._autoAI(1/60);g._autoMove(1/60);
 assert.equal(attacks.length,1);assert.deepEqual(moves.at(-1),[0,0]);
}
const boss={x:700,y:557,alive:true};
const {g,attacks}=at(280,-1,[]);
g.boss=boss;g._autoAI(1/60);assert.equal(attacks[0][1],boss);assert.equal(attacks[0][0],1);
const h=Object.assign(Object.create(G.Hud.prototype),{hold:{left:3,right:5},joy:{active:true,id:3,vx:1,vy:-1,bx:0,by:0},_drawJoystick(){}});
h.releaseMovement();assert.equal(h.joy.vx,0);assert.equal(h.joy.vy,0);assert.equal(h.joy.id,null);assert.equal(h.hold.left,null);
console.log('PASS: both walls, depth alignment, no-target idle, boss contact selection, lost touch reset');

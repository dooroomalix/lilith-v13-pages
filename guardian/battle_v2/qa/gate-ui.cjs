/* Headless draw-state regression test, using the production Hud prototype. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..'), G={};
const env=vm.createContext({G,PIXI:{},window:{},document:{},performance:{now:()=>500},console});
for(const file of ['util','assets','hud'])vm.runInContext(fs.readFileSync(path.join(root,'js',file+'.js'),'utf8'),env,{filename:file});
const gui=['Attack','AttackPressed','Dodge','DodgePressed','DodgeCool','Jump','JumpPressed'];
for(const name of ['attack-ready','attack-pressed','dodge-ready','dodge-pressed','dodge-cooldown','jump-ready','jump-pressed','parry-ready','parry-pressed']){
  const svg=fs.readFileSync(path.join(root,'assets/ui/gateui-b',name+'.svg'),'utf8');
  assert.match(svg,/^<svg\s/);
  assert(!/<!|<\?|\bhref\s*=|\bon[a-z]+\s*=|url\(\s*[^#]/i.test(svg));
}
gui.forEach(key=>G.Assets.tex['uiGate'+key]={name:key,width:256,height:256});
for(const key of ['MoveLeftNormal','MoveLeftPressed','MoveRightNormal','MoveRightPressed']) G.Assets.tex['ui'+key]={name:key};
const keys=['attack','skill1','skill2','dodge','jump','potion','auto','coop','mute','judge','moveLeft','moveRight'];
const gfx=(fn=()=>{})=>{let p;p=new Proxy({}, {get(_,k){return (...args)=>{fn(k,args);return p;}}});return p;};
const calls={};const h=Object.assign(Object.create(G.Hud.prototype),{
  game:{kael:{char:{key:'kael'},dodgeCD:0},keys:{},cooldowns:{skill1:0,skill2:0}},
  buttons:Object.fromEntries(keys.map((k,i)=>[k,{x:i*100,y:10,r:40,w:80,h:40,press:0}])),
  gBtn:Object.fromEntries(keys.map(k=>[k,{visible:true,scale:{x:1},x:0,y:0}])),
  artBtns:Object.fromEntries(['attack','dodge','jump','moveLeft','moveRight'].map(k=>[k,{sprite:{},size:100,pulse:0}])),
  btnGfx:Object.fromEntries(keys.map(k=>[k,gfx(fn=>(calls[k]??=[]).push(fn))])),
  btnFxGfx:Object.fromEntries(keys.map(k=>[k,gfx()])), autoModeText:{},
  _textCache:{},dodgeMark:{texture:{width:4,height:5}},
  _text(k){return this._textCache[k]??=({anchor:{set(){}},position:{set(){}},style:{},visible:true});},
});
const tex=key=>h.artBtns[key].sprite.texture.name;
h._drawButtons();assert.equal(tex('attack'),'Attack');assert.equal(tex('jump'),'Jump');assert.equal(tex('dodge'),'Dodge');
for(const k of ['attack','jump','dodge'])assert.deepEqual(calls[k],['clear'],k+' art must not have blue fallback painted on top');
assert(!h.gBtn.skill1.visible&&!h.gBtn.skill2.visible);
assert(!h._hitCircle('skill1',100,10,0)&&!h._hitCircle('skill2',200,10,0));
h.buttons.attack.press=h.buttons.jump.press=h.buttons.dodge.press=.15;
h.game.keys.d=true;
h._drawButtons();assert.equal(tex('attack'),'AttackPressed');assert.equal(tex('jump'),'JumpPressed');
assert.equal(tex('dodge'),'DodgePressed');assert.equal(tex('moveRight'),'MoveRightPressed');
h.game.kael.dodgeCD=1.5;h._drawButtons();assert.equal(tex('dodge'),'DodgeCool');assert(h.dodgeMark.visible);
h.game.kael.char.key='ria';h._drawButtons();assert(h.gBtn.skill1.visible&&h.gBtn.skill2.visible);assert(h._hitCircle('skill1',100,10,0));
for(const k of gui)delete G.Assets.tex['uiGate'+k];
h._drawButtons();assert(calls.attack.includes('poly'));assert(calls.dodge.includes('poly'));assert(h._textCache.jumpGlyph.visible);
G.Assets.tex.uiGateJump={name:'Jump'};h.buttons.jump.press=0;h._drawButtons();assert(!h._textCache.jumpGlyph.visible);
console.log('PASS: GateUI textures and cooldown, fallback layers, movement art, Kael-only skill hit-zone removal');

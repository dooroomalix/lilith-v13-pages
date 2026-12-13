const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const home=path.join(__dirname,'..');
const js=fs.readFileSync(path.join(home,'js','opening-teaser.js'),'utf8');
const main=fs.readFileSync(path.join(home,'js','main.js'),'utf8');
assert.ok(main.indexOf('await G.Assets.load')<main.indexOf('G.mountOpeningTeaser(()'));
assert.ok(main.indexOf('new G.Game(app)')<main.indexOf('G.mountOpeningTeaser(()'));
assert.ok(main.includes('if (game.introC) game._dismissIntro()'));
assert.ok(main.includes("get('entry')==='after-teaser'"));
assert.ok(main.includes('!capture && !fromTeaser && typeof G.mountOpeningTeaser'));
class El {
 constructor(){this.events={};this.hidden=true;this.attrs={};this.classList={add:()=>{}};}
 addEventListener(k,fn){(this.events[k]??=[]).push(fn)}
 removeEventListener(k,fn){this.events[k]=(this.events[k]||[]).filter(x=>x!==fn)}
 fire(k,extra={}){for(const f of [...this.events[k]||[]])f({preventDefault(){},stopPropagation(){},stopImmediatePropagation(){},...extra})}
 focus(){}
 setAttribute(k,x){this.attrs[k]=x}
 removeAttribute(k){this[k]=undefined}
}
async function test(reject=false){
 const doc=new El(),ids=Object.fromEntries(['opening-teaser','opening-film','opening-enter','opening-audio','opening-status'].map(x=>[x,new El()]));
 doc.getElementById=x=>ids[x];const v=ids['opening-film'],root=ids['opening-teaser'],a=ids['opening-audio'],b=ids['opening-enter'];
 v.pause=()=>{v.paused=true};v.load=()=>{};
 v.play=()=>reject?Promise.reject(Error('unsupported')):Promise.resolve();
 let entered=0, next=0; const timeouts=new Map();
 const G={};
 vm.runInNewContext(js,{G,document:doc,setTimeout:f=>{timeouts.set(++next,f);return next;},clearTimeout:x=>timeouts.delete(x)});
 G.mountOpeningTeaser(()=>entered++);
 assert.equal(root.hidden,false);assert.equal(v.muted,true);assert.equal(entered,0);assert.match(v.src,/opening\.mp4/);
 await new Promise(r=>setImmediate(r));
 if(reject){
  assert.match(ids['opening-status'].textContent,/재생하지 못했어요/);
 }else{
  v.fire('playing');a.fire('click');assert.equal(v.muted,false);
  assert.equal(entered,0);v.ended=true;v.currentTime=10;v.fire('ended');
  assert.equal(a.hidden,false);a.fire('click');assert.equal(v.currentTime,0);assert.equal(v.muted,false);
  assert.equal(entered,0,'ending waits for touch');
 }
 root.fire('click');
 b.fire('click');
 assert.equal(entered,1,'single lobby entry even if taps repeat');assert.equal(v.paused,true);
 for(const f of timeouts.values())f();
 assert.equal(root.hidden,true);
}
(async()=>{await test();await test(true);console.log('PASS: loader first, muted playback, independent BGM, stays after ending, tap enters the existing lobby once, media error still permits entry.');})().catch(e=>{console.error(e);process.exit(1)})

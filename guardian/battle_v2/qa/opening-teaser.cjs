const a=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),p=require('node:path');
const home=p.join(__dirname,'..'),read=(x)=>fs.readFileSync(p.join(home,x),'utf8');
const js=read('js/opening-teaser.js'), main=read('js/main.js');
// The retired teaser remains testable in isolation and must not be mounted by the main page.
class El extends EventTarget{constructor(){super();this.hidden=true;this.classList={add(){}};}focus(){}setAttribute(){}removeAttribute(){}}
async function test(block){
 const root=new El(),video=new El(),doc=new El(),G={};let entered=0,tasks=[];
 doc.getElementById=(k)=>({'opening-teaser':root,'opening-film':video})[k];
 const attempts=[];
 video.play=()=>{attempts.push(video.muted);return block&&!video.muted?Promise.reject(Error('policy')):Promise.resolve()};
 video.pause=()=>{video.paused=true};video.load=()=>{};
 vm.runInNewContext(js,{G,document:doc,setTimeout:f=>tasks.push(f)});
 G.mountOpeningTeaser(()=>entered++);
 await new Promise(r=>setImmediate(r));
 a.deepEqual(attempts,block?[false,true]:[false]);
 video.dispatchEvent(new Event('ended'));a.equal(entered,0);
 root.dispatchEvent(new Event('click'));root.dispatchEvent(new Event('click'));
 a.equal(entered,1);a.equal(video.paused,true);
 tasks.forEach(f=>f());a.equal(root.hidden,true);
}
(async()=>{await test(false);await test(true);console.log('PASS: dormant teaser helper, audible-auto attempt or muted fallback, one tap enters lobby');})().catch(e=>{console.error(e);process.exitCode=1});

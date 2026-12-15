const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const html = read('index.html');
const main = read('js/main.js');
assert.doesNotMatch(html, /id="(?:loading|loadbar|opening-teaser|opening-film)"|opening-teaser\.(?:css|js)|<video/i);
assert.doesNotMatch(main, /mountOpeningTeaser|\.mp4|loadbar/);
assert.match(read('js/battle.js'), /if \(!skipStartupIntro\) this\._buildIntro\(\)/);
async function simulate({ failure, search = '', embedded = false } = {}) {
  const log = [], listeners = new Map(), ticker = [];
  const canvas = { style:{}, addEventListener(){}, getBoundingClientRect(){ return {left:0,top:0,width:1280,height:720}; } };
  const err = { style:{} };
  const document = {
    getElementById(id) { return {err,game:canvas}[id]; },
    referrer:embedded?'https://prior.chatgpt.site/':'',
    addEventListener(){}
  };
  const Sfx = {resume(){}, _loadBgm(){ log.push('bgm'); }};
  const G = {
    W:1280,H:720,VIEW:{}, Sfx,
    Assets:{async load(){log.push('required assets');if(failure==='asset')throw Error('unavailable')},loadLazy(){log.push('lazy');}},
    Rigs:{async loadMeta(){log.push('rig')}},
    installKaelControls(){return {sync(){}}},
    Game:class {
      constructor(app, options){assert.equal(options.skipStartupIntro,true);log.push('constructor');this.keys={};}
      enterLobby(){this.phase='lobby'; this.lobby={chosen(){return {key:'kael',skin:'base'}}};log.push('lobby');}
      deployFromLobby(key,skin){this.phase='wave';log.push(key+':'+skin);}
    },
  };
  const window = {innerWidth:1280,innerHeight:720,addEventListener(key,fn){listeners.set(key,fn)}};
  const location={origin:'https://example.test',search};
  window.parent=embedded?{location:{origin:'https://prior.chatgpt.site'},postMessage(msg,origin){log.push(msg.state+'@'+origin)}}:window;
  const Application = class {
    constructor(){this.ticker={add(f){ticker.push(f)},stop(){}};}
    async init(){if(failure==='graphics')throw Error('WebGL unavailable');log.push('graphics');}
  };
  const pending=[];
  vm.runInNewContext(main,{window,document,location,URL,URLSearchParams,G,PIXI:{Application},setTimeout(f){pending.push(f)}});
  await new Promise(resolve=>setImmediate(resolve));
  return {window,log,listeners,err,Sfx,ticker,pending};
}
(async()=>{
  for(const opt of [{},{search:'?capture=1'},{search:'?entry=after-teaser'}]){
    const x=await simulate(opt);
    assert.deepEqual(x.log,['graphics','required assets','rig','constructor','lobby']);
    assert.equal(x.window.__GAME.phase,'lobby');
    assert.equal(x.window.__errors.length,0);
    assert.equal(x.pending.length,1);
    x.pending[0]();assert.equal(x.log.at(-1),'lazy');
    x.listeners.get('keydown')({key:'Enter',repeat:false});
    assert.equal(x.window.__GAME.phase,'wave');assert.equal(x.log.at(-1),'kael:base');
  }
  for(const opt of [{failure:'graphics'},{failure:'asset'}]){
    const x=await simulate(opt);
    assert.equal(x.window.__GAME,undefined);
    assert.match(x.err.textContent,opt.failure==='graphics'?/boot: WebGL unavailable/:/asset load: unavailable/);
    assert.equal(x.err.style.display,'block');
  }
  const wrapper=await simulate({search:'?entry=after-teaser&introFlow=1',embedded:true});
  assert.equal(wrapper.window.__GAME.phase,'lobby');
  assert.equal(wrapper.Sfx._bgmScheduled,true);
  assert.equal(wrapper.log.at(-1),'lobby-ready@https://prior.chatgpt.site');
  console.log('PASS: direct lobby after assets, opt-in legacy signal, explicit sortie only, deferred assets, graphics/asset failure');
})().catch(e=>{console.error(e);process.exitCode=1});

/* 기존 HUD에 카엘 입력만 연결한다. 전투 화면·캐릭터·기존 버튼은 바꾸지 않는다. */
(function () {
  // X remains an optional keyboard alias. Touch and keyboard otherwise share the same input chains.
  G.KaelSkillForKey = Object.freeze(Object.assign(Object.create(null),{x:'gate_collapse'}));
  G.kaelComboSelection = ({counter,air,down,back,direction,guard,jump,chain}) => {
    if (counter) return counter;
    if (guard) return jump ? 'gate_collapse' : direction === 'back' ? 'legacy_skill1' : direction === 'diagonal' ? 'legacy_skill2' : down ? 'dawn_break' : direction ? 'fault_seal' : 'chain_lock';
    if (air) return back ? 'wheel_impact' : down ? 'falling_star' : 'sky_split';
    if (!chain) return null;
    return direction === 'diagonal' ? 'cross_step' : direction === 'high' ? 'crescent_cast'
      : direction === 'low' ? 'return_moon' : direction === 'forward' ? 'silver_rush'
      : direction === 'back' ? 'iron_wedge' : null;
  };
  G.installKaelControls = function(game) {
    const wrap=document.createElement('div');
    wrap.className='kael-controls'; wrap.hidden=true;
    wrap.setAttribute('aria-label','카엘 방어와 보스 기술');
    const hold=document.createElement('button'); hold.type='button';hold.textContent='막기';hold.title='누르고 막기 · 적중 직전 누르면 패링 (F)';
    hold.className='kael-guard';
    hold.setAttribute('aria-pressed','false');
    wrap.append(hold);
    document.body.append(wrap);
    let guardId=null;
    function setGuard(on){game.touchGuard=on;hold.setAttribute('aria-pressed',String(on));}
    function release(){guardId=null;setGuard(false);}
    hold.addEventListener('pointerdown',e=>{
      if(guardId!==null||e.button!==0)return;
      e.preventDefault();G.Sfx.resume('pointer');guardId=e.pointerId;
      hold.setPointerCapture?.(e.pointerId);
      setGuard(true);
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']) hold.addEventListener(type,e=>{if(guardId===e.pointerId)release();});
    hold.addEventListener('keydown',e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();e.stopPropagation();if(!e.repeat)setGuard(true);}});
    hold.addEventListener('keyup',e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();e.stopPropagation();release();}});
    hold.addEventListener('blur',release);
    return {release,sync(){
      const h=game.kael;
      const available=!game.paused && h?.char?.key==='kael' && h.hp>0 && (game.phase==='boss'||game.phase==='wave');
      wrap.hidden=!available;
      if(available){
        const c=document.getElementById('game');
        const b=game.hud?.buttons?.skill1, t=game.hud?.L?.btn?.skill1;
        if(c&&b&&t){
          const r=c.getBoundingClientRect();
          const x=Math.round(r.left+(t.x+b.x*t.s)*r.width/G.VIEW.w);
          const y=Math.round(Math.min(r.bottom-24,r.top+(t.y+b.y*t.s)*r.height/G.VIEW.h+(game.hud.mode==='landscape'?11:0)));
          const layout=x+':'+y;
          if(wrap.dataset.layout!==layout){wrap.style.left=x+'px';wrap.style.top=y+'px';wrap.dataset.layout=layout;}
        }
      }
      if(!available&&guardId!==null)release();
    }};
  };
})();

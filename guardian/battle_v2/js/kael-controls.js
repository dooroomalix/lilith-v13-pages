/* 기존 HUD에 카엘 입력만 연결한다. 전투 화면·캐릭터·기존 버튼은 바꾸지 않는다. */
(function () {
  G.KaelSkillForKey = Object.freeze(Object.assign(Object.create(null),
    Object.fromEntries(Object.values(G.DuelSkills).map(s => [s.key, s.id])),
    {x: 'gate_collapse'}));
  G.installKaelControls = function(game) {
    const wrap=document.createElement('div');
    wrap.className='kael-controls'; wrap.hidden=true;
    wrap.setAttribute('aria-label','카엘 방어와 보스 기술');
    const hold=document.createElement('button'); hold.type='button';hold.textContent='막기';hold.title='누르고 막기 · 적중 직전 누르면 패링 (F)';
    hold.setAttribute('aria-pressed','false');
    const show=document.createElement('button');show.type='button';show.textContent='카엘 기술';show.setAttribute('aria-expanded','false');
    const panel=document.createElement('div');panel.className='kael-skill-list';panel.hidden=true;
    wrap.append(hold,show,panel);
    document.body.append(wrap);
    let guardId=null;
    function setGuard(on){game.touchGuard=on;hold.setAttribute('aria-pressed',String(on));}
    function release(){guardId=null;setGuard(false);}
    function open(on){panel.hidden=!on;show.setAttribute('aria-expanded',String(on));}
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
    show.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter')e.stopPropagation();});
    show.addEventListener('click',()=>{G.Sfx.resume('pointer');open(panel.hidden);});
    const cards=new Map();
    for(const s of [...Object.values(G.DuelSkills),{id:'gate_collapse',key:'X',name:'성문 붕괴',trigger:'finisher'}]){
      const b=document.createElement('button');b.type='button';b.textContent=s.name;
      b.title=s.trigger==='parry'?'패링 직후':s.trigger==='perfect_dodge'?'완벽 회피 직후':s.trigger==='finisher'?'궁극기와 재사용 대기 공유':s.key.toUpperCase();
      b.addEventListener('keydown',e=>{if(e.key===' '||e.key==='Enter')e.stopPropagation();});
      b.addEventListener('click',()=>{G.Sfx.resume('pointer');if(game.queueKaelSkill(s.id))open(false);});
      panel.append(b);cards.set(s.id,b);
    }
    return {release,sync(){
      const h=game.kael;
      const neutral=!game.paused&&h?.char?.key==='kael'&&h.hp>0;
      const boss=neutral&&game.phase==='boss';
      const available=neutral&&(boss||game.phase==='wave');
      if(wrap.hidden===available)wrap.hidden=!available;
      if(!available&&guardId!==null)release();
      show.hidden=!available;
      if(!available&&!panel.hidden)open(false);
      if(!panel.hidden){
        for(const [id,b] of cards) b.hidden=!boss&&!G.KaelWaveSkills.includes(id);
      }
      if(!panel.hidden){
        const w=h._profileWindow;
        const can=id=>w?.id===id&&w.till>=game.time;
        cards.get('gate_answer').disabled=!can('gate_riposte');
        cards.get('afterimage_turn').disabled=!can('low_tide');
        cards.get('gate_collapse').disabled=game.cooldowns.skill2>0||h.mp<40;
      }
    }};
  };
})();

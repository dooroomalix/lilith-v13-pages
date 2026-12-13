/* Existing public game: loaded -> clean cinematic -> one tap -> existing lobby. */
(function () {
  G.mountOpeningTeaser = function (onEnter) {
    const root=document.getElementById('opening-teaser');
    const video=document.getElementById('opening-film');
    if (!root || !video) { onEnter(); return; }
    let leaving=false;
    function finish(e) {
      if (leaving) return;
      if (e) { e.preventDefault(); e.stopImmediatePropagation(); }
      leaving=true;
      document.removeEventListener('keydown',onKey,true);
      video.pause();
      root.classList.add('opening-exit');
      root.setAttribute('aria-hidden','true');
      root.inert=true;
      try { onEnter(); }
      finally { setTimeout(()=>{video.removeAttribute('src');video.load();root.hidden=true;},240); }
    }
    function onKey(e) {
      if (!e.repeat && ['Enter',' ','Escape'].includes(e.key)) finish(e);
    }
    function startMuted() {
      if (leaving) return;
      video.muted=true;
      try { Promise.resolve(video.play()).catch(()=>{}); } catch (_) {}
    }
    root.hidden=false;
    root.addEventListener('click',finish);
    root.focus({preventScroll:true});
    document.addEventListener('keydown',onKey,true);
    video.src='media/opening.mp4?v=737';
    video.muted=false;
    try { Promise.resolve(video.play()).catch(startMuted); } catch (_) { startMuted(); }
  };
})();

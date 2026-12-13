/* First visit/reload: loading -> teaser -> user's gesture -> existing lobby. */
(function () {
  G.mountOpeningTeaser = function (onEnter) {
    const root = document.getElementById('opening-teaser');
    const video = document.getElementById('opening-film');
    const enter = document.getElementById('opening-enter');
    const audio = document.getElementById('opening-audio');
    const status = document.getElementById('opening-status');
    if (!root || !video || !enter || !audio || !status) { onEnter(); return; }

    let leaving = false, timer;
    const stopLoading = () => clearTimeout(timer);
    function unavailable() {
      if (leaving) return;
      stopLoading();
      audio.hidden = true;
      status.textContent = '영상을 재생하지 못했어요. 화면을 터치하면 게임으로 들어갈 수 있어요.';
    }
    function finish(e) {
      if (leaving) return;
      if (e) { e.preventDefault(); e.stopPropagation(); }
      leaving = true;
      stopLoading();
      document.removeEventListener('keydown', onKey, true);
      video.pause();
      root.classList.add('opening-exit');
      root.setAttribute('aria-hidden', 'true');
      root.inert = true;
      try { onEnter(); }
      finally {
        setTimeout(() => {
          video.removeAttribute('src');
          video.load();
          root.hidden = true;
        }, 240);
      }
    }
    function onKey(e) {
      if (e.repeat) return;
      if ((e.key==='Enter'||e.key===' ') && e.target===audio) return;
      if (!['Enter', ' ', 'Escape'].includes(e.key)) return;
      e.stopImmediatePropagation();
      finish(e);
    }
    function audioLabel() {
      audio.textContent = video.ended ? 'BGM 켜고 다시 보기' : video.muted ? 'BGM 켜고 처음부터' : 'BGM 끄기';
      audio.setAttribute('aria-pressed', String(!video.muted));
    }
    root.hidden = false;
    audio.hidden = false;
    video.muted = true;
    audioLabel();
    root.addEventListener('click', finish);
    enter.addEventListener('click', finish);
    audio.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (leaving) return;
      const replay=video.ended || video.muted;
      video.muted=!replay;
      if (replay) {
        try { video.currentTime=0; } catch(_) {}
        video.play()?.catch(unavailable);
      }
      audioLabel();
    });
    enter.focus({ preventScroll: true });
    document.addEventListener('keydown', onKey, true);
    video.addEventListener('playing', () => {
      if (leaving) return;
      stopLoading(); audio.hidden=false;
      status.textContent='화면을 터치하면 본편으로 넘어가요.';
    });
    video.addEventListener('ended', () => {
      if (leaving) return;
      stopLoading();
      status.textContent='화면을 터치해 카엘의 이야기를 시작하세요.';
      audio.hidden=false; audioLabel();
    });
    video.addEventListener('error', unavailable);
    status.textContent='화면을 터치하면 바로 본편으로 넘어가요.';
    timer=setTimeout(unavailable,7000);
    video.src='media/opening.mp4?v=737';
    try { video.play()?.catch(unavailable); } catch (_) { unavailable(); }
  };
})();

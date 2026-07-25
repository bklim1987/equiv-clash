
    (function () {
      if (new URLSearchParams(location.search).get('mode') !== 'tournament') return;
      document.documentElement.classList.add('tournament-launch');
    })();

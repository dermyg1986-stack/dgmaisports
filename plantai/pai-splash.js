// PAI Splash Screen — isolated file, cannot crash main JS
(function() {
  'use strict';

  // Not for crawlers, headless browsers or the in-app webview of search tools
  try {
    if (navigator.webdriver || /bot|crawl|spider|slurp|bingpreview|lighthouse|headless|google-inspectiontool|chrome-lighthouse|gptbot|claudebot|perplexity|facebookexternalhit/i.test(navigator.userAgent)) return;
  } catch(e) {}

  // Only show once per session
  try {
    if (sessionStorage.getItem('pai_splash_v4')) return;
    sessionStorage.setItem('pai_splash_v4', '1');
  } catch(e) { return; }

  // Build splash DOM
  var style = document.createElement('style');
  style.textContent = [
    '#pais{position:fixed;top:0;left:0;width:100%;height:100%;z-index:99999;',
    'background:#0b0f17;display:flex;align-items:center;justify-content:center;',
    'flex-direction:column;transition:opacity .8s ease;}',
    '#pais.out{opacity:0;pointer-events:none;}',
    '#pais.off{display:none;}',
    '#pais img{width:min(540px,80vw);height:auto;opacity:0;',
    'filter:drop-shadow(0 0 30px rgba(232,41,59,.3));',
    'transition:opacity .6s ease .1s,transform .6s ease .1s;transform:scale(.96);}',
    '#pais.go img{opacity:1;transform:scale(1);}',
    '#pais-bar{width:min(280px,45vw);height:1px;background:rgba(255,255,255,.08);',
    'border-radius:1px;margin-top:36px;overflow:hidden;opacity:0;',
    'transition:opacity .3s ease .4s;}',
    '#pais.go #pais-bar{opacity:1;}',
    '#pais-fill{height:100%;width:0;background:#e8293b;border-radius:1px;',
    'box-shadow:0 0 8px rgba(232,41,59,.8);transition:width 1.6s ease .5s;}',
    '#pais.go #pais-fill{width:100%;}',
    '#pais-skip{position:fixed;bottom:24px;right:24px;',
    'background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);',
    'border-radius:5px;padding:7px 16px;color:rgba(255,255,255,.4);',
    'font-size:11px;font-weight:600;letter-spacing:1px;text-transform:uppercase;',
    'cursor:pointer;font-family:inherit;opacity:0;transition:opacity .3s ease 1s,',
    'background .2s,color .2s;}',
    '#pais.go #pais-skip{opacity:1;}',
    '#pais-skip:hover{background:rgba(232,41,59,.18);color:#fff;}'
  ].join('');
  document.head.appendChild(style);

  var wrap = document.createElement('div');
  wrap.id = 'pais';

  var img = document.createElement('img');
  img.src = '/pai-logo.png';
  img.alt = 'PlantAI';
  img.width = 1920;
  img.height = 808;

  var bar = document.createElement('div');
  bar.id = 'pais-bar';
  var fill = document.createElement('div');
  fill.id = 'pais-fill';
  bar.appendChild(fill);

  var skip = document.createElement('button');
  skip.id = 'pais-skip';
  skip.type = 'button';
  skip.textContent = 'Skip ›';

  wrap.appendChild(img);
  wrap.appendChild(bar);
  wrap.appendChild(skip);
  document.body.appendChild(wrap);

  function dismiss() {
    wrap.classList.add('out');
    setTimeout(function() { wrap.classList.add('off'); }, 850);
  }

  skip.addEventListener('click', dismiss);

  // Trigger animations
  requestAnimationFrame(function() {
    requestAnimationFrame(function() {
      wrap.classList.add('go');
    });
  });

  // Auto dismiss after 2.8s
  setTimeout(dismiss, 2800);

  // Safety net — force remove at 5s no matter what
  setTimeout(function() {
    wrap.classList.add('off');
    wrap.style.display = 'none';
  }, 5000);

  // Tap to dismiss after 1s
  setTimeout(function() {
    wrap.addEventListener('click', dismiss);
  }, 1000);

})();

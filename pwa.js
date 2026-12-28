/* =========================================================================
   Install the MMS as an app on a PC or phone.
   Loaded in <head>, because the browser may offer the installation before the
   rest of the page has loaded. Nothing else in the MMS depends on this file.
   Buttons anywhere: data-pwa="install" or data-pwa="reload".
   ========================================================================= */
(function () {
  'use strict';
  if (window.MMSPWA) return;
  let offer = null;
  const ua = navigator.userAgent;
  const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  window.addEventListener('beforeinstallprompt', e => { offer = e; });   /* the browser's own bar still shows as well */
  window.addEventListener('appinstalled', () => { offer = null; });

  function steps() {
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
    if (/FBAN|FBAV|Instagram|Messenger|; wv\)/.test(ua)) return ['Open it in your browser first', ['Open the menu of this window and choose <b>Open in browser</b>.', 'Then press <b>Install app</b> again.']];
    if (ios) return ['Install on iPhone or iPad', ['Press the <b>Share</b> button: the square with an arrow pointing up.', 'Choose <b>Add to Home Screen</b>.', 'Press <b>Add</b>. The AR icon is now on your home screen.']];
    if (android) return ['Install on Android', ['Open the browser menu <b>⋮</b>.', 'Choose <b>Install app</b> or <b>Add to Home screen</b>.', 'Press <b>Install</b>.']];
    if (/Firefox\//.test(ua)) return ['Install on a PC', ['Open the MMS in <b>Google Chrome</b> or <b>Microsoft Edge</b>.', 'Press <b>Install app</b> there.']];
    if (/Macintosh/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return ['Install on a Mac', ['In the Safari menu bar choose <b>File</b>.', 'Choose <b>Add to Dock</b> and press <b>Add</b>.']];
    if (/Edg\//.test(ua)) return ['Install on a PC', ['Open the Edge menu <b>…</b> and choose <b>Apps</b>.', 'Choose <b>Install this site as an app</b>.', 'Is <b>View apps</b> showing the MMS? Then it is already installed: open it from the Start menu.']];
    return ['Install on a PC', ['Look for the <b>install icon</b> at the right end of the address bar and press it.', 'No icon? Open the menu <b>⋮</b> → <b>Cast, save and share</b> → <b>Install page as app</b>.', 'Does the menu say <b>Open in AR MMS</b>? Then it is already installed: open it from the Start menu.']];
  }
  function guide() {
    const old = document.getElementById('pwaGuide'); if (old) old.remove();
    const s = steps(), d = document.createElement('dialog');
    d.id = 'pwaGuide'; d.setAttribute('aria-labelledby', 'pwaTitle');
    d.innerHTML = `<img src="icon-192.png" alt="" width="56" height="56"><h2 id="pwaTitle">${s[0]}</h2><ol>${s[1].map(x => `<li>${x}</li>`).join('')}</ol><button type="button" class="btn primary" data-pwa="close">Close</button>`;
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => d.remove());
    document.body.appendChild(d);
    d.showModal();
  }
  async function install() {
    if (!offer) return guide();
    const o = offer; offer = null;   /* one offer can be used once; after that the browser gives a new one, or the steps show */
    try { await o.prompt(); await o.userChoice; } catch (e) { guide(); }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-pwa]');
    if (!b) return;
    const a = b.dataset.pwa;
    if (a === 'install') install(); else if (a === 'reload') location.reload(); else if (a === 'close') b.closest('dialog').close();
  });

  const css = document.createElement('style');
  css.textContent = `#pwaGuide{border:0;border-radius:16px;padding:24px;width:min(400px,calc(100vw - 32px));box-sizing:border-box;background:var(--surface,#fff);color:var(--text,#0f172a);box-shadow:0 24px 60px rgba(7,22,51,.35)}
  #pwaGuide::backdrop{background:rgba(7,22,51,.55)}#pwaGuide img{border-radius:13px;display:block}#pwaGuide h2{margin:14px 0 6px;font-size:20px}#pwaGuide ol{margin:0 0 18px;padding-left:22px;line-height:1.55}#pwaGuide li{margin:8px 0}`;
  document.head.appendChild(css);

  window.MMSPWA = {
    installed, install,
    /* account menu: install in a browser; inside the app, which has no reload button of its own, reload */
    menu: () => `<div class="cu-t-sec"><button type="button" class="btn" data-pwa="${installed() ? 'reload' : 'install'}">${installed() ? 'Reload the app' : 'Install app'}</button></div>`,
    link: () => installed() ? '' : '<button type="button" class="link-btn auth-small" data-pwa="install">Install the MMS on this device</button>'
  };
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* the MMS works the same without it */ }); });
})();

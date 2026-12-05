// Browser version of the app bridge (window.runsheet) for the iPad / browser views.
// Inside the desktop app, preload.js has already defined window.runsheet and this does nothing.
(function () {
  'use strict';
  if (window.runsheet) return;

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  };

  let pin = store.get('runsheetPin') || '';
  let clockOffset = 0; // this device's clock vs the Runsheet computer's
  const stateCbs = [];
  const connCbs = [];
  const lockCbs = [];
  let es = null;

  function gotState(st) {
    if (st && st.serverNow) clockOffset = st.serverNow - Date.now();
    stateCbs.forEach(cb => cb(st));
  }

  function connect() {
    if (es) es.close();
    es = new EventSource('/events');
    es.onopen = () => connCbs.forEach(cb => cb(true));
    es.onmessage = e => { try { gotState(JSON.parse(e.data)); } catch (err) { /* ignore */ } };
    es.onerror = () => connCbs.forEach(cb => cb(false));
  }

  const PATHS = { go: 'go', next: 'next', prev: 'prev', first: 'first', restart: 'restart', reset: 'reset', reload: 'reload' };

  async function post(path, withPin) {
    const res = await fetch(path, { method: 'POST', headers: withPin ? { 'X-Runsheet-Pin': withPin } : {} });
    let body = {};
    try { body = await res.json(); } catch (e) { /* not JSON */ }
    return { status: res.status, ...body };
  }

  window.runsheet = {
    web: true,
    now: () => Date.now() + clockOffset,
    getState: () => fetch('/api/web-state').then(r => r.json()).then(st => { if (st.serverNow) clockOffset = st.serverNow - Date.now(); return st; }),
    onState: cb => { stateCbs.push(cb); if (!es) connect(); },
    onConnection: cb => connCbs.push(cb),
    onLocked: cb => lockCbs.push(cb),
    hasPin: () => !!pin,
    async unlock(p) {
      const r = await post('/api/auth', p);
      if (r.ok) { pin = p; store.set('runsheetPin', p); }
      return r;
    },
    lock() { pin = ''; store.set('runsheetPin', null); },
    async command(cmd, arg) {
      if (cmd === 'output-fullscreen') {
        const el = document.documentElement;
        if (document.fullscreenElement) document.exitFullscreen();
        else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
        return;
      }
      let path = PATHS[cmd] ? `/api/${PATHS[cmd]}` : cmd === 'goto' ? `/api/goto/${Number(arg) + 1}` : null;
      if (!path) return;
      const r = await post(path, pin);
      if (r.status === 401) { pin = ''; store.set('runsheetPin', null); lockCbs.forEach(cb => cb(r.error)); }
      return r;
    }
  };
})();

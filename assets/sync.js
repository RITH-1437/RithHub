/* RithHub · Real-time sync client.
 * Connects to the local RithHub sync server over WebSocket, applies remote
 * monitoring-state updates, and broadcasts local changes to every open tab.
 * When the server is unavailable the dashboard keeps working from localStorage. */
(() => {
  const RithHub = (window.RithHub = window.RithHub || {});
  const CLIENT_ID = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const localHost = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/i.test(location.hostname);
  const canSync = localHost && (location.protocol === 'http:' || location.protocol === 'https:');
  const endpoint = canSync ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws` : '';

  let socket = null;
  let retry = 0;
  let retryTimer = 0;
  let active = false;

  function emit(name, detail) {
    try { window.dispatchEvent(new CustomEvent(name, { detail })); } catch { /* ignore */ }
  }

  function deviceName() {
    const ua = navigator.userAgent || '';
    const browser =
      /Edg\//.test(ua) ? 'Edge'
      : /OPR\//.test(ua) ? 'Opera'
      : /Firefox\//.test(ua) ? 'Firefox'
      : /Chrome\//.test(ua) ? 'Chrome'
      : /Safari\//.test(ua) ? 'Safari'
      : 'Browser';
    const os =
      /Windows/.test(ua) ? 'Windows'
      : /Android/.test(ua) ? 'Android'
      : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
      : /Macintosh|Mac OS X/.test(ua) ? 'macOS'
      : /Linux/.test(ua) ? 'Linux'
      : 'Device';
    return `${browser} on ${os}`;
  }

  function setStatus(status) {
    document.documentElement.dataset.sync = status;
    emit('rithhub:sync-status', { status });
  }

  function schedule() {
    if (!active) return;
    clearTimeout(retryTimer);
    const delay = Math.min(30000, 1000 * 2 ** Math.min(retry++, 5));
    retryTimer = setTimeout(connect, delay);
  }

  function connect() {
    if (!endpoint || typeof WebSocket === 'undefined') return;
    active = true;
    clearTimeout(retryTimer);
    try { socket = new WebSocket(endpoint); } catch { setStatus('offline'); schedule(); return; }
    setStatus('connecting');

    socket.addEventListener('open', () => {
      retry = 0;
      setStatus('online');
      emit('rithhub:sync-open', { clientId: CLIENT_ID });
      try {
        socket.send(JSON.stringify({ type: 'hello', clientId: CLIENT_ID, name: deviceName() }));
      } catch { /* hello is best-effort; sync still works without it */ }
    });

    socket.addEventListener('message', (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (!msg || msg.origin === CLIENT_ID) return;
      if (msg.type === 'state' && msg.state) emit('rithhub:sync-state', { state: msg.state, updatedAt: msg.updatedAt });
      else if (msg.type === 'empty') emit('rithhub:sync-empty', {});
      else if (msg.type === 'baseline') emit('rithhub:sync-baseline', { updatedAt: msg.updatedAt });
      else if (msg.type === 'presence') emit('rithhub:sync-presence', { count: msg.count, clients: msg.clients });
    });

    socket.addEventListener('close', () => {
      setStatus('offline');
      schedule();
    });

    socket.addEventListener('error', () => {
      try { socket.close(); } catch { /* ignore */ }
    });
  }

  function send(state) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify({ type: 'state', state, origin: CLIENT_ID, updatedAt: new Date().toISOString() }));
      return true;
    } catch {
      return false;
    }
  }

  RithHub.Sync = {
    clientId: CLIENT_ID,
    connect,
    send,
    get available() { return Boolean(endpoint); },
    get connected() { return Boolean(socket && socket.readyState === WebSocket.OPEN); },
  };
})();

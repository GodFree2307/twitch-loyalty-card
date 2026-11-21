// Авторизация Twitch через Device Code Flow (публичный клиент, без секрета).
(function () {
  const cfg = window.LC_CONFIG;
  const KEY = 'lc.token';
  const SCOPES = 'channel:read:redemptions user:read:chat user:write:chat';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  class AuthLost extends Error {}

  const load = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY));
    } catch {
      return null;
    }
  };
  const save = (t) =>
    localStorage.setItem(
      KEY,
      JSON.stringify({
        access: t.access_token,
        refresh: t.refresh_token,
        expiresAt: Date.now() + (t.expires_in || 3600) * 1000,
      })
    );

  async function post(url, params) {
    const r = await fetch(url, { method: 'POST', body: new URLSearchParams(params) });
    let body = {};
    try {
      body = await r.json();
    } catch {}
    return { ok: r.ok, status: r.status, body };
  }

  async function deviceFlow(showCode) {
    for (;;) {
      const d = await post('https://id.twitch.tv/oauth2/device', {
        client_id: cfg.clientId,
        scopes: SCOPES,
      });
      if (!d.ok) throw new Error('Twitch отклонил запрос кода: ' + (d.body.message || d.status));

      showCode({ code: d.body.user_code, url: d.body.verification_uri });
      let interval = (d.body.interval || 5) * 1000;
      const deadline = Date.now() + d.body.expires_in * 1000;

      while (Date.now() < deadline) {
        await sleep(interval);
        let t;
        try {
          t = await post('https://id.twitch.tv/oauth2/token', {
            client_id: cfg.clientId,
            scopes: SCOPES,
            device_code: d.body.device_code,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          });
        } catch {
          continue;
        }
        if (t.ok) {
          save(t.body);
          showCode(null);
          return;
        }
        const msg = String(t.body.message || '');
        if (msg.includes('slow_down')) interval += 5000;
        else if (!msg.includes('pending')) break;
      }
    }
  }

  let refreshing = null;
  function refresh() {
    refreshing =
      refreshing ||
      (async () => {
        const tok = load();
        if (!tok || !tok.refresh) throw new AuthLost('нет токена');
        const r = await post('https://id.twitch.tv/oauth2/token', {
          client_id: cfg.clientId,
          grant_type: 'refresh_token',
          refresh_token: tok.refresh,
        });
        if (r.ok) return save(r.body);
        if (r.status === 400 || r.status === 401) {
          localStorage.removeItem(KEY);
          throw new AuthLost('доступ отозван');
        }
        throw new Error('не удалось обновить токен: ' + r.status);
      })().finally(() => (refreshing = null));
    return refreshing;
  }

  async function getToken() {
    let tok = load();
    if (!tok) throw new AuthLost('нет токена');
    if (tok.expiresAt - Date.now() < 5 * 60 * 1000) {
      await refresh();
      tok = load();
    }
    return tok.access;
  }

  async function validate() {
    for (let attempt = 0; ; attempt++) {
      const r = await fetch('https://id.twitch.tv/oauth2/validate', {
        headers: { Authorization: 'OAuth ' + (await getToken()) },
      });
      if (r.ok) return r.json();
      if (r.status !== 401 || attempt) throw new Error('проверка токена: ' + r.status);
      await refresh();
    }
  }

  window.LC = window.LC || {};
  window.LC.auth = { AuthLost, hasToken: () => !!load(), deviceFlow, refresh, getToken, validate };
})();

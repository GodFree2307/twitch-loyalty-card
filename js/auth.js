// Авторизация Twitch через Device Code Flow (публичный клиент, без секрета) и Helix API.
(function () {
  const cfg = window.LC_CONFIG;
  const KEY = 'lc.token';
  const SCOPES = 'channel:read:redemptions channel:manage:redemptions user:read:chat user:write:chat';

  class AuthLost extends Error {}

  function getClientId() {
    const override =
      window.LC && window.LC.store ? String(window.LC.store.settings().clientId || '').trim() : '';
    return override || String(cfg.clientId || '').trim();
  }

  function sleep(ms, signal) {
    return new Promise((resolve) => {
      if (signal && signal.aborted) return resolve();
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
  }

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

  async function post(url, params, signal) {
    const r = await fetch(url, {
      method: 'POST',
      body: new URLSearchParams(params),
      signal,
    });
    let body = {};
    try {
      body = await r.json();
    } catch {}
    return { ok: r.ok, status: r.status, body };
  }

  async function startDeviceFlow(onCode, signal) {
    const clientId = getClientId();
    if (!clientId) {
      const err = new Error('Client ID не задан');
      err.code = 'missing_client_id';
      throw err;
    }

    const d = await post(
      'https://id.twitch.tv/oauth2/device',
      { client_id: clientId, scopes: SCOPES },
      signal
    );
    if (signal && signal.aborted) return { cancelled: true };
    if (!d.ok) {
      throw new Error('Twitch отклонил запрос кода: ' + (d.body.message || d.status));
    }

    const expiresAt = Date.now() + d.body.expires_in * 1000;
    onCode({
      code: d.body.user_code,
      url: d.body.verification_uri,
      expiresAt,
    });

    let interval = (d.body.interval || 5) * 1000;
    while (Date.now() < expiresAt) {
      await sleep(interval, signal);
      if (signal && signal.aborted) {
        onCode(null);
        return { cancelled: true };
      }

      let t;
      try {
        t = await post(
          'https://id.twitch.tv/oauth2/token',
          {
            client_id: clientId,
            scopes: SCOPES,
            device_code: d.body.device_code,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          },
          signal
        );
      } catch (e) {
        if (signal && signal.aborted) {
          onCode(null);
          return { cancelled: true };
        }
        continue;
      }

      if (signal && signal.aborted) {
        onCode(null);
        return { cancelled: true };
      }

      if (t.ok) {
        save(t.body);
        onCode(null);
        return { ok: true };
      }

      const msg = String(t.body.message || t.body.error || '').toLowerCase();
      if (msg.includes('slow_down')) {
        interval += 5000;
      } else if (msg.includes('denied')) {
        onCode(null);
        const err = new Error('Авторизация отклонена пользователем');
        err.code = 'denied';
        throw err;
      } else if (!msg.includes('authorization_pending') && !msg.includes('pending')) {
        break;
      }
    }

    onCode(null);
    const err = new Error('Срок действия кода истёк');
    err.code = 'expired';
    throw err;
  }

  async function logout() {
    const tok = load();
    const clientId = getClientId();
    localStorage.removeItem(KEY);
    if (tok && tok.access && clientId) {
      try {
        await post('https://id.twitch.tv/oauth2/revoke', {
          client_id: clientId,
          token: tok.access,
        });
      } catch {}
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
          client_id: getClientId(),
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
      if (r.status !== 401 || attempt) {
        if (r.status === 401) {
          localStorage.removeItem(KEY);
          throw new AuthLost('доступ отозван');
        }
        throw new Error('проверка токена: ' + r.status);
      }
      await refresh();
    }
  }

  async function helixFetch(path, init = {}) {
    const clientId = getClientId();
    for (let attempt = 0; ; attempt++) {
      const headers = new Headers(init.headers || {});
      headers.set('Authorization', 'Bearer ' + (await getToken()));
      headers.set('Client-Id', clientId);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const r = await fetch('https://api.twitch.tv/helix' + path, {
        ...init,
        headers,
      });
      if (r.status === 401 && !attempt) {
        await refresh();
        continue;
      }

      let body = null;
      try {
        body = await r.json();
      } catch {}
      return { ok: r.ok, status: r.status, body };
    }
  }

  function getRewards(broadcasterId) {
    return helixFetch(
      '/channel_points/custom_rewards?broadcaster_id=' + encodeURIComponent(broadcasterId)
    );
  }

  function createReward(broadcasterId, payload) {
    return helixFetch(
      '/channel_points/custom_rewards?broadcaster_id=' + encodeURIComponent(broadcasterId),
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  window.LC = window.LC || {};
  window.LC.auth = {
    KEY,
    SCOPES,
    AuthLost,
    getClientId,
    hasToken: () => !!load(),
    startDeviceFlow,
    logout,
    refresh,
    getToken,
    validate,
    helixFetch,
    getRewards,
    createReward,
  };
})();

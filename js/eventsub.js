// Клиент Twitch EventSub по WebSocket: подписка на награды и чат, автопереподключение.
(function () {
  const cfg = window.LC_CONFIG;
  const TYPE_REDEMPTION = 'channel.channel_points_custom_reward_redemption.add';
  const TYPE_CHAT = 'channel.chat.message';
  const WS_URL = cfg.debug.wsUrl || 'wss://eventsub.wss.twitch.tv/ws';
  const SUBS_URL = cfg.debug.subscriptionsUrl || 'https://api.twitch.tv/helix/eventsub/subscriptions';

  let opts = null;
  let current = null;
  let stopped = true;
  let backoff = 1000;
  let retryTimer = null;

  function getClientId() {
    if (window.LC && window.LC.auth && window.LC.auth.getClientId) {
      return window.LC.auth.getClientId();
    }
    return cfg.clientId;
  }

  async function subscribeOne(sessionId, type, condition) {
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(SUBS_URL, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + (await opts.getToken()),
          'Client-Id': getClientId(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type,
          version: '1',
          condition,
          transport: { method: 'websocket', session_id: sessionId },
        }),
      });
      if (r.ok) return;
      if (r.status === 401 && !attempt) {
        await opts.refresh();
        continue;
      }
      const body = await r.json().catch(() => ({}));
      const err = new Error(`подписка ${type} отклонена (${r.status}): ${body.message || ''}`);
      err.status = r.status;
      throw err;
    }
  }

  async function subscribeAll(sessionId) {
    let redemptionsUnavailable = false;
    try {
      await subscribeOne(sessionId, TYPE_REDEMPTION, {
        broadcaster_user_id: opts.userId,
      });
    } catch (e) {
      if (e.status === 403) {
        if (cfg.chat && cfg.chat.enabled) {
          redemptionsUnavailable = true;
          if (opts.onChannelPointsUnavailable) opts.onChannelPointsUnavailable();
        } else {
          const err = new Error('Баллы канала недоступны (нужен статус Компаньона/Партнёра Twitch)');
          err.code = 'channel_points_unavailable';
          err.status = 403;
          throw err;
        }
      } else {
        throw e;
      }
    }

    if (cfg.chat && cfg.chat.enabled) {
      try {
        await subscribeOne(sessionId, TYPE_CHAT, {
          broadcaster_user_id: opts.userId,
          user_id: opts.userId,
        });
      } catch (e) {
        if (window.LC && window.LC.auth && e instanceof window.LC.auth.AuthLost) throw e;
        console.warn('[loyalty-card] не удалось подписаться на чат:', e.message);
        if (redemptionsUnavailable) {
          const err = new Error('Баллы канала недоступны (нужен статус Компаньона/Партнёра Twitch)');
          err.code = 'channel_points_unavailable';
          err.status = 403;
          throw err;
        }
      }
    }

    return { redemptionsUnavailable };
  }

  function open(url, handoff) {
    const ws = new WebSocket(url);
    const conn = { ws, retired: false, timer: null, keepalive: 30 };
    if (!handoff) current = conn;

    const arm = () => {
      clearTimeout(conn.timer);
      conn.timer = setTimeout(() => ws.close(), (conn.keepalive + 10) * 1000);
    };
    arm();

    ws.onmessage = async (ev) => {
      arm();
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      const type = msg.metadata && msg.metadata.message_type;

      if (type === 'session_welcome') {
        conn.keepalive = msg.payload.session.keepalive_timeout_seconds || 30;
        arm();
        let subState = { redemptionsUnavailable: false };
        if (handoff) {
          const old = current;
          current = conn;
          if (old && old !== conn) {
            old.retired = true;
            clearTimeout(old.timer);
            old.ws.close();
          }
        } else {
          try {
            subState = await subscribeAll(msg.payload.session.id);
          } catch (e) {
            if (window.LC && window.LC.auth && e instanceof window.LC.auth.AuthLost) {
              ws.close();
              return opts.onAuthLost();
            }
            if (e.code === 'channel_points_unavailable') {
              stopped = true;
              clearTimeout(conn.timer);
              ws.close();
              if (opts.onFatalStatus) opts.onFatalStatus(e.message, e.code);
              else opts.onStatus('error', e.message);
              return;
            }
            opts.onStatus('error', e.message);
            return ws.close();
          }
        }
        backoff = 1000;
        opts.onStatus(
          'ok',
          subState.redemptionsUnavailable
            ? 'Подключено (режим чата — без баллов канала)'
            : 'Подключено к Twitch'
        );
      } else if (type === 'notification') {
        const subType = msg.metadata.subscription_type;
        if (subType === TYPE_REDEMPTION) opts.onEvent(msg.payload.event);
        else if (subType === TYPE_CHAT && opts.onChat) opts.onChat(msg.payload.event);
      } else if (type === 'session_reconnect') {
        open(msg.payload.session.reconnect_url, true);
      } else if (type === 'revocation') {
        opts.onStatus('error', 'Twitch отозвал подписку: ' + msg.payload.subscription.status);
        ws.close();
      }
    };

    ws.onclose = () => {
      clearTimeout(conn.timer);
      if (stopped || conn.retired || conn !== current) return;
      opts.onStatus('error', 'Нет связи с Twitch, переподключаюсь…');
      retryTimer = setTimeout(() => open(WS_URL, false), backoff);
      backoff = Math.min(backoff * 2, 30000);
    };
  }

  window.LC = window.LC || {};
  window.LC.eventsub = {
    start(o) {
      this.stop();
      opts = o;
      stopped = false;
      backoff = 1000;
      open(WS_URL, false);
    },
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      if (current) {
        clearTimeout(current.timer);
        current.ws.close();
      }
      current = null;
    },
  };
})();

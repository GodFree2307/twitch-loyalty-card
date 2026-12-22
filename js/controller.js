// Единый контроллер Twitch EventSub: выбор одного лидера через navigator.locks
// и синхронизация событий/настроек между admin.html и оверлеями через BroadcastChannel.
(function () {
  const cfg = window.LC_CONFIG;
  const baseCfg = JSON.parse(JSON.stringify(cfg));
  const { store, auth, eventsub } = window.LC;

  const BUS_NAME = 'lc.bus';
  const LOCK_NAME = 'lc.twitch.leader';

  let opts = null;
  let role = 'overlay';
  let bus = null;
  let stopped = true;
  let leader = false;
  let releaseLock = null;
  let overlayDelayTimer = null;
  let validateTimer = null;
  let broadcasterId = null;
  let connectGen = 0;
  let lastChatEnabled = null;
  let lastClientId = null;
  let lastShowCardAt = 0;
  let storageHandler = null;
  let pagehideHandler = null;

  const chatCooldowns = new Map();
  const seenPlayIds = [];
  const seenCmdNonces = [];

  function remember(list, id, limit = 80) {
    if (!id) return true;
    if (list.includes(id)) return false;
    list.push(id);
    if (list.length > limit) list.splice(0, list.length - limit);
    return true;
  }

  function applyRuntimeConfig() {
    const s = store.settings();
    cfg.rewardId = s.rewardId !== undefined ? s.rewardId : (baseCfg.rewardId || '');
    cfg.rewardTitle = s.rewardTitle !== undefined ? s.rewardTitle : baseCfg.rewardTitle;
    cfg.totalStamps = Math.max(1, Math.min(20, parseInt(s.totalStamps, 10) || baseCfg.totalStamps));
    if (cfg.chat) {
      cfg.chat.enabled = s.chatEnabled !== undefined ? !!s.chatEnabled : (baseCfg.chat.enabled !== false);
      cfg.chat.command = s.chatCommand !== undefined ? s.chatCommand : baseCfg.chat.command;
      cfg.chat.cooldownSec =
        s.chatCooldown !== undefined ? Math.max(0, Number(s.chatCooldown) || 0) : baseCfg.chat.cooldownSec;
      cfg.chat.showCardOnCommand =
        s.showCardOnCommand !== undefined ? !!s.showCardOnCommand : !!baseCfg.chat.showCardOnCommand;
      cfg.chat.showCardCooldownSec =
        s.showCardCooldownSec !== undefined
          ? Math.max(0, Number(s.showCardCooldownSec) || 0)
          : (baseCfg.chat.showCardCooldownSec || 15);
      cfg.chat.notifyStamp = s.notifyStamp !== undefined ? s.notifyStamp : (baseCfg.chat.notifyStamp !== false);
      cfg.chat.notifyComplete = s.notifyComplete !== undefined ? s.notifyComplete : (baseCfg.chat.notifyComplete !== false);
      cfg.chat.onStamp = s.onStamp !== undefined ? s.onStamp : baseCfg.chat.onStamp;
      cfg.chat.onComplete = s.onComplete !== undefined ? s.onComplete : baseCfg.chat.onComplete;
      cfg.chat.onCommand = s.onCommand !== undefined ? s.onCommand : baseCfg.chat.onCommand;
      cfg.chat.onCommandEmpty = s.onCommandEmpty !== undefined ? s.onCommandEmpty : baseCfg.chat.onCommandEmpty;

      // Триггеры через чат (для каналов без Компаньона/баллов канала)
      cfg.chat.checkinEnabled =
        s.checkinEnabled !== undefined ? !!s.checkinEnabled : !!baseCfg.chat.checkinEnabled;
      cfg.chat.checkinCommand =
        s.checkinCommand !== undefined ? s.checkinCommand : (baseCfg.chat.checkinCommand || '!отметка');
      cfg.chat.checkinCooldownHours =
        s.checkinCooldownHours !== undefined
          ? Math.max(0, Number(s.checkinCooldownHours) || 0)
          : (baseCfg.chat.checkinCooldownHours !== undefined ? baseCfg.chat.checkinCooldownHours : 20);
      cfg.chat.onCheckinCooldown =
        s.onCheckinCooldown !== undefined
          ? s.onCheckinCooldown
          : (baseCfg.chat.onCheckinCooldown || '@{name}, ты уже отмечался недавно! Попробуй позже.');
      cfg.chat.modStampEnabled =
        s.modStampEnabled !== undefined ? !!s.modStampEnabled : !!baseCfg.chat.modStampEnabled;
      cfg.chat.modStampCommand =
        s.modStampCommand !== undefined ? s.modStampCommand : (baseCfg.chat.modStampCommand || '!stamp');
    }
  }

  function postBus(msg) {
    if (!bus) return;
    try { bus.postMessage(msg); } catch {}
  }

  function emitPlay(item) {
    if (!item || !opts || !opts.onPlay) return;
    if (item.playId && !remember(seenPlayIds, item.playId)) return;
    opts.onPlay(item);
  }

  function broadcastPlay(item) {
    postBus({ type: 'play', item });
    store.sendCommand({ type: 'play', item });
    emitPlay(item);
  }

  function emitStatus(st) {
    if (opts && opts.onStatus) opts.onStatus(st);
  }

  function setLeaderStatus(state, text) {
    const st = store.setStatus(state, text);
    postBus({ type: 'status_updated', status: st });
    emitStatus(st);
    console.log(`[loyalty-card] ${state}: ${text}`);
  }

  function getTierIndex(cardNum) {
    const tiers = cfg.tiers || [{ id: 'normal', name: 'Обычная', minCard: 1 }];
    let idx = 0;
    for (let i = 0; i < tiers.length; i++) {
      if (cardNum >= tiers[i].minCard) idx = i;
    }
    return idx;
  }

  function formatChat(tpl, vars) {
    if (!tpl) return '';
    return tpl
      .replace(/\{name\}/g, vars.name)
      .replace(/\{stamps\}/g, vars.stamps)
      .replace(/\{total\}/g, cfg.totalStamps)
      .replace(/\{completed\}/g, vars.completed)
      .replace(/\{tier\}/g, vars.tier);
  }

  async function sendChat(message) {
    if (!message || !broadcasterId || !cfg.chat || !cfg.chat.enabled) return;
    try {
      const res = await auth.helixFetch('/chat/messages', {
        method: 'POST',
        body: JSON.stringify({
          broadcaster_id: broadcasterId,
          sender_id: broadcasterId,
          message,
        }),
      });
      if (!res.ok) {
        console.warn('[loyalty-card] Twitch отклонил сообщение в чат:', res.status, res.body);
      }
    } catch (e) {
      console.error('[loyalty-card] ошибка отправки в чат:', e);
    }
  }

  function addStamp(userId, name, notifyChat = false, extra) {
    const item = store.addStamp(userId, name, cfg.totalStamps, extra);
    postBus({ type: 'users_updated' });
    if (opts && opts.onUsers) opts.onUsers();

    broadcastPlay(item);

    if (notifyChat && cfg.chat && cfg.chat.enabled) {
      const canNotify = item.completed ? cfg.chat.notifyComplete : cfg.chat.notifyStamp;
      if (canNotify) {
        const tiers = cfg.tiers || [{ id: 'normal', name: 'Обычная', minCard: 1 }];
        const tier = tiers[getTierIndex(item.cardNum || 1)].name;
        const tpl = item.completed ? cfg.chat.onComplete : cfg.chat.onStamp;
        sendChat(
          formatChat(tpl, {
            name: item.name,
            stamps: item.completed ? cfg.totalStamps : item.before + 1,
            completed: item.completed ? item.cardNum : item.cardNum - 1,
            tier,
          })
        );
      }
    }
    return item;
  }

  function previewCard(userId, name) {
    const users = store.users();
    const u = users[userId] || { name, stamps: 0, completed: 0 };
    const item = {
      name: u.name || name,
      before: Math.min(Math.max(u.stamps | 0, 0), cfg.totalStamps),
      completed: false,
      cardNum: (u.completed | 0) + 1,
      previewOnly: true,
      playId: Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    };
    broadcastPlay(item);
    return item;
  }

  function onRedemption(ev) {
    if (!ev || !ev.reward) return;
    if (cfg.rewardId) {
      if (ev.reward.id !== cfg.rewardId) return;
    } else {
      const wanted = (cfg.rewardTitle || '').trim().toLowerCase();
      if (!wanted || (ev.reward.title || '').trim().toLowerCase() !== wanted) return;
    }
    if (store.alreadySeen(ev.id)) return;
    addStamp(ev.user_id, ev.user_name || ev.user_login, true);
  }

  function matchesCmd(lowerText, cmdRaw) {
    const cmd = (cmdRaw || '').trim().toLowerCase();
    if (!cmd) return false;
    return lowerText === cmd || lowerText.startsWith(cmd + ' ');
  }

  function isModOrBroadcaster(ev) {
    if (ev.chatter_user_id && broadcasterId && ev.chatter_user_id === broadcasterId) return true;
    if (Array.isArray(ev.badges)) {
      return ev.badges.some((b) => b && (b.set_id === 'broadcaster' || b.set_id === 'moderator'));
    }
    return false;
  }

  async function resolveTargetUser(rawLogin) {
    const clean = rawLogin.replace(/^@/, '').trim();
    const lower = clean.toLowerCase();
    if (!clean) return null;

    const users = store.users();
    for (const [id, u] of Object.entries(users)) {
      if (u && String(u.name || '').toLowerCase() === lower) {
        return { id, name: u.name };
      }
    }

    try {
      if (auth && auth.hasToken && auth.hasToken()) {
        const res = await auth.helixFetch('/users?login=' + encodeURIComponent(lower));
        const found = res.ok && res.body && Array.isArray(res.body.data) && res.body.data[0];
        if (found && found.id) {
          return { id: found.id, name: found.display_name || found.login || clean };
        }
      }
    } catch {}

    return { id: 'chat:' + lower, name: clean };
  }

  async function onChatMessage(ev) {
    if (!cfg.chat || !cfg.chat.enabled) return;
    const rawText = (ev.message && ev.message.text ? ev.message.text : '').trim();
    if (!rawText) return;
    const lower = rawText.toLowerCase();

    const hitCard = matchesCmd(lower, cfg.chat.command);
    const hitCheckin = Boolean(cfg.chat.checkinEnabled) && matchesCmd(lower, cfg.chat.checkinCommand);
    const hitModStamp = Boolean(cfg.chat.modStampEnabled) && matchesCmd(lower, cfg.chat.modStampCommand);

    if (!hitCard && !hitCheckin && !hitModStamp) return;

    // Дедупликация по message_id только после совпадения с одной из команд.
    if (ev.message_id && store.alreadySeen('chat:' + ev.message_id)) return;

    const uid = ev.chatter_user_id;
    const name = ev.chatter_user_name || ev.chatter_user_login;
    const now = Date.now();
    const cdMs = (cfg.chat.cooldownSec !== undefined ? cfg.chat.cooldownSec : 10) * 1000;

    if (hitCard) {
      const canReply = now - (chatCooldowns.get(uid) || 0) >= cdMs;
      if (canReply) {
        chatCooldowns.set(uid, now);
        const u = store.users()[uid];
        if (!u || (!u.stamps && !u.completed)) {
          sendChat(formatChat(cfg.chat.onCommandEmpty, { name, stamps: 0, completed: 0, tier: '' }));
        } else {
          const tiers = cfg.tiers || [{ id: 'normal', name: 'Обычная', minCard: 1 }];
          const cardNum = (u.completed | 0) + 1;
          const tier = tiers[getTierIndex(cardNum)].name;
          sendChat(
            formatChat(cfg.chat.onCommand, {
              name,
              stamps: u.stamps | 0,
              completed: u.completed | 0,
              tier,
            })
          );
        }
      }

      if (cfg.chat.showCardOnCommand) {
        const u = store.users()[uid];
        const showCdMs = (cfg.chat.showCardCooldownSec !== undefined ? cfg.chat.showCardCooldownSec : 15) * 1000;
        if (u && (u.stamps || u.completed) && now - lastShowCardAt >= showCdMs) {
          lastShowCardAt = now;
          previewCard(uid, name);
        }
      }
      return;
    }

    if (hitCheckin) {
      const u = store.users()[uid];
      const checkinCdMs = Math.max(0, Number(cfg.chat.checkinCooldownHours) || 0) * 3600 * 1000;
      if (checkinCdMs > 0 && u && u.lastCheckinAt && now - u.lastCheckinAt < checkinCdMs) {
        if (now - (chatCooldowns.get(uid) || 0) >= cdMs) {
          chatCooldowns.set(uid, now);
          const tiers = cfg.tiers || [{ id: 'normal', name: 'Обычная', minCard: 1 }];
          const cardNum = (u.completed | 0) + 1;
          const tier = tiers[getTierIndex(cardNum)].name;
          sendChat(
            formatChat(cfg.chat.onCheckinCooldown, {
              name,
              stamps: u.stamps | 0,
              completed: u.completed | 0,
              tier,
            })
          );
        }
        return;
      }
      addStamp(uid, name, true, { lastCheckinAt: now });
      return;
    }

    if (hitModStamp) {
      if (!isModOrBroadcaster(ev)) return;
      const parts = rawText.split(/\s+/);
      if (parts.length < 2) return;
      const target = await resolveTargetUser(parts[1]);
      if (!target) return;
      addStamp(target.id, target.name, true);
    }
  }

  function disconnectWaitingAuth() {
    connectGen++;
    eventsub.stop();
    broadcasterId = null;
    setLeaderStatus('auth', 'Подключи Twitch в док-панели (admin.html)');
  }

  async function connect() {
    if (!leader || stopped) return;
    const gen = ++connectGen;
    eventsub.stop();
    broadcasterId = null;

    if (!auth.getClientId()) {
      return setLeaderStatus('error', 'Client ID не задан (см. расширенные настройки admin.html)');
    }
    if (!auth.hasToken()) {
      return setLeaderStatus('auth', 'Подключи Twitch в док-панели (admin.html)');
    }

    for (;;) {
      if (stopped || !leader || gen !== connectGen) return;
      try {
        if (!auth.hasToken()) return disconnectWaitingAuth();
        const me = await auth.validate();
        if (stopped || !leader || gen !== connectGen) return;
        broadcasterId = me.user_id;
        eventsub.start({
          userId: me.user_id,
          getToken: auth.getToken,
          refresh: auth.refresh,
          onEvent: onRedemption,
          onChat: onChatMessage,
          onStatus: setLeaderStatus,
          onFatalStatus: (msg) => setLeaderStatus('error', msg),
          onAuthLost: () => {
            if (leader && gen === connectGen) disconnectWaitingAuth();
          },
        });
        return;
      } catch (e) {
        if (stopped || !leader || gen !== connectGen) return;
        if (e instanceof auth.AuthLost) return disconnectWaitingAuth();
        setLeaderStatus('error', e.message || String(e));
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }

  function handleSettingsChanged(notifyUi = true) {
    const prevChatEnabled = lastChatEnabled;
    const prevClientId = lastClientId;
    applyRuntimeConfig();
    lastChatEnabled = cfg.chat ? Boolean(cfg.chat.enabled) : false;
    lastClientId = auth.getClientId();

    if (notifyUi && opts && opts.onSettings) opts.onSettings();

    if (leader && !stopped) {
      if (lastClientId !== prevClientId) {
        if (auth.hasToken()) connect();
        else disconnectWaitingAuth();
      } else if (lastChatEnabled !== prevChatEnabled && broadcasterId) {
        connect();
      }
    }
  }

  function handleAuthChanged(notifyUi = true) {
    if (notifyUi && opts && opts.onAuth) opts.onAuth();
    if (leader && !stopped) {
      if (auth.hasToken()) connect();
      else disconnectWaitingAuth();
    }
  }

  function handleMessage(msg) {
    if (!msg || !msg.type) return;
    switch (msg.type) {
      case 'play':
        emitPlay(msg.item);
        break;
      case 'test_stamp':
      case 'stamp':
        if (msg.nonce && !remember(seenCmdNonces, msg.nonce)) return;
        if (leader && msg.name) {
          addStamp('test:' + String(msg.name).toLowerCase(), String(msg.name), false);
        }
        break;
      case 'grant_stamp':
        if (msg.nonce && !remember(seenCmdNonces, msg.nonce)) return;
        if (leader && msg.userId && msg.name) {
          addStamp(String(msg.userId), String(msg.name), Boolean(msg.notifyChat));
        }
        break;
      case 'users_updated':
        if (opts && opts.onUsers) opts.onUsers();
        break;
      case 'settings_updated':
        handleSettingsChanged(true);
        break;
      case 'auth_updated':
        handleAuthChanged(true);
        break;
      case 'status_updated':
        emitStatus(msg.status);
        break;
      case 'reload':
        if (role === 'overlay' && opts && opts.onReload) opts.onReload();
        break;
    }
  }

  function becomeLeader() {
    if (stopped || leader) return;
    leader = true;
    applyRuntimeConfig();
    lastChatEnabled = cfg.chat ? Boolean(cfg.chat.enabled) : false;
    lastClientId = auth.getClientId();
    if (opts && opts.onLeaderChange) opts.onLeaderChange(true);
    connect();
    validateTimer = setInterval(() => {
      if (!leader || stopped || !auth.hasToken()) return;
      auth.validate().catch((e) => {
        if (e instanceof auth.AuthLost && leader) disconnectWaitingAuth();
      });
    }, 60 * 60 * 1000);
  }

  function requestLeadership() {
    const startLock = () => {
      if (stopped) return;
      if (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) {
        navigator.locks
          .request(LOCK_NAME, () => new Promise((resolve) => {
            if (stopped) return resolve();
            releaseLock = resolve;
            becomeLeader();
          }))
          .catch(() => {
            if (!stopped && !leader) becomeLeader();
          });
      } else {
        becomeLeader();
      }
    };

    if (role === 'overlay') {
      overlayDelayTimer = setTimeout(startLock, 400);
    } else {
      startLock();
    }
  }

  function start(options) {
    stop();
    opts = options || {};
    role = opts.role || 'overlay';
    stopped = false;

    applyRuntimeConfig();
    lastChatEnabled = cfg.chat ? Boolean(cfg.chat.enabled) : false;
    lastClientId = auth.getClientId();

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bus = new BroadcastChannel(BUS_NAME);
        bus.onmessage = (e) => handleMessage(e.data);
      } catch {
        bus = null;
      }
    }

    storageHandler = (e) => {
      if (e.key === store.USERS) {
        if (opts && opts.onUsers) opts.onUsers();
      } else if (e.key === store.STATUS && e.newValue) {
        try { emitStatus(JSON.parse(e.newValue)); } catch {}
      } else if (e.key === store.SETTINGS) {
        handleSettingsChanged(true);
      } else if (e.key === auth.KEY) {
        handleAuthChanged(true);
      } else if (e.key === store.CMD && e.newValue) {
        try { handleMessage(JSON.parse(e.newValue)); } catch {}
      }
    };
    window.addEventListener('storage', storageHandler);

    pagehideHandler = () => stop();
    window.addEventListener('pagehide', pagehideHandler);

    if (opts.onLeaderChange) opts.onLeaderChange(false);
    requestLeadership();
  }

  function stop() {
    stopped = true;
    clearTimeout(overlayDelayTimer);
    overlayDelayTimer = null;
    clearInterval(validateTimer);
    validateTimer = null;
    connectGen++;
    eventsub.stop();
    broadcasterId = null;

    if (storageHandler) {
      window.removeEventListener('storage', storageHandler);
      storageHandler = null;
    }
    if (pagehideHandler) {
      window.removeEventListener('pagehide', pagehideHandler);
      pagehideHandler = null;
    }
    if (bus) {
      try { bus.close(); } catch {}
      bus = null;
    }

    const wasLeader = leader;
    leader = false;
    if (releaseLock) {
      const r = releaseLock;
      releaseLock = null;
      r();
    }
    if (wasLeader && opts && opts.onLeaderChange) opts.onLeaderChange(false);
  }

  function triggerTestStamp(name) {
    const clean = String(name || '').trim();
    if (!clean) return;
    grantStamp('test:' + clean.toLowerCase(), clean, false);
  }

  function grantStamp(userId, name, notifyChat = false) {
    const cleanId = String(userId || '').trim();
    const cleanName = String(name || '').trim();
    if (!cleanId || !cleanName) return;
    if (leader) {
      return addStamp(cleanId, cleanName, notifyChat);
    }
    const nonce = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    postBus({ type: 'grant_stamp', userId: cleanId, name: cleanName, notifyChat, nonce });
    store.sendCommand({ type: 'grant_stamp', userId: cleanId, name: cleanName, notifyChat, nonce });
  }

  function notifySettingsChanged() {
    handleSettingsChanged(false);
    postBus({ type: 'settings_updated' });
  }

  function notifyAuthChanged() {
    handleAuthChanged(false);
    postBus({ type: 'auth_updated' });
  }

  function notifyUsersChanged() {
    postBus({ type: 'users_updated' });
  }

  function reloadOverlays() {
    postBus({ type: 'reload' });
    store.sendCommand({ type: 'reload' });
  }

  window.LC = window.LC || {};
  window.LC.controller = {
    start,
    stop,
    isLeader: () => leader,
    triggerTestStamp,
    grantStamp,
    previewCard,
    notifySettingsChanged,
    notifyAuthChanged,
    notifyUsersChanged,
    reloadOverlays,
    _onRedemption: onRedemption,
    _onChatMessage: onChatMessage,
    _applyRuntimeConfig: applyRuntimeConfig,
  };
})();

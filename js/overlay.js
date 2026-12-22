// Оверлей: очередь показов, отрисовка карточки, анимации, запуск связи с Twitch и чата.
(function () {
  const cfg = window.LC_CONFIG;
  const baseCfg = JSON.parse(JSON.stringify(cfg));
  const { store, sound, auth, eventsub } = window.LC;
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const params = new URLSearchParams(location.search);

  const wrap = $('card-wrap');
  const cardRim = $('card-rim');
  const slotsEl = $('slots');
  const banner = $('banner');
  const defaultBadgeHtml = $('badge-twitch') ? $('badge-twitch').innerHTML : '';

  function applySettings() {
    const s = store.settings();
    cfg.rewardId = s.rewardId !== undefined ? s.rewardId : (baseCfg.rewardId || '');
    cfg.rewardTitle = s.rewardTitle !== undefined ? s.rewardTitle : baseCfg.rewardTitle;

    cfg.card.image = s.cardImage || baseCfg.card.image;
    cfg.card.badgeImage = s.badgeImage || '';
    cfg.stamp.image = s.stampImage || baseCfg.stamp.image;
    cfg.texts.title = s.title !== undefined ? s.title : baseCfg.texts.title;
    cfg.texts.footer = s.footer !== undefined ? s.footer : baseCfg.texts.footer;
    cfg.texts.font = s.fontFamily || baseCfg.texts.font || '"Montserrat", sans-serif';
    cfg.texts.color = s.textColor || baseCfg.texts.color || '#594a9c';

    if (cfg.chat) {
      cfg.chat.enabled = s.chatEnabled !== undefined ? !!s.chatEnabled : (baseCfg.chat.enabled !== false);
      cfg.chat.command = s.chatCommand !== undefined ? s.chatCommand : baseCfg.chat.command;
      cfg.chat.cooldownSec =
        s.chatCooldown !== undefined ? Math.max(0, Number(s.chatCooldown) || 0) : baseCfg.chat.cooldownSec;
      cfg.chat.notifyStamp = s.notifyStamp !== undefined ? s.notifyStamp : (baseCfg.chat.notifyStamp !== false);
      cfg.chat.notifyComplete = s.notifyComplete !== undefined ? s.notifyComplete : (baseCfg.chat.notifyComplete !== false);
      cfg.chat.onStamp = s.onStamp !== undefined ? s.onStamp : baseCfg.chat.onStamp;
      cfg.chat.onComplete = s.onComplete !== undefined ? s.onComplete : baseCfg.chat.onComplete;
      cfg.chat.onCommand = s.onCommand !== undefined ? s.onCommand : baseCfg.chat.onCommand;
      cfg.chat.onCommandEmpty = s.onCommandEmpty !== undefined ? s.onCommandEmpty : baseCfg.chat.onCommandEmpty;
    }

    if (cfg.sounds) {
      cfg.sounds.stamp = s.soundStamp !== undefined ? s.soundStamp : baseCfg.sounds.stamp;
      cfg.sounds.complete = s.soundComplete !== undefined ? s.soundComplete : baseCfg.sounds.complete;
      cfg.sounds.volume = s.soundVolume !== undefined ? s.soundVolume : baseCfg.sounds.volume;
    }
  }

  function place(el, pos) {
    el.style.left = pos.x + '%';
    el.style.top = pos.y + '%';
  }

  function setupCard() {
    wrap.style.setProperty('--w', cfg.card.width + 'px');
    wrap.style.setProperty('--aspect', cfg.card.aspect);
    wrap.style.setProperty('--stamp', cfg.stamp.size + '%');
    wrap.style.setProperty('--font-family', cfg.texts.font || '"Montserrat", sans-serif');
    wrap.style.setProperty('--text-color', cfg.texts.color || '#594a9c');
    $('card-bg').src = cfg.card.image;
    for (const key of ['title', 'owner', 'footer']) place($(key), cfg.layout[key]);
    $('title').textContent = cfg.texts.title;
    $('footer').textContent = cfg.texts.footer;
    banner.textContent = cfg.texts.complete;

    const badge = $('badge-twitch');
    if (badge) {
      if (cfg.card.badgeImage) {
        const img = document.createElement('img');
        img.src = cfg.card.badgeImage;
        badge.replaceChildren(img);
      } else {
        badge.innerHTML = defaultBadgeHtml;
      }
    }
  }

  const tiltFor = (i) => ((i * 37) % (2 * cfg.stamp.maxTilt + 1)) - cfg.stamp.maxTilt;

  function stampImg(i) {
    const img = document.createElement('img');
    img.className = 'stamp';
    img.src = cfg.stamp.image;
    img.style.transform = `rotate(${tiltFor(i)}deg)`;
    return img;
  }

  function getTierIndex(cardNum) {
    const tiers = cfg.tiers || [{ id: 'normal', name: 'Обычная', minCard: 1 }];
    let idx = 0;
    for (let i = 0; i < tiers.length; i++) {
      if (cardNum >= tiers[i].minCard) idx = i;
    }
    return idx;
  }

  function render(item) {
    const tiers = cfg.tiers || [{ id: 'normal', name: 'Обычная', minCard: 1 }];
    const tierIdx = getTierIndex(item.cardNum || 1);
    const currentTier = tiers[tierIdx];
    const prevTier = tierIdx > 0 ? tiers[tierIdx - 1] : null;

    cardRim.className = 'tier-' + currentTier.id;

    const prevEl = $('card-prev');
    if (prevTier) {
      prevEl.hidden = false;
      prevEl.className = 'tier-' + prevTier.id;
    } else {
      prevEl.hidden = true;
    }

    $('owner').textContent = cfg.texts.owner.replace('{name}', item.name);
    banner.hidden = true;
    slotsEl.replaceChildren();
    for (let i = 0; i < cfg.totalStamps; i++) {
      const slot = document.createElement('div');
      slot.className = 'slot';
      place(slot, cfg.slots[i] || { x: 50, y: 50 });
      if (cfg.stamp.emptyImage) {
        const empty = document.createElement('img');
        empty.src = cfg.stamp.emptyImage;
        slot.append(empty);
      } else {
        slot.classList.add('slot-default');
      }
      if (i < item.before) slot.append(stampImg(i));
      slotsEl.append(slot);
    }
  }

  function confetti() {
    const box = $('confetti');
    const colors = ['#ff6b9d', '#ffd166', '#6bcBff', '#b28dff', '#7ae582', '#ffffff'];
    for (let i = 0; i < 90; i++) {
      const p = document.createElement('i');
      p.style.background = colors[i % colors.length];
      box.append(p);
      const angle = Math.random() * Math.PI * 2;
      const dist = 200 + Math.random() * 500;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 200;
      const spin = (Math.random() - 0.5) * 1440;
      p.animate(
        [
          { transform: 'translate(0,0) rotate(0)', opacity: 1 },
          { transform: `translate(${dx}px,${dy}px) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${dx * 1.2}px,${dy + 900}px) rotate(${spin}deg)`, opacity: 0 },
        ],
        { duration: 2200 + Math.random() * 1800, easing: 'cubic-bezier(.2,.6,.4,1)' }
      ).onfinish = () => p.remove();
    }
  }

  async function play(item) {
    render(item);
    wrap.hidden = false;
    await wrap.animate(
      [
        { transform: 'translateY(110vh) rotate(-14deg)' },
        { transform: 'translateY(0) rotate(0)' },
      ],
      { duration: 750, easing: 'cubic-bezier(.2,.9,.3,1.1)' }
    ).finished;
    await sleep(500);

    const i = item.before;
    const img = stampImg(i);
    slotsEl.children[i].append(img);
    await img.animate(
      [
        { transform: `scale(3.4) rotate(${tiltFor(i) - 35}deg)`, opacity: 0 },
        { transform: `scale(1) rotate(${tiltFor(i)}deg)`, opacity: 1 },
      ],
      { duration: 280, easing: 'cubic-bezier(.6,0,.9,.4)' }
    ).finished;
    sound.play(cfg.sounds.stamp, cfg.sounds.volume, 'stamp');
    slotsEl.children[i].classList.add('hit');
    await wrap.animate(
      [
        { transform: 'translate(0,0) scale(1)' },
        { transform: 'translate(-6px,8px) scale(.985)' },
        { transform: 'translate(5px,-4px) scale(1.005)' },
        { transform: 'translate(-2px,2px)' },
        { transform: 'translate(0,0)' },
      ],
      { duration: 320 }
    ).finished;

    if (item.completed) {
      await sleep(400);
      banner.hidden = false;
      banner.animate(
        [
          { transform: 'translate(-50%,-50%) scale(0) rotate(-12deg)' },
          { transform: 'translate(-50%,-50%) scale(1) rotate(-4deg)' },
        ],
        { duration: 450, easing: 'cubic-bezier(.3,1.6,.5,1)' }
      );
      sound.play(cfg.sounds.complete, cfg.sounds.volume, 'fanfare');
      confetti();
      await sleep(cfg.timing.completeMs);
    }

    await sleep(cfg.timing.holdMs);
    await wrap.animate(
      [
        { transform: 'translateY(0) rotate(0)' },
        { transform: 'translateY(110vh) rotate(10deg)' },
      ],
      { duration: 550, easing: 'cubic-bezier(.6,0,.9,.4)' }
    ).finished;
    wrap.hidden = true;
  }

  const queue = [];
  let busy = false;
  let broadcasterId = null;
  let connectGen = 0;
  const chatCooldowns = new Map();

  async function drain() {
    if (busy) return;
    busy = true;
    while (queue.length) {
      try {
        await play(queue.shift());
      } catch (e) {
        console.error(e);
        wrap.hidden = true;
      }
    }
    busy = false;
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

  function addStamp(userId, name, notifyChat = false) {
    const item = store.addStamp(userId, name, cfg.totalStamps);
    queue.push(item);
    drain();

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

  function onChatMessage(ev) {
    if (!cfg.chat || !cfg.chat.enabled || !cfg.chat.command) return;
    const text = (ev.message && ev.message.text ? ev.message.text : '').trim().toLowerCase();
    const cmd = cfg.chat.command.trim().toLowerCase();
    if (!cmd || (text !== cmd && !text.startsWith(cmd + ' '))) return;

    const uid = ev.chatter_user_id;
    const now = Date.now();
    const cdMs = (cfg.chat.cooldownSec !== undefined ? cfg.chat.cooldownSec : 10) * 1000;
    if (now - (chatCooldowns.get(uid) || 0) < cdMs) return;
    chatCooldowns.set(uid, now);

    const name = ev.chatter_user_name || ev.chatter_user_login;
    const u = store.users()[uid];
    if (!u || (!u.stamps && !u.completed)) {
      return sendChat(formatChat(cfg.chat.onCommandEmpty, { name, stamps: 0, completed: 0, tier: '' }));
    }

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

  const testStamp = (name) => addStamp('test:' + name.toLowerCase(), name, false);

  function status(state, text) {
    store.setStatus(state, text);
    console.log(`[loyalty-card] ${state}: ${text}`);
  }

  function fatal(text) {
    $('fatal').hidden = false;
    $('fatal').textContent = text;
    status('error', text);
  }

  function disconnectWaitingAuth() {
    connectGen++;
    eventsub.stop();
    broadcasterId = null;
    status('auth', 'Подключи Twitch в док-панели (admin.html)');
  }

  async function connect() {
    const gen = ++connectGen;
    eventsub.stop();
    broadcasterId = null;

    if (!auth.getClientId()) {
      return status('error', 'Client ID не задан (см. расширенные настройки admin.html)');
    }
    if (!auth.hasToken()) {
      return status('auth', 'Подключи Twitch в док-панели (admin.html)');
    }

    for (;;) {
      if (gen !== connectGen) return;
      try {
        if (!auth.hasToken()) {
          return disconnectWaitingAuth();
        }
        const me = await auth.validate();
        if (gen !== connectGen) return;
        broadcasterId = me.user_id;
        eventsub.start({
          userId: me.user_id,
          getToken: auth.getToken,
          refresh: auth.refresh,
          onEvent: onRedemption,
          onChat: onChatMessage,
          onStatus: status,
          onFatalStatus: (msg) => {
            status('error', msg);
          },
          onAuthLost: () => {
            if (gen === connectGen) disconnectWaitingAuth();
          },
        });
        return;
      } catch (e) {
        if (gen !== connectGen) return;
        if (e instanceof auth.AuthLost) {
          return disconnectWaitingAuth();
        }
        status('error', e.message);
        await sleep(5000);
      }
    }
  }

  function start() {
    applySettings();
    setupCard();
    store.onCommand((cmd) => cmd.type === 'stamp' && testStamp(cmd.name));

    const isDemo = params.has('demo');
    const isDebug = Boolean(cfg.debug.wsUrl);

    window.addEventListener('storage', (e) => {
      if (e.key === store.SETTINGS) {
        const prevChatEnabled = cfg.chat ? cfg.chat.enabled : false;
        const prevClientId = auth.getClientId();
        applySettings();
        setupCard();

        if (!isDemo && !isDebug) {
          const nextClientId = auth.getClientId();
          const nextChatEnabled = cfg.chat ? cfg.chat.enabled : false;
          if (nextClientId !== prevClientId) {
            if (auth.hasToken()) connect();
            else disconnectWaitingAuth();
          } else if (nextChatEnabled !== prevChatEnabled && broadcasterId) {
            connect();
          }
        }
      } else if (e.key === auth.KEY && !isDemo && !isDebug) {
        if (e.newValue) connect();
        else disconnectWaitingAuth();
      }
    });

    if (cfg.slots.length < cfg.totalStamps) {
      return fatal(`В config.js слотов (${cfg.slots.length}) меньше, чем totalStamps (${cfg.totalStamps})`);
    }

    if (isDemo) {
      status('demo', 'Демо-режим: Twitch не подключён');
      testStamp('Demo_Viewer');
      window.addEventListener('keydown', (e) => e.code === 'Space' && testStamp('Demo_Viewer'));
      window.addEventListener('click', () => testStamp('Demo_Viewer'));
      return;
    }

    if (isDebug) {
      return eventsub.start({
        userId: '1',
        getToken: async () => 'mock',
        refresh: async () => {},
        onEvent: onRedemption,
        onChat: onChatMessage,
        onStatus: status,
        onAuthLost: () => {},
      });
    }

    if (!auth.getClientId()) {
      return fatal('Укажи Client ID в расширенных настройках admin.html или в config.js');
    }

    connect();
    setInterval(() => {
      if (!auth.hasToken()) return;
      auth.validate().catch((e) => {
        if (e instanceof auth.AuthLost) {
          disconnectWaitingAuth();
        }
      });
    }, 60 * 60 * 1000);
  }

  start();
})();

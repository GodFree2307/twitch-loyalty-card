// Оверлей: отрисовка карточки, анимации, позиция/масштаб/слоты, медиа из IndexedDB и подписка на LC.controller.
(function () {
  const cfg = window.LC_CONFIG;
  const baseCfg = JSON.parse(JSON.stringify(cfg));
  const { store, media, sound, eventsub, controller } = window.LC;
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const params = new URLSearchParams(location.search);

  const stage = $('stage');
  const wrap = $('card-wrap');
  const cardRim = $('card-rim');
  const slotsEl = $('slots');
  const banner = $('banner');
  const defaultBadgeHtml = $('badge-twitch') ? $('badge-twitch').innerHTML : '';

  let obsVisible = true;
  let migrated = false;
  let lastMediaRev = null;
  let applySeq = 0;

  window.addEventListener('obsSourceVisibleChanged', (e) => {
    if (e && e.detail && typeof e.detail.visible === 'boolean') {
      obsVisible = e.detail.visible;
    }
  });

  async function applySettings() {
    const seq = ++applySeq;
    if (!migrated && media && media.migrateFromSettings) {
      migrated = true;
      await media.migrateFromSettings(store);
    }

    const s = store.settings();
    if (lastMediaRev !== null && s.mediaRev !== lastMediaRev && media && media.revokeCache) {
      media.revokeCache();
    }
    lastMediaRev = s.mediaRev || null;

    const resolve = (val, fallback) =>
      val ? (media && media.resolveUrl ? media.resolveUrl(val) : Promise.resolve(val)) : Promise.resolve(fallback);

    const [cardImg, badgeImg, stampImg, sndStamp, sndComplete] = await Promise.all([
      resolve(s.cardImage, baseCfg.card.image),
      resolve(s.badgeImage, ''),
      resolve(s.stampImage, baseCfg.stamp.image),
      resolve(s.soundStamp, baseCfg.sounds.stamp),
      resolve(s.soundComplete, baseCfg.sounds.complete),
    ]);

    if (seq !== applySeq) return;

    cfg.totalStamps = Math.max(1, Math.min(20, parseInt(s.totalStamps, 10) || baseCfg.totalStamps));
    cfg.slots = window.LC.computeSlots ? window.LC.computeSlots(cfg.totalStamps) : baseCfg.slots;
    cfg.stamp.size = window.LC.stampSizeFor ? window.LC.stampSizeFor(cfg.totalStamps) : baseCfg.stamp.size;

    const scale = Math.min(1.4, Math.max(0.5, Number(s.cardScale) || baseCfg.card.scale || 1));
    cfg.card.scale = scale;
    cfg.card.width = Math.round(baseCfg.card.width * scale);
    cfg.card.position = s.cardPosition || baseCfg.card.position || 'center';

    cfg.card.image = cardImg || baseCfg.card.image;
    cfg.card.badgeImage = badgeImg || '';
    cfg.stamp.image = stampImg || baseCfg.stamp.image;
    cfg.texts.title = s.title !== undefined ? s.title : baseCfg.texts.title;
    cfg.texts.footer = s.footer !== undefined ? s.footer : baseCfg.texts.footer;
    cfg.texts.complete = s.completeText !== undefined ? s.completeText : baseCfg.texts.complete;
    cfg.texts.font = s.fontFamily || baseCfg.texts.font || '"Montserrat", sans-serif';
    cfg.texts.color = s.textColor || baseCfg.texts.color || '#594a9c';

    if (cfg.sounds) {
      cfg.sounds.stamp = sndStamp || baseCfg.sounds.stamp;
      cfg.sounds.complete = sndComplete || baseCfg.sounds.complete;
      cfg.sounds.volume = s.soundVolume !== undefined ? s.soundVolume : baseCfg.sounds.volume;
    }
  }

  function place(el, pos) {
    el.style.left = pos.x + '%';
    el.style.top = pos.y + '%';
  }

  function setupCard() {
    if (stage) {
      stage.className = 'pos-' + (cfg.card.position || 'center');
    }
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
    if (!obsVisible) return;
    const fromTop = String(cfg.card.position || '').startsWith('top-');
    const offY = fromTop ? '-110vh' : '110vh';

    render(item);
    wrap.hidden = false;
    await wrap.animate(
      [
        { transform: `translateY(${offY}) rotate(${fromTop ? '14deg' : '-14deg'})` },
        { transform: 'translateY(0) rotate(0)' },
      ],
      { duration: 750, easing: 'cubic-bezier(.2,.9,.3,1.1)' }
    ).finished;

    if (!item.previewOnly) {
      await sleep(500);

      const i = item.before;
      if (slotsEl.children[i]) {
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
      }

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
    }

    await sleep(cfg.timing.holdMs);
    await wrap.animate(
      [
        { transform: 'translateY(0) rotate(0)' },
        { transform: `translateY(${offY}) rotate(${fromTop ? '-10deg' : '10deg'})` },
      ],
      { duration: 550, easing: 'cubic-bezier(.6,0,.9,.4)' }
    ).finished;
    wrap.hidden = true;
  }

  const queue = [];
  const seenPlayIds = new Set();
  const seenOrder = [];
  let busy = false;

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

  function enqueuePlay(item) {
    if (!item) return;
    if (item.playId) {
      if (seenPlayIds.has(item.playId)) return;
      seenPlayIds.add(item.playId);
      seenOrder.push(item.playId);
      if (seenOrder.length > 50) {
        seenPlayIds.delete(seenOrder.shift());
      }
    }
    if (!obsVisible) return;
    queue.push(item);
    drain();
  }

  function demoStamp(name) {
    const item = store.addStamp('test:' + name.toLowerCase(), name, cfg.totalStamps);
    enqueuePlay(item);
  }

  function fatal(text) {
    $('fatal').hidden = false;
    $('fatal').textContent = text;
    store.setStatus('error', text);
  }

  async function refreshSettings() {
    await applySettings();
    setupCard();
  }

  async function start() {
    await refreshSettings();

    if (cfg.slots.length < cfg.totalStamps) {
      return fatal(`В config.js слотов (${cfg.slots.length}) меньше, чем totalStamps (${cfg.totalStamps})`);
    }

    if (params.has('demo')) {
      store.setStatus('demo', 'Демо-режим: Twitch не подключён');
      window.addEventListener('storage', (e) => {
        if (e.key === store.SETTINGS) refreshSettings();
      });
      demoStamp('Demo_Viewer');
      window.addEventListener('keydown', (e) => e.code === 'Space' && demoStamp('Demo_Viewer'));
      window.addEventListener('click', () => demoStamp('Demo_Viewer'));
      return;
    }

    if (cfg.debug.wsUrl) {
      return eventsub.start({
        userId: '1',
        getToken: async () => 'mock',
        refresh: async () => {},
        onEvent: (ev) => {
          controller._applyRuntimeConfig();
          controller._onRedemption(ev);
        },
        onChat: (ev) => {
          controller._applyRuntimeConfig();
          controller._onChatMessage(ev);
        },
        onStatus: (state, text) => store.setStatus(state, text),
        onAuthLost: () => {},
      });
    }

    controller.start({
      role: 'overlay',
      onPlay: enqueuePlay,
      onSettings: refreshSettings,
      onReload: () => location.reload(),
    });
  }

  start();
})();

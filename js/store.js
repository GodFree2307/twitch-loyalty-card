// Хранилище в localStorage: счётчики штампов, виденные события, статус оверлея и настройки.
// Общее для overlay.html и admin.html (они должны открываться с одного origin).
(function () {
  const USERS = 'lc.users';
  const SEEN = 'lc.seen';
  const STATUS = 'lc.status';
  const CMD = 'lc.cmd';
  const SETTINGS = 'lc.settings';

  function read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) || fallback;
    } catch {
      return fallback;
    }
  }
  function write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }
  function tryWrite(key, value) {
    try {
      write(key, value);
      return true;
    } catch (e) {
      console.warn('[loyalty-card] не удалось записать в localStorage:', key, e);
      return false;
    }
  }

  const store = {
    users: () => read(USERS, {}),
    saveUsers(users) {
      try {
        write(USERS, users);
        return true;
      } catch (e) {
        // Если память заполнена, сначала подчищаем журнал виденных событий и пробуем ещё раз.
        console.warn('[loyalty-card] quota при сохранении зрителей, чищу журнал lc.seen', e);
        try {
          const seen = read(SEEN, []);
          write(SEEN, Array.isArray(seen) ? seen.slice(-50) : []);
          write(USERS, users);
          return true;
        } catch (e2) {
          console.error('[loyalty-card] не удалось сохранить зрителей:', e2);
          return false;
        }
      }
    },

    settings: () => read(SETTINGS, {}),
    saveSettings: (s) => write(SETTINGS, s),

    addStamp(id, name, total) {
      const users = store.users();
      const u = users[id] || { name, stamps: 0, completed: 0 };
      const cardNum = (u.completed | 0) + 1;
      const before = Math.min(Math.max(u.stamps | 0, 0), total - 1);
      const completed = before + 1 >= total;
      u.name = name;
      u.stamps = completed ? 0 : before + 1;
      if (completed) u.completed = (u.completed | 0) + 1;
      u.updatedAt = Date.now();
      users[id] = u;
      store.saveUsers(users);
      const playId = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      return { name, before, completed, cardNum, playId };
    },

    alreadySeen(eventId) {
      if (!eventId) return false;
      const seen = read(SEEN, []);
      const list = Array.isArray(seen) ? seen : [];
      if (list.includes(eventId)) return true;
      list.push(eventId);
      tryWrite(SEEN, list.slice(-300));
      return false;
    },

    status: () => read(STATUS, null),
    setStatus(state, text) {
      const st = { state, text, at: Date.now() };
      tryWrite(STATUS, st);
      return st;
    },

    sendCommand(cmd) {
      const payload = { ...cmd, nonce: cmd.nonce || (Date.now() + '-' + Math.random()) };
      tryWrite(CMD, payload);
      return payload;
    },
    onCommand(handler) {
      window.addEventListener('storage', (e) => {
        if (e.key !== CMD || !e.newValue) return;
        try {
          handler(JSON.parse(e.newValue));
        } catch {}
      });
    },

    USERS,
    SEEN,
    STATUS,
    CMD,
    SETTINGS,
  };

  window.LC = window.LC || {};
  window.LC.store = store;
})();

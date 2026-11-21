// Хранилище в localStorage: счётчики штампов, виденные события, статус оверлея и настройки.
// Общее для index.html и admin.html (они должны открываться с одного origin).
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

  const store = {
    users: () => read(USERS, {}),
    saveUsers: (users) => write(USERS, users),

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
      return { name, before, completed, cardNum };
    },

    alreadySeen(eventId) {
      const seen = read(SEEN, []);
      if (seen.includes(eventId)) return true;
      seen.push(eventId);
      write(SEEN, seen.slice(-300));
      return false;
    },

    status: () => read(STATUS, null),
    setStatus(state, text) {
      write(STATUS, { state, text, at: Date.now() });
    },

    sendCommand(cmd) {
      write(CMD, { ...cmd, nonce: Date.now() + Math.random() });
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
    STATUS,
    SETTINGS,
  };

  window.LC = window.LC || {};
  window.LC.store = store;
})();

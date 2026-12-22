// Хранилище медиафайлов (картинки и звуки) в IndexedDB с автосжатием и миграцией из localStorage.
(function () {
  const DB_NAME = 'lc_media_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'assets';
  const IDB_PREFIX = 'idb:';
  const MEDIA_KEYS = ['cardImage', 'stampImage', 'badgeImage', 'soundStamp', 'soundComplete'];

  let dbPromise = null;
  const urlCache = new Map();

  function isIdbRef(val) {
    return typeof val === 'string' && val.startsWith(IDB_PREFIX);
  }
  function keyFromRef(val) {
    return isIdbRef(val) ? val.slice(IDB_PREFIX.length) : '';
  }
  function refForKey(key) {
    return IDB_PREFIX + key;
  }

  function hasIdb() {
    try {
      return typeof indexedDB !== 'undefined' && indexedDB !== null;
    } catch {
      return false;
    }
  }

  function openDb() {
    if (!hasIdb()) return Promise.reject(new Error('IndexedDB unavailable'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        dbPromise = null;
        return reject(e);
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error || new Error('IndexedDB open failed'));
      };
      req.onblocked = () => {
        dbPromise = null;
        reject(new Error('IndexedDB blocked'));
      };
    });
    return dbPromise;
  }

  function revokeCache(key) {
    if (key) {
      const old = urlCache.get(key);
      if (old) {
        try { URL.revokeObjectURL(old); } catch {}
        urlCache.delete(key);
      }
      return;
    }
    for (const u of urlCache.values()) {
      try { URL.revokeObjectURL(u); } catch {}
    }
    urlCache.clear();
  }

  async function get(key) {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('[loyalty-card] media.get failed:', key, e);
      return null;
    }
  }

  async function set(key, blob) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB put failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB put aborted'));
    });
    revokeCache(key);
    return refForKey(key);
  }

  async function del(key) {
    revokeCache(key);
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn('[loyalty-card] media.del failed:', key, e);
    }
  }

  async function clearAll() {
    revokeCache();
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (e) {
      console.warn('[loyalty-card] media.clearAll failed:', e);
    }
  }

  async function resolveUrl(val) {
    if (!val) return '';
    if (!isIdbRef(val)) return val;
    const key = keyFromRef(val);
    if (urlCache.has(key)) return urlCache.get(key);
    const blob = await get(key);
    if (!blob) return '';
    const url = URL.createObjectURL(blob);
    urlCache.set(key, url);
    return url;
  }

  function loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        const err = new Error('read_error');
        err.code = 'read_error';
        reject(err);
      };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        if (blob && blob.type === mime) return resolve(blob);
        canvas.toBlob((png) => resolve(png), 'image/png');
      }, mime, quality);
    });
  }

  function makeErr(code, extra) {
    const err = new Error(code);
    err.code = code;
    Object.assign(err, extra);
    return err;
  }

  async function compressImage(file, opts = {}) {
    if (!file) throw makeErr('read_error');
    const type = String(file.type || '').toLowerCase();
    const minPx = opts.minPx || 64;
    const maxPx = opts.maxPx || 512;
    const maxW = opts.maxW || 1400;
    const maxH = opts.maxH || 900;
    const quality = opts.quality !== undefined ? opts.quality : 0.88;

    // SVG сохраняем как есть, без растеризации.
    if (type === 'image/svg+xml') {
      const maxSvgBytes = opts.maxSvgBytes || 2 * 1024 * 1024;
      if (file.size > maxSvgBytes) {
        throw makeErr('too_big', { maxKb: Math.round(maxSvgBytes / 1024) });
      }
      return { blob: file, width: 0, height: 0 };
    }

    // Анимированные GIF не пропускаем через canvas, чтобы не потерять анимацию.
    if (type === 'image/gif') {
      const maxGifBytes = opts.maxGifBytes || (opts.square ? 2 * 1024 * 1024 : 5 * 1024 * 1024);
      if (file.size > maxGifBytes) {
        throw makeErr('too_big', { maxKb: Math.round(maxGifBytes / 1024) });
      }
      const img = await loadImageFromBlob(file);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (opts.square) {
        const ratio = w / h;
        if (ratio < 0.85 || ratio > 1.15) throw makeErr('not_square', { width: w, height: h });
        if (w < minPx || h < minPx) throw makeErr('too_small', { width: w, height: h, minPx });
      }
      return { blob: file, width: w, height: h };
    }

    const maxRawBytes = opts.maxRawBytes || (opts.square ? 5 * 1024 * 1024 : 10 * 1024 * 1024);
    if (file.size > maxRawBytes) {
      throw makeErr('too_big', { maxKb: Math.round(maxRawBytes / 1024) });
    }

    const img = await loadImageFromBlob(file);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) throw makeErr('read_error');

    let scale;
    if (opts.square) {
      const ratio = w / h;
      if (ratio < 0.85 || ratio > 1.15) throw makeErr('not_square', { width: w, height: h });
      if (w < minPx || h < minPx) throw makeErr('too_small', { width: w, height: h, minPx });
      scale = Math.min(1, maxPx / Math.max(w, h));
    } else {
      scale = Math.min(1, maxW / w, maxH / h);
    }

    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw makeErr('read_error');
    ctx.drawImage(img, 0, 0, tw, th);

    const blob = await canvasToBlob(canvas, 'image/webp', quality);
    if (!blob) throw makeErr('read_error');
    return { blob, width: tw, height: th };
  }

  function dataUrlToBlob(dataUrl) {
    const comma = dataUrl.indexOf(',');
    if (comma === -1) return null;
    const meta = dataUrl.slice(5, comma);
    const payload = dataUrl.slice(comma + 1);
    const isBase64 = meta.includes(';base64');
    const mime = meta.split(';')[0] || 'application/octet-stream';
    if (isBase64) {
      const bin = atob(payload);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(payload)], { type: mime });
  }

  async function migrateFromSettings(store) {
    if (!hasIdb()) return false;
    const s = store.settings();
    let migrated = false;
    for (const key of MEDIA_KEYS) {
      const val = s[key];
      if (typeof val === 'string' && val.startsWith('data:')) {
        try {
          const blob = dataUrlToBlob(val);
          if (!blob) continue;
          const ref = await set(key, blob);
          s[key] = ref;
          migrated = true;
        } catch (e) {
          console.warn('[loyalty-card] не удалось мигрировать медиа в IndexedDB:', key, e);
        }
      }
    }
    if (migrated) {
      s.mediaRev = Date.now();
      try {
        store.saveSettings(s);
      } catch (e) {
        console.warn('[loyalty-card] не удалось обновить ссылки после миграции:', e);
      }
    }
    return migrated;
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });
  }

  async function exportAllAsDataUrls() {
    const out = {};
    if (!hasIdb()) return out;
    for (const key of MEDIA_KEYS) {
      const blob = await get(key);
      if (blob) {
        try {
          out[key] = await blobToDataUrl(blob);
        } catch (e) {
          console.warn('[loyalty-card] не удалось экспортировать медиа:', key, e);
        }
      }
    }
    return out;
  }

  async function importFromDataUrls(map) {
    const refs = {};
    if (!map || typeof map !== 'object' || !hasIdb()) return refs;
    for (const key of MEDIA_KEYS) {
      const val = map[key];
      if (typeof val === 'string' && val.startsWith('data:')) {
        const blob = dataUrlToBlob(val);
        if (blob) {
          refs[key] = await set(key, blob);
        }
      }
    }
    return refs;
  }

  window.LC = window.LC || {};
  window.LC.media = {
    MEDIA_KEYS,
    isIdbRef,
    keyFromRef,
    refForKey,
    hasIdb,
    get,
    set,
    del,
    clearAll,
    resolveUrl,
    revokeCache,
    compressImage,
    migrateFromSettings,
    exportAllAsDataUrls,
    importFromDataUrls,
  };
})();

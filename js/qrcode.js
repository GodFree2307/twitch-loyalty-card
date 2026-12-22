// Генератор QR-кодов (ISO/IEC 18004, Byte mode UTF-8, версии 1–6) без внешних зависимостей.
(function () {
  // [version, size, totalCodewords, dataCodewords, eccPerBlock, numBlocks, alignmentPos, ecFormatBits]
  // ecFormatBits: 0 (00) = M, 1 (01) = L
  const VERSIONS = [
    [1, 21, 26, 16, 10, 1, null, 0],
    [2, 25, 44, 28, 16, 1, 18, 0],
    [3, 29, 70, 44, 26, 1, 22, 0],
    [4, 33, 100, 64, 18, 2, 26, 0],
    [5, 37, 134, 86, 24, 2, 30, 0],
    [6, 41, 172, 108, 16, 4, 34, 0],
    [6, 41, 172, 136, 18, 2, 34, 1],
  ];

  // Таблицы GF(256) с примитивным полиномом x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      EXP[i + 255] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
  }

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(degree) {
    let gen = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(gen.length + 1).fill(0);
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= gfMul(gen[j], EXP[i]);
      }
      gen = next;
    }
    return gen;
  }

  function rsRemainder(data, eccLen) {
    const gen = rsGenerator(eccLen);
    const rem = data.slice();
    for (let i = 0; i < eccLen; i++) rem.push(0);
    for (let i = 0; i < data.length; i++) {
      const coef = rem[i];
      if (coef !== 0) {
        for (let j = 1; j < gen.length; j++) {
          rem[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return rem.slice(data.length);
  }

  function pickVersion(byteLen) {
    // В Byte mode для версий 1–9 заголовок: 4 бита режим + 8 бит длина = 12 бит (1.5 байта).
    // Вместимость = dataCodewords - 2 (с учётом терминатора/выравнивания до байта).
    for (const v of VERSIONS) {
      if (byteLen <= v[3] - 2) return v;
    }
    throw new Error('QR payload too long: ' + byteLen + ' bytes (max 134)');
  }

  function pushBits(bits, value, count) {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((value >>> i) & 1);
    }
  }

  function buildCodewords(bytes, spec) {
    const dataCap = spec[3];
    const eccPerBlock = spec[4];
    const numBlocks = spec[5];
    const totalBits = dataCap * 8;

    const bits = [];
    pushBits(bits, 0b0100, 4); // Byte mode
    pushBits(bits, bytes.length, 8);
    for (let i = 0; i < bytes.length; i++) pushBits(bits, bytes[i], 8);

    const termLen = Math.min(4, totalBits - bits.length);
    pushBits(bits, 0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }
    for (let i = 0; data.length < dataCap; i++) {
      data.push(i % 2 === 0 ? 0xec : 0x11);
    }

    const blockDataLen = dataCap / numBlocks;
    const dataBlocks = [];
    const eccBlocks = [];
    for (let b = 0; b < numBlocks; b++) {
      const slice = data.slice(b * blockDataLen, (b + 1) * blockDataLen);
      dataBlocks.push(slice);
      eccBlocks.push(rsRemainder(slice, eccPerBlock));
    }

    const out = [];
    for (let i = 0; i < blockDataLen; i++) {
      for (let b = 0; b < numBlocks; b++) out.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < eccPerBlock; i++) {
      for (let b = 0; b < numBlocks; b++) out.push(eccBlocks[b][i]);
    }
    return out;
  }

  function createMatrix(size) {
    const mods = [];
    const isFunc = [];
    for (let r = 0; r < size; r++) {
      mods.push(new Uint8Array(size));
      isFunc.push(new Uint8Array(size));
    }
    return { size, mods, isFunc };
  }

  function setFunc(m, r, c, dark) {
    m.mods[r][c] = dark ? 1 : 0;
    m.isFunc[r][c] = 1;
  }

  function placeFinder(m, top, left) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= m.size || c < 0 || c >= m.size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inOuter &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(m, r, c, dark);
      }
    }
  }

  function placeAlignment(m, cr, cc) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        setFunc(m, cr + dr, cc + dc, dark);
      }
    }
  }

  function drawFunctionPatterns(m, version, alignPos) {
    const s = m.size;
    placeFinder(m, 0, 0);
    placeFinder(m, 0, s - 7);
    placeFinder(m, s - 7, 0);

    for (let i = 8; i < s - 8; i++) {
      const dark = i % 2 === 0;
      setFunc(m, 6, i, dark);
      setFunc(m, i, 6, dark);
    }

    if (alignPos !== null) {
      placeAlignment(m, alignPos, alignPos);
    }

    // Тёмный модуль (всегда 1)
    setFunc(m, 4 * version + 9, 8, true);

    // Резерв под format information
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        if (!m.isFunc[8][i]) setFunc(m, 8, i, false);
        if (!m.isFunc[i][8]) setFunc(m, i, 8, false);
      }
    }
    for (let i = s - 8; i < s; i++) {
      setFunc(m, 8, i, false);
    }
    for (let i = s - 7; i < s; i++) {
      setFunc(m, i, 8, false);
    }
  }

  function placeCodewords(m, codewords) {
    const s = m.size;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let right = s - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < s; step++) {
        const r = upward ? s - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (!m.isFunc[r][c]) {
            let bit = 0;
            if (bitIdx < totalBits) {
              bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            m.mods[r][c] = bit;
          }
        }
      }
      upward = !upward;
    }
  }

  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function applyMask(m, mask) {
    const s = m.size;
    for (let r = 0; r < s; r++) {
      for (let c = 0; c < s; c++) {
        if (!m.isFunc[r][c] && maskBit(mask, r, c)) {
          m.mods[r][c] ^= 1;
        }
      }
    }
  }

  function formatBits(ecFormatBits, mask) {
    const data = (ecFormatBits << 3) | mask;
    let d = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((d >>> i) & 1) d ^= 0x537 << (i - 10);
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  function writeFormatInfo(m, ecFormatBits, mask) {
    const s = m.size;
    const bits = formatBits(ecFormatBits, mask);
    const bit = (k) => (bits >>> k) & 1;

    // Копия 1 (вокруг левого верхнего finder)
    for (let i = 0; i <= 5; i++) m.mods[8][i] = bit(14 - i);
    m.mods[8][7] = bit(8);
    m.mods[8][8] = bit(7);
    m.mods[7][8] = bit(6);
    for (let i = 0; i <= 5; i++) m.mods[5 - i][8] = bit(5 - i);

    // Копия 2 (внизу слева и вверху справа)
    for (let i = 0; i <= 6; i++) m.mods[s - 1 - i][8] = bit(14 - i);
    for (let i = 0; i <= 7; i++) m.mods[8][s - 8 + i] = bit(7 - i);
  }

  function finderPenalty(line) {
    let score = 0;
    const n = line.length;
    for (let i = 0; i <= n - 11; i++) {
      const p1 =
        line[i] === 1 &&
        line[i + 1] === 0 &&
        line[i + 2] === 1 &&
        line[i + 3] === 1 &&
        line[i + 4] === 1 &&
        line[i + 5] === 0 &&
        line[i + 6] === 1 &&
        line[i + 7] === 0 &&
        line[i + 8] === 0 &&
        line[i + 9] === 0 &&
        line[i + 10] === 0;
      const p2 =
        line[i] === 0 &&
        line[i + 1] === 0 &&
        line[i + 2] === 0 &&
        line[i + 3] === 0 &&
        line[i + 4] === 1 &&
        line[i + 5] === 0 &&
        line[i + 6] === 1 &&
        line[i + 7] === 1 &&
        line[i + 8] === 1 &&
        line[i + 9] === 0 &&
        line[i + 10] === 1;
      if (p1 || p2) score += 40;
    }
    return score;
  }

  function penaltyScore(m) {
    const s = m.size;
    let score = 0;

    // Правило 1: серии одного цвета >= 5
    for (let r = 0; r < s; r++) {
      let runColor = m.mods[r][0];
      let runLen = 1;
      for (let c = 1; c < s; c++) {
        if (m.mods[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runColor = m.mods[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }
    for (let c = 0; c < s; c++) {
      let runColor = m.mods[0][c];
      let runLen = 1;
      for (let r = 1; r < s; r++) {
        if (m.mods[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) score += 3 + (runLen - 5);
          runColor = m.mods[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) score += 3 + (runLen - 5);
    }

    // Правило 2: квадраты 2×2
    for (let r = 0; r < s - 1; r++) {
      for (let c = 0; c < s - 1; c++) {
        const v = m.mods[r][c];
        if (v === m.mods[r][c + 1] && v === m.mods[r + 1][c] && v === m.mods[r + 1][c + 1]) {
          score += 3;
        }
      }
    }

    // Правило 3: шаблоны, похожие на finder
    for (let r = 0; r < s; r++) {
      score += finderPenalty(m.mods[r]);
    }
    const col = new Uint8Array(s);
    for (let c = 0; c < s; c++) {
      for (let r = 0; r < s; r++) col[r] = m.mods[r][c];
      score += finderPenalty(col);
    }

    // Правило 4: баланс тёмных и светлых модулей
    let dark = 0;
    for (let r = 0; r < s; r++) {
      for (let c = 0; c < s; c++) dark += m.mods[r][c];
    }
    const pct = (dark * 100) / (s * s);
    const k = Math.floor(Math.abs(pct - 50) / 5);
    score += k * 10;

    return score;
  }

  function encode(text) {
    const bytes = new TextEncoder().encode(String(text));
    const spec = pickVersion(bytes.length);
    const [version, size, , , , , alignPos, ecFormatBits] = spec;
    const codewords = buildCodewords(bytes, spec);

    const m = createMatrix(size);
    drawFunctionPatterns(m, version, alignPos);
    placeCodewords(m, codewords);

    let bestMask = 0;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      applyMask(m, mask);
      writeFormatInfo(m, ecFormatBits, mask);
      const sc = penaltyScore(m);
      if (sc < bestScore) {
        bestScore = sc;
        bestMask = mask;
      }
      applyMask(m, mask);
    }

    applyMask(m, bestMask);
    writeFormatInfo(m, ecFormatBits, bestMask);

    return {
      version,
      size,
      ecLevel: ecFormatBits === 0 ? 'M' : 'L',
      mask: bestMask,
      modules: Array.from(m.mods, (row) => Array.from(row, (v) => v === 1)),
    };
  }

  function toSvg(text, pxSize = 180) {
    const qr = encode(text);
    const quiet = 4;
    const total = qr.size + quiet * 2;
    const parts = [];
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
        }
      }
    }
    const s = Math.max(64, Number(pxSize) || 180);
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" ` +
      `width="${s}" height="${s}" shape-rendering="crispEdges" role="img" aria-label="QR">` +
      `<rect width="${total}" height="${total}" fill="#ffffff"/>` +
      `<path d="${parts.join('')}" fill="#120f24"/></svg>`
    );
  }

  window.LC = window.LC || {};
  window.LC.qrcode = { encode, toSvg };
})();

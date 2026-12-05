// Extrae "Razón Social" y "Descripción" a partir de la estructura que devuelve Tesseract
// (blocks -> paragraphs -> lines -> words, cada uno con bbox {x0,y0,x1,y1}).
// Sin dependencias: se usa tanto en el navegador como en Node (pruebas).
(function (root) {
  // Marcas del final de la descripción: el monto en letras ("... y 49/100 Soles"), "Son:", observaciones.
  // (No se usan palabras sueltas como SUNAT o total, porque pueden aparecer dentro de la descripción.)
  const STOP = /(\d{1,3}\s*\/\s*100)|\bson\s*:|observaciones\s+de|informaci[oó]n\s+adicional|\b(d[oó]lares|soles)\s*(americanos)?\s*$|\b(mil|millones|ciento|cientos|veinti\w*|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince)\b.*\b(d[oó]lares|soles)\b/i;
  const SKIP = /^(direcci[oó]n|moneda|fecha|ruc\b|atenci[oó]n|forma\s+de|gu[ií]a|nro|n[uú]mero|[ií]tem|c[oó]digo|und\b|cant|precio|valor|raz[oó]n|nombre|se[nñ]or)/i;

  function norm(s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, ''); }
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }

  // palabras limpias de una línea: sin ruido, sin duplicados, ordenadas por x
  function cleanWords(line) {
    let words = (line.words || []).filter(w => w.text && w.text.trim());
    words = words.filter(w => !(w.confidence < 40 && !/[A-Za-z0-9ÁÉÍÓÚÑáéíóúñ]{2,}/.test(w.text)));
    words = words.filter(w => !/^[|>_~\\/<\[\]!:.,'"`´‘’“”]+$/.test(w.text.trim()));
    words.sort((a, b) => b.confidence - a.confidence);
    const kept = [];
    for (const w of words) {
      const dup = kept.some(k => {
        const ox = Math.min(k.bbox.x1, w.bbox.x1) - Math.max(k.bbox.x0, w.bbox.x0);
        const oy = Math.min(k.bbox.y1, w.bbox.y1) - Math.max(k.bbox.y0, w.bbox.y0);
        return ox > 0.5 * Math.min(k.bbox.x1 - k.bbox.x0, w.bbox.x1 - w.bbox.x0) && oy > 0;
      });
      if (!dup) kept.push(w);
    }
    kept.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    return kept;
  }

  const joinText = ws => ws.map(w => w.text.trim().replace(/^[\[\]|{}<>_~]+|[\[\]|{}<>_~]+$/g, '')).filter(Boolean).join(' ').replace(/\s+/g, ' ').replace(/[\s|>_~]+$/, '').trim();

  // separar la línea en segmentos por huecos horizontales grandes (otras columnas)
  function segments(words) {
    if (!words.length) return [];
    const hs = words.map(w => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
    const mh = hs[Math.floor(hs.length / 2)] || 20;
    const groups = [[words[0]]];
    for (let i = 1; i < words.length; i++) {
      const gap = words[i].bbox.x0 - words[i - 1].bbox.x1;
      if (gap > mh * 1.8) groups.push([words[i]]); else groups[groups.length - 1].push(words[i]);
    }
    return groups.map(g => {
      const x0 = Math.min(...g.map(w => w.bbox.x0)), x1 = Math.max(...g.map(w => w.bbox.x1));
      const y0 = Math.min(...g.map(w => w.bbox.y0)), y1 = Math.max(...g.map(w => w.bbox.y1));
      return { words: g, text: joinText(g), x0, x1, y0, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, h: y1 - y0 };
    });
  }

  function flatten(data) {
    let blocks = data.blocks;
    if (!blocks || !blocks.length) blocks = (data.lines || []).map(l => ({ paragraphs: [{ lines: [l] }] }));
    const out = [];
    blocks.forEach((b, bi) => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => {
      const words = cleanWords(l);
      if (!words.length) return;
      out.push({ block: bi, words, full: joinText(words), segs: segments(words) });
    })));
    return out;
  }

  function rowsText(segs) {
    // une segmentos en filas (tolerando inclinación) y los ordena de izquierda a derecha
    const s = segs.slice().sort((a, b) => a.cy - b.cy);
    const rows = [];
    for (const g of s) {
      const r = rows[rows.length - 1];
      if (r && Math.abs(g.cy - r.cy) < 0.6 * Math.max(g.h, r.h)) r.items.push(g); else rows.push({ cy: g.cy, items: [g] });
    }
    return rows.map(r => r.items.sort((a, b) => a.x0 - b.x0).map(i => i.text).join(' ')).join(' ').replace(/\s+/g, ' ').trim();
  }

  // recorre segmentos consecutivos hacia abajo, desde el primero, mientras sigan "pegados" verticalmente
  function runFrom(cands, startIdx, acotar) {
    const first = cands[startIdx], acc = [first];
    const W = Math.max(first.x1 - first.x0, 200);
    const xl = first.x0 - 0.35 * W, xr = first.x1 + 0.15 * W;
    for (let i = startIdx + 1; i < cands.length; i++) {
      const prev = acc[acc.length - 1], cur = cands[i];
      if (STOP.test(cur.text)) break;
      if (cur.cy - prev.cy > 2.2 * Math.max(prev.h, cur.h)) break;
      if (acotar && (cur.x0 < xl || cur.x1 > xr)) continue;   // ignorar cosas de otras columnas
      acc.push(cur);
    }
    return acc;
  }

  function extract(data) {
    const lines = flatten(data);
    const res = { razon: '', descripcion: '', aviso: [], adivinada: false };

    // ---- Razón Social ----
    let idx = lines.findIndex(l => /raz[oó0]n\s*social/i.test(l.full) || /\bsocial\s*:/i.test(l.full));
    if (idx >= 0) {
      const m = lines[idx].full.match(/social\s*[:;.]?\s*(.*)$/i);
      let v = m ? m[1].trim() : '';
      if (!v) {
        const ref = lines[idx].segs[0];
        const next = lines.slice(idx + 1).find(l => l.segs[0] && Math.abs(l.segs[0].cy - ref.cy) < ref.h * 2.5);
        v = next ? next.full : '';
      }
      res.razon = v.replace(/^[:;.\-\s]+/, '').trim();
    } else {
      res.aviso.push('No encontré "Razón Social"');
    }

    // ---- Descripción: con encabezado ----
    const allSegs = [];
    lines.forEach(l => l.segs.forEach(s => allSegs.push(s)));
    let head = null;
    for (const l of lines) {
      for (const w of l.words) {
        const n = norm(w.text);
        if (n.length >= 7 && lev(n, 'descripcion') <= 2) {
          const cy = (w.bbox.y0 + w.bbox.y1) / 2;
          if (!head || cy < head.cy) head = { bbox: w.bbox, cy, line: l };
        }
      }
    }
    if (head) {
      const hb = head.bbox, hw = hb.x1 - hb.x0, hh = hb.y1 - hb.y0, c = (hb.x0 + hb.x1) / 2;
      const rowWords = [];
      lines.forEach(l => l.words.forEach(w => {
        const cy = (w.bbox.y0 + w.bbox.y1) / 2;
        if (w.bbox !== hb && Math.abs(cy - head.cy) < hh * 1.2) rowWords.push(w);
      }));
      const lefts = rowWords.filter(w => w.bbox.x1 <= hb.x0 + 2 && hb.x0 - w.bbox.x1 < 4 * hw).map(w => w.bbox.x1);
      const rights = rowWords.filter(w => w.bbox.x0 >= hb.x1 - 2 && w.bbox.x0 - hb.x1 < 4 * hw).map(w => w.bbox.x0);
      const L = Math.max(lefts.length ? Math.max(...lefts) : -Infinity, c - 2.4 * hw);
      const R = Math.min(rights.length ? Math.min(...rights) : Infinity, c + 2.4 * hw);
      const cands = allSegs
        .filter(s => s.cy > hb.y1 && s.cx >= L && s.cx <= R && /[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]{2,}/.test(s.text))
        .sort((a, b) => a.cy - b.cy);
      const si = cands.findIndex(s => s.cy - hb.y1 < hh * 8 && s.text.length >= 6 && !STOP.test(s.text));
      if (si >= 0) res.descripcion = rowsText(runFrom(cands, si));
    }

    // ---- Descripción: sin encabezado (se deduce por su posición en la hoja) ----
    if (!res.descripcion) {
      const razLine = idx >= 0 ? lines[idx].segs[0] : null;
      const razY = razLine ? razLine.y1 : -Infinity;
      // línea de la moneda (arriba de la tabla): "Moneda: USD - US Dolar"
      const monLine = lines.map(l => ({ l, s: l.segs[0] }))
        .filter(o => o.s && o.s.cy > razY && o.l.full.length < 45 && /(moneda|^\s*\w{0,3}eda\s*:|\bus\s*d[oó]lar\b|\busd\b|\bpen\s*[-–]|\bsoles?\b)/i.test(o.l.full))
        .sort((a, b) => a.s.cy - b.s.cy)[0];
      const topY = Math.max(razY, monLine ? monLine.s.y1 : -Infinity);
      // línea del monto en letras (debajo de la tabla): "Doce Mil ... Dólares Americanos"
      const stopLine = lines.map(l => l.segs[0]).filter(s => s && s.cy > topY && STOP.test(s.text)).sort((a, b) => a.cy - b.cy)[0];
      const botY = stopLine ? stopLine.cy : Infinity;
      const esDireccion = t => /\bpiso\b/i.test(t) || /(^|\s)(jr|av|avda|calle|psje|urb)\.?\s/i.test(t) ||
        /\bsan\s+(miguel|isidro|borja)\b/i.test(t) || /\blima\s*-\s*lima\b/i.test(t) || /\bn[º°o2]\s*\d{2,}/i.test(t);
      const cands = !stopLine ? [] : allSegs
        .filter(s => s.cy > topY && s.cy < botY && /[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]{2,}/.test(s.text) &&
          !SKIP.test(s.text) && !STOP.test(s.text) && !esDireccion(s.text))
        .sort((a, b) => a.cy - b.cy);
      const inicioValido = s => s.text.length >= 12 && /[A-Za-zÁÉÍÓÚÑáéíóúñ]{3,}/.test(s.text);
      let best = null, bestLen = 0;
      for (let i = 0; i < cands.length; i++) {
        if (!inicioValido(cands[i])) continue;
        const run = runFrom(cands, i, true);
        const len = run.reduce((n, s) => n + s.text.length, 0);
        if (len > bestLen) { best = run; bestLen = len; }
        i = cands.indexOf(run[run.length - 1]);
      }
      if (best) {
        res.descripcion = rowsText(best);
        // si la ubicamos entre la moneda y el monto en letras, es confiable; si no, avisar
        if (monLine && stopLine) res.deducida = true;
        else { res.adivinada = true; res.aviso.push('No encontré el encabezado «Descripción»; esto es una estimación, revísala'); }
      } else {
        res.aviso.push('No pude leer la descripción');
      }
    }
    return res;
  }

  const api = { extract, flatten };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Parser = api;
})(typeof self !== 'undefined' ? self : this);

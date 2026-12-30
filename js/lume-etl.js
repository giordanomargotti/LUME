/* Lume ETL — dai file dell'utente a una riga per cliente. Tutto nel browser: nessun dato esce dal computer.
   1 lettura     Excel, CSV, JSON; riga delle intestazioni, fogli con le stesse colonne uniti
   2 tipi        tutto letto com'e', poi convertito secondo il significato
   3 pulizia     vuoti, varianti, date fittizie, codici usati come vuoto, valori impossibili
   4 campi       quale colonna e' il cliente, l'inizio, la fine, il prodotto
   5 unione      ogni tabella si aggrega per cliente, poi si unisce
   6 churn       data di cessazione, stato oppure inattivita'; uscite non evitabili escluse
   7 variabili   tutte riferite alla data T, con controllo del leakage
   Restituisce i clienti, le variabili in colonna e il rapporto. Funziona anche in node (prove). */
(function (root) {
  'use strict'
  const SETTORI = root.LumeSettori || {}
  const GIORNO = 864e5, ANNO = 365

  // ───────────────────────── utilita'
  const senzaAccenti = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const chiave = s => senzaAccenti(String(s ?? '').toLowerCase()).replace(/[^a-z0-9]/g, '')
  const stacca = s => String(s ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  const parole = s => senzaAccenti(stacca(s)).toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim()
  const SIGLE = /^(POD|PDR|GB|MB|NPS|SMS|IVA|PEC|SPID|ADSL|FTTH|SIM|TV|POS|ATM|ARPU|MRR|CLV|CAC|RCA|GDO|SAT|IVR|KWH|SMC|CAP|PDF|APP|WEB)$/
  function etichetta(nome) {
    const tutto = !/[a-z]/.test(nome)
    const t = stacca(nome).replace(/[_\s]+/g, ' ').trim().split(' ')
      .map(w => SIGLE.test(w) || (!tutto && w.length > 1 && w.length <= 4 && /^[A-Z0-9]*[A-Z][A-Z0-9]*$/.test(w)) ? w : w.toLowerCase()).join(' ')
      .replace(/^(n|num|numero) (?=[a-z])/, 'numero ')
      .replace(/ (pct|perc|percentuale|eur|euro)$/, '')
    return t.charAt(0).toUpperCase() + t.slice(1)
  }
  const ordinati = a => Float64Array.from(a).sort()
  function quantileOrd(s, q) { if (!s.length) return NaN; const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo) }
  const mediana = a => quantileOrd(ordinati(a), .5)
  function campiona(v, max) {        // valori non vuoti presi a distanza regolare su tutta la colonna
    const out = [], passo = Math.max(1, Math.floor(v.length / (max * 1.5)))
    for (let i = 0; i < v.length && out.length < max; i += passo) if (v[i] != null) out.push(v[i])
    if (out.length < Math.min(200, max) && passo > 1) { out.length = 0; for (const x of v) { if (x != null) out.push(x); if (out.length >= max) break } }
    return out
  }
  const moda = m => { let b = null, n = -1; for (const [k, c] of m) if (c > n) { n = c; b = k } return b }

  // ───────────────────────── 1 · lettura
  function decodifica(buf) {
    const b = new Uint8Array(buf)
    if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b)
    if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b)
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch (e) { return new TextDecoder('windows-1252').decode(b) }
  }
  function separatore(t) {
    const righe = []; let i = 0
    while (righe.length < 60 && i < t.length) { let j = t.indexOf('\n', i); if (j < 0) j = t.length; const r = t.slice(i, j).replace(/"[^"]*"/g, ''); if (r.trim()) righe.push(r); i = j + 1 }
    let meglio = ';', punti = 0
    for (const s of [';', '\t', ',', '|']) {
      const n = righe.map(r => r.split(s).length - 1), f = new Map()
      n.forEach(x => { if (x) f.set(x, (f.get(x) || 0) + 1) })
      if (!f.size) continue
      const m = moda(f), p = f.get(m) / righe.length * 10 + Math.min(m, 20) / 20 + (n[0] === m ? 2 : 0)
      if (p > punti) { punti = p; meglio = s }
    }
    return meglio
  }
  function leggiCsv(t) {
    let sep
    const m = /^sep=(.)\r?\n/i.exec(t.slice(0, 12)); if (m) { sep = m[1]; t = t.slice(m[0].length) } else sep = separatore(t)
    const out = [], n = t.length
    let i = 0
    while (i < n) {
      let j = t.indexOf('\n', i); if (j < 0) j = n
      const riga = t.slice(i, t.charCodeAt(j - 1) === 13 ? j - 1 : j)
      if (riga.indexOf('"') < 0) { out.push(riga.split(sep)); i = j + 1; continue }
      const r = []; let k = i                                  // riga con virgolette: puo' continuare su quelle dopo
      for (;;) {
        let v = ''
        if (t[k] === '"') {
          const inizio = k++
          for (;;) {
            const q = t.indexOf('"', k)
            if (q < 0) { k = inizio + 1; v = '"'; break }       // virgoletta mai chiusa: e' un carattere come gli altri
            v += t.slice(k, q)
            if (t[q + 1] === '"') { v += '"'; k = q + 2 } else { k = q + 1; break }
          }
        }
        let q = k; while (q < n && t[q] !== sep && t[q] !== '\n') q++
        v += t.slice(k, q); if (v.endsWith('\r')) v = v.slice(0, -1)
        r.push(v); k = q
        if (k >= n || t[k] === '\n') { k++; break }
        k++
      }
      out.push(r); i = k
    }
    return out
  }
  const XLS0 = Date.UTC(1899, 11, 30)
  function daExcel(XLSX, buf, file) {
    const wb = XLSX.read(buf, { type: 'array', dense: true, cellNF: true, cellDates: false, cellText: false, cellHTML: false })
    const base = wb.Workbook && wb.Workbook.WBProps && wb.Workbook.WBProps.date1904 ? 1462 : 0
    const fmt = new Map(), eData = z => { let r = fmt.get(z); if (r === undefined) { r = z !== 'General' && XLSX.SSF.is_date(z); fmt.set(z, r) } return r }
    return wb.SheetNames.map((nome, i) => {
      const inf = wb.Workbook && wb.Workbook.Sheets && wb.Workbook.Sheets[i], ws = wb.Sheets[nome]
      if ((inf && inf.Hidden) || !ws || !ws['!ref']) return null
      const D = ws['!data'] || ws, R = XLSX.utils.decode_range(ws['!ref']), righe = []
      for (let r = R.s.r; r <= R.e.r; r++) {
        const q = D[r]; if (!q) continue
        const o = new Array(R.e.c - R.s.c + 1).fill(null)
        for (let c = R.s.c; c <= R.e.c; c++) {
          const x = q[c]; if (!x || x.v == null || x.t === 'e' || x.t === 'z') continue
          o[c - R.s.c] = x.t === 'n' && x.z && eData(x.z) ? new Date(XLS0 + (Math.floor(x.v) + base) * GIORNO) : x.v
        }
        righe.push(o)
      }
      return { file, foglio: nome, righe, excel: true }
    }).filter(Boolean)
  }
  function daJson(t, file) {
    const o = JSON.parse(t), out = []
    const piatto = (r, p = '', d = {}) => { for (const k in r) { const v = r[k]; if (v && typeof v === 'object' && !Array.isArray(v)) piatto(v, p + k + '_', d); else d[p + k] = Array.isArray(v) ? v.length : v } return d }
    const tab = (nome, a) => {
      if (!Array.isArray(a) || !a.length || typeof a[0] !== 'object') return
      const R = a.map(r => piatto(r)), col = [...new Set(R.slice(0, 2000).flatMap(r => Object.keys(r)))]
      out.push({ file, foglio: nome, righe: [col, ...R.map(r => col.map(c => r[c] ?? null))] })
    }
    if (Array.isArray(o)) tab('', o); else for (const k in o) tab(k, o[k])
    return out
  }
  // un file → una o piu' tabelle grezze { file, foglio, righe }
  function leggiFile(nome, buf, XLSX) {
    const est = (/\.([a-z0-9]+)$/i.exec(nome) || [])[1], e = (est || '').toLowerCase()
    if (/^(xlsx|xlsm|xlsb|xls|ods)$/.test(e)) return daExcel(XLSX, buf, nome)
    const t = decodifica(buf)
    if (e === 'json' || /^\s*[[{]/.test(t.slice(0, 50))) return daJson(t, nome)
    if (/^(csv|tsv|txt|tab|dat)$/.test(e) || !e) return [{ file: nome, foglio: '', righe: leggiCsv(t), csv: true }]
    throw new Error(`${nome}: formato non letto. Servono Excel, CSV o JSON`)
  }

  // ───────────────────────── righe → tabella con intestazioni
  const vuotoGrezzo = v => v == null || (typeof v === 'string' && !v.trim())
  const piene = r => { let n = 0; for (const v of r) if (!vuotoGrezzo(v)) n++; return n }
  const pareNumero = s => /^[\s€$£+\-(]*\d[\d.,\s'’]*[\s%€$£)\-]*$/.test(s)
  function tabella(g) {
    const R = g.righe.filter(r => r && r.length && r.some(v => !vuotoGrezzo(v)))
    if (R.length < 2) return null
    const n = R.slice(0, 400).map(piene).sort((a, b) => a - b), largh = n[Math.floor(n.length * .75)]
    if (largh < 2) return null
    let h = 0; while (h < Math.min(40, R.length - 1) && piene(R[h]) < Math.max(2, largh * .5)) h++
    // la prima riga larga e' l'intestazione se contiene testi che non si ripetono piu' sotto
    const cand = R[h], uguale = r => r.every((v, j) => String(v ?? '').trim() === String(cand[j] ?? '').trim())
    const sotto = R.slice(h + 1, h + 200).filter(r => !uguale(r))
    let tot = 0, testo = 0, ripete = 0
    cand.forEach((v, j) => {
      if (vuotoGrezzo(v)) return
      tot++; const s = typeof v === 'string' ? v.trim() : null
      if (s != null && !pareNumero(s) && leggiData(s, 'gma') == null) testo++
      if (s != null && sotto.some(r => typeof r[j] === 'string' && r[j].trim().toLowerCase() === s.toLowerCase())) ripete++
    })
    const testa = testo >= tot * .7 && ripete <= tot * .2
    let L = 0; for (const r of R) if (r.length > L) L = r.length
    const nomi = [], visti = new Set()
    for (let j = 0; j < L; j++) {
      let s = testa && !vuotoGrezzo(cand[j]) ? String(cand[j]).replace(/\s+/g, ' ').trim() : 'Colonna ' + (j + 1)
      if (visti.has(chiave(s))) { let k = 2; while (visti.has(chiave(s + ' ' + k))) k++; s += ' ' + k }
      visti.add(chiave(s)); nomi.push(s)
    }
    const via = { titoli: h, ripetute: 0, totali: 0 }
    const dati = []
    for (let i = testa ? h + 1 : h; i < R.length; i++) {
      const r = R[i]
      if (testa && uguale(r)) { via.ripetute++; continue }
      const p = piene(r), primo = r.find(v => !vuotoGrezzo(v))
      if (typeof primo === 'string' && p <= Math.max(1, largh * .6) && /^\s*(totale|totali|total|somma|tot\.?|fonte|nota|note|estratto|generato)\b/i.test(primo)) { via.totali++; continue }
      if (p === 1 && largh >= 4 && i >= R.length - 5) { via.totali++; continue }
      dati.push(r)
    }
    const colonne = nomi.map((nome, j) => ({ nome, k: chiave(nome), v: dati.map(r => r[j] ?? null) }))
      .filter((c, j) => c.v.some(v => !vuotoGrezzo(v)) || (testa && !vuotoGrezzo(cand[j])))
    return { file: g.file, foglio: g.foglio, csv: !!g.csv, excel: !!g.excel, n: dati.length, lette: g.righe.length - (testa ? h + 1 : h), colonne, via }
  }
  // fogli o file con le stesse colonne (un mese per foglio, attivi e cessati separati) diventano una tabella
  function unisciUguali(T) {
    const out = []
    for (const t of T) {
      const mie = new Set(t.colonne.map(c => c.k))
      const g = out.find(u => { const sue = u._k; let com = 0; for (const k of mie) if (sue.has(k)) com++; return com >= 3 && com / (mie.size + sue.size - com) >= .8 })
      if (!g) { t._k = mie; t.parti = [{ nome: t.foglio || t.file, file: t.file, foglio: t.foglio, n: t.n, colonne: t.colonne.length }]; out.push(t); continue }
      if (!g._orig) { g._orig = new Array(g.n).fill(g.foglio || g.file) }
      for (const c of g.colonne) { const d = t.colonne.find(x => x.k === c.k); for (let i = 0; i < t.n; i++) c.v.push(d ? d.v[i] : null) }
      for (const c of t.colonne) if (!g.colonne.some(x => x.k === c.k)) g.colonne.push({ nome: c.nome, k: c.k, v: [...new Array(g.n).fill(null), ...c.v] })
      for (let i = 0; i < t.n; i++) g._orig.push(t.foglio || t.file)
      g.n += t.n; g.lette += t.lette; for (const k in g.via) g.via[k] += t.via[k]
      g.parti.push({ nome: t.foglio || t.file, file: t.file, foglio: t.foglio, n: t.n, colonne: t.colonne.length })
    }
    for (const t of out) if (t._orig) { t.colonne.push({ nome: 'Foglio di origine', k: 'fogliodiorigine', v: t._orig, aggiunta: true }); delete t._orig }
    return out
  }

  // ───────────────────────── 2 · tipi
  const VUOTI = new Set(['-', '--', '---', '—', '–', '.', '..', '...', '/', '//', '?', '??', 'n.d.', 'n.d', 'nd', 'n/d', 'n.a.', 'n.a', 'na', 'n/a', 'n.p.', 'np', 'null', 'nan', 'nil', '#n/d', '#n/a', '#na', '#nome?', '#name?', '#valore!', '#value!', '#rif!', '#ref!', '#div/0!', '#num!', 'non disponibile', 'non disp.', 'non rilevato', 'non rilevata', 'non indicato', 'non indicata', 'non definito', 'non definita', 'non noto', 'non nota', 'non specificato', 'non specificata', 'sconosciuto', 'sconosciuta', 'unknown', 'undefined', 'missing', 'not available', 'vuoto', '(vuoto)', '(blank)', 'blank', '(null)', '[null]', '<null>'])
  const SI = new Set(['si', 's', 'yes', 'y', 'true', 't', 'vero', 'v', 'x', '1', 'ok', 'on', '✓', '✔']), NO = new Set(['no', 'n', 'false', 'f', 'falso', '0', 'off'])
  const RE_NUM = /^\s*(?:([€$£]|eur|euro|usd|chf)\s*)?([(+\-−]?\s*\d[\d.,'’\s]*\)?-?)\s*(%|‰|[€$£]|[a-zA-Z][\w²³/€ ]{0,12})?\s*$/i
  const RE_ESP = /^[+-]?\d+(?:[.,]\d+)?e[+-]?\d+$/i
  const UNITA = /^(€|\$|£|eur|euro|usd|chf|%|‰|km|m|mt|metri|kwh|mwh|smc|mc|gb|mb|min|minuti|ore|h|gg|giorni|giorno|mesi|mese|anni|anno|pz|pezzi|punti|kg|litri|days?|months?|years?|hours?|minutes?|points?|(€|euro)\/\w+)$/i
  const SCALE = [{ km: 1000, m: 1, mt: 1, metri: 1 }, { gb: 1024, mb: 1 }, { mwh: 1000, kwh: 1 }, { anni: 365.25, anno: 365.25, mesi: 30.4375, mese: 30.4375, giorni: 1, giorno: 1, gg: 1 }, { ore: 60, h: 60, min: 1, minuti: 1 }]
  function scomponi(s) {              // "1.469,73 €" → ["1.469,73", "€"]
    if (RE_ESP.test(s)) return [s, '']
    const m = RE_NUM.exec(s); if (!m) return null
    const u = (m[1] || m[3] || '').trim().toLowerCase()
    return u && !UNITA.test(u) ? null : [m[2], u]
  }
  function voti(s) {                  // indizi sul separatore decimale: > 0 virgola, < 0 punto, 0 ambiguo
    const p = s.indexOf('.'), v = s.indexOf(',')
    if (p >= 0 && v >= 0) return s.lastIndexOf(',') > s.lastIndexOf('.') ? 3 : -3
    if (v >= 0) return /,\d{3}(?!\d)/.test(s) && !/^\D*0,/.test(s) ? 0 : 2
    if (p >= 0) return /^\D*\d{1,3}(\.\d{3})+\D*$/.test(s) && !/^\D*0\./.test(s) ? 0 : -2
    return 0
  }
  function leggiNumero(s, dec) {      // i casi certi si leggono da soli; il punto o la virgola con tre cifre dopo seguono la colonna
    let t = s.replace(/[\s'’]/g, '').replace('−', '-'), neg = false
    if (RE_ESP.test(t)) return Number(t.replace(',', '.'))
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1) }
    if (t.endsWith('-')) { neg = true; t = t.slice(0, -1) }
    const v = voti(t), d = v > 0 ? ',' : v < 0 ? '.' : dec
    t = d === ',' ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
    const x = Number(t)
    return isNaN(x) || t === '' ? null : neg ? -x : x
  }
  const MESI = { gen: 1, jan: 1, feb: 2, mar: 3, apr: 4, mag: 5, may: 5, giu: 6, jun: 6, lug: 7, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, ott: 10, oct: 10, nov: 11, dic: 12, dec: 12 }
  const RE_ISO = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/
  const RE_GMA = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?:[\sT,]+\d{1,2}[:.]\d{2}.*)?$/
  const RE_COMP = /^((?:19|20)\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/
  const RE_MESE = /^(?:[a-zà-ù]{3,10}\.?,?\s+)?(\d{1,2})°?[\s\-/.]+([a-zà-ù]{3,10})\.?[\s\-/,.]+(\d{4}|\d{2})(?:\s+\d{1,2}:\d{2}.*)?$/i
  const RE_MESE_EN = /^([a-z]{3,10})\.?\s+(\d{1,2}),?\s+(\d{4})(?:\s+\d{1,2}:\d{2}.*)?$/i
  const RE_MA = /^([a-zà-ù]{3,10})\.?[\s\-/']+(\d{4}|\d{2})$/i, RE_AM_N = /^(\d{4})[-/](\d{1,2})$/, RE_MA_N = /^(\d{1,2})[-/](\d{4})$/
  function giorno(a, m, g) { if (m < 1 || m > 12 || g < 1 || g > 31) return null; const t = Date.UTC(a, m - 1, g); return new Date(t).getUTCMonth() === m - 1 ? t : null }
  const secolo = a => a < 100 ? (a > 50 ? 1900 : 2000) + a : a
  function leggiData(s, ordine) {     // millisecondi della mezzanotte UTC, oppure null
    let m
    if ((m = RE_ISO.exec(s))) {
      const t = giorno(+m[1], +m[2], +m[3])      // le date esportate in ora universale (22:00Z, 23:00Z) sono la mezzanotte italiana del giorno dopo
      return t != null && m[6] === 'Z' && (m[4] === '22' || m[4] === '23') && m[5] === '00' ? t + GIORNO : t
    }
    if ((m = RE_GMA.exec(s))) return ordine === 'mga' ? giorno(secolo(+m[3]), +m[1], +m[2]) : giorno(secolo(+m[3]), +m[2], +m[1])
    if ((m = RE_COMP.exec(s))) return giorno(+m[1], +m[2], +m[3])
    const mese = x => MESI[senzaAccenti(x.toLowerCase()).slice(0, 3)]
    if ((m = RE_MESE.exec(s)) && mese(m[2])) return giorno(secolo(+m[3]), mese(m[2]), +m[1])
    if ((m = RE_MESE_EN.exec(s)) && mese(m[1])) return giorno(+m[3], mese(m[1]), +m[2])
    if ((m = RE_MA.exec(s)) && mese(m[1])) return giorno(secolo(+m[2]), mese(m[1]), 1)
    if ((m = RE_AM_N.exec(s))) return giorno(+m[1], +m[2], 1)
    if ((m = RE_MA_N.exec(s))) return giorno(+m[2], +m[1], 1)
    return null
  }
  const forma = s => RE_ISO.test(s) ? 'iso' : RE_GMA.test(s) ? (s.includes('/') ? 'g/m/a' : 'g-m-a') : RE_COMP.test(s) ? 'aaaammgg' : 'mese'
  // accenti rovinati: testo UTF-8 letto come Windows-1252 ("SÃ¬" → "Sì")
  const W1252 = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F }
  function ripara(s) {
    const b = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i), x = c < 256 ? c : W1252[c]; if (x === undefined) return s; b[i] = x }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch (e) { return s }
  }
  const PERSONALI = [
    ['email', /\b(e ?mail|mail|posta elettronica|pec)\b/, /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i],
    ['codice fiscale', /\b(codice fiscale|cod ?fisc\w*|cf|fiscal code)\b/, /^[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]$/i],
    ['IBAN', /\biban\b/, /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/],
    ['partita IVA', /\b(partita iva|p ?iva|vat)\b/, /^(IT)?\d{11}$/],
    ['telefono', /\b(telefon\w*|cellulare|cell|tel|phone|mobile number|fax|recapito)\b/, /^(\+|00)\d[\d\s.\-/]{7,15}$|^3\d{2}[\s.\-/]?\d{6,7}$/],
    ['nome', /\b(cognome|surname|last name|first name|nominativo|intestatario|ragione sociale|denominazione|full name|nome cliente|nome e cognome|nome cognome|customer name|referente|username)\b|^(nome|name)$/, null],
  ]
  const IDNOME = /\b(id|cod|codice|code|key|uuid|guid|matricola|pod|pdr|msisdn|iccid|imei|targa|seriale|serial|barcode|ean|sku|row number|riga)\b|(id|code)$/
  const NUMNOME = /\b(numero|num|nr|n|no|number)\b.*\b(cliente|customer|contratto|contract|tessera|card|polizza|policy|fattura|invoice|ordine|order|ticket|pratica|documento|scontrino|linea)\b|\b(cliente|customer|contratto|contract|tessera|card|polizza|policy|fattura|invoice|ordine|order|ticket|pratica|documento|scontrino|account)\b.*\b(numero|num|nr|n|no|number|id)\b/

  function profilaColonna(c, t, corr) {
    const v = c.v, n = v.length, P = c.p = parole(c.nome)
    const nota = (tipo, q, da, a) => { if (q) corr.push({ tipo, tab: t, col: c, n: q, da: da == null ? '' : String(da), a: a == null ? 'vuoto' : String(a) }) }
    // "NA" in una colonna di sigle di provincia e' Napoli, non un vuoto
    let due = 0, viste = 0
    for (let i = 0; i < n && viste < 500; i++) if (typeof v[i] === 'string' && v[i].trim()) { viste++; if (/^[A-Za-z]{2}$/.test(v[i].trim())) due++ }
    const sigle = viste && due / viste > .7
    let nv = 0, ev = null, na = 0, ea = null, ea2 = null
    for (let i = 0; i < n; i++) {
      const x = v[i]
      if (x == null) { v[i] = null; continue }
      if (typeof x === 'string') {
        let s = x.trim(); if (/\s{2,}|[\t\n\u00a0]/.test(s)) s = s.replace(/\s+/g, ' ')
        if (!s) { v[i] = null; continue }
        if (s.length <= 18 && VUOTI.has(s.toLowerCase()) && !(sigle && /^na$/i.test(s))) { nv++; ev = ev || s; v[i] = null; continue }
        if (/[ÃÂâ]/.test(s)) { const r = ripara(s); if (r !== s) { if (!na++) { ea = s; ea2 = r } s = r } }
        v[i] = s
      } else if (typeof x === 'boolean') v[i] = x ? 'Sì' : 'No'
      else if (x instanceof Date) v[i] = isNaN(x) ? null : x
      else if (typeof x === 'number' && !isFinite(x)) v[i] = null
    }
    nota('vuoti', nv, ev, null); nota('accenti', na, ea, ea2)
    const camp = campiona(v, 3000), m = camp.length
    c.pieni = 0; for (const x of v) if (x != null) c.pieni++
    if (!m) { c.tipo = 'vuota'; return }

    // quante celle del campione si leggono come numero, data, si'/no
    let num = 0, dat = 0, str = 0, strNum = 0, strData = 0, sino = 0, comp = 0, gg = 0, mm = 0, voto = 0
    const unita = new Map(), strani = new Map(), geo = /^(lat|latitudine|latitude|lon|lng|long|longitudine|longitude|coord\w* [xy])$/.test(P)
    for (const x of camp) {
      if (x instanceof Date) { dat++; continue }
      if (typeof x === 'number') { num++; if (Number.isInteger(x) && RE_COMP.test(String(x))) comp++; continue }
      str++
      const u = scomponi(x), low = senzaAccenti(x.toLowerCase())
      if (SI.has(low) || NO.has(low)) sino++
      if (u) { strNum++; if (u[1]) unita.set(u[1], (unita.get(u[1]) || 0) + 1); voto += voti(u[0]); if (RE_COMP.test(x)) comp++ }
      const g = RE_GMA.exec(x); if (g) { if (+g[1] > 12) gg++; if (+g[2] > 12) mm++ }
      if (leggiData(x, 'gma') != null || leggiData(x, 'mga') != null) strData++
      else if (!u) strani.set(x, (strani.get(x) || 0) + 1)
    }
    const dataNome = /\b(data|date|dt|giorno|scadenza|decorrenza|nascita|birth|timestamp|dal|created at|updated at)\b/.test(P) && !/\b(giorni|days)\b/.test(P)
    const serieExcel = dataNome && num && camp.every(x => typeof x !== 'number' || (x > 15000 && x < 80000 && Number.isInteger(x)))
    const qData = (dat + strData + (serieExcel ? num : 0) + (dataNome || comp >= .97 * (num + strNum) ? comp : 0) - (dataNome || comp >= .97 * (num + strNum) ? 0 : camp.filter(x => typeof x === 'string' && RE_COMP.test(x)).length)) / m
    const qNum = (num + strNum) / m

    // ── codici e CAP: decisi prima di convertire, cosi' restano gli zeri iniziali e le lettere
    const testoNum = x => typeof x === 'number' && Number.isInteger(x) ? String(x) : typeof x === 'string' ? x : null
    const inTesto = () => { for (let i = 0; i < n; i++) { const x = v[i]; if (x != null && typeof x !== 'string') v[i] = x instanceof Date ? iso(x.getTime()) : String(x) } }
    if (/\b(cap|zip|zip code|postal code|postcode|codice postale)\b/.test(P) && qNum >= .5) {
      inTesto(); let q = 0, e = null
      for (let i = 0; i < n; i++) if (v[i] != null && /^\d{3,4}$/.test(v[i])) { const z = v[i].padStart(5, '0'); if (!q++) e = [v[i], z]; v[i] = z }
      nota('zeri', q, e && e[0], e && e[1]); c.tipo = 'categoria'; c.sotto = 'cap'; contaDistinti(c); return
    }
    if (qNum >= .5 && !geo) {
      const S = camp.map(testoNum), interi = S.filter(x => x != null && /^\d+$/.test(x)), zeri = interi.filter(x => x.length > 1 && x[0] === '0').length
      const lunghe = interi.map(x => x.length).sort((a, b) => a - b), cifre = lunghe[Math.floor(lunghe.length / 2)] || 0, diversi = new Set(camp).size, ratio = diversi / m
      const nome = IDNOME.test(P) ? 2 : NUMNOME.test(P) ? 1 : 0
      const cod = interi.length / m >= .7 && S.every(x => x != null) && ((nome === 2 && (diversi > 30 || ratio > .5)) || (nome === 1 && (ratio > .3 || cifre >= 5) && diversi > 30) || (zeri / m > .02 && diversi > 30 && lunghe[0] === lunghe[lunghe.length - 1]))
      if (cod) {
        for (const [s1, re] of PERSONALI) if (s1 !== 'nome' && re.test(P) && ratio > .3) { inTesto(); c.tipo = 'personale'; c.sotto = s1; contaDistinti(c); return }
        inTesto(); contaDistinti(c); c.tipo = 'codice'; if (c.distinti === c.pieni && c.pieni === n && n > 10 && sequenza(v.map(Number))) c.contatore = true; return
      }
    }

    // ── recapiti e codici personali scritti con sole cifre: restano testo
    if (qNum >= .5 && !geo && new Set(camp).size / m > .3) for (const [s1, re, val] of PERSONALI) if (val && re.test(P)) {
      const cifre = camp.map(x => String(x).replace(/\D/g, '').length).sort((a, b) => a - b)[Math.floor(m / 2)]
      if (camp.filter(x => val.test(String(x))).length / m >= .5 || (cifre >= 8 && camp.every(x => typeof x !== 'number' || Number.isInteger(x)))) { inTesto(); c.tipo = 'personale'; c.sotto = s1; contaDistinti(c); return }
    }

    // ── data
    if (qData >= .85 && (dat || strData || dataNome)) {
      c.tipo = 'data'
      const ordine = gg ? 'gma' : mm ? 'mga' : 'gma', conta = new Map(), ora = Date.now() + 366 * 80 * GIORNO
      let brutte = 0, eb = null, finte = 0, ef = null
      const cache = new Map()
      const conv = s => { let r = cache.get(s); if (r === undefined) { r = leggiData(s, ordine); if (r == null) r = leggiData(s, ordine === 'gma' ? 'mga' : 'gma'); cache.set(s, r) } return r }
      const esempi = {}
      for (let i = 0; i < n; i++) {
        const x = v[i]; if (x == null) continue
        let r, f = null
        if (x instanceof Date) { r = Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()); f = 'data' }
        else if (typeof x === 'number') { r = Number.isInteger(x) && RE_COMP.test(String(x)) ? leggiData(String(x)) : XLS0 + Math.floor(x) * GIORNO; f = RE_COMP.test(String(x)) ? 'aaaammgg' : 'numero' }
        else { r = conv(x); f = forma(x) }
        if (r == null) { brutte++; eb = eb || x; v[i] = null; continue }
        const a = new Date(r).getUTCFullYear()
        if (a <= 1901 || a >= 2090 || r > ora) { finte++; ef = ef || (x instanceof Date ? iso(r) : x); v[i] = null; continue }
        conta.set(f, (conta.get(f) || 0) + 1); if (!esempi[f]) esempi[f] = [x, r]
        v[i] = r
      }
      const top = moda(conta); let altre = 0, es = null
      for (const [f, q] of conta) if (f !== top) { altre += q; es = es || esempi[f] }
      nota('date', altre, es && (es[0] instanceof Date ? iso(es[1]) : es[0]), es && itData(es[1]))
      nota('finte', finte, ef, null); nota('illeggibili', brutte, eb, null)
      contaDistinti(c); return
    }
    // ── numero (anche con qualche codice di testo ripetuto al posto del valore)
    const pochi = strani.size <= 5 && qNum >= .75
    if ((qNum >= .9 || pochi) && !(sino / m >= .98)) {
      const dec = geo ? (camp.some(x => typeof x === 'string' && x.includes(',') && !x.includes('.')) ? ',' : '.') : voto ? (voto > 0 ? ',' : '.') : t.dec || ','
      const uTop = unita.size ? moda(unita) : '', scala = uTop && SCALE.find(s => uTop in s)
      let conv = 0, ec = null, brutte = 0, eb = null, nu = 0, eu = null
      const cache = new Map()
      for (let i = 0; i < n; i++) {
        const x = v[i]; if (x == null || typeof x === 'number') continue
        if (x instanceof Date) { v[i] = null; brutte++; continue }
        let r = cache.get(x)
        if (r === undefined) {
          const u = scomponi(x); r = u ? leggiNumero(u[0], dec) : null
          let strano = u && (u[1] || (u[0].includes('.') && u[0].includes(',')) || /[('’−]|-$/.test(u[0]))
          if (r != null && u[1] && scala && u[1] !== uTop && u[1] in scala) { r = r * scala[u[1]] / scala[uTop]; strano = 2 }
          r = [r, strano]; cache.set(x, r)
        }
        if (r[0] == null) { brutte++; eb = eb || x; v[i] = null; continue }
        if (r[1] === 2) { nu++; eu = eu || [x, r[0]] } else if (t.excel || r[1]) { conv++; ec = ec || [x, r[0]] }
        v[i] = r[0]
      }
      c.unita = /^(eur|euro)$/.test(uTop) ? '€' : uTop; c.dec = dec
      nota('numeri', conv, ec && ec[0], ec && fmtN(ec[1])); nota('unita', nu, eu && eu[0], eu && fmtN(eu[1]) + ' ' + uTop)
      nota(pochi && strani.size ? 'vuoti' : 'illeggibili', brutte, eb, null)
      contaDistinti(c)
      const interi = camp.every(x => typeof x !== 'number' || Number.isInteger(x)) && v.every(x => x == null || Number.isInteger(x))
      c.interi = interi
      const ratio = c.distinti / (c.pieni - brutte || 1)
      if (geo) { c.tipo = 'numero'; c.geo = true; return }
      for (const [s, re] of PERSONALI) if (s !== 'nome' && re.test(P) && interi && ratio > .3) { c.tipo = 'personale'; c.sotto = s; return }
      if (interi && ratio === 1 && c.pieni === n && n > 10 && sequenza(v)) { c.tipo = 'codice'; c.contatore = true; return }
      if (interi && /\b(id|cod|codice|code)\b/.test(P)) { c.tipo = 'categoria'; for (let i = 0; i < n; i++) if (v[i] != null) v[i] = String(v[i]); contaDistinti(c); return }
      if (c.distinti <= 2 && [...c.livelli.keys()].every(x => x === 0 || x === 1)) { c.tipo = 'sino'; return }
      c.tipo = 'numero'; return
    }
    // ── si'/no
    const S = v
    for (let i = 0; i < n; i++) if (S[i] != null && typeof S[i] !== 'string') S[i] = S[i] instanceof Date ? iso(S[i].getTime()) : String(S[i])
    contaDistinti(c)
    const basso = [...c.livelli.keys()].slice(0, 12).map(x => senzaAccenti(x.toLowerCase()))
    if (c.livelli.size <= 8 && basso.every(x => SI.has(x) || NO.has(x))) {
      let vari = 0, e = null
      for (let i = 0; i < n; i++) if (v[i] != null) { const r = SI.has(senzaAccenti(v[i].toLowerCase())) ? 1 : 0; const piano = r ? 'Sì' : 'No'; if (v[i] !== piano) { vari++; e = e || [v[i], piano] } v[i] = r }
      if (new Set(basso).size > 2) nota('varianti', vari, e && e[0], e && e[1])
      c.tipo = 'sino'; contaDistinti(c); return
    }
    const ratio = c.distinti / c.pieni
    for (const [s, re, val] of PERSONALI) {
      const q = val ? camp.filter(x => val.test(String(x))).length / m : 0
      if (q >= .8 || (re.test(P) && (val ? q >= .5 || (s !== 'partita IVA' && ratio > .5) : ratio > .2 && c.distinti > 20))) { c.tipo = 'personale'; c.sotto = s; return }
    }
    if (/\b(cap|zip|zip code|postal code|postcode|codice postale)\b/.test(P)) { c.tipo = 'categoria'; c.sotto = 'cap'; return }
    let par = 0, cifre = 0, lung = 0
    for (const x of camp) { const s = String(x); par += s.split(' ').length; lung += s.length; if (/\d/.test(s)) cifre++ }
    par /= m; cifre /= m; lung /= m
    if (/\b(indirizzo|via|address|street|residenza)\b/.test(P) || (par >= 2.5 && ratio > .3 && camp.filter(x => /^(via|viale|v\.le|piazza|p\.?zza|corso|c\.so|largo|strada|vicolo|loc\.?|localit)/i.test(x)).length / m > .5)) { c.tipo = 'personale'; c.sotto = 'indirizzo'; return }
    if ((IDNOME.test(P) || NUMNOME.test(P)) && (ratio > .5 || c.distinti > 200) && par < 2.5) { c.tipo = 'codice'; return }
    if (ratio >= .9 && c.pieni >= 20 && par < 1.6 && cifre >= .6) { c.tipo = 'codice'; return }
    if ((par >= 4 || lung > 40) && ratio > .1 && c.distinti > 30) { c.tipo = 'testo'; return }
    c.tipo = c.distinti <= 40 || ratio <= .1 || c.pieni / c.distinti >= 8 ? 'categoria' : 'testo'
    if (c.tipo === 'categoria') varianti(c, nota)
  }
  const iso = t => new Date(t).toISOString().slice(0, 10)
  const fmtN = x => x == null ? '' : Number(x).toLocaleString('it-IT', { maximumFractionDigits: 5, useGrouping: true })
  function contaDistinti(c) { const m = new Map(); for (const x of c.v) if (x != null) m.set(x, (m.get(x) || 0) + 1); c.livelli = m; c.distinti = m.size; c.pieni = 0; for (const q of m.values()) c.pieni += q }
  function sequenza(v) { const d = v[1] - v[0]; if (d !== 1 && d !== -1) return false; for (let i = 1; i < v.length; i++) if (v[i] - v[i - 1] !== d) return false; return true }
  // stessa categoria scritta in piu' modi ("RID ", "rid", "Rid") → la forma piu' frequente; poi gli errori di battitura rari
  function varianti(c, nota) {
    const g = new Map()
    for (const [s, q] of c.livelli) { const k = senzaAccenti(s.toLowerCase()).replace(/[\s._\-/]+/g, ' ').trim(); if (!g.has(k)) g.set(k, []); g.get(k).push([s, q]) }
    const mappa = new Map(); let cambi = 0, es = null
    for (const L of g.values()) {
      if (L.length < 2) continue
      L.sort((a, b) => b[1] - a[1] || (/^[A-ZÀ-Ù][^A-Z]/.test(b[0]) ? 1 : 0) - (/^[A-ZÀ-Ù][^A-Z]/.test(a[0]) ? 1 : 0))
      for (const [s, q] of L.slice(1)) { mappa.set(s, L[0][0]); cambi += q; es = es || [s, L[0][0]] }
    }
    nota('varianti', cambi, es && es[0], es && es[1])
    let bat = 0, eb = null
    if (!/\b(comune|citta|city|localita|town|provincia|regione|cognome|nome)\b/.test(c.p)) {
      const tot = c.pieni, F = [...g.entries()].map(([k, L]) => [k, L.reduce((s, x) => s + x[1], 0), L[0][0]])
      const grandi = F.filter(x => x[1] > tot * .02 && x[0].length >= 6 && !/\d/.test(x[0]))
      if (F.length < 400) for (const [k, q] of F) {
        if (q > tot * .005 || k.length < 6 || /\d/.test(k)) continue
        const v = grandi.filter(x => Math.abs(x[0].length - k.length) <= 1 && q < x[1] * .05 && unaLettera(k, x[0]))
        if (v.length === 1) { for (const [s, w] of g.get(k)) { mappa.set(s, v[0][2]); bat += w; eb = eb || [s, v[0][2]] } }
      }
    }
    nota('battitura', bat, eb && eb[0], eb && eb[1])
    if (mappa.size) { const v = c.v; for (let i = 0; i < v.length; i++) { const r = mappa.get(v[i]); if (r !== undefined) v[i] = r } contaDistinti(c) }
  }
  function unaLettera(a, b) {         // una sola lettera in piu', in meno, diversa o scambiata con la vicina
    if (a === b) return false
    let i = 0; while (i < a.length && a[i] === b[i]) i++
    let x = a.length - 1, y = b.length - 1; while (x >= i && y >= i && a[x] === b[y]) { x--; y-- }
    if (x - i <= 0 && y - i <= 0) return true
    return x - i === 1 && y - i === 1 && a[i] === b[i + 1] && a[i + 1] === b[i]
  }
  // valori usati come vuoto (-1, 99, 999, 9999…): ripetuti e lontani da tutti gli altri
  const CODICI = [-1, -9, -99, -999, -9999, 99, 999, 9999, 99999, 999999, 9999999]
  function codiciVuoto(c, t, corr) {
    if (c.tipo !== 'numero' || c.geo) return
    for (const k of CODICI) {
      const q = c.livelli.get(k); if (!q || q < Math.max(5, c.pieni * .003) || c.distinti < 3) continue
      let mn = Infinity, mx = -Infinity, conta = 0
      for (const [x, w] of c.livelli) if (x !== k && !CODICI.includes(x)) { if (x < mn) mn = x; if (x > mx) mx = x; conta += w }
      if (!conta || !(k < 0 ? mn >= 0 : mx <= k / 3 && mx > 0)) continue
      for (let i = 0; i < c.v.length; i++) if (c.v[i] === k) c.v[i] = null
      corr.push({ tipo: 'codici', tab: t, col: c, n: q, da: String(k), a: 'vuoto' }); contaDistinti(c)
    }
  }
  function scalePercentuali(c, t, corr) {      // 0,05 e 5 nella stessa colonna
    if (c.tipo !== 'numero' || !/%|\b(pct|perc\w*|tasso|rate|quota|sconto|discount)\b/.test(c.p + (c.unita || ''))) return
    const sotto = [...c.livelli.keys()].filter(x => x > 0 && x < 1), sopra = new Set([...c.livelli.keys()].filter(x => x >= 1 && x <= 100).map(x => Math.round(x * 100) / 100))
    if (!sotto.length || !sopra.size || sotto.filter(x => sopra.has(Math.round(x * 1e4) / 100)).length < sotto.length * .8) return
    let q = 0; for (let i = 0; i < c.v.length; i++) if (c.v[i] > 0 && c.v[i] < 1) { c.v[i] = Math.round(c.v[i] * 1e4) / 100; q++ }
    corr.push({ tipo: 'scale', tab: t, col: c, n: q, da: fmtN(sotto[0]), a: fmtN(sotto[0] * 100) }); contaDistinti(c)
  }

  function profila(grezze, avanza) {
    const T = unisciUguali(grezze.filter(g => !/^(istruzioni|legenda|note|nota|leggimi|readme|instructions|guida|info|dizionario|copertina)$/i.test((g.foglio || '').trim())).map(tabella).filter(Boolean)), corr = []
    for (const t of T) {
      t.nome = t.foglio && !/^(foglio|sheet|tabelle|feuil|hoja)\s*\d*$/i.test(t.foglio.trim()) ? t.foglio : t.file.replace(/\.[a-z0-9]+$/i, '')
      let v = 0                          // separatore decimale piu' usato nella tabella, per le colonne ambigue
      for (const c of t.colonne) for (const x of campiona(c.v, 120)) if (typeof x === 'string') { const u = scomponi(x.trim()); if (u) v += Math.sign(voti(u[0])) }
      t.dec = v > 0 ? ',' : v < 0 ? '.' : null
      for (const c of t.colonne) { profilaColonna(c, t, corr); codiciVuoto(c, t, corr); scalePercentuali(c, t, corr) }
      if (avanza) avanza(t)
    }
    return { tabelle: T, corr }
  }

  // ───────────────────────── 4 · campi: ruoli riconosciuti dal nome e verificati sul contenuto
  // fam = famiglia (per clustering e insight), agg = regola quando un cliente ha piu' contratti
  const L = s => s.split(' ')
  const RUOLI = {
    id_cliente: { l: 'Cliente', t: 'codice numero categoria testo personale', n: L('idcliente codicecliente codcliente codicecli codcli clienteid idanagrafica codiceanagrafica codanagrafica idsoggetto codicesoggetto codsoggetto numerocliente numcliente ncliente nrcliente customerid customerno customernumber customercode customerkey clientid clientnum clientnumber idutente codiceutente codutente userid accountid idaccount accountnumber memberid idsocio codicesocio numerosocio nsocio householdid tesseracliente numerotessera ntessera codicetessera idtessera cardid cardnumber idcarta numerocarta codicecarta idabbonato subscriberid idassicurato codiceassicurato idcontraente cliente customer client utente account member socio tessera abbonato subscriber contraente masterid custid'), re: /\b(id|cod|codice|numero|num|nr|n|code|number)\b.*\b(clienti|cliente|customer|client|utente|user|socio|member|abbonato|anagrafica|soggetto|account|tessera|card)\b|\b(cliente|customer|client|utente|user|socio|member|account)\b.*\b(id|cod|codice|numero|nr|no|code|number|key)\b/ },
    id_contratto: { l: 'Contratto', t: 'codice numero categoria testo', n: L('idcontratto codicecontratto codcontratto numerocontratto ncontratto contractid contractnumber contratto pod codicepod pdr codicepdr idfornitura polizza numeropolizza npolizza idpolizza policyid policynumber idabbonamento subscriptionid msisdn numerolinea idlinea idutenza numeroutenza conto numeroconto accountno') },
    data_attivazione: { l: 'Inizio del rapporto', t: 'data', n: L('dataattivazione datainizio iniziocontratto datainiziocontratto datainizionrapporto datainiziorapporto datacontratto datasottoscrizione datafirma datastipula dataiscrizione dataregistrazione dataapertura dataingresso clientedal dataprimoacquisto primoacquisto firstpurchase firstpurchasedate startdate contractstart contractstartdate signupdate signup createdat datacreazione registrationdate activationdate joindate joined datadecorrenza decorrenza datainiziofornitura iniziofornitura dataacquisizione customersince subscriptionstart subscriptiondate dataadesione dataemissionetessera'), re: /\b(data|dt|date)\b.*\b(attivaz\w*|inizi\w*|sottoscr\w*|stipula\w*|iscriz\w*|registraz\w*|apertura|decorrenza|ingresso|adesione|start|signup|join\w*|activation)\b|\b(attivat\w*|cliente|customer|member)\b.*\b(dal|since|il)\b/ },
    data_cessazione: { l: 'Fine del rapporto', t: 'data', n: L('datacessazione cessazione datafine finecontratto datafinecontratto datafinerapporto datadisdetta disdetta datarecesso recesso datachiusura datauscita datadisattivazione enddate contractend contractenddate churndate canceldate cancellationdate cancelledat canceledat terminationdate closedat closedate closingdate datafinefornitura finefornitura dataperdita dataannullamento dataabbandono exitdate deactivationdate'), re: /\b(data|dt|date)\b.*\b(cessaz\w*|disdett\w*|recess\w*|chiusur\w*|disattiv\w*|uscita|abbandon\w*|cancel\w*|terminat\w*|churn|end|fine)\b|\b(cessat\w*|churn\w*|cancel\w*)\b.*\b(il|date|at|on)\b/ },
    stato: { l: 'Stato', t: 'sino categoria', n: L('churn churned churnflag ischurn exited attrition attritionflag attrited cessato clientecessato perso clienteperso abbandono left abbandonato uscito flagchurn churnlabel churnvalue customerstatus statocliente statocontratto statofornitura stato status accountstatus subscriptionstatus attivo clienteattivo isactive active statoabbonamento statopolizza statoutenza') },
    motivo_uscita: { l: 'Motivo di uscita', t: 'categoria testo', n: L('motivocessazione causalecessazione motivodisdetta causaledisdetta motivorecesso causalerecesso motivochiusura motivouscita causaleuscita motivoabbandono churnreason exitreason cancelreason cancellationreason reasonforleaving motivochurn churncategory'), re: /\b(motivo|causale|reason|causa)\b.*\b(cessaz\w*|disdett\w*|recess\w*|chiusur\w*|uscit\w*|abbandon\w*|churn|cancel\w*|exit|leav\w*)\b/ },
    data_ultimo: { l: 'Ultimo acquisto', t: 'data', n: L('dataultimoacquisto ultimoacquisto lastpurchase lastpurchasedate lastorder lastorderdate ultimoordine dataultimoordine ultimatransazione dataultimatransazione lasttransaction lasttransactiondate ultimoaccesso dataultimoaccesso lastlogin lastlogindate lastactivity lastactivitydate ultimavisita lastvisit ultimoscontrino') },
    anzianita: { l: 'Anzianità', u: 'anni', fam: 'relazione', t: 'numero', n: L('anzianita anzianitamesi anzianitaanni mesicliente annicliente tenure tenuremonths tenureyears tenureinmonths monthsonbook seniority customerage accountlength accountage mesianzianita anniclienti durata durataincorso'), agg: 'max' },
    ricavo: { l: 'Ricavo mensile', u: '€', fam: 'valore', t: 'numero', n: L('ricavomensile ricavomedio ricavomediomensile ricavo ricavi fatturatomensile spesamensile spesamediamensile canonemensile canone importomensile monthlycharges monthlycharge monthlyrevenue monthlyfee monthlyspend arpu mrr bollettamedia fatturamedia spesamedia fatturatoannuo ricavoannuo spesaannua importoannuo canoneannuo annualrevenue yearlyrevenue annualspend premioannuo fatturato revenue spesa valorecontratto'), agg: 'somma' },
    margine: { l: 'Margine mensile', u: '€', fam: 'valore', t: 'numero', n: L('marginemensile margine marginemedio marginecontribuzione marginecontribuzionemensile margineannuo margin contributionmargin grossmargin monthlymargin annualmargin'), agg: 'somma' },
    prodotto: { l: 'Prodotto', fam: 'prodotto', t: 'categoria sino', n: L('prodotto offerta piano pianotariffario tariffa plan subscriptionplan subscriptiontype plantype abbonamento tipoabbonamento polizza ramo nomeofferta nomeprodotto listino prodottoprincipale offertacommerciale package product productname tipoprodotto'), agg: 'principale' },
    tipo_cliente: { l: 'Tipo di cliente', fam: 'anagrafica', t: 'categoria sino', n: L('tipocliente tipologiacliente segmento segmentocliente segment customersegment customertype categoriacliente clientetipo tipologia business'), agg: 'principale' },
    eta: { l: 'Età', u: 'anni', fam: 'anagrafica', t: 'numero', n: L('eta age customerageyears etacliente etaanni ageyears'), agg: 'max' },
    data_nascita: { l: 'Data di nascita', t: 'data', n: L('datanascita dataninascita datadinascita birthdate dateofbirth dob birthday nascita') },
    anno_nascita: { l: 'Anno di nascita', t: 'numero', n: L('annonascita annodinascita birthyear yearofbirth yob') },
    fascia_eta: { l: 'Fascia d’età', fam: 'anagrafica', t: 'categoria', n: L('fasciaeta fasciadieta classeeta classedieta agegroup ageband agerange agebracket'), agg: 'principale' },
    canale: { l: 'Canale di acquisizione', fam: 'canale', t: 'categoria', n: L('canaleacquisizione canale canalevendita canaledivendita canaleingresso canaleorigine channel acquisitionchannel saleschannel retevendita fonteacquisizione leadsource'), agg: 'principale' },
    sconto: { l: 'Sconto', u: '%', fam: 'prezzo', t: 'numero', n: L('scontopct sconto scontopercentuale percsconto discount discountpct discountrate discountpercent'), agg: 'media' },
    data_scadenza: { l: 'Giorni al rinnovo', u: 'giorni', fam: 'contratto', t: 'data', n: L('datascadenzaofferta scadenzaofferta scadenzacontratto datascadenzacontratto datascadenza scadenza datarinnovo rinnovo prossimorinnovo expirydate expirationdate expiry renewaldate nextrenewal finevincolo datafinevincolo scadenzapolizza datascadenzapolizza finepromozione scadenzapromozione'), agg: 'min' },
    metodo_pagamento: { l: 'Metodo di pagamento', fam: 'pagamenti', t: 'categoria', n: L('metodopagamento metododipagamento modalitapagamento modalitadipagamento tipopagamento pagamento paymentmethod paymenttype payment'), agg: 'principale' },
    fattura_digitale: { l: 'Fattura digitale', fam: 'canale', t: 'sino', n: L('fatturadigitale bollettadigitale bollettaweb fatturaelettronica bollettaelettronica paperlessbilling paperless ebilling ebill fatturaviaemail bollettaviaemail'), agg: 'max' },
    n_prodotti: { l: 'Prodotti attivi', fam: 'prodotto', t: 'numero', n: L('nprodotti numeroprodotti numprodotti numofproducts numberofproducts productsnumber nservizi numeroservizi nforniture numeroforniture ncontratti numerocontratti nlinee numerolinee npolizze numeropolizze prodottiattivi serviziattivi totalrelationshipcount'), agg: 'somma', conta: 1 },
    reclami: { l: 'Reclami in 12 mesi', fam: 'relazione', t: 'numero sino', n: L('nreclami12m nreclami reclami numeroreclami reclami12m reclamo complaints complaint complain numcomplaints numberofcomplaints'), agg: 'somma', conta: 1 },
    ticket: { l: 'Ticket in 12 mesi', fam: 'relazione', t: 'numero', n: L('nticket12m nticket ticket tickets numeroticket ticket12m nchiamateassistenza chiamateassistenza ncontattiassistenza contattiassistenza customerservicecalls supporttickets supportcalls numtickets nsegnalazioni segnalazioni contactscount12mon'), agg: 'somma', conta: 1 },
    cambi_prodotto: { l: 'Cambi di prodotto', fam: 'prodotto', t: 'numero', n: L('ncambiprodotto cambiprodotto ncambiofferta cambiofferta cambiotariffa ncambitariffa cambipiano planchanges'), agg: 'somma', conta: 1 },
    rettifiche: { l: 'Fatture rettificate in 12 mesi', fam: 'relazione', t: 'numero', n: L('nfatturerettificate12m nfatturerettificate fatturerettificate nrettifiche rettifiche conguagli nconguagli billingerrors'), agg: 'somma', conta: 1 },
    insoluti: { l: 'Insoluti', u: '€', fam: 'pagamenti', t: 'numero sino', n: L('insolutieur insoluti insoluto importoinsoluto creditoscaduto scaduto importoscaduto unpaid overdueamount overdue debito morosita saldoscaduto'), agg: 'somma' },
    solleciti: { l: 'Solleciti in 12 mesi', fam: 'pagamenti', t: 'numero', n: L('nsolleciti12m nsolleciti solleciti numerosolleciti reminders ritardipagamento nritardi npagamentiritardo latepayments giorniritardo'), agg: 'somma', conta: 1 },
    var_consumo: { l: 'Variazione dei consumi', u: '%', fam: 'comportamento', t: 'numero', n: L('varconsumopct varconsumo variazioneconsumo variazioneconsumi varconsumi variazionespesa varspesa usagechange consumptionchange variazioneuso variazionetraffico'), agg: 'media' },
    area_web: { l: 'Area clienti attiva', fam: 'canale', t: 'sino', n: L('areaclientiweb areaclienti areaweb areariservata appattiva registratoweb registratoapp usaapp onlineaccount webaccount hasapp onlinebanking homebanking'), agg: 'max' },
    nps: { l: 'Voto NPS', fam: 'relazione', t: 'numero', n: L('votonps nps npsscore punteggionps'), agg: 'media' },
    consenso: { l: 'Consenso', t: 'sino', multi: 1, n: L('consensomarketing consenso consensocommerciale marketingconsent privacymarketing optin newsletter consensoprivacy'), re: /\b(consenso|consensi|consent|opt ?in|privacy)\b/, agg: 'max' },
    blacklist: { l: 'Da non contattare', t: 'sino', multi: 1, n: L('blacklist noncontattare donotcall donotcontact dnc rpo registroopposizioni opposizione optout'), re: /\b(blacklist|black list|non contattare|do not (call|contact)|opt ?out|opposizion\w*)\b/, agg: 'max' },
    ultimo_contatto: { l: 'Ultimo contatto commerciale', t: 'data', n: L('dataultimocontatto ultimocontatto lastcontact lastcontactdate dataultimacampagna ultimacampagna') },
    pratica_aperta: { l: 'Pratica aperta', t: 'sino numero', n: L('praticaaperta ticketaperto reclamoaperto praticheaperte ticketaperti reclamiaperti opentickets opencase'), agg: 'max' },
    comune: { l: 'Comune', fam: 'territorio', t: 'categoria testo', n: L('comune citta city localita comunefornitura comuneresidenza town municipality cittaresidenza'), agg: 'principale' },
    provincia: { l: 'Provincia', fam: 'territorio', t: 'categoria', n: L('provincia prov siglaprovincia province'), agg: 'principale' },
    regione: { l: 'Regione', fam: 'territorio', t: 'categoria', n: L('regione region area areageografica zona geography state country paese nazione territorio'), agg: 'principale' },
    lat: { l: 'Latitudine', t: 'numero', n: L('lat latitudine latitude coordy'), agg: 'principale' },
    lon: { l: 'Longitudine', t: 'numero', n: L('lon lng long longitudine longitude coordx'), agg: 'principale' },
  }
  const CHIAVI_DATE = ['data_attivazione', 'data_cessazione', 'data_ultimo', 'data_nascita', 'data_scadenza', 'ultimo_contatto']

  function assegnaRuoli(t, settore, forzati, usciti) {
    const S = settore && SETTORI[settore] ? SETTORI[settore].colonne || {} : {}, prove = []
    for (const c of t.colonne) { c.ruolo = null; c.scelto = false; c.uscito = null }
    const presi = new Set(), usati = new Set()
    for (const c of t.colonne) {
      const f = forzati[t.nome + '|' + c.nome]
      if (f === undefined) continue
      c.scelto = true; usati.add(c); if (f) { c.ruolo = f; presi.add(f); adatta(c, f); if (f === 'stato') statoLeggibile(c, usciti, true) }
    }
    for (const c of t.colonne) {
      if (usati.has(c) || c.tipo === 'vuota') continue
      for (const r in RUOLI) {
        const R = RUOLI[r]; if (!R.t.split(' ').includes(c.tipo)) continue
        if (r === 'id_cliente' && c.tipo === 'personale' && c.sotto !== 'email' && c.sotto !== 'codice fiscale') continue
        const i = R.n.indexOf(c.k); let p = 0
        if (S[r] && S[r].split(' ').includes(c.k)) p = 120
        else if (i >= 0) p = 100 - i / 10
        else if (R.re && R.re.test(c.p)) p = 50
        if (!p) continue
        if (r === 'id_cliente') { if (c.tipo === 'testo' || c.tipo === 'personale') p -= 40; else if (c.tipo === 'categoria') p -= 20 }
        prove.push([p, r, c])
      }
    }
    prove.sort((a, b) => b[0] - a[0])
    for (const [, r, c] of prove) {
      if (usati.has(c) || (presi.has(r) && !RUOLI[r].multi)) continue
      if (r === 'stato' && !statoLeggibile(c, usciti)) continue
      c.ruolo = r; usati.add(c); presi.add(r)
    }
  }
  function adatta(c, r) {               // ruolo scelto a mano su una colonna letta con un altro tipo
    const t = RUOLI[r].t.split(' '); if (t.includes(c.tipo)) return
    if (t.includes('data')) { c.v = c.v.map(x => x == null ? null : typeof x === 'number' ? (RE_COMP.test(String(x)) ? leggiData(String(x)) : x > 15000 && x < 80000 ? XLS0 + x * GIORNO : null) : leggiData(String(x), 'gma')); c.tipo = 'data' }
    else if (t.includes('numero')) { c.v = c.v.map(x => x == null ? null : typeof x === 'number' ? x : leggiNumero(String(x), ',')); c.tipo = 'numero' }
    else if (t.includes('categoria') && c.tipo !== 'data') { c.v = c.v.map(x => x == null ? null : String(x)); c.tipo = 'categoria' }
    contaDistinti(c)
  }

  // ── stato del cliente: quali valori vogliono dire "uscito"
  const USCITO = /\b(cessat\w*|disdett\w*|chius[oa]|pers[oa]|uscit[oa]|churn\w*|exited|attrited|cancel\w*|terminat\w*|disattiv\w*|inattiv\w*|closed|left|lost|inactive|recess\w*|scadut[oa]|dimess[oa]|abbandon\w*|ex|lapsed|annullat\w*)\b/
  const RESTA = /\b(attiv[oai]\w*|active|in essere|vigente|apert[oa]|existing|in corso|current|stayed|retained|joined|regolare|in fornitura|fidelizzat\w*|open|alive|sospes[oa]|new)\b/
  function statoLeggibile(c, scelti, amano) {      // scelti: valori indicati dall'utente; amano: colonna scelta a mano, il nome puo' non dire nulla
    const neg = /\b(attivo|attivi|active|is active|cliente attivo)\b/.test(c.p)
    if (scelti) { const s = new Set(scelti.map(String)); c.uscito = x => s.has(String(x)); return true }
    if (c.tipo === 'sino' && amano && !neg && !USCITO.test(c.p)) return false
    if (c.tipo === 'sino') { c.uscito = neg ? x => x === 0 : x => x === 1; return true }
    if (!c.livelli || c.livelli.size > 25) return false
    const m = new Map(); let u = 0, r = 0
    for (const [s, q] of c.livelli) {
      const k = parole(s), out = USCITO.test(k) && !/\b(non|not|no)\b/.test(k), dentro = RESTA.test(k) && !USCITO.test(k)
      m.set(s, out ? 1 : 0); if (out) u += q; if (dentro) r += q
    }
    if (!u || u === c.pieni) return false
    if (u + r < c.pieni * .5 && c.livelli.size > 2) return false
    c.uscito = x => m.get(x) === 1; c.mappaStato = m; return true
  }

  // ───────────────────────── 5 · tabelle: clienti, movimenti, decodifiche, punti sul territorio
  const FOGLI = { clienti: 'clienti', anagrafica: 'clienti', puntivendita: 'punti', negozi: 'punti', sedi: 'punti', concorrenti: 'concorrenti', competitor: 'concorrenti', prodotti: 'prodotti', offerte: 'prodotti', listino: 'prodotti', prezzimercato: 'prezzi', prezzidimercato: 'prezzi' }
  const col = (t, r) => t.colonne.find(c => c.ruolo === r)
  const perNome = (t, re) => t.colonne.find(c => re.test(c.p))
  function chiaveId(x) { if (x == null) return null; if (typeof x === 'number') return String(x); return String(x).replace(/\s+/g, '').toUpperCase().replace(/\.0$/, '') }
  const senzaZeri = s => s == null ? s : s.replace(/^0+(?=\d)/, '')

  function classifica(T) {
    for (const t of T) {
      t.tipo = null
      const f = FOGLI[chiave(t.nome)], lat = col(t, 'lat'), lon = col(t, 'lon'), marchio = perNome(t, /\b(marchio|insegna|brand|competitor|concorrente)\b/), prezzo = perNome(t, /\b(prezzo|price|tariffa)\b/)
      if (lat && lon && !col(t, 'id_cliente') && (f === 'punti' || f === 'concorrenti' || marchio || /\b(punt\w*|negoz\w*|store|filial\w*|sed[ie]|sportell\w*|concorren\w*|competitor\w*)\b/.test(parole(t.nome)))) t.tipo = f === 'concorrenti' || (f !== 'punti' && (marchio || /concorren|competitor/.test(parole(t.nome)))) ? 'concorrenti' : 'punti'
      else if (marchio && prezzo && !col(t, 'id_cliente')) t.tipo = 'prezzi'
      else if (f === 'prodotti' && perNome(t, /\b(prodotto|offerta|product|plan|piano)\b/)) t.tipo = 'prodotti'
    }
    // tabella dei clienti: una riga per cliente (o per contratto) con piu' informazioni
    const cand = T.filter(t => !t.tipo)
    const punti = t => {
      const id = col(t, 'id_cliente') || col(t, 'id_contratto'); if (!id) return -1
      const u = id.distinti / (id.pieni || 1)
      return (col(t, 'data_cessazione') || col(t, 'stato') ? 4 : 0) + (u > .95 ? 3 : 0) + (col(t, 'data_attivazione') || col(t, 'anzianita') ? 2 : 0) + Math.min(t.colonne.length, 30) / 10 + (FOGLI[chiave(t.nome)] === 'clienti' ? 2 : 0) + (col(t, 'id_cliente') ? 1 : 0)
    }
    let m = cand.map(t => [punti(t), t]).sort((a, b) => b[0] - a[0])[0]
    if (m && m[0] >= 0) return m[1]
    // nessun codice riconosciuto dal nome: una colonna senza doppioni nella tabella piu' ricca
    for (const t of [...cand].sort((a, b) => b.colonne.length - a.colonne.length || b.n - a.n)) {
      const c = t.colonne.find(c => c.tipo === 'codice' && !c.contatore && c.distinti / c.pieni > .95 && !c.scelto) || t.colonne.find(c => c.tipo === 'personale' && c.sotto === 'email' && c.distinti / c.pieni > .95)
      if (c) { c.ruolo = 'id_cliente'; c.dedotto = true; return t }
    }
    return null
  }

  // ───────────────────────── 6-7 · costruzione: clienti, churn, variabili
  const APERTA = /\b(apert[oai]|open|in corso|in lavorazione|pending|in attesa)\b/
  const TECNICA = /\b(aggiornament\w*|modific\w*|update\w*|modified|estrazion\w*|extract\w*|snapshot|caricament\w*|sync\w*|import\w*|inseriment\w*)\b/
  const NON_EVITABILI = [
    ['decesso', /\b(decess\w*|deced\w*|mort\w*|defunt\w*|death|deceased)\b/], ['trasloco', /\b(trasloc\w*|cambio (casa|abitazione|residenza)|relocat\w*|moved|moving|trasferiment\w*|estero)\b/],
    ['morosità', /\b(moros\w*|insolvenz\w*|mancat\w* pagament\w*|non payment|unpaid)\b/], ['decisione dell’azienda', /\b(chiusura aziend\w*|risoluzione aziend\w*|frod\w*|fraud|disconosc\w*|fuori copertura|cessata attivita|dismission\w*|blocco aziend\w*)\b/],
    ['passaggio interno', /\b(passaggio intern\w*|cambio intestaz\w*|voltura|subentro|migrazione intern\w*|cambio offerta|cambio piano|upgrade|internal)\b/]]
  const GENERI = [
    ['ticket', 'Ticket', /\b(ticket\w*|assistenz\w*|support\w*|chiamat\w*|segnalazion\w*|interazion\w*|contact center|call center)\b/], ['reclami', 'Reclami', /\b(reclam\w*|complain\w*|contestazion\w*)\b/],
    ['solleciti', 'Solleciti', /\b(sollecit\w*|reminder\w*)\b/], ['sinistri', 'Sinistri', /\b(sinistr\w*|claims?)\b/], ['accessi', 'Accessi', /\b(access[io]|login\w*|session\w*|visit\w*|ingress\w*)\b/],
    ['consumi', 'Consumi', /\b(consum\w*|lettur\w*|traffico|usage|kwh|smc|minuti)\b/], ['fatture', 'Fatture', /\b(fattur\w*|bollett\w*|invoice\w*|billing)\b/], ['pagamenti', 'Pagamenti', /\b(pagament\w*|payment\w*|incass\w*)\b/],
    ['acquisti', 'Acquisti', /\b(acquist\w*|ordin\w*|order\w*|vendit\w*|sales|scontrin\w*|transazion\w*|transaction\w*|retail|spes[ae]|purchase\w*|movimenti|elog)\b/]]

  function costruisci(P, sc = {}) {
    const T = P.tabelle, forzati = sc.ruoli || {}, oggi = sc.oggi || Date.now(), corr = P.corr.slice(), avvisi = [], mancano = []
    const nota = (tipo, t, c, q, da, a) => { if (q) corr.push({ tipo, tab: t, col: c, n: q, da: String(da ?? ''), a: a == null ? 'vuoto' : String(a) }) }
    T.forEach(t => assegnaRuoli(t, sc.settore, forzati, sc.usciti))
    const M = classifica(T)
    const settore = sc.settore || indovinaSettore(T)
    const ris = { settore, tabelle: T, principale: M, mancano, avvisi, corr }
    if (!M) { mancano.push('id_cliente'); return ris }
    for (const t of T) for (const c of t.colonne) if (c.ruolo === 'stato' && !c.uscito) { mancano.push('valori'); ris.colonna = c; return ris }      // stato scelto a mano con valori che non si capiscono
    M.tipo = 'clienti'
    let cid = col(M, 'id_cliente'); const cct = col(M, 'id_contratto')
    if (!cid) { cid = cct; cid.ruolo = 'id_cliente' }

    // ── righe della tabella principale
    const imbuto = [['Righe lette', M.lette]], togli = (l, q) => { if (q) imbuto.push([l, -q]) }
    togli('Titoli, totali e righe vuote', M.lette - M.n)
    let righe = []; for (let i = 0; i < M.n; i++) righe.push(i)
    const conId = righe.filter(i => cid.v[i] != null); togli('Senza codice cliente', righe.length - conId.length); righe = conId
    const veri = righe.filter(i => typeof cid.v[i] !== 'string' || !/^(test|prova|demo|xxx+|fittizio)([^a-z]|$)/i.test(cid.v[i])); togli('Codici di prova', righe.length - veri.length); righe = veri
    const nCol = M.colonne.length, visti = new Map()
    const movimenti = cid.distinti / (cid.pieni || 1) < .95 && !col(M, 'data_cessazione') && !col(M, 'stato') && !col(M, 'data_attivazione') && !col(M, 'anzianita') && M.colonne.some(c => c.tipo === 'data')
    const eventoSolo = movimenti && M.colonne.filter(c => c.tipo !== 'vuota').length <= 3
    if (!eventoSolo) {
      const una = [], senza = M.colonne.filter(c => !c.contatore && !c.aggiunta)
      for (const i of righe) { let s = ''; for (const c of senza) s += (c.v[i] ?? '') + '\u0001'; if (visti.has(s)) continue; visti.set(s, i); una.push(i) }
      togli('Righe doppie', righe.length - una.length); righe = una; visti.clear()
    }
    // ── una riga per cliente
    const gruppi = new Map()
    for (const i of righe) { const k = chiaveId(cid.v[i]), g = gruppi.get(k); if (g) g.push(i); else gruppi.set(k, [i]) }
    const u = gruppi.size / righe.length
    let clienti, struttura = 'clienti'
    const cAtt = col(M, 'data_attivazione'), cCes = col(M, 'data_cessazione'), cSta = col(M, 'stato')
    if (movimenti) { struttura = 'movimenti'; clienti = [...gruppi].map(([k, g]) => ({ k, r: g[0], g })) }
    else if (u >= .95 || !(cAtt || cCes || cSta)) {
      const agg = M.colonne.filter(c => c.tipo === 'data' && TECNICA.test(c.p)), date = agg.length ? agg : M.colonne.filter(c => c.tipo === 'data' && !['data_scadenza', 'data_nascita'].includes(c.ruolo))
      let rip = 0
      clienti = [...gruppi].map(([k, g]) => {                    // stesso codice, valori diversi: il record piu' recente
        if (g.length === 1) return { k, r: g[0] }
        rip += g.length - 1; let b = g[0], tb = -1
        for (const i of g) { let t = 0; for (const c of date) if (c.v[i] > t && c.v[i] <= oggi) t = c.v[i]; if (t >= tb) { tb = t; b = i } }
        return { k, r: b }
      }).sort((a, b) => a.r - b.r)
      togli('Clienti ripetuti', rip)
    } else {
      struttura = 'contratti'
      clienti = [...gruppi].map(([k, g]) => ({ k, r: g[0], g })); togli('Contratti riuniti per cliente', righe.length - clienti.length)
    }
    const N = clienti.length, posizione = new Map(clienti.map((c, i) => [c.k, i]))
    const valore = (c, agg) => {                                  // colonna della tabella principale → un valore per cliente
      if (struttura !== 'contratti') return clienti.map(x => c.v[x.r])
      return clienti.map(x => riunisci(x.g, c, agg, x))
    }
    if (struttura === 'contratti') {                              // contratto principale: attivo e con il ricavo piu' alto
      const cr = col(M, 'ricavo') || col(M, 'margine')
      for (const x of clienti) { let b = x.g[0], pb = -Infinity; for (const i of x.g) { const p = (cCes && cCes.v[i] != null ? 0 : 1e12) + (cr ? cr.v[i] || 0 : 0); if (p > pb) { pb = p; b = i } } x.r = b }
    }
    function riunisci(g, c, agg, x) {
      if (g.length === 1 || agg === 'principale' || !agg) return c.v[x.r]
      const a = g.map(i => c.v[i]).filter(y => y != null); if (!a.length) return null
      return agg === 'somma' ? a.reduce((s, y) => s + y, 0) : agg === 'media' ? a.reduce((s, y) => s + y, 0) / a.length : agg === 'min' ? Math.min(...a) : Math.max(...a)
    }

    // ── tabelle collegate ai clienti: attributi (una riga), movimenti (piu' righe)
    const collegate = [], TT = T.filter(t => t !== M && !t.tipo)
    const cerca = c => {                                          // quanti valori della colonna sono codici cliente
      const camp = campiona(c.v, 3000).map(chiaveId); if (!camp.length) return [0, false]
      const a = camp.filter(k => posizione.has(k)).length / camp.length
      if (a >= .5 || !senzaZ) return [a, false]
      const b = camp.filter(k => senzaZ.has(senzaZeri(k))).length / camp.length
      return b > a ? [b, true] : [a, false]
    }
    let senzaZ = new Map(clienti.map((c, i) => [senzaZeri(c.k), i])); if (senzaZ.size !== N) senzaZ = null
    const collega = t => {
      const cand = t.colonne.filter(c => ['codice', 'numero', 'categoria', 'testo', 'personale'].includes(c.tipo) && !c.contatore && (c.ruolo === 'id_cliente' || c.ruolo === 'id_contratto' || c.distinti >= Math.min(20, N * .05)))
      let m = null; for (const c of cand) { const [q, z] = cerca(c); if (q >= .3 && (!m || q > m.q + (m.c.ruolo === 'id_cliente' ? .1 : 0))) m = { c, q, z } }
      if (!m) return false
      const idx = new Int32Array(t.n); let trovate = 0; const cl = new Set()
      for (let i = 0; i < t.n; i++) { const k = chiaveId(m.c.v[i]); let p = k == null ? undefined : posizione.get(k); if (p === undefined && m.z && k != null) p = senzaZ.get(senzaZeri(k)); idx[i] = p === undefined ? -1 : p; if (p !== undefined) { trovate++; cl.add(p) } }
      if (m.z) avvisi.push(`${t.nome}: codici cliente collegati senza gli zeri iniziali`)
      t.tipo = cl.size / (trovate || 1) > .95 ? 'attributi' : 'movimenti'
      collegate.push({ t, c: m.c, idx, trovate, clienti: cl.size }); return true
    }
    let resto = TT.filter(t => !collega(t))
    // collegamento indiretto: ticket → contratto → cliente
    resto = resto.filter(t => {
      const ponti = [{ t: M, idx: null }, ...collegate]
      for (const p of ponti) for (const c of p.t.colonne) {
        if (!['codice', 'numero', 'categoria', 'testo'].includes(c.tipo) || c === cid || c.contatore || c.distinti / (c.pieni || 1) < .9 || c.distinti < 5) continue
        const mappa = new Map()
        if (p.idx) c.v.forEach((x, i) => { if (x != null && p.idx[i] >= 0) mappa.set(chiaveId(x), p.idx[i]) })
        else clienti.forEach((x, n) => (x.g || [x.r]).forEach(i => { if (c.v[i] != null) mappa.set(chiaveId(c.v[i]), n) }))
        for (const d of t.colonne) {
          if (!['codice', 'numero', 'categoria', 'testo'].includes(d.tipo) || d.contatore || d.distinti < Math.min(20, mappa.size * .05)) continue
          const camp = campiona(d.v, 2000).map(chiaveId), q = camp.filter(k => mappa.has(k)).length / (camp.length || 1)
          if (q < .5) continue
          const idx = new Int32Array(t.n); let trovate = 0; const cl = new Set()
          for (let i = 0; i < t.n; i++) { const n = d.v[i] == null ? undefined : mappa.get(chiaveId(d.v[i])); idx[i] = n === undefined ? -1 : n; if (n !== undefined) { trovate++; cl.add(n) } }
          t.tipo = cl.size / (trovate || 1) > .95 ? 'attributi' : 'movimenti'; t.via_ponte = `${d.nome} → ${p.t.nome}`
          collegate.push({ t, c: d, idx, trovate, clienti: cl.size }); return false
        }
      }
      return true
    })
    if (struttura === 'movimenti') { const idx = new Int32Array(M.n).fill(-1); clienti.forEach((x, n) => x.g.forEach(i => { idx[i] = n })); collegate.push({ t: M, c: cid, idx, trovate: righe.length, clienti: N, stessa: true }) }

    // ── campi del cliente: dalla tabella principale, altrimenti dagli attributi collegati
    const campi = {}, extra = []                                  // campi[ruolo] = { c, v, tab }
    const prendi = (t, c, v) => {
      const r = c.ruolo
      if (r === 'id_cliente' || r === 'id_contratto') return
      if (r && !RUOLI[r].multi && !(r in campi)) campi[r] = { c, v, tab: t }
      else extra.push({ c, v, tab: t, multi: r && RUOLI[r].multi ? r : null })
    }
    if (struttura !== 'movimenti') for (const c of M.colonne) prendi(M, c, valore(c, c.ruolo ? RUOLI[c.ruolo].agg || (c.ruolo === 'data_attivazione' ? 'min' : null) : c.tipo === 'numero' ? 'media' : c.tipo === 'sino' ? 'max' : 'principale'))
    if (struttura === 'contratti' && cCes) campi.data_cessazione.v = clienti.map(x => { const a = x.g.map(i => cCes.v[i]); return a.some(y => y == null || y > oggi) ? null : Math.max(...a) })
    if (struttura === 'contratti' && cSta && cSta.uscito) { const nuovi = clienti.map(x => x.g.every(i => cSta.v[i] == null || cSta.uscito(cSta.v[i])) ? 1 : 0); campi.stato = { c: { ...cSta, uscito: y => y === 1 }, v: nuovi, tab: M } }
    if (struttura === 'contratti' && !campi.n_prodotti) extra.push({ c: { nome: 'Contratti attivi', k: 'contrattiattivi', p: 'contratti attivi', tipo: 'numero', interi: true, ruolo: null, derivata: 'conteggio dei contratti' }, v: clienti.map(x => cCes ? x.g.filter(i => cCes.v[i] == null).length || x.g.length : x.g.length), tab: M, comeRuolo: 'n_prodotti' })
    for (const x of collegate) if (x.t.tipo === 'attributi') for (const c of x.t.colonne) {
      if (c === x.c || c.tipo === 'vuota') continue
      const v = new Array(N).fill(null); for (let i = 0; i < x.t.n; i++) if (x.idx[i] >= 0 && c.v[i] != null) v[x.idx[i]] = c.v[i]
      prendi(x.t, c, v)
    }
    for (const e of extra.slice()) if (e.comeRuolo && !campi[e.comeRuolo]) { campi[e.comeRuolo] = e; extra.splice(extra.indexOf(e), 1) }

    // ── stato non riconosciuto dal nome: una colonna con valori come "attivo" e "cessato"
    if (!campi.stato && !campi.data_cessazione) { const e = extra.find(e => (e.c.tipo === 'categoria') && !e.c.scelto && statoLeggibile(e.c) && [...e.c.mappaStato.keys()].some(s => RESTA.test(parole(s)))); if (e) { e.c.ruolo = 'stato'; campi.stato = e; extra.splice(extra.indexOf(e), 1) } }
    // una "fine" quasi sempre piena e nel futuro e' la scadenza del contratto, non l'uscita
    if (campi.data_cessazione && !campi.data_cessazione.c.scelto) { const v = campi.data_cessazione.v.filter(x => x != null); if (v.length > N * .5 && v.filter(x => x > oggi).length > v.length * .5) { if (!campi.data_scadenza) campi.data_scadenza = campi.data_cessazione; delete campi.data_cessazione } }

    // ── data T: la piu' recente presente nei dati, mai nel futuro
    const D = (r) => campi[r] ? campi[r].v : null
    let Tm = 0; const maxT = v => { if (v) for (const x of v) if (x != null && x <= oggi && x > Tm) Tm = x }
    maxT(D('data_attivazione')); maxT(D('data_cessazione')); maxT(D('data_ultimo'))
    const mov = collegate.filter(x => x.t.tipo === 'movimenti' || x.stessa)
    for (const x of mov) { x.data = dataEvento(x.t); if (x.data) maxT(x.data.v) }
    const haDate = Tm > 0; if (!Tm) Tm = Date.UTC(new Date(oggi).getUTCFullYear(), new Date(oggi).getUTCMonth(), new Date(oggi).getUTCDate())

    // ── definizione di churn
    const W = sc.esito || 12, GAP = sc.intervallo ?? 30
    const acq = mov.filter(x => x.data).map(x => ({ x, g: genere(x.t, x.stessa) })).filter(y => y.x.stessa || ['acquisti', 'fatture', 'pagamenti', 'accessi', 'consumi'].includes(y.g[0])).sort((a, b) => (b.x.stessa ? 1 : 0) - (a.x.stessa ? 1 : 0) || (b.g[0] === 'acquisti') - (a.g[0] === 'acquisti') || b.x.t.n - a.x.t.n)[0]
    const nCes = campi.data_cessazione ? campi.data_cessazione.v.filter(x => x != null && x <= oggi).length : 0
    const possibili = []
    if (nCes >= 5) possibili.push('cessazione')
    if (campi.stato) possibili.push('stato')
    if (acq || campi.data_ultimo) possibili.push('inattivita')
    let modo = sc.churn && possibili.includes(sc.churn) ? sc.churn : possibili[0]
    if (!sc.churn && possibili.includes('inattivita') && SETTORI[settore] && SETTORI[settore].churn === 'inattivita' && acq && !possibili.includes('stato') && nCes < N * .02) modo = 'inattivita'
    if (!modo) { mancano.push('churn'); Object.assign(ris, { N, campi, struttura, collegate, resto }); return ris }

    const inizioOss = (t, mesi) => { const d = new Date(t); d.setUTCMonth(d.getUTCMonth() - mesi); return d.getTime() }
    const att = D('data_attivazione'), y = new Int8Array(N).fill(-1), fine = new Float64Array(N).fill(Tm)       // y: 1 uscito, 0 resta, -1 fuori
    const addestra = new Uint8Array(N).fill(1); let T0 = Tm, soglia = null, Wini = inizioOss(Tm, W)
    const fuori = { senzaInizio: 0, futuro: 0, ordine: 0, prima: 0 }, uscite = new Map(); let nonEvit = 0
    const mot = D('motivo_uscita'), tipoUscita = s => { if (sc.motivi && s in sc.motivi) return sc.motivi[s] ? 'esclusa a mano' : null; const k = parole(s); for (const [l, re] of NON_EVITABILI) if (re.test(k)) return l; return null }
    const uscita = i => {                                         // uscite che la retention non evita: fuori dal calcolo
      const s = mot && mot[i] != null ? String(mot[i]) : null; if (!s) return false
      const l = tipoUscita(s), o = uscite.get(s) || { n: 0, esclusa: l }; o.n++; uscite.set(s, o); if (l) nonEvit++; return !!l
    }
    if (modo === 'cessazione') {
      const ces = campi.data_cessazione.v
      for (let i = 0; i < N; i++) {
        if (att && att[i] == null) { fuori.senzaInizio++; continue }
        if (att && att[i] > Tm) { fuori.futuro++; continue }
        const c = ces[i] != null && ces[i] <= Tm ? ces[i] : null
        if (c != null && att && c < att[i]) { fuori.ordine++; continue }
        if (c != null && c < Wini) { fuori.prima++; continue }
        if (c != null && uscita(i)) continue
        y[i] = c != null ? 1 : 0; if (c != null) fine[i] = c
      }
    } else if (modo === 'stato') {
      const s = campi.stato, cs = D('data_cessazione')
      for (let i = 0; i < N; i++) {
        const f = s.v[i] != null && s.c.uscito(s.v[i]) ? 1 : 0
        if (f && uscita(i)) continue
        y[i] = f; if (f && cs && cs[i] != null && cs[i] <= Tm) fine[i] = cs[i]
      }
      Wini = null
    } else {                                                      // nessun contratto: uscito chi non compra da N giorni
      const per = acq ? acquistiPerCliente(acq.x, N) : null
      const ult = per ? per.map(a => a.length ? a[a.length - 1] : null) : D('data_ultimo')
      let inizioStoria = Infinity; if (per) for (const a of per) if (a.length && a[0] < inizioStoria) inizioStoria = a[0]
      if (sc.soglia) soglia = sc.soglia
      else if (per) {
        const g = []; for (const a of per) for (let j = 1; j < a.length; j++) { if (g.length < 400000) g.push((a[j] - a[j - 1]) / GIORNO) }
        const q = g.length ? quantileOrd(ordinati(g), .9) : 180
        soglia = Math.min(365, Math.max(30, Math.ceil(q / 30) * 30), Math.max(30, Math.floor((Tm - inizioStoria) / GIORNO / 3 / 30) * 30))
      } else soglia = 180
      T0 = Tm - soglia * GIORNO
      const da = Math.max(inizioOss(T0, 12), 0); let nuovi = 0
      for (let i = 0; i < N; i++) {
        const a = per ? per[i] : ult[i] == null ? [] : [ult[i]]
        const prima = a.some(t => t <= T0 && t > da), dopo = a.some(t => t > T0)
        if (!prima && !dopo) { if (a.length) fuori.prima++; else fuori.senzaInizio++; continue }
        y[i] = dopo ? 0 : 1; if (!dopo) fine[i] = T0
        if (!prima) { addestra[i] = 0; nuovi++ }                 // cliente nuovo: riceve lo score, non entra nell'addestramento
      }
      if (nuovi) avvisi.push(`${nuovi} clienti nuovi negli ultimi ${soglia} giorni: ricevono lo score ma non entrano nell’addestramento`)
      Wini = T0
    }
    togli(modo === 'inattivita' ? 'Senza acquisti' : 'Senza data di inizio', fuori.senzaInizio); togli('Inizio nel futuro', fuori.futuro); togli('Fine prima dell’inizio', fuori.ordine)
    togli(modo === 'inattivita' ? `Nessun acquisto nei 12 mesi prima del ${itData(T0)}` : `Usciti prima del ${Wini ? itData(Wini) : ''}`, fuori.prima)
    togli('Uscite non evitabili', nonEvit)
    const tieni = []; for (let i = 0; i < N; i++) if (y[i] >= 0) tieni.push(i)
    imbuto.push(['Clienti pronti', tieni.length])
    const usciti = tieni.filter(i => y[i] === 1).length

    // ── movimenti → misure per cliente, contate prima di T (o prima dell'uscita, tolto l'intervallo operativo)
    const n = tieni.length, taglia = v => tieni.map(i => v[i])
    const finiA = Float64Array.from(tieni, i => modo === 'inattivita' ? T0 : y[i] === 1 ? fine[i] - GAP * GIORNO : Tm)
    const finiO = Float64Array.from(tieni, (i, j) => y[i] === 1 ? finiA[j] : Tm)
    const nuovoIdx = new Int32Array(N).fill(-1); tieni.forEach((i, j) => { nuovoIdx[i] = j })
    const variabili = []
    const V = (k, l, tipo, v, o = {}) => { const x = { k, l, tipo, v, ora: o.ora || v, unita: o.unita || '', fam: o.fam || 'altro', ruolo: o.ruolo || null, segnale: o.segnale || null, origine: o.origine || '', regola: o.regola || '', stato: 'usa', motivo: '' }; variabili.push(x); return x }
    const daTab = e => e.tab.nome + ' · ' + e.c.nome
    const num = (e) => taglia(e.v)

    // ── variabili dai campi riconosciuti
    const f = finiA, prev = modo === 'inattivita'
    if (att) { const a = taglia(att), an = (g) => a.map((t, j) => t == null ? null : Math.max(0, (g[j] - t) / GIORNO / ANNO)); const fa = prev ? f : Float64Array.from(tieni, i => fine[i]); V('anzianita', 'Anzianità', 'numero', an(fa), { ora: prev ? an(finiO) : null, unita: 'anni', fam: 'relazione', ruolo: 'anzianita', segnale: 'nuovo', origine: daTab(campi.data_attivazione), regola: 'giorni fra inizio e T, o uscita, ÷ 365' }) }
    else if (campi.anzianita) { const e = campi.anzianita, d = durataInAnni(e); V('anzianita', 'Anzianità', 'numero', taglia(e.v).map(x => x == null ? null : x * d.f), { unita: 'anni', fam: 'relazione', ruolo: 'anzianita', segnale: 'nuovo', origine: daTab(e), regola: `letta in ${d.u}` }) }
    for (const r of ['ricavo', 'margine']) if (campi[r]) { const e = campi[r], annuo = /\b(annu\w*|year\w*|annual)\b/.test(e.c.p); V(r, RUOLI[r].l, 'numero', num(e).map(x => x == null ? null : annuo ? x / 12 : x), { unita: '€', fam: 'valore', ruolo: r, origine: daTab(e), regola: annuo ? 'importo annuo ÷ 12' : '' }) }
    if (campi.eta) { const e = campi.eta; let q = 0, es = null; const v = num(e).map(x => { if (x != null && (x <= 0 || x > 110)) { q++; es = es ?? x; return null } return x }); nota('impossibili', e.tab, e.c, q, es, null); V('eta', 'Età', 'numero', v, { unita: 'anni', fam: 'anagrafica', ruolo: 'eta', origine: daTab(e) }) }
    else if (campi.anno_nascita) { const e = campi.anno_nascita, ay = new Date(Tm).getUTCFullYear(); V('eta', 'Età', 'numero', num(e).map(x => x == null || ay - x <= 0 || ay - x > 110 ? null : ay - x), { unita: 'anni', fam: 'anagrafica', ruolo: 'eta', origine: daTab(e), regola: 'anno di T − anno di nascita' }) }
    else if (campi.data_nascita) { const e = campi.data_nascita; V('eta', 'Età', 'numero', num(e).map(t => { if (t == null) return null; let a = (Tm - t) / GIORNO / 365.25; if (a < 0) a += 100; return a > 0 && a <= 110 ? Math.floor(a) : null }), { unita: 'anni', fam: 'anagrafica', ruolo: 'eta', origine: daTab(e), regola: 'anni compiuti a T' }) }
    if (campi.data_scadenza) { const e = campi.data_scadenza, a = taglia(e.v), fa = Float64Array.from(tieni, i => prev ? T0 : fine[i]); V('giorni_scadenza', 'Giorni al rinnovo', 'numero', a.map((t, j) => t == null ? null : (t - fa[j]) / GIORNO), { unita: 'giorni', fam: 'contratto', ruolo: 'giorni_scadenza', segnale: 'scadenza', origine: daTab(e), regola: 'giorni fra T, o uscita, e scadenza' }) }
    const SEGN = { sconto: 'prezzo', n_prodotti: 'monoprodotto', reclami: 'reclami', ticket: 'reclami', rettifiche: 'reclami', nps: 'reclami', insoluti: 'pagamenti', solleciti: 'pagamenti', metodo_pagamento: 'pagamenti', fattura_digitale: 'digitale', area_web: 'digitale', var_consumo: 'calo', canale: 'ingresso', prodotto: 'prodotto', cambi_prodotto: 'prezzo' }
    const LIM = { sconto: [0, 100], nps: [0, 10] }
    for (const r of ['n_prodotti', 'reclami', 'ticket', 'cambi_prodotto', 'rettifiche', 'insoluti', 'solleciti', 'sconto', 'var_consumo', 'nps']) if (campi[r]) {
      const e = campi[r], R = RUOLI[r], lim = LIM[r]; let q = 0, es = null
      const v = num(e).map(x => { if (x != null && lim && (x < lim[0] || x > lim[1])) { q++; es = es ?? x; return null } return x })
      nota('impossibili', e.tab, e.c, q, es, null)
      V(r, R.l, e.c.tipo === 'sino' ? 'sino' : R.conta ? 'conteggio' : R.u === '%' ? 'percentuale' : 'numero', v, { unita: R.u, fam: R.fam, ruolo: r, segnale: SEGN[r], origine: daTab(e) })
    }
    for (const r of ['fattura_digitale', 'area_web']) if (campi[r]) V(r, RUOLI[r].l, 'sino', num(campi[r]), { fam: 'canale', ruolo: r, segnale: 'digitale', origine: daTab(campi[r]) })
    for (const r of ['prodotto', 'tipo_cliente', 'fascia_eta', 'canale', 'metodo_pagamento', 'provincia', 'regione']) if (campi[r]) V(r, r === 'regione' && campi[r].c.k !== 'regione' ? etichetta(campi[r].c.nome) : RUOLI[r].l, campi[r].c.tipo === 'sino' ? 'sino' : 'categoria', num(campi[r]), { fam: RUOLI[r].fam, ruolo: r, segnale: SEGN[r], origine: daTab(campi[r]) })

    // ── territorio: punti vendita, concorrenti, distanze
    const luogo = t => { const la = col(t, 'lat'), lo = col(t, 'lon'), alt = t.colonne.filter(c => c !== la && c !== lo), out = []; for (let i = 0; i < t.n; i++) if (la.v[i] != null && lo.v[i] != null) { const o = { lat: la.v[i], lon: lo.v[i] }; for (const c of alt) o[parole(c.nome).replace(/ /g, '_')] = c.v[i]; o.nome = o.nome ?? o.punto_vendita ?? o.negozio ?? o.id_punto ?? ''; o.marchio = o.marchio ?? o.insegna ?? o.brand ?? o.competitor ?? o.concorrente ?? ''; o.tipo_punto = o.tipo_punto ?? ''; out.push(o) } return out }
    const pv = T.filter(t => t.tipo === 'punti').flatMap(luogo), co = T.filter(t => t.tipo === 'concorrenti').flatMap(luogo)
    let lat = null, lon = null
    if (campi.lat && campi.lon) {
      lat = num(campi.lat); lon = num(campi.lon); const g = coordinate(lat, lon); nota('coordinate', campi.lat.tab, campi.lat.c, g.n, g.da, g.a); nota('impossibili', campi.lat.tab, campi.lat.c, g.via, g.da2, null)
    }
    const vicino = (P, k, l, seg) => {
      if (!lat || !P.length) return null
      const cerca = root.LumeBase.indiceVicini(P), chi = new Array(n).fill(null)
      const v = lat.map((a, j) => { if (a == null || lon[j] == null) return null; const r = cerca(a, lon[j]); chi[j] = r.idx; return r.km })
      V(k, l, 'numero', v, { unita: 'km', fam: 'territorio', ruolo: k, segnale: seg, origine: 'posizione del cliente', regola: 'distanza in linea d’aria' }); return { km: v, chi }
    }
    const dco = vicino(co, 'dist_concorrente', 'Distanza dal concorrente', 'concorrente'), dpv = vicino(pv, 'dist_punto', 'Distanza dal tuo punto vendita', null)

    // ── prodotti e prezzi di mercato
    const tp = T.find(t => t.tipo === 'prodotti'), tm = T.find(t => t.tipo === 'prezzi'), righeDi = t => { const c = t.colonne.map(x => [parole(x.nome).replace(/ /g, '_'), x.v]); return Array.from({ length: t.n }, (_, i) => Object.fromEntries(c.map(([k, v]) => [k, v[i]]))) }
    const prodotti = tp ? righeDi(tp) : [], mercato = tm ? righeDi(tm) : []
    if (prodotti.length && campi.prodotto) {
      const kp = Object.keys(prodotti[0]).find(k => /^(prodotto|offerta|product|plan|piano|nome_prodotto|nome_offerta)$/.test(k)) || Object.keys(prodotti[0])[0]
      const mp = new Map(prodotti.map(p => [chiave(p[kp]), p])), nomi = variabili.find(x => x.k === 'prodotto').v, P1 = nomi.map(s => s == null ? undefined : mp.get(chiave(s)))
      const orf = new Set(); nomi.forEach((s, j) => { if (s != null && !P1[j]) orf.add(s) }); if (orf.size) avvisi.push(`Prodotti senza riga nel listino: ${[...orf].slice(0, 5).join(', ')}`)
      const kt = Object.keys(prodotti[0]).find(k => /tipo.*prezzo|price_type/.test(k)), ku = Object.keys(prodotti[0]).find(k => /prezzo_unitario|unit_price|^prezzo$|^price$/.test(k)), kc = Object.keys(prodotti[0]).find(k => /categoria|category|linea/.test(k))
      if (kt) V('prezzo_variabile', 'Prezzo variabile', 'sino', P1.map(p => p && p[kt] != null ? (/variab|indicizz|index/i.test(p[kt]) ? 1 : 0) : null), { fam: 'prezzo', ruolo: 'prezzo_variabile', segnale: 'prezzo', origine: tp.nome + ' · ' + kt, regola: 'dal listino, per prodotto' })
      if (ku && mercato.length) {
        const mu = Object.keys(mercato[0]).find(k => /prezzo_unitario|unit_price|^prezzo$|^price$/.test(k)), G = {}
        for (const r of mercato) { const k = `${chiave(r[kc])}|${chiave(kt ? r[kt] : '')}`; if (r[mu] != null) (G[k] = G[k] || []).push(r[mu]) }
        const sc1 = campi.sconto ? num(campi.sconto) : null
        const rap = fn => P1.map((p, j) => { const g = p && G[`${chiave(p[kc])}|${chiave(kt ? p[kt] : '')}`]; if (!g || p[ku] == null) return null; const m = fn(g), e = p[ku] * (1 - ((sc1 && sc1[j]) || 0) / 100); return (e - m) / m * 100 })
        V('gap_prezzo', 'Prezzo rispetto al mercato', 'percentuale', rap(g => g.reduce((s, x) => s + x, 0) / g.length), { unita: '%', fam: 'prezzo', ruolo: 'gap_prezzo', segnale: 'prezzo', origine: `${tp.nome}, ${tm.nome}`, regola: 'prezzo scontato rispetto alla media dei concorrenti' })
        V('gap_minimo', 'Prezzo rispetto al più basso', 'percentuale', rap(g => Math.min(...g)), { unita: '%', fam: 'prezzo', segnale: 'prezzo', origine: `${tp.nome}, ${tm.nome}`, regola: 'prezzo scontato rispetto al concorrente più economico' })
        const s = variabili.find(x => x.k === 'sconto'); if (s) { s.stato = 'no'; s.motivo = 'già nel prezzo rispetto al mercato' }
      }
    }

    // ── movimenti
    const misure = []; let aperte = null
    for (const x of mov) {
      const [g, nome] = genere(x.t, x.stessa), MV = aggrega(x, g, nome, { nuovoIdx, n, finiA, finiO: prev ? finiO : null, prev })
      const r = { ticket: 'ticket', reclami: 'reclami', solleciti: 'solleciti' }[g]
      for (const m of MV) {
        if (m.k.endsWith('_n12') && r) { if (variabili.some(z => z.ruolo === r)) continue; V(r, RUOLI[r].l, 'conteggio', m.v, { ora: m.ora, fam: RUOLI[r].fam, ruolo: r, segnale: SEGN[r], origine: x.t.nome, regola: m.regola }); continue }
        if (m.ricavo && !variabili.some(z => z.ruolo === 'ricavo')) { V('ricavo', 'Spesa mensile', 'numero', m.v.map(q => q == null ? null : q / 12), { ora: m.ora && m.ora.map(q => q == null ? null : q / 12), unita: '€', fam: 'valore', ruolo: 'ricavo', origine: x.t.nome, regola: 'importo dei 12 mesi ÷ 12' }); continue }
        V(m.k, m.l, m.tipo, m.v, { ora: m.ora, unita: m.unita, fam: m.fam, segnale: m.segnale, origine: x.t.nome, regola: m.regola })
      }
      misure.push({ tab: x.t.nome, genere: g, righe: x.t.n, trovate: x.trovate })
      if (['ticket', 'reclami', 'sinistri'].includes(g)) {        // pratiche ancora aperte: servono per la lista contatti
        const st = x.t.colonne.find(c => c.tipo === 'categoria' && [...c.livelli.keys()].some(s => APERTA.test(parole(s))))
        if (st) { aperte = aperte || new Array(n).fill(0); for (let i = 0; i < x.t.n; i++) if (x.idx[i] >= 0 && st.v[i] != null && APERTA.test(parole(st.v[i]))) { const j = nuovoIdx[x.idx[i]]; if (j >= 0) aperte[j]++ } }
      }
    }
    if (!att && !campi.anzianita && acq && modo === 'inattivita') { const per = acquistiPerCliente(acq.x, N), a = tieni.map(i => per[i].length ? per[i][0] : null), an = g => a.map((t, j) => t == null || t > g[j] ? null : (g[j] - t) / GIORNO / ANNO); V('anzianita', 'Anzianità', 'numero', an(finiA), { ora: an(finiO), unita: 'anni', fam: 'relazione', ruolo: 'anzianita', segnale: 'nuovo', origine: acq.x.t.nome, regola: 'dal primo acquisto a T' }) }

    // ── tutte le altre colonne: ogni tipo diventa una variabile, oppure e' esclusa con il motivo
    const contatto = { consensi: [], blacklist: [], recapiti: [], ultimo: campi.ultimo_contatto ? num(campi.ultimo_contatto) : null, aperta: campi.pratica_aperta ? num(campi.pratica_aperta) : aperte }
    const chiavi = new Set(variabili.map(v => v.k)), unica = k => { let s = k || 'colonna', i = 2; while (chiavi.has(s)) s = k + i++; chiavi.add(s); return s }
    const no = (e, tipo, motivo) => { const x = V(unica(e.c.k), etichetta(e.c.nome), tipo, num(e), { origine: daTab(e) }); x.stato = 'no'; x.motivo = motivo; x.colonna = true; return x }
    for (const e of extra) {
      const c = e.c, l = etichetta(c.nome), o = { origine: daTab(e), fam: famiglia(c), segnale: segnaleDa(c) }
      if (e.multi) { contatto[e.multi === 'consenso' ? 'consensi' : 'blacklist'].push({ l, p: c.p, v: num(e) }); no(e, 'sino', e.multi === 'consenso' ? 'consenso: filtra solo la lista contatti' : 'filtra solo la lista contatti'); continue }
      if (c.aggiunta) continue
      if (c.tipo === 'vuota') { no(e, 'vuota', 'vuota'); continue }
      if (c.tipo === 'codice') { no(e, 'codice', c.contatore ? 'numero di riga' : 'codice identificativo'); continue }
      if (c.tipo === 'personale') {
        if (['email', 'telefono'].includes(c.sotto)) contatto.recapiti.push({ tipo: c.sotto, v: num(e) })
        const x = no(e, 'personale', `dato personale: ${c.sotto}`); x.v = x.ora = x.v.map(z => z == null ? 0 : 1); x.personale = true
        continue
      }
      if (c.tipo === 'data' && TECNICA.test(c.p)) { no(e, 'data', 'data tecnica, cambia quando si aggiorna la scheda'); continue }
      if (c.tipo === 'data') {
        const a = num(e), fa = Float64Array.from(tieni, i => prev ? T0 : fine[i]), v = a.map((t, j) => t == null ? null : (fa[j] - t) / GIORNO), avanti = v.filter(z => z != null && z < 0).length > v.filter(z => z != null).length / 2
        V(unica(c.k), avanti ? `Giorni a: ${l}` : `Giorni da: ${l}`, 'numero', avanti ? v.map(z => z == null ? null : -z) : v, { ...o, unita: 'giorni', regola: 'distanza in giorni da T, o dall’uscita' }); continue
      }
      if (c.tipo === 'testo') { const w = dalTesto(e, num(e)); no(e, 'testo', w.length ? 'testo: usate le parole più frequenti' : 'testo libero'); for (const [p, v] of w) V(unica(c.k + p), `${l}: «${p}»`, 'sino', v, { ...o, regola: 'la parola compare nel testo' }); continue }
      if (c.tipo === 'numero') { const u = c.unita || (/\b(pct|perc|percentuale)\b/.test(c.p) ? '%' : /\b(eur|euro)\b/.test(c.p) ? '€' : ''); V(unica(c.k), l, /%/.test(u) ? 'percentuale' : c.interi && c.distinti <= 30 ? 'conteggio' : 'numero', num(e), { ...o, unita: u }); continue }
      if (c.tipo === 'sino') { V(unica(c.k), l, 'sino', num(e), o); continue }
      if (c.sotto === 'cap') { no(e, 'categoria', 'territorio: serve per la mappa'); continue }
      const lv = [...c.livelli.keys()].map(parole), durata = lv.length <= 6 && lv.some(z => /\b(mensil\w*|month\w*|senza vincolo|nessuno?)\b/.test(z)) && lv.some(z => /\b(annu\w*|year\w*|12 mesi|24 mesi|biennal\w*)\b/.test(z))
      V(unica(c.k), l, 'categoria', num(e), durata ? { ...o, fam: 'contratto', segnale: 'vincolo' } : o)
    }
    if (campi.comune) no(campi.comune, 'categoria', 'territorio: serve per la mappa').k = 'comune'
    for (const [r, m] of [['stato', 'dice già chi è uscito'], ['data_cessazione', 'dice già chi è uscito'], ['motivo_uscita', 'esiste solo per chi è uscito'], ['data_ultimo', modo === 'inattivita' ? 'definisce il churn' : ''], ['pratica_aperta', 'filtra solo la lista contatti'], ['ultimo_contatto', 'filtra solo la lista contatti']]) if (campi[r]) {
      if (r === 'data_ultimo' && modo !== 'inattivita') { const a = num(campi[r]); V('giorni_ultimo', 'Giorni dall’ultimo acquisto', 'numero', a.map((t, j) => t == null ? null : (fine[tieni[j]] - t) / GIORNO), { unita: 'giorni', fam: 'comportamento', segnale: 'recenza', origine: daTab(campi[r]) }); continue }
      no(campi[r], campi[r].c.tipo, m)
    }

    // ── clienti
    const ids = tieni.map(i => cid.v[clienti[i].r]), com = campi.comune ? num(campi.comune) : null
    const Y = Int8Array.from(tieni, i => y[i]), usa = Uint8Array.from(tieni, i => addestra[i])
    const finiV = Float64Array.from(tieni, i => fine[i]), attV = att ? taglia(att) : null, motV = mot ? taglia(mot) : null
    Object.assign(ris, {
      ok: true, N: n, id: ids, y: Y, addestra: usa, fine: finiV, inizio: attV, motivo: motV, comune: com, lat, lon, pv, co, dco, dpv, variabili, contatto, prodotti, mercato,
      T: Tm, haDate, T0, campi, struttura, collegate, resto, movimenti: misure, imbuto, usciti, corr,
      definizioni: { modo, possibili, esito: modo === 'inattivita' ? null : modo === 'cessazione' ? W : null, soglia, intervallo: mov.length && modo === 'cessazione' ? GAP : null, da: Wini, disegno: modo === 'inattivita' ? 'prospettico' : 'retrospettivo', uscite: [...uscite].map(([s, o]) => ({ motivo: s, n: o.n, esclusa: o.esclusa })).sort((a, b) => b.n - a.n), nonEvitabili: nonEvit },
    })
    return ris
  }
  const itData = t => new Date(t).toLocaleDateString('it-IT', { timeZone: 'UTC' })

  // ── misure dai movimenti: conteggi, importi, ultimo evento, ultimi 3 mesi sui 3 precedenti, regolarita'
  function genere(t, stessa) {
    const p = parole(t.nome + ' ' + (t.file || '')), c = parole(t.colonne.map(x => x.nome).join(' '))
    const g = GENERI.find(([, , re]) => re.test(parole(t.nome))) || GENERI.find(([, , re]) => re.test(p))
    if (g) return g
    if (/\b(quantit\w*|quantity|qty|qta|unit price|prezzo unitario|invoice|scontrin\w*|sku)\b/.test(c) || (stessa && importoEvento(t))) return GENERI[8]
    return [chiave(t.nome), etichetta(t.nome), null]
  }
  function dataEvento(t) {
    const D = t.colonne.filter(c => c.tipo === 'data' && !/\b(nascita|birth|scadenza|expiry)\b/.test(c.p)); if (!D.length) return null
    const p = c => c.pieni / t.n + (/\b(apertura|evento|acquisto|ordine|order|invoice|fattura|emissione|transazion\w*|transaction|purchase|lettura|data|date)\b/.test(c.p) ? .5 : 0) - (/\b(chiusura|fine|close\w*|pagamento|modifica|update\w*)\b/.test(c.p) ? .6 : 0)
    return D.sort((a, b) => p(b) - p(a))[0]
  }
  function importoEvento(t) {
    const N = t.colonne.filter(c => c.tipo === 'numero' && !c.geo)
    const q = N.find(c => /\b(quantit\w*|quantity|qty|qta|pezzi|units|n pezzi)\b/.test(c.p)), pu = N.find(c => /\b(unit ?price|prezzo unitario|price|prezzo)\b/.test(c.p))
    const tot = N.find(c => /\b(importo|totale|amount|total|valore|value|spesa|sales|ricavo|fatturato|netto|imponibile|incasso|revenue)\b/.test(c.p) && c !== pu)
    if (tot) return { v: tot.v, nome: tot.nome }
    if (q && pu) return { v: q.v.map((x, i) => x == null || pu.v[i] == null ? null : x * pu.v[i]), nome: `${q.nome} × ${pu.nome}` }
    return pu ? { v: pu.v, nome: pu.nome } : null
  }
  function acquistiPerCliente(x, N) {              // giorni di acquisto distinti, in ordine
    if (x._per) return x._per
    const imp = importoEvento(x.t), per = Array.from({ length: N }, () => [])
    for (let i = 0; i < x.t.n; i++) { const c = x.idx[i], t = x.data.v[i]; if (c < 0 || t == null || (imp && imp.v[i] != null && imp.v[i] <= 0)) continue; per[c].push(t) }
    for (let c = 0; c < N; c++) { const a = per[c]; if (a.length > 1) { a.sort((p, q) => p - q); let k = 1; for (let j = 1; j < a.length; j++) if (a[j] !== a[k - 1]) a[k++] = a[j]; a.length = k } }
    return x._per = per
  }
  function aggrega(x, g, nome, { nuovoIdx, n, finiA, finiO, prev }) {
    const t = x.t, D = x.data, out = []
    // righe raggruppate per cliente
    const conta = new Int32Array(n + 1), pos = new Int32Array(t.n)
    for (let i = 0; i < t.n; i++) { const c = x.idx[i] < 0 ? -1 : nuovoIdx[x.idx[i]]; pos[i] = c; if (c >= 0) conta[c + 1]++ }
    for (let c = 0; c < n; c++) conta[c + 1] += conta[c]
    const ord = new Int32Array(conta[n]), sl = conta.slice(); for (let i = 0; i < t.n; i++) if (pos[i] >= 0) ord[sl[pos[i]]++] = i
    const doc = t.colonne.find(c => c !== x.c && ['codice', 'categoria', 'testo', 'numero'].includes(c.tipo) && /\b(fattura|invoice|ordine|order|scontrino|ricevuta|documento|ticket|transazione|transaction|receipt|basket|pratica)\b/.test(c.p) && c.distinti > t.n * .02)
    const imp = importoEvento(t), art = t.colonne.find(c => ['categoria', 'codice', 'testo'].includes(c.tipo) && c !== doc && c !== x.c && /\b(prodotto|product|articolo|item|stock code|sku|reparto|categoria|category)\b/.test(c.p))
    const mensile = D && campiona(D.v, 500).every(d => new Date(d).getUTCDate() === 1) && conta[n] / n > 1
    const serie = !imp && ['accessi', 'consumi'].includes(g) ? t.colonne.find(c => c.tipo === 'numero' && !c.geo && !/\b(anno|year|mese|month)\b/.test(c.p)) : null, mis = imp || (serie && { v: serie.v, nome: serie.nome, u: serie.unita || '' })
    const altri = t.colonne.filter(c => c !== serie && c.tipo === 'numero' && !c.geo && !(imp && imp.nome.includes(c.nome)) && !/\b(quantit\w*|quantity|qty|qta|price|prezzo|anno|year|mese|month)\b/.test(c.p)).slice(0, 2)
    if (!D) {                                        // senza data: solo conteggio e media, su tutto lo storico
      const v = new Array(n).fill(0); for (let c = 0; c < n; c++) v[c] = conta[c + 1] - conta[c]
      return [{ k: `${g}_n`, l: `${nome}: numero`, tipo: 'conteggio', v, fam: 'comportamento', regola: 'righe per cliente, senza data' }]
    }
    const misura = fini => {
      const M = { n12: new Array(n).fill(0), imp12: new Array(n).fill(0), ultimo: new Array(n).fill(null), prodotti: new Array(n).fill(0), a3: new Float64Array(n), b3: new Float64Array(n), mesi: Array.from({ length: n }, () => null), varia: new Array(n).fill(null), altri: altri.map(() => new Array(n).fill(0)), storia: new Float64Array(n) }
      for (let c = 0; c < n; c++) {
        const F = fini[c], docs = doc ? new Set() : null, arts = art ? new Set() : null, mesi = new Float64Array(12); let primo = Infinity
        for (let q = conta[c]; q < conta[c + 1]; q++) {
          const i = ord[q], d = D.v[i]; if (d == null) continue
          if (d < primo) primo = d
          const g1 = (F - d) / GIORNO; if (g1 < 0 || g1 >= 365) { if (g1 >= 365 && (M.ultimo[c] == null || g1 < M.ultimo[c])) M.ultimo[c] = g1; continue }
          if (docs) { const k = doc.v[i]; if (k != null && !docs.has(k)) { docs.add(k); M.n12[c]++ } } else M.n12[c]++
          if (M.ultimo[c] == null || g1 < M.ultimo[c]) M.ultimo[c] = g1
          const a = mis ? mis.v[i] || 0 : 1; M.imp12[c] += a; mesi[Math.min(11, Math.floor(g1 / 30.42))] += a
          if (arts && art.v[i] != null) arts.add(art.v[i])
          altri.forEach((z, k) => { M.altri[k][c] += z.v[i] || 0 })
        }
        M.a3[c] = mesi[0] + mesi[1] + mesi[2]; M.b3[c] = mesi[3] + mesi[4] + mesi[5]; M.mesi[c] = mesi; M.storia[c] = primo === Infinity ? 0 : (F - primo) / GIORNO
        if (arts) M.prodotti[c] = arts.size
        const k = Math.min(12, Math.max(1, Math.round(M.storia[c] / 30.42))); if (k >= 6) { let s = 0, w = 0; for (let z = 0; z < k; z++) s += mesi[z]; s /= k; for (let z = 0; z < k; z++) w += (mesi[z] - s) ** 2; M.varia[c] = s > 0 ? Math.sqrt(w / k) / s * 100 : null }
      }
      return M
    }
    const A = misura(finiA), O = finiO ? misura(finiO) : null, attivi = A.n12.filter(z => z > 0).length || 1, media = A.n12.reduce((s, z) => s + z, 0) / attivi
    const mette = (k, l, tipo, f, o = {}) => out.push({ k: `${g}_${k}`, l: `${nome}: ${l}`, tipo, v: f(A), ora: O ? f(O) : null, fam: 'comportamento', ...o })
    if (mensile && mis) {
      const voce = etichetta(mis.nome).toLowerCase(); mette('totale', `${voce} in 12 mesi`, 'numero', M => M.imp12, { ...(voce === nome.toLowerCase() ? { l: `${nome} in 12 mesi` } : {}), unita: imp ? '€' : mis.u, fam: imp ? 'valore' : 'comportamento', ricavo: imp && ['fatture', 'pagamenti'].includes(g), regola: `somma di ${mis.nome}` })
      mette('andamento', 'ultimi 3 mesi sui 3 precedenti', 'percentuale', M => M.n12.map((_, c) => M.storia[c] < 150 || M.b3[c] <= 0 ? null : Math.min(300, (M.a3[c] / M.b3[c] - 1) * 100)), { unita: '%', segnale: 'calo', regola: 'variazione percentuale' })
      mette('mesizero', '', 'conteggio', M => M.mesi.map((m, c) => { const k = Math.min(12, Math.max(1, Math.round(M.storia[c] / 30.42))); let z = 0; for (let j = 0; j < k; j++) if (!m[j]) z++; return z }), { l: `Mesi senza ${nome.toLowerCase()}`, segnale: 'recenza', regola: 'mesi senza attività negli ultimi 12' })
      mette('variabilita', 'variabilità fra i mesi', 'percentuale', M => M.varia, { unita: '%', regola: 'deviazione standard ÷ media, con almeno 6 mesi' })
      return out
    }
    mette('n12', '', 'conteggio', M => M.n12, { l: `${nome} in 12 mesi`, segnale: ['acquisti', 'accessi'].includes(g) ? 'recenza' : null, regola: doc ? `${doc.nome} distinti nei 12 mesi prima di T` : 'righe nei 12 mesi prima di T' })
    if (media < 4 && !prev) return out                // eventi rari: basta il conteggio
    if (imp) mette('importo', 'importo in 12 mesi', 'numero', M => M.imp12, { unita: '€', fam: 'valore', ricavo: ['acquisti', 'fatture', 'pagamenti'].includes(g), regola: `somma di ${imp.nome}` })
    if (imp) mette('medio', 'importo medio', 'numero', M => M.imp12.map((s, c) => M.n12[c] ? s / M.n12[c] : null), { unita: '€', fam: 'valore', regola: 'importo ÷ numero' })
    mette('ultimo', 'giorni dall’ultimo', 'numero', M => M.ultimo, { unita: 'giorni', segnale: 'recenza', regola: 'giorni fra l’ultimo evento e T' })
    mette('andamento', 'ultimi 3 mesi sui 3 precedenti', 'percentuale', M => M.n12.map((_, c) => M.storia[c] < 180 || M.b3[c] <= 0 ? null : Math.min(300, (M.a3[c] / M.b3[c] - 1) * 100)), { unita: '%', segnale: 'calo', regola: 'variazione percentuale, solo con almeno 6 mesi di storia' })
    if (media >= 8) mette('mesizero', '', 'conteggio', M => M.mesi.map(m => m.reduce((s, z) => s + (z ? 0 : 1), 0)), { l: `Mesi senza ${nome.toLowerCase()}`, segnale: 'recenza', regola: 'mesi a zero negli ultimi 12' })
    if (art) mette('varieta', 'prodotti diversi', 'conteggio', M => M.prodotti, { fam: 'prodotto', regola: `${art.nome} distinti in 12 mesi` })
    altri.forEach((z, k) => mette(z.k, `${etichetta(z.nome).toLowerCase()} in 12 mesi`, 'numero', M => M.altri[k], { unita: z.unita || '', regola: `somma di ${z.nome}` }))
    return out
  }
  function durataInAnni(e) {
    const p = e.c.p + ' ' + (e.c.unita || ''), v = e.v.filter(x => x != null), mx = quantileOrd(ordinati(v), .99)
    if (/\b(mes[ie]|months?|month on book|m)\b/.test(p)) return { f: 1 / 12, u: 'mesi' }
    if (/\b(anni|anno|years?)\b/.test(p)) return { f: 1, u: 'anni' }
    if (/\b(giorni|days?|gg)\b/.test(p)) return { f: 1 / 365, u: 'giorni' }
    return mx <= 20 ? { f: 1, u: 'anni' } : mx <= 600 ? { f: 1 / 12, u: 'mesi' } : { f: 1 / 365, u: 'giorni' }
  }
  function coordinate(lat, lon) {      // scambiate, senza decimali o a zero
    let q = 0, via = 0, da = null, a = null, da2 = null
    const scala = (x, lo, hi) => { let z = Math.abs(x), k = 0; while (z > hi && k < 9) { z /= 10; k++ } return z >= lo && z <= hi ? z * Math.sign(x) : null }
    for (let i = 0; i < lat.length; i++) {
      let x = lat[i], z = lon[i]; if (x == null || z == null) { lat[i] = lon[i] = null; continue }
      if ((x === 0 && z === 0)) { via++; da2 = da2 || '0, 0'; lat[i] = lon[i] = null; continue }
      const sballate = Math.abs(x) > 90 || Math.abs(z) > 180, scambiate = x > 6 && x < 19 && z > 35 && z < 47.5
      if (!sballate && !scambiate) continue
      const prima = `${fmtN(x)}, ${fmtN(z)}`
      if (sballate) { const x1 = scala(x, 35, 47.5), z1 = scala(z, 6, 19); if (x1 != null && z1 != null) { q++; da = da || prima; lat[i] = x1; lon[i] = z1; a = a || `${fmtN(x1)}, ${fmtN(z1)}` } else { via++; da2 = da2 || prima; lat[i] = lon[i] = null } continue }
      q++; da = da || prima; lat[i] = z; lon[i] = x; a = a || `${fmtN(z)}, ${fmtN(x)}`
    }
    return { n: q, via, da, a, da2 }
  }
  const FERME = new Set('della delle degli dello nella nelle negli sulla sulle alla alle agli dalla dalle dagli questo questa quello quella sono stato stata essere anche come quando dove perche molto poco ancora senza dopo prima verso sempre avere fatto fare cliente clienti customer with that this from have been were will your their about which would there them they what when more than into only other some very just because after before while could should'.split(' '))
  function dalTesto(e, v) {            // testo libero → le parole piu' frequenti, senza nomi propri ne' recapiti
    const pieni = v.filter(x => x != null).length; if (pieni < v.length * .2) return []
    const f = new Map(), P = v.map(s => s == null ? null : new Set(parole(String(s).replace(/\S+@\S+|\+?\d[\d\s.\-/]{6,}/g, ' ')).split(' ').filter(w => w.length >= 4 && !/\d/.test(w) && !FERME.has(w))))
    for (const p of P) if (p) for (const w of p) f.set(w, (f.get(w) || 0) + 1)
    return [...f].filter(([, q]) => q >= pieni * .03 && q <= pieni * .6).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([w]) => [w, P.map(p => p ? (p.has(w) ? 1 : 0) : null)])
  }
  const FAMIGLIE = [['valore', /\b(balance|saldo|importo|valore|charges|total charges|premi\w*|spesa|salary|amount|revenue|income|limit|credit)\b/], ['pagamenti', /\b(pagament\w*|payment|insolut\w*|ritard\w*|late|overdue|debito)\b/], ['prodotto', /\b(prodott\w*|product\w*|serviz\w*|service\w*|streaming\w*|protection|security|backup|lines?|linee|internet|phone|card|garanz\w*|opzion\w*|seats)\b/], ['canale', /\b(app|web|online|digital\w*|login\w*|access\w*|canale|channel|paperless)\b/], ['relazione', /\b(support\w*|ticket\w*|reclam\w*|assistenz\w*|satisfaction|soddisfazion\w*|chiamat\w*|call\w*|sinistr\w*|contact\w*)\b/], ['contratto', /\b(contract|contratto|vincolo|durata|rinnov\w*|renew\w*|scadenz\w*|term)\b/], ['anagrafica', /\b(gender|genere|sesso|partner|dependents|senior\w*|married|marital|eta|age|education|professione|occupation|country|geography|figli|nucleo)\b/], ['comportamento', /\b(utilizz\w*|usage|frequenz\w*|frequency|consum\w*|visit\w*|ordin\w*|order\w*|minut\w*|ore|hours|traffico|transazion\w*|trans|active member)\b/]]
  const famiglia = c => (FAMIGLIE.find(([, re]) => re.test(c.p)) || ['altro'])[0]
  const SEGNALI = [['vincolo', /\b(contract|contratto|tipo contratto|vincolo|commitment|contract type|durata contratto)\b/], ['assistenza', /\b(tech support|technical support|online security|online backup|device protection|premium support|protezione|assistenza premium)\b/], ['reclami', /\b(satisfaction\w*|soddisfazion\w*|complain\w*|reclam\w*|support calls?|service calls?|sinistr\w*)\b/], ['guida', /\b(onboarding|guida iniziale|benvenuto|welcome|formazione iniziale)\b/], ['digitale', /\b(app|login\w*|accessi|online account|web)\b/], ['calo', /\b(variazion\w*|change|trend|andamento|chng)\b/], ['pagamenti', /\b(payment|pagament\w*|late|ritard\w*|overdue)\b/], ['inattivo', /\b(active member|is active|attivita|inactive|inattiv\w*|months inactive)\b/], ['prezzo', /\b(price|prezzo|tariffa|charges|premium)\b/]]
  const segnaleDa = c => (SEGNALI.find(([, re]) => re.test(c.p)) || [null])[0]
  function indovinaSettore(T) {
    const testo = parole(T.map(t => t.nome + ' ' + t.colonne.map(c => c.nome + ' ' + (c.tipo === 'categoria' && c.livelli ? [...c.livelli.keys()].slice(0, 12).join(' ') : '')).join(' ')).join(' '))
    let m = null, b = 1; for (const s in SETTORI) { if (!SETTORI[s].parole) continue; const v = new Set(testo.match(SETTORI[s].parole) || []).size; if (v > b) { b = v; m = s } }
    return m || 'altro'
  }

  root.LumeETL = { leggiFile, profila, costruisci, leggiCsv, decodifica, leggiNumero, leggiData, scomponi, etichetta, chiave, parole, RUOLI, iso, itData, CORREZIONI: {
    vuoti: 'Vuoti scritti come testo', numeri: 'Numeri scritti come testo', date: 'Date in formati diversi', finte: 'Date fittizie', varianti: 'Stesso valore scritto in più modi', battitura: 'Errori di battitura', codici: 'Codici usati come vuoto',
    impossibili: 'Valori impossibili', illeggibili: 'Valori non leggibili', zeri: 'Zeri iniziali persi', unita: 'Unità di misura diverse', scale: 'Percentuali su scale diverse', accenti: 'Accenti rovinati', coordinate: 'Coordinate scambiate o senza decimali' } }
  if (typeof module !== 'undefined') module.exports = root.LumeETL
})(typeof window !== 'undefined' ? window : globalThis)

/* Lume Analisi — misure sulle variabili, clustering e score anti-churn. Tutto nel browser, senza librerie.
   VARIABILI   classi, IV, WoE, Mann-Whitney, chi-quadro, V di Cramér, Spearman, VIF, esclusioni con il motivo
   CLUSTERING  K-means e K-prototypes a confronto: silhouette, stabilita', numero di gruppi, profili, nomi, regole
   SCORE       train/test 70-30, trasformazioni calcolate sul train, LASSO con cross-validation, random forest,
               gradient boosting, calibrazione, fasce, motivi
   Riceve il risultato di LumeETL.costruisci. Funziona anche in node (prove). */
(function (root) {
  'use strict'

  // soglie: quelle senza fonte sono valori pratici
  const SOGLIE = { vuotiMax: .40, vuotiFlag: .05, livelloMin: 50, binariaMin: .01, spearman: .70, ivMin: .02, ivControlla: .50, aucLeakage: .95, vif: 10, guadagno: .02, ridotto: .01, gruppoMin: .05 }

  // ───────────────────────── utilita'
  function rng(seme) { let a = seme >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
  function mescola(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t } return a }
  const media = a => { let s = 0; for (const x of a) s += x; return a.length ? s / a.length : NaN }
  const ordina = a => Float64Array.from(a).sort()
  function q(s, p) { if (!s.length) return NaN; const i = (s.length - 1) * p, l = Math.floor(i), h = Math.ceil(i); return s[l] + (s[h] - s[l]) * (i - l) }
  const sigmoide = z => 1 / (1 + Math.exp(-(z > 35 ? 35 : z < -35 ? -35 : z)))
  const logit = p => Math.log(p / (1 - p))
  function normCoda(z) {              // P(|Z| > z): serie per z piccoli, frazione continua per z grandi
    z = Math.abs(z); if (z < 3) { let s = z, t = z; for (let k = 1; k < 80; k++) { t *= z * z / (2 * k + 1); s += t } return Math.max(0, 1 - 2 * s * Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI)) }
    let f = 0; for (let k = 60; k >= 1; k--) f = k / (z + f); return 2 * Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI) / (z + f)
  }
  function lnGamma(x) { const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, .1208650973866179e-2, -.5395239384953e-5]; let y = x, t = x + 5.5; t -= (x + .5) * Math.log(t); let s = 1.000000000190015; for (const v of c) s += v / ++y; return -t + Math.log(2.5066282746310005 * s / x) }
  function chiCoda(x, gl) {           // P(chi-quadro > x)
    const a = gl / 2, z = x / 2; if (x <= 0 || gl < 1) return 1
    if (z < a + 1) { let s = 1 / a, t = s, n = a; for (let i = 0; i < 1000; i++) { n++; t *= z / n; s += t; if (t < s * 1e-14) break } return Math.max(0, 1 - s * Math.exp(-z + a * Math.log(z) - lnGamma(a))) }
    let b = z + 1 - a, c = 1e300, d = 1 / b, h = d; for (let i = 1; i < 1000; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const e = d * c; h *= e; if (Math.abs(e - 1) < 1e-14) break } return Math.exp(-z + a * Math.log(z) - lnGamma(a)) * h
  }
  function ranghi(v) {                // ranghi medi; restituisce anche la correzione per i pareggi
    const n = v.length, f = Float64Array.from(v), s = f.slice().sort(), r = new Float64Array(n), U = new Float64Array(n), M = new Float64Array(n); let par = 0, u = 0
    for (let i = 0; i < n;) { let j = i; while (j < n && s[j] === s[i]) j++; U[u] = s[i]; M[u++] = (i + j + 1) / 2; const t = j - i; par += t * t * t - t; i = j }
    for (let i = 0; i < n; i++) { const x = f[i]; let a = 0, b = u - 1; while (a < b) { const m = (a + b) >> 1; if (U[m] < x) a = m + 1; else b = m } r[i] = M[a] }
    return { r, par }
  }
  function auc(y, p) { const { r } = ranghi(p); let s = 0, n1 = 0; for (let i = 0; i < y.length; i++) if (y[i]) { s += r[i]; n1++ } const n0 = y.length - n1; return n1 && n0 ? (s - n1 * (n1 + 1) / 2) / (n1 * n0) : NaN }
  function correlazione(a, b) { const n = a.length, ma = media(a), mb = media(b); let s = 0, x = 0, y = 0; for (let i = 0; i < n; i++) { const p = a[i] - ma, w = b[i] - mb; s += p * w; x += p * p; y += w * w } return x && y ? s / Math.sqrt(x * y) : 0 }

  // ───────────────────────── classi di una variabile
  const NUMERICHE = { numero: 1, conteggio: 1, percentuale: 1 }
  function tondo(x, ampiezza) { if (!isFinite(x)) return x; const g = Math.pow(10, Math.floor(Math.log10(Math.max(Math.abs(ampiezza), 1e-9))) - 1); const r = Math.round(x / g) * g; return Number(r.toPrecision(10)) }
  const num = (x, d) => x == null ? '' : Number(x).toLocaleString('it-IT', { maximumFractionDigits: d ?? (Math.abs(x) >= 100 ? 0 : Math.abs(x) >= 10 ? 1 : 2), useGrouping: 'always' })
  // idx = righe su cui si calcolano i tagli. Restituisce la funzione valore → classe e le etichette
  function classi(X, idx, { max = 5, minimo = SOGLIE.livelloMin } = {}) {
    const v = X.v, n = idx.length; let vuoti = 0
    if (X.tipo === 'sino') { for (const i of idx) if (v[i] == null) vuoti++; return chiudi([], ['No', 'Sì'], x => x ? 1 : 0, vuoti) }
    if (!NUMERICHE[X.tipo]) {
      const f = new Map(); for (const i of idx) { const x = v[i]; if (x == null) vuoti++; else f.set(x, (f.get(x) || 0) + 1) }
      const L = [...f].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)), tieni = L.filter(([, c], i) => c >= Math.min(minimo, n * .02) && i < 12).map(x => x[0]), altri = L.length - tieni.length
      const pos = new Map(tieni.map((x, i) => [x, i])), nomi = altri ? [...tieni, altri === 1 && tieni.length ? String(L[L.length - 1][0]) : `Altri ${altri}`] : tieni
      return Object.assign(chiudi([], nomi.map(String), x => pos.has(x) ? pos.get(x) : tieni.length, vuoti), { livelli: tieni })
    }
    const s = []; for (const i of idx) { const x = v[i]; if (x == null) vuoti++; else s.push(x) }
    const o = ordina(s), m = o.length; if (!m) return chiudi([], [], () => 0, vuoti)
    if (X.k === 'nps') { const t = [6, 8]; return chiudi(t, ['0-6 detrattori', '7-8 passivi', '9-10 promotori'], x => x <= 6 ? 0 : x <= 8 ? 1 : 2, vuoti) }
    const diversi = [], quanti = []; for (let i = 0; i < m;) { let j = i; while (j < m && o[j] === o[i]) j++; diversi.push(o[i]); quanti.push(j - i); i = j; if (diversi.length > 12) break }
    const soglia = Math.max(Math.min(minimo, n * .05), m * .02)
    let tagli
    if (diversi.length <= 12 && diversi.every(Number.isInteger)) {        // conteggi: un valore per classe, la coda si unisce
      const D = diversi.slice(), Q = quanti.slice(); let coda = false
      while (D.length > 2 && (Q[Q.length - 1] < soglia || D.length > max + 1)) { Q[Q.length - 2] += Q.pop(); D.pop(); coda = true }
      let testa = 0; while (D.length - testa > 2 && Q[testa] < soglia) { Q[testa + 1] += Q[testa]; testa++ }
      const K = D.slice(testa); tagli = K.slice(0, -1)
      return chiudi(tagli, K.map((x, i) => i === K.length - 1 && coda ? `${num(x)} o più` : i === 0 && testa ? `fino a ${num(x)}` : num(x)), null, vuoti)
    }
    const zero = o[0] >= 0 ? m && contaFino(o, 0) : 0, conZero = zero / m >= .25
    const base = conZero ? o.subarray(zero) : o, k = conZero ? Math.max(2, Math.min(max - 1, Math.floor(base.length / soglia))) : max
    const amp = q(base, .95) - q(base, .05) || 1; tagli = conZero ? [0] : []
    for (let i = 1; i < k; i++) { const t = tondo(q(base, i / k), amp); if (t > (tagli.length ? tagli[tagli.length - 1] : -Infinity) && t < o[m - 1] && t >= base[0]) tagli.push(t) }
    if (!tagli.length) tagli = [tondo(q(o, .5), amp)]
    return chiudi(tagli, tagli.map((t, i) => i === 0 ? (conZero ? '0' : `fino a ${num(t)}`) : i === 1 && conZero ? `fino a ${num(t)}` : `${num(tagli[i - 1])} – ${num(t)}`).concat(`oltre ${num(tagli[tagli.length - 1])}`), null, vuoti)
    function chiudi(t, nomi, f, vu) {
      const g = f || (x => { let a = 0, b = t.length; while (a < b) { const c = (a + b) >> 1; if (x <= t[c]) b = c; else a = c + 1 } return a })
      const conVuoto = vu >= Math.max(1, Math.min(minimo, n * .01)), kv = conVuoto ? nomi.length : -1
      return { tagli: t, nomi: conVuoto ? [...nomi, 'vuoto'] : nomi, vuoto: kv, di: x => x == null ? kv : g(x) }
    }
  }
  function contaFino(o, x) { let a = 0, b = o.length; while (a < b) { const m = (a + b) >> 1; if (o[m] <= x) a = m + 1; else b = m } return a }
  function tabella(X, C, idx, y) { const n = new Float64Array(C.nomi.length), u = new Float64Array(C.nomi.length); for (const i of idx) { const c = C.di(X.v[i]); if (c < 0) continue; n[c]++; u[c] += y[i] } return { n, u } }
  // WoE = ln(quota dei rimasti ÷ quota degli usciti); IV = somma delle differenze × WoE
  function woeIv({ n, u }) {
    const K = []; for (let c = 0; c < n.length; c++) if (n[c]) K.push(c)
    const zero = K.some(c => !u[c] || u[c] === n[c]), g = zero ? .5 : 0; let R = 0, U = 0; for (const c of K) { R += n[c] - u[c] + g; U += u[c] + g }
    const woe = new Float64Array(n.length); let iv = 0; for (const c of K) { const r = (n[c] - u[c] + g) / R, w = (u[c] + g) / U; woe[c] = Math.log(r / w); iv += (r - w) * woe[c] } return { woe, iv }
  }
  const leggiIv = iv => iv < .02 ? 'nullo' : iv < .10 ? 'debole' : iv < .30 ? 'medio' : iv < .50 ? 'forte' : 'da controllare'
  function chi2({ n, u }) {
    let N = 0, U = 0, k = 0; for (let c = 0; c < n.length; c++) if (n[c]) { N += n[c]; U += u[c]; k++ }
    const p = U / N; let x = 0; for (let c = 0; c < n.length; c++) if (n[c]) { const a = n[c] * p, b = n[c] * (1 - p); x += (u[c] - a) ** 2 / a + (n[c] - u[c] - b) ** 2 / b }
    return { x, gl: k - 1, p: chiCoda(x, k - 1), v: Math.sqrt(x / N) }
  }
  function mannWhitney(v, y, idx) {
    const a = [], b = []; for (const i of idx) if (v[i] != null) { a.push(v[i]); b.push(y[i]) }
    const { r, par } = ranghi(a), n = a.length; let s = 0, n1 = 0; for (let i = 0; i < n; i++) if (b[i]) { s += r[i]; n1++ }
    const n0 = n - n1; if (!n1 || !n0) return null
    const U = s - n1 * (n1 + 1) / 2, sd = Math.sqrt(n1 * n0 / 12 * (n + 1 - par / (n * (n - 1))))
    return { auc: U / (n1 * n0), z: sd ? (U - n1 * n0 / 2) / sd : 0, p: sd ? normCoda((U - n1 * n0 / 2) / sd) : 1 }
  }

  // ───────────────────────── 1 · analisi delle variabili ed esclusioni
  function analizza(E, sc = {}) {
    const y = E.y, tr = []; for (let i = 0; i < E.N; i++) if (E.addestra[i]) tr.push(i)
    const n = tr.length; let U = 0; for (const i of tr) U += y[i]
    const base = U / n, fuori = new Set(sc.escludi || []), dentro = new Set(sc.usa || [])
    const VV = E.variabili
    // via le variabili create da un'analisi precedente
    for (let i = VV.length - 1; i >= 0; i--) if (VV[i].presenza) VV.splice(i, 1)
    const nuove = []
    for (const X of VV) {
      X.uso = X.stato === 'usa' ? 'usa' : 'no'; X.perche = X.motivo; X.a = null
      if (['codice', 'vuota', 'testo', 'data'].includes(X.tipo) || (X.tipo === 'personale' && !X.personale)) { X.vuoti = X.v.reduce((s, x) => s + (x == null), 0) / X.v.length; continue }
      if (X.tipo === 'personale') { const f = media(X.v); X.vuoti = 1 - f; continue }
      misura(X, tr, y, base)
      const A = X.a, scelto = dentro.has(X.k)
      if (X.uso === 'no') { if (scelto && !X.colonna) { X.uso = 'usa'; X.perche = '' } else continue }
      if (fuori.has(X.k)) { X.uso = 'no'; X.perche = 'esclusa a mano'; continue }
      if (scelto) continue
      if (A.vuotiU - A.vuotiR > .5) { X.uso = 'no'; X.perche = 'compilata quasi solo per chi resta: leakage'; X.leakage = true; continue }
      if (A.vuotiR - A.vuotiU > .5) { X.uso = 'no'; X.perche = 'compilata quasi solo per chi è uscito: leakage'; X.leakage = true; continue }
      if (A.auc != null && Math.max(A.auc, 1 - A.auc) > SOGLIE.aucLeakage || A.aucClassi > SOGLIE.aucLeakage) { X.uso = 'no'; X.perche = 'coincide quasi con il churn: leakage'; X.leakage = true; continue }
      if (A.moda > 1 - SOGLIE.binariaMin) { X.uso = 'no'; X.perche = A.moda >= 1 ? 'sempre uguale' : `quasi sempre uguale (${num(A.moda * 100, 1)}%)`; continue }
      if (X.k === 'giorni_scadenza') continue                                 // vuota = senza scadenza: non applicabile
      if (A.vuoti > SOGLIE.vuotiMax) {
        X.uso = 'no'; X.perche = `vuota al ${num(A.vuoti * 100, 0)}%`
        const P = { k: X.k + '_presente', l: `${X.l}: dato presente`, tipo: 'sino', v: X.v.map(x => x == null ? 0 : 1), ora: X.ora.map(x => x == null ? 0 : 1), unita: '', fam: X.fam, ruolo: null, segnale: null, origine: X.origine, regola: 'sì se il dato c’è', stato: 'usa', motivo: '', presenza: true, uso: 'usa', perche: '' }
        misura(P, tr, y, base); if (fuori.has(P.k)) { P.uso = 'no'; P.perche = 'esclusa a mano' } else if (P.a.moda > .99) continue
        nuove.push(P)
      }
    }
    VV.push(...nuove)
    // coppie che dicono la stessa cosa (Spearman oltre 0,7): resta quella piu' legata al churn
    const Q = VV.filter(X => X.uso === 'usa' && (NUMERICHE[X.tipo] || X.tipo === 'sino')), camp = tr.length > 12000 ? mescola(tr.slice(), rng(3)).slice(0, 12000) : tr, coppie = []
    const R = Q.map(X => { const m = X.a.mediana ?? 0; return ranghi(camp.map(i => X.v[i] ?? m)).r })
    for (let i = 0; i < Q.length; i++) for (let j = i + 1; j < Q.length; j++) { const r = correlazione(R[i], R[j]); if (Math.abs(r) > SOGLIE.spearman) coppie.push([Q[i], Q[j], r]) }
    coppie.sort((a, b) => Math.abs(b[2]) - Math.abs(a[2]))
    for (const [a, b, r] of coppie) {
      if (a.uso !== 'usa' || b.uso !== 'usa') continue
      const via = dentro.has(a.k) && !dentro.has(b.k) ? b : dentro.has(b.k) && !dentro.has(a.k) ? a : a.a.iv >= b.a.iv ? b : a, resta = via === a ? b : a
      if (dentro.has(via.k)) continue
      via.uso = 'no'; via.perche = `ripete «${resta.l}» (Spearman ${num(r, 2)})`
    }
    const alfa = .05 / Math.max(1, VV.filter(X => X.a).length)
    for (const X of VV) if (X.a) { X.a.significativa = X.a.p < alfa; X.controlla = X.uso === 'usa' && X.a.iv > SOGLIE.ivControlla }
    return { base, n, usciti: U, alfa, tr, coppie: coppie.map(([a, b, r]) => ({ a: a.l, b: b.l, r })) }
  }
  function misura(X, tr, y, base) {
    const n = tr.length, v = X.v; let vu = 0, vr = 0, nu = 0; for (const i of tr) { nu += y[i]; if (v[i] == null) { if (y[i]) vu++; else vr++ } }
    const C = classi(X, tr), T = tabella(X, C, tr, y), { iv } = woeIv(T), t = chi2(T)
    const A = X.a = { vuoti: (vu + vr) / n, vuotiU: vu / (nu || 1), vuotiR: vr / (n - nu || 1), iv, lettura: leggiIv(iv), cramer: t.v, p: t.p, test: 'chi-quadro', auc: null, nomi: C.nomi, n: Array.from(T.n), usciti: Array.from(T.u), vuoto: C.vuoto }
    const tassi = A.n.map((q1, c) => q1 ? A.usciti[c] / q1 : 0); A.aucClassi = auc(tr.map(i => y[i]), tr.map(i => { const c = C.di(v[i]); return c < 0 ? base : tassi[c] }))
    const f = new Map(); let pieni = 0; for (const i of tr) if (v[i] != null) { f.set(v[i], (f.get(v[i]) || 0) + 1); pieni++ } let mx = 0; for (const c of f.values()) if (c > mx) mx = c
    A.moda = pieni ? mx / pieni : 1; A.distinti = f.size
    if (NUMERICHE[X.tipo]) {
      const s = []; for (const i of tr) if (v[i] != null) s.push(v[i]); const o = ordina(s), a = q(o, .25), b = q(o, .75), d = b - a
      Object.assign(A, { min: o[0], q1: a, mediana: q(o, .5), q3: b, max: o[o.length - 1], media: media(o) }); let sq = 0; for (const x of o) sq += (x - A.media) ** 2; A.sd = Math.sqrt(sq / (o.length || 1))
      A.anomali = d ? s.filter(x => x < a - 1.5 * d || x > b + 1.5 * d).length : 0
      const mw = mannWhitney(v, y, tr); if (mw) { A.auc = mw.auc; A.p = mw.p; A.test = 'Mann-Whitney' }
    } else if (X.tipo === 'sino') { const mw = mannWhitney(v, y, tr); if (mw) A.auc = mw.auc; A.media = media(tr.filter(i => v[i] != null).map(i => v[i])); A.mediana = A.media >= .5 ? 1 : 0 }
  }

  // ───────────────────────── 3 · score. Trasformazioni calcolate sul train e applicate a tutto il resto
  function adatta(VV, y, idx) {
    const col = [], n = idx.length, seg = VV.find(X => X.ruolo === 'tipo_cliente') || VV.find(X => X.ruolo === 'prodotto')
    const agg = (X, k, l, f, dir) => col.push({ X, k, l, f, dir })          // dir: che cosa indica il segno, quando la colonna è a classi
    for (const X of VV) {
      const C = classi(X, idx), T = tabella(X, C, idx, y), W = woeIv(T); if (W.iv < SOGLIE.ivMin && !X.forzata) continue
      const vuoti = idx.reduce((s, i) => s + (X.v[i] == null), 0) / n, flag = vuoti >= SOGLIE.vuotiFlag && X.k !== 'giorni_scadenza'
      if (NUMERICHE[X.tipo]) {
        const s = []; for (const i of idx) if (X.v[i] != null) s.push(X.v[i]); const o = ordina(s), p1 = q(o, .01), p99 = q(o, .99), med = q(o, .5)
        // legame non lineare: le classi (WoE) distinguono meglio della retta
        const dritta = Math.abs(2 * auc(idx.map(i => y[i]), idx.map(i => X.v[i] ?? med)) - 1), aClassi = 2 * auc(idx.map(i => y[i]), idx.map(i => { const c = C.di(X.v[i]); return c < 0 ? 0 : -W.woe[c] })) - 1
        if (aClassi - dritta > .03 || X.k === 'giorni_scadenza') { let a = -1; C.nomi.forEach((_, c) => { if (T.n[c] && (a < 0 || W.woe[c] < W.woe[a])) a = c }); agg(X, X.k, X.l, x => { const c = C.di(x); return c < 0 ? 0 : -W.woe[c] }, C.nomi[a]); continue }
        const mg = media(o), sd = Math.sqrt(media(Array.from(o, x => (x - mg) ** 2))) || 1, asim = media(Array.from(o, x => ((x - mg) / sd) ** 3)), lg = o[0] >= 0 && asim > 1
        let perSeg = null
        if (flag && seg && seg !== X) { const G = new Map(); for (const i of idx) if (X.v[i] != null && seg.v[i] != null) { if (!G.has(seg.v[i])) G.set(seg.v[i], []); G.get(seg.v[i]).push(X.v[i]) } perSeg = new Map([...G].filter(([, a]) => a.length >= SOGLIE.livelloMin).map(([k, a]) => [k, q(ordina(a), .5)])) }
        const g = x => { const z = x < p1 ? p1 : x > p99 ? p99 : x; return lg ? Math.log1p(z) : z }
        agg(X, X.k, X.l, (x, i) => g(x == null ? (perSeg && perSeg.get(seg.v[i])) ?? med : x)); if (flag) agg(X, X.k + '=vuoto', `${X.l}: vuoto`, x => x == null ? 1 : 0)
      } else if (X.tipo === 'sino') {
        const m = media(idx.filter(i => X.v[i] != null).map(i => X.v[i])) >= .5 ? 1 : 0; agg(X, X.k, X.l, x => x == null ? m : x); if (flag) agg(X, X.k + '=vuoto', `${X.l}: vuoto`, x => x == null ? 1 : 0)
      } else if (C.livelli.length > 8) {                                      // molti livelli: churn del livello, avvicinato alla media se piccolo
        const b = media(idx.map(i => y[i])), G = new Map(); for (const i of idx) { const k = X.v[i] ?? ''; const g = G.get(k) || [0, 0]; g[0]++; g[1] += y[i]; G.set(k, g) }
        const m = new Map([...G].map(([k, g]) => [k, logit((g[1] + 50 * b) / (g[0] + 50))])), b0 = logit(b); agg(X, X.k, X.l, x => m.get(x ?? '') ?? b0, 'churn del livello')
      } else {
        const rif = C.livelli[0]; for (const lv of C.livelli.slice(1)) agg(X, X.k + '=' + lv, `${X.l}: ${lv}`, x => x === lv ? 1 : 0)
        if (C.vuoto >= 0 && T.n[C.vuoto] >= SOGLIE.livelloMin) agg(X, X.k + '=vuoto', `${X.l}: non indicato`, x => x == null ? 1 : 0)
        col.filter(c => c.X === X).forEach(c => { c.rif = rif })
      }
    }
    const p = col.length
    return { col, p, matrice: (righe, ora) => { const M = new Float64Array(righe.length * p); for (let j = 0; j < p; j++) { const c = col[j], v = ora ? c.X.ora : c.X.v, f = c.f; for (let r = 0; r < righe.length; r++) M[r * p + j] = f(v[righe[r]], righe[r]) } return M } }
  }
  function scala(M, n, p) { const mu = new Float64Array(p), sd = new Float64Array(p); for (let j = 0; j < p; j++) { let s = 0; for (let i = 0; i < n; i++) s += M[i * p + j]; mu[j] = s / n; let t = 0; for (let i = 0; i < n; i++) t += (M[i * p + j] - mu[j]) ** 2; sd[j] = Math.sqrt(t / n) || 1 } const Z = new Float64Array(n * p); for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) Z[i * p + j] = (M[i * p + j] - mu[j]) / sd[j]; return { Z, mu, sd } }

  // regressione logistica con penalita' L1 (LASSO): approssimazione quadratica e discesa per coordinate
  function lasso(Z, n, p, y, lambde, da) {
    const out = []; let b0 = da ? da.b0 : logit(Math.min(.999, Math.max(.001, media(y)))), b = da ? Float64Array.from(da.b) : new Float64Array(p)
    const G = new Float64Array(p * p), xw = new Float64Array(p), xz = new Float64Array(p)
    for (const lam of lambde) {
      for (let giro = 0; giro < (lambde.length > 1 ? 4 : 15); giro++) {
        G.fill(0); xw.fill(0); xz.fill(0); let sw = 0, sz = 0
        for (let i = 0; i < n; i++) {
          const o = i * p; let e = b0; for (let j = 0; j < p; j++) e += b[j] * Z[o + j]
          const pr = sigmoide(e), w = Math.max(pr * (1 - pr), 1e-5) / n, z = e + (y[i] - pr) / (w * n); sw += w; sz += w * z
          for (let j = 0; j < p; j++) { const a = w * Z[o + j]; if (!a) continue; xw[j] += a; xz[j] += a * z; const g = j * p; for (let k = j; k < p; k++) G[g + k] += a * Z[o + k] }
        }
        for (let j = 0; j < p; j++) for (let k = 0; k < j; k++) G[j * p + k] = G[k * p + j]
        const prima = Float64Array.from(b), pb0 = b0
        for (let c = 0; c < 500; c++) {
          let mx = 0
          let s = sz; for (let j = 0; j < p; j++) s -= xw[j] * b[j]; const nb0 = s / sw; mx = Math.abs(nb0 - b0); b0 = nb0
          for (let j = 0; j < p; j++) {
            let r = xz[j] - xw[j] * b0; const g = j * p; for (let k = 0; k < p; k++) if (k !== j && b[k]) r -= G[g + k] * b[k]
            const nuovo = r > lam ? (r - lam) / G[g + j] : r < -lam ? (r + lam) / G[g + j] : 0, d = Math.abs(nuovo - b[j]); if (d > mx) mx = d; b[j] = nuovo
          }
          if (mx < 1e-7) break
        }
        let dm = Math.abs(b0 - pb0); for (let j = 0; j < p; j++) dm = Math.max(dm, Math.abs(b[j] - prima[j])); if (dm < (lambde.length > 1 ? 1e-3 : 1e-6)) break
      }
      out.push({ lam, b0, b: Float64Array.from(b) })
    }
    return out
  }
  function lambdaMax(Z, n, p, y) { const m = media(y); let mx = 0; for (let j = 0; j < p; j++) { let s = 0; for (let i = 0; i < n; i++) s += Z[i * p + j] * (y[i] - m); mx = Math.max(mx, Math.abs(s / n)) } return mx }
  const lineare = (m, Z, n, p) => { const o = new Float64Array(n); for (let i = 0; i < n; i++) { let e = m.b0; for (let j = 0; j < p; j++) if (m.b[j]) e += m.b[j] * Z[i * p + j]; o[i] = e } return o }
  // logistica sulle sole colonne scelte dal LASSO: coefficienti senza penalita' (minima, per stabilita')
  function rifinisci(Z, n, p, y, attive) {
    const k = attive.length, W = new Float64Array(n * k); for (let i = 0; i < n; i++) for (let a = 0; a < k; a++) W[i * k + a] = Z[i * p + attive[a]]
    const m = lasso(W, n, k, y, [1e-6])[0], b = new Float64Array(p); attive.forEach((j, a) => { b[j] = m.b[a] }); return { b0: m.b0, b }
  }

  // alberi a classi: base di random forest e gradient boosting
  function classifica(M, n, p, nb = 32) {
    const tagli = []; const B = new Uint8Array(n * p)
    for (let j = 0; j < p; j++) { const s = new Float64Array(n); for (let i = 0; i < n; i++) s[i] = M[i * p + j]; const o = s.slice().sort(), t = []; let pr = null; for (let c = 1; c < nb; c++) { const x = q(o, c / nb); if (x !== pr && x < o[n - 1]) { t.push(x); pr = x } } tagli.push(Float64Array.from(t)); for (let i = 0; i < n; i++) B[j * n + i] = bin(tagli[j], s[i]) }
    return { tagli, B }
  }
  function bin(t, x) { let a = 0, b = t.length; while (a < b) { const m = (a + b) >> 1; if (x > t[m]) a = m + 1; else b = m } return a }
  function albero(B, n, p, idx, g, h, nb, { prof, foglia, lam, mtry, r }) {
    const nodi = []        // [colonna, taglio, sinistra, destra] oppure [-1, valore]
    const GG = new Float64Array(33), HH = new Float64Array(33), NN = new Float64Array(33), tmp = new Int32Array(idx.length), col = Array.from({ length: p }, (_, j) => j)
    const fai = (a, b, d) => {
      let G = 0, H = 0; for (let q1 = a; q1 < b; q1++) { G += g[idx[q1]]; H += h[idx[q1]] }
      const me = nodi.length; nodi.push([-1, -G / (H + lam)]); if (d >= prof || b - a < 2 * foglia) return me
      let F = p; if (mtry < p) { for (let i = 0; i < mtry; i++) { const j = i + Math.floor(r() * (p - i)), t = col[i]; col[i] = col[j]; col[j] = t } F = mtry }
      const base = G * G / (H + lam); let top = 1e-9, tj = -1, tb = 0
      for (let f = 0; f < F; f++) {
        const j = col[f], k = nb[j] + 1, o = j * n; if (k < 2) continue
        for (let c = 0; c < k; c++) GG[c] = HH[c] = NN[c] = 0
        for (let q1 = a; q1 < b; q1++) { const i = idx[q1], c = B[o + i]; GG[c] += g[i]; HH[c] += h[i]; NN[c]++ }
        let gl = 0, hl = 0, nl = 0
        for (let c = 0; c < k - 1; c++) { gl += GG[c]; hl += HH[c]; nl += NN[c]; if (nl < foglia) continue; if (b - a - nl < foglia) break; const gr = G - gl, hr = H - hl, z = gl * gl / (hl + lam) + gr * gr / (hr + lam) - base; if (z > top) { top = z; tj = j; tb = c } }
      }
      if (tj < 0) return me
      let s = a, e = 0; const o = tj * n; for (let q1 = a; q1 < b; q1++) { const i = idx[q1]; if (B[o + i] <= tb) idx[s++] = i; else tmp[e++] = i } for (let q1 = 0; q1 < e; q1++) idx[s + q1] = tmp[q1]
      const L = fai(a, s, d + 1), R = fai(s, b, d + 1); nodi[me] = [tj, tb, L, R]; return me
    }
    fai(0, idx.length, 0); return nodi
  }
  const scendi = (T, B, n, i) => { let k = T[0]; while (k[0] >= 0) k = T[B[k[0] * n + i] <= k[1] ? k[2] : k[3]]; return k[1] }
  function foresta(M, n, p, y, { alberi = 120, seme = 7 } = {}) {
    const { tagli, B } = classifica(M, n, p), nb = tagli.map(t => t.length), r = rng(seme), T = [], mtry = Math.max(1, Math.round(Math.sqrt(p))), n1 = y.reduce((s, x) => s + x, 0), w1 = n / (2 * n1), w0 = n / (2 * (n - n1)), nboot = Math.min(n, 10000)
    for (let t = 0; t < alberi; t++) {
      const c = new Uint8Array(n), g = new Float64Array(n), h = new Float64Array(n); for (let i = 0; i < nboot; i++) c[Math.floor(r() * n)]++
      let m = 0; for (let i = 0; i < n; i++) if (c[i]) m++; const idx = new Int32Array(m); m = 0; for (let i = 0; i < n; i++) if (c[i]) { idx[m++] = i; const w = y[i] ? w1 : w0; g[i] = -c[i] * w * y[i]; h[i] = c[i] * w }
      T.push(albero(B, n, p, idx, g, h, nb, { prof: 8, foglia: 10, lam: 0, mtry, r }))
    }
    return { prevedi: (Q, k) => { const D = traduci(Q, k, p, tagli), o = new Float64Array(k); for (let i = 0; i < k; i++) { let s = 0; for (const t of T) s += scendi(t, D, k, i); o[i] = logit(Math.min(.9999, Math.max(.0001, s / T.length))) } return o } }
  }
  function boosting(M, n, p, y, { giri = 140, passo = .06, seme = 11 } = {}) {
    const { tagli, B } = classifica(M, n, p), nb = tagli.map(t => t.length), r = rng(seme), T = [], f0 = logit(media(y)), F = new Float64Array(n).fill(f0), g = new Float64Array(n), h = new Float64Array(n)
    for (let t = 0; t < giri; t++) {
      const L = []; for (let i = 0; i < n; i++) { const pr = sigmoide(F[i]); g[i] = pr - y[i]; h[i] = pr * (1 - pr); if (r() < .7) L.push(i) }
      const a = albero(B, n, p, Int32Array.from(L), g, h, nb, { prof: 3, foglia: 40, lam: 5, mtry: p, r }); T.push(a); for (let i = 0; i < n; i++) F[i] += passo * scendi(a, B, n, i)
    }
    return { prevedi: (Q, k) => { const D = traduci(Q, k, p, tagli), o = new Float64Array(k); for (let i = 0; i < k; i++) { let s = f0; for (const t of T) s += passo * scendi(t, D, k, i); o[i] = s } return o } }
  }
  function traduci(Q, k, p, tagli) { const D = new Uint8Array(k * p); for (let j = 0; j < p; j++) for (let i = 0; i < k; i++) D[j * k + i] = bin(tagli[j], Q[i * p + j]); return D }

  // ───────────────────────── misure sul test
  function curva(y, p, punti = 60) { const o = Array.from(p, (v, i) => i).sort((a, b) => p[b] - p[a]); let P = 0; for (const x of y) P += x; const N = y.length - P, out = [{ x: 0, y: 0 }]; let tp = 0, fp = 0; const ogni = Math.max(1, Math.floor(o.length / punti)); o.forEach((i, k) => { if (y[i]) tp++; else fp++; if ((k + 1) % ogni === 0) out.push({ x: fp / N, y: tp / P }) }); out.push({ x: 1, y: 1 }); return out }
  function decili(y, p) { const o = Array.from(p, (v, i) => i).sort((a, b) => p[b] - p[a]), n = o.length, b = media(y); let U = 0; for (const x of y) U += x; let cum = 0; return Array.from({ length: 10 }, (_, d) => { const s = o.slice(Math.round(d * n / 10), Math.round((d + 1) * n / 10)); let u = 0, m = 0; for (const i of s) { u += y[i]; m += p[i] } cum += u; return { decile: d + 1, n: s.length, usciti: u, tasso: u / s.length, previsto: m / s.length, lift: u / s.length / b, cum: cum / U } }) }
  function misure(y, p) {
    const n = y.length, o = Array.from(p, (v, i) => i).sort((a, b) => p[b] - p[a]); let U = 0; for (const x of y) U += x
    const top = o.slice(0, Math.ceil(n * .1)); let u = 0; for (const i of top) u += y[i]
    let tp = 0, ap = 0; o.forEach((i, k) => { if (y[i]) { tp++; ap += tp / (k + 1) } }); let br = 0; for (let i = 0; i < n; i++) br += (p[i] - y[i]) ** 2
    const D = decili(y, p); return { auc: auc(y, p), precisione: u / top.length, lift: u / top.length / (U / n), recall: u / U, presi20: D[1].cum, ap: ap / U, brier: br / n, brierBase: U / n * (1 - U / n), decili: D, roc: curva(y, p) }
  }
  // calibrazione di Platt: probabilita' = logistica(a + b × score), stimata su clienti non usati per addestrare
  function platt(s, y) { const n = s.length, m = media(s), sd = Math.sqrt(media(Array.from(s, x => (x - m) ** 2))) || 1, Z = Float64Array.from(s, x => (x - m) / sd), r = lasso(Z, n, 1, y, [1e-9])[0]; const b = Math.max(r.b[0], 1e-6); return x => sigmoide(r.b0 + b * (x - m) / sd) }

  const NOMI = { logistica: 'Regressione logistica', rf: 'Random forest', gbm: 'Gradient boosting' }
  function strati(idx, y, quota, r) { const a = [], b = []; for (const c of [1, 0]) { const g = mescola(idx.filter(i => y[i] === c), r), k = Math.round(g.length * quota); a.push(...g.slice(0, k)); b.push(...g.slice(k)) } return [a, b] }
  async function addestra(E, sc = {}) {
    const passo = sc.avanza || (async () => {}), y = E.y, r = rng(42), tutti = []; for (let i = 0; i < E.N; i++) if (E.addestra[i]) tutti.push(i)
    const VV = E.variabili.filter(X => X.uso === 'usa')
    let [train, test] = strati(tutti, y, .7, r)
    if (train.length > 24000) train = strati(train, y, 24000 / train.length, rng(43))[0]; if (test.length > 25000) test = strati(test, y, 25000 / test.length, rng(44))[0]
    // ── cross-validation a 5 parti, solo sul train: penalita' del LASSO, scelta del modello, calibrazione
    const cv = train.length > 9000 ? strati(train, y, 9000 / train.length, rng(45))[0] : train, K = 5, parti = Array.from({ length: K }, () => [])
    for (const c of [1, 0]) mescola(cv.filter(i => y[i] === c), rng(46 + c)).forEach((i, k) => parti[k % K].push(i))
    const P0 = adatta(VV, y, cv); if (!P0.p) throw new Error('nessuna variabile ha un legame con il churn (IV sotto 0,02)')
    const Y = a => Float64Array.from(a, i => y[i]), S0 = scala(P0.matrice(cv), cv.length, P0.p), lm = lambdaMax(S0.Z, cv.length, P0.p, Y(cv)), LAM = Array.from({ length: 20 }, (_, k) => lm * Math.pow(.004, k / 19))
    const dev = LAM.map(() => []), oof = { logistica: [], intera: [], rf: [], gbm: [] }, fold = []
    for (let k = 0; k < K; k++) {
      await passo('cv', k + 1, K)
      const va = parti[k], tr = parti.filter((_, j) => j !== k).flat(), P = adatta(VV, y, tr); if (!P.p) continue
      const ytr = Y(tr), yva = Y(va), M = P.matrice(tr), Q = P.matrice(va), S = scala(M, tr.length, P.p), ZQ = new Float64Array(Q.length); for (let i = 0; i < va.length; i++) for (let j = 0; j < P.p; j++) ZQ[i * P.p + j] = (Q[i * P.p + j] - S.mu[j]) / S.sd[j]
      const via = lasso(S.Z, tr.length, P.p, ytr, LAM)
      via.forEach((m, l) => { const e = lineare(m, ZQ, va.length, P.p); let d = 0; for (let i = 0; i < va.length; i++) { const pr = sigmoide(e[i]); d -= yva[i] ? Math.log(pr) : Math.log(1 - pr) } dev[l].push(2 * d / va.length) })
      fold.push({ va, yva, ytr, S, ZQ, P, tr, M, Q, via })
    }
    const mDev = dev.map(media), seDev = dev.map((a, l) => Math.sqrt(media(a.map(x => (x - mDev[l]) ** 2)) / (a.length - 1 || 1))), lmin = mDev.indexOf(Math.min(...mDev)), l1 = mDev.findIndex((x, l) => l <= lmin && x <= mDev[lmin] + seDev[lmin])
    const aucF = { logistica: [], intera: [], rf: [], gbm: [] }, liftF = { logistica: [], rf: [], gbm: [] }
    const lift10 = (yy, s) => { const o = Array.from(s, (_, i) => i).sort((a, b) => s[b] - s[a]).slice(0, Math.ceil(s.length * .1)); return media(o.map(i => yy[i])) / media(yy) }
    for (let k = 0; k < fold.length; k++) {
      await passo('modelli', k + 1, K); const F = fold[k], p = F.P.p, att = [...F.via[l1].b.keys()].filter(j => F.via[l1].b[j] !== 0)
      const s = { logistica: lineare(rifinisci(F.S.Z, F.tr.length, p, F.ytr, att.length ? att : [0]), F.ZQ, F.va.length, p), intera: lineare(rifinisci(F.S.Z, F.tr.length, p, F.ytr, Array.from({ length: p }, (_, j) => j)), F.ZQ, F.va.length, p), rf: foresta(F.M, F.tr.length, p, F.ytr, { alberi: 80 }).prevedi(F.Q, F.va.length), gbm: boosting(F.M, F.tr.length, p, F.ytr).prevedi(F.Q, F.va.length) }
      for (const m in s) { aucF[m].push(auc(F.yva, s[m])); if (liftF[m]) liftF[m].push(lift10(F.yva, s[m])); for (let i = 0; i < F.va.length; i++) oof[m].push([s[m][i], F.yva[i]]) }
    }
    const A = Object.fromEntries(Object.entries(aucF).map(([m, a]) => { const mm = media(a); return [m, { auc: mm, se: Math.sqrt(media(a.map(x => (x - mm) ** 2)) / (a.length - 1 || 1)) }] })), Lf = Object.fromEntries(Object.entries(liftF).map(([m, a]) => [m, media(a)]))
    const ridotto = A.intera.auc - A.logistica.auc < SOGLIE.ridotto            // il modello con meno variabili resta se perde meno di 0,01
    if (!ridotto) { A.logistica = A.intera; oof.logistica = oof.intera }
    // ── addestramento finale sul train, lettura unica sul test
    await passo('finale')
    let P = adatta(VV, y, train), M = P.matrice(train), S = scala(M, train.length, P.p); const ytr = Y(train), yte = Y(test)
    const LAMf = LAM.slice(0, l1 + 1), via = lasso(S.Z, train.length, P.p, ytr, LAMf), ult = via[via.length - 1]; let attive = Array.from({ length: P.p }, (_, j) => j); if (ridotto) attive = attive.filter(j => ult.b[j] !== 0); if (!attive.length) attive = [0]
    // VIF: si toglie la colonna piu' spiegata dalle altre finche' tutte sono sotto la soglia
    const vifVia = []; for (;;) { const f = vif(S.Z, train.length, P.p, attive), m = Math.max(...f); if (!(m > SOGLIE.vif) || attive.length < 3) break; const a = f.indexOf(m); vifVia.push(P.col[attive[a]].l); attive.splice(a, 1) }
    const lg = rifinisci(S.Z, train.length, P.p, ytr, attive), Q = P.matrice(test), zeta = (M1, n) => { const Z = new Float64Array(M1.length), p = P.p; for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) Z[i * p + j] = (M1[i * p + j] - S.mu[j]) / S.sd[j]; return Z }
    const mod = { logistica: { grezzo: (X1, n) => lineare(lg, zeta(X1, n), n, P.p) } }
    await passo('finale'); const rf = foresta(M, train.length, P.p, ytr), gb = boosting(M, train.length, P.p, ytr); mod.rf = { grezzo: (X1, n) => rf.prevedi(X1, n) }; mod.gbm = { grezzo: (X1, n) => gb.prevedi(X1, n) }
    const modelli = Object.keys(mod).map(id => {
      const cal = id === 'logistica' ? sigmoide : platt(oof[id].map(x => x[0]), oof[id].map(x => x[1])), g = mod[id].grezzo(Q, test.length), pr = Float64Array.from(g, cal)
      return { id, nome: NOMI[id], cv: A[id], cvLift: Lf[id], prob: (X1, n) => { const s = mod[id].grezzo(X1, n); return { grezzo: s, p: Float64Array.from(s, cal) } }, ...misure(yte, pr) }
    })
    // un modello più complesso si adotta se migliora AUC e lift in modo stabile: oltre 0,02 di AUC in cross-validation, e il test lo conferma
    let M0 = modelli[0]; for (const m of modelli.slice(1)) if (m.cv.auc - modelli[0].cv.auc > SOGLIE.guadagno && m.cvLift > modelli[0].cvLift && m.auc > modelli[0].auc && m.lift >= modelli[0].lift && (M0 === modelli[0] || m.cv.auc > M0.cv.auc)) M0 = m
    // ── score di tutti i clienti, con le variabili di oggi
    await passo('score'); const righe = Array.from({ length: E.N }, (_, i) => i), XT = P.matrice(righe, true), sco = M0.prob(XT, E.N)
    const segno = attive.map(j => ({ j, k: P.col[j].k, l: P.col[j].l, X: P.col[j].X, rif: P.col[j].rif, dir: P.col[j].dir, b: lg.b[j], or: Math.exp(lg.b[j]), mu: S.mu[j], sd: S.sd[j] })).sort((a, b) => Math.abs(b.b) - Math.abs(a.b))
    const nU = ytr.reduce((s, x) => s + x, 0)
    return { modelli, scelto: M0, P, S, logistica: lg, attive, coefficienti: segno, colonne: P.p, ridotto, vifVia, lambda: LAM[l1], prior: media(yte), train: train.length, test: test.length, cvN: cv.length, usciti: nU, perCoefficiente: nU / attive.length, grezzo: sco.grezzo, p: sco.p, XT, usate: [...new Set(attive.map(j => P.col[j].X))] }
  }
  function vif(Z, n, p, att) {
    const k = att.length, R = new Float64Array(k * k), m = Math.min(n, 8000); for (let i = 0; i < m; i++) for (let a = 0; a < k; a++) { const x = Z[i * p + att[a]]; for (let b = a; b < k; b++) R[a * k + b] += x * Z[i * p + att[b]] }
    const d = Array.from({ length: k }, (_, a) => Math.sqrt(R[a * k + a]) || 1), I = Array.from({ length: k }, (_, a) => Array.from({ length: 2 * k }, (_, b) => b < k ? (a <= b ? R[a * k + b] : R[b * k + a]) / (d[a] * d[b]) + (a === b ? 1e-9 : 0) : b - k === a ? 1 : 0))
    for (let c = 0; c < k; c++) { let pv = c; for (let r = c + 1; r < k; r++) if (Math.abs(I[r][c]) > Math.abs(I[pv][c])) pv = r; const t = I[c]; I[c] = I[pv]; I[pv] = t; const x = I[c][c] || 1e-12; for (let b = 0; b < 2 * k; b++) I[c][b] /= x; for (let r = 0; r < k; r++) if (r !== c) { const f = I[r][c]; if (f) for (let b = 0; b < 2 * k; b++) I[r][b] -= f * I[c][b] } }
    return Array.from({ length: k }, (_, a) => I[a][k + a])
  }
  // fasce sui clienti attivi: alto il 5% con lo score piu' alto, medio il 25% successivo, basso il resto
  function fasce(p, attivi, quote = [.05, .25]) { const o = attivi.slice().sort((a, b) => p[b] - p[a]), f = new Array(p.length).fill(null), a = Math.round(o.length * quote[0]), m = a + Math.round(o.length * quote[1]); o.forEach((i, k) => { f[i] = k < a ? 'Alto' : k < m ? 'Medio' : 'Basso' }); return { f, soglie: [p[o[Math.max(0, a - 1)]], p[o[Math.max(0, m - 1)]]] } }
  // motivi: contributo di ogni variabile rispetto al cliente medio. Sono associazioni, non cause
  function motivi(R, E, i, quanti = 3) {
    const p = R.P.p, m = new Map(); for (const c of R.coefficienti) { const z = (R.XT[i * p + c.j] - c.mu) / c.sd, v = c.b * z; m.set(c.X, (m.get(c.X) || 0) + v) }
    return [...m].filter(([, v]) => v > .08).sort((a, b) => b[1] - a[1]).slice(0, quanti).map(([X, v]) => ({ X, v, valore: X.ora[i] }))
  }

  // ───────────────────────── 2 · clustering
  function valoriBase(E) { for (const X of E.variabili) X.b = X.v === X.ora ? X.v : X.v.map((x, i) => E.addestra[i] ? x : X.ora[i]) }
  const PRIORITA = ['ricavo', 'anzianita', 'n_prodotti', 'reclami', 'solleciti', 'area_web', 'var_consumo', 'cambi_prodotto', 'ticket', 'prezzo_variabile', 'insoluti', 'fattura_digitale', 'metodo_pagamento', 'sconto', 'margine', 'gap_prezzo', 'canale', 'prodotto', 'tipo_cliente']
  const FAMC = ['valore', 'relazione', 'prodotto', 'comportamento', 'pagamenti', 'canale', 'contratto', 'prezzo']
  function scegliVariabili(E, max = 8) {
    const ok = E.variabili.filter(X => X.a && !X.presenza && !X.leakage && FAMC.includes(X.fam) && (X.uso === 'usa' || /IV|ripete/.test(X.perche || '')) && X.a.vuoti <= SOGLIE.vuotiMax && X.a.moda < .95 && (NUMERICHE[X.tipo] || X.tipo === 'sino' || (X.tipo === 'categoria' && X.a.distinti <= 6)))
    const peso = X => { const i = PRIORITA.indexOf(X.ruolo); return i >= 0 ? i : 20 + FAMC.indexOf(X.fam) + (X.tipo === 'categoria' ? 3 : 0) - (/^acquisti_(n12|ultimo|andamento)$/.test(X.k) ? 19 : 0) }
    const L = ok.sort((a, b) => peso(a) - peso(b)), out = [], perFam = {}
    const camp = mescola(Array.from({ length: E.N }, (_, i) => i), rng(9)).slice(0, 6000), R = new Map(), rg = X => { if (!R.has(X)) { const m = X.a.mediana ?? 0; R.set(X, ranghi(camp.map(i => X.b[i] ?? m)).r) } return R.get(X) }
    for (const giro of [2, 4]) for (const X of L) {
      if (out.length >= max || out.includes(X) || (perFam[X.fam] || 0) >= giro) continue
      if (X.tipo !== 'categoria' && out.some(Y => Y.tipo !== 'categoria' && Math.abs(correlazione(rg(X), rg(Y))) > SOGLIE.spearman)) continue
      out.push(X); perFam[X.fam] = (perFam[X.fam] || 0) + 1
    }
    return out
  }
  function preparaGruppi(E, VC) {         // log sulle asimmetriche, limite ai percentili 1 e 99, standardizzazione
    const N = E.N, VN = VC.filter(X => NUMERICHE[X.tipo]), cat = VC.filter(X => !NUMERICHE[X.tipo]), a = VN.length, b = cat.length, nl = []
    const trasf = VN.map(X => {
      const s = []; for (const x of X.b) if (x != null) s.push(x); const o = ordina(s), p1 = q(o, .01), p99 = q(o, .99), med = q(o, .5), m = media(o), sd = Math.sqrt(media(Array.from(o, x => (x - m) ** 2))) || 1, lg = o[0] >= 0 && media(Array.from(o, x => ((x - m) / sd) ** 3)) > 1
      const f = x => { const z = Math.min(p99, Math.max(p1, x ?? med)); return lg ? Math.log1p(z) : z }; let mu = 0; for (let i = 0; i < N; i++) mu += f(X.b[i]); mu /= N; let v = 0; for (let i = 0; i < N; i++) v += (f(X.b[i]) - mu) ** 2
      return { X, f, mu, ds: Math.sqrt(v / N) || 1, lg, lo: f(p1), amp: f(p99) - f(p1) || 1 }
    })
    const liv = cat.map(X => { const m = new Map(); for (const x of X.b) if (x != null) m.set(x, (m.get(x) || 0) + 1); const L = [...m].sort((x, z) => z[1] - x[1]).map(x => x[0]); nl.push(L.length || 1); return new Map(L.map((x, i) => [x, i])) })
    const riempi = campo => { const Z = new Float32Array(N * a), C = new Uint8Array(N * b), G = new Float32Array(N * a); trasf.forEach((t, j) => { const v = t.X[campo]; for (let i = 0; i < N; i++) { const z = t.f(v[i]); Z[i * a + j] = (z - t.mu) / t.ds; G[i * a + j] = (z - t.lo) / t.amp } }); cat.forEach((X, j) => { const v = X[campo]; for (let i = 0; i < N; i++) C[i * b + j] = liv[j].get(v[i]) ?? 0 }); return { Z, C, G } }
    const D = riempi('b'), ora = VC.some(X => X.b !== X.ora) ? riempi('ora') : null
    let lam = 0; cat.forEach((X, j) => { const m = new Float64Array(nl[j]); for (let i = 0; i < N; i++) m[D.C[i * b + j]]++; lam += 1 - m.reduce((s, x) => s + (x / N) ** 2, 0) }); lam = b && a ? 1 / (lam / b || 1) : 1      // peso delle categorie: varianza media ÷ concentrazione media
    return { N, num: VN, cat, ...D, ora, nl, liv, lam, trasf, a, b }
  }
  // K-prototypes: medie per le numeriche, valore piu' frequente per le categorie. Con lam = 0 e' il K-means
  function prototipi(D, idx, k, { lam, partenze, giri = 40, seme = 5, inizio }) {
    const { a, b, Z, C, nl } = D, n = idx.length, r = rng(seme); let top = null
    const dist = (i, cz, cc, c, max) => { let s = 0; const o = i * a, w = c * a; for (let j = 0; j < a; j++) { const d = Z[o + j] - cz[w + j]; s += d * d; if (s >= max) return s } if (lam) for (let j = 0; j < b; j++) if (C[i * b + j] !== cc[c * b + j]) s += lam; return s }
    for (let t = 0; t < partenze; t++) {
      const cz = new Float64Array(k * a), cc = new Uint8Array(k * b), metti = (c, i) => { for (let j = 0; j < a; j++) cz[c * a + j] = Z[i * a + j]; for (let j = 0; j < b; j++) cc[c * b + j] = C[i * b + j] }
      if (inizio && t === 0) { cz.set(inizio.cz); cc.set(inizio.cc) } else { metti(0, idx[Math.floor(r() * n)]); const d = new Float64Array(n).fill(Infinity); for (let c = 1; c < k; c++) { let s = 0; for (let m = 0; m < n; m++) { const x = dist(idx[m], cz, cc, c - 1, d[m]); if (x < d[m]) d[m] = x; s += d[m] } let u = r() * s, m = 0; while (m < n - 1 && u > d[m]) { u -= d[m]; m++ } metti(c, idx[m]) } }
      const lab = new Uint8Array(n).fill(255); let costo = 0
      for (let g = 0; g < giri; g++) {
        let cambi = 0; costo = 0; for (let m = 0; m < n; m++) { let bc = 0, bd = Infinity; for (let c = 0; c < k; c++) { const x = dist(idx[m], cz, cc, c, bd); if (x < bd) { bd = x; bc = c } } costo += bd; if (lab[m] !== bc) { lab[m] = bc; cambi++ } }
        if (!cambi) break
        const q1 = new Float64Array(k), sz = new Float64Array(k * a); for (let m = 0; m < n; m++) { const c = lab[m], i = idx[m]; q1[c]++; for (let j = 0; j < a; j++) sz[c * a + j] += Z[i * a + j] } for (let c = 0; c < k; c++) if (q1[c]) for (let j = 0; j < a; j++) cz[c * a + j] = sz[c * a + j] / q1[c]
        if (lam) for (let j = 0; j < b; j++) { const f = new Float64Array(k * nl[j]); for (let m = 0; m < n; m++) f[lab[m] * nl[j] + C[idx[m] * b + j]]++; for (let c = 0; c < k; c++) { let mx = -1; for (let l = 0; l < nl[j]; l++) if (f[c * nl[j] + l] > mx) { mx = f[c * nl[j] + l]; cc[c * b + j] = l } } }
      }
      if (!top || costo < top.costo) top = { lab, cz, cc, costo }
    }
    top.assegna = (i, W = D) => { let bc = 0, bd = Infinity; for (let c = 0; c < k; c++) { let x = 0; for (let j = 0; j < a; j++) { const d = W.Z[i * a + j] - top.cz[c * a + j]; x += d * d } if (lam) for (let j = 0; j < b; j++) if (W.C[i * b + j] !== top.cc[c * b + j]) x += lam; if (x < bd) { bd = x; bc = c } } return bc }
    return top
  }
  function gower(D, S) { const n = S.length, { a, b, G, C } = D, M = new Float32Array(n * n); for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { let s = 0; for (let c = 0; c < a; c++) s += Math.abs(G[S[i] * a + c] - G[S[j] * a + c]); for (let c = 0; c < b; c++) if (C[S[i] * b + c] !== C[S[j] * b + c]) s++; M[i * n + j] = M[j * n + i] = s / (a + b) } return M }
  function silhouette(M, lab, k) { const n = lab.length; let S = 0; const q1 = new Float64Array(k); for (const l of lab) q1[l]++; for (let i = 0; i < n; i++) { const s = new Float64Array(k); for (let j = 0; j < n; j++) s[lab[j]] += M[i * n + j]; const c = lab[i]; if (q1[c] < 2) continue; const a = s[c] / (q1[c] - 1); let b = Infinity; for (let g = 0; g < k; g++) if (g !== c && q1[g]) b = Math.min(b, s[g] / q1[g]); S += (b - a) / Math.max(a, b) } return S / n }
  function indiciNumerici(D, S, lab, k) {       // Calinski-Harabasz e Davies-Bouldin sulle numeriche standardizzate
    const { a, Z } = D, n = S.length, c = new Float64Array(k * a), t = new Float64Array(a), q1 = new Float64Array(k); S.forEach((i, m) => { q1[lab[m]]++; for (let j = 0; j < a; j++) { c[lab[m] * a + j] += Z[i * a + j]; t[j] += Z[i * a + j] } }); for (let g = 0; g < k; g++) for (let j = 0; j < a; j++) c[g * a + j] /= q1[g] || 1; for (let j = 0; j < a; j++) t[j] /= n
    let W = 0, B = 0; const s = new Float64Array(k); S.forEach((i, m) => { let d = 0; for (let j = 0; j < a; j++) d += (Z[i * a + j] - c[lab[m] * a + j]) ** 2; W += d; s[lab[m]] += Math.sqrt(d) }); for (let g = 0; g < k; g++) { let d = 0; for (let j = 0; j < a; j++) d += (c[g * a + j] - t[j]) ** 2; B += q1[g] * d; s[g] /= q1[g] || 1 }
    let db = 0; for (let g = 0; g < k; g++) { let mx = 0; for (let h = 0; h < k; h++) if (h !== g) { let d = 0; for (let j = 0; j < a; j++) d += (c[g * a + j] - c[h * a + j]) ** 2; mx = Math.max(mx, (s[g] + s[h]) / (Math.sqrt(d) || 1e-9)) } db += mx } return { ch: B / (k - 1) / (W / (n - k) || 1e-9), db: db / k, w: W }
  }
  async function raggruppa(E, sc = {}) {
    const passo = sc.avanza || (async () => {}); valoriBase(E); const VC = sc.variabili || scegliVariabili(E); if (VC.length < 2) return null
    const D = preparaGruppi(E, VC)
    const tutti = mescola(Array.from({ length: E.N }, (_, i) => i), rng(21)), pic = tutti.slice(0, Math.min(3000, E.N)), gr = tutti.slice(0, Math.min(12000, E.N)), S = tutti.slice(0, Math.min(1200, E.N)), M = gower(D, S)
    const ALG = []; if (D.b) ALG.push({ id: 'kprototypes', nome: 'K-prototypes', lam: D.lam, partenze: 8, perche: 'numeriche e categorie insieme' }); if (D.a >= 2) ALG.push({ id: 'kmeans', nome: 'K-means', lam: 0, partenze: 25, perche: D.b ? 'solo le variabili numeriche' : 'variabili tutte numeriche' })
    if (!D.a) ALG[0].lam = 1
    const KMAX = Math.min(8, Math.floor(E.N / 60) || 2)
    for (const A of ALG) {
      await passo('gruppi', A.nome); A.prove = []
      for (let k = 2; k <= Math.max(3, KMAX); k++) {
        const m = prototipi(D, pic, k, { lam: A.lam, partenze: Math.max(4, Math.round(A.partenze / 3)) }), q1 = new Float64Array(k); for (const l of m.lab) q1[l]++
        const ls = S.map(i => m.assegna(i)); A.prove.push({ k, sil: silhouette(M, ls, k), min: Math.min(...q1) / pic.length, costo: m.costo / pic.length, ...indiciNumerici(D, S, ls, k) })
      }
      const ok = A.prove.filter(x => x.k >= 3 && x.min >= SOGLIE.gruppoMin), L = ok.length ? ok : A.prove.filter(x => x.k >= 3), mx = Math.max(...L.map(x => x.sil)); A.k = sc.k || L.find(x => x.sil >= mx - .01 && x.k >= 4)?.k || L.find(x => x.sil === mx).k; A.sil = A.prove.find(x => x.k === A.k)?.sil
    }
    for (const A of ALG) { await passo('stabilita', A.nome); Object.assign(A, stabilita(D, tutti.slice(0, Math.min(1500, E.N)), A)) }
    const voto = A => (A.jaccard >= .75 ? 1 : A.jaccard >= .6 ? .5 : 0) + A.sil
    const consigliato = ALG.slice().sort((a, b) => voto(b) - voto(a))[0], A = ALG.find(a => a.id === sc.algoritmo) || consigliato
    await passo('gruppi', A.nome); const m = prototipi(D, gr, A.k, { lam: A.lam, partenze: A.partenze, giri: 60 }), lab = new Uint8Array(E.N); for (let i = 0; i < E.N; i++) lab[i] = m.assegna(i)
    // gruppi ordinati per dimensione
    const q1 = new Float64Array(A.k); for (const l of lab) q1[l]++; const ord = [...q1.keys()].filter(g => q1[g]).sort((x, z) => q1[z] - q1[x]), nuovo = new Uint8Array(A.k); ord.forEach((g, i) => { nuovo[g] = i }); for (let i = 0; i < E.N; i++) lab[i] = nuovo[lab[i]]
    const labOra = D.ora ? Uint8Array.from(lab, (_, i) => nuovo[m.assegna(i, D.ora)]) : lab
    return { VC, D, algoritmi: ALG, scelto: A, consigliato, k: ord.length, lab, labOra, centri: { cz: m.cz, cc: m.cc, ordine: ord }, jaccardGruppi: ord.map(g => A.perGruppo[g] ?? null) }
  }
  function stabilita(D, S, A, B = 100) {      // 100 ricampionamenti: quanto si ritrovano gli stessi gruppi (indice di Jaccard)
    const n = S.length, k = A.k, m0 = prototipi(D, S, k, { lam: A.lam, partenze: 10 }), r = rng(77), J = new Float64Array(k), conta = new Float64Array(k)
    for (let b = 0; b < B; b++) {
      const presi = new Uint8Array(n), idx = []; for (let i = 0; i < n; i++) { const j = Math.floor(r() * n); if (!presi[j]) presi[j] = 1; idx.push(S[j]) }
      const m = prototipi(D, idx, k, { lam: A.lam, partenze: 3, seme: 100 + b, giri: 25 }), inter = new Float64Array(k * k), a = new Float64Array(k), c = new Float64Array(k)
      for (let i = 0; i < n; i++) if (presi[i]) { const x = m0.lab[i], z = m.assegna(S[i]); inter[x * k + z]++; a[x]++; c[z]++ }
      for (let x = 0; x < k; x++) { if (!a[x]) continue; let mx = 0; for (let z = 0; z < k; z++) mx = Math.max(mx, inter[x * k + z] / (a[x] + c[z] - inter[x * k + z] || 1)); J[x] += mx; conta[x]++ }
    }
    const per = Array.from(J, (x, i) => conta[i] ? x / conta[i] : 0), q1 = new Float64Array(k); for (const l of m0.lab) q1[l]++
    return { jaccard: per.reduce((s, x, i) => s + x * q1[i], 0) / n, perGruppo: per.map((x, i) => [q1[i], x]).sort((a, b) => b[0] - a[0]).map(x => x[1]) }
  }

  // ── regole semplici che riproducono i gruppi: un albero piccolo, da scrivere nel CRM
  function regole(E, G, max = 4) {
    const N = E.N, camp = mescola(Array.from({ length: N }, (_, i) => i), rng(31)).slice(0, 8000), k = G.k, F = G.VC.map(X => ({ X, t: NUMERICHE[X.tipo] ? [...new Set(Array.from({ length: 15 }, (_, i) => { const o = ordina(camp.map(j => X.b[j]).filter(x => x != null)); return tondo(q(o, (i + 1) / 16), q(o, .95) - q(o, .05) || 1) }))] : [...new Set(X.b.filter(x => x != null))].slice(0, 8), num: !!NUMERICHE[X.tipo] })), med = new Map(F.map(f => [f.X, f.num ? f.X.a.mediana : null]))
    const va = (f, t, i) => { const x = f.X.b[i]; return f.num ? (x ?? med.get(f.X)) <= t : x === t }, foglie = []
    const conta = I => { const c = new Float64Array(k); for (const i of I) c[G.lab[i]]++; return c }, imp = (c, n) => { let s = 1; for (const x of c) s -= (x / n) ** 2; return s * n }
    const fai = (I, d, cond) => {
      const c = conta(I), g = c.indexOf(Math.max(...c)), base = imp(c, I.length); let top = base * .02 + 1e-9, sc = null
      if (d < max && I.length > 100) for (const f of F) for (const t of f.t) { const L = new Float64Array(k); let nl = 0; for (const i of I) if (va(f, t, i)) { L[G.lab[i]]++; nl++ } if (nl < 40 || I.length - nl < 40) continue; const R = c.map((x, z) => x - L[z]), gain = base - imp(L, nl) - imp(R, I.length - nl); if (gain > top) { top = gain; sc = { f, t } } }
      if (!sc) { foglie.push({ g, cond, n: I.length, quota: c[g] / I.length }); return g }
      const s = I.filter(i => va(sc.f, sc.t, i)), z = I.filter(i => !va(sc.f, sc.t, i)), a = fai(s, d + 1, [...cond, [sc.f, sc.t, true]]), b = fai(z, d + 1, [...cond, [sc.f, sc.t, false]]); return null
    }
    fai(camp, 0, [])
    let ok = 0; for (let i = 0; i < N; i++) { const f = foglie.find(f => f.cond.every(([a, t, s]) => va(a, t, i) === s)); if (f && f.g === G.lab[i]) ok++ }
    const testo = f => { const m = new Map(); for (const [a, t, s] of f.cond) { const X = a.X; if (!m.has(X)) m.set(X, { a, lo: null, hi: null, si: null, no: [] }); const o = m.get(X); if (a.num) { if (s) o.hi = o.hi == null ? t : Math.min(o.hi, t); else o.lo = o.lo == null ? t : Math.max(o.lo, t) } else if (s) o.si = t; else o.no.push(t) }
      return [...m].map(([X, o]) => { const u = X.unita ? ' ' + X.unita : ''; const intero = X.tipo === 'conteggio' || (X.a && X.a.distinti < 60 && [X.a.min, X.a.mediana, X.a.max].every(Number.isInteger)); if (o.a.num && intero) { const lo = o.lo == null ? null : Math.floor(o.lo) + 1, hi = o.hi == null ? null : Math.floor(o.hi); return lo != null && hi != null ? (lo === hi ? `${X.l}: ${num(lo)}` : `${X.l} da ${num(lo)} a ${num(hi)}`) : hi != null ? (hi === Math.floor(X.a.min) ? `${X.l}: ${num(hi)}` : `${X.l} fino a ${num(hi)}`) : (lo === Math.floor(X.a.max) ? `${X.l}: ${num(lo)}` : `${X.l} da ${num(lo)} in su`) } if (o.a.num) return o.lo != null && o.hi != null ? `${X.l} fra ${num(o.lo)} e ${num(o.hi)}${u}` : o.hi != null ? `${X.l} fino a ${num(o.hi)}${u}` : `${X.l} oltre ${num(o.lo)}${u}`; const val = z => X.tipo === 'sino' ? (z ? 'sì' : 'no') : z; if (X.tipo === 'sino') return `${X.l}: ${o.si != null ? val(o.si) : val(o.no[0] ? 0 : 1)}`; return o.si != null ? `${X.l}: ${val(o.si)}` : `${X.l} diverso da ${o.no.join(', ')}` }) }
    return { accordo: ok / N, foglie: foglie.sort((a, b) => a.g - b.g || b.n - a.n).map(f => ({ g: f.g, regola: testo(f), quota: f.quota, n: Math.round(f.n / camp.length * N) })) }
  }

  // ── profilo: mediana nelle unita' originali e scostamento dalla media in deviazioni standard
  function profili(E, G) {              // per la tabella e per il grafico radar
    const N = E.N, DESC = [...G.VC, ...E.variabili.filter(X => X.a && !G.VC.includes(X) && !X.presenza && !X.leakage && !X.colonna && X.a.vuoti < .6 && (NUMERICHE[X.tipo] || X.tipo === 'sino'))]
    const mem = Array.from({ length: G.k }, () => []); for (let i = 0; i < N; i++) mem[G.lab[i]].push(i)
    const righe = DESC.map(X => {
      if (X.tipo === 'categoria') { const f = new Map(); for (const x of X.b) if (x != null) f.set(x, (f.get(x) || 0) + 1); const L = [...f].sort((a, b) => b[1] - a[1]).map(x => x[0]); return { X, usata: G.VC.includes(X), tutti: L[0], gruppi: mem.map(I => { const m = new Map(); let n = 0; for (const i of I) if (X.b[i] != null) { m.set(X.b[i], (m.get(X.b[i]) || 0) + 1); n++ } let b = null, z = -Infinity; for (const l of L) { const p = (m.get(l) || 0) / (n || 1), p0 = f.get(l) / N, s = (p - p0) / Math.sqrt(p0 * (1 - p0) || 1); if (s > z) { z = s; b = l } } const top = [...m].sort((x, w) => w[1] - x[1])[0]; return { valore: top ? top[0] : null, quota: top ? top[1] / n : 0, livello: b, z } }) } }
      const T = G.D.trasf.find(t => t.X === X), lg = T ? T.lg : X.a.min >= 0 && X.a.media > X.a.mediana * 1.6, f = T ? T.f : x => lg ? Math.log1p(x) : x, a = []; for (const x of X.b) if (x != null) a.push(f(x)); const m = media(a), sd = Math.sqrt(media(a.map(x => (x - m) ** 2))) || 1, vis = I => { const s = []; for (const i of I) if (X.b[i] != null) s.push(X.b[i]); return s }
      const mm = s => X.tipo === 'sino' ? media(s) : q(ordina(s), .5), tut = vis(Array.from({ length: N }, (_, i) => i))
      return { X, usata: G.VC.includes(X), tutti: mm(tut), mediaTutti: media(tut), gruppi: mem.map(I => { const s = vis(I); return { valore: s.length ? mm(s) : null, media: s.length ? media(s) : null, z: s.length ? (media(s.map(f)) - m) / sd : 0 } }), percentili: X.tipo === 'sino' ? null : (() => { const I = [], w = []; for (let i = 0; i < N; i++) if (X.b[i] != null) { I.push(i); w.push(X.b[i]) } const { r } = ranghi(w), t = new Float64Array(G.k), c = new Float64Array(G.k); I.forEach((i, j) => { t[G.lab[i]] += (r[j] - .5) / I.length; c[G.lab[i]]++ }); return Array.from(t, (x, g) => c[g] ? x / c[g] * 100 : null) })() }
    })
    return { membri: mem, righe }
  }

  // ── nomi: dalle 2-3 variabili con lo scostamento maggiore. Prima azione per ogni profilo;
  //    fissa = azione fissa del profilo (LumeAzioni): vale per i suoi clienti a rischio, qualunque sia il motivo nello score
  const t = (o) => o
  const NOMIG = {
    stabile: { nome: 'Alto valore stabile', p: t({ valore: 1, anzianita: .8, calo: -.2 }), min: { valore: .4 }, azione: 'Mantenere il servizio, vantaggi non legati allo sconto', look: { capelli: 'raccolti', colore: '#3B2F2A', stella: 1 } },
    incalo: { nome: 'Alto valore in calo', p: t({ valore: .8, calo: 1 }), min: { valore: .3, calo: .5 }, azione: 'Contatto personale, ricerca della causa', fissa: 'calo', look: { capelli: 'corti', colore: '#3B2F2A', cravatta: 1 } },
    nuovo: { nome: 'Nuovo da attivare', p: t({ anzianita: -1, prodotti: -.2 }), min: { anzianita: -.5 }, azione: 'Guida iniziale nei primi 90 giorni', fissa: 'nuovo', look: { capelli: 'ciuffo', colore: '#7A4E2D' } },
    multi: { nome: 'Multiprodotto', p: t({ prodotti: 1 }), min: { prodotti: .5 }, azione: 'Vantaggi legati al numero di prodotti', look: { capelli: 'lunghi', colore: '#151412' } },
    mono: { nome: 'Monoprodotto con potenziale', p: t({ prodotti: -.8, anzianita: .4, problemi: -.3, pagamenti: -.2 }), min: { prodotti: -.2 }, azione: 'Proposta del secondo prodotto', fissa: 'mono', look: { capelli: 'corti', colore: '#7A4E2D' } },
    prezzo: { nome: 'Sensibile al prezzo', p: t({ prezzo: 1 }), min: { prezzo: .5 }, azione: 'Verifica del prezzo rispetto al mercato', fissa: 'rinnovo', look: { capelli: 'lunghi', colore: '#7A4E2D' } },
    digitale: { nome: 'Digitale autonomo', p: t({ digitale: 1, problemi: -.3 }), min: { digitale: .4 }, azione: 'Contatto via app o email', look: { capelli: 'raccolti', colore: '#7A4E2D', cuffie: 1 } },
    assistito: { nome: 'Assistito tradizionale', p: t({ digitale: -1, anzianita: .2 }), min: { digitale: -.4 }, azione: 'Contatto per telefono o in sede', look: { capelli: 'raccolti', colore: '#B9B4AC', occhiali: 1 } },
    problemi: { nome: 'Con problemi aperti', p: t({ problemi: 1 }), min: { problemi: .5 }, azione: 'Soluzione del problema prima di ogni offerta', fissa: 'reclami', look: { capelli: 'calvo', colore: '#3B2F2A', occhiali: 1 } },
    pagamenti: { nome: 'Pagamenti irregolari', p: t({ pagamenti: 1 }), min: { pagamenti: .5 }, azione: 'Promemoria, addebito automatico, piano di rientro', fissa: 'pagamenti', look: { capelli: 'ciuffo', colore: '#151412' } },
    occasionale: { nome: 'Occasionale', p: t({ frequenza: -1, valore: -.6, recenza: .2 }), min: { frequenza: -.3 }, azione: 'Comunicazioni a basso costo', look: { capelli: 'corti', colore: '#151412' } },
    frequente: { nome: 'Acquisti frequenti', p: t({ frequenza: 1, valore: .5, recenza: -.4 }), min: { frequenza: .5 }, azione: 'Vantaggi per chi compra spesso, senza sconti generici', look: { capelli: 'lunghi', colore: '#3B2F2A', stella: 1 } },
    abituale: { nome: 'Abituale attivo', p: t({ anzianita: .6, recenza: -1, frequenza: .5 }), min: { recenza: -.35 }, azione: 'Mantenere il servizio, nessuna offerta di retention', look: { capelli: 'raccolti', colore: '#3B2F2A' } },
    storico: { nome: 'Di lunga data', p: t({ anzianita: 1, calo: -.2 }), min: { anzianita: .5 }, azione: 'Mantenere il servizio, avviso prima di ogni cambio di condizioni', look: { capelli: 'corti', colore: '#B9B4AC', occhiali: 1 } },
    inattivo: { nome: 'Inattivo', p: t({ recenza: 1, frequenza: -.4 }), min: { recenza: .6 }, azione: 'Un tentativo di riattivazione', fissa: 'recenza', look: { capelli: 'corti', colore: '#B9B4AC' } },
  }
  const TRATTO = { ricavo: ['valore', 1], margine: ['valore', 1], anzianita: ['anzianita', 1], n_prodotti: ['prodotti', 1], reclami: ['problemi', 1], ticket: ['problemi', 1], rettifiche: ['problemi', 1], insoluti: ['pagamenti', 1], solleciti: ['pagamenti', 1], area_web: ['digitale', 1], fattura_digitale: ['digitale', 1], var_consumo: ['calo', -1], cambi_prodotto: ['prezzo', 1], sconto: ['prezzo', 1], prezzo_variabile: ['prezzo', .5], acquisti_n12: ['frequenza', 1], accessi_n12: ['frequenza', 1], acquisti_ultimo: ['recenza', 1], accessi_ultimo: ['recenza', 1], giorni_ultimo: ['recenza', 1], acquisti_andamento: ['calo', -1] }
  const trattoDi = X => TRATTO[X.ruolo] || TRATTO[X.k] || (X.segnale === 'calo' ? ['calo', -1] : X.segnale === 'reclami' ? ['problemi', 1] : X.segnale === 'recenza' ? ['recenza', 1] : X.segnale === 'digitale' ? ['digitale', 1] : X.segnale === 'inattivo' && X.tipo === 'sino' ? ['recenza', -1] : X.fam === 'valore' && /balance|saldo|charges|spesa|importo/.test(X.k) ? ['valore', 1] : null)
  function nomi(E, G, P) {
    const k = G.k, Z = Array.from({ length: k }, () => ({})), conta = {}
    for (const R of P.righe) { if (!R.usata || R.X.tipo === 'categoria') continue; const tr = trattoDi(R.X); if (!tr) continue; conta[tr[0]] = (conta[tr[0]] || 0) + 1; R.gruppi.forEach((g, i) => { const v = g.z * tr[1], w = Z[i]; w[tr[0]] = w[tr[0]] === undefined || Math.abs(v) > Math.abs(w[tr[0]]) ? v : w[tr[0]] }) }
    const primi = Z.map(z => new Set(Object.entries(z).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3).map(x => x[0])))
    const punti = (z, N1, i) => { if (!Object.keys(N1.min).every(u => primi[i].has(u))) return -9; for (const u in N1.min) { const v = z[u]; if (v === undefined || (N1.min[u] > 0 ? v < N1.min[u] : v > N1.min[u])) return -9 } const W = Object.entries(N1.p).filter(([u]) => u in z); return W.reduce((s, [u, p]) => s + p * z[u], 0) / Math.sqrt(W.reduce((s, [, p]) => s + p * p, 0) || 1) }
    const prove = []; Z.forEach((z, i) => { for (const id in NOMIG) { const v = punti(z, NOMIG[id], i); if (v > .35) prove.push([v, i, id]) } }); prove.sort((a, b) => b[0] - a[0])
    const scelto = {}, usati = new Set(); for (const [, i, id] of prove) if (!(i in scelto) && !usati.has(id)) { scelto[i] = id; usati.add(id) }
    const tratti = i => P.righe.filter(R => R.usata).map(R => ({ X: R.X, z: R.gruppi[i].z, g: R.gruppi[i] })).sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
    const rv = P.righe.find(R => R.X.ruolo === 'margine') || P.righe.find(R => R.X.ruolo === 'ricavo') || P.righe.find(R => R.X.fam === 'valore' && NUMERICHE[R.X.tipo]), livello = i => !rv ? null : rv.gruppi[i].z > .4 ? 'Alto valore' : rv.gruppi[i].z < -.4 ? 'Basso valore' : 'Valore medio'
    const frase = x => { const X = x.X; if (BREVE[X.k]) return BREVE[X.k][x.z > 0 ? 0 : 1]; if (X.tipo === 'categoria') return `${X.l.toLowerCase()} ${x.g.livello}`; if (X.tipo === 'sino') return x.z > 0 ? `con ${X.l.charAt(0).toLowerCase() + X.l.slice(1)}` : `senza ${X.l.charAt(0).toLowerCase() + X.l.slice(1)}`; const l = X.l.charAt(0).toLowerCase() + X.l.slice(1).replace(/ in 12 mesi$/, ''); return raro(X) ? `${x.z > 0 ? 'con' : 'senza'} ${l}` : `${l} ${x.z > 0 ? 'sopra' : 'sotto'} la media` }
    const raro = X => X.tipo === 'conteggio' && X.k.endsWith('_n12') && X.a.mediana === 0      // eventi che la maggior parte dei clienti non ha: sinistri, resi, pratiche
    const BREVE = { acquisti_varieta: ['compra molti prodotti diversi', 'compra pochi prodotti diversi'], acquisti_medio: ['importo medio alto', 'importo medio basso'], acquisti_n12: ['acquisti frequenti', 'acquisti rari'], acquisti_ultimo: ['non compra da tempo', 'ha comprato da poco'], anzianita: ['di lunga data', 'cliente da poco'], ricavo: ['alto valore', 'basso valore'], ticket: ['con molti ticket', 'con pochi ticket'], reclami: ['con reclami', 'senza reclami'] }
    const composto = i => { const c = Z[i].calo; if (livello(i) && c !== undefined && Math.abs(c) >= .8) return `${livello(i)} ${c > 0 ? 'in calo' : 'in crescita'}`; const L = tratti(i).filter(x => !(rv && (x.X === rv.X || ['ricavo', 'margine'].includes(x.X.ruolo)))), b = L.find(x => Math.abs(x.z) > .3); return b ? [livello(i), frase(b)].filter(Boolean).join(', ') : `${livello(i) || 'Profilo'} vicino alla media`.replace('Valore medio vicino alla media', 'Vicino alla media') }
    const AZF = { valore: 'Verificare margine e condizioni', relazione: 'Contatto per capire la causa', prodotto: 'Rivedere i prodotti attivi con il cliente', comportamento: 'Contatto per capire la causa del cambiamento', pagamenti: 'Addebito automatico o promemoria', canale: 'Usare il canale già scelto dal cliente', contratto: 'Rinnovo proposto prima della scadenza', prezzo: 'Verifica del prezzo rispetto al mercato' }
    const azioneDi = i => { const z = Z[i], u = Object.entries(z).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).find(([k, v]) => (k === 'calo' && v > .8) || (k === 'problemi' && v > .5) || (k === 'recenza' && v > .5)); return u ? { calo: 'Contatto per capire la causa del calo', problemi: 'Soluzione del problema prima di ogni offerta', recenza: 'Un tentativo di riattivazione' }[u[0]] : null }
    const visti = new Set()
    return Array.from({ length: k }, (_, i) => {
      const id = scelto[i], alt = prove.filter(p => p[1] === i && p[2] !== id).map(p => NOMIG[p[2]].nome); let nome = id ? NOMIG[id].nome : composto(i); if (visti.has(nome)) nome = composto(i); if (visti.has(nome)) nome += ` ${i + 1}`; visti.add(nome)
      const c = composto(i); return { id: id || null, codice: 'C' + (i + 1), nome, fissa: id ? NOMIG[id].fissa || null : Z[i].calo >= .8 ? 'calo' : null, alternativa: alt[0] || (c !== nome ? c : ''), azione: id ? NOMIG[id].azione : azioneDi(i) || (tratti(i)[0] && raro(tratti(i)[0].X) && tratti(i)[0].z > 0 ? 'Contatto a pratica chiusa, per verificare la soddisfazione' : null) || AZF[(tratti(i)[0] || { X: {} }).X.fam] || 'Comunicazione standard e controllo dello score', look: id ? NOMIG[id].look : [{ capelli: 'corti', colore: '#3B2F2A' }, { capelli: 'lunghi', colore: '#3B2F2A' }, { capelli: 'raccolti', colore: '#151412' }, { capelli: 'ciuffo', colore: '#B9B4AC' }][i % 4], tratti: tratti(i).slice(0, 3).map(x => ({ X: x.X, z: x.z, testo: frase(x) })) }
    })
  }

  root.LumeAnalisi = { SOGLIE, NOMIG, classi, tabella, woeIv, leggiIv, chi2, mannWhitney, ranghi, auc, correlazione, normCoda, chiCoda, analizza, adatta, scala, lasso, rifinisci, foresta, boosting, misure, decili, platt, addestra, fasce, motivi, scegliVariabili, preparaGruppi, prototipi, gower, silhouette, indiciNumerici, raggruppa, stabilita, regole, profili, nomi, num, rng, mescola, media, quantile: (a, p) => q(ordina(a), p), NUMERICHE }
  if (typeof module !== 'undefined') module.exports = root.LumeAnalisi
})(typeof window !== 'undefined' ? window : globalThis)

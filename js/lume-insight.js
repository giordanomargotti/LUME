/* Lume Insight — dai risultati di ETL, clustering e score alle azioni di retention.
   valore = margine annuo atteso; margine a rischio = probabilita' di churn × margine
   segnali per cliente → un segnale principale → insight ordinati per margine a rischio
   test: contatto si'/no con gruppo di controllo casuale, numerosita' e differenza minima rilevabile
   lista contatti: consensi, blacklist, recapiti, contatti recenti e pratiche aperte applicati alla fine */
(function (root) {
  'use strict'
  const AZ = () => root.LumeAzioni, ST = () => root.LumeStudi
  const IPOTESI = { telefono: 5, email: .10, trattenuti: 10, controllo: 20, margine: 20, medio: 100 }
  const GIORNO = 864e5
  const rng = seme => { let a = seme >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
  const mediana = a => { const s = Float64Array.from(a).sort(); return s.length ? s[Math.floor(s.length / 2)] : 0 }
  const media = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0

  // ── numerosita' dei test. z = 1,96 + 0,84: errore 5%, potenza 80%
  const Z = 1.959964 + .841621
  const clientiPerGruppo = (p1, p2) => Math.ceil(Z * Z * (p1 * (1 - p1) + p2 * (1 - p2)) / (p1 - p2) ** 2)
  // differenza minima che un test con n1 contattati e n0 di controllo puo' rilevare, partendo da un churn p
  function differenzaMinima(p, n1, n0) { if (!n1 || !n0) return null; let d = .02; for (let k = 0; k < 60; k++) { const q = Math.max(1e-6, p - d); d = Z * Math.sqrt(p * (1 - p) / n0 + q * (1 - q) / n1) } return d < p ? d : null }

  // ── valore: margine annuo per cliente
  function valore(E, ip) {
    const vm = E.variabili.find(X => X.ruolo === 'margine'), vr = E.variabili.find(X => X.ruolo === 'ricavo'), n = E.N, M = new Float64Array(n)
    if (vm) { const q = vr ? mediana(vm.ora.map((m, i) => m != null && vr.ora[i] > 0 ? m / vr.ora[i] : null).filter(x => x != null)) : 0, md = mediana(vm.ora.filter(x => x != null)); for (let i = 0; i < n; i++) M[i] = Math.max(0, (vm.ora[i] ?? (vr && vr.ora[i] != null ? vr.ora[i] * q : md)) * 12); return { M, fonte: 'margine' } }
    if (vr) { const md = mediana(vr.ora.filter(x => x != null)); for (let i = 0; i < n; i++) M[i] = Math.max(0, (vr.ora[i] ?? md) * 12 * ip.margine / 100); return { M, fonte: 'ricavo' } }
    M.fill(ip.medio); return { M, fonte: 'medio' }
  }

  // ── segnali: condizione su una variabile, verificata sul churn osservato
  const AUTO = /domicil|\brid\b|\bsdd\b|addebito|automatic|direct.?debit|carta|credit card/i
  function segnali(E, S) {
    const V = k => E.variabili.find(X => (X.ruolo === k || X.k === k) && X.a), out = [], tr = []; for (let i = 0; i < E.N; i++) if (E.addestra[i]) tr.push(i)
    let U = 0; for (const i of tr) U += E.y[i]; const base = U / tr.length
    const metti = (id, X, prova, dett = '') => {
      if (!X || X.leakage) return
      let n = 0, u = 0; for (const i of tr) if (prova(X.v[i], i, false)) { n++; u += E.y[i] }
      if (n < 50 || n > tr.length * .9) return
      const p = u / n, chi = (() => { const a = U / tr.length, m = tr.length - n, w = U - u; return (u - n * a) ** 2 / (n * a) + ((n - u) - n * (1 - a)) ** 2 / (n * (1 - a)) + (w - m * a) ** 2 / (m * a) + ((m - w) - m * (1 - a)) ** 2 / (m * (1 - a)) })()
      const o = { id, X, prova, dett, n, churn: p, rapporto: p / base, chi, ok: p / base >= 1.15 && chi > 6.63 }, gia = out.find(s => s.id === id)
      if (!gia) out.push(o); else if (o.ok && (!gia.ok || o.chi > gia.chi)) out[out.indexOf(gia)] = o          // piu' variabili per lo stesso segnale: resta la piu' netta
    }
    metti('scadenza', V('giorni_scadenza'), x => x != null && x >= 0 && x <= 90)
    metti('prezzo', V('gap_prezzo'), x => x != null && x > 0)
    metti('variabile', V('prezzo_variabile'), x => x === 1)
    metti('reclami', V('reclami'), x => x >= 1); metti('reclami', V('ticket'), x => x >= 3); metti('reclami', V('nps'), x => x != null && x <= 6)
    metti('nuovo', V('anzianita'), x => x != null && x < 1)
    metti('calo', V('var_consumo'), x => x != null && x <= -25)
    metti('mono', V('n_prodotti'), (x, i) => x === 1)
    metti('pagamenti', V('insoluti'), x => x > 0); metti('pagamenti', V('solleciti'), x => x >= 1)
    const mp = V('metodo_pagamento'); if (mp) metti('manuale', mp, x => x != null && !AUTO.test(x))
    metti('digitale', V('area_web'), x => x === 0); metti('digitale', V('fattura_digitale'), x => x === 0)
    for (const X of E.variabili) {
      if (!X.a || X.uso === 'no' && !/IV|ripete/.test(X.perche || '') || X.ruolo) continue
      if (X.tipo === 'categoria') {
        const L = X.a.nomi.map((nome, c) => ({ nome, n: X.a.n[c], p: X.a.n[c] ? X.a.usciti[c] / X.a.n[c] : 0 })).filter(z => z.n >= 50 && z.nome !== 'vuoto').sort((a, b) => b.p - a.p), top = L[0]; if (!top) continue
        if (X.segnale === 'vincolo') { const l = L.find(z => /month|mensil|nessun|senza|no\b/i.test(z.nome)); if (l) metti('vincolo', X, x => x === l.nome, l.nome) }
        else if (X.segnale === 'assistenza') { const l = L.find(z => /^no$/i.test(z.nome)); if (l) metti('assistenza', X, x => x === l.nome, X.l) }
        else if (X.fam === 'prodotto') metti('prodotto', X, x => x === top.nome, `${X.l}: ${top.nome}`)
      } else if (X.tipo === 'sino') {
        if (X.segnale === 'inattivo') metti('recenza', X, x => x === 0, X.l)
        else if (X.segnale === 'assistenza') metti('assistenza', X, x => x === 0, X.l)
        else if (X.segnale === 'digitale') metti('digitale', X, x => x === 0, X.l)
        else if (X.segnale === 'guida') metti('guida', X, x => x === 0)
        else if (X.segnale === 'reclami') metti('reclami', X, x => x === 1, X.l)
      } else {
        const q3 = X.a.q3
        if (X.segnale === 'calo') metti('calo', X, x => x != null && x <= -25)
        else if (X.segnale === 'recenza' && /ultimo/.test(X.k)) metti('recenza', X, x => x != null && x > X.a.mediana)
        else if (/^(acquisti|accessi)_n12$/.test(X.k)) metti('unico', X, x => x <= 1)
        else if (X.segnale === 'reclami' && X.tipo === 'conteggio') metti('reclami', X, x => x >= Math.max(1, q3), X.l)
        else if (X.segnale === 'pagamenti') metti('pagamenti', X, x => x > 0, X.l)
      }
    }
    for (const k of ['canale', 'prodotto']) { const X = V(k); if (!X || X.tipo !== 'categoria') continue; const L = X.a.nomi.map((nome, c) => ({ nome, n: X.a.n[c], p: X.a.n[c] ? X.a.usciti[c] / X.a.n[c] : 0 })).filter(z => z.n >= 50 && z.nome !== 'vuoto').sort((a, b) => b.p - a.p)[0]; if (L) metti(k === 'canale' ? 'ingresso' : 'prodotto', X, x => x === L.nome, L.nome) }
    const dc = V('dist_concorrente'), dp = V('dist_punto'); if (dc) metti('concorrente', dc, (x, i) => x != null && x <= 1 && (!dp || dp.v[i] == null || x < dp.v[i]))
    return { base, lista: out.filter(s => s.ok).sort((a, b) => b.chi - a.chi), scartati: out.filter(s => !s.ok) }
  }

  // ── contributi del modello per variabile, per scegliere il segnale principale di ogni cliente
  function contributi(S, i) { const p = S.P.p, m = new Map(); for (const c of S.coefficienti) { const v = c.b * (S.XT[i * p + c.j] - c.mu) / c.sd; m.set(c.X, (m.get(c.X) || 0) + v) } return m }

  function calcola(E, S, G, ip0 = {}) {
    const ip = { ...IPOTESI, ...ip0 }, n = E.N, attivi = []; for (let i = 0; i < n; i++) if (E.y[i] === 0) attivi.push(i)
    const { M, fonte } = valore(E, ip), p = S.p, r = ip.trattenuti / 100, soglia = mediana(attivi.map(i => M[i]))
    const alto = i => fonte !== 'medio' && M[i] > soglia
    // rischio × valore
    const matrice = {}; for (const f of ['Alto', 'Medio', 'Basso']) for (const v of ['alto', 'basso']) matrice[f + v] = { n: 0, rischio: 0 }
    for (const i of attivi) { const c = matrice[S.fascia[i] + (alto(i) ? 'alto' : 'basso')]; c.n++; c.rischio += p[i] * M[i] }
    // canale: telefono se il guadagno atteso supera il costo della chiamata, altrimenti email; sotto il costo dell'email nessun contatto
    const filtro = filtri(E), soloEmail = filtro.manca('telefono') && !filtro.manca('email')      // se c'e' solo il consenso per l'email non si telefona
    const canale = i => { if (S.fascia[i] === 'Basso') return null; const g = p[i] * r * M[i]; return g > ip.telefono && !soloEmail ? 'telefono' : g > ip.email ? 'email' : null }
    const seg = segnali(E, S), scelta = new Array(n).fill(null), can = new Array(n).fill(null)
    for (const i of attivi) {
      const c = canale(i); if (!c) continue; can[i] = c
      const C = contributi(S, i); let top = null, pt = -Infinity
      for (const s of seg.lista) { if (!s.prova(s.X.ora[i], i, true)) continue; const k = C.get(s.X), peso = k != null && k > 0 ? k : .15 * Math.log(s.rapporto); if (peso > pt) { pt = peso; top = s } }
      scelta[i] = top
    }
    const insight = []
    for (const s of seg.lista) {
      const I = attivi.filter(i => scelta[i] === s); if (I.length < 20) continue
      insight.push(scheda(s, I))
    }
    function scheda(s, I) {
      const tel = I.filter(i => can[i] === 'telefono').length, pm = media(I.map(i => p[i])), rischio = I.reduce((a, i) => a + p[i] * M[i], 0), ok = I.filter(i => !filtro.motivo(i, can[i]))
      const ctrl = Math.round(ok.length * ip.controllo / 100), cont = ok.length - ctrl, q = cont / (ok.length || 1), costo = ok.reduce((a, i) => a + (can[i] === 'telefono' ? ip.telefono : ip.email), 0) * q, guad = ok.reduce((a, i) => a + p[i] * r * M[i], 0) * q
      const gruppi = new Map(); if (G) for (const i of I) gruppi.set(G.labOra[i], (gruppi.get(G.labOra[i]) || 0) + 1)
      const g = [...gruppi].sort((a, b) => b[1] - a[1])[0], mm = media(ok.map(i => M[i]))
      return { id: s.id, segnale: s, clienti: I, n: I.length, alti: I.filter(i => S.fascia[i] === 'Alto').length, medi: I.filter(i => S.fascia[i] === 'Medio').length, telefono: tel, email: I.length - tel, prob: pm, rischio, churn: s.churn, base: seg.base, contattabili: ok.length, contatto: cont, controllo: ctrl, minima: differenzaMinima(pm, cont, ctrl), costo, guadagno: guad, netto: guad - costo, pareggio: mm > 0 && cont ? costo / cont / mm : null, gruppo: g ? { g: g[0], quota: g[1] / I.length } : null }
    }
    insight.sort((a, b) => b.rischio - a.rischio)
    // win-back: usciti che la retention poteva trattenere
    const usciti = []; for (let i = 0; i < n; i++) if (E.y[i] === 1) usciti.push(i)
    let ritorno = null
    if (usciti.length >= 30) { const mot = new Map(); if (E.motivo) for (const i of usciti) if (E.motivo[i] != null) mot.set(E.motivo[i], (mot.get(E.motivo[i]) || 0) + 1); ritorno = { id: 'uscito', n: usciti.length, perso: usciti.reduce((a, i) => a + M[i], 0), motivi: [...mot].sort((a, b) => b[1] - a[1]) } }
    const senza = attivi.filter(i => can[i] && !scelta[i]).length, contatti = attivi.filter(i => can[i]).length
    return { ip, fonte, soglia, M, matrice, segnali: seg, insight: insight.slice(0, 5), altri: insight.slice(5), ritorno, scelta, canale: can, filtro, attivi, contatti, senza, rischio: attivi.reduce((a, i) => a + p[i] * M[i], 0) }
  }

  // ── filtri della lista finale: consenso del canale, blacklist, recapito, contatto recente, pratica aperta
  function filtri(E) {
    const C = E.contatto || {}, cons = C.consensi || [], per = c => cons.filter(z => c === 'telefono' ? /telefon|call|chiamat|phone|sms|telemarketing/.test(z.p) : /mail|newsletter/.test(z.p)), gen = cons.filter(z => !/telefon|call|chiamat|phone|sms|telemarketing|mail|newsletter/.test(z.p))
    const rec = t => (C.recapiti || []).find(z => z.tipo === t)
    const manca = c => cons.length > 0 && !per(c).length && !gen.length, nome = c => c === 'telefono' ? 'telefonico' : 'email'
    const motivo = (i, c) => {
      if ((C.blacklist || []).some(z => z.v[i] === 1)) return 'da non contattare'
      const L = per(c).length ? per(c) : gen; if (L.length && !L.some(z => z.v[i] === 1)) return `senza consenso ${nome(c)}`
      if (manca(c)) return `consenso ${nome(c)} non presente nei dati`
      const R = rec(c); if (R && R.v[i] == null) return `senza ${c === 'telefono' ? 'telefono' : 'email'}`
      if (C.ultimo && C.ultimo[i] != null && E.T - C.ultimo[i] < 30 * GIORNO) return 'contattato negli ultimi 30 giorni'
      if (C.aperta && C.aperta[i] > 0) return 'pratica aperta'
      return null
    }
    return { motivo, manca, haConsensi: cons.length > 0, haBlacklist: (C.blacklist || []).length > 0 }
  }

  // ── lista contatti: ordinata per margine a rischio, controllo estratto a caso dentro ogni fascia e gruppo
  function lista(E, S, G, R) {
    const r = rng(20261230 + E.N), dentro = [], fuori = [], strati = new Map()
    for (const i of R.attivi) { const c = R.canale[i]; if (!c || !R.scelta[i]) continue; const m = R.filtro.motivo(i, c); if (m) { fuori.push({ i, motivo: m }); continue } dentro.push(i); const k = `${R.scelta[i].id}|${S.fascia[i]}|${G ? G.labOra[i] : 0}`; if (!strati.has(k)) strati.set(k, []); strati.get(k).push(i) }
    const ctrl = new Set(); let resto = 0
    for (const I of strati.values()) { for (let a = I.length - 1; a > 0; a--) { const b = Math.floor(r() * (a + 1)), t = I[a]; I[a] = I[b]; I[b] = t } const q = I.length * R.ip.controllo / 100 + resto, k = Math.floor(q); resto = q - k; I.slice(0, k).forEach(i => ctrl.add(i)) }
    dentro.sort((a, b) => S.p[b] * R.M[b] - S.p[a] * R.M[a])
    return { dentro, fuori, controllo: ctrl }
  }
  const azione = (id, settore) => { const A = AZ()[id]; return { ...A, testo: A.a[settore] || A.a.tutti, studio: (settore in A.s ? A.s[settore] : A.s.tutti) || null } }
  const primoTest = settore => ST().primo[settore] || ST().primo.tutti

  root.LumeInsight = { IPOTESI, calcola, lista, azione, primoTest, clientiPerGruppo, differenzaMinima, valore, segnali, contributi }
  if (typeof module !== 'undefined') module.exports = root.LumeInsight
})(typeof window !== 'undefined' ? window : globalThis)

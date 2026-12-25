/* Lume · Dove aprire un B&B
   Motore separato da AntiChurn e da "Dove aprire un punto vendita".

   Per ogni esagono (H3 ris. 9) stima il margine annuo di una camera per due:
     prezzo a notte   prezzo medio di una camera in città × livello di prezzo della zona × mese
     notti vendute    giorni del mese × occupazione media in città × livello di domanda della zona
     ricavo           prezzo × notti, mese per mese
     margine          ricavo − commissioni − costi a notte − affitto
   Il livello della zona viene dagli annunci vicini; dove sono pochi si completa con attrazioni, stazioni e tempo
   dall'aeroporto, con pesi ricavati dalle zone della stessa città che hanno abbastanza annunci. */
;(function (root) {
  'use strict'
  const h3 = root.h3, A = () => root.LumeApertura        // solo geometria: griglia, metri, abitanti
  const GIORNI = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  const PIEDI = 60                                        // metri in linea d'aria al minuto, a piedi (75 m/min e strade non dritte)

  const PARAMETRI = {
    camere: 3, mq: 30,            // camere e metri quadri per camera, spazi comuni compresi
    commissione: .15,             // portali di prenotazione
    costoNotte: 18,               // colazione, pulizia, biancheria per notte venduta
    fissi: 250,                   // euro al mese per tutta l'attività: utenze, internet, assicurazione, commercialista
    imposte: .23,                 // sull'utile
    gestione: 1,                  // 1 = media di tutti gli annunci; 1,2 = buona; 1,4 = ottima
    affitto: true,                // falso se la casa è di proprietà
    limiti: true,                 // falso per togliere dalla classifica le aree con limiti comunali
    fiducia: 8,                   // annunci vicini che pesano quanto la stima da attrazioni, stazioni e aeroporto
    distanza: 1000, famiglieMin: 20, annunciMin: 5, zone: 10,
  }
  /* Città senza annunci: logaritmo del livello di domanda su [1, √attrazioni, stazione, ore dall'aeroporto rispetto alla media].
     Stimato su Roma, Napoli e Palermo (1.656 zone) e ridotto del 20%, il valore che sbaglia meno su una città lasciata fuori
     dalla stima: errore medio 21%, contro 32% con la stessa domanda ovunque. Per il prezzo il modello non regge il cambio di
     città, quindi senza annunci il prezzo resta uguale in tutte le zone. */
  const MODELLO = { notti: [-.33, .46, .06, -.33] }
  const RAGGIO = 1000, META = 250, STANZA = /private|hotel|camera/i

  const mezzo = (d, h) => Math.pow(.5, d / h)
  const med = v => { const o = Float64Array.from(v).sort(), n = o.length; return n ? (o[(n - 1) >> 1] + o[n >> 1]) / 2 : NaN }
  const somma = v => { let s = 0; for (const x of v) s += x; return s }

  // ───────────── livelli di zona dagli annunci: [{ lat, lon, tipo, ospiti, prezzo, recensioni }] di una sola città
  function livelli(annunci, centri) {
    const { Griglia } = A(), v = annunci.filter(a => a.prezzo >= 15 && a.prezzo <= 1000), chi = a => (STANZA.test(a.tipo) ? 'c' : 'a') + (a.ospiti ? Math.min(8, a.ospiti) : 0)
    const gruppi = new Map(), tipi = new Map()
    for (const a of v) { const k = chi(a); (gruppi.get(k) || gruppi.set(k, []).get(k)).push(a.prezzo); (tipi.get(k[0]) || tipi.set(k[0], []).get(k[0])).push(a.prezzo) }
    const rif = new Map([...gruppi].map(([k, x]) => [k, x.length >= 15 ? med(x) : med(tipi.get(k[0]))]))
    for (const a of v) a.scarto = Math.max(-1.2, Math.min(1.2, Math.log(a.prezzo / rif.get(chi(a)))))
    // notti da recensioni, metodo Inside Airbnb: metà degli ospiti recensisce, 3 notti a soggiorno, massimo 255 notti
    const attivi = annunci.filter(a => a.recensioni > 0); for (const a of attivi) a.notti = Math.min(255, a.recensioni * 6)
    const mediaNotti = somma(attivi.map(a => a.notti)) / attivi.length || 1
    const gp = new Griglia(v, 500), gn = new Griglia(attivi, 500)
    const zone = centri.map(c => {
      let n = 0, s = 0, m = 0, t = 0
      gp.vicini(c.lat, c.lon, RAGGIO, (i, d) => { const w = mezzo(d, META); n += w; s += w * v[i].scarto })
      gn.vicini(c.lat, c.lon, RAGGIO, (i, d) => { const w = mezzo(d, META); m += w; t += w * attivi[i].notti })
      return { annunci: n, livPrezzo: n >= 3 ? Math.exp(s / n) : null, livNotti: m >= 3 ? t / m / mediaNotti : null }
    })
    const camere = v.filter(a => STANZA.test(a.tipo)), perDue = camere.filter(a => a.ospiti === 2)
    return { zone, prezzoCamera: med((perDue.length >= 30 ? perDue : camere).map(a => a.prezzo)), occupazione: mediaNotti / 365, annunci: annunci.length }
  }

  // regressione pesata: restituisce i coefficienti e la quota di differenze spiegata
  function regressione(X, y, w) {
    const k = X[0].length, M = X[0].map(() => Array(k + 1).fill(0))
    X.forEach((x, r) => { for (let i = 0; i < k; i++) { for (let j = 0; j < k; j++) M[i][j] += w[r] * x[i] * x[j]; M[i][k] += w[r] * x[i] * y[r] } })
    for (let i = 1; i < k; i++) M[i][i] += 1e-6 * M[0][0]                  // una variabile assente (tutta a zero) riceve peso zero
    for (let i = 0; i < k; i++) {
      let p = i; for (let j = i + 1; j < k; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j
      const t = M[i]; M[i] = M[p]; M[p] = t
      for (let j = 0; j < k; j++) if (j !== i) { const f = M[j][i] / M[i][i]; for (let q = i; q <= k; q++) M[j][q] -= f * M[i][q] }
    }
    const b = M.map((r, i) => r[k] / r[i]), sw = somma(w), m = y.reduce((s, v, i) => s + v * w[i], 0) / sw
    let e = 0, t = 0; X.forEach((x, r) => { e += w[r] * (y[r] - prodotto(b, x)) ** 2; t += w[r] * (y[r] - m) ** 2 })
    return { b, r2: t ? Math.max(0, 1 - e / t) : 0 }
  }
  const prodotto = (b, x) => { let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * x[i]; return s }

  // ───────────── analisi
  function analizza(D, scelte = {}) {
    const P = { ...PARAMETRI, ...scelte }, { Griglia, metri } = A()
    const citta = D.citta.map(c => {
      const mp = somma(c.mesi.map(m => m.prezzo)) / 12
      return { ...c, zone: [], fatt: c.mesi.map(m => mp ? m.prezzo / mp : 1), occ: c.mesi.map(m => m.occ) }
    }), perNome = new Map(citta.map(c => [c.nome, c]))
    const ga = new Griglia(D.attrazioni, 1500), gs = new Griglia(D.stazioni, 1500)

    for (const z0 of D.celle) {
      const c = perNome.get(z0.citta); if (!c || z0.ab / (c.componenti || 2.21) < P.famiglieMin) continue
      let a = 0; ga.vicini(z0.lat, z0.lon, 3000, (i, d) => { a += (D.attrazioni[i].peso || 1) * mezzo(d, 500) })
      let s = null; gs.vicini(z0.lat, z0.lon, 3000, (i, d) => { if (!s || d < s.d) s = { nome: D.stazioni[i].nome, d } })
      c.zone.push({ ...z0, attr: a, staz: s })
    }
    // minuti dall'aeroporto: collegamento diretto, poi a piedi, in autobus oppure in metro o treno fino alla stazione vicina
    for (const c of citta) {
      const hub = D.arrivi.filter(a => a.citta === c.nome || !a.citta); if (!hub.length) continue
      for (const z of c.zone) {
        let m = Infinity
        for (const h of hub) { const d = metri(h.lat, h.lon, z.lat, z.lon); m = Math.min(m, h.minuti + d / PIEDI, h.minuti + 10 + d / 250) }
        gs.vicini(z.lat, z.lon, 1500, (i, d) => { const s = D.stazioni[i]; for (const h of hub) m = Math.min(m, h.minuti + 8 + metri(h.lat, h.lon, s.lat, s.lon) / 450 + d / PIEDI) })
        z.aeroporto = Math.round(m)
      }
    }
    for (const c of citta) {
      const maxA = c.zone.reduce((m, z) => Math.max(m, z.attr), 0) || 1, conAnnunci = c.zone.some(z => z.annunci > 0)
      const mq = c.zone.map(z => z.affitto).filter(x => x > 0); c.affittoMedio = c.affittoMedio || (mq.length ? somma(mq) / mq.length : 0)
      // variabili della stima: attrazioni, stazione, ore dall'aeroporto rispetto alla media della città
      const peso = z => conAnnunci ? z.annunci || 0 : z.attr, voli = c.zone.filter(z => z.aeroporto != null), sp = somma(voli.map(peso))
      const media = voli.length ? (sp ? somma(voli.map(z => peso(z) * z.aeroporto)) / sp : somma(voli.map(z => z.aeroporto)) / voli.length) : 0
      const x3 = z => [1, Math.sqrt(z.attr / maxA), z.staz ? mezzo(z.staz.d, 750) : 0], x4 = z => [...x3(z), z.aeroporto != null ? (z.aeroporto - media) / 60 : 0]
      const note = c.zone.filter(z => z.annunci >= 10 && z.livPrezzo > 0 && z.livNotti > 0), w = note.map(z => Math.min(60, z.annunci))
      let stimaP = () => 0, stimaN = z => prodotto(MODELLO.notti, x4(z)); c.spiega = null
      if (note.length >= 40) {
        const p = regressione(note.map(x3), note.map(z => Math.log(z.livPrezzo)), w), q = regressione(note.map(x4), note.map(z => Math.log(z.livNotti)), w)
        stimaP = z => p.r2 * prodotto(p.b, x3(z)); stimaN = z => prodotto(q.b, x4(z)); c.spiega = { prezzo: p.r2, notti: q.r2 }      // la stima del prezzo conta per quanto spiega
      }
      for (const z of c.zone) {
        z.attrazione = z.attr / maxA * 100
        const n = z.annunci || 0, misto = (oss, s) => Math.exp(oss > 0 ? (n * Math.log(oss) + P.fiducia * s) / (n + P.fiducia) : s)
        z.livP = misto(z.livPrezzo, stimaP(z)); z.livN = misto(z.livNotti, stimaN(z))
        z.mesi = c.occ.map((o, m) => { const occ = Math.min(.95, Math.max(.02, o * z.livN * P.gestione)), p = c.prezzoCamera * z.livP * c.fatt[m], notti = GIORNI[m] * occ; return { occ, prezzo: p, notti, ricavo: notti * p } })
        z.notti = somma(z.mesi.map(m => m.notti)); z.ricavo = somma(z.mesi.map(m => m.ricavo)); z.prezzo = z.ricavo / z.notti; z.occ = z.notti / 365
        z.mqAffitto = z.affitto || c.affittoMedio
        z.commissioni = z.ricavo * P.commissione; z.gestioneNotti = z.notti * P.costoNotte; z.canone = P.affitto ? z.mqAffitto * P.mq * 12 : 0
        z.margine = z.ricavo - z.commissioni - z.gestioneNotti - z.canone
        z.affidabile = n >= 25 ? 'alta' : n >= P.fiducia ? 'media' : 'bassa'
      }
      // classifica per margine, con una distanza minima tra le zone
      const libere = c.zone.filter(z => (!conAnnunci || z.annunci >= P.annunciMin) && (P.limiti || !z.vincolo)).sort((x, y) => y.margine - x.margine)
      c.scelte = []
      for (const z of libere) {
        if (c.scelte.length >= P.zone) break
        if (c.scelte.every(s => metri(s.lat, s.lon, z.lat, z.lon) >= P.distanza)) c.scelte.push(z)
      }
      c.scelte.forEach((z, i) => { z.n = i + 1 })
      c.occMedia = somma(c.occ.map((o, m) => o * GIORNI[m])) / 365
      c.abitanti = somma(D.celle.filter(x => x.citta === c.nome).map(x => x.ab))
      const r = c.occ.map((o, m) => o * c.fatt[m] * GIORNI[m]), alti = [...r].sort((x, y) => y - x); c.picco = r.indexOf(alti[0]); c.minimo = r.indexOf(alti[11]); c.stagione = alti[0] / alti[11]
    }

    // nomi, luoghi vicini, tempi
    const gq = new Griglia(D.quartieri, 1500)
    const descrivi = z => {
      if (z.nome) return z
      let q = null
      gq.vicini(z.lat, z.lon, 2500, (i, d) => { if (!q || d < q.d) q = { n: D.quartieri[i].nome, d } })
      const v = []; ga.vicini(z.lat, z.lon, 3000, (i, d) => v.push({ nome: D.attrazioni[i].nome, peso: D.attrazioni[i].peso || 1, min: Math.max(1, Math.round(d / PIEDI)) }))
      z.vicine = v.sort((x, y) => x.min - y.min).slice(0, 5)
      z.nome = q ? q.n : z.citta; z.vicino = z.vicine[0] && z.vicine[0].min <= 15 ? z.vicine[0].nome : ''
      z.minStazione = z.staz ? Math.max(1, Math.round(z.staz.d / PIEDI)) : null
      return z
    }
    for (const c of citta) c.scelte.forEach(descrivi)
    return { P, citta, zone: citta.flatMap(c => c.zone), descrivi }
  }

  // ───────────── conto economico dell'attività, per una zona
  function conto(z, P, extra = {}) {
    const prezzo = extra.prezzo > 0 ? extra.prezzo : z.prezzo, k = prezzo / z.prezzo, n = P.camere
    const ricavo = z.ricavo * k * n, notti = z.notti * n, commissioni = ricavo * P.commissione, servizi = notti * P.costoNotte, fissi = P.fissi * 12
    const canone = extra.canone >= 0 ? extra.canone * 12 : P.affitto ? z.mqAffitto * P.mq * n * 12 : 0
    const utile = ricavo - commissioni - servizi - fissi - canone, imposte = Math.max(0, utile) * P.imposte
    const perNotte = prezzo * (1 - P.commissione) - P.costoNotte
    return { ricavo, notti, commissioni, servizi, fissi, canone, utile, imposte, netto: utile - imposte, prezzo, pareggio: perNotte > 0 ? (fissi + canone) / perNotte / (365 * n) : null }
  }

  root.LumeBnb = { PARAMETRI, MODELLO, GIORNI, livelli, regressione, analizza, conto }
})(typeof window !== 'undefined' ? window : globalThis)

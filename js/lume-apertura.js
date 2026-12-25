/* Lume · Dove aprire un punto vendita
   Motore per chi non ha ancora clienti. È separato dal motore AntiChurn e non lo modifica.

   Per ogni esagono (H3 ris. 9, circa 0,11 km²) calcola quattro variabili:
     famiglie       famiglie del bacino, pesate per distanza
     conquistabili  famiglie del bacino × quota che il nuovo negozio può attirare, contando i concorrenti vicini
     passaggio      vie pedonali, negozi, fermate e poli di attrazione a pochi minuti a piedi
     parcheggi      posti auto a pochi minuti a piedi
   Punteggio = valore ÷ valore più alto × 100. Indice = media pesata dei punteggi.
   La classifica procede a turni: ogni zona scelta entra nella rete e il calcolo si ripete. */
;(function (root) {
  'use strict'
  const h3 = root.h3
  const MT = 111195, RAD = Math.PI / 180, RIS = 9, PADRE = 4

  const PARAMETRI = {
    raggio: 1500,      // metri: distanza massima da cui arriva una famiglia
    meta: 500,         // metri: distanza a cui l'interesse di una famiglia si dimezza
    metaPasso: 150,    // metri: lo stesso per passaggio e parcheggi
    vicinato: 500,     // metri: raggio di passaggio e parcheggi
    distanza: 1000,    // metri: distanza minima tra una nuova apertura e un proprio punto
    famiglieMin: 20,   // famiglie minime nell'esagono
    postiMax: 400,     // posti auto oltre i quali il vantaggio non cresce
    zone: 10,
    pesi: { famiglie: 1, conquistabili: 1, passaggio: 1, parcheggi: 1 },
  }
  const CHIAVI = ['famiglie', 'conquistabili', 'passaggio', 'parcheggi']
  const SEGNALI = ['vie', 'negozi', 'trasporti', 'poli']
  const PESO_STAZIONE = 10                     // una stazione vale 10 fermate dell'autobus

  const metri = (a, b, c, d) => Math.hypot((a - c) * MT, (b - d) * MT * Math.cos((a + c) / 2 * RAD))
  const somma = v => { let s = 0; for (const x of v) s += x; return s }
  const mediana = v => { const o = Float64Array.from(v).sort(); return o.length ? o[o.length >> 1] : 0 }

  // indice a griglia: trova i punti entro r metri senza confrontarli tutti
  class Griglia {
    constructor(punti, lato) {
      this.p = punti; this.l = lato / MT; this.m = new Map()
      punti.forEach((x, i) => {
        const k = Math.floor(x.lat / this.l) * 1e6 + Math.floor(x.lon / this.l)
        const c = this.m.get(k); c ? c.push(i) : this.m.set(k, [i])
      })
    }
    vicini(lat, lon, r, f) {
      const c = Math.cos(lat * RAD), dy = r / MT, dx = dy / c, l = this.l
      for (let a = Math.floor((lat - dy) / l); a <= Math.floor((lat + dy) / l); a++)
        for (let b = Math.floor((lon - dx) / l); b <= Math.floor((lon + dx) / l); b++) {
          const v = this.m.get(a * 1e6 + b); if (!v) continue
          for (const i of v) {
            const q = this.p[i], d = Math.hypot((q.lat - lat) * MT, (q.lon - lon) * MT * c)
            if (d <= r) f(i, d)
          }
        }
    }
  }

  // punti ogni 20 metri lungo una via
  function campiona(punti, passo = 20) {
    const out = []
    for (let i = 1; i < punti.length; i++) {
      const [a, b] = punti[i - 1], [c, d] = punti[i], L = metri(a, b, c, d), n = Math.max(1, Math.round(L / passo))
      for (let k = 0; k < n; k++) out.push({ lat: a + (c - a) * (k + .5) / n, lon: b + (d - b) * (k + .5) / n, m: L / n })
    }
    return out
  }

  function analizza(D, scelte = {}) {
    const P = { ...PARAMETRI, ...scelte, pesi: { ...PARAMETRI.pesi, ...(scelte.pesi || {}) } }
    const dim = (d, h) => Math.pow(0.5, d / h)
    const citta = D.citta.map(c => ({ ...c, zone: [] })), perNome = new Map(citta.map(c => [c.nome, c]))
    const C = D.celle.map(c => {
      let ct = perNome.get(c.citta)
      if (!ct) ct = citta.reduce((m, x) => { const d = metri(c.lat, c.lon, x.lat, x.lon); return !m || d < m.d ? { x, d } : m }, null).x
      return { ...c, dentro: perNome.has(c.citta), fam: c.ab / (ct.componenti || 2.21) }
    })
    const gc = new Griglia(C, P.raggio / 2)

    // concorrenti: pressione per cella, un conto separato per ogni categoria
    const cat = D.categorie.filter(c => c.peso > 0 && D.concorrenti.some(x => x.categoria === c.nome))
    const icat = new Map(cat.map((c, j) => [c.nome, j])), pc = cat.map(c => c.peso), sc = somma(pc)
    const press = cat.map(() => new Float64Array(C.length))
    for (const x of D.concorrenti) {
      const j = icat.get(x.categoria); if (j == null) continue
      gc.vicini(x.lat, x.lon, P.raggio, (i, d) => { press[j][i] += dim(d, P.meta) })
    }
    const reteBase = new Float64Array(C.length)
    for (const x of D.aperti) gc.vicini(x.lat, x.lon, P.raggio, (i, d) => { reteBase[i] += dim(d, P.meta) })

    // famiglie del bacino e parte conquistabile, dato l'insieme dei propri punti
    const bacino = (x, rete) => {
      let den = 0, num = 0
      gc.vicini(x.lat, x.lon, P.raggio, (i, d) => {
        const w = dim(d, P.meta), f = C[i].fam * w; if (!f) return
        den += f
        if (!sc) { num += f * w / (w + rete[i]); return }
        let q = 0
        for (let j = 0; j < pc.length; j++) q += pc[j] * w / (w + press[j][i] + rete[i])
        num += f * q / sc
      })
      return [den, num]
    }

    // passaggio e parcheggi
    const passi = D.vie.filter(v => v.pedonale).flatMap(v => campiona(v.punti).map(p => ({ ...p, m: p.m * (v.peso || 1) }))), gv = new Griglia(passi, P.vicinato)
    const gs = new Griglia(D.stazioni, P.vicinato), gp = new Griglia(D.poli, P.vicinato)
    const zone = []
    C.forEach((c, i) => {
      if (!c.dentro || c.fam < P.famiglieMin) return
      const s = { vie: 0, negozi: 0, trasporti: 0, poli: 0 }; let posti = 0
      gc.vicini(c.lat, c.lon, P.vicinato, (k, d) => {
        const w = dim(d, P.metaPasso)
        s.negozi += C[k].negozi * w; s.trasporti += C[k].fermate * w; posti += C[k].posti * w
      })
      gv.vicini(c.lat, c.lon, P.vicinato, (k, d) => { s.vie += passi[k].m * dim(d, P.metaPasso) })
      gs.vicini(c.lat, c.lon, P.vicinato, (k, d) => { s.trasporti += PESO_STAZIONE * (D.stazioni[k].peso || 1) * dim(d, P.metaPasso) })
      gp.vicini(c.lat, c.lon, P.vicinato, (k, d) => { s.poli += (D.poli[k].peso || 1) * dim(d, P.metaPasso) })
      const [den, num] = bacino(c, reteBase)
      zone.push({ i, z: c.z, lat: c.lat, lon: c.lon, citta: c.citta, famZona: c.fam, segnali: s, quota: den ? num / den : 0,
        v: { famiglie: den, conquistabili: num, passaggio: 0, parcheggi: Math.min(posti, P.postiMax) } })
    })

    // ogni segnale di passaggio si confronta con il suo massimo, poi si fa la media dei segnali presenti
    const maxS = {}, attivi = []
    for (const k of SEGNALI) { maxS[k] = zone.reduce((m, z) => Math.max(m, z.segnali[k]), 0); if (maxS[k] > 0) attivi.push(k) }
    for (const z of zone) z.v.passaggio = attivi.length ? somma(attivi.map(k => z.segnali[k] / maxS[k])) / attivi.length : 0
    const max = {}
    for (const k of CHIAVI) max[k] = zone.reduce((m, z) => Math.max(m, z.v[k]), 0)
    const presenti = CHIAVI.filter(k => max[k] > 0 && P.pesi[k] > 0), sp = somma(presenti.map(k => P.pesi[k]))

    const voto = (k, x) => max[k] > 0 ? Math.min(100, Math.round(x / max[k] * 1000) / 10) : null
    const indice = p => sp ? somma(presenti.map(k => p[k] * P.pesi[k])) / sp : 0
    for (const z of zone) {
      z.punti = {}; for (const k of CHIAVI) z.punti[k] = voto(k, z.v[k])
      z.indice = indice(z.punti)
      z.coperta = D.aperti.some(a => metri(z.lat, z.lon, a.lat, a.lon) < P.distanza)
      perNome.get(z.citta).zone.push(z)
    }

    for (const c of citta) {
      // domanda e concorrenza, divise dalle zone centrali della città
      c.medFam = mediana(c.zone.map(z => z.v.famiglie)); c.medQuota = mediana(c.zone.map(z => z.quota))
      for (const z of c.zone) z.classe = z.v.famiglie >= c.medFam ? (z.quota >= c.medQuota ? 'libero' : 'conteso') : (z.quota >= c.medQuota ? 'debole' : 'saturo')

      // classifica a turni
      const rete = Float64Array.from(reteBase), stato = new Map(c.zone.map(z => [z, { conquistabili: z.v.conquistabili, quota: z.quota, punti: z.punti, indice: z.indice }]))
      let libere = c.zone.filter(z => !z.coperta)
      c.scelte = []
      while (c.scelte.length < P.zone && libere.length) {
        let best = libere[0]; for (const z of libere) if (stato.get(z).indice > stato.get(best).indice) best = z
        const s = stato.get(best)
        c.scelte.push({ n: c.scelte.length + 1, zona: best, quota: s.quota, punti: s.punti, indice: s.indice, conquistabili: s.conquistabili,
          contributi: Object.fromEntries(CHIAVI.map(k => [k, presenti.includes(k) ? s.punti[k] * P.pesi[k] / sp : 0])) })
        gc.vicini(best.lat, best.lon, P.raggio, (i, d) => { rete[i] += dim(d, P.meta) })
        libere = libere.filter(z => metri(z.lat, z.lon, best.lat, best.lon) >= P.distanza)
        for (const z of libere) {
          if (metri(z.lat, z.lon, best.lat, best.lon) > 2 * P.raggio) continue
          const [den, num] = bacino(z, rete), punti = { ...z.punti, conquistabili: voto('conquistabili', num) }
          stato.set(z, { conquistabili: num, quota: den ? num / den : 0, punti, indice: indice(punti) })
        }
      }
      // sintesi del comune
      c.abitanti = 0; c.famiglie = 0
      for (const x of C) if (x.citta === c.nome) { c.abitanti += x.ab; c.famiglie += x.fam }
      c.cambi = c.famiglie * (c.tasso || 0)
      const inC = new Set(C.filter(x => x.citta === c.nome).map(x => x.z))
      c.concorrenti = D.concorrenti.filter(x => inC.has(h3.latLngToCell(x.lat, x.lon, RIS))).length
      c.aperti = D.aperti.filter(x => x.citta === c.nome).length
    }

    // nome della zona e concorrenti vicini, per scheda ed Excel
    const gq = new Griglia(D.quartieri, 1500), gk = new Griglia(D.concorrenti, 1500)
    const luoghi = [...D.vie.flatMap(v => campiona(v.punti, 80).map(p => ({ nome: v.nome, lat: p.lat, lon: p.lon, bonus: v.pedonale ? 150 : 0 }))),
      ...D.stazioni.map(s => ({ ...s, bonus: -60 })), ...D.poli.map(s => ({ ...s, bonus: -60 }))].filter(x => x.nome)
    const gl = new Griglia(luoghi, 700)
    const LATI = ['est', 'nord-est', 'nord', 'nord-ovest', 'ovest', 'sud-ovest', 'sud', 'sud-est']
    const lato = (z, c) => LATI[(Math.round(Math.atan2(z.lat - c.lat, (z.lon - c.lon) * Math.cos(z.lat * RAD)) / RAD / 45) + 8) % 8]
    // senza nomi di quartiere si parte dalla zona più abitata: "Rimini sud-est", a 2,1 km dal centro
    for (const c of citta) c.cuore = c.zone.reduce((m, z) => !m || z.v.famiglie > m.v.famiglie ? z : m, null)
    const descrivi = z => {
      if (z.nome) return z
      let q = null, l = null
      gq.vicini(z.lat, z.lon, 2500, (i, d) => { if (!q || d < q.d) q = { n: D.quartieri[i].nome, d, lat: D.quartieri[i].lat, lon: D.quartieri[i].lon } })
      gl.vicini(z.lat, z.lon, 700, (i, d) => { const e = d - luoghi[i].bonus; if (!l || e < l.e) l = { n: luoghi[i].nome, d, e } })
      z.nome = q ? q.n : z.citta; z.vicino = l ? l.n : ''; z.centro = q; z.nota = ''
      if (!q) { const k = perNome.get(z.citta).cuore, d = metri(z.lat, z.lon, k.lat, k.lon); z.nome += d < 500 ? ' centro' : ' ' + lato(z, k); if (d >= 500) z.nota = `a ${(d / 1000).toFixed(1).replace('.', ',')} km dal centro` }
      z.conc = D.categorie.map(c => ({ categoria: c.nome, entro500: 0, piuVicino: null, marchio: '' }))
      gk.vicini(z.lat, z.lon, 3000, (i, d) => {
        const r = z.conc.find(x => x.categoria === D.concorrenti[i].categoria); if (!r) return
        if (d <= 500) r.entro500++
        if (r.piuVicino == null || d < r.piuVicino) { r.piuVicino = d; r.marchio = D.concorrenti[i].marchio }
      })
      z.proprio = D.aperti.reduce((m, a) => { const d = metri(z.lat, z.lon, a.lat, a.lon); return !m || d < m.d ? { nome: a.nome, d } : m }, null)
      return z
    }
    for (const c of citta) {
      const v = c.scelte.map(s => descrivi(s.zona)), n = v.map(z => z.nome)
      v.forEach((z, i) => {
        if (!z.centro || n.filter(x => x === n[i]).length < 2) return
        z.nome += ' ' + lato(z, z.centro)
      })
    }
    return { P, citta, zone, max, maxS, segnali: attivi, presenti, descrivi, celle: C }
  }

  // ───────────── abitanti e confini già nella pagina (censimento 2021, tutta Italia)
  const dentroAnelli = (la, lo, anelli) => {
    let d = false
    for (const a of anelli) for (let i = 0, j = a.length - 1; i < a.length; j = i++)
      if ((a[i][0] > la) !== (a[j][0] > la) && lo < (a[j][1] - a[i][1]) * (la - a[i][0]) / (a[j][0] - a[i][0]) + a[i][1]) d = !d
    return d
  }
  const riquadro = (anelli, m = 0) => {
    let b = [90, 180, -90, -180]
    for (const a of anelli) for (const [x, y] of a) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]
    const dy = m / MT, dx = dy / Math.cos((b[0] + b[2]) / 2 * RAD)
    return [b[0] - dy, b[1] - dx, b[2] + dy, b[3] + dx]
  }
  // leggi(percorso) → JSON oppure null se il file non c'è
  async function abitanti(comuni, leggi, margine = PARAMETRI.raggio) {
    const celle = new Map(), citta = []
    for (const c of comuni) {
      const noti = await leggi('dati/popolazione/indice.json')
      const conf = await leggi(`dati/comuni/confini/${c.cod.slice(0, 3)}.json`), anelli = conf && conf[c.cod]
      if (!anelli) throw new Error(`Confini di ${c.nome} non trovati.`)
      const b = riquadro(anelli, margine), padri = new Set()
      for (let la = b[0]; ; la = Math.min(la + .05, b[2])) {
        for (let lo = b[1]; ; lo = Math.min(lo + .05, b[3])) { padri.add(h3.latLngToCell(la, lo, PADRE)); if (lo >= b[3]) break }
        if (la >= b[2]) break
      }
      const [y0, x0, y1, x1] = riquadro(anelli)
      citta.push({ ...c, confine: anelli, lat: (y0 + y1) / 2, lon: (x0 + x1) / 2 })
      const bordo = new Griglia(anelli.flatMap(a => campiona([...a, a[0]], 300)), margine)
      for (const p of padri) {
        if (noti && !noti.includes(p)) continue            // solo mare
        const f = await leggi(`dati/popolazione/${p}.json`); if (!f) continue
        let k = 0
        f.p.forEach((q, i) => {
          k = i ? k + q : q
          const z = h3.childPosToCell(k, p, RIS), [la, lo] = h3.cellToLatLng(z)
          if (la < b[0] || la > b[2] || lo < b[1] || lo > b[3]) return
          const dentro = dentroAnelli(la, lo, anelli)
          if (!dentro) { let v = false; bordo.vicini(la, lo, margine, () => { v = true }); if (!v) return }
          const gia = celle.get(z)
          if (!gia) celle.set(z, { z, citta: dentro ? c.nome : '', lat: la, lon: lo, ab: f.n[i], negozi: 0, fermate: 0, posti: 0 })
          else if (dentro) gia.citta = c.nome
        })
      }
    }
    return { citta, celle: [...celle.values()] }
  }

  root.LumeApertura = { PARAMETRI, CHIAVI, SEGNALI, analizza, abitanti, Griglia, campiona, metri, riquadro, dentroAnelli, RIS }
})(typeof window !== 'undefined' ? window : globalThis)

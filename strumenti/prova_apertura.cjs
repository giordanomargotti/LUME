/* Controlli del motore "Dove aprire un punto vendita".
   Uso: npm i h3-js@4.1.0 xlsx@0.18.5 && node strumenti/prova_apertura.cjs */
const fs = require('fs'), path = require('path'), RADICE = path.join(__dirname, '..')
globalThis.h3 = require('h3-js'); const XLSX = require('xlsx')
require('../js/lume-apertura.js'); const A = globalThis.LumeApertura
let falliti = 0
const ok = (nome, c, x = '') => { if (!c) falliti++; console.log(c ? 'ok ' : 'NO ', nome, x) }
const vicino = (a, b, t = 1e-6) => Math.abs(a - b) <= t * Math.max(1, Math.abs(b))
const leggi = async p => { const f = path.join(RADICE, p); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : null }
const terra = (a, b) => h3.greatCircleDistance([a.lat, a.lon], [b.lat, b.lon], 'm')

// ── caso piccolo, con risultato noto
const z0 = h3.latLngToCell(41.9, 12.5, 9), cella = (z, ab, x = {}) => { const [lat, lon] = h3.cellToLatLng(z); return { z, citta: 'X', lat, lon, ab, negozi: 0, fermate: 0, posti: 0, ...x } }
const base = { citta: [{ nome: 'X', componenti: 2, lat: 41.9, lon: 12.5 }], categorie: [{ nome: 'a', peso: 1 }, { nome: 'b', peso: 1 }], concorrenti: [], aperti: [], vie: [], stazioni: [], poli: [], quartieri: [] }
const c0 = cella(z0, 200), qui = { lat: c0.lat, lon: c0.lon }
let r = A.analizza({ ...base, celle: [c0] }).zone[0]
ok('200 abitanti ÷ 2 = 100 famiglie, senza concorrenti quota 100%', vicino(r.v.famiglie, 100) && vicino(r.quota, 1))
r = A.analizza({ ...base, celle: [c0], concorrenti: [{ ...qui, categoria: 'a', marchio: 'A' }] }).zone[0]
ok('un concorrente alla stessa distanza: quota 50%', vicino(r.quota, .5), r.quota)
r = A.analizza({ ...base, celle: [c0], concorrenti: [{ ...qui, categoria: 'a', marchio: 'A' }, { ...qui, categoria: 'b', marchio: 'B' }, { ...qui, categoria: 'b', marchio: 'C' }] }).zone[0]
ok('una categoria a 1/2 e una a 1/3: media 41,7%', vicino(r.quota, (1 / 2 + 1 / 3) / 2), r.quota)
const anello = h3.gridRingUnsafe(z0, 1).map(z => cella(z, 200)), d1 = terra(c0, anello[0])
r = A.analizza({ ...base, celle: [c0, anello[0]] }, { famiglieMin: 1 }).zone.find(z => z.z === z0)
ok('famiglie a distanza d valgono ½^(d ÷ 500)', vicino(r.v.famiglie, 100 + 100 * Math.pow(.5, d1 / 500), 2e-3), r.v.famiglie.toFixed(2))

;(async () => {
  // ── file di prova
  const wb = XLSX.read(fs.readFileSync(path.join(RADICE, 'dati/lume_apertura_facileit.xlsx')), { type: 'buffer', dense: true }), F = {}
  for (const n of wb.SheetNames) F[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: null }).map(o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.split('(')[0].trim(), v])))
  const citta = []
  for (const c of F.Citta) { const a = (await leggi(`dati/comuni/confini/${c.codice_istat.slice(0, 3)}.json`))[c.codice_istat], b = A.riquadro(a); citta.push({ nome: c.comune, cod: c.codice_istat, componenti: c.componenti_famiglia, tasso: c.tasso_cambio_fornitore, confine: a, lat: (b[0] + b[2]) / 2, lon: (b[1] + b[3]) / 2 }) }
  const luogo = f => ({ nome: f.nome, tipo: f.tipo, lat: f.lat, lon: f.lon, peso: f.intensita || 1 })
  const D = { citta, categorie: F.Categorie.map(c => ({ nome: c.categoria, peso: c.peso })), concorrenti: F.Concorrenti, aperti: F.Punti_aperti.map(p => ({ ...p, citta: p.comune })), quartieri: F.Quartieri,
    celle: F.Zone.map(z => { const [lat, lon] = h3.cellToLatLng(z.zona_h3); return { z: z.zona_h3, citta: z.comune || '', lat, lon, ab: z.abitanti, negozi: z.negozi, fermate: z.fermate, posti: z.posti_auto } }),
    vie: F.Flussi.filter(f => f.percorso).map(f => ({ nome: f.nome, pedonale: f.tipo === 'via pedonale', punti: f.percorso.split(';').map(p => p.trim().split(' ').map(Number)) })),
    stazioni: F.Flussi.filter(f => f.tipo === 'stazione').map(luogo), poli: F.Flussi.filter(f => !f.percorso && f.tipo !== 'stazione').map(luogo) }
  const R = A.analizza(D), K = A.CHIAVI
  ok('punteggi tra 0 e 100', R.zone.every(z => K.every(k => z.punti[k] >= 0 && z.punti[k] <= 100)))
  ok('la zona migliore di ogni variabile ha 100', K.every(k => Math.max(...R.zone.map(z => z.punti[k])) === 100))
  ok('i contributi sommano all\'indice', R.citta.every(c => c.scelte.every(s => vicino(K.reduce((t, k) => t + s.contributi[k], 0), s.indice))))
  ok('distanza minima tra le aperture e dai punti aperti', R.citta.every(c => c.scelte.every((s, i) => c.scelte.every((t, j) => i === j || terra(s.zona, t.zona) > 985) && D.aperti.every(a => terra(s.zona, a) > 985))))
  ok('indici in ordine decrescente', R.citta.every(c => c.scelte.every((s, i) => !i || s.indice <= c.scelte[i - 1].indice + 1e-9)))

  // ricalcolo senza indici spaziali e con distanze sulla sfera
  let scarto = 0
  for (const c of R.citta) for (const s of [c.scelte[0], ...c.zone.filter((_, i) => i % 97 === 0).slice(0, 12).map(z => ({ zona: z }))]) {
    const x = s.zona; let den = 0, n = 0
    for (const q of D.celle) {
      const d = terra(x, q); if (d > 1500) continue
      const comp = (citta.find(k => k.nome === q.citta) || c).componenti, w = Math.pow(.5, d / 500), f = q.ab / comp * w; let sh = 0
      const rete = D.aperti.reduce((t, a) => { const e = terra(a, q); return e <= 1500 ? t + Math.pow(.5, e / 500) : t }, 0)
      for (const k of D.categorie) { let p = 0; for (const o of D.concorrenti) if (o.categoria === k.nome) { const e = Math.abs(o.lat - q.lat) > .02 ? 1e9 : terra(o, q); if (e <= 1500) p += Math.pow(.5, e / 500) } sh += w / (w + p + rete) / D.categorie.length }
      den += f; n += f * sh
    }
    scarto = Math.max(scarto, Math.abs(den / x.v.famiglie - 1), Math.abs(n / x.v.conquistabili - 1))
  }
  ok('ricalcolo diretto di 39 zone: scarto sotto l\'1%', scarto < .01, (scarto * 100).toFixed(2) + '%')

  // dopo ogni apertura le zone vicine perdono quota; il secondo turno coincide con il calcolo rifatto da zero
  const c = R.citta[2], p1 = c.scelte[0].zona, R2 = A.analizza({ ...D, aperti: [...D.aperti, { nome: 'nuovo', lat: p1.lat, lon: p1.lon, citta: c.nome }] })
  const prima = new Map(R.zone.map(z => [z.z, z.quota]))
  ok('nessuna zona guadagna quota dopo un\'apertura', R2.zone.every(z => z.quota <= prima.get(z.z) + 1e-12), `${R2.zone.filter(z => z.quota < prima.get(z.z) - 1e-9).length} zone la riducono`)
  const s2 = c.scelte[1], z2 = R2.zone.find(z => z.z === s2.zona.z); ok('secondo turno uguale al calcolo da zero', vicino(z2.v.conquistabili, s2.conquistabili), `${z2.v.conquistabili.toFixed(1)} = ${s2.conquistabili.toFixed(1)}`)

  // abitanti del sito e del file, e totale ufficiale
  const B = await A.abitanti(citta, leggi), nel = new Map(D.celle.map(q => [q.z, q.ab])); let diversi = 0
  for (const q of B.celle) if (q.citta && nel.get(q.z) !== q.ab) diversi++
  ok('stessi abitanti nel file e nella pagina', diversi === 0, `${B.celle.filter(q => q.citta).length} esagoni`)
  const pa = B.celle.filter(q => q.citta === 'Palermo').reduce((t, q) => t + q.ab, 0); ok('Palermo entro l\'1% dai residenti ISTAT (632.499)', Math.abs(pa / 632499 - 1) < .01, pa)
  console.log(falliti ? `${falliti} controlli falliti` : 'tutti i controlli superati'); process.exit(falliti ? 1 : 0)
})()

/* Controlli del motore "Dove aprire un B&B".
   Uso: npm i h3-js@4.1.0 xlsx@0.18.5 && node strumenti/prova_bnb.cjs */
const fs = require('fs'), path = require('path'), RADICE = path.join(__dirname, '..')
globalThis.h3 = require('h3-js'); const XLSX = require('xlsx')
require('../js/lume-apertura.js'); require('../js/lume-bnb.js'); const B = globalThis.LumeBnb, A = globalThis.LumeApertura
let falliti = 0
const ok = (nome, c, x = '') => { if (!c) falliti++; console.log(c ? 'ok ' : 'NO ', nome, x) }
const vicino = (a, b, t = 1e-6) => Math.abs(a - b) <= t * Math.max(1, Math.abs(b)), somma = v => v.reduce((s, x) => s + x, 0)

// ── caso piccolo, con risultato noto: 100 euro, occupazione 50%, affitto 10 euro al m²
const z0 = h3.latLngToCell(41.9, 12.5, 9), cella = (z, x = {}) => { const [lat, lon] = h3.cellToLatLng(z); return { z, citta: 'X', lat, lon, ab: 500, annunci: 1e9, livPrezzo: 1, livNotti: 1, affitto: 10, ...x } }
const mesi = Array.from({ length: 12 }, () => ({ occ: .5, prezzo: 100 })), base = { citta: [{ nome: 'X', componenti: 2, prezzoCamera: 100, affittoMedio: 10, mesi }], attrazioni: [], stazioni: [], arrivi: [], quartieri: [] }
let R = B.analizza({ ...base, celle: [cella(z0)] }), z = R.zone[0]
ok('ricavo = 100 € × 182,5 notti', vicino(z.ricavo, 18250) && vicino(z.notti, 182.5))
ok('margine = 18.250 − 15% − 18 × 182,5 − 10 × 30 × 12', vicino(z.margine, 18250 * .85 - 18 * 182.5 - 3600), z.margine)
z = B.analizza({ ...base, celle: [cella(z0, { livPrezzo: 1.2, livNotti: .8 })] }).zone[0]
ok('livelli 1,2 e 0,8: 120 € e 146 notti', vicino(z.prezzo, 120, 1e-4) && vicino(z.notti, 146, 1e-4))
z = B.analizza({ ...base, celle: [cella(z0)] }, { affitto: false, gestione: 1.2 }).zone[0]
ok('immobile di proprietà e gestione +20%', z.canone === 0 && vicino(z.notti, 219))
z = B.analizza({ ...base, celle: [cella(z0, { livNotti: 9 })] }).zone[0]; ok('occupazione mai sopra il 95%', vicino(z.occ, .95))
z = B.analizza({ ...base, celle: [cella(z0, { annunci: 8, livPrezzo: 1.44, livNotti: 1 })] }).zone[0]
ok('8 annunci pesano quanto la stima: livello 1,44 → 1,20', vicino(z.livP, 1.2), z.livP.toFixed(3))
z = B.analizza({ ...base, celle: [cella(z0, { annunci: 0, livPrezzo: null, livNotti: null })] }).zone[0]; ok('senza annunci il prezzo è quello medio della città', vicino(z.livP, 1))

// ── livelli dagli annunci
const lontana = h3.gridDisk(z0, 9).find(x => h3.gridDistance(z0, x) === 9), ann = [z0, lontana].flatMap((c, i) => { const [lat, lon] = h3.cellToLatLng(c); return Array.from({ length: 40 }, () => ({ lat, lon, tipo: 'Private room', ospiti: 2, prezzo: i ? 160 : 80, recensioni: i ? 30 : 10 })) })
let L = B.livelli(ann, [z0, lontana].map(c => cella(c)))
ok('zona con prezzi doppi: livello doppio', vicino(L.zone[1].livPrezzo / L.zone[0].livPrezzo, 2), L.zone.map(q => q.livPrezzo.toFixed(2)).join(' e '))
ok('zona con recensioni triple: domanda tripla', vicino(L.zone[1].livNotti / L.zone[0].livNotti, 3)); ok('occupazione media dalle recensioni: 6 notti ciascuna', vicino(L.occupazione, (60 + 180) / 2 / 365))
L = B.livelli([...ann.slice(0, 40), ...ann.slice(0, 40).map(a => ({ ...a, tipo: 'Entire home/apt', ospiti: 4, prezzo: 200 }))], [cella(z0)]); ok('camere e case si confrontano con annunci dello stesso tipo', vicino(L.zone[0].livPrezzo, 1))

// ── regressione: ritrova coefficienti noti
let s = 7; const caso = () => (s = s * 16807 % 2147483647) / 2147483647
const X = Array.from({ length: 200 }, () => [1, caso(), caso(), 0]), r = B.regressione(X, X.map(x => .3 + 2 * x[1] - .5 * x[2]), X.map(() => 1 + caso()))
ok('regressione esatta, variabile assente a zero', vicino(r.b[0], .3, 1e-4) && vicino(r.b[1], 2, 1e-4) && vicino(r.b[2], -.5, 1e-4) && Math.abs(r.b[3]) < 1e-9 && r.r2 > .9999, r.b.map(v => v.toFixed(3)).join(' '))

// ── file di prova
const wb = XLSX.read(fs.readFileSync(path.join(RADICE, 'dati/lume_bnb_prova.xlsx')), { type: 'buffer', dense: true }), F = {}
for (const n of wb.SheetNames) F[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: null }).map(o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.split('(')[0].trim(), v])))
const luogo = q => ({ nome: q.nome, citta: q.comune, lat: q.lat, lon: q.lon })
const D = { citta: F.Citta.map(c => ({ nome: c.comune, componenti: c.componenti_famiglia, prezzoCamera: c.prezzo_camera, affittoMedio: c.affitto_medio, mesi: F.Stagionalita.filter(m => m.comune === c.comune).map(m => ({ occ: m.occupazione, prezzo: m.prezzo_medio })) })),
  celle: F.Zone.map(q => { const [lat, lon] = h3.cellToLatLng(q.zona_h3); return { z: q.zona_h3, citta: q.comune, lat, lon, ab: q.abitanti, annunci: q.annunci_vicini || 0, livPrezzo: q.livello_prezzo, livNotti: q.livello_notti, affitto: q.affitto_mq, vincolo: q.limite_comunale } }),
  attrazioni: F.Attrazioni.map(q => ({ ...luogo(q), peso: q.richiamo })), stazioni: F.Arrivi.filter(q => q.tipo === 'stazione').map(luogo), arrivi: F.Arrivi.filter(q => q.tipo === 'aeroporto').map(q => ({ ...luogo(q), minuti: q.minuti })), quartieri: F.Quartieri.map(luogo) }
R = B.analizza(D); const T = R.zone, P = R.P
ok('ogni zona ha un margine', T.length > 5000 && T.every(q => isFinite(q.margine) && q.notti > 0 && q.occ <= .95), `${T.length} zone`)
ok('ricavo = somma dei 12 mesi, margine = ricavo − costi', T.every(q => vicino(q.ricavo, somma(q.mesi.map(m => m.prezzo * m.notti)), 1e-9) && vicino(q.margine, q.ricavo * (1 - P.commissione) - q.notti * P.costoNotte - q.mqAffitto * P.mq * 12, 1e-9)))
ok('classifica decrescente, zone ad almeno 1 km, con annunci vicini', R.citta.every(c => c.scelte.length === 10 && c.scelte.every((q, i) => (!i || q.margine <= c.scelte[i - 1].margine) && q.annunci >= P.annunciMin && c.scelte.slice(0, i).every(w => A.metri(w.lat, w.lon, q.lat, q.lon) >= P.distanza))))
ok('la prima zona ha il margine più alto tra quelle con annunci', R.citta.every(c => c.scelte[0].margine === Math.max(...c.zone.filter(q => q.annunci >= P.annunciMin).map(q => q.margine))), R.citta.map(c => `${c.nome}: ${c.scelte[0].nome} ${Math.round(c.scelte[0].margine)} €`).join(', '))
ok('senza aree con limiti', B.analizza(D, { limiti: false }).citta.every(c => c.scelte.every(q => !q.vincolo)))
const affitti = c => { const v = D.celle.filter(q => q.citta === c.nome), n = somma(v.map(q => q.ab)); return somma(v.map(q => q.ab * q.affitto)) / n }
ok('affitto medio pesato sugli abitanti uguale a quello di idealista', D.citta.every(c => Math.abs(affitti(c) - c.affittoMedio) < .05), D.citta.map(c => affitti(c).toFixed(2)).join(' '))

// ── conto economico
const q = R.citta[0].scelte[0], k = B.conto(q, P)
ok('conto: utile per 3 camere = 3 margini − costi fissi', vicino(k.utile, 3 * q.margine - 12 * P.fissi)); ok('netto = utile − 23%', vicino(k.netto, k.utile * .77))
const fermo = B.conto({ ...q, notti: k.pareggio * 365, ricavo: k.pareggio * 365 * q.prezzo }, P); ok('all\'occupazione minima l\'utile è zero', Math.abs(fermo.utile) < .01, `${(k.pareggio * 100).toFixed(1)}%`)
console.log(falliti ? `${falliti} controlli falliti` : 'tutti i controlli superati'); process.exit(falliti ? 1 : 0)

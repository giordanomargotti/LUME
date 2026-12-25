/* Secondo passo dei dati B&B: prezzo e domanda medi per esagono, con lo stesso motore della pagina.
   Uso: npm i h3-js@4.1.0 && node strumenti/livelli_bnb.cjs /tmp/bnb   (legge annunci.csv, scrive livelli.json) */
const fs = require('fs'), path = require('path'), RADICE = path.join(__dirname, '..'), LAVORO = process.argv[2] || '/tmp/bnb'
globalThis.h3 = require('h3-js'); require('../js/lume-apertura.js'); require('../js/lume-bnb.js')
const leggi = async p => { const f = path.join(RADICE, p); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : null }
const righe = fs.readFileSync(LAVORO + '/annunci.csv', 'utf8').trim().split('\n').slice(1).map(r => { const [citta, lat, lon, tipo, osp, prezzo, rec] = r.split(','); return { citta, lat: +lat, lon: +lon, tipo, ospiti: +osp || 0, prezzo: +prezzo || 0, recensioni: +rec || 0 } })
;(async () => {
  const out = {}, d = (v, n) => v == null ? null : +v.toFixed(n)
  for (const [nome, cod] of [['Palermo', '082053'], ['Roma', '058091'], ['Napoli', '063049']]) {
    const celle = (await LumeApertura.abitanti([{ nome, cod }], leggi)).celle.filter(c => c.citta === nome), r = LumeBnb.livelli(righe.filter(x => x.citta === nome), celle)
    out[nome] = { prezzoCamera: r.prezzoCamera, occupazione: r.occupazione, annunci: r.annunci, celle: celle.map((c, i) => ({ z: c.z, ab: c.ab, n: d(r.zone[i].annunci, 1), p: d(r.zone[i].livPrezzo, 3), o: d(r.zone[i].livNotti, 3) })) }
    console.log(nome, r.annunci, 'annunci, camera per due', r.prezzoCamera, 'euro, zone con almeno 5 annunci vicini', r.zone.filter(z => z.annunci >= 5).length, 'su', celle.length)
  }
  fs.writeFileSync(LAVORO + '/livelli.json', JSON.stringify(out))
})()

/* Lume · concorrenti e flussi reali da OpenStreetMap
   La ricerca parte dal browser di chi usa la pagina, quando preme il pulsante.
   Al servizio arrivano solo il riquadro del comune e i tipi di attività da cercare. */
;(function (root) {
  'use strict'
  const SERVIZIO = 'https://overpass.private.coffee/api/interpreter'   // Overpass gestito da Private.coffee
  const GIORNI = 30, PAUSA = 1500, ATTESA = 200                        // cache, pausa tra le richieste (ms), attesa massima (s)
  const A = () => root.LumeApertura, h3 = () => root.h3

  // settori pronti: [categoria, tag OSM, marchi, filtro]
  const SETTORI = {
    'Luce, gas, assicurazioni e telefonia': [
      ['Luce e gas', 'office=energy_supplier; shop=energy', 'Enel, Plenitude, Eni gas e luce, A2A, Edison, Iren, Hera Comm, Acea, Sorgenia, E.ON, Engie, Illumia, Optima, Estra, AMG Gas', 'tag o marchi'],
      ['Banche', 'amenity=bank; amenity=post_office', '', 'tag'],
      ['Assicurazioni', 'office=insurance; shop=insurance', '', 'tag'],
      ['Telco con luce e gas', 'shop=mobile_phone; shop=telecommunication; office=telecommunication', 'TIM, WINDTRE, Wind, Fastweb, Vodafone', 'tag e marchi']],
    'Bar e ristorazione': [['Bar', 'amenity=bar; amenity=cafe', '', 'tag'], ['Ristoranti', 'amenity=restaurant', '', 'tag'], ['Pizza al taglio e fast food', 'amenity=fast_food', '', 'tag'], ['Gelaterie e pasticcerie', 'amenity=ice_cream; shop=pastry; shop=confectionery', '', 'tag']],
    'Alimentari': [['Supermercati', 'shop=supermarket', '', 'tag'], ['Minimarket', 'shop=convenience', '', 'tag'], ['Negozi specializzati', 'shop=bakery; shop=butcher; shop=greengrocer; shop=deli', '', 'tag']],
    'Abbigliamento': [['Abbigliamento', 'shop=clothes; shop=boutique', '', 'tag'], ['Scarpe e accessori', 'shop=shoes; shop=bag', '', 'tag'], ['Grandi magazzini', 'shop=department_store', '', 'tag']],
    'Bellezza e palestre': [['Parrucchieri', 'shop=hairdresser', '', 'tag'], ['Estetica', 'shop=beauty', '', 'tag'], ['Palestre', 'leisure=fitness_centre; leisure=sports_centre', '', 'tag']],
    'Farmacia e salute': [['Farmacie', 'amenity=pharmacy', '', 'tag'], ['Parafarmacie ed erboristerie', 'shop=chemist; shop=herbalist', '', 'tag'], ['Ottici', 'shop=optician', '', 'tag']],
  }
  const categoria = (nome, tag, marchi, filtro, peso = 1) => ({
    nome, peso, filtro: filtro || 'tag', testoTag: tag || '', testoMarchi: marchi || '',
    tag: String(tag || '').split(';').map(x => x.split('=').map(y => y.trim())).filter(x => x.length === 2 && /^[\w:]+$/.test(x[0]) && /^[\w:.-]+$/.test(x[1])),
    marchi: String(marchi || '').split(',').map(x => x.trim()).filter(Boolean) })
  const settore = n => SETTORI[n].map(c => categoria(...c))

  // "E.ON" → E.ON con il punto che vale un carattere qualsiasi; niente virgolette o barre nella richiesta
  const pulisci = s => s.replace(/[^\p{L}\p{N} ]/gu, '.')
  const parola = v => `(^|[^a-z])(${v.map(pulisci).join('|')})([^a-z]|$)`

  function domande(comune, categorie, progetto) {
    const b = A().riquadro(comune.confine, A().PARAMETRI.raggio).map(x => x.toFixed(4)).join(','), righe = []
    for (const c of categorie) {
      for (const [k, v] of c.tag) righe.push(`nwr["${k}"="${v}"];`)
      if (c.filtro === 'tag o marchi' && c.marchi.length) for (const k of ['shop', 'office']) righe.push(`nwr["${k}"]["name"~"${parola(c.marchi)}",i];`)
    }
    if (progetto) for (const k of ['shop', 'office']) righe.push(`nwr["${k}"]["name"~"${pulisci(progetto)}",i];`)
    return [
      { tipo: 'concorrenti', testo: 'concorrenti', q: `[out:json][timeout:${ATTESA - 20}][bbox:${b}];(${righe.join('')});out center;` },
      { tipo: 'luoghi', testo: 'vie pedonali, stazioni e poli', q: `[out:json][timeout:${ATTESA - 20}][bbox:${b}];way["highway"="pedestrian"];out geom;(nwr["railway"~"^(station|halt)$"];node["station"="subway"];nwr["amenity"~"^(university|hospital|marketplace)$"];nwr["shop"="mall"];node["place"~"^(suburb|quarter|neighbourhood)$"];);out center;` },
      { tipo: 'conteggi', testo: 'negozi, fermate e parcheggi', q: `[out:csv(::lat,::lon,"shop","amenity","highway","railway","capacity","parking",::count,"total";false;"|")][timeout:${ATTESA - 20}][bbox:${b}];(nwr["shop"];nwr["amenity"~"^(bar|cafe|restaurant|fast_food|ice_cream|pharmacy)$"];node["highway"="bus_stop"];node["railway"="tram_stop"];nwr["amenity"="parking"]["access"!~"^(private|no)$"];)->.a;.a out count;.a out center;` },
    ]
  }

  // controlla che la risposta sia completa
  function apri(tipo, testo) {
    if (tipo !== 'conteggi') {
      let j; try { j = JSON.parse(testo) } catch { throw new Error('risposta non leggibile') }
      if (j.remark && /error|timed out|memory/i.test(j.remark)) throw new Error('risposta incompleta')
      return j.elements || []
    }
    if (/^\s*</.test(testo)) throw new Error('risposta non leggibile')
    const r = testo.split('\n').filter(x => x.includes('|')).map(x => x.split('|'))
    // la prima riga, senza coordinate, dice quanti elementi aspettarsi (campo ::count o total, secondo la versione del servizio)
    const conto = r.find(c => !c[0] && (c[8] || c[9])), righe = r.filter(c => c[0] && c[1]), attesi = conto ? parseInt(conto[8] || conto[9], 10) : NaN
    if (attesi > righe.length || (!righe.length && attesi !== 0)) throw new Error('risposta incompleta')
    return righe.map(c => ({ lat: +c[0], lon: +c[1], shop: c[2], amenity: c[3], highway: c[4], railway: c[5], capacity: c[6], parking: c[7] })).filter(x => x.lat && x.lon)
  }

  const POSTI = { 'multi-storey': 150, underground: 100, rooftop: 60, surface: 40, street_side: 10, lane: 10 }
  const posti = x => { const n = parseInt(x.capacity, 10); return n > 0 && n < 10000 ? n : POSTI[x.parking] || 30 }

  // risposte: [{ comune, tipo, dati }]  →  sostituisce concorrenti e flussi in D
  function unisci(D, risposte, progetto) {
    const { metri, dentroAnelli, RIS } = A(), H = h3()
    const N = { ...D, concorrenti: [], aperti: [...D.aperti], vie: [], stazioni: [], poli: [], quartieri: [] }
    const celle = new Map(D.celle.map(c => [c.z, { ...c, negozi: 0, fermate: 0, posti: 0 }]))
    const dove = (la, lo) => (D.citta.find(c => dentroAnelli(la, lo, c.confine)) || { nome: '' }).nome
    const cella = (la, lo) => {
      const z = H.latLngToCell(la, lo, RIS); let c = celle.get(z)
      if (!c) { const [a, b] = H.cellToLatLng(z); c = { z, citta: dove(a, b), lat: a, lon: b, ab: 0, negozi: 0, fermate: 0, posti: 0 }; celle.set(z, c) }
      return c
    }
    const visti = new Set(), nuovo = e => { const k = e.type + e.id; if (visti.has(k)) return false; visti.add(k); return true }
    const lontano = (v, p, m, uguale) => !v.some(x => (!uguale || uguale(x)) && metri(x.lat, x.lon, p.lat, p.lon) < m)
    const cat = D.categorie.map(c => ({ c, re: c.marchi.length ? new RegExp(parola(c.marchi), 'i') : null })), mio = progetto ? new RegExp(pulisci(progetto), 'i') : null
    const contati = new Set()
    for (const { tipo, dati } of risposte) {
      if (tipo === 'conteggi') {
        for (const x of dati) {
          const k = `${x.lat}|${x.lon}|${x.shop}${x.amenity}${x.highway}${x.railway}`; if (contati.has(k)) continue; contati.add(k)
          const c = cella(x.lat, x.lon)
          if (x.amenity === 'parking') c.posti += posti(x)
          else if (x.highway === 'bus_stop' || x.railway === 'tram_stop') c.fermate++
          else c.negozi++
        }
        continue
      }
      for (const e of dati) {
        if (!nuovo(e)) continue
        const t = e.tags || {}, p = { lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon }, nome = t.name || ''
        if (tipo === 'concorrenti') {
          if (p.lat == null) continue
          const chi = [t.brand, nome, t.operator].filter(Boolean).join(' | ')
          if (mio && mio.test(chi)) { const a = { nome: nome || t.brand, citta: dove(p.lat, p.lon), ...p }; if (lontano(N.aperti, a, 300)) N.aperti.push(a); continue }
          const x = cat.find(({ c, re }) => {
            const tag = c.tag.some(([k, v]) => String(t[k] || '').split(';').map(s => s.trim()).includes(v)), marca = re ? re.test(chi) : false
            return c.filtro === 'tag o marchi' ? tag || ((t.shop || t.office) && marca) : c.filtro === 'tag e marchi' ? tag && marca : tag
          })
          if (x) N.concorrenti.push({ marchio: t.brand || nome || t.operator || 'senza nome', categoria: x.c.nome, citta: dove(p.lat, p.lon), ...p })
        } else if (e.geometry) {
          const g = e.geometry.filter(Boolean).map(q => [q.lat, q.lon])
          if (g.length > 1) N.vie.push({ nome, pedonale: true, punti: g, peso: t.area === 'yes' ? .5 : 1 })
        } else if (p.lat == null) continue
        else if (t.place) { if (nome) N.quartieri.push({ nome, ...p }) }
        else if (t.railway || t.station) { if (lontano(N.stazioni, p, 250, x => x.nome === nome) && lontano(N.stazioni, p, 60)) N.stazioni.push({ nome, peso: 1, ...p }) }
        else {
          const k = t.shop === 'mall' ? 'centro commerciale' : { university: 'università', hospital: 'ospedale', marketplace: 'mercato' }[t.amenity]
          if (k && lontano(N.poli, p, 250, x => x.tipo === k)) N.poli.push({ nome, tipo: k, peso: 1, ...p })
        }
      }
    }
    N.celle = [...celle.values()]; N.fonte = 'osm'
    return N
  }

  // ───────────── richieste: una alla volta, con copia nel browser per 30 giorni
  const chiave = q => { let h = 5381; for (let i = 0; i < q.length; i++) h = (h * 33 ^ q.charCodeAt(i)) >>> 0; return `https://lume.locale/osm/${h.toString(36)}-${q.length}` }
  async function chiedi(q) {
    let copia = null
    try {
      copia = await caches.open('lume-osm'); const r = await copia.match(chiave(q))
      if (r && Date.now() - +r.headers.get('x-data') < GIORNI * 864e5) return { testo: await r.text(), copia: true }
    } catch { copia = null }
    const stop = new AbortController(), tm = setTimeout(() => stop.abort(), ATTESA * 1000)
    let r
    try { r = await fetch(SERVIZIO, { method: 'POST', body: new URLSearchParams({ data: q }), signal: stop.signal }) }
    catch (e) { throw new Error(e.name === 'AbortError' ? 'il servizio non ha risposto in tempo' : 'servizio non raggiungibile') }
    finally { clearTimeout(tm) }
    if (!r.ok) throw new Error(r.status === 429 || r.status === 504 ? 'il servizio è occupato, riprova tra qualche minuto' : `errore ${r.status} del servizio`)
    const testo = await r.text()
    return { testo, salva: async () => { try { await copia?.put(chiave(q), new Response(testo, { headers: { 'x-data': String(Date.now()) } })) } catch { /* senza copia si riscarica */ } } }
  }
  async function cerca(D, progetto, avanza) {
    const lista = D.citta.flatMap(c => domande(c, D.categorie, progetto).map(d => ({ ...d, comune: c.nome }))), risposte = []
    for (let i = 0; i < lista.length; i++) {
      const d = lista[i]; avanza(i, lista.length, `${d.comune}: ${d.testo}`)
      try {
        const r = await chiedi(d.q); risposte.push({ comune: d.comune, tipo: d.tipo, dati: apri(d.tipo, r.testo) }); await r.salva?.()
        if (!r.copia && i < lista.length - 1) await new Promise(f => setTimeout(f, PAUSA))
      } catch (e) { throw new Error(`${d.comune}, ${d.testo}: ${e.message}.`) }
    }
    return unisci(D, risposte, progetto)
  }

  // ───────────── B&B: attrazioni, spiagge, stazioni, strutture ricettive e quartieri, una richiesta per comune
  function domandaTurismo(comune) {
    const b = A().riquadro(comune.confine, 1000).map(x => x.toFixed(4)).join(',')
    return `[out:json][timeout:${ATTESA - 20}][bbox:${b}];way["natural"="beach"];out geom;(nwr["tourism"~"^(attraction|museum|gallery|viewpoint|theme_park|zoo|aquarium)$"]["name"];nwr["historic"~"^(castle|monument|archaeological_site|fort|palace|city_gate)$"]["name"];nwr["building"~"^(cathedral|basilica)$"]["name"];nwr["amenity"="theatre"]["wikidata"];nwr["railway"~"^(station|halt)$"];node["station"="subway"];nwr["tourism"~"^(hotel|guest_house|hostel|apartment|chalet)$"];node["place"~"^(suburb|quarter|neighbourhood)$"];);out center;`
  }
  function unisciTurismo(D, risposte) {
    const { metri, campiona } = A(), N = { ...D, attrazioni: [], stazioni: [], quartieri: [], strutture: [] }, visti = new Set()
    const lontano = (v, p, m, uguale) => !v.some(x => (!uguale || uguale(x)) && metri(x.lat, x.lon, p.lat, p.lon) < m)
    for (const e of risposte.flat()) {
      const k = e.type + e.id; if (visti.has(k)) continue; visti.add(k)
      const t = e.tags || {}, p = { lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon }, nome = t.name || ''
      if (e.geometry) {          // spiaggia: un punto ogni 300 metri di bordo
        const g = e.geometry.filter(Boolean).map(q => [q.lat, q.lon]); if (g.length < 2) continue
        for (const q of campiona(g, 300)) if (lontano(N.attrazioni, q, 200, x => x.spiaggia)) N.attrazioni.push({ nome: nome || 'Spiaggia', lat: q.lat, lon: q.lon, peso: 1, spiaggia: true })
        continue
      }
      if (p.lat == null) continue
      if (t.place) { if (nome) N.quartieri.push({ nome, ...p }) }
      else if (t.railway || t.station) { if (lontano(N.stazioni, p, 250, x => x.nome === nome) && lontano(N.stazioni, p, 60)) N.stazioni.push({ nome: nome || 'Stazione', ...p }) }
      else if (/^(hotel|guest_house|hostel|apartment|chalet)$/.test(t.tourism)) N.strutture.push({ nome, tipo: t.tourism, ...p })
      else if (nome && lontano(N.attrazioni, p, 40, x => x.nome === nome)) N.attrazioni.push({ nome, peso: 1 + (t.wikidata || t.wikipedia ? 1 : 0) + (t.heritage === '1' ? 1 : 0), ...p })
    }
    return N
  }
  async function cercaTurismo(D, avanza) {
    const risposte = []
    for (let i = 0; i < D.citta.length; i++) {
      const c = D.citta[i], q = domandaTurismo(c); avanza(i, D.citta.length, `${c.nome}: attrazioni, stazioni e strutture`)
      try { const r = await chiedi(q); risposte.push(apri('luoghi', r.testo)); await r.salva?.(); if (!r.copia && i < D.citta.length - 1) await new Promise(f => setTimeout(f, PAUSA)) }
      catch (e) { throw new Error(`${c.nome}: ${e.message}.`) }
    }
    return unisciTurismo(D, risposte)
  }

  root.LumeOSM = { SERVIZIO, SETTORI, settore, categoria, domande, apri, unisci, cerca, domandaTurismo, unisciTurismo, cercaTurismo }
})(typeof window !== 'undefined' ? window : globalThis)

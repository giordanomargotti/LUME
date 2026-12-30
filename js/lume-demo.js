/* Lume Demo — dati simulati per provare l'analisi in ogni settore. Nessun dato reale: clienti, importi ed eventi
   sono estratti a caso con un seme fisso. I file hanno la forma di un'estrazione: righe doppie, vuoti, date e importi
   in più formati, sì/no e categorie scritti in più modi. La demo di Energia e gas sta in dati/demo/lume_demo.json. */
(function (root) {
  'use strict'
  const G = 864e5, T = Date.UTC(2026, 10, 30)
  // logaritmi ed esponenziali con 9 cifre: l'ultima puo' cambiare da un browser all'altro, e la demo deve dare sempre gli stessi dati
  const cifre = x => +x.toPrecision(9), ln = x => cifre(Math.log(x)), ex = x => cifre(Math.exp(x)), co = x => cifre(Math.cos(x))
  function caso(seme) {
    let a = seme >>> 0
    const r = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    const n = (m = 0, s = 1) => m + s * Math.sqrt(-2 * ln(1 - r())) * co(2 * Math.PI * r())
    const poi = l => { const L = ex(-Math.min(l, 50)); let k = 0, p = 1; do { k++; p *= r() } while (p > L); return k - 1 }
    const uno = (V, P) => { let u = r(), i = 0; if (!P) return V[Math.floor(u * V.length)]; while (i < V.length - 1 && u > P[i]) { u -= P[i]; i++ } return V[i] }
    const alcuni = (V, k) => { const a1 = V.slice(); for (let i = 0; i < k; i++) { const j = i + Math.floor(r() * (a1.length - i)), t = a1[i]; a1[i] = a1[j]; a1[j] = t } return a1.slice(0, k) }
    return { r, n, poi, uno, alcuni, si: p => r() < p, fra: (a1, b1) => a1 + r() * (b1 - a1) }
  }
  const data = t => { if (t == null) return ''; const d = new Date(t); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}` }
  const eur = x => x == null ? '' : x.toFixed(2).replace('.', ',')
  const sn = b => b ? 'Sì' : 'No', log = z => 1 / (1 + ex(-z)), cod = (p, i, c = 6) => p + String(i).padStart(c, '0')
  const MESE = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
  // uscita nei 12 mesi prima di T, dopo l'attivazione
  const uscita = (K, att) => { const da = Math.max(T - 365 * G, att + 30 * G); return da >= T ? null : Math.floor(K.fra(da, T) / G) * G }
  // uscita a ridosso dell'anniversario del contratto
  const vicino = (K, att) => { const a = att + 365 * G * Math.floor((T - att) / G / 365), d = a - Math.floor(K.fra(5, 60)) * G; return Math.max(d, T - 364 * G) }
  const giorno = (K, a, b) => Math.floor(K.fra(a, b) / G) * G
  function sporca(K, R, quante) { for (let i = 0; i < quante; i++) R.splice(1 + Math.floor(K.r() * R.length), 0, R[1 + Math.floor(K.r() * (R.length - 1))].slice()); return R }
  // le stesse informazioni scritte in modi diversi, come succede in un CRM
  function disordina(K, R) {
    for (let j = 0; j < R[0].length; j++) {
      const V = new Set(); let pieni = 0, date = 0, imp = 0
      for (let i = 1; i < Math.min(R.length, 400); i++) { const v = R[i][j]; if (v === '' || v == null) continue; pieni++; V.add(v); if (/^\d\d\/\d\d\/\d{4}$/.test(v)) date++; else if (/^-?\d+,\d\d$/.test(v)) imp++ }
      const tipo = !pieni ? '' : date === pieni ? 'data' : imp === pieni ? (/pct/.test(R[0][j]) ? 'quota' : 'importo') : [...V].every(v => v === 'Sì' || v === 'No') ? 'sino' : V.size <= 9 && [...V].every(v => typeof v === 'string') ? 'categoria' : ''
      if (tipo) for (let i = 1; i < R.length; i++) {
        const v = R[i][j], u = K.r(); if (v === '' || v == null) continue
        if (tipo === 'data') { const [g, m, a] = v.split('/'); if (u < .12) R[i][j] = `${a}-${m}-${g}`; else if (u < .15) R[i][j] = `${+g}-${MESE[m - 1]}-${a}` }
        else if (tipo === 'importo') { if (u < .03) R[i][j] = '€ ' + v; else if (u < .034) R[i][j] = 'n.d.' }
        else if (tipo === 'quota') { if (u < .04) R[i][j] = v + '%' }
        else if (tipo === 'sino') { const si = v === 'Sì'; if (u < .05) R[i][j] = si ? 'SI' : 'NO'; else if (u < .08) R[i][j] = si ? 'S' : 'N'; else if (u < .11) R[i][j] = si ? 'si' : 'no' }
        else if (u < .03) R[i][j] = v.toUpperCase(); else if (u < .05) R[i][j] = v + ' '; else if (u < .054) R[i][j] = '-'
      }
    }
    return R
  }
  const MOTIVI = [['Prezzo', 'Qualità del servizio', 'Altra offerta', 'Trasloco', 'Decesso', 'Morosità', ''], [.36, .22, .2, .08, .02, .05, .07]]

  const DEMO = {
    telco() {
      const K = caso(101), C = [['codice_cliente', 'data_attivazione', 'data_cessazione', 'motivo_cessazione', 'piano', 'vincolo', 'canone_mensile', 'margine_mensile', 'n_linee', 'metodo_pagamento', 'app_attiva', 'variazione_traffico_pct', 'fine_promozione', 'eta', 'canale_vendita', 'assistenza_premium', 'consenso_email', 'consenso_telefono', 'telefono']], E = [['id_guasto', 'codice_cliente', 'data_apertura', 'tipo', 'stato']]; let g = 0
      for (let i = 1; i <= 6000; i++) {
        const an = Math.min(11, -ln(1 - K.r()) * 2.8 + .06), att = giorno(K, T - (an + .01) * 365 * G, T - an * 365 * G), piano = K.uno(['Fibra 1000', 'Fibra 200', 'FWA', 'ADSL', 'Solo mobile'], [.34, .2, .14, .1, .22]), vinc = K.uno(['Mensile', '12 mesi', '24 mesi'], [.46, .22, .32]), linee = piano === 'Solo mobile' ? K.uno([1, 2, 3], [.7, .22, .08]) : K.uno([1, 2, 3, 4], [.5, .27, .15, .08])
        const canone = ({ 'Fibra 1000': 31, 'Fibra 200': 26, FWA: 25, ADSL: 24, 'Solo mobile': 9 })[piano] + (linee - 1) * 8 + K.n(0, 3), pag = K.uno(['Addebito su conto', 'Carta di credito', 'Bollettino'], [.55, .25, .2]), app = K.si(.58), guasti = K.poi(piano === 'FWA' ? 1.1 : piano === 'ADSL' ? .9 : .45), calo = K.si(.1) ? K.fra(-75, -30) : K.n(3, 14), ingr = K.uno(['Negozio', 'Web', 'Call center', 'Agente'], [.36, .3, .22, .12]), prem = K.si(.24), promo = K.si(.45), resta = 365 * (Math.ceil(an) - an)
        const z = -3.2 + (an < 1 ? .9 : an < 2 ? .4 : 0) + (vinc === 'Mensile' ? .75 : vinc === '12 mesi' ? .15 : -.2) + .42 * Math.min(guasti, 4) - .35 * (linee > 1) + (pag === 'Bollettino' ? .45 : 0) - .4 * app + (calo < -25 ? .95 : 0) + (ingr === 'Call center' ? .4 : 0) - .3 * prem + (promo && resta < 75 ? .5 : 0)
        const out = K.si(log(z)) && an > .1, ces = out ? (promo && an > 1 && K.si(.6) ? vicino(K, att) : uscita(K, att)) : null, fine = ces || T, fp = promo ? att + 365 * G * Math.ceil((fine - att) / G / 365 + .001) : null
        C.push([cod('TL', i), data(att), data(ces), ces ? K.uno(...MOTIVI) : '', piano, vinc, eur(Math.max(5, canone)), eur(Math.max(1, canone * K.fra(.3, .5))), linee, pag, sn(app), eur(calo), data(fp), K.si(.05) ? '' : Math.round(K.fra(19, 84)), ingr, sn(prem), sn(K.si(.6)), sn(K.si(.5)), K.si(.93) ? `+39 000 ${String(1e6 + i)}` : ''])
        for (let j = 0; j < guasti; j++) { const d = giorno(K, fine - (ces ? 395 : 364) * G, fine - (ces ? 32 : 0) * G); E.push([cod('G', ++g), cod('TL', i), data(d), K.uno(['Linea assente', 'Lentezza', 'Fatturazione', 'Altro'], [.3, .35, .25, .1]), !ces && T - d < 20 * G && K.si(.5) ? 'Aperto' : 'Chiuso']) }
      }
      return [['Clienti', sporca(K, C, 45)], ['Guasti e assistenza', E]]
    },
    retail() {
      const K = caso(202), C = [['numero_tessera', 'data_iscrizione', 'anno_nascita', 'app_attiva', 'punto_vendita', 'consenso_email']], S = [['n_scontrino', 'numero_tessera', 'data', 'reparto', 'importo']], REP = ['Ortofrutta', 'Freschi', 'Dispensa', 'Bevande', 'Casa', 'Cura persona', 'Surgelati']; let q = 0
      for (let i = 1; i <= 4500; i++) {
        const an = Math.min(9, -ln(1 - K.r()) * 3 + .15), isc = giorno(K, T - (an + .01) * 365 * G, T - an * 365 * G), app = K.si(.42), rep = K.uno([1, 2, 3, 5], [.22, .3, .3, .18]), ogni = ex(K.n(2.95, .55)), sp = ex(K.n(3.2, .5)), miei = K.alcuni(REP, rep)
        const az = .00042 * ex(.55 * (rep === 1) - .5 * app + .5 * (ogni > 20) + .45 * (an < 1)), morte = -ln(1 - K.r()) / az, inizio = Math.max(isc, T - 560 * G), fine = inizio + morte * G; let t = inizio + K.fra(0, ogni) * G
        while (t < T && t < fine) { const manca = (fine - t) / G, freno = manca < 60 ? 1.7 : 1; const n = K.uno([1, 2], [.75, .25]); q++; for (let j = 0; j < n; j++) S.push([cod('S', q, 7), cod('9', i, 7), data(t), K.uno(miei), eur(Math.max(1, sp * ex(K.n(0, .35)) / n))]); t += Math.max(1, -ln(1 - K.r()) * ogni * freno) * G }
        C.push([cod('9', i, 7), data(isc), K.si(.06) ? '' : Math.round(K.fra(1941, 2005)), sn(app), K.uno(['Centro', 'Stazione', 'Mare', 'Parco', 'Colli'], [.3, .22, .2, .16, .12]), sn(K.si(.55))])
      }
      return [['Tessere', sporca(K, C, 30)], ['Scontrini', S]]
    },
    ecommerce() {
      const K = caso(303), C = [['id_cliente', 'data_registrazione', 'canale_acquisizione', 'newsletter', 'app', 'provincia']], O = [['id_ordine', 'id_cliente', 'data_ordine', 'categoria', 'importo', 'coupon']], CAT = ['Abbigliamento', 'Scarpe', 'Accessori', 'Casa', 'Sport']; let q = 0
      for (let i = 1; i <= 5200; i++) {
        const an = Math.min(4, -ln(1 - K.r()) * 1.3 + .1), reg = giorno(K, T - (an + .01) * 365 * G, T - an * 365 * G), can = K.uno(['Ricerca', 'Social', 'Email', 'Marketplace'], [.36, .3, .16, .18]), nl = K.si(.47), app = K.si(.3), ogni = ex(K.n(3.7, .55)), sp = ex(K.n(4, .5))
        const una = K.si(.3 + .12 * (can === 'Marketplace') - .1 * nl), az = .0016 * ex(.4 * (can === 'Marketplace') + .25 * (can === 'Social') - .45 * app - .35 * nl), fine = una ? reg + 2 * G : reg + -ln(1 - K.r()) / az * G; let t = Math.max(reg, T - 720 * G)
        while (t < T && t < fine) { O.push([cod('OR', ++q), cod('E', i, 5), data(t), K.uno(CAT), eur(Math.max(6, sp * ex(K.n(0, .4)))), sn(K.si(.28))]); t += Math.max(2, -ln(1 - K.r()) * ogni) * G }
        C.push([cod('E', i, 5), data(reg), can, sn(nl), sn(app), K.uno(['MI', 'RM', 'NA', 'TO', 'BO', 'FI', 'RN', 'PA'])])
      }
      return [['Clienti', C], ['Ordini', sporca(K, O, 60)]]
    },
    banche() {
      const K = caso(404), C = [['ndg', 'data_apertura_conto', 'data_chiusura_conto', 'motivo_chiusura', 'saldo_medio', 'variazione_saldo_pct', 'commissioni_mensili', 'margine_mensile', 'accredito_stipendio', 'n_prodotti', 'app_attiva', 'carta_credito', 'eta', 'filiale', 'consenso_telefono', 'consenso_email']], R = [['id_reclamo', 'ndg', 'data_reclamo', 'stato']]; let q = 0
      for (let i = 1; i <= 5500; i++) {
        const an = Math.min(18, -ln(1 - K.r()) * 5 + .1), ap = giorno(K, T - (an + .01) * 365 * G, T - an * 365 * G), stip = K.si(.52), prod = K.uno([1, 2, 3, 4], [.44, .31, .17, .08]), app = K.si(.61), saldo = ex(K.n(8.3, 1.1)), calo = K.si(.12) ? K.fra(-85, -35) : K.n(2, 12), rec = K.poi(.16), carta = K.si(.45), eta = Math.round(K.fra(18, 88))
        const z = -2.3 - .75 * stip - .5 * (prod > 1) - .2 * (prod > 2) - .35 * app + (calo < -30 ? 1.35 : 0) + .8 * Math.min(rec, 2) + (an < 1 ? .55 : 0) + .25 * (eta < 32)
        const out = K.si(log(z)) && an > .1, ch = out ? uscita(K, ap) : null, fine = ch || T, com = 3 + prod * 3.2 + (carta ? 2.5 : 0) + K.n(0, 1.2)
        C.push([cod('', 1000 + i, 9), data(ap), data(ch), ch ? K.uno(['Costi', 'Qualità del servizio', 'Altra banca', 'Trasferimento all’estero', 'Decesso', ''], [.33, .2, .26, .06, .07, .08]) : '', eur(saldo), eur(calo), eur(Math.max(0, com)), eur(Math.max(.5, com * .7 + saldo * .0009)), sn(stip), prod, sn(app), sn(carta), eta, K.uno(['Rimini', 'Riccione', 'Cesena', 'Forlì', 'Ravenna']), sn(K.si(.48)), sn(K.si(.62))])
        for (let j = 0; j < rec; j++) { const d = giorno(K, fine - (ch ? 395 : 364) * G, fine - (ch ? 32 : 0) * G); R.push([cod('RC', ++q, 5), cod('', 1000 + i, 9), data(d), !ch && T - d < 25 * G ? 'In lavorazione' : 'Chiuso']) }
      }
      return [['Clienti', sporca(K, C, 25)], ['Reclami', R]]
    },
    assicurazioni() {
      const K = caso(505), P = [['numero_polizza', 'codice_cliente', 'ramo', 'premio_annuo', 'data_decorrenza', 'data_scadenza', 'data_disdetta', 'motivo_disdetta', 'canale', 'metodo_pagamento', 'variazione_premio_pct', 'consenso_telefono', 'consenso_email']], S = [['id_sinistro', 'numero_polizza', 'data_denuncia', 'importo', 'stato']]; let p = 0, q = 0
      for (let i = 1; i <= 4800; i++) {
        const an = Math.min(14, -ln(1 - K.r()) * 3.6 + .1), n = K.uno([1, 2, 3], [.62, .27, .11]), can = K.uno(['Agenzia', 'Online', 'Broker'], [.55, .3, .15]), pag = K.uno(['Addebito su conto', 'Bollettino', 'Carta'], [.46, .32, .22]), aum = K.si(.3) ? K.fra(8, 25) : K.n(1, 3), sin = K.poi(.22), RAMI = K.alcuni(['RC auto', 'Casa', 'Infortuni', 'Vita'], 4), tel = sn(K.si(.52)), em = sn(K.si(.58))
        const z = -2.7 - .95 * (n > 1) + (aum > 7 ? .85 : 0) + .55 * Math.min(sin, 2) + (can === 'Online' ? .5 : 0) + (an < 1.2 ? .5 : 0) + (pag === 'Bollettino' ? .35 : 0), base = giorno(K, T - (an + .01) * 365 * G, T - an * 365 * G), out = K.si(log(z)) && an > .2, dis = out ? (an > 1 && K.si(.65) ? vicino(K, base) : uscita(K, base)) : null, mot = out ? K.uno(['Premio', 'Gestione del sinistro', 'Altra compagnia', 'Vendita del bene', 'Decesso', ''], [.36, .17, .25, .09, .03, .1]) : '', mie = []
        for (let j = 0; j < n; j++) { const dec = j ? giorno(K, base, Math.min(T - 40 * G, (dis || T) - 35 * G) > base ? Math.min(T - 40 * G, (dis || T) - 35 * G) : base + G) : base, fine = dis || T, sc = dec + 365 * G * Math.ceil(((fine - dec) / G + .5) / 365), id = cod('PZ', ++p); mie.push(id); P.push([id, cod('A', i, 5), RAMI[j], eur(Math.max(60, ({ 'RC auto': 480, Casa: 210, Infortuni: 150, Vita: 640 })[RAMI[j]] * ex(K.n(0, .28)))), data(dec), data(sc), data(dis), mot, can, pag, eur(aum), tel, em]) }
        for (let j = 0; j < sin; j++) { const fine = dis || T, d = giorno(K, fine - (dis ? 395 : 364) * G, fine - (dis ? 32 : 0) * G); S.push([cod('SX', ++q, 5), K.uno(mie), data(d), eur(ex(K.n(6.6, .9))), !dis && T - d < 60 * G && K.si(.5) ? 'Aperto' : 'Liquidato']) }
      }
      return [['Polizze', sporca(K, P, 30)], ['Sinistri', S]]
    },
    abbonamenti() {
      const K = caso(606), A = [['account_id', 'data_inizio', 'data_disdetta', 'motivo_disdetta', 'piano', 'fatturazione', 'mrr', 'postazioni', 'guida_iniziale_completata', 'integrazioni_attive', 'canale_acquisizione', 'consenso_email']], L = [['account_id', 'mese', 'accessi']], Q = [['id_ticket', 'account_id', 'data_apertura', 'stato']]; let q = 0
      for (let i = 1; i <= 4200; i++) {
        const an = Math.min(6, -ln(1 - K.r()) * 1.7 + .12), ini = giorno(K, T - (an + .01) * 365 * G, T - an * 365 * G), piano = K.uno(['Base', 'Pro', 'Business'], [.5, .35, .15]), ann = K.si(.42), posti = Math.max(1, Math.round(ex(K.n(piano === 'Business' ? 3 : 1.4, .7)))), guida = K.si(.63), integ = K.poi(piano === 'Base' ? .6 : 1.7), tic = K.poi(.8), usa = ex(K.n(3.2, .7)) * (guida ? 1.25 : .75), giu = K.si(.13)
        const z = -2.1 - .75 * ann - .55 * guida - .28 * Math.min(integ, 4) + (giu ? 1.9 : 0) + (usa < 14 ? .7 : 0) + .16 * Math.min(tic, 5) + (an < .5 ? .5 : 0), out = K.si(log(z)) && an > .15, dis = out ? uscita(K, ini) : null, fine = dis || T
        A.push([cod('AC', i, 5), data(ini), data(dis), dis ? K.uno(['Prezzo', 'Poco usato', 'Altro software', 'Assistenza', 'Cessata attività', ''], [.28, .26, .2, .1, .07, .09]) : '', piano, ann ? 'Annuale' : 'Mensile', eur(({ Base: 29, Pro: 79, Business: 190 })[piano] + posti * 6), posti, sn(guida), integ, K.uno(['Prova gratuita', 'Partner', 'Vendite', 'Pubblicità'], [.45, .2, .2, .15]), sn(K.si(.7))])
        const d = new Date(Math.max(ini, fine - 420 * G)); d.setUTCDate(1); for (; d.getTime() <= fine; d.setUTCMonth(d.getUTCMonth() + 1)) { const m = (fine - d.getTime()) / G / 30; L.push([cod('AC', i, 5), `${MESE[d.getUTCMonth()]}-${String(d.getUTCFullYear()).slice(2)}`, Math.max(0, Math.round(usa * (giu && m < 3.5 ? .45 : 1) * ex(K.n(0, .22))))]) }
        for (let j = 0; j < tic; j++) { const t = giorno(K, fine - (dis ? 395 : 364) * G, fine - (dis ? 32 : 0) * G); Q.push([cod('TK', ++q), cod('AC', i, 5), data(t), !dis && T - t < 10 * G ? 'Aperto' : 'Chiuso']) }
      }
      return [['Account', sporca(K, A, 20)], ['Accessi mensili', L], ['Ticket', Q]]
    },
  }
  root.LumeDemo = { settori: Object.keys(DEMO), tabelle: (s, pulite) => { const K = caso(77); return DEMO[s]().map(([foglio, righe]) => ({ file: `demo_${s}`, foglio, righe: pulite ? righe : disordina(K, righe) })) } }
  if (typeof module !== 'undefined') module.exports = root.LumeDemo
})(typeof window !== 'undefined' ? window : globalThis)

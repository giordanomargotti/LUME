/* Lume AntiChurn — interfaccia dei quattro passaggi: ETL, Clustering, Score anti churn, Marketing insight.
   I calcoli stanno in lume-etl.js, lume-analisi.js e lume-insight.js, i settori in lume-settori.js; qui si disegna e si esporta.
   Usa le funzioni comuni di app.html: $, fmt, pct, eur, esc, grafico, fase, stato, OMINO, FASCE. */
const ETL = window.LumeETL, AN = window.LumeAnalisi, INS = window.LumeInsight, SETTORI = window.LumeSettori, DEMO = window.LumeDemo
const COL = ['#C2410C', '#008F87', '#9A7A0A', '#6A55C8', '#C2367A', '#2F6DB3', '#4D7C2A', '#A04FB0']     // ordine fisso, palette validata
Object.assign(S, { file: [], settore: 'energia', settoreScelto: false, scelte: { ruoli: {}, escludi: new Set(), usa: new Set(), motivi: {} }, eco: {}, gruppo: 0, versione: null })

// ───────────────────────── formati
const sgn = (v, d = 1) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), d)
const cifre = x => Math.abs(x) >= 100 ? 0 : Math.abs(x) >= 10 ? 1 : 2
const valT = (X, v) => v == null || Number.isNaN(v) ? '—' : X.tipo === 'sino' ? (v === 1 ? 'Sì' : v === 0 ? 'No' : pct(v, 0)) : typeof v !== 'number' ? String(v)
  : X.unita === '€' ? fmt(v, cifre(v)) + ' €' : X.unita === '%' ? fmt(v, Math.abs(v) >= 100 ? 0 : 1) + '%' : fmt(v, X.tipo === 'conteggio' && Number.isInteger(v) ? 0 : cifre(v)) + (X.unita ? ' ' + X.unita : '')
const val = (X, v) => esc(valT(X, v))
const euro = v => fmt(v, 0) + ' €'
const pval = p => p < .001 ? '< 0,001' : fmt(p, 3)
const quanti = (n, uno, piu) => `${fmt(n)} ${n === 1 ? uno : piu}`
const TIPOV = { numero: 'numero', conteggio: 'conteggio', percentuale: 'percentuale', sino: 'sì/no', categoria: 'categoria', data: 'data', testo: 'testo', codice: 'codice', personale: 'dato personale', vuota: 'vuota' }

// ───────────────────────── apertura dei passaggi e dei pannelli
const daDisegnare = new Map()                 // pannelli chiusi: si disegnano quando si aprono
function pannello(id, info, disegna) {
  const d = $('#' + id); d.hidden = false; d.querySelector('.info').textContent = info || ''
  if (d.open) { daDisegnare.delete(id); disegna(d.querySelector('.dentro')) } else daDisegnare.set(id, disegna)
}
document.querySelectorAll('details.mini').forEach(d => d.addEventListener('toggle', () => { if (d.open && daDisegnare.has(d.id)) { const f = daDisegnare.get(d.id); daDisegnare.delete(d.id); f(d.querySelector('.dentro')) } }))
// un passaggio aperto alla volta: si chiudono prima gli altri, così la pagina non salta
const passi = [...document.querySelectorAll('.passo')]
function apriPasso(id) { for (const q of passi) q.open = q.id === id }
const cima = id => $(id === 'etl' ? '#analisi' : '#' + id).scrollIntoView({ behavior: 'instant' })      // con il primo passaggio si vedono anche titolo e settore
passi.forEach(p => {
  p.querySelector('summary').addEventListener('click', e => {
    e.preventDefault(); if (p.open) p.open = false; else { apriPasso(p.id); cima(p.id); history.replaceState(null, '', '#' + p.id) }
    segnaSezione()
  })
  p.addEventListener('toggle', () => { if (p.open) p.querySelectorAll('canvas').forEach(c => Chart.getChart(c)?.resize()) })
})
const passoFatto = (id, testo) => { const p = $('#' + id); p.classList.add('fatto'); p.classList.remove('attivo'); $(`#${id}-esito`).innerHTML = testo }
function svuotaPassi(da) {
  SEZIONI.slice(SEZIONI.indexOf(da)).forEach(id => { const p = $('#' + id); p.classList.remove('fatto', 'attivo'); $(`#${id}-corpo`).hidden = true; $(`#${id}-esito`).textContent = p.dataset.testo; const v = $(`#${id}-vuoto`); if (v) { v.hidden = false; v.innerHTML = 'Disponibile dopo il <a href="#etl">caricamento dei dati</a>.' } })
  if (da === 'etl') { $('#etl').classList.add('attivo'); disegnaEsprime(null) }
}

// ───────────────────────── settore e caricamento
$('#settore').innerHTML = Object.entries(SETTORI).map(([k, s]) => `<option value="${k}">${esc(s.nome)}</option>`).join('')
const mostraDemo = () => { $('#demo').hidden = S.settore === 'altro' && vista !== 'ipc2' }      // per «altro settore» non c'è una demo; in IPC² si usa quella di energia
$('#settore').onchange = async e => {
  S.settore = e.target.value; S.settoreScelto = true; mostraDemo()
  if (!S.etl) return disegnaEsprime(null)
  if (S.demo && S.settore !== 'altro') return caricaDemo()                     // con i dati demo si passa alla demo del settore
  const prima = S.etl.definizioni.modo, dopo = ETL.costruisci(S.P, { ...S.scelte, settore: S.settore })
  if (dopo.ok && dopo.definizioni.modo !== prima) return esegui()
  S.etl.settore = S.settore; disegnaEsprime(S.etl); if (S.X) { insight(); disegnaInsight() }
}
const nomeFile = f => f.name || f
async function leggiFile(files, aggiungi) {
  $('#lavoro').hidden = false
  const nuovi = []
  for (const f of files) {
    await fase(`Lettura di ${f.name} (${fmt(f.size / 1048576, 1)} MB)…`)
    try { const t = ETL.leggiFile(f.name, await f.arrayBuffer(), XLSX).filter(x => x.righe.length > 1); if (!t.length) throw new Error('nessuna tabella trovata'); nuovi.push({ nome: f.name, tabelle: t }) }
    catch (e) { console.error(e); $('#lavoro').hidden = true; stato(`${f.name}: ${e.message}`, true); return }
  }
  S.file = aggiungi ? [...S.file.filter(x => !nuovi.some(n => n.nome === x.nome)), ...nuovi] : nuovi
  S.demo = null; S.famDemo = null; azzeraScelte(); await esegui()
}
const azzeraScelte = () => { S.scelte = { ruoli: {}, escludi: new Set(), usa: new Set(), motivi: {} }; S.gruppo = 0; S.resp = {} }
$('#file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) leggiFile(f, S.aggiungi); S.aggiungi = false }
{
  const drop = $('#drop')
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over') }
  drop.ondragleave = () => drop.classList.remove('over')
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); const f = [...e.dataTransfer.files]; if (f.length) leggiFile(f) }
}
async function caricaDemo() {
  const s = vista === 'ipc2' || S.settore === 'altro' ? 'energia' : S.settore; S.settore = s; $('#settore').value = s
  $('#lavoro').hidden = false; await fase('Dati demo…'); stato('')
  try {
    if (s === 'energia') {
      const r = await fetch('dati/demo/lume_demo.json'); if (!r.ok) throw new Error('file demo non trovato sul server')
      const j = await r.json(), f = await fetch('dati/demo/famiglie_h3r10.json')       // famiglie simulate, solo per la demo
      S.file = [{ nome: 'Dati demo · Energia e gas', tabelle: Object.keys(j).map(k => ({ file: 'demo_energia', foglio: k, righe: j[k] })) }]; S.famDemo = f.ok ? await f.json() : null
    } else { S.file = [{ nome: `Dati demo · ${SETTORI[s].nome}`, tabelle: DEMO.tabelle(s) }]; S.famDemo = null }
  } catch (e) { $('#lavoro').hidden = true; stato('Dati demo non caricati: ' + e.message, true); return }
  S.demo = s; azzeraScelte(); await esegui()
}
$('#demo').onclick = caricaDemo
function disegnaFile() {
  const c = !!S.file.length; $('#dati').classList.toggle('pieno', c); $('#dati-riga').hidden = c; $('#dati-file').hidden = !c
  if (!c) return
  $('#dati-file').innerHTML = S.file.map((f, i) => `<span class="pezzo">${esc(f.nome)}<small>${fmt(f.tabelle.reduce((s, t) => s + t.righe.length - 1, 0))} righe</small>${S.file.length > 1 ? `<button type="button" data-i="${i}" aria-label="Togli ${esc(f.nome)}">✕</button>` : ''}</span>`).join('')
    + (S.demo ? '' : '<button type="button" class="link-btn" data-a="aggiungi">Aggiungi file</button>') + '<button type="button" class="link-btn" data-a="cambia">Cambia dati</button>'
  $('#dati-file').querySelectorAll('button').forEach(b => b.onclick = () => {
    if (b.dataset.i != null) { S.file.splice(+b.dataset.i, 1); azzeraScelte(); esegui(); return }
    if (b.dataset.a === 'aggiungi') { S.aggiungi = true; $('#file').click(); return }
    S.settoreScelto = false; $('#dati-riga').hidden = false; $('#dati-file').hidden = true
  })
}

// ───────────────────────── esecuzione
const MOTORE = { cv: (k, n) => `Score: cross-validation ${k} di ${n}…`, modelli: (k, n) => `Score: confronto dei modelli ${k} di ${n}…`, finale: () => 'Score: lettura sul test…', score: () => 'Score di tutti i clienti…', gruppi: n => `Clustering: ${n}…`, stabilita: n => `Clustering: stabilità di ${n}…` }
const avanza = async (t, a, b) => fase(MOTORE[t] ? MOTORE[t](a, b) : t)
const inCorso = id => { $('#' + id).classList.add('attivo'); $(`#${id}-esito`).textContent = 'in corso…' }
async function tenta(id, f) { inCorso(id); try { await f(); return true } catch (e) { console.error(e); senzaPasso(id, 'Passaggio non completato: ' + e.message); return false } }
async function esegui() {                    // ogni passaggio si mostra appena è pronto
  $('#lavoro').hidden = false; stato(''); disegnaFile(); svuotaPassi('etl'); S.X = S.R = S.G = S.d = S.etl = null; $('#ipc2-ris').hidden = true
  try {
    inCorso('etl'); await fase('ETL: tipi e pulizia…')
    S.P = ETL.profila(S.file.flatMap(f => f.tabelle.map(t => ({ ...t }))))
    if (!S.P.tabelle.length) throw new Error('nessuna tabella con intestazioni e righe')
    await fase('ETL: una riga per cliente…')
    const E = ETL.costruisci(S.P, { ...S.scelte, settore: S.settoreScelto || S.demo ? S.settore : undefined })
    S.settore = E.settore; $('#settore').value = E.settore; mostraDemo()
    if (!E.ok) { $('#etl-esito').textContent = 'manca un campo'; chiedi(E); $('#lavoro').hidden = true; return }
    $('#etl-chiedi').hidden = true
    if (E.N < 100) throw new Error(`servono almeno 100 clienti, nei dati ce ne sono ${fmt(E.N)}`)
    S.etl = E; await fase('ETL: analisi delle variabili…'); analizzaVariabili(); disegnaEtl()
    if (vista === 'antichurn') { apriPasso('etl'); cima('etl') }
    let u = 0; for (let i = 0; i < E.N; i++) if (E.addestra[i]) u += E.y[i]
    if (E.N < 200) senzaPasso('clustering', 'Servono almeno 200 clienti.')
    else if (await tenta('clustering', calcolaGruppi) && S.G) disegnaGruppi()
    if (u < 40 || S.var.n - u < 40) senzaPasso('score', `Servono almeno 40 clienti usciti e 40 rimasti: nei dati ci sono ${fmt(u)} usciti.`)
    else await tenta('score', calcolaScore)
    if (S.R) { await tenta('insight', async () => { await fase('Marketing insight…'); insight(); disegnaInsight() }); disegnaScore() } else senzaPasso('insight', 'Disponibile quando c’è lo score.')
    $('#g-cards').classList.toggle('sole', !S.X); perMappa(); await mappaPronta()
  } catch (e) { console.error(e); svuotaPassi('etl'); stato('Analisi non completata: ' + e.message, true) }
  $('#lavoro').hidden = true; segnaSezione()
}
const senzaPasso = (id, t) => { const v = $(`#${id}-vuoto`); v.hidden = false; v.textContent = t; $(`#${id}-corpo`).hidden = true; $('#' + id).classList.remove('attivo'); $(`#${id}-esito`).textContent = 'non disponibile' }
function analizzaVariabili() { S.var = AN.analizza(S.etl, { escludi: S.scelte.escludi, usa: S.scelte.usa }); S.base = S.var.base }
async function calcolaGruppi() { const G = await AN.raggruppa(S.etl, { avanza, k: S.scelte.k, algoritmo: S.scelte.algoritmo }); if (!G) return senzaPasso('clustering', 'Servono almeno due variabili di comportamento.'); S.G = G; S.prof = AN.profili(S.etl, G); S.nomi = AN.nomi(S.etl, G, S.prof); S.regole = null; S.gruppo = Math.min(S.gruppo, G.k - 1) }
async function calcolaScore() {
  const R = await AN.addestra(S.etl, { avanza }), att = []; for (let i = 0; i < S.etl.N; i++) if (S.etl.y[i] === 0) att.push(i)
  const F = AN.fasce(R.p, att); R.fascia = F.f; R.soglie = F.soglie; R.attivi = att; S.R = R; S.versione = `${{ logistica: 'LOG', rf: 'RF', gbm: 'GBM' }[R.scelto.id]}-${ETL.iso(Date.now())}`
}
function insight() { S.X = INS.calcola(S.etl, S.R, S.G, S.eco, S.nomi); $('#g-cards').classList.remove('sole') }
// dati per la mappa IPC²: la regola del rischio resta la sua, score almeno doppio del churn medio
function perMappa() {
  const E = S.etl, p = S.R ? S.R.p : null
  S.sogliaAlta = 2 * S.base
  S.d = { pv: E.pv, co: E.co, T: E.T, righe: Array.from({ length: E.N }, (_, i) => ({ churn: E.y[i], lat: E.lat ? E.lat[i] : null, lon: E.lon ? E.lon[i] : null, comune: (E.comune && E.comune[i]) || '', score: p ? p[i] : null, fascia: p && p[i] >= S.sogliaAlta ? 'Alto' : 'Basso', dist_concorrente: E.dco ? E.dco.km[i] : null, dist_punto: E.dpv ? E.dpv.km[i] : null })) }
}
async function mappaPronta() {
  const con = S.d.righe.some(o => o.lat != null)
  $('#map-vuoto').hidden = con; $('#map-corpo').hidden = !con; $('#ipc2-ris').hidden = !con; if (!con) { $('#map-vuoto').textContent = 'Nei dati mancano latitudine e longitudine dei clienti: la mappa non si può disegnare.'; return }
  await fase('Mappa IPC²: esagoni e famiglie…'); scegliRisoluzione(); await caricaIstat(); S.daDisegnare = true; if (mappa) mappa._fatto = false
  if (vista === 'ipc2') { disegnaMappa(); $('#mappa-sez').scrollIntoView() }
}
const ricalcola = () => esegui()

// ── campi essenziali non riconosciuti: si chiede solo quello che manca
function scelteColonne(r) {
  const T = S.P.tabelle, tipi = ETL.RUOLI[r].t.split(' ')
  const ora = T.flatMap(t => t.colonne.map(c => ({ t, c }))).find(x => x.c.ruolo === r)
  const op = T.map(t => { const C = t.colonne.filter(c => c.tipo !== 'vuota' && !c.contatore && (tipi.includes(c.tipo) || c.ruolo === r || (r === 'stato' && c.tipo === 'numero' && c.distinti <= 12))); return C.length ? `<optgroup label="${esc(t.nome)}">${C.map(c => `<option value="${esc(t.nome + '|' + c.nome)}" ${ora && ora.c === c ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}</optgroup>` : '' }).join('')
  return `<option value="">non presente</option>${op}`
}
function assegna(r, v) {                      // la colonna scelta prende il ruolo, quella di prima lo lascia
  for (const t of S.P.tabelle) for (const c of t.colonne) if (c.ruolo === r) S.scelte.ruoli[t.nome + '|' + c.nome] = ''
  if (v) S.scelte.ruoli[v] = r
  if (r === 'stato') S.scelte.usciti = undefined
}
const valoriStato = c => [...c.livelli].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([v, n]) => `<button type="button" data-v="${esc(v)}" aria-pressed="${!!(c.uscito && c.uscito(v))}">${c.tipo === 'sino' ? (v ? 'Sì' : 'No') : esc(v)} ${fmt(n)}</button>`).join('')
const usciti = box => [...box.querySelectorAll('.scelta button')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.v)
const premi = (box, poi) => box.querySelectorAll('.scelta button').forEach(b => { b.onclick = () => { b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'); poi() } })
function chiedi(E) {
  const q = E.mancano[0], box = $('#etl-chiedi'); box.hidden = false
  const campo = (r, l) => `<label class="campo">${l}<select data-r="${r}">${scelteColonne(r)}</select></label>`
  if (q === 'valori') {
    box.innerHTML = `<p class="riga-titolo">Quali valori di «${esc(E.colonna.nome)}» indicano un cliente uscito?</p><div class="pastiglie scelta">${valoriStato(E.colonna)}</div><div class="azioni" style="margin-top:14px"><button class="btn" type="button" disabled>Continua</button></div>`
    const b = box.querySelector('.btn'); premi(box, () => { b.disabled = !usciti(box).length }); b.onclick = () => { S.scelte.usciti = usciti(box); ricalcola() }; apriPasso('etl'); return
  }
  box.innerHTML = q === 'id_cliente' ? `<p class="riga-titolo">Quale colonna indica il cliente?</p><div class="campi">${campo('id_cliente', 'Codice cliente')}<button class="btn" type="button">Continua</button></div>`
    : `<p class="riga-titolo">Quale colonna dice chi è uscito? Ne basta una</p><div class="campi">${campo('data_cessazione', 'Data di uscita')}${campo('stato', 'Stato: attivo o uscito')}${campo('data_ultimo', 'Data dell’ultimo acquisto')}<button class="btn" type="button">Continua</button></div>`
  const scelte = {}; box.querySelectorAll('select').forEach(s => { s.onchange = () => { scelte[s.dataset.r] = s.value } })
  box.querySelector('button').onclick = () => { const L = Object.entries(scelte).filter(x => x[1]); if (!L.length) return; L.forEach(([r, v]) => assegna(r, v)); ricalcola() }
  apriPasso('etl')
}

// ───────────────────────── 1 · ETL
const numeri = (sel, L) => { $(sel).innerHTML = L.map(([b, p, s, a]) => `<div class="num"><b class="${a ? 'acc' : ''}">${b}</b><p>${p}</p>${s ? `<small>${s}</small>` : ''}</div>`).join('') }
const barre = L => `<div class="barre">${L.map(([l, q, n, cl, tacca]) => `<div><span>${l}</span><span class="b"><i class="${cl || ''}" style="width:${Math.max(0, Math.min(100, q * 100)).toFixed(2)}%"></i>${tacca != null ? `<u style="left:${(tacca * 100).toFixed(2)}%"></u>` : ''}</span><span class="n">${n}</span></div>`).join('')}</div>`
const definizioneChurn = D => D.modo === 'inattivita' ? `nessun acquisto da ${D.soglia} giorni` : D.modo === 'stato' ? 'stato del cliente' : `usciti dal ${ETL.itData(D.da)}`
function disegnaEtl() {
  const E = S.etl, D = E.definizioni, usate = E.variabili.filter(X => X.uso === 'usa'), colonne = S.P.tabelle.reduce((s, t) => s + t.colonne.filter(c => !c.aggiunta).length, 0), corr = E.corr.reduce((s, c) => s + c.n, 0), dove = new Set(E.corr.map(c => c.col)).size
  $('#etl-corpo').hidden = false
  passoFatto('etl', `<b>${fmt(E.N)}</b> clienti · <b>${usate.length}</b> variabili · churn <b>${pct(S.base)}</b>`)
  numeri('#etl-nums', [[fmt(E.N), 'Clienti', `da ${quanti(E.imbuto[0][1], 'riga', 'righe')}`], [usate.length, 'Variabili utilizzabili', `da ${fmt(colonne)} colonne`], [fmt(corr), 'Valori corretti', dove ? `in ${quanti(dove, 'colonna', 'colonne')}` : ''], [pct(S.base), 'Churn', `${fmt(S.var.usciti)} · ${definizioneChurn(D)}`, true]])
  pannello('p-dati', `${quanti(S.P.tabelle.length, 'tabella', 'tabelle')}${E.haDate ? ` · T ${ETL.itData(E.T)}` : ''}`, b => disegnaDati(b))
  pannello('p-pulizia', `${fmt(E.imbuto[0][1] - E.N)} righe tolte · ${fmt(corr)} valori corretti`, b => disegnaPulizia(b))
  disegnaEsprime(E)
  pannello('p-variabili', `${usate.filter(X => X.a.iv >= AN.SOGLIE.ivMin).length} legate al churn`, b => disegnaVariabili(b))
  const mercato = E.prodotti.length && E.mercato.length; $('#p-prezzi').hidden = !mercato; if (mercato) pannello('p-prezzi', `${new Set(E.mercato.map(m => m.marchio)).size} concorrenti`, b => disegnaPrezzi(b))
}
// variabili che esprimono comportamento e preferenze di cliente: accanto al caricamento gli esempi del settore, con i dati quelle trovate e che cosa manca
function disegnaEsprime(E) {
  const p = $('#p-comportamento'), es = SETTORI[S.settore].esempi, T = E ? E.variabili : [], V = T.filter(X => X.uso === 'usa').sort((a, b) => b.a.iv - a.a.iv); let n = 0, m = 0
  const blocco = (k, t) => { const si = V.filter(X => LumeEsprime(X) === k), no = es[k].filter(([, re]) => !T.some(X => re.test(LumeTraccia(X)))); n += si.length; m += no.length; return `<div><p class="riga-titolo">${t}</p><div class="pastiglie">${si.map(X => `<span class="si">${esc(X.l)}</span>`).join('')}${no.map(([l]) => `<span>${l}</span>`).join('')}</div></div>` }
  const corpo = `<div class="due">${blocco('comportamento', 'Comportamento: che cosa fa')}${blocco('preferenze', 'Preferenze: che cosa sceglie')}</div>`
  p.querySelector('.dentro').innerHTML = corpo + `<p class="dopo">${!E ? `Esempi: ${esc(SETTORI[S.settore].nome)}.` : m ? 'In nero quelle nei tuoi dati. Le altre sono esempi da aggiungere.' : 'Tutte nei tuoi dati.'}</p>`
  p.querySelector('.info').textContent = E ? n : ''
  $(E ? '#p-variabili' : '#etl-chiedi').before(p)
}
const CONTENUTO = { attributi: 'dati del cliente', movimenti: 'più righe per cliente', punti: 'punti vendita', concorrenti: 'concorrenti', prodotti: 'listino', prezzi: 'prezzi dei concorrenti' }
function disegnaDati(box) {
  const E = S.etl, D = E.definizioni, col = t => E.collegate.find(x => x.t === t && !x.stessa)
  const contenuto = t => t === E.principale ? { clienti: 'una riga per cliente', contratti: 'più contratti per cliente', movimenti: 'acquisti: più righe per cliente' }[E.struttura] : CONTENUTO[t.tipo] || 'non collegata ai clienti'
  const campo = (r, l) => `<label class="campo">${l}<select data-r="${r}">${scelteColonne(r)}</select></label>`
  const MODI = { cessazione: 'Data di uscita', stato: 'Stato del cliente', inattivita: 'Inattività' }
  box.innerHTML = `<div class="tab"><table><thead><tr><th class="l">Tabella</th><th class="l">Contenuto</th><th>Righe</th><th>Colonne</th><th>Collegate</th></tr></thead><tbody>${S.P.tabelle.map(t => { const c = col(t); return `<tr><td class="l">${esc(t.nome)}${t.parti.length > 1 ? `<small>${t.parti.length} fogli uniti</small>` : ''}</td><td class="l">${contenuto(t)}${t.via_ponte ? `<small>${esc(t.via_ponte)}</small>` : ''}</td><td>${fmt(t.n)}</td><td>${t.colonne.filter(c1 => !c1.aggiunta).length}</td><td>${c ? pct(c.trovate / t.n, c.trovate === t.n ? 0 : 1) : '—'}</td></tr>` }).join('')}</tbody></table></div>
    <div><p class="riga-titolo">Definizioni</p><div class="campi">${campo('id_cliente', 'Cliente')}${campo('data_attivazione', 'Inizio del rapporto')}
      <label class="campo">Churn<select id="d-modo">${D.possibili.map(m => `<option value="${m}" ${m === D.modo ? 'selected' : ''}>${MODI[m]}</option>`).join('')}</select></label>
      ${D.modo === 'cessazione' ? campo('data_cessazione', 'Data di uscita') : D.modo === 'stato' ? campo('stato', 'Colonna dello stato') : `<label class="campo">Uscito dopo giorni senza acquisti<input type="number" id="d-soglia" min="7" max="730" value="${D.soglia}"></label>`}
      ${D.modo === 'cessazione' ? `<label class="campo">Finestra di esito<select id="d-esito">${[3, 6, 12].map(m => `<option value="${m}" ${m === D.esito ? 'selected' : ''}>${m} mesi</option>`).join('')}</select></label>` : ''}
      ${campo('ricavo', 'Ricavo mensile')}${campo('margine', 'Margine mensile')}</div></div>
    ${D.modo === 'stato' && E.campi.stato.c.livelli ? `<div><p class="riga-titolo">Valori che indicano un cliente uscito</p><div class="pastiglie scelta">${valoriStato(E.campi.stato.c)}</div></div>` : ''}
    ${D.uscite.length ? `<div><p class="riga-titolo">Motivi di uscita: barrati quelli che la retention non evita</p><div class="pastiglie">${D.uscite.map(u => `<button type="button" data-m="${esc(u.motivo)}" aria-pressed="${!u.esclusa}" title="${esc(u.esclusa || 'contata nel churn')}">${esc(u.motivo)} ${fmt(u.n)}</button>`).join('')}</div></div>` : ''}
    ${E.avvisi.length ? `<ul class="avvisi">${E.avvisi.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
    <div class="azioni" id="d-azioni" hidden><button class="btn" type="button">Ricalcola</button></div>`
  const cambiato = () => { $('#d-azioni').hidden = false }
  box.querySelectorAll('select[data-r]').forEach(s => { s.onchange = () => { assegna(s.dataset.r, s.value); cambiato() } })
  $('#d-modo').onchange = e => { S.scelte.churn = e.target.value; cambiato() }
  if ($('#d-soglia')) $('#d-soglia').oninput = e => { S.scelte.soglia = Math.max(7, +e.target.value || 0) || null; cambiato() }
  if ($('#d-esito')) $('#d-esito').onchange = e => { S.scelte.esito = +e.target.value; cambiato() }
  premi(box, () => { S.scelte.usciti = usciti(box); cambiato() })
  box.querySelectorAll('.pastiglie:not(.scelta) button').forEach(b => { b.onclick = () => { const on = b.getAttribute('aria-pressed') === 'true'; b.setAttribute('aria-pressed', !on); S.scelte.motivi[b.dataset.m] = on; cambiato() } })
  $('#d-azioni').querySelector('button').onclick = ricalcola
}
function gruppiCorrezioni() { const G = new Map(); for (const c of S.etl.corr) { const g = G.get(c.tipo) || { tipo: c.tipo, n: 0, col: new Set(), da: c.da, a: c.a, mx: 0 }; g.n += c.n; g.col.add(c.col.nome); if (c.n > g.mx) { g.mx = c.n; g.da = c.da; g.a = c.a } G.set(c.tipo, g) } return [...G.values()].sort((a, b) => b.n - a.n) }
function disegnaPulizia(box) {
  const I = S.etl.imbuto, tot = I[0][1], C = gruppiCorrezioni()
  box.innerHTML = `<div class="due"><div><p class="riga-titolo">Righe</p>${barre(I.map(([l, n], i) => [esc(l), Math.abs(n) / tot, i === 0 || i === I.length - 1 ? `<b>${fmt(n)}</b>` : '−' + fmt(-n), i === 0 || i === I.length - 1 ? 'teal' : 'acc']))}</div>
    <div><p class="riga-titolo">Valori corretti</p>${C.length ? `<div class="tab"><table><thead><tr><th class="l">Correzione</th><th class="l">Esempio</th><th>Quanti</th></tr></thead><tbody>${C.map(g => `<tr><td class="l">${ETL.CORREZIONI[g.tipo] || g.tipo}<small>${esc([...g.col].slice(0, 3).join(', '))}${g.col.size > 3 ? ` e altre ${g.col.size - 3}` : ''}</small></td><td class="l">${esc(g.da)} → ${esc(g.a)}</td><td>${fmt(g.n)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="attesa">Nessuna correzione necessaria.</p>'}</div></div>`
}
function dettaglioVariabile(X) {
  const A = X.a, n = A.n.reduce((s, x) => s + x, 0), tassi = A.n.map((q, c) => q ? A.usciti[c] / q : 0), mx = Math.max(...tassi, S.base) * 1.08
  const st = [['Vuoti', pct(A.vuoti, A.vuoti && A.vuoti < .01 ? 1 : 0)], ...(A.mediana != null && X.tipo !== 'sino' ? [['Mediana', val(X, A.mediana)], ['Min', val(X, A.min)], ['Max', val(X, A.max)], ['Anomali', fmt(A.anomali)]] : []), ...(A.auc != null ? [['AUC', fmt(A.auc, 2)]] : []), ['V di Cramér', fmt(A.cramer, 2)], ['p', `${pval(A.p)} (${A.test})`]]
  return `<div class="vdett">${barre(A.nomi.map((l, c) => [esc(l === 'vuoto' ? 'non presente' : l), tassi[c] / mx, `${pct(tassi[c])} <small>· ${pct(A.n[c] / n, 0)}</small>`, tassi[c] > S.base ? 'acc' : '', S.base / mx]))}
    <div class="vstat">${st.map(([l, v]) => `<span>${l} <b>${v}</b></span>`).join('')}${X.controlla && S.etl.definizioni.disegno !== 'prospettico' ? '<span><b>IV oltre 0,50: controllare che il dato fosse noto prima dell’uscita</b></span>' : ''}</div>
    <div class="vstat"><span>Origine: ${esc(X.origine)}${X.regola ? `, ${esc(X.regola)}` : ''}</span></div></div>`
}
function disegnaVariabili(box) {
  const V = S.etl.variabili, usa = V.filter(X => X.uso === 'usa').sort((a, b) => b.a.iv - a.a.iv), forti = usa.filter(X => X.a.iv >= AN.SOGLIE.ivMin), deboli = usa.filter(X => X.a.iv < AN.SOGLIE.ivMin), no = V.filter(X => X.uso !== 'usa')
  const mx = Math.max(.1, ...forti.map(X => Math.min(X.a.iv, .6)))
  const riga = X => `<details class="vriga" data-k="${esc(X.k)}"><summary><span class="vn">${esc(X.l)}<small>${TIPOV[X.tipo]}${X.a && X.a.vuoti >= .005 ? ` · vuoti ${pct(X.a.vuoti, 0)}` : ''}</small></span><span class="vb"><i class="${X.a.iv >= .1 ? 'f' : ''}" style="width:${Math.min(100, X.a.iv / mx * 100).toFixed(1)}%"></i></span><span class="vi">${fmt(X.a.iv, 2)} <small>${X.a.lettura}</small></span></summary></details>`
  const rigaNo = X => `<details class="vriga no" data-k="${esc(X.k)}"><summary><span class="vn">${esc(X.l)}</span><span class="vi">${esc(X.perche)}</span></summary></details>`
  box.innerHTML = `<div><p class="riga-titolo">Legame con il churn: IV</p><div class="vlista">${forti.map(riga).join('') || '<p class="attesa">Nessuna variabile supera IV 0,02.</p>'}</div></div>
    ${deboli.length ? `<details class="apri mini"><summary>Legame nullo<span class="info">${deboli.length}</span></summary><div class="vlista">${deboli.map(riga).join('')}</div></details>` : ''}
    ${no.length ? `<details class="apri mini"><summary>Escluse<span class="info">${no.length}</span></summary><div class="vlista">${no.map(rigaNo).join('')}</div></details>` : ''}
    <div class="azioni" id="v-azioni" hidden><button class="btn" type="button">Ricalcola</button></div>`
  box.querySelectorAll('.vriga').forEach(d => d.addEventListener('toggle', () => {
    if (!d.open || d.dataset.ok) return
    d.dataset.ok = 1; const X = V.find(x => x.k === d.dataset.k), si = X.uso === 'usa', puo = X.a && !X.colonna && !X.leakage
    d.insertAdjacentHTML('beforeend', (X.a && !X.leakage ? dettaglioVariabile(X) : `<div class="vdett"><div class="vstat"><span>Origine: ${esc(X.origine)}</span>${X.a ? `<span>Vuoti fra gli usciti <b>${pct(X.a.vuotiU, 0)}</b>, fra i rimasti <b>${pct(X.a.vuotiR, 0)}</b></span>` : ''}</div></div>`) + (puo ? `<p style="padding-bottom:18px"><button type="button" class="link-btn">${si ? 'Escludi dall’analisi' : 'Usa comunque'}</button></p>` : ''))
    const b = d.querySelector('.link-btn'); if (b) b.onclick = () => { const k = X.k.replace(/_presente$/, ''), chi = X.presenza ? X.k : k; if (si) { S.scelte.escludi.add(chi); S.scelte.usa.delete(chi) } else { S.scelte.usa.add(chi); S.scelte.escludi.delete(chi) } b.textContent = si ? 'Esclusa' : 'Inclusa'; b.disabled = true; $('#v-azioni').hidden = false }
  }))
  $('#v-azioni').querySelector('button').onclick = ricalcola
}
function disegnaPrezzi(box) {
  const E = S.etl, P = E.prodotti, M = E.mercato, media = a => a.reduce((s, x) => s + x, 0) / a.length, linea = r => `${r.categoria} ${String(r.tipo_prezzo).toLowerCase()}`
  const linee = [...new Set(M.map(linea))], mm = Object.fromEntries(linee.map(l => [l, media(M.filter(m => linea(m) === l).map(m => m.prezzo_unitario).filter(x => x != null))])), marchi = ['La tua azienda', ...new Set(M.map(m => m.marchio))].slice(0, 5)
  box.innerHTML = '<div><p class="riga-titolo">Scarto dalla media dei concorrenti</p><div class="chart"><canvas id="g-prezzi"></canvas></div></div>'
  grafico('g-prezzi', { type: 'bar', data: { labels: linee, datasets: marchi.map((mk, i) => ({ label: mk, backgroundColor: COL[i], borderRadius: 4, maxBarThickness: 16, data: linee.map(l => { const v = (i ? M.filter(m => m.marchio === mk) : P).filter(r => linea(r) === l).map(r => r.prezzo_unitario).filter(x => x != null); return v.length ? (media(v) / mm[l] - 1) * 100 : null }) })) },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${sgn(c.raw)}%` } } }, scales: { y: { ticks: { callback: v => (v > 0 ? '+' : '') + v + '%' } }, x: { grid: { display: false } } } } })
}

// ───────────────────────── 2 · Clustering
let nFacce = 0
function faccia(look, churn, colore) {        // aspetto dal profilo, espressione dal churn del gruppo rispetto alla media
  const id = 'fc' + (nFacce++), pelle = '#F2D6BD', ink = '#151412', h = look.colore, umore = churn > S.base * 1.3 ? 'giu' : churn < S.base * .8 ? 'su' : 'pari'
  const dietro = look.capelli === 'lunghi' ? `<path d="M17 30 C16 12, 48 12, 47 30 L48 47 L40 47 L40 28 L24 28 L24 47 L16 47 Z" fill="${h}"/>` : ''
  const capelli = { corti: `<path d="M18.8 30 C16 6, 48 6, 45.2 30 C44 23, 40 20, 32 20 C24 20, 20 23, 18.8 30 Z" fill="${h}"/>`, ciuffo: `<path d="M18.8 30 C15 5, 45 2.5, 46.5 25 C44 21, 38 19, 31 20.5 C26 21.5, 22 23.5, 18.8 30 Z" fill="${h}"/>`, lunghi: `<path d="M18.8 28 C16.5 5.5, 47.5 5.5, 45.2 28 C42 22, 37 19.5, 31 20 C25 20.5, 21 23, 18.8 28 Z" fill="${h}"/>`, raccolti: `<circle cx="32" cy="8.5" r="5.5" fill="${h}"/><path d="M18.8 29 C16.5 5.5, 47.5 5.5, 45.2 29 C43 22.5, 39 20, 32 20 C25 20, 21 22.5, 18.8 29 Z" fill="${h}"/>`, calvo: `<path d="M19.6 31 C19 26, 20 23, 22 22 L22.5 31 Z M44.4 31 C45 26, 44 23, 42 22 L41.5 31 Z" fill="${h}"/>` }[look.capelli] || ''
  const bocca = { su: 'M27 35.5 Q32 40 37 35.5', pari: 'M28 36.5 L36 36.5', giu: 'M27 38.5 Q32 34.5 37 38.5' }[umore], ciglia = umore === 'giu' ? `<path d="M24 25.5 L29 23.6 M35 23.6 L40 25.5" stroke="${ink}" stroke-width="1.4" stroke-linecap="round"/>` : ''
  const corpo = look.cravatta ? `<path d="M8 64 C10 50, 21 46, 32 46 C43 46, 54 50, 56 64 Z" fill="${ink}"/><path d="M26.5 46 L32 54 L37.5 46 Z" fill="#fff"/><path d="M31 48.5 L33 48.5 L34.2 58 L32 61 L29.8 58 Z" fill="#C2410C"/>` : `<path d="M8 64 C10 50, 21 46, 32 46 C43 46, 54 50, 56 64 Z" fill="${colore}"/>`
  return `<svg viewBox="0 0 64 64" class="faccia" aria-hidden="true"><defs><clipPath id="${id}"><circle cx="32" cy="32" r="32"/></clipPath></defs><g clip-path="url(#${id})"><rect width="64" height="64" fill="${colore}22"/>${dietro}${corpo}<rect x="28" y="38" width="8" height="9" fill="${pelle}"/><ellipse cx="32" cy="28.5" rx="12.5" ry="13.5" fill="${pelle}"/>${capelli}<circle cx="27" cy="29" r="1.6" fill="${ink}"/><circle cx="37" cy="29" r="1.6" fill="${ink}"/>${ciglia}${look.occhiali ? `<g fill="none" stroke="${ink}" stroke-width="1.3"><circle cx="27" cy="29" r="4"/><circle cx="37" cy="29" r="4"/><path d="M31 29 L33 29"/></g>` : ''}<path d="${bocca}" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round"/>${look.cuffie ? `<path d="M18 29 C16.5 3.5, 47.5 3.5, 46 29" fill="none" stroke="${ink}" stroke-width="2.6"/><rect x="16" y="26" width="5" height="9" rx="2" fill="${ink}"/><rect x="43" y="26" width="5" height="9" rx="2" fill="${ink}"/>` : ''}</g>${look.stella ? '<path d="M53 4 L55.4 9.2 L61 9.8 L56.8 13.6 L58 19 L53 16.2 L48 19 L49.2 13.6 L45 9.8 L50.6 9.2 Z" fill="#D4A843" stroke="#fff" stroke-width="1"/>' : ''}</svg>`
}
function numeriGruppi() {                     // attivi di oggi, churn osservato, margine annuo medio, score medio
  const E = S.etl, G = S.G, M = S.X ? S.X.M : INS.valore(E, { ...INS.IPOTESI, ...S.eco }).M, fonte = S.X ? S.X.fonte : INS.valore(E, { ...INS.IPOTESI, ...S.eco }).fonte
  const R = Array.from({ length: G.k }, () => ({ attivi: 0, n: 0, u: 0, m: 0, p: 0 })); let tot = 0
  for (let i = 0; i < E.N; i++) { if (E.addestra[i]) { const r = R[G.lab[i]]; r.n++; r.u += E.y[i] } if (E.y[i] === 0) { const r = R[G.labOra[i]]; r.attivi++; r.m += M[i]; if (S.R) r.p += S.R.p[i]; tot++ } }
  return R.map(r => ({ attivi: r.attivi, quota: r.attivi / tot, churn: r.n ? r.u / r.n : 0, margine: fonte === 'medio' ? null : r.m / (r.attivi || 1), score: S.R ? r.p / (r.attivi || 1) : null }))
}
function disegnaGruppi() {
  const G = S.G, N = S.nomi, Q = numeriGruppi(), top = Q.map((q, i) => [q.churn, i]).sort((a, b) => b[0] - a[0])[0]
  $('#clustering-vuoto').hidden = true; $('#clustering-corpo').hidden = false
  passoFatto('clustering', `<b>${G.k}</b> gruppi · churn più alto <b>${esc(N[top[1]].nome)}</b> ${pct(top[0])}`)
  $('#g-algoritmo').innerHTML = G.algoritmi.map(a => `<button type="button" data-v="${a.id}" aria-pressed="${a === G.scelto}">${a.nome}${a === G.consigliato ? '<small>consigliato</small>' : ''}</button>`).join('')
  $('#g-k').innerHTML = G.scelto.prove.filter(p => p.k >= 3).map(p => `<button type="button" data-k="${p.k}" aria-pressed="${p.k === G.scelto.k}">${p.k}</button>`).join('')
  const rifai = async o => { $('#lavoro').hidden = false; Object.assign(S.scelte, o); S.gruppo = 0; await calcolaGruppi(); if (S.R) insight(); disegnaGruppi(); if (S.X) disegnaInsight(); $('#lavoro').hidden = true }
  $('#g-algoritmo').querySelectorAll('button').forEach(b => { b.onclick = () => rifai({ algoritmo: b.dataset.v, k: undefined }) }); $('#g-k').querySelectorAll('button').forEach(b => { b.onclick = () => rifai({ algoritmo: G.scelto.id, k: +b.dataset.k }) })
  $('#g-cards').innerHTML = N.map((g, i) => `<div class="gcard" role="button" tabindex="0" style="--c:${COL[i]}" aria-pressed="${i === S.gruppo}" data-i="${i}"><div class="gtesta">${faccia(g.look, Q[i].churn, COL[i])}<div><small>${g.codice}</small><textarea class="gnome" rows="1" data-i="${i}" aria-label="Nome del gruppo ${g.codice}" title="${g.alternativa ? 'Alternativa: ' + esc(g.alternativa) : ''}">${esc(g.nome)}</textarea></div></div>
    <div class="gfig"><div><b>${pct(Q[i].quota, 0)}</b><span>dei clienti</span></div><div><b style="color:${Q[i].churn > S.base * 1.1 ? 'var(--accent)' : 'inherit'}">${pct(Q[i].churn)}</b><span>churn</span></div>${Q[i].margine != null ? `<div><b>${euro(Q[i].margine)}</b><span>margine annuo</span></div>` : ''}</div><p class="prima">${esc(g.azione)}</p></div>`).join('')
  const scegli = i => { S.gruppo = i; $('#g-cards').querySelectorAll('.gcard').forEach(c => c.setAttribute('aria-pressed', +c.dataset.i === i)); if ($('#p-profili').open) disegnaRadar() }
  $('#g-cards').querySelectorAll('.gcard').forEach(c => { c.onclick = e => { if (!e.target.closest('.gnome')) scegli(+c.dataset.i) }; c.onkeydown = e => { if (e.target === c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); scegli(+c.dataset.i) } } })
  $('#g-cards').querySelectorAll('.gnome').forEach(t => {
    const alto = () => { t.style.height = 'auto'; if (t.scrollHeight) t.style.height = t.scrollHeight + 'px' }; setTimeout(alto, 0); $('#clustering').addEventListener('toggle', alto)
    t.oninput = alto; t.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); t.blur() } }
    t.onchange = () => { const i = +t.dataset.i, v = t.value.replace(/\s+/g, ' ').trim(); if (!v) { t.value = N[i].nome; return } N[i].nome = v; disegnaPannelliGruppi(); if (S.X) disegnaInsight() }
  })
  disegnaPannelliGruppi()
}
function disegnaPannelliGruppi() {
  const G = S.G; if (!S.regole) S.regole = null
  pannello('p-profili', `${G.VC.length} variabili`, disegnaProfili)
  pannello('p-regole', '', disegnaRegole)
  pannello('p-qualita', `stabilità ${fmt(G.scelto.jaccard, 2)} · silhouette ${fmt(G.scelto.sil, 2)}`, disegnaQualita)
}
const tinta = z => { const a = Math.min(1, Math.abs(z) / 1.6); return Math.abs(z) < .25 ? '' : z > 0 ? `background:rgba(194,65,12,${(a * .34).toFixed(2)})` : `background:rgba(0,143,135,${(a * .32).toFixed(2)})` }
function disegnaProfili(box) {
  const P = S.prof, N = S.nomi
  box.innerHTML = `<div class="due"><div><p class="riga-titolo" id="radar-tit"></p><div class="chart alto"><canvas id="g-radar"></canvas></div></div><div class="tab"><table class="calore"><thead><tr><th class="l">Mediana</th>${N.map((g, i) => `<th><i style="background:${COL[i]}"></i>${g.codice}</th>`).join('')}<th>Tutti</th></tr></thead><tbody>${P.righe.filter(r => r.usata).map(r => rigaProfilo(r)).join('')}</tbody></table>
    <details class="apri mini" style="margin-top:14px"><summary>Altre variabili<span class="info">${P.righe.filter(r => !r.usata).length}</span></summary><table class="calore"><tbody>${P.righe.filter(r => !r.usata).map(r => rigaProfilo(r)).join('')}</tbody></table></details><p class="dopo">Colore: scostamento dalla media, arancio sopra, verde sotto.</p></div></div>`
  disegnaRadar()
}
const rigaProfilo = r => `<tr><td class="l">${esc(r.X.l)}</td>${r.gruppi.map(g => `<td class="v" style="${tinta(g.z)}" title="scostamento ${sgn(g.z)} deviazioni standard">${r.X.tipo === 'sino' ? pct(g.valore, 0) : r.X.tipo === 'categoria' ? `${esc(g.valore)}<small>${pct(g.quota, 0)}</small>` : val(r.X, g.valore)}</td>`).join('')}<td class="v">${r.X.tipo === 'sino' ? pct(r.tutti, 0) : val(r.X, r.tutti)}</td></tr>`
function disegnaRadar() {
  const i = S.gruppo, g = S.nomi[i], R = S.prof.righe.filter(r => r.X.tipo !== 'categoria' && (r.usata || ['valore', 'relazione', 'canale', 'prodotto', 'pagamenti'].includes(r.X.fam))).sort((a, b) => b.usata - a.usata).slice(0, 8), v = r => r.X.tipo === 'sino' ? r.gruppi[i].valore * 100 : r.percentili[i], m = r => r.X.tipo === 'sino' ? r.tutti * 100 : 50
  $('#radar-tit').textContent = `${g.codice} · ${g.nome}`
  const corto = l => l.replace(/ in 12 mesi$/, '').replace(/^Acquisti: |^Accessi: /, ''), etich = l => corto(l).split(' ').reduce((a, w) => { const u = a[a.length - 1]; if (u && (u + ' ' + w).length <= 16) a[a.length - 1] = u + ' ' + w; else a.push(w); return a }, [])
  grafico('g-radar', { type: 'radar', data: { labels: R.map(r => etich(r.X.l)), datasets: [{ label: g.nome, data: R.map(v), borderColor: COL[i], backgroundColor: COL[i] + '33', borderWidth: 2, pointRadius: 4, pointBackgroundColor: COL[i] }, { label: 'Tutti i clienti', data: R.map(m), borderColor: '#8C867D', backgroundColor: 'transparent', borderDash: [5, 4], borderWidth: 1.5, pointRadius: 3, pointBackgroundColor: '#8C867D' }] },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { title: t => R[t[0].dataIndex].X.l, label: c => `${c.dataset.label}: ${fmt(c.raw, 0)}${R[c.dataIndex].X.tipo === 'sino' ? '% dei clienti' : ' su 100, posizione nel parco clienti'}` } } }, scales: { r: { min: 0, max: 100, ticks: { stepSize: 25, backdropColor: 'transparent', font: { size: 10 } }, pointLabels: { font: { size: 12 } }, grid: { color: '#E4E0D9' }, angleLines: { color: '#E4E0D9' } } } } })
}
function disegnaRegole(box) {
  const R = S.regole = S.regole || AN.regole(S.etl, S.G)
  box.innerHTML = `<div class="regole">${S.nomi.map((g, i) => { const F = R.foglie.filter(f => f.g === i), L = []; let q = 0; const tot = F.reduce((s, f) => s + f.n, 0); for (const f of F) { if (q >= tot * .85 && L.length) break; L.push(f); q += f.n } return `<div><p><i style="background:${COL[i]}"></i><b>${g.codice} · ${esc(g.nome)}</b></p>${L.length ? `<ul>${L.map(f => `<li>${esc(f.regola.join(', '))}</li>`).join('')}</ul>` : '<ul><li>nessuna regola semplice</li></ul>'}</div>` }).join('')}</div><p class="dopo">Con tutte le regole, elencate nel file Excel, il ${pct(R.accordo, 0)} dei clienti finisce nello stesso gruppo.</p>`
}
function disegnaQualita(box) {
  const G = S.G, L = j => j >= .75 ? 'stabile' : j >= .6 ? 'incerto' : 'non affidabile'
  box.innerHTML = `<div class="due"><div><p class="riga-titolo">Silhouette per numero di gruppi</p><div class="chart"><canvas id="g-sil"></canvas></div></div><div class="tab"><table><thead><tr><th class="l">Algoritmo</th><th>Gruppi</th><th>Silhouette</th><th>Stabilità</th></tr></thead><tbody>${G.algoritmi.map(a => `<tr><td class="l">${a.nome}<small>${a.perche}</small></td><td>${a.k}</td><td>${fmt(a.sil, 2)}</td><td>${fmt(a.jaccard, 2)}<small>${L(a.jaccard)}</small></td></tr>`).join('')}</tbody></table>
    <table style="margin-top:20px"><thead><tr><th class="l">Gruppo</th><th>Stabilità</th></tr></thead><tbody>${S.nomi.map((g, i) => `<tr><td class="l">${g.codice} · ${esc(g.nome)}</td><td>${G.jaccardGruppi[i] == null ? '—' : fmt(G.jaccardGruppi[i], 2)} <small style="display:inline">${G.jaccardGruppi[i] == null ? '' : L(G.jaccardGruppi[i])}</small></td></tr>`).join('')}</tbody></table>
    <p class="dopo" style="margin-top:12px">Stabilità: indice di Jaccard su 100 ricampionamenti. ${G.scelto.sil < .25 ? 'Silhouette bassa: i gruppi sono vicini fra loro.' : ''}</p></div></div>`
  grafico('g-sil', { type: 'line', data: { labels: G.algoritmi[0].prove.map(p => p.k), datasets: G.algoritmi.map((a, i) => ({ label: a.nome, data: a.prove.map(p => p.sil), borderColor: ['#C2410C', '#008F87'][i], backgroundColor: ['#C2410C', '#008F87'][i], borderWidth: 2, pointRadius: a.prove.map(p => p.k === a.k ? 6 : 3) })) },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { title: t => `${t[0].label} gruppi`, label: c => `${c.dataset.label}: ${fmt(c.raw, 2)}` } } }, scales: { x: { grid: { display: false }, title: { display: true, text: 'gruppi' } }, y: { beginAtZero: true, ticks: { callback: v => fmt(v, 2) } } } } })
}

// ───────────────────────── 3 · Score anti churn
const NFASCE = [['Alto', 'Alto rischio'], ['Medio', 'Medio rischio'], ['Basso', 'Basso rischio']], TINTE = { Alto: '#C2410C', Medio: '#E59866', Basso: '#D9D1C4' }
const orizzonte = () => { const D = S.etl.definizioni; return D.modo === 'cessazione' ? `in ${D.esito} mesi` : D.modo === 'inattivita' ? `in ${D.soglia} giorni` : '' }
function motiviTesto(i, n = 3) { return AN.motivi(S.R, S.etl, i, n).map(m => `${m.X.l}: ${m.X.tipo === 'sino' ? (m.valore ? 'sì' : 'no') : m.valore == null ? 'non presente' : valT(m.X, m.valore)}`) }
function disegnaScore() {
  const R = S.R, m = R.scelto, F = NFASCE.map(([f]) => R.attivi.filter(i => R.fascia[i] === f)), M = S.X ? S.X.M : null, alti = F[0].length
  $('#score-vuoto').hidden = true; $('#score-corpo').hidden = false
  passoFatto('score', `<b>${fmt(alti)}</b> clienti ad alto rischio · AUC <b>${fmt(m.auc, 2)}</b> · lift <b>${fmt(m.lift, 1)}×</b>`)
  numeri('#sco-nums', [[fmt(m.auc, 2), 'AUC', m.nome.toLowerCase()], [fmt(m.lift, 1) + '×', 'Lift', 'primo 10% rispetto alla media'], [pct(m.recall, 0), 'Usciti intercettati', 'nel primo 10%'], [fmt(alti), 'Alto rischio', `${orizzonte() ? 'churn ' + orizzonte() : '5% dei clienti attivi'}`, true]])
  $('#sco-omini').innerHTML = [['Alto', 5], ['Medio', 25], ['Basso', 70]].flatMap(([f, n]) => Array(n).fill(OMINO(TINTE[f]))).join('')
  const somma = (I, f) => { let t = 0; for (const i of I) t += f(i); return t }, attese = F.map(I => somma(I, i => R.p[i]))
  const righe = [['Clienti', I => fmt(I.length)], ['Score medio', (I, k) => pct(attese[k] / (I.length || 1))], ['Uscite attese', (I, k) => fmt(attese[k])], ...(M && S.X.fonte !== 'medio' ? [['Margine a rischio', I => euro(somma(I, i => R.p[i] * M[i]))]] : [])]
  $('#sco-fasce').innerHTML = `<table class="fasce"><thead><tr><th></th>${NFASCE.map(([f, l], k) => `<th>${OMINO(TINTE[f])}<b>${pct(F[k].length / (R.attivi.length || 1), 0)}</b><span>${l}</span></th>`).join('')}</tr></thead><tbody>${righe.map(([l, g]) => `<tr><td class="l">${l}</td>${F.map((I, k) => `<td>${g(I, k)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  pannello('p-modelli', `scelto: ${m.nome.toLowerCase()}`, disegnaModelli)
  pannello('p-calibra', 'per decile', disegnaCalibra)
  pannello('p-modello', `${R.usate.length} variabili`, disegnaCoefficienti)
}
function disegnaModelli(box) {
  const R = S.R
  box.innerHTML = `<div class="tab" id="sco-modelli"><table><thead><tr><th class="l">Modello</th><th>AUC in cross-validation</th><th>AUC sul test</th><th>Lift 10%</th><th>Precisione 10%</th><th>Brier</th></tr></thead><tbody>${R.modelli.map(m => `<tr data-id="${m.id}" tabindex="0"><td class="l">${m.nome}${m === R.scelto ? ' <span class="tag" style="color:var(--accent)">scelto</span>' : ''}</td><td>${fmt(m.cv.auc, 3)}</td><td>${fmt(m.auc, 3)}</td><td>${fmt(m.lift, 1)}×</td><td>${pct(m.precisione, 0)}</td><td>${fmt(m.brier, 3)}</td></tr>`).join('')}</tbody></table></div>
    <div class="due"><div><p class="riga-titolo" id="roc-tit"></p><div class="chart"><canvas id="g-roc"></canvas></div></div><div><p class="riga-titolo" id="lift-tit"></p><div class="chart"><canvas id="g-lift"></canvas></div></div></div>
    <p class="dopo">Test: ${fmt(R.test)} clienti mai usati per addestrare. Un modello più complesso si adotta solo se migliora l’AUC di oltre 0,02 in cross-validation e il test lo conferma.</p>`
  const mostra = id => { S.sel = id; box.querySelectorAll('tbody tr').forEach(t => t.classList.toggle('sel', t.dataset.id === id)); curve() }
  box.querySelectorAll('tbody tr').forEach(t => { t.onclick = () => mostra(t.dataset.id); t.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); mostra(t.dataset.id) } } })
  mostra(R.scelto.id)
}
function curve() {
  const R = S.R, sel = R.modelli.find(m => m.id === S.sel) || R.scelto
  $('#roc-tit').textContent = 'Curva ROC · ' + sel.nome; $('#lift-tit').textContent = 'Lift per decile · ' + sel.nome
  grafico('g-roc', { type: 'line', data: { datasets: [...R.modelli.map((m, i) => ({ label: m.nome, data: m.roc, borderColor: m === sel ? COL[i] : COL[i] + '45', backgroundColor: COL[i], borderWidth: m === sel ? 3 : 1.5, pointRadius: 0, order: m === sel ? 0 : 1 })), { label: 'A caso', data: [{ x: 0, y: 0 }, { x: 1, y: 1 }], borderColor: '#B8B1A6', borderDash: [5, 4], borderWidth: 1, pointRadius: 0, order: 2 }] },
    options: { maintainAspectRatio: false, parsing: false, animation: { duration: 250 }, interaction: { mode: 'nearest', intersect: false }, plugins: { legend: { position: 'bottom', labels: { sort: (a, b) => a.datasetIndex - b.datasetIndex } }, tooltip: { callbacks: { title: () => '', label: c => `${c.dataset.label}: usciti ${pct(c.raw.y, 0)}, falsi allarmi ${pct(c.raw.x, 0)}` } } }, scales: { x: { type: 'linear', min: 0, max: 1, title: { display: true, text: 'falsi allarmi' }, ticks: { callback: v => v * 100 + '%' } }, y: { min: 0, max: 1, title: { display: true, text: 'usciti intercettati' }, ticks: { callback: v => v * 100 + '%' } } } } })
  grafico('g-lift', { data: { labels: sel.decili.map(d => d.decile), datasets: [{ type: 'bar', label: 'Lift', data: sel.decili.map(d => d.lift), backgroundColor: sel.decili.map((d, i) => i ? '#B8B1A6' : '#C2410C'), borderRadius: 4, maxBarThickness: 28 }, { type: 'line', label: 'Media', data: sel.decili.map(() => 1), borderColor: '#151412', borderDash: [5, 4], borderWidth: 1, pointRadius: 0 }] },
    options: { maintainAspectRatio: false, animation: { duration: 250 }, plugins: { legend: { display: false }, tooltip: { callbacks: { title: t => `Decile ${t[0].label}`, label: c => c.dataset.label === 'Media' ? 'media = 1' : `${fmt(c.raw, 2)}× · ${pct(sel.decili[c.dataIndex].tasso)} di usciti` } } }, scales: { y: { beginAtZero: true, title: { display: true, text: 'volte la media' } }, x: { grid: { display: false }, title: { display: true, text: 'decile di score' } } } } })
}
function disegnaCalibra(box) {
  const m = S.R.scelto, D = m.decili
  box.innerHTML = `<div class="chart"><canvas id="g-cal"></canvas></div><p class="dopo">Brier ${fmt(m.brier, 3)}, contro ${fmt(m.brierBase, 3)} assegnando a tutti il churn medio. Precisione media ${fmt(m.ap, 2)}.</p>`
  grafico('g-cal', { data: { labels: D.map(d => d.decile), datasets: [{ type: 'bar', label: 'Churn osservato', data: D.map(d => d.tasso * 100), backgroundColor: '#B8B1A6', borderRadius: 4, maxBarThickness: 34, order: 1 }, { type: 'line', label: 'Probabilità prevista', data: D.map(d => d.previsto * 100), borderColor: '#C2410C', backgroundColor: '#C2410C', borderWidth: 2, pointRadius: 4, order: 0 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { title: t => `Decile ${t[0].label}`, label: c => `${c.dataset.label}: ${fmt(c.raw, 1)}%` } } }, scales: { y: { beginAtZero: true, ticks: { callback: v => v + '%' } }, x: { grid: { display: false }, title: { display: true, text: 'decile di score, 1 = rischio più alto' } } } } })
}
function disegnaCoefficienti(box) {
  const C = S.R.coefficienti, mx = Math.max(...C.map(c => Math.abs(c.b)))
  box.innerHTML = `<div class="barre">${C.map(c => { const w = Math.abs(c.b) / mx * 50; return `<div><span>${esc(c.l + (c.dir ? ': ' + c.dir : ''))}</span><span class="b"><i class="${c.b > 0 ? 'acc' : 'teal'}" style="left:${c.b > 0 ? 50 : 50 - w}%;width:${w.toFixed(1)}%;right:auto"></i><u style="left:50%"></u></span><span class="n">${fmt(c.or, 2)}</span></div>` }).join('')}</div>
    <p class="dopo">Odds ratio della regressione logistica per una deviazione standard: sopra 1 il rischio sale, sotto 1 scende. Sono associazioni, non cause.${S.R.scelto.id !== 'logistica' ? ` Lo score viene da ${S.R.scelto.nome.toLowerCase()}; i motivi per cliente da questi coefficienti.` : ''}${S.R.perCoefficiente < 10 ? ` Pochi usciti per ogni coefficiente (${fmt(S.R.perCoefficiente)}): stime incerte.` : ''}</p>`
}

// ───────────────────────── 4 · Marketing insight: score × personas, al massimo 5 azioni
const MOTIVI = window.LumeMotivi
const persona = g => `${S.nomi[g].codice} ${S.nomi[g].nome}`
const diPersone = L => L.filter((q, k) => k < 4 && (q.quota >= .005 || !k)).map(q => `${persona(q.g)} ${pct(q.quota, 0)}`).join(', ')
const motivoTesto = m => m.persona != null ? `Azione fissa di ${persona(m.persona)}: ${pct(m.churn, 0)} ad alto o medio rischio, media ${pct(m.base, 0)}` : `${MOTIVI[m.s.id].l}${m.s.dett ? ` (${m.s.dett !== m.s.X.l ? m.s.dett : m.s.X.l})` : ''}: churn ${pct(m.churn)} contro ${pct(m.base)} medio`
const chiTesto = h => `${quanti(h.n, 'cliente attivo', 'clienti attivi')}: ${fmt(h.alti)} ad alto rischio, ${fmt(h.medi)} a medio`
const azioneDi = id => INS.azione(id, S.etl.settore)
const principali = (az, tot) => Object.entries(az).filter(([, n]) => n >= tot * .15).sort((a, b) => b[1] - a[1]).slice(0, 3)       // azioni che coprono almeno il 15% dei clienti di una cella
function disegnaMatrice(peso, unita) {        // una riga per persona, le fasce dello score in colonna, in ogni cella i numeri delle azioni
  const X = S.X, T = X.matrice, G = S.G, Q = G ? numeriGruppi() : null, num = {}; X.insight.forEach((h, k) => { num[h.id] = k })
  const ord = T.righe.map((r, j) => j).filter(j => T.righe[j].n).sort((a, b) => T.righe[b].indice - T.righe[a].indice)        // prima la persona piu' a rischio
  const cella = (r, f) => {
    const c = r[f], q = c.n / r.n, volte = T.tutti[f] ? q / T.tutti[f] : 0, forza = G && f !== 'Basso' && volte > 1 ? Math.min(1, Math.log2(volte) / 2) * .36 : 0
    return `<div class="c" role="cell" style="--a:${forza.toFixed(3)}"><b>${pct(q)}</b><span>${quanti(c.n, 'cliente', 'clienti')}</span>${f === 'Basso' ? '' : `<span class="quali">${principali(c.az, c.n).map(([z, n]) => `<button type="button" class="nr" data-k="${num[z]}" title="${esc(azioneDi(z).nome)}, ${pct(n / c.n, 0)}" aria-label="Azione ${num[z] + 1}: ${esc(azioneDi(z).nome)}">${num[z] + 1}</button>`).join('')}</span>`}</div>`
  }
  $('#ins-matrice').innerHTML = `<div class="incrocio" role="table" aria-label="Personas e fasce di score"><div class="riga testa" role="row"><span role="columnheader"></span>${NFASCE.map(([f, l]) => `<span role="columnheader">${l}<small>media ${pct(T.tutti[f], 0)}</small></span>`).join('')}<span role="columnheader" class="tot">${unita === 'a rischio' ? 'Margine<small>a rischio</small>' : 'Uscite<small>attese</small>'}</span></div>
    ${ord.map(j => { const r = T.righe[j]; return `<div class="riga" role="row"><div class="chi${G ? '' : ' sola'}" role="rowheader">${G ? `${faccia(S.nomi[j].look, Q[j].churn, COL[j])}<div><small>${S.nomi[j].codice}</small><b>${esc(S.nomi[j].nome)}</b></div>` : '<div><b>Tutti i clienti attivi</b></div>'}</div>${NFASCE.map(([f]) => cella(r, f)).join('')}<div class="tot" role="cell"><b>${peso(r.rischio)}</b></div></div>` }).join('')}</div>
    <p class="dopo">${G ? 'Quota di ogni persona nelle fasce di score, più scura se sopra la media.' : 'Quota dei clienti attivi nelle fasce di score.'}${X.insight.length ? ' I numeri sono le azioni qui sotto.' : ''}</p>`
  $('#ins-matrice').querySelectorAll('.nr').forEach(b => { b.onclick = () => { const d = $(`#ins-lista .ins[data-k="${b.dataset.k}"]`); $('#ins-lista').querySelectorAll('.ins').forEach(x => { x.open = x === d }); d.scrollIntoView({ block: d.offsetHeight > innerHeight - 140 ? 'start' : 'nearest', behavior: 'instant' }) } })
}
function disegnaInsight() {
  const X = S.X, E = S.etl, senzaValore = X.fonte === 'medio', Q = S.G ? numeriGruppi() : null
  const peso = v => senzaValore ? fmt(v / X.ip.medio) : euro(v), unita = senzaValore ? 'uscite attese' : 'a rischio'
  $('#insight-vuoto').hidden = true; $('#insight-corpo').hidden = false
  passoFatto('insight', X.insight.length ? `<b>${X.insight.length}</b> ${X.insight.length === 1 ? 'azione' : 'azioni'} · <b>${peso(X.rischio)}</b> ${senzaValore ? unita : 'di margine a rischio'}` : 'nessun motivo su cui agire')
  disegnaMatrice(peso, unita)
  const ip = X.ip, campo = (k, l, p = '') => `<label class="campo">${l}<input type="number" data-k="${k}" min="0" step="any" value="${ip[k]}" ${p}></label>`
  $('#ins-eco').innerHTML = campo('telefono', 'Costo di una telefonata, €') + campo('email', 'Costo di una email, €') + campo('trattenuti', 'Clienti trattenuti, %', 'max="100"') + campo('controllo', 'Gruppo di controllo, %', 'max="50"') + (X.fonte === 'ricavo' ? campo('margine', 'Margine sul ricavo, %', 'max="100"') : senzaValore ? campo('medio', 'Margine annuo per cliente, €') : '')
  $('#ins-eco').querySelectorAll('input').forEach(i => { i.onchange = () => { const v = parseFloat(i.value); if (!(v >= 0)) { i.value = ip[i.dataset.k]; return } S.eco[i.dataset.k] = v; insight(); disegnaInsight(); if (S.G) disegnaGruppi(); disegnaScore() } })
  $('#p-ipotesi .info').textContent = `telefonata ${fmt(ip.telefono, ip.telefono % 1 ? 2 : 0)} € · clienti trattenuti ${fmt(ip.trattenuti, ip.trattenuti % 1 ? 1 : 0)}%`
  const top = Math.max(...X.insight.map(h => h.rischio), 1), volti = h => h.personas.filter((q, k) => k < 4 && (q.quota >= .1 || !k)).map(q => faccia(S.nomi[q.g].look, Q[q.g].churn, COL[q.g])).join('')
  $('#ins-lista').innerHTML = X.insight.map((h, k) => { const z = azioneDi(h.id); return `<details class="ins" data-k="${k}"><summary><span class="nr">${k + 1}</span><b class="tit">${z.nome}<small>${quanti(h.n, 'cliente', 'clienti')}</small></b><span class="volti" title="${esc(diPersone(h.personas))}">${volti(h)}</span><span class="peso"><i style="width:${(h.rischio / top * 100).toFixed(1)}%"></i></span><span class="eur">${peso(h.rischio)}<small>${unita}</small></span></summary>${schedaInsight(h, z)}</details>` }).join('')
  $('#ins-lista').querySelectorAll('input[data-c]').forEach(i => { const h = X.insight[+i.closest('.ins').dataset.k]; const o = S.resp[h.id] = S.resp[h.id] || {}; i.value = o[i.dataset.c] || ''; i.onchange = () => { o[i.dataset.c] = i.value } })
  const r = X.ritorno; $('#p-ritorno').hidden = !r
  if (r) pannello('p-ritorno', `${quanti(r.n, 'cliente', 'clienti')}${senzaValore ? '' : ` · ${euro(r.perso)} già persi`}`, box => { const z = azioneDi('uscito'); box.innerHTML = `<dl class="scheda" style="padding-bottom:0"><dt>Chi</dt><dd>${quanti(r.n, 'cliente uscito', 'clienti usciti')} ${orizzonte()}${r.motivi.length ? `: ${r.motivi.slice(0, 4).map(([m, n]) => `${esc(m)} ${fmt(n)}`).join(', ')}` : ''}</dd><dt>Azione</dt><dd class="forte">${z.testo}</dd><dt>Misura</dt><dd>${z.m}</dd>${z.studio ? `<dt>Studio</dt><dd>${studio(z.studio)}</dd>` : ''}</dl>` })
  const L = S.lista = INS.lista(E, S.R, S.G, X), cont = L.dentro.length - L.controllo.size, pm = L.dentro.length ? L.dentro.reduce((s, i) => s + S.R.p[i], 0) / L.dentro.length : 0, min = INS.differenzaMinima(pm, cont, L.controllo.size), att = pm * ip.trattenuti / 100, st = INS.primoTest(E.settore)
  $('#p-test .info').textContent = `${fmt(cont)} da contattare · ${fmt(L.controllo.size)} di controllo`
  $('#ins-test').innerHTML = L.dentro.length ? `<dl class="scheda" style="padding-bottom:0"><dt>Lista</dt><dd>${fmt(cont)} da contattare, ${fmt(L.controllo.size)} di controllo estratti a caso</dd><dt>Esclusi</dt><dd>${L.fuori.length ? `${fmt(L.fuori.length)}: ${motiviEsclusione(L)}` : X.filtro.haConsensi ? 'nessuno' : 'nessuno. Nei dati non ci sono colonne sui consensi: vanno verificati prima del contatto'}</dd>${X.senza ? `<dt>Senza azione</dt><dd>${quanti(X.senza, 'cliente a rischio', 'clienti a rischio')}, nessun motivo netto nello score</dd>` : ''}<dt>Effetto rilevabile</dt><dd>${min ? `una riduzione del churn di almeno ${fmt(min * 100, 1)} punti, da ${pct(pm)}${att < min ? `. Per vederne ${fmt(att * 100, 1)}, l’effetto ipotizzato, servono circa ${fmt(INS.clientiPerGruppo(pm, pm - att))} clienti per gruppo` : ''}` : 'la lista è troppo piccola per misurare un effetto'}</dd><dt>Studio</dt><dd>${studio(st)}</dd></dl>` : '<p class="attesa">Nessun cliente da contattare con questi costi.</p>'
  $('#scarica-lista').disabled = !L.dentro.length
}
const motiviEsclusione = L => { const m = new Map(); for (const x of L.fuori) m.set(x.motivo, (m.get(x.motivo) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${fmt(n)} ${k}`).join(', ') }
const studio = s => `${s.t}. <a href="${s.u}" target="_blank" rel="noopener">${esc(s.f)}</a> (${esc(s.s)})`
function schedaInsight(h, z) {
  const senzaValore = S.X.fonte === 'medio', canali = [h.telefono && `${fmt(h.telefono)} per telefono`, h.email && `${fmt(h.email)} per email o app`].filter(Boolean).join(', ')
  return `<dl class="scheda"><dt>Chi</dt><dd>${chiTesto(h)}</dd>${h.personas.length ? `<dt>Personas</dt><dd>${esc(diPersone(h.personas))}</dd>` : ''}
    <dt>${h.motivi.length > 1 ? 'Motivi' : 'Motivo'}</dt><dd>${h.motivi.slice(0, 3).map(m => `${esc(motivoTesto(m))}${h.motivi.length > 1 ? ` <i>${quanti(m.n, 'cliente', 'clienti')}</i>` : ''}`).join('<br>')}</dd>
    <dt>Azione</dt><dd class="forte">${z.testo}</dd><dt>Canale</dt><dd>${canali}</dd>
    <dt>Test</dt><dd>${h.contattabili ? `${fmt(h.contatto)} contattati, ${fmt(h.controllo)} di controllo, assegnati a caso${h.minima ? `. Si vede una riduzione di almeno ${fmt(h.minima * 100, 1)} punti` : '. Troppo pochi per un test separato: si leggono con il primo test'}` : 'nessun cliente contattabile'}</dd>
    <dt>Misura</dt><dd>${z.m}</dd>
    <dt>Regola di decisione</dt><dd>${h.pareggio != null ? `estendere se il churn scende di almeno ${fmt(Math.max(h.pareggio * 100, .1), 1)} punti, il pareggio dei costi${senzaValore ? '' : `. Con il ${fmt(S.X.ip.trattenuti)}% di clienti trattenuti il ritorno netto è ${euro(h.netto)}`}` : 'dopo la prima lettura a 3 mesi'}</dd>
    ${z.studio ? `<dt>Studio</dt><dd>${studio(z.studio)}</dd>` : ''}<dt>Responsabile</dt><dd><input type="text" data-c="chi" placeholder="nome" aria-label="Responsabile"> <input type="date" data-c="quando" aria-label="Data"></dd></dl>`
}

// ───────────────────────── file Excel
const foglioDa = (righe, larg, formati) => { const ws = XLSX.utils.aoa_to_sheet(righe); ws['!cols'] = larg.map(w => ({ wch: w })); if (formati) for (const c in formati) for (let r = 1; r < righe.length; r++) { const x = ws[XLSX.utils.encode_cell({ r, c: +c })]; if (x && x.t === 'n') x.z = formati[c] } if (righe.length > 2) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: righe.length - 1, c: righe[0].length - 1 } }) }; return ws }
function salvaExcel(nome, fogli) { const wb = XLSX.utils.book_new(); for (const [n, ws] of fogli) XLSX.utils.book_append_sheet(wb, ws, n); XLSX.writeFile(wb, nome, { compression: true, bookSST: true }) }
const conAttesa = (testo, f) => async () => { $('#lavoro').hidden = false; await fase(testo); try { f() } catch (e) { console.error(e); stato('File non creato: ' + e.message, true) } $('#lavoro').hidden = true }
const arr = (x, d = 4) => x == null || Number.isNaN(x) ? null : Math.round(x * 10 ** d) / 10 ** d
$('#scarica-etl').onclick = conAttesa('Report ETL…', () => {
  const E = S.etl, D = E.definizioni, usate = E.variabili.filter(X => X.a && !X.leakage && !X.colonna)
  const riep = [['Voce', 'Valore'], ['Unità di analisi', 'Cliente, una riga'], ['Settore', SETTORI[E.settore].nome], ['File', S.file.map(f => f.nome).join(', ')], ['Data di riferimento T', E.haDate ? ETL.itData(E.T) : 'non presente nei dati'],
    ['Evento di churn', { cessazione: 'Data di uscita', stato: `Stato: ${E.campi.stato ? E.campi.stato.c.nome : ''}`, inattivita: `Nessun acquisto da ${D.soglia} giorni` }[D.modo]], ['Finestra di esito', D.esito ? `${D.esito} mesi, dal ${ETL.itData(D.da)}` : D.modo === 'inattivita' ? `${D.soglia} giorni, dal ${ETL.itData(E.T0)}` : 'non applicabile'], ['Finestra di osservazione dei movimenti', '12 mesi'], ['Intervallo operativo', D.intervallo ? `${D.intervallo} giorni prima dell’uscita non contati` : 'non applicato'], ['Variabili degli usciti', D.disegno === 'prospettico' ? 'alla stessa data dei rimasti' : 'lette alla data di uscita, i movimenti fino all’inizio dell’intervallo operativo'],
    ['Disegno', D.disegno === 'prospettico' ? 'Prospettico: variabili a T, esito dopo' : 'Retrospettivo: usciti nella finestra contro attivi di oggi. Rischio di leakage per i campi aggiornati all’uscita'], ['Churn', arr(S.base)], ['Usciti', S.var.usciti], [], ['Righe', 'Quante'], ...E.imbuto, [], ['Uscite escluse perché non evitabili', 'Quante'], ...D.uscite.filter(u => u.esclusa).map(u => [u.motivo.toLowerCase() === String(u.esclusa).toLowerCase() ? u.motivo : `${u.motivo} (${u.esclusa})`, u.n]), [], ['Avvisi', ''], ...E.avvisi.map(a => [a, ''])]
  const tab = [['Tabella', 'File', 'Tipo', 'Righe', 'Colonne', 'Righe collegate ai clienti'], ...S.P.tabelle.map(t => { const c = E.collegate.find(x => x.t === t && !x.stessa); return [t.nome, t.file, t === E.principale ? 'clienti' : t.tipo || 'non collegata', t.n, t.colonne.length, c ? c.trovate : null] })]
  const cor = [['Correzione', 'Tabella', 'Colonna', 'Quanti', 'Esempio prima', 'Esempio dopo'], ...E.corr.map(c => [ETL.CORREZIONI[c.tipo] || c.tipo, c.tab.nome, c.col.nome, c.n, c.da, c.a])]
  const diz = [['Variabile', 'Tipo', 'Unità', 'Origine', 'Regola di calcolo', 'Vuoti', 'Uso', 'Motivo'], ...E.variabili.map(X => [X.l, TIPOV[X.tipo], X.unita, X.origine, X.regola, arr(X.a ? X.a.vuoti : X.vuoti), X.uso === 'usa' ? (X.a.iv >= AN.SOGLIE.ivMin ? 'analisi e score' : 'analisi') : 'esclusa', X.uso === 'usa' && X.a.iv < AN.SOGLIE.ivMin ? 'IV sotto 0,02: fuori dalla regressione' : X.perche || ''])]
  const ana = [['Variabile', 'IV', 'Lettura', 'AUC', 'V di Cramér', 'Test', 'p', 'Significativa (Bonferroni)', 'Vuoti fra i rimasti', 'Vuoti fra gli usciti', 'Minimo', 'Primo quartile', 'Mediana', 'Terzo quartile', 'Massimo', 'Anomali (IQR 1,5)'], ...E.variabili.filter(X => X.a && !X.colonna).sort((a, b) => b.a.iv - a.a.iv).map(({ l, a }) => [l, arr(a.iv), a.lettura, arr(a.auc), arr(a.cramer), a.test, a.p, a.significativa ? 'sì' : 'no', arr(a.vuotiR), arr(a.vuotiU), arr(a.min), arr(a.q1), arr(a.mediana), arr(a.q3), arr(a.max), a.anomali ?? null])]
  const cla = [['Variabile', 'Classe', 'Clienti', 'Usciti', 'Churn'], ...usate.flatMap(X => X.a.nomi.map((c, k) => [X.l, c, X.a.n[k], X.a.usciti[k], X.a.n[k] ? arr(X.a.usciti[k] / X.a.n[k]) : null]))]
  const DV = E.variabili.filter(X => X.a && !X.presenza && !X.leakage && X.tipo !== 'personale'), dat = [['id_cliente', 'data_riferimento', 'churn', ...DV.map(X => X.l + (X.unita ? ` (${X.unita})` : ''))]]
  for (let i = 0; i < E.N; i++) if (E.addestra[i]) dat.push([E.id[i], E.haDate ? ETL.itData(E.definizioni.disegno === 'prospettico' ? E.T0 : E.fine[i]) : '', E.y[i], ...DV.map(X => { const v = X.v[i]; return typeof v === 'number' ? arr(v, Math.abs(v) >= 1 ? 2 : 4) : v })])
  salvaExcel('lume_report_etl.xlsx', [['Riepilogo', foglioDa(riep, [44, 70])], ['Tabelle', foglioDa(tab, [26, 30, 16, 12, 12, 26])], ['Correzioni', foglioDa(cor, [34, 22, 26, 12, 28, 28])], ['Dizionario', foglioDa(diz, [38, 14, 10, 34, 46, 9, 18, 46], { 5: '0.0%' })], ['Analisi variabili', foglioDa(ana, [38, 9, 15, 9, 12, 15, 12, 16, 12, 12, 12, 12, 12, 12, 12, 12], { 1: '0.000', 3: '0.000', 4: '0.000', 6: '0.0E+00', 8: '0.0%', 9: '0.0%' })], ['Churn per classe', foglioDa(cla, [38, 26, 12, 12, 10], { 4: '0.0%' })], ['Dataset', foglioDa(dat, [16, 12, 8, ...DV.map(() => 16)])]])
})
$('#scarica').onclick = conAttesa('Score per cliente…', () => {
  const E = S.etl, R = S.R, X = S.X, m = R.scelto, G = S.G, T = E.haDate ? ETL.itData(E.T) : '', att = R.attivi.slice().sort((a, b) => R.p[b] - R.p[a]), v = X.fonte !== 'medio'
  const testa = ['id_cliente', 'Data T', 'Versione', 'Score grezzo', 'Probabilità di churn', 'Fascia', 'Motivo 1', 'Motivo 2', 'Motivo 3', ...(G ? ['Gruppo', 'Nome del gruppo'] : []), ...(v ? ['Margine annuo (€)', 'Margine a rischio (€)'] : [])]
  const righe = att.map(i => { const w = motiviTesto(i); return [E.id[i], T, S.versione, arr(R.grezzo[i]), arr(R.p[i]), R.fascia[i], w[0] || '', w[1] || '', w[2] || '', ...(G ? [S.nomi[G.labOra[i]].codice, S.nomi[G.labOra[i]].nome] : []), ...(v ? [arr(X.M[i], 2), arr(X.M[i] * R.p[i], 2)] : [])] })
  const mod = [['Voce', 'Valore'], ['Modello', m.nome], ['Versione', S.versione], ['Clienti nel train', R.train], ['Clienti nel test', R.test], ['AUC sul test', arr(m.auc)], ['Lift nel primo 10%', arr(m.lift, 2)], ['Precisione nel primo 10%', arr(m.precisione)], ['Recall nel primo 10%', arr(m.recall)], ['Precisione media', arr(m.ap)], ['Brier score', arr(m.brier)], ['Brier assegnando il churn medio', arr(m.brierBase)], ['Usciti per coefficiente', arr(R.perCoefficiente, 0)], ['Fasce', 'Alto: 5% dei clienti attivi con lo score più alto. Medio: 25% successivo. Basso: 70%'], ['Motivi', 'Contributi della regressione logistica rispetto al cliente medio. Sono associazioni, non cause'], [], ['Modelli a confronto', 'AUC in cross-validation', 'AUC sul test', 'Lift 10%'], ...R.modelli.map(z => [z.nome, arr(z.cv.auc), arr(z.auc), arr(z.lift, 2)]), [], ['Variabile', 'Coefficiente standardizzato', 'Odds ratio per una deviazione standard'], ...R.coefficienti.map(c => [c.l + (c.dir ? `, a classi. Più rischio: ${c.dir}` : ''), arr(c.b), arr(c.or, 3)]), [], ['Decile', 'Probabilità prevista', 'Churn osservato', 'Lift'], ...m.decili.map(d => [d.decile, arr(d.previsto), arr(d.tasso), arr(d.lift, 2)])]
  const fogli = [['Score clienti', foglioDa(righe.length ? [testa, ...righe] : [testa], [16, 12, 16, 12, 14, 9, 34, 34, 34, ...(G ? [9, 30] : []), ...(v ? [17, 20] : [])], { 4: '0.0%' })], ['Modello', foglioDa(mod, [40, 60, 22, 12])]]
  if (G) {
    const Q = numeriGruppi(), P = S.prof, W = S.regole = S.regole || AN.regole(E, G), vv = (r, g) => r.X.tipo === 'sino' ? arr(g.valore) : typeof g.valore === 'number' ? arr(g.valore, 3) : g.valore
    const pr = [['Gruppo', ...S.nomi.map(n => n.codice), 'Tutti'], ['Nome', ...S.nomi.map(n => n.nome), ''], ['Azione principale', ...S.nomi.map((n, j) => { const r = X.matrice.righe[j], a = {}; for (const f of ['Alto', 'Medio']) for (const z in r[f].az) a[z] = (a[z] || 0) + r[f].az[z]; const t = Object.entries(a).sort((x, y) => y[1] - x[1])[0]; return t ? azioneDi(t[0]).nome : 'nessuna' }), ''], ['Clienti attivi', ...Q.map(q => q.attivi), R.attivi.length], ['Churn osservato', ...Q.map(q => arr(q.churn)), arr(S.base)], ['Score medio', ...Q.map(q => arr(q.score)), ''], ...(v ? [['Margine annuo medio (€)', ...Q.map(q => arr(q.margine, 2)), '']] : []), ['Stabilità (Jaccard)', ...G.jaccardGruppi.map(x => arr(x, 2)), arr(G.scelto.jaccard, 2)], [], ['Mediana (sì/no: quota di sì)'], ...P.righe.map(r => [r.X.l + (r.usata ? ' *' : ''), ...r.gruppi.map(g => vv(r, g)), typeof r.tutti === 'number' ? arr(r.tutti, 3) : r.tutti]), [], ['Scostamento dalla media, in deviazioni standard'], ...P.righe.map(r => [r.X.l + (r.usata ? ' *' : ''), ...r.gruppi.map(g => arr(g.z, 2))]), [], [`* variabili usate per i gruppi. Algoritmo: ${G.scelto.nome}, ${G.k} gruppi, silhouette ${fmt(G.scelto.sil, 2)}`]]
    fogli.push(['Gruppi', foglioDa(pr, [40, ...S.nomi.map(() => 26), 14])], ['Regole CRM', foglioDa([['Gruppo', 'Nome', 'Condizioni', 'Clienti', 'Quota nello stesso gruppo'], ...W.foglie.map(f => [S.nomi[f.g].codice, S.nomi[f.g].nome, f.regola.join(' E '), f.n, arr(f.quota)])], [9, 30, 100, 12, 24], { 4: '0%' })])
  }
  salvaExcel('lume_score_clienti.xlsx', fogli)
})
$('#scarica-lista').onclick = conAttesa('Lista contatti…', () => {
  const E = S.etl, R = S.R, X = S.X, L = S.lista, G = S.G, v = X.fonte !== 'medio', ip = X.ip, resp = S.resp, perche = c => c.persona != null ? `Azione fissa di ${persona(c.persona)}` : MOTIVI[c.s.id].l
  const lista = [['id_cliente', 'Assegnazione', 'Canale', 'Azione', 'Che cosa fare', 'Scelta per', 'Fascia', 'Probabilità di churn', ...(v ? ['Margine annuo (€)', 'Margine a rischio (€)'] : []), ...(G ? ['Persona'] : []), 'Motivo 1', 'Motivo 2', 'Motivo 3'], ...L.dentro.map(i => { const w = motiviTesto(i), z = azioneDi(X.scelta[i].az); return [E.id[i], L.controllo.has(i) ? 'controllo' : 'contatto', X.canale[i], z.nome, z.testo, perche(X.scelta[i]), R.fascia[i], arr(R.p[i]), ...(v ? [arr(X.M[i], 2), arr(X.M[i] * R.p[i], 2)] : []), ...(G ? [`${S.nomi[G.labOra[i]].codice} ${S.nomi[G.labOra[i]].nome}`] : []), w[0] || '', w[1] || '', w[2] || ''] })]
  const esc1 = [['id_cliente', 'Motivo dell’esclusione'], ...L.fuori.map(x => [E.id[x.i], x.motivo])]
  const sch = [['Azione', 'Chi', 'Personas', 'Motivi', 'Che cosa fare', 'Test', 'Misura', 'Regola di decisione', 'Margine a rischio (€)', 'Responsabile', 'Data', 'Studio', 'Fonte'], ...X.insight.map((h, k) => { const z = azioneDi(h.id), o = resp[h.id] || {}; return [`${k + 1}. ${z.nome}`, chiTesto(h), diPersone(h.personas), h.motivi.map(m => `${motivoTesto(m)} (${quanti(m.n, 'cliente', 'clienti')})`).join('; '), z.testo, `${fmt(h.contatto)} contattati, ${fmt(h.controllo)} di controllo, assegnazione casuale${h.minima ? `; differenza minima rilevabile ${fmt(h.minima * 100, 1)} punti` : ''}`, z.m, h.pareggio != null ? `riduzione minima ${fmt(Math.max(h.pareggio * 100, .1), 1)} punti${v ? `; ritorno netto atteso ${euro(h.netto)}` : ''}` : '', v ? arr(h.rischio, 0) : null, o.chi || '', o.quando ? ETL.itData(Date.parse(o.quando)) : '', z.studio ? `${z.studio.t} (${z.studio.f}, ${z.studio.s})` : '', z.studio ? z.studio.u : ''] })]
  const T = X.matrice, mat = [['Persona', 'Clienti attivi', ...NFASCE.flatMap(([, l]) => [l, `${l}, quota`]), ...(v ? ['Margine a rischio (€)'] : []), 'Rischio rispetto alla media', 'Azioni, alto rischio', 'Azioni, medio rischio'], ...T.righe.map((r, j) => [G ? persona(j) : 'Tutti', r.n, ...NFASCE.flatMap(([f]) => [r[f].n, arr(r.n ? r[f].n / r.n : 0)]), ...(v ? [arr(r.rischio, 0)] : []), arr(r.indice, 2), ...['Alto', 'Medio'].map(f => principali(r[f].az, r[f].n).map(([z, n]) => `${azioneDi(z).nome} ${pct(n / r[f].n, 0)}`).join(', '))])]
  const ist = [['Voce', 'Valore'], ['Da contattare', L.dentro.length - L.controllo.size], ['Controllo, da non contattare', L.controllo.size], ['Scelta dell’azione', 'Una per cliente. Prima i problemi aperti, reclami e ritardi di pagamento; poi l’azione fissa della persona, se ne ha una; altrimenti il motivo che pesa di più nello score'], ['Assegnazione', 'Casuale per cliente, dentro ogni azione, fascia e persona'], ['Costo di una telefonata (€)', ip.telefono], ['Costo di una email (€)', ip.email], ['Clienti trattenuti ipotizzati (%)', ip.trattenuti], ['Regola di contatto', 'Contattare se probabilità × clienti trattenuti × margine è maggiore del costo'], ['Confronto', 'Churn di tutti i clienti assegnati al contatto, anche chi non ha risposto, contro il controllo'], ['Prima lettura', '3 mesi; giudizio finale alla fine della finestra di esito'], ['Altre campagne', 'Nessuna sugli stessi clienti durante il test'], ['Telefonate', 'Verificare il Registro pubblico delle opposizioni'], ['Privacy', 'Regole su dati e contatti da confermare con il responsabile privacy']]
  salvaExcel('lume_lista_contatti.xlsx', [['Lista contatti', foglioDa(lista, [16, 13, 10, 32, 70, 38, 9, 14, ...(v ? [17, 20] : []), ...(G ? [32] : []), 34, 34, 34], { 7: '0.0%' })], ['Esclusi', foglioDa(esc1, [16, 40])], ['Score e personas', foglioDa(mat, [36, 14, 12, 18, 14, 20, 14, 20, ...(v ? [20] : []), 24, 70, 70], { 3: '0.0%', 5: '0.0%', 7: '0.0%' })], ['Azioni', foglioDa(sch, [34, 44, 50, 70, 60, 56, 40, 46, 18, 18, 12, 70, 50])], ['Istruzioni', foglioDa(ist, [36, 90])]])
})
svuotaPassi('etl')
apri()

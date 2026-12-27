/* Lume Index: schema del calcolo, uguale alle slide.
   sequenza(el, righe)   domande una sotto l'altra, con ragionamento, calcolo e fonte dei dati
   esempio(el, dati)     indici 0-100: valore ÷ massimo = punteggio, poi la media nell'esagono
   margine(el, dati)     ISM: prezzo, notti, costi e quello che resta */
(function () {
  const COLORI = { grigio: '#57524B', teal: '#008F87', oliva: '#9A7A0A', magenta: '#C2367A', viola: '#6A55C8', accento: '#C2410C', oro: '#D4A843' }
  const PESI = ['1', '½', '¼', '⅛', '1/16']
  const num = (v, d = 0) => Number(v).toLocaleString('it-IT', { minimumFractionDigits: 0, maximumFractionDigits: d, useGrouping: 'always' })
  const metri = m => m >= 1000 ? num(m / 1000, 2) + ' km' : num(m) + ' m'
  const esa = c => `<i class="lx-esa" style="--c:${COLORI[c] || c}" aria-hidden="true"></i>`
  const FRECCIA = '<svg class="lx-fr" viewBox="0 0 9 6" aria-hidden="true"><path d="M0 0h9L4.5 6z"/></svg>'
  const CASA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.2 12 4.5l8 6.7V20h-5.5v-5.6h-5V20H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>'

  // quanto conta un punto a seconda dei metri dal centro: il peso si dimezza ogni "meta" metri
  function righello(meta, raggio) {
    const t = [[0, '1', 'centro']]
    for (let k = 1; k <= 4 && k * meta <= raggio * 1.001; k++) t.push([k * meta, PESI[k], metri(k * meta)])
    if (t.length === 1) t.push([raggio, num(Math.pow(.5, raggio / meta), 2), metri(raggio)])
    const fine = t[t.length - 1][0]
    return `<div class="lx-righello" role="img" aria-label="${t.map(([, p, d]) => `${d}: conta ${p}`).join(', ')}">${t.map(([m, p, d]) => {
      const q = Math.round(28 * Math.sqrt(Math.pow(.5, m / meta - 1)))
      return `<span style="left:${m / fine * 100}%"><small><u>conta </u>${p}</small>${m ? `<i class="lx-punto" style="width:${q}px;height:${q}px"></i>` : esa('accento')}<small>${d}</small></span>` }).join('')}</div>`
  }
  // negozio, famiglie o cliente, concorrente: due distanze sulla stessa scala
  function strada({ a, b, casa, tu = 'tu', sopra }) {
    const f = a / (a + b) * 100
    return `<div class="lx-strada" role="img" aria-label="${tu}: ${sopra[0]}, ${casa}, concorrente: ${sopra[1]}">
      <span style="left:0"><i class="lx-tu"></i><small>${tu}</small></span><span style="left:${f}%"><i class="lx-casa">${CASA}</i><small>${casa}</small></span><span style="left:100%"><i class="lx-conc"></i><small>concorrente</small></span>
      <em style="left:${f / 2}%">${sopra[0]}</em><em style="left:${(100 + f) / 2}%">${sopra[1]}</em></div>`
  }

  function sequenza(el, righe) {
    el.classList.add('lx')
    el.innerHTML = `<div class="lx-testa"><span></span><span>Domanda e ragionamento</span><span>Calcolo</span><span>Fonte dei dati</span></div><ol class="lx-seq">${
      righe.map((r, i) => `<li class="lx-riga${i === righe.length - 1 ? ' scura' : ''}">${i ? FRECCIA : ''}${esa(r.c)}<div><h4>${r.domanda}</h4><p>${r.perche}</p></div><div class="lx-calc">${r.calcolo}</div><div class="lx-fonte">${r.fonte}</div></li>`).join('')}</ol>`
  }

  const fila = f => `<div class="lx-fila">${esa('oro')}<div><h4>${f.domanda}</h4><p>${f.perche}</p></div>${f.zone.slice(0, 3).map(([n, v], i) => `<div class="lx-posto"><i>${i + 1}</i><span><b>${n}</b><small>${v}</small></span></div>`).join('')}</div>`
  const zone = t => `<div class="lx-zone">${esa('grigio')}<h4>Quali zone confronto?</h4><span>${t}</span></div>`

  function esempio(el, d) {
    el.classList.add('lx')
    el.innerHTML = `<div class="lx-es">${zone(d.zone)}
      <div class="lx-corpo"><div class="lx-voci"><div class="lx-nomi"><span>${d.colonne[0]}</span><span>${d.colonne[1]}</span><span>punteggio</span></div>${
        d.voci.map((v, i) => `<div class="lx-voce${i ? '' : ' prima'}${i === d.voci.length - 1 ? ' ultima' : ''}" style="--c:${COLORI[v.c]}">${esa(v.c)}<div><h4>${v.domanda}</h4><p>${v.dettaglio}</p></div><b class="v">${v.valore}</b><span class="m">÷ ${v.massimo} =</span><div class="lx-pista"><i style="width:${Math.max(0, Math.min(100, v.punti))}%"></i></div><b class="p">${num(v.punti)}</b></div>`).join('')}</div>
        <div class="lx-finale"><div class="lx-grande"><b>${d.finale.valore}</b><span>${d.finale.nome}</span></div><p>${d.finale.somma}</p></div></div>
      ${fila(d.fila)}</div>${d.nota ? `<p class="lx-nota">${d.nota}</p>` : ''}`
  }

  function margine(el, d) {
    el.classList.add('lx')
    const voce = (c, t, s, x) => `<div class="lx-voce">${esa(c)}<div><h4>${t}</h4><p>${s}</p></div>${x}</div>`, formula = (f, v) => `<div class="lx-formula"><span>${f} =</span><b class="v">${v}</b></div>`
    el.innerHTML = `<div class="lx-es lx-margine">${zone(d.zone)}
      <div class="lx-corpo"><div class="lx-voci">${voce('teal', 'La zona è sopra la media?', d.livello.dettaglio, `<div class="lx-livelli"><div><b>${d.livello.prezzi}</b><span>prezzi</span></div><div><b>${d.livello.domanda}</b><span>domanda</span></div></div>`)}
          ${voce('oliva', 'E se gli annunci sono pochi?', d.pochi, '')}${voce('magenta', 'Quanto costa una notte?', d.prezzo.dettaglio, formula(d.prezzo.formula, d.prezzo.valore))}${voce('viola', 'Quante notti si vendono?', d.notti.dettaglio, formula(d.notti.formula, d.notti.valore))}</div>
        <div class="lx-resta"><div>${esa('accento')}<h4>Quanto resta?</h4></div><dl>${d.resta.map(([n, s, v]) => `<div><dt>${n}<small>${s}</small></dt><dd>${v}</dd></div>`).join('')}</dl><div class="lx-finale"><div class="lx-grande euro"><b>${d.finale.valore}</b><span>${d.finale.nome}</span></div></div></div></div>
      ${fila(d.fila)}</div>${d.nota ? `<p class="lx-nota">${d.nota}</p>` : ''}`
  }

  // favo: una zona al centro e quelle intorno, meno accese man mano che ci si allontana (peso a metà ogni 500 m)
  function alveare(giri = 3) {
    const W = 45, H = 52, PASSO = 370, L = W * (2 * giri + 1), A = H * (1.5 * giri + 1), mix = t => '#' + [[21, 34], [20, 184], [18, 171]].map(([a, b]) => Math.round(a + (b - a) * t).toString(16).padStart(2, '0')).join('')
    let o = ''
    for (let r = -giri; r <= giri; r++) for (let q = Math.max(-giri, -r - giri); q <= Math.min(giri, -r + giri); q++) {
      const dx = W * (q + r / 2), dy = H * .75 * r, x = L / 2 + dx, y = A / 2 + dy, t = Math.pow(.5, Math.hypot(dx, dy) / W * PASSO / 500)
      o += `<polygon points="${[[0, -1], [1, -.5], [1, .5], [0, 1], [-1, .5], [-1, -.5]].map(([i, j]) => `${(x + i * W * .46).toFixed(1)},${(y + j * H * .46).toFixed(1)}`).join(' ')}" fill="${q || r ? mix(t) : COLORI.accento}"/>`
    }
    return `<svg viewBox="0 0 ${L} ${A}" role="img" aria-label="Una zona al centro e le zone intorno, sempre meno accese man mano che ci si allontana">${o}</svg>`
  }

  window.LumeSchema = { sequenza, esempio, margine, righello, strada, alveare, metri, COLORI }
})()

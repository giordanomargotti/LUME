/* Sezione riservata. Il contenuto sta cifrato in dati/vademecum.bin (AES-256-GCM) e si apre solo con l'account per cui è stato cifrato:
   la chiave si ricava da un segreto, salvato nell'account, e dall'email. Qui ci sono solo l'apertura e l'impaginazione.
   Si carica in testa alla pagina, perché il link di attivazione (app.html#attiva=…) va letto prima del rinvio al login. */
(function (root) {
  'use strict'
  const FILE = 'dati/vademecum.bin', PRESA = 'lume-attiva', VISTO = 'lume-verificato'
  const leggi = (m, k) => { try { return root[m].getItem(k) } catch { return null } }
  const scrivi = (m, k, v) => { try { v == null ? root[m].removeItem(k) : root[m].setItem(k, v) } catch { /* memoria del browser non disponibile */ } }
  const arrivo = location.hash.match(/^#attiva=([\w-]{43})$/)
  if (arrivo) { scrivi('sessionStorage', PRESA, arrivo[1]); history.replaceState(null, '', location.pathname + location.search) }

  // ── apertura
  async function decifra(segreto, email) {
    const r = await fetch(FILE); if (!r.ok) throw new Error('contenuto non scaricato')
    const d = new Uint8Array(await r.arrayBuffer()), enc = new TextEncoder(), raw = Uint8Array.from(atob(segreto.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
    const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey'])
    const chiave = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('lume-vademecum'), info: enc.encode(email.toLowerCase()) }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.subarray(0, 12) }, chiave, d.subarray(12))))
  }
  async function avvia(sb, utente) {
    const presa = leggi('sessionStorage', PRESA) || leggi('localStorage', PRESA)
    let segreto = presa || utente.user_metadata?.vademecum
    if (!segreto && Date.now() - (leggi('sessionStorage', VISTO) || 0) > 3e5) {      // attivata da poco su un altro dispositivo: i dati della sessione possono essere vecchi. Si chiede al massimo ogni 5 minuti
      scrivi('sessionStorage', VISTO, Date.now())
      try { segreto = (await sb.auth.getUser()).data?.user?.user_metadata?.vademecum } catch { /* senza rete si riprova alla prossima apertura */ }
    }
    if (!segreto) return
    let V
    try { V = await decifra(segreto, utente.email) } catch (e) {
      if (e.name !== 'OperationError') return                   // rete: si riprova alla prossima apertura
      if (presa) { scrivi('sessionStorage', PRESA, null); scrivi('localStorage', PRESA, null); avviso('Questo link è legato a un altro account.') }
      return
    }
    if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }))      // servono anche gli script in fondo alla pagina
    disegna(V)
    if (presa) {
      const { error } = await sb.auth.updateUser({ data: { vademecum: segreto } }).catch(e => ({ error: e }))
      scrivi('localStorage', PRESA, error ? segreto : null); scrivi('sessionStorage', PRESA, null)       // se il salvataggio non riesce si riprova alla prossima apertura
    }
    if (arrivo || (presa && !location.hash)) location.hash = 'vademecum'; else if (/^#(vademecum$|v-)/.test(location.hash)) apri()
  }
  function avviso(t) { const d = document.createElement('div'); d.className = 'avviso'; d.setAttribute('role', 'status'); d.textContent = t; document.body.append(d); setTimeout(() => d.remove(), 7000) }

  // ── impaginazione
  const e = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  const testo = s => s.replace(/`([^`]+)`/g, '<code>$1</code>')
  const tabella = t => `<div class="tab-v ${t.tipo}"><table><thead><tr>${t.testa.map(h => `<th scope="col">${testo(h)}</th>`).join('')}</tr></thead><tbody>${t.righe.map(r => `<tr>${r.map((c, i) => `<td${i && t.testa[i] ? ` data-l="${t.testa[i].replace(/"/g, '&quot;')}"` : ''}>${testo(String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  const pezzo = x => typeof x === 'string' ? testo(x) : Array.isArray(x) ? `<ul>${x.map(s => `<li>${testo(s)}</li>`).join('')}</ul>` : x.svg ? `<div class="schema">${x.svg}</div>` : x.testa ? tabella(x)
    : `<div class="codice"><button type="button">copia</button><pre><code>${e(x.codice)}</code></pre></div>`
  const campo = ([l, x]) => `${l ? `<dt>${l}</dt>` : ''}<dd class="${[l ? '' : 'largo', l === 'Formula' ? 'formula' : ''].join(' ').trim()}">${pezzo(x)}</dd>`
  const voce = v => `<details class="voce" id="t-${v.id}"><summary><span class="n">${v.nome}</span><span class="c">${v.cosa}</span></summary><dl class="scheda">${v.campi.map(campo).join('')}</dl></details>`
  const esagono = i => `<span class="hex"><svg viewBox="0 0 80 80" aria-hidden="true"><polygon points="40,4 71,22 71,58 40,76 9,58 9,22"/><text x="40" y="47" text-anchor="middle">0${i}</text></svg></span>`
  const capitoloHtml = (c, i) => `<details class="passo" id="v-${c.id}"><summary>${esagono(i + 1)}<span class="nome">${c.nome}</span><span class="esito">${c.sotto}</span></summary><div class="corpo">${c.nota ? `<p class="dopo">${c.nota}</p>` : ''}${c.gruppi.map(g => `<section class="gruppo"><h3>${g.nome}</h3>${g.voci.map(voce).join('')}</section>`).join('')}<section class="gruppo fine"><h3>Controllo finale</h3><ul class="spunte">${c.controllo.map(x => `<li>${x}</li>`).join('')}</ul></section></div></details>`

  let M, passi
  function disegna(V) {
    const $ = s => document.querySelector(s), n = V.capitoli.reduce((s, c) => s + c.gruppi.reduce((t, g) => t + g.voci.length, 0), 0)
    $('#aree').insertAdjacentHTML('beforeend', '<a href="#vademecum" data-area="vademecum">Vademecum</a>'); $('#aree').classList.add('tre')
    $('.sottomenu').insertAdjacentHTML('beforeend', `<nav class="wrap" data-menu="vademecum" aria-label="${V.titolo}" hidden>${V.capitoli.map(c => `<a href="#v-${c.id}">${c.menu}</a>`).join('')}</nav>`)
    $('#vista-ism').insertAdjacentHTML('afterend', `<main id="vista-vademecum" hidden><section class="wrap passi" id="v-inizio"><div class="passi-testa"><h2>${V.titolo}</h2><input type="search" id="v-cerca" placeholder="Cerca una tecnica" aria-label="Cerca una tecnica" autocomplete="off" enterkeyhint="search"></div><p class="dopo" id="v-esito" role="status"></p><div id="v-capitoli">${V.capitoli.map(capitoloHtml).join('')}</div><div id="v-fine">${V.fine.map(f => `<details class="apri mini"><summary>${f.nome}</summary><p class="dopo">${f.testo}</p></details>`).join('')}</div></section></main>`)
    VISTE.vademecum = 'Lume · Vademecum'
    M = $('#vista-vademecum'); passi = [...M.querySelectorAll('.passo')]
    const nota = `${n} tecniche. ${V.nota}`, esito = $('#v-esito'); esito.textContent = nota
    passi.forEach(p => p.querySelector('summary').addEventListener('click', ev => {
      if (M.classList.contains('cerca')) return                 // durante la ricerca i capitoli si aprono e chiudono da soli
      ev.preventDefault(); if (p.open) p.open = false; else { capitolo(p.id); history.replaceState(null, '', '#' + p.id) } segnaSezione()
    }))
    M.addEventListener('click', ev => {
      const b = ev.target.closest('.codice button'); if (!b) return
      navigator.clipboard?.writeText(b.nextElementSibling.textContent).then(() => { b.textContent = 'copiato'; setTimeout(() => { b.textContent = 'copia' }, 1500) }).catch(() => {})
    })
    // ricerca: prima nei nomi e nelle parole chiave, poi in tutto il testo. Confronto dall'inizio delle parole, senza accenti
    const piatto = s => ' ' + s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/²/g, '2').replace(/[^a-z0-9]+/g, ' ')
    const voci = V.capitoli.flatMap(c => c.gruppi.flatMap(g => g.voci.map(v => ({ el: $('#t-' + v.id), nome: piatto(v.nome + ' ' + v.cosa + ' ' + v.chiavi), tutto: null }))))
    let aperto = null
    $('#v-cerca').addEventListener('input', ev => {
      const q = piatto(ev.target.value).trim().split(' ').filter(Boolean), cerca = q.length > 0
      if (cerca && !M.classList.contains('cerca')) aperto = passi.find(p => p.open)?.id
      M.classList.toggle('cerca', cerca)
      const ok = campo => new Set(voci.filter(v => q.every(w => v[campo].includes(' ' + w))).map(v => v.el))
      let T = cerca ? ok('nome') : null
      if (cerca && !T.size) { voci.forEach(v => { v.tutto ??= piatto(v.el.textContent) }); T = ok('tutto') }
      voci.forEach(v => { v.el.hidden = cerca && !T.has(v.el); v.el.open = cerca && T.size === 1 && T.has(v.el) })      // un solo risultato: si apre subito
      M.querySelectorAll('.gruppo').forEach(g => { g.hidden = cerca && !g.querySelector('.voce:not([hidden])') })
      passi.forEach(p => { const c = cerca && !!p.querySelector('.voce:not([hidden])'); p.hidden = cerca && !c; p.open = cerca ? c : p.id === aperto })
      $('#v-fine').hidden = cerca
      esito.textContent = !cerca ? nota : T.size ? `${T.size} ${T.size === 1 ? 'tecnica' : 'tecniche'}` : 'Nessuna tecnica trovata.'
    })
  }
  // un capitolo aperto alla volta: si chiudono prima gli altri, così la pagina non salta
  function capitolo(id) {
    const p = passi.find(x => x.id === id); if (!p) return
    const q = M.querySelector('#v-cerca'); if (q.value) { q.value = ''; q.dispatchEvent(new Event('input')) }
    passi.forEach(x => { x.open = x === p }); p.scrollIntoView({ behavior: 'instant' })
  }
  root.LumeVademecum = { avvia, capitolo }
})(window)

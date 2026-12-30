/* Lume Base — funzioni comuni: media, quantile e distanze fra punti, usate dall'ETL e dalla mappa IPC². */
(function (root) {
  'use strict'
  const mean = a => a.reduce((s, v) => s + v, 0) / (a.length || 1)
  function quantile(a, q) {
    const s = a.filter(v => v != null && !isNaN(v)).sort((x, y) => x - y)
    if (!s.length) return NaN
    const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i)
    return s[lo] + (s[hi] - s[lo]) * (i - lo)
  }

  // ───────────────────────── distanze
  function km(lat1, lon1, lat2, lon2) {      // equirettangolare: sufficiente sotto i 50 km
    const k = 111.2, c = Math.cos((lat1 + lat2) / 2 * Math.PI / 180)
    return Math.hypot((lat1 - lat2) * k, (lon1 - lon2) * k * c)
  }
  function piuVicino(lat, lon, punti) {
    let best = Infinity, idx = -1
    for (let i = 0; i < punti.length; i++) {
      const d = km(lat, lon, punti[i].lat, punti[i].lon)
      if (d < best) { best = d; idx = i }
    }
    return { km: best, idx }
  }
  // indice a griglia per cercare il punto piu' vicino senza confrontare tutti i punti (molti clienti, molti concorrenti)
  function indiceVicini(punti, passo = 0.1) {
    if (punti.length < 150) return (lat, lon) => piuVicino(lat, lon, punti)
    const G = new Map(), chiave = (i, j) => i * 100000 + j
    punti.forEach((p, n) => { const k = chiave(Math.floor(p.lat / passo), Math.floor(p.lon / passo)); if (!G.has(k)) G.set(k, []); G.get(k).push(n) })
    return (lat, lon) => {
      const i0 = Math.floor(lat / passo), j0 = Math.floor(lon / passo), passoKm = passo * 111.2 * Math.cos(lat * Math.PI / 180)
      let best = Infinity, idx = -1
      for (let r = 0; r < 60; r++) {
        for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) {
          if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r) continue
          const L = G.get(chiave(i, j)); if (!L) continue
          for (const n of L) { const d = km(lat, lon, punti[n].lat, punti[n].lon); if (d < best) { best = d; idx = n } }
        }
        if (idx >= 0 && best <= r * passoKm) return { km: best, idx }
      }
      return piuVicino(lat, lon, punti)
    }
  }

  root.LumeBase = { mean, quantile, km, piuVicino, indiceVicini }
  if (typeof module !== 'undefined') module.exports = root.LumeBase
})(typeof window !== 'undefined' ? window : globalThis)

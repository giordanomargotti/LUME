// Cifra o decifra la sezione riservata (dati/vademecum.bin). Si apre solo con il segreto e con l'account indicato.
// Il testo in chiaro e il segreto restano fuori dal repository.
//   node strumenti/cifra_vademecum.mjs cifra   testo.json segreto.txt email dati/vademecum.bin    (se segreto.txt manca, lo crea)
//   node strumenti/cifra_vademecum.mjs decifra testo.json segreto.txt email dati/vademecum.bin
import fs from 'node:fs'
const [verso, testo, segreto, email, file] = process.argv.slice(2)
if (!['cifra', 'decifra'].includes(verso) || !file) { console.error('uso: cifra|decifra testo.json segreto.txt email file.bin'); process.exit(1) }
if (!fs.existsSync(segreto)) { if (verso === 'decifra') { console.error('segreto non trovato'); process.exit(1) } fs.writeFileSync(segreto, Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'), { mode: 0o600 }) }
const enc = new TextEncoder(), base = await crypto.subtle.importKey('raw', Buffer.from(fs.readFileSync(segreto, 'utf8').trim(), 'base64url'), 'HKDF', false, ['deriveKey'])
const chiave = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('lume-vademecum'), info: enc.encode(email.trim().toLowerCase()) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
if (verso === 'cifra') {
  const chiaro = JSON.stringify(JSON.parse(fs.readFileSync(testo, 'utf8'))), iv = crypto.getRandomValues(new Uint8Array(12))
  fs.writeFileSync(file, Buffer.concat([iv, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chiave, enc.encode(chiaro)))]))
} else {
  const d = fs.readFileSync(file)
  fs.writeFileSync(testo, new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.subarray(0, 12) }, chiave, d.subarray(12))))
}
console.log(`${verso}: ${fs.statSync(verso === 'cifra' ? file : testo).size} byte`)

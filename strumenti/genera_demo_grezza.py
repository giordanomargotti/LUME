"""Trasforma la demo pulita (genera_demo.py) in un'estrazione grezza, come esce da un CRM.

    python strumenti/genera_demo.py          # crea dati/demo/lume_demo.json pulito
    python strumenti/genera_demo_grezza.py   # lo riscrive grezzo e rifa' l'Excel della demo

I valori restano gli stessi: cambiano la forma e gli errori, cosi' l'ETL dell'app ha qualcosa da correggere
e il risultato si puo' confrontare con i dati puliti. Tutto inventato: email su example.com, telefoni non assegnabili.
Errori messi di proposito: titoli e riga di totale, righe doppie, clienti ripetuti, codici di prova, date in tre formati,
31/12/9999 per chi e' attivo, importi scritti come testo, categorie scritte in piu' modi, vuoti scritti a mano,
99 al posto del voto mancante, sconti su due scale, coordinate scambiate o senza decimali, ticket di disdetta a ridosso dell'uscita.
"""
import argparse, datetime as dt, json, pathlib
import numpy as np

ap = argparse.ArgumentParser()
QUI = pathlib.Path(__file__).resolve().parents[1] / "dati"
ap.add_argument("--da", default=str(QUI / "demo" / "lume_demo.json"))
ap.add_argument("--json", default=str(QUI / "demo" / "lume_demo.json"))
ap.add_argument("--excel", default=str(QUI / "lume_antichurn_dati_demo.xlsx"))
ARG = ap.parse_args()
D = json.loads(pathlib.Path(ARG.da).read_text(encoding="utf-8"))
if "c" not in D["Clienti"]:
    raise SystemExit("Il file di partenza e' gia' grezzo: rigenerare prima quello pulito con genera_demo.py")
rng = np.random.default_rng(314)
C = [dict(zip(D["Clienti"]["c"], r)) for r in D["Clienti"]["r"]]
g = lambda s: dt.date.fromisoformat(s) if s else None
T = max(max(g(c["data_attivazione"]) for c in C), max(g(c["data_cessazione"]) for c in C if c["data_cessazione"]))
INTERVALLO = 30                      # giorni prima dell'uscita che l'ETL non conta
MESI = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"]
R = lambda: rng.random()
uno = lambda L, p=None: L[int(rng.choice(len(L), p=p))]


def data(d):
    if d is None: return None
    x = R()
    return f"{d.day:02d}/{d.month:02d}/{d.year}" if x < .72 else d.isoformat() if x < .96 else f"{d.day}-{MESI[d.month - 1]}-{d.year % 100:02d}"

def euro(x):
    if x is None: return vuoto()
    t = f"{x:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")
    y = R()
    return x if y < .86 else f"{t} €" if y < .95 else f"€ {t}"

vuoto = lambda: uno([None, "n.d.", "N/D", "-", ""], [.70, .12, .06, .07, .05])
FORME = {"Domiciliazione": (["Domiciliazione", "DOMICILIAZIONE", "domiciliazione ", "Domicilazione"], [.90, .06, .037, .003]),
         "Bollettino": (["Bollettino", "BOLLETTINO", "bollettino"], [.92, .05, .03]), "Carta": (["Carta", "CARTA"], [.95, .05]),
         "Privato": (["Privato", "PRIVATO", "privato "], [.93, .05, .02]), "Business": (["Business", "BUSINESS"], [.95, .05])}
forma = lambda s: vuoto() if s in (None, "") else uno(*FORME[s]) if s in FORME else s
sn = lambda s: uno(["Sì", "SI", "S"], [.80, .14, .06]) if s == "Sì" else uno(["No", "NO", "N"], [.80, .14, .06])
def comune(s): x = R(); return s if x < .93 else s.upper() if x < .98 else s.lower() + " "

MOTIVI = ["Prezzo", "Servizio", "Altra offerta", "Trasloco", "Voltura", "Morosità", "Decesso", None]
PM = [.38, .17, .15, .09, .05, .05, .03, .08]
TESTA = ["COD_CLIENTE", "DATA_ATTIVAZIONE", "DATA_CESSAZIONE", "MOTIVO_CESSAZIONE", "OFFERTA", "FATTURATO_MENSILE", "MARGINE_MENSILE", "COMUNE",
         "LATITUDINE", "LONGITUDINE", "TIPO_CLIENTE", "CLASSE_ETA", "CANALE_VENDITA", "SCONTO", "DATA_SCADENZA", "MODALITA_PAGAMENTO", "BOLLETTA_WEB",
         "NUM_PRODOTTI", "N_RECLAMI_12M", "IMPORTO_INSOLUTO", "N_CAMBI_OFFERTA", "N_RETTIFICHE", "N_SOLLECITI", "VAR_CONSUMO_PCT", "AREA_CLIENTI",
         "VOTO_NPS", "EMAIL", "TELEFONO", "CONSENSO_EMAIL", "CONSENSO_TELEFONO", "NON_CONTATTARE", "PAESE", "DATA_AGGIORNAMENTO"]
righe, ticket, scheda = [], [], {}
for k, c in enumerate(C):
    att, ces, sca = g(c["data_attivazione"]), g(c["data_cessazione"]), g(c["data_scadenza_offerta"])
    la, lo, x = c["lat"], c["lon"], R()
    if x < .0024: la, lo = lo, la
    elif x < .0042: la, lo = int(round(la * 1e5)), int(round(lo * 1e5))
    sc, nps = c["sconto_pct"], c["voto_nps"]
    if sc and R() < .02: sc = sc / 100
    elif sc and R() < .04: sc = f"{sc}%"
    if nps is None and R() < .06: nps = 99
    em = c["consenso_marketing"] == "Sì"
    righe.append([c["id_cliente"], data(att), data(ces) if ces else ("31/12/9999" if R() < .35 else None), uno(MOTIVI, PM) if ces else None, c["prodotto"],
                  euro(c["ricavo_mensile"]), euro(c["margine_mensile"]), comune(c["comune"]), la, lo, forma(c["tipo_cliente"]), forma(c["fascia_eta"]),
                  forma(c["canale_acquisizione"]), sc, data(sca), forma(c["metodo_pagamento"]), sn(c["fattura_digitale"]), c["n_prodotti"], c["n_reclami_12m"],
                  c["insoluti_eur"], c["n_cambi_prodotto"], c["n_fatture_rettificate_12m"], c["n_solleciti_12m"], c["var_consumo_pct"], sn(c["area_clienti_web"]), nps,
                  f"c{k + 1}@example.com" if R() < .82 else None, f"+39 000 {k + 1:07d}" if R() < .90 else vuoto(), sn("Sì" if em else "No"),
                  sn("Sì" if (em and R() < .7) or (not em and R() < .1) else "No"), sn("Sì" if R() < .025 else "No"), "Italia",
                  data(ces or T - dt.timedelta(days=int(rng.integers(0, 15))))])
    scheda[c["id_cliente"]] = ces or T          # data dell'ultimo aggiornamento, qui sotto resa piu' vecchia per le schede superate
    fine = ces - dt.timedelta(days=INTERVALLO) if ces else T
    for _ in range(c["n_ticket_12m"] or 0):
        d = fine - dt.timedelta(days=int(rng.integers(0, 364)))
        ticket.append([c["id_cliente"], d, uno(["Telefono", "Email", "Chat", "Sportello"], [.55, .22, .13, .10]), "Aperto" if not ces and (T - d).days < 21 and R() < .5 else "Chiuso"])
    if ces and R() < .6:             # il ticket di disdetta fa parte dell'uscita: l'ETL non deve contarlo
        ticket.append([c["id_cliente"], ces - dt.timedelta(days=int(rng.integers(0, 28))), "Telefono", "Chiuso"])

base = len(righe)
for i in rng.choice(base, 640, replace=False): righe.insert(int(rng.integers(0, len(righe))), list(righe[i]))
vecchi = [r for r in rng.choice(base, 310, replace=False)]
posto = {r[0]: r for r in righe}
for i in vecchi:                     # scheda piu' vecchia dello stesso cliente: vince quella aggiornata dopo
    r = list(posto[C[i]["id_cliente"]]); u = g(C[i]["data_attivazione"])
    r[2] = r[3] = None; r[5] = round((C[i]["ricavo_mensile"] or 50) * .8, 2); r[18] = 0; r[32] = min(scheda[C[i]["id_cliente"]] - dt.timedelta(days=16), u + dt.timedelta(days=3)).strftime("%d/%m/%Y")
    righe.insert(int(rng.integers(0, len(righe))), r)
for i in range(5): r = [None] * len(TESTA); r[0], r[1], r[4], r[31] = f"TEST{i + 1:03d}", "01/01/2025", "Luce Variabile", "Italia"; righe.insert(int(rng.integers(0, len(righe))), r)
tot = [None] * len(TESTA); tot[0] = "TOTALE"; tot[5] = round(sum(c["ricavo_mensile"] or 0 for c in C), 2)
fogli = {"Clienti": [["Estrazione CRM · clienti luce e gas"], [f"Data estrazione: {T.strftime('%d/%m/%Y')}"], [], TESTA, *righe, tot]}
rng.shuffle(ticket)
fogli["Ticket"] = [["ID_TICKET", "COD_CLIENTE", "DATA_APERTURA", "CANALE", "STATO"], *[[f"T{i + 1:06d}", t[0], t[1].strftime("%d/%m/%Y"), t[2], t[3]] for i, t in enumerate(ticket)]]
for n in ["Punti_vendita", "Concorrenti", "Prodotti", "Prezzi_mercato"]: fogli[n] = [D[n]["c"], *D[n]["r"]]
pathlib.Path(ARG.json).write_text(json.dumps(fogli, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

from openpyxl import Workbook
from openpyxl.styles import Font
wb = Workbook(write_only=True)
for n, L in fogli.items():
    ws = wb.create_sheet(n)
    for r in L: ws.append(r)
wb.save(ARG.excel)
print(f"clienti {base}, righe {len(righe)}, ticket {len(ticket)}, T {T}, JSON {pathlib.Path(ARG.json).stat().st_size / 1e6:.1f} MB, Excel {pathlib.Path(ARG.excel).stat().st_size / 1e6:.1f} MB")

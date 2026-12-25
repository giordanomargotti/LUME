"""File di prova per "Dove aprire un B&B": Palermo, Roma e Napoli.

Reale: prezzi e recensioni degli annunci Inside Airbnb (solo medie per esagono), affitti OMI, occupazione e prezzi mese per mese,
       presenze turistiche, passeggeri, abitanti, stazioni ferroviarie.
Posizione approssimata: attrazioni, metro, quartieri, aree con limiti comunali.

Ordine: annunci_bnb.py (annunci e affitti allo stesso formato) → livelli_bnb.cjs (medie per esagono) → questo script.
Uso:    python strumenti/genera_prova_bnb.py --lavoro /tmp/bnb --stazioni /tmp/stations.csv
"""
import argparse, csv, json, os

import h3
import numpy as np
import pandas as pd
import shapely
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

import genera_prova_apertura as g

DATI = g.DATI
MESI = "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split()

# prezzo rilevato = mediana di una camera per due; adeguamento = media dell'anno ÷ mese del rilievo, più aumento fino al 2026
CITTA = {
 "Palermo": dict(cod="082053", comp=2.4, quando="settembre 2026", adeg=118/124, f_adeg="Media dell'anno ÷ settembre (AirROI: 118 ÷ 124 euro)", affitto=9.5, presenze=3112683, passeggeri=9220971, aeroporto="Falcone Borsellino",
   occ=[25.8,36.2,36.9,48.8,53.6,54.3,55.6,65.5,63.7,57.1,35.4,28.8], prezzo=[108,106,109,113,117,122,129,133,124,117,108,110]),
 "Roma": dict(cod="058091", comp=2.08, quando="settembre 2025", adeg=0.977*204/212, f_adeg="-2,3% in un anno (AirDNA) × media dell'anno ÷ settembre (AirROI: 204 ÷ 212 euro)", affitto=19.0, presenze=50383357, passeggeri=51306744, aeroporto="Fiumicino",
   occ=[35.3,48.0,52.6,62.4,67.5,60.6,50.4,51.7,65.2,71.6,49.3,42.1], prezzo=[180,175,195,216,223,219,204,190,212,216,185,194]),
 "Napoli": dict(cod="063049", comp=2.57, quando="dicembre 2024", adeg=1.015*1.023*132/131, f_adeg="+1,5% nel 2025 (ipotesi: come l'inflazione) e +2,3% in un anno (AirDNA) × media dell'anno ÷ dicembre (AirROI: 132 ÷ 131 euro)", affitto=14.9, presenze=4351939, passeggeri=13271522, aeroporto="Capodichino",
   occ=[25.3,33.4,37.0,51.8,53.2,49.4,46.6,51.7,54.5,54.5,35.5,33.7], prezzo=[125,123,127,137,138,137,134,132,132,130,125,131]),
}


def luoghi(t):
    for r in t.strip().split("\n"):
        n, la, lo, p = r.rsplit(" ", 3)
        yield n.strip(), float(la), float(lo), int(p)


# richiamo: 3 internazionale, 2 principale, 1 locale. Coordinate approssimate
ATTRAZIONI = {
'Palermo':"""Cattedrale 38.1143 13.3560 3
Palazzo dei Normanni e Cappella Palatina 38.1109 13.3534 3
Teatro Massimo 38.1202 13.3573 3
Quattro Canti 38.1157 13.3615 3
Fontana Pretoria 38.1154 13.3625 2
Martorana e San Cataldo 38.1148 13.3627 2
Mercato di Ballarò 38.1125 13.3615 2
Vucciria 38.1190 13.3635 2
Mercato del Capo 38.1185 13.3555 1
Palazzo Abatellis 38.1167 13.3713 1
Orto Botanico 38.1125 13.3735 2
Teatro Politeama 38.1250 13.3567 2
Museo archeologico Salinas 38.1207 13.3607 1
Catacombe dei Cappuccini 38.1118 13.3394 2
Castello della Zisa 38.1167 13.3413 1
La Cala 38.1215 13.3675 1
Foro Italico 38.1165 13.3745 1
San Giovanni degli Eremiti 38.1097 13.3546 1
Spiaggia di Mondello 38.2010 13.3260 3
Santuario di Santa Rosalia 38.1680 13.3510 1
Terminal crociere 38.1290 13.3660 1""",
'Roma':"""Colosseo 41.8902 12.4922 3
Foro Romano e Palatino 41.8925 12.4853 3
Pantheon 41.8986 12.4769 3
Fontana di Trevi 41.9009 12.4833 3
Piazza di Spagna 41.9057 12.4823 3
Piazza Navona 41.8992 12.4731 3
Basilica di San Pietro 41.9022 12.4539 3
Musei Vaticani 41.9065 12.4536 3
Castel Sant'Angelo 41.9031 12.4663 2
Campo de' Fiori 41.8956 12.4722 2
Santa Maria in Trastevere 41.8895 12.4697 3
Piazza Venezia e Altare della Patria 41.8946 12.4831 2
Galleria Borghese 41.9142 12.4922 2
Piazza del Popolo 41.9109 12.4763 2
Terme di Caracalla 41.8790 12.4924 1
San Giovanni in Laterano 41.8859 12.5057 2
Santa Maria Maggiore 41.8976 12.4985 2
Circo Massimo 41.8861 12.4851 1
Bocca della Verità 41.8881 12.4814 1
Isola Tiberina e Ghetto 41.8910 12.4777 1
Piazza Madonna dei Monti 41.8951 12.4916 1
Gianicolo 41.8916 12.4611 1
Testaccio 41.8760 12.4740 1
San Paolo fuori le Mura 41.8587 12.4768 1
Catacombe di San Callisto 41.8588 12.5109 1
Appia Antica 41.8560 12.5190 1
MAXXI e Auditorium 41.9285 12.4665 1
Stadio Olimpico 41.9339 12.4547 1
Palazzo della Civiltà, EUR 41.8366 12.4653 1
Scavi di Ostia Antica 41.7554 12.2880 1
Lido di Ostia 41.7310 12.2760 1""",
'Napoli':"""Museo Archeologico Nazionale 40.8535 14.2505 3
Cappella Sansevero 40.8493 14.2549 3
San Gregorio Armeno 40.8502 14.2578 3
Duomo 40.8526 14.2597 2
Napoli Sotterranea 40.8512 14.2567 2
Santa Chiara 40.8468 14.2526 2
Piazza del Gesù 40.8470 14.2515 2
Piazza del Plebiscito 40.8359 14.2486 3
Palazzo Reale e Teatro San Carlo 40.8373 14.2497 2
Galleria Umberto I 40.8383 14.2494 1
Maschio Angioino 40.8385 14.2526 2
Castel dell'Ovo 40.8281 14.2476 2
Quartieri Spagnoli 40.8405 14.2455 2
Certosa di San Martino e Castel Sant'Elmo 40.8436 14.2405 2
Museo di Capodimonte 40.8670 14.2505 2
Catacombe di San Gennaro 40.8610 14.2475 2
Cimitero delle Fontanelle 40.8590 14.2390 1
Lungomare Caracciolo 40.8325 14.2360 2
Molo Beverello, traghetti per le isole 40.8378 14.2553 2
Mergellina 40.8275 14.2190 1
Parco Virgiliano 40.8003 14.1830 1
Gaiola 40.7925 14.1880 1
Stadio Maradona 40.8279 14.1930 1
Città della Scienza 40.8060 14.1740 1""",
}
# capolinea dei collegamenti diretti dall'aeroporto: minuti di viaggio
ARRIVI = {
 "Palermo": [("Palermo Centrale, treno dall'aeroporto", 38.1098, 13.3666, 58), ("Notarbartolo, treno dall'aeroporto", 38.1323, 13.3415, 45)],
 "Roma": [("Termini, Leonardo Express", 41.9009, 12.5012, 32), ("Trastevere, treno FL1", 41.8724, 12.4660, 27), ("Ostiense, treno FL1", 41.8727, 12.4843, 32), ("Tiburtina, treno FL1", 41.9103, 12.5299, 48)],
 "Napoli": [("Napoli Centrale, Alibus", 40.8526, 14.2720, 30), ("Piazza Municipio e porto, Alibus", 40.8396, 14.2533, 45)],
}
VINCOLI = {
 "Napoli": [("Soglia del 70%", "Nell'area regolata del centro storico almeno il 70% della superficie residenziale di ogni edificio deve restare abitazione. Vale per nuovi B&B, affittacamere, case vacanza e affitti brevi: si verifica edificio per edificio.",
            "Comune di Napoli, delibera di Consiglio 129 del 15/9/2026", "27/10/2026"),
            ("Centro storico, da verificare", "Il quartiere è nel centro storico ma non compare tra quelli elencati per la soglia del 70%: chiedi conferma al Comune prima di scegliere l'edificio.",
            "Elenco dei quartieri non ufficiale: fa fede la delibera", "")],
 "Roma": [("Città storica", "Un ufficio o un negozio non può diventare B&B; da abitazione a B&B il passaggio resta libero. In preparazione un regolamento con indice di saturazione per quartiere.",
          "Variante alle norme del piano regolatore, Assemblea Capitolina, 23/7/2026", "23/7/2026")],
}
REGOLE = [  # comune, B&B, affittacamere, nota
 ("Palermo", "Fino a 5 camere e 20 posti letto", "Fino a 6 camere e 24 posti letto", "Nessun limite comunale trovato. Il titolare del B&B deve risiedere nell'immobile."),
 ("Roma", "Fino a 4 camere e 8 posti letto", "Fino a 6 camere", "Il titolare del B&B deve risiedere nell'immobile. Alcune fonti riportano ancora 3 camere: verifica allo sportello SUAP."),
 ("Napoli", "Fino a 4 camere e 8 posti letto", "Fino a 6 camere", "Il titolare del B&B deve abitare nell'immobile. Verifica i requisiti allo sportello SUAP."),
]
# quartieri (nomi di Inside Airbnb) → limite di quella città
AREE = {**{("Napoli", q): 0 for q in ("San Ferdinando", "Avvocata", "San Lorenzo", "Vicaria", "Mercato", "San Carlo all'Arena")},
        **{("Napoli", q): 1 for q in ("San Giuseppe", "Porto", "Pendino", "Montecalvario", "Stella")}, ("Roma", "I Centro Storico"): 0}


def confine(cod):
    a = json.load(open(f"{DATI}/comuni/confini/{cod[:3]}.json"))[cod]
    return unary_union([Polygon([(x, y) for y, x in r]).buffer(0) for r in a])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lavoro", default="/tmp/bnb"); ap.add_argument("--stazioni", default="/tmp/stations.csv")
    ap.add_argument("--out", default=os.path.join(DATI, "lume_bnb_prova.xlsx"))
    a = ap.parse_args()
    liv = json.load(open(a.lavoro + "/livelli.json"))
    omi = pd.read_csv(a.lavoro + "/omi.csv", keep_default_na=False); omi["g"] = shapely.from_wkt(omi.wkt); omi["v"] = (omi["min"].astype(float) + omi["max"].astype(float)) / 2
    zone_nomi = pd.read_csv(a.lavoro + "/quartieri_annunci.csv", keep_default_na=False)
    staz = list(csv.DictReader(open(a.stazioni, encoding="utf-8"), delimiter=";"))

    zone, stazioni = [], []
    for c, k in CITTA.items():
        conf = confine(k["cod"]); L = liv[c]
        O = omi[omi.citta == c].reset_index(drop=True); albero = shapely.STRtree(O.g.values)
        N = zone_nomi[zone_nomi.citta == c]
        r = pd.DataFrame(L["celle"]); r[["lat", "lon"]] = [h3.cell_to_latlng(z) for z in r.z]
        pt = shapely.points(r.lon, r.lat); r["omi"] = O.v.values[albero.nearest(pt)]
        medio = np.average(r.omi, weights=r.ab + 1e-9); r["affitto"] = (r.omi + k["affitto"] - medio).round(1)
        # quartiere più frequente tra i 7 annunci più vicini, per riconoscere le aree con limiti
        t = shapely.STRtree(shapely.points(N.lon, N.lat)); xy = np.column_stack([N.lon, N.lat]); q = N.quartiere.values; lim = []
        for lo, la in zip(r.lon, r.lat):
            d = (xy[:, 0] - lo) ** 2 * .56 + (xy[:, 1] - la) ** 2; i = np.argpartition(d, 7)[:7]
            if d[i].min() > (400 / 111195) ** 2: lim.append(None); continue
            v = (c, pd.Series(q[i]).value_counts().index[0]); lim.append(VINCOLI[c][AREE[v]][0] if v in AREE else None)
        r["vincolo"] = lim
        print(c, "OMI medio 2018 %.1f → aumento +%.1f €/m²" % (medio, k["affitto"] - medio), "| affitti", r.affitto.min(), "-", r.affitto.max(), "| zone con limiti", sum(x is not None for x in lim), "| prezzo camera %.0f" % (L["prezzoCamera"] * k["adeg"]))
        for x in r.sort_values("ab", ascending=False).itertuples():
            zone.append((x.z, c, round(x.lat, 5), round(x.lon, 5), x.ab, x.n if x.n >= 3 else None, x.p if x.n >= 3 else None, x.o if x.n >= 3 else None, x.affitto, x.vincolo))
        gia = []
        for s in staz:
            if s["country"] != "IT" or not s["latitude"] or s["is_city"] == "t" or any(w in s["name"] for w in g.VIA_STAZIONI): continue
            p = (float(s["latitude"]), float(s["longitude"]))
            if conf.contains(Point(p[1], p[0])) and not any(g.m(p, o) < 200 for o in gia): gia.append(p); stazioni.append(("stazione", s["name"], c, *p, None, "Reale: Trainline stations (ODbL)"))
        for n, la, lo in g.elenco(g.METRO[c]):
            if not any(g.m((la, lo), o) < 200 for o in gia): gia.append((la, lo)); stazioni.append(("stazione", "Metro " + n, c, la, lo, None, "Stazione reale, posizione approssimata"))
        stazioni += [("aeroporto", n, c, la, lo, mi, "Tempo di viaggio indicativo") for n, la, lo, mi in ARRIVI[c]]

    wb = Workbook(); ws = wb.active; ws.title = "Istruzioni"
    testi = [("Dove aprire un B&B: file di prova", "t"), ("Palermo, Roma e Napoli.", ""), ("", ""),
      ("Come si calcola", "h"),
      ("Prezzo a notte = prezzo medio di una camera in città × livello di prezzo della zona × mese.", ""),
      ("Notti vendute = giorni del mese × occupazione media in città × livello di domanda della zona.", ""),
      ("Margine per camera = ricavo − commissioni − costi a notte − affitto.", ""), ("", ""),
      ("Cosa è reale", "h"),
      ("Annunci: Inside Airbnb (CC BY 4.0). Palermo settembre 2026, Roma settembre 2025, Napoli dicembre 2024. Qui ci sono solo medie per esagono, calcolate sugli annunci entro 1 km.", ""),
      ("Occupazione e prezzi mese per mese: AirROI, novembre 2025 - ottobre 2026. Presenze 2025: ISTAT. Affitti: Agenzia Entrate - OMI, 2° semestre 2018, portati alla media di novembre 2026 (idealista).", ""), ("", ""),
      ("Cosa è stimato", "h"),
      ("Notti vendute: dalle recensioni degli ultimi 12 mesi, con il metodo Inside Airbnb. Per Palermo quelle dei 12 mesi sono ricavate dal totale. Dove gli annunci sono pochi il livello si completa con attrazioni, stazioni e aeroporto.", ""),
      ("annunci_vicini: annunci entro 1 km, contati la metà a 250 metri, un quarto a 500 e così via.", ""),
      ("Attrazioni, metro, quartieri e aree con limiti comunali: posizione approssimata. Prima di aprire verifica l'edificio in Comune.", ""), ("", ""),
      ("Come usarlo per un'altra città", "h"),
      ("Servono i fogli Citta e Stagionalita. Gli abitanti dei comuni italiani sono già nella pagina; attrazioni e stazioni si cercano su OpenStreetMap.", ""),
      ("Le celle blu si modificano, quelle nere sono formule o dati di origine.", "")]
    for i, (t, s) in enumerate(testi, 1):
        x = ws.cell(i, 1, t); x.alignment = Alignment(wrap_text=True, vertical="top"); x.font = Font(name="Arial", size=14 if s == "t" else 10, bold=s != "", color="C2410C" if s == "h" else "000000")
    ws.column_dimensions["A"].width = 120; ws.sheet_view.showGridLines = False

    g.foglio(wb, "Progetto", ["parametro", "valore", "unita", "significato"], [
        ("nome_progetto", "B&B", "", "Nome mostrato nella pagina"), ("fonte_dati", "prova", "", "Origine dei dati: prova, annunci, stima"), ("camere", 3, "camere", "Camere dell'attività"), ("mq_per_camera", 30, "m²", "Superficie per camera, bagno e spazi comuni compresi (ipotesi)"),
        ("commissione", 0.15, "", "Commissione dei portali sul prezzo (ipotesi)"), ("costo_a_notte", 18, "euro", "Colazione, pulizia e biancheria per notte venduta (ipotesi)"),
        ("costi_fissi", 250, "euro al mese", "Utenze, internet, assicurazione, commercialista, per tutta l'attività (ipotesi)"), ("imposte", 0.23, "", "Sull'utile: primo scaglione IRPEF, da adattare al proprio caso"),
        ("distanza_minima", 1000, "metri", "Distanza minima tra due zone in classifica")], (22, 12, 14, 80), input_col=(2,))
    for r in (6, 9): wb["Progetto"].cell(r, 2).number_format = "0%"

    righe = []
    for i, (c, k) in enumerate(CITTA.items(), 2):
        righe.append((c, k["cod"], k["comp"], round(liv[c]["prezzoCamera"]), k["quando"], round(k["adeg"], 3), f"=ROUND(D{i}*F{i},0)", f"=SUMPRODUCT((Stagionalita!$A$2:$A$37=A{i})*Stagionalita!$D$2:$D$37*Stagionalita!$F$2:$F$37)/365",
                      k["affitto"], k["presenze"], k["passeggeri"], k["aeroporto"], liv[c]["annunci"], k["f_adeg"], "ISTAT, 2025", "Assaeroporti, 2025"))
    g.foglio(wb, "Citta", ["comune", "codice_istat", "componenti_famiglia", "prezzo_rilevato (camera per due)", "mese_rilievo", "adeguamento", "prezzo_camera", "occupazione_media", "affitto_medio (€/m² al mese)", "presenze_turistiche", "passeggeri_aeroporto", "aeroporto", "annunci", "fonte adeguamento", "fonte presenze", "fonte passeggeri"],
             righe, (12, 13, 13, 18, 16, 13, 14, 14, 16, 16, 16, 20, 10, 62, 16, 20), input_col=(1, 2, 3, 4, 6, 9, 10, 11, 12), formati={6: "0.000", 8: "0.0%", 9: "0.0", 10: "#,##0", 11: "#,##0", 13: "#,##0"})
    st = [(c, m + 1, MESI[m], k["occ"][m] / 100, k["prezzo"][m], [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m], "AirROI, novembre 2025 - ottobre 2026") for c, k in CITTA.items() for m in range(12)]
    g.foglio(wb, "Stagionalita", ["comune", "mese", "nome_mese", "occupazione", "prezzo_medio (tutti gli alloggi)", "giorni", "fonte"], st, (12, 8, 14, 14, 18, 9, 42), input_col=(1, 2, 4, 5), formati={4: "0.0%"})
    g.foglio(wb, "Zone", ["zona_h3", "comune", "lat", "lon", "abitanti", "annunci_vicini", "livello_prezzo", "livello_notti", "affitto_mq", "limite_comunale"], zone, (18, 12, 10, 10, 10, 15, 15, 14, 12, 18), formati={5: "#,##0", 6: "0.0", 7: "0.00", 8: "0.00", 9: "0.0"})
    g.foglio(wb, "Attrazioni", ["nome", "comune", "lat", "lon", "richiamo (3 internazionale, 2 principale, 1 locale)", "fonte"], [(n, c, la, lo, p, "Luogo reale, posizione approssimata") for c in CITTA for n, la, lo, p in luoghi(ATTRAZIONI[c])], (42, 12, 11, 11, 22, 38), input_col=(1, 2, 3, 4, 5))
    g.foglio(wb, "Arrivi", ["tipo", "nome", "comune", "lat", "lon", "minuti (dall'aeroporto)", "fonte"], stazioni, (12, 42, 12, 11, 11, 16, 42), input_col=(1, 2, 3, 4, 5, 6), formati={4: "0.00000", 5: "0.00000"})
    g.foglio(wb, "Quartieri", ["nome", "comune", "lat", "lon"], [(n, c, la, lo) for c in CITTA for n, la, lo in g.elenco(g.QUARTIERI[c])], (28, 12, 11, 11))
    g.foglio(wb, "Limiti", ["limite", "comune", "regola", "fonte", "in vigore dal"], [(v[0], c, *v[1:]) for c, w in VINCOLI.items() for v in w], (18, 12, 110, 62, 14))
    g.foglio(wb, "Regole", ["comune", "bed_and_breakfast", "affittacamere", "nota"], REGOLE, (12, 36, 36, 100))
    for n in ("Limiti", "Regole"):
        for r in wb[n].iter_rows(min_row=2):
            for x in r: x.alignment = Alignment(wrap_text=True, vertical="top")
    wb.save(a.out); print("scritto", a.out, os.path.getsize(a.out) // 1024, "KB, zone", len(zone))


if __name__ == "__main__":
    main()

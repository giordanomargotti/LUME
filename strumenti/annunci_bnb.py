"""Primo passo dei dati B&B: porta gli annunci delle tre città allo stesso formato e legge gli affitti OMI.
Scrive file di lavoro che NON vanno pubblicati: Inside Airbnb chiede di non ridistribuire i singoli annunci.

Archivi pubblici usati (da clonare con: GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 <indirizzo>):
  --palermo  github.com/hamidrshabani/sicily-airbnb              data/processed/sicily_clean.csv        settembre 2026
  --roma     github.com/charanadari7/airbnb-rome-data-analysis   Rome_Airbnb_Cleaned_Dataset.csv        settembre 2025
  --napoli   github.com/riccardo-csl/explainable-market-benchmarking-and-price-decision-support-system-for-short-term-rentals
                                                                 data/raw/airbnb/listing_snapshots.csv  dicembre 2024
  --omi      github.com/ondata/quotazioni-immobiliari-agenzia-entrate   affitti OMI, 2° semestre 2018 (citare "Agenzia Entrate - OMI")

Uso: python -I strumenti/annunci_bnb.py --palermo … --roma … --napoli … --omi … --lavoro /tmp/bnb
Poi: node strumenti/livelli_bnb.cjs /tmp/bnb  e  python strumenti/genera_prova_bnb.py --lavoro /tmp/bnb
"""
import argparse, json, os, re, zipfile

import numpy as np
import pandas as pd
import shapely
from shapely.geometry import Polygon
from shapely.ops import unary_union

DATI = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "dati")
COD = {"Palermo": "082053", "Roma": "058091", "Napoli": "063049"}


def confine(cod):
    a = json.load(open(f"{DATI}/comuni/confini/{cod[:3]}.json"))[cod]
    return unary_union([Polygon([(x, y) for y, x in r]).buffer(0) for r in a])


def annunci(a):
    P, R = pd.read_csv(a.palermo), pd.read_csv(a.roma, low_memory=False)
    S = pd.read_csv(a.napoli, low_memory=False); S[["lat", "lon"]] = S["Coordinates"].str.split(",", expand=True).astype(float)
    # Palermo ha solo il totale delle recensioni: i mesi di vita dell'annuncio si ricavano dall'identificativo,
    # con la relazione misurata su Roma, e le recensioni si riportano a 12 mesi
    r = R[(R.reviews_per_month > 0) & (R.number_of_reviews > 3)].copy(); r["mesi"] = r.number_of_reviews / r.reviews_per_month
    n = r[r.id > 5e17]; k = n.groupby(pd.qcut(n.id, 40), observed=True).agg(i=("id", "median"), m=("mesi", lambda v: v.quantile(.97)))
    b = np.polyfit(k.i / 1e18, k.m, 1); mesi_dopo = (pd.Timestamp("2026-09-20") - pd.to_datetime(R.last_review).max()).days / 30.44
    mesi = np.where(P.id > 5e17, b[1] + b[0] * P.id / 1e18 + mesi_dopo, 60.0).clip(1, 60)
    rec = np.where(mesi >= 12, P.number_of_reviews / mesi * 12, P.number_of_reviews)
    s = S[(S.City == "Napoli") & (S.Season == "Early Winter")]
    # Roma 2025 non riporta gli ospiti: si prendono dagli stessi annunci nel 2024 (61%)
    ospiti = S[S.City == "Roma"].drop_duplicates("Listings id", keep="last").set_index("Listings id")["Maximum allowed guests"]
    T = pd.concat([pd.DataFrame(dict(citta="Palermo", lat=P.latitude, lon=P.longitude, tipo=P.room_type, osp=P.accommodates, prezzo=P.price_num, rec=rec)),
                   pd.DataFrame(dict(citta="Roma", lat=R.latitude, lon=R.longitude, tipo=R.room_type, osp=R.id.map(ospiti), prezzo=R.price, rec=R.number_of_reviews_ltm)),
                   pd.DataFrame(dict(citta="Napoli", lat=s.lat, lon=s.lon, tipo=s["Property type"], osp=s["Maximum allowed guests"], prezzo=s.Price, rec=s["Last year reviews"]))], ignore_index=True)
    T["tipo"] = T.tipo.replace({"Entire home": "casa", "Entire home/apt": "casa", "Private room": "camera", "Hotel room": "camera", "Shared room": "condivisa"})
    T = T[T.tipo.isin(["casa", "camera"])]; dentro = np.zeros(len(T), bool)
    for c, cod in COD.items(): i = (T.citta == c).values; dentro[i] = shapely.contains_xy(confine(cod), T.lon.values[i], T.lat.values[i])
    q = pd.concat([pd.DataFrame(dict(quartiere=R.neighbourhood, lat=R.latitude, lon=R.longitude, citta="Roma")), pd.DataFrame(dict(quartiere=s.Neighbourhood, lat=s.lat, lon=s.lon, citta="Napoli")),
                   P[P.town == "Palermo"].pipe(lambda p: pd.DataFrame(dict(quartiere=p.town, lat=p.latitude, lon=p.longitude, citta="Palermo")))])
    return T[dentro], q


def affitti(cartella):
    leggi = lambda n: pd.read_csv(f"{cartella}/data/QI_294577_1_20182_{n}_utf8.csv", dtype=str, keep_default_na=False)      # "NA" è Napoli, non un dato mancante
    v, z = leggi("VALORI"), leggi("ZONE").set_index(["Comune_descrizione", "Zona"]).sort_index()
    v = v[v.Comune_descrizione.isin([c.upper() for c in COD]) & v.Prov.isin(["PA", "RM", "NA"])].copy()
    for c in ("Loc_min", "Loc_max"): v[c] = pd.to_numeric(v[c].str.replace(",", "."), errors="coerce")
    v["p"] = v.Cod_Tip.map({"20": 0, "21": 1, "19": 2, "1": 3})                 # prima le abitazioni civili, poi economiche, signorili, ville
    V = v[v.p.notna() & (v.Loc_min > 0)].sort_values(["LinkZona", "p"]).groupby(["Comune_descrizione", "Zona"]).first(); out = []
    for c in COD:
        k = zipfile.ZipFile(f"{cartella}/kmz/Provincia%20di%20{c.upper()}%202018-2.kmz"); t = k.read([x for x in k.namelist() if x.upper().endswith(f"COMUNE DI {c.upper()} 2018-2.KML")][0]).decode("utf-8", "ignore")
        for x in re.findall(r"<Placemark.*?</Placemark>", t, re.S):
            cz = re.search(r'<Data name="CODZONA">.*?<value>(.*?)</value>', x, re.S); an = []
            for co in re.findall(r"<outerBoundaryIs>.*?<coordinates>(.*?)</coordinates>", x, re.S):
                p = np.array([list(map(float, q.split(",")[:2])) for q in co.split()])
                if len(p) > 3: an.append(Polygon(p).buffer(0))
            if cz and an and (c.upper(), cz.group(1).strip()) in V.index:
                kz = (c.upper(), cz.group(1).strip()); w = V.loc[kz]
                out.append(dict(citta=c, zona=kz[1], nome=str(z.loc[[kz]].Zona_Descr.iloc[0]).strip("'"), fascia=w.Fascia, min=w.Loc_min, max=w.Loc_max, tipo=w.Descr_Tipologia, wkt=unary_union(an).wkt))
    return pd.DataFrame(out)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    for n in ("palermo", "roma", "napoli", "omi"): ap.add_argument("--" + n, required=True)
    ap.add_argument("--lavoro", default="/tmp/bnb"); a = ap.parse_args(); os.makedirs(a.lavoro, exist_ok=True)
    T, q = annunci(a); T[["citta", "lat", "lon", "tipo", "osp", "prezzo", "rec"]].to_csv(a.lavoro + "/annunci.csv", index=False); q.to_csv(a.lavoro + "/quartieri_annunci.csv", index=False)
    O = affitti(a.omi); O.to_csv(a.lavoro + "/omi.csv", index=False)
    print(T.groupby(["citta", "tipo"]).agg(annunci=("lat", "size"), prezzo=("prezzo", "median")).round(0)); print("zone OMI", O.citta.value_counts().to_dict())

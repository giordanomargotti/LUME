"""Popolazione reale per esagono H3 e confini dei comuni, per "Dove aprire un punto vendita".

Fonti
- Popolazione a 100 m, censimento 2021: griglia JRC-Eurostat, tasselli di github.com/jgaffuri/europop100m
- Confini dei comuni al 1 gennaio 2026: ISTAT (CC BY), da github.com/openpolis/geojson-italy

Uso
  pip install pyarrow pyproj shapely h3 numpy
  python strumenti/popolazione_h3.py --lavoro /tmp/pop            # scarica (circa 11 MB + 36 MB) e scrive in dati/

Scrive
  dati/comuni/indice.json            [nome, sigla provincia, codice ISTAT, abitanti 2021, lat, lon]
  dati/comuni/confini/<prov>.json    { codice ISTAT: [ [ [lat, lon], ... ], ... ] }   anelli esterni semplificati a 60 m
  dati/popolazione/indice.json       elenco dei file di popolazione
  dati/popolazione/<h3 ris. 4>.json  { "p": posizioni (differenze) degli esagoni ris. 9 nel padre, "n": abitanti }
"""
import argparse, json, os, subprocess
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import h3.api.numpy_int as h3i
import h3
import numpy as np
import pyarrow.parquet as pq
import shapely
from pyproj import Transformer
from shapely.geometry import shape
from shapely.strtree import STRtree

RAW = "https://raw.githubusercontent.com"
LATO, ORIG = 25600, 900000            # tasselli da 256 celle x 100 m, EPSG:3035
A = Transformer.from_crs(4326, 3035, always_xy=True)
R = Transformer.from_crs(3035, 4326, always_xy=True)
RIS, PADRE = 9, 4


def scarica(url, f):
    if os.path.exists(f) or os.path.exists(f + ".no"):
        return
    r = subprocess.run(["curl", "-s", "-m", "300", "-o", f, "-w", "%{http_code}", url], capture_output=True, text=True)
    if r.stdout != "200":
        if os.path.exists(f):
            os.remove(f)
        if r.stdout != "404":
            raise SystemExit(f"{url}: errore {r.stdout}")
        open(f + ".no", "w").close()   # tassello di solo mare


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lavoro", default="/tmp/pop")
    ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "dati"))
    a = ap.parse_args()
    os.makedirs(a.lavoro + "/t", exist_ok=True)
    fc = a.lavoro + "/comuni.geojson"
    scarica(f"{RAW}/openpolis/geojson-italy/master/geojson/limits_IT_municipalities.geojson", fc)
    com = json.load(open(fc))["features"]

    # poligoni in metri e tasselli da scaricare
    poli, tasselli = [], set()
    for f in com:
        g = shapely.transform(shape(f["geometry"]), lambda c: np.column_stack(A.transform(c[:, 0], c[:, 1])))
        g = shapely.make_valid(g)
        poli.append(g)
        x0, y0, x1, y1 = g.bounds
        for tx in range(int((x0 - ORIG) // LATO), int((x1 - ORIG) // LATO) + 1):
            for ty in range(int((y0 - ORIG) // LATO), int((y1 - ORIG) // LATO) + 1):
                tasselli.add((tx, ty))
    with ThreadPoolExecutor(3) as ex:
        list(ex.map(lambda t: scarica(f"{RAW}/jgaffuri/europop100m/main/pub/JRC_100m/100/{t[0]}/{t[1]}.parquet",
                                      f"{a.lavoro}/t/{t[0]}_{t[1]}.parquet"), sorted(tasselli)))

    X, Y, N = [], [], []
    for tx, ty in tasselli:
        f = f"{a.lavoro}/t/{tx}_{ty}.parquet"
        if not os.path.exists(f):
            continue
        t = pq.read_table(f)
        X.append(ORIG + tx * LATO + (t["x"].to_numpy() + 0.5) * 100)
        Y.append(ORIG + ty * LATO + (t["y"].to_numpy() + 0.5) * 100)
        N.append(t["POP_2021"].to_numpy())
    X, Y, N = np.concatenate(X), np.concatenate(Y), np.concatenate(N)

    # comune di ogni cella: solo per i totali di controllo
    albero = STRtree(poli)
    ip, ig = albero.query(shapely.points(X, Y), predicate="intersects")
    per_com = np.zeros(len(poli)); np.add.at(per_com, ig, N[ip])
    dentro = np.zeros(len(X), bool); dentro[ip] = True
    # si tengono anche le celle fuori confine (coste, stati vicini) entro i tasselli: servono ai bacini di bordo

    lon, lat = R.transform(X, Y)
    celle = np.fromiter((h3i.latlng_to_cell(b, c, RIS) for b, c in zip(lat, lon)), dtype=np.uint64, count=len(lat))
    u, inv = np.unique(celle, return_inverse=True)
    n = np.zeros(len(u)); np.add.at(n, inv, N)
    file = defaultdict(list)
    for c, v in zip(u.tolist(), n.astype(int).tolist()):
        p = h3i.cell_to_parent(c, PADRE)
        file[p].append((h3i.cell_to_child_pos(c, PADRE), v))
    d = a.out + "/popolazione"; os.makedirs(d, exist_ok=True)
    for p, v in file.items():
        v.sort()
        pos = [k for k, _ in v]
        json.dump({"p": [pos[0]] + [b - a_ for a_, b in zip(pos, pos[1:])], "n": [k for _, k in v]},
                  open(f"{d}/{h3.int_to_str(p)}.json", "w"), separators=(",", ":"))

    json.dump(sorted(h3.int_to_str(p) for p in file), open(d + "/indice.json", "w"), separators=(",", ":"))

    # confini semplificati, un file per provincia, e indice dei comuni
    prov, indice = defaultdict(dict), []
    for f, g, pop in zip(com, poli, per_com):
        q = f["properties"]
        s = shapely.simplify(g, 60)
        anelli = []
        for pz in (s.geoms if hasattr(s, "geoms") else [s]):
            if pz.geom_type != "Polygon" or pz.area < 20000:
                continue
            c = np.array(pz.exterior.coords); lo, la = R.transform(c[:, 0], c[:, 1])
            anelli.append([[round(x, 5), round(y, 5)] for x, y in zip(la, lo)])
        cod = q["com_istat_code"]
        prov[cod[:3]][cod] = anelli
        cx, cy = R.transform(*g.representative_point().coords[0])
        indice.append([q["name"], q["prov_acr"], cod, int(pop), round(cy, 4), round(cx, 4)])
    d = a.out + "/comuni/confini"; os.makedirs(d, exist_ok=True)
    for p, v in prov.items():
        json.dump(v, open(f"{d}/{p}.json", "w"), separators=(",", ":"))
    indice.sort(key=lambda r: -r[3])
    json.dump(indice, open(a.out + "/comuni/indice.json", "w"), ensure_ascii=False, separators=(",", ":"))
    print(f"celle 100 m {len(X)}, esagoni ris. {RIS} {len(u)}, file {len(file)}, abitanti nei comuni {int(N[dentro].sum())}")
    print([r[:4] for r in indice[:6]])


if __name__ == "__main__":
    main()

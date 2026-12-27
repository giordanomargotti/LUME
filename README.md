# Lume

Due servizi con lo stesso login (`index.html`, Supabase), scelti in alto in `app.html`:
- **Lume AntiChurn**: data discovery, personas, scoring;
- **Lume Index**: tre indici di prossimità, ognuno con la sua mappa e la spiegazione del calcolo.

| Indice | Che cosa fa | Dove si trova | Motore |
|---|---|---|---|
| IPC, Indice di Potenzialità Commerciale | dove aprire un punto vendita, senza dati dei clienti | `apertura.html` | `js/lume-apertura.js` |
| IPC², IPC potenziato con la base clienti | dove intervenire, con clienti attivi, persi e potenziali | `app.html` | `app.html` e `js/lume-ml.js` |
| ISM, Indice per lo Score di Marginalità | affitti brevi e B&B, margine annuo per camera | `bnb.html` | `js/lume-bnb.js` |

Tutti i calcoli girano nel browser: i dati dei clienti non vengono inviati a nessun server.

Indirizzi: `app.html#antichurn`, `#variabili`, `#personas`, `#scoring`, `#index`, `#ipc`, `#ipc2`, `#ism`.
IPC e ISM si aprono dentro `app.html` e restano aperti con i loro dati passando da uno strumento all'altro. Aperte da sole, `apertura.html` e `bnb.html` rimandano ad `app.html`; con `?solo` restano da sole, per le prove.
AntiChurn e IPC² usano lo stesso file dei clienti: si carica una volta sola.

La spiegazione del calcolo (sequenza delle domande ed esempio con i numeri dell'analisi) è in `js/lume-schema.js` e `css/lume-schema.css`, uguale per i tre indici.

## IPC²
Esagoni H3 da 0,7 km² (5 o 36 se i clienti sono sparsi) con almeno 8 clienti. Quattro quote, ognuna in punteggio 0-100 (quota ÷ quota massima):
- potenziali: (famiglie − clienti attivi) ÷ famiglie, cella per cella;
- persi: cessati in 12 mesi ÷ (attivi + cessati);
- a rischio: attivi in fascia alta ÷ attivi, dallo score di AntiChurn;
- esposti: attivi con un concorrente entro 1 km e più vicino del punto vendita ÷ attivi.

IPC² = media dei punteggi disponibili.
Famiglie: file ISTAT per numero civico in `dati/istat/` se ci sono; altrimenti abitanti del censimento 2021 (`dati/popolazione/`) ÷ 2,21 componenti per famiglia. Nella demo sono simulate.

## File
- `app.html` · menu dei servizi, AntiChurn (variabili, personas, scoring), scelta degli indici e IPC²
- `js/lume-ml.js` · modelli in JavaScript: regressione logistica, random forest, gradient boosting, k-means, AUC, lift
- `dati/lume_antichurn_dati_demo.xlsx` · dati ipotetici: 50.000 clienti in tutta Italia, 80% tra Roma, Milano e Napoli
- `dati/demo/lume_demo.json` · gli stessi dati in JSON compatto, caricati dal pulsante "Prova con i dati demo"
- `dati/demo/famiglie_h3r10.json` · famiglie simulate per lo strato "clienti potenziali" della demo (non sono dati ISTAT)
- `strumenti/istat_famiglie_h3.py` · famiglie ISTAT per sezione distribuite sui numeri civici ANNCSU, in celle H3 di risoluzione 10 (`dati/istat/h3r10/`)
- `dati/lume_antichurn_dati_demo_rimini.xlsx` · modello Excel da compilare (3.000 clienti, area di Rimini)
- `dati/istat/h3r10/` · famiglie per cella (generate con lo script sotto, una volta l'anno)
- `strumenti/genera_demo.py` · rigenera i dati demo (`--area italia` predefinita, `--area rimini`); richiede `geonamescache` e `global-land-mask`

## Famiglie ISTAT e numeri civici ANNCSU (una volta l'anno)
Servono, per ogni regione:
- da istat.it, "Basi territoriali e variabili censuarie": lo zip delle sezioni di censimento 2021 e il csv dei dati per sezione (popolazione residente e famiglie);
- da anncsu.gov.it, download massivo open data: i numeri civici con coordinate dei comuni della regione.

    pip install geopandas pyogrio h3 pandas pyproj
    python strumenti/istat_famiglie_h3.py --anno 2023 --regione R12_21.zip R12_dati.csv --civici anncsu_lazio.csv

Metodo: componenti per famiglia = popolazione ÷ famiglie per sezione; famiglie per civico = famiglie della sezione ÷ civici
della sezione; somma per cella H3 di risoluzione 10 (circa 0,015 km²). Le sezioni senza civici con coordinate si
distribuiscono per area. Escono file in `dati/istat/h3r10/`, da caricare su GitHub. L'app legge solo i riquadri dove
ci sono clienti e toglie i clienti attivi cella per cella, nel browser.

## IPC: dove aprire un punto vendita
Pagina `apertura.html`, motore `js/lume-apertura.js`, ricerca su OpenStreetMap `js/lume-osm.js`.

Per ogni esagono H3 di risoluzione 9 (circa 0,11 km²) quattro variabili, ognuna in punteggio 0-100 (valore ÷ massimo del progetto):
- famiglie nel bacino: Σ famiglie × ½^(distanza ÷ 500 m), entro 1,5 km;
- famiglie conquistabili: famiglie nel bacino × quota, dove quota = media sulle categorie di w ÷ (w + concorrenti vicini + propri punti vicini);
- passaggio pedonale: media di vie pedonali, negozi, fermate e stazioni, poli di attrazione, entro 500 m;
- parcheggi: posti auto entro 500 m, massimo 400.

IPC = media pesata. Classifica a turni: ogni zona scelta entra nella rete e il calcolo si ripete, con almeno 1 km tra due punti.

Dati:
- `dati/popolazione/` e `dati/comuni/` · abitanti 2021 per esagono e confini di tutti i comuni italiani, generati da `strumenti/popolazione_h3.py`
- `dati/lume_apertura_facileit.xlsx` · file di prova Facile.it a Palermo, Roma e Napoli, generato da `strumenti/genera_prova_apertura.py` (concorrenti, negozi, fermate e posti auto simulati)
- concorrenti e flussi reali: li cerca il browser di chi usa la pagina, dal servizio Overpass di Private.coffee; copia nel browser per 30 giorni
- `strumenti/prova_apertura.cjs` · controlli del motore

## ISM: affitti brevi e B&B
Pagina `bnb.html`, motore `js/lume-bnb.js`, ricerca di attrazioni e stazioni in `js/lume-osm.js` (`cercaTurismo`).

Per ogni esagono, una camera per due in un anno:
- prezzo a notte = prezzo medio di una camera in città × livello di prezzo della zona × mese;
- notti vendute = giorni del mese × occupazione media in città × livello di domanda della zona;
- ISM = margine = ricavo − commissioni − costi a notte − affitto.

Il livello viene dagli annunci entro 1 km (un annuncio a 250 metri pesa la metà), confrontati con quelli dello stesso tipo e numero di ospiti; la domanda dalle recensioni di 12 mesi (metodo Inside Airbnb: metà degli ospiti recensisce, 3 notti a soggiorno).
Dove gli annunci sono pochi il livello si completa con attrazioni, stazioni e tempo dall'aeroporto, con pesi ricavati dalle altre zone della città.
Città senza annunci: prezzo uguale ovunque e domanda stimata dal modello comune. Provato su una città lasciata fuori dalla stima, sbaglia le notti del 21% in media, contro il 32% di una domanda uguale ovunque.

Dati:
- `dati/lume_bnb_prova.xlsx` · Palermo, Roma e Napoli, generato in tre passi: `strumenti/annunci_bnb.py`, `strumenti/livelli_bnb.cjs`, `strumenti/genera_prova_bnb.py`
- `dati/aeroporti.json` · aeroporti italiani, passeggeri 2025 (Assaeroporti) dove disponibili
- `strumenti/prova_bnb.cjs` · controlli del motore

Condizioni dei dati:
- annunci Inside Airbnb, CC BY 4.0: citare la fonte e non ripubblicare i singoli annunci. Nel repository ci sono solo medie per esagono;
- affitti OMI: citare "Agenzia Entrate - OMI". L'archivio non precisa l'uso commerciale: chiedere conferma prima di vendere il servizio;
- occupazione e prezzi mensili AirROI, affitti medi idealista: pochi valori di sintesi per città, da citare; per un uso esteso serve un loro abbonamento o permesso.

## Licenze
OpenStreetMap e stazioni Trainline: ODbL (attribuzione, condivisione delle banche dati derivate). Confini ISTAT: CC BY.
Griglia di popolazione: Commissione europea (JRC) ed Eurostat, tasselli da github.com/jgaffuri/europop100m; il riuso è consentito citando la fonte.

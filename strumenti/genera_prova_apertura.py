"""File di prova per "Dove aprire un punto vendita": Facile.it a Palermo, Roma e Napoli.

Reale: abitanti (censimento 2021), confini, stazioni ferroviarie, tasso di cambio fornitore, nomi dei luoghi.
Posizione approssimata: metro, vie, poli di attrazione, quartieri, punti Facile.it gia' aperti.
Simulato (seme fisso): concorrenti con marchi inventati, negozi, fermate e posti auto per esagono.

Uso: python strumenti/genera_prova_apertura.py --stazioni stations.csv
     (stations.csv: raw.githubusercontent.com/trainline-eu/stations/master/stations.csv, licenza ODbL)
"""
import argparse, csv, json, math, os, random

import h3
import numpy as np
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

QUI = os.path.dirname(os.path.abspath(__file__))
DATI = os.path.join(QUI, "..", "dati")
MARGINE = 1600

# ─────────────────────────── citta'
CITTA = {
    "Palermo": dict(cod="082053", comp=2.4, tasso=0.226,
                    f_comp="ISTAT, censimento 2022, comune", f_tasso="ARERA, dati 2025, elettrico domestico, Sicilia"),
    "Roma": dict(cod="058091", comp=2.08, tasso=0.19,
                 f_comp="Residenti 2021 ÷ famiglie 2024 della provincia (ISTAT)", f_tasso="ARERA, dati 2025, elettrico domestico, Lazio"),
    "Napoli": dict(cod="063049", comp=2.57, tasso=0.225,
                   f_comp="Residenti 2021 ÷ famiglie 2024 della provincia (ISTAT)", f_tasso="ARERA, dati 2025, elettrico domestico, Campania"),
}

# ─────────────────────────── luoghi reali, coordinate approssimate
# vie: (nome, pedonale?, percorso)
VIE = {
 "Palermo": [
  ("Via Maqueda", 1, [(38.1157,13.3615),(38.1198,13.3577)]),
  ("Corso Vittorio Emanuele", 1, [(38.1118,13.3531),(38.1157,13.3615)]),
  ("Via Ruggero Settimo", 1, [(38.1207,13.3573),(38.1243,13.3560)]),
  ("Via Principe di Belmonte", 1, [(38.1232,13.3565),(38.1251,13.3612)]),
  ("Piazza Mondello", 1, [(38.2045,13.3240),(38.2030,13.3262)]),
  ("Via Roma", 0, [(38.1105,13.3670),(38.1185,13.3625),(38.1260,13.3600)]),
  ("Via della Libertà", 0, [(38.1255,13.3555),(38.1316,13.3510),(38.1395,13.3455)]),
  ("Via Notarbartolo", 0, [(38.1335,13.3490),(38.1318,13.3400)]),
  ("Via Giuseppe Sciuti", 0, [(38.1370,13.3420),(38.1430,13.3360)]),
  ("Viale Strasburgo", 0, [(38.1467,13.3271),(38.1595,13.3165)]),
  ("Via Leonardo da Vinci", 0, [(38.1290,13.3350),(38.1290,13.3120)]),
  ("Corso Calatafimi", 0, [(38.1110,13.3510),(38.1020,13.3290)]),
  ("Corso Tukory", 0, [(38.1095,13.3620),(38.1080,13.3545)]),
  ("Via Oreto", 0, [(38.1085,13.3650),(38.0960,13.3640)]),
  ("Corso dei Mille", 0, [(38.1085,13.3690),(38.0990,13.3960)]),
  ("Corso Camillo Finocchiaro Aprile", 0, [(38.1180,13.3520),(38.1190,13.3440)]),
  ("Via Sampolo", 0, [(38.1330,13.3570),(38.1410,13.3520)]),
  ("Via Messina Marine", 0, [(38.1050,13.3900),(38.0970,13.4120)]),
 ],
 "Roma": [
  ("Via del Corso", 1, [(41.8968,12.4822),(41.9105,12.4767)]),
  ("Via dei Condotti", 1, [(41.9049,12.4797),(41.9057,12.4822)]),
  ("Piazza Navona", 1, [(41.8977,12.4730),(41.9000,12.4732)]),
  ("Via dei Giubbonari", 1, [(41.8956,12.4722),(41.8943,12.4749)]),
  ("Via dei Fori Imperiali", 1, [(41.8955,12.4838),(41.8909,12.4905)]),
  ("Via della Lungaretta", 1, [(41.8895,12.4697),(41.8893,12.4770)]),
  ("Via del Pigneto", 1, [(41.8885,12.5280),(41.8890,12.5312)]),
  ("Borgo Pio", 1, [(41.9035,12.4585),(41.9037,12.4633)]),
  ("Piazza Anco Marzio", 1, [(41.7325,12.2748),(41.7312,12.2768)]),
  ("Via Cola di Rienzo", 0, [(41.9100,12.4728),(41.9068,12.4585)]),
  ("Via Nazionale", 0, [(41.9025,12.4945),(41.8965,12.4860)]),
  ("Via Appia Nuova", 0, [(41.8857,12.5095),(41.8817,12.5138),(41.8778,12.5185),(41.8744,12.5232),(41.8700,12.5300)]),
  ("Via Tuscolana", 0, [(41.8650,12.5450),(41.8620,12.5537),(41.8588,12.5602),(41.8570,12.5650),(41.8533,12.5699),(41.8487,12.5755)]),
  ("Viale Guglielmo Marconi", 0, [(41.8710,12.4670),(41.8590,12.4720)]),
  ("Viale Eritrea", 0, [(41.9235,12.5115),(41.9275,12.5135)]),
  ("Viale Libia", 0, [(41.9275,12.5135),(41.9318,12.5192)]),
  ("Corso Trieste", 0, [(41.9140,12.5060),(41.9230,12.5120)]),
  ("Viale delle Province", 0, [(41.9131,12.5207),(41.9060,12.5210)]),
  ("Corso Sempione", 0, [(41.9360,12.5290),(41.9390,12.5325)]),
  ("Viale Jonio", 0, [(41.9420,12.5240),(41.9470,12.5390)]),
  ("Via Ugo Ojetti", 0, [(41.9410,12.5440),(41.9490,12.5540)]),
  ("Via Tiburtina", 0, [(41.9080,12.5400),(41.9130,12.5570)]),
  ("Via dei Castani", 0, [(41.8840,12.5663),(41.8725,12.5675)]),
  ("Via Prenestina", 0, [(41.8910,12.5300),(41.8960,12.5560)]),
  ("Viale Europa", 0, [(41.8316,12.4644),(41.8312,12.4767)]),
  ("Circonvallazione Gianicolense", 0, [(41.8740,12.4590),(41.8660,12.4480)]),
  ("Viale dei Colli Portuensi", 0, [(41.8740,12.4430),(41.8610,12.4440)]),
  ("Via di Boccea", 0, [(41.9023,12.4255),(41.9080,12.4060)]),
  ("Via di Torrevecchia", 0, [(41.9190,12.4230),(41.9290,12.4080)]),
  ("Via delle Baleniere", 0, [(41.7345,12.2790),(41.7310,12.2850)]),
  ("Via Ostiense", 0, [(41.8720,12.4800),(41.8580,12.4790)]),
 ],
 "Napoli": [
  ("Via Toledo", 1, [(40.8487,14.2497),(40.8375,14.2487)]),
  ("Via Chiaia", 1, [(40.8366,14.2482),(40.8354,14.2420)]),
  ("Via Alessandro Scarlatti", 1, [(40.8437,14.2263),(40.8440,14.2313),(40.8436,14.2345)]),
  ("Via Luca Giordano", 1, [(40.8400,14.2290),(40.8470,14.2297)]),
  ("Via San Biagio dei Librai", 1, [(40.8472,14.2515),(40.8497,14.2600)]),
  ("Via dei Tribunali", 1, [(40.8505,14.2535),(40.8528,14.2620)]),
  ("Via Partenope e Via Caracciolo", 1, [(40.8290,14.2490),(40.8330,14.2360),(40.8300,14.2230)]),
  ("Via Pignasecca", 1, [(40.8460,14.2475),(40.8470,14.2453)]),
  ("Corso Umberto I", 0, [(40.8437,14.2560),(40.8510,14.2690)]),
  ("Via dei Mille", 0, [(40.8358,14.2415),(40.8375,14.2340)]),
  ("Via Francesco Cilea", 0, [(40.8437,14.2263),(40.8435,14.2150)]),
  ("Via Foria", 0, [(40.8535,14.2560),(40.8610,14.2650)]),
  ("Corso Garibaldi", 0, [(40.8480,14.2680),(40.8590,14.2650)]),
  ("Via Giulio Cesare", 0, [(40.8275,14.2010),(40.8245,14.1935)]),
  ("Via Epomeo", 0, [(40.8440,14.2020),(40.8495,14.1870)]),
  ("Corso Secondigliano", 0, [(40.8900,14.2680),(40.9010,14.2650)]),
  ("Corso San Giovanni a Teduccio", 0, [(40.8395,14.2990),(40.8290,14.3190)]),
 ],
}
METRO = {
 "Roma": """Battistini 41.9064 12.4147;Cornelia 41.9023 12.4255;Baldo degli Ubaldi 41.8992 12.4328;Cipro 41.9076 12.4476;Ottaviano 41.9097 12.4583
Lepanto 41.9113 12.4662;Spagna 41.9064 12.4834;Barberini 41.9037 12.4889;Repubblica 41.9027 12.4952;Vittorio Emanuele 41.8945 12.5049;Manzoni 41.8900 12.5063
San Giovanni 41.8857 12.5095;Re di Roma 41.8817 12.5138;Ponte Lungo 41.8778 12.5185;Furio Camillo 41.8744 12.5232;Colli Albani 41.8700 12.5300
Arco di Travertino 41.8663 12.5353;Porta Furba 41.8650 12.5450;Numidio Quadrato 41.8620 12.5537;Lucio Sestio 41.8588 12.5602;Giulio Agricola 41.8570 12.5650
Subaugusta 41.8533 12.5699;Cinecittà 41.8487 12.5755;Anagnina 41.8426 12.5862;Rebibbia 41.9255 12.5729;Ponte Mammolo 41.9208 12.5651
Santa Maria del Soccorso 41.9157 12.5592;Pietralata 41.9142 12.5530;Monti Tiburtini 41.9146 12.5467;Quintiliani 41.9161 12.5397;Bologna 41.9131 12.5207
Policlinico 41.9083 12.5129;Castro Pretorio 41.9069 12.5052;Cavour 41.8944 12.4937;Colosseo 41.8905 12.4908;Circo Massimo 41.8833 12.4881;Garbatella 41.8666 12.4836
Marconi 41.8486 12.4766;EUR Palasport 41.8302 12.4663;EUR Fermi 41.8296 12.4712;Laurentina 41.8273 12.4811;Annibaliano 41.9252 12.5120;Libia 41.9302 12.5165
Conca d'Oro 41.9397 12.5222;Jonio 41.9462 12.5275;Lodi 41.8877 12.5193;Pigneto 41.8876 12.5290;Malatesta 41.8873 12.5385;Teano 41.8888 12.5489;Gardenie 41.8868 12.5594
Mirti 41.8840 12.5663;Parco di Centocelle 41.8771 12.5735;Alessandrino 41.8731 12.5797;Torre Spaccata 41.8693 12.5888;Torre Maura 41.8651 12.5972;Giardinetti 41.8637 12.6097
Torrenova 41.8634 12.6190;Torre Angela 41.8642 12.6280;Torre Gaia 41.8625 12.6392;Grotte Celoni 41.8603 12.6498;Due Leoni 41.8607 12.6618;Borghesiana 41.8620 12.6720""",
 "Napoli": """Chiaiano 40.8830 14.2247;Frullone 40.8770 14.2290;Colli Aminei 40.8674 14.2350;Policlinico 40.8645 14.2270;Rione Alto 40.8594 14.2253;Montedonzelli 40.8540 14.2253
Medaglie d'Oro 40.8487 14.2286;Vanvitelli 40.8440 14.2313;Quattro Giornate 40.8437 14.2226;Salvator Rosa 40.8486 14.2387;Materdei 40.8543 14.2437;Museo 40.8532 14.2506
Dante 40.8490 14.2500;Toledo 40.8424 14.2488;Municipio 40.8396 14.2533;Università 40.8436 14.2570;Duomo 40.8466 14.2618;San Pasquale 40.8335 14.2378""",
 "Palermo": "",
}
# poli: (nome, tipo, lat, lon)
POLI = {
 "Palermo": [("Università, viale delle Scienze","università",38.1045,13.3480),("Policlinico Giaccone","ospedale",38.1030,13.3620),("Ospedale Civico","ospedale",38.1010,13.3580),
  ("Ospedale Villa Sofia","ospedale",38.1520,13.3350),("Ospedale Cervello","ospedale",38.1560,13.3130),("Mercato di Ballarò","mercato",38.1125,13.3615),("Mercato del Capo","mercato",38.1185,13.3555),
  ("Tribunale","uffici",38.1190,13.3530),("Centro commerciale Forum","centro commerciale",38.090,13.409),("Centro commerciale Conca d'Oro","centro commerciale",38.183,13.309),
  ("Centro commerciale La Torre","centro commerciale",38.133,13.301)],
 "Roma": [("Sapienza","università",41.9038,12.5145),("Roma Tre","università",41.8590,12.4790),("Università di Tor Vergata","università",41.8520,12.6300),("Policlinico Umberto I","ospedale",41.9060,12.5100),
  ("Policlinico Gemelli","ospedale",41.9320,12.4290),("Ospedale San Camillo","ospedale",41.8695,12.4540),("Ospedale San Giovanni","ospedale",41.8850,12.5010),("Ospedale Pertini","ospedale",41.9205,12.5440),
  ("Mercato Trionfale","mercato",41.9085,12.4510),("Mercato di Testaccio","mercato",41.8760,12.4740),("Mercato Esquilino","mercato",41.8960,12.5080),("Tribunale, piazzale Clodio","uffici",41.9190,12.4520),
  ("Centro commerciale Porta di Roma","centro commerciale",41.972,12.539),("Centro commerciale Euroma2","centro commerciale",41.811,12.462),("Centro commerciale Cinecittàdue","centro commerciale",41.850,12.576),
  ("Centro commerciale RomaEst","centro commerciale",41.914,12.661)],
 "Napoli": [("Università Federico II","università",40.8465,14.2570),("Università, Monte Sant'Angelo","università",40.8395,14.1870),("Politecnico, piazzale Tecchio","università",40.8240,14.1950),
  ("Policlinico e Cardarelli","ospedale",40.8670,14.2250),("Ospedale del Mare","ospedale",40.8610,14.3480),("Centro Direzionale","uffici",40.8585,14.2810),("Mercato di Porta Nolana","mercato",40.8495,14.2690),
  ("Mercato della Pignasecca","mercato",40.8465,14.2465),("Centro commerciale Neapolis","centro commerciale",40.850,14.312)],
}
QUARTIERI = {
 "Palermo": """Politeama 38.1245 13.3560;Libertà 38.1340 13.3490;Kalsa 38.1165 13.3705;Ballarò 38.1120 13.3610;Capo 38.1178 13.3545;Vucciria 38.1200 13.3640;Sant'Erasmo 38.1115 13.3795;Zisa 38.1165 13.3410
Noce 38.1240 13.3370;Malaspina 38.1290 13.3390;Notarbartolo 38.1325 13.3440;Strasburgo 38.1520 13.3240;Resuttana 38.1480 13.3370;San Lorenzo 38.1650 13.3150;Uditore 38.1290 13.3190
Passo di Rigano 38.1270 13.3080;Borgo Nuovo 38.1290 13.2950;Cruillas 38.1440 13.3050;Pallavicino 38.1760 13.3230;Zen 38.1800 13.3050;Partanna 38.1950 13.3130;Mondello 38.2010 13.3250;Valdesi 38.1945 13.3325;Addaura 38.1930 13.3520;Vergine Maria 38.1700 13.3695
Tommaso Natale 38.1945 13.2870;Sferracavallo 38.2000 13.2800;Arenella 38.1480 13.3730;Acquasanta 38.1440 13.3700;Montepellegrino 38.1420 13.3560;Borgo Vecchio 38.1270 13.3620
Oreto 38.1030 13.3640;Guadagna 38.0970 13.3640;Falsomiele 38.0830 13.3650;Bonagia 38.0870 13.3790;Brancaccio 38.0980 13.3930;Sperone 38.1010 13.4050;Romagnolo 38.1060 13.3950
Acqua dei Corsari 38.0890 13.4180;Ciaculli 38.0753 13.4072;Calatafimi 38.1030 13.3330;Cuba 38.1090 13.3420;Altarello 38.1080 13.3200;Boccadifalco 38.1080 13.3080;Montegrappa 38.0990 13.3490""",
 "Roma": """Trastevere 41.8860 12.4690;Campo Marzio 41.9050 12.4790;Borgo 41.9020 12.4618;Prati 41.9094 12.4682;Parione 41.8991 12.4741;Pigna 41.8963 12.4846;Esquilino 41.8970 12.5070;Monti 41.8955 12.4940;Trevi 41.9010 12.4865;Ripa 41.8862 12.4800;Sant'Angelo 41.8930 12.4780;Campitelli 41.8915 12.4850
Castro Pretorio 41.9069 12.5038;Ludovisi 41.9080 12.4895;Sallustiano 41.9075 12.4955;Celio 41.8864 12.4950;Testaccio 41.8760 12.4750;San Saba 41.8764 12.4870;San Giovanni 41.8850 12.5130;Appio Latino 41.8740 12.5180;Tuscolano 41.8740 12.5350
Quadraro 41.8620 12.5510;Don Bosco 41.8580 12.5690;Cinecittà 41.8480 12.5760;Pigneto 41.8890 12.5300;Prenestino 41.8930 12.5460;Centocelle 41.8780 12.5680;Alessandrino 41.8740 12.5790
Tor Tre Teste 41.8823 12.5852;Torre Spaccata 41.8620 12.5840;Torre Maura 41.8640 12.5970;Tor Bella Monaca 41.8690 12.6350;Torre Angela 41.8640 12.6270;Borghesiana 41.8600 12.6750;Tor Vergata 41.8500 12.6280
Romanina 41.8440 12.6030;San Lorenzo 41.8975 12.5170;Piazza Bologna 41.9131 12.5207;Trieste 41.9270 12.5120;Salario 41.9150 12.4990;Parioli 41.9280 12.4900;Flaminio 41.9270 12.4700
Della Vittoria 41.9200 12.4580;Trionfale 41.9170 12.4450;Balduina 41.9200 12.4370;Monte Mario 41.9400 12.4250;Primavalle 41.9190 12.4130;Torrevecchia 41.9270 12.4060;Aurelio 41.8990 12.4310
Boccea 41.9080 12.3950;Casalotti 41.9130 12.3700;Monteverde 41.8750 12.4510;Colli Portuensi 41.8640 12.4430;Portuense 41.8560 12.4560;Marconi 41.8640 12.4690;Magliana 41.8470 12.4480
Corviale 41.8490 12.4170;Ostiense 41.8680 12.4790;Garbatella 41.8610 12.4870;Tor Marancia 41.8560 12.4990;EUR 41.8300 12.4690;Laurentino 41.8170 12.4820;Cecchignola 41.8080 12.4970
Torrino 41.8150 12.4480;Mostacciano 41.8060 12.4500;Spinaceto 41.7870 12.4430;Acilia 41.7840 12.3610;Casal Palocco 41.7560 12.3560;Infernetto 41.7400 12.3650;Ostia 41.7320 12.2790
Monte Sacro 41.9400 12.5310;Talenti 41.9480 12.5480;Bufalotta 41.9660 12.5390;Val Melaina 41.9540 12.5230;Fidene 41.9770 12.5170;Settebagni 42.0060 12.5190;Pietralata 41.9190 12.5560
Casal Bertone 41.8985 12.5390;Casal Bruciato 41.9060 12.5480;Colli Aniene 41.9040 12.5700;San Basilio 41.9390 12.5880;Tor Sapienza 41.9040 12.5890;La Rustica 41.9110 12.6090
Ponte di Nona 41.9120 12.6600;Tomba di Nerone 41.9620 12.4450;Vigna Clara 41.9440 12.4650;Grottarossa 41.9690 12.4640;Ottavia 41.9600 12.4030;La Storta 42.0010 12.3850
Labaro 41.9930 12.4850;Prima Porta 42.0050 12.4880;Massimina 41.8733 12.3569;Ponte Galeria 41.8190 12.3400;Statuario 41.8350 12.5550;Ardeatino 41.8480 12.5010;Vitinia 41.7912 12.4081
Trigoria 41.7653 12.4753;Castel di Leva 41.7766 12.5461;Cesano 42.0737 12.3371;Corcolle 41.9042 12.7365""",
 "Napoli": """Vomero 40.8428 14.2308;Arenella 40.8530 14.2270;Rione Alto 40.8610 14.2200;Colli Aminei 40.8680 14.2350;Soccavo 40.8455 14.1926;Rione Traiano 40.8480 14.1840;Pianura 40.8591 14.1731
Fuorigrotta 40.8300 14.2000;Bagnoli 40.8132 14.1681;Agnano 40.8310 14.1700;Posillipo 40.8128 14.2000;Mergellina 40.8290 14.2190;Chiaia 40.8350 14.2370;San Ferdinando 40.8370 14.2475
Montecalvario 40.8444 14.2455;Avvocata 40.8500 14.2440;Centro storico 40.8490 14.2560;Porto 40.8420 14.2560;Mercato 40.8470 14.2690;Vicaria 40.8570 14.2720;Sanità 40.8590 14.2490
San Carlo all'Arena 40.8620 14.2640;Capodimonte 40.8690 14.2510;Poggioreale 40.8654 14.2888;Centro Direzionale 40.8585 14.2810;Zona Industriale 40.8479 14.2835;Secondigliano 40.8950 14.2650
San Pietro a Patierno 40.8857 14.2901;Miano 40.8882 14.2534;Piscinola 40.8930 14.2339;Scampia 40.9000 14.2390;Chiaiano 40.8810 14.2130;San Giovanni a Teduccio 40.8381 14.3061
Barra 40.8426 14.3185;Ponticelli 40.8542 14.3304;Camaldoli 40.8590 14.2000""",
}
# punti gia' aperti elencati su store.facile.it e facile.it/store (dicembre 2026)
APERTI = {
 "Roma": [("San Giovanni, Via Appia Nuova 151",41.8825,12.5130),("Marconi, Viale Marconi 232",41.8650,12.4695),("Libia, Viale Libia",41.9300,12.5167),("Colli Portuensi, Viale dei Colli Portuensi 432",41.8640,12.4437),
  ("Boccea, Via di Boccea 162",41.9040,12.4195),("Tiburtina, Via Tiburtina 542",41.9085,12.5425),("Torrevecchia, Via di Torrevecchia",41.9250,12.4140),("Centocelle, Piazza dei Mirti",41.8825,12.5665),
  ("Ojetti, Via Ugo Ojetti",41.9445,12.5490),("Tuscolana, Via Tuscolana 941",41.8565,12.5655),("Est, centro commerciale RomaEst",41.914,12.661),("Piazza Eschilo",41.7575,12.3630),("Ostia, Via delle Baleniere",41.7328,12.2820)],
 "Napoli": [("Cilea, Via Francesco Cilea 18",40.8432,14.2235),("Neapolis, centro commerciale, Via Argine 380",40.850,14.312)],
 "Palermo": [("La Torre, centro commerciale, Via Assoro 25",38.133,13.301),("Conca d'Oro, centro commerciale, Via Lanza di Scalea 1963",38.1830,13.3090),("Forum, centro commerciale, Via Pecoraino",38.0902,13.4092),("Guadagna, Via Villagrazia 77",38.0945,13.3640)],
}
FONTE_PG = {"Conca d'Oro", "Forum", "Guadagna"}      # non trovati sul sito Facile.it, elencati da Pagine Gialle
CATEGORIE = [  # nome, peso, famiglie per punto nella simulazione, sigla marchi, tag OSM, marchi, filtro
 ("Luce e gas", 1, 9000, "Energia", "office=energy_supplier; shop=energy", "Enel, Plenitude, Eni gas e luce, A2A, Edison, Iren, Hera Comm, Acea, Sorgenia, E.ON, Engie, Illumia, Optima, Estra, AMG Gas", "tag o marchi"),
 ("Banche", 1, 3200, "Banca", "amenity=bank; amenity=post_office", "", "tag"),
 ("Assicurazioni", 1, 3800, "Assicurazioni", "office=insurance; shop=insurance", "", "tag"),
 ("Telco con luce e gas", 1, 8000, "Telco", "shop=mobile_phone; shop=telecommunication; office=telecommunication", "TIM, WINDTRE, Wind, Fastweb, Vodafone", "tag e marchi"),
]
VIA_STAZIONI = ("Molo", "Porto ", "Aeroporto", "Metropark", "Officina", "Traccia", "Maritt", "UIR", "Uir", "Piazzale Est", "Lolli")


def m(a, b):
    return math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * math.cos(math.radians((a[0] + b[0]) / 2)))


def lung(p):
    return sum(m(a, b) for a, b in zip(p, p[1:]))


def su_via(p, t):
    """punto a distanza t (metri) lungo il percorso"""
    for a, b in zip(p, p[1:]):
        d = m(a, b)
        if t <= d:
            k = t / d if d else 0
            return a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k
        t -= d
    return p[-1]


def elenco(t):
    for r in t.replace("\n", ";").split(";"):
        r = r.strip()
        if r:
            n, la, lo = r.rsplit(" ", 2)
            yield n, float(la), float(lo)


def popolazione(padri):
    out = {}
    for p in padri:
        f = f"{DATI}/popolazione/{p}.json"
        if os.path.exists(f):
            d = json.load(open(f)); k = 0
            for i, (q, n) in enumerate(zip(d["p"], d["n"])):
                k = q if i == 0 else k + q
                out[h3.child_pos_to_cell(p, 9, k)] = n
    return out


def prepara(nome, stazioni, rnd, npr):
    c = CITTA[nome]
    anelli = json.load(open(f"{DATI}/comuni/confini/{c['cod'][:3]}.json"))[c["cod"]]
    conf = unary_union([Polygon([(lo, la) for la, lo in a]).buffer(0) for a in anelli])
    la0 = conf.centroid.y
    gr = MARGINE / 111195
    amp = conf.buffer(gr * 1.15)
    x0, y0, x1, y1 = amp.bounds
    padri = set()
    for la in np.arange(y0, y1 + .05, .05):
        for lo in np.arange(x0, x1 + .05, .05):
            padri.add(h3.latlng_to_cell(la, lo, 4))
    celle = []
    for z, ab in sorted(popolazione(padri).items()):          # ordine fisso: stesso seme, stesso file
        la, lo = h3.cell_to_latlng(z); p = Point(lo, la)
        if conf.contains(p):
            celle.append(dict(z=z, com=nome, la=la, lo=lo, ab=ab))
        elif amp.contains(p):
            celle.append(dict(z=z, com="", la=la, lo=lo, ab=ab))
    vie = VIE[nome]
    for n, ped, per in vie:
        for q in per:
            assert conf.buffer(0.004).contains(Point(q[1], q[0])), (n, q)
    # metri di via per cella e luoghi
    camp = {}
    for n, ped, per in vie:
        for t in np.arange(0, lung(per), 20):
            z = h3.latlng_to_cell(*su_via(per, t), 9)
            r = camp.setdefault(z, [0, 0]); r[0 if ped else 1] += 20
    centri = {h3.latlng_to_cell(p[2], p[3], 9) for p in POLI[nome] if p[1] == "centro commerciale"}
    for x in celle:
        ped, com = camp.get(x["z"], (0, 0))
        x["negozi"] = int(npr.poisson(0.2 + 0.006 * x["ab"] + 0.12 * com + 0.16 * ped + (80 if x["z"] in centri else 0)))
        x["fermate"] = int(npr.poisson(0.1 + x["ab"] / 700 + com / 300))
        posti = 0.03 * x["ab"] * rnd.uniform(0.4, 1.6) * (0.35 if ped else 1)
        if x["ab"] and rnd.random() < 0.12:
            posti += rnd.randint(40, 250)
        if x["z"] in centri:
            posti += rnd.randint(900, 1800)
        x["posti"] = int(round(posti / 5) * 5)

    flussi = []
    for n, ped, per in vie:
        q = su_via(per, lung(per) / 2)
        flussi.append(("via pedonale" if ped else "via commerciale", n, nome, *q, "; ".join(f"{a:.4f} {b:.4f}" for a, b in per), None, "Via reale, percorso approssimato"))
    gia = []
    for s in stazioni:
        if s["country"] != "IT" or not s["latitude"] or s["is_city"] == "t" or any(k in s["name"] for k in VIA_STAZIONI):
            continue
        q = (float(s["latitude"]), float(s["longitude"]))
        if not conf.contains(Point(q[1], q[0])) or any(m(q, g) < 200 for g in gia):
            continue
        gia.append(q)
        flussi.append(("stazione", s["name"], nome, *q, None, 2 if s["is_main_station"] == "t" else 1, "Reale: Trainline stations (ODbL)"))
    for n, la, lo in elenco(METRO[nome]):
        if any(m((la, lo), g) < 200 for g in gia):
            continue
        gia.append((la, lo))
        flussi.append(("stazione", "Metro " + n, nome, la, lo, None, 1, "Stazione reale, posizione approssimata"))
    for n, t, la, lo in POLI[nome]:
        flussi.append((t, n, nome, la, lo, None, 1, "Luogo reale, posizione approssimata"))

    # concorrenti: 60% lungo le vie, 40% dove ci sono piu' negozi
    dentro = [x for x in celle if x["com"]]
    fam = sum(x["ab"] for x in dentro) / c["comp"]
    lv = [lung(p) for _, _, p in vie]
    wn = [x["negozi"] for x in dentro]
    conc = []
    for cat, _, ogni, sigla, *_ in CATEGORIE:
        for i in range(round(fam / ogni)):
            if rnd.random() < 0.6:
                p = rnd.choices(vie, lv)[0][2]; la, lo = su_via(p, rnd.uniform(0, lung(p))); s = 30
            else:
                x = rnd.choices(dentro, wn)[0]; la, lo, s = x["la"], x["lo"], 90
            la += rnd.gauss(0, s) / 111195; lo += rnd.gauss(0, s) / 111195 / math.cos(math.radians(la0))
            conc.append((f"{sigla} {rnd.choices('ABCDEF', (6, 5, 4, 3, 2, 2))[0]}", cat, nome, round(la, 5), round(lo, 5), "Simulato"))
    print(nome, "zone", len(dentro), "+ margine", len(celle) - len(dentro), "abitanti", sum(x["ab"] for x in dentro),
          "concorrenti", len(conc), "flussi", len(flussi), "negozi", sum(wn))
    return dict(celle=celle, flussi=flussi, conc=conc)


# ─────────────────────────── Excel
TESTA = PatternFill("solid", fgColor="151412"); CARTA = PatternFill("solid", fgColor="F3EFE7")
BASE = Font(name="Arial", size=10)


def foglio(wb, nome, testa, righe, larg, input_col=(), formati=None):
    ws = wb.create_sheet(nome)
    ws.append(testa)
    for r in righe:
        ws.append(list(r))
    for c in ws[1]:
        c.font = Font(name="Arial", size=10, bold=True, color="FFFFFF"); c.fill = TESTA
        c.alignment = Alignment(vertical="center", wrap_text=True)
    ws.row_dimensions[1].height = 30
    for i, w in enumerate(larg, 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    for r in ws.iter_rows(min_row=2):
        for c in r:
            c.font = Font(name="Arial", size=10, color="0000FF" if c.column in input_col else "000000")
            if formati and c.column in formati:
                c.number_format = formati[c.column]
    ws.freeze_panes = "A2"
    return ws


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stazioni", default="/tmp/stations.csv")
    ap.add_argument("--out", default=os.path.join(DATI, "lume_apertura_facileit.xlsx"))
    a = ap.parse_args()
    rnd, npr = random.Random(2026), np.random.default_rng(2026)
    staz = list(csv.DictReader(open(a.stazioni, encoding="utf-8"), delimiter=";"))
    D = {n: prepara(n, staz, rnd, npr) for n in CITTA}

    wb = Workbook(); ws = wb.active; ws.title = "Istruzioni"
    testi = [
        ("Dove aprire un punto vendita: file di prova Facile.it", "t"),
        ("Palermo, Roma e Napoli. Il file serve a chi non ha ancora clienti.", ""),
        ("", ""),
        ("Variabili sostituite", "h"),
        ("Clienti attivi → famiglie residenti (fogli Zone e Citta).", ""),
        ("Switch out → tasso di cambio fornitore della regione (foglio Citta).", ""),
        ("", ""),
        ("Cosa è reale", "h"),
        ("Abitanti per esagono: censimento 2021, griglia a 100 metri. Stazioni ferroviarie. Tasso di cambio fornitore.", ""),
        ("Vie, metro, poli, quartieri e punti Facile.it già aperti: luoghi reali con posizione approssimata.", ""),
        ("", ""),
        ("Cosa è simulato", "h"),
        ("Concorrenti (marchi inventati: Energia A, Banca B…), negozi, fermate e posti auto. La classifica del file di prova non va usata per decidere.", ""),
        ("Per i dati reali: nella pagina, pulsante \"Cerca i dati reali su OpenStreetMap\", poi scarica l'Excel.", ""),
        ("", ""),
        ("Come usarlo per un altro progetto", "h"),
        ("Basta il foglio Citta: gli abitanti dei comuni italiani sono già nella pagina. Gli altri fogli sono facoltativi.", ""),
        ("Le celle blu si modificano, quelle nere sono formule o dati di origine.", ""),
        ("Concorrenti e Punti_aperti: una riga per punto, con latitudine e longitudine. Flussi: per le vie il percorso è \"lat lon; lat lon\".", ""),
        ("Categorie: i tag e i marchi servono alla ricerca su OpenStreetMap. Il peso dice quanto conta quel mercato (0 = escluso).", ""),
    ]
    for r, (t, s) in enumerate(testi, 1):
        c = ws.cell(r, 1, t); c.alignment = Alignment(wrap_text=True, vertical="top")
        c.font = Font(name="Arial", size=14 if s == "t" else 10, bold=s in "th" and s != "", color="C2410C" if s == "h" else "000000")
    ws.column_dimensions["A"].width = 110; ws.sheet_view.showGridLines = False

    foglio(wb, "Progetto", ["parametro", "valore", "unita", "significato"], [
        ("nome_progetto", "Facile.it", "", "Nome mostrato nella pagina"),
        ("marchio", "Facile.it", "", "Per trovare i punti già aperti su OpenStreetMap"),
        ("raggio_bacino", 1500, "metri", "Distanza massima da cui arriva una famiglia"),
        ("dimezzamento_famiglie", 500, "metri", "Ogni 500 metri l'interesse di una famiglia si dimezza"),
        ("dimezzamento_passaggio", 150, "metri", "Lo stesso, per passaggio pedonale e parcheggi"),
        ("distanza_minima", 1000, "metri", "Distanza minima tra una nuova apertura e un proprio punto"),
        ("famiglie_minime", 20, "famiglie", "Famiglie minime nell'esagono per valutarlo"),
        ("peso_famiglie", 1, "", "Peso nell'indice"), ("peso_conquistabili", 1, "", "Peso nell'indice"),
        ("peso_passaggio", 1, "", "Peso nell'indice"), ("peso_parcheggi", 1, "", "Peso nell'indice"),
    ], (26, 14, 12, 62), input_col=(2,))

    n = {k: len([1]) for k in CITTA}
    righe = []
    for i, (k, c) in enumerate(CITTA.items(), 2):
        righe.append((k, c["cod"], f'=SUMIF(Zone!$B:$B,A{i},Zone!$E:$E)', c["comp"], f"=ROUND(C{i}/D{i},0)", c["tasso"], f"=ROUND(E{i}*F{i},0)", c["f_comp"], c["f_tasso"]))
    foglio(wb, "Citta", ["comune", "codice_istat", "abitanti", "componenti_famiglia", "famiglie (al posto dei clienti attivi)", "tasso_cambio_fornitore (al posto di switch out)",
                         "famiglie che cambiano fornitore in un anno", "fonte componenti", "fonte tasso"], righe, (14, 13, 12, 14, 20, 24, 22, 50, 50),
           input_col=(1, 2, 4, 6), formati={3: "#,##0", 4: "0.00", 5: "#,##0", 6: "0.0%", 7: "#,##0"})

    foglio(wb, "Categorie", ["categoria", "peso", "tag_osm", "marchi", "filtro"], [(c[0], c[1], c[4], c[5] or None, c[6]) for c in CATEGORIE], (24, 8, 62, 90, 16), input_col=(1, 2, 3, 4, 5))

    zone = []
    for k in CITTA:
        for x in sorted(D[k]["celle"], key=lambda x: (x["com"] == "", -x["ab"])):
            zone.append((x["z"], x["com"] or None, round(x["la"], 5), round(x["lo"], 5), x["ab"], k, x["negozi"], x["fermate"], x["posti"]))
    ws = foglio(wb, "Zone", ["zona_h3", "comune", "lat", "lon", "abitanti", "famiglie", "negozi", "fermate", "posti_auto"], zone, (18, 14, 10, 10, 11, 11, 10, 10, 12), formati={5: "#,##0", 6: "#,##0", 9: "#,##0"})
    comp = {k: f"Citta!$D${i}" for i, k in enumerate(CITTA, 2)}
    for r in range(2, ws.max_row + 1):
        ws.cell(r, 6).value = f"=ROUND(E{r}/{comp[ws.cell(r, 6).value]},0)"

    foglio(wb, "Concorrenti", ["marchio", "categoria", "comune", "lat", "lon", "fonte"], [r for k in CITTA for r in D[k]["conc"]], (20, 24, 14, 11, 11, 14), input_col=(1, 2, 3, 4, 5))
    foglio(wb, "Punti_aperti", ["nome", "comune", "lat", "lon", "fonte"],
           [(n_, k, la, lo, ("Pagine Gialle" if n_.split(",")[0] in FONTE_PG else "Sito Facile.it") + ", dicembre 2026; posizione approssimata") for k in CITTA for n_, la, lo in APERTI[k]], (52, 14, 11, 11, 52), input_col=(1, 2, 3, 4))
    foglio(wb, "Flussi", ["tipo", "nome", "comune", "lat", "lon", "percorso", "intensita", "fonte"], [r for k in CITTA for r in D[k]["flussi"]], (20, 38, 12, 11, 11, 60, 11, 42), input_col=(1, 2, 3, 4, 5, 6, 7),
           formati={4: "0.00000", 5: "0.00000"})
    foglio(wb, "Quartieri", ["nome", "comune", "lat", "lon"], [(n_, k, la, lo) for k in CITTA for n_, la, lo in elenco(QUARTIERI[k])], (28, 14, 11, 11))
    wb.save(a.out)
    print("scritto", a.out, os.path.getsize(a.out) // 1024, "KB", "righe Zone", len(zone))


if __name__ == "__main__":
    main()

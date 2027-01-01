/* Lume — settori. Per ognuno: come si definisce il churn, le parole che lo fanno riconoscere nei file, i nomi di
   colonna usati solo li', gli esempi di variabili che esprimono comportamento e preferenze di cliente, le azioni di
   retention per ogni segnale. Un settore o un'azione nuovi si aggiungono qui.
   Le azioni partono dalla tabella dei segnali del metodo di customer retention management; gli studi sono citati
   con il settore in cui sono stati misurati: fuori da quel settore sono ipotesi da verificare con un test. */
(function (root) {
  'use strict'
  root.LumeSettori = {
    energia: { nome: 'Energia e gas', churn: 'cessazione',
      parole: /\b(luce|gas|kwh|smc|pod|pdr|energia|elettric\w*|bollett\w*|fornitur\w*|contatore|switch ?out)\b/g,
      colonne: { id_cliente: 'codicefornitura', data_attivazione: 'dataswitchin switchin', data_cessazione: 'dataswitchout switchout' } },
    telco: { nome: 'Telefonia e internet', churn: 'cessazione',
      parole: /\b(sim|fibra|fiber|adsl|dsl|ftth|fwa|internet|telefon\w*|phone|streaming|giga|gb|roaming|msisdn|linea|linee|mobile|traffico)\b/g,
      colonne: { id_cliente: 'msisdn', data_cessazione: 'portabilitaout portout mnpout' } },
    retail: { nome: 'Retail e GDO', churn: 'inattivita',
      parole: /\b(scontrin\w*|tessera|tessere|fidelity|carta fedelta|punti|reparto|store|negozio|cassa|promozion\w*|retail)\b/g },
    ecommerce: { nome: 'E-commerce', churn: 'inattivita',
      parole: /\b(ordin[ei]|orders?|carrello|cart|spedizion\w*|shipping|sku|stock code|res[oi]|coupon|invoice|checkout|cds)\b/g },
    banche: { nome: 'Banche', churn: 'cessazione',
      parole: /\b(saldo|balance|conto|conti|ndg|mutuo|prestit\w*|credit score|credit|cr card|bonific\w*|deposit\w*|salary|stipendio|filiale)\b/g,
      colonne: { id_cliente: 'ndg', ricavo: 'commissioni commissionimensili' } },
    assicurazioni: { nome: 'Assicurazioni', churn: 'cessazione',
      parole: /\b(polizz\w*|premio|premi|sinistr\w*|rca|massimale|claims?|policy|franchigia|assicura\w*)\b/g,
      colonne: { ricavo: 'premio premiolordo premionetto premioannuo', prodotto: 'ramo garanzia' } },
    abbonamenti: { nome: 'Abbonamenti e software', churn: 'cessazione',
      parole: /\b(subscriptions?|abbonament\w*|mrr|arr|seats|postazioni|login|trial|licenz\w*|sessioni|sessions|workspace|palestra|ingressi|account)\b/g },
    altro: { nome: 'Altro settore', churn: 'cessazione' },
  }

  // ── variabili che esprimono comportamento e preferenze di cliente: esempi per settore.
  //    La seconda voce riconosce l'esempio fra le variabili gia' presenti nei dati (ruolo, segnale, chiave, nome)
  const PAGA = ['Metodo di pagamento', /metodo_pagamento/], RITARDI = ['Ritardi di pagamento', /insoluti|solleciti|ritard/], ASSIST = ['Ticket e reclami', /ticket|reclami/], DIGI = ['Accessi all’app', /area_web|digitale/]
  const esempi = {
    energia: [[['Andamento dei consumi', /var_consumo|calo/], ASSIST, ['Cambi di offerta', /cambi_prodotto/], RITARDI, ['Accessi all’area clienti', /area_web/], ['Autoletture inviate', /autolettur/]],
      [['Prezzo fisso o variabile', /prezzo_variabile/], ['Luce, gas o entrambi', /^prodotto /], ['Bolletta digitale o cartacea', /fattura_digitale/], ['Addebito automatico o bollettino', /metodo_pagamento/], ['Canale scelto per il contratto', /^canale /], ['Energia da fonti rinnovabili', /verde|rinnovabil|green/]]],
    telco: [[['Andamento del traffico', /calo|traffico/], ['Chiamate all’assistenza', /ticket|reclami/], ['Cambi di piano', /cambi_prodotto/], RITARDI, DIGI],
      [['Fisso, mobile o entrambi', /^prodotto /], ['Contratto mensile o con vincolo', /vincolo/], ['Servizi aggiuntivi scelti', /assistenza|streaming|protection|security/], PAGA, ['Fattura digitale', /fattura_digitale/], ['Canale di acquisto', /^canale /]]],
    retail: [[['Acquisti in 12 mesi', /_n12/], ['Giorni dall’ultimo acquisto', /_ultimo|giorni_ultimo/], ['Andamento della spesa', /_andamento|calo/], ['Scontrino medio', /_medio/], ['Reparti frequentati', /_varieta/], ['Uso dell’app', /area_web|digitale/]],
      [['Reparto preferito', /reparto/], ['Punto vendita preferito', /punto ?vendita|negozio/], ['Acquisti in promozione', /promo|coupon/], ['Marca del negozio o altre marche', /\bmarc|brand/], ['Giorno e fascia oraria', /giorno pref|fascia oraria/], PAGA]],
    ecommerce: [[['Ordini in 12 mesi', /_n12/], ['Giorni dall’ultimo ordine', /_ultimo|giorni_ultimo/], ['Andamento degli ordini', /_andamento|calo/], ['Visite senza acquisto', /visit|session/], ['Resi', /\bres[oi]\b|return/], ['Clic sulle email', /clic|click/]],
      [['Categoria preferita', /categoria pref|categor/], ['Acquisti con coupon', /coupon|promo/], ['App o sito', /\bapp\b|dispositivo|device/], ['Spedizione rapida o gratuita', /spedizion|shipping/], PAGA, ['Canale di ingresso', /^canale /]]],
    banche: [[['Andamento del saldo', /calo|variazione ?saldo/], ['Operazioni al mese', /operazion|transaz|moviment/], ['Accredito dello stipendio', /accredito|stipend/], DIGI, ['Reclami', /reclami|ticket/], ['Prodotti attivati', /n_prodotti/]],
      [['Filiale, app o telefono', /filiale|^canale /], ['Carta di credito o di debito', /\bcarta|card/], ['Risparmio o investimento', /risparm|invest/], ['Documenti digitali o cartacei', /fattura_digitale|document/], ['Profilo di rischio dichiarato', /profilo/]]],
    assicurazioni: [[['Sinistri in 12 mesi', /sinistr|claim/], RITARDI, ['Polizze attivate', /n_prodotti/], ['Modifiche alle coperture', /cambi_prodotto|modific/], ['Richieste di preventivo', /preventiv/]],
      [['Tipo di polizza', /^prodotto /], ['Agente, telefono o online', /^canale /], ['Premio annuale o a rate', /vincolo|frazion|\brate\b/], ['Garanzie aggiuntive', /garanz|opzion/], ['Franchigia alta o bassa', /franchig/], PAGA]],
    abbonamenti: [[['Accessi in 12 mesi', /accessi_|login/], ['Andamento degli accessi', /_andamento|calo/], ['Funzioni usate', /funzion|feature|integrazion/], ['Guida iniziale completata', /guida/], ['Ticket', /ticket|reclami/]],
      [['Piano scelto', /^prodotto /], ['Pagamento mensile o annuale', /vincolo/], ['Rinnovo automatico', /rinnovo ?auto|auto ?renew/], ['App o web', /\bapp\b|dispositivo|device/], ['Canale di ingresso', /^canale /], PAGA]],
    altro: [[['Acquisti in 12 mesi', /_n12|_n\b/], ['Giorni dall’ultimo acquisto', /_ultimo|giorni_ultimo/], ['Andamento della spesa', /_andamento|calo/], ASSIST, RITARDI, ['Uso digitale', /area_web|digitale/]],
      [['Prodotto scelto', /^prodotto /], ['Canale di acquisto', /^canale /], PAGA, ['Contratto mensile o annuale', /vincolo/], ['Acquisti in promozione', /promo|coupon/], ['Documenti digitali o cartacei', /fattura_digitale/]]],
  }
  for (const k in esempi) root.LumeSettori[k].esempi = { comportamento: esempi[k][0], preferenze: esempi[k][1] }
  const traccia = X => `${X.ruolo || ''} ${X.segnale || ''} ${X.k} ${X.l}`.toLowerCase()
  // che cosa esprime una variabile trovata nei dati: 'comportamento' (che cosa fa), 'preferenze' (che cosa sceglie o dichiara), null (chi e', quanto vale, dove sta, condizioni decise dall'azienda)
  const PREF = /^(canale|prodotto|metodo_pagamento|fattura_digitale|prezzo_variabile|nps)$/, FA = /^(reclami|ticket|cambi_prodotto|n_prodotti|insoluti|solleciti|var_consumo|area_web)$/, NO = /^(anzianita|ricavo|margine|sconto|rettifiche|giorni_scadenza|tipo_cliente|eta|fascia_eta|gap_prezzo|regione|provincia|comune|dist_concorrente|dist_punto)$/
  root.LumeEsprime = X => {
    const r = X.ruolo || '', t = traccia(X)
    if (X.presenza || NO.test(r)) return null
    if (PREF.test(r)) return 'preferenze'
    if (FA.test(r) || X.fam === 'comportamento' || /_(n12|ultimo|andamento|mesizero|medio|varieta|variabilita)$/.test(X.k)) return 'comportamento'
    if (/premio|prezz|price|canone|tariff|income|reddito/.test(t)) return null                                       // condizioni e reddito, non scelte
    if (/vincolo|assistenza /.test(X.segnale + ' ') || X.fam === 'prodotto' || /soddisfazion|satisfaction|punto ?vendita|negozio|filiale|\bstore\b|branch|\bcarta|\bcard\b|reparto|categoria pref|coupon|promo|lingua/.test(t)) return 'preferenze'
    if (/calo|guida|digitale|recenza|reclami|pagamenti/.test(X.segnale) || /accredito|stipend|integrazion|funzion|\bres[oi]\b|visit|session|clic|accessi|login|utilizz|usage|minut/.test(t)) return 'comportamento'
    return X.fam === 'canale' ? 'preferenze' : null
  }
  root.LumeTraccia = traccia

  // ── studi: che cosa e' stato misurato, dove, con quale risultato
  const S = {
    godinho: { t: 'Chiamata ai clienti a rischio: churn −1,9 punti da una base del 17,2%', f: 'Godinho de Matos e altri, 2018', s: 'telefonia', u: 'https://econpapers.repec.org/RePEc:inm:ormksc:v:37:y:2018:i:5:p:793-811' },
    ascarza: { t: 'Proposta di un piano più conveniente: in 3 mesi esce il 10% dei contattati contro il 6% del controllo', f: 'Ascarza e altri, 2016', s: 'telefonia', u: 'https://business.columbia.edu/faculty/research/perils-proactive-churn-prevention-using-plan-recommendations-evidence-field' },
    ofgem: { t: 'Lettera con il risparmio possibile a chi aveva da 3 anni la tariffa base: cambia il 22,4% contro il 2,6% del controllo', f: 'Ofgem, 2018', s: 'energia, Regno Unito', u: 'https://www.ofgem.gov.uk/press-release/eight-times-many-people-get-better-deal-ofgems-collective-switch-trial' },
    belbahri: { t: 'Chiamata di cortesia al rinnovo: disdette al 3,5% contro il 3,1% del controllo', f: 'Belbahri e altri, arXiv 1911.12474', s: 'polizze casa, Nord America', u: 'https://arxiv.org/pdf/1911.12474' },
    baloglu: { t: 'Telefonata alla scadenza dell’investimento: churn a 3 mesi 11% contro 16%, differenza non significativa con 200 clienti', f: 'Baloglu e altri, 2025', s: 'banca, Turchia', u: 'https://epess.net/index.php/epess/article/download/931/983/1302' },
    knox: { t: 'La soluzione riduce l’effetto del reclamo ma quasi mai lo annulla', f: 'Knox e van Oest, 2014', s: 'vendita online e per catalogo', u: 'https://repository.tilburguniversity.edu/items/48ad5f6f-b022-4955-9b40-68ba7e53ee84' },
    retana: { t: 'Guida ai clienti nuovi: abbandoni dimezzati nella prima settimana', f: 'Retana e altri, 2016', s: 'servizi cloud', u: 'https://doi.org/10.1287/msom.2015.0547' },
    steinhoff: { t: 'Molti servizi aggiuntivi all’ingresso riducono la permanenza nella fase iniziale', f: 'Steinhoff e altri, 2025', s: 'software per aziende', u: 'https://link.springer.com/article/10.1007/s11747-025-01088-3' },
    grzybowski: { t: 'Fisso e mobile insieme: churn annuo 8,4% contro il 9,2% stimato senza pacchetto', f: 'Grzybowski e altri, 2021', s: 'telefonia', u: 'https://halshs.archives-ouvertes.fr/hal-03780017v1/file/Bundling_RNE_published%20%281%29.pdf' },
    miller: { t: 'Con il rinnovo automatico gli abbonati sono il 10% in meno nei due anni successivi', f: 'Miller e altri, 2023', s: 'abbonamenti a un quotidiano', u: 'https://econpapers.repec.org/RePEc:ecl:stabus:4077' },
    kumar: { t: 'Sconto più servizio superiore è l’offerta che fa rientrare più clienti', f: 'Kumar e altri, 2015', s: 'telefonia', u: 'https://www.eurekalert.org/news-releases/744825' },
    yang: { t: 'Sconti mirati sugli effetti di lungo periodo: +4–5 milioni di dollari in tre anni', f: 'Yang e altri, 2024', s: 'abbonamenti a un quotidiano', u: 'https://doi.org/10.1287/mnsc.2023.4881' },
    lemmens: { t: 'Scegliere chi contattare in base al profitto atteso rende più degli altri modelli confrontati', f: 'Lemmens e Gupta, 2020', s: 'servizi in abbonamento', u: 'https://pure.eur.nl/en/publications/managing-churn-to-maximize-profits/' },
  }

  // ── azioni: l = segnale, a = azione (tutti = quando il settore non ha la sua), m = misura, s = studio (null = nessuno adatto)
  root.LumeAzioni = {
    scadenza: { l: 'Contratto in scadenza entro 90 giorni', nome: 'Rinnovo prima della scadenza', m: 'tasso di rinnovo, churn a 3 mesi dalla scadenza',
      a: { tutti: 'Rinnovo proposto prima della scadenza, condizioni vecchie e nuove a confronto', energia: 'Rinnovo del prezzo proposto 60-90 giorni prima della scadenza, condizioni vecchie e nuove a confronto', telco: 'Rinnovo proposto prima che finiscano promozione o vincolo, con il nuovo importo mensile', assicurazioni: 'Contatto 45-60 giorni prima della scadenza, con verifica delle coperture', banche: 'Contatto prima della scadenza di vincoli e depositi, con le alternative a confronto', abbonamenti: 'Avviso prima del rinnovo automatico, con il riepilogo dell’uso', retail: 'Avviso prima della scadenza di punti e buoni', ecommerce: 'Avviso prima della scadenza di buoni e abbonamenti' },
      s: { tutti: S.ascarza, energia: S.ofgem, assicurazioni: S.belbahri, banche: S.baloglu, abbonamenti: S.miller } },
    prezzo: { l: 'Prezzo sopra il mercato', nome: 'Adeguamento del prezzo', m: 'churn e margine per cliente',
      a: { tutti: 'Adeguamento dell’offerta a chi è a rischio alto, nessuna comunicazione a tutto il parco clienti', energia: 'Prezzo adeguato a chi è a rischio alto, nessuna comunicazione a tutto il parco clienti', telco: 'Piano adeguato a chi è a rischio alto, provato prima su un campione', assicurazioni: 'Premio rivisto a parità di coperture per chi è a rischio alto', banche: 'Canone e commissioni rivisti per chi è a rischio alto', retail: 'Buono sui reparti già acquistati, solo a chi è a rischio alto', ecommerce: 'Buono sulle categorie già acquistate, solo a chi è a rischio alto', abbonamenti: 'Piano adatto all’uso reale, provato prima su un campione' },
      s: { tutti: S.ascarza, energia: S.ofgem, retail: S.yang, ecommerce: S.yang } },
    variabile: { l: 'Prezzo variabile', nome: 'Passaggio al prezzo fisso', m: 'quota di passaggi, churn a 6 mesi',
      a: { tutti: 'Proposta di prezzo fisso a chi è a rischio alto', energia: 'Proposta di prezzo fisso a chi è a rischio alto, con la spesa annua stimata a confronto' }, s: { tutti: S.ascarza } },
    reclami: { l: 'Reclami o molti contatti con l’assistenza', nome: 'Soluzione prima di ogni offerta', m: 'tempo di chiusura, secondo reclamo, churn a 3 mesi',
      a: { tutti: 'Soluzione e richiamata, offerte sospese fino alla chiusura', energia: 'Verifica di bolletta e letture, soluzione e richiamata. Offerte sospese fino alla chiusura', telco: 'Verifica tecnica della linea e richiamata. Offerte sospese fino alla chiusura', banche: 'Risposta scritta e richiamata del gestore. Proposte sospese fino alla chiusura', assicurazioni: 'Aggiornamento su sinistro o reclamo e richiamata. Proposte sospese fino alla chiusura', retail: 'Risposta in negozio o al telefono. Promozioni sospese fino alla chiusura', ecommerce: 'Soluzione su consegna o reso e richiamata. Promozioni sospese fino alla chiusura', abbonamenti: 'Risposta dell’assistenza e verifica dopo 7 giorni. Offerte sospese fino alla chiusura' },
      s: { tutti: S.knox } },
    nuovo: { l: 'Primo anno da cliente', nome: 'Guida per i clienti nuovi', m: 'churn a 90 giorni, servizi attivati',
      a: { tutti: 'Benvenuto e guida all’uso nei primi 90 giorni', energia: 'Contatto dopo la prima bolletta: importi, autolettura, area clienti', telco: 'Verifica dell’attivazione nella prima settimana e guida all’app', banche: 'Guida ad app, carta e accredito dello stipendio nei primi 90 giorni', assicurazioni: 'Riepilogo delle coperture e contatto dell’agente nei primi 90 giorni', retail: 'Secondo acquisto entro 30 giorni: buono sul reparto del primo', ecommerce: 'Email dopo il primo ordine, con promemoria per il secondo', abbonamenti: 'Guida alle funzioni di base nella prima settimana' },
      s: { tutti: S.retana, retail: null, ecommerce: null } },
    calo: { l: 'Uso o spesa in calo', nome: 'Contatto sul calo', m: 'uso dopo 30 e 90 giorni',
      a: { tutti: 'Contatto per capire la causa, poi proposta', energia: 'Contatto sul calo dei consumi: casa vuota, nuovi impianti, altro fornitore', telco: 'Contatto sul calo del traffico, poi piano adatto all’uso', banche: 'Contatto del gestore sul calo di saldo e movimenti', assicurazioni: 'Contatto dell’agente per rivedere le coperture', retail: 'Messaggio sui reparti che il cliente non compra più', ecommerce: 'Messaggio sulle categorie che il cliente non compra più', abbonamenti: 'Contatto sulle funzioni non più usate, con una formazione breve' },
      s: { tutti: S.godinho, retail: null, ecommerce: null } },
    mono: { l: 'Un solo prodotto', nome: 'Secondo prodotto', m: 'quota di multiprodotto, churn',
      a: { tutti: 'Secondo prodotto dopo la fase iniziale', energia: 'Seconda fornitura, luce o gas, dopo il primo anno', telco: 'Fisso e mobile insieme, dopo la fase iniziale', banche: 'Secondo prodotto legato all’uso del conto, dopo la fase iniziale', assicurazioni: 'Seconda polizza, dopo il primo rinnovo', retail: 'Proposta di un secondo reparto in base agli acquisti', ecommerce: 'Proposta di una seconda categoria in base agli ordini', abbonamenti: 'Secondo modulo dopo la fase iniziale, non all’ingresso' },
      s: { tutti: S.grzybowski, abbonamenti: S.steinhoff, retail: null, ecommerce: null } },
    pagamenti: { l: 'Ritardi di pagamento', nome: 'Pagamenti regolari', m: 'insoluti, uscite per morosità',
      a: { tutti: 'Promemoria prima della scadenza, addebito automatico, piano di rientro', assicurazioni: 'Promemoria prima della rata, addebito automatico, premio a rate' }, s: {} },
    manuale: { l: 'Pagamento non automatico', nome: 'Addebito automatico', m: 'quota di addebiti automatici, churn a 6 mesi',
      a: { tutti: 'Passaggio all’addebito automatico con attivazione assistita' }, s: {} },
    digitale: { l: 'Nessun uso digitale', nome: 'Attivazione assistita', m: 'primo accesso, contatti all’assistenza',
      a: { tutti: 'Attivazione assistita dell’area clienti', energia: 'Attivazione assistita dell’area clienti: bollette, letture, pagamenti', telco: 'Attivazione assistita dell’app: consumi, credito, assistenza', banche: 'Attivazione assistita dell’app, in filiale o al telefono', assicurazioni: 'Attivazione assistita dell’area clienti: polizze, sinistri, pagamenti', retail: 'Tessera digitale nell’app, con aiuto in cassa', ecommerce: 'App e avvisi sugli ordini', abbonamenti: 'Primo accesso assistito per chi non è mai entrato' }, s: {} },
    vincolo: { l: 'Contratto mensile', nome: 'Contratto più lungo', m: 'quota di contratti annuali, churn a 6 mesi',
      a: { tutti: 'Contratto annuale con un vantaggio sul servizio, libero di restare mensile', abbonamenti: 'Piano annuale a chi usa il servizio da almeno 3 mesi, libero di restare mensile' }, s: { abbonamenti: S.miller } },
    assistenza: { l: 'Senza assistenza o protezione', nome: 'Prova dei servizi di assistenza', m: 'attivazioni dopo la prova, churn a 6 mesi',
      a: { tutti: 'Prova gratuita di assistenza e protezione a chi è a rischio alto' }, s: { tutti: S.grzybowski } },
    recenza: { l: 'Non compra da tempo', nome: 'Un tentativo di riattivazione', m: 'acquisti nei 60 giorni dopo il contatto',
      a: { tutti: 'Un solo messaggio di riattivazione', retail: 'Un solo messaggio, sui prodotti che il cliente compra di solito', ecommerce: 'Un solo messaggio, sulle categorie già ordinate', banche: 'Contatto della filiale sui servizi non più usati', abbonamenti: 'Un solo messaggio, con la funzione usata di più' }, s: {} },
    unico: { l: 'Un solo acquisto in 12 mesi', nome: 'Secondo acquisto', m: 'quota di secondi acquisti entro 60 giorni',
      a: { tutti: 'Promemoria per il secondo acquisto entro 30 giorni dal primo', retail: 'Buono sul reparto del primo acquisto, valido 30 giorni', ecommerce: 'Email dopo il primo ordine, sulla stessa categoria' }, s: { retail: S.yang } },
    guida: { l: 'Guida iniziale non completata', nome: 'Guida iniziale', m: 'guide completate, churn a 90 giorni',
      a: { tutti: 'Guida assistita alle funzioni di base' }, s: { tutti: S.retana } },
    ingresso: { l: 'Canale di acquisizione con più churn', nome: 'Conferma dopo la vendita', m: 'churn a 90 giorni per canale',
      a: { tutti: 'Conferma dopo la vendita: condizioni, prezzo, recesso' }, s: { tutti: S.retana, retail: null, ecommerce: null } },
    prodotto: { l: 'Prodotto con più churn', nome: 'Verifica del prodotto', m: 'churn per prodotto a 6 mesi',
      a: { tutti: 'Verifica di prezzo e qualità, poi un’alternativa a chi è a rischio alto' }, s: { tutti: S.ascarza } },
    concorrente: { l: 'Concorrente vicino', nome: 'Presidio delle zone contese', m: 'churn per zona a 6 mesi',
      a: { tutti: 'Invito nel punto vendita nelle zone in cui il concorrente è più vicino' }, s: {} },
    uscito: { l: 'Cliente già uscito', nome: 'Win-back secondo il motivo di uscita', m: 'tasso di rientro, permanenza dopo il rientro',
      a: { tutti: 'Uscito per il prezzo: sconto più servizio superiore. Uscito per il servizio: soluzione del problema prima dell’offerta', retail: 'Un solo invito a tornare, sui prodotti comprati di solito', ecommerce: 'Un solo invito a tornare, sulle categorie già ordinate' }, s: { tutti: S.kumar, retail: null, ecommerce: null } },
  }
  // il primo test e' sempre contatto si'/no: che cosa e' successo a chi l'ha provato
  root.LumeStudi = { ...S, primo: { tutti: S.godinho, energia: S.ofgem, assicurazioni: S.belbahri, banche: S.baloglu, retail: S.yang, ecommerce: S.yang, abbonamenti: S.lemmens } }
  if (typeof module !== 'undefined') module.exports = root.LumeSettori
})(typeof window !== 'undefined' ? window : globalThis)

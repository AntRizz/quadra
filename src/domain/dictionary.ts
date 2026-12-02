// Dizionario di partenza: parole chiave frequenti negli estratti conto italiani → categoria.
// Si applica dopo le regole dell'utente e dopo lo storico, quindi ogni correzione dell'utente vince.
// Le voci più specifiche stanno prima di quelle generiche.
// La categoria si applica solo se il segno del movimento è coerente (uscita → categoria di uscita).

import { lightNormalize } from './rules';

export interface DictEntry {
  category: string; // "Gruppo › Voce", come nelle categorie di partenza
  keywords: string[];
}

export const DICTIONARY: DictEntry[] = [
  // ---- entrate
  { category: 'Entrate da lavoro › Tredicesima e quattordicesima', keywords: ['tredicesima', 'quattordicesima', '13ma mensilita', '14ma mensilita'] },
  { category: 'Entrate da lavoro › Stipendio', keywords: ['stipendio', 'emolumenti', 'retribuzione', 'cedolino', 'salario', 'competenze mese', 'payroll', 'salary'] },
  { category: 'Entrate da lavoro › Pensione', keywords: ['pensione', 'rateo pensione'] },
  { category: 'Entrate da lavoro › TFR', keywords: ['tfr', 'trattamento di fine rapporto'] },
  { category: 'Altre entrate › Rimborso 730', keywords: ['rimborso 730', 'rimborso irpef', 'credito 730'] },
  { category: 'Altre entrate › Assegno unico e bonus', keywords: ['assegno unico', 'auu', 'bonus'] },
  { category: 'Altre entrate › Interessi e dividendi', keywords: ['interessi creditori', 'cedola', 'dividend', 'interest earned', 'interessi attivi'] },
  { category: 'Altre entrate › Affitti percepiti', keywords: ['canone locazione', 'affitto'] },
  { category: 'Altre entrate › Rimborsi e resi', keywords: ['rimborso', 'storno', 'reso', 'refund', 'cashback'] },

  // ---- catalogo esteso (1.3): voci specifiche, prima di quelle generiche
  { category: 'Entrate da lavoro › Buoni pasto', keywords: ['ricarica buoni pasto', 'accredito buoni pasto'] },
  { category: 'Altre entrate › Indennità INPS', keywords: ['naspi', 'indennita inps', 'indennita di malattia', 'indennita maternita'] },
  { category: 'Altre entrate › Vendite di oggetti usati', keywords: ['vinted payout', 'subito it vendita'] },
  { category: 'Tasse e tributi › Canone RAI', keywords: ['canone rai', 'canone tv'] },
  { category: 'Tasse e tributi › Multe', keywords: ['multa', 'verbale polizia', 'sanzione codice della strada', 'polizia municipale', 'polizia locale'] },
  { category: 'Alimentari › Tabacchi', keywords: ['tabacchi', 'tabaccheria'] },
  { category: 'Auto e trasporti › Ricarica auto elettrica', keywords: ['enel x way', 'be charge', 'ionity', 'tesla supercharger', 'free to x', 'electra', 'ewiva'] },
  { category: 'Auto e trasporti › Taxi e NCC', keywords: ['taxi', 'radiotaxi', 'it taxi', 'appTaxi', 'free now', 'freenow', 'uber trip', 'uber bv'] },
  { category: 'Auto e trasporti › Sharing e monopattini', keywords: ['lime', 'dott', 'bird rides', 'tier', 'voi technology', 'enjoy', 'share now', 'zity', 'bikemi', 'helbiz', 'cooltra'] },
  { category: 'Auto e trasporti › Lavaggio auto', keywords: ['autolavaggio', 'car wash', 'lavaggio auto'] },
  { category: 'Salute › Psicologo e terapie', keywords: ['psicolog*', 'psicoterap', 'unobravo', 'serenis'] },
  { category: 'Salute › Fisioterapia', keywords: ['fisioterap', 'osteopat*'] },
  { category: 'Salute › Analisi', keywords: ['laboratorio analisi', 'analisi cliniche', 'synlab', 'lifebrain', 'cerba'] },
  { category: 'Famiglia e figli › Mensa scolastica', keywords: ['mensa scolastica', 'refezione scolastica'] },
  { category: 'Famiglia e figli › Asilo e baby sitter', keywords: ['asilo nido', 'baby sitter', 'babysitter', 'scuola infanzia'] },
  { category: 'Famiglia e figli › Giocattoli', keywords: ['toys center', 'giocattoli', 'lego', 'citta del sole', 'prenatal toys'] },
  { category: 'Tempo libero › Cinema e spettacoli', keywords: ['cinema', 'uci cinemas', 'the space', 'teatro', 'multisala'] },
  { category: 'Tempo libero › Concerti ed eventi', keywords: ['ticketone', 'ticketmaster', 'vivaticket', 'dice fm', 'eventbrite', 'concerto'] },
  { category: 'Tempo libero › Libri', keywords: ['feltrinelli', 'mondadori store', 'libreria', 'giunti al punto', 'ibs it', 'kobo', 'kindle'] },
  { category: 'Tempo libero › Videogiochi', keywords: ['steam', 'steampowered', 'playstation network', 'nintendo', 'epic games', 'xbox store', 'game stop', 'gamestop', 'instant gaming'] },
  { category: 'Tempo libero › Palestra e sport', keywords: ['palestra', 'mcfit', 'virgin active', 'anytime fitness', 'fit active', 'piscina', 'fitness', 'playtomic', 'padel', 'decathlon pass'] },
  { category: 'Tempo libero › Musica', keywords: ['spotify', 'apple music', 'tidal', 'deezer', 'amazon music'] },
  { category: 'Tempo libero › Uscite e aperitivi', keywords: ['aperitivo', 'discoteca', 'lounge bar', 'cocktail bar', 'birreria'] },
  { category: 'Cura della persona › Parrucchiere e barbiere', keywords: ['parrucchier*', 'barbier*', 'barber', 'acconciature', 'hair salon', 'coiffeur'] },
  { category: 'Cura della persona › Estetista', keywords: ['estetista', 'centro estetico', 'beauty center', 'nail', 'manicure'] },
  { category: 'Cura della persona › Cosmetici e profumi', keywords: ['sephora', 'douglas', 'kiko', 'yves rocher', 'lush', 'profumeria', 'acqua e sapone', 'tigota', 'beauty star'] },
  { category: 'Viaggi › Voli', keywords: ['ryanair', 'easyjet', 'wizz air', 'wizzair', 'ita airways', 'volotea', 'vueling', 'lufthansa', 'air france', 'klm', 'british airways', 'emirates', 'aeroitalia', 'neos'] },
  { category: 'Viaggi › Alloggi', keywords: ['booking com', 'airbnb', 'hotel', 'albergo', 'b b', 'bed and breakfast', 'agriturismo', 'expedia', 'hostel', 'ostello', 'vrbo'] },
  { category: 'Viaggi › Noleggio auto', keywords: ['hertz', 'avis', 'europcar', 'sixt', 'locauto', 'maggiore rent', 'rentalcars', 'goldcar', 'noleggio auto'] },
  { category: 'Viaggi › Esperienze e tour', keywords: ['getyourguide', 'musement', 'tiqets', 'civitatis', 'viator'] },
  { category: 'Viaggi › Treni e bus', keywords: ['flixbus', 'itabus', 'frecciarossa', 'italo treno', 'ntv'] },
  { category: 'Tecnologia › App e software', keywords: ['apple com bill', 'google play', 'microsoft 365', 'adobe', 'canva', 'app store'] },
  { category: 'Tecnologia › Cloud e servizi online', keywords: ['google one', 'icloud', 'dropbox', 'claude', 'anthropic', 'openai', 'chatgpt', 'aruba', 'register it'] },
  { category: 'Tecnologia › Smartphone e accessori', keywords: ['apple store', 'samsung shop', 'xiaomi store', 'mediaworld', 'unieuro', 'euronics', 'trony', 'expert'] },
  { category: 'Debiti e finanziamenti › Rate PayPal e Klarna', keywords: ['paypal pay in 3', 'paga in 3 rate', 'klarna', 'scalapay'] },
  { category: 'Risparmio e investimenti › Criptovalute', keywords: ['coinbase', 'binance', 'young platform', 'kraken', 'bitpanda', 'crypto com', 'conio'] },
  { category: 'Varie › Spese postali', keywords: ['poste italiane spedizione', 'raccomandata', 'bollettino postale', 'spedizione'] },
  { category: 'Varie › Giochi e lotterie', keywords: ['lottomatica', 'sisal', 'snai', 'gratta e vinci', 'superenalotto', 'bet365', 'eurobet'] },

  // ---- casa
  { category: 'Casa › Mutuo', keywords: ['rata mutuo', 'mutuo'] },
  { category: 'Casa › Condominio', keywords: ['condominio', 'amministrazione condominiale', 'spese condominiali'] },
  { category: 'Casa › Affitto', keywords: ['canone locazione', 'affitto'] },
  { category: 'Casa › Gas', keywords: ['italgas', 'fornitura gas', 'bolletta gas'] },
  { category: 'Casa › Acqua', keywords: ['acquedotto', 'servizio idrico', 'abbanoa', 'smat', 'acea ato', 'bolletta acqua'] },
  { category: 'Casa › Luce', keywords: ['enel', 'edison', 'a2a', 'hera', 'iren', 'sorgenia', 'acea energia', 'e on', 'eon energia', 'engie', 'illumia', 'octopus energy', 'plenitude', 'servizio elettrico', 'bolletta luce'] },
  { category: 'Casa › Internet e telefono', keywords: ['tim', 'telecom italia', 'vodafone', 'windtre', 'wind tre', 'iliad', 'fastweb', 'ho mobile', 'kena', 'very mobile', 'postemobile', 'poste mobile', 'tiscali', 'eolo', 'coopvoce', 'sky wifi'] },
  { category: 'Casa › Arredamento', keywords: ['ikea', 'mondo convenienza', 'maisons du monde', 'poltronesofa'] },
  { category: 'Casa › Manutenzione', keywords: ['leroy merlin', 'bricoman', 'brico', 'obi', 'tecnomat', 'idraulico', 'elettricista', 'ferramenta'] },

  // ---- tasse
  { category: 'Tasse e tributi › IMU', keywords: ['imu'] },
  { category: 'Tasse e tributi › TARI', keywords: ['tari', 'tassa rifiuti'] },
  { category: 'Tasse e tributi › Bollo auto', keywords: ['bollo auto', 'tassa automobilistica', 'tasse automobilistiche'] },
  { category: 'Tasse e tributi › Altre imposte', keywords: ['f24', 'agenzia entrate', 'pagopa', 'pago pa'] },

  // ---- alimentari
  { category: 'Alimentari › Consegne a domicilio', keywords: ['glovo', 'deliveroo', 'just eat', 'justeat', 'uber eats'] },
  { category: 'Alimentari › Spesa', keywords: ['esselunga', 'conad', 'coop', 'ipercoop', 'lidl', 'eurospin', 'carrefour', 'penny', 'despar', 'interspar', 'eurospar', 'aldi', 'famila', 'crai', 'sigma', 'bennet', 'unes', 'todis', 'naturasi', 'tuodi', 'deco', 'simply', 'il gigante', 'tigre', 'iper', 'supermercato', 'market', 'alimentari', 'macelleria', 'panificio', 'forno', 'ortofrutta', 'md discount', 'pam panorama', 'pam local'] },
  { category: 'Alimentari › Ristoranti e bar', keywords: ['ristorante', 'pizzeria', 'trattoria', 'osteria', 'bar', 'caffe', 'cafe', 'mcdonald', 'burger king', 'autogrill', 'starbucks', 'sushi', 'kfc', 'old wild west', 'roadhouse', 'poke', 'gelateria', 'pasticceria', 'pub', 'bistrot', 'piadineria', 'kebab'] },

  // ---- auto e trasporti
  { category: 'Auto e trasporti › Assicurazione RC auto', keywords: ['rc auto', 'prima assicurazioni', 'genertel', 'linear assicurazioni', 'verti', 'conte it', 'zurich connect', 'allianz direct', 'quixa', 'direct line'] },
  { category: 'Auto e trasporti › Revisione e tagliandi', keywords: ['revisione', 'tagliando', 'officina', 'autofficina', 'gommista', 'carrozzeria', 'meccanico'] },
  { category: 'Auto e trasporti › Pedaggi e parcheggi', keywords: ['autostrade', 'autostrada', 'asti cuneo', 'sagat', 'peage', 'telepass', 'parcheggio', 'easypark', 'pedaggio', 'unipolmove'] },
  { category: 'Auto e trasporti › Carburante', keywords: ['eni', 'enilive', 'agip', 'q8', 'tamoil', 'esso', 'shell', 'totalenergies', 'erg', 'carburant', 'benzina', 'distributore', 'stazione di servizio'] },
  { category: 'Auto e trasporti › Mezzi pubblici e treni', keywords: ['trenitalia', 'italo', 'trasporti pubblici', 'autobus', 'lignes d azur', 'tep', 'sncf', 'ratp', 'ntv', 'frecciarossa', 'atac', 'gtt', 'flixbus', 'itabus', 'free now', 'freenow', 'uber', 'mycicero', 'trenord', 'metro', 'tper', 'busitalia'] },

  // ---- salute
  { category: 'Salute › Farmacia', keywords: ['farmacia', 'parafarmacia', 'farmacie'] },
  { category: 'Salute › Dentista', keywords: ['dentist', 'odontoiatr', 'studio dentistico'] },
  { category: 'Salute › Ottico', keywords: ['ottica', 'ottico', 'salmoiraghi', 'grandvision', 'occhiali'] },
  { category: 'Salute › Visite ed esami', keywords: ['ospedale', 'asl', 'ausl', 'ticket sanitario', 'poliambulatorio', 'laboratorio analisi', 'centro medico', 'cup', 'medico', 'clinica', 'fisioterap'] },

  // ---- famiglia
  { category: 'Famiglia e figli › Scuola e università', keywords: ['scuola', 'universita', 'tasse universitarie', 'mensa scolastica', 'asilo', 'libri scolastici', 'politecnico', 'ateneo'] },
  { category: 'Famiglia e figli › Sport e attività', keywords: ['palestra', 'piscina', 'asd', 'ssd', 'fitness', 'mcfit', 'virgin active', 'scuola calcio', 'danza'] },
  { category: 'Famiglia e figli › Animali', keywords: ['veterinari', 'arcaplanet', 'maxi zoo', 'isola dei tesori', 'pet shop'] },
  { category: 'Famiglia e figli › Abbigliamento', keywords: ['zara', 'h m', 'ovs', 'primark', 'calzedonia', 'intimissimi', 'tezenis', 'benetton', 'decathlon', 'foot locker', 'pull bear', 'bershka', 'uniqlo', 'coin', 'piazza italia', 'terranova', 'pittarello', 'scarpe'] },

  // ---- tempo libero
  { category: 'Tempo libero › Abbonamenti digitali', keywords: ['netflix', 'spotify', 'google one', 'icloud', 'claude', 'openai', 'chatgpt', 'canone piano', 'disney', 'prime video', 'amazon prime', 'dazn', 'sky italia', 'now tv', 'apple com bill', 'itunes', 'icloud', 'google play', 'youtube', 'chatgpt', 'openai', 'playstation', 'xbox', 'audible', 'paramount', 'timvision', 'infinity'] },
  { category: 'Tempo libero › Shopping online', keywords: ['amazon', 'amzn', 'zalando', 'ebay', 'aliexpress', 'shein', 'temu', 'vinted', 'wish'] },
  { category: 'Tempo libero › Vacanze', keywords: ['booking com', 'airbnb', 'ryanair', 'easyjet', 'wizz', 'ita airways', 'volotea', 'hotel', 'expedia', 'trivago', 'edreams', 'lastminute', 'albergo', 'b b', 'agriturismo', 'traghett', 'moby', 'tirrenia', 'grimaldi'] },
  { category: 'Tempo libero › Hobby', keywords: ['playtomic', 'feltrinelli', 'mondadori', 'libreria', 'steam', 'cinema', 'teatro', 'ticketone', 'mediaworld', 'unieuro', 'euronics', 'trony', 'expert', 'game stop', 'gamestop'] },

  // ---- debiti
  { category: 'Debiti e finanziamenti › Cessione del quinto', keywords: ['cessione del quinto', 'cessione quinto'] },
  { category: 'Debiti e finanziamenti › Rate a tasso zero', keywords: ['scalapay', 'klarna', 'paga in 3', 'pay in 3', 'heylight', 'pagodil'] },
  { category: 'Debiti e finanziamenti › Prestito personale', keywords: ['rata prestito', 'findomestic', 'agos', 'compass', 'cofidis', 'santander consumer', 'younited', 'deutsche bank easy', 'prestito'] },
  { category: 'Debiti e finanziamenti › Interessi e commissioni bancarie', keywords: ['commissioni', 'commissione', 'canone conto', 'canone mensile', 'imposta di bollo', 'spese tenuta conto', 'competenze di chiusura', 'interessi passivi', 'spese invio', 'canone carta'] },

  // ---- risparmio e assicurazioni
  { category: 'Risparmio e investimenti › Fondo pensione', keywords: ['fondo pensione', 'previdenza complementare'] },
  { category: 'Risparmio e investimenti › Polizze vita', keywords: ['polizza vita'] },
  { category: 'Assicurazioni › Altre polizze', keywords: ['assicurazion', 'polizza', 'generali', 'unipol', 'allianz', 'axa', 'reale mutua', 'cattolica', 'groupama'] },

  // ---- varie
  { category: 'Varie › Donazioni', keywords: ['donazione', 'erogazione liberale', 'onlus', 'beneficenza'] },
  { category: 'Varie › Prelievi contanti', keywords: ['prelievo', 'prelevamento', 'cash withdrawal'] },
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Normalizza per il confronto: minuscole, senza accenti, punteggiatura come spazio. */
function prep(s: string): string {
  return ` ${lightNormalize(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;
}

const COMPILED = DICTIONARY.map((e) => ({
  category: e.category,
  // parole chiave che finiscono con una lettera "troncata" (es. "dentist") valgono come prefisso
  patterns: e.keywords.map((k) => {
    const kw = prep(k).trim();
    const prefix = /(?:ist|atr|ion|ant|rap|ett|ari)$/.test(kw) || k.endsWith('*');
    return new RegExp(` ${escapeRe(kw)}${prefix ? '' : ' '}`);
  }),
}));

/** Restituisce l'etichetta "Gruppo › Voce" suggerita dal dizionario, oppure null. */
export function dictionaryMatch(description: string): string | null {
  const text = prep(description);
  for (const e of COMPILED) if (e.patterns.some((p) => p.test(text))) return e.category;
  return null;
}

/** Tutte le categorie candidate in ordine (serve quando la prima ha il segno sbagliato). */
export function dictionaryMatches(description: string): string[] {
  const text = prep(description);
  return COMPILED.filter((e) => e.patterns.some((p) => p.test(text))).map((e) => e.category);
}

// Categorie di partenza pensate per una famiglia italiana. L'utente può modificarle.
// taxTag segnala le spese potenzialmente detraibili nel 730 (solo promemoria, non un calcolo fiscale).

export interface CategorySeed {
  name: string;
  kind: 'uscita' | 'entrata';
  children: { name: string; taxTag?: string }[];
}

export const DEFAULT_CATEGORIES: CategorySeed[] = [
  {
    name: 'Entrate da lavoro',
    kind: 'entrata',
    children: [{ name: 'Stipendio' }, { name: 'Tredicesima e quattordicesima' }, { name: 'Pensione' }, { name: 'TFR' }, { name: 'Lavoro occasionale' }],
  },
  {
    name: 'Altre entrate',
    kind: 'entrata',
    children: [
      { name: 'Rimborso 730' },
      { name: 'Assegno unico e bonus' },
      { name: 'Affitti percepiti' },
      { name: 'Interessi e dividendi' },
      { name: 'Regali ricevuti' },
      { name: 'Rimborsi e resi' },
    ],
  },
  {
    name: 'Casa',
    kind: 'uscita',
    children: [
      { name: 'Mutuo', taxTag: 'interessi mutuo prima casa' },
      { name: 'Affitto' },
      { name: 'Condominio' },
      { name: 'Luce' },
      { name: 'Gas' },
      { name: 'Acqua' },
      { name: 'Internet e telefono' },
      { name: 'Manutenzione' },
      { name: 'Arredamento' },
    ],
  },
  {
    name: 'Tasse e tributi',
    kind: 'uscita',
    children: [{ name: 'IMU' }, { name: 'TARI' }, { name: 'IRPEF e addizionali' }, { name: 'Bollo auto' }, { name: 'Altre imposte' }],
  },
  {
    name: 'Alimentari',
    kind: 'uscita',
    children: [{ name: 'Spesa' }, { name: 'Ristoranti e bar' }, { name: 'Consegne a domicilio' }],
  },
  {
    name: 'Auto e trasporti',
    kind: 'uscita',
    children: [
      { name: 'Carburante' },
      { name: 'Assicurazione RC auto' },
      { name: 'Revisione e tagliandi' },
      { name: 'Pedaggi e parcheggi' },
      { name: 'Mezzi pubblici e treni' },
      { name: 'Rata auto' },
    ],
  },
  {
    name: 'Salute',
    kind: 'uscita',
    children: [
      { name: 'Farmacia', taxTag: 'spese sanitarie' },
      { name: 'Visite ed esami', taxTag: 'spese sanitarie' },
      { name: 'Dentista', taxTag: 'spese sanitarie' },
      { name: 'Ottico', taxTag: 'spese sanitarie' },
    ],
  },
  {
    name: 'Famiglia e figli',
    kind: 'uscita',
    children: [
      { name: 'Scuola e università', taxTag: 'spese istruzione' },
      { name: 'Sport e attività', taxTag: 'attività sportive ragazzi' },
      { name: 'Abbigliamento' },
      { name: 'Animali', taxTag: 'spese veterinarie' },
      { name: 'Regali' },
    ],
  },
  {
    name: 'Tempo libero',
    kind: 'uscita',
    children: [{ name: 'Vacanze' }, { name: 'Abbonamenti digitali' }, { name: 'Hobby' }, { name: 'Shopping online' }],
  },
  {
    name: 'Debiti e finanziamenti',
    kind: 'uscita',
    children: [
      { name: 'Prestito personale' },
      { name: 'Cessione del quinto' },
      { name: 'Rate a tasso zero' },
      { name: 'Carta revolving' },
      { name: 'Interessi e commissioni bancarie' },
    ],
  },
  {
    name: 'Risparmio e investimenti',
    kind: 'uscita',
    children: [{ name: 'Fondo pensione', taxTag: 'previdenza complementare' }, { name: 'Piano di accumulo' }, { name: 'Polizze vita', taxTag: 'premi assicurativi' }],
  },
  {
    name: 'Assicurazioni',
    kind: 'uscita',
    children: [{ name: 'Casa' }, { name: 'Salute' }, { name: 'Altre polizze' }],
  },
  {
    name: 'Varie',
    kind: 'uscita',
    children: [{ name: 'Prelievi contanti' }, { name: 'Donazioni', taxTag: 'erogazioni liberali' }, { name: 'Altro' }],
  },
];

/**
 * Catalogo esteso (dalla 1.3): voci aggiunte alle categorie di partenza, così quasi nessuno deve crearne a mano.
 * Struttura ispirata alla classificazione dei consumi COICOP 2018 delle Nazioni Unite (13 divisioni:
 * alimentari, abbigliamento, abitazione e utenze, arredo, salute, trasporti, comunicazione, tempo libero,
 * istruzione, ristoranti e alloggi, assicurazioni e servizi finanziari, cura della persona), adattata
 * alle voci che si leggono negli estratti conto italiani. Si aggiungono anche agli archivi già esistenti
 * (per nome, senza toccare quelle che l'utente ha creato o rinominato).
 */
export const EXTRA_CATEGORIES: CategorySeed[] = [
  { name: 'Entrate da lavoro', kind: 'entrata', children: [{ name: 'Premi e bonus aziendali' }, { name: 'Buoni pasto' }, { name: 'Welfare aziendale' }, { name: 'Rimborsi spese di lavoro' }] },
  { name: 'Altre entrate', kind: 'entrata', children: [{ name: 'Indennità INPS' }, { name: 'Vendite di oggetti usati' }, { name: 'Cashback e premi' }, { name: 'Vincite' }, { name: 'Soldi da familiari' }] },
  { name: 'Casa', kind: 'uscita', children: [{ name: 'Riscaldamento' }, { name: 'Pulizie e colf' }, { name: 'Elettrodomestici' }, { name: 'Casalinghi e detersivi' }, { name: 'Giardino e piante' }] },
  { name: 'Tasse e tributi', kind: 'uscita', children: [{ name: 'Canone RAI' }, { name: 'Multe' }] },
  { name: 'Alimentari', kind: 'uscita', children: [{ name: 'Caffè e colazioni' }, { name: 'Pranzi fuori' }, { name: 'Alcolici' }, { name: 'Tabacchi' }] },
  { name: 'Auto e trasporti', kind: 'uscita', children: [{ name: 'Ricarica auto elettrica' }, { name: 'Taxi e NCC' }, { name: 'Sharing e monopattini' }, { name: 'Bici' }, { name: 'Lavaggio auto' }] },
  { name: 'Salute', kind: 'uscita', children: [{ name: 'Psicologo e terapie', taxTag: 'spese sanitarie' }, { name: 'Fisioterapia', taxTag: 'spese sanitarie' }, { name: 'Analisi', taxTag: 'spese sanitarie' }] },
  { name: 'Famiglia e figli', kind: 'uscita', children: [{ name: 'Asilo e baby sitter', taxTag: 'spese istruzione' }, { name: 'Mensa scolastica', taxTag: 'spese istruzione' }, { name: 'Giocattoli' }, { name: 'Paghetta' }] },
  { name: 'Tempo libero', kind: 'uscita', children: [{ name: 'Cinema e spettacoli' }, { name: 'Concerti ed eventi' }, { name: 'Libri' }, { name: 'Videogiochi' }, { name: 'Palestra e sport' }, { name: 'Uscite e aperitivi' }, { name: 'Musica' }] },
  { name: 'Cura della persona', kind: 'uscita', children: [{ name: 'Parrucchiere e barbiere' }, { name: 'Estetista' }, { name: 'Cosmetici e profumi' }, { name: 'Igiene personale' }] },
  { name: 'Viaggi', kind: 'uscita', children: [{ name: 'Voli' }, { name: 'Alloggi' }, { name: 'Treni e bus' }, { name: 'Noleggio auto' }, { name: 'Esperienze e tour' }] },
  { name: 'Tecnologia', kind: 'uscita', children: [{ name: 'Smartphone e accessori' }, { name: 'Computer' }, { name: 'App e software' }, { name: 'Cloud e servizi online' }] },
  { name: 'Debiti e finanziamenti', kind: 'uscita', children: [{ name: 'Rate PayPal e Klarna' }] },
  // 1.14: spese pagate con buoni pasto e voucher welfare (categoria automatica dei conti a buoni)
  { name: 'Spese con buoni', kind: 'uscita', children: [{ name: 'Buoni pasto' }, { name: 'Welfare' }] },
  { name: 'Risparmio e investimenti', kind: 'uscita', children: [{ name: 'Conto deposito' }, { name: 'Criptovalute' }, { name: 'Salvadanaio' }] },
  { name: 'Assicurazioni', kind: 'uscita', children: [{ name: 'Viaggio' }, { name: 'Animali' }] },
  { name: 'Varie', kind: 'uscita', children: [{ name: 'Spese postali' }, { name: 'Giochi e lotterie' }, { name: 'Feste e ricorrenze' }] },
];

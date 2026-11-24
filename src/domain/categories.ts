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

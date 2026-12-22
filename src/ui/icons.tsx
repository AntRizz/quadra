// Icone delle categorie e dei conti: set Lucide (open source, licenza ISC), tratto sottile e minimal.
// La scelta è per nome della voce; se una voce è nuova o rinominata si usa l'icona del gruppo.
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Trash2, Heater, Building, HousePlus, BadgeEuro, MapPinHouse, CarTaxiFront, Stamp, Flower, Brush, Radio, Luggage, Palette, Sandwich, ClipboardCheck, CalendarCheck, Accessibility, Vault, AppWindow, ToyBrick,
  CookingPot, Apple, Baby, Banknote, Bath, Beer, Bike, BookOpen, Briefcase, Bus, Car, CarFront, Cat, Cigarette, Clapperboard, Cloud, Coffee,
  Coins, CreditCard, Dumbbell, Flame, Flower2, Gamepad2, Gift, GraduationCap, HandCoins, HandHeart, Heart, HeartPulse, Home,
  Hotel, Landmark, Laptop, Lightbulb, Mail, Map, MapPin, Microscope, Music, Package, PartyPopper, PawPrint, PiggyBank, Pill, Plane, Plug,
  Receipt, RefreshCw, Scissors, Shield, ShieldCheck, Shirt, ShoppingBag, ShoppingBasket, ShoppingCart, Smartphone, Sofa, Sparkles,
  SprayCan, Stethoscope, Tag, Train, TrendingUp, Trophy, Truck, Tv, Umbrella, UtensilsCrossed, Wallet, WalletCards, Wifi,
  Wine, Wrench, Zap, Bitcoin, Brain, CircleDollarSign, Dices, Droplets, Fuel, Glasses, Gauge, Hammer, KeyRound, Leaf,
  ParkingMeter, PlugZap, Scale, School, Sprout, Tractor, Users, Utensils, Waves, Armchair, Award, BadgePercent, Calculator, FileText,
  Hourglass, LifeBuoy, Smile, Ticket as TicketIcon, WashingMachine, FlaskConical, Wheat, NotebookPen,
} from 'lucide-react';

import { groupColor } from '../domain/groupColors';

const BY_NAME: Record<string, LucideIcon> = {
  // gruppi
  'Entrate da lavoro': Briefcase,
  'Altre entrate': HandCoins,
  Casa: Home,
  'Tasse e tributi': Landmark,
  Alimentari: ShoppingBasket,
  'Auto e trasporti': Car,
  Salute: HeartPulse,
  'Famiglia e figli': Users,
  'Tempo libero': Sparkles,
  'Debiti e finanziamenti': Receipt,
  'Risparmio e investimenti': PiggyBank,
  Assicurazioni: Shield,
  Varie: Package,
  'Cura della persona': Scissors,
  Viaggi: Luggage,
  Tecnologia: Laptop,
  // entrate
  Stipendio: Banknote,
  'Tredicesima e quattordicesima': Award,
  Pensione: Hourglass,
  TFR: Briefcase,
  'Lavoro occasionale': Hammer,
  'Premi e bonus aziendali': Trophy,
  'Buoni pasto': Utensils,
  'Welfare aziendale': HandHeart,
  Welfare: HandHeart,
  'Spese con buoni': TicketIcon,
  'Rimborsi spese di lavoro': Receipt,
  'Rimborso 730': FileText,
  'Assegno unico e bonus': Baby,
  'Affitti percepiti': KeyRound,
  'Interessi e dividendi': TrendingUp,
  'Regali ricevuti': Gift,
  'Rimborsi e resi': RefreshCw,
  'Indennità INPS': BadgeEuro,
  'Vendite di oggetti usati': Tag,
  'Cashback e premi': BadgePercent,
  Vincite: Dices,
  'Soldi da familiari': Heart,
  // casa
  Mutuo: HousePlus,
  Affitto: KeyRound,
  Condominio: Building,
  Luce: Lightbulb,
  Gas: Flame,
  Acqua: Droplets,
  'Internet e telefono': Wifi,
  Manutenzione: Wrench,
  Arredamento: Sofa,
  Riscaldamento: Heater,
  'Pulizie e colf': SprayCan,
  Elettrodomestici: WashingMachine,
  'Casalinghi e detersivi': CookingPot,
  'Giardino e piante': Flower2,
  // tasse
  IMU: MapPinHouse,
  TARI: Trash2,
  'IRPEF e addizionali': Scale,
  'Bollo auto': Stamp,
  'Altre imposte': Landmark,
  'Canone RAI': Radio,
  Multe: Gauge,
  // alimentari
  Spesa: ShoppingCart,
  'Ristoranti e bar': UtensilsCrossed,
  'Consegne a domicilio': Truck,
  'Caffè e colazioni': Coffee,
  'Pranzi fuori': Sandwich,
  Alcolici: Wine,
  Tabacchi: Cigarette,
  // trasporti
  Carburante: Fuel,
  'Assicurazione RC auto': ShieldCheck,
  'Revisione e tagliandi': ClipboardCheck,
  'Pedaggi e parcheggi': ParkingMeter,
  'Mezzi pubblici e treni': Train,
  'Rata auto': CarFront,
  'Ricarica auto elettrica': PlugZap,
  'Taxi e NCC': CarTaxiFront,
  'Sharing e monopattini': MapPin,
  Bici: Bike,
  'Lavaggio auto': Waves,
  // salute
  Farmacia: Pill,
  'Visite ed esami': Stethoscope,
  Dentista: Smile,
  Ottico: Glasses,
  'Psicologo e terapie': Brain,
  Fisioterapia: Accessibility,
  Analisi: Microscope,
  // famiglia
  'Scuola e università': GraduationCap,
  'Sport e attività': Trophy,
  Abbigliamento: Shirt,
  Animali: PawPrint,
  Regali: Gift,
  'Asilo e baby sitter': Baby,
  'Mensa scolastica': School,
  Giocattoli: ToyBrick,
  Paghetta: Coins,
  // tempo libero
  Vacanze: Umbrella,
  'Abbonamenti digitali': Tv,
  Hobby: Palette,
  'Shopping online': ShoppingBag,
  'Cinema e spettacoli': Clapperboard,
  'Concerti ed eventi': TicketIcon,
  Libri: BookOpen,
  Videogiochi: Gamepad2,
  'Palestra e sport': Dumbbell,
  'Uscite e aperitivi': Beer,
  Musica: Music,
  // cura della persona
  'Parrucchiere e barbiere': Scissors,
  Estetista: Flower,
  'Cosmetici e profumi': Brush,
  'Igiene personale': Bath,
  // viaggi
  Voli: Plane,
  Alloggi: Hotel,
  'Treni e bus': Bus,
  'Noleggio auto': Car,
  'Esperienze e tour': Map,
  // tecnologia
  'Smartphone e accessori': Smartphone,
  Computer: Laptop,
  'App e software': AppWindow,
  'Cloud e servizi online': Cloud,
  // debiti
  'Prestito personale': HandCoins,
  'Cessione del quinto': Calculator,
  'Rate a tasso zero': CalendarCheck,
  'Carta revolving': CreditCard,
  'Interessi e commissioni bancarie': Landmark,
  'Rate PayPal e Klarna': WalletCards,
  // risparmio
  'Fondo pensione': Hourglass,
  'Piano di accumulo': TrendingUp,
  'Polizze vita': HeartPulse,
  'Conto deposito': Vault,
  Criptovalute: Bitcoin,
  Salvadanaio: PiggyBank,
  // assicurazioni (i nomi doppi come "Casa", "Salute" e "Viaggio" usano un'icona sola)
  'Altre polizze': Shield,
  // varie
  'Prelievi contanti': Banknote,
  Donazioni: HandHeart,
  Altro: Package,
  'Spese postali': Mail,
  'Giochi e lotterie': Dices,
  'Feste e ricorrenze': PartyPopper,
  // obiettivi
  'Fondo emergenze': LifeBuoy,
  Auto: Car,
  Viaggio: Plane,
  Matrimonio: Heart,
  'Telefono nuovo': Smartphone,
  Corso: GraduationCap,
  'Qualcosa per me': Gift,
  // impresa
  'Impresa: ricavi': CircleDollarSign,
  'Impresa: costi': Tractor,
  'Rate dei finanziamenti': Receipt,
};

/** Parole chiave per le voci create dall'utente (es. "Veterinario" → zampa). */
const BY_WORD: [RegExp, LucideIcon][] = [
  [/vet|cane|gatt|animal/i, Cat],
  [/auto|macchin/i, Car],
  [/casa|affitt/i, Home],
  [/cibo|spesa|super/i, Apple],
  [/viagg|vacanz/i, Plane],
  [/regal/i, Gift],
  [/salut|medic/i, Stethoscope],
  [/sport|palestr/i, Dumbbell],
  [/scuol|corso|libr/i, BookOpen],
  [/abbonam|stream/i, Tv],
  [/luce|energia|elettric/i, Zap],
  [/telefon|cellular/i, Smartphone],
  [/bar|caff/i, Coffee],
  [/vino|birr/i, Wine],
  [/semi|piante|orto|campo|agric/i, Leaf],
  [/attrezz|macchinari/i, Tractor],
  [/carica|presa/i, Plug],
  [/arred|mobil/i, Armchair],
];

export function categoryIcon(name: string | null | undefined, groupName?: string | null): LucideIcon {
  if (!name) return Tag;
  return BY_NAME[name] ?? BY_WORD.find(([re]) => re.test(name))?.[1] ?? (groupName ? BY_NAME[groupName] : undefined) ?? Tag;
}

/** Icona della categoria, già pronta: tratto sottile, colore del testo. */
export function CatIcon({ name, group, size = 18 }: { name: string | null | undefined; group?: string | null; size?: number }) {
  const I = categoryIcon(name, group);
  return <I size={size} strokeWidth={1.6} aria-hidden="true" className="cat-icon" />;
}

/** Icona della categoria nel riquadro a foglia (la forma delle barre dell'icona dell'app), nel colore del suo gruppo. */
export function CatTile({ name, group, size = 18, className = 'tx-ico', children }: { name?: string | null; group?: string | null; size?: number; className?: string; children?: ReactNode }) {
  return <span className={`${className} g`} style={{ ['--g' as string]: groupColor(group).css }} aria-hidden="true">{children ?? <CatIcon name={name} group={group} size={size} />}</span>;
}

const KIND_ICON: Record<string, LucideIcon> = {
  conto: Landmark,
  carta: CreditCard,
  prepagata: WalletCards,
  pagamenti: Smartphone,
  risparmio: PiggyBank,
  investimenti: TrendingUp,
  contanti: Banknote,
  buoni: Utensils,
  previdenza: Hourglass,
};

export function AccountKindIcon({ kind, size = 18 }: { kind: string; size?: number }) {
  const I = KIND_ICON[kind] ?? Wallet;
  return <I size={size} strokeWidth={1.6} aria-hidden="true" className="cat-icon" />;
}

const OP_ICON: Record<string, LucideIcon> = { trattamento: FlaskConical, concimazione: Sprout, lavorazione: Tractor, semina: Wheat, irrigazione: Droplets, raccolta: ShoppingBasket, altro: NotebookPen };
/** Icona di un'operazione del quaderno di campagna. */
export function OpIcon({ kind, size = 15 }: { kind: string; size?: number }) {
  const I = OP_ICON[kind] ?? NotebookPen;
  return <I size={size} strokeWidth={1.7} aria-hidden="true" className="cat-icon" />;
}

/** Icona piccola dentro una riga di testo (al posto delle emoji): stessa altezza del testo, stesso tratto delle altre. */
export function Ic({ i: I, label }: { i: LucideIcon; label?: string }) {
  return <I className="ic-inline" size="1em" strokeWidth={1.9} aria-hidden={label ? undefined : true} aria-label={label} role={label ? 'img' : undefined} />;
}

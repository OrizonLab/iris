import type { Prisma } from '@prisma/client';

// --- Calendrier de la société : jours ouvrés et jours fériés (lot K-2c) ---
// Réponse de Nelson du 22-12-2026 (10:32:22 UTC) à la carte « Quand émettre la facture d'une période prévue un week-end ou
// un jour férié ? » : « Le jour ouvré suivant ». Quels jours sont ouvrés (Q-984-1 de l'avis de l'expert-comptable sur #984) :
// option (c), calendrier réglé par la société (règle permanente 1), réglé à l'installation sur l'option (a), du lundi au
// vendredi hors jours fériés légaux (choix de coordination par défaut, à confirmer : « les fériés nationaux préremplis,
// réglables »), confirmé par Nelson le 26-12-2026 (Q-986-1, « Oui, tel quel »). Lu par la facturation automatique et, depuis le
// lot J-1, par le planning, qui grise les jours non ouvrés et signale les jours fériés (GET /api/planning/calendrier).
// - Jours ouvrés : jours de la semaine, numérotés comme la norme ISO (1 = lundi … 7 = dimanche) ; au moins un (CHECK en base).
// - Jours fériés : liste fermée de treize jours calculés chaque année (choix C2 de K-2c, à confirmer) : les onze jours fériés
//   légaux (C. trav. L3133-1), retenus à l'installation, et les deux jours propres à l'Alsace-Moselle (C. trav. L3134-13 :
//   Vendredi saint, 26 décembre), non retenus. Les jours fériés propres aux départements d'outre-mer et les jours fériés
//   locaux n'y sont pas (hors périmètre de K-2c). Textes cités de mémoire : liste à confirmer par l'avis de l'expert-comptable.

export type CodeJourFerie =
  | 'JOUR_DE_L_AN' | 'VENDREDI_SAINT' | 'LUNDI_DE_PAQUES' | 'FETE_DU_TRAVAIL' | 'VICTOIRE_1945' | 'ASCENSION'
  | 'LUNDI_DE_PENTECOTE' | 'FETE_NATIONALE' | 'ASSOMPTION' | 'TOUSSAINT' | 'ARMISTICE' | 'NOEL' | 'SAINT_ETIENNE';

const MS_PAR_JOUR = 86_400_000;

// Dimanche de Pâques du calendrier grégorien (algorithme anonyme dit de Meeus, Jones et Butcher), en AAAA-MM-JJ.
export function dimancheDePaques(annee: number): string {
  const a = annee % 19;
  const b = Math.floor(annee / 100);
  const c = annee % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31);
  const jour = ((h + l - 7 * m + 114) % 31) + 1;
  return `${annee}-${String(mois).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
}

const decaler = (jour: string, jours: number) => new Date(Date.parse(`${jour}T00:00:00.000Z`) + jours * MS_PAR_JOUR).toISOString().slice(0, 10);
const fixe = (mois: string, jour: string) => (annee: number) => `${annee}-${mois}-${jour}`;
const depuisPaques = (jours: number) => (annee: number) => decaler(dimancheDePaques(annee), jours);

// Ordre : celui de l'année. `legal` : jour férié légal (C. trav. L3133-1), retenu à l'installation.
export const JOURS_FERIES: ReadonlyArray<{ code: CodeJourFerie; legal: boolean; date: (annee: number) => string }> = [
  { code: 'JOUR_DE_L_AN', legal: true, date: fixe('01', '01') },
  { code: 'VENDREDI_SAINT', legal: false, date: depuisPaques(-2) },
  { code: 'LUNDI_DE_PAQUES', legal: true, date: depuisPaques(1) },
  { code: 'FETE_DU_TRAVAIL', legal: true, date: fixe('05', '01') },
  { code: 'VICTOIRE_1945', legal: true, date: fixe('05', '08') },
  { code: 'ASCENSION', legal: true, date: depuisPaques(39) },
  { code: 'LUNDI_DE_PENTECOTE', legal: true, date: depuisPaques(50) },
  { code: 'FETE_NATIONALE', legal: true, date: fixe('07', '14') },
  { code: 'ASSOMPTION', legal: true, date: fixe('08', '15') },
  { code: 'TOUSSAINT', legal: true, date: fixe('11', '01') },
  { code: 'ARMISTICE', legal: true, date: fixe('11', '11') },
  { code: 'NOEL', legal: true, date: fixe('12', '25') },
  { code: 'SAINT_ETIENNE', legal: false, date: fixe('12', '26') },
];
export const CODES_JOURS_FERIES: readonly string[] = JOURS_FERIES.map((f) => f.code);
// Valeurs à l'installation, reprises par la migration 20261222120000 (défauts des colonnes).
export const JOURS_OUVRES_PAR_DEFAUT: readonly number[] = [1, 2, 3, 4, 5];
export const JOURS_FERIES_PAR_DEFAUT: readonly string[] = JOURS_FERIES.filter((f) => f.legal).map((f) => f.code);

export type Calendrier = { joursOuvres: number[]; joursFeries: string[] };

// Jour de la semaine ISO (1 = lundi … 7 = dimanche) d'un jour civil AAAA-MM-JJ.
export function jourDeLaSemaine(jour: string): number {
  return new Date(`${jour}T00:00:00.000Z`).getUTCDay() || 7;
}

export function estJourFerie(jour: string, joursFeries: readonly string[]): boolean {
  const annee = Number(jour.slice(0, 4));
  return JOURS_FERIES.some((f) => joursFeries.includes(f.code) && f.date(annee) === jour);
}

// Code du jour férié retenu qui tombe ce jour, ou null (lot J-1 : affiché au planning).
export function jourFerieRetenu(jour: string, joursFeries: readonly string[]): CodeJourFerie | null {
  const annee = Number(jour.slice(0, 4));
  return JOURS_FERIES.find((f) => joursFeries.includes(f.code) && f.date(annee) === jour)?.code ?? null;
}

export function estJourOuvre(jour: string, calendrier: Calendrier): boolean {
  return calendrier.joursOuvres.includes(jourDeLaSemaine(jour)) && !estJourFerie(jour, calendrier.joursFeries);
}

// Premier jour ouvré à partir de `jour` (compris), ou null si aucun dans l'année qui suit (calendrier sans jour ouvré,
// que la base refuse).
export function premierJourOuvre(jour: string, calendrier: Calendrier): string | null {
  for (let i = 0; i <= 366; i += 1) {
    const candidat = decaler(jour, i);
    if (estJourOuvre(candidat, calendrier)) return candidat;
  }
  return null;
}

// Premier jour ouvré après `jour` (exclu).
export function jourOuvreSuivant(jour: string, calendrier: Calendrier): string | null {
  return premierJourOuvre(decaler(jour, 1), calendrier);
}

// Lecture du réglage ; sans ligne de paramètres, les valeurs de l'installation.
export async function lireCalendrier(db: Pick<Prisma.TransactionClient, 'parametres'>): Promise<Calendrier> {
  const p = await db.parametres.findUnique({ where: { id: 'singleton' }, select: { joursOuvres: true, joursFeries: true } });
  return { joursOuvres: p ? [...p.joursOuvres] : [...JOURS_OUVRES_PAR_DEFAUT], joursFeries: p ? [...p.joursFeries] : [...JOURS_FERIES_PAR_DEFAUT] };
}

// Lecture d'une saisie (PUT /api/parametres) : rend la liste triée et sans doublon, ou null si elle est refusée.
export const REFUS_JOURS_OUVRES = 'Les jours ouvrés se choisissent parmi les jours de la semaine (au moins un).';
export const REFUS_JOURS_FERIES = 'Les jours fériés se choisissent dans la liste proposée par Iris.';
export function lireJoursOuvres(valeur: unknown): number[] | null {
  if (!Array.isArray(valeur) || !valeur.length) return null;
  if (!valeur.every((j) => Number.isInteger(j) && j >= 1 && j <= 7)) return null;
  return [...new Set(valeur as number[])].sort((a, b) => a - b);
}
export function lireJoursFeries(valeur: unknown): string[] | null {
  if (!Array.isArray(valeur)) return null;
  if (!valeur.every((c) => typeof c === 'string' && CODES_JOURS_FERIES.includes(c))) return null;
  const retenus = new Set(valeur as string[]);
  return CODES_JOURS_FERIES.filter((c) => retenus.has(c));
}

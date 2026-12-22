// ---------------------------------------------------------------------------
// Calendrier de la société : jours ouvrés et jours fériés (lot K-2c ; miroir des libellés de server/src/commun/calendrier.ts,
// où les dates se calculent). Réponse de Nelson du 22-12-2026 à « Quand émettre la facture d'une période prévue un week-end
// ou un jour férié ? » : « Le jour ouvré suivant ». À l'installation : du lundi au vendredi, hors les onze jours fériés
// légaux (choix par défaut, à confirmer) ; réglable par l'administration.
// ---------------------------------------------------------------------------
export type Calendrier = { joursOuvres: number[]; joursFeries: string[] };

// Jours de la semaine, numérotés comme la norme ISO (1 = lundi … 7 = dimanche).
export const JOURS_SEMAINE: ReadonlyArray<{ numero: number; libelle: string }> = [
  { numero: 1, libelle: 'lundi' }, { numero: 2, libelle: 'mardi' }, { numero: 3, libelle: 'mercredi' }, { numero: 4, libelle: 'jeudi' },
  { numero: 5, libelle: 'vendredi' }, { numero: 6, libelle: 'samedi' }, { numero: 7, libelle: 'dimanche' },
];

// Liste fermée, dans l'ordre de l'année ; `legal` : jour férié légal, retenu à l'installation. Libellé du vendredi saint :
// N-986-5 de l'avis de l'expert-comptable sur #986, d'après la fiche F2405 de Service-Public.
export const JOURS_FERIES: ReadonlyArray<{ code: string; libelle: string; legal: boolean }> = [
  { code: 'JOUR_DE_L_AN', libelle: '1er janvier', legal: true },
  { code: 'VENDREDI_SAINT', libelle: 'vendredi saint (Alsace-Moselle, communes ayant un temple protestant ou une église mixte)', legal: false },
  { code: 'LUNDI_DE_PAQUES', libelle: 'lundi de Pâques', legal: true },
  { code: 'FETE_DU_TRAVAIL', libelle: '1er mai', legal: true },
  { code: 'VICTOIRE_1945', libelle: '8 mai', legal: true },
  { code: 'ASCENSION', libelle: 'Ascension', legal: true },
  { code: 'LUNDI_DE_PENTECOTE', libelle: 'lundi de Pentecôte', legal: true },
  { code: 'FETE_NATIONALE', libelle: '14 juillet', legal: true },
  { code: 'ASSOMPTION', libelle: '15 août', legal: true },
  { code: 'TOUSSAINT', libelle: '1er novembre', legal: true },
  { code: 'ARMISTICE', libelle: '11 novembre', legal: true },
  { code: 'NOEL', libelle: '25 décembre', legal: true },
  { code: 'SAINT_ETIENNE', libelle: '26 décembre (Alsace-Moselle)', legal: false },
];

export const libelleJourSemaine = (numero: number) => JOURS_SEMAINE.find((j) => j.numero === numero)?.libelle ?? String(numero);
export const libelleJourFerie = (code: string) => JOURS_FERIES.find((f) => f.code === code)?.libelle ?? code;

// « du lundi au vendredi » pour des jours qui se suivent (deux au moins), sinon la liste : « lundi, mercredi et vendredi ».
export function libelleJoursOuvres(jours: readonly number[]): string {
  const tries = [...new Set(jours)].sort((a, b) => a - b);
  if (!tries.length) return 'aucun';
  const suivis = tries.every((j, i) => i === 0 || j === tries[i - 1] + 1);
  if (tries.length === 7) return 'tous les jours';
  if (suivis && tries.length > 2) return `du ${libelleJourSemaine(tries[0])} au ${libelleJourSemaine(tries[tries.length - 1])}`;
  return enumeration(tries.map(libelleJourSemaine));
}

// Jours fériés retenus, dans l'ordre de l'année ; « aucun » pour une liste vide.
export function libelleJoursFeries(codes: readonly string[]): string {
  const retenus = JOURS_FERIES.filter((f) => codes.includes(f.code)).map((f) => f.libelle);
  const inconnus = codes.filter((c) => !JOURS_FERIES.some((f) => f.code === c));
  return retenus.length || inconnus.length ? enumeration([...retenus, ...inconnus]) : 'aucun';
}

function enumeration(mots: readonly string[]): string {
  return mots.length > 1 ? `${mots.slice(0, -1).join(', ')} et ${mots[mots.length - 1]}` : mots.join('');
}

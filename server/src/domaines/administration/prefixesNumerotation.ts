import type { Prisma } from '@prisma/client';
import { FUSEAU_HORAIRE_PAR_DEFAUT, jourCivilEntreprise } from '../../commun/dates';
import { SaisieSocieteInvalide } from './identiteFiscale';

// --- Préfixes de numérotation des factures et des avoirs (lot FE-1b, fiche FE-1 de docs/FACTURATION-ELECTRONIQUE-CIBLE.md) ---
// Règles de PUT /api/company, conséquences de la fiche (choix par défaut 10 du cadrage de FE-1, à confirmer) :
//   1. saisie : espaces de bord retirés, majuscules ; un caractère hors A-Z 0-9 - est refusé, et non retiré en silence (ce
//      sont les caractères que garde déjà l'émission, un sous-ensemble de BR-FR-02, EX-09) ; vide → null, soit F ou A ;
//   2. longueur : 20 au plus, pour un numéro de 35 caractères au plus (BR-FR-01) : préfixe (20) + année (4) + tiret (1) +
//      séquence Int (10 chiffres au plus) ;
//   3. préfixes de facture et d'avoir différents, comparés sur leurs valeurs effectives (null → F ou A) ;
//   4. garde-fou de la décision 1 du paramétrage cible (docs/PARAMETRAGE-CIBLE.md, C-01) : sous le verrou de PUT /api/company,
//      la valeur effective d'un préfixe ne change plus dès qu'une pièce de ce type est numérotée dans l'année civile en cours,
//      au fuseau de la société (refus en 409).
// La base garde les règles 1 à 3 (contraintes de la migration 20261205210000_prefixes_numerotation). Le garde-fou s'applique
// à la lettre ; depuis le lot FE-2d-2 (réponse Q3 A de Nelson du 13-12-2026, étendue aux avoirs), la numérotation refuse en
// plus une facture ou un avoir dont l'année porte déjà des pièces de ce type sous un autre préfixe (factures/numerotation.ts).

// Refus du garde-fou (règle 4), rendu en 409 avec son message par PUT /api/company ; les règles 1 à 3 lèvent
// SaisieSocieteInvalide (400).
export class PrefixeInchangeable extends Error {}

export const CHAMPS_PREFIXES = ['prefixeFacture', 'prefixeAvoir'] as const;
type ChampPrefixe = typeof CHAMPS_PREFIXES[number];

export const LONGUEUR_MAX_PREFIXE = 20;
// Valeurs par défaut, celles de l'émission : « F » pour les factures, « A » pour les avoirs.
export const PREFIXES_PAR_DEFAUT: Record<ChampPrefixe, string> = { prefixeFacture: 'F', prefixeAvoir: 'A' };
const LIBELLES: Record<ChampPrefixe, string> = { prefixeFacture: 'Préfixe de facture', prefixeAvoir: 'Préfixe d’avoir' };

export const REFUS_PREFIXES_IDENTIQUES = 'Les préfixes des factures et des avoirs doivent être différents.';
export const refusPrefixeInvalide = (champ: ChampPrefixe) =>
  `${LIBELLES[champ]} invalide : lettres sans accent, chiffres et tirets seulement, sans espace.`;
export const refusPrefixeTropLong = (champ: ChampPrefixe) =>
  `${LIBELLES[champ]} trop long : ${LONGUEUR_MAX_PREFIXE} caractères au plus.`;
export const refusPrefixeInchangeable = (champ: ChampPrefixe, annee: number) => (champ === 'prefixeFacture'
  ? `Préfixe de facture inchangeable : des factures ont déjà été numérotées en ${annee}. Il pourra changer pour l’année suivante, avant la première facture.`
  : `Préfixe d’avoir inchangeable : des avoirs ont déjà été numérotés en ${annee}. Il pourra changer pour l’année suivante, avant le premier avoir.`);

const refuser = (message: string): never => { throw new SaisieSocieteInvalide(message); };

// Règles 1 et 2. Le jeu de caractères est contrôlé avant la mise en majuscules : « ß » ou « ı » deviendraient sinon « SS »
// ou « I » en silence. null, ou un texte vide après retrait des espaces de bord, vaut « non renseigné ».
export function lirePrefixe(valeur: unknown, champ: ChampPrefixe): string | null {
  if (valeur === null) return null;
  if (typeof valeur !== 'string') return refuser(refusPrefixeInvalide(champ));
  const texte = valeur.trim();
  if (!texte) return null;
  if (texte.length > LONGUEUR_MAX_PREFIXE) return refuser(refusPrefixeTropLong(champ));
  if (!/^[A-Za-z0-9-]+$/.test(texte)) return refuser(refusPrefixeInvalide(champ));
  return texte.toUpperCase();
}

// Préfixes lus du corps de PUT /api/company : un champ absent n'est pas modifié.
export function prefixesPayload(body: Record<string, unknown>): Partial<Record<ChampPrefixe, string | null>> {
  const data: Partial<Record<ChampPrefixe, string | null>> = {};
  for (const champ of CHAMPS_PREFIXES) {
    if (body[champ] !== undefined) data[champ] = lirePrefixe(body[champ], champ);
  }
  return data;
}

// Valeur effective : celle que porte le numéro. Les contraintes de la base n'admettent qu'un préfixe déjà en A-Z 0-9 -, de 1 à
// 20 caractères, que la normalisation de l'émission laisse inchangé : seul null (ou vide) prend la valeur par défaut.
const prefixeEffectif = (valeur: unknown, champ: ChampPrefixe): string =>
  (typeof valeur === 'string' && valeur) || PREFIXES_PAR_DEFAUT[champ];

const anneeCivile = (fuseauHoraire: string): number => Number(jourCivilEntreprise(new Date(), fuseauHoraire).slice(0, 4));

// Année d'un numéro de ce type déjà attribué dans l'année donnée ou une année postérieure, ou null. Lecture retenue, la plus sûre
// (choix par défaut, à confirmer) : la pièce numérotée elle-même (Facture.numero non nul, Facture.annee, l'année inscrite
// dans le numéro), ou la séquence de cette année déjà entamée (SequenceFacture ou SequenceAvoir, dernierNumero > 0). La
// séquence est ce que le garde-fou protège : une fois entamée, elle a attribué des numéros sous le préfixe en vigueur, même
// si sa pièce avait disparu de la base. Une année postérieure compte aussi : une séquence déjà ouverte ne doit pas changer de
// préfixe, quel que soit le fuseau qui l'a datée.
async function anneeNumeroteeDepuis(tx: Prisma.TransactionClient, champ: ChampPrefixe, annee: number): Promise<number | null> {
  const type = champ === 'prefixeFacture' ? 'FACTURE' : 'AVOIR';
  const piece = await tx.facture.findFirst({ where: { type, numero: { not: null }, annee: { gte: annee } }, orderBy: { annee: 'asc' }, select: { annee: true } });
  if (piece?.annee != null) return piece.annee;
  const ouverte = { where: { annee: { gte: annee }, dernierNumero: { gt: 0 } }, orderBy: { annee: 'asc' as const }, select: { annee: true } };
  const sequence = champ === 'prefixeFacture' ? await tx.sequenceFacture.findFirst(ouverte) : await tx.sequenceAvoir.findFirst(ouverte);
  return sequence?.annee ?? null;
}

// Règles 3 et 4, sur l'état final (requête et ligne verrouillée réunies) : appelé sous le verrou FOR UPDATE de
// PUT /api/company, et seulement quand la requête envoie un préfixe. L'émission lit le préfixe après le FOR SHARE de
// figerIdentiteEmetteur : un changement de préfixe et une émission concurrents sont donc sérialisés, et ce contrôle voit
// toute pièce numérotée avant lui. Un renvoi de la même valeur effective est accepté sans lecture des pièces.
export async function verifierPrefixes(
  tx: Prisma.TransactionClient,
  data: Record<string, unknown>,
  avant: { prefixeFacture?: string | null; prefixeAvoir?: string | null; fuseauHoraire?: string | null } | null | undefined,
): Promise<void> {
  const envoyes = CHAMPS_PREFIXES.filter((champ) => champ in data);
  if (!envoyes.length) return;
  const final = (champ: ChampPrefixe) => prefixeEffectif(champ in data ? data[champ] : avant?.[champ], champ);
  if (final('prefixeFacture') === final('prefixeAvoir')) refuser(REFUS_PREFIXES_IDENTIQUES);
  const changes = envoyes.filter((champ) => final(champ) !== prefixeEffectif(avant?.[champ], champ));
  if (!changes.length) return;
  // Année civile en cours au fuseau de la société : celui qu'elle a enregistré et, si la même requête le change, le nouveau ;
  // la plus ancienne des deux années est retenue (lecture la plus restrictive, choix par défaut, à confirmer).
  const fuseaux = [avant?.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT];
  if (typeof data.fuseauHoraire === 'string') fuseaux.push(data.fuseauHoraire);
  const annee = Math.min(...fuseaux.map(anneeCivile));
  for (const champ of changes) {
    const numerotee = await anneeNumeroteeDepuis(tx, champ, annee);
    if (numerotee !== null) throw new PrefixeInchangeable(refusPrefixeInchangeable(champ, numerotee));
  }
}

import { Prisma } from '@prisma/client';
import type { AuthRequest } from '../../http/auth';
import { valeurJournal } from '../../commun/journal-administration';
import { dateIsoStricte } from '../../commun/dates';
import { auteurJournalSav } from '../interventions/metier';

// Registre des contrats récurrents (lot (k), sous-lot K-1a-1 ; option A, réponses de Nelson du 28-11-2026) :
// lecture et contrôle des saisies, journal et verrou. Ni ligne de prix, ni échéance, ni facture dans ce
// sous-lot.

// Listes de valeurs. La location viendra avec son sous-lot. Périodicités : réponse de Nelson du 28-11-2026
// (« une facture annuelle, trimestrielle, semestrielle ou mensuel »), en mois. Terme : échu ou à échoir,
// choisi pour chaque contrat (décision A4 ; réponse du 28-11-2026 à la question 4). Constantes, avec ces
// raisons : ce sont les valeurs décidées par Nelson, et la base les vérifie (CHECK) ; choix par défaut, à
// confirmer, plutôt qu'un paramètre « périodicités proposées » (règle permanente 1).
export const TYPES_CONTRAT_RECURRENT = ['ABONNEMENT', 'MAINTENANCE'] as const;
export const PERIODICITES_FACTURATION_MOIS = [1, 3, 6, 12] as const;
export const TERMES_CONTRAT_RECURRENT = ['ECHU', 'A_ECHOIR'] as const;

export const CONTRAT_RECURRENT_INCLUDE = {
  client: { select: { id: true, raisonSociale: true } },
  contratMaintenance: { select: { id: true, titre: true, statut: true } },
} as const;

export class SaisieContratRecurrentInvalide extends Error {}

const aLaCle = (body: Record<string, unknown>, cle: string) => Object.prototype.hasOwnProperty.call(body, cle);

// Texte libre d'une ligne : sans caractère de contrôle ni de mise en forme invisible, comme un motif.
function texteSansControle(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null;
  const texte = value.trim();
  const longueur = [...texte].length;
  return longueur >= min && longueur <= max && !/[\p{Cc}\p{Cf}]/u.test(texte) ? texte : null;
}

// Nombre entier envoyé en nombre ou en chiffres seuls (« 12 ») ; tout le reste vaut NaN.
function entier(value: unknown): number {
  if (typeof value === 'number') return Number.isInteger(value) ? value : NaN;
  if (typeof value === 'string' && /^\d{1,10}$/.test(value.trim())) return Number(value.trim());
  return NaN;
}

const REFUS_LIBELLE = 'Le libellé du contrat doit contenir entre 3 et 200 caractères, sans caractère de contrôle.';
const REFUS_DATE_SIGNATURE = 'La date de signature doit être valide au format JJ-MM-AAAA, ou vide.';

export function lireLibelle(value: unknown): string {
  const libelle = texteSansControle(value, 3, 200);
  if (!libelle) throw new SaisieContratRecurrentInvalide(REFUS_LIBELLE);
  return libelle;
}

export function lireDateSignature(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  const date = dateIsoStricte(value);
  if (!date) throw new SaisieContratRecurrentInvalide(REFUS_DATE_SIGNATURE);
  return date;
}

// Saisie de la création. Aucune valeur par défaut (réponse de Nelson du 28-11-2026, « pas de valeurs par
// defaut ») : la périodicité, le terme et la durée d'engagement sont exigés ; une durée vide (null) dit
// « sans engagement », et doit être écrite. Avec un engagement, la reconduction tacite est choisie (oui ou
// non) ; sans engagement, le contrat court jusqu'à sa résiliation et n'en a pas (réponse du 28-11-2026 à la
// question 7). Les bornes de l'engagement viennent des paramètres de la société.
export function lireSaisieCreation(body: Record<string, unknown>, bornes: { engagementMinMois: number; engagementMaxMois: number }) {
  const type = String(body.type ?? '');
  if (!(TYPES_CONTRAT_RECURRENT as readonly string[]).includes(type)) throw new SaisieContratRecurrentInvalide('Le type du contrat doit être « Abonnement » ou « Maintenance ».');
  const libelle = lireLibelle(body.libelle);
  const dateDebut = dateIsoStricte(body.dateDebut);
  if (!dateDebut) throw new SaisieContratRecurrentInvalide('La date de début doit être valide au format JJ-MM-AAAA.');
  const dateSignature = lireDateSignature(body.dateSignature);
  const periodiciteFacturationMois = entier(body.periodiciteFacturationMois);
  if (!(PERIODICITES_FACTURATION_MOIS as readonly number[]).includes(periodiciteFacturationMois)) {
    throw new SaisieContratRecurrentInvalide('Choisissez la périodicité de facturation : mensuelle, trimestrielle, semestrielle ou annuelle.');
  }
  const terme = String(body.terme ?? '');
  if (!(TERMES_CONTRAT_RECURRENT as readonly string[]).includes(terme)) throw new SaisieContratRecurrentInvalide('Choisissez le terme de facturation : à échoir ou échu.');
  if (!aLaCle(body, 'dureeEngagementMois')) throw new SaisieContratRecurrentInvalide('Indiquez la durée d’engagement, ou aucune pour un contrat sans engagement.');
  let dureeEngagementMois: number | null = null;
  let reconductionTacite: boolean | null = null;
  if (body.dureeEngagementMois !== null) {
    dureeEngagementMois = entier(body.dureeEngagementMois);
    if (!Number.isInteger(dureeEngagementMois) || dureeEngagementMois < bornes.engagementMinMois || dureeEngagementMois > bornes.engagementMaxMois) {
      throw new SaisieContratRecurrentInvalide(`La durée d’engagement doit être un nombre entier de mois entre ${bornes.engagementMinMois} et ${bornes.engagementMaxMois}, ou aucune pour un contrat sans engagement.`);
    }
    if (typeof body.reconductionTacite !== 'boolean') throw new SaisieContratRecurrentInvalide('Avec un engagement, choisissez la reconduction tacite : oui ou non.');
    reconductionTacite = body.reconductionTacite;
  } else if (body.reconductionTacite !== undefined && body.reconductionTacite !== null) {
    throw new SaisieContratRecurrentInvalide('Un contrat sans engagement court jusqu’à sa résiliation : il n’a pas de reconduction tacite.');
  }
  return { type, libelle, dateDebut, dateSignature, periodiciteFacturationMois, terme, dureeEngagementMois, reconductionTacite };
}

// Ce qui reste figé après la création (déclencheur contrat_recurrent_fige) : une demande qui le touche est
// refusée en clair, plutôt qu'ignorée.
export const CHAMPS_FIGES = ['clientId', 'type', 'dateDebut', 'periodiciteFacturationMois', 'terme', 'dureeEngagementMois', 'reconductionTacite'] as const;

// Modification : le libellé et la date de signature seulement.
export function lireModification(body: Record<string, unknown>) {
  const donnees: { libelle?: string; dateSignature?: string | null } = {};
  if (aLaCle(body, 'libelle')) donnees.libelle = lireLibelle(body.libelle);
  if (aLaCle(body, 'dateSignature')) donnees.dateSignature = lireDateSignature(body.dateSignature);
  return donnees;
}

export type ActionContratRecurrent = 'CREATION' | 'MODIFICATION' | 'CLOTURE' | 'ANNULATION' | 'RATTACHEMENT_MAINTENANCE' | 'DETACHEMENT_MAINTENANCE';

// Journal des chantiers, interventions et contrats (ajout seul, horodaté par la base), cible propre :
// chaque écriture du registre y entre dans sa transaction (« sans la trace, le changement n'a pas lieu »,
// #181), avec son motif hors de la création (contrainte en base). Auteur : le compte en session.
export async function journaliserContratRecurrent(
  tx: Prisma.TransactionClient, req: AuthRequest, action: ActionContratRecurrent, contratId: string, avant: unknown, apres: unknown, motif?: string,
) {
  await tx.journalSaisieChantier.create({ data: {
    chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: contratId,
    cible: 'CONTRAT_RECURRENT', cibleId: contratId, action,
    ...auteurJournalSav(req),
    avant: avant === null ? Prisma.JsonNull : valeurJournal(avant) as Prisma.InputJsonValue,
    apres: valeurJournal(apres) as Prisma.InputJsonValue,
    motif: motif || null,
  } });
}

// Tous les parcours qui écrivent un contrat récurrent prennent ce verrou avant de relire son statut.
// Ordre des verrous : le contrat récurrent, puis le contrat de maintenance (aucun parcours ne prend
// l'ordre inverse).
export async function verrouillerContratRecurrent(tx: Prisma.TransactionClient, contratId: string) {
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "ContratRecurrent" WHERE "id" = ${contratId} FOR UPDATE`);
}

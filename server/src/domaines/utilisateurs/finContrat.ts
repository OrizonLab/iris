import type { Prisma } from '@prisma/client';
import { dateIsoStricte } from '../../commun/dates';
import { journaliserAdministration } from '../../commun/journal-administration';
import { isCommercialLike, isSuperAdminRole } from '../../droits/roles';
import type { AuthRequest } from '../../http/auth';
import { jourSociete } from '../plansCommerciaux/metier';
import { VERROU_ARRETES, dernierJourArrete, lendemain } from '../commissions/arretes';
import { lireArretes } from '../commissions/releve';

// ---------------------------------------------------------------------------
// Date de fin du contrat d'un commercial, préavis compris (lot (i), sous-lot I-2a-1). Réponse de Nelson du 27-12-2026 à Q-I-16,
// « Fin du contrat, préavis compris » (conséquence affichée, texte de Claude Code : « Saisie à la désactivation, même
// postérieure ; les affaires comptées après sont listées sans être payées. ») : un fait générateur au plus tard ce jour-là ouvre
// une commission (sous-lot I-2a-2). Règles de saisie (cadrage d'I-2a, version 2, #1080 commentaire 8133946390 ; choix par défaut,
// à confirmer) :
// - celui qui désactive un compte, ou lui fait quitter les commerciaux (type de compte, « aussi commercial »), saisit la date ;
//   elle est exigée quand le compte a eu une attribution avec plan, en vigueur ou passée ; la désactivation n'est jamais refusée
//   à l'administrateur ni au directeur pour une autre raison (elle est la seule révocation de l'accès) ;
// - un compte qui se retire lui-même des commerciaux ne saisit pas sa propre date quand il a eu un plan (comme le refus « à
//   soi-même » des plans, choix 8 de #1081) : un autre compte le fait ;
// - ensuite, seul le super administrateur la modifie (PATCH /api/users/:id/fin-contrat), jamais la sienne, tant que le compte
//   est désactivé ou hors des commerciaux ;
// - elle est effacée quand le compte redevient actif et commercial (les deux), et non au seul retour de l'un des deux ; un compte
//   qui a eu un plan ne se rend pas lui-même aux commerciaux tant que sa date est posée (403) : il effacerait sa propre date ;
// - jamais dans un mois arrêté (cadrage d'I-2b, version 3, § 2.9 ; lecture retenue de Q-I-16) : refusée par la route du super
//   administrateur au plus tard le dernier jour arrêté (409) ; saisie à une désactivation ou une sortie des commerciaux, portée
//   au premier jour ouvert, date rendue par la route et journalisée (choix par défaut, à confirmer : l'alerte à l'écran vient
//   avec I-3) ;
// - chaque changement est journalisé avec celui du compte (domaine DROITS, champ dateFinContrat, en AAAA-MM-JJ).
// ---------------------------------------------------------------------------

export const REFUS_FIN_CONTRAT_FORMAT = 'La date de fin du contrat est attendue au format JJ-MM-AAAA.';
export const REFUS_FIN_CONTRAT_REQUISE = 'Ce compte a eu un plan commercial : saisissez la date de fin de son contrat, préavis compris.';
export const REFUS_FIN_CONTRAT_SOI = 'Vous avez eu un plan commercial : un autre compte saisit la date de fin de votre contrat.';
export const REFUS_FIN_CONTRAT_COMPTE_COMMERCIAL = 'La date de fin du contrat se saisit pour un compte désactivé ou sorti des commerciaux.';
export const REFUS_FIN_CONTRAT_SOI_MODIFICATION = 'La date de fin de votre propre contrat se modifie par un autre super administrateur.';
export const REFUS_FIN_CONTRAT_SOI_RETOUR = 'Vous avez eu un plan commercial et la date de fin de votre contrat est posée : un autre compte vous rend aux commerciaux.';

export const refusFinContratMoisArrete = (premierJourOuvert: string) =>
  `La date de fin du contrat ne peut tomber dans un mois de commission arrêté : au plus tôt le ${premierJourOuvert.split('-').reverse().join('-')}.`;

// Dernier jour arrêté (cadrage d'I-2b, version 3, § 2.9 ; lecture retenue de Q-I-16 : « jamais dans un mois arrêté »), lu sous le
// verrou partagé des arrêtés.
// Verrou partagé des arrêtés, pris en tête de transaction par les routes des comptes (comptes.ts), avant tout verrou de ligne :
// l'arrêté, sous le verrou exclusif, attend la ligne du compte d'un commercial (clé étrangère de son relevé) ; pris après
// lireCompteVerrouille, il formait un interblocage (désactivation ou arrêté refusé en 500).
export async function verrouillerArretesPartage(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${VERROU_ARRETES}))::text AS verrou`;
}

async function dernierJourArreteVerrouille(tx: Prisma.TransactionClient): Promise<string | null> {
  await verrouillerArretesPartage(tx);
  return dernierJourArrete(await lireArretes(tx));
}

export class RefusFinContrat extends Error {
  constructor(readonly statut: number, message: string) { super(message); }
}

// Champ `dateFinContrat` du corps : absent (undefined), vide (null) ou une date seule (JJ-MM-AAAA, ou AAAA-MM-JJ des champs
// natifs), rendue en AAAA-MM-JJ. Une date-heure est refusée, comme une date d'effet de plan.
export function lireFinContratCorps(corps: unknown): string | null | undefined {
  if (!corps || typeof corps !== 'object' || !('dateFinContrat' in corps)) return undefined;
  const valeur = (corps as Record<string, unknown>).dateFinContrat;
  if (valeur === null || valeur === '') return null;
  const iso = typeof valeur === 'string' && valeur.trim().length <= 10 ? dateIsoStricte(valeur.trim()) : null;
  if (!iso) throw new RefusFinContrat(400, REFUS_FIN_CONTRAT_FORMAT);
  return iso.slice(0, 10);
}

// AAAA-MM-JJ d'une colonne DATE (lue par Prisma à minuit UTC), ou null.
export function jourFinContrat(date: Date | null | undefined): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

const dateColonne = (jour: string) => new Date(`${jour}T00:00:00.000Z`);

// Le compte a-t-il eu une attribution avec plan, en vigueur ou passée (date d'effet au plus tard le jour de la société) ? Lu
// avant l'annulation des attributions à venir faite dans la même transaction (qui ne touche que les dates postérieures).
export async function aEuPlanCommercial(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
  const jour = await jourSociete();
  return (await tx.attributionPlanCommercial.count({ where: { commercialId: userId, planId: { not: null }, dateEffet: { lte: dateColonne(jour) } } })) > 0;
}

type CompteFin = { id: string; role: string; estCommercial: boolean | null; actif: boolean; dateFinContrat: Date | null };
const commercialActif = (c: CompteFin) => c.actif && isCommercialLike(c);
const jj = (jour: string) => jour.split('-').reverse().join('-');
export const detailFinContratPortee = (saisie: string, portee: string) =>
  `Date de fin du contrat saisie : ${jj(saisie)} ; portée au ${jj(portee)}, premier jour du mois de commission ouvert.`;

// Après un changement d'activation, de type ou de « aussi commercial » (déjà écrit sur `apres`) : pose, exige ou efface la date
// de fin du contrat, et rend le compte relu. `saisie` : champ lu par lireFinContratCorps avant la transaction. Une date envoyée
// hors d'une sortie des commerciaux est ignorée (le formulaire ne l'envoie qu'à la sortie).
// `trace` reçoit, quand la date saisie est portée, le texte qui la garde au journal des comptes (R-1102-3 de l'avis de
// l'expert-comptable sur #1102 ; cadrage d'I-2b, version 4, § 2.7). Le même texte est écrit aussi au journal de la rémunération
// (type REMUNERATION, gardé dix ans comme les relevés), pour que la date saisie survive à la purge du journal des comptes
// (R-1104-1 de l'avis sur #1104, option (a)).
export async function appliquerFinContrat<T extends CompteFin>(
  tx: Prisma.TransactionClient, req: AuthRequest, avant: CompteFin, apres: T, saisie: string | null | undefined,
  select: Record<string, boolean>, trace: { detail?: string } = {},
): Promise<T> {
  if (commercialActif(avant) && !commercialActif(apres)) {
    const aEuPlan = await aEuPlanCommercial(tx, apres.id);
    if (aEuPlan && req.user?.id === apres.id) throw new RefusFinContrat(403, REFUS_FIN_CONTRAT_SOI);
    if (!saisie) {
      if (aEuPlan) throw new RefusFinContrat(400, REFUS_FIN_CONTRAT_REQUISE);
      return apres;
    }
    // Désactivation ou sortie des commerciaux, jamais refusées à l'administrateur ni au directeur (B1 d'I-2a v2) : une date saisie
    // au plus tard le dernier jour arrêté est portée au premier jour ouvert ; la date portée est rendue et journalisée.
    const dernier = await dernierJourArreteVerrouille(tx);
    const date = dernier && saisie <= dernier ? lendemain(dernier) : saisie;
    if (date !== saisie) {
      trace.detail = detailFinContratPortee(saisie, date);
      const compte = await tx.user.findUnique({ where: { id: apres.id }, select: { name: true } });
      await journaliserAdministration(tx, req, {
        domaine: 'REGLAGES', type: 'REMUNERATION', action: 'FIN_CONTRAT_PORTEE', cibleId: apres.id, cibleLibelle: compte?.name ?? '',
        detail: trace.detail, concerneSuperAdmin: isSuperAdminRole(avant.role) || isSuperAdminRole(apres.role),
      });
    }
    return tx.user.update({ where: { id: apres.id }, data: { dateFinContrat: dateColonne(date) }, select }) as unknown as Promise<T>;
  }
  if (!commercialActif(avant) && commercialActif(apres) && apres.dateFinContrat) {
    // Retour de soi-même (marque « aussi commercial » recochée, type commercial pris) : il effacerait sa propre date, ce que le
    // refus « à soi-même » interdit à la sortie comme à la modification ; un autre compte le fait (audit des droits de #1089).
    if (req.user?.id === apres.id && await aEuPlanCommercial(tx, apres.id)) throw new RefusFinContrat(403, REFUS_FIN_CONTRAT_SOI_RETOUR);
    return tx.user.update({ where: { id: apres.id }, data: { dateFinContrat: null }, select }) as unknown as Promise<T>;
  }
  return apres;
}

// Modification par le super administrateur (route dédiée) : compte désactivé ou hors des commerciaux ; jamais la sienne ; une
// date exigée (compte qui a eu un plan) ne s'efface pas.
export async function modifierFinContrat<T extends CompteFin>(
  tx: Prisma.TransactionClient, req: AuthRequest, avant: T, saisie: string | null, select: Record<string, boolean>,
): Promise<T> {
  if (req.user?.id === avant.id) throw new RefusFinContrat(403, REFUS_FIN_CONTRAT_SOI_MODIFICATION);
  if (commercialActif(avant)) throw new RefusFinContrat(400, REFUS_FIN_CONTRAT_COMPTE_COMMERCIAL);
  if (!saisie && await aEuPlanCommercial(tx, avant.id)) throw new RefusFinContrat(400, REFUS_FIN_CONTRAT_REQUISE);
  if (saisie) {
    const dernier = await dernierJourArreteVerrouille(tx);
    if (dernier && saisie <= dernier) throw new RefusFinContrat(409, refusFinContratMoisArrete(lendemain(dernier)));
  }
  return tx.user.update({ where: { id: avant.id }, data: { dateFinContrat: saisie ? dateColonne(saisie) : null }, select }) as unknown as Promise<T>;
}

// État journalisé : la date en AAAA-MM-JJ, lisible au journal (affichée en JJ-MM-AAAA par l'écran).
export function pourJournal<T extends { dateFinContrat?: Date | null }>(compte: T): Omit<T, 'dateFinContrat'> & { dateFinContrat: string | null } {
  return { ...compte, dateFinContrat: jourFinContrat(compte.dateFinContrat) };
}

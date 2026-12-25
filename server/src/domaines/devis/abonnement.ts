import { Prisma } from '@prisma/client';
import { PLAFOND_MONTANT } from '../../commun/montants';
import { dateIsoStricte } from '../../commun/dates';
import { type ReglagesOptionsContrat, SaisieContratRecurrentInvalide, lireOptionsContrat } from '../contratsRecurrents/metier';
import { type LigneSaisieSansDate, lireLigneSansDate, referenceCatalogueLigne, verifierLigneDuContrat } from '../contratsRecurrents/lignes';
import { conditionsAbonnementImprimees, prixAbonnementDevis } from './abonnementCalcul';
import { DevisConflitError, DevisDroitError, DevisSaisieError, contenuDevisSigne } from './metier';

// Abonnement porté par un devis (lot K-5a-1 ; réponses de Nelson du 24-12-2026, issue #1033) :
// - « Tout sur le devis, signé » : le prix par mois de chaque ligne, la remise pour paiement d'avance, l'augmentation
//   annuelle, la périodicité, le terme, l'engagement, la reconduction et le préavis sont saisis sur le devis, imprimés et
//   signés ; la conversion (lot K-5a-2) les recopiera tels quels ;
// - « Non, total et acompte à part » : ils sont rangés à part des lignes à prix unique (DevisAbonnement,
//   DevisLigneAbonnement) ; le total du devis, son acompte, et ce qui les lit (budgets et heures vendues du chantier, facture
//   au temps passé, marge), ne changent pas.
// Les conditions et les lignes se lisent et se contrôlent comme à la création d'un contrat récurrent d'abonnement
// (contratsRecurrents/metier.ts, lireOptionsContrat ; contratsRecurrents/lignes.ts, lireLigneSansDate et
// verifierLigneDuContrat), avec les mêmes messages et les mêmes valeurs préremplies (remise de la société pour la
// périodicité, taux d'augmentation de la société), sans les dates propres au contrat. Seule une date de début s'y ajoute,
// facultative à la saisie ; elle est exigée à la signature pour un client particulier et ne peut pas précéder la signature
// (lot K-5a-2, ./routes.ts), puis la conversion la reprend telle quelle (./conversionAbonnement.ts).
//
// Droits (choix par défaut, à confirmer) : ceux des lignes du devis (« devis:write ») en session ; une clé d'intégration ne
// l'écrit pas (le plus restrictif ; contrôle de cohérence avant le code, B5), et le lit comme le reste du devis.

export type ConditionsAbonnementDevis = ReturnType<typeof lireOptionsContrat> & { dateDebutPrevue: string | null };
export type LigneAbonnementSaisie = LigneSaisieSansDate & { ligneId: string | null };
export type SaisieAbonnementDevis = { conditions: ConditionsAbonnementDevis; lignes: LigneAbonnementSaisie[] };

// Abonnement déjà en base, lu avec ses lignes (devisInclude).
type LigneAbonnementExistante = {
  id: string; ordre: number; designation: string; nature: string; quantite: Prisma.Decimal; prixUnitaireHt: Prisma.Decimal; prixPeriodeHt: Prisma.Decimal | null;
  tauxTva: Prisma.Decimal; unite: string | null; reference: string | null; catalogueFamille: string | null; catalogueId: string | null;
};
export type AbonnementDevisExistant = {
  periodiciteFacturationMois: number; terme: string; dureeEngagementMois: number | null; reconductionTacite: boolean | null; dureeReconductionMois: number | null;
  preavisMois: number; tauxRemise: Prisma.Decimal | null; tauxAugmentation: Prisma.Decimal; dateDebutPrevue: Date | null; lignes: LigneAbonnementExistante[];
};

export const REFUS_ABONNEMENT_INVALIDE = 'L’abonnement du devis est invalide.';
export const REFUS_ABONNEMENT_SANS_LIGNE = 'L’abonnement du devis porte au moins une ligne.';
export const REFUS_ABONNEMENT_CLE = 'L’abonnement d’un devis ne s’écrit que dans une session de l’application, pas avec une clé d’intégration.';
export const REFUS_ABONNEMENT_PLAFOND = 'Montant de l’abonnement hors des limites acceptées.';
export const REFUS_LIGNE_ABONNEMENT_INCONNUE = 'Ligne d’abonnement inconnue : rechargez le devis.';
export const REFUS_LIGNE_ABONNEMENT_NATURE = 'Une ligne d’abonnement reprise du catalogue garde la nature de sa fiche.';
export const REFUS_ACOMPTE_SANS_PRIX_UNIQUE = 'L’acompte porte sur les prix uniques du devis : sans prix unique, ne cochez pas « Exiger un acompte ».';

// Fiche du catalogue reprise par une ligne : une prestation donne une prestation, un article ou un équipement un article
// (contratsRecurrents/lignes.ts).
const NATURE_DE_FAMILLE: Record<string, string> = { prestations: 'PRESTATION', articles: 'ARTICLE', equipements: 'ARTICLE' };

// Objet JSON non nul, qui n'est pas une liste.
const objet = (valeur: unknown): valeur is Record<string, unknown> => !!valeur && typeof valeur === 'object' && !Array.isArray(valeur);

// Lecture de l'abonnement envoyé avec un devis : undefined si la clé est absente (l'abonnement en place est gardé, comme les
// autres champs d'un PATCH qui ne les envoie pas), null pour le retirer, sinon l'abonnement qui remplace le précédent.
// `apiKey` : appel par une clé d'intégration, refusé (403) dès que la clé est présente.
export function lireAbonnementDevis(body: Record<string, unknown>, reglages: ReglagesOptionsContrat, apiKey: boolean): SaisieAbonnementDevis | null | undefined {
  if (!Object.prototype.hasOwnProperty.call(body, 'abonnement')) return undefined;
  if (apiKey) throw new DevisDroitError(REFUS_ABONNEMENT_CLE);
  if (body.abonnement === null) return null;
  if (!objet(body.abonnement)) throw new DevisSaisieError(REFUS_ABONNEMENT_INVALIDE);
  const saisie = body.abonnement;
  const options = lireOptionsContrat(saisie, 'ABONNEMENT', reglages);
  let dateDebutPrevue: string | null = null;
  const dateEnvoyee = saisie.dateDebutPrevue;
  if (!(dateEnvoyee === undefined || dateEnvoyee === null || (typeof dateEnvoyee === 'string' && dateEnvoyee.trim() === ''))) {
    dateDebutPrevue = dateIsoStricte(dateEnvoyee);
    if (!dateDebutPrevue) throw new DevisSaisieError('La date de début prévue de l’abonnement doit être valide au format JJ-MM-AAAA, ou vide.');
  }
  if (!Array.isArray(saisie.lignes)) throw new DevisSaisieError(REFUS_ABONNEMENT_SANS_LIGNE);
  if (!saisie.lignes.length) throw new DevisSaisieError(REFUS_ABONNEMENT_SANS_LIGNE);
  const conditions = { ...options, dateDebutPrevue };
  const lignes = saisie.lignes.map((valeur): LigneAbonnementSaisie => {
    // Le prix d'une ligne d'abonnement est mensuel : « MOIS » sans la clé ; « AN » est refusé, comme sur un contrat.
    const { item, ligne } = lireLigneSansDate(objet(valeur) ? { periodePrix: 'MOIS', ...valeur } : valeur);
    verifierLigneDuContrat(ligne, { type: 'ABONNEMENT', terme: conditions.terme, periodiciteFacturationMois: conditions.periodiciteFacturationMois });
    const ligneId = item.ligneId === undefined || item.ligneId === null ? null : String(item.ligneId);
    return { ...ligne, ligneId };
  });
  // Même plafond que les pièces : le total d'une période se facturera tel quel (Decimal(12, 2)).
  const prix = prixAbonnementDevis({ ...conditions, lignes });
  if (prix.periode.totalTtc > PLAFOND_MONTANT || prix.mensuel.totalTtc > PLAFOND_MONTANT) throw new DevisSaisieError(REFUS_ABONNEMENT_PLAFOND);
  return { conditions, lignes };
}

// Données de création d'un abonnement (création imbriquée dans le devis) : la copie du catalogue de chaque ligne est résolue
// par le client donné, avant la numérotation pour une création (aucun numéro perdu sur un refus du catalogue, comme les
// lignes à prix unique), dans la transaction qui tient le verrou du devis pour une modification. Une ligne existante du devis (`ligneId`) garde sa fiche d'origine et sa référence,
// comme une ligne à prix unique (lot pilote 2, A8) : la fiche peut avoir été modifiée ou désactivée depuis ; une nouvelle
// ligne reprise du catalogue exige une fiche active, qui n'est pas une main d'œuvre.
export async function donneesAbonnementDevis(tx: Prisma.TransactionClient, saisie: SaisieAbonnementDevis, existant: AbonnementDevisExistant | null) {
  const parId = new Map((existant?.lignes ?? []).map((ligne) => [ligne.id, ligne]));
  const vues = new Set<string>();
  const lignes = [];
  for (const [ordre, ligne] of saisie.lignes.entries()) {
    let copie: { reference: string | null; catalogueFamille: string | null; catalogueId: string | null };
    if (ligne.ligneId) {
      const existante = parId.get(ligne.ligneId);
      if (!existante || vues.has(ligne.ligneId)) throw new DevisSaisieError(REFUS_LIGNE_ABONNEMENT_INCONNUE);
      vues.add(ligne.ligneId);
      if (existante.catalogueFamille && NATURE_DE_FAMILLE[existante.catalogueFamille] !== ligne.nature) throw new DevisSaisieError(REFUS_LIGNE_ABONNEMENT_NATURE);
      copie = { reference: existante.reference, catalogueFamille: existante.catalogueFamille, catalogueId: existante.catalogueId };
    } else {
      const reference = await referenceCatalogueLigne(tx, ligne.catalogue);
      copie = { reference, catalogueFamille: ligne.catalogue?.famille ?? null, catalogueId: ligne.catalogue?.id ?? null };
    }
    lignes.push({
      ordre, designation: ligne.designation, nature: ligne.nature, quantite: ligne.quantite, prixUnitaireHt: ligne.prixUnitaireHt,
      prixPeriodeHt: ligne.prixPeriodeHt, tauxTva: ligne.tauxTva, unite: ligne.unite, ...copie,
    });
  }
  const { conditions } = saisie;
  return {
    periodiciteFacturationMois: conditions.periodiciteFacturationMois, terme: conditions.terme, dureeEngagementMois: conditions.dureeEngagementMois,
    reconductionTacite: conditions.reconductionTacite, dureeReconductionMois: conditions.dureeReconductionMois, preavisMois: conditions.preavisMois,
    tauxRemise: conditions.tauxRemise, tauxAugmentation: conditions.tauxAugmentation!,
    dateDebutPrevue: conditions.dateDebutPrevue,
    lignes: { create: lignes },
  };
}

// Remplace l'abonnement d'un devis non signé, dans la transaction de l'appelant qui tient son verrou : rien si la clé
// était absente ; sinon l'abonnement en place est retiré (avec ses lignes), puis le nouveau est créé.
export async function remplacerAbonnementDevis(tx: Prisma.TransactionClient, devisId: string, saisie: SaisieAbonnementDevis | null | undefined, existant: AbonnementDevisExistant | null) {
  if (saisie === undefined) return;
  const donnees = saisie ? await donneesAbonnementDevis(tx, saisie, existant) : null;
  if (existant) await tx.devisAbonnement.delete({ where: { devisId } });
  if (donnees) await tx.devisAbonnement.create({ data: { devisId, ...donnees } });
}

// Acompte et prix uniques (réponse « Non, total et acompte à part ») : un devis sans ligne à prix unique n'exige pas
// d'acompte (refus, 400).
export function exigerAcompteSurPrixUniques(nombreLignesPrixUnique: number, acompteExige: boolean) {
  if (!nombreLignesPrixUnique && acompteExige) throw new DevisSaisieError(REFUS_ACOMPTE_SANS_PRIX_UNIQUE);
}

// Copie à l'identique de l'abonnement d'un devis (révision, duplication), en création imbriquée.
// Champs nommés un à un : l'abonnement lu porte aussi ses identifiants (id, devisId, devisAbonnementId), que la copie ne
// reprend pas.
export function copieAbonnementDevis(abonnement: AbonnementDevisExistant | null) {
  if (!abonnement) return undefined;
  const { periodiciteFacturationMois, terme, dureeEngagementMois, reconductionTacite, dureeReconductionMois, preavisMois, tauxRemise, tauxAugmentation, dateDebutPrevue } = abonnement;
  return { create: {
    periodiciteFacturationMois, terme, dureeEngagementMois, reconductionTacite, dureeReconductionMois, preavisMois, tauxRemise, tauxAugmentation, dateDebutPrevue,
    lignes: { create: abonnement.lignes.map(({ ordre, designation, nature, quantite, prixUnitaireHt, prixPeriodeHt, tauxTva, unite, reference, catalogueFamille, catalogueId }) => (
      { ordre, designation, nature, quantite, prixUnitaireHt, prixPeriodeHt, tauxTva, unite, reference, catalogueFamille, catalogueId })) },
  } };
}

// Duplication : un duplicata est un devis nouveau (taux d'acompte et réglages du temps passé relus du jour). Ses conditions
// d'abonnement, copiées, doivent suivre les bornes du jour (engagement, reconduction, préavis) ; sinon la duplication est
// refusée (409), sans consommer de numéro (choix par défaut, à confirmer, comme pour une ligne d'un taux de TVA non admis).
export function exigerAbonnementCopiable(abonnement: AbonnementDevisExistant | null, reglages: ReglagesOptionsContrat) {
  if (!abonnement) return;
  try {
    lireOptionsContrat({
      periodiciteFacturationMois: abonnement.periodiciteFacturationMois, terme: abonnement.terme, dureeEngagementMois: abonnement.dureeEngagementMois,
      reconductionTacite: abonnement.reconductionTacite, dureeReconductionMois: abonnement.dureeReconductionMois, preavisMois: abonnement.preavisMois,
      tauxRemise: abonnement.tauxRemise === null ? null : abonnement.tauxRemise.toFixed(2), tauxAugmentation: abonnement.tauxAugmentation.toFixed(2),
    }, 'ABONNEMENT', reglages);
  } catch (error) {
    if (!(error instanceof SaisieContratRecurrentInvalide)) throw error;
    throw new DevisConflitError(`Duplication impossible : l’abonnement du devis copié ne suit pas les réglages du jour (${error.message.replace(/\.$/, '')}). Créez un nouveau devis.`);
  }
}

// Contenu signé (lot 6a-2) : l'abonnement y entre, conditions, lignes et totaux, seulement quand le devis en porte un ;
// l'empreinte d'un devis sans abonnement reste celle d'avant ce lot.
const fige = (valeur: Prisma.Decimal | number | string | null, decimales: number): string | null => (valeur === null ? null : new Prisma.Decimal(valeur).toFixed(decimales));
const totauxFiges = (totaux: { totalHt: number; totalTva: number; totalTtc: number }) => ({ totalHt: fige(totaux.totalHt, 2), totalTva: fige(totaux.totalTva, 2), totalTtc: fige(totaux.totalTtc, 2) });
export function contenuAbonnementSigne(abonnement: AbonnementDevisExistant) {
  const prix = prixAbonnementDevis(abonnement);
  return {
    periodiciteFacturationMois: abonnement.periodiciteFacturationMois, terme: abonnement.terme, dureeEngagementMois: abonnement.dureeEngagementMois,
    reconductionTacite: abonnement.reconductionTacite, dureeReconductionMois: abonnement.dureeReconductionMois, preavisMois: abonnement.preavisMois,
    tauxRemise: fige(abonnement.tauxRemise, 2), tauxAugmentation: fige(abonnement.tauxAugmentation, 2),
    dateDebutPrevue: abonnement.dateDebutPrevue ? abonnement.dateDebutPrevue.toISOString().slice(0, 10) : null,
    lignes: prix.lignes.map((ligne) => ({
      ordre: ligne.ordre, designation: ligne.designation, nature: ligne.nature, reference: ligne.reference, unite: ligne.unite,
      quantite: fige(ligne.quantite, 3), prixUnitaireHt: fige(ligne.prixUnitaireHt, 2), prixPeriodeHt: fige(ligne.prixPeriodeHt, 2), tauxTva: fige(ligne.tauxTva, 2),
      prixMensuelBase: fige(ligne.prixMensuelBase, 2), prixPeriode: fige(ligne.prixPeriode, 2),
    })),
    mensuel: totauxFiges(prix.mensuel),
    periode: totauxFiges(prix.periode),
    // Phrases des conditions imprimées sur le PDF (V-1034-2) : une autre rédaction donnerait une autre empreinte.
    conditions: conditionsAbonnementImprimees(abonnement),
  };
}
type DevisASigner = Parameters<typeof contenuDevisSigne>[0] & { abonnement: AbonnementDevisExistant | null };
export function contenuDevisEtAbonnementSigne(devis: DevisASigner) {
  return { ...contenuDevisSigne(devis), ...(devis.abonnement ? { abonnement: contenuAbonnementSigne(devis.abonnement) } : {}) };
}

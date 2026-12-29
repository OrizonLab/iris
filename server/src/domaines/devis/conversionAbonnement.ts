import type { Prisma } from '@prisma/client';
import type { AuthRequest } from '../../http/auth';
import { FUSEAU_HORAIRE_PAR_DEFAUT, dateIsoStricte, jourCivilEntreprise } from '../../commun/dates';
import { CONTRAT_RECURRENT_FICHE_INCLUDE, journaliserContratRecurrent, lireLibelle, lireLocationMateriel, lireRegimeConsommateur } from '../contratsRecurrents/metier';
import { ficheAvecPrixAffiches } from '../contratsRecurrents/remise';
import { DevisSaisieError } from './metier';

// Conversion d'un devis en abonnement (lot K-5a-2 ; décisions de Nelson du 24-12-2026, issue #1033 : « Tout sur le devis,
// signé », « Oui, comme les autres paires », « Oui, trois avec un abonnement »). Appelée par ./conversion.ts, sous le verrou
// du devis, une fois passés les contrôles communs à toutes les cibles (devis accepté ou en attente d'acompte, signé,
// dernière version, pas déjà converti dans ce type ni au-delà de la limite, client actif).
//
// La conversion recopie sans changement ce qui a été signé (avis de l'expert-comptable sur le cadrage de K-5, R-K5-4) :
// périodicité, terme, engagement, reconduction et sa durée, préavis, remise pour paiement d'avance, taux d'augmentation et
// lignes (désignation, nature, quantité, prix par mois, prix de la période, TVA, unité, copie du catalogue). Rien n'est
// relu des paramètres ni du catalogue vivants : une borne d'engagement changée depuis, ou une fiche désactivée, ne refuse
// pas un devis déjà signé (choix par défaut, à confirmer). Les conditions et les lignes envoyées avec la demande sont
// refusées (CHAMPS_SIGNES_ABONNEMENT) : tout autre écart passe par une nouvelle version du devis, signée.
// Se saisissent seulement :
//  - le libellé (`titre`, comme pour l'intervention et le contrat de maintenance), par défaut l'objet du devis ;
//  - la date de début, dans la limite de ce que le devis annonçait : la date prévue du devis quand il en porte une (une
//    autre date est refusée), sinon une date exigée, au plus tôt le jour de la signature (choix par défaut, à confirmer) ;
//  - le régime du client (`regimeConsommateur`), absent du devis : lu comme à la création directe, imposé pour un
//    particulier, proposé pour une association, exigé sinon (contratsRecurrents/metier.ts, lireRegimeConsommateur ;
//    choix par défaut, à confirmer) ;
//  - la location de matériel en propre (`locationMateriel`, lot K-6c ; B1 du contrôle avant le lot) : cochée ici, et non
//    après la création, puisqu'une facture d'échéance créée le jour même (facturation automatique) figerait la case avant
//    qu'elle ne soit cochée (contratsRecurrents/locationMateriel.ts).
// La date de signature du contrat est le jour civil de la signature du devis, dans le fuseau figé avec elle.
// Le contrat naît actif, au nom du compte en session ; son entrée CREATION au journal porte l'origine (le motif de la
// conversion : numéro et version du devis), comme celles de l'intervention et du contrat de maintenance issus d'un devis.
export const CHAMPS_SIGNES_ABONNEMENT = [
  'periodiciteFacturationMois', 'terme', 'dureeEngagementMois', 'reconductionTacite', 'dureeReconductionMois', 'preavisMois',
  'tauxRemise', 'tauxAugmentation', 'lignes', 'dateSignature',
] as const;
export const REFUS_CHAMPS_SIGNES_ABONNEMENT = 'Les conditions et les lignes de l’abonnement sont celles du devis signé : elles ne se saisissent pas à la conversion. Pour en changer, faites signer une nouvelle version du devis.';

type LigneAbonnementDuDevis = {
  designation: string; nature: string; quantite: Prisma.Decimal; prixUnitaireHt: Prisma.Decimal; prixPeriodeHt: Prisma.Decimal | null;
  tauxTva: Prisma.Decimal; unite: string | null; reference: string | null; catalogueFamille: string | null; catalogueId: string | null;
};
type DevisAvecAbonnement = {
  objet: string; clientId: string; client: { typeClient: string }; commercialId: string | null;
  signature: { signeLe: Date; fuseauHoraire: string | null } | null;
  abonnement: {
    periodiciteFacturationMois: number; terme: string; dureeEngagementMois: number | null; reconductionTacite: boolean | null;
    dureeReconductionMois: number | null; preavisMois: number; tauxRemise: Prisma.Decimal | null; tauxAugmentation: Prisma.Decimal;
    dateDebutPrevue: Date | null; lignes: LigneAbonnementDuDevis[];
  } | null;
};

const dateFrancaise = (iso: string) => iso.slice(0, 10).split('-').reverse().join('-');

export async function creerAbonnementDuDevis(tx: Prisma.TransactionClient, req: AuthRequest, devis: DevisAvecAbonnement, body: Record<string, unknown>, motif: string) {
  const abonnement = devis.abonnement;
  if (!abonnement) throw new DevisSaisieError('Ce devis ne porte pas d’abonnement : il ne peut pas en créer.');
  if (!devis.signature) throw new DevisSaisieError('Seul un devis signé en interne peut être converti.');
  const signeLe = `${jourCivilEntreprise(devis.signature.signeLe, devis.signature.fuseauHoraire || FUSEAU_HORAIRE_PAR_DEFAUT)}T00:00:00.000Z`;
  const annoncee = abonnement.dateDebutPrevue ? abonnement.dateDebutPrevue.toISOString() : null;
  let dateDebut: string;
  if (body.dateDebut !== undefined && body.dateDebut !== null && body.dateDebut !== '') {
    const saisie = dateIsoStricte(body.dateDebut);
    if (!saisie) throw new DevisSaisieError('La date de début de l’abonnement doit être valide au format JJ-MM-AAAA.');
    if (annoncee && saisie !== annoncee) {
      throw new DevisSaisieError(`L’abonnement commence le ${dateFrancaise(annoncee)}, date annoncée par le devis signé : une autre date passe par une nouvelle version du devis, signée.`);
    }
    if (!annoncee && saisie < signeLe) throw new DevisSaisieError(`L’abonnement ne commence pas avant la signature du devis, le ${dateFrancaise(signeLe)}.`);
    dateDebut = saisie;
  } else if (annoncee) {
    dateDebut = annoncee;
  } else {
    throw new DevisSaisieError('Indiquez la date de début de l’abonnement (JJ-MM-AAAA) : le devis signé n’en annonce pas.');
  }
  const libelle = lireLibelle(typeof body.titre === 'string' && body.titre.trim() ? body.titre : devis.objet);
  const regimeConsommateur = lireRegimeConsommateur(body, devis.client.typeClient);
  const locationMateriel = lireLocationMateriel(body.locationMateriel, 'ABONNEMENT');
  const auteurId = req.user!.id;
  const cree = await tx.contratRecurrent.create({ data: {
    type: 'ABONNEMENT', libelle, dateDebut, dateSignature: signeLe, clientId: devis.clientId, createdById: auteurId, regimeConsommateur, locationMateriel,
    // Commercial du devis repris (sous-lot I-4a ; règle 8 du cadrage du lot et Q-I-2 B ; M12 du contrôle de cohérence du cadrage
    // d'I-4) : copié même inactif, la version du plan au jour de signature tranchant ensuite (I-4b).
    commercialId: devis.commercialId,
    periodiciteFacturationMois: abonnement.periodiciteFacturationMois, terme: abonnement.terme,
    dureeEngagementMois: abonnement.dureeEngagementMois, reconductionTacite: abonnement.reconductionTacite,
    dureeReconductionMois: abonnement.dureeReconductionMois, preavisMois: abonnement.preavisMois,
    tauxRemise: abonnement.tauxRemise, tauxAugmentation: abonnement.tauxAugmentation,
  } });
  // Lignes recopiées dans leur ordre, toutes à prix mensuel (seul prix d'un abonnement), à compter de la date de début du
  // contrat ; la copie du catalogue garde la référence signée, sans relire la fiche.
  for (const [ordre, ligne] of abonnement.lignes.entries()) {
    await tx.contratRecurrentLigne.create({ data: {
      contratRecurrentId: cree.id, ordre, designation: ligne.designation, nature: ligne.nature, quantite: ligne.quantite,
      prixUnitaireHt: ligne.prixUnitaireHt, periodePrix: 'MOIS', prixPeriodeHt: ligne.prixPeriodeHt, tauxTva: ligne.tauxTva, unite: ligne.unite,
      reference: ligne.reference, catalogueFamille: ligne.catalogueFamille, catalogueId: ligne.catalogueId,
      dateDebut: cree.dateDebut, createdById: auteurId,
    } });
  }
  const fiche = await tx.contratRecurrent.findUniqueOrThrow({ where: { id: cree.id }, include: CONTRAT_RECURRENT_FICHE_INCLUDE });
  await journaliserContratRecurrent(tx, req, 'CREATION', cree.id, null, fiche, motif);
  return ficheAvecPrixAffiches(fiche);
}

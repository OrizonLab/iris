// Registre des contrats récurrents (lot (k), écran K-1a-3) : types, libellés français, formats et règles
// d'affichage. Le serveur (server/src/domaines/contratsRecurrents/) reste la source de toutes les règles : l'écran
// affiche ses refus. Un prix unitaire est affiché tel que saisi, « par mois » ou « par an » ; l'échéancier de facturation
// prévisionnel (K-1a-4) et, sur la fiche, les trois chiffres d'une ligne d'abonnement (prix mensuel de base, prix de la
// période, équivalent par mois) et sa remise sont calculés par le serveur et affichés tels qu'il les rend (correctif des
// montants du 05-12-2026 : « L'écran montre toujours trois chiffres »). Seule exception, pendant la saisie d'une ligne
// d'abonnement : un aperçu de ces trois chiffres et du prix de la période prérempli, calculé ici (`apercuPrixLigne`)
// avec le même arrondi que le serveur, pour l'affichage seul ; le serveur recalcule à l'enregistrement et fait foi
// (choix par défaut, à confirmer).
import { fmtEuroCentime, fmtPourcentage, fmtQuantite, toDateFrancaise } from './formats';
import { formatCompanyDateTime, jourCivilEntrepriseIso, jourFrancais } from './dateFormatting';
import { valeurSaisie } from './mainOeuvre';
import { LIBELLE_LOCATION_MATERIEL } from './locationMateriel';
import type { FamilleCatalogue, FicheCatalogueDevis } from './catalogueDevis';
import type { FactureDeLaPeriode, FactureDeLEcheance, StatutFacturation } from './factureEcheance';
import type { ContratRemplacable, ContratRemplace } from './remplacementContrat';

// LOCATION : location financée (lot K-6a ; écrans K-6b, lib/financeurs.ts), sans ligne, échéancier ni facture de loyer ; factures
// au financeur liées depuis K-6d (vente du matériel).
export type TypeContratRecurrent = 'ABONNEMENT' | 'MAINTENANCE' | 'LOCATION';
export type StatutContratRecurrent = 'ACTIF' | 'TERMINE' | 'ANNULE';
export type TermeContrat = 'ECHU' | 'A_ECHOIR';
export type PeriodePrix = 'MOIS' | 'AN';
export type NatureLigneContrat = 'PRESTATION' | 'ARTICLE';

export type LigneContratRecurrent = {
  id: string; ordre: number; designation: string; nature: NatureLigneContrat; quantite: number; prixUnitaireHt: number;
  periodePrix: PeriodePrix; prixPeriodeHt: number | null; tauxTva: number; unite: string | null; reference: string | null;
  catalogueFamille: FamilleCatalogue | null; catalogueId: string | null; dateDebut: string; dateFin: string | null;
  // Rendus par la fiche du serveur pour une ligne d'abonnement « par mois » (null sinon) : les trois chiffres et la remise.
  prixMensuelBase?: number | null; prixPeriode?: number | null; equivalentMensuel?: number | null; remiseAffichee?: number | null;
};

export type MaintenanceRattachee = { id: string; titre: string; statut: string };

export type ContratRecurrent = {
  id: string; clientId: string; client: { id: string; raisonSociale: string }; type: TypeContratRecurrent;
  statut: StatutContratRecurrent; libelle: string; dateSignature: string | null; dateDebut: string;
  periodiciteFacturationMois: number; terme: TermeContrat; dureeEngagementMois: number | null;
  reconductionTacite: boolean | null; tauxRemise: number | null; contratMaintenance: MaintenanceRattachee | null;
  // Taux d'augmentation annuelle (lot K-4a) : renseigné sur un abonnement (0 : aucune augmentation), null sur une maintenance.
  tauxAugmentation?: number | null;
  // Options du cycle de vie (lot K-3a-1) : null sur un contrat créé avant le lot (« non renseigné »).
  preavisMois?: number | null; dureeReconductionMois?: number | null; regimeConsommateur?: boolean | null;
  // Location de matériel en propre (lot K-6c ; lib/locationMateriel.ts) : abonnement seulement.
  locationMateriel?: boolean;
  // Commercial du contrat (sous-lot I-4a ; lib/commercialContrat.ts) : null sans commercial ; signature dans un mois de commission
  // arrêté (fiche seulement).
  commercial?: { id: string; name: string } | null; signatureMoisArrete?: boolean; commissionCompteeMois?: string | null;
  // Signes que le PDF des factures du contrat imprimerait « ? » (réserve R-1165-1), non bloquant ; null sans signe.
  signalSignesPdf?: string | null;
  // Contrat remplacé et contrats désignables (sous-lot I-4b-2b ; lib/remplacementContrat.ts), fiche seulement, sans montant.
  remplacement?: ContratRemplace | null; remplacementsPossibles?: ContratRemplacable[];
  // Résiliation notée (lot K-3a-2a) : toutes vides sans résiliation, toutes renseignées sinon (garde en base).
  resiliationDemandeLe?: string | null; resiliationInitiative?: InitiativeResiliation | null; resiliationNature?: NatureResiliation | null;
  resiliationEffetLe?: string | null; resiliationMotif?: string | null; resiliationNoteeLe?: string | null;
  // Facturation de l'engagement restant jusqu'au terme (lot K-3a-3a, #1016) : choix noté avec la résiliation et terme figé.
  resiliationJusquAuTerme?: boolean; resiliationTermeLe?: string | null;
  // Correction motivée de la date d'effet (lot K-3a-4) : horodatage de la dernière correction (null sans correction).
  resiliationCorrigeeLe?: string | null;
  // Canal de la résiliation (lot K-3b-3) : vide pour une résiliation notée avant le lot ; précision pour « autre » ; date d'envoi
  // facultative.
  resiliationCanal?: CanalResiliation | null; resiliationCanalPrecision?: string | null; resiliationEnvoyeeLe?: string | null;
  // Location financée (lot K-6a) : financeur (avec la raison sociale de sa fiche client), numéro de dossier, loyer HT indicatif
  // par période et date de fin rendue par le serveur ; null ou absents pour un autre type.
  financeurId?: string | null; financeur?: { id: string; actif: boolean; client: { id: string; raisonSociale: string } } | null;
  numeroDossier?: string | null; loyerHt?: number | null; dateFinLocation?: string | null;
  // Site de livraison d'une location financée (lot K-6d-1 ; écrans K-6d-2) et, sur la fiche, factures et avoirs au financeur
  // liés que le compte voit (null pour un autre type).
  siteLivraisonId?: string | null; siteLivraison?: SiteLivraison | null; facturesFinanceur?: PieceFinanceur[] | null;
  lignes?: LigneContratRecurrent[]; updatedAt: string;
};

export type SiteLivraison = { id: string; nom: string; adresse: string; complementAdresse: string | null; codePostal: string; ville: string; codePays: string };
export type PieceFinanceur = { id: string; numero: string | null; type: 'FACTURE' | 'AVOIR'; statut: string; dateEmission: string };

// Résiliation d'un contrat récurrent (lot K-3a-2a) : libellés de l'initiative et de la nature, affichés sur la fiche et dans
// l'historique (choix d'affichage par défaut, à confirmer).
export type InitiativeResiliation = 'CLIENT' | 'SOCIETE';
export type NatureResiliation = 'ORDINAIRE' | 'DEFAUT_INFORMATION' | 'RETRACTATION' | 'FAUTE_PRESTATAIRE' | 'MOTIF_CONTRAT';
export const LIBELLES_INITIATIVE_RESILIATION: Record<InitiativeResiliation, string> = { CLIENT: 'Le client', SOCIETE: 'La société' };
export const LIBELLES_NATURE_RESILIATION: Record<NatureResiliation, string> = {
  ORDINAIRE: 'Ordinaire, avec le préavis du contrat', DEFAUT_INFORMATION: 'Défaut d’information avant reconduction (art. L215-1 du code de la consommation)',
  RETRACTATION: 'Rétractation', FAUTE_PRESTATAIRE: 'Inexécution ou mauvaise exécution par le prestataire', MOTIF_CONTRAT: 'Motif prévu au contrat',
};
// Canal de la résiliation (lot K-3b-3) : reçue par la société quand le client résilie, envoyée par elle sinon. Liste fixe du
// serveur (canalResiliation.ts) ; libellés : choix d'affichage par défaut, à confirmer.
export type CanalResiliation = 'LETTRE_RECOMMANDEE' | 'LETTRE_SIMPLE' | 'COURRIEL' | 'REMISE_EN_MAIN_PROPRE' | 'ACTE_COMMISSAIRE_JUSTICE' | 'RESILIATION_EN_LIGNE' | 'AUTRE';
export const LIBELLES_CANAL_RESILIATION: Record<CanalResiliation, string> = {
  LETTRE_RECOMMANDEE: 'Lettre recommandée avec avis de réception (papier ou électronique)', LETTRE_SIMPLE: 'Lettre simple', COURRIEL: 'Courriel',
  REMISE_EN_MAIN_PROPRE: 'Remise en main propre contre décharge', ACTE_COMMISSAIRE_JUSTICE: 'Acte de commissaire de justice',
  RESILIATION_EN_LIGNE: 'Fonctionnalité de résiliation en ligne', AUTRE: 'Autre',
};
export const ORDRE_CANAUX_RESILIATION = Object.keys(LIBELLES_CANAL_RESILIATION) as CanalResiliation[];
export const libelleCanalResiliation = (canal: unknown, precision: unknown): string | null => {
  if (typeof canal !== 'string' || !canal) return null;
  const libelle = LIBELLES_CANAL_RESILIATION[canal as CanalResiliation] ?? canal;
  return canal === 'AUTRE' && typeof precision === 'string' && precision ? `${libelle} : ${precision}` : libelle;
};
export const intituleCanalResiliation = (initiative: unknown) => (initiative === 'SOCIETE' ? 'Envoyée par' : 'Reçue par');
export const resiliationNotee = (c: Pick<ContratRecurrent, 'resiliationEffetLe'>) => Boolean(c.resiliationEffetLe);
// Lignes de la fiche pour une résiliation notée (vide sans résiliation).
export function lignesResiliation(c: ContratRecurrent): [string, string][] {
  if (!c.resiliationEffetLe) return [];
  return [
    ['Date d’effet (dernier jour du service, inclus)', jourDe(c.resiliationEffetLe)], ['Date de réception de la résiliation', jourDe(c.resiliationDemandeLe ?? '')],
    ...canalEtEnvoi(c.resiliationInitiative, c.resiliationCanal, c.resiliationCanalPrecision, c.resiliationEnvoyeeLe),
    ['Initiative', c.resiliationInitiative ? LIBELLES_INITIATIVE_RESILIATION[c.resiliationInitiative] : '—'],
    ['Nature', c.resiliationNature ? LIBELLES_NATURE_RESILIATION[c.resiliationNature] : '—'], ['Motif', c.resiliationMotif ?? '—'],
    ...(c.resiliationJusquAuTerme && c.resiliationTermeLe ? [[LIBELLE_JUSQU_AU_TERME, `Oui, par une facture unique jusqu’au ${jourDe(c.resiliationTermeLe)}`] as [string, string]] : []),
  ];
}
// Canal et date d'envoi (lot K-3b-3), absents pour une résiliation notée avant le lot.
function canalEtEnvoi(initiative: unknown, canal: unknown, precision: unknown, envoi: unknown): [string, string][] {
  const libelle = libelleCanalResiliation(canal, precision);
  return [
    ...(libelle ? [[intituleCanalResiliation(initiative), libelle] as [string, string]] : []),
    ...(typeof envoi === 'string' && envoi ? [['Date d’envoi de la résiliation', jourDe(envoi)] as [string, string]] : []),
  ];
}
// Facturation de l'engagement restant jusqu'au terme (lot K-3a-3b) : ligne de la fiche, absente sans le choix.
export const LIBELLE_JUSQU_AU_TERME = 'Facturation jusqu’au terme';

// Échéancier de facturation prévisionnel rendu par le serveur (lot K-1a-4) : montants HT au centime, dates seules. Base et
// remise de chaque ligne d'échéance depuis le correctif des montants (base = montant hors d'un abonnement remisable) ;
// `regularisation` : la période qui finit le 31-12 d'une année entière d'un prix annuel porte l'écart d'arrondi.
// Depuis K-1b-1 (#821) : statut de facturation de chaque période, sa facture non annulée (null hors du périmètre du
// lecteur), `montantsFiges` quand une facture, brouillon compris, fige ses lignes et ses montants, et le message de
// concordance V-1 (`ecartConcordance`, null sans écart). Lignes figées : `ordre` peut valoir null.
// Depuis le lot CR-S3 (K-1b Q3 A) : statut de chaque ligne, `montantFige` d'une ligne portée par une facture vivante, liste
// `factures` des factures vivantes de la période, `montantsFigesEnPartie` d'une période en partie facturée.
export type LigneEcheance = {
  ligneId: string; ordre: number | null; designation: string; debut: string; fin: string; montantHt: number; montantBaseHt: number; remiseHt: number;
  tauxTva: number; regularisation: boolean; statutFacturation?: StatutFacturation; montantFige?: boolean;
  // Depuis K-3a-2b : part après la date d'effet d'une résiliation créditée (avoir et numéro nuls hors du périmètre du lecteur).
  creditee?: LigneCreditee | null;
};
// Depuis K-3a-3a (#1016) : `borneLe`, borne des sommes dues (le terme avec la facturation jusqu'au terme, la date d'effet sinon).
export type LigneCreditee = { avoirId: string | null; avoirNumero: string | null; avecAvoir: boolean; montantCrediteHt: number; effetLe: string; borneLe?: string };
export type PeriodeEcheancier = {
  debut: string; fin: string; dateFacturationPrevue: string; lignes: LigneEcheance[]; totalHt: number;
  statutFacturation?: StatutFacturation; facture?: FactureDeLEcheance | null; factures?: FactureDeLaPeriode[]; montantsFiges?: boolean; montantsFigesEnPartie?: boolean;
};
export type Echeancier = {
  aujourdhui: string; finEngagement: string | null; finFacturation: string | null; calculeJusquAu: string | null;
  sansFinConnue: boolean; periodes: PeriodeEcheancier[]; ecartConcordance?: string | null;
  // Depuis K-3a-2a : date d'effet d'une résiliation notée (null sans résiliation), qui borne la facturation, et périodes déjà
  // facturées au-delà, listées jusqu'à leur avoir total ou l'abandon de leur brouillon (« La lister jusqu'à son avoir »).
  finResiliation?: string | null; periodesFactureesAuDelaResiliation?: PeriodeFactureeAuDelaResiliation[];
  // Depuis K-4b : augmentation annuelle d'un abonnement actif à taux non nul (null sinon).
  augmentation?: InfoAugmentation | null;
  // Depuis K-3a-3a (#1016) : facturation de l'engagement restant jusqu'au terme (null sans le choix) ; facture vivante sans
  // identifiant ni numéro hors du périmètre du lecteur, au statut réduit à BROUILLON ou EMISE.
  engagementRestant?: EngagementRestantEcheancier | null;
};
export type EngagementRestantEcheancier = { terme: string; facture: { id: string | null; numero: string | null; statut: string } | null };
// Depuis K-3a-2b, chaque facture émise ou réglée que le lecteur voit porte `avoirResiliation` : l'avoir de la part après la
// date d'effet, possible à partir de cette date.
export type FactureAuDelaResiliation = FactureDeLaPeriode & { avoirResiliation?: { aPartirDu: string; possible: boolean } | null };
export type PeriodeFactureeAuDelaResiliation = { periodeDebut: string; fin: string; factures: FactureAuDelaResiliation[]; message: string };
// Augmentation annuelle vue par l'échéancier (K-4b) : taux du contrat, prochaine date d'effet, augmentations dues de l'année
// que l'échéancier montre déjà au nouveau prix (posées au prochain passage de la tâche ou à la prochaine facture), et lignes
// exclues cette année par un choix, avec le message du serveur.
export type InfoAugmentation = {
  tauxAugmentation: number; prochaineDateEffet: string; dues: { ligneId: string; dateEffet: string }[];
  alertes: { ligneId: string; designation: string; dateEffet: string; message: string }[];
};

export type EntreeJournalContrat = {
  id: string; action: string; auteurNom: string; motif: string | null; avant: unknown; apres: unknown; createdAt: string;
};

// Libellés : mêmes mots que les messages du serveur (« Abonnement » ou « Maintenance », « mensuelle, trimestrielle,
// semestrielle ou annuelle », « à échoir ou échu », « par mois ou par an », « prestation ou article »).
export const LIBELLES_TYPE: Record<TypeContratRecurrent, string> = { ABONNEMENT: 'Abonnement', MAINTENANCE: 'Maintenance', LOCATION: 'Location financée' };
export const LIBELLES_STATUT: Record<StatutContratRecurrent, string> = { ACTIF: 'Actif', TERMINE: 'Terminé', ANNULE: 'Annulé' };
export const LIBELLES_PERIODICITE: Record<number, string> = { 1: 'Mensuelle', 3: 'Trimestrielle', 6: 'Semestrielle', 12: 'Annuelle' };
export const LIBELLES_TERME: Record<TermeContrat, string> = { A_ECHOIR: 'À échoir', ECHU: 'Échu' };
export const LIBELLES_PERIODE_PRIX: Record<PeriodePrix, string> = { MOIS: 'par mois', AN: 'par an' };
// Remise pour paiement d'avance (mot de Nelson, 05-12-2026 ; « escompte » proscrit : c'est la mention légale de paiement
// anticipé d'une facture).
export const LIBELLE_REMISE = 'Remise pour paiement d’avance';
export const LIBELLES_NATURE: Record<NatureLigneContrat, string> = { PRESTATION: 'Prestation', ARTICLE: 'Article' };
export const LIBELLES_ACTION: Record<string, string> = {
  CREATION: 'Création', MODIFICATION: 'Modification', CLOTURE: 'Clôture', ANNULATION: 'Annulation',
  RATTACHEMENT_MAINTENANCE: 'Rattachement d’un contrat de maintenance', DETACHEMENT_MAINTENANCE: 'Détachement du contrat de maintenance',
  AJOUT_LIGNE: 'Ajout d’une ligne', CLOTURE_LIGNE: 'Clôture d’une ligne',
  MODIFICATION_TAUX_AUGMENTATION: 'Modification de l’augmentation annuelle', AUGMENTATION_LIGNE: 'Augmentation annuelle d’une ligne',
  RESILIATION: 'Résiliation notée', ANNULATION_RESILIATION: 'Annulation de la résiliation', CORRECTION_RESILIATION: 'Correction de la date d’effet de la résiliation',
  CHANGEMENT_COMMERCIAL: 'Changement du commercial', REMPLACEMENT: 'Désignation du contrat remplacé',
  CORRECTION_TEXTE_LIGNE: 'Correction du texte d’une ligne',
};
// Statuts d'un contrat de maintenance (visites), affichés à côté du contrat récurrent qui le facture.
export const LIBELLES_STATUT_MAINTENANCE: Record<string, string> = {
  BROUILLON: 'Brouillon', ACTIF: 'Actif', SUSPENDU: 'Suspendu', TERMINE: 'Terminé', ANNULE: 'Annulé avec son devis',
};

// Dates seules renvoyées par l'API (« 2026-12-01T00:00:00.000Z ») : le jour écrit, en JJ-MM-AAAA.
export const jourDe = (iso: string | null | undefined) => (iso ? toDateFrancaise(iso.slice(0, 10)) : '');
// Même jour, prêt à resaisir (JJ-MM-AAAA), jamais en ISO.
export const saisieDe = (iso: string | null | undefined) => jourDe(iso);

export const libelleEngagement = (c: Pick<ContratRecurrent, 'dureeEngagementMois'>) =>
  c.dureeEngagementMois === null ? 'Sans engagement' : `${c.dureeEngagementMois} mois`;
// La reconduction tacite n'existe qu'avec un engagement.
export const libelleReconduction = (c: Pick<ContratRecurrent, 'dureeEngagementMois' | 'reconductionTacite'>) =>
  c.dureeEngagementMois === null ? '—' : c.reconductionTacite ? 'Oui' : 'Non';
export const libellePeriodicite = (mois: number) => LIBELLES_PERIODICITE[mois] ?? `${mois} mois`;

// Options du cycle de vie (lot K-3a-1 ; réponses de Nelson du 22-12-2026). Un contrat créé avant le lot les a vides :
// « Non renseigné ». Préavis : un seul pour les deux parties, en mois entiers, 0 pour aucun.
export const LIBELLE_PREAVIS = 'Préavis de résiliation';
export const LIBELLE_DUREE_RECONDUCTION = 'Durée de chaque reconduction';
export const LIBELLE_REGIME = 'Client consommateur ou non-professionnel';
export const MOTIF_PREAVIS = String.raw`\d{1,3}`;
export const TITRE_PREAVIS = 'Un nombre entier de mois, 0 pour aucun préavis';
export const AIDE_REGIME_PARTICULIER = 'Imposé pour un client particulier.';
export const AIDE_REGIME_ASSOCIATION = 'Proposé pour une association : modifiable.';
// Avertissement d'affichage (avis de l'expert-comptable du 22-12-2026 sur K-3 ; choix par défaut, à confirmer) : aucune
// durée n'est refusée entre les bornes de l'engagement.
export const AVERTISSEMENT_RECONDUCTION_CONSOMMATEUR =
  'Pour un consommateur ou un non-professionnel, une reconduction de plus de 12 mois peut être jugée abusive : faites vérifier cette durée par un juriste.';
export const libellePreavis = (c: Pick<ContratRecurrent, 'preavisMois'>) =>
  c.preavisMois === null || c.preavisMois === undefined ? 'Non renseigné' : c.preavisMois === 0 ? 'Aucun préavis' : `${c.preavisMois} mois`;
// La durée de reconduction n'existe qu'avec une reconduction tacite.
export const libelleDureeReconduction = (c: Pick<ContratRecurrent, 'reconductionTacite' | 'dureeReconductionMois'>) =>
  c.reconductionTacite !== true ? '—' : c.dureeReconductionMois === null || c.dureeReconductionMois === undefined ? 'Non renseignée' : `${c.dureeReconductionMois} mois`;
export const libelleRegime = (c: Pick<ContratRecurrent, 'regimeConsommateur'>) =>
  c.regimeConsommateur === null || c.regimeConsommateur === undefined ? 'Non renseigné' : c.regimeConsommateur ? 'Oui' : 'Non';
// Régime proposé à la saisie selon le type du client : imposé pour un particulier, proposé pour une association, à choisir
// sinon (réponse de Nelson du 22-12-2026, « Oui, association proposée »).
export const regimePropose = (typeClient: string | null): 'OUI' | '' => (typeClient === 'PARTICULIER' || typeClient === 'ASSOCIATION' ? 'OUI' : '');
// Avertissement affiché sous la durée de reconduction : régime « Oui » et plus de 12 mois saisis.
export const reconductionLongueConsommateur = (o: Pick<OptionsSaisies, 'regimeConsommateur' | 'dureeReconductionMois'>) =>
  o.regimeConsommateur === 'OUI' && /^\d+$/.test(o.dureeReconductionMois.trim()) && Number(o.dureeReconductionMois.trim()) > 12;

// Avertissement affiché sous le préavis (lot K-3b-2 ; N-1000-5 de l'avis de l'expert-comptable sur #1000, texte T-A6 de son avis
// du 23-12-2026) : régime « Oui » et préavis nul.
export const AVERTISSEMENT_PREAVIS_NUL_CONSOMMATEUR =
  'Préavis nul pour un client consommateur ou non-professionnel : il vaut aussi pour la société, qui pourra résilier le contrat sans préavis. La clause qui permet au professionnel de résilier sans préavis d’une durée raisonnable est présumée abusive, sauf preuve contraire (code de la consommation, art. R212-2, 4°, et R212-5). Vérifiez votre contrat avec votre conseil.';
export const preavisNulConsommateur = (o: Pick<OptionsSaisies, 'regimeConsommateur' | 'preavisMois'>) =>
  o.regimeConsommateur === 'OUI' && /^\d+$/.test(o.preavisMois.trim()) && Number(o.preavisMois.trim()) === 0;

// Prix unitaire HT tel que saisi : « 1 234,56 € par an ». Jamais multiplié par la quantité ni converti.
export const prixUnitaireLisible = (l: Pick<LigneContratRecurrent, 'prixUnitaireHt' | 'periodePrix'>) =>
  `${fmtEuroCentime(l.prixUnitaireHt)} ${LIBELLES_PERIODE_PRIX[l.periodePrix]}`;
export const tvaLisible = (taux: number) => fmtPourcentage(taux, 2);
export const quantiteLisible = (l: Pick<LigneContratRecurrent, 'quantite' | 'unite'>) =>
  `${fmtQuantite(l.quantite)}${l.unite ? ` ${l.unite}` : ''}`;

// Fin d'une ligne : la date de fin est le dernier jour couvert, inclus (confirmé par Nelson le 29-11-2026) ; la
// veille du début retire une ligne saisie par erreur, sans aucun jour couvert.
// Sans date de fin : « À venir » avant son premier jour, « Sans suite (contrat annulé) » sur un contrat annulé, qui
// n'est pas facturé, sinon « En cours » (#716, N5 de l'audit des montants de #715 ; choix d'affichage par défaut, à
// confirmer). `aujourdhui` est le jour civil de l'entreprise rendu par le serveur ; sans lui, « En cours ».
export function finDeLigne(l: Pick<LigneContratRecurrent, 'dateDebut' | 'dateFin'>, contexte: { aujourdhui?: string; contratAnnule?: boolean } = {}): string {
  if (!l.dateFin && contexte.contratAnnule) return 'Sans suite (contrat annulé)';
  if (!l.dateFin && contexte.aujourdhui && l.dateDebut.slice(0, 10) > contexte.aujourdhui) return 'À venir';
  if (!l.dateFin) return 'En cours';
  if (l.dateFin.slice(0, 10) < l.dateDebut.slice(0, 10)) return 'Retirée (aucun jour couvert)';
  return `Jusqu’au ${jourDe(l.dateFin)} inclus`;
}

// Période d'un échéancier : « du 15-03-2027 au 31-03-2027 », ou « le 01-03-2028 » sur un seul jour.
export const periodeLisible = (debut: string, fin: string) =>
  (debut === fin ? `le ${jourDe(debut)}` : `du ${jourDe(debut)} au ${jourDe(fin)}`);

// --- Remise pour paiement d'avance et prix de la période (correctif des montants du 05-12-2026) ---
// Contrat remisable : abonnement à échoir facturé par trimestre, semestre ou année (même règle que le serveur, remise.ts).
export const PERIODICITES_REMISABLES = [3, 6, 12] as const;
export type ContexteRemise = { type: TypeContratRecurrent | ''; terme: TermeContrat | ''; periodiciteFacturationMois: number | string };
export const contratRemisable = (c: ContexteRemise) =>
  c.type === 'ABONNEMENT' && c.terme === 'A_ECHOIR' && (PERIODICITES_REMISABLES as readonly number[]).includes(Number(c.periodiciteFacturationMois));
// Taux de la société (GET /api/contrats-recurrents/remises), proposés au formulaire selon la périodicité.
export type RemisesSociete = {
  tauxRemiseTrimestrielle: number | null; tauxRemiseSemestrielle: number | null; tauxRemiseAnnuelle: number | null;
  // Rendu aussi par GET /api/contrats-recurrents/remises depuis K-4a : préremplit l'augmentation annuelle d'un abonnement.
  tauxAugmentationAbonnements?: number;
};
export function tauxRemiseSociete(remises: RemisesSociete | null, periodicite: number | string): number | null {
  if (!remises) return null;
  const mois = Number(periodicite);
  return mois === 3 ? remises.tauxRemiseTrimestrielle : mois === 6 ? remises.tauxRemiseSemestrielle : mois === 12 ? remises.tauxRemiseAnnuelle : null;
}
// Remise affichée : « 16,67 % », ou « — » sans valeur (base nulle, ou contrat sans remise).
// --- Augmentation annuelle d'un abonnement (lot (k), K-4a) ---
// NK-16 (« un pourcentage a parametrer sera dans les parametre. Si 0 pas d'augmentation automatique ») et réponse de Nelson du
// 21-12-2026 « Copié sur chaque contrat » : le taux des paramètres préremplit celui d'un nouvel abonnement ; chaque abonnement
// garde le sien, modifiable avec un motif. Depuis K-4b, l'augmentation est calculée et posée chaque 1er janvier (serveur).
export const LIBELLE_AUGMENTATION = 'Augmentation annuelle';
export const TITRE_TAUX_AUGMENTATION = 'Augmentation d’au moins 0 et de moins de 100 %, deux décimales au plus (par exemple 2,5) ; 0 : aucune augmentation';
export const augmentationLisible = (taux: number | null | undefined) =>
  (taux === null || taux === undefined ? '—' : Number(taux) === 0 ? 'Aucune (0 %)' : fmtPourcentage(taux, 2));
// Rappel affiché à la création d'un abonnement et à la modification de son taux (avis de l'expert-comptable du 21-12-2026,
// issue #971 : R-K4-5 et tableau des clients ; texte complété selon son avis sur #976, réserve 1) ; non bloquant : Iris ne
// voit pas le contrat signé.
export const RAPPEL_CLAUSE_AUGMENTATION = 'Le contrat signé avec le client doit prévoir cette augmentation, dans son texte ou dans les conditions générales de vente qu’il a acceptées : '
  + 'taux, date d’application (le 1er janvier), première application (le premier 1er janvier où la ligne a douze mois au moins), '
  + 'base (prix unitaire hors taxes en vigueur) et arrondi (au centime le plus proche, demi-centime au-dessus). '
  + 'La clause est rédigée par la société et relue par un juriste. Changer ce taux sur un contrat déjà signé change son prix : il faut l’accord du client, sauf clause qui le permet. '
  + 'Avec un particulier, la clause doit figurer dans l’écrit qu’il accepte, ou dans un document auquel cet écrit renvoie expressément et qu’il a connu avant de signer ; '
  + 'une clause qui laisse la société seule changer le prix n’est admise que dans un contrat à durée indéterminée, si le client en est averti dans un délai raisonnable pour pouvoir résilier.';

// Phrases de l'échéancier d'un abonnement à augmentation annuelle (K-4b).
export function phrasesAugmentation(info: InfoAugmentation): string[] {
  // Texte de l'avis de l'expert-comptable du 21-12-2026 sur #976 (précision proposée).
  const anneeEffet = Number(info.prochaineDateEffet.slice(0, 4));
  const debutAuPlusTard = `${String(anneeEffet - 1).padStart(4, '0')}${info.prochaineDateEffet.slice(4)}`;
  const phrases = [`${LIBELLE_AUGMENTATION} de ${fmtPourcentage(info.tauxAugmentation, 2)} : le ${jourDe(info.prochaineDateEffet)}, les lignes sans date de fin commencées au plus tard le ${jourDe(debutAuPlusTard)} seront augmentées, sauf exclusion signalée ; d’ici là, l’échéancier les montre au prix en cours.`];
  if (info.dues.length) {
    const n = info.dues.length;
    phrases.push(`Augmentation du ${jourDe(info.dues[0].dateEffet)} comprise pour ${n} ligne${n > 1 ? 's' : ''} : elle sera enregistrée au prochain passage de la tâche des augmentations ou à la prochaine facture.`);
  }
  return phrases;
}

// Liste des augmentations à venir (K-4b, GET /api/contrats-recurrents/augmentations).
export type EtatAugmentation = 'A_POSER' | 'PREVUE' | 'NON_POSEE' | 'SANS_AUGMENTATION';
export const LIBELLES_ETAT_AUGMENTATION: Record<EtatAugmentation, string> = {
  A_POSER: 'Due, à enregistrer', PREVUE: 'Prévue', NON_POSEE: 'Non posée cette année', SANS_AUGMENTATION: 'Sans augmentation',
};
export type LigneAugmentation = {
  contrat: { id: string; libelle: string; tauxAugmentation: number }; client: { id: string; raisonSociale: string; typeClient: string };
  ligne: { id: string; designation: string; quantite: number; prixUnitaireHt: number; prixPeriodeHt: number | null };
  dateEffet: string; etat: EtatAugmentation; message: string | null; raison?: string;
  tauxAugmentation?: number; prixUnitaireHt?: number; nouveauPrixUnitaireHt?: number; prixPeriodeHt?: number | null; nouveauPrixPeriodeHt?: number | null;
};

export const remiseLisible = (taux: number | null | undefined) => (taux === null || taux === undefined ? '—' : fmtPourcentage(taux, 2));
// Remise du contrat sur sa fiche : son taux, « Aucune » vide sur un contrat remisable, « — » ailleurs.
export const libelleRemiseContrat = (c: Pick<ContratRecurrent, 'type' | 'terme' | 'periodiciteFacturationMois' | 'tauxRemise'>) =>
  (!contratRemisable(c) ? '—' : c.tauxRemise === null ? 'Aucune' : fmtPourcentage(c.tauxRemise, 2));

// Entier exact d'une saisie décimale (virgule ou point) à l'échelle donnée ; null si la saisie n'est pas un nombre positif
// à `decimales` décimales au plus.
function entierSaisi(valeur: string | number | null | undefined, decimales: number): bigint | null {
  const texte = typeof valeur === 'number' ? String(valeur) : (valeur ?? '').trim();
  const m = new RegExp(`^(\\d{1,12})(?:[,.](\\d{1,${decimales}}))?$`).exec(texte);
  if (!m) return null;
  return BigInt(m[1]) * 10n ** BigInt(decimales) + BigInt((m[2] ?? '').padEnd(decimales, '0') || '0');
}
// Arrondi au centime le plus proche, demi au-dessus, d'une fraction positive de centimes (même arrondi que le serveur).
const arrondiCentimes = (n: bigint, d: bigint) => (2n * n + d) / (2n * d);
const enEuros = (centimes: bigint) => Number(centimes) / 100;
// Texte prêt à saisir d'un montant positif en centimes (« 291,00 »), écrit en entiers, sans passer par un flottant.
const saisieCentimes = (centimes: bigint) => `${centimes / 100n},${String(centimes % 100n).padStart(2, '0')}`;

// Prix d'une période entière pour une unité, prérempli sur une ligne d'un contrat remisable : prix mensuel × nombre de mois
// × (1 − remise / 100), arrondi au centime ; texte prêt à saisir (« 291,00 »), ou '' si une saisie est invalide.
export function prixPeriodePrerempli(prixUnitaireHt: string, periodicite: number | string, tauxRemise: string | number | null): string {
  const u = entierSaisi(prixUnitaireHt, 2);
  const t = tauxRemise === null || String(tauxRemise).trim() === '' ? 0n : entierSaisi(tauxRemise, 2);
  if (u === null || t === null || t >= 10000n || !Number(periodicite)) return '';
  return saisieCentimes(arrondiCentimes(u * BigInt(Number(periodicite)) * (10000n - t), 10000n));
}

// Contexte d'une ligne en cours de saisie : le contrat auquel elle appartient (à la création, ses options en cours).
export type ContexteLigne = ContexteRemise & { tauxRemise: string | number | null };
// Prix de la période saisi à la main, à envoyer : seulement sur un contrat remisable, et seulement si l'utilisateur a
// changé la valeur préremplie (C7 du contrôle de cohérence) ; sinon la ligne suit la remise du contrat. Une saisie
// illisible est envoyée telle quelle : le serveur dit ce qui ne va pas.
export function prixPeriodeAEnvoyer(l: Pick<LigneSaisie, 'prixUnitaireHt' | 'prixPeriodeHt'>, contexte: ContexteLigne): string | null {
  if (!contratRemisable(contexte) || l.prixPeriodeHt === null || l.prixPeriodeHt.trim() === '') return null;
  const saisi = entierSaisi(l.prixPeriodeHt, 2);
  const prerempli = entierSaisi(prixPeriodePrerempli(l.prixUnitaireHt, contexte.periodiciteFacturationMois, contexte.tauxRemise), 2);
  return saisi !== null && prerempli !== null && saisi === prerempli ? null : l.prixPeriodeHt;
}

// Aperçu des trois chiffres d'une ligne d'abonnement « par mois » en cours de saisie, et de sa remise : même calcul et même
// arrondi que le serveur (remise.ts, `prixAffichesLigne`), affichage seul ; le serveur recalcule et fait foi. null tant
// qu'une saisie manque ou est invalide. `horsBornes` : le prix saisi dépasse le prix mensuel × le nombre de mois (le
// serveur le refusera). `prixEnvoye` : règle du prix de la période envoyé, celle de l'écran qui envoie la ligne (par défaut
// `prixPeriodeAEnvoyer` ; l'abonnement d'un devis renvoie aussi le prix enregistré d'une ligne gardée, lot K-5b) : l'aperçu
// chiffre le prix que le serveur recevra.
export type ApercuPrixLigne = { prixMensuelBase: number; prixPeriode: number; equivalentMensuel: number; remiseAffichee: number | null; horsBornes: boolean };
export function apercuPrixLigne<L extends Pick<LigneSaisie, 'quantite' | 'prixUnitaireHt' | 'prixPeriodeHt'>>(
  l: L, contexte: ContexteLigne, prixEnvoye: (l: L, contexte: ContexteLigne) => string | null = prixPeriodeAEnvoyer,
): ApercuPrixLigne | null {
  const q = entierSaisi(l.quantite, 3);
  const u = entierSaisi(l.prixUnitaireHt, 2);
  const mois = Number(contexte.periodiciteFacturationMois);
  if (q === null || u === null || !(PERIODICITES_REMISABLES as readonly number[]).concat(1).includes(mois)) return null;
  const p = BigInt(mois);
  const remisable = contratRemisable(contexte);
  const t = !remisable || contexte.tauxRemise === null || String(contexte.tauxRemise).trim() === '' ? 0n : entierSaisi(contexte.tauxRemise, 2);
  if (t === null || t >= 10000n) return null;
  const envoye = prixEnvoye(l, contexte);
  const saisi = envoye === null ? null : entierSaisi(envoye, 2);
  if (envoye !== null && saisi === null) return null;
  const prixPeriode = saisi !== null ? arrondiCentimes(q * saisi, 1000n)
    : arrondiCentimes(q * u * p * (10000n - t), 1000n * 10000n);
  const base = arrondiCentimes(q * u * p, 1000n);
  const horsBornes = saisi !== null && saisi > u * p;
  return {
    prixMensuelBase: enEuros(arrondiCentimes(q * u, 1000n)), prixPeriode: enEuros(prixPeriode), equivalentMensuel: enEuros(arrondiCentimes(prixPeriode, p)),
    remiseAffichee: base === 0n || horsBornes ? null : Number(arrondiCentimes((base - prixPeriode) * 10000n, base)) / 100, horsBornes,
  };
}

export const contratActif = (c: Pick<ContratRecurrent, 'statut'>) => c.statut === 'ACTIF';
// Un contrat de maintenance annulé avec son devis ne se modifie plus : le serveur refuse son détachement.
export const detachementPossible = (c: Pick<ContratRecurrent, 'statut' | 'contratMaintenance'>) =>
  contratActif(c) && !!c.contratMaintenance && c.contratMaintenance.statut !== 'ANNULE';

// Reprise du catalogue : une prestation donne une prestation, un article ou un équipement un article (règle du
// serveur) ; une main d'œuvre n'est pas proposée (refusée sur une ligne de contrat, confirmé par Nelson le
// 29-11-2026). Le prix, la base du prix, le taux de TVA et la quantité ne sont pas repris : le prix de vente d'une
// fiche n'est pas un prix d'abonnement, et aucune valeur n'est préremplie.
export const natureDeFamille = (famille: FamilleCatalogue): NatureLigneContrat => (famille === 'prestations' ? 'PRESTATION' : 'ARTICLE');
export const fichesProposables = (fiches: FicheCatalogueDevis[]) => fiches.filter((f) => !f.estMainOeuvre);

// Ligne en cours de saisie : chaque champ part vide (lecture retenue de « pas de valeurs par defaut »). `prixPeriodeHt` :
// null tant que l'utilisateur n'a pas touché au prix de la période prérempli (contrat remisable seulement).
export type LigneSaisie = {
  designation: string; nature: NatureLigneContrat | ''; quantite: string; prixUnitaireHt: string; periodePrix: PeriodePrix | '';
  prixPeriodeHt: string | null; tauxTva: string; unite: string; dateDebut: string;
  catalogue: { famille: FamilleCatalogue; id: string; reference: string } | null;
};
export const ligneVide = (): LigneSaisie => ({
  designation: '', nature: '', quantite: '', prixUnitaireHt: '', periodePrix: '', prixPeriodeHt: null, tauxTva: '', unite: '', dateDebut: '', catalogue: null,
});
export const ligneDepuisFiche = (ligne: LigneSaisie, fiche: FicheCatalogueDevis): LigneSaisie => ({
  ...ligne, designation: fiche.nom, unite: fiche.unite ?? '', nature: natureDeFamille(fiche.famille),
  catalogue: { famille: fiche.famille, id: fiche.id, reference: fiche.reference },
});
// Corps envoyé pour une ligne : les saisies telles que tapées (le serveur lit la virgule) ; la référence n'est pas
// envoyée, le serveur la recopie de la fiche. Avec le contexte du contrat : une ligne d'abonnement est « par mois » (le
// choix « par an » n'est pas proposé), et le prix de la période n'est envoyé que s'il a été changé (`prixPeriodeAEnvoyer`).
export function corpsLigne(l: LigneSaisie, contexte?: ContexteLigne): Record<string, unknown> {
  const corps: Record<string, unknown> = {
    designation: l.designation, nature: l.nature, quantite: l.quantite, prixUnitaireHt: l.prixUnitaireHt,
    periodePrix: contexte?.type === 'ABONNEMENT' ? 'MOIS' : l.periodePrix, tauxTva: l.tauxTva, dateDebut: l.dateDebut,
  };
  const prixPeriode = contexte ? prixPeriodeAEnvoyer(l, contexte) : null;
  if (prixPeriode !== null) corps.prixPeriodeHt = prixPeriode;
  if (l.unite.trim()) corps.unite = l.unite;
  if (l.catalogue) { corps.catalogueFamille = l.catalogue.famille; corps.catalogueId = l.catalogue.id; }
  return corps;
}

// Options du contrat en cours de saisie : vides à la création ; en modification, les valeurs en place. La remise pour
// paiement d'avance est préremplie par le formulaire depuis les taux de la société (`tauxRemiseSociete`).
export type OptionsSaisies = {
  libelle: string; dateSignature: string; periodiciteFacturationMois: string; terme: TermeContrat | '';
  engagement: 'SANS' | 'AVEC' | ''; dureeEngagementMois: string; reconductionTacite: 'OUI' | 'NON' | ''; tauxRemise: string;
  // Lot K-3a-1 : préavis et durée de reconduction en mois, tels que tapés ; régime vide tant qu'il n'est pas choisi.
  preavisMois: string; dureeReconductionMois: string; regimeConsommateur: 'OUI' | 'NON' | '';
  // Lot K-6c : location de matériel en propre (abonnement seulement).
  locationMateriel: boolean;
};
export const optionsVides = (): OptionsSaisies => ({
  libelle: '', dateSignature: '', periodiciteFacturationMois: '', terme: '', engagement: '', dureeEngagementMois: '', reconductionTacite: '', tauxRemise: '',
  preavisMois: '', dureeReconductionMois: '', regimeConsommateur: '', locationMateriel: false,
});
export const optionsDe = (c: ContratRecurrent): OptionsSaisies => ({
  libelle: c.libelle, dateSignature: saisieDe(c.dateSignature), periodiciteFacturationMois: String(c.periodiciteFacturationMois),
  terme: c.terme, engagement: c.dureeEngagementMois === null ? 'SANS' : 'AVEC',
  dureeEngagementMois: c.dureeEngagementMois === null ? '' : String(c.dureeEngagementMois),
  reconductionTacite: c.reconductionTacite === null ? '' : c.reconductionTacite ? 'OUI' : 'NON', tauxRemise: valeurSaisie(c.tauxRemise),
  preavisMois: c.preavisMois === null || c.preavisMois === undefined ? '' : String(c.preavisMois),
  dureeReconductionMois: c.dureeReconductionMois === null || c.dureeReconductionMois === undefined ? '' : String(c.dureeReconductionMois),
  regimeConsommateur: c.regimeConsommateur === null || c.regimeConsommateur === undefined ? '' : c.regimeConsommateur ? 'OUI' : 'NON',
  locationMateriel: c.locationMateriel === true,
});
// Remise envoyée : la saisie telle que tapée, ou null (vide : sans remise) ; null hors d'un contrat remisable.
const remiseEnvoyee = (o: OptionsSaisies, type: TypeContratRecurrent | '') =>
  (contratRemisable({ type, terme: o.terme, periodiciteFacturationMois: o.periodiciteFacturationMois }) && (o.tauxRemise ?? '').trim() ? o.tauxRemise : null);

// Valeurs envoyées pour l'engagement et la reconduction : null pour « sans engagement ».
function engagementEnvoye(o: OptionsSaisies): { dureeEngagementMois: string | null; reconductionTacite: boolean | null } {
  if (o.engagement === 'SANS') return { dureeEngagementMois: null, reconductionTacite: null };
  return { dureeEngagementMois: o.dureeEngagementMois, reconductionTacite: o.reconductionTacite === '' ? null : o.reconductionTacite === 'OUI' };
}

// Corps de la création : la durée d'engagement est toujours écrite (null pour sans engagement), comme l'exige le
// serveur ; un champ non choisi part vide et le serveur dit lequel manque. La clé `tauxRemise` est toujours envoyée (null :
// sans remise, ou contrat non remisable) : le serveur ne prend le taux de la société que si elle manque. L'augmentation
// annuelle (K-4a), saisie par le formulaire, part telle que tapée pour un abonnement seulement (vide : le serveur la refuse et
// dit pourquoi) ; sans saisie fournie, la clé manque et le serveur copie le taux des paramètres.
// Options du cycle de vie (K-3a-1) : le préavis part toujours, tel que tapé (vide : le serveur dit qu'il manque) ; la durée de
// reconduction part avec une reconduction tacite ; le régime part s'il est choisi (sans la clé, le serveur l'impose pour un
// particulier, le propose pour une association et l'exige sinon).
export function corpsCreation(
  entete: { clientId: string; type: TypeContratRecurrent | ''; dateDebut: string; tauxAugmentation?: string }, o: OptionsSaisies, lignes: LigneSaisie[],
) {
  const corps: Record<string, unknown> = {
    clientId: entete.clientId, type: entete.type, libelle: o.libelle, dateDebut: entete.dateDebut,
    periodiciteFacturationMois: o.periodiciteFacturationMois, terme: o.terme, tauxRemise: remiseEnvoyee(o, entete.type),
  };
  if (entete.type === 'ABONNEMENT' && entete.tauxAugmentation !== undefined) corps.tauxAugmentation = entete.tauxAugmentation.trim();
  const contexte: ContexteLigne = { type: entete.type, terme: o.terme, periodiciteFacturationMois: o.periodiciteFacturationMois, tauxRemise: o.tauxRemise };
  if (o.dateSignature.trim()) corps.dateSignature = o.dateSignature;
  if (o.engagement === 'SANS') corps.dureeEngagementMois = null;
  else if (o.engagement === 'AVEC') {
    corps.dureeEngagementMois = o.dureeEngagementMois;
    if (o.reconductionTacite) corps.reconductionTacite = o.reconductionTacite === 'OUI';
    if (o.reconductionTacite === 'OUI') corps.dureeReconductionMois = o.dureeReconductionMois;
  }
  corps.preavisMois = o.preavisMois;
  if (o.regimeConsommateur) corps.regimeConsommateur = o.regimeConsommateur === 'OUI';
  if (entete.type === 'ABONNEMENT' && o.locationMateriel) corps.locationMateriel = true;
  if (lignes.length) corps.lignes = lignes.map((l) => corpsLigne(l, contexte));
  return corps;
}

// Corps de la modification : seuls les champs changés sont envoyés (le serveur revérifie une durée d'engagement
// envoyée, même inchangée, contre les bornes en vigueur). Quand la périodicité ou le terme d'un abonnement changent, la
// remise est toujours envoyée (le serveur l'exige si le contrat est remisable, et la vide sinon). Lot K-3a-1 : la durée de
// reconduction part quand la reconduction devient tacite (le serveur l'exige) ou quand elle change ; sans reconduction, le
// serveur la vide. Le préavis et le régime partent s'ils changent.
export function corpsModification(avant: OptionsSaisies, apres: OptionsSaisies, type: TypeContratRecurrent | '' = ''): Record<string, unknown> {
  const corps: Record<string, unknown> = {};
  if (apres.libelle !== avant.libelle) corps.libelle = apres.libelle;
  if (apres.dateSignature !== avant.dateSignature) corps.dateSignature = apres.dateSignature.trim() ? apres.dateSignature : null;
  if (apres.periodiciteFacturationMois !== avant.periodiciteFacturationMois) corps.periodiciteFacturationMois = apres.periodiciteFacturationMois;
  if (apres.terme !== avant.terme) corps.terme = apres.terme;
  const e1 = engagementEnvoye(avant);
  const e2 = engagementEnvoye(apres);
  if (e2.dureeEngagementMois !== e1.dureeEngagementMois || apres.engagement !== avant.engagement) corps.dureeEngagementMois = e2.dureeEngagementMois;
  if (apres.engagement === 'AVEC' && (e2.reconductionTacite !== e1.reconductionTacite || apres.engagement !== avant.engagement) && e2.reconductionTacite !== null) {
    corps.reconductionTacite = e2.reconductionTacite;
  }
  if (apres.engagement === 'AVEC' && apres.reconductionTacite === 'OUI'
    && (avant.engagement !== 'AVEC' || avant.reconductionTacite !== 'OUI' || apres.dureeReconductionMois.trim() !== avant.dureeReconductionMois.trim())) {
    corps.dureeReconductionMois = apres.dureeReconductionMois;
  }
  if (apres.preavisMois.trim() !== avant.preavisMois.trim()) corps.preavisMois = apres.preavisMois;
  if (apres.regimeConsommateur && apres.regimeConsommateur !== avant.regimeConsommateur) corps.regimeConsommateur = apres.regimeConsommateur === 'OUI';
  if (apres.locationMateriel !== avant.locationMateriel) corps.locationMateriel = apres.locationMateriel;
  const periodiciteOuTerme = apres.periodiciteFacturationMois !== avant.periodiciteFacturationMois || apres.terme !== avant.terme;
  if ((periodiciteOuTerme && type === 'ABONNEMENT') || (apres.tauxRemise ?? '').trim() !== (avant.tauxRemise ?? '').trim()) corps.tauxRemise = remiseEnvoyee(apres, type);
  return corps;
}

// --- Historique (journal des saisies du contrat) : tout en français, jamais de JSON brut ---
type Instantane = Record<string, unknown> | null;
const objet = (v: unknown): Instantane => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const texte = (v: unknown) => (typeof v === 'string' ? v : '');
const nombreOuNul = (v: unknown) => (typeof v === 'number' ? v : null);

function valeurOption(cle: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  switch (cle) {
    case 'dateSignature': return jourDe(texte(v)) || '—';
    case 'periodiciteFacturationMois': return libellePeriodicite(Number(v));
    case 'terme': return LIBELLES_TERME[v as TermeContrat] ?? String(v);
    case 'dureeEngagementMois': return `${Number(v)} mois`;
    case 'reconductionTacite': return v === true ? 'Oui' : 'Non';
    case 'tauxRemise': return fmtPourcentage(Number(v), 2);
    case 'preavisMois': return Number(v) === 0 ? 'Aucun préavis' : `${Number(v)} mois`;
    case 'dureeReconductionMois': return `${Number(v)} mois`;
    case 'regimeConsommateur': return v === true ? 'Oui' : 'Non';
    case 'locationMateriel': return v === true ? 'Oui' : 'Non';
    // Location financée (lot K-6b) : loyer HT indicatif.
    case 'loyerHt': return fmtEuroCentime(Number(v));
    default: return String(v);
  }
}
const LIBELLES_OPTION: Record<string, string> = {
  libelle: 'Libellé', dateSignature: 'Date de signature', periodiciteFacturationMois: 'Périodicité de facturation',
  terme: 'Terme', dureeEngagementMois: 'Engagement', reconductionTacite: 'Reconduction tacite', tauxRemise: LIBELLE_REMISE,
  dureeReconductionMois: LIBELLE_DUREE_RECONDUCTION, preavisMois: LIBELLE_PREAVIS, regimeConsommateur: LIBELLE_REGIME,
  locationMateriel: LIBELLE_LOCATION_MATERIEL,
  // Location financée (lot K-6b).
  numeroDossier: 'Numéro de dossier', loyerHt: 'Loyer indicatif HT',
};
// Une location financée nomme ces options comme sa fiche (lot K-6b) : la même notion porte le même nom à l'écran et dans l'historique.
const LIBELLES_OPTION_LOCATION: Record<string, string> = {
  ...LIBELLES_OPTION, periodiciteFacturationMois: 'Périodicité des loyers', terme: 'Terme des loyers', dureeEngagementMois: 'Durée de la location',
};

function ligneLisible(l: Instantane): string {
  if (!l) return '';
  const nature = LIBELLES_NATURE[l.nature as NatureLigneContrat] ?? '';
  const prix = typeof l.prixUnitaireHt === 'number' && (l.periodePrix === 'MOIS' || l.periodePrix === 'AN')
    ? prixUnitaireLisible({ prixUnitaireHt: l.prixUnitaireHt, periodePrix: l.periodePrix }) : '';
  const quantite = typeof l.quantite === 'number' ? fmtQuantite(l.quantite) : '';
  const prixPeriode = typeof l.prixPeriodeHt === 'number' ? `${fmtEuroCentime(l.prixPeriodeHt)} par unité` : '';
  const tva = typeof l.tauxTva === 'number' ? tvaLisible(l.tauxTva) : '';
  const debut = jourDe(texte(l.dateDebut));
  return [texte(l.designation), nature, quantite && `quantité ${quantite}`, prix && `prix unitaire HT ${prix}`,
    prixPeriode && `prix de la période HT saisi ${prixPeriode}`, tva && `TVA ${tva}`, debut && `à partir du ${debut}`]
    .filter(Boolean).join(' · ');
}

export function resumeEntree(e: EntreeJournalContrat): string[] {
  const avant = objet(e.avant);
  const apres = objet(e.apres);
  switch (e.action) {
    case 'CREATION': {
      // Location financée (lot K-6b) : financeur et numéro de dossier, sans ligne.
      if (apres?.type === 'LOCATION') {
        const financeur = texte(objet(objet(apres?.financeur)?.client)?.raisonSociale);
        return [`Location financée « ${texte(apres?.libelle)} » créée${financeur ? `, financeur ${financeur}` : ''}, dossier n° ${texte(apres?.numeroDossier)}.`];
      }
      const lignes = Array.isArray(apres?.lignes) ? (apres!.lignes as unknown[]).length : 0;
      const location = apres?.locationMateriel === true ? `, ${LIBELLE_LOCATION_MATERIEL.toLocaleLowerCase('fr-FR')}` : '';
      return [`Contrat « ${texte(apres?.libelle)} » créé${location}${lignes ? `, avec ${lignes} ligne${lignes > 1 ? 's' : ''}` : ', sans ligne'}.`];
    }
    case 'MODIFICATION': {
      const libelles = apres?.type === 'LOCATION' ? LIBELLES_OPTION_LOCATION : LIBELLES_OPTION;
      const lignes = Object.keys(libelles)
        .filter((cle) => avant && apres && JSON.stringify(avant[cle] ?? null) !== JSON.stringify(apres[cle] ?? null))
        .map((cle) => cle === 'dureeEngagementMois' && (apres![cle] === null || avant![cle] === null)
          ? `${libelles[cle]} : ${avant![cle] === null ? 'Sans engagement' : valeurOption(cle, avant![cle])} → ${apres![cle] === null ? 'Sans engagement' : valeurOption(cle, apres![cle])}`
          : `${libelles[cle]} : ${valeurOption(cle, avant![cle])} → ${valeurOption(cle, apres![cle])}`);
      // Site de livraison d'une location financée (lot K-6d-2 ; N-E de #1056) : nom du site lu dans l'instantané, journalisé en
      // modification (et non en « site renseigné » ou « site corrigé », comme celui d'une intervention).
      if (apres?.type === 'LOCATION' && avant && (avant.siteLivraisonId ?? null) !== (apres.siteLivraisonId ?? null)) {
        const site = (instantane: Record<string, unknown>) => texte(objet(instantane.siteLivraison)?.nom) || 'Non renseigné';
        lignes.push(`Site de livraison : ${site(avant)} → ${site(apres)}`);
      }
      return lignes;
    }
    case 'CLOTURE':
    case 'ANNULATION':
      return [`Statut : ${LIBELLES_STATUT[avant?.statut as StatutContratRecurrent] ?? '—'} → ${LIBELLES_STATUT[apres?.statut as StatutContratRecurrent] ?? '—'}`];
    case 'RATTACHEMENT_MAINTENANCE':
      return [`Contrat de maintenance rattaché : ${texte(objet(apres?.contratMaintenance)?.titre)}`];
    case 'DETACHEMENT_MAINTENANCE':
      return [`Contrat de maintenance détaché : ${texte(objet(avant?.contratMaintenance)?.titre)}`];
    case 'AJOUT_LIGNE':
      return [`Ligne ajoutée : ${ligneLisible(apres)}`];
    case 'CLOTURE_LIGNE':
      return [`Ligne « ${texte(apres?.designation)} » : ${finDeLigne({ dateDebut: texte(apres?.dateDebut), dateFin: texte(apres?.dateFin) || null }).toLowerCase()}`];
    // Correction du seul texte d'une ligne (réserve R-1168-1) : ce qui change seulement ; « — » sans unité, comme le journal des
    // factures.
    case 'CORRECTION_TEXTE_LIGNE': {
      const changes: string[] = [];
      if (texte(avant?.designation) !== texte(apres?.designation)) changes.push(`désignation → « ${texte(apres?.designation)} »`);
      if ((texte(avant?.unite) || null) !== (texte(apres?.unite) || null)) changes.push(`unité ${texte(avant?.unite) ? `« ${texte(avant?.unite)} »` : '—'} → ${texte(apres?.unite) ? `« ${texte(apres?.unite)} »` : '—'}`);
      return [`Ligne « ${texte(avant?.designation)} » : ${changes.join(' ; ')}`];
    }
    case 'AUGMENTATION_LIGNE': {
      const nouvelle = objet(apres?.nouvelleLigne);
      const prix = (v: unknown) => (typeof v === 'number' ? fmtEuroCentime(v) : '—');
      const periode = typeof avant?.prixPeriodeHt === 'number' && typeof nouvelle?.prixPeriodeHt === 'number'
        ? ` ; prix de la période HT saisi ${prix(avant.prixPeriodeHt)} → ${prix(nouvelle.prixPeriodeHt)} par unité` : '';
      return [`Ligne « ${texte(avant?.designation)} » augmentée de ${augmentationLisible(nombreOuNul(apres?.tauxAugmentation))} au ${jourDe(texte(apres?.dateEffet))} : prix unitaire HT ${prix(avant?.prixUnitaireHt)} → ${prix(nouvelle?.prixUnitaireHt)} par mois${periode}`];
    }
    // Commercial du contrat (sous-lot I-4a) : nom lu dans l'instantané, « Aucun » sans commercial.
    case 'CHANGEMENT_COMMERCIAL':
      return [`Commercial : ${texte(avant?.commercialNom) || 'Aucun'} → ${texte(apres?.commercialNom) || 'Aucun'}`];
    // Contrat remplacé (sous-lot I-4b-2b) : libellé lu dans l'instantané, « Aucun » sans désignation.
    case 'REMPLACEMENT':
      return [`Contrat remplacé : ${texte(avant?.remplaceLibelle) || 'Aucun'} → ${texte(apres?.remplaceLibelle) || 'Aucun'}`];
    case 'MODIFICATION_TAUX_AUGMENTATION':
      return [`${LIBELLE_AUGMENTATION} : ${augmentationLisible(nombreOuNul(avant?.tauxAugmentation))} → ${augmentationLisible(nombreOuNul(apres?.tauxAugmentation))}`];
    case 'RESILIATION': {
      const initiative = (LIBELLES_INITIATIVE_RESILIATION[apres?.resiliationInitiative as InitiativeResiliation] ?? '—').toLocaleLowerCase('fr-FR');
      const nature = LIBELLES_NATURE_RESILIATION[apres?.resiliationNature as NatureResiliation] ?? '—';
      const terme = apres?.resiliationJusquAuTerme === true && typeof apres?.resiliationTermeLe === 'string'
        ? [`Engagement restant facturé jusqu’au terme, le ${jourDe(texte(apres?.resiliationTermeLe))}, par une facture unique`] : [];
      const canal = canalEtEnvoi(apres?.resiliationInitiative, apres?.resiliationCanal, apres?.resiliationCanalPrecision, apres?.resiliationEnvoyeeLe)
        .map(([intitule, valeur]) => `${intitule} : ${valeur}`);
      return [`Résiliation reçue le ${jourDe(texte(apres?.resiliationDemandeLe))} ; dernier jour du service : ${jourDe(texte(apres?.resiliationEffetLe))}`, ...canal, `Initiative : ${initiative} ; nature : ${nature}`, ...terme];
    }
    case 'CORRECTION_RESILIATION': {
      // Lot K-3a-4 : la date d'effet (dernier jour du service) et, avec la facturation jusqu'au terme, le terme qui en découle.
      const lignes = [`Dernier jour du service : ${jourDe(texte(avant?.resiliationEffetLe))} → ${jourDe(texte(apres?.resiliationEffetLe))}`];
      if (typeof avant?.resiliationTermeLe === 'string' && typeof apres?.resiliationTermeLe === 'string' && avant.resiliationTermeLe !== apres.resiliationTermeLe) {
        lignes.push(`Terme de l’engagement facturé jusqu’au terme : ${jourDe(avant.resiliationTermeLe)} → ${jourDe(apres.resiliationTermeLe)}`);
      }
      return lignes;
    }
    case 'ANNULATION_RESILIATION': {
      const accord = objet(apres?.accordClient);
      return [`Résiliation annulée (dernier jour du service prévu : ${jourDe(texte(avant?.resiliationEffetLe))})`, `Accord du client du ${jourDe(texte(accord?.date))} : ${texte(accord?.moyen)}`];
    }
    default:
      return [];
  }
}

// Date et heure d'une entrée, au fuseau de la société.
export function horodatageEntree(e: Pick<EntreeJournalContrat, 'createdAt'>, fuseau: string): string {
  const instant = new Date(e.createdAt);
  if (Number.isNaN(instant.getTime())) return '';
  return `${jourFrancais(jourCivilEntrepriseIso(fuseau, instant))} ${formatCompanyDateTime(instant, fuseau, { hour: '2-digit', minute: '2-digit' })}`;
}

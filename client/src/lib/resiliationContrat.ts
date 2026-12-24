import { planningDayToIso } from './contractPlanningDate';
import { jourFrancais } from './dateFormatting';
import {
  horodatageEntree, type CanalResiliation, type ContratRecurrent, type EntreeJournalContrat, type InitiativeResiliation, type NatureResiliation,
} from './contratsRecurrents';

// ---------------------------------------------------------------------------
// Formulaires de la résiliation d'un contrat récurrent (lot K-3b-1, après K-3a-2a, #1000) : règles d'affichage qui reflètent
// celles du serveur (POST /api/contrats-recurrents/:id/resiliation et …/resiliation/annulation), qui reste seul juge. Aucun
// montant n'est calculé ici. Textes T4 et T7 : avis de l'expert-comptable du 23-12-2026, mot pour mot (apostrophes typographiques) ; les autres aides sont
// rédigées d'après l'avis et les refus du serveur (choix par défaut, à confirmer).
// ---------------------------------------------------------------------------

export const ORDRE_NATURES_RESILIATION: NatureResiliation[] = ['ORDINAIRE', 'DEFAUT_INFORMATION', 'RETRACTATION', 'FAUTE_PRESTATAIRE', 'MOTIF_CONTRAT'];

// Natures proposées selon l'initiative : la société ne note qu'une résiliation ordinaire (les motifs légaux sont à l'initiative du
// client, R3 de #1000) ; le défaut d'information n'est proposé que sur un contrat à reconduction tacite (refus du serveur sinon).
// Le type du client (consommateur) reste jugé par le serveur. Sans initiative choisie : aucune nature.
export function naturesProposees(initiative: InitiativeResiliation | '', reconductionTacite: boolean | null | undefined): NatureResiliation[] {
  if (initiative === 'SOCIETE') return ['ORDINAIRE'];
  if (initiative !== 'CLIENT') return [];
  return ORDRE_NATURES_RESILIATION.filter((n) => n !== 'DEFAUT_INFORMATION' || reconductionTacite === true);
}

// T4 (avis du 23-12-2026, R-1000-2), mot pour mot.
export const AIDE_RETRACTATION = 'Le client ne doit rien pour le service rendu avant sa rétractation si vous n’avez pas recueilli, sur papier ou sur support durable, sa demande expresse de commencer avant la fin du délai, ou si vous ne l’avez pas informé des frais dus dans ce cas. Date d’effet : la veille du début du contrat. Sinon : le jour où il vous a communiqué sa rétractation.';
export const AIDE_MOTIF_LEGAL = 'Date d’effet au plus tôt le jour de la réception, sans préavis.';
export const AIDE_DEFAUT_INFORMATION = 'Pour un client consommateur ou non-professionnel, après la reconduction tacite du contrat. Date d’effet au plus tôt le jour de la réception, sans préavis.';

// Aide de la nature choisie (vide sans nature). Préavis compté « la veille du même jour » (réponse de Nelson du 23-12-2026 ;
// règle unique du serveur, preavis.ts).
export function aideNature(nature: NatureResiliation | '', contrat: Pick<ContratRecurrent, 'preavisMois'>): string {
  if (nature === 'ORDINAIRE') {
    const preavis = contrat.preavisMois;
    if (preavis === null || preavis === undefined) return 'Renseignez d’abord le préavis du contrat.';
    if (preavis === 0) return 'Aucun préavis : date d’effet au plus tôt le jour de la réception.';
    return `Préavis du contrat : ${preavis} mois. Date d’effet au plus tôt la veille du même jour, ${preavis} mois après la réception (le jour ramené au dernier jour du mois s’il n’existe pas).`;
  }
  if (nature === 'RETRACTATION') return AIDE_RETRACTATION;
  if (nature === 'DEFAUT_INFORMATION') return AIDE_DEFAUT_INFORMATION;
  if (nature === 'FAUTE_PRESTATAIRE' || nature === 'MOTIF_CONTRAT') return AIDE_MOTIF_LEGAL;
  return '';
}

// N-1000-3 : délai de rétractation rappelé avec la date de signature, sans refus ni date limite calculée.
export function aideDelaiRetractation(dateSignature: string | null | undefined): string {
  const regle = 'pour un contrat conclu à distance ou hors établissement, le délai de rétractation est de 14 jours après sa conclusion, prolongé de 12 mois si le client n’a pas reçu l’information sur ce droit';
  const jour = dateSignature ? dateSignature.slice(0, 10) : '';
  return jour
    ? `Contrat signé le ${jourFrancais(jour)} : ${regle}.`
    : `Date de signature non renseignée : ${regle}.`;
}

// T7 (avis du 23-12-2026, N-1000-1), mot pour mot : résiliation ordinaire dont la date d'effet précède la fin de l'engagement
// initial (provisoire : la reconduction relève de Q2, en attente). Seconde phrase quand la société résilie le contrat d'un client
// au régime « Oui » (lecture retenue de « consommateur »). Null sinon, ou si une date manque.
export function avertissementEngagement(nature: NatureResiliation | '', initiative: InitiativeResiliation | '', effetIso: string | null,
  finEngagement: string | null | undefined, regimeConsommateur: boolean | null | undefined): string | null {
  if (nature !== 'ORDINAIRE' || !effetIso || !finEngagement) return null;
  const fin = finEngagement.slice(0, 10);
  if (effetIso >= fin) return null;
  const texte = `La date d’effet précède la fin de l’engagement (${jourFrancais(fin)}) : la facturation s’arrête à la date d’effet et l’engagement restant n’est pas facturé.`;
  return initiative === 'SOCIETE' && regimeConsommateur === true
    ? `${texte} Sauf faute du client ou clause du contrat, un contrat à durée déterminée s’exécute jusqu’à son terme.`
    : texte;
}

// R1 du contrôle du cadrage : une date d'effet antérieure au jour de la société (ou ce jour inconnu) demande une confirmation.
// Jour de référence : le plus tardif du jour rendu par le serveur au chargement de la fiche et du jour civil de l'entreprise au
// navigateur, lu à l'envoi : une fiche chargée avant minuit ne laisse pas passer sans confirmation un effet devenu passé.
export const effetPasse = (effetIso: string, aujourdhui: string | undefined, jourNavigateur?: string) => {
  if (!aujourdhui) return true;
  const serveur = aujourdhui.slice(0, 10);
  return effetIso < (jourNavigateur && jourNavigateur > serveur ? jourNavigateur : serveur);
};
// Jour de la société inconnu (échéancier illisible) : la confirmation ne dit pas la date passée, elle dit ce qui arrive si elle l'est.
// Avec la facturation jusqu'au terme (lot K-3a-3b, B2 du contrôle du cadrage) : les échéances s'arrêtent à la date d'effet, et
// l'engagement restant est facturé jusqu'au terme par une facture unique (choix d'affichage par défaut, à confirmer).
export const texteEffetPasse = (effetIso: string, jourConnu = true, jusquAuTerme = false) => {
  const suite = jusquAuTerme
    ? 'les échéances s’arrêteront à cette date ; l’engagement restant sera facturé jusqu’au terme par une facture unique'
    : 'la facturation s’arrêtera à cette date';
  return jourConnu
    ? `La date d’effet, le ${jourFrancais(effetIso)}, est passée : une fois notée, la résiliation ne pourra plus être annulée (${CORRECTION_POSSIBLE}), et ${suite}.`
    : `Le jour de la société n’a pas pu être lu : si la date d’effet, le ${jourFrancais(effetIso)}, est passée, la résiliation ne pourra plus être annulée une fois notée (${CORRECTION_POSSIBLE}), et ${suite}.`;
};
// Depuis K-3a-4 (réponse de Nelson du 23-12-2026, « Oui, correction motivée » ; N5 de #1003, N6 du contrôle du cadrage) : la
// correction motivée de la date d'effet, et ses limites (refus provisoire après un crédit ou la facture de l'engagement restant).
const CORRECTION_POSSIBLE = 'sa date d’effet se corrigera seulement avec un motif, tant qu’aucune part n’est créditée ni l’engagement restant facturé';

// ---------------------------------------------------------------------------
// Correction motivée de la date d'effet (lot K-3a-4) : proposée sur un contrat actif dont la date d'effet notée est passée (B1 du
// contrôle du cadrage : avant, « Annuler la résiliation » reste la voie, avec l'accord du client) ; jour de la société inconnu :
// proposée, le serveur juge. Textes : choix par défaut, à confirmer.
// ---------------------------------------------------------------------------
export function correctionProposee(c: Pick<ContratRecurrent, 'statut' | 'resiliationEffetLe'>, aujourdhui: string | undefined): boolean {
  if (c.statut !== 'ACTIF' || !c.resiliationEffetLe) return false;
  return !aujourdhui || aujourdhui.slice(0, 10) > c.resiliationEffetLe.slice(0, 10);
}
export const LIBELLE_BOUTON_CORRECTION = 'Corriger la date d’effet';
export const AIDE_CORRECTION = 'Pour une date d’effet saisie par erreur. Seule la date d’effet (dernier jour du service, inclus) se corrige, avec un motif écrit au journal ; la réception, l’initiative et la nature notées restent, et la date corrigée suit les mêmes règles qu’à la saisie. La facturation suit la date corrigée. La correction est refusée si une part a été créditée après la date d’effet, si l’engagement restant est facturé, ou si une facture d’échéance ne concorderait plus (elle s’annule d’abord par un avoir total, ou son brouillon s’abandonne).';
// Message exact du serveur (correctionResiliation.ts, REFUS_MEME_DATE).
export const REFUS_MEME_DATE = 'La date d’effet corrigée est celle déjà notée : rien n’est corrigé.';
export function erreurSaisieCorrection(dateEffet: string, effetNote: string | null | undefined): string | null {
  const iso = planningDayToIso(dateEffet.trim());
  if (!iso) return 'Date d’effet corrigée invalide (JJ-MM-AAAA).';
  if (effetNote && iso === effetNote.slice(0, 10)) return REFUS_MEME_DATE;
  return null;
}
export const corpsCorrection = (dateEffet: string, motif: string) => ({ dateEffet: dateEffet.trim(), motif });
// Confirmation d'une date corrigée passée (N6) : « une fois corrigée ».
export const texteEffetCorrigePasse = (effetIso: string, jourConnu = true, jusquAuTerme = false) => {
  const suite = jusquAuTerme
    ? 'les échéances s’arrêteront à cette date et le terme de l’engagement sera recalculé'
    : 'la facturation s’arrêtera à cette date';
  return jourConnu
    ? `La date d’effet corrigée, le ${jourFrancais(effetIso)}, est passée : une fois corrigée, ${suite}.`
    : `Le jour de la société n’a pas pu être lu : si la date d’effet corrigée, le ${jourFrancais(effetIso)}, est passée, ${suite} une fois corrigée.`;
};

// Facturation de l'engagement restant jusqu'au terme (lot K-3a-3b, sur #1016 ; réponses de Nelson du 23-12-2026, « Une facture
// unique à la date d'effet » et « Aussi pendant une reconduction ») : case proposée pour une résiliation ordinaire à l'initiative du
// client, sur un contrat à durée d'engagement renseignée dont le régime consommateur n'est pas « Oui » (choix par défaut, à
// confirmer ; le serveur juge le reste : type du client, régime non renseigné, reconduction). Seconde phrase de l'aide : texte RC-1 c
// de l'avis de l'expert-comptable, mot pour mot ; le terme, que l'écran ne calcule pas, est donné par l'avertissement du serveur
// après l'enregistrement.
export const LIBELLE_CASE_JUSQU_AU_TERME = 'Facturer l’engagement restant jusqu’au terme (facture unique)';
export const AIDE_JUSQU_AU_TERME = 'Iris facturera, par une seule facture à partir de la date d’effet, l’engagement restant jusqu’au terme de l’engagement ou de la période reconduite en cours ; le terme s’affiche après l’enregistrement. À n’utiliser que si le contrat signé prévoit, en cas de résiliation anticipée par le client, le paiement des sommes restant dues jusqu’au terme.';
export function caseJusquAuTermeProposee(initiative: InitiativeResiliation | '', nature: NatureResiliation | '',
  contrat: Pick<ContratRecurrent, 'regimeConsommateur' | 'dureeEngagementMois'>): boolean {
  return initiative === 'CLIENT' && nature === 'ORDINAIRE' && contrat.regimeConsommateur !== true
    && contrat.dureeEngagementMois !== null && contrat.dureeEngagementMois !== undefined;
}

export type SaisieResiliation = {
  dateDemande: string; initiative: InitiativeResiliation | ''; nature: NatureResiliation | ''; dateEffet: string; motif: string;
  // Case « jusqu'au terme » (K-3a-3b) : envoyée seulement cochée.
  jusquAuTerme?: boolean;
  // Canal (lot K-3b-3), obligatoire ; précision pour « autre » ; date d'envoi facultative.
  canal?: CanalResiliation | ''; canalPrecision?: string; dateEnvoi?: string;
};
// Canal de la résiliation (lot K-3b-3) : liste fixe et obligatoire (question posée à Nelson le 24-12-2026, option recommandée
// appliquée en attendant sa réponse, choix par défaut, à confirmer). Aides : choix d'affichage par défaut, à confirmer.
export const CANAL_PRECISION_MIN = 3;
export const CANAL_PRECISION_MAX = 100;
export const intituleCanalSaisie = (initiative: InitiativeResiliation | '') =>
  initiative === 'SOCIETE' ? 'Canal d’envoi de la résiliation au client' : 'Canal de réception de la résiliation';
// Texte de R-1029-2 de l'avis de l'expert-comptable sur la PR #1029, mot pour mot.
export const AIDE_DATE_ENVOI = 'Facultative : date d’envoi du courrier (cachet de la poste, date du courriel), au plus tard sa réception. Elle ne change aucun calcul : Iris compte le préavis depuis la date de réception.';
// Contrôle de la saisie avant envoi (message, ou null si elle est complète) ; le serveur juge les règles de dates.
export function erreurSaisieResiliation(s: SaisieResiliation, natures: NatureResiliation[]): string | null {
  if (!s.initiative) return 'Indiquez qui résilie : le client ou la société.';
  if (!s.nature || !natures.includes(s.nature)) return 'Indiquez la nature de la résiliation.';
  if (!planningDayToIso(s.dateDemande.trim())) return 'Date de réception de la résiliation invalide (JJ-MM-AAAA).';
  if (!planningDayToIso(s.dateEffet.trim())) return 'Date d’effet invalide (JJ-MM-AAAA).';
  if (!s.canal) return 'Indiquez le canal de la résiliation.';
  if (s.canal === 'AUTRE') {
    const precision = (s.canalPrecision ?? '').trim();
    const longueur = [...precision].length;
    if (longueur < CANAL_PRECISION_MIN || longueur > CANAL_PRECISION_MAX || /[\p{Cc}\p{Cf}]/u.test(precision)) {
      return `Précisez le canal « autre » (de ${CANAL_PRECISION_MIN} à ${CANAL_PRECISION_MAX} caractères, sans caractère de contrôle).`;
    }
  }
  const envoi = (s.dateEnvoi ?? '').trim();
  if (envoi) {
    const envoiIso = planningDayToIso(envoi);
    if (!envoiIso) return 'Date d’envoi de la résiliation invalide (JJ-MM-AAAA), ou laissez-la vide.';
    const receptionIso = planningDayToIso(s.dateDemande.trim());
    if (receptionIso && envoiIso > receptionIso) return 'La date d’envoi de la résiliation ne peut pas suivre sa date de réception.';
  }
  return null;
}
// Corps envoyé : dates telles que saisies (le serveur lit JJ-MM-AAAA) ; « jusqu'au terme » (#1016) seulement si la case est cochée.
// Canal (K-3b-3) toujours ; précision seulement pour « autre » ; date d'envoi seulement saisie.
export const corpsResiliation = (s: SaisieResiliation, motif: string) => ({
  dateDemande: s.dateDemande.trim(), initiative: s.initiative, nature: s.nature, dateEffet: s.dateEffet.trim(), motif,
  ...(s.jusquAuTerme ? { jusquAuTerme: true } : {}),
  canal: s.canal ?? '',
  ...(s.canal === 'AUTRE' ? { canalPrecision: (s.canalPrecision ?? '').trim() } : {}),
  ...((s.dateEnvoi ?? '').trim() ? { dateEnvoi: (s.dateEnvoi ?? '').trim() } : {}),
});

export type SaisieAnnulation = { motif: string; dateAccordClient: string; moyenAccordClient: string };
export const MOYEN_ACCORD_MIN = 3;
export const MOYEN_ACCORD_MAX = 100;
export function erreurSaisieAnnulation(s: SaisieAnnulation): string | null {
  if (!planningDayToIso(s.dateAccordClient.trim())) return 'Date de l’accord du client invalide (JJ-MM-AAAA).';
  const moyen = s.moyenAccordClient.trim();
  const longueur = [...moyen].length;
  if (longueur < MOYEN_ACCORD_MIN || longueur > MOYEN_ACCORD_MAX || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(moyen)) {
    return `Le moyen de l’accord du client compte de ${MOYEN_ACCORD_MIN} à ${MOYEN_ACCORD_MAX} caractères, sans caractère de contrôle.`;
  }
  return null;
}
export const corpsAnnulation = (s: SaisieAnnulation, motif: string) => ({
  motif, dateAccordClient: s.dateAccordClient.trim(), moyenAccordClient: s.moyenAccordClient.trim(),
});
export const AIDE_ANNULATION = 'La résiliation s’annule jusqu’au jour de sa date d’effet inclus, avec l’accord du client. Une facture d’échéance qui couvre la période raccourcie doit d’abord être annulée par un avoir total, ou son brouillon abandonné. Une fois la facture de l’engagement restant créée, la résiliation ne s’annule plus.';

// Annulation proposée : contrat actif, résiliation notée, jour de la société au plus tard la date d'effet ; jour inconnu
// (échéancier illisible) : proposée, le serveur juge.
export function annulationProposee(c: Pick<ContratRecurrent, 'statut' | 'resiliationEffetLe'>, aujourdhui: string | undefined): boolean {
  if (c.statut !== 'ACTIF' || !c.resiliationEffetLe) return false;
  return !aujourdhui || aujourdhui.slice(0, 10) <= c.resiliationEffetLe.slice(0, 10);
}

// Liste « Résiliés à clôturer » (carte du choix 5, réponse « À la main ») : contrat actif, résiliation notée, date d'effet au plus
// tard aujourd'hui (jour civil de l'entreprise), comme la règle de clôture du serveur ; la clôture peut rester refusée
// (facture au-delà, contrat de maintenance).
export const FILTRE_RESILIES_A_CLOTURER = 'RESILIES_A_CLOTURER';
export function resilieACloturer(c: Pick<ContratRecurrent, 'statut' | 'resiliationEffetLe'>, aujourdhuiIso: string): boolean {
  return c.statut === 'ACTIF' && Boolean(c.resiliationEffetLe) && c.resiliationEffetLe!.slice(0, 10) <= aujourdhuiIso;
}
export const ligneResiliationListe = (c: Pick<ContratRecurrent, 'resiliationEffetLe'>) =>
  c.resiliationEffetLe ? `Résiliation notée : dernier jour du service le ${jourFrancais(c.resiliationEffetLe.slice(0, 10))}` : null;

// N10 de l'audit de cohérence de #1000 : qui a noté la résiliation, et quand, lu dans la dernière entrée RESILIATION de
// l'historique (le plus récent d'abord) ; null sans entrée.
export function notationResiliation(journal: EntreeJournalContrat[], fuseau: string): string | null {
  const entree = journal.find((e) => e.action === 'RESILIATION');
  if (!entree) return null;
  const instant = horodatageEntree(entree, fuseau);
  return instant ? `Notée le ${instant} par ${entree.auteurNom}` : null;
}
// Dernière correction de la date d'effet (lot K-3a-4, N7 du contrôle du cadrage) : seulement si le contrat en porte une (une
// correction d'une résiliation annulée puis notée de nouveau ne s'affiche pas), lue dans l'historique avec son motif.
export function correctionNotee(journal: EntreeJournalContrat[], fuseau: string, contrat: Pick<ContratRecurrent, 'resiliationCorrigeeLe'>): string | null {
  if (!contrat.resiliationCorrigeeLe) return null;
  const entree = journal.find((e) => e.action === 'CORRECTION_RESILIATION');
  if (!entree) return null;
  const instant = horodatageEntree(entree, fuseau);
  return instant ? `Date d’effet corrigée le ${instant} par ${entree.auteurNom}${entree.motif ? ` (motif : ${entree.motif})` : ''}` : null;
}

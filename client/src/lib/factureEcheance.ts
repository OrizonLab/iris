// Facture d'une échéance d'un contrat récurrent, côté écrans (lot (k), sous-lot K-1b-3) : types des réponses du serveur
// (K-1b-1, #821), libellés des statuts, groupes d'alertes de l'aperçu, contrôles et champs modifiés des mentions du
// brouillon, aperçu du repère du texte de régularisation. Fonctions pures, sans appel au serveur. Le serveur
// (server/src/domaines/contratsRecurrents/facturation.ts) reste juge de tout : l'écran n'additionne aucun montant, affiche
// ses messages tels quels et ne recompose aucun texte de montant, sauf l'aperçu du réglage du texte de régularisation, à
// 1 000,00 € (exemple d'affichage, et non valeur métier ; même remplacement que mentionRegularisationImprimee).
// Choix d'affichage par défaut, à confirmer (cadrage K-1b-3, C1 à C16).
import { fmtMontantDocument } from './formats';
import { planningDayToIso } from './contractPlanningDate';
import { jourDe, tvaLisible } from './contratsRecurrents';

// --- Statut de facturation d'une échéance (échéancier, aperçu) ---
export type StatutFacturation = 'A_VENIR' | 'A_FACTURER' | 'BROUILLON' | 'FACTUREE' | 'ANNULEE_A_REFACTURER' | 'COMPLEMENT_A_FACTURER' | 'COMPLEMENT_A_VENIR';
// Choix 9 de la v3 : statuts des échéances ; « Complément à facturer » et « Complément à venir » pour une période en partie
// facturée (lot CR-S3, K-1b Q3 A ; choix C5, à confirmer).
export const LIBELLES_STATUT_FACTURATION: Readonly<Record<StatutFacturation, string>> = {
  A_VENIR: 'À venir', A_FACTURER: 'À facturer', BROUILLON: 'Brouillon', FACTUREE: 'Facturée', ANNULEE_A_REFACTURER: 'Annulée, à refacturer',
  COMPLEMENT_A_FACTURER: 'Complément à facturer', COMPLEMENT_A_VENIR: 'Complément à venir',
};
// Un code inconnu reste affiché tel quel, pour ne rien masquer (comme libellesFacture.ts).
export function libelleStatutFacturation(code: string | null | undefined): string {
  if (!code) return '';
  return Object.hasOwn(LIBELLES_STATUT_FACTURATION, code) ? LIBELLES_STATUT_FACTURATION[code as StatutFacturation] : code;
}
// « Préparer la facture » : échéance « À facturer », « Annulée, à refacturer » (choix C4) ou « Complément à facturer »
// (lot CR-S3), contrat non annulé. Le droit du compte (gereLesFactures) se vérifie à part ; le serveur reste juge (409, 404).
export function peutPreparer(statut: string | null | undefined, contratAnnule: boolean): boolean {
  return !contratAnnule && (statut === 'A_FACTURER' || statut === 'ANNULEE_A_REFACTURER' || statut === 'COMPLEMENT_A_FACTURER');
}

// Facture non annulée d'une période, rendue seulement dans le périmètre du lecteur (sinon null ; choix par défaut 2).
export type FactureDeLEcheance = { id: string; numero: string | null; statut: string };
// Factures vivantes d'une période (lot CR-S3) : identifiant et numéro nuls hors du périmètre du lecteur, statut toujours,
// réduit hors de lui à « BROUILLON » ou « EMISE » (une facture réglée n'y est pas distinguée).
export type FactureDeLaPeriode = { id: string | null; numero: string | null; statut: string };

// --- Aperçu (GET /api/contrats-recurrents/:id/echeances/:periodeDebut/apercu-facture) ---
export type AlerteApercu = { code: string; message: string };
export type LigneApercuEcheance = {
  ligneId: string; designation: string; designationContrat: string; nature: string; debut: string; fin: string;
  // Quantité et prix unitaire de la LIGNE DU CONTRAT : ils ne vont pas dans les colonnes « Qté » et « PU HT » (voir
  // colonnesLigneApercu) et ne se lisent qu'à travers la sous-ligne.
  quantite: number; unite: string | null; prixUnitaireHt: number; periodePrix: 'MOIS' | 'AN';
  montantBaseHt: number; remiseHt: number; montantHt: number; tauxTva: number; totalTtc: number; regularisation: boolean;
  prixAnnuelHt: number | null; sousLigne: string | null; mentionRegularisation: string | null;
};
export type VentilationTvaApercu = { tauxTva: number; totalHt: number; totalTva: number; totalTtc: number };
export type ApercuFactureEcheance = {
  aujourdhui: string;
  contrat: { id: string; libelle: string; type: string; client: { id: string; raisonSociale: string } };
  periode: { debut: string; fin: string; dateFacturationPrevue: string };
  // Facture complémentaire (lot CR-S3) : la période a déjà une facture ; ses lignes sont celles qui n'en ont pas ; sa date
  // au plus tôt est le plus tardif de la date prévue de la période et du premier jour facturé de ses lignes.
  complementaire: boolean; dateAuPlusTot: string; factures: FactureDeLaPeriode[];
  statutFacturation: StatutFacturation; facture: FactureDeLEcheance | null; lignes: LigneApercuEcheance[];
  totalHt: number; totalTva: number; totalTtc: number; ventilationTva: VentilationTvaApercu[];
  mentions: { periodeDebut: string; periodeFin: string; datePrestation: string };
  alertes: AlerteApercu[];
};

// Colonnes d'une ligne de l'aperçu, celles de la ligne de facture que le PDF imprimera (server/src/domaines/factures/pdf.ts ;
// facturation.ts, preparerFacture) : « Qté » « 1 période » (unité fixe de la ligne d'une facture d'échéance, FE-2b Q4 A,
// lot CR-S1 ; même texte que UNITE_LIGNE_ECHEANCE du serveur, factures/lignesTva.ts, imprimé après la quantité comme
// quantiteImprimee), « PU HT » et « Total HT » égaux au montant HT de l'échéance de la ligne, « TVA » son taux. Aucun
// calcul : le montant est celui du serveur. Choix par défaut C7, à confirmer (correspondance de C2 du contrôle de
// cohérence).
export const QUANTITE_LIGNE_ECHEANCE = '1 période';
export function colonnesLigneApercu(ligne: Pick<LigneApercuEcheance, 'montantHt' | 'tauxTva'>) {
  return { quantite: QUANTITE_LIGNE_ECHEANCE, prixUnitaireHt: fmtMontantDocument(ligne.montantHt), tva: tvaLisible(ligne.tauxTva), totalHt: fmtMontantDocument(ligne.montantHt) };
}
// En-tête de la colonne du prix unitaire, comme celui du PDF (server/src/domaines/factures/pdf.ts, enTetePrixUnitaire ; QN-2,
// réponse « option 1 » de Nelson du 13-12-2026) : « PU HT net » quand une ligne de l'aperçu est remisée, sinon « PU HT ».
// En-tête conditionnel : choix d'affichage par défaut, à confirmer.
export function enTetePrixUnitaireApercu(lignes: Pick<LigneApercuEcheance, 'remiseHt'>[]): string {
  return lignes.some((ligne) => Number(ligne.remiseHt) > 0) ? 'PU HT net' : 'PU HT';
}

// Alertes de l'aperçu en trois groupes (choix C8, puis CR-S1) : ce que la création refusera, ce que seule l'émission
// refusera, et les rappels qui ne refusent rien (option pour les débits « Oui », K-1b Q5 C : « l'aperçu rappelle de
// vérifier les mentions légales quand il vaut « oui » »). Un code inconnu va dans le deuxième groupe : il ne masque rien et
// n'empêche rien. Messages du serveur repris tels quels.
export const CODES_ALERTE_CREATION: readonly string[] = ['DEJA_FACTUREE', 'DATE_PREVUE_FUTURE', 'CONCORDANCE'];
export const CODES_RAPPEL: readonly string[] = ['RAPPEL_MENTION_DEBITS', 'FACTURE_COMPLEMENTAIRE'];
export const TITRE_ALERTES_CREATION = 'La création sera refusée :';
export const TITRE_ALERTES_EMISSION = 'Le brouillon peut être créé, mais son émission sera refusée :';
export const TITRE_RAPPELS = 'À vérifier avant l’émission :';
// Codes de création en paramètre depuis K-3a-3b (facture de l'engagement restant, N7 du contrôle du cadrage).
export function groupesAlertes(alertes: readonly AlerteApercu[], codesCreation: readonly string[] = CODES_ALERTE_CREATION): { creation: AlerteApercu[]; emission: AlerteApercu[]; rappels: AlerteApercu[] } {
  return {
    creation: alertes.filter((a) => codesCreation.includes(a.code)),
    emission: alertes.filter((a) => !codesCreation.includes(a.code) && !CODES_RAPPEL.includes(a.code)),
    rappels: alertes.filter((a) => CODES_RAPPEL.includes(a.code)),
  };
}

// --- Périodes ---
// Toujours « du … au … », même sur un seul jour, comme le PDF (« Période couverte : du … au … », pdf.ts) et les messages
// du serveur (N4 du contrôle de cohérence) ; l'échéancier garde periodeLisible (« le … » sur un seul jour).
export const periodeDuAu = (debut: string, fin: string) => `du ${jourDe(debut)} au ${jourDe(fin)}`;
export const periodeCouverteLisible = (debut: string, fin: string) => `Période couverte : ${periodeDuAu(debut, fin)}`;

// Période de l'échéancier d'une facture d'échéance, lue dans sa traçabilité (GET /api/factures/:id/tracabilite, K-1b-3) :
// `echeancesFacturees[0]` (une entrée au plus), et non `periodeDebut`/`periodeFin` de la facture, qui sont la période
// couverte, modifiable sur le brouillon (N5 du contrôle de cohérence : deux notions, deux noms). null sans elle (avoir,
// autre origine, compte qui ne gère pas les contrats récurrents).
export type EcheanceTracee = { periodeDebut: string; periodeFin: string };
export function periodeEcheancierDeTrace(facture: { echeancesFacturees?: readonly EcheanceTracee[] | null } | null | undefined): { debut: string; fin: string } | null {
  const premiere = facture?.echeancesFacturees?.[0];
  return premiere ? { debut: premiere.periodeDebut, fin: premiere.periodeFin } : null;
}
// Premier et dernier jours facturés des lignes (traçabilité, `joursFactures`, lot CR-S3, C3) ; null sans eux.
export function joursFacturesDeTrace(facture: { joursFactures?: { debut: string; fin: string } | null } | null | undefined): { debut: string; fin: string } | null {
  return facture?.joursFactures ?? null;
}

// --- Mentions du brouillon (PATCH /api/factures/:id/brouillon) ---
export const CHAMPS_MENTIONS = ['periodeDebut', 'periodeFin', 'datePrestation', 'dateEmission', 'dateEcheance'] as const;
export type ChampMention = typeof CHAMPS_MENTIONS[number];
export type SaisieMentions = Record<ChampMention, string>;
// Mêmes libellés que le journal du serveur (LIBELLES_BROUILLON, facturation.ts).
export const LIBELLES_MENTIONS: Readonly<Record<ChampMention, string>> = {
  periodeDebut: 'Début de la période couverte', periodeFin: 'Fin de la période couverte', datePrestation: 'Date de la prestation',
  dateEmission: 'Date de la facture', dateEcheance: 'Échéance de paiement',
};
// Valeurs du brouillon, en JJ-MM-AAAA, sans passer par Date (jourDe : AAAA-MM-JJ ou ISO avec heure, sans décalage).
export function mentionsDeLaFacture(facture: Partial<Record<ChampMention, string | null>>): SaisieMentions {
  return Object.fromEntries(CHAMPS_MENTIONS.map((champ) => [champ, jourDe(facture[champ])])) as SaisieMentions;
}

// Messages exacts du serveur, contrôlés avant l'envoi ; le serveur reste juge de tout le reste (date future, date de
// facturation prévue, échéance de paiement avant la date de la facture).
export const REFUS_DATES_MENTIONS = 'Les dates doivent être valides au format JJ-MM-AAAA.';
export const REFUS_PERIODE_INVERSEE = 'La période couverte commence au plus tard le jour où elle finit.';
export const refusPrestationHorsPeriode = (debut: string, fin: string) => `La date de la prestation doit tomber dans la période couverte (du ${debut} au ${fin}).`;
// QN-1 A (réponse de Nelson du 13-12-2026, lot CR-S1) : même texte que refusPeriodeHorsEcheancier du serveur
// (contratsRecurrents/facturation.ts). La borne des jours facturés de chaque ligne reste contrôlée par le serveur seul.
export const refusPeriodeHorsEcheancier = (debut: string, fin: string) => `La période couverte doit rester dans celle de l’échéancier (du ${debut} au ${fin}).`;
const jourIso = (valeur: string) => valeur.slice(0, 10);
// Rend le premier refus, ou null. Format et dates inexistantes : planningDayToIso (N11), sans nouvelle fonction de lecture.
// Avec la période de l'échéancier (lue dans la traçabilité), la période saisie doit y rester (QN-1 A).
export function controleMentions(saisie: SaisieMentions, echeancier?: { debut: string; fin: string } | null): string | null {
  const iso = Object.fromEntries(CHAMPS_MENTIONS.map((champ) => [champ, planningDayToIso(saisie[champ].trim())])) as Record<ChampMention, string | null>;
  if (CHAMPS_MENTIONS.some((champ) => !iso[champ])) return REFUS_DATES_MENTIONS;
  if (iso.periodeDebut! > iso.periodeFin!) return REFUS_PERIODE_INVERSEE;
  if (echeancier && (iso.periodeDebut! < jourIso(echeancier.debut) || iso.periodeFin! > jourIso(echeancier.fin))) {
    return refusPeriodeHorsEcheancier(jourDe(echeancier.debut), jourDe(echeancier.fin));
  }
  if (iso.datePrestation! < iso.periodeDebut! || iso.datePrestation! > iso.periodeFin!) {
    return refusPrestationHorsPeriode(saisie.periodeDebut.trim(), saisie.periodeFin.trim());
  }
  return null;
}
// Seuls les champs changés, tels que saisis (JJ-MM-AAAA, admis par le serveur), espaces de bord retirés ; rien de changé :
// un objet vide.
export function champsModifies(initiales: SaisieMentions, saisie: SaisieMentions, champs: readonly ChampMention[] = CHAMPS_MENTIONS): Partial<SaisieMentions> {
  return Object.fromEntries(champs.filter((champ) => saisie[champ].trim() !== initiales[champ]).map((champ) => [champ, saisie[champ].trim()]));
}
// Brouillon de la facture de l'engagement restant (K-3a-3b, B1 du contrôle du cadrage) : seules la date de la facture et
// l'échéance de paiement se modifient ; la période couverte et la date de la prestation suivent la résiliation (le serveur
// refuse de les changer). Contrôle avant l'envoi limité au format de ces deux dates ; le serveur reste juge du reste.
export const CHAMPS_DATES_FACTURE: readonly ChampMention[] = ['dateEmission', 'dateEcheance'];
export const LIBELLE_PRESTATION_ENGAGEMENT_RESTANT = 'Date de la prestation (date d’effet de la résiliation)';
// Titre du panneau et libellé du bouton de Factures (choix d'affichage par défaut, à confirmer).
export const titreMentions = (engagementRestant?: boolean) => (engagementRestant ? 'Mentions de l’engagement restant' : 'Mentions de l’échéance');
export function controleDatesFacture(saisie: SaisieMentions): string | null {
  return CHAMPS_DATES_FACTURE.some((champ) => !planningDayToIso(saisie[champ].trim())) ? REFUS_DATES_MENTIONS : null;
}
// Rappel permanent (choix C10, réponse d'écran à RC-1) : la période saisie, valide et dans l'échéancier, en est plus
// courte, seul écart que QN-1 A admet ; une période hors de l'échéancier ou illisible n'a pas de rappel (l'envoi la refuse).
// Pas de rappel non plus quand elle est exactement celle des jours facturés des lignes (lot CR-S3, C3), comme
// l'avertissement du serveur.
export const RAPPEL_PERIODE_PLUS_COURTE = 'La période couverte est plus courte que celle de l’échéancier : elle s’imprimera telle quelle sur la facture.';
export function periodeSEcarte(
  saisie: Pick<SaisieMentions, 'periodeDebut' | 'periodeFin'>, echeancier: { debut: string; fin: string }, joursFactures?: { debut: string; fin: string } | null,
): boolean {
  const debut = planningDayToIso(saisie.periodeDebut.trim()), fin = planningDayToIso(saisie.periodeFin.trim());
  if (!debut || !fin || debut > fin || debut < jourIso(echeancier.debut) || fin > jourIso(echeancier.fin)) return false;
  if (joursFactures && debut === jourIso(joursFactures.debut) && fin === jourIso(joursFactures.fin)) return false;
  return debut !== jourIso(echeancier.debut) || fin !== jourIso(echeancier.fin);
}

// --- Réglage du texte de régularisation ---
export const REPERE_PRIX_ANNUEL = '{prix annuel}';
export const PRIX_ANNUEL_APERCU = 1000;
// Première occurrence du repère remplacée par le montant au format des documents, comme mentionRegularisationImprimee du
// serveur (facturationCalcul.ts) ; un texte sans repère reste tel quel.
export function apercuMentionRegularisation(texte: string, prixAnnuel: number = PRIX_ANNUEL_APERCU): string {
  return texte.replace(REPERE_PRIX_ANNUEL, () => fmtMontantDocument(prixAnnuel));
}

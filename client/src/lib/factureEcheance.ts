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
export type StatutFacturation = 'A_VENIR' | 'A_FACTURER' | 'BROUILLON' | 'FACTUREE' | 'ANNULEE_A_REFACTURER';
// Choix 9 de la v3 : statuts des échéances.
export const LIBELLES_STATUT_FACTURATION: Readonly<Record<StatutFacturation, string>> = {
  A_VENIR: 'À venir', A_FACTURER: 'À facturer', BROUILLON: 'Brouillon', FACTUREE: 'Facturée', ANNULEE_A_REFACTURER: 'Annulée, à refacturer',
};
// Un code inconnu reste affiché tel quel, pour ne rien masquer (comme libellesFacture.ts).
export function libelleStatutFacturation(code: string | null | undefined): string {
  if (!code) return '';
  return Object.hasOwn(LIBELLES_STATUT_FACTURATION, code) ? LIBELLES_STATUT_FACTURATION[code as StatutFacturation] : code;
}
// « Préparer la facture » : échéance « À facturer » ou « Annulée, à refacturer » (choix C4), contrat non annulé. Le droit
// du compte (gereLesFactures) se vérifie à part ; le serveur reste juge (409, 404).
export function peutPreparer(statut: string | null | undefined, contratAnnule: boolean): boolean {
  return !contratAnnule && (statut === 'A_FACTURER' || statut === 'ANNULEE_A_REFACTURER');
}

// Facture non annulée d'une période, rendue seulement dans le périmètre du lecteur (sinon null ; choix par défaut 2).
export type FactureDeLEcheance = { id: string; numero: string | null; statut: string };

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
  statutFacturation: StatutFacturation; facture: FactureDeLEcheance | null; lignes: LigneApercuEcheance[];
  totalHt: number; totalTva: number; totalTtc: number; ventilationTva: VentilationTvaApercu[];
  mentions: { periodeDebut: string; periodeFin: string; datePrestation: string };
  alertes: AlerteApercu[];
};

// Colonnes d'une ligne de l'aperçu, celles de la ligne de facture que le PDF imprimera (server/src/domaines/factures/pdf.ts ;
// facturation.ts, preparerFacture) : « Qté » 1, « PU HT » et « Total HT » égaux au montant HT de l'échéance de la ligne,
// « TVA » son taux. Aucun calcul : le montant est celui du serveur. Choix par défaut C7, à confirmer (correspondance de C2
// du contrôle de cohérence ; RC-6 pourrait la changer).
export function colonnesLigneApercu(ligne: Pick<LigneApercuEcheance, 'montantHt' | 'tauxTva'>) {
  return { quantite: '1', prixUnitaireHt: fmtMontantDocument(ligne.montantHt), tva: tvaLisible(ligne.tauxTva), totalHt: fmtMontantDocument(ligne.montantHt) };
}
// En-tête de la colonne du prix unitaire, comme celui du PDF (server/src/domaines/factures/pdf.ts, enTetePrixUnitaire ; QN-2,
// réponse « option 1 » de Nelson du 13-12-2026) : « PU HT net » quand une ligne de l'aperçu est remisée, sinon « PU HT ».
// En-tête conditionnel : choix d'affichage par défaut, à confirmer.
export function enTetePrixUnitaireApercu(lignes: Pick<LigneApercuEcheance, 'remiseHt'>[]): string {
  return lignes.some((ligne) => Number(ligne.remiseHt) > 0) ? 'PU HT net' : 'PU HT';
}

// Alertes de l'aperçu en deux groupes (choix C8) : ce que la création refusera, et ce que seule l'émission refusera. Un
// code inconnu va dans le second groupe : il ne masque rien et n'empêche rien. Messages du serveur repris tels quels.
export const CODES_ALERTE_CREATION: readonly string[] = ['DEJA_FACTUREE', 'DATE_PREVUE_FUTURE', 'CONCORDANCE'];
export const TITRE_ALERTES_CREATION = 'La création sera refusée :';
export const TITRE_ALERTES_EMISSION = 'Le brouillon peut être créé, mais son émission sera refusée :';
export function groupesAlertes(alertes: readonly AlerteApercu[]): { creation: AlerteApercu[]; emission: AlerteApercu[] } {
  return {
    creation: alertes.filter((a) => CODES_ALERTE_CREATION.includes(a.code)),
    emission: alertes.filter((a) => !CODES_ALERTE_CREATION.includes(a.code)),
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
// Rend le premier refus, ou null. Format et dates inexistantes : planningDayToIso (N11), sans nouvelle fonction de lecture.
export function controleMentions(saisie: SaisieMentions): string | null {
  const iso = Object.fromEntries(CHAMPS_MENTIONS.map((champ) => [champ, planningDayToIso(saisie[champ].trim())])) as Record<ChampMention, string | null>;
  if (CHAMPS_MENTIONS.some((champ) => !iso[champ])) return REFUS_DATES_MENTIONS;
  if (iso.periodeDebut! > iso.periodeFin!) return REFUS_PERIODE_INVERSEE;
  if (iso.datePrestation! < iso.periodeDebut! || iso.datePrestation! > iso.periodeFin!) {
    return refusPrestationHorsPeriode(saisie.periodeDebut.trim(), saisie.periodeFin.trim());
  }
  return null;
}
// Seuls les champs changés, tels que saisis (JJ-MM-AAAA, admis par le serveur), espaces de bord retirés ; rien de changé :
// un objet vide.
export function champsModifies(initiales: SaisieMentions, saisie: SaisieMentions): Partial<SaisieMentions> {
  return Object.fromEntries(CHAMPS_MENTIONS.filter((champ) => saisie[champ].trim() !== initiales[champ]).map((champ) => [champ, saisie[champ].trim()]));
}
// Rappel permanent (choix C10, réponse d'écran à RC-1) : la période saisie s'écarte de celle de l'échéancier.
export function periodeSEcarte(saisie: Pick<SaisieMentions, 'periodeDebut' | 'periodeFin'>, echeancier: { debut: string; fin: string }): boolean {
  return saisie.periodeDebut.trim() !== jourDe(echeancier.debut) || saisie.periodeFin.trim() !== jourDe(echeancier.fin);
}

// --- Réglage du texte de régularisation ---
export const REPERE_PRIX_ANNUEL = '{prix annuel}';
export const PRIX_ANNUEL_APERCU = 1000;
// Première occurrence du repère remplacée par le montant au format des documents, comme mentionRegularisationImprimee du
// serveur (facturationCalcul.ts) ; un texte sans repère reste tel quel.
export function apercuMentionRegularisation(texte: string, prixAnnuel: number = PRIX_ANNUEL_APERCU): string {
  return texte.replace(REPERE_PRIX_ANNUEL, () => fmtMontantDocument(prixAnnuel));
}

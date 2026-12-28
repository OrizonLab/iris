// Écran des commissions (lot (i), sous-lot I-3a ; cadrage d'I-3, version 2, #1080, commentaire 8157037985) : forme des
// réponses du serveur (GET /api/commissions, /api/commissions/prochain-arrete), libellés et textes. Aucun montant ne se calcule
// ici : chaque montant est lu tel que le serveur le rend (M12 du contrôle de cohérence ; R-1102-4 (c) de l'avis de
// l'expert-comptable sur #1102) et affiché au centime (B6), jamais à l'euro.
import { jourFrancais } from './dateFormatting';
import { fmtEuroCentime } from './formats';

export type StatutMoisCommission = 'OUVERT' | 'ARRETE' | 'REPUTE_ARRETE';
export type MotifSansMontant = 'SANS_PLAN' | 'APRES_FIN_CONTRAT';

type VersionLue = { id: string; dateEffet: string; plan: { id: string; nom: string } };
export type LigneAffaire = {
  chantierId: string; chantier: string; devis: { id: string; numero: string; version: number } | null;
  faitGenerateur: string; jourFaitGenerateur: string; jourPlan: string; nature: 'CA' | 'MARGE'; base: number | null;
  avoirsPartielsHt: number; chiffreAffaires: number; bareme: 'STANDARD' | 'REDUIT';
  // Vue du commercial, marge masquée (I-3c-1) : base de nature marge non rendue, signe de la perte rendu par le serveur.
  enPerte?: boolean;
};
export type LigneComptee = LigneAffaire & { version: VersionLue; montantIndicatif: number };
export type LigneSansMontant = LigneAffaire & { motif: MotifSansMontant; montantParDifference: number | null; montantParDifferenceAffiche: number | null };
export type Complement = {
  moisOrigine: string; statutOrigine: 'ARRETE' | 'REPUTE_ARRETE'; montantRecalcule: number; montantArreteOrigine: number;
  complementsAnterieurs: number; montant: number; lignes: LigneComptee[]; sansMontant: LigneSansMontant[];
};
export type RegularisationLue = {
  id: string; montant: number; motif: string; jour: string; chantier: { id: string; nom: string } | null; moisOrigine: string | null;
  auteur: string; creeLe: string; annulation: { le: string; par: string; motif: string } | null; figee: boolean;
};
export type ReleveCommercial = {
  commercial: { id: string; name: string; actif: boolean }; superAdmin: boolean; dateFinContrat: string | null;
  lignes: LigneComptee[]; sansMontant: LigneSansMontant[];
  totaux: { chiffreAffaires: number; baseStandard: number | null; baseReduite: number | null };
  objectifs: {
    objectifCaMensuel: number | null; caAtteint: boolean; primeObjectifCa: number;
    objectifMargeMensuel: number | null; margeAtteinte: boolean; primeObjectifMarge: number;
    suiviAdministratif: boolean; primeSuiviAdministratif: number;
  };
  commission: number; montantCalcule: number; complements: Complement[]; totalComplements: number;
  regularisations: RegularisationLue[]; totalRegularisations: number; montantDu: number;
};
export type EnteteMois = {
  mois: string; statut: StatutMoisCommission; indicatif: boolean; mention?: string; intitule?: string;
  premierJour?: string; dernierJour?: string; reglages?: { faitGenerateur: string | null; jourCoupure: number | null };
  arrete?: { id: string; methode: string; auteur: string; creeLe: string }; transition?: boolean;
  noteRegularisationNegative?: string; avertissements: string[];
};
export type MoisCommissions = EnteteMois & { commerciaux: ReleveCommercial[] };
// GET /api/commissions/mes-commissions (I-3c-1) : le relevé du seul compte connecté, et le mois de commission du jour.
export type MesCommissions = EnteteMois & { moisDuJour: string; commercial: ReleveCommercial | null };
export type ProchainArrete = { mois: string; premierJour: string; dernierJour: string; termine: boolean; moisDuJour: string; premier: boolean };

// Mois de commission « MM-AAAA », comme les refus et le journal du serveur (M4 du contrôle de cohérence).
export const libelleMois = (cle: string): string => `${cle.slice(5, 7)}-${cle.slice(0, 4)}`;

// Clé AAAA-MM décalée de n mois.
export function moisDecale(cle: string, n: number): string {
  const [annee, mois] = cle.split('-').map(Number);
  const rang = annee * 12 + (mois - 1) + n;
  return `${Math.floor(rang / 12)}-${String((rang % 12) + 1).padStart(2, '0')}`;
}

// Dernier mois navigable : le mois de commission du jour, ou le prochain mois à arrêter s'il le dépasse (jour de coupure changé).
export const dernierMoisNavigable = (p: ProchainArrete): string => (p.mois > p.moisDuJour ? p.mois : p.moisDuJour);

export const bornesLisibles = (premierJour: string, dernierJour: string): string => `du ${jourFrancais(premierJour)} au ${jourFrancais(dernierJour)}`;

export const LIBELLES_STATUT_MOIS: Record<StatutMoisCommission, string> = {
  OUVERT: 'Mois ouvert (montants indicatifs)',
  ARRETE: 'Mois arrêté',
  REPUTE_ARRETE: 'Mois réputé arrêté',
};
export const LIBELLES_NATURE: Record<LigneAffaire['nature'], string> = { CA: 'Chiffre d’affaires', MARGE: 'Marge' };
export const libelleBareme = (bareme: LigneAffaire['bareme'], libelleBaremeReduit: string): string =>
  (bareme === 'REDUIT' ? libelleBaremeReduit || 'Barème réduit' : 'Barème standard');

// Textes des réserves de l'expert-comptable, repris mot pour mot.
// R-1102-4 (a) de l'avis sur #1102 (R-1100-1) : affaire en perte ; R-1106-2 (e) de l'avis sur #1106, dans un complément.
export const TEXTE_PERTE = 'réduit la base du mois, sans part';
export const TEXTE_PERTE_COMPLEMENT = 'réduit la base du mois d’origine, sans part';
// R-1102-4 (b) (R-1096-3) : affaire après la fin du contrat.
export const TEXTE_APRES_FIN_CONTRAT = 'Montant indicatif, non compté : fait générateur postérieur à la date de fin du contrat.';
// R-1106-2 (b) : affaire tardive, dans le complément de son mois d'origine.
export const TEXTE_TARDIVE = 'Part indicative dans le mois d’origine recalculé ; le montant versé est le complément de ce mois.';

// Textes rédigés par Claude Code (cadrage d'I-3, version 2, § 3), soumis à l'avis de l'expert-comptable ; calcul seul, sans plan et
// confirmation de l'arrêté corrigés selon R-1110-2 de l'avis sur #1110, qui recommande aussi la phrase de la base figée et celle des
// commissions déjà versées hors d'Iris (V-I2b-4).
// R-1102-4 (b) : chaque montant par différence est calculé seul.
export const TEXTE_CALCUL_SEUL = 'Chaque montant indicatif d’une affaire postérieure à la fin du contrat est calculé seul, comme si elle était la seule ajoutée au mois. Plusieurs affaires ajoutées ensemble ne donnent pas la somme de leurs montants : davantage par une tranche supérieure ou une prime d’objectif, moins par une affaire en perte ou une tranche à taux plus bas. Une régularisation qui en couvre plusieurs se calcule ensemble.';
export const TEXTE_SANS_PLAN = 'Aucun plan commercial attribué ni au jour du plan (signature du devis, à défaut création du chantier), ni au jour du fait générateur : aucune commission.';
export const TEXTE_MES_COMMISSIONS = 'Votre relevé par mois de commission, selon votre plan commercial : indicatif tant que le mois n’est pas arrêté, figé ensuite.';
// Résultat commercial, jusqu'à I-3c-2 : les totaux de la page suivent encore l'ancien calcul (C1 du contrôle de cohérence de #1116).
export const TEXTE_ANCIEN_CALCUL = 'Ces totaux suivent l’ancien calcul : seuls les chantiers Terminés et Encaissés y comptent (voir la colonne « Statut » ci-dessous). Vos commissions selon votre plan commercial sont dans « Mes commissions », plus haut.';
export const TEXTE_TUILE_ANCIEN_CALCUL = 'Selon votre plan : voir « Mes commissions »';
export const TEXTE_MONTANT_DU_NEGATIF = 'Montant dû négatif : l’arrêté de ce mois sera refusé tant qu’il le reste.';
export const TEXTE_PREMIER_ARRETE = 'Le premier arrêté part du mois le plus ancien qui a une affaire ou une prime de suivi marquée, même ancienne ; les mois suivants s’arrêtent ensuite un par un, dans l’ordre. Avant ce premier arrêté, vérifiez les commissions de ces mois déjà versées hors d’Iris : le relevé les compterait à nouveau.';
export const texteDateFin = (jour: string): string => `Date de fin appliquée aux commissions : ${jourFrancais(jour)}.`;
export const texteTransition = (premierJour: string, dernierJour: string): string =>
  `Mois de transition, après un changement du jour de coupure : ${bornesLisibles(premierJour, dernierJour)} ; les objectifs restent entiers.`;
export const texteConfirmationArrete = (cle: string): string =>
  `Arrêter les commissions de ${libelleMois(cle)} ? Le relevé de chaque commercial sera figé. La base de chaque affaire est prise à cet instant : les avoirs et coûts saisis ensuite ne la changent plus. Un arrêté ne s’annule pas : une erreur se corrige ensuite par une régularisation motivée ; une affaire de ce mois connue plus tard est reprise dans un complément calculé pour ce mois.`;

// R-1106-2 (a) : libellé du complément, avec ses quatre montants rendus par le serveur.
export const texteComplement = (k: Complement): string =>
  `Complément du mois d’origine ${libelleMois(k.moisOrigine)} (affaires tardives) : mois recalculé ${fmtEuroCentime(k.montantRecalcule)} − montant arrêté ${fmtEuroCentime(k.montantArreteOrigine)} − compléments déjà versés ${fmtEuroCentime(k.complementsAnterieurs)} = ${fmtEuroCentime(k.montant)} (jamais négatif).`;

// Montant par différence affiché (R-1102-4 b) : arrondi et plancher faits par le serveur ; zéro se lit « aucun montant ».
export const montantParDifferenceLisible = (montant: number | null): string => (montant === null || montant === 0 ? 'aucun montant' : fmtEuroCentime(montant));

// Une affaire en perte réduit la base sans part : sa base est négative ; base masquée au commercial, l'indicateur du serveur
// (N-3 de l'avis de l'expert-comptable sur #1110).
export const estEnPerte = (l: LigneAffaire): boolean => l.enPerte ?? (l.base !== null && l.base < 0);

// Tri des affaires par date du fait générateur (règle 9 du cadrage du lot (i)), puis par chantier.
export function triParFaitGenerateur<T extends LigneAffaire>(lignes: readonly T[], sens: 'asc' | 'desc' = 'asc'): T[] {
  const signe = sens === 'asc' ? 1 : -1;
  return [...lignes].sort((a, b) => signe * (a.jourFaitGenerateur.localeCompare(b.jourFaitGenerateur) || a.chantier.localeCompare(b.chantier, 'fr')));
}

// Une régularisation négative figure au relevé, annulée ou non : la note R-I2b-1 s'affiche (R-1104-3 a, « dès qu'une
// régularisation négative y figure » ; N5 du contrôle de cohérence de #1110).
export const aRegularisationNegative = (r: ReleveCommercial): boolean => r.regularisations.some((g) => g.montant < 0);

// Saisie des régularisations (I-3b ; cadrage d'I-3, version 2, § 2).
// R-1104-3 (d) de l'avis sur #1104, phrase du § 3.5 du cadrage d'I-2b, reprise mot pour mot.
export const TEXTE_RETENUE = 'Saisissez au plus ce que la paie peut retenir ce mois ; le reste se saisit les mois suivants.';
// R-1104-3 (d), rappel de la prescription : texte rédigé par Claude Code, soumis à l'avis de l'expert-comptable.
export const TEXTE_PRESCRIPTION = 'L’action en paiement ou en répétition du salaire se prescrit par trois ans à compter du jour où celui qui l’exerce a connu ou aurait dû connaître les faits lui permettant de l’exercer (C. trav. L. 3245-1).';
export const TEXTE_MOIS_ORIGINE_INVALIDE = 'Mois d’origine attendu au format MM-AAAA.';

// Mois saisi « MM-AAAA » → clé AAAA-MM attendue par l'API ; vide → null ; autre → undefined (refusé par l'écran).
export function cleDuMoisSaisi(saisie: string): string | null | undefined {
  const texte = saisie.trim();
  if (!texte) return null;
  const m = /^(0[1-9]|1[0-2])-(\d{4})$/.exec(texte);
  return m ? `${m[2]}-${m[1]}` : undefined;
}

// Chantiers proposés pour une régularisation : ceux des affaires du relevé (mois, sans montant, compléments), une fois chacun.
export function chantiersDuReleve(r: ReleveCommercial): { id: string; nom: string }[] {
  const vus = new Map<string, string>();
  const lignes = [...r.lignes, ...r.sansMontant, ...r.complements.flatMap((k) => [...k.lignes, ...k.sansMontant])];
  for (const l of lignes) if (!vus.has(l.chantierId)) vus.set(l.chantierId, l.chantier);
  return [...vus].map(([id, nom]) => ({ id, nom })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

import { fmtMontantDocument } from './formats';
import { valeurSaisie } from './mainOeuvre';
import {
  contratRemisable, jourDe, ligneVide, prixPeriodeAEnvoyer, type ContexteLigne, type LigneSaisie, type TermeContrat,
} from './contratsRecurrents';

// ---------------------------------------------------------------------------
// Abonnement porté par un devis, à l'écran (lot K-5b ; serveur : lot K-5a-1, server/src/domaines/devis/abonnement.ts ;
// réponses de Nelson du 24-12-2026, issue #1033 : « Tout sur le devis, signé », « Non, total et acompte à part »).
// Les conditions et les lignes se saisissent comme à la création d'un contrat récurrent d'abonnement (FormulaireContratRecurrent,
// SaisieLigneContrat), sans les dates propres au contrat : aucune valeur proposée, hors la remise pour paiement d'avance et
// l'augmentation annuelle, préremplies par l'écran depuis les taux de la société (GET /api/devis/taux-abonnement). Seule une
// date de début s'y ajoute, facultative à la saisie (exigée à la signature pour un client particulier, jamais antérieure au jour
// de la signature). Le régime du client ne se saisit pas sur le devis : il se saisit à la conversion. Les prix et les totaux
// affichés viennent du serveur, qui fait foi.
// ---------------------------------------------------------------------------

// Ligne en cours de saisie : celle d'un contrat récurrent (sa base du prix et sa date de début ne sont ni affichées ni
// envoyées), avec l'identifiant de la ligne enregistrée du devis, ou null pour une ligne nouvelle.
export type LigneAbonnementDevisSaisie = LigneSaisie & { ligneId: string | null };
export type SaisieAbonnementDevis = {
  periodiciteFacturationMois: string; terme: TermeContrat | ''; tauxRemise: string; tauxAugmentation: string;
  engagement: 'SANS' | 'AVEC' | ''; dureeEngagementMois: string; reconductionTacite: 'OUI' | 'NON' | ''; dureeReconductionMois: string;
  preavisMois: string; dateDebutPrevue: string; lignes: LigneAbonnementDevisSaisie[];
};

type TotauxAbonnement = { totalHt: number; totalTva: number; totalTtc: number };
// Abonnement tel que GET /api/devis le rend : décimaux en nombres, date de début en ISO (minuit UTC), prix de chaque ligne et
// totaux par mois (avant remise) et par période calculés par le serveur.
export type LigneAbonnementDevisLue = {
  id: string; ordre: number; designation: string; nature: 'PRESTATION' | 'ARTICLE'; quantite: number; prixUnitaireHt: number;
  prixPeriodeHt: number | null; tauxTva: number; unite: string | null; reference: string | null;
  catalogueFamille: 'prestations' | 'articles' | 'equipements' | null; catalogueId: string | null;
  prixMensuelBase: number; prixPeriode: number; equivalentMensuel: number; remiseAffichee: number | null;
};
export type AbonnementDevisLu = {
  id: string; periodiciteFacturationMois: number; terme: TermeContrat; dureeEngagementMois: number | null; reconductionTacite: boolean | null;
  dureeReconductionMois: number | null; preavisMois: number; tauxRemise: number | null; tauxAugmentation: number; dateDebutPrevue: string | null;
  lignes: LigneAbonnementDevisLue[]; totaux: { mensuel: TotauxAbonnement; periode: TotauxAbonnement };
};

const ligneAbonnementVide = (): LigneAbonnementDevisSaisie => ({ ...ligneVide(), ligneId: null });

// Saisie d'un nouvel abonnement : tout est vide, avec une ligne vide (un abonnement porte au moins une ligne).
export const abonnementVide = (): SaisieAbonnementDevis => ({
  periodiciteFacturationMois: '', terme: '', tauxRemise: '', tauxAugmentation: '', engagement: '', dureeEngagementMois: '', reconductionTacite: '',
  dureeReconductionMois: '', preavisMois: '', dateDebutPrevue: '', lignes: [ligneAbonnementVide()],
});
export const nouvelleLigneAbonnement = ligneAbonnementVide;

// Contexte des lignes (remise et prix de la période) : celui d'un abonnement aux options en cours de saisie.
export const contexteLignesAbonnement = (s: Pick<SaisieAbonnementDevis, 'terme' | 'periodiciteFacturationMois' | 'tauxRemise'>): ContexteLigne => ({
  type: 'ABONNEMENT', terme: s.terme, periodiciteFacturationMois: s.periodiciteFacturationMois, tauxRemise: s.tauxRemise,
});
export const abonnementRemisable = (s: Pick<SaisieAbonnementDevis, 'terme' | 'periodiciteFacturationMois'>) =>
  contratRemisable({ type: 'ABONNEMENT', terme: s.terme, periodiciteFacturationMois: s.periodiciteFacturationMois });

// Modification d'un brouillon : l'abonnement enregistré remplit la saisie, nombres à virgule (sans séparateur des milliers),
// date au format JJ-MM-AAAA (jour lu dans l'ISO, sans fuseau), identifiant de chaque ligne et prix de période enregistré repris.
export function abonnementEnEdition(a: AbonnementDevisLu): SaisieAbonnementDevis {
  return {
    periodiciteFacturationMois: String(a.periodiciteFacturationMois), terme: a.terme, tauxRemise: valeurSaisie(a.tauxRemise),
    tauxAugmentation: valeurSaisie(a.tauxAugmentation), engagement: a.dureeEngagementMois === null ? 'SANS' : 'AVEC',
    dureeEngagementMois: a.dureeEngagementMois === null ? '' : String(a.dureeEngagementMois),
    reconductionTacite: a.reconductionTacite === null ? '' : a.reconductionTacite ? 'OUI' : 'NON',
    dureeReconductionMois: a.dureeReconductionMois === null ? '' : String(a.dureeReconductionMois),
    preavisMois: String(a.preavisMois), dateDebutPrevue: jourDe(a.dateDebutPrevue),
    lignes: a.lignes.map((l) => ({
      ...ligneVide(), designation: l.designation, nature: l.nature, quantite: valeurSaisie(l.quantite), prixUnitaireHt: valeurSaisie(l.prixUnitaireHt),
      periodePrix: 'MOIS', prixPeriodeHt: l.prixPeriodeHt === null ? null : valeurSaisie(l.prixPeriodeHt), tauxTva: valeurSaisie(l.tauxTva),
      unite: l.unite ?? '', catalogue: l.catalogueFamille && l.catalogueId ? { famille: l.catalogueFamille, id: l.catalogueId, reference: l.reference ?? '' } : null,
      ligneId: l.id,
    })),
  };
}

// Prix de la période d'une unité envoyé pour une ligne (corps et aperçu de l'écran, une seule règle) : sur un abonnement
// remisable, le prix d'une ligne enregistrée (`ligneId`) qui en porte un, même égal au prix prérempli (sinon le serveur la
// recréerait sans lui, et son montant changerait d'arrondi) ; sinon, seulement s'il a été changé (prixPeriodeAEnvoyer).
export function prixPeriodeEnvoyeDevis(l: Pick<LigneAbonnementDevisSaisie, 'prixUnitaireHt' | 'prixPeriodeHt' | 'ligneId'>, contexte: ContexteLigne): string | null {
  return contratRemisable(contexte) && l.ligneId !== null && l.prixPeriodeHt !== null && l.prixPeriodeHt.trim() ? l.prixPeriodeHt : prixPeriodeAEnvoyer(l, contexte);
}

// Ligne modifiée à l'écran : une ligne enregistrée garde son identifiant, donc sa copie du catalogue (le serveur la garde pour
// une ligne reprise par `ligneId`, comme une ligne à prix unique), tant qu'elle reste liée à la même fiche ; reprise d'une autre
// fiche, ou déliée, elle devient une ligne nouvelle (`ligneId` null), que le serveur copie de la fiche choisie, ou sans fiche.
const memeFiche = (a: LigneSaisie['catalogue'], b: LigneSaisie['catalogue']) => (a?.famille ?? null) === (b?.famille ?? null) && (a?.id ?? null) === (b?.id ?? null);
export function ligneAbonnementModifiee(ancienne: LigneAbonnementDevisSaisie, nouvelle: LigneSaisie): LigneAbonnementDevisSaisie {
  return { ...nouvelle, ligneId: memeFiche(ancienne.catalogue, nouvelle.catalogue) ? ancienne.ligneId : null };
}

// Corps de l'abonnement envoyé avec le devis (champ `abonnement` de POST et PATCH /api/devis). Les saisies partent telles
// que tapées (le serveur lit la virgule et dit ce qui manque). La remise n'a de sens que pour un abonnement remisable : vide ou
// hors de ce cas, null (aucune remise). L'augmentation part toujours. L'engagement non choisi laisse sa clé absente (le serveur
// le demande) ; sans engagement, null, sans reconduction. Une ligne ne porte ni date de début ni base du prix choisie (« par
// mois »), mais l'identifiant de sa ligne enregistrée ; son prix de la période part sur un abonnement remisable quand il a été
// changé (prixPeriodeAEnvoyer), ou quand la ligne enregistrée en portait un (sinon le serveur la recréerait sans lui).
export function corpsAbonnementDevis(s: SaisieAbonnementDevis): Record<string, unknown> {
  const remisable = abonnementRemisable(s);
  const corps: Record<string, unknown> = {
    periodiciteFacturationMois: s.periodiciteFacturationMois, terme: s.terme,
    tauxRemise: remisable && s.tauxRemise.trim() ? s.tauxRemise : null, tauxAugmentation: s.tauxAugmentation.trim(),
  };
  if (s.engagement === 'SANS') corps.dureeEngagementMois = null;
  else if (s.engagement === 'AVEC') {
    corps.dureeEngagementMois = s.dureeEngagementMois;
    if (s.reconductionTacite) corps.reconductionTacite = s.reconductionTacite === 'OUI';
    if (s.reconductionTacite === 'OUI') corps.dureeReconductionMois = s.dureeReconductionMois;
  }
  corps.preavisMois = s.preavisMois;
  corps.dateDebutPrevue = s.dateDebutPrevue.trim() ? s.dateDebutPrevue : null;
  const contexte = contexteLignesAbonnement(s);
  corps.lignes = s.lignes.map((l) => {
    const ligne: Record<string, unknown> = {
      designation: l.designation, nature: l.nature, quantite: l.quantite, prixUnitaireHt: l.prixUnitaireHt, periodePrix: 'MOIS', tauxTva: l.tauxTva,
      ligneId: l.ligneId,
    };
    const prixPeriode = prixPeriodeEnvoyeDevis(l, contexte);
    if (prixPeriode !== null) ligne.prixPeriodeHt = prixPeriode;
    if (l.unite.trim()) ligne.unite = l.unite;
    if (l.catalogue) { ligne.catalogueFamille = l.catalogue.famille; ligne.catalogueId = l.catalogue.id; }
    return ligne;
  });
  return corps;
}

// Résumé d'un abonnement dans la liste des devis : périodicité et terme, total d'une période entière (TTC, puis HT) tel que le
// serveur le calcule (règle d'une facture d'échéance), et la date de début si le devis l'annonce.
const ADJECTIFS_PERIODICITE: Record<number, string> = { 1: 'mensuel', 3: 'trimestriel', 6: 'semestriel', 12: 'annuel' };
const PAR_PERIODE: Record<number, string> = { 1: 'par mois', 3: 'par trimestre', 6: 'par semestre', 12: 'par an' };
const TERMES: Record<TermeContrat, string> = { A_ECHOIR: 'à échoir', ECHU: 'à terme échu' };
export function resumeAbonnementDevis(a: AbonnementDevisLu): string {
  const mois = a.periodiciteFacturationMois;
  const periodicite = ADJECTIFS_PERIODICITE[mois] ?? `de ${mois} mois`;
  const parPeriode = PAR_PERIODE[mois] ?? `par période de ${mois} mois`;
  const debut = a.dateDebutPrevue ? ` · début le ${jourDe(a.dateDebutPrevue)}` : '';
  return `Abonnement ${periodicite} ${TERMES[a.terme] ?? a.terme} : ${fmtMontantDocument(a.totaux.periode.totalTtc)} TTC ${parPeriode} (${fmtMontantDocument(a.totaux.periode.totalHt)} HT)${debut}`;
}

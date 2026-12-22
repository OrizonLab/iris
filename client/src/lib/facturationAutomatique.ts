import { jourDe } from './contratsRecurrents';
import { fmtMontantDocument } from './formats';
import { pluriel } from './generationVisites';

// ---------------------------------------------------------------------------
// Facturation automatique des contrats récurrents (lot K-2b, écrans de K-2a, #981). Réponses de Nelson du 22-12-2026 aux
// cartes du cadrage (#980) : « Préparer et émettre », « Le jour de la date prévue », « La date du jour de l'émission », « Tous
// les contrats récurrents », « Les lister, à facturer à la main ». Types de l'état rendu par
// GET /api/contrats-recurrents/facturation-automatique et textes de l'écran. Iris n'envoie rien : les textes disent
// « transmettre », par le canal exigé pour chaque client, et non « envoyer par courriel » (réserve R-981-5 de l'avis de
// l'expert-comptable sur #981).
// ---------------------------------------------------------------------------
export type PeriodeRefusee = { contratId: string; libelle: string; client: string; periodeDebut: string | null; motif: string };
export type ErreurPassage = { contratId: string | null; libelle: string | null; periodeDebut: string | null; message: string };
export type ExecutionFacturation = {
  id: string; jour: string; declenchement: 'AUTOMATIQUE' | 'MANUEL'; auteurNom: string; debut: string; fin: string | null;
  statut: 'EN_COURS' | 'REUSSIE' | 'ECHEC'; facturesEmises: number; periodesRefusees: PeriodeRefusee[]; erreurs: ErreurPassage[];
};
export type FactureATransmettre = {
  id: string; numero: string | null; dateEmission: string; client: { id: string; raisonSociale: string };
  contrat: { id: string; libelle: string } | null; totalTtc: number; enRetard: boolean;
};
export type PeriodeSansFacture = {
  contrat: { id: string; libelle: string; type: string }; client: { id: string; raisonSociale: string };
  periodeDebut: string; periodeFin: string; dateFacturationPrevue: string; statutFacturation: string; totalHt: number;
  avantActivation: boolean; repriseAutomatique: boolean;
};
export type EtatFacturationAutomatique = {
  aujourdhui: string; facturationAutomatiqueDepuis: string | null; minuteurActif: boolean; alerte: string | null;
  derniereExecution: ExecutionFacturation | null; derniereExecutionAutomatique: ExecutionFacturation | null;
  facturesAEnvoyer: FactureATransmettre[]; periodesSansFacture: PeriodeSansFacture[];
};

export const MESSAGE_LECTURE_IMPOSSIBLE = 'Lecture de l’état de la facturation automatique impossible.';

// Texte montré avant l'activation (N-2 de l'avis de l'expert-comptable sur #981) : l'activation émet aussitôt les factures
// des périodes prévues ce jour-là. Précisé après l'avis sur #984 (N-984-1, N-984-3, N-984-4) : la facture est émise par la
// société, le compte « Iris (automatique) » n'en est que l'auteur au journal ; les périodes d'avant l'activation restent à
// facturer à la main ; un passage du jour déjà fait (réactivation) reporte au passage suivant.
export const TEXTE_ACTIVATION = 'Une fois activée, Iris crée et émet la facture de chaque période dont la date prévue arrive à partir d’aujourd’hui : en général dans les 15 minutes pour celles du jour, puis chaque jour vers minuit, ou quand un passage est lancé ici. Le journal en donne pour auteur le compte « Iris (automatique) ». Les périodes prévues avant aujourd’hui restent à facturer à la main. Une facture émise ne se modifie plus : une erreur se corrige par un avoir et, au besoin, une nouvelle facture. Chaque facture se transmet au client le jour même, par le canal exigé pour ce client.';

// Note de la liste des factures à transmettre (R-984-1 de l'avis de l'expert-comptable sur #984, texte qu'il proposait) : seul
// un envoi par courriel s'enregistre aujourd'hui ; la remise notée à la main (réponse de Nelson du 22-12-2026 à Q-981-5,
// « Oui, date et canal ») viendra avec le lot suivant.
export const NOTE_TRANSMISSION = 'Seul un envoi par courriel enregistré depuis l’écran Factures retire aujourd’hui une facture de cette liste : ne l’utilisez que pour un client qui peut recevoir ses factures par courriel. Une transmission par un autre canal (plateforme agréée, Chorus Pro, courrier, remise en main propre) ne s’enregistre pas encore dans Iris.';

// Titre des périodes refusées du dernier passage : le passage suivant les reprend tant qu'elles restent dues (R-984-2 de l'avis
// de l'expert-comptable sur #984, N-7 de l'avis sur #981).
export const TITRE_PERIODES_REFUSEES = 'Périodes refusées : corrigez la cause ; Iris les reprend à chaque passage, ou facturez-les à la main';

export const bilanFacturation = (execution: Pick<ExecutionFacturation, 'facturesEmises' | 'periodesRefusees'>) =>
  `${pluriel(execution.facturesEmises, 'facture émise', 'factures émises')}, ${pluriel(execution.periodesRefusees.length, 'période refusée', 'périodes refusées')}`;

export const libelleDeclenchement = (execution: Pick<ExecutionFacturation, 'declenchement' | 'auteurNom'>) =>
  execution.declenchement === 'AUTOMATIQUE' ? 'automatique' : `lancé par ${execution.auteurNom}`;

// « Le JJ-MM-AAAA » d'une période refusée ou en erreur ; rien si la période n'est pas connue (échéancier hors limites).
export const periodeDe = (periodeDebut: string | null) => (periodeDebut ? `période du ${jourDe(periodeDebut)}` : '');

export const etatActivation = (depuis: string | null) => (depuis ? `Activée depuis le ${jourDe(depuis)}.` : 'Désactivée.');

// Montant d'une période due sans facture. Une période « Complément à facturer » a déjà une facture pour une partie de ses
// lignes : son total HT est celui de toute la période, et non le reste à facturer (N1 de l'audit des montants de #981) ; il
// n'est pas affiché ici, le complément se prépare depuis la fiche (choix par défaut d'affichage, à confirmer).
export function montantPeriode(periode: Pick<PeriodeSansFacture, 'statutFacturation' | 'totalHt'>): string {
  if (periode.statutFacturation === 'COMPLEMENT_A_FACTURER') return 'Complément : voir la fiche';
  return `${fmtMontantDocument(periode.totalHt)} HT`;
}

// Période refusée par le dernier passage (même contrat, même début de période).
export const refuseeAuDernierPassage = (periode: Pick<PeriodeSansFacture, 'contrat' | 'periodeDebut'>, derniere: Pick<ExecutionFacturation, 'periodesRefusees'> | null) =>
  !!derniere && derniere.periodesRefusees.some((r) => r.contratId === periode.contrat.id && r.periodeDebut === periode.periodeDebut);

// Suite d'une période due sans facture : le prochain passage la facture (réglage actif, prévue au plus tôt le jour
// d'activation, jamais facturée), sinon elle se facture à la main (C1, C3 et réponse « Les lister, à facturer à la main ») ;
// refusée au dernier passage, le passage suivant la reprend et la refuse tant que la cause demeure (R-984-2).
export const suitePeriode = (periode: Pick<PeriodeSansFacture, 'repriseAutomatique'>, refusee = false) =>
  (periode.repriseAutomatique
    ? (refusee ? 'Refusée au dernier passage : corrigez la cause ; Iris la reprend à chaque passage' : 'Facturée par Iris au prochain passage')
    : 'À facturer à la main');

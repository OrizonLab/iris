import { jourFrancais } from './dateFormatting';
import { libelleMois } from './commissions';
import { fmtMontantDocument, fmtPourcentage } from './formats';

// Plans commerciaux (lot (i) ; cadrage #1080). Libellés du fait générateur des commissions, réglage général (décision A5 du
// 16-10-2026, confirmée le 13-12-2026) : la commande, la fin des travaux ou la réception du paiement complet.
export const LIBELLES_FAIT_GENERATEUR: Record<string, string> = {
  COMMANDE: 'Commande',
  FIN_TRAVAUX: 'Fin des travaux',
  PAIEMENT_COMPLET: 'Paiement complet',
};

// Formes rendues par l'API des plans commerciaux (I-1a, #1081) : dates AAAA-MM-JJ, montants en nombres, taux en pourcentage.
export type Tranche = { plafond: number | string | null; taux: number | string };
export type VersionPlan = {
  id: string; dateEffet: string; planId?: string;
  baremeStandard: Tranche[]; baremeReduit: Tranche[];
  objectifCaMensuel: number; primeObjectifCa: number; objectifMargeMensuel: number; primeObjectifMarge: number; primeSuiviAdministratif: number;
  // Commissions sur contrats récurrents (sous-lot I-4a) : absentes d'une réponse antérieure, lues « Aucune ».
  recurrentAbonnementMode?: ModeRecurrent; recurrentAbonnementValeur?: number | null;
  recurrentLocationMode?: ModeRecurrent; recurrentLocationValeur?: number | null;
  // Case de la rétractation (sous-lot I-4b-1, carte C-5) : absente d'une réponse antérieure, lue décochée.
  retractationAnnuleCommission?: boolean;
};
export type PlanCommercial = { id: string; nom: string; actif: boolean; versions: VersionPlan[] };
export type AttributionPlan = { id: string; dateEffet: string; commercial: { id: string; name: string; actif: boolean }; plan: { id: string; nom: string } | null };
// `commercialObligatoireDevis` : pas de signature d'un devis sans commercial (sous-lot I-1c ; activé par défaut).
export type ReglagesCommissions = { faitGenerateur: string | null; jourCoupure: number | null; commercialObligatoireDevis: boolean };

// Commissions sur contrats récurrents d'une version (sous-lot I-4a ; cadrage d'I-4, version 2, #1080, commentaire 8185095911 ;
// réponse de Nelson du 27-12-2026 à Q-I-7, « Dans le plan, hors maintenance ») : un réglage pour l'abonnement (location de matériel
// en propre comprise), un pour la location financée ; « Aucune » par défaut. Valeur : taux en pourcentage des paiements prévus (en
// développé) ou pourcentage du montant mensuel (à la prise de commande ; 150 % = 1,5 mois).
export const MODES_RECURRENTS = ['AUCUNE', 'DEVELOPPE', 'PRISE_COMMANDE'] as const;
export type ModeRecurrent = typeof MODES_RECURRENTS[number];
export const LIBELLES_MODE_RECURRENT: Record<ModeRecurrent, string> = { AUCUNE: 'Aucune', DEVELOPPE: 'En développé', PRISE_COMMANDE: 'À la prise de commande' };
export const TYPES_RECURRENTS = [
  ['recurrentAbonnement', 'Abonnements (location de matériel en propre comprise)'],
  ['recurrentLocation', 'Locations financées'],
] as const;
export type TypeRecurrent = typeof TYPES_RECURRENTS[number][0];
// Textes de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5), repris mot pour mot : T16
// (en développé), T17 (à la prise de commande), T18 (commun aux deux modes). Ils suivent les réponses de Nelson du 30-12-2026 aux
// cartes C-1 et C-5 (#1080, commentaire 8213041674) et les lectures retenues du cadrage v2 (C-2 à C-4). T16 et T17 sont remplacés
// par T16 bis et T17 bis de l'avis sur #1134 (R-1134-1, option b : l'arrondi au centime du calcul est écrit dans le plan).
export const TEXTE_RECURRENT_DEVELOPPE = 'En développé : un pourcentage des paiements prévus sur l’engagement, calculés ainsi : prix de la période de chaque ligne en vigueur au début du contrat, tel que le contrat l’affiche (remise ou prix saisi compris), multiplié par le nombre de périodes de l’engagement, fraction comprise, et arrondi au centime ; location financée : loyer HT multiplié par le nombre de loyers, arrondi de même. L’augmentation annuelle et les lignes qui commencent après le début n’y entrent pas. Ce total peut différer de la somme des factures, qui coupent la première et la dernière période au prorata. Aucune commission sans engagement ni à la reconduction.';
export const TEXTE_RECURRENT_PRISE_COMMANDE = 'À la prise de commande : un nombre de mois du montant mensuel, soit le prix de la période des mêmes lignes, remise déduite, divisé par ses mois et arrondi au centime (location financée : loyer HT divisé par ses mois, arrondi de même). 1,5 mois vaut 150 % du montant mensuel. Possible sans engagement ; aucune commission à la reconduction.';
export const TEXTE_RECURRENT_COMMUN = 'La commission d’un contrat est due à sa signature, pour son montant entier, dans le mois de commission de cette date, quel que soit le fait générateur réglé pour les affaires. Elle s’ajoute au montant dû du mois, hors barème et hors objectifs. Une résiliation, avant ou après l’arrêté, ne la change pas : rien n’est repris. Ce réglage doit figurer dans le plan écrit remis au commercial.';
// Case de la rétractation (sous-lot I-4b-1 ; réponse de Nelson du 30-12-2026 à la carte C-5, « Selon une case du plan », #1080,
// commentaire 8213041674) : libellé repris de la carte ; aide de l'avis de l'expert-comptable sur #1134 (R-1134-2), mot pour mot.
export const LIBELLE_RETRACTATION = 'La rétractation du client annule la commission';
export const AIDE_RETRACTATION = 'À cocher seulement si le plan écrit, remis au commercial et accepté par lui, le prévoit. Décochée, une rétractation vaut résiliation : la commission du contrat reste due.';
export const retractationLisible = (coche: boolean | undefined): string => (coche ? 'oui' : 'non');
// Réglage lisible d'un type de contrat : « Aucune », « En développé : 5 % des paiements prévus » ou « À la prise de commande :
// 150 % du montant mensuel (1,5 mois) ».
export function reglageRecurrentLisible(mode: ModeRecurrent | undefined, valeur: number | null | undefined): string {
  if (!mode || mode === 'AUCUNE' || valeur === null || valeur === undefined) return LIBELLES_MODE_RECURRENT.AUCUNE;
  if (mode === 'DEVELOPPE') return `${LIBELLES_MODE_RECURRENT.DEVELOPPE} : ${fmtPourcentage(valeur, 2)} des paiements prévus`;
  const mois = (valeur / 100).toLocaleString('fr-FR', { maximumFractionDigits: 4 });
  return `${LIBELLES_MODE_RECURRENT.PRISE_COMMANDE} : ${fmtPourcentage(valeur, 2)} du montant mensuel (${mois} mois)`;
}

// Objectifs et primes d'une version, dans l'ordre des anciennes règles générales qu'ils reprennent (retirées de la base).
export const CHAMPS_MONTANTS_VERSION = [
  ['objectifCaMensuel', 'Objectif de CA mensuel'],
  ['primeObjectifCa', 'Prime brute si objectif CA atteint'],
  ['objectifMargeMensuel', 'Objectif de marge mensuel'],
  ['primeObjectifMarge', 'Prime brute si objectif marge atteint'],
  ['primeSuiviAdministratif', 'Prime brute de suivi administratif'],
] as const;
export type ChampMontantVersion = typeof CHAMPS_MONTANTS_VERSION[number][0];

// Textes des écrans (cadrage I-1b, version 2, sur #1080).
// Règle 14 du cadrage (avis de l'expert-comptable), étendue aux versions datées (choix par défaut, à confirmer).
export const MENTION_ATTRIBUTION = 'Attribuer un plan ne remplace pas l’accord écrit du salarié sur sa rémunération.';
export const MENTION_VERSION = 'Une nouvelle version change la rémunération des commerciaux qui ont ce plan : elle ne remplace pas leur accord écrit.';
// Réserve A de l'avis de l'expert-comptable du 27-12-2026 sur I-1a et I-1b : aide de la date d'effet, réécrite par le sous-lot I-3d
// depuis la réponse de Nelson à Q-I-20 (« Ceux du premier jour du mois ») ; l'ancien conseil (« évite de changer les objectifs et
// les primes d'un mois déjà commencé ») n'était plus vrai. Le plan et la version d'une affaire suivent le jour du plan (signature
// du devis, à défaut création du chantier ; Q-I-2), les objectifs ceux du premier jour du mois de commission (Q-I-20). Le
// formulaire d'attribution parle de plans, et non de versions (même avis). Textes de R-1118-1 de l'avis sur #1118 (mois de
// transition), avec « Ses barèmes valent » pour la version, qui en a deux (N7 du contrôle de cohérence de #1118), et, pour
// l'attribution, la règle de Q-I-17 (« Elle compte avec le plan en vigueur à son fait générateur » ; recommandation du même avis).
export const AIDE_DATE_EFFET_VERSION = 'Les objectifs et les primes d’un mois de commission sont ceux de la version en vigueur le premier jour de ce mois (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure ; après un changement du jour de coupure, le premier mois ouvert commence le lendemain du dernier jour arrêté) : une version datée en cours de mois ne les change qu’à partir du mois suivant. Ses barèmes valent pour les affaires dont le devis est signé (à défaut, le chantier créé) à partir de sa date.';
export const AIDE_DATE_EFFET_ATTRIBUTION = 'Les objectifs et les primes d’un mois de commission sont ceux du plan attribué le premier jour de ce mois (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure ; après un changement du jour de coupure, le premier mois ouvert commence le lendemain du dernier jour arrêté) : un plan attribué en cours de mois ne les change qu’à partir du mois suivant. Ses barèmes valent pour les affaires dont le devis est signé (à défaut, le chantier créé) à partir de sa date ; une affaire dont le devis est signé sans plan attribué suit le plan en vigueur à son fait générateur.';

// Réglages des commissions (sous-lot I-3d). Mention d'accord ajoutée aux alertes d'un changement, qui touche la base de tous les
// commerciaux (recommandation de l'avis de l'expert-comptable sur I-1a et I-1b).
export const MENTION_REGLAGES = 'Ce changement touche la rémunération de tous les commerciaux : il ne remplace pas leur accord écrit.';
// Alerte au changement du jour de coupure (réponse de Nelson du 27-12-2026 à Q-I-19, « Mois ajusté, objectifs entiers » : « Le
// mois va jusqu'à la nouvelle coupure ; une alerte le signale au changement »), avec la durée du premier mois ouvert (R-1102-4 (d)
// de l'avis de l'expert-comptable sur #1102, qui renvoie au § 4.2, V-2 : « L'alerte au changement doit donner la durée »). Ce mois va du lendemain du dernier
// jour arrêté au jour de coupure de la clé qui suit le dernier arrêté, ou au dernier jour de son mois sans coupure
// (bornesMoisOuvert, côté serveur) ; les mois arrêtés et ceux qui précèdent le premier arrêté gardent leurs dates figées.
export type DernierArrete = { mois: string; dernierJour: string } | null;
const deuxChiffres = (n: number): string => String(n).padStart(2, '0');
function cleSuivante(cle: string): string {
  const annee = Number(cle.slice(0, 4)), mois = Number(cle.slice(5, 7));
  return mois === 12 ? `${annee + 1}-01` : `${annee}-${deuxChiffres(mois + 1)}`;
}
export function premierMoisOuvert(dernier: { mois: string; dernierJour: string }, jourCoupure: number | null): { mois: string; premierJour: string; dernierJour: string; jours: number } {
  const mois = cleSuivante(dernier.mois);
  const finDuMois = new Date(Date.UTC(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)), 0)).getUTCDate();
  const premierJour = lendemain(dernier.dernierJour);
  const dernierJour = `${mois}-${deuxChiffres(jourCoupure ?? finDuMois)}`;
  const jours = Math.round((Date.parse(`${dernierJour}T00:00:00.000Z`) - Date.parse(`${premierJour}T00:00:00.000Z`)) / 86_400_000) + 1;
  return { mois, premierJour, dernierJour, jours };
}
export const ALERTE_COUPURE_SANS_ARRETE = 'Aucun mois n’est encore arrêté : tous les mois de commission suivront la nouvelle coupure.';
export function alerteChangementCoupure(dernier: DernierArrete, jourCoupure: number | null): string {
  if (!dernier) return ALERTE_COUPURE_SANS_ARRETE;
  const m = premierMoisOuvert(dernier, jourCoupure);
  return `Avec ce réglage, le premier mois ouvert, ${libelleMois(m.mois)}, ira du ${jourFrancais(m.premierJour)} au ${jourFrancais(m.dernierJour)}, soit ${m.jours} jour${m.jours > 1 ? 's' : ''} ; ses objectifs restent entiers. Les mois suivants suivront la nouvelle coupure ; les mois arrêtés, et ceux qui précèdent le premier arrêté, gardent leurs dates.`;
}

// Phrases à reprendre dans le plan écrit remis au commercial, montrées dans « Mon plan » et dans l'onglet des plans :
// - R-1106-2 (d) de l'avis de l'expert-comptable sur #1106, précisé par l'avis sur #1118 (« ce qui a déjà été versé » était ambigu :
//   les régularisations sont hors du complément) ; texte proposé, repris tel quel, apostrophes typographiques ;
// - base figée à l'arrêté (avis sur #1102, § 4.1 : « licite si le plan l'écrit » ; phrase de l'aide de l'arrêté).
export const TEXTE_COMMISSION_DU_MOIS = 'La commission d’un mois se calcule sur toutes les affaires dont le fait générateur tombe dans ce mois, y compris celles connues après son arrêté, pertes déduites ; celles-ci sont payées au premier mois ouvert par un complément égal à la différence, si elle est positive, entre ce calcul et les montants déjà arrêtés pour ce mois (arrêté et compléments antérieurs) ; les régularisations restent à part.';
export const TEXTE_BASE_FIGEE = 'La base de chaque affaire est prise au moment de l’arrêté : les avoirs et coûts saisis ensuite ne la changent plus.';

// Mois de commission lisible d'après le jour de coupure (règle 12 du corps de #1080 ; vide : mois civil). « Le lendemain » couvre
// la coupure au 28 après un février de 28 jours, où le mois commence le 1er (bornesMois, côté serveur).
export function moisDeCommissionLisible(jourCoupure: number | null): string {
  if (!jourCoupure) return 'mois civil, du 1er au dernier jour du mois';
  const jour = jourCoupure === 1 ? '1er' : String(jourCoupure);
  return `du lendemain du ${jour} du mois précédent au ${jour} du mois`;
}

// Nature de la base, et donc des plafonds des barèmes (réponses de Nelson à Q-I-5 : CA HT à la commande, marge sinon ; et à
// Q-I-18 : avoirs partiels seulement, déduits de l'une comme de l'autre, affaires.ts ; recommandation de l'avis sur #1118).
export function baseDesBaremes(faitGenerateur: string | null): string {
  if (!faitGenerateur) return 'marge du mois, ou CA HT du mois si le fait générateur est la commande, avoirs partiels déduits';
  return `${faitGenerateur === 'COMMANDE' ? 'CA HT du mois' : 'marge du mois'}, avoirs partiels déduits`;
}

// Lendemain d'un jour AAAA-MM-JJ : date d'effet proposée, et la plus proche admise (réponse de Nelson du 27-12-2026 à Q-I-15,
// « Non, au plus tôt le lendemain »).
export function lendemain(jour: string): string {
  const date = new Date(`${jour}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

// Alertes de la règle 2 au changement du fait générateur ; aucune au premier réglage. La base ne change de nature qu'en
// passant à la commande ou en la quittant (Q-I-5 : CA HT à la commande, marge sinon).
export function alertesFaitGenerateur(avant: string | null, apres: string | null): string[] {
  if (!avant || avant === apres) return [];
  const alertes = ['Ce changement vaut à partir du premier mois ouvert ; une affaire n’est comptée qu’une fois.'];
  if ((avant === 'COMMANDE') !== (apres === 'COMMANDE')) {
    alertes.push('La base des commissions change de nature (CA HT à la commande, marge sinon) : revoyez les plans.');
  }
  return alertes;
}

// Jour de coupure saisi : nombre de 1 à 28, null pour « vide » (mois civil), undefined pour une saisie que le serveur refusera.
export function jourCoupureSaisi(saisie: string): number | null | undefined {
  const t = saisie.trim();
  if (t === '') return null;
  if (!/^\d{1,2}$/.test(t)) return undefined;
  const n = Number(t);
  return n >= 1 && n <= 28 ? n : undefined;
}

// Alerte au changement du jour de coupure (Q-I-19), vide compris : passer du mois civil à une coupure, ou l'inverse, déplace aussi
// les bornes des mois. Aucune alerte pour une saisie invalide, que le serveur refuse.
export function alertesJourCoupure(avant: number | null, saisie: string, dernier: DernierArrete): string[] {
  const apres = jourCoupureSaisi(saisie);
  return apres === undefined || apres === avant ? [] : [alerteChangementCoupure(dernier, apres)];
}

// Alertes du formulaire des réglages : celles du fait générateur, puis celle du jour de coupure, puis la mention d'accord, une
// seule fois, dès qu'une alerte s'affiche ; aucune au premier réglage du fait générateur seul (règle 2), choix par défaut, à
// confirmer (règle 5 de la méthode).
export function alertesReglages(avant: ReglagesCommissions, faitGenerateur: string | null, saisieCoupure: string, dernier: DernierArrete): string[] {
  const alertes = [...alertesFaitGenerateur(avant.faitGenerateur, faitGenerateur), ...alertesJourCoupure(avant.jourCoupure, saisieCoupure, dernier)];
  return alertes.length ? [...alertes, MENTION_REGLAGES] : [];
}

// Élément en vigueur à un jour : le plus récent dont la date d'effet est passée ou du jour.
export function enVigueur<T extends { dateEffet: string }>(elements: T[], jour: string): T | null {
  let retenu: T | null = null;
  for (const e of elements) if (e.dateEffet <= jour && (!retenu || e.dateEffet > retenu.dateEffet)) retenu = e;
  return retenu;
}

export type EtatVersion = 'EN_VIGUEUR' | 'A_VENIR' | 'PASSEE';
export const LIBELLES_ETAT_VERSION: Record<EtatVersion, string> = { EN_VIGUEUR: 'En vigueur', A_VENIR: 'À venir', PASSEE: 'Passée' };
export function etatVersion(versions: VersionPlan[], version: VersionPlan, jour: string): EtatVersion {
  if (version.dateEffet > jour) return 'A_VENIR';
  return enVigueur(versions, jour)?.id === version.id ? 'EN_VIGUEUR' : 'PASSEE';
}

// Version reprise par une copie ou une nouvelle version : celle en vigueur, sinon la première à venir.
export function versionDeReference(versions: VersionPlan[], jour: string): VersionPlan | null {
  return enVigueur(versions, jour) ?? [...versions].sort((a, b) => a.dateEffet.localeCompare(b.dateEffet))[0] ?? null;
}

const nombre = (v: number | string | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
export const tauxLisible = (taux: number | string | null | undefined): string => {
  const n = nombre(taux);
  return n === null ? '—' : fmtPourcentage(n, 2);
};
export const montantLisible = (montant: number | string | null | undefined): string => {
  const n = nombre(montant);
  return n === null ? '—' : fmtMontantDocument(n);
};

// Barème progressif en clair, comme l'exemple du cadrage I-1b : « jusqu'à 10 000,00 € : 5 % ; de 10 000,00 € à 20 000,00 € :
// 6 % ; au-delà : 8 % ». Un plafond vide est « au-delà » de la tranche précédente, ou « sans plafond » s'il est seul.
export function baremeLisible(tranches: unknown): string {
  if (!Array.isArray(tranches) || tranches.length === 0) return 'aucune tranche';
  return tranches.map((t, i) => {
    const { plafond, taux } = (t ?? {}) as Tranche;
    const bas = i === 0 ? null : nombre((tranches[i - 1] as Tranche | undefined)?.plafond);
    const haut = nombre(plafond);
    const borne = haut === null
      ? (bas === null ? 'sans plafond' : 'au-delà')
      : (bas === null ? `jusqu’à ${montantLisible(haut)}` : `de ${montantLisible(bas)} à ${montantLisible(haut)}`);
    return `${borne} : ${tauxLisible(taux)}`;
  }).join(' ; ');
}

// « Mon plan » (GET /api/plans-commerciaux/mon-plan) : versions à venir qui vaudront pour le commercial, celles de son plan
// en vigueur jusqu'à son prochain changement, et celles du plan d'une attribution à venir pendant cette attribution (la
// version déjà en vigueur à sa date comprise, si elle est encore à venir aujourd'hui) ; les autres ne le concernent pas.
export type MonPlan = {
  jour: string;
  reglages?: { faitGenerateur: string | null; jourCoupure: number | null };
  attribution: { dateEffet: string; plan: { id: string; nom: string } | null } | null;
  version: VersionPlan | null;
  attributionsAVenir: { dateEffet: string; plan: { id: string; nom: string } | null }[];
  versionsAVenir: VersionPlan[];
};

export function versionsAVenirUtiles(donnees: MonPlan): VersionPlan[] {
  const periodes = [
    ...(donnees.attribution ? [{ debut: donnees.attribution.dateEffet, planId: donnees.attribution.plan?.id ?? null }] : []),
    ...donnees.attributionsAVenir.map((a) => ({ debut: a.dateEffet, planId: a.plan?.id ?? null })),
  ].sort((a, b) => a.debut.localeCompare(b.debut));
  return donnees.versionsAVenir.filter((v) => periodes.some((p, i) => {
    if (p.planId !== v.planId) return false;
    const fin = periodes[i + 1]?.debut;
    if (fin && v.dateEffet >= fin) return false;
    if (v.dateEffet >= p.debut) return true;
    // Version à venir déjà en vigueur au début d'une attribution à venir : la plus récente avant cette date.
    const avant = donnees.versionsAVenir.filter((w) => w.planId === p.planId && w.dateEffet <= p.debut);
    return avant.length > 0 && avant.reduce((m, w) => (w.dateEffet > m.dateEffet ? w : m)).id === v.id;
  }));
}

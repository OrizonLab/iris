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
};
export type PlanCommercial = { id: string; nom: string; actif: boolean; versions: VersionPlan[] };
export type AttributionPlan = { id: string; dateEffet: string; commercial: { id: string; name: string; actif: boolean }; plan: { id: string; nom: string } | null };
// `commercialObligatoireDevis` : pas de signature d'un devis sans commercial (sous-lot I-1c ; activé par défaut).
export type ReglagesCommissions = { faitGenerateur: string | null; jourCoupure: number | null; commercialObligatoireDevis: boolean };

// Objectifs et primes d'une version, dans l'ordre des règles générales qu'ils reprennent.
export const CHAMPS_MONTANTS_VERSION = [
  ['objectifCaMensuel', 'Objectif de CA mensuel'],
  ['primeObjectifCa', 'Prime si objectif CA atteint'],
  ['objectifMargeMensuel', 'Objectif de marge mensuel'],
  ['primeObjectifMarge', 'Prime si objectif marge atteint'],
  ['primeSuiviAdministratif', 'Prime de suivi administratif'],
] as const;
export type ChampMontantVersion = typeof CHAMPS_MONTANTS_VERSION[number][0];

// Textes des écrans (cadrage I-1b, version 2, sur #1080).
// Tant que le calcul selon les plans (I-2) n'existe pas, le serveur rend des commissions nulles : ce texte remplace
// « aucun plan commercial attribué », faux dès qu'un plan est attribué.
export const TEXTE_SANS_CALCUL = 'Aucune commission calculée pour l’instant : le calcul selon les plans commerciaux n’est pas encore disponible.';
// Règle 14 du cadrage (avis de l'expert-comptable), étendue aux versions datées (choix par défaut, à confirmer).
export const MENTION_ATTRIBUTION = 'Attribuer un plan ne remplace pas l’accord écrit du salarié sur sa rémunération.';
export const MENTION_VERSION = 'Une nouvelle version change la rémunération des commerciaux qui ont ce plan : elle ne remplace pas leur accord écrit.';
// Réserve A de l'avis de l'expert-comptable du 27-12-2026 sur I-1a et I-1b (texte de l'avis, repris tel quel ; sous-lot I-2a-1).
// L'avis le justifiait par les objectifs du dernier jour du mois ; Q-I-20 (objectifs du premier jour) a remplacé cette règle
// depuis : le texte est à revoir par le nouvel avis qui lèvera la réserve (#1084).
export const AIDE_DATE_EFFET = 'Une date au premier jour d’un mois de commission (le lendemain du jour de coupure, ou le 1er du mois sans jour de coupure) évite de changer les objectifs et les primes d’un mois déjà commencé.';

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

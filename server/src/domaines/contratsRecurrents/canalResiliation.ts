import { dateIsoStricte } from '../../commun/dates';
import { texteSansControle } from './metier';

// Canal de la résiliation d'un contrat récurrent (lot K-3b-3 ; report de N5 de l'audit de #1000 vers K-3b, issue #995) : moyen
// par lequel la société a reçu la résiliation du client, ou par lequel elle a envoyé la sienne. Liste fixe et obligatoire pour
// une résiliation nouvellement notée (question posée à Nelson le 24-12-2026, « Noter le canal de chaque résiliation dans une
// liste fixe et obligatoire ? », sans réponse à l'écriture du lot : option recommandée appliquée, choix par défaut, à
// confirmer). Aucun refus ni aucun avertissement selon le canal reçu du client (R-K3b3-3 de l'avis de l'expert-comptable sur le
// cadrage : la loi n'impose pas au consommateur un moyen de résilier). Date d'envoi facultative, sans effet sur aucun calcul
// (R-K3b3-4) ; quand la société résilie par un moyen qui ne prouve pas la réception, un avertissement le rappelle (R-K3b3-4).

export const CANAUX_RESILIATION = [
  'LETTRE_RECOMMANDEE', 'LETTRE_SIMPLE', 'COURRIEL', 'REMISE_EN_MAIN_PROPRE', 'ACTE_COMMISSAIRE_JUSTICE', 'RESILIATION_EN_LIGNE', 'AUTRE',
] as const;
export type CanalResiliation = typeof CANAUX_RESILIATION[number];

export const REFUS_CANAL_RESILIATION = 'Choisissez le canal de la résiliation : lettre recommandée, lettre simple, courriel, remise en main propre, acte de commissaire de justice, résiliation en ligne ou autre.';
export const REFUS_CANAL_PRECISION = 'Précisez le canal « autre » (3 à 100 caractères, sans caractère de contrôle).';
export const REFUS_CANAL_PRECISION_INATTENDUE = 'La précision du canal ne se donne que pour le canal « autre ».';
export const REFUS_DATE_ENVOI_RESILIATION = 'La date d’envoi de la résiliation doit être valide au format JJ-MM-AAAA (ou laissée vide).';
export const REFUS_ENVOI_APRES_RECEPTION = 'La date d’envoi de la résiliation ne peut pas suivre sa date de réception.';

// Moyens qui, à eux seuls, ne prouvent pas la date de réception par le client (choix par défaut, à confirmer : la lettre
// recommandée avec avis de réception, l'acte de commissaire de justice et la remise en main propre contre décharge la prouvent ;
// libellé de l'écran « Remise en main propre contre décharge », N-1029-2 de l'avis sur la PR #1029).
const CANAUX_SANS_PREUVE_DE_RECEPTION: readonly CanalResiliation[] = ['LETTRE_SIMPLE', 'COURRIEL', 'RESILIATION_EN_LIGNE', 'AUTRE'];
// Texte de R-1029-2 de l'avis de l'expert-comptable sur la PR #1029, mot pour mot (Iris compte le préavis depuis la réception ;
// la règle de droit reste à vérifier, V-1029-1).
export const AVERTISSEMENT_CANAL_SANS_PREUVE = 'La société résilie par un moyen qui ne prouve pas, à lui seul, la date à laquelle le client a reçu la résiliation ; or Iris compte le préavis depuis cette date. Gardez une preuve de la réception (accusé de réception, réponse du client).';

export type CanalSaisi = { canal: CanalResiliation; precision: string | null; dateEnvoi: string | null };

// Lecture du corps de la résiliation : { canal, canalPrecision?, dateEnvoi? }. Refus (400) en texte, ou la saisie.
export function lireCanalResiliation(body: Record<string, unknown>): { refus: string } | CanalSaisi {
  const canal = typeof body.canal === 'string' && (CANAUX_RESILIATION as readonly string[]).includes(body.canal) ? body.canal as CanalResiliation : null;
  if (!canal) return { refus: REFUS_CANAL_RESILIATION };
  const brute = body.canalPrecision;
  const vide = brute === undefined || brute === null || brute === '';
  let precision: string | null = null;
  if (canal === 'AUTRE') {
    precision = vide ? null : texteSansControle(brute, 3, 100);
    if (!precision) return { refus: REFUS_CANAL_PRECISION };
  } else if (!vide) {
    return { refus: REFUS_CANAL_PRECISION_INATTENDUE };
  }
  let dateEnvoi: string | null = null;
  if (body.dateEnvoi !== undefined && body.dateEnvoi !== null && body.dateEnvoi !== '') {
    dateEnvoi = dateIsoStricte(body.dateEnvoi)?.slice(0, 10) ?? null;
    if (!dateEnvoi) return { refus: REFUS_DATE_ENVOI_RESILIATION };
  }
  return { canal, precision, dateEnvoi };
}

export const avertissementCanal = (initiative: string, canal: CanalResiliation): string | null =>
  initiative === 'SOCIETE' && CANAUX_SANS_PREUVE_DE_RECEPTION.includes(canal) ? AVERTISSEMENT_CANAL_SANS_PREUVE : null;

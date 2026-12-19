// Bloc « Gel en cas de litige » de l'onglet « Journal » (lot C-b des durées de conservation ; RGPD art. 17, 3, e ; avis de
// l'expert-comptable du 18-12-2026 sur #953 : « un gel en cas de litige […], levé à la main ») : textes sortis du composant
// pour être testés sous tsx --test, sans import d'api.ts. Unité du gel : le client (réponse de Nelson du 19-12-2026,
// « Toutes les données d'un client »).
import { formatCompanyDateTime } from './dateFormatting';

export type GelConservation = { id: string; clientId: string; clientNom: string; motif: string; poseLe: string; poseParNom: string };

export const MOTIF_GEL_MAX = 500;
export const TITRE_GELS = 'Gel en cas de litige';
export const AIDE_GELS = 'Tant qu’un client est gelé, aucune de ses données n’est supprimée à l’échéance de sa durée de conservation : comptes rendus et leurs signatures, entrées du journal des chantiers et du journal des factures, envois. Seules les données rattachées aujourd’hui au client sont gelées : si une affaire a changé de client, gelez aussi l’autre client. À poser pour un litige précis, en cours ou prévisible, et à lever une fois le litige définitivement clos (plus aucun recours possible). Motif : une référence de dossier suffit, sans détail sur les personnes. Si le gel a été posé à la demande de la personne concernée, informez-la avant de le lever (RGPD art. 18, 3).';
export const LIBELLE_MOTIF_GEL = 'Motif du gel';
export const LIBELLE_CLIENTS_DESACTIVES = 'Chercher parmi les clients désactivés';
export const BOUTON_GELER = 'Geler';
export const BOUTON_LEVER = 'Lever';
// B8 du contrôle de cohérence du cadrage : la levée lance aussitôt la purge des données échues.
export const CONFIRMATION_LEVEE = 'Lever le gel supprime aussitôt, sans retour possible, les données de ce client dont la durée de conservation est échue, sauf celles qu’un autre gel retient.';
export const AUCUN_GEL = 'Aucun client n’est gelé.';

// « Posé le JJ-MM-AAAA par … », date au fuseau de la société.
export function texteGelPose(poseLe: string, poseParNom: string, fuseau: string): string {
  return `Posé le ${formatCompanyDateTime(poseLe, fuseau, { day: '2-digit', month: '2-digit', year: 'numeric' })} par ${poseParNom}`;
}

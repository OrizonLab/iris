// Bloc « Gel en cas de litige » de l'onglet « Journal » (lot C-b des durées de conservation ; RGPD art. 17, 3, e ; avis de
// l'expert-comptable du 18-12-2026 sur #953 : « un gel en cas de litige […], levé à la main ») : textes sortis du composant
// pour être testés sous tsx --test, sans import d'api.ts. Unité du gel : le client (choix par défaut, à confirmer par Nelson).
import { formatCompanyDateTime } from './dateFormatting';

export type GelConservation = { id: string; clientId: string; clientNom: string; motif: string; poseLe: string; poseParNom: string };

export const MOTIF_GEL_MAX = 500;
export const TITRE_GELS = 'Gel en cas de litige';
export const AIDE_GELS = 'Tant qu’un client est gelé, aucune de ses données n’est supprimée à l’échéance de sa durée de conservation : comptes rendus, entrées des journaux, envois. À poser pour un litige en cours ou prévisible, et à lever dès qu’il est clos.';
export const LIBELLE_MOTIF_GEL = 'Motif du gel';
export const LIBELLE_CLIENTS_DESACTIVES = 'Chercher parmi les clients désactivés';
export const BOUTON_GELER = 'Geler';
export const BOUTON_LEVER = 'Lever';
// B8 du contrôle de cohérence du cadrage : la levée lance aussitôt la purge des données échues.
export const CONFIRMATION_LEVEE = 'Lever le gel supprime aussitôt, sans retour possible, les données de ce client dont la durée de conservation est échue.';
export const AUCUN_GEL = 'Aucun client n’est gelé.';

// « Posé le JJ-MM-AAAA par … », date au fuseau de la société.
export function texteGelPose(poseLe: string, poseParNom: string, fuseau: string): string {
  return `Posé le ${formatCompanyDateTime(poseLe, fuseau, { day: '2-digit', month: '2-digit', year: 'numeric' })} par ${poseParNom}`;
}

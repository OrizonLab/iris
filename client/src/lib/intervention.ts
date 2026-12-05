import { jourFrancais, jourSemaineFrancais } from './dateFormatting';

// Coordonnées d'une intervention pour s'y rendre (lot pilote 3b-4) : adresse du site, à défaut celle
// de l'affaire ; téléphone du contact ; créneau planifié (choix par défaut de #253, à confirmer).

export type SiteIntervention = { nom?: string | null; adresse?: string | null; complementAdresse?: string | null; codePostal?: string | null; ville?: string | null };
export type ContactIntervention = { prenom?: string | null; nom: string; telephone?: string | null };
export type Planification = { dateDebut: string; dateFin: string; creneau: string; heureDebut?: string | null; heureFin?: string | null };

const nettoyer = (texte?: string | null) => (texte ?? '').trim();

export function adresseIntervention(intervention: { site?: SiteIntervention | null; chantier?: { adresse?: string | null } | null }): string | null {
  const site = intervention.site;
  if (site && nettoyer(site.adresse)) {
    const commune = [nettoyer(site.codePostal), nettoyer(site.ville)].filter(Boolean).join(' ');
    return [nettoyer(site.adresse), nettoyer(site.complementAdresse), commune].filter(Boolean).join(', ');
  }
  return nettoyer(intervention.chantier?.adresse) || null;
}

// Intervention d'une affaire annulée (réponse 4 de Nelson du 05-12-2026 et précisions du même jour) : son affaire
// (chantier) est au statut ANNULE. Elle ne se planifie, ne se démarre ni ne se termine plus, et ne reçoit plus ni compte
// rendu, ni signature, ni heures, ni matériel, ni marque « à suivre », ni envoi ; seule son annulation reste possible,
// sauf terminée (aucune action). L'écran n'offre donc plus ces actions ; le serveur les refuse de toute façon (409).
export function noteAffaireAnnulee(statut: string): string {
  return statut === 'TERMINEE'
    ? 'L’affaire de cette intervention est annulée : elle ne reçoit plus ni compte rendu, ni signature, ni heures, ni matériel, ni marque « à suivre », ni envoi.'
    : 'L’affaire de cette intervention est annulée : elle ne se planifie, ne se démarre ni ne se termine plus, et ne reçoit plus ni compte rendu, ni signature, ni heures, ni matériel. Seule son annulation reste possible.';
}

export function interventionDAffaireAnnulee(intervention: { chantier?: { statut?: string | null } | null }): boolean {
  return intervention.chantier?.statut === 'ANNULE';
}

// Actions de statut offertes : pour une intervention d'une affaire annulée, la seule annulation.
export function actionsDeStatut<T extends { statut: string }>(actions: T[], affaireAnnulee: boolean): T[] {
  return affaireAnnulee ? actions.filter((action) => action.statut === 'ANNULEE') : actions;
}

export function nomContact(contact: ContactIntervention): string {
  return [nettoyer(contact.prenom), nettoyer(contact.nom)].filter(Boolean).join(' ');
}

// Lien d'appel : le téléphone du contact est un texte libre. Seul son premier numéro (chiffres, espaces,
// points, tirets, parenthèses, « + » initial, même suivi d'un espace ou d'une parenthèse) passe dans le lien,
// réduit à ses chiffres : un second numéro ou un poste écrit après ne s'y ajoute pas. Le « (0) » d'un numéro
// international (+33 (0)6…) ne se compose pas. Hors de 3 à 15 chiffres (E.164), aucun lien n'est proposé.
export function lienTelephone(telephone?: string | null): string | null {
  const numero = /\+?[\s(]*\d[\d\s.()-]*/.exec(nettoyer(telephone))?.[0] ?? '';
  const international = numero.startsWith('+');
  const chiffres = (international ? numero.replace(/\(0\)/g, '') : numero).replace(/\D/g, '');
  if (chiffres.length < 3 || chiffres.length > 15) return null;
  return `tel:${international ? '+' : ''}${chiffres}`;
}

export function libelleCreneau(planification: Planification): string {
  if (planification.creneau === 'MATIN') return 'Matin';
  if (planification.creneau === 'APRES_MIDI') return 'Après-midi';
  if (planification.creneau === 'HEURES' && planification.heureDebut && planification.heureFin) return `${planification.heureDebut}–${planification.heureFin}`;
  return 'Journée';
}

// Jours planifiés, en dates-seules : « mar. 20-10-2026 », ou « du 20-10-2026 au 22-10-2026 ».
export function joursPlanifies(planification: Planification): string {
  const debut = planification.dateDebut.slice(0, 10);
  const fin = planification.dateFin.slice(0, 10);
  return debut === fin ? jourSemaineFrancais(debut) : `du ${jourFrancais(debut)} au ${jourFrancais(fin)}`;
}

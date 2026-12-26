// ---------------------------------------------------------------------------
// Horaires et calendrier de la société au planning (lot J-1 ; réponses de Nelson du 26-12-2026 à Q-J-4, « Non » : « Les
// horaires servent au planning : heures proposées, jours non ouvrés et fériés grisés. », et à Q-986-1, « Oui, tel quel »).
// Lus par GET /api/planning/calendrier (server/src/domaines/planning/routes.ts) ; réglés par l'administration
// (Administration → Calendrier). Sans horaires (installation), les heures proposées restent celles d'avant le lot.
// ---------------------------------------------------------------------------
export type Plage = { debut: string; fin: string };
export type Horaires = { matin: Plage | null; apresMidi: Plage | null };
export type JourCalendrier = { jour: string; ouvre: boolean; ferie: string | null };
export type CalendrierPlanning = { horaires: Horaires; jours: JourCalendrier[] };

export const HORAIRES_VIDES: Horaires = { matin: null, apresMidi: null };
// Valeurs d'avant le lot (règle permanente 1) : heure de début du placement d'une intervention, plage des heures précises.
export const HEURE_PLACEMENT_SANS_HORAIRES = '09:00';
export const PLAGE_HEURES_SANS_HORAIRES: Plage = { debut: '08:00', fin: '12:00' };

export const heurePlacementProposee = (horaires: Horaires) => horaires.matin?.debut ?? HEURE_PLACEMENT_SANS_HORAIRES;
export const plageHeuresProposee = (horaires: Horaires): Plage => horaires.matin ?? PLAGE_HEURES_SANS_HORAIRES;
export const libellePlage = (plage: Plage) => `${plage.debut} à ${plage.fin}`;

// Libellé d'un créneau du formulaire d'affectation : « Matin (08:00 à 12:00) » quand la société a réglé ses horaires.
export function libelleCreneauHoraires(creneau: string, libelle: string, horaires: Horaires): string {
  const plage = creneau === 'MATIN' ? horaires.matin : creneau === 'APRES_MIDI' ? horaires.apresMidi : null;
  return plage ? `${libelle} (${libellePlage(plage)})` : libelle;
}

// Résumé des horaires (Administration → Calendrier).
export function libelleHoraires(horaires: Horaires): string {
  if (!horaires.matin && !horaires.apresMidi) return 'Aucun horaire réglé : le planning propose 09:00 pour placer une intervention et 08:00 à 12:00 pour des heures précises.';
  const parties = [horaires.matin && `matin de ${libellePlage(horaires.matin)}`, horaires.apresMidi && `après-midi de ${libellePlage(horaires.apresMidi)}`].filter(Boolean);
  return `Horaires de la société : ${parties.join(', ')}.`;
}

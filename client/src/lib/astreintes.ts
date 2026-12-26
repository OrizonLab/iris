import { formatCompanyDateTime, jourCivilEntrepriseIso } from './dateFormatting';

// ---------------------------------------------------------------------------
// Astreintes (lot J-2 ; écrans du lot J-2b). Une astreinte est une période d'un seul tenant, d'une relève à la suivante (fin
// exclue), tenue par un seul technicien, proposée par Iris puis publiée par l'encadrement du planning. Un remplacement en cours de
// période (réponse de Nelson du 26-12-2026, « Couper la période au remplacement ») coupe l'astreinte : le premier technicien garde
// la période jusqu'à l'instant choisi, le remplaçant prend la suite (astreinte marquée « remplacement »). Instants affichés dans le
// fuseau de la société, au format JJ-MM-AAAA HH:MM.
// ---------------------------------------------------------------------------

export type Astreinte = { id: string; debut: string; fin: string; publiee: boolean; remplacement: boolean; intervenant: { id: string; nom: string } };
/** Astreinte du partage public du planning : période et nom du technicien seulement. */
export type AstreintePublique = { debut: string; fin: string; intervenant: { nom: string } };
export type Releve = { jour: number; heure: string };

/** Jours de la semaine, 1 = lundi … 7 = dimanche (relève). */
export const JOURS_RELEVE: Array<{ jour: number; nom: string }> = [
  { jour: 1, nom: 'lundi' }, { jour: 2, nom: 'mardi' }, { jour: 3, nom: 'mercredi' }, { jour: 4, nom: 'jeudi' },
  { jour: 5, nom: 'vendredi' }, { jour: 6, nom: 'samedi' }, { jour: 7, nom: 'dimanche' },
];

/** Nombre de semaines d'une proposition (borne du serveur). */
export const MAX_SEMAINES_PROPOSITION = 13;

/** Instant au format JJ-MM-AAAA HH:MM dans le fuseau de la société. */
export function dateHeureAstreinte(instant: string | Date, fuseau: string): string {
  return formatCompanyDateTime(instant, fuseau, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/\s+/, ' ');
}

/** Période d'une astreinte : « du JJ-MM-AAAA HH:MM au JJ-MM-AAAA HH:MM ». */
export function periodeAstreinte(a: { debut: string; fin: string }, fuseau: string): string {
  return `du ${dateHeureAstreinte(a.debut, fuseau)} au ${dateHeureAstreinte(a.fin, fuseau)}`;
}

/** État affiché : publiée ou proposée, et en cours ou finie (une astreinte finie sans publication le dit). */
export function etatAstreinte(a: { debut: string; fin: string; publiee: boolean }, maintenant: Date = new Date()): string {
  const t = maintenant.getTime();
  if (new Date(a.fin).getTime() <= t) return a.publiee ? 'Finie' : 'Finie, jamais publiée';
  if (new Date(a.debut).getTime() <= t) return a.publiee ? 'Publiée, en cours' : 'Proposée, en cours';
  return a.publiee ? 'Publiée' : 'Proposée';
}

export const astreinteFinie = (a: { fin: string }, maintenant: Date = new Date()) => new Date(a.fin).getTime() <= maintenant.getTime();
export const astreinteCommencee = (a: { debut: string }, maintenant: Date = new Date()) => new Date(a.debut).getTime() <= maintenant.getTime();

/** Texte de la relève réglée, ou de son absence. */
export function libelleReleve(releve: Releve | null): string {
  if (!releve) return 'Relève non réglée : l’administration règle son jour et son heure dans Administration → Calendrier. Iris ne propose aucun roulement sans elle.';
  const jour = JOURS_RELEVE.find((j) => j.jour === releve.jour)?.nom ?? '';
  return `Relève chaque ${jour} à ${releve.heure}.`;
}

/** Une astreinte chevauche-t-elle les jours civils [premier, dernier] (AAAA-MM-JJ, fuseau de la société) ? Fin exclue. */
export function chevaucheJours(a: { debut: string; fin: string }, premier: string, dernier: string, fuseau: string): boolean {
  const jourDebut = jourCivilEntrepriseIso(fuseau, new Date(a.debut));
  const jourFin = jourCivilEntrepriseIso(fuseau, new Date(new Date(a.fin).getTime() - 1));
  return jourDebut <= dernier && jourFin >= premier;
}

/**
 * Mention à côté d'un technicien choisi pour une affectation ou une intervention : « d’astreinte » s'il tient une astreinte
 * publiée qui chevauche ces jours, « d’astreinte, proposée » s'il n'en tient qu'une proposée, sinon rien.
 */
export function mentionAstreinte(intervenantId: string, astreintes: Astreinte[], premier: string, dernier: string, fuseau: string): string {
  const siennes = astreintes.filter((a) => a.intervenant.id === intervenantId && chevaucheJours(a, premier, dernier, fuseau));
  if (siennes.some((a) => a.publiee)) return 'd’astreinte';
  return siennes.length ? 'd’astreinte, proposée' : '';
}

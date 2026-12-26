import type { Prisma } from '@prisma/client';

// --- Horaires de la société (lot J-1) ---
// Réponse de Nelson du 26-12-2026 (13:29:02 UTC) à la carte Q-J-4, « Faut-il distinguer les heures de nuit, de week-end et
// fériées ? » : « Non » (conséquence affichée : « Les horaires servent au planning : heures proposées, jours non ouvrés et fériés
// grisés. »). Deux plages, le matin et l'après-midi, chacune facultative (début et fin, HH:MM), réglées par l'administration
// (PUT /api/parametres, journal des paramètres et des droits) ; vides à l'installation, ce qui garde le comportement d'avant le
// lot (règle permanente 1 : 09:00 proposé au placement d'une intervention, 08:00 à 12:00 pour des heures précises, matin et
// après-midi sans horaires). Elles ne servent qu'à proposer des heures au planning : elles ne refusent aucune affectation, ne
// typent aucune heure saisie et ne touchent aucun coût (Q-J-4 « Non »). Contrôles en base : Parametres_horaires_check
// (migration 20261226160000_horaires_societe).
export type Plage = { debut: string; fin: string };
export type Horaires = { matin: Plage | null; apresMidi: Plage | null };
export type ColonnesHoraires = {
  horaireMatinDebut: string | null; horaireMatinFin: string | null; horaireApresMidiDebut: string | null; horaireApresMidiFin: string | null;
};

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const REFUS_HORAIRES_FORME = 'Les horaires se saisissent au format HH:MM, de 00:00 à 23:59, ou restent vides.';
export const REFUS_HORAIRES_PLAGE = 'Une plage se saisit avec son heure de début et son heure de fin, la fin après le début, ou reste vide.';
export const REFUS_HORAIRES_ORDRE = 'Le matin finit au plus tard quand l’après-midi commence.';

const plage = (debut: string | null, fin: string | null): Plage | null => (debut && fin ? { debut, fin } : null);
export function horairesDe(colonnes: Partial<ColonnesHoraires> | null | undefined): Horaires {
  return {
    matin: plage(colonnes?.horaireMatinDebut ?? null, colonnes?.horaireMatinFin ?? null),
    apresMidi: plage(colonnes?.horaireApresMidiDebut ?? null, colonnes?.horaireApresMidiFin ?? null),
  };
}

export async function lireHoraires(db: Pick<Prisma.TransactionClient, 'parametres'>): Promise<Horaires> {
  const p = await db.parametres.findUnique({
    where: { id: 'singleton' },
    select: { horaireMatinDebut: true, horaireMatinFin: true, horaireApresMidiDebut: true, horaireApresMidiFin: true },
  });
  return horairesDe(p);
}

// Saisie (PUT /api/parametres, champ `horaires`) : les deux plages ensemble, { matin: { debut, fin } | null, apresMidi: … }.
// Rend les quatre colonnes, ou le texte du refus.
const vide = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
function lirePlage(valeur: unknown): { debut: string | null; fin: string | null } | string {
  if (vide(valeur)) return { debut: null, fin: null };
  if (typeof valeur !== 'object' || Array.isArray(valeur)) return REFUS_HORAIRES_FORME;
  const { debut, fin } = valeur as Record<string, unknown>;
  if (vide(debut) && vide(fin)) return { debut: null, fin: null };
  if (vide(debut) || vide(fin)) return REFUS_HORAIRES_PLAGE;
  if (typeof debut !== 'string' || typeof fin !== 'string' || !HEURE.test(debut.trim()) || !HEURE.test(fin.trim())) return REFUS_HORAIRES_FORME;
  if (fin.trim() <= debut.trim()) return REFUS_HORAIRES_PLAGE;
  return { debut: debut.trim(), fin: fin.trim() };
}
export function lireSaisieHoraires(valeur: unknown): ColonnesHoraires | string {
  if (typeof valeur !== 'object' || valeur === null || Array.isArray(valeur)) return REFUS_HORAIRES_FORME;
  const { matin, apresMidi } = valeur as Record<string, unknown>;
  const m = lirePlage(matin);
  if (typeof m === 'string') return m;
  const a = lirePlage(apresMidi);
  if (typeof a === 'string') return a;
  if (m.fin && a.debut && m.fin > a.debut) return REFUS_HORAIRES_ORDRE;
  return { horaireMatinDebut: m.debut, horaireMatinFin: m.fin, horaireApresMidiDebut: a.debut, horaireApresMidiFin: a.fin };
}

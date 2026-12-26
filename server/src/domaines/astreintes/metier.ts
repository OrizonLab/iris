import type express from 'express';
import { type AuthRequest } from '../../http/auth';
import { isSuperAdminRole } from '../../droits/roles';
import { ajouterJoursCivils, dateIsoStricte, debutJourCivilEntreprise, jourCivilEntreprise } from '../../commun/dates';
import { getParametres } from '../parametres/metier';

// ---------------------------------------------------------------------------
// Astreintes (lot J-2). Réponses de Nelson du 26-12-2026 aux cartes du cadrage (#1065), avec la conséquence affichée par chaque
// option (texte de Claude Code) :
// - Q-J-1 « Tableau et roulement » : « Iris montre qui est d'astreinte et quand, et propose le roulement. Ni relevé ni montant. » ;
// - Q-J-6 « Un seul » : « Une seule liste de roulement ; Iris refuse un second technicien sur la même période. » ;
// - Q-J-2 « Une semaine » : « Soirs, nuits et week-end ; la relève se fait au jour et à l'heure que vous réglez. » ;
// - Q-J-3 « Iris propose, vous validez » : « Iris suit l'ordre de la liste pour les semaines à venir ; vous ajustez et échangez
//   avant de publier. » ;
// - Q-J-5 « Non, coupée à minuit » : « Comme aujourd'hui. Les astreintes, elles, couvrent la nuit dans tous les cas. »
// Une astreinte est une période d'un seul tenant, d'une relève à la suivante (instants dans le fuseau de la société), qui ne
// suit pas la règle du planning qui coupe une affectation à minuit (B-29). Le module est activé par le super administrateur
// (PUT /api/modules), la relève réglée par l'administration (PUT /api/parametres) ; le tableau et la liste du roulement
// suivent la garde d'écriture du planning (choix par défaut du cadrage, à confirmer, règle 5).
// Lot J-2b : réponse de Nelson du 26-12-2026 (20:44:12 UTC) à la carte « Remplacer un technicien d'astreinte en cours de semaine :
// que garde le tableau ? » : « Couper la période au remplacement » (conséquence affichée, texte de Claude Code : « Vous choisissez
// le jour et l'heure du remplacement : le premier technicien garde sa part, le remplaçant prend la suite. Le tableau dit qui a
// vraiment été d'astreinte. »). Changer le technicien de toute une astreinte commencée reste possible, comme correction d'une
// erreur de saisie (choix par défaut, à confirmer).
// ---------------------------------------------------------------------------

export const REFUS_ASTREINTES_DESACTIVEES = 'Le module Astreintes est désactivé : le super administrateur l’active dans Administration.';
export const REFUS_RELEVE_ABSENTE = 'La relève des astreintes n’est pas réglée : l’administration règle son jour et son heure (Administration → Calendrier) ; Iris ne propose aucun roulement sans elle.';
export const REFUS_ROULEMENT_VIDE = 'La liste du roulement est vide : ajoutez-y les techniciens d’astreinte, dans l’ordre du roulement.';
export const REFUS_ROULEMENT_FORME = 'La liste du roulement se saisit comme une liste de fiches intervenants, chacune une seule fois.';
export const REFUS_ROULEMENT_INCONNU = 'Une fiche intervenant de la liste du roulement est introuvable.';
export const REFUS_SEMAINES = 'Le nombre de semaines à proposer est un entier de 1 à 13.';
export const REFUS_ASTREINTE_FINIE = 'Une astreinte finie ne se modifie ni ne se supprime : elle reste au tableau comme trace de ce qui a été assuré.';
export const REFUS_ASTREINTE_PUBLIEE_SUPPRESSION = 'Une astreinte publiée ne se supprime pas : changez son technicien si besoin.';
export const REFUS_SUPPRESSION_DERNIERE = 'Seule la dernière astreinte du tableau se supprime : au milieu, changez son technicien, pour ne laisser aucune période sans astreinte.';
export const REFUS_REMPLACEMENT_FORME = 'Le remplacement se saisit par un jour (JJ-MM-AAAA), une heure (HH:MM) et la fiche intervenant du remplaçant.';
export const REFUS_REMPLACEMENT_INSTANT = 'Le jour et l’heure du remplacement tombent pendant l’astreinte, après son début et avant sa fin. Avant son début, changez simplement son technicien.';
export const REFUS_REMPLACEMENT_MEME = 'Le remplaçant est un autre technicien que celui de l’astreinte.';
export const REFUS_SUITE_REMPLACEMENT = 'Une astreinte raccourcie est suivie de l’astreinte du remplaçant jusqu’à son ancienne fin.';
export const REFUS_INTERVENANT_ASTREINTE = 'Choisissez une fiche intervenant existante pour cette astreinte.';
export const REFUS_ECHANGE = 'Un échange porte sur deux astreintes différentes, ni l’une ni l’autre finie.';
export const REFUS_CHEVAUCHEMENT = 'Cette période chevauche une autre astreinte : un seul technicien est d’astreinte à la fois.';
export const REFUS_RELEVE_FORME = 'La relève des astreintes se règle par un jour de la semaine (1 = lundi … 7 = dimanche) et une heure au format HH:MM, ou reste vide.';
export const REFUS_PLAGE_ASTREINTES = 'Plage de dates invalide (start et end requis, au format JJ-MM-AAAA ou AAAA-MM-JJ, la fin après le début).';

// Bornes techniques, et non règles de la société : nombre de semaines d'une proposition (un trimestre) et longueur d'une
// lecture du tableau (environ trois mois).
export const MAX_SEMAINES_PROPOSITION = 13;
export const MAX_JOURS_LECTURE_ASTREINTES = 92;

export type Releve = { jour: number; heure: string };
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

// Garde du module, après celle du planning (une astreinte se lit au planning) : le super administrateur y accède toujours,
// pour le préparer pendant la désactivation, comme le planning ; désactivé, rien n'est supprimé.
export const requireAstreintesActives: express.RequestHandler = async (req, res, next) => {
  try {
    if (isSuperAdminRole((req as AuthRequest).user?.role)) return next();
    const { astreintesActives } = await getParametres();
    if (!astreintesActives) {
      res.status(403).json({ code: 'ASTREINTES_DESACTIVEES', error: REFUS_ASTREINTES_DESACTIVEES });
      return;
    }
    next();
  } catch {
    res.status(500).json({ error: 'Vérification du module Astreintes impossible.' });
  }
};

export function releveDe(p: { releveAstreinteJour: number | null; releveAstreinteHeure: string | null }): Releve | null {
  return p.releveAstreinteJour && p.releveAstreinteHeure ? { jour: p.releveAstreinteJour, heure: p.releveAstreinteHeure } : null;
}

// Saisie de la relève (PUT /api/parametres, champ `releveAstreinte`) : { jour, heure } ou null (vide). Rend les deux colonnes,
// ou le texte du refus.
export function lireSaisieReleve(valeur: unknown): { releveAstreinteJour: number | null; releveAstreinteHeure: string | null } | string {
  if (valeur === null) return { releveAstreinteJour: null, releveAstreinteHeure: null };
  if (typeof valeur !== 'object' || Array.isArray(valeur)) return REFUS_RELEVE_FORME;
  const { jour, heure } = valeur as Record<string, unknown>;
  if (!Number.isInteger(jour) || (jour as number) < 1 || (jour as number) > 7) return REFUS_RELEVE_FORME;
  if (typeof heure !== 'string' || !HEURE.test(heure.trim())) return REFUS_RELEVE_FORME;
  return { releveAstreinteJour: jour as number, releveAstreinteHeure: heure.trim() };
}

// Saisie d'un remplacement (POST /api/astreintes/:id/remplacement) : { jour, heure, intervenantId }, le jour au format JJ-MM-AAAA
// ou AAAA-MM-JJ et l'heure HH:MM dans le fuseau de la société. Rend l'instant et la fiche, ou le texte du refus.
export function lireSaisieRemplacement(corps: unknown, fuseauHoraire: string): { instant: Date; intervenantId: string } | string {
  if (!corps || typeof corps !== 'object' || Array.isArray(corps)) return REFUS_REMPLACEMENT_FORME;
  const { jour, heure, intervenantId } = corps as Record<string, unknown>;
  const jourIsoSaisi = dateIsoStricte(jour)?.slice(0, 10);
  if (!jourIsoSaisi || typeof jour !== 'string' || jour.trim().length > 10) return REFUS_REMPLACEMENT_FORME;
  if (typeof heure !== 'string' || !HEURE.test(heure.trim())) return REFUS_REMPLACEMENT_FORME;
  if (typeof intervenantId !== 'string' || !intervenantId) return REFUS_REMPLACEMENT_FORME;
  return { instant: instantEntreprise(jourIsoSaisi, heure.trim(), fuseauHoraire), intervenantId };
}

// Instant d'une heure HH:MM d'un jour civil dans le fuseau de la société (même méthode que debutJourCivilEntreprise : deux
// itérations, sans dépendre du fuseau de la machine). Une heure qui n'existe pas (passage à l'heure d'été) tombe une heure
// plus tard ; une heure qui existe deux fois (retour à l'heure d'hiver) prend l'une des deux.
export function instantEntreprise(jour: string, heure: string, fuseauHoraire: string): Date {
  const [annee, mois, numeroJour] = jour.split('-').map(Number);
  const [h, m] = heure.split(':').map(Number);
  const cible = Date.UTC(annee, mois - 1, numeroJour, h, m);
  let instant = new Date(cible);
  for (let i = 0; i < 2; i++) {
    const parties = new Intl.DateTimeFormat('en-CA', {
      timeZone: fuseauHoraire, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(instant);
    const valeur = (type: Intl.DateTimeFormatPartTypes) => Number(parties.find((partie) => partie.type === type)?.value);
    const lu = Date.UTC(valeur('year'), valeur('month') - 1, valeur('day'), valeur('hour'), valeur('minute'));
    instant = new Date(instant.getTime() + cible - lu);
  }
  return instant;
}

// Jour ISO (1 = lundi … 7 = dimanche) d'un jour civil AAAA-MM-JJ.
const jourIso = (jour: string) => { const j = new Date(`${jour}T00:00:00.000Z`).getUTCDay(); return j === 0 ? 7 : j; };

// Dernière relève à l'instant donné ou avant : jour civil et instant.
export function releveAvant(instant: Date, releve: Releve, fuseauHoraire: string): { jour: string; instant: Date } {
  const jourCivil = jourCivilEntreprise(instant, fuseauHoraire);
  let jour = ajouterJoursCivils(jourCivil, -((jourIso(jourCivil) - releve.jour + 7) % 7));
  let debut = instantEntreprise(jour, releve.heure, fuseauHoraire);
  if (debut.getTime() > instant.getTime()) {
    jour = ajouterJoursCivils(jour, -7);
    debut = instantEntreprise(jour, releve.heure, fuseauHoraire);
  }
  return { jour, instant: debut };
}

// Première relève strictement après l'instant donné.
export function releveApres(instant: Date, releve: Releve, fuseauHoraire: string): Date {
  const avant = releveAvant(instant, releve, fuseauHoraire);
  return instantEntreprise(ajouterJoursCivils(avant.jour, 7), releve.heure, fuseauHoraire);
}

// Périodes proposées : à partir de `debut`, chacune jusqu'à la relève suivante (une semaine, ou moins pour la première si la
// relève a changé), techniciens pris dans l'ordre de la liste à partir de `rangDepart`, en boucle.
export function periodesProposees(debut: Date, semaines: number, releve: Releve, fuseauHoraire: string, liste: string[], rangDepart: number) {
  const periodes: Array<{ debut: Date; fin: Date; intervenantId: string }> = [];
  let courant = debut;
  for (let i = 0; i < semaines; i++) {
    const fin = releveApres(courant, releve, fuseauHoraire);
    periodes.push({ debut: courant, fin, intervenantId: liste[(rangDepart + i) % liste.length] });
    courant = fin;
  }
  return periodes;
}

// Date et heure d'un instant dans le fuseau de la société, au format JJ-MM-AAAA HH:MM (journal).
export function dateHeureEntreprise(instant: Date, fuseauHoraire: string): string {
  const parties = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuseauHoraire, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant);
  const v = (type: Intl.DateTimeFormatPartTypes) => parties.find((partie) => partie.type === type)?.value;
  return `${v('day')}-${v('month')}-${v('year')} ${v('hour')}:${v('minute')}`;
}

// Bornes d'une lecture du tableau : du début du premier jour à la fin du dernier, dans le fuseau de la société.
export function bornesLecture(start: string, end: string, fuseauHoraire: string) {
  return { depuis: debutJourCivilEntreprise(start, fuseauHoraire), jusqua: debutJourCivilEntreprise(ajouterJoursCivils(end, 1), fuseauHoraire) };
}

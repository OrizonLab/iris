import { jourFrancais } from './dateFormatting';
import { fmtEuroCentime } from './formats';

// Contrat remplacé (lot (i), sous-lot I-4b-2b ; réponse de Nelson du 30-12-2026 à R-I4-4, « Le nouveau désigne l'ancien », #1080,
// commentaire 8213041674). Un contrat annulé puis recréé pour changer une donnée figée ne doit pas être commissionné deux fois : le
// nouveau contrat désigne, depuis sa fiche et avec un motif, le contrat annulé déjà compté qu'il remplace
// (PATCH /api/contrats-recurrents/:id/remplacement) ; seule la différence positive de commission est versée. Le serveur contrôle
// tout (contrat annulé, compté pour le même commercial, remplacé par aucun autre ; contrat qui désigne actif et pas encore compté) ;
// l'écran affiche ses refus tels quels. Aucun montant ne se calcule ici : ceux du relevé sont lus tels que le serveur les rend.

// Fiche du contrat, sans montant (la fiche est lue par des comptes qui ne lisent pas les commissions).
export type ContratRemplace = { id: string; libelle: string; mois: string | null };
export type ContratRemplacable = { id: string; libelle: string; client: string; jourSignature: string | null; mois: string | null };
// Relevé des commissions : détail d'un contrat compté qui en remplace un autre, montants du serveur au centime.
export type DetailRemplacement = { contratId: string; libelle: string; mois: string; commissionCalculee: number; commissionComptee: number; difference: number };
export type AlerteRemplacement = { libelle: string; mois: string };

const moisLisible = (cle: string | null): string => (cle ? `${cle.slice(5, 7)}-${cle.slice(0, 4)}` : '');

// Texte T27 (option a) de l'avis de l'expert-comptable sur le cadrage d'I-4 (#1080, commentaire 8185077143, § 5), mot pour mot.
export const texteContratRemplace = (r: { libelle: string; mois: string | null }): string =>
  `Remplace le contrat ${r.libelle}, déjà compté au mois ${moisLisible(r.mois)} : seule la différence est versée.`;

// Textes de Claude Code (choix par défaut, à confirmer), acceptés par l'avis de l'expert-comptable sur #1138, sauf l'aide : texte de
// R-1138-2 de cet avis, mot pour mot (l'arrêté qui comptera la commission, et non celui du mois du contrat : cas du contrat tardif).
export const LIBELLE_REMPLACEMENT = 'Contrat remplacé';
export const AIDE_REMPLACEMENT = 'Si ce contrat remplace un contrat annulé déjà compté pour le même commercial (contrat recréé pour changer une donnée qui ne se modifie plus), désignez-le avant l’arrêté qui comptera sa commission : seule la différence de commission sera versée.';
export const TEXTE_REMPLACEMENT_FIGE = 'La commission de ce contrat est comptée et figée : le contrat remplacé ne se change plus. Une erreur se corrige par une régularisation motivée.';
export const TEXTE_COMMERCIAL_REMPLACEMENT = 'Ce contrat désigne le contrat qu’il remplace : retirez d’abord la désignation pour changer de commercial.';
export const optionRemplacable = (c: ContratRemplacable): string =>
  [c.libelle, c.client, c.jourSignature ? `signé le ${jourFrancais(c.jourSignature)}` : null, c.mois ? `compté au mois ${moisLisible(c.mois)}` : null].filter(Boolean).join(' · ');

// Détail du calcul sous un contrat compté qui en remplace un autre ; une différence négative n'est pas reprise d'office (R-I4-4,
// option a de l'avis : « jamais négative d'office ; une différence négative passe par une régularisation motivée »).
export function texteCalculRemplacement(r: DetailRemplacement): string {
  if (r.difference >= 0) return `Commission calculée ${fmtEuroCentime(r.commissionCalculee)} − déjà comptée ${fmtEuroCentime(r.commissionComptee)} = ${fmtEuroCentime(r.difference)}.`;
  return `Commission calculée ${fmtEuroCentime(r.commissionCalculee)}, inférieure à celle déjà comptée (${fmtEuroCentime(r.commissionComptee)}) : rien n’est versé. Différence négative de ${fmtEuroCentime(-r.difference)} : elle n’est pas reprise d’office ; une régularisation motivée la corrige si besoin.`;
}

// Alerte d'un contrat compté au mois ouvert qui ne désigne aucun contrat remplacé, quand un contrat annulé du même client, compté
// pour le même commercial et remplacé par aucun autre, existe : peut-être le même contrat, recréé. L'arrêté n'est pas refusé.
// Lue aussi par le commercial (« Mes commissions »), sans accès au registre des contrats : le texte ne lui demande pas d'agir.
// Tournure neutre postérieure à l'avis sur #1138, qui acceptait « désignez-le » pour l'administration et proposait une variante
// pour le commercial (N-1138-4) : texte de Claude Code, accepté par la vérification de l'expert-comptable sur #1138 (tête 3b4dabbe).
export const texteAlerteRemplacement = (a: AlerteRemplacement): string =>
  `Un contrat annulé du même client, ${a.libelle}, a déjà été compté au mois ${moisLisible(a.mois)} : s’il s’agit du même contrat, il doit être désigné sur la fiche de ce contrat avant l’arrêté, sinon sa commission serait versée deux fois.`;

// Rappel à l'arrêté (R-1138-1 de l'avis de l'expert-comptable sur #1138) : contrats du mois qui portent l'alerte, ajouté à la
// confirmation de l'arrêté, sans le bloquer. Texte de l'avis, mot pour mot, le nombre et l'accord remplis par l'écran.
export const texteAlertesArrete = (n: number): string =>
  `${n} ${n > 1 ? 'contrats de ce mois ressemblent' : 'contrat de ce mois ressemble'} à un contrat annulé déjà compté : s’il s’agit du même contrat, désignez le contrat remplacé avant d’arrêter, sinon sa commission sera versée deux fois.`;

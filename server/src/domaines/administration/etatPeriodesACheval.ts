// État des périodes à cheval sur la clôture (lot 6 de la section 2 de la passation ; réponse de Nelson du 13-12-2026,
// « E5: A »). Recommandation RC-3 de l'avis de l'expert-comptable sur #846 (12-12-2026, section 2.3) : un état en lecture seule,
// à une date de clôture, exportable en CSV, avec les droits de l'export comptable ; « une première version donne les données
// sans calcul ». Iris ne calcule ici ni produit constaté d'avance ni facture à établir, ne choisit aucune méthode de
// répartition et ne propose aucun compte : la méthode est un choix de l'entreprise avec son cabinet (même section).
//
// Données listées (choix par défaut, à confirmer par l'avis sur ce lot) :
// - chaque échéance facturée (ligne d'une facture d'échéance d'un contrat récurrent) d'une facture numérotée telle que
//   (a) la facture est datée au plus tard de la clôture et les jours couverts finissent après elle, ou
//   (b) la facture est datée après la clôture et les jours couverts commencent au plus tard à elle ;
//   les lignes annulées sont listées aussi, avec le numéro de l'avoir d'annulation (colonne qui permet de retrouver les
//   seules lignes « non annulées » de RC-3) ;
// - chaque avoir numéroté (i) d'une facture listée, quelle que soit sa date, ou (ii) daté après la clôture, d'une facture dont
//   une échéance facturée commence au plus tard à la clôture (« les avoirs émis après la clôture sur des périodes
//   antérieures », RC-3) ; une ligne du fichier par ligne de l'avoir.
// La date d'une pièce est sa date (`dateEmission`, date seule), celle de l'export comptable.

import { ajouterJoursCivils, dateSeuleEnJourCivil } from '../../commun/dates';
import { csvComptable } from '../../commun/csv';
import { texteDecimal } from '../contratsRecurrents/remise';
import { type Jour, jourFrancais } from './exercices';

export const STATUTS_PIECE_NUMEROTEE = ['EMISE', 'REGLEE', 'ANNULEE'] as const;

export const NATURE_JOURS_APRES = 'Facturé jusqu’à la clôture, jours après';
export const NATURE_JOURS_AVANT = 'Facturé après la clôture, jours jusqu’à la clôture';
export const NATURE_AVOIR = 'Avoir';

export const ENTETE_ETAT = [
  'Nature', 'Contrat', 'Type de contrat', 'Client', 'Pièce', 'Date de la pièce', 'Facture d’origine', 'Avoir d’annulation',
  'Désignation', 'Début des jours couverts', 'Fin des jours couverts', 'Jours jusqu’à la clôture', 'Jours après la clôture',
  'Fraction mensuelle jusqu’à la clôture', 'Fraction mensuelle après la clôture', 'Montant HT net', 'Remise HT',
  'Taux de TVA (%)', 'Régularisation',
] as const;

const TYPES_CONTRAT: Record<string, string> = { ABONNEMENT: 'Abonnement', MAINTENANCE: 'Maintenance' };

const enDate = (j: Jour) => new Date(`${j}T00:00:00.000Z`);
const joursDuMois = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const finDuMois = (j: Jour) => new Date(Date.UTC(Number(j.slice(0, 4)), Number(j.slice(5, 7)), 0)).toISOString().slice(0, 10);

// Jours civils de `debut` à `fin`, bornes comprises ; 0 si l'intervalle est vide.
export function joursCouverts(debut: Jour, fin: Jour): number {
  if (fin < debut) return 0;
  return Math.round((enDate(fin).getTime() - enDate(debut).getTime()) / 86400000) + 1;
}

// Parties jusqu'à la clôture (bornes comprises) et après elle d'un intervalle de jours ; null pour une partie vide.
export function partsDeLaCloture(debut: Jour, fin: Jour, cloture: Jour): { avant: [Jour, Jour] | null; apres: [Jour, Jour] | null } {
  const lendemain = ajouterJoursCivils(cloture, 1);
  return {
    avant: debut <= cloture ? [debut, fin < cloture ? fin : cloture] : null,
    apres: fin > cloture ? [debut > lendemain ? debut : lendemain, fin] : null,
  };
}

// Fraction mensuelle de la règle de facturation (Q4 A : somme, mois par mois, des jours couverts sur les jours du mois ;
// `fractionMensuelle` de contratsRecurrents/echeancier.ts), écrite en texte exact, sans arrondi : les mois entiers
// consécutifs en « N mois », un mois partiel en « j/n », dans l'ordre, joints par « + » ; « 0 » pour un intervalle vide.
export function fractionMensuelleTexte(intervalle: [Jour, Jour] | null): string {
  if (!intervalle) return '0';
  const [debut, fin] = intervalle;
  const termes: string[] = [];
  let moisEntiers = 0;
  let curseur = debut;
  while (curseur <= fin) {
    const dernier = finDuMois(curseur);
    const finTranche = dernier < fin ? dernier : fin;
    const total = joursDuMois(Number(curseur.slice(0, 4)), Number(curseur.slice(5, 7)));
    const couverts = joursCouverts(curseur, finTranche);
    if (couverts === total) moisEntiers += 1;
    else {
      if (moisEntiers) { termes.push(`${moisEntiers} mois`); moisEntiers = 0; }
      termes.push(`${couverts}/${total}`);
    }
    if (finTranche >= fin) break;
    curseur = ajouterJoursCivils(finTranche, 1);
  }
  if (moisEntiers) termes.push(`${moisEntiers} mois`);
  return termes.join(' + ');
}

// Montant ou taux au format français du fichier : virgule décimale, sans séparateur de milliers ; positif, comme sur la pièce
// (un « - » non numérique serait préfixé d'une apostrophe par csvComptable).
export const montantCsv = (valeur: unknown) => texteDecimal(valeur, 2).replace('.', ',');
export const tauxCsv = (valeur: unknown) => texteDecimal(valeur, 2).replace(/\.?0+$/, '').replace('.', ',');

const jourDe = (date: Date | string) => dateSeuleEnJourCivil(date);
const dateFr = (date: Date | string) => jourFrancais(jourDe(date));

export type EcheanceLue = {
  debut: Date; fin: Date; remiseHt: unknown; regularisation: boolean; annulee: boolean;
  contratRecurrent: { libelle: string; type: string };
  factureLigne: { ordre: number; designation: string; totalHt: unknown; tauxTva: unknown };
  facture: { id: string; numero: string | null; dateEmission: Date; clientRaisonSociale: string; avoirs: { numero: string | null; estAvoirAnnulation: boolean }[] };
};

export type AvoirLu = {
  numero: string | null; dateEmission: Date; clientRaisonSociale: string;
  contratRecurrent: { libelle: string; type: string } | null;
  factureOrigine: { numero: string | null; contratRecurrent: { libelle: string; type: string } | null } | null;
  lignes: { ordre: number; designation: string; totalHt: unknown; tauxTva: unknown }[];
};

type LigneEtat = { date: Jour; numero: string; ordre: number; colonnes: string[] };

// Une échéance facturée appartient à l'état si (a) ou (b) ci-dessus ; la requête applique déjà ce filtre, que ce prédicat
// reprend pour les tests et comme garde.
export function natureEcheance(dateFacture: Jour, debut: Jour, fin: Jour, cloture: Jour): string | null {
  if (dateFacture <= cloture && fin > cloture) return NATURE_JOURS_APRES;
  if (dateFacture > cloture && debut <= cloture) return NATURE_JOURS_AVANT;
  return null;
}

function ligneEcheance(e: EcheanceLue, cloture: Jour): LigneEtat | null {
  const debut = jourDe(e.debut);
  const fin = jourDe(e.fin);
  const date = jourDe(e.facture.dateEmission);
  const nature = natureEcheance(date, debut, fin, cloture);
  if (!nature) return null;
  const { avant, apres } = partsDeLaCloture(debut, fin, cloture);
  const avoirAnnulation = e.annulee ? (e.facture.avoirs.find(a => a.estAvoirAnnulation)?.numero ?? 'Annulée') : '';
  return {
    date, numero: e.facture.numero ?? '', ordre: e.factureLigne.ordre,
    colonnes: [
      nature, e.contratRecurrent.libelle, TYPES_CONTRAT[e.contratRecurrent.type] ?? e.contratRecurrent.type, e.facture.clientRaisonSociale,
      e.facture.numero ?? '', jourFrancais(date), '', avoirAnnulation, e.factureLigne.designation, jourFrancais(debut), jourFrancais(fin),
      String(avant ? joursCouverts(...avant) : 0), String(apres ? joursCouverts(...apres) : 0),
      fractionMensuelleTexte(avant), fractionMensuelleTexte(apres), montantCsv(e.factureLigne.totalHt), montantCsv(e.remiseHt),
      tauxCsv(e.factureLigne.tauxTva), e.regularisation ? 'Oui' : 'Non',
    ],
  };
}

function lignesAvoir(a: AvoirLu): LigneEtat[] {
  const contrat = a.contratRecurrent ?? a.factureOrigine?.contratRecurrent ?? null;
  return a.lignes.map(l => ({
    date: jourDe(a.dateEmission), numero: a.numero ?? '', ordre: l.ordre,
    colonnes: [
      NATURE_AVOIR, contrat?.libelle ?? '', contrat ? (TYPES_CONTRAT[contrat.type] ?? contrat.type) : '', a.clientRaisonSociale,
      a.numero ?? '', dateFr(a.dateEmission), a.factureOrigine?.numero ?? '', '', l.designation, '', '', '', '', '', '',
      montantCsv(l.totalHt), '', tauxCsv(l.tauxTva), '',
    ],
  }));
}

// Contenu du fichier : en-tête, puis les lignes dans l'ordre de la date de la pièce, de son numéro et de l'ordre de la ligne.
export function contenuEtat(echeances: EcheanceLue[], avoirs: AvoirLu[], cloture: Jour): string {
  const lignes = [
    ...echeances.map(e => ligneEcheance(e, cloture)).filter((l): l is LigneEtat => l !== null),
    ...avoirs.flatMap(lignesAvoir),
  ].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.numero < y.numero ? -1 : x.numero > y.numero ? 1 : x.ordre - y.ordre));
  return `﻿${[ENTETE_ETAT.join(';'), ...lignes.map(l => l.colonnes.map(csvComptable).join(';'))].join('\n')}\n`;
}

// Lecture en base (client Prisma ou transaction) des échéances et des avoirs de l'état.
export async function lireDonneesEtat(client: any, cloture: Jour): Promise<{ echeances: EcheanceLue[]; avoirs: AvoirLu[] }> {
  const date = enDate(cloture);
  const pieceNumerotee = { statut: { in: [...STATUTS_PIECE_NUMEROTEE] } };
  const echeances: EcheanceLue[] = await client.echeanceFacturee.findMany({
    where: {
      facture: { type: 'FACTURE', ...pieceNumerotee },
      OR: [
        { facture: { dateEmission: { lte: date } }, fin: { gt: date } },
        { facture: { dateEmission: { gt: date } }, debut: { lte: date } },
      ],
    },
    select: {
      debut: true, fin: true, remiseHt: true, regularisation: true, annulee: true,
      contratRecurrent: { select: { libelle: true, type: true } },
      factureLigne: { select: { ordre: true, designation: true, totalHt: true, tauxTva: true } },
      facture: { select: { id: true, numero: true, dateEmission: true, clientRaisonSociale: true, avoirs: { where: { type: 'AVOIR', ...pieceNumerotee }, select: { numero: true, estAvoirAnnulation: true } } } },
    },
  });
  const facturesListees = [...new Set(echeances.map(e => e.facture.id))];
  const avoirs: AvoirLu[] = await client.facture.findMany({
    where: {
      type: 'AVOIR', ...pieceNumerotee,
      OR: [
        { factureOrigineId: { in: facturesListees } },
        { dateEmission: { gt: date }, factureOrigine: { echeancesFacturees: { some: { debut: { lte: date } } } } },
      ],
    },
    select: {
      numero: true, dateEmission: true, clientRaisonSociale: true,
      contratRecurrent: { select: { libelle: true, type: true } },
      factureOrigine: { select: { numero: true, contratRecurrent: { select: { libelle: true, type: true } } } },
      lignes: { select: { ordre: true, designation: true, totalHt: true, tauxTva: true }, orderBy: { ordre: 'asc' } },
    },
  });
  return { echeances, avoirs };
}

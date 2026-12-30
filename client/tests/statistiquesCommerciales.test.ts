import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AffairesPeriode } from '../src/components/AffairesPeriode.tsx';
import { NotesPeriode } from '../src/components/NotesPeriode.tsx';
import * as moduleCommissions from '../src/lib/commissions.ts';
import * as modulePlans from '../src/lib/plansCommerciaux.ts';
import {
  TEXTE_AUCUNE_AFFAIRE, TEXTE_CA_MARGE_LECTURE, TEXTE_COMMISSION_PERIODE, TEXTE_MOIS_REPUTE_ARRETE, TEXTE_PARTS_ADMINISTRATION, TEXTE_PARTS_COMMERCIAL,
  TEXTE_PERIODE_INDICATIVE, bornesPeriode, comptePeriodeReputee, libellePeriode, type AffairePeriode, type MoisStatistiques, type PeriodeCommerciale,
} from '../src/lib/statistiquesCommerciales.ts';

// Lot (i), sous-lot I-3c-2 (statistiques des commerciaux rebranchées sur le calcul des plans) : cadrage d'I-3c-2 sur #1080,
// version 1 (commentaire 8167961111), § 3, choix par défaut 1 (« Libellé de la période en MM-AAAA, T1 AAAA, AAAA, avec les bornes
// JJ-MM-AAAA du premier et du dernier mois de commission ») et 2 (mention « indicatif », mois réputé arrêté à 0,00 € avec sa
// mention) ; version 2 (commentaire 8168089002) : Q3, M4 et M6 (« Affaires de la période » : jour et nature du fait générateur,
// chantier, CA, marge si visible ; lien vers le relevé, qui porte les parts), M2 (montants au centime, fmtEuroCentime), M3 et M5
// (constantes de l'ancien calcul retirées). Réponse de Nelson du 29-12-2026 : option (A), « Ceux des affaires du mois ».
// Fonctions pures, textes et composants de client/src/lib/statistiquesCommerciales.ts, AffairesPeriode.tsx et NotesPeriode.tsx.
//
// Ce fichier est inscrit au script `test:unit` de client/package.json par Claude Code (le rédacteur des tests ne modifie pas
// package.json). `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : les jours sont des textes AAAA-MM-JJ, aucun n'est lu au
// fuseau du processus (un jour lu ainsi reculerait d'un jour).

// Format monétaire fr-FR d'Intl (fmtEuroCentime) : espace fine insécable (U+202F) des milliers, espace insécable (U+00A0) avant « € ».
const F = '\u202f';
const N = '\u00a0';

test('libellé de la période : MM-AAAA pour un mois, T1 à T4 AAAA pour un trimestre, AAAA pour une année, d’après la clé du mois de commission', () => {
  assert.equal(libellePeriode('month', '2026-03'), '03-2026');
  assert.equal(libellePeriode('month', '2027-01'), '01-2027');
  // Trimestre de la clé : janvier à mars T1, avril à juin T2, juillet à septembre T3, octobre à décembre T4. Lectures écartées :
  // trimestre compté à partir de 0 (T0), arrondi inférieur (avril en T1).
  for (const [cle, attendu] of [['2026-01', 'T1 2026'], ['2026-03', 'T1 2026'], ['2026-04', 'T2 2026'], ['2026-06', 'T2 2026'], ['2026-07', 'T3 2026'], ['2026-09', 'T3 2026'], ['2026-10', 'T4 2026'], ['2026-12', 'T4 2026']]) {
    assert.equal(libellePeriode('quarter', cle), attendu, cle);
  }
  assert.equal(libellePeriode('year', '2026-06'), '2026');
  // Avec un jour de coupure, le 25-12-2026 tombe dans le mois de commission 01-2027 : l'année lue est 2027 (et non 2026).
  assert.equal(libellePeriode('year', '2027-01'), '2027');
});

test('bornes de la période : « du JJ-MM-AAAA au JJ-MM-AAAA », jours lus comme des textes, sans décalage de fuseau', () => {
  assert.equal(bornesPeriode('2026-02-21', '2026-03-20'), 'du 21-02-2026 au 20-03-2026');
  assert.equal(bornesPeriode('2026-12-21', '2027-12-20'), 'du 21-12-2026 au 20-12-2027');
  // Sous UTC−9, un jour lu par Date reculerait au 31-12-2025 : écarté.
  assert.equal(bornesPeriode('2026-01-01', '2026-12-31'), 'du 01-01-2026 au 31-12-2026');
});

test('période réputée arrêtée : vrai dès qu’un mois de la période est antérieur au premier arrêté, faux sinon (mois arrêtés et ouverts)', () => {
  const mois = (statut: MoisStatistiques['statut'], cle = '2025-01'): MoisStatistiques => ({ mois: cle, premierJour: `${cle}-01`, dernierJour: `${cle}-28`, statut });
  assert.equal(comptePeriodeReputee([]), false);
  assert.equal(comptePeriodeReputee([mois('OUVERT')]), false);
  assert.equal(comptePeriodeReputee([mois('ARRETE'), mois('OUVERT', '2025-02')]), false);
  assert.equal(comptePeriodeReputee([mois('REPUTE_ARRETE'), mois('ARRETE', '2025-02'), mois('OUVERT', '2025-03')]), true);
});

test('textes des statistiques des commerciaux, au caractère près, apostrophes typographiques ; constantes de l’ancien calcul retirées (TEXTE_SANS_CALCUL, TEXTE_ANCIEN_CALCUL, TEXTE_TUILE_ANCIEN_CALCUL)', () => {
  assert.equal(TEXTE_CA_MARGE_LECTURE, 'CA et marge des affaires dont le fait générateur tombe dans la période, à la date de lecture.');
  // Sous-lot I-4b-1 : la phrase de la tuile « commission » nomme les contrats (règle 8 du cadrage d'I-4, version 2).
  assert.equal(TEXTE_COMMISSION_PERIODE, 'Somme des montants dus (bruts) des mois de commission de la période, commissions sur affaires et sur contrats, primes, compléments des affaires tardives et régularisations compris ; un complément compte au mois où il est dû, et non au mois de son affaire.');
  assert.equal(TEXTE_PERIODE_INDICATIVE, 'Indicatif : la période compte un mois qui n’est pas encore arrêté.');
  assert.equal(TEXTE_MOIS_REPUTE_ARRETE, 'Un mois antérieur au premier arrêté n’a pas de relevé : il compte pour 0,00 € dans la commission ; ses affaires restent dans le CA et la marge, et la commission d’une affaire tardive figure dans un complément du premier mois ouvert.');
  assert.equal(TEXTE_AUCUNE_AFFAIRE, 'Aucune affaire sur la période.');
  assert.equal(TEXTE_PARTS_ADMINISTRATION, 'Les parts de chaque affaire sont dans le relevé de l’écran « Commissions ».');
  assert.equal(TEXTE_PARTS_COMMERCIAL, 'Les parts de chaque affaire sont dans « Mes commissions », plus haut.');
  for (const texte of [TEXTE_CA_MARGE_LECTURE, TEXTE_COMMISSION_PERIODE, TEXTE_PERIODE_INDICATIVE, TEXTE_MOIS_REPUTE_ARRETE, TEXTE_AUCUNE_AFFAIRE, TEXTE_PARTS_ADMINISTRATION, TEXTE_PARTS_COMMERCIAL]) {
    assert.ok(!texte.includes('\''), `${texte} : apostrophe typographique`);
    assert.ok(!/pas encore disponible|Encaiss/i.test(texte), `${texte} : ni l’avis « pas encore disponible » ni la case « Encaissé »`);
  }
  // M3 et M5 de la version 2 : constantes inutiles retirées.
  assert.equal('TEXTE_SANS_CALCUL' in modulePlans, false, 'TEXTE_SANS_CALCUL retiré de lib/plansCommerciaux.ts');
  assert.equal('TEXTE_ANCIEN_CALCUL' in moduleCommissions, false, 'TEXTE_ANCIEN_CALCUL retiré de lib/commissions.ts');
  assert.equal('TEXTE_TUILE_ANCIEN_CALCUL' in moduleCommissions, false, 'TEXTE_TUILE_ANCIEN_CALCUL retiré de lib/commissions.ts');
});

// Les composants sont compilés par tsx avec la transformation JSX classique (React.createElement) : React est rendu global pour
// le rendu sur le serveur, comme dans commissions.test.ts.
(globalThis as { React?: typeof React }).React = React;

// Rangées d'un tableau rendu : texte de chaque cellule, balises retirées ; seules les espaces ASCII sont réduites (\s réduirait
// aussi les espaces insécables du format monétaire, que le test vérifie).
const rangees = (html: string) => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>(.*?)<\/t[hd]>/g)].map((c) => c[1].replace(/<[^>]+>/g, ' ').replace(/[ \t\n]+/g, ' ').replace(/^ | $/g, '')));
const affaire = (extra: Partial<AffairePeriode>): AffairePeriode => ({
  chantierId: 'c1', chantier: 'TEST Chantier', client: 'TEST Client', baremeReduit: false, faitGenerateur: 'COMMANDE', jourFaitGenerateur: '2026-03-21',
  chiffreAffaires: 0, marge: 0, ...extra,
});

// CA 12 345,67 € et marge −1 234,50 € au centime (M2) ; jour du fait générateur en JJ-MM-AAAA ; libellé du barème réduit. Lectures
// écartées : l'euro près (« 12 346 € ») ; le jour AAAA-MM-JJ ; le jour reculé par le fuseau du processus (20-03-2026).
test('« Affaires de la période » : jour du fait générateur en JJ-MM-AAAA et sa nature, chantier et client, CA et marge au centime en devise ; colonne Marge absente quand la société la masque ; renvoi aux parts du relevé', () => {
  const affaires = [
    affaire({ chantierId: 'c1', chantier: 'TEST Chantier A', client: 'TEST Client A', jourFaitGenerateur: '2026-03-21', chiffreAffaires: 12345.67, marge: -1234.5, baremeReduit: true }),
    affaire({ chantierId: 'c2', chantier: 'TEST Chantier B', client: 'TEST Client B', faitGenerateur: 'FIN_TRAVAUX', jourFaitGenerateur: '2026-01-01', chiffreAffaires: 0.5, marge: 0 }),
  ];
  const avecMarge = renderToStaticMarkup(React.createElement(AffairesPeriode, { affaires, margeVisible: true, libelleBaremeReduit: 'Réduit', renvoi: TEXTE_PARTS_ADMINISTRATION }));
  assert.deepEqual(rangees(avecMarge), [
    ['Fait générateur', 'Chantier', 'CA', 'Marge'],
    ['21-03-2026 Commande', 'TEST Chantier A (TEST Client A) Réduit', `12${F}345,67${N}€`, `-1${F}234,50${N}€`],
    ['01-01-2026 Fin des travaux', 'TEST Chantier B (TEST Client B)', `0,50${N}€`, `0,00${N}€`],
  ]);
  assert.ok(avecMarge.includes(TEXTE_PARTS_ADMINISTRATION), 'renvoi aux parts');
  assert.ok(avecMarge.includes('aria-label="Affaires de la période"'));
  const sansMarge = renderToStaticMarkup(React.createElement(AffairesPeriode, { affaires: affaires.map((a) => ({ ...a, marge: null })), margeVisible: false, libelleBaremeReduit: 'Réduit', renvoi: TEXTE_PARTS_COMMERCIAL }));
  assert.deepEqual(rangees(sansMarge)[0], ['Fait générateur', 'Chantier', 'CA'], 'pas de colonne Marge');
  assert.ok(rangees(sansMarge).every((r) => r.length === 3), 'aucune cellule de marge');
  assert.ok(!sansMarge.includes('Marge'), 'aucun libellé Marge');
  const vide = renderToStaticMarkup(React.createElement(AffairesPeriode, { affaires: [], margeVisible: true, renvoi: TEXTE_PARTS_COMMERCIAL }));
  assert.ok(vide.includes(TEXTE_AUCUNE_AFFAIRE) && !vide.includes('<table'), 'aucune affaire : le texte, sans tableau');
});

test('notes de la période : avertissement du serveur en alerte, CA et marge à la date de lecture et composition de la commission toujours ; « indicatif » seulement avec un mois ouvert ; mois réputé arrêté seulement s’il y en a un', () => {
  const periode = (moisDeCommission: MoisStatistiques[], indicatif: boolean, avertissements: string[] = []): PeriodeCommerciale => ({
    period: 'quarter', mois: '2025-02', periodStart: moisDeCommission[0].premierJour, periodEnd: moisDeCommission[moisDeCommission.length - 1].dernierJour, moisDeCommission, indicatif, avertissements,
  });
  const notes = (p: PeriodeCommerciale) => {
    const html = renderToStaticMarkup(React.createElement(NotesPeriode, { stats: p }));
    return {
      alertes: [...html.matchAll(/<p role="alert"[^>]*>(.*?)<\/p>/g)].map((m) => m[1]),
      notes: [...html.matchAll(/<p role="note"[^>]*>(.*?)<\/p>/g)].map((m) => m[1]),
    };
  };
  const echappe = (t: string) => t.replace(/&/g, '&amp;').replace(/>/g, '&gt;').replace(/</g, '&lt;');
  const arrete = { mois: '2025-02', premierJour: '2025-02-01', dernierJour: '2025-02-28', statut: 'ARRETE' } as const;
  const repute = { mois: '2025-01', premierJour: '2025-01-01', dernierJour: '2025-01-31', statut: 'REPUTE_ARRETE' } as const;
  const ouvert = { mois: '2025-03', premierJour: '2025-03-01', dernierJour: '2025-03-31', statut: 'OUVERT' } as const;
  assert.deepEqual(notes(periode([arrete], false)), { alertes: [], notes: [TEXTE_CA_MARGE_LECTURE, TEXTE_COMMISSION_PERIODE] });
  assert.deepEqual(notes(periode([repute, arrete, ouvert], true)), { alertes: [], notes: [TEXTE_CA_MARGE_LECTURE, TEXTE_COMMISSION_PERIODE, TEXTE_PERIODE_INDICATIVE, TEXTE_MOIS_REPUTE_ARRETE] });
  const avertissement = 'Le fait générateur des commissions n’est pas réglé (Administration > Plans commerciaux) : aucune commission n’est calculée.';
  assert.deepEqual(notes(periode([ouvert], true, [avertissement])).alertes, [echappe(avertissement)]);
});

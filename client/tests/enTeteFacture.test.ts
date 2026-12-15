// Lot FE-2c-2, écrans de l'en-tête de la facture : règles d'affichage et de saisie du client (client/src/lib/enTeteFacture.ts).
// Cadrage FE-2c-2 v2 du 13-12-2026, § 2 (périmètre 1 bis, 2 et 3), § 4 (critères 2 à 4, 7 et 8) et § 5 (tests unitaires) ;
// choix d'affichage MC-23 à MC-29 (choix par défaut, à confirmer) ; MC-10 levé par le lot RI-2/C.
// - Catégorie d'opération : réponse de Nelson du 13-12-2026, « Qf-3:A » (option A : « la déduction devient une simple
//   proposition, et l'on peut choisir B, S ou M sur tout brouillon ») ; avis de l'expert-comptable sur #876, RF-1a : « FE-2c-2
//   doit montrer, avant toute émission à l'écran, la proposition, le choix et un choix devenu contraire aux lignes ».
// - Lignes mêlées sans choix : « à choisir ». Depuis le lot RI-2/C (décision de Nelson du 15-12-2026, « Refus toujours actif »,
//   exception à Q1 A ; N6 du contrôle du cadrage), l'émission est refusée tant qu'aucune catégorie n'est enregistrée, et le
//   rappel le dit (MC-10 levé).
// - Dates : mêmes contrôles et mêmes messages que le serveur, avant l'envoi ; brouillon d'échéance : dates dans « Mentions de
//   l’échéance » (MC-26). Aide de la date : note (b) de l'avis sur #876 (§ 220, « date de la dernière intervention », MC-27).
//
// Copies du serveur : `enTete.ts` ne s'importe pas côté client (cadrage, § 5). Ses constantes et ses règles sont donc relevées
// dans ses sources, comme `constanteDuServeur` de factureEcheance.test.ts : une règle ou un texte changé d'un côté sans l'autre
// fait échouer le test. `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : une date lue au fuseau du processus, et non telle
// qu'écrite, y reculerait d'un jour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AIDE_CATEGORIE, AIDE_DATE_PRESTATION, CATEGORIES_OPERATION, CHAMPS_DATES_EN_TETE, LIBELLES_CATEGORIE, OPTION_PROPOSITION, RAPPEL_A_CHOISIR,
  RAPPEL_ECART, REFUS_PERIODE_PAIRE, RENVOI_MENTIONS_ECHEANCE, SUFFIXE_ECART, categorieDeduite, champsEnTeteModifies, controleEnTete, estCategorie,
  etatCategorie, lectureEnTete, libelleCategorieOperation, libelleProposition, ligneCategorieListe, naturesDesLignes, saisieDeLaPiece,
  type SaisieEnTete,
} from '../src/lib/enTeteFacture.ts';
import { LIBELLES_MENTIONS, REFUS_DATES_MENTIONS, REFUS_PERIODE_INVERSEE } from '../src/lib/factureEcheance.ts';
import { ABSENTE } from '../src/lib/lignesEtTva.ts';

// --- Sources du serveur ---
const racineServeur = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const source = (relatif: string) => readFileSync(path.join(racineServeur, relatif), 'utf8');
const EN_TETE = source('src/domaines/factures/enTete.ts');
const BROUILLON = source('src/domaines/factures/routesBrouillon.ts');
const FACTURATION = source('src/domaines/contratsRecurrents/facturation.ts');
// Valeur d'une constante « const NOM = '…'; » (exportée ou non) des sources du serveur.
const constanteDuServeur = (texte: string, nom: string) => {
  const trouvee = texte.match(new RegExp(`const ${nom} = '([^']+)';`));
  assert.ok(trouvee, `${nom} relevée dans les sources du serveur`);
  return trouvee[1];
};
// Paires « clé: '…' » d'un objet littéral « const NOM…= { … }; » des sources du serveur.
const objetDuServeur = (texte: string, nom: string): Record<string, string> => {
  const trouve = texte.match(new RegExp(`const ${nom}[^=]*= \\{([\\s\\S]*?)\\};`));
  assert.ok(trouve, `${nom} relevé dans les sources du serveur`);
  return Object.fromEntries([...trouve[1].matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]]));
};
// Corps d'une fonction « export function NOM(…): … { … } » des sources du serveur, rendu exécutable : il ne porte aucune
// annotation de type (les types sont dans la signature). La règle du serveur est ainsi jouée sur les mêmes cas que la copie.
const fonctionDuServeur = <T extends (...args: never[]) => unknown>(texte: string, nom: string, parametres: string[]): T => {
  const trouvee = texte.match(new RegExp(`export function ${nom}\\([^)]*\\)[^{]*\\{\\n([\\s\\S]*?)\\n\\}`));
  assert.ok(trouvee, `fonction ${nom} relevée dans les sources du serveur`);
  return new Function(...parametres, trouvee[1]) as T;
};
const LIBELLES_JOURNAL = objetDuServeur(BROUILLON, 'LIBELLES');

const NATURES: [string, string[]][] = [
  ['une prestation', ['PRESTATION']],
  ['trois prestations', ['PRESTATION', 'PRESTATION', 'PRESTATION']],
  ['un article', ['ARTICLE']],
  ['deux articles', ['ARTICLE', 'ARTICLE']],
  ['article puis prestation', ['ARTICLE', 'PRESTATION']],
  ['prestation puis article', ['PRESTATION', 'ARTICLE']],
  ['deux prestations et un article', ['PRESTATION', 'PRESTATION', 'ARTICLE']],
  ['deux articles et une prestation', ['ARTICLE', 'ARTICLE', 'PRESTATION']],
  ['aucune ligne', []],
  ['nature absente', ['']],
];

// Saisie complète, vide par défaut ; les champs donnés la complètent.
const saisie = (champs: Partial<SaisieEnTete> = {}): SaisieEnTete => ({
  periodeDebut: '', periodeFin: '', datePrestation: '', referenceAchat: '', categorieOperation: '', ...champs,
});

// ---------------------------------------------------------------------------------------------------------------------
// Copies du serveur (cadrage, § 5 : `categorieDeduite`, `LIBELLES_CATEGORIE`, `REFUS_PERIODE_PAIRE`)
// ---------------------------------------------------------------------------------------------------------------------

// MC-1 de #868 : l'écran n'affiche jamais le code ; mêmes codes et mêmes libellés que le serveur, ni plus ni moins.
test('catégories d’opération : les trois codes et les trois libellés sont ceux du serveur (enTete.ts), dans le même ordre', () => {
  const codes = EN_TETE.match(/export const CATEGORIES_OPERATION = \[([^\]]+)\] as const;/);
  assert.ok(codes, 'CATEGORIES_OPERATION relevée dans enTete.ts');
  assert.deepEqual([...CATEGORIES_OPERATION], [...codes[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
  assert.deepEqual({ ...LIBELLES_CATEGORIE }, objetDuServeur(EN_TETE, 'LIBELLES_CATEGORIE'));
  assert.deepEqual(Object.keys(LIBELLES_CATEGORIE), ['B', 'S', 'M']);
  assert.deepEqual({ ...LIBELLES_CATEGORIE }, {
    B: 'Livraison de biens', S: 'Prestation de services', M: 'Livraison de biens et prestation de services',
  });
});

// Cadrage, § 2.2 : la proposition est calculée à l'écran « par la règle du serveur » (MC-24). La règle du serveur, relevée dans
// ses sources, est jouée sur les mêmes cas que la copie : un changement d'un côté sans l'autre fait échouer le test.
test('proposition d’après les lignes : la copie de categorieDeduite rend, cas par cas, ce que rend la règle du serveur', () => {
  const serveur = fonctionDuServeur<(natures: string[]) => string | null>(EN_TETE, 'categorieDeduite', ['natures']);
  for (const [cas, natures] of NATURES) assert.equal(categorieDeduite(natures), serveur(natures), cas);
});

// Ce que l'émission retiendra (categorieALEmission du serveur : le choix, sinon la proposition) est ce que l'écran annonce
// (etatCategorie().retenue, d'où la ligne de la liste et le rappel d'écart, RF-1a).
test('catégorie retenue à l’émission : l’écran annonce ce que rend categorieALEmission du serveur, pour chaque choix et chaque jeu de lignes', () => {
  const deduite = fonctionDuServeur<(natures: string[]) => string | null>(EN_TETE, 'categorieDeduite', ['natures']);
  const aLEmission = fonctionDuServeur<(natures: string[], choix: string | null, categorieDeduite: unknown) => string | null>(EN_TETE, 'categorieALEmission', ['natures', 'choix', 'categorieDeduite']);
  for (const [cas, natures] of NATURES) {
    for (const choix of [null, 'B', 'S', 'M']) assert.equal(etatCategorie(natures, choix).retenue, aLEmission(natures, choix, deduite), `${cas}, choix ${choix}`);
  }
});

test('refus d’une période donnée par une seule borne : message exact du serveur (routesBrouillon.ts, REFUS_PERIODE_PAIRE)', () => {
  assert.equal(REFUS_PERIODE_PAIRE, constanteDuServeur(BROUILLON, 'REFUS_PERIODE_PAIRE'));
  assert.equal(REFUS_PERIODE_PAIRE, 'La période couverte se donne par ses deux bornes, début et fin, ou pas du tout.');
});

// Les autres messages réutilisés de factureEcheance.ts (cadrage, § 2.2) sont ceux de la route du brouillon de toute origine.
test('les refus des dates réutilisés sont ceux de la route du brouillon : format, période inversée, date hors période', () => {
  assert.equal(REFUS_DATES_MENTIONS, constanteDuServeur(BROUILLON, 'REFUS_DATES'));
  assert.equal(REFUS_PERIODE_INVERSEE, constanteDuServeur(FACTURATION, 'REFUS_PERIODE_INVERSEE'));
  const modele = FACTURATION.match(/export const refusDateHorsPeriode = \(debut: string, fin: string\) => `([^`]+)`;/);
  assert.ok(modele, 'refusDateHorsPeriode relevé dans facturation.ts');
  const attendu = modele[1].replace('${jourFr(debut)}', '01-03-2025').replace('${jourFr(fin)}', '31-03-2025');
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '01-04-2025' }), false), attendu);
});

// Libellés du panneau : ceux du journal du serveur (routesBrouillon.ts, LIBELLES ; MC-11 de #868 pour la référence).
test('libellés de la catégorie, de la référence et des dates : ceux du journal du serveur', () => {
  assert.equal(LIBELLES_JOURNAL.categorieOperation, 'Catégorie d’opération');
  assert.equal(LIBELLES_JOURNAL.referenceAchat, 'Référence du bon de commande');
  for (const champ of CHAMPS_DATES_EN_TETE) assert.equal(LIBELLES_MENTIONS[champ], LIBELLES_JOURNAL[champ], champ);
  assert.ok(ligneCategorieListe(['ARTICLE'], null).startsWith(`${LIBELLES_JOURNAL.categorieOperation} : `));
  const libelles = lectureEnTete({}).map((entree) => entree.libelle);
  assert.deepEqual(libelles, [LIBELLES_JOURNAL.categorieOperation, LIBELLES_JOURNAL.referenceAchat, 'Période couverte', LIBELLES_JOURNAL.datePrestation]);
});

// ---------------------------------------------------------------------------------------------------------------------
// Proposition, écart, « à choisir » (cadrage, § 2.2 ; MC-24, MC-25)
// ---------------------------------------------------------------------------------------------------------------------

// Lectures écartées : une proposition à la majorité des lignes (deux prestations et un article → S), ou d'après la première
// ligne (prestation puis article → S) ; une proposition sans ligne.
test('proposition : toutes les lignes PRESTATION → S, toutes ARTICLE → B, lignes mêlées, aucune ligne ou nature absente → aucune', () => {
  const attendus: Record<string, 'B' | 'S' | null> = {
    'une prestation': 'S', 'trois prestations': 'S', 'un article': 'B', 'deux articles': 'B', 'article puis prestation': null,
    'prestation puis article': null, 'deux prestations et un article': null, 'deux articles et une prestation': null, 'aucune ligne': null,
    'nature absente': null,
  };
  for (const [cas, natures] of NATURES) assert.equal(categorieDeduite(natures), attendus[cas], cas);
});

test('nature des lignes : lue telle quelle, une nature absente ou nulle devient une chaîne vide (aucune proposition)', () => {
  assert.deepEqual(naturesDesLignes([{ nature: 'ARTICLE' }, { nature: 'PRESTATION' }, { nature: null }, {}]), ['ARTICLE', 'PRESTATION', '', '']);
  assert.equal(categorieDeduite(naturesDesLignes([{ nature: 'PRESTATION' }, {}])), null);
});

test('code de catégorie : seuls B, S et M sont admis, ni minuscule, ni vide, ni clé héritée de l’objet', () => {
  for (const code of ['B', 'S', 'M']) assert.equal(estCategorie(code), true, code);
  for (const code of ['b', 's', 'm', '', ' B', 'BS', 'X', 'toString', '__proto__', null, undefined, 1]) assert.equal(estCategorie(code), false, String(code));
});

// RF-1a, « un choix devenu contraire aux lignes » ; MC-25 : écart = choix fait ET différent d'une proposition. Lectures écartées :
// un écart pour tout choix fait (lignes mêlées et choix M), un écart quand le choix égale la proposition, un écart sans choix.
test('écart : seulement pour un choix fait qui diffère d’une proposition ; ni sans choix, ni pour le choix égal à la proposition, ni sans proposition', () => {
  const cas: [string, string[], string | null, boolean][] = [
    ['articles, choix S', ['ARTICLE', 'ARTICLE'], 'S', true],
    ['articles, choix M', ['ARTICLE'], 'M', true],
    ['prestations, choix B', ['PRESTATION'], 'B', true],
    ['prestations, choix M', ['PRESTATION'], 'M', true],
    ['articles, choix B', ['ARTICLE'], 'B', false],
    ['prestations, choix S', ['PRESTATION', 'PRESTATION'], 'S', false],
    ['articles, sans choix', ['ARTICLE'], null, false],
    ['lignes mêlées, choix M', ['ARTICLE', 'PRESTATION'], 'M', false],
    ['lignes mêlées, choix S', ['ARTICLE', 'PRESTATION'], 'S', false],
    ['lignes mêlées, sans choix', ['ARTICLE', 'PRESTATION'], null, false],
  ];
  for (const [libelle, natures, choix, ecart] of cas) assert.equal(etatCategorie(natures, choix).ecart, ecart, libelle);
});

// MC-25 (RI-2/C : l'émission en est refusée) : « à choisir » = aucune proposition ET aucun choix. Lectures écartées : « à choisir » dès que les
// lignes sont mêlées, même avec un choix ; « à choisir » quand une proposition existe sans choix.
test('« à choisir » : lignes mêlées (ou aucune ligne) sans choix seulement ; un choix ou une proposition le retire', () => {
  assert.equal(etatCategorie(['ARTICLE', 'PRESTATION'], null).aChoisir, true);
  assert.equal(etatCategorie([], null).aChoisir, true);
  for (const choix of ['B', 'S', 'M']) assert.equal(etatCategorie(['ARTICLE', 'PRESTATION'], choix).aChoisir, false, choix);
  assert.equal(etatCategorie(['ARTICLE'], null).aChoisir, false);
  assert.equal(etatCategorie(['PRESTATION'], null).aChoisir, false);
});

test('état de la catégorie : proposition, choix, retenue ; un choix vide ou inconnu vaut absence de choix', () => {
  assert.deepEqual(etatCategorie(['ARTICLE'], null), { proposition: 'B', choix: null, retenue: 'B', ecart: false, aChoisir: false });
  assert.deepEqual(etatCategorie(['ARTICLE'], 'S'), { proposition: 'B', choix: 'S', retenue: 'S', ecart: true, aChoisir: false });
  assert.deepEqual(etatCategorie(['ARTICLE', 'PRESTATION'], null), { proposition: null, choix: null, retenue: null, ecart: false, aChoisir: true });
  assert.deepEqual(etatCategorie(['ARTICLE', 'PRESTATION'], 'M'), { proposition: null, choix: 'M', retenue: 'M', ecart: false, aChoisir: false });
  for (const choix of ['', undefined, 'X', 'b', 'toString']) {
    assert.deepEqual(etatCategorie(['PRESTATION'], choix), { proposition: 'S', choix: null, retenue: 'S', ecart: false, aChoisir: false }, String(choix));
  }
});

// Cadrage, § 2.2 : textes exacts des rappels et de l'option « Proposition d’après les lignes », apostrophe typographique. « À choisir » :
// texte du lot RI-2/C (N6 du contrôle du cadrage, choix par défaut, à confirmer), qui dit le refus d'après la catégorie enregistrée.
test('textes du panneau : rappel d’écart, « À choisir », option de la proposition, aide de la date et renvoi aux mentions de l’échéance', () => {
  assert.equal(RAPPEL_ECART, 'La catégorie choisie s’écarte de la proposition d’après les lignes : elle sera retenue à l’émission.');
  assert.equal(RAPPEL_A_CHOISIR, 'À choisir : l’émission sera refusée tant qu’aucune catégorie d’opération n’est enregistrée sur ce brouillon.');
  assert.equal(OPTION_PROPOSITION, 'Proposition d’après les lignes');
  assert.equal(SUFFIXE_ECART, ' — s’écarte de la proposition d’après les lignes');
  assert.equal(AIDE_DATE_PRESTATION, 'Pour des travaux sur plusieurs jours, la date de la dernière intervention. Obligatoire pour émettre la facture d’un client particulier.');
  // Aide de la catégorie (lecture de #868 : aucun montant changé ; imprimée depuis le lot « PDF des factures et des avoirs »,
  // exception à Q12 A décidée par Nelson le 15-12-2026, « Oui aux deux ») ; le texte est celui du code.
  assert.equal(AIDE_CATEGORIE, 'La catégorie d’opération ne change aucun montant ; elle est imprimée sur la facture et sur ses avoirs.');
  // MC-26 : le panneau nomme « Mentions de l’échéance ».
  assert.ok(RENVOI_MENTIONS_ECHEANCE.includes('« Mentions de l’échéance »'), RENVOI_MENTIONS_ECHEANCE);
  assert.equal(libelleProposition('B'), 'Livraison de biens');
  assert.equal(libelleProposition('S'), 'Prestation de services');
  assert.equal(libelleProposition(null), 'Aucune : les lignes mêlent prestations et articles');
  for (const texte of [RAPPEL_ECART, RAPPEL_A_CHOISIR, OPTION_PROPOSITION, SUFFIXE_ECART, AIDE_DATE_PRESTATION, AIDE_CATEGORIE, RENVOI_MENTIONS_ECHEANCE, REFUS_PERIODE_PAIRE, libelleProposition(null)]) {
    assert.ok(!texte.includes('\''), `apostrophe droite dans « ${texte} »`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Ligne d'un brouillon dans la liste (cadrage, § 2, périmètre 1 bis ; MC-29 ; critères 2 et 3)
// ---------------------------------------------------------------------------------------------------------------------

test('ligne de la liste : proposition, choix, choix qui s’écarte, « à choisir », aux textes exacts du cadrage', () => {
  const cas: [string, string[], string | null, string][] = [
    ['articles sans choix', ['ARTICLE', 'ARTICLE'], null, 'Catégorie d’opération : Livraison de biens (proposition)'],
    ['prestations sans choix', ['PRESTATION'], null, 'Catégorie d’opération : Prestation de services (proposition)'],
    ['articles, choix S', ['ARTICLE', 'ARTICLE'], 'S', 'Catégorie d’opération : Prestation de services (choix) — s’écarte de la proposition d’après les lignes'],
    ['prestations, choix M', ['PRESTATION'], 'M', 'Catégorie d’opération : Livraison de biens et prestation de services (choix) — s’écarte de la proposition d’après les lignes'],
    ['articles, choix B', ['ARTICLE'], 'B', 'Catégorie d’opération : Livraison de biens (choix)'],
    ['lignes mêlées, choix M', ['PRESTATION', 'ARTICLE'], 'M', 'Catégorie d’opération : Livraison de biens et prestation de services (choix)'],
    ['lignes mêlées, choix B', ['PRESTATION', 'ARTICLE'], 'B', 'Catégorie d’opération : Livraison de biens (choix)'],
    ['lignes mêlées sans choix', ['PRESTATION', 'ARTICLE'], null, 'Catégorie d’opération : à choisir'],
    ['choix inconnu sur des articles', ['ARTICLE'], 'X', 'Catégorie d’opération : Livraison de biens (proposition)'],
  ];
  for (const [libelle, natures, choix, attendu] of cas) {
    const ligne = ligneCategorieListe(natures, choix);
    assert.equal(ligne, attendu, libelle);
    // Critère 8 : aucun code B, S ou M affiché, apostrophe typographique.
    assert.doesNotMatch(ligne, /(^|[^\p{L}])[BSM]([^\p{L}]|$)/u, `code affiché : ${ligne}`);
    assert.ok(!ligne.includes('\''), ligne);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Valeurs initiales de la saisie (cadrage, § 2.2 et § 5 : « valeurs initiales en JJ-MM-AAAA depuis l'ISO »)
// ---------------------------------------------------------------------------------------------------------------------

// Lecture écartée : la date lue par `new Date(...)` au fuseau du processus (UTC−9 sous test:unit), qui rendrait la veille.
test('valeurs initiales : dates ISO de l’API en JJ-MM-AAAA sans décalage de fuseau, chaîne vide pour une valeur absente, catégorie inconnue écartée', () => {
  assert.deepEqual(saisieDeLaPiece({
    periodeDebut: '2025-03-01T00:00:00.000Z', periodeFin: '2025-03-31T00:00:00.000Z', datePrestation: '2025-03-15T00:00:00.000Z',
    referenceAchat: 'BC-2025-042', categorieOperation: 'S',
  }), { periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '15-03-2025', referenceAchat: 'BC-2025-042', categorieOperation: 'S' });
  assert.deepEqual(saisieDeLaPiece({ periodeDebut: '2025-01-01', periodeFin: null, datePrestation: undefined, referenceAchat: null, categorieOperation: null }),
    { periodeDebut: '01-01-2025', periodeFin: '', datePrestation: '', referenceAchat: '', categorieOperation: '' });
  assert.deepEqual(saisieDeLaPiece({}), saisie());
  assert.equal(saisieDeLaPiece({ categorieOperation: 'X' }).categorieOperation, '');
  assert.equal(saisieDeLaPiece({ categorieOperation: 'M' }).categorieOperation, 'M');
});

// ---------------------------------------------------------------------------------------------------------------------
// Contrôles avant l'envoi (cadrage, § 2.2 ; critère 4) : messages exacts du serveur, dans son ordre
// ---------------------------------------------------------------------------------------------------------------------

test('contrôles : rien de saisi, une date de la prestation seule ou une période complète avec sa date passent', () => {
  assert.equal(controleEnTete(saisie(), false), null);
  assert.equal(controleEnTete(saisie({ datePrestation: '15-03-2025' }), false), null);
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-03-2025', periodeFin: '31-03-2025' }), false), null);
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '15-03-2025' }), false), null);
  // Espaces de bord retirés, comme à l'envoi.
  assert.equal(controleEnTete(saisie({ periodeDebut: ' 01-03-2025 ', periodeFin: '31-03-2025 ', datePrestation: ' 15-03-2025' }), false), null);
  // Une référence ou une catégorie ne se contrôle pas ici : le serveur reste juge (100 caractères, caractères de contrôle).
  assert.equal(controleEnTete(saisie({ referenceAchat: 'x'.repeat(150), categorieOperation: 'M' }), false), null);
});

// Lectures écartées : une date ISO admise à l'écran (le serveur l'admet, mais la saisie est en JJ-MM-AAAA, comme les mentions
// de l'échéance) ; une date inexistante normalisée par `Date` (31-02 → 03-03) ; un 29 février refusé une année bissextile.
test('contrôles : date mal formée ou inexistante, dans l’un des trois champs, refusée au message exact du serveur', () => {
  for (const champ of CHAMPS_DATES_EN_TETE) {
    for (const valeur of ['2025-03-15', '15/03/2025', '1-3-2025', '15-03-25', '31-02-2025', '29-02-2025', '00-03-2025', '15-13-2025', '15-03-0000', 'demain']) {
      assert.equal(controleEnTete(saisie({ [champ]: valeur }), false), REFUS_DATES_MENTIONS, `${champ} ${valeur}`);
    }
  }
  assert.equal(controleEnTete(saisie({ datePrestation: '29-02-2024' }), false), null, '29 février d’une année bissextile');
});

test('contrôles : une période donnée par sa seule date de début ou de fin est refusée, avec ou sans date de la prestation', () => {
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-03-2025' }), false), REFUS_PERIODE_PAIRE);
  assert.equal(controleEnTete(saisie({ periodeFin: '31-03-2025' }), false), REFUS_PERIODE_PAIRE);
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-03-2025', datePrestation: '15-03-2025' }), false), REFUS_PERIODE_PAIRE);
  // Une borne faite d'espaces est vide.
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-03-2025', periodeFin: '   ' }), false), REFUS_PERIODE_PAIRE);
});

// Lecture écartée : une comparaison des textes JJ-MM-AAAA, et non des jours. Le 02-01-2025 précède le 01-02-2025, mais son
// texte est « plus grand » : une comparaison de textes refuserait la première période et admettrait la seconde.
test('contrôles : période inversée refusée en comparant les jours, et non les textes JJ-MM-AAAA ; une période d’un jour passe', () => {
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-02-2025', periodeFin: '02-01-2025' }), false), REFUS_PERIODE_INVERSEE);
  assert.equal(controleEnTete(saisie({ periodeDebut: '02-01-2025', periodeFin: '01-02-2025' }), false), null);
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-01-2026', periodeFin: '31-12-2025' }), false), REFUS_PERIODE_INVERSEE);
  // Une période d'un jour (début = fin) : lecture écartée, une comparaison stricte qui la refuserait.
  assert.equal(controleEnTete(saisie({ periodeDebut: '15-03-2025', periodeFin: '15-03-2025', datePrestation: '15-03-2025' }), false), null);
});

// Lectures écartées : des bornes exclues (date au premier ou au dernier jour refusée) ; une comparaison des textes JJ-MM-AAAA
// (le 25-01-2025 tombe dans la période du 05-01-2025 au 20-02-2025, mais son texte est « plus grand » que la fin).
test('contrôles : date de la prestation hors période refusée, bornes comprises dans la période, message aux dates saisies', () => {
  const periode = { periodeDebut: '01-03-2025', periodeFin: '31-03-2025' };
  const message = 'La date de la prestation doit tomber dans la période couverte (du 01-03-2025 au 31-03-2025).';
  assert.equal(controleEnTete(saisie({ ...periode, datePrestation: '01-04-2025' }), false), message);
  assert.equal(controleEnTete(saisie({ ...periode, datePrestation: '28-02-2025' }), false), message);
  assert.equal(controleEnTete(saisie({ ...periode, datePrestation: '15-03-2026' }), false), message);
  assert.equal(controleEnTete(saisie({ ...periode, datePrestation: '01-03-2025' }), false), null);
  assert.equal(controleEnTete(saisie({ ...periode, datePrestation: '31-03-2025' }), false), null);
  assert.equal(controleEnTete(saisie({ periodeDebut: '05-01-2025', periodeFin: '20-02-2025', datePrestation: '25-01-2025' }), false), null);
  assert.equal(controleEnTete(saisie({ periodeDebut: '05-01-2025', periodeFin: '20-02-2025', datePrestation: '21-02-2025' }), false),
    'La date de la prestation doit tomber dans la période couverte (du 05-01-2025 au 20-02-2025).');
  // Le message reprend les dates saisies, espaces de bord retirés.
  assert.equal(controleEnTete(saisie({ periodeDebut: ' 01-03-2025', periodeFin: '31-03-2025 ', datePrestation: '01-04-2025' }), false), message);
});

// Ordre du serveur (routesBrouillon.ts) : format, bornes par paire, période inversée, date hors période.
test('contrôles : le premier refus est rendu dans l’ordre du serveur (format, paire, inversion, hors période)', () => {
  assert.equal(controleEnTete(saisie({ periodeDebut: '31-02-2025', datePrestation: '15-03-2025' }), false), REFUS_DATES_MENTIONS, 'format avant paire');
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-04-2025', periodeFin: '01-03-2025', datePrestation: '2025-03-15' }), false), REFUS_DATES_MENTIONS, 'format avant inversion');
  assert.equal(controleEnTete(saisie({ periodeFin: '31-03-2025', datePrestation: '01-05-2025' }), false), REFUS_PERIODE_PAIRE, 'paire avant hors période');
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-04-2025', periodeFin: '01-03-2025', datePrestation: '01-05-2025' }), false), REFUS_PERIODE_INVERSEE, 'inversion avant hors période');
});

// MC-26 : sur un brouillon d'échéance, le panneau n'envoie aucune date ; il n'en contrôle donc aucune.
test('contrôles : brouillon d’échéance, aucune date contrôlée (elles restent dans « Mentions de l’échéance »)', () => {
  assert.equal(controleEnTete(saisie({ periodeDebut: '31-02-2025', periodeFin: '', datePrestation: '2025-03-15' }), true), null);
  assert.equal(controleEnTete(saisie({ periodeDebut: '01-04-2025', periodeFin: '01-03-2025' }), true), null);
});

// ---------------------------------------------------------------------------------------------------------------------
// Champs envoyés (cadrage, § 2.2 : « seuls les champs modifiés » ; vide → null ; référence rognée)
// ---------------------------------------------------------------------------------------------------------------------

const INITIALES = saisie({ periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '15-03-2025', referenceAchat: 'BC-42', categorieOperation: 'S' });

test('champs envoyés : rien de changé, ou seulement des espaces ajoutés, donne un objet vide', () => {
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES }, false), {});
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, referenceAchat: '  BC-42 ', datePrestation: ' 15-03-2025 ' }, false), {});
  assert.deepEqual(champsEnTeteModifies(saisie(), saisie({ referenceAchat: '   ', periodeDebut: ' ' }), false), {});
});

// Lecture écartée : un envoi de tous les champs (le serveur journalise chaque champ reçu qui change, et refuse un brouillon
// d'échéance dont une date serait effacée).
test('champs envoyés : seul le champ changé part, date telle que saisie en JJ-MM-AAAA, référence rognée', () => {
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, datePrestation: '20-03-2025' }, false), { datePrestation: '20-03-2025' });
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, datePrestation: ' 20-03-2025 ' }, false), { datePrestation: '20-03-2025' });
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, referenceAchat: '  BC-43  ' }, false), { referenceAchat: 'BC-43' });
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, categorieOperation: 'M' }, false), { categorieOperation: 'M' });
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, periodeDebut: '02-03-2025', periodeFin: '30-03-2025' }, false), { periodeDebut: '02-03-2025', periodeFin: '30-03-2025' });
  assert.deepEqual(champsEnTeteModifies(saisie(), saisie({ referenceAchat: 'BC-1', categorieOperation: 'B', datePrestation: '01-01-2025' }), false),
    { datePrestation: '01-01-2025', referenceAchat: 'BC-1', categorieOperation: 'B' });
});

// Lecture écartée : une chaîne vide envoyée (le serveur refuserait une date vide ; une référence vide doit être effacée).
test('champs envoyés : un champ vidé part à null (date, référence faite d’espaces) ; « Proposition d’après les lignes » efface le choix', () => {
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, datePrestation: '' }, false), { datePrestation: null });
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, periodeDebut: '', periodeFin: '  ' }, false), { periodeDebut: null, periodeFin: null });
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, referenceAchat: '   ' }, false), { referenceAchat: null });
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, categorieOperation: '' }, false), { categorieOperation: null });
});

// MC-26 : brouillon d'échéance, catégorie et référence seulement ; une date changée n'est jamais envoyée.
test('champs envoyés : brouillon d’échéance, catégorie et référence seulement, jamais une date', () => {
  const modifiee = { ...INITIALES, periodeDebut: '', datePrestation: '20-03-2025', referenceAchat: ' BC-99 ', categorieOperation: 'M' as const };
  assert.deepEqual(champsEnTeteModifies(INITIALES, modifiee, true), { referenceAchat: 'BC-99', categorieOperation: 'M' });
  assert.deepEqual(champsEnTeteModifies(INITIALES, { ...INITIALES, datePrestation: '20-03-2025' }, true), {});
});

// ---------------------------------------------------------------------------------------------------------------------
// Lecture seule (cadrage, § 2, périmètre 3 ; critères 2, 3 et 6)
// ---------------------------------------------------------------------------------------------------------------------

test('lecture seule : catégorie retenue par son libellé, référence, période « du … au … » et date en JJ-MM-AAAA', () => {
  assert.deepEqual(lectureEnTete({
    categorieOperation: 'S', referenceAchat: 'BC-2025-042', periodeDebut: '2025-03-01T00:00:00.000Z', periodeFin: '2025-03-31T00:00:00.000Z',
    datePrestation: '2025-03-15T00:00:00.000Z',
  }), [
    { libelle: 'Catégorie d’opération', valeur: 'Prestation de services' },
    { libelle: 'Référence du bon de commande', valeur: 'BC-2025-042' },
    { libelle: 'Période couverte', valeur: 'du 01-03-2025 au 31-03-2025' },
    { libelle: 'Date de la prestation', valeur: '15-03-2025' },
  ]);
});

test('lecture seule : « Non renseignée » pour chaque valeur absente, dont la catégorie d’une pièce émise sans catégorie', () => {
  assert.equal(ABSENTE, 'Non renseignée');
  assert.deepEqual(lectureEnTete({ categorieOperation: null, referenceAchat: null, periodeDebut: null, periodeFin: null, datePrestation: null }).map((e) => e.valeur),
    [ABSENTE, ABSENTE, ABSENTE, ABSENTE]);
  assert.deepEqual(lectureEnTete({}).map((e) => e.valeur), [ABSENTE, ABSENTE, ABSENTE, ABSENTE]);
  assert.deepEqual(lectureEnTete({ referenceAchat: '' }).map((e) => e.valeur)[1], ABSENTE);
});

test('libellé d’une catégorie enregistrée : libellé du serveur, « Non renseignée » sans valeur, un code inconnu affiché tel quel', () => {
  assert.equal(libelleCategorieOperation('B'), 'Livraison de biens');
  assert.equal(libelleCategorieOperation('S'), 'Prestation de services');
  assert.equal(libelleCategorieOperation('M'), 'Livraison de biens et prestation de services');
  assert.equal(libelleCategorieOperation(null), ABSENTE);
  assert.equal(libelleCategorieOperation(undefined), ABSENTE);
  assert.equal(libelleCategorieOperation(''), ABSENTE);
  for (const code of ['Z', 'toString', '__proto__']) assert.equal(libelleCategorieOperation(code), code, code);
});

// Lot K-2c (PR #986) : calendrier de la société (server/src/commun/calendrier.ts, importé de `dist`), fonctions pures, sans base
// de données. Le réglage par l'API, l'état et les passages sont éprouvés sur PostgreSQL par
// contrats-recurrents-facturation-automatique.test.mjs.
//
// Décisions et choix appliqués :
//  - réponse de Nelson du 22-12-2026 (10:32:22 UTC ; issue #980, commentaire 7948021876) à Q-981-1, « Quand émettre la facture
//    d'une période prévue un week-end ou un jour férié ? », mot pour mot : « Le jour ouvré suivant » ;
//  - C1 (choix par défaut, à confirmer) : jours ouvrés réglables, numérotés comme la norme ISO (1 = lundi … 7 = dimanche), du
//    lundi au vendredi à l'installation ;
//  - C2 (choix par défaut, à confirmer) : liste fermée de treize jours fériés calculés chaque année, les onze jours fériés légaux
//    retenus à l'installation, le vendredi saint et le 26 décembre (Alsace-Moselle) non retenus.
//
// Méthode : les dates de Pâques sont relevées en dur (table publiée du calendrier grégorien) et recalculées par un témoin écrit
// ici, l'algorithme d'Oudin (1940), distinct de celui du code (Meeus, Jones et Butcher), comparé au code de 1583 à 4099 ; les jours
// mobiles sont relus en dur pour cinq années. Les codes, leur ordre et les valeurs de l'installation sont comparés au texte de la
// migration 20261222120000, au schéma Prisma et à la liste des écrans (client/src/lib/calendrier.ts).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { describe } from 'node:test';

const calendrier = await import('../dist/src/commun/calendrier.js');
const {
  dimancheDePaques, JOURS_FERIES, CODES_JOURS_FERIES, JOURS_OUVRES_PAR_DEFAUT, JOURS_FERIES_PAR_DEFAUT, jourDeLaSemaine, estJourFerie,
  estJourOuvre, premierJourOuvre, jourOuvreSuivant, lireJoursOuvres, lireJoursFeries, REFUS_JOURS_OUVRES, REFUS_JOURS_FERIES,
} = calendrier;

const TITRE = 'Lot K-2c : calendrier de la société (jours ouvrés, jours fériés, Pâques et jours mobiles, prochain jour ouvré, lecture de la saisie), fonctions pures de dist';
const CODES = ['JOUR_DE_L_AN', 'VENDREDI_SAINT', 'LUNDI_DE_PAQUES', 'FETE_DU_TRAVAIL', 'VICTOIRE_1945', 'ASCENSION', 'LUNDI_DE_PENTECOTE', 'FETE_NATIONALE', 'ASSOMPTION', 'TOUSSAINT', 'ARMISTICE', 'NOEL', 'SAINT_ETIENNE'];
const LEGAUX = CODES.filter((c) => !['VENDREDI_SAINT', 'SAINT_ETIENNE'].includes(c));
const SEMAINE = [1, 2, 3, 4, 5];

// Témoin : algorithme d'Oudin (1940) pour le dimanche de Pâques grégorien, en AAAA-MM-JJ.
const paquesOudin = (annee) => {
  const g = annee % 19;
  const c = Math.floor(annee / 100);
  const h = (c - Math.floor(c / 4) - Math.floor((8 * c + 13) / 25) + 19 * g + 15) % 30;
  const i = h - Math.floor(h / 28) * (1 - Math.floor(h / 28) * Math.floor(29 / (h + 1)) * Math.floor((21 - g) / 11));
  const j = (annee + Math.floor(annee / 4) + i + 2 - c + Math.floor(c / 4)) % 7;
  const l = i - j;
  const mois = 3 + Math.floor((l + 40) / 44);
  const jour = l + 28 - 31 * Math.floor(mois / 4);
  return `${annee}-${String(mois).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
};
const date = (code, annee) => JOURS_FERIES.find((f) => f.code === code).date(annee);

describe(TITRE, () => {
  // Écarte une autre formule (Pâques julien, pleine lune astronomique, Pâques fixé au premier dimanche d'avril) et les bornes
  // du calendrier grégorien (22 mars en 1818 et 2285, 25 avril en 1943 et 2038).
  test('dimanche de Pâques : dates relevées en dur, bornes du 22 mars et du 25 avril, et accord avec l’algorithme d’Oudin de 1583 à 4099', () => {
    const relevees = {
      1818: '1818-03-22', 1943: '1943-04-25', 1954: '1954-04-18', 1981: '1981-04-19', 2000: '2000-04-23', 2008: '2008-03-23', 2011: '2011-04-24',
      2019: '2019-04-21', 2024: '2024-03-31', 2025: '2025-04-20', 2026: '2026-04-05', 2027: '2027-03-28', 2028: '2028-04-16', 2029: '2029-04-01',
      2030: '2030-04-21', 2038: '2038-04-25', 2049: '2049-04-18', 2285: '2285-03-22',
    };
    for (const [annee, attendu] of Object.entries(relevees)) {
      assert.equal(dimancheDePaques(Number(annee)), attendu, `Pâques ${annee}`);
      assert.equal(paquesOudin(Number(annee)), attendu, `témoin, Pâques ${annee}`);
    }
    const ecarts = [];
    for (let annee = 1583; annee <= 4099; annee += 1) {
      const p = dimancheDePaques(annee);
      if (p !== paquesOudin(annee)) ecarts.push(`${annee} : ${p}, ${paquesOudin(annee)} attendu`);
      if (jourDeLaSemaine(p) !== 7) ecarts.push(`${annee} : ${p} n’est pas un dimanche`);
      if (p.slice(5) < '03-22' || p.slice(5) > '04-25') ecarts.push(`${annee} : ${p} hors du 22 mars au 25 avril`);
    }
    assert.deepEqual(ecarts, []);
  });

  // Jours mobiles : vendredi saint (Pâques − 2), lundi de Pâques (+ 1), Ascension (+ 39, un jeudi), lundi de Pentecôte (+ 50).
  // Écarte l'Ascension à + 40 (un vendredi) ou + 38, la Pentecôte comptée au dimanche (+ 49), le vendredi saint à − 3.
  test('jours mobiles : vendredi saint, lundi de Pâques, Ascension et lundi de Pentecôte de 2024 à 2028', () => {
    const attendus = {
      2024: ['2024-03-29', '2024-04-01', '2024-05-09', '2024-05-20'],
      2025: ['2025-04-18', '2025-04-21', '2025-05-29', '2025-06-09'],
      2026: ['2026-04-03', '2026-04-06', '2026-05-14', '2026-05-25'],
      2027: ['2027-03-26', '2027-03-29', '2027-05-06', '2027-05-17'],
      2028: ['2028-04-14', '2028-04-17', '2028-05-25', '2028-06-05'],
    };
    for (const [annee, dates] of Object.entries(attendus)) {
      const a = Number(annee);
      assert.deepEqual(['VENDREDI_SAINT', 'LUNDI_DE_PAQUES', 'ASCENSION', 'LUNDI_DE_PENTECOTE'].map((code) => date(code, a)), dates, `jours mobiles de ${annee}`);
      assert.deepEqual(dates.map(jourDeLaSemaine), [5, 1, 4, 1], `${annee} : vendredi, lundi, jeudi, lundi`);
    }
  });

  // C2 : liste fermée de treize codes, dans l'ordre de la liste du code (celui de l'année, l'Ascension mise à part : le 06-05-2027
  // précède le 08-05) ; jours fixes ; onze légaux retenus à l'installation (ni le
  // vendredi saint, ni le 26 décembre) ; C1 : du lundi au vendredi. Comparés au texte de la migration (défauts des colonnes et
  // CHECK), au schéma Prisma et à la liste des écrans. Écarte une liste qui diffère d'un côté à l'autre (un code admis par l'API
  // et refusé par la base, ou proposé par l'écran et refusé par l'API) et un jour férié d'Alsace-Moselle retenu partout.
  test('liste fermée des treize jours fériés (ordre de la liste, jours fixes, onze légaux retenus à l’installation) et jours ouvrés de l’installation : mêmes codes et mêmes valeurs dans la migration, le schéma et les écrans', async () => {
    assert.deepEqual(JOURS_FERIES.map((f) => f.code), CODES);
    assert.deepEqual([...CODES_JOURS_FERIES], CODES);
    assert.deepEqual(JOURS_FERIES.filter((f) => f.legal).map((f) => f.code), LEGAUX);
    assert.deepEqual([...JOURS_FERIES_PAR_DEFAUT], LEGAUX);
    assert.deepEqual([...JOURS_OUVRES_PAR_DEFAUT], SEMAINE);
    for (const annee of [2026, 2027, 2032]) {
      assert.deepEqual(['JOUR_DE_L_AN', 'FETE_DU_TRAVAIL', 'VICTOIRE_1945', 'FETE_NATIONALE', 'ASSOMPTION', 'TOUSSAINT', 'ARMISTICE', 'NOEL', 'SAINT_ETIENNE'].map((c) => date(c, annee)),
        ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25', '12-26'].map((md) => `${annee}-${md}`), `jours fixes de ${annee}`);
    }
    const migration = await readFile(new URL('../prisma/migrations/20261222120000_calendrier_facturation_automatique/migration.sql', import.meta.url), 'utf8');
    const listes = [...migration.matchAll(/ARRAY\[([^\]]*)\]/g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
    const codes = (texte) => [...texte.matchAll(/'([A-Z_0-9]+)'/g)].map((m) => m[1]);
    assert.ok(listes.some((l) => l === '1, 2, 3, 4, 5'), 'migration : jours ouvrés de l’installation');
    assert.ok(listes.some((l) => l === '1, 2, 3, 4, 5, 6, 7'), 'migration : CHECK des jours ouvrés');
    assert.ok(listes.some((l) => JSON.stringify(codes(l)) === JSON.stringify(LEGAUX)), 'migration : jours fériés de l’installation');
    assert.ok(listes.some((l) => JSON.stringify(codes(l)) === JSON.stringify(CODES)), 'migration : CHECK des jours fériés');
    const schema = await readFile(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
    assert.match(schema, /joursOuvres\s+Int\[\]\s+@default\(\[1, 2, 3, 4, 5\]\)/, 'schéma : jours ouvrés');
    const defautSchema = /joursFeries\s+String\[\]\s+@default\(\[([^\]]*)\]\)/.exec(schema);
    assert.deepEqual([...(defautSchema?.[1] ?? '').matchAll(/"([A-Z_0-9]+)"/g)].map((m) => m[1]), LEGAUX, 'schéma : jours fériés');
    const ecrans = await readFile(new URL('../../client/src/lib/calendrier.ts', import.meta.url), 'utf8');
    const lignes = [...ecrans.matchAll(/\{ code: '([A-Z_0-9]+)', libelle: '[^']*', legal: (true|false) \}/g)];
    assert.deepEqual(lignes.map((m) => m[1]), CODES, 'écrans : mêmes codes, même ordre');
    assert.deepEqual(lignes.filter((m) => m[2] === 'true').map((m) => m[1]), LEGAUX, 'écrans : mêmes jours légaux');
  });

  // Jours ouvrés : jour de la semaine ISO, jour férié retenu ou non. Écarte la numérotation de getUTCDay (dimanche = 0), un jour
  // férié compté sans être retenu, un jour férié retenu ignoré quand il tombe un jour ouvré de la semaine.
  test('jour de la semaine ISO ; jour férié retenu ou non ; jour ouvré = jour de la semaine retenu et non férié', () => {
    assert.deepEqual(['2026-12-21', '2026-12-22', '2026-12-26', '2026-12-27', '2024-02-29', '2000-01-01'].map(jourDeLaSemaine), [1, 2, 6, 7, 4, 6]);
    assert.equal(estJourFerie('2027-05-06', LEGAUX), true, 'Ascension 2027 retenue');
    assert.equal(estJourFerie('2027-05-06', []), false, 'aucun jour férié retenu');
    assert.equal(estJourFerie('2026-05-14', ['ASCENSION']), true, 'Ascension 2026');
    assert.equal(estJourFerie('2027-05-14', ['ASCENSION']), false, 'le 14-05 de 2027 n’est pas l’Ascension de 2027 (date de l’année du jour)');
    assert.equal(estJourFerie('2027-03-26', LEGAUX), false, 'vendredi saint non retenu à l’installation');
    assert.equal(estJourFerie('2027-03-26', CODES), true, 'vendredi saint retenu (Alsace-Moselle)');
    const installation = { joursOuvres: SEMAINE, joursFeries: LEGAUX };
    for (const [jour, attendu, quoi] of [
      ['2027-03-26', true, 'vendredi saint, non retenu'], ['2027-03-27', false, 'samedi'], ['2027-03-28', false, 'dimanche de Pâques'],
      ['2027-03-29', false, 'lundi de Pâques'], ['2027-03-30', true, 'mardi'], ['2027-07-14', false, '14 juillet, un mercredi'],
      ['2027-12-24', true, 'vendredi 24 décembre'], ['2028-12-26', true, 'mardi 26 décembre, Saint-Étienne non retenue'],
    ]) assert.equal(estJourOuvre(jour, installation), attendu, quoi);
    assert.equal(estJourOuvre('2027-03-27', { joursOuvres: [6], joursFeries: [] }), true, 'samedi retenu');
    assert.equal(estJourOuvre('2027-07-14', { joursOuvres: [1, 2, 3, 4, 5, 6, 7], joursFeries: [] }), true, '14 juillet non retenu');
  });

  // Prochain jour ouvré : `premierJourOuvre` compte le jour donné, `jourOuvreSuivant` commence le lendemain ; il saute le
  // week-end et les jours fériés retenus enchaînés ; un calendrier sans jour ouvré rend null (la base le refuse). Écarte le
  // lendemain pris d'office ; un saut du week-end seul (lundi de Pâques) ou du jour férié seul ; une boucle sans fin.
  test('prochain jour ouvré : au-delà du week-end et des jours fériés retenus enchaînés ; jour donné compris ou exclu ; null sans jour ouvré', () => {
    const installation = { joursOuvres: SEMAINE, joursFeries: LEGAUX };
    const alsace = { joursOuvres: SEMAINE, joursFeries: CODES };
    for (const [jour, calendrierDuCas, attendu, quoi] of [
      ['2027-03-26', installation, '2027-03-30', 'vendredi saint ouvré : suivant après le week-end et le lundi de Pâques'],
      ['2027-03-25', alsace, '2027-03-30', 'Alsace-Moselle : jeudi, puis vendredi saint, week-end et lundi de Pâques'],
      ['2027-12-24', installation, '2027-12-27', 'vendredi 24-12 : lundi 27'],
      ['2028-12-22', installation, '2028-12-26', 'vendredi 22-12-2028 : Noël le lundi, mardi 26'],
      ['2028-12-22', alsace, '2028-12-27', 'Alsace-Moselle : Noël puis Saint-Étienne'],
      ['2026-12-31', installation, '2027-01-04', 'jeudi 31-12-2026 : 1er janvier un vendredi, puis le week-end'],
      // Audit des montants de #986 (remarque T2) : départ en 2028, arrivée sur le 1er janvier 2029, un lundi : les jours fériés sont
      // ceux de l'année du jour essayé, et non de l'année du départ.
      ['2028-12-29', installation, '2029-01-02', 'vendredi 29-12-2028 : le week-end, puis le 1er janvier 2029, un lundi'],
      ['2027-05-05', installation, '2027-05-07', 'veille de l’Ascension'],
      ['2027-05-14', installation, '2027-05-18', 'vendredi avant la Pentecôte'],
    ]) assert.equal(jourOuvreSuivant(jour, calendrierDuCas), attendu, quoi);
    assert.equal(premierJourOuvre('2027-03-30', installation), '2027-03-30', 'premierJourOuvre : le jour donné, s’il est ouvré');
    assert.equal(premierJourOuvre('2027-03-27', installation), '2027-03-30');
    assert.equal(premierJourOuvre('2028-12-30', installation), '2029-01-02', 'premierJourOuvre : samedi 30-12-2028, jusqu’au mardi 02-01-2029 (année du jour essayé)');
    assert.equal(jourOuvreSuivant('2027-03-30', installation), '2027-03-31', 'jourOuvreSuivant : jamais le jour donné');
    assert.equal(jourOuvreSuivant('2027-03-27', { joursOuvres: [7], joursFeries: [] }), '2027-03-28', 'dimanche seul retenu');
    assert.equal(premierJourOuvre('2027-03-27', { joursOuvres: [], joursFeries: [] }), null, 'aucun jour ouvré : null');
    assert.equal(jourOuvreSuivant('2027-03-27', { joursOuvres: [], joursFeries: [] }), null);
  });

  // Lecture de la saisie (PUT /api/parametres) : jours ouvrés, au moins un, entiers de 1 à 7, rangés sans doublon ; jours fériés,
  // codes de la liste fermée (liste vide admise), rangés dans l'ordre de l'année, sans doublon ; sinon null (refus en 400, avec
  // les textes ci-dessous). Écarte une liste vide de jours ouvrés admise ; une chaîne ou un décimal lus comme un jour ; un code
  // en minuscules ou inventé ; l'ordre de la saisie gardé.
  test('lecture de la saisie : jours ouvrés et jours fériés admis rangés sans doublon, refusés hors liste ; textes des refus', () => {
    assert.deepEqual(lireJoursOuvres([5, 1, 3, 3]), [1, 3, 5]);
    assert.deepEqual(lireJoursOuvres([7]), [7]);
    assert.deepEqual(lireJoursOuvres([7, 6, 5, 4, 3, 2, 1, 1]), [1, 2, 3, 4, 5, 6, 7]);
    for (const valeur of [[], [0], [8], [-1], [1.5], ['1'], [null], [1, undefined], [NaN], '1,2', 1, null, undefined, {}, true]) {
      assert.equal(lireJoursOuvres(valeur), null, `jours ouvrés ${JSON.stringify(valeur)}`);
    }
    assert.deepEqual(lireJoursFeries([]), []);
    assert.deepEqual(lireJoursFeries(['NOEL', 'JOUR_DE_L_AN', 'NOEL', 'SAINT_ETIENNE']), ['JOUR_DE_L_AN', 'NOEL', 'SAINT_ETIENNE']);
    assert.deepEqual(lireJoursFeries([...CODES].reverse()), CODES);
    for (const valeur of [['noel'], ['PAQUES'], ['NOEL', 'FETE_DES_MERES'], [null], [1], 'NOEL', null, undefined, {}, true]) {
      assert.equal(lireJoursFeries(valeur), null, `jours fériés ${JSON.stringify(valeur)}`);
    }
    assert.equal(REFUS_JOURS_OUVRES, 'Les jours ouvrés se choisissent parmi les jours de la semaine (au moins un).');
    assert.equal(REFUS_JOURS_FERIES, 'Les jours fériés se choisissent dans la liste proposée par Iris.');
  });
});

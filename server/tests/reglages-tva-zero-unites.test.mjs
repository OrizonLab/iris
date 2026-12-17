// Sous-lot FE-2b-1 (serveur) : réglages des cas de TVA à 0 % et de la correspondance des unités, listes officielles (cadrage
// FE-2b v3 du 13-12-2026 : § 4.2 à § 4.4, § 5, § 7 ; critères C1 à C4 du § 10.1 ; fichier prévu au § 10.2,
// « reglages-tva-zero-unites.test.mjs » : droits pour chaque type de compte, deux routes de lecture comprises ; validation,
// N-1, N-2, N-3 ; CHECK ; journal et protection ; verrous).
//
// Décisions appliquées : Q5 A (correspondance « unité de la société → code », vide à l'installation) et Q6 A (liste des cas de
// 0 %), réponses de Nelson du 06-12-2026, lecture retenue, à confirmer ; QC3 A (journal d'un référentiel de facturation gardé
// « au moins six ans », mis en œuvre à dix ans par #811). Choix par défaut, à confirmer : M-1 (écriture, liste complète,
// correspondances et listes officielles réservées à l'administration ; cas actifs lus par la gestion des factures), M-2 (type
// PARAMETRES), M-3 (un cas se désactive, il ne se supprime pas), M-4 (unité exacte, nettoyée des espaces de bord, sensible à la
// casse), M-11 (libellé d'un cas unique, mention obligatoire, textes de 500 caractères au plus), N-1, N-2 et N-3 de l'avis de
// l'expert-comptable du 13-12-2026 (§ 4.2 et § 4.4), M-15 (« Autoliquidation », casse comprise), N-11 de son avis sur le code
// du même jour (AE limité aux deux codes de l'autoliquidation, refusés avec E).
//
// Chaque refus est prouvé sans aucune écriture (empreinte de toute la base, aides/facture-echeance.mjs). Le contrat de l'API
// (chemins ; statuts et forme des réponses que le cadrage ne fixe pas, vérifiés sur le code) est dans aides/lignes-tva-zero.mjs.
// Fichier propre au lot, avec sa base jetable ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
//
// Sous-lot FE-2b-2 (cadrage FE-2b-2 v2 du 13-12-2026, § 2.6, § 2.7, critères D11 et D12, tests du § 8.1), en fin de fichier :
//  - MB-1 (#861, N-12 de l'avis de l'expert-comptable sur le code de FE-2b-1 ; règle 5, choix par défaut, à confirmer) : la
//    catégorie et le code VATEX d'un cas porté par un brouillon ne changent pas (409, message du § 2.7), sans écriture ni
//    journal ; le libellé, le texte du motif et la mention se changent, même quand le corps renvoie la catégorie et le code
//    inchangés ; une fois le cas retiré du brouillon, ou le brouillon émis, la catégorie se change ; une écriture concurrente
//    qui pose le cas sur un brouillon fait attendre la modification, qui refuse ensuite (§ 2.7, « Concurrence ») ;
//  - messages de #862, N2 et N3 (D12) : catégorie inconnue et catégorie S en « libellé (code) », taux en écriture française ;
//    « code d’unité » pour le doublon, le refus des clés et le journal (MB-3, choix par défaut, à confirmer) ; « « actif »
//    doit valoir true ou false. » gardé (MB-4, choix par défaut, à confirmer).
// Aucune option sans réponse de Nelson (FE-2b Q1 à Q4) n'est en jeu ici.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, banc, randomUUID } from './aides/facture-echeance.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import {
  CATEGORIES_CAS, CHAMPS_CAS, CODE_DE_CATEGORIE, MESSAGES, PAIRES_AVIS, ROUTES_FE2B, STATUTS, chargerListes, donneesCas, insererCasSql, ligneSaisie, normal,
  normaliserPaires, outilsFe2b,
} from './aides/lignes-tva-zero.mjs';

const TITRE = 'FE-2b-1 : réglages des cas de TVA à 0 % et de la correspondance des unités, listes officielles (cadrage FE-2b v3, C1 à C4)';

// Libellés du journal d'administration (§ 5), comparés après normal() (espaces insécables, apostrophe droite).
const cibleCas = (libelle) => `Cas de TVA à 0 % « ${libelle} »`;
const cibleUnite = (unite) => `Code d'unité « ${unite} »`;
// Messages de la base, inchangés par le lot (api.test.mjs, bloc NC-2).
const MESSAGE_IMMUABLE = 'Journal des paramètres et des droits immuable : modification interdite';
const MESSAGE_DUREE = 'Journal des paramètres et des droits : une entrée ne se supprime qu\'au-delà de la durée de conservation';

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2b_reglages');
    const o = outilsFe2b(b);
    let listes;
    let journalExports;
    before(async () => {
      listes = await chargerListes();
      journalExports = await import('../dist/src/commun/journal-administration.js');
    });

    // Corps rendus par les routes de liste : un tableau (forme non fixée par le cadrage, celle du code).
    const liste = async (chemin, code) => {
      const corps = await b.ok(b.appeler('get', chemin, undefined, b.par(code)));
      assert.ok(Array.isArray(corps), `${chemin} par ${code} : un tableau est attendu (${JSON.stringify(corps).slice(0, 200)})`);
      return corps;
    };
    const verifierEntree = (entree, { action, cibleId, cible, auteurId }) => {
      assert.deepEqual([entree.domaine, entree.type, entree.action, entree.cibleId], ['REGLAGES', 'PARAMETRES', action, cibleId], JSON.stringify(entree));
      assert.equal(normal(entree.cibleLibelle), normal(cible), `${action} : libellé de la cible`);
      if (auteurId) assert.equal(entree.auteurId, auteurId, `${action} : auteur`);
    };

    // ------------------------------------------------------------------------------------------------------------------
    // C1 : listes vides à l'installation (Q5 A, Q6 A ; CLAUDE.md : « catalogue et plan comptable initialement vides »).
    // ------------------------------------------------------------------------------------------------------------------

    // Premier test du fichier, sur une base migrée neuve : aucune valeur par défaut, aucun amorçage (§ 5 : le contenu proposé à
    // l'installation « n'entre pas dans le code »). Écarte un cas ou un code d'unité semé par la migration ou par initDb.
    test('à l’installation, la liste des cas de TVA à 0 % et la correspondance des unités sont vides, en base comme par l’API (C1)', async () => {
      assert.equal(await o.nombreDeCas(), 0, 'aucun cas en base');
      assert.deepEqual(await o.correspondancesEnBase(), [], 'aucune correspondance en base');
      for (const code of ADMINISTRATION) {
        assert.deepEqual(await liste(ROUTES_FE2B.cas, code), [], `${code} : liste complète des cas`);
        assert.deepEqual(await liste(ROUTES_FE2B.casActifs, code), [], `${code} : cas actifs`);
        assert.deepEqual(await liste(ROUTES_FE2B.correspondances, code), [], `${code} : correspondances`);
      }
      for (const code of ASSISTANTES) assert.deepEqual(await liste(ROUTES_FE2B.casActifs, code), [], `${code} : cas actifs`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // C2 : cycle d'un cas et d'une correspondance, journal d'administration (§ 5).
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque compte d'administration (super administrateur, administrateur, administrateur aussi commercial, directeur) crée un
    // cas ; l'administrateur le modifie, le désactive et le réactive. Chaque écriture laisse une entrée PARAMETRES du domaine
    // REGLAGES, de l'auteur, avec le libellé « Cas de TVA à 0 % « <libellé> » » ; la création porte les valeurs saisies, chaque
    // changement les seuls champs qui changent (changementsJournal, journal-administration.ts). Écarte : un journal hors
    // transaction (entrée manquante), un nouveau type (M-2), un « avant » complet au lieu des champs changés, une désactivation
    // journalisée comme une modification.
    test('l’administration crée, modifie, désactive et réactive un cas ; chaque écriture est au journal PARAMETRES, avec l’avant et l’après des champs changés (C2)', async () => {
      for (const code of ADMINISTRATION) {
        const depuis = await o.instant();
        const donnees = donneesCas(b.suffixe(), 'AE');
        const cas = await b.ok(o.ecrireCas(donnees, b.par(code)), 201);
        assert.ok(cas.id && cas.updatedAt, `${code} : identifiant et version rendus`);
        assert.deepEqual(Object.fromEntries(CHAMPS_CAS.map((c) => [c, cas[c]])), donnees, `${code} : valeurs rendues`);
        assert.equal(cas.actif, true, `${code} : un cas naît actif`);
        assert.deepEqual(await o.casEnBase(cas.id), { id: cas.id, ...donnees, actif: true }, `${code} : valeurs en base`);
        const journal = await o.journalAdmin(depuis);
        assert.equal(journal.length, 1, `${code} : une entrée`);
        verifierEntree(journal[0], { action: 'CREATION', cibleId: cas.id, cible: cibleCas(donnees.libelle), auteurId: code === 'SA' ? b.secours.id : b.comptes[code].id });
        assert.equal(journal[0].avant, null, `${code} : création sans avant`);
        for (const champ of CHAMPS_CAS) assert.equal(journal[0].apres?.[champ], donnees[champ], `${code} : après, ${champ}`);
      }

      const auteur = b.comptes.AD;
      let cas = await o.creerCas('AE', {}, b.par('AD'));
      const libelle = cas.libelle;
      // Modification de la mention seule.
      let depuis = await o.instant();
      const nouvelleMention = `TEST Autoliquidation : mention modifiée ${b.suffixe()}`;
      const ancienneMention = cas.tvaMention;
      cas = await o.modifierCas(cas, { tvaMention: nouvelleMention }, b.par('AD'));
      assert.equal(cas.tvaMention, nouvelleMention);
      assert.equal((await o.casEnBase(cas.id)).tvaMention, nouvelleMention);
      let [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, [], 'une seule entrée pour la modification');
      verifierEntree(entree, { action: 'MODIFICATION', cibleId: cas.id, cible: cibleCas(libelle), auteurId: auteur.id });
      assert.deepEqual([entree.avant, entree.apres], [{ tvaMention: ancienneMention }, { tvaMention: nouvelleMention }], 'avant et après des seuls champs changés');
      // Désactivation (aucun brouillon ne porte le cas).
      depuis = await o.instant();
      cas = await b.ok(o.desactiver(cas, b.par('AD')));
      assert.equal(cas.actif, false);
      assert.equal((await o.casEnBase(cas.id)).actif, false);
      [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, []);
      verifierEntree(entree, { action: 'DESACTIVATION', cibleId: cas.id, cible: cibleCas(libelle), auteurId: auteur.id });
      assert.deepEqual([entree.avant, entree.apres], [{ actif: true }, { actif: false }]);
      // Réactivation.
      depuis = await o.instant();
      cas = await b.ok(o.reactiver(cas, b.par('AD')));
      assert.equal((await o.casEnBase(cas.id)).actif, true);
      [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, []);
      verifierEntree(entree, { action: 'REACTIVATION', cibleId: cas.id, cible: cibleCas(libelle), auteurId: auteur.id });
      assert.deepEqual([entree.avant, entree.apres], [{ actif: false }, { actif: true }]);
      // Un cas ne se supprime pas (M-3) : aucune route DELETE.
      const suppression = await b.appeler('delete', ROUTES_FE2B.unCas(cas.id));
      assert.equal(suppression.status, 404, `aucune suppression d’un cas (${suppression.status})`);
      assert.ok(await o.casEnBase(cas.id), 'le cas est toujours là');
    });

    // Contrôle de version « comme les règles TVA » (§ 4.2, `updatedAt`) : une écriture sur une version périmée, ou sans version,
    // est refusée sans écriture, modification comme désactivation. Écarte une écriture « dernier arrivé gagne », qui effacerait
    // en silence le changement d'un autre administrateur. Statuts non fixés par le cadrage, ceux du code (STATUTS.versionManquante,
    // versionPerimee).
    test('contrôle de version d’un cas : version absente ou périmée refusée, modification comme désactivation, sans écriture', async () => {
      const initial = await o.creerCas('AE');
      const courant = await o.modifierCas(initial, { tvaMotifTexte: `TEST motif changé ${b.suffixe()}` });
      assert.notEqual(courant.updatedAt, initial.updatedAt, 'la version change à chaque écriture');
      await o.refus(() => b.appeler('put', ROUTES_FE2B.unCas(courant.id), { ...o.corpsPut(courant, { tvaMention: 'TEST Autoliquidation sans version' }), expectedUpdatedAt: undefined }), STATUTS.versionManquante, 'version absente');
      await o.refus(() => o.putCas(initial, { tvaMention: 'TEST Autoliquidation version périmée' }), STATUTS.versionPerimee, 'modification sur une version périmée');
      await o.refus(() => o.putCas({ ...courant, updatedAt: initial.updatedAt }, { actif: false }), STATUTS.versionPerimee, 'désactivation sur une version périmée');
      assert.equal((await o.casEnBase(courant.id)).actif, true);
    });

    // Correspondance (Q5 A, M-4) : créée, modifiée et supprimée par l'administration, journalisée (CREATION, MODIFICATION,
    // SUPPRESSION ; « Code d'unité « <unité> » »). Le texte est nettoyé des espaces de bord et comparé à la casse près :
    // « heure » et « Heure » sont deux correspondances. Écarte : une unité enregistrée avec ses espaces (jamais retrouvée à
    // l'émission), une unité mise en minuscules (deux graphies confondues), une suppression non journalisée.
    test('correspondance des unités : création, modification et suppression journalisées ; unité nettoyée des espaces de bord, sensible à la casse (C2, M-4)', async () => {
      const base = o.unite('heure');
      let depuis = await o.instant();
      const creee = await b.ok(o.ecrireCorrespondance(`  ${base}  `, 'HUR', b.par('DIR')), 201);
      assert.deepEqual([creee.unite, creee.uniteCode], [base, 'HUR'], 'unité nettoyée des espaces de bord');
      let [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, []);
      verifierEntree(entree, { action: 'CREATION', cibleId: creee.id, cible: cibleUnite(base), auteurId: b.comptes.DIR.id });
      assert.equal(entree.avant, null);
      assert.deepEqual([entree.apres?.unite, entree.apres?.uniteCode], [base, 'HUR']);
      // Même texte, autre casse : une seconde correspondance.
      const majuscule = `H${base.slice(1)}`;
      const autre = await o.creerCorrespondance(majuscule, 'C62');
      const enBase = (await o.correspondancesEnBase()).filter((c) => [base, majuscule].includes(c.unite));
      assert.deepEqual(enBase.map((c) => [c.unite, c.uniteCode]).sort(), [[base, 'HUR'], [majuscule, 'C62']].sort(), 'deux graphies, deux correspondances');
      // Modification du code.
      depuis = await o.instant();
      const modifiee = await b.ok(o.modifierCorrespondance(creee.id, base, 'DAY'));
      assert.equal(modifiee.uniteCode, 'DAY');
      [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, []);
      verifierEntree(entree, { action: 'MODIFICATION', cibleId: creee.id, cible: cibleUnite(base), auteurId: b.secours.id });
      assert.deepEqual([entree.avant, entree.apres], [{ uniteCode: 'HUR' }, { uniteCode: 'DAY' }]);
      // Suppression libre (M-4).
      depuis = await o.instant();
      const suppression = await o.supprimerCorrespondance(creee.id);
      assert.equal(suppression.status, STATUTS.suppression, JSON.stringify(suppression.body));
      assert.ok(!(await o.correspondancesEnBase()).some((c) => c.id === creee.id), 'supprimée en base');
      [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, []);
      verifierEntree(entree, { action: 'SUPPRESSION', cibleId: creee.id, cible: cibleUnite(base), auteurId: b.secours.id });
      assert.deepEqual([entree.avant?.unite, entree.avant?.uniteCode], [base, 'DAY']);
      // La liste rendue est celle de la base.
      const lue = await liste(ROUTES_FE2B.correspondances, 'AD');
      assert.ok(lue.some((c) => c.id === autre.id && c.unite === majuscule && c.uniteCode === 'C62'));
      assert.ok(!lue.some((c) => c.id === creee.id));
    });

    // QC3 A et M-2 : les entrées des cas et des correspondances sont du type PARAMETRES, que la base protège dix ans depuis la plus
    // tardive du 31-12 de l'année de l'entrée et de la clôture de l'exercice qui la contient (petit lot « Conservation : la date la
    // plus tardive », réponse de Nelson du 17-12-2026), et sans limite tant que cet exercice n'est pas connu (E6 (2) :
    // TYPES_JOURNAL_REFERENTIELS_FACTURATION, CONSERVATION_REFERENTIELS_ANS, fonctions proteger_journal_administration() et
    // conservation_dix_ans_echue()) ; la règle elle-même est éprouvée, type par type, par api.test.mjs (bloc NC-2, sans exercice
    // connu) et par journal-conservation-exercice.test.mjs (exercices connus). Ici : une entrée du lot ne se supprime ni ne se
    // modifie en SQL direct. Écarte un nouveau type, non protégé, pour ces réglages.
    test('les entrées du journal des cas et des correspondances sont du type PARAMETRES, protégé dix ans depuis le 31-12 de leur année ou, si elle est plus tardive, depuis la clôture de l’exercice qui les contient : ni suppression ni modification en SQL direct (C2, QC3 A, E6 (2))', async () => {
      const depuis = await o.instant();
      const cas = await o.creerCas('E');
      const correspondance = await o.creerCorrespondance(o.unite('jour'), 'DAY');
      const entrees = await o.journalAdmin(depuis);
      assert.deepEqual(entrees.map((e) => [e.type, e.cibleId]), [['PARAMETRES', cas.id], ['PARAMETRES', correspondance.id]]);
      assert.ok(journalExports.TYPES_JOURNAL_REFERENTIELS_FACTURATION.includes('PARAMETRES'), 'PARAMETRES est un référentiel de facturation');
      assert.equal(journalExports.CONSERVATION_REFERENTIELS_ANS, 10);
      const { rows: [fonction] } = await b.sql.query('SELECT pg_get_functiondef(\'proteger_journal_administration\'::regproc) AS def');
      assert.match(fonction.def, /'PARAMETRES'/, 'la base protège le type PARAMETRES');
      for (const entree of entrees) {
        await assert.rejects(b.sql.query('DELETE FROM "JournalAdministration" WHERE "id" = $1', [entree.id]), (e) => e.message.includes(MESSAGE_DUREE), 'suppression refusée');
        await assert.rejects(b.sql.query('UPDATE "JournalAdministration" SET "auteurNom" = \'TEST falsifié\' WHERE "id" = $1', [entree.id]), (e) => e.message.includes(MESSAGE_IMMUABLE), 'modification refusée');
      }
      assert.equal((await o.journalAdmin(depuis)).length, 2);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // C3 : droits (§ 7). Deux routes de lecture des cas, chacune avec sa garde (contrôle, N4).
    // ------------------------------------------------------------------------------------------------------------------

    // Écriture des réglages, liste complète des cas, correspondances et listes officielles : requireAdmin. L'assistante technique
    // et les sept autres types reçoivent 403 au message de la garde, sans écriture, pour un identifiant existant comme inconnu ;
    // sans session 401 ; une clé d'intégration (tous les scopes) 401 ; aucune route /api/v1 (M-1). Écarte la garde
    // requireGestionFactures à la place de requireAdmin (mutant du § 10.2), qui laisserait passer l'assistante technique.
    test('droits : l’assistante technique et les autres types reçoivent 403 sur l’écriture des réglages, la liste complète des cas, les correspondances et les listes officielles ; sans session ou par une clé d’intégration, 401 ; aucune route /api/v1 (C3)', async () => {
      const cas = await o.creerCas('AE');
      const correspondance = await o.creerCorrespondance(o.unite('forfait'), 'LS');
      const appels = (id, idCorrespondance) => [
        ['GET liste complète des cas', (auth) => b.appeler('get', ROUTES_FE2B.cas, undefined, auth)],
        ['POST cas', (auth) => b.appeler('post', ROUTES_FE2B.cas, donneesCas(b.suffixe(), 'AE'), auth)],
        ['PUT cas', (auth) => b.appeler('put', ROUTES_FE2B.unCas(id), o.corpsPut(cas, { tvaMention: 'TEST Autoliquidation refusée' }), auth)],
        ['PUT désactivation', (auth) => b.appeler('put', ROUTES_FE2B.unCas(id), o.corpsPut(cas, { actif: false }), auth)],
        ['GET correspondances', (auth) => b.appeler('get', ROUTES_FE2B.correspondances, undefined, auth)],
        ['POST correspondance', (auth) => b.appeler('post', ROUTES_FE2B.correspondances, { unite: o.unite('refus'), uniteCode: 'C62' }, auth)],
        ['PUT correspondance', (auth) => b.appeler('put', ROUTES_FE2B.uneCorrespondance(idCorrespondance), { unite: correspondance.unite, uniteCode: 'C62' }, auth)],
        ['DELETE correspondance', (auth) => b.appeler('delete', ROUTES_FE2B.uneCorrespondance(idCorrespondance), undefined, auth)],
        ['GET listes officielles', (auth) => b.appeler('get', ROUTES_FE2B.listes, undefined, auth)],
      ];
      for (const code of [...ASSISTANTES, ...AUTRES_TYPES]) {
        for (const [id, idC] of [[cas.id, correspondance.id], [randomUUID(), randomUUID()]]) {
          for (const [quoi, appel] of appels(id, idC)) await b.refuse(() => appel(b.par(code)), 403, MESSAGES.admin, `${code} : ${quoi}`);
        }
      }
      const cle = await o.cleIntegration();
      for (const [quoi, appel] of appels(cas.id, correspondance.id)) {
        await b.refuse(() => appel(null), 401, MESSAGES.authentification, `sans session : ${quoi}`);
        await b.refuse(() => appel(b.entete(cle.apiKey)), 401, MESSAGES.session, `clé d’intégration : ${quoi}`);
      }
      await b.refuse(() => b.appeler('get', ROUTES_FE2B.casActifs, undefined, null), 401, MESSAGES.authentification, 'sans session : cas actifs');
      await b.refuse(() => b.appeler('get', ROUTES_FE2B.casActifs, undefined, b.entete(cle.apiKey)), 401, MESSAGES.session, 'clé d’intégration : cas actifs');
      for (const chemin of [ROUTES_FE2B.cas, ROUTES_FE2B.casActifs, ROUTES_FE2B.correspondances, ROUTES_FE2B.listes]) {
        const v1 = await b.request(b.app).get(`/api/v1${chemin}`).set(b.entete(cle.apiKey));
        assert.equal(v1.status, 404, `aucune route /api/v1${chemin}`);
      }
      assert.deepEqual(await o.casEnBase(cas.id), { id: cas.id, ...Object.fromEntries(CHAMPS_CAS.map((c) => [c, cas[c]])), actif: true }, 'cas inchangé');
    });

    // Lecture des cas actifs (§ 7) : requireGestionFactures, pour choisir un cas sur une ligne. L'administration et l'assistante
    // technique la lisent ; un cas désactivé n'y figure plus, la liste complète (administration) le garde ; les sept autres
    // types reçoivent 403 au message de la gestion des factures. Écarte : une liste des actifs qui rendrait un cas désactivé
    // (M-3 : « un cas inactif ne se choisit plus »), une garde requireAdmin sur les actifs (l'assistante ne pourrait pas choisir).
    test('cas actifs : lus par l’administration et l’assistante technique, sans cas désactivé ; la liste complète les garde ; les autres types reçoivent 403 (C3, M-3)', async () => {
      const actif = await o.creerCas('AE');
      const inactif = await b.ok(o.desactiver(await o.creerCas('E')));
      for (const code of [...ADMINISTRATION, ...ASSISTANTES]) {
        const lus = await liste(ROUTES_FE2B.casActifs, code);
        assert.ok(lus.some((c) => c.id === actif.id && c.libelle === actif.libelle), `${code} : cas actif lu`);
        assert.ok(!lus.some((c) => c.id === inactif.id), `${code} : cas désactivé absent`);
        assert.ok(lus.every((c) => c.actif !== false), `${code} : aucun cas désactivé`);
      }
      for (const code of ADMINISTRATION) {
        const tous = await liste(ROUTES_FE2B.cas, code);
        assert.deepEqual(tous.filter((c) => [actif.id, inactif.id].includes(c.id)).map((c) => [c.id, c.actif]).sort(), [[actif.id, true], [inactif.id, false]].sort(), `${code} : liste complète`);
      }
      for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler('get', ROUTES_FE2B.casActifs, undefined, b.par(code)), 403, MESSAGES.gestion, `${code} : cas actifs`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // C4 : validation d'un cas (règles de la norme et choix N-1, N-2, N-3 de l'avis), d'une correspondance, CHECK de la base.
    // ------------------------------------------------------------------------------------------------------------------

    // Chaque refus porte sur un seul champ d'un cas sinon valide (`donneesCas`), à la création puis à la modification d'un cas
    // existant : 400, rien d'écrit. Lectures écartées : S admis (BR-S-5) ; une catégorie en minuscules ou hors BR-FR-15 ;
    // un code hors des 87 admis (code inventé, code espagnol, VATEX-FR-CNWVAT, N-3) ; un motif sur Z (BR-Z-10) ; « un code OU un
    // texte » au lieu de « les deux » hors Z (N-1) ; un code réservé accepté avec une autre catégorie (N-2, mutant « paire VATEX
    // non contrôlée ») ; « Autoliquidation » cherché sans la casse (M-15) ou absent d'une mention AE ; des bornes de longueur
    // décalées (100 et 500 admis, 101 et 501 refusés).
    test('cas refusés (400, rien d’écrit) : catégorie S ou hors liste, code VATEX hors des 87 admis, motif sur Z, code ou texte du motif manquant hors Z, paire catégorie ↔ code contraire, mention AE sans « Autoliquidation », longueurs hors bornes (C4)', async () => {
      const s = () => b.suffixe();
      const refus = [
        ['catégorie S', { tvaCategorie: 'S' }],
        ['catégorie hors liste', { tvaCategorie: 'X' }],
        ['catégorie en minuscules', { tvaCategorie: 'ae' }],
        ['catégorie vide', { tvaCategorie: '' }],
        ['code VATEX inventé', { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-INEXISTANT' }],
        ['code VATEX espagnol (VATEX-ES-*, hors des 88 retenus)', { tvaCategorie: 'E', tvaMotifCode: 'VATEX-ES-E' }],
        ['VATEX-FR-CNWVAT, exclu des cas (N-3)', { tvaCategorie: 'E', tvaMotifCode: 'VATEX-FR-CNWVAT' }],
        ['code VATEX en minuscules', { tvaCategorie: 'AE', tvaMotifCode: 'vatex-eu-ae' }],
        ['Z avec un code', { tvaCategorie: 'Z', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: null }],
        ['Z avec un texte de motif', { tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: 'TEST motif sur Z' }],
        ...['E', 'AE', 'K', 'G', 'O'].flatMap((categorie) => [
          [`${categorie} sans code VATEX (N-1)`, { tvaCategorie: categorie, tvaMotifCode: null }],
          [`${categorie} sans texte du motif (N-1)`, { tvaCategorie: categorie, tvaMotifCode: CODE_DE_CATEGORIE[categorie], tvaMotifTexte: null }],
          [`${categorie} sans aucun motif`, { tvaCategorie: categorie, tvaMotifCode: null, tvaMotifTexte: null }],
        ]),
        ['VATEX-EU-AE avec E (N-2)', { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-AE' }],
        ['VATEX-EU-IC avec E (N-2)', { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-IC' }],
        ['VATEX-EU-G avec E (N-2)', { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-G' }],
        ['VATEX-EU-O avec E (N-2)', { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-O' }],
        ['VATEX-EU-D avec AE (N-2)', { tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-D' }],
        ['VATEX-EU-F avec AE (N-2)', { tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-F' }],
        ['VATEX-EU-I avec K (N-2)', { tvaCategorie: 'K', tvaMotifCode: 'VATEX-EU-I' }],
        ['VATEX-EU-J avec G (N-2)', { tvaCategorie: 'G', tvaMotifCode: 'VATEX-EU-J' }],
        ['VATEX-EU-IC avec AE (N-2)', { tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-IC' }],
        ['VATEX-EU-AE avec K (N-2)', { tvaCategorie: 'K', tvaMotifCode: 'VATEX-EU-AE' }],
        ['VATEX-EU-O avec G (N-2)', { tvaCategorie: 'G', tvaMotifCode: 'VATEX-EU-O' }],
        ['VATEX-EU-G avec O (N-2)', { tvaCategorie: 'O', tvaMotifCode: 'VATEX-EU-G' }],
        // K, G et O n'admettent que le code que l'annexe A leur réserve (BR-IC-10, BR-G-10, BR-O-10 ; N-2 de l'avis) : un code non
        // réservé leur est refusé (point tranché par Claude Code le 13-12-2026, conforme au code), alors qu'il est admis avec E
        // (test suivant ; AE n'admet plus que les deux codes de l'autoliquidation depuis N-11, test « N-11 » plus bas). Écarte la
        // lecture selon laquelle un code que l'annexe A ne réserve à aucune catégorie serait admis avec toute catégorie qui exige
        // un motif, K, G et O compris.
        ['code non réservé VATEX-EU-132 avec K', { tvaCategorie: 'K', tvaMotifCode: 'VATEX-EU-132' }],
        ['code non réservé VATEX-FR-CGI261-1 avec G', { tvaCategorie: 'G', tvaMotifCode: 'VATEX-FR-CGI261-1' }],
        ['code non réservé VATEX-EU-79-C avec O', { tvaCategorie: 'O', tvaMotifCode: 'VATEX-EU-79-C' }],
        ['mention AE sans « Autoliquidation » (N-2)', { tvaCategorie: 'AE', tvaMention: 'TEST TVA due par le preneur' }],
        ['mention AE en capitales « AUTOLIQUIDATION » (M-15)', { tvaCategorie: 'AE', tvaMention: 'TEST AUTOLIQUIDATION : TVA due par le preneur' }],
        ['mention AE en minuscules « autoliquidation » (M-15)', { tvaCategorie: 'AE', tvaMention: 'TEST autoliquidation : TVA due par le preneur' }],
        ['libellé vide', { libelle: '' }],
        ['libellé de blancs', { libelle: '   ' }],
        ['libellé de 101 caractères', { libelle: `TEST ${'L'.repeat(96)}` }],
        ['mention vide', { tvaMention: '' }],
        ['mention de 501 caractères', { tvaMention: `TEST Autoliquidation ${'M'.repeat(480)}` }],
        ['texte du motif de 501 caractères', { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: 'T'.repeat(501) }],
      ];
      for (const [quoi, changement] of refus) {
        const corps = { ...donneesCas(s(), changement.tvaCategorie && CODE_DE_CATEGORIE[changement.tvaCategorie] ? changement.tvaCategorie : 'AE'), ...changement };
        await o.refus(() => o.ecrireCas(corps), 400, `création : ${quoi}`);
      }
      assert.equal((await liste(ROUTES_FE2B.cas, 'SA')).filter((c) => c.libelle.length > 100).length, 0);
      // Les mêmes règles à la modification d'un cas existant, qui reste inchangé.
      const existant = await o.creerCas('AE');
      for (const [quoi, changement] of refus.filter(([, c]) => !('libelle' in c))) {
        const corps = { ...changement };
        if (corps.tvaCategorie && CODE_DE_CATEGORIE[corps.tvaCategorie] && !('tvaMotifCode' in corps)) corps.tvaMotifCode = CODE_DE_CATEGORIE[corps.tvaCategorie];
        await o.refus(() => o.putCas(existant, corps), 400, `modification : ${quoi}`);
      }
      // Bornes admises : libellé de 100 caractères, mention et texte du motif de 500.
      const borne = await b.ok(o.ecrireCas({ ...donneesCas(s(), 'E'), libelle: `TEST ${s()}`.padEnd(100, 'L'), tvaMention: `TEST ${'M'.repeat(495)}`, tvaMotifTexte: 'T'.repeat(500) }), 201);
      assert.deepEqual([borne.libelle.length, borne.tvaMention.length, borne.tvaMotifTexte.length], [100, 500, 500]);
    });

    // Témoins admis : chaque code réservé avec sa catégorie (§ 4.2) ; un code que l'annexe A ne réserve à aucune catégorie, avec
    // E, qui admet tous ces codes sauf les deux de l'autoliquidation (N-11, test « N-11 » plus bas) ; VATEX-FR-AE avec AE (second
    // code de l'autoliquidation, N-11) ; Z sans motif ; une mention hors AE sans « Autoliquidation », et une mention AE qui le
    // contient. Écarte un contrôle des paires si large qu'il refuserait avec E les codes non réservés, et une exigence
    // « Autoliquidation » étendue à toutes les catégories.
    test('cas admis : chaque code réservé avec sa catégorie, un code non réservé avec E, VATEX-FR-AE avec AE, Z sans motif, mention hors AE libre (C4, N-2, N-11)', async () => {
      for (const [code, categorie] of Object.entries(PAIRES_AVIS)) {
        const cas = await b.ok(o.ecrireCas({ ...donneesCas(b.suffixe(), categorie), tvaMotifCode: code }), 201);
        assert.deepEqual([cas.tvaCategorie, cas.tvaMotifCode], [categorie, code]);
      }
      const nonReserve = await b.ok(o.ecrireCas({ ...donneesCas(b.suffixe(), 'E'), tvaMotifCode: 'VATEX-EU-132' }), 201);
      assert.equal(nonReserve.tvaMotifCode, 'VATEX-EU-132');
      const aeFrancais = await b.ok(o.ecrireCas({ ...donneesCas(b.suffixe(), 'AE'), tvaMotifCode: 'VATEX-FR-AE' }), 201);
      assert.deepEqual([aeFrancais.tvaCategorie, aeFrancais.tvaMotifCode], ['AE', 'VATEX-FR-AE']);
      const z = await b.ok(o.ecrireCas(donneesCas(b.suffixe(), 'Z')), 201);
      assert.deepEqual([z.tvaMotifCode, z.tvaMotifTexte], [null, null]);
      const libre = await b.ok(o.ecrireCas({ ...donneesCas(b.suffixe(), 'E'), tvaMention: 'TEST Exonération : mention d’essai' }), 201);
      assert.equal(libre.tvaMention, 'TEST Exonération : mention d’essai');
    });

    // N-11 de l'avis de l'expert-comptable sur le code de FE-2b-1 (13-12-2026 ; choix par défaut, à confirmer, sans effet sur un
    // montant ; consigne de Claude Code du 13-12-2026) : AE n'admet que les deux codes qui signifient l'autoliquidation
    // (BR-AE-10 : VATEX-EU-AE et VATEX-FR-AE) ; E refuse l'un et l'autre ; VATEX-FR-FRANCHISE ne s'accepte donc qu'avec E
    // (BR-FR-CO-16). Refus à la création comme à la modification, en 400, message exact, sans écriture ni entrée au journal
    // (empreinte de toute la base) ; la liste officielle de chaque catégorie suit la règle. Lectures écartées : la règle d'avant
    // N-11, où AE admettait tout code que l'annexe A ne réserve pas à une autre catégorie (VATEX-FR-CGI261-4,
    // VATEX-FR-FRANCHISE et VATEX-EU-132-1A y passaient) et où E admettait VATEX-FR-AE, non apparié dans l'annexe A ; une règle
    // trop large qui refuserait aussi VATEX-FR-FRANCHISE avec E ; un formulaire qui proposerait un code que l'API refuse.
    test('N-11 : AE n’admet que VATEX-EU-AE et VATEX-FR-AE, E refuse les deux ; VATEX-FR-FRANCHISE admis avec E seulement ; refus sans écriture ni journal, à la création comme à la modification ; listes officielles alignées', async () => {
      const AE_EXIGE = 'Un cas de catégorie Autoliquidation (AE) exige l’un des codes VATEX-EU-AE, VATEX-FR-AE.';
      const reserveAe = (code) => `Le code ${code} ne s’emploie qu’avec la catégorie Autoliquidation (AE).`;
      const refus = [
        ['AE avec VATEX-FR-CGI261-4', 'AE', 'VATEX-FR-CGI261-4', AE_EXIGE],
        ['AE avec VATEX-FR-FRANCHISE', 'AE', 'VATEX-FR-FRANCHISE', AE_EXIGE],
        ['AE avec VATEX-EU-132-1A', 'AE', 'VATEX-EU-132-1A', AE_EXIGE],
        ['E avec VATEX-FR-AE', 'E', 'VATEX-FR-AE', reserveAe('VATEX-FR-AE')],
        ['E avec VATEX-EU-AE', 'E', 'VATEX-EU-AE', reserveAe('VATEX-EU-AE')],
      ];
      const nombre = await o.nombreDeCas();
      for (const [quoi, categorie, code, message] of refus) {
        await o.refus(() => o.ecrireCas({ ...donneesCas(b.suffixe(), categorie), tvaMotifCode: code }), 400, `création : ${quoi}`, message);
      }
      assert.equal(await o.nombreDeCas(), nombre, 'aucun cas créé');
      // Modification : un cas AE et un cas E existants, chacun vers un code refusé, de sa catégorie ou en changeant de catégorie.
      const ae = await o.creerCas('AE');
      const e = await o.creerCas('E');
      for (const [quoi, categorie, code, message] of refus) {
        for (const existant of [ae, e]) {
          await o.refus(() => o.putCas(existant, { tvaCategorie: categorie, tvaMotifCode: code }), 400, `modification du cas ${existant.tvaCategorie} : ${quoi}`, message);
        }
      }
      assert.deepEqual([(await o.casEnBase(ae.id)).tvaMotifCode, (await o.casEnBase(e.id)).tvaMotifCode], ['VATEX-EU-AE', 'VATEX-EU-D'], 'cas inchangés');
      // Admis : E avec VATEX-FR-FRANCHISE, AE avec chacun de ses deux codes, à la création et à la modification.
      const franchise = await b.ok(o.ecrireCas({ ...donneesCas(b.suffixe(), 'E'), tvaMotifCode: 'VATEX-FR-FRANCHISE' }), 201);
      assert.deepEqual([franchise.tvaCategorie, franchise.tvaMotifCode], ['E', 'VATEX-FR-FRANCHISE']);
      for (const code of ['VATEX-EU-AE', 'VATEX-FR-AE']) {
        const cree = await b.ok(o.ecrireCas({ ...donneesCas(b.suffixe(), 'AE'), tvaMotifCode: code }), 201);
        assert.deepEqual([cree.tvaCategorie, cree.tvaMotifCode], ['AE', code]);
      }
      const eModifie = await o.modifierCas(e, { tvaMotifCode: 'VATEX-FR-FRANCHISE' });
      assert.deepEqual([eModifie.tvaCategorie, eModifie.tvaMotifCode], ['E', 'VATEX-FR-FRANCHISE']);
      const aeModifie = await o.modifierCas(ae, { tvaMotifCode: 'VATEX-FR-AE' });
      assert.deepEqual([aeModifie.tvaCategorie, aeModifie.tvaMotifCode], ['AE', 'VATEX-FR-AE']);
      // Listes officielles : AE propose ces deux codes seulement ; E ni l'un ni l'autre, et VATEX-FR-FRANCHISE ; aucune autre
      // catégorie ne propose VATEX-FR-FRANCHISE.
      const { categories } = await b.sansEcriture(() => b.appeler('get', ROUTES_FE2B.listes, undefined, b.par('SA')), 200, 'listes officielles');
      const codesDe = (code) => categories.find((c) => c.code === code)?.codesVatex;
      assert.deepEqual(codesDe('AE'), ['VATEX-EU-AE', 'VATEX-FR-AE'], 'codes proposés pour AE');
      assert.ok(Array.isArray(codesDe('E')) && codesDe('E').length > 0, 'codes proposés pour E');
      assert.deepEqual(codesDe('E').filter((c) => ['VATEX-EU-AE', 'VATEX-FR-AE'].includes(c)), [], 'E ne propose aucun code de l’autoliquidation');
      assert.ok(codesDe('E').includes('VATEX-FR-FRANCHISE'), 'E propose VATEX-FR-FRANCHISE');
      assert.deepEqual(categories.filter((c) => c.code !== 'E' && (c.codesVatex ?? []).includes('VATEX-FR-FRANCHISE')).map((c) => c.code), [], 'VATEX-FR-FRANCHISE proposé avec E seulement');
    });

    // Libellé unique (§ 4.2, `@unique`) : un second cas du même libellé est refusé, sans écriture ; une unité déjà
    // correspondante aussi (§ 4.3). Statut non fixé par le cadrage, celui du code (STATUTS.doublon).
    test('libellé de cas et unité déjà pris : refusés sans écriture', async () => {
      const cas = await o.creerCas('AE');
      await o.refus(() => o.ecrireCas({ ...donneesCas(b.suffixe(), 'E'), libelle: cas.libelle }), STATUTS.doublon, 'libellé de cas déjà pris');
      const unite = o.unite('m2');
      await o.creerCorrespondance(unite, 'MTK');
      await o.refus(() => o.ecrireCorrespondance(unite, 'C62'), STATUTS.doublon, 'unité déjà correspondante');
      await o.refus(() => o.ecrireCorrespondance(` ${unite} `, 'C62'), STATUTS.doublon, 'unité déjà correspondante, après nettoyage des espaces de bord');
    });

    // Choix du code, absents du cadrage, tranchés par Claude Code le 13-12-2026 (à tester tels quels) : un PUT qui ne change
    // rien, sur un cas comme sur une correspondance, est refusé (409), sans écriture ni entrée au journal ; la version du cas
    // reste celle d'avant. Écarte une entrée de journal vide (avant et après égaux) et une version changée pour rien.
    test('PUT sans changement : un cas ou une correspondance inchangés sont refusés (409), sans écriture ni journal', async () => {
      const cas = await o.creerCas('AE');
      await b.refuse(() => o.putCas(cas), 409, 'Le cas est inchangé.', 'cas inchangé (corps complet)');
      await b.refuse(() => b.appeler('put', ROUTES_FE2B.unCas(cas.id), { expectedUpdatedAt: cas.updatedAt }), 409, 'Le cas est inchangé.', 'cas inchangé (version seule)');
      await b.refuse(() => o.putCas(cas, { actif: true }), 409, 'Le cas est inchangé.', 'cas déjà actif');
      const unite = o.unite('m3');
      const correspondance = await o.creerCorrespondance(unite, 'MTQ');
      await b.refuse(() => o.modifierCorrespondance(correspondance.id, unite, 'MTQ'), 409, 'Le code d’unité est inchangé.', 'correspondance inchangée');
      await b.refuse(() => o.modifierCorrespondance(correspondance.id, ` ${unite} `, 'MTQ'), 409, 'Le code d’unité est inchangé.', 'correspondance inchangée après nettoyage');
    });

    // Correspondance (§ 4.3, C4) : un code d'unité hors de la liste officielle (2 162 codes) est refusé, qu'il ait la forme
    // `^[A-Z0-9]{2,3}$` ou non ; l'unité vide, de blancs ou de plus de 40 caractères aussi. 40 caractères sont admis. Écarte un
    // contrôle de forme seul (un code bien formé mais inconnu passerait) et un code mis en majuscules par l'API.
    test('correspondance refusée (400, rien d’écrit) : code d’unité hors liste ou mal formé, unité vide ou trop longue ; 40 caractères admis (C4)', async () => {
      const inconnu = ['QQQ', 'ZZ9', 'Q9Q', 'XZQ', '9QQ'].find((c) => !listes.unites.includes(c));
      assert.ok(inconnu, 'un code bien formé hors de la liste');
      for (const [quoi, unite, uniteCode] of [
        ['code bien formé hors liste', o.unite('u'), inconnu],
        ['code en minuscules', o.unite('u'), 'c62'],
        ['code de quatre caractères', o.unite('u'), 'C621'],
        ['code d’un caractère', o.unite('u'), 'C'],
        ['code vide', o.unite('u'), ''],
        ['nom au lieu du code', o.unite('u'), 'heure'],
        ['unité vide', '', 'C62'],
        ['unité de blancs', '   ', 'C62'],
        ['unité de 41 caractères', `TEST-${'u'.repeat(36)}`, 'C62'],
      ]) await o.refus(() => o.ecrireCorrespondance(unite, uniteCode), 400, quoi);
      const existante = await o.creerCorrespondance(o.unite('p'), 'C62');
      await o.refus(() => o.modifierCorrespondance(existante.id, existante.unite, inconnu), 400, 'modification vers un code hors liste');
      const quarante = await o.creerCorrespondance(`T${b.suffixe()}`.padEnd(40, 'u'), 'C62');
      assert.equal(quarante.unite.length, 40);
    });

    // Audit des droits de #859 (mutant « filtre des caractères de contrôle retiré », metier.ts) : un caractère de contrôle
    // (\p{Cc} : BEL, saut de ligne) ou de format (\p{Cf} : espace sans chasse, inversion bidirectionnelle U+202E) au milieu du
    // libellé, du texte du motif ou de la mention d'un cas, ou de l'unité d'une correspondance, est refusé (400, rien d'écrit), à
    // la création comme à la modification. La base ne les refuse pas : seul le filtre de l'API les arrête. Écarte un filtre retiré
    // ou réduit aux seuls caractères de contrôle.
    test('caractères de contrôle et de format refusés (400, rien d’écrit) dans les textes d’un cas et l’unité d’une correspondance, à la création comme à la modification', async () => {
      const intrus = [['BEL', '\u0007'], ['saut de ligne', '\n'], ['espace sans chasse', '\u200B'], ['inversion bidirectionnelle', '\u202E']];
      const existant = await o.creerCas('E');
      const correspondance = await o.creerCorrespondance(o.unite('ctl'), 'C62');
      for (const [nom, c] of intrus) {
        for (const [champ, valeur] of [['libelle', `TEST Cas${c}${b.suffixe()}`], ['tvaMotifTexte', `TEST motif${c}d’exonération`], ['tvaMention', `TEST mention${c}d’exonération`]]) {
          await o.refus(() => o.ecrireCas({ ...donneesCas(b.suffixe(), 'E'), [champ]: valeur }), 400, `création : ${champ} avec ${nom}`);
          await o.refus(() => o.putCas(existant, { [champ]: valeur }), 400, `modification : ${champ} avec ${nom}`);
        }
        await o.refus(() => o.ecrireCorrespondance(`TEST u${c}${b.suffixe()}`, 'C62'), 400, `correspondance : unité avec ${nom}`);
        await o.refus(() => o.modifierCorrespondance(correspondance.id, `TEST u${c}${b.suffixe()}`, 'C62'), 400, `modification de correspondance : unité avec ${nom}`);
      }
    });

    // Règles de la norme posées par la base (§ 4.2, colonne « Où elle s'applique » : CHECK) : en SQL direct, dans une transaction
    // annulée, la base refuse un cas S, d'une catégorie hors liste, Z avec un code ou un texte, hors Z sans aucun motif ; elle
    // admet hors Z un code seul ou un texte seul (N-1 est un choix de l'API seule, « pour pouvoir changer sans migration »).
    // Sur une ligne de brouillon, elle refuse un cas ou une catégorie sur un taux non nul, une catégorie hors liste et un code
    // d'unité mal formé. La liste du CHECK est celle du code (comme pour les pays). Écarte : un CHECK qui ne refuserait que S, ou
    // qui imposerait N-1 en base ; une ligne à 20 % qui porterait une catégorie.
    test('la base refuse par ses CHECK une catégorie hors liste ou S, un motif sur Z, l’absence de tout motif hors Z, un cas ou une catégorie sur une ligne à 20 % ; les catégories du CHECK sont celles du code (C4)', async () => {
      const essai = (valeurs) => b.essaiSql([insererCasSql(randomUUID(), { libelle: `TEST SQL ${b.suffixe()}`, ...valeurs })]);
      for (const [quoi, valeurs] of [
        ['catégorie S', { tvaCategorie: 'S' }],
        ['catégorie hors liste', { tvaCategorie: 'X' }],
        ['Z avec un code', { tvaCategorie: 'Z', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: null }],
        ['Z avec un texte', { tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: 'TEST motif' }],
        ['E sans aucun motif', { tvaCategorie: 'E', tvaMotifCode: null, tvaMotifTexte: null }],
        ['AE sans aucun motif', { tvaCategorie: 'AE', tvaMotifCode: null, tvaMotifTexte: null }],
      ]) {
        const erreur = await essai(valeurs);
        assert.equal(erreur?.code, '23514', `${quoi} : CHECK attendu (${JSON.stringify(erreur)})`);
        assert.ok(erreur.constraint, `${quoi} : refus d’une contrainte nommée`);
      }
      for (const [quoi, valeurs] of [
        ['E au code seul', { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMotifTexte: null }],
        ['AE au texte seul', { tvaCategorie: 'AE', tvaMotifCode: null, tvaMotifTexte: 'TEST motif seul' }],
        ['Z sans motif', { tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: null }],
      ]) assert.equal(await essai(valeurs), null, `${quoi} : admis par la base`);

      // Lignes d'un brouillon : une à 20 %, une à 0 %.
      const cas = await o.creerCas('AE');
      const brouillon = await o.brouillon([
        { designation: 'TEST ligne 20 %', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 },
        { designation: 'TEST ligne 0 %', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 0 },
      ]);
      const [vingt, zero] = await o.lignes(brouillon.id);
      const maj = (id, colonne, valeur) => b.essaiSql([[`UPDATE "FactureLigne" SET "${colonne}" = $2 WHERE "id" = $1`, [id, valeur]]]);
      for (const [quoi, id, colonne, valeur] of [
        ['cas sur une ligne à 20 %', vingt.id, 'casTvaZeroId', cas.id],
        ['catégorie sur une ligne à 20 %', vingt.id, 'tvaCategorie', 'AE'],
        ['catégorie S sur une ligne à 0 %', zero.id, 'tvaCategorie', 'S'],
        ['catégorie hors liste sur une ligne à 0 %', zero.id, 'tvaCategorie', 'X'],
        ['code d’unité mal formé', zero.id, 'uniteCode', 'heure'],
        ['code d’unité en minuscules', zero.id, 'uniteCode', 'c62'],
      ]) {
        const erreur = await maj(id, colonne, valeur);
        assert.equal(erreur?.code, '23514', `${quoi} : CHECK attendu (${JSON.stringify(erreur)})`);
      }
      for (const [quoi, colonne, valeur] of [['cas sur la ligne à 0 %', 'casTvaZeroId', cas.id], ['catégorie AE sur la ligne à 0 %', 'tvaCategorie', 'AE'], ['code d’unité bien formé', 'uniteCode', 'C62']]) {
        assert.equal(await maj(zero.id, colonne, valeur), null, `témoin : ${quoi}`);
      }

      // Catégories des CHECK de la base (CasTvaZero, FactureLigne) égales à celles du code, sans S.
      assert.deepEqual([...listes.categoriesCas].sort(), CATEGORIES_CAS, 'catégories admises pour un cas, dans le code');
      const { rows } = await b.sql.query(`SELECT conrelid::regclass::text AS t, pg_get_constraintdef(oid) AS def FROM pg_constraint
        WHERE contype = 'c' AND conrelid IN ('"CasTvaZero"'::regclass, '"FactureLigne"'::regclass) AND pg_get_constraintdef(oid) LIKE '%tvaCategorie%'`);
      for (const table of ['"CasTvaZero"', '"FactureLigne"']) {
        const definitions = rows.filter((r) => r.t === table).map((r) => r.def);
        const liste = definitions.map((def) => [...def.matchAll(/'([A-Z]{1,2})'::text/g)].map((m) => m[1])).find((codes) => codes.length >= 6);
        assert.ok(liste, `${table} : CHECK de la liste des catégories introuvable (${definitions.join(' | ')})`);
        assert.deepEqual([...new Set(liste)].sort(), CATEGORIES_CAS, `${table} : catégories du CHECK`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Verrous (§ 5, « Concurrence » ; § 13, ordre des verrous).
    // ------------------------------------------------------------------------------------------------------------------

    // Toute écriture d'un cas ou d'une correspondance prend d'abord verrouillerParametrageComptable (verrou consultatif 814086),
    // que l'émission prend en premier : tant qu'une transaction le tient, la création d'un cas, sa modification, sa désactivation
    // et la création d'une correspondance attendent, puis passent. Écarte une écriture hors de ce verrou, que l'émission ne
    // verrait pas stable.
    test('verrou : la création, la modification et la désactivation d’un cas, et la création d’une correspondance, attendent le verrou du paramétrage comptable', async () => {
      let cas = await o.creerCas('AE');
      const sousVerrou = async (quoi, appel, statut) => {
        const tenu = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT pg_advisory_xact_lock(814086)::text`, { contexte: quoi });
        let fini = false;
        const reponse = Promise.resolve(appel()).finally(() => { fini = true; });
        let attend;
        try {
          attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini });
        } finally {
          tenu.liberer();
          await tenu.fin;
        }
        const res = await reponse;
        assert.ok(attend, `${quoi} : attend le verrou du paramétrage comptable`);
        assert.equal(res.status, statut, `${quoi} : ${JSON.stringify(res.body)}`);
        return res.body;
      };
      await sousVerrou('création d’un cas', () => o.ecrireCas(donneesCas(b.suffixe(), 'E')), 201);
      cas = await sousVerrou('modification d’un cas', () => o.putCas(cas, { tvaMention: `TEST Autoliquidation sous verrou ${b.suffixe()}` }), 200);
      await sousVerrou('création d’une correspondance', () => o.ecrireCorrespondance(o.unite('verrou'), 'C62'), 201);
      await sousVerrou('désactivation d’un cas', () => o.desactiver(cas), 200);
      assert.equal((await o.casEnBase(cas.id)).actif, false);
    });

    // Désactivation (§ 5 et § 13) : après le paramétrage, elle prend la ligne du cas en exclusif (FOR UPDATE). Une transaction
    // qui tient le cas en partage (comme la création d'un brouillon ou le PATCH d'une ligne, qui le lisent FOR SHARE) la fait
    // attendre ; relâchée sans brouillon, la désactivation passe. Ce test prouve l'attente et le passage, sans plus : une
    // désactivation qui lirait les brouillons avant de prendre la ligne du cas attendrait aussi, à son UPDATE, puis passerait
    // de même (N2 de l'audit des droits de #859). Ce cas-là, où la transaction tenue pose le cas sur un brouillon, est écarté
    // par le test « verrou : une désactivation concurrente d'une transaction qui pose le cas sur un brouillon attend le cas,
    // voit le brouillon et refuse (409) » de lignes-unite-cas-tva-zero.test.mjs.
    test('verrou : la désactivation d’un cas attend la transaction qui le tient en partage (FOR SHARE), puis passe', async () => {
      const cas = await o.creerCas('AE');
      const tenu = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT "id" FROM "CasTvaZero" WHERE "id" = ${cas.id} FOR SHARE`, { contexte: 'cas tenu en partage' });
      let fini = false;
      const reponse = Promise.resolve(o.desactiver(cas)).finally(() => { fini = true; });
      let attend;
      try {
        attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini });
      } finally {
        tenu.liberer();
        await tenu.fin;
      }
      assert.ok(attend, 'la désactivation attend la ligne du cas');
      assert.equal((await reponse).status, 200);
      assert.equal((await o.casEnBase(cas.id)).actif, false);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Listes officielles (§ 4.4, § 7) : codes d'unité, codes VATEX admis, paires catégorie ↔ code.
    // ------------------------------------------------------------------------------------------------------------------

    // GET /api/listes-officielles (requireAdmin ; les refus sont au test des droits) : la réponse porte les 2 162 codes d'unité et
    // les 87 codes VATEX admis pour un cas, ni VATEX-FR-CNWVAT ni aucun VATEX-ES-* ; ses paires sont celles de l'avis (vérification,
    // N5 : le client ne recopie aucune règle de la norme). La forme de la réponse n'est pas fixée par le cadrage : les codes sont
    // cherchés parmi toutes ses chaînes ; les paires, sous `paires` (forme du code). Lecture sans écriture.
    test('listes officielles : l’administration lit les codes d’unité, les 87 codes VATEX admis et les paires de l’avis, sans écriture', async () => {
      for (const code of ADMINISTRATION) {
        const corps = await b.sansEcriture(() => b.appeler('get', ROUTES_FE2B.listes, undefined, b.par(code)), 200, `listes par ${code}`);
        const chaines = new Set();
        const parcourir = (v) => { if (typeof v === 'string') chaines.add(v); else if (Array.isArray(v)) v.forEach(parcourir); else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => { chaines.add(k); parcourir(x); }); };
        parcourir(corps);
        assert.equal(listes.unites.length, 2162);
        assert.deepEqual(listes.unites.filter((c) => !chaines.has(c)), [], `${code} : codes d’unité absents de la réponse`);
        assert.equal(listes.vatexCas.length, 87);
        assert.deepEqual(listes.vatexCas.filter((c) => !chaines.has(c)), [], `${code} : codes VATEX admis absents`);
        assert.ok(!chaines.has('VATEX-FR-CNWVAT'), `${code} : VATEX-FR-CNWVAT n’est pas proposé pour un cas`);
        assert.deepEqual([...chaines].filter((c) => c.startsWith('VATEX-ES-')), [], `${code} : aucun code espagnol`);
        assert.deepEqual(normaliserPaires(corps.paires), PAIRES_AVIS, `${code} : paires de l’avis`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // FE-2b-2 : MB-1, un cas porté par un brouillon garde sa catégorie et son code VATEX (cadrage FE-2b-2 v2, § 2.7, D11).
    // ------------------------------------------------------------------------------------------------------------------

    // Message exact du § 2.7 (apostrophe typographique du module, § 2.6).
    const REFUS_MB1 = 'Ce cas est choisi sur un brouillon de facture : retirez-le du brouillon avant de changer sa catégorie ou son code VATEX.';
    // Lignes d'essai d'un brouillon hors affaire ; les montants ne comptent pas ici (Q8 A : aucun calcul ne lit le cas).
    const L0 = (quoi, casTvaZeroId) => ligneSaisie({ designation: `TEST FE-2b-2 ${quoi} ${b.suffixe()}`, quantite: '1', prixUnitaireHt: '100.00', tauxTva: '0', ...(casTvaZeroId ? { casTvaZeroId } : {}) });
    const L20 = (quoi) => ligneSaisie({ designation: `TEST FE-2b-2 ${quoi} ${b.suffixe()}`, quantite: '1', prixUnitaireHt: '10.00', tauxTva: '20' });
    const natureEnBase = async (id) => { const c = await o.casEnBase(id); return [c.tvaCategorie, c.tvaMotifCode]; };

    // D11, refus. Un brouillon porte un cas AE (VATEX-EU-AE). Chaque changement de valeur de la catégorie ou du code est refusé en
    // 409, au message exact, sans aucune écriture (empreinte de toute la base : ni le cas, ni sa version, ni le journal
    // d'administration ne bougent) : catégorie vers E avec un code admis pour E, vers Z sans motif, code vers VATEX-FR-AE dans
    // la même catégorie, en corps complet comme en corps partiel, par le super administrateur comme par l'administrateur ; un
    // changement de catégorie accompagné d'une mention nouvelle n'écrit pas non plus la mention. Lectures écartées : le refus
    // limité à la catégorie (mutant du § 8.4 : le code VATEX-FR-AE passerait) ; un refus réservé au corps complet ; une
    // écriture partielle de la mention.
    // D11, admis. Le libellé, le texte du motif et la mention se changent, le brouillon portant toujours le cas : en corps
    // complet (o.putCas renvoie la catégorie et le code inchangés, T2 du § 2.7), avec la catégorie et le code entourés
    // d'espaces (comparaison sur les valeurs relues par lireContenuCas, codes nettoyés), et en corps partiel. Lectures
    // écartées : le refus déclenché dès que la clé est présente (mutant du § 8.4) ; la comparaison du corps brut, avant
    // nettoyage. Chaque modification admise est journalisée avec les seuls champs changés.
    test('MB-1 (D11) : la catégorie ou le code VATEX d’un cas porté par un brouillon ne se change pas (409, message exact), en corps complet comme partiel, sans écriture ni journal ; le libellé, le texte du motif et la mention se changent, même quand le corps renvoie la catégorie et le code inchangés ou entourés d’espaces', async () => {
      let cas = await o.creerCas('AE');
      const brouillon = await o.brouillon([L20('MB-1 ligne 20 %'), L0('MB-1 ligne 0 %', cas.id)]);
      const casDuBrouillon = async () => (await o.lignes(brouillon.id)).map((l) => [l.casTvaZeroId, l.tvaCategorie, l.tvaMotifCode, l.tvaMention]);
      assert.deepEqual(await casDuBrouillon(), [[null, null, null, null], [cas.id, null, null, null]], 'le brouillon porte le cas, sans copie');
      const version = cas.updatedAt;
      const refus = [
        ['catégorie AE → E, avec un code admis pour E (corps complet)', () => o.putCas(cas, { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D' })],
        ['catégorie AE → Z, sans motif (corps complet)', () => o.putCas(cas, { tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: null })],
        ['code VATEX-EU-AE → VATEX-FR-AE, catégorie inchangée (corps complet)', () => o.putCas(cas, { tvaMotifCode: 'VATEX-FR-AE' })],
        ['code seul, en corps partiel', () => b.appeler('put', ROUTES_FE2B.unCas(cas.id), { tvaMotifCode: 'VATEX-FR-AE', expectedUpdatedAt: version })],
        ['catégorie et code, en corps partiel', () => b.appeler('put', ROUTES_FE2B.unCas(cas.id), { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', expectedUpdatedAt: version })],
        ['catégorie changée avec une mention nouvelle', () => o.putCas(cas, { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMention: `TEST mention refusée ${b.suffixe()}` })],
        ['code changé avec un libellé nouveau, par l’administrateur', () => o.putCas(cas, { tvaMotifCode: 'VATEX-FR-AE', libelle: `TEST libellé refusé ${b.suffixe()}` }, b.par('AD'))],
        ['catégorie changée par le directeur', () => o.putCas(cas, { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D' }, b.par('DIR'))],
      ];
      for (const [quoi, appel] of refus) await b.refuse(appel, 409, REFUS_MB1, `MB-1 : ${quoi}`);
      assert.deepEqual(await o.casEnBase(cas.id), { id: cas.id, ...Object.fromEntries(CHAMPS_CAS.map((c) => [c, cas[c]])), actif: true }, 'cas inchangé');

      // Mention nouvelle, corps complet : catégorie et code renvoyés inchangés.
      let depuis = await o.instant();
      const ancienneMention = cas.tvaMention;
      const mention = `TEST Autoliquidation : mention corrigée ${b.suffixe()}`;
      cas = await o.modifierCas(cas, { tvaMention: mention });
      assert.deepEqual([cas.tvaCategorie, cas.tvaMotifCode, cas.tvaMention], ['AE', 'VATEX-EU-AE', mention]);
      assert.equal((await o.casEnBase(cas.id)).tvaMention, mention);
      let [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, [], 'une seule entrée');
      verifierEntree(entree, { action: 'MODIFICATION', cibleId: cas.id, cible: cibleCas(cas.libelle), auteurId: b.secours.id });
      assert.deepEqual([entree.avant, entree.apres], [{ tvaMention: ancienneMention }, { tvaMention: mention }]);

      // Texte du motif nouveau, catégorie et code renvoyés entourés d'espaces : mêmes valeurs une fois nettoyées.
      depuis = await o.instant();
      const ancienMotif = cas.tvaMotifTexte;
      const motif = `TEST motif corrigé ${b.suffixe()}`;
      cas = await o.modifierCas(cas, { tvaCategorie: ' AE ', tvaMotifCode: ' VATEX-EU-AE ', tvaMotifTexte: motif }, b.par('AD'));
      assert.deepEqual(await natureEnBase(cas.id), ['AE', 'VATEX-EU-AE'], 'catégorie et code enregistrés nettoyés');
      assert.equal((await o.casEnBase(cas.id)).tvaMotifTexte, motif);
      [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, []);
      verifierEntree(entree, { action: 'MODIFICATION', cibleId: cas.id, cible: cibleCas(cas.libelle), auteurId: b.comptes.AD.id });
      assert.deepEqual([entree.avant, entree.apres], [{ tvaMotifTexte: ancienMotif }, { tvaMotifTexte: motif }], 'ni la catégorie ni le code au journal');

      // Libellé nouveau, corps complet.
      const libelle = `TEST Cas AE renommé ${b.suffixe()}`;
      cas = await o.modifierCas(cas, { libelle }, b.par('DIR'));
      assert.equal((await o.casEnBase(cas.id)).libelle, libelle);

      // Libellé, texte du motif et mention ensemble, en corps partiel (sans catégorie ni code).
      const ensemble = { libelle: `TEST Cas AE partiel ${b.suffixe()}`, tvaMotifTexte: `TEST motif partiel ${b.suffixe()}`, tvaMention: `TEST Autoliquidation partielle ${b.suffixe()}` };
      cas = await b.ok(b.appeler('put', ROUTES_FE2B.unCas(cas.id), { ...ensemble, expectedUpdatedAt: cas.updatedAt }));
      assert.deepEqual(await o.casEnBase(cas.id), { id: cas.id, ...ensemble, tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', actif: true });

      // Le brouillon porte toujours le cas, sans copie : seule l'émission copie le contenu du jour.
      assert.deepEqual(await casDuBrouillon(), [[null, null, null, null], [cas.id, null, null, null]]);
    });

    // D11, « une fois le cas retiré du brouillon, la catégorie se change ». Deux brouillons portent le cas, le second sur deux
    // lignes : le refus demeure tant qu'une seule ligne d'un seul brouillon le porte ; le cas retiré de toutes (PATCH de la
    // ligne, § 2.3), la catégorie et le code se changent, journalisés ; puis le code seul, dans la nouvelle catégorie. Écarte
    // un refus qui ne lirait que le premier brouillon ou la première ligne, et un refus qui survivrait au retrait.
    test('MB-1 (D11) : tant qu’une ligne d’un brouillon porte le cas, le refus demeure ; le cas retiré de toutes, sa catégorie puis son code se changent, journalisés', async () => {
      let cas = await o.creerCas('AE');
      const premier = await o.brouillon([L0('MB-1 retrait A', cas.id)]);
      const second = await o.brouillon([L0('MB-1 retrait B1', cas.id), L20('MB-1 retrait B 20 %'), L0('MB-1 retrait B2', cas.id)]);
      const changement = { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D' };
      await b.refuse(() => o.putCas(cas, changement), 409, REFUS_MB1, 'deux brouillons portent le cas');
      const [lA] = await o.lignes(premier.id);
      await b.ok(o.patch(premier.id, lA.id, { casTvaZeroId: null }));
      await b.refuse(() => o.putCas(cas, changement), 409, REFUS_MB1, 'le second brouillon porte encore le cas, sur deux lignes');
      const [lB1, , lB2] = await o.lignes(second.id);
      await b.ok(o.patch(second.id, lB1.id, { casTvaZeroId: null }));
      await b.refuse(() => o.putCas(cas, changement), 409, REFUS_MB1, 'la dernière ligne du second brouillon porte encore le cas');
      await b.ok(o.patch(second.id, lB2.id, { casTvaZeroId: null }));

      const depuis = await o.instant();
      cas = await o.modifierCas(cas, changement);
      assert.deepEqual([cas.tvaCategorie, cas.tvaMotifCode], ['E', 'VATEX-EU-D']);
      assert.deepEqual(await natureEnBase(cas.id), ['E', 'VATEX-EU-D']);
      const [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, []);
      verifierEntree(entree, { action: 'MODIFICATION', cibleId: cas.id, cible: cibleCas(cas.libelle), auteurId: b.secours.id });
      assert.deepEqual([entree.avant, entree.apres], [{ tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE' }, { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D' }]);
      cas = await o.modifierCas(cas, { tvaMotifCode: 'VATEX-EU-F' });
      assert.deepEqual(await natureEnBase(cas.id), ['E', 'VATEX-EU-F']);
    });

    // D11 et § 2.7 (« même requête que la désactivation ») : seul un brouillon retient le cas, quel que soit le compte qui l'a
    // créé. Le brouillon d'une assistante technique bloque le changement demandé par l'administration ; une fois ce brouillon
    // émis, la pièce n'est plus un brouillon : la catégorie se change, et la pièce émise garde les copies posées à son
    // émission (copie figée, D8). Écarte un refus limité aux brouillons de l'administration, et un refus étendu aux pièces
    // émises, qui interdirait toute correction d'un cas déjà facturé.
    test('MB-1 (D11) : le brouillon d’une assistante technique retient le cas ; une fois émis, il ne le retient plus, la catégorie se change, et la pièce émise garde ses copies', async () => {
      let cas = await o.creerCas('AE');
      const brouillon = await o.brouillon([L0('MB-1 assistante', cas.id)], b.par('AT'));
      await b.refuse(() => o.putCas(cas, { tvaMotifCode: 'VATEX-FR-AE' }), 409, REFUS_MB1, 'brouillon de l’assistante technique');
      await b.emise(brouillon.id, b.par('AT'));
      const copies = o.copies((await o.lignes(brouillon.id))[0]);
      assert.deepEqual(copies, o.copiesDuCas(cas), 'copies posées à l’émission');
      cas = await o.modifierCas(cas, { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D', tvaMention: `TEST Exonération après l’émission ${b.suffixe()}` });
      assert.deepEqual(await natureEnBase(cas.id), ['E', 'VATEX-EU-D']);
      assert.deepEqual(o.copies((await o.lignes(brouillon.id))[0]), copies, 'la pièce émise garde ses copies');
    });

    // § 2.7, « Concurrence » : la modification prend le verrou du paramétrage, puis le cas FOR UPDATE, comme la désactivation.
    // Une transaction qui tient le cas en partage (comme la création d'un brouillon) et le pose sur un brouillon, sans encore
    // valider, fait attendre le changement de catégorie ; validée, elle laisse le changement voir le brouillon, qui refuse
    // (409). Écarte une lecture des brouillons faite avant le verrou du cas : elle ne verrait pas le brouillon en cours, et le
    // changement passerait sur un cas que ce brouillon porte désormais.
    test('MB-1 (§ 2.7, concurrence) : un changement de catégorie concurrent d’une transaction qui pose le cas sur un brouillon attend le cas, voit le brouillon et refuse (409) ; le cas est inchangé', async () => {
      const cas = await o.creerCas('AE');
      const f = await o.brouillon([L0('MB-1 concurrence')]);
      const [ligne] = await o.lignes(f.id);
      const tenu = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "CasTvaZero" WHERE "id" = ${cas.id} FOR SHARE`;
        await tx.$executeRaw`UPDATE "FactureLigne" SET "casTvaZeroId" = ${cas.id} WHERE "id" = ${ligne.id}`;
      }, { contexte: 'cas tenu en partage et posé sur un brouillon' });
      let fini = false;
      const reponse = Promise.resolve(o.putCas(cas, { tvaCategorie: 'E', tvaMotifCode: 'VATEX-EU-D' })).finally(() => { fini = true; });
      let attend;
      try {
        attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini });
      } finally {
        tenu.liberer();
        await tenu.fin;
      }
      const res = await reponse;
      assert.ok(attend, 'le changement attend la ligne du cas');
      assert.equal(res.status, 409, `${res.status} ${JSON.stringify(res.body)}`);
      assert.equal(res.body?.error, REFUS_MB1);
      assert.deepEqual(await natureEnBase(cas.id), ['AE', 'VATEX-EU-AE'], 'cas inchangé');
      assert.equal((await o.lignes(f.id))[0].casTvaZeroId, cas.id);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // FE-2b-2 : messages de #862, N2 et N3 (cadrage FE-2b-2 v2, § 2.6, D12).
    // ------------------------------------------------------------------------------------------------------------------

    // Textes exacts du § 2.6, apostrophe typographique ; chaque refus sans écriture. N2 : la catégorie inconnue nomme les six
    // catégories d'un cas en « libellé (code) », dans l'ordre de la liste du code ; S, « Taux non nul (S) », avec les taux non
    // nuls écrits à la française (5,5 et non 5.5) ; « « actif » doit valoir true ou false. » est gardé (MB-4). N3 (MB-3) :
    // l'objet s'appelle « code d’unité » dans le doublon (création et modification), dans le refus des clés d'une création et
    // dans le libellé du journal. Lectures écartées : les anciens messages (« choisissez E, AE, K, G, O, Z », « La catégorie S
    // (taux normal) … », « Une correspondance existe déjà … », « Une correspondance se crée … ») ; une apostrophe droite.
    test('messages de #862 (D12) : catégorie inconnue et catégorie S en « libellé (code) », taux à la française ; « code d’unité » au doublon, au refus des clés et au journal ; « « actif » doit valoir true ou false. » gardé ; rien d’écrit', async () => {
      const INCONNUE = 'Catégorie de TVA inconnue : choisissez Exonération (E), Autoliquidation (AE), Livraison intracommunautaire (K), Export (G), Hors champ (O) ou Taux zéro (Z).';
      const CATEGORIE_S = 'La catégorie Taux non nul (S) couvre les lignes à 5,5 %, 10 % et 20 % : elle ne s’emploie pas pour un cas de TVA à 0 %.';
      const DOUBLON = 'Un code d’unité existe déjà pour cette unité.';
      const CLES = 'Un code d’unité se crée par son unité et son code (liste UN/ECE).';
      const ACTIF = '« actif » doit valoir true ou false.';

      const existant = await o.creerCas('AE');
      for (const [quoi, categorie] of [['hors liste', 'X'], ['en minuscules', 'ae'], ['vide', ''], ['de blancs', '  ']]) {
        await b.refuse(() => o.ecrireCas({ ...donneesCas(b.suffixe(), 'E'), tvaCategorie: categorie }), 400, INCONNUE, `création, catégorie ${quoi}`);
        await b.refuse(() => o.putCas(existant, { tvaCategorie: categorie }), 400, INCONNUE, `modification, catégorie ${quoi}`);
      }
      const sansCategorie = donneesCas(b.suffixe(), 'E');
      delete sansCategorie.tvaCategorie;
      await b.refuse(() => o.ecrireCas(sansCategorie), 400, INCONNUE, 'création sans catégorie');
      await b.refuse(() => o.ecrireCas({ ...donneesCas(b.suffixe(), 'E'), tvaCategorie: 'S' }), 400, CATEGORIE_S, 'création, catégorie S');
      await b.refuse(() => o.putCas(existant, { tvaCategorie: 'S' }), 400, CATEGORIE_S, 'modification, catégorie S');
      for (const actif of ['oui', 'true', 1, null]) await b.refuse(() => o.putCas(existant, { actif }), 400, ACTIF, `« actif » à ${JSON.stringify(actif)}`);

      const unite = o.unite('heure');
      const depuis = await o.instant();
      const code = await o.creerCorrespondance(unite, 'HUR');
      const [entree, ...reste] = await o.journalAdmin(depuis);
      assert.deepEqual(reste, []);
      assert.equal(entree.cibleId, code.id);
      assert.equal(entree.cibleLibelle, `Code d’unité « ${unite} »`, 'journal : « code d’unité », apostrophe typographique');
      await b.refuse(() => o.ecrireCorrespondance(unite, 'C62'), 409, DOUBLON, 'doublon à la création');
      await b.refuse(() => o.ecrireCorrespondance(` ${unite} `, 'C62'), 409, DOUBLON, 'doublon à la création, après nettoyage des espaces de bord');
      const autre = await o.creerCorrespondance(o.unite('jour'), 'DAY');
      await b.refuse(() => o.modifierCorrespondance(autre.id, unite, 'DAY'), 409, DOUBLON, 'doublon à la modification');
      await b.refuse(() => b.appeler('post', ROUTES_FE2B.correspondances, { unite: o.unite('cles'), uniteCode: 'C62', code: 'C62' }), 400, CLES, 'clé en trop à la création');
      await b.refuse(() => b.appeler('post', ROUTES_FE2B.correspondances, { unite: o.unite('cles'), uniteCode: 'C62', id: randomUUID() }), 400, CLES, 'identifiant imposé à la création');
    });
  });
}

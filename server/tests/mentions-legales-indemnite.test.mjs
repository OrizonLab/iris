// Lot FE-2c-1 : mentions légales — indemnité forfaitaire pour frais de recouvrement et journal des versions (cadrage FE-2c v2
// du 13-12-2026, § 2.5 et § 2.8 ; critères du § 7 ; tests du § 8.1, T3 compris ; contrat de l'API transmis par Claude Code le
// 13-12-2026).
//
// Décisions et choix appliqués :
//  - Q10 A de Nelson du 06-12-2026 : un texte d'indemnité forfaitaire ; toute version nouvelle exige les mentions, les CGV,
//    les pénalités, les conditions d'escompte (K-1b Q8 A, étendue à toute version) et l'indemnité, rognés et non vides ; les
//    versions existantes ne changent pas ; aucun texte par défaut ;
//  - FE-2c-1b, « QF-1: A » de Nelson du 13-12-2026 (option A : « les deux, quand elles sont remplies ; l'indemnité, sauf sur la
//    facture d'un particulier ») : l'indemnité figée avec la version est imprimée, sous le libellé de l'écran des mentions
//    (MC-20, choix d'affichage par défaut, à confirmer) ; une version sans indemnité n'imprime rien (le détail de l'impression,
//    particulier, copie nulle et avoirs, est éprouvé par impression-reference-indemnite.test.mjs) ;
//  - MC-8 et choix 4.6 du cadrage FE-2 v2 (choix par défaut, à confirmer) : journal des paramètres et des droits, domaine
//    REGLAGES, type PARAMETRES (gardé dix ans, NC-2 : protection générique du type, prouvée par api.test.mjs), cible
//    « Mentions légales, version N », dans la même transaction : CREATION (contenu), PUBLICATION (première publication, jour
//    civil de la société), ACTIVATION (réactivation) ; la version déjà active republiée n'écrit rien (T3).
//
// Chaque refus est prouvé sans écriture (empreinte de toute la base). Fichier propre au lot, avec sa base jetable ; sans
// TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe, mock } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, INDEMNITE, REFUS, banc } from './aides/facture-echeance.mjs';
import { MESSAGES, TEXTES_MENTIONS, outilsFe2c } from './aides/en-tete-facture.mjs';

const TITRE = 'Lot FE-2c-1 : mentions légales — indemnité forfaitaire obligatoire, journal de la création, de la publication et de l’activation d’une version';

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2c1_mentions');
    const o = outilsFe2c(b);
    const textes = (nom) => ({
      mentions: `TEST mentions ${nom}`, cgv: `TEST CGV ${nom}`, penalites: `TEST pénalités ${nom}`, escompte: `TEST escompte ${nom}`, indemniteForfaitaire: `TEST indemnité ${nom}`,
    });
    const creer = (corps, auth = b.par('SA')) => b.appeler('post', '/mentions-legales', corps, auth);
    const publier = (version, auth = b.par('SA')) => b.appeler('post', `/mentions-legales/${version}/publier`, {}, auth);
    const versionEnBase = async (version) => (await b.sql.query(`SELECT "id", "version", "mentions", "cgv", "penalites", "escompte", "indemniteForfaitaire", "actif", "publieeLe"
      FROM "MentionsLegalesVersion" WHERE "version" = $1`, [version])).rows[0];
    const versionActive = async () => (await b.sql.query('SELECT "version" FROM "MentionsLegalesVersion" WHERE "actif"')).rows.map((r) => r.version);
    const journalMentions = async (depuis) => (await o.journalAdmin(depuis)).filter((e) => e.cibleLibelle?.startsWith('Mentions légales'));
    const auteur = (compte) => (compte === 'SA' ? b.secours.id : b.comptes[compte].id);
    const jourDans = (instant, fuseau) => {
      const p = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
      const v = (t) => p.find((x) => x.type === t).value;
      return `${v('year')}-${v('month')}-${v('day')}`;
    };

    // Q10 A : chacun des cinq textes manquant, vide ou fait d'espaces est refusé 400, avec le message exact, sans écriture.
    // Écarte un escompte ou une indemnité restés facultatifs, un texte non rogné.
    test('création : chacun des cinq textes manquant, vide ou fait d’espaces est refusé 400, sans écriture', async () => {
      const complets = textes('refus');
      for (const champ of TEXTES_MENTIONS) {
        const { [champ]: _retire, ...sansLui } = complets;
        await o.refus(() => creer(sansLui), 400, `${champ} absent`, MESSAGES.mentionsObligatoires);
        for (const valeur of ['', '   ', null]) {
          await o.refus(() => creer({ ...complets, [champ]: valeur }), 400, `${champ} = ${JSON.stringify(valeur)}`, MESSAGES.mentionsObligatoires);
        }
      }
    });

    // Création : les cinq textes rognés ; la version suit la dernière ; elle naît inactive et non publiée ; l'indemnité se lit
    // dans la liste. Journal : une seule entrée CREATION, REGLAGES / PARAMETRES, cible « Mentions légales, version N »,
    // identifiant de la version, avant vide, après la version et ses cinq textes rognés, au nom de l'auteur.
    test('création : version enregistrée avec l’indemnité, lue par la liste, et une entrée CREATION au journal des paramètres', async () => {
      const derniere = Math.max(...(await b.sql.query('SELECT "version" FROM "MentionsLegalesVersion"')).rows.map((r) => r.version));
      const saisis = textes('création');
      const depuis = await o.instant();
      const creee = await b.ok(creer(Object.fromEntries(Object.entries(saisis).map(([k, v]) => [k, `  ${v}  `]))), 201);
      assert.equal(creee.version, derniere + 1);
      assert.equal(creee.indemniteForfaitaire, saisis.indemniteForfaitaire);
      const enBase = await versionEnBase(creee.version);
      assert.deepEqual({ ...enBase, id: undefined }, { id: undefined, version: derniere + 1, ...saisis, actif: false, publieeLe: null });
      const liste = await b.ok(b.appeler('get', '/mentions-legales'));
      assert.equal(liste.find((v) => v.version === creee.version)?.indemniteForfaitaire, saisis.indemniteForfaitaire, 'liste des versions');
      const entrees = await journalMentions(depuis);
      assert.equal(entrees.length, 1, JSON.stringify(entrees));
      const [e] = entrees;
      assert.deepEqual(
        [e.domaine, e.type, e.action, e.cibleId, e.cibleLibelle, e.avant, e.apres, e.auteurId],
        ['REGLAGES', 'PARAMETRES', 'CREATION', enBase.id, `Mentions légales, version ${creee.version}`, null, { version: creee.version, ...saisis }, b.secours.id],
      );
    });

    // Première publication : PUBLICATION, avant { actif: false }, après { actif: true, publieeLe } au jour civil de la société de
    // l'instant enregistré ; la version précédente n'est plus active. Fuseau de Nouméa (UTC+11) et horloge du serveur, qui tourne
    // dans ce processus, figée le temps de la publication au dernier 21 h UTC passé (convention de `figerHorlogeA21hUtc`
    // d'api.test.mjs : jamais dans le futur, où la session de test serait expirée) : Nouméa est alors au lendemain, Paris et UTC
    // au même jour. Écarte, à toute heure d'exécution, le jour UTC de l'instant (mutant M30, qui survivait sans l'horloge figée
    // entre 0 h et 13 h UTC) et le jour de Paris (fuseau par défaut) ; un témoin vérifie que les jours diffèrent bien. Republication d'une version déjà publiée, inactive : ACTIVATION, avant { actif: false },
    // après { actif: true }, date de première publication inchangée. Une seule entrée chaque fois.
    test('publication : PUBLICATION au jour de la société pour la première, ACTIVATION pour une version déjà publiée, une entrée chacune', async () => {
      const v1 = await b.ok(creer(textes('v1')), 201);
      const v2 = await b.ok(creer(textes('v2')), 201);
      const fuseauSociete = 'Pacific/Noumea';
      await o.fuseau(fuseauSociete);
      let depuis;
      let premiere;
      try {
        depuis = await o.instant();
        const maintenant = new Date();
        const aujourdhui21h = Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate(), 21);
        const fige = aujourdhui21h <= maintenant.getTime() ? aujourdhui21h : aujourdhui21h - 86_400_000;
        mock.timers.enable({ apis: ['Date'], now: fige });
        try {
          await b.ok(publier(v1.version));
        } finally {
          mock.timers.reset();
        }
        premiere = await versionEnBase(v1.version);
        assert.ok(premiere.publieeLe instanceof Date && premiere.actif);
        assert.equal(premiere.publieeLe.getTime(), fige, 'instant de publication : celui de l’horloge figée');
        const jourSociete = jourDans(premiere.publieeLe, fuseauSociete);
        assert.notEqual(jourSociete, premiere.publieeLe.toISOString().slice(0, 10), 'témoin : jour de Nouméa différent du jour UTC');
        assert.notEqual(jourSociete, jourDans(premiere.publieeLe, 'Europe/Paris'), 'témoin : jour de Nouméa différent du jour de Paris');
      } finally {
        await o.fuseau('Europe/Paris');
      }
      let entrees = await journalMentions(depuis);
      assert.equal(entrees.length, 1, JSON.stringify(entrees));
      assert.deepEqual(
        [entrees[0].type, entrees[0].action, entrees[0].cibleId, entrees[0].cibleLibelle, entrees[0].avant, entrees[0].apres, entrees[0].auteurId],
        ['PARAMETRES', 'PUBLICATION', premiere.id, `Mentions légales, version ${v1.version}`, { actif: false }, { actif: true, publieeLe: jourDans(premiere.publieeLe, fuseauSociete) }, b.secours.id],
      );
      assert.match(entrees[0].apres.publieeLe, /^\d{4}-\d{2}-\d{2}$/);
      depuis = await o.instant();
      await b.ok(publier(v2.version));
      assert.deepEqual(await versionActive(), [v2.version]);
      entrees = await journalMentions(depuis);
      assert.deepEqual(entrees.map((e) => [e.action, e.cibleLibelle]), [['PUBLICATION', `Mentions légales, version ${v2.version}`]], 'aucune entrée pour la version désactivée');
      depuis = await o.instant();
      await b.ok(publier(v1.version, b.par('DIR')));
      assert.deepEqual(await versionActive(), [v1.version]);
      assert.equal((await versionEnBase(v1.version)).publieeLe.getTime(), premiere.publieeLe.getTime(), 'date de première publication inchangée');
      entrees = await journalMentions(depuis);
      assert.equal(entrees.length, 1, JSON.stringify(entrees));
      assert.deepEqual(
        [entrees[0].type, entrees[0].action, entrees[0].cibleId, entrees[0].cibleLibelle, entrees[0].avant, entrees[0].apres, entrees[0].auteurId],
        ['PARAMETRES', 'ACTIVATION', premiere.id, `Mentions légales, version ${v1.version}`, { actif: false }, { actif: true }, b.comptes.DIR.id],
      );
    });

    // T3 : republier la version active répond 200 avec la version, et n'écrit rien (ni version, ni journal).
    test('T3 : republier la version active répond 200 et n’écrit rien', async () => {
      const v = await b.ok(creer(textes('T3')), 201);
      await b.ok(publier(v.version));
      const corps = await b.sansEcriture(() => publier(v.version), 200, 'version active republiée');
      assert.deepEqual([corps.version, corps.actif, corps.indemniteForfaitaire], [v.version, true, v.indemniteForfaitaire]);
    });

    // Chaque compte de l'administration crée et publie, à son nom au journal ; les autres types (assistantes techniques
    // comprises) reçoivent 403, sans session ou par une clé d'intégration 401, sans écriture.
    test('droits : l’administration crée et publie à son nom ; les autres types 403, sans session ou clé 401, sans écriture', async () => {
      for (const compte of ADMINISTRATION) {
        const depuis = await o.instant();
        const v = await b.ok(creer(textes(`par ${compte}`), b.par(compte)), 201);
        await b.ok(publier(v.version, b.par(compte)));
        const entrees = await journalMentions(depuis);
        assert.deepEqual(entrees.map((e) => [e.action, e.auteurId]), [['CREATION', auteur(compte)], ['PUBLICATION', auteur(compte)]], compte);
      }
      const brouillon = await b.ok(creer(textes('non publiée')), 201);
      const cle = await o.cleIntegration();
      for (const compte of [...ASSISTANTES, ...AUTRES_TYPES]) {
        await o.refus(() => creer(textes(compte), b.par(compte)), 403, `${compte} : création`);
        await o.refus(() => publier(brouillon.version, b.par(compte)), 403, `${compte} : publication`);
      }
      await o.refus(() => creer(textes('sans session'), null), 401, 'création sans session', REFUS.authentification);
      await o.refus(() => creer(textes('clé'), b.entete(cle.apiKey)), 401, 'création par une clé d’intégration', REFUS.session);
      await o.refus(() => publier(brouillon.version, b.entete(cle.apiKey)), 401, 'publication par une clé d’intégration', REFUS.session);
    });

    // Même transaction : un journal qui ne s'écrit pas (déclencheur de test, posé puis retiré) fait échouer la création et la
    // publication, sans version créée ni publiée. Écarte une journalisation hors de la transaction de l'écriture.
    test('même transaction : si l’entrée du journal ne s’écrit pas, ni la version ni sa publication ne sont enregistrées', async () => {
      const attente = await b.ok(creer(textes('attente')), 201);
      const actives = await versionActive();
      await b.sql.query(`CREATE OR REPLACE FUNCTION "test_fe2c1_journal_en_echec"() RETURNS trigger AS $$
        BEGIN IF NEW."cibleLibelle" LIKE 'Mentions légales, version %' THEN RAISE EXCEPTION 'TEST journal en échec'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
      await b.sql.query('CREATE TRIGGER "test_fe2c1_journal_en_echec" BEFORE INSERT ON "JournalAdministration" FOR EACH ROW EXECUTE FUNCTION "test_fe2c1_journal_en_echec"()');
      try {
        await o.refus(() => creer(textes('échec')), 500, 'création, journal en échec', 'Création de la version légale impossible.');
        await o.refus(() => publier(attente.version), 500, 'publication, journal en échec', 'Publication de la version légale impossible.');
      } finally {
        await b.sql.query('DROP TRIGGER IF EXISTS "test_fe2c1_journal_en_echec" ON "JournalAdministration"');
        await b.sql.query('DROP FUNCTION IF EXISTS "test_fe2c1_journal_en_echec"()');
      }
      const v = await versionEnBase(attente.version);
      assert.deepEqual([v.actif, v.publieeLe], [false, null], 'version en attente ni publiée ni active');
      assert.deepEqual(await versionActive(), actives, 'version active inchangée');
    });

    // En base : l'indemnité d'une version publiée est immuable (déclencheur étendu) ; témoin : celle d'une version non publiée
    // se modifie.
    test('en base : l’indemnité d’une version publiée est immuable ; celle d’une version non publiée se modifie', async () => {
      const publiee = await b.ok(creer(textes('publiée')), 201);
      await b.ok(publier(publiee.version));
      const nonPubliee = await b.ok(creer(textes('brouillon')), 201);
      const essai = (version, valeur) => b.essaiSql([['UPDATE "MentionsLegalesVersion" SET "indemniteForfaitaire" = $2 WHERE "version" = $1', [version, valeur]]]);
      for (const valeur of ['TEST autre indemnité', null]) {
        const e = await essai(publiee.version, valeur);
        assert.ok(e?.message?.includes(MESSAGES.versionFigee), `version publiée, ${JSON.stringify(valeur)} : ${JSON.stringify(e)}`);
      }
      assert.equal(await essai(nonPubliee.version, 'TEST autre indemnité'), null, 'témoin : version non publiée');
    });

    // Les versions existantes ne changent pas : une version d'avant le lot (sans escompte ni indemnité, écrite en base) se lit
    // avec une indemnité vide et se republie ; la facture d'un client professionnel émise sous elle n'imprime aucune indemnité.
    // La facture lit l'indemnité de sa version ; depuis FE-2c-1b (« QF-1: A »), le PDF d'une facture d'un professionnel
    // l'imprime, une fois, sous le libellé de l'écran des mentions (MC-20). Écarte l'impression d'avant le lot (aucune), un
    // libellé imprimé sans texte, l'indemnité de la version active lue à l'impression au lieu de celle de la pièce.
    test('versions d’avant le lot inchangées et sans indemnité imprimée ; la facture émise rend l’indemnité de sa version, que le PDF imprime (QF-1 A)', async () => {
      const ancienne = await b.publierMentions({ escompte: null, nom: 'avant le lot' });
      const lue = (await b.ok(b.appeler('get', '/mentions-legales'))).find((v) => v.version === ancienne.version);
      assert.deepEqual([lue.escompte, lue.indemniteForfaitaire, lue.actif], [null, null, true]);
      const sousAncienne = await b.factureHorsAffaire();
      assert.equal((await b.emise(sousAncienne.id)).mentionsLegalesVersion?.version, ancienne.version, 'témoin : émise sous la version d’avant le lot');
      const actuelle = await b.publierMentions({ nom: 'actuelle' });
      const f = await b.factureHorsAffaire();
      const emise = await b.emise(f.id);
      assert.deepEqual([emise.mentionsLegalesVersion?.version, emise.mentionsLegalesVersion?.indemniteForfaitaire], [actuelle.version, INDEMNITE], 'réponse de l’émission');
      const texte = await b.pdf(f.id);
      const ligne = `Indemnité forfaitaire pour frais de recouvrement : ${INDEMNITE}`;
      assert.ok(texte.includes(ligne), `indemnité imprimée : « ${ligne} » dans ${texte}`);
      assert.equal(texte.split(INDEMNITE).length - 1, 1, 'indemnité imprimée une fois');
      const texteAncienne = await b.pdf(sousAncienne.id);
      assert.ok(!texteAncienne.includes(INDEMNITE) && !texteAncienne.includes('Indemnité forfaitaire pour frais de recouvrement'), 'version d’avant le lot : aucune indemnité imprimée, même après la publication d’une version qui en porte une');
    });
  });
}

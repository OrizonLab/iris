// Lot « refus de l'émission d'une facture de matériel au financeur sans site de livraison » (carte CE-1055-1).
//
// Décision : réponse de Nelson du 26-12-2026 (11:14:42 UTC) à la carte CE-1055-1, « Bloquer l'émission d'une facture de
// matériel au financeur si la location n'a pas d'adresse de livraison ? » : « Oui, bloquer dans ce seul cas » ; conséquence
// affichée : « Iris refuse d'émettre une facture de matériel liée à une location sans site de livraison ; dans les autres cas,
// il affiche seulement un rappel. » Réserve R-1059-2 de l'avis de l'expert-comptable sur #1059 : « refuser avant le numéro un
// brouillon B ou M lié à une location sans site ». Elle remplace, pour ce seul cas, le choix par défaut 3 de K-6d (#1055 : un
// rappel, pas de refus) ; le lien absent reste un rappel.
//
// Règle testée (cadrage du lot transmis par Claude Code le 26-12-2026) :
//  - POST /api/factures/:id/emettre refuse (409), avant le numéro, un brouillon hors affaire lié à une location financée sans
//    site de livraison dont la catégorie à l'émission (choisie, sinon déduite des lignes) est B ou M ; texte propre à une
//    location clôturée (elle ne se modifie plus) ; aucun numéro consommé, le brouillon reste brouillon, aucun journal ;
//  - admis : catégorie S (choisie ou déduite), brouillon non lié (rappel seul), location avec site (lieu copié) ;
//  - natures mêlées sans catégorie : refus de RI-2/C inchangé, puis refus du lot dès que B ou M est choisie ;
//  - une fois le site posé sur la location active, l'émission est admise et copie le lieu ;
//  - `refusLivraison` de GET /api/factures (liste complète et paginée) : le texte du refus, ou null ;
//  - garde en base Facture_livraison_location_site_check (migration 20261226120000_emission_livraison_sans_site) : une
//    facture émise, réglée ou annulée liée à une location, en B ou M, porte un lieu ; un avoir n'est pas visé.
// Aucun montant ne change : les prix saisis ne servent qu'à créer des pièces valides (règle 2 : facture figée et numérotation).
// Lot suivant (réponse de Nelson du 26-12-2026, 13:28:01 UTC : « Refuser la clôture sans adresse » ; réserve R-1066-1) : une
// location financée ne se clôture plus sans site (location-cloture-sans-site.test.mjs) ; la location clôturée sans site de ce
// fichier est un état hérité, posé en mode réplica.
//
// Requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier (banc de aides/facture-echeance.mjs : société,
// comptes de chaque type, paramétrage comptable, mentions publiées, empreinte de toute la base). Chaque refus est vérifié par
// son statut, son texte exact et l'empreinte inchangée de toute la base (séquence, facture, journal compris).
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, fr } from './aides/facture-echeance.mjs';
import { LIEU_NUL, outilsFe2c } from './aides/en-tete-facture.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE = 'Refus de l’émission d’une facture de matériel au financeur liée à une location sans site de livraison (CE-1055-1, R-1059-2) — refus avant le numéro, cas admis, refusLivraison, garde en base, droits';

// Textes exacts du code du lot (server/src/domaines/factures/locationFinancee.ts), apostrophe typographique.
const REFUS = {
  active: 'Émission refusée : cette facture de livraison de biens (catégorie B ou M) est liée à une location financée sans site de livraison. Renseignez le site de livraison sur la location (écran Contrats récurrents), puis émettez.',
  cloturee: 'Émission refusée : cette facture de livraison de biens (catégorie B ou M) est liée à une location financée clôturée sans site de livraison, qui ne se modifie plus.',
  // Refus de l'émission sans catégorie (factures/controleFactureElectronique.ts, REFUS_CATEGORIE ; lot RI-2/C), inchangé.
  categorie: 'Mention obligatoire manquante : catégorie d’opération (BT-23), que les lignes ne permettent pas de proposer : choisissez-la sur le brouillon (livraison de biens, prestation de services, ou livraison de biens et prestation de services) avant d’émettre.',
  // Garde de l'émission d'une location annulée par une écriture directe (refuserOrigineAnnulee, K-6d-1), qui passe avant.
  locationAnnulee: 'La location financée liée à ce brouillon est annulée : retirez le lien avant d’émettre.',
  introuvable: REFUS_BANC.factureIntrouvable,
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
};
// Rappels du brouillon (SIGNAL_LIVRAISON_LOCATION), textes changés par le lot pour dire le refus.
const SIGNAL = {
  SANS_SITE: 'Adresse de livraison absente : la location financée liée n’a pas de site de livraison ; renseignez-le sur la location (écran Contrats récurrents) : sans lui, Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).',
  SANS_SITE_CLOTUREE: 'Adresse de livraison absente : la location financée liée est clôturée sans site de livraison et ne se modifie plus : Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).',
  SANS_LIEN: 'Ce client est le financeur d’une location financée : si cette facture lui vend le matériel d’une location, liez-la à cette location pour imprimer l’adresse de livraison chez le locataire.',
};
const CONTRAINTE = 'Facture_livraison_location_site_check';
const MIGRATION = '20261226120000_emission_livraison_sans_site';
const SITE_FR = { nom: 'TEST Dépôt du locataire CE-1055-1', adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' };
const SITE_BE = { nom: 'TEST Agence belge CE-1055-1', adresse: '12 rue du Chantier', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' };
const LIVRAISON = 'Adresse de livraison';
const LIVRAISON_FR = `${LIVRAISON} : 8 allée des Travaux, Porte 2, 50000 Saint-Lô`;

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k6ess');
    const o = outilsFe2c(b);
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];

    // --- Dossier : un financeur (fiche client complète), un locataire et ses deux sites ---
    const dossier = async (libelle) => {
      const financeurClient = await b.nouveauClient(`CE-1055-1 financeur ${libelle}`);
      const financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: financeurClient.id }), 201);
      const locataire = await b.nouveauClient(`CE-1055-1 locataire ${libelle}`);
      const siteFr = await b.ok(b.appeler('post', `/clients/${locataire.id}/sites`, SITE_FR), 201);
      const siteBe = await b.ok(b.appeler('post', `/clients/${locataire.id}/sites`, SITE_BE), 201);
      return { financeur, financeurClient, locataire, siteFr, siteBe };
    };
    const creerLocation = (d, extra = {}, auth = b.par('SA')) => b.ok(b.appeler('post', '/contrats-recurrents', {
      clientId: d.locataire.id, type: 'LOCATION', libelle: `TEST Location CE-1055-1 ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
      periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: d.financeur.id, numeroDossier: `TEST-CE1055-${b.suffixe()}`, loyerHt: '1234,56', ...extra,
    }, auth), 201);
    const modifierLocation = (id, corps, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}`, { motif: 'TEST CE-1055-1 site de livraison', ...corps }, auth);
    // Location clôturée sans site : depuis la réponse de Nelson du 26-12-2026 (13:28:01 UTC) à la carte « Location clôturée sans
    // adresse : que faire, puisque l'émission sera bloquée ? » (« Refuser la clôture sans adresse » ; réserve R-1066-1), l'API et la
    // base refusent cette clôture (location-cloture-sans-site.test.mjs). L'état n'existe plus qu'hérité ; le code garde pour lui
    // son refus et son rappel propres : il est posé par une écriture directe en mode réplica (déclencheurs coupés).
    const clotureHeritee = (id) => o.sqlReplica([['UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\' WHERE "id" = $1', [id]]]);

    // --- Brouillons hors affaire au financeur ---
    const ARTICLE = () => ({ designation: `TEST CE-1055-1 matériel loué ${b.suffixe()}`, nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 1000, tauxTva: 20 });
    const PRESTATION = () => ({ designation: `TEST CE-1055-1 mise en service ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 });
    const MELEES = () => [ARTICLE(), PRESTATION()];
    // `locationId` absent : aucune clé envoyée ; `categorie` : choisie sur le brouillon après sa création (PATCH de l'en-tête).
    const brouillon = async (client, locationId, { lignes = [ARTICLE()], categorie = null } = {}, auth = b.par('SA')) => {
      const f = await b.ok(b.appeler('post', '/factures', {
        clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST CE-1055-1 vente du matériel au financeur', lignes,
        ...(locationId === undefined ? {} : { locationFinanceeId: locationId }),
      }, auth), 201);
      if (categorie) await b.ok(b.modifierBrouillon(f.id, { categorieOperation: categorie }, auth));
      return f;
    };
    const patch = (id, corps, auth = b.par('SA')) => b.ok(b.modifierBrouillon(id, corps, auth));

    // --- Lectures ---
    const annee = () => Number(b.jour.slice(0, 4));
    const rangDe = (numero) => Number(numero.slice(numero.lastIndexOf('-') + 1));
    const categorieEnBase = async (id) => (await b.sql.query('SELECT "categorieOperation" FROM "Facture" WHERE "id" = $1', [id])).rows[0].categorieOperation;
    const actions = async (id) => (await b.journalEnBase(id)).map((e) => e.action);
    const listeFactures = (auth = b.par('SA')) => b.ok(b.appeler('get', '/factures', undefined, auth));
    const lue = async (id, auth = b.par('SA')) => {
      const piece = (await listeFactures(auth)).find((f) => f.id === id);
      assert.ok(piece, `pièce ${id} absente de la liste`);
      assert.ok(Object.hasOwn(piece, 'refusLivraison'), `${id} : clé refusLivraison absente`);
      return piece;
    };
    // Refus de l'émission : statut et texte exacts, rien d'écrit (empreinte de toute la base : séquence, facture, lignes, journal,
    // écritures), puis relecture explicite : brouillon sans numéro, aucune entrée EMISSION, séquence de l'année inchangée.
    const refusEmission = async (f, message, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee());
      await b.refuse(() => b.emettre(f.id, auth), 409, message, quoi);
      const enBase = await b.facture(f.id);
      assert.deepEqual([enBase.statut, enBase.numero], ['BROUILLON', null], `${quoi} : brouillon resté brouillon, sans numéro`);
      assert.ok(!(await actions(f.id)).includes('EMISSION'), `${quoi} : aucune entrée EMISSION au journal`);
      assert.equal(await b.sequence(annee()), sequence, `${quoi} : aucun numéro consommé`);
    };
    // Émission admise : numéro au rang suivant de la séquence, entrée EMISSION, catégorie copiée, lieu attendu.
    const emissionAdmise = async (f, { categorie, lieu }, quoi, auth = b.par('SA')) => {
      const sequence = await b.sequence(annee());
      const emise = await b.emise(f.id, auth);
      assert.equal(emise.statut, 'EMISE', `${quoi} : émise`);
      assert.equal(rangDe(emise.numero), sequence + 1, `${quoi} : numéro au rang suivant (${emise.numero})`);
      assert.equal(await b.sequence(annee()), sequence + 1, `${quoi} : un seul rang consommé`);
      assert.deepEqual([await categorieEnBase(f.id), await o.lieu(f.id)], [categorie, lieu], `${quoi} : catégorie et lieu copiés`);
      assert.equal((await actions(f.id)).at(-1), 'EMISSION', `${quoi} : entrée EMISSION`);
      return emise;
    };

    // ==================================================================================================================
    // Modèle.
    // ==================================================================================================================

    // Écarte : une migration absente ou non terminée ; une contrainte absente, posée NOT VALID ou d'un autre type.
    test('modèle : migration 20261226120000_emission_livraison_sans_site appliquée ; contrainte CHECK Facture_livraison_location_site_check validée', async () => {
      const { rows: migration } = await b.sql.query('SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = $1', [MIGRATION]);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée');
      const { rows } = await b.sql.query(`SELECT contype::text AS type, convalidated AS validee FROM pg_constraint WHERE conrelid = '"Facture"'::regclass AND conname = $1`, [CONTRAINTE]);
      assert.deepEqual(rows, [{ type: 'c', validee: true }]);
    });

    // ==================================================================================================================
    // Refus de l'émission (CE-1055-1, R-1059-2).
    // ==================================================================================================================

    // Location active sans site. Catégorie « choisie, sinon déduite des lignes » : B choisie et M choisie sur des natures mêlées,
    // B déduite d'articles seuls, B choisie sur des prestations seules, M choisie sur des articles seuls. Écarte : un refus limité
    // à la catégorie déduite (B ou M choisie passerait) ou à la catégorie choisie (B déduite passerait) ; une catégorie lue sur
    // les lignes plutôt que sur le choix (B choisie sur des prestations passerait, lue S) ; un refus réservé à l'administration ;
    // un refus rendu après le numéro (rang consommé, brouillon numéroté) ou qui écrirait (journal, écritures) ; un autre texte.
    test('refus 409 avant le numéro, location active sans site : B choisie, M choisie, B déduite (articles seuls), B choisie sur des prestations, M choisie sur des articles — texte exact, par chaque compte de l’administration et de l’assistante technique, rien d’écrit, aucun numéro consommé, brouillon resté brouillon, journal sans EMISSION', async () => {
      const d = await dossier('refus, active');
      const location = await creerLocation(d);
      const tousLesCas = [
        ['B choisie (natures mêlées)', { lignes: MELEES(), categorie: 'B' }],
        ['M choisie (natures mêlées)', { lignes: MELEES(), categorie: 'M' }],
        ['B déduite (articles seuls)', { lignes: [ARTICLE(), ARTICLE()] }],
        ['B choisie sur des prestations seules', { lignes: [PRESTATION()], categorie: 'B' }],
        ['M choisie sur des articles seuls', { lignes: [ARTICLE()], categorie: 'M' }],
      ];
      for (const code of ADMIS) {
        const auth = b.par(code);
        // Tous les cas pour le super administrateur et une assistante technique ; B déduite et M choisie pour les autres comptes.
        const cas = ['SA', 'AT'].includes(code) ? tousLesCas : tousLesCas.filter(([quoi]) => quoi.startsWith('B déduite') || quoi.startsWith('M choisie (natures'));
        for (const [quoi, options] of cas) {
          const f = await brouillon(d.financeurClient, location.id, { lignes: options.lignes.map((l) => ({ ...l, designation: `${l.designation} ${code}` })), categorie: options.categorie }, auth);
          assert.equal((await lue(f.id, auth)).refusLivraison, REFUS.active, `${code}, ${quoi} : refusLivraison de la liste`);
          await refusEmission(f, REFUS.active, `${code}, ${quoi}`, auth);
        }
      }
      // Témoin : la facture suivante prend le rang suivant de la séquence (aucun rang perdu par les refus).
      const avecSite = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      await emissionAdmise(await brouillon(d.financeurClient, avecSite.id), { categorie: 'B', lieu: o.lieuDuSite(d.siteFr) }, 'témoin après les refus');
    });

    // Location clôturée sans site (le lien reste admis, choix par défaut 4 de K-6d) : son site ne se renseigne plus, d'où un texte
    // sans remède. Depuis le refus de la clôture sans site (réponse de Nelson du 26-12-2026, 13:28:01 UTC), cet état n'existe plus
    // qu'hérité : il est posé en mode réplica (clotureHeritee). Écarte : le texte de la location active (« Renseignez le site… », impossible ici) ; une émission admise pour
    // une location qui n'est plus active (lecture « clôturée = hors du refus ») ; un refus qui ne vaudrait que pour un brouillon
    // créé après la clôture.
    test('location clôturée sans site (état hérité, posé en mode réplica) : refus 409 au texte propre (B déduite, B et M choisies), brouillon créé avant ou après la clôture, rappel « clôturée », rien d’écrit ; S choisie : admise, sans lieu', async () => {
      const d = await dossier('refus, clôturée');
      const location = await creerLocation(d);
      const avant = await brouillon(d.financeurClient, location.id);
      await clotureHeritee(location.id);
      const cas = [
        ['B déduite, brouillon d’avant la clôture', avant],
        ['B déduite, brouillon d’après la clôture', await brouillon(d.financeurClient, location.id)],
        ['B choisie (natures mêlées)', await brouillon(d.financeurClient, location.id, { lignes: MELEES(), categorie: 'B' })],
        ['M choisie (natures mêlées)', await brouillon(d.financeurClient, location.id, { lignes: MELEES(), categorie: 'M' })],
      ];
      for (const [quoi, f] of cas) {
        const piece = await lue(f.id);
        assert.deepEqual([piece.refusLivraison, piece.signalLivraison], [REFUS.cloturee, SIGNAL.SANS_SITE_CLOTUREE], `${quoi} : refus et rappel de la liste`);
        await refusEmission(f, REFUS.cloturee, quoi);
      }
      const fAt = await brouillon(d.financeurClient, location.id, {}, b.par('AT'));
      await refusEmission(fAt, REFUS.cloturee, 'assistante technique', b.par('AT2'));
      // S choisie sur des natures mêlées : hors du refus, émise sans lieu (aucun site).
      const s = await brouillon(d.financeurClient, location.id, { lignes: MELEES(), categorie: 'S' });
      assert.equal((await lue(s.id)).refusLivraison, null, 'S choisie : aucun refus');
      await emissionAdmise(s, { categorie: 'S', lieu: LIEU_NUL }, 'S choisie, location clôturée sans site');
    });

    // « Dans ce seul cas » : les autres cas restent admis. Écarte : un refus étendu à la catégorie S (aucune adresse de livraison ne
    // s'imprime) ; un refus du brouillon non lié d'un financeur (le lien absent reste un rappel) ; un refus d'une location avec
    // site ; un lieu inventé sans site ; un lieu non copié avec site ; une catégorie non copiée à l'émission.
    test('admis : S choisie (natures mêlées, articles seuls) et S déduite (prestations seules) liées à une location sans site, émises sans lieu ; B non liée du financeur (rappel du lien seul), émise sans lieu ; B et M liées à une location avec site, lieu copié et « Adresse de livraison » imprimée', async () => {
      const d = await dossier('admis');
      const sansSite = await creerLocation(d);
      const avecSite = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const cas = [
        ['S choisie (natures mêlées), sans site', await brouillon(d.financeurClient, sansSite.id, { lignes: MELEES(), categorie: 'S' }), null, 'S', LIEU_NUL],
        ['S choisie (articles seuls), sans site', await brouillon(d.financeurClient, sansSite.id, { categorie: 'S' }), null, 'S', LIEU_NUL],
        ['S déduite (prestations seules), sans site', await brouillon(d.financeurClient, sansSite.id, { lignes: [PRESTATION()] }), null, 'S', LIEU_NUL],
        ['B non liée du financeur', await brouillon(d.financeurClient, undefined), SIGNAL.SANS_LIEN, 'B', LIEU_NUL],
        ['B déduite, avec site', await brouillon(d.financeurClient, avecSite.id), null, 'B', o.lieuDuSite(d.siteFr)],
        ['M choisie, avec site', await brouillon(d.financeurClient, avecSite.id, { lignes: MELEES(), categorie: 'M' }), null, 'M', o.lieuDuSite(d.siteFr)],
      ];
      for (const [quoi, f, signal, categorie, lieu] of cas) {
        const piece = await lue(f.id);
        assert.deepEqual([piece.refusLivraison, piece.signalLivraison], [null, signal], `${quoi} : aucun refus, rappel attendu`);
        await emissionAdmise(f, { categorie, lieu }, quoi);
        const texte = await b.pdf(f.id);
        if (['B', 'M'].includes(categorie) && lieu !== LIEU_NUL) assert.ok(texte.includes(LIVRAISON_FR), `${quoi} : adresse de livraison imprimée\n${texte}`);
        else assert.ok(!texte.includes(LIVRAISON), `${quoi} : aucune adresse de livraison`);
      }
      // L'assistante technique émet aussi une S liée à une location sans site.
      const sAt = await brouillon(d.financeurClient, sansSite.id, { lignes: [PRESTATION()] }, b.par('AT'));
      await emissionAdmise(sAt, { categorie: 'S', lieu: LIEU_NUL }, 'assistante technique, S déduite', b.par('AT'));
    });

    // Lot RI-2/C : sans catégorie choisie ni déduite (natures mêlées), l'émission reste refusée pour la catégorie, et le refus du
    // lot n'est pas rendu (`refusLivraison` null : l'écran demande la confirmation avec le rappel, puis le serveur refuse). Dès que
    // B ou M est choisie, le refus du lot ; catégorie retirée : de nouveau le refus de RI-2/C ; S choisie : admise. Écarte : le
    // refus du lot à la place de celui de la catégorie (le remède serait faux : choisir S suffirait) ; un refusLivraison figé à la
    // création ; un refus maintenu pour S.
    test('natures mêlées sans catégorie, liée sans site : refus de RI-2/C inchangé (409, rien d’écrit), refusLivraison null, rappel ; B ou M choisie : refus du lot ; catégorie retirée : refus de RI-2/C ; S choisie : émise sans lieu', async () => {
      const d = await dossier('mêlées');
      const location = await creerLocation(d);
      const f = await brouillon(d.financeurClient, location.id, { lignes: MELEES() });
      const etat = async () => { const p = await lue(f.id); return [p.refusLivraison, p.signalLivraison]; };
      assert.deepEqual(await etat(), [null, SIGNAL.SANS_SITE], 'sans catégorie : aucun refus du lot, rappel');
      await refusEmission(f, REFUS.categorie, 'sans catégorie : refus de RI-2/C');
      for (const categorie of ['B', 'M']) {
        await patch(f.id, { categorieOperation: categorie });
        assert.deepEqual(await etat(), [REFUS.active, SIGNAL.SANS_SITE], `${categorie} choisie : refus du lot`);
        await refusEmission(f, REFUS.active, `${categorie} choisie`);
      }
      await patch(f.id, { categorieOperation: null });
      assert.deepEqual(await etat(), [null, SIGNAL.SANS_SITE], 'catégorie retirée : plus de refus du lot');
      await refusEmission(f, REFUS.categorie, 'catégorie retirée : refus de RI-2/C');
      await patch(f.id, { categorieOperation: 'S' });
      assert.deepEqual(await etat(), [null, null], 'S choisie : ni refus ni rappel');
      await emissionAdmise(f, { categorie: 'S', lieu: LIEU_NUL }, 'S choisie');
    });

    // Remède du refus : renseigner le site sur la location active. Le même brouillon, refusé, s'émet ensuite et copie le site
    // (lu à l'émission). Le refus suit la location : site retiré (aucune facture émise ne l'a copié), refus revenu. Écarte : un
    // refus figé sur le brouillon (il faudrait le recréer) ; une émission qui copierait l'ancien état (aucun lieu) ; un
    // refusLivraison qui ne suivrait pas le site.
    test('site posé sur la location active après le refus : refusLivraison et rappel s’éteignent, le même brouillon s’émet (B déduite et M choisie), lieu copié, « Adresse de livraison » imprimée ; site retiré avant toute copie : le refus revient', async () => {
      const d = await dossier('remède');
      const location = await creerLocation(d);
      const fB = await brouillon(d.financeurClient, location.id);
      const fM = await brouillon(d.financeurClient, location.id, { lignes: MELEES(), categorie: 'M' });
      for (const [quoi, f] of [['B déduite', fB], ['M choisie', fM]]) await refusEmission(f, REFUS.active, `${quoi} : refus`);
      // Le site posé puis retiré, sans facture émise entre-temps : le refus revient (il suit la location).
      await b.ok(modifierLocation(location.id, { siteLivraisonId: d.siteBe.id }));
      assert.deepEqual([(await lue(fB.id)).refusLivraison, (await lue(fB.id)).signalLivraison], [null, null], 'site posé : ni refus ni rappel');
      await b.ok(modifierLocation(location.id, { siteLivraisonId: null }));
      assert.equal((await lue(fB.id)).refusLivraison, REFUS.active, 'site retiré : refus revenu');
      await refusEmission(fB, REFUS.active, 'site retiré : refus');
      // Remède : le site renseigné, les deux brouillons s'émettent et copient le site.
      await b.ok(modifierLocation(location.id, { siteLivraisonId: d.siteFr.id }, b.par('AT')));
      for (const [quoi, f, categorie] of [['B déduite', fB, 'B'], ['M choisie', fM, 'M']]) {
        assert.equal((await lue(f.id)).refusLivraison, null, `${quoi} : plus de refus`);
        await emissionAdmise(f, { categorie, lieu: o.lieuDuSite(d.siteFr) }, `${quoi} après le site`);
        const texte = await b.pdf(f.id);
        assert.ok(texte.includes(LIVRAISON_FR), `${quoi} : adresse de livraison imprimée\n${texte}`);
      }
    });

    // Sérialisation de l'émission et de la pose du site (verrou de la location : FOR SHARE à l'émission, refuserOrigineAnnulee ;
    // FOR UPDATE à la modification). Le test tient le verrou exclusif de la location ; l'ordre d'arrivée est garanti par l'arbre de
    // blocage. Site d'abord : l'émission voit le site, admise, lieu copié. Émission d'abord : elle voit la location sans site,
    // 409 sans numéro, puis la pose du site passe. Écarte : un refus calculé sur une lecture de la location hors du verrou (site
    // d'abord : refus alors que le site est posé) ; une émission admise sans site (émission d'abord).
    test('concurrence : pose du site et émission sérialisées par le verrou de la location — site d’abord : émission admise, lieu copié ; émission d’abord : 409 sans numéro, puis site posé (200) et émission admise', async () => {
      for (const ordre of ['site d’abord', 'émission d’abord']) {
        const d = await dossier(`concurrence, ${ordre}`);
        const location = await creerLocation(d);
        const f = await brouillon(d.financeurClient, location.id);
        const sequence = await b.sequence(annee());
        const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${location.id} FOR UPDATE`, { contexte: 'verrou de la location tenu par le test' });
        let reponses;
        try {
          // `.then` envoie la requête (supertest ne l'envoie qu'à la première lecture de la promesse).
          const emission = () => b.emettre(f.id).then((r) => r);
          const pose = () => modifierLocation(location.id, { siteLivraisonId: d.siteFr.id }).then((r) => r);
          const [premiere, seconde] = ordre === 'site d’abord' ? [pose, emission] : [emission, pose];
          const p1 = premiere();
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), `${ordre} : la première demande attend le verrou de la location`);
          const p2 = seconde();
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), `${ordre} : la seconde demande attend aussi`);
          tenue.liberer();
          await tenue.fin;
          reponses = await Promise.all([p1, p2]);
        } finally {
          tenue.liberer();
          await tenue.fin.catch(() => {});
        }
        const [rPose, rEmission] = ordre === 'site d’abord' ? reponses : [reponses[1], reponses[0]];
        assert.equal(rPose.status, 200, `${ordre} : pose du site ${JSON.stringify(rPose.body)}`);
        if (ordre === 'site d’abord') {
          assert.equal(rEmission.status, 200, `${ordre} : émission ${JSON.stringify(rEmission.body)}`);
          assert.deepEqual([rangDe(rEmission.body.numero), await o.lieu(f.id)], [sequence + 1, o.lieuDuSite(d.siteFr)], `${ordre} : numéro et lieu copié`);
        } else {
          assert.deepEqual([rEmission.status, rEmission.body.error], [409, REFUS.active], `${ordre} : émission refusée`);
          const enBase = await b.facture(f.id);
          assert.deepEqual([enBase.statut, enBase.numero, await b.sequence(annee())], ['BROUILLON', null, sequence], `${ordre} : brouillon sans numéro, séquence inchangée`);
          await emissionAdmise(f, { categorie: 'B', lieu: o.lieuDuSite(d.siteFr) }, `${ordre} : émission après la pose du site`);
        }
      }
    });

    // Ordre des gardes : une location annulée par une écriture directe en base (déclencheurs coupés) garde son refus propre
    // (refuserOrigineAnnulee, K-6d-1), qui passe avant celui du lot. Écarte : le refus du lot (« Renseignez le site… ») rendu pour
    // une location annulée, dont le remède est de retirer le lien.
    test('location annulée par une écriture directe, sans site, brouillon B lié : le refus « annulée » de K-6d-1 passe avant celui du lot (409, rien d’écrit) ; lien retiré : émise sans lieu', async () => {
      const d = await dossier('annulée');
      const location = await creerLocation(d);
      const f = await brouillon(d.financeurClient, location.id);
      await o.sqlReplica([['UPDATE "ContratRecurrent" SET "statut" = \'ANNULE\' WHERE "id" = $1', [location.id]]]);
      await refusEmission(f, REFUS.locationAnnulee, 'location annulée');
      await patch(f.id, { locationFinanceeId: null });
      await emissionAdmise(f, { categorie: 'B', lieu: LIEU_NUL }, 'lien retiré');
    });

    // ==================================================================================================================
    // `refusLivraison` de GET /api/factures.
    // ==================================================================================================================

    // Écarte : un refus rendu pour une pièce émise, un avoir, une catégorie S, des natures mêlées sans catégorie, un brouillon
    // non lié ou lié à une location avec site ; le texte de la location active pour une clôturée ; une clé absente de certaines
    // pièces (l'écran la lit sur toutes) ; une liste paginée qui ne la porterait pas ; un refus calculé pour l'administration
    // seule ; une lecture qui écrirait.
    test('refusLivraison de la liste des factures (complète et paginée) : texte pour un brouillon B ou M lié à une location sans site (active ou clôturée) ; null pour S choisie ou déduite, natures mêlées sans catégorie, lié avec site, non lié, pièce émise, avoir ; clé sur chaque pièce ; assistante technique sur son brouillon', async () => {
      const d = await dossier('liste');
      const sansSite = await creerLocation(d);
      const avecSite = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const close = await creerLocation(d);
      await clotureHeritee(close.id);
      const emise = await b.emise((await brouillon(d.financeurClient, avecSite.id)).id);
      const avoir = (await b.ok(b.avoirTotal(emise.id))).avoir;
      const emiseS = await b.emise((await brouillon(d.financeurClient, sansSite.id, { lignes: [PRESTATION()] })).id);
      const cas = [
        ['B déduite, liée sans site', await brouillon(d.financeurClient, sansSite.id), REFUS.active],
        ['B choisie, liée sans site', await brouillon(d.financeurClient, sansSite.id, { lignes: MELEES(), categorie: 'B' }), REFUS.active],
        ['M choisie, liée sans site', await brouillon(d.financeurClient, sansSite.id, { lignes: MELEES(), categorie: 'M' }), REFUS.active],
        ['B déduite, liée à une location clôturée sans site', await brouillon(d.financeurClient, close.id), REFUS.cloturee],
        ['S choisie, liée sans site', await brouillon(d.financeurClient, sansSite.id, { categorie: 'S' }), null],
        ['S déduite, liée sans site', await brouillon(d.financeurClient, sansSite.id, { lignes: [PRESTATION()] }), null],
        ['natures mêlées sans catégorie, liée sans site', await brouillon(d.financeurClient, sansSite.id, { lignes: MELEES() }), null],
        ['B déduite, liée avec site', await brouillon(d.financeurClient, avecSite.id), null],
        ['B non liée du financeur', await brouillon(d.financeurClient, undefined), null],
        ['facture émise et annulée (B, avec site)', emise, null],
        ['avoir d’annulation', avoir, null],
        ['facture émise (S, sans site)', emiseS, null],
      ];
      const liste = await b.sansEcriture(() => b.appeler('get', '/factures'), 200, 'liste');
      const page = await b.ok(b.appeler('get', '/factures?page=1&pageSize=100'));
      for (const piece of [...liste, ...page.items]) assert.ok(Object.hasOwn(piece, 'refusLivraison'), `${piece.id} : clé refusLivraison`);
      for (const [quoi, f, attendu] of cas) {
        const enListe = liste.find((x) => x.id === f.id);
        assert.ok(enListe, `${quoi} : présent dans la liste`);
        assert.equal(enListe.refusLivraison, attendu, `${quoi} : liste`);
        const enPage = page.items.find((x) => x.id === f.id);
        assert.ok(enPage, `${quoi} : présent en première page`);
        assert.equal(enPage.refusLivraison, attendu, `${quoi} : liste paginée`);
      }
      // Assistante technique : son brouillon porte le refus ; ceux de l'administration ne sont pas dans sa liste.
      const fAt = await brouillon(d.financeurClient, sansSite.id, {}, b.par('AT'));
      assert.equal((await lue(fAt.id, b.par('AT2'))).refusLivraison, REFUS.active, 'assistante technique : refus sur son brouillon');
      assert.ok(!(await listeFactures(b.par('AT'))).some((x) => x.id === cas[0][1].id), 'assistante technique : brouillon de l’administration absent');
    });

    // ==================================================================================================================
    // Garde en base (Facture_livraison_location_site_check).
    // ==================================================================================================================

    // Essais SQL en mode réplica (déclencheurs coupés, dont le gel des pièces émises ; contraintes CHECK actives), chacun dans une
    // transaction annulée : la contrainte du lot est la seule garde exercée. Écarte : une garde de l'API seule (une écriture
    // directe émettrait une facture B ou M liée sans lieu) ; une contrainte limitée au statut EMISE (réglée, annulée) ou à la
    // catégorie B (M) ; une contrainte trop large, qui viserait un avoir (il recopie le lieu de sa facture), une facture S, une
    // facture non liée ou un brouillon (témoins admis).
    test('base : une facture B ou M liée à une location, émise, réglée ou annulée, sans lieu est refusée (23514, Facture_livraison_location_site_check) ; témoins admis : avoir, facture S, facture non liée, brouillon', async () => {
      const d = await dossier('base');
      const sansSite = await creerLocation(d);
      const avecSite = await creerLocation(d, { siteLivraisonId: d.siteFr.id });
      const emiseB = await b.emise((await brouillon(d.financeurClient, avecSite.id)).id);
      const emiseM = await b.emise((await brouillon(d.financeurClient, avecSite.id, { lignes: MELEES(), categorie: 'M' })).id);
      const annuleeB = await b.emise((await brouillon(d.financeurClient, avecSite.id)).id);
      const avoir = (await b.ok(b.avoirTotal(annuleeB.id))).avoir;
      const emiseS = await b.emise((await brouillon(d.financeurClient, avecSite.id, { lignes: [PRESTATION()] })).id);
      const emiseSSansLieu = await b.emise((await brouillon(d.financeurClient, sansSite.id, { lignes: [PRESTATION()] })).id);
      const brouillonB = await brouillon(d.financeurClient, sansSite.id, { lignes: MELEES(), categorie: 'B' });
      const sansLieu = (id) => [`UPDATE "Facture" SET "lieuExecutionAdresse" = NULL, "lieuExecutionComplementAdresse" = NULL, "lieuExecutionCodePostal" = NULL,
        "lieuExecutionVille" = NULL, "lieuExecutionCodePays" = NULL, "lieuExecutionTexte" = NULL WHERE "id" = $1`, [id]];
      const poser = (id, colonnes) => [`UPDATE "Facture" SET ${Object.keys(colonnes).map((c, i) => `"${c}" = $${i + 2}`).join(', ')} WHERE "id" = $1`, [id, ...Object.values(colonnes)]];
      const essai = async (requetes) => {
        const e = await o.essaiReplica(requetes);
        return e && [e.code, e.constraint ?? e.message];
      };
      const refusee = [['23514', CONTRAINTE]];
      for (const [quoi, requetes, attendu] of [
        ['facture B émise liée : lieu retiré', [sansLieu(emiseB.id)], refusee[0]],
        ['facture M émise liée : lieu retiré', [sansLieu(emiseM.id)], refusee[0]],
        ['facture B annulée liée : lieu retiré', [sansLieu(annuleeB.id)], refusee[0]],
        ['facture B émise liée passée réglée : lieu retiré', [poser(emiseB.id, { statut: 'REGLEE' }), sansLieu(emiseB.id)], refusee[0]],
        ['facture S émise liée sans lieu : catégorie passée à B', [poser(emiseSSansLieu.id, { categorieOperation: 'B' })], refusee[0]],
        ['facture S émise liée sans lieu : catégorie passée à M', [poser(emiseSSansLieu.id, { categorieOperation: 'M' })], refusee[0]],
        ['brouillon B lié sans site passé à EMISE', [poser(brouillonB.id, { statut: 'EMISE' })], refusee[0]],
        ['brouillon B lié sans site passé à REGLEE', [poser(brouillonB.id, { statut: 'REGLEE' })], refusee[0]],
        ['brouillon B lié sans site passé à ANNULEE', [poser(brouillonB.id, { statut: 'ANNULEE' })], refusee[0]],
        // Témoins admis.
        ['témoin : avoir d’une facture B liée, lieu retiré', [sansLieu(avoir.id)], null],
        ['témoin : facture S émise liée, lieu retiré', [sansLieu(emiseS.id)], null],
        ['témoin : facture B émise, lien et lieu retirés', [poser(emiseB.id, { locationFinanceeId: null }), sansLieu(emiseB.id)], null],
        ['témoin : facture S émise liée sans lieu, catégorie inchangée (S)', [poser(emiseSSansLieu.id, { categorieOperation: 'S' })], null],
        ['témoin : brouillon B lié sans site, resté brouillon', [poser(brouillonB.id, { categorieOperation: 'M' })], null],
      ]) assert.deepEqual(await essai(requetes), attendu, quoi);
      assert.deepEqual([await o.lieu(emiseB.id), (await b.facture(brouillonB.id)).statut], [o.lieuDuSite(d.siteFr), 'BROUILLON'], 'essais annulés');
    });

    // ==================================================================================================================
    // Droits (route de l'émission inchangée : administration et assistante technique, session seulement).
    // ==================================================================================================================

    // Écarte : le refus du lot rendu à un compte sans droit (403 attendu d'abord) ou hors de son périmètre (404 d'abord : le
    // brouillon de l'administration n'existe pas pour l'assistante technique) ; une clé d'intégration admise ; un refus qui écrirait.
    test('droits : émission d’un brouillon B lié sans site refusée 403 aux sept autres types de compte, 404 à l’assistante technique pour un brouillon de l’administration, 401 sans session et par une clé d’intégration portant tous les scopes, route absente de /api/v1 ; rien d’écrit, le refus du lot jamais rendu', async () => {
      const d = await dossier('droits');
      const location = await creerLocation(d);
      const f = await brouillon(d.financeurClient, location.id);
      const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
      const cle = b.entete((await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé CE-1055-1 ${b.suffixe()}`, scopes }), 201)).apiKey);
      for (const code of AUTRES_TYPES) await b.refuse(() => b.emettre(f.id, b.par(code)), 403, REFUS.garde, `${code}`);
      for (const code of ASSISTANTES) await b.refuse(() => b.emettre(f.id, b.par(code)), 404, REFUS.introuvable, `${code} : brouillon de l’administration`);
      await b.refuse(() => b.emettre(f.id, null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => b.emettre(f.id, cle), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.appeler('post', `/v1/factures/${f.id}/emettre`, {}, cle), 404, undefined, 'clé d’intégration : route /api/v1 absente');
      const enBase = await b.facture(f.id);
      assert.deepEqual([enBase.statut, enBase.numero], ['BROUILLON', null], 'brouillon inchangé');
      await refusEmission(f, REFUS.active, 'témoin : l’administration reçoit le refus du lot');
    });
  });
}

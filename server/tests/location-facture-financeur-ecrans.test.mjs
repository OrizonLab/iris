// Lot K-6d-2 : écrans de l'adresse de livraison du locataire sur la facture au financeur ; partie serveur du lot (cadrage
// K-6d-2 du 26-12-2026, périmètre point 7 et critère « Serveur »).
//
// Réserve R-1055-1 de l'avis de l'expert-comptable sur #1055 (https://github.com/OrizonLab/iris/pull/1055#issuecomment-8082337893),
// point 3 : le rappel de l'adresse de livraison doit paraître aussi pour une ligne d'article sans catégorie choisie, et non
// seulement une fois la catégorie B ou M retenue. Règle du cadrage (point 7), appliquée par `livraisonDeBiensPossible`
// (server/src/domaines/factures/enTete.ts) :
//  - un brouillon de natures mêlées (au moins une ligne ARTICLE et une ligne PRESTATION) sans catégorie choisie porte le rappel ;
//  - une catégorie S choisie l'écarte ; B ou M, choisie ou déduite, le garde ;
//  - autres cas inchangés (SANS_SITE, SANS_SITE_CLOTUREE, SANS_LIEN ; choix par défaut 3 de K-6d : un rappel, pas de refus
//    d'émission). Depuis la réponse de Nelson du 26-12-2026 à la carte CE-1055-1 (« Oui, bloquer dans ce seul cas » ; réserve
//    R-1059-2), une facture B ou M liée à une location sans site ne s'émet plus (location-emission-sans-site.test.mjs) ; les
//    textes de SANS_SITE et de SANS_SITE_CLOTUREE le disent.
// L'émission d'un brouillon de natures mêlées sans catégorie reste refusée (lot RI-2/C, REFUS_CATEGORIE) : le rappel paraît donc
// avant le choix de la catégorie, et non juste avant l'émission.
//
// Ce que le fichier prouve aussi, pour les écrans du lot : la liste du registre (GET /api/contrats-recurrents), que l'écran des
// factures filtre par la fiche client du financeur (client/src/components/useLocationsDuFinanceur.ts), rend pour chaque location
// son statut, son site de livraison, son numéro de dossier, son locataire et la fiche client de son financeur, aux seuls comptes
// qui gèrent les factures (l'écran n'affiche aucune liste sur un 403) ; la fiche client (GET /api/clients/:id), que le
// formulaire de la location lit pour proposer le site de livraison, rend les sites du locataire à ces mêmes comptes.
//
// Requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier (banc de aides/facture-echeance.mjs). La règle de
// K-6d-1 que ce lot change (natures mêlées sans catégorie : aucun rappel) est mise à jour dans location-facture-financeur.test.mjs.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';

const TITRE = 'Lot K-6d-2 : rappel de l’adresse de livraison pour un brouillon de natures mêlées sans catégorie (R-1055-1, point 3) ; registre et fiche client lus par les écrans';

// Textes exacts du serveur (factures/locationFinancee.ts, SIGNAL_LIVRAISON_LOCATION), apostrophe typographique ; SANS_SITE et
// SANS_SITE_CLOTUREE changés par le lot du refus sans site (CE-1055-1).
const SIGNAL = {
  SANS_SITE: 'Adresse de livraison absente : la location financée liée n’a pas de site de livraison ; renseignez-le sur la location (écran Contrats récurrents) : sans lui, Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).',
  SANS_SITE_CLOTUREE: 'Adresse de livraison absente : la location financée liée est clôturée sans site de livraison et ne se modifie plus : Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).',
  SANS_LIEN: 'Ce client est le financeur d’une location financée : si cette facture lui vend le matériel d’une location, liez-la à cette location pour imprimer l’adresse de livraison chez le locataire.',
};
// Refus de l'émission sans catégorie (factures/controleFactureElectronique.ts, REFUS_CATEGORIE ; lot RI-2/C).
const REFUS_CATEGORIE = 'Mention obligatoire manquante : catégorie d’opération (BT-23), que les lignes ne permettent pas de proposer : choisissez-la sur le brouillon (livraison de biens, prestation de services, ou livraison de biens et prestation de services) avant d’émettre.';
// Refus de l'émission d'une facture B ou M liée à une location active sans site (factures/locationFinancee.ts,
// REFUS_EMISSION_SANS_SITE_LIVRAISON ; réponse de Nelson du 26-12-2026 à CE-1055-1).
const REFUS_SANS_SITE = 'Émission refusée : cette facture de livraison de biens (catégorie B ou M) est liée à une location financée sans site de livraison. Renseignez le site de livraison sur la location (écran Contrats récurrents), puis émettez.';
const SITE = { nom: 'TEST Dépôt du locataire K-6d-2', adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' };
const SITE_BIS = { nom: 'TEST Agence belge K-6d-2', adresse: '12 rue du Chantier', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' };

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k6d2');
    const o = outilsFe2c(b);
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];

    // --- Dossier : un financeur (fiche client complète), un locataire et son site de livraison ---
    const dossier = async (libelle) => {
      const financeurClient = await b.nouveauClient(`K-6d-2 financeur ${libelle}`);
      const financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: financeurClient.id }), 201);
      const locataire = await b.nouveauClient(`K-6d-2 locataire ${libelle}`);
      const site = await b.ok(b.appeler('post', `/clients/${locataire.id}/sites`, SITE), 201);
      return { financeur, financeurClient, locataire, site };
    };
    const creerLocation = (d, extra = {}, auth = b.par('SA')) => b.ok(b.appeler('post', '/contrats-recurrents', {
      clientId: d.locataire.id, type: 'LOCATION', libelle: `TEST Location K-6d-2 ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
      periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: d.financeur.id, numeroDossier: `TEST-K6D2-${b.suffixe()}`, ...extra,
    }, auth), 201);
    const changerStatut = (id, statut) => b.ok(b.appeler('patch', `/contrats-recurrents/${id}/statut`, { statut, motif: `TEST K-6d-2 passage à ${statut}` }));

    // --- Brouillons hors affaire ---
    const ARTICLE = () => ({ designation: `TEST K-6d-2 matériel loué ${b.suffixe()}`, nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 1000, tauxTva: 20 });
    const PRESTATION = () => ({ designation: `TEST K-6d-2 mise en service ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 });
    const MELEES = () => [ARTICLE(), PRESTATION()];
    // `locationId` absent : aucune clé envoyée.
    const brouillon = (client, locationId, lignes = MELEES(), auth = b.par('SA')) => b.ok(b.appeler('post', '/factures', {
      clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST K-6d-2 vente du matériel au financeur', lignes,
      ...(locationId === undefined ? {} : { locationFinanceeId: locationId }),
    }, auth), 201);
    const patch = (id, corps, auth = b.par('SA')) => b.ok(b.modifierBrouillon(id, corps, auth));
    const avecCategorie = async (f, categorieOperation, auth = b.par('SA')) => {
      await patch(f.id, { categorieOperation }, auth);
      return f;
    };
    const listeFactures = (auth = b.par('SA')) => b.ok(b.appeler('get', '/factures', undefined, auth));
    const signalDe = async (id, auth = b.par('SA')) => {
      const piece = (await listeFactures(auth)).find((f) => f.id === id);
      assert.ok(piece, `pièce ${id} absente de la liste`);
      assert.ok(Object.hasOwn(piece, 'signalLivraison'), `${id} : clé signalLivraison absente`);
      return piece.signalLivraison;
    };
    const categorieEnBase = async (id) => (await b.sql.query('SELECT "categorieOperation" FROM "Facture" WHERE "id" = $1', [id])).rows[0].categorieOperation;
    const naturesEnBase = async (id) => (await b.sql.query('SELECT "nature" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"', [id])).rows.map((r) => r.nature);

    // ==================================================================================================================
    // Règle pure (enTete.ts, livraisonDeBiensPossible), chargée du serveur compilé après la mise en place du banc.
    // ==================================================================================================================

    // Écarte, cas par cas : un rappel limité à la catégorie B ou M retenue (règle de K-6d-1 : natures mêlées sans choix → false) ;
    // un rappel pour toute pièce sans catégorie, même sans ligne (« categorie === null → true ») ; un rappel lu sur la première
    // ligne seule (« natures[0] === 'ARTICLE' » : faux pour PRESTATION puis ARTICLE) ou exigeant que toutes soient des articles ;
    // une catégorie S choisie qui n'écarterait pas les articles ; une catégorie B ou M choisie sur des prestations qui serait
    // ignorée au profit des natures (« choisie ou déduite », cadrage point 7).
    test('règle : rappel possible pour des natures mêlées sans catégorie (dans tout ordre), pour B ou M choisie ou B déduite ; jamais pour S choisie ou déduite, ni sans ligne', async () => {
      const { livraisonDeBiensPossible } = await import('../dist/src/domaines/factures/enTete.js');
      const cas = [
        [['ARTICLE', 'PRESTATION'], null, true], [['PRESTATION', 'ARTICLE'], null, true], [['PRESTATION', 'PRESTATION', 'ARTICLE'], null, true],
        [['ARTICLE'], null, true], [['ARTICLE', 'ARTICLE'], null, true], [['PRESTATION'], null, false], [[], null, false],
        [['ARTICLE', 'PRESTATION'], 'S', false], [['ARTICLE'], 'S', false], [['PRESTATION'], 'S', false],
        [['ARTICLE', 'PRESTATION'], 'B', true], [['ARTICLE', 'PRESTATION'], 'M', true], [['PRESTATION'], 'B', true], [['PRESTATION'], 'M', true], [[], 'M', true],
      ];
      for (const [natures, choix, attendu] of cas) assert.equal(livraisonDeBiensPossible(natures, choix), attendu, `${JSON.stringify(natures)}, choix ${choix}`);
    });

    // ==================================================================================================================
    // `signalLivraison` de GET /api/factures (liste complète et paginée).
    // ==================================================================================================================

    // Écarte : la règle de K-6d-1 (aucun rappel pour des natures mêlées sans catégorie) ; un rappel qui ne vaudrait que pour une
    // pièce liée (le rappel du lien, SANS_LIEN, suit la même règle) ; un rappel pour une catégorie S choisie ; un rappel pour un
    // client qui ne finance aucune location vivante (financeur d'une seule location annulée, client ordinaire, locataire) ; un
    // rappel sur une pièce liée à une location qui a un site ; un texte « clôturée » perdu pour une location clôturée sans site ;
    // un rappel lu sur l'ordre des lignes ; un changement des cas homogènes (B déduite, S déduite) ou des autres signaux.
    test('liste des factures : « Adresse de livraison absente… » pour un brouillon de natures mêlées sans catégorie lié à une location active sans site (quel que soit l’ordre des lignes), texte « clôturée » pour une location clôturée sans site, rappel du lien s’il n’est pas lié ; rien lié à une location avec site ni pour un client sans location vivante ; S choisie l’écarte, B ou M le garde ; natures homogènes inchangées ; liste paginée', async () => {
      const d = await dossier('mêlées');
      const sansSite = await creerLocation(d);
      const avecSite = await creerLocation(d, { siteLivraisonId: d.site.id });
      // Location clôturée sans site : depuis la réponse de Nelson du 26-12-2026 (13:28:01 UTC, « Refuser la clôture sans adresse » ;
      // réserve R-1066-1), l'API et la base refusent cette clôture ; l'état n'existe plus qu'hérité, posé ici en mode réplica
      // (déclencheurs coupés), le code gardant le rappel « clôturée » pour lui.
      const close = await creerLocation(d);
      await o.sqlReplica([['UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\' WHERE "id" = $1', [close.id]]]);
      // Seule location d'un financeur, clôturée avec son site (la clôture l'exige) : le rappel du lien n'en dépend pas.
      const dClose = await dossier('mêlées, seule location clôturée');
      await changerStatut((await creerLocation(dClose, { siteLivraisonId: dClose.site.id })).id, 'TERMINE');
      const dAnnulee = await dossier('mêlées, seule location annulée');
      await changerStatut((await creerLocation(dAnnulee)).id, 'ANNULE');
      const ordinaire = await b.nouveauClient('K-6d-2 client ordinaire');

      const cas = [];
      const ajouter = async (quoi, attendu, faire) => cas.push([quoi, attendu, await faire()]);
      // Point 3 de R-1055-1 : natures mêlées sans catégorie choisie.
      await ajouter('mêlées sans catégorie, liée sans site', SIGNAL.SANS_SITE, () => brouillon(d.financeurClient, sansSite.id));
      await ajouter('mêlées (prestation d’abord) sans catégorie, liée sans site', SIGNAL.SANS_SITE, () => brouillon(d.financeurClient, sansSite.id, [PRESTATION(), ARTICLE()]));
      await ajouter('deux prestations puis un article, sans catégorie, liée sans site', SIGNAL.SANS_SITE, () => brouillon(d.financeurClient, sansSite.id, [PRESTATION(), PRESTATION(), ARTICLE()]));
      await ajouter('mêlées sans catégorie, liée à une location clôturée sans site', SIGNAL.SANS_SITE_CLOTUREE, () => brouillon(d.financeurClient, close.id));
      await ajouter('mêlées sans catégorie, liée avec site', null, () => brouillon(d.financeurClient, avecSite.id));
      await ajouter('mêlées sans catégorie, non liée, financeur de locations vivantes', SIGNAL.SANS_LIEN, () => brouillon(d.financeurClient, undefined));
      await ajouter('mêlées sans catégorie, non liée, financeur d’une seule location clôturée', SIGNAL.SANS_LIEN, () => brouillon(dClose.financeurClient, undefined));
      await ajouter('mêlées sans catégorie, financeur d’une seule location annulée', null, () => brouillon(dAnnulee.financeurClient, undefined));
      await ajouter('mêlées sans catégorie, client ordinaire', null, () => brouillon(ordinaire, undefined));
      await ajouter('mêlées sans catégorie, locataire', null, () => brouillon(d.locataire, undefined));
      // Catégorie choisie sur des natures mêlées : S l'écarte, B ou M le garde.
      await ajouter('mêlées, S choisie, liée sans site', null, async () => avecCategorie(await brouillon(d.financeurClient, sansSite.id), 'S'));
      await ajouter('mêlées, S choisie, non liée', null, async () => avecCategorie(await brouillon(d.financeurClient, undefined), 'S'));
      await ajouter('mêlées, S choisie, liée à une location clôturée sans site', null, async () => avecCategorie(await brouillon(d.financeurClient, close.id), 'S'));
      await ajouter('mêlées, B choisie, liée sans site', SIGNAL.SANS_SITE, async () => avecCategorie(await brouillon(d.financeurClient, sansSite.id), 'B'));
      await ajouter('mêlées, M choisie, liée sans site', SIGNAL.SANS_SITE, async () => avecCategorie(await brouillon(d.financeurClient, sansSite.id), 'M'));
      await ajouter('mêlées, M choisie, non liée', SIGNAL.SANS_LIEN, async () => avecCategorie(await brouillon(d.financeurClient, undefined), 'M'));
      // Témoins : natures homogènes, inchangées depuis K-6d-1 ; B choisie sur des prestations garde le rappel (« choisie ou déduite »).
      await ajouter('articles seuls (B déduite), liée sans site', SIGNAL.SANS_SITE, () => brouillon(d.financeurClient, sansSite.id, [ARTICLE()]));
      await ajouter('prestations seules (S déduite), liée sans site', null, () => brouillon(d.financeurClient, sansSite.id, [PRESTATION()]));
      await ajouter('prestations seules (S déduite), non liée', null, () => brouillon(d.financeurClient, undefined, [PRESTATION(), PRESTATION()]));
      await ajouter('prestations seules, B choisie, liée sans site', SIGNAL.SANS_SITE, async () => avecCategorie(await brouillon(d.financeurClient, sansSite.id, [PRESTATION()]), 'B'));

      // État en base des brouillons de natures mêlées sans choix : aucune catégorie enregistrée, les deux natures présentes.
      for (const [quoi, , f] of cas.filter(([quoi]) => quoi.includes('sans catégorie'))) {
        assert.equal(await categorieEnBase(f.id), null, `${quoi} : aucune catégorie en base`);
        assert.deepEqual([...new Set(await naturesEnBase(f.id))].sort(), ['ARTICLE', 'PRESTATION'], `${quoi} : natures mêlées en base`);
      }
      const liste = await b.sansEcriture(() => b.appeler('get', '/factures'), 200, 'liste');
      const page = await b.ok(b.appeler('get', '/factures?page=1&pageSize=100'));
      for (const [quoi, attendu, f] of cas) {
        const lue = liste.find((x) => x.id === f.id);
        assert.ok(lue, `${quoi} : présent dans la liste`);
        assert.equal(lue.statut, 'BROUILLON', `${quoi} : brouillon`);
        assert.equal(lue.signalLivraison, attendu, `${quoi} : rappel`);
        assert.deepEqual([lue.signalLieuTravaux, lue.signalTypePays], [null, null], `${quoi} : autres signaux du lieu inchangés`);
        const enPage = page.items.find((x) => x.id === f.id);
        assert.ok(enPage, `${quoi} : présent en première page`);
        assert.equal(enPage.signalLivraison, attendu, `${quoi} : liste paginée`);
      }
    });

    // Écarte : un rappel figé à la création du brouillon (il suit la catégorie, le lien et le site de la location) ; une catégorie
    // retirée qui laisserait le rappel éteint ; une émission sans catégorie admise pour des natures mêlées (le rappel la
    // remplacerait) ou qui écrirait quelque chose ; une émission en M sans site admise (refusée depuis CE-1055-1) ; un rappel
    // laissé sur la pièce émise.
    test('le rappel suit le brouillon : S choisie l’éteint, la catégorie retirée le rallume, M le garde ; lien retiré → rappel du lien, lien vers une location avec site → aucun ; émission sans catégorie refusée (409) sans écriture, rappel conservé ; en M sans site, émission refusée (CE-1055-1), rappel conservé ; site renseigné sur la location : plus de rappel, émise en M sans rappel', async () => {
      const d = await dossier('suivi');
      const sansSite = await creerLocation(d);
      const avecSite = await creerLocation(d, { siteLivraisonId: d.site.id });
      const f = await brouillon(d.financeurClient, sansSite.id);
      assert.equal(await signalDe(f.id), SIGNAL.SANS_SITE, 'création : rappel');
      await patch(f.id, { categorieOperation: 'S' });
      assert.equal(await signalDe(f.id), null, 'S choisie : plus de rappel');
      await patch(f.id, { categorieOperation: null });
      assert.equal(await categorieEnBase(f.id), null, 'catégorie retirée en base');
      assert.equal(await signalDe(f.id), SIGNAL.SANS_SITE, 'catégorie retirée : rappel revenu');
      // L'émission reste refusée sans catégorie (RI-2/C), sans aucune écriture ; le rappel demeure.
      await b.refuse(() => b.emettre(f.id), 409, REFUS_CATEGORIE, 'émission de natures mêlées sans catégorie');
      assert.equal(await signalDe(f.id), SIGNAL.SANS_SITE, 'après le refus : rappel');
      await patch(f.id, { categorieOperation: 'M' });
      assert.equal(await signalDe(f.id), SIGNAL.SANS_SITE, 'M choisie : rappel');
      await patch(f.id, { categorieOperation: null, locationFinanceeId: null });
      assert.equal(await signalDe(f.id), SIGNAL.SANS_LIEN, 'lien retiré, sans catégorie : rappel du lien');
      await patch(f.id, { locationFinanceeId: avecSite.id });
      assert.equal(await signalDe(f.id), null, 'lié à une location avec site : aucun rappel');
      await patch(f.id, { locationFinanceeId: sansSite.id, categorieOperation: 'M' });
      assert.equal(await signalDe(f.id), SIGNAL.SANS_SITE, 'relié sans site, M : rappel');
      // CE-1055-1 : en M sans site, l'émission est refusée avant le numéro, sans écriture ; le rappel demeure.
      await b.refuse(() => b.emettre(f.id), 409, REFUS_SANS_SITE, 'émission en M sans site');
      assert.equal(await signalDe(f.id), SIGNAL.SANS_SITE, 'après le refus : rappel');
      // Le site renseigné sur la location éteint le rappel de ce brouillon et d'un autre, de natures mêlées sans catégorie.
      const autre = await brouillon(d.financeurClient, sansSite.id);
      assert.equal(await signalDe(autre.id), SIGNAL.SANS_SITE, 'autre brouillon : rappel');
      await b.ok(b.appeler('patch', `/contrats-recurrents/${sansSite.id}`, { motif: 'TEST K-6d-2 site renseigné', siteLivraisonId: d.site.id }));
      assert.equal(await signalDe(autre.id), null, 'site renseigné : plus de rappel');
      assert.equal(await signalDe(f.id), null, 'site renseigné : plus de rappel sur le brouillon en M');
      // La pièce s'émet alors en M, et la pièce émise ne porte plus de rappel.
      await b.emise(f.id);
      const enBase = await b.facture(f.id);
      assert.deepEqual([enBase.statut, enBase.numero !== null], ['EMISE', true], 'émise et numérotée');
      assert.equal(await signalDe(f.id), null, 'pièce émise : aucun rappel');
    });

    // Écarte : un rappel calculé pour l'administration seule ; une assistante technique qui verrait les brouillons d'un autre poste.
    test('assistante technique : son brouillon de natures mêlées sans catégorie, lié à une location sans site, porte le rappel ; S choisie par elle l’éteint ; le brouillon de l’administration reste hors de sa liste', async () => {
      const d = await dossier('assistante');
      const sansSite = await creerLocation(d, {}, b.par('AT'));
      const fAt = await brouillon(d.financeurClient, sansSite.id, MELEES(), b.par('AT'));
      const fSa = await brouillon(d.financeurClient, sansSite.id);
      assert.equal(await signalDe(fAt.id, b.par('AT')), SIGNAL.SANS_SITE, 'assistante : rappel sur son brouillon');
      assert.equal(await signalDe(fAt.id, b.par('AT2')), SIGNAL.SANS_SITE, 'autre assistante du même poste : même rappel');
      assert.ok(!(await listeFactures(b.par('AT'))).some((x) => x.id === fSa.id), 'brouillon de l’administration absent de sa liste');
      await patch(fAt.id, { categorieOperation: 'S' }, b.par('AT'));
      assert.equal(await signalDe(fAt.id, b.par('AT')), null, 'S choisie par l’assistante : plus de rappel');
      assert.equal(await signalDe(fSa.id), SIGNAL.SANS_SITE, 'brouillon de l’administration inchangé');
    });

    // ==================================================================================================================
    // Lectures dont dépendent les écrans du lot.
    // ==================================================================================================================

    // useLocationsDuFinanceur.ts filtre la liste du registre par `type` et `financeur.client.id` ; optionLocationFinancee lit
    // `libelle`, `numeroDossier`, `client.raisonSociale`, `statut` et `siteLivraisonId`. Écarte : une liste qui ne rendrait pas
    // ces clés (l'écran n'afficherait aucune location, ou un état faux) ; une location annulée retirée de la liste (l'écran en a
    // besoin pour lire le lien d'une pièce ancienne) ; une liste ouverte aux autres comptes ; une lecture qui écrirait.
    test('registre : GET /api/contrats-recurrents rend, pour chaque location, son statut (annulée comprise), son site de livraison, son numéro de dossier, son locataire et la fiche client de son financeur, à l’administration et à l’assistante technique ; 403 sans écriture pour les autres comptes', async () => {
      const d = await dossier('registre');
      const avecSite = await creerLocation(d, { siteLivraisonId: d.site.id });
      const annulee = await creerLocation(d);
      await changerStatut(annulee.id, 'ANNULE');
      for (const code of ADMIS) {
        const liste = await b.sansEcriture(() => b.appeler('get', '/contrats-recurrents', undefined, b.par(code)), 200, `registre lu par ${code}`);
        const duFinanceur = liste.filter((c) => c.type === 'LOCATION' && c.financeur?.client.id === d.financeurClient.id);
        assert.deepEqual(duFinanceur.map((c) => c.id).sort(), [avecSite.id, annulee.id].sort(), `${code} : locations du financeur`);
        const lue = duFinanceur.find((c) => c.id === avecSite.id);
        assert.deepEqual([lue.statut, lue.siteLivraisonId, lue.numeroDossier, lue.libelle, lue.client.id, lue.client.raisonSociale],
          ['ACTIF', d.site.id, avecSite.numeroDossier, avecSite.libelle, d.locataire.id, d.locataire.raisonSociale], `${code} : clés lues par l’écran`);
        const lueAnnulee = duFinanceur.find((c) => c.id === annulee.id);
        assert.deepEqual([lueAnnulee.statut, lueAnnulee.siteLivraisonId], ['ANNULE', null], `${code} : location annulée, sans site`);
      }
      for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler('get', '/contrats-recurrents', undefined, b.par(code)), 403, REFUS_BANC.garde, `registre lu par ${code}`);
    });

    // FormulaireLocation.tsx lit `sites` de la fiche client du locataire (id, nom, ville). Écarte : une fiche qui ne rendrait pas
    // les sites à l'assistante technique, qui crée les locations (elle ne pourrait choisir aucun site) ; un site d'un autre client.
    test('fiche client : GET /api/clients/:id rend les sites du locataire (identifiant, nom, ville, adresse, pays) à l’administration et à l’assistante technique, sans écriture', async () => {
      const d = await dossier('fiche client');
      const bis = await b.ok(b.appeler('post', `/clients/${d.locataire.id}/sites`, SITE_BIS), 201);
      const autre = await dossier('fiche client, autre locataire');
      for (const code of ADMIS) {
        const fiche = await b.sansEcriture(() => b.appeler('get', `/clients/${d.locataire.id}`, undefined, b.par(code)), 200, `fiche lue par ${code}`);
        assert.ok(Array.isArray(fiche.sites), `${code} : sites rendus`);
        const ids = fiche.sites.map((s) => s.id);
        for (const site of [d.site, bis]) {
          const lu = fiche.sites.find((s) => s.id === site.id);
          assert.ok(lu, `${code} : site ${site.nom} rendu`);
          assert.deepEqual([lu.nom, lu.ville, lu.adresse, lu.codePays], [site.nom, site.ville, site.adresse, site.codePays], `${code} : ${site.nom}`);
        }
        assert.ok(!ids.includes(autre.site.id), `${code} : aucun site d’un autre client`);
      }
    });
  });
}

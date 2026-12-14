// Lot QL-1 : lieu des travaux d'un particulier hors affaire et en échéance (cadrage QL-1 du 14-12-2026, sections 2, 4 et 7 ;
// critères 1 à 7, 4 bis et 4 ter de la section 7).
//
// Décision appliquée : carte QL-1 du 13-12-2026 (« Comment traiter le lieu des travaux d'un particulier hors affaire ou en
// échéance ? »), option « Rappel et site du contrat » choisie par Nelson le 14-12-2026 (04:02:58 UTC), dont le texte, rédigé
// par Claude Code d'après la recommandation de l'avis de l'expert-comptable sur #884, est : « Hors affaire : rappel non
// bloquant sur le brouillon. Échéance d'un contrat de maintenance : lieu tiré de son site (lot à venir). Abonnement :
// procédure écrite. » Droit cité par l'avis : BOI-TVA-DECLA-30-20-20-30 § 180 et 200 (lieu dû s'il diffère du domicile).
//
// Corrections du cadrage après le contrôle de cohérence (section 7), appliquées au code et éprouvées ici :
//  - B1 : le site de l'affaire d'une facture d'échéance est celui du contrat de maintenance rattaché au contrat récurrent,
//    quel que soit le type du contrat récurrent (abonnement avec visites : NK-01, NK-02) et quel que soit le statut du
//    contrat de maintenance, celui qui est rattaché au moment de l'émission (lecture retenue, choix par défaut, à confirmer) ;
//  - même règle que l'origine CONTRAT, pour tout client (Q11 A : copie du site différent du site de facturation ; QC2 A et
//    NC-3 : copie pour un particulier même sur son site de facturation ; Q12 A : « Lieu des travaux » imprimé pour un
//    particulier seulement ; choix par défaut, à confirmer, pour un client qui n'est pas particulier) ;
//  - critères révisés : 4 = abonnement sans contrat de maintenance rattaché : ni signal ni lieu ; 4 bis = abonnement avec un
//    contrat de maintenance rattaché qui a un site : lieu copié, imprimé pour un particulier, aucun signal ; 4 ter = contrat de
//    maintenance rattaché sans site (abonnement ou maintenance) : signal « sans site » ;
//  - textes exacts (SIGNAL_LIEU de aides/en-tete-facture.mjs ; choix par défaut, à confirmer).
//
// Le critère 7 (origines intervention, contrat de maintenance et chantier inchangées) est éprouvé par les tests existants
// d'en-tete-facture.test.mjs, dont les textes de l'intervention et du contrat suivent le lot. Aucun montant ne change : les
// montants saisis ne servent qu'à créer des pièces valides ; un test vérifie seulement que la copie du lieu ne change aucun
// total figé. Factures émises datées du jour de la société (chronologie globale) ; périodes d'échéance de 2025. Aucune route
// nouvelle : le signal se lit par GET /api/factures (administration, assistante technique sur son poste ; clé d'intégration
// refusée), le rattachement et le détachement par leurs routes existantes. Fichier propre au lot, sur sa base jetable copiée
// du modèle migré ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc } from './aides/facture-echeance.mjs';
import { LIEU_DES_TRAVAUX, LIEU_NUL, SIGNAL_LIEU, ligneLieuSite, outilsFe2c } from './aides/en-tete-facture.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE = 'Lot QL-1 : lieu des travaux d’un particulier hors affaire et en échéance — rappel, site du contrat de maintenance rattaché, signal, copie, impression et avoirs';
const TITRE_PUR = 'Lot QL-1 : fonctions pures du lieu des travaux (sans base)';

// ---------------------------------------------------------------------------------------------------------------------
// Fonctions pures du serveur compilé (sans base) : decisionLieu, signalLieuTravaux, lieuDesTravauxImprime
// ---------------------------------------------------------------------------------------------------------------------
describe(TITRE_PUR, () => {
  let enTete;
  before(async () => {
    enTete = await import('../dist/src/domaines/factures/enTete.js');
  });

  // Section 7, « Textes » : les constantes du serveur sont les textes du cadrage, mot pour mot, apostrophes typographiques.
  // Écarte un texte retouché, une apostrophe droite, l'ancien texte de FE-2d-1 (« n'imprimera aucun lieu des travaux »).
  test('les textes du rappel et des signaux sont ceux du cadrage, mot pour mot', () => {
    assert.deepEqual({ ...enTete.SIGNAL_LIEU_TRAVAUX }, SIGNAL_LIEU);
    for (const texte of Object.values(enTete.SIGNAL_LIEU_TRAVAUX)) {
      assert.ok(!texte.includes('\''), `apostrophe droite : ${texte}`);
      assert.ok(!texte.includes('n’imprimera aucun lieu'), `ancien texte : ${texte}`);
    }
  });

  // Section 2.2 et section 7, B1 : decisionLieu traite CONTRAT_RECURRENT comme CONTRAT (une seule règle) ; signalLieuTravaux
  // selon le type du contrat récurrent et le contrat de maintenance rattaché ; le rappel pour le seul brouillon hors affaire
  // d'un particulier, jamais sur une pièce émise (la liste ne calcule les signaux que des brouillons : la fonction le
  // garantit aussi). Écarte une règle de l'échéance qui divergerait de celle du contrat de maintenance, et un rappel calculé
  // pour une pièce émise ou un autre client.
  test('decisionLieu traite l’échéance comme le contrat de maintenance ; signalLieuTravaux suit le type du contrat récurrent, le contrat rattaché et son site ; rappel du seul brouillon hors affaire d’un particulier', () => {
    for (const particulier of [true, false]) {
      for (const [siteAffaireId, siteFacturationId] of [['s1', 's2'], ['s1', 's1'], [null, 's1']]) {
        const source = { particulier, siteAffaireId, adresseChantier: null, siteFacturationId };
        assert.deepEqual(enTete.decisionLieu({ ...source, origine: 'CONTRAT_RECURRENT' }), enTete.decisionLieu({ ...source, origine: 'CONTRAT' }), JSON.stringify(source));
      }
    }
    assert.deepEqual(enTete.decisionLieu({ origine: 'CONTRAT_RECURRENT', particulier: true, siteAffaireId: 's1', adresseChantier: null, siteFacturationId: 's1' }), { type: 'SITE', siteId: 's1' });
    assert.deepEqual(enTete.decisionLieu({ origine: 'CONTRAT_RECURRENT', particulier: false, siteAffaireId: 's1', adresseChantier: null, siteFacturationId: 's1' }), { type: 'AUCUN' });
    const part = { typeClient: 'PARTICULIER' };
    const echeance = (type, contratMaintenance, extra = {}) => ({ statut: 'BROUILLON', origine: 'CONTRAT_RECURRENT', client: part, contratRecurrent: { type, contratMaintenance }, ...extra });
    const cas = [
      [echeance('MAINTENANCE', null), SIGNAL_LIEU.ECHEANCE_SANS_CONTRAT_MAINTENANCE],
      [echeance('ABONNEMENT', null), null],
      [echeance('MAINTENANCE', { siteId: null }), SIGNAL_LIEU.ECHEANCE_SANS_SITE],
      [echeance('ABONNEMENT', { siteId: null }), SIGNAL_LIEU.ECHEANCE_SANS_SITE],
      [echeance('MAINTENANCE', { siteId: 's1' }), null],
      [echeance('ABONNEMENT', { siteId: 's1' }), null],
      [echeance('MAINTENANCE', null, { client: { typeClient: 'B2B_FRANCE' } }), null],
      [echeance('MAINTENANCE', null, { statut: 'EMISE' }), null],
      [{ statut: 'BROUILLON', origine: 'HORS_AFFAIRE', client: part }, SIGNAL_LIEU.HORS_AFFAIRE],
      [{ statut: 'EMISE', origine: 'HORS_AFFAIRE', client: part }, null],
      [{ statut: 'REGLEE', origine: 'HORS_AFFAIRE', client: part }, null],
      [{ statut: 'BROUILLON', origine: 'HORS_AFFAIRE', client: { typeClient: 'ASSOCIATION' } }, null],
      [{ statut: 'BROUILLON', origine: 'HORS_AFFAIRE', client: { typeClient: null } }, null],
    ];
    for (const [piece, attendu] of cas) assert.equal(enTete.signalLieuTravaux(piece), attendu, JSON.stringify(piece));
  });

  // Section 2.2, « Impression » : ORIGINES_LIEU_IMPRIME reçoit CONTRAT_RECURRENT ; la ligne d'une pièce d'un particulier,
  // seulement si un lieu est copié ; rien pour un autre client (Q12 A). Écarte une ligne pour un professionnel, ou sans lieu.
  test('lieuDesTravauxImprime : une ligne pour la pièce d’échéance d’un particulier qui porte un lieu, rien sans lieu ni pour un autre client', () => {
    const lieu = {
      lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionComplementAdresse: 'Porte 2', lieuExecutionCodePostal: '50000', lieuExecutionVille: 'Saint-Lô',
      lieuExecutionCodePays: 'FR', lieuExecutionTexte: null,
    };
    assert.deepEqual(enTete.lieuDesTravauxImprime({ ...lieu, origine: 'CONTRAT_RECURRENT', clientTypeClient: 'PARTICULIER' }), ['Lieu des travaux : 8 allée des Travaux, Porte 2, 50000 Saint-Lô']);
    assert.deepEqual(enTete.lieuDesTravauxImprime({ ...LIEU_NUL, origine: 'CONTRAT_RECURRENT', clientTypeClient: 'PARTICULIER' }), []);
    assert.deepEqual(enTete.lieuDesTravauxImprime({ ...lieu, origine: 'CONTRAT_RECURRENT', clientTypeClient: 'B2B_FRANCE' }), []);
    assert.deepEqual(enTete.lieuDesTravauxImprime({ ...lieu, origine: 'HORS_AFFAIRE', clientTypeClient: 'PARTICULIER' }), [], 'hors affaire : origine non imprimée');
  });
});

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('ql1_lieu');
    const o = outilsFe2c(b);

    // --- Sites types (adresses distinctes, pour qu'une copie du mauvais site se voie) ---
    const SITE_FACTURATION = { nom: 'TEST Domicile QL-1', adresse: '3 rue des Factures', codePostal: '14000', ville: 'Caen', estSiteFacturation: true };
    const SITE_TRAVAUX = { nom: 'TEST Maison de campagne QL-1', adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' };
    const SITE_BE = { nom: 'TEST Chalet QL-1', adresse: '12 rue du Chantier', complementAdresse: 'Bâtiment B', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' };
    const SITE_JUMEAU = { ...SITE_FACTURATION, nom: 'TEST Jumeau QL-1', estSiteFacturation: false };

    // Client particulier (nom complet, sans SIREN) ou professionnel (SIREN tiré au hasard, sans type), et ses sites, créés par
    // l'API dans l'ordre donné ; chaque site rendu porte ce que l'API a enregistré.
    const client = async ({ particulier, sites, libelle }) => {
      let cree;
      for (let essai = 1; ; essai += 1) {
        const corps = particulier
          ? { raisonSociale: `TEST QL-1 particulier ${libelle} ${b.suffixe()}`, typeClient: 'PARTICULIER' }
          : { raisonSociale: `TEST QL-1 professionnel ${libelle} ${b.suffixe()}`, siren: b.sirenLibre() };
        const res = await b.appeler('post', '/clients', corps);
        if (res.status === 409 && essai < 5 && !particulier) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        cree = res.body;
        break;
      }
      const crees = [];
      for (const site of sites) crees.push(await b.ok(b.appeler('post', `/clients/${cree.id}/sites`, site), 201));
      return { client: cree, sites: crees };
    };
    const c = {};
    before(async () => {
      c.part = await client({ particulier: true, libelle: 'principal', sites: [SITE_FACTURATION, SITE_TRAVAUX, SITE_BE] });
      [c.partFacturation, c.partTravaux, c.partBe] = c.part.sites;
      c.pro = await client({ particulier: false, libelle: 'principal', sites: [SITE_FACTURATION, SITE_BE, SITE_JUMEAU] });
      [c.proFacturation, c.proBe, c.proJumeau] = c.pro.sites;
      assert.deepEqual([c.partFacturation.codePays, c.partTravaux.codePays, c.partBe.codePays, c.proBe.codePays], ['FR', 'FR', 'BE', 'BE'], 'témoin : pays des sites');
      assert.equal(c.proJumeau.adresse, c.proFacturation.adresse, 'témoin : le site jumeau a l’adresse du site de facturation');
    });

    // --- Contrats, rattachement, échéances ---
    const maintenance = (cl, siteId = null) => b.ok(b.appeler('post', '/contrats-maintenance', {
      clientId: cl.id, titre: `TEST QL-1 contrat de maintenance ${b.suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025',
      ...(siteId ? { siteId } : {}),
    }), 201);
    const rattacher = (contratId, maintenanceId) => b.ok(b.appeler('post', `/contrats-recurrents/${contratId}/rattachement`, {
      contratMaintenanceId: maintenanceId, motif: 'TEST QL-1 rattachement du contrat de maintenance',
    }));
    const detacher = (contratId) => b.ok(b.appeler('post', `/contrats-recurrents/${contratId}/detachement`, { motif: 'TEST QL-1 détachement du contrat de maintenance' }));
    // Contrat récurrent mensuel à échoir d'une ligne de 100 € HT par mois (type MAINTENANCE ou ABONNEMENT, sans remise).
    const recurrent = (cl, type) => b.creerContrat({ client: cl, type, tauxRemise: null, lignes: [b.ligne({ designation: `TEST QL-1 ${type.toLowerCase()} ${b.suffixe()}` })] });
    // Brouillon d'échéance d'un contrat récurrent neuf du type donné. `site` : absent (undefined) = aucun contrat de
    // maintenance rattaché ; null = rattaché sans site ; un site = rattaché sur ce site. Le rattachement précède la création.
    const echeance = async (cl, { type = 'MAINTENANCE', site, debut = '2025-04-01', auth } = {}) => {
      const contrat = await recurrent(cl, type);
      let cm = null;
      if (site !== undefined) {
        cm = await maintenance(cl, site?.id ?? null);
        await rattacher(contrat.id, cm.id);
      }
      const facture = await b.facturer(contrat.id, debut, auth ? { auth } : {});
      return { contrat, maintenance: cm, facture };
    };

    // --- Lectures ---
    // Signal de chaque pièce `ids`, lu par `code` dans la liste complète et dans la liste paginée (toutes les pages), sans
    // écriture : le champ figure sur chaque pièce des deux listes, texte ou nul, et vaut la même chose dans les deux (modèle :
    // `signaux` de en-tete-facture.test.mjs).
    const signaux = async (ids, code = 'SA') => {
      const complete = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par(code)), 200, `liste complète, ${code}`);
      const paginee = [];
      for (let page = 1; ; page += 1) {
        const lue = await b.sansEcriture(() => b.appeler('get', `/factures?page=${page}&pageSize=100`, undefined, b.par(code)), 200, `liste paginée, page ${page}, ${code}`);
        paginee.push(...lue.items);
        if (page * 100 >= lue.total) break;
      }
      for (const piece of [...complete, ...paginee]) {
        assert.ok('signalLieuTravaux' in piece, `${piece.id} : champ signalLieuTravaux absent de la liste`);
        assert.ok(piece.signalLieuTravaux === null || typeof piece.signalLieuTravaux === 'string', `${piece.id} : texte ou nul`);
      }
      const lus = {};
      for (const id of ids) {
        const a = complete.find((f) => f.id === id);
        const p = paginee.find((f) => f.id === id);
        assert.ok(a && p, `${id} absente d’une liste lue par ${code}`);
        assert.equal(p.signalLieuTravaux, a.signalLieuTravaux, `${id} : même signal dans les deux listes`);
        lus[id] = a.signalLieuTravaux;
      }
      return lus;
    };
    const signal = async (id, code = 'SA') => (await signaux([id], code))[id];
    // Avoir partiel d'un euro HT sur la première ligne de la facture.
    const avoirPartiel = async (factureId) => {
      const [premiere] = await b.lignesFacture(factureId);
      return o.avoirPartiel(factureId, [{ ordre: premiere.ordre, designation: 'TEST QL-1 reprise partielle', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1, tauxTva: 20 }]);
    };
    const totaux = async (id) => {
      const f = await b.facture(id);
      return { totalHt: f.totalHt, totalTva: f.totalTva, totalTtc: f.totalTtc };
    };
    // Date de la prestation posée sur un brouillon hors affaire d'un particulier avant son émission (FE-2c-1b).
    const DATE_PARTICULIER = '15-03-2025';

    // Lignes imprimées attendues, écrites en clair (le site tel que l'API l'a enregistré donne la même chose).
    const LIGNE_TRAVAUX = 'Lieu des travaux : 8 allée des Travaux, Porte 2, 50000 Saint-Lô';
    const LIGNE_FACTURATION = 'Lieu des travaux : 3 rue des Factures, 14000 Caen';
    const LIGNE_BE = 'Lieu des travaux : 12 rue du Chantier, Bâtiment B, 1000 Bruxelles, Belgique';
    const LIEU_TRAVAUX = {
      lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionComplementAdresse: 'Porte 2', lieuExecutionCodePostal: '50000', lieuExecutionVille: 'Saint-Lô',
      lieuExecutionCodePays: 'FR', lieuExecutionTexte: null,
    };

    // -------------------------------------------------------------------------------------------------------------------
    // Critère 1 : rappel hors affaire
    // -------------------------------------------------------------------------------------------------------------------
    // Option B de l'avis (« rappel non bloquant ») : le brouillon hors affaire d'un particulier porte le texte du rappel, tel
    // quel ; celui d'un professionnel, aucun ; chaque compte de l'administration lit la même chose. Le rappel ne bloque pas
    // l'émission (date de la prestation posée d'abord, FE-2c-1b) ; émise, la pièce n'a plus de rappel, ni ses avoirs ; aucun
    // lieu n'est copié ni imprimé, et le rappel ne s'imprime pas. Lectures écartées : un rappel pour un professionnel ; un
    // rappel conditionné à un lieu connu (Iris n'en connaît aucun hors affaire) ; un rappel bloquant ; un rappel laissé sur une
    // pièce émise ou ses avoirs ; un rappel imprimé.
    test('rappel hors affaire : le brouillon d’un particulier porte le texte du rappel, pour chaque compte de l’administration ; celui d’un professionnel aucun ; non bloquant ; aucun rappel ni lieu sur la pièce émise et ses avoirs (critère 1)', async () => {
      const fPart = await o.brouillon({ client: c.part.client });
      const fPartBis = await o.brouillon({ client: c.part.client });
      const fPro = await o.brouillon({ client: c.pro.client });
      assert.equal((await b.facture(fPart.id)).origine, 'HORS_AFFAIRE', 'témoin : origine hors affaire');
      const attendus = { [fPart.id]: SIGNAL_LIEU.HORS_AFFAIRE, [fPartBis.id]: SIGNAL_LIEU.HORS_AFFAIRE, [fPro.id]: null };
      for (const code of ADMINISTRATION) assert.deepEqual(await signaux(Object.keys(attendus), code), attendus, `rappels lus par ${code}`);
      assert.equal(SIGNAL_LIEU.HORS_AFFAIRE, 'Si cette facture porte des travaux exécutés ailleurs qu’à l’adresse du client, facturez-les depuis l’intervention, le contrat de maintenance ou le chantier qui porte ce lieu.', 'texte de l’avis, apostrophes typographiques');
      for (const f of [fPart, fPartBis]) {
        await b.ok(o.patch(f.id, { datePrestation: DATE_PARTICULIER }));
        assert.equal((await o.emise(f.id)).statut, 'EMISE', 'le rappel ne bloque pas l’émission');
        assert.deepEqual(await o.lieu(f.id), LIEU_NUL, 'hors affaire : aucun lieu copié');
      }
      await o.emise(fPro.id);
      const texte = await b.pdf(fPart.id);
      assert.ok(!texte.includes(LIEU_DES_TRAVAUX), 'aucune ligne « Lieu des travaux »');
      assert.ok(!texte.includes('facturez-les depuis'), 'le rappel ne s’imprime pas');
      const total = await o.avoirTotal(fPart.id);
      const partiel = await avoirPartiel(fPartBis.id);
      const apres = await signaux([fPart.id, fPartBis.id, fPro.id, total.id, partiel.id]);
      assert.deepEqual(Object.values(apres), [null, null, null, null, null], 'pièces émises et avoirs : aucun rappel');
    });

    // Critère 1 : « client « Particulier » (type de la fiche, que l'émission copiera) ». Le rappel suit le type de la fiche à
    // chaque lecture de la liste : la fiche passée à « Association », il disparaît ; repassée à « Particulier », il revient.
    // Écarte un rappel figé à la création du brouillon, ou lu d'une autre donnée que le type de la fiche.
    test('rappel hors affaire : relu au type de la fiche du client à chaque lecture, absent quand la fiche n’est plus celle d’un particulier (critère 1)', async () => {
      const { client: cl } = await client({ particulier: true, libelle: 'type changé', sites: [SITE_FACTURATION] });
      const f = await o.brouillon({ client: cl });
      assert.equal(await signal(f.id), SIGNAL_LIEU.HORS_AFFAIRE, 'particulier');
      await b.ok(b.appeler('put', `/clients/${cl.id}`, { typeClient: 'ASSOCIATION' }));
      assert.equal(await signal(f.id), null, 'association');
      await b.ok(b.appeler('put', `/clients/${cl.id}`, { typeClient: 'PARTICULIER' }));
      assert.equal(await signal(f.id), SIGNAL_LIEU.HORS_AFFAIRE, 'de nouveau particulier');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Critères 2 et 4 bis : échéance d'un particulier, contrat de maintenance rattaché qui a un site
    // -------------------------------------------------------------------------------------------------------------------
    // Pour un contrat récurrent de type MAINTENANCE (critère 2) et ABONNEMENT (critère 4 bis, B1 : quel que soit le type) : le
    // brouillon n'a aucun signal ni aucun lieu ; à l'émission, les six champs du lieu reçoivent le site du contrat de
    // maintenance rattaché (et non le site de facturation du client) ; les totaux figés ne changent pas ; le PDF imprime
    // « Lieu des travaux : … » sur une ligne, sans « France » ; les avoirs total et partiel recopient l'origine, le type du
    // client et le lieu, et impriment la même ligne. Lectures écartées : rien pour l'échéance (comportement d'avant le lot) ;
    // un abonnement exclu (lecture du cadrage d'avant la section 7) ; la copie du site de facturation au lieu de celui du
    // contrat ; une ligne imprimée sans être copiée, ou copiée sans être imprimée ; un avoir sans la ligne.
    test('échéance d’un particulier, contrat de maintenance rattaché sur un site, de type maintenance comme d’abonnement : aucun signal ; le site copié à l’émission, totaux inchangés ; « Lieu des travaux » imprimé ; avoirs total et partiel recopient et impriment (critères 2 et 4 bis)', async () => {
      for (const type of ['MAINTENANCE', 'ABONNEMENT']) {
        const { contrat, facture } = await echeance(c.part.client, { type, site: c.partTravaux });
        const pourPartiel = await b.facturer(contrat.id, '2025-05-01');
        const ids = [facture.id, pourPartiel.id];
        for (const code of ADMINISTRATION) assert.deepEqual(Object.values(await signaux(ids, code)), [null, null], `${type} : aucun signal, lu par ${code}`);
        assert.deepEqual(await o.lieu(facture.id), LIEU_NUL, `${type} : aucun lieu sur le brouillon`);
        const avant = await totaux(facture.id);
        await o.emise(facture.id);
        assert.deepEqual(await o.lieu(facture.id), LIEU_TRAVAUX, `${type} : site du contrat de maintenance copié`);
        assert.deepEqual(o.lieuDuSite(c.partTravaux), LIEU_TRAVAUX, 'témoin : le site enregistré par l’API');
        assert.deepEqual(await totaux(facture.id), avant, `${type} : la copie du lieu ne change aucun total`);
        assert.equal(ligneLieuSite(c.partTravaux), LIGNE_TRAVAUX, 'témoin : ligne de l’aide');
        const texte = await b.pdf(facture.id);
        assert.ok(texte.includes(LIGNE_TRAVAUX), `${type} : ligne « ${LIGNE_TRAVAUX} » attendue : ${texte}`);
        assert.ok(!texte.includes(`${LIGNE_TRAVAUX}, France`), `${type} : la France ne s’imprime pas`);
        assert.ok(!texte.includes(LIGNE_FACTURATION), `${type} : le site de facturation n’est pas le lieu des travaux`);
        const total = await o.avoirTotal(facture.id);
        await o.emise(pourPartiel.id);
        const partiel = await avoirPartiel(pourPartiel.id);
        for (const [quoi, avoir] of [['avoir total', total], ['avoir partiel', partiel]]) {
          const lu = await b.facture(avoir.id);
          assert.deepEqual([lu.type, lu.origine, lu.contratRecurrentId], ['AVOIR', 'CONTRAT_RECURRENT', contrat.id], `${type}, ${quoi} : origine recopiée`);
          assert.deepEqual(await o.lieu(avoir.id), LIEU_TRAVAUX, `${type}, ${quoi} : lieu recopié`);
          assert.ok((await b.pdf(avoir.id)).includes(LIGNE_TRAVAUX), `${type}, ${quoi} : ligne imprimée`);
        }
        assert.deepEqual(Object.values(await signaux([...ids, total.id, partiel.id])), [null, null, null, null], `${type} : aucun signal sur les pièces émises`);
      }
    });

    // Règle du particulier (QC2 A, NC-3) appliquée à l'échéance : le site du contrat de maintenance est copié et imprimé même
    // s'il est le site de facturation du client ; un site à l'étranger s'imprime avec le nom de son pays. Écarte la règle du
    // professionnel (seul un site différent copié) appliquée à un particulier, et un pays oublié ou imprimé par son code.
    test('échéance d’un particulier : le site du contrat de maintenance copié et imprimé même s’il est le site de facturation ; un site belge imprimé avec « Belgique » (critère 2)', async () => {
      const surFacturation = await echeance(c.part.client, { site: c.partFacturation });
      const surBe = await echeance(c.part.client, { type: 'ABONNEMENT', site: c.partBe });
      assert.deepEqual(Object.values(await signaux([surFacturation.facture.id, surBe.facture.id])), [null, null], 'aucun signal');
      await o.emise(surFacturation.facture.id);
      await o.emise(surBe.facture.id);
      assert.deepEqual(await o.lieu(surFacturation.facture.id), {
        lieuExecutionAdresse: '3 rue des Factures', lieuExecutionComplementAdresse: null, lieuExecutionCodePostal: '14000', lieuExecutionVille: 'Caen', lieuExecutionCodePays: 'FR', lieuExecutionTexte: null,
      }, 'site de facturation copié pour un particulier');
      assert.ok((await b.pdf(surFacturation.facture.id)).includes(LIGNE_FACTURATION), 'site de facturation imprimé');
      assert.deepEqual(await o.lieu(surBe.facture.id), o.lieuDuSite(c.partBe), 'site belge copié');
      assert.equal((await o.lieu(surBe.facture.id)).lieuExecutionCodePays, 'BE');
      const texteBe = await b.pdf(surBe.facture.id);
      assert.ok(texteBe.includes(LIGNE_BE), `ligne « ${LIGNE_BE} » attendue : ${texteBe}`);
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Critères 3, 4 et 4 ter : échéance sans lieu
    // -------------------------------------------------------------------------------------------------------------------
    // Brouillons d'un particulier : contrat MAINTENANCE sans contrat de maintenance rattaché → texte « aucun contrat de
    // maintenance n'est rattaché » (critère 3) ; contrat de maintenance rattaché sans site, au contrat MAINTENANCE (critère 3)
    // comme à l'abonnement (critère 4 ter) → texte « sans site » ; abonnement sans contrat de maintenance rattaché → aucun
    // signal (critère 4). Les mêmes cas d'un professionnel : aucun signal. Chaque compte de l'administration lit la même chose.
    // Chaque brouillon du particulier s'émet (aucun refus), sans lieu copié ni ligne imprimée ; émis, il n'a plus de signal.
    // Lectures écartées : un signal pour l'abonnement sans contrat rattaché ; le texte « sans contrat » pour un contrat
    // rattaché sans site, ou l'inverse ; le signal limité au type MAINTENANCE quand le contrat rattaché n'a pas de site ; un
    // signal pour un professionnel ; un refus d'émission sans lieu (hors périmètre) ; un signal laissé sur la pièce émise.
    test('échéance sans lieu : maintenance sans contrat de maintenance rattaché, contrat rattaché sans site (maintenance ou abonnement) signalés selon la cause ; abonnement sans contrat rattaché et professionnel sans signal ; émission sans lieu, non refusée (critères 3, 4 et 4 ter)', async () => {
      const cas = async (cl) => ({
        maintenanceSansContrat: (await echeance(cl, { type: 'MAINTENANCE' })).facture,
        maintenanceSansSite: (await echeance(cl, { type: 'MAINTENANCE', site: null })).facture,
        abonnementSansSite: (await echeance(cl, { type: 'ABONNEMENT', site: null })).facture,
        abonnementSansContrat: (await echeance(cl, { type: 'ABONNEMENT' })).facture,
      });
      const part = await cas(c.part.client);
      const pro = await cas(c.pro.client);
      const attendus = {
        [part.maintenanceSansContrat.id]: SIGNAL_LIEU.ECHEANCE_SANS_CONTRAT_MAINTENANCE,
        [part.maintenanceSansSite.id]: SIGNAL_LIEU.ECHEANCE_SANS_SITE,
        [part.abonnementSansSite.id]: SIGNAL_LIEU.ECHEANCE_SANS_SITE,
        [part.abonnementSansContrat.id]: null,
        ...Object.fromEntries(Object.values(pro).map((f) => [f.id, null])),
      };
      for (const code of ADMINISTRATION) assert.deepEqual(await signaux(Object.keys(attendus), code), attendus, `signaux lus par ${code}`);
      for (const [quoi, f] of Object.entries(part)) {
        assert.equal((await o.emise(f.id)).statut, 'EMISE', `${quoi} : émission non refusée`);
        assert.deepEqual(await o.lieu(f.id), LIEU_NUL, `${quoi} : aucun lieu copié`);
        assert.ok(!(await b.pdf(f.id)).includes(LIEU_DES_TRAVAUX), `${quoi} : aucune ligne « Lieu des travaux »`);
      }
      assert.deepEqual(Object.values(await signaux(Object.values(part).map((f) => f.id))), [null, null, null, null], 'pièces émises : aucun signal');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Critère 5 : professionnel
    // -------------------------------------------------------------------------------------------------------------------
    // Q11 A (même règle que l'origine CONTRAT, pour tout client ; choix par défaut, à confirmer) et Q12 A : pour un
    // professionnel, le site du contrat de maintenance rattaché différent du site de facturation est copié, mais non imprimé ;
    // égal au site de facturation, rien ; un site « jumeau » (même adresse, autre identifiant) est copié : la comparaison porte
    // sur l'identifiant. Aucun signal. L'avoir recopie le lieu et n'imprime rien. Pour les deux types de contrat récurrent.
    // Lectures écartées : la règle du particulier appliquée à tous (site de facturation copié) ; une comparaison des adresses ;
    // une ligne imprimée pour un professionnel ; un lieu réservé au particulier.
    test('échéance d’un professionnel : site du contrat de maintenance différent du site de facturation copié, non imprimé ; égal, rien ; site jumeau copié (comparaison par identifiant) ; aucun signal ; avoir recopié sans ligne (critère 5)', async () => {
      for (const type of ['MAINTENANCE', 'ABONNEMENT']) {
        const autre = (await echeance(c.pro.client, { type, site: c.proBe })).facture;
        const facturation = (await echeance(c.pro.client, { type, site: c.proFacturation })).facture;
        const jumeau = (await echeance(c.pro.client, { type, site: c.proJumeau })).facture;
        assert.deepEqual(Object.values(await signaux([autre.id, facturation.id, jumeau.id])), [null, null, null], `${type} : aucun signal`);
        for (const f of [autre, facturation, jumeau]) await o.emise(f.id);
        assert.deepEqual(await o.lieu(autre.id), {
          lieuExecutionAdresse: '12 rue du Chantier', lieuExecutionComplementAdresse: 'Bâtiment B', lieuExecutionCodePostal: '1000', lieuExecutionVille: 'Bruxelles', lieuExecutionCodePays: 'BE', lieuExecutionTexte: null,
        }, `${type} : site différent copié`);
        assert.deepEqual(await o.lieu(facturation.id), LIEU_NUL, `${type} : site de facturation, rien`);
        assert.deepEqual(await o.lieu(jumeau.id), o.lieuDuSite(c.proJumeau), `${type} : site jumeau copié`);
        for (const f of [autre, facturation, jumeau]) assert.ok(!(await b.pdf(f.id)).includes(LIEU_DES_TRAVAUX), `${type} : aucune ligne pour un professionnel`);
        const total = await o.avoirTotal(autre.id);
        assert.deepEqual(await o.lieu(total.id), o.lieuDuSite(c.proBe), `${type} : avoir, lieu recopié`);
        assert.ok(!(await b.pdf(total.id)).includes(LIEU_DES_TRAVAUX), `${type} : avoir, aucune ligne`);
      }
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Critère 6 et lecture à l'émission : rattachement, détachement, site modifié, copie figée
    // -------------------------------------------------------------------------------------------------------------------
    // Critère 6 : le contrat de maintenance détaché avant l'émission (route existante), l'émission ne copie aucun lieu et le
    // PDF n'imprime rien. Le signal est relu à chaque lecture : nul tant que le contrat est rattaché ; après le détachement,
    // « aucun contrat de maintenance n'est rattaché » pour un contrat MAINTENANCE, rien pour un abonnement (critère 4). Écarte
    // un lieu ou un signal figé à la création du brouillon, et une copie du dernier contrat de maintenance rattaché.
    test('détachement avant l’émission : le signal relu, l’émission ne copie aucun lieu et le PDF n’imprime rien (critère 6)', async () => {
      for (const [type, signalApres] of [['MAINTENANCE', SIGNAL_LIEU.ECHEANCE_SANS_CONTRAT_MAINTENANCE], ['ABONNEMENT', null]]) {
        const { contrat, maintenance: cm, facture } = await echeance(c.part.client, { type, site: c.partTravaux });
        assert.equal(await signal(facture.id), null, `${type} : rattaché, aucun signal`);
        await detacher(contrat.id);
        assert.equal((await b.prisma.contratMaintenance.findUnique({ where: { id: cm.id } })).contratRecurrentId, null, `${type} : témoin, lien retiré`);
        assert.equal(await signal(facture.id), signalApres, `${type} : signal relu après le détachement`);
        assert.equal((await o.emise(facture.id)).statut, 'EMISE', `${type} : émission non refusée`);
        assert.deepEqual(await o.lieu(facture.id), LIEU_NUL, `${type} : aucun lieu copié`);
        assert.ok(!(await b.pdf(facture.id)).includes(LIEU_DES_TRAVAUX), `${type} : aucune ligne`);
      }
    });

    // B1 : le contrat de maintenance est « celui qui est rattaché au moment de l'émission », et son site est lu à l'émission.
    // Brouillon créé sans contrat rattaché (signal), puis un premier contrat rattaché sur le site belge (signal levé), détaché,
    // remplacé par un second sur le site de travaux, dont l'adresse change avant l'émission : la copie porte le second site,
    // à sa nouvelle adresse. Après l'émission (copie figée), l'adresse du site changée de nouveau, le site du contrat changé
    // (Prisma : aucune route ne le change) puis le contrat détaché : la copie et la ligne imprimée ne changent pas, et l'avoir
    // émis ensuite recopie la copie figée, non l'état du jour. Écarte une lecture à la création du brouillon, une copie du
    // premier contrat rattaché, une copie relue après l'émission, un avoir qui relirait le contrat ou le site.
    test('rattachement après la création du brouillon, contrat remplacé, site modifié avant l’émission : la copie prend l’état de l’émission, puis reste figée, avoir compris (critère 2, B1)', async () => {
      const { client: cl, sites: [facturationCl, travaux] } = await client({ particulier: true, libelle: 'site modifié', sites: [SITE_FACTURATION, SITE_TRAVAUX] });
      const contrat = await recurrent(cl, 'MAINTENANCE');
      const facture = await b.facturer(contrat.id, '2025-04-01');
      assert.equal(await signal(facture.id), SIGNAL_LIEU.ECHEANCE_SANS_CONTRAT_MAINTENANCE, 'sans contrat rattaché');
      const beCl = await b.ok(b.appeler('post', `/clients/${cl.id}/sites`, SITE_BE), 201);
      const premier = await maintenance(cl, beCl.id);
      await rattacher(contrat.id, premier.id);
      assert.equal(await signal(facture.id), null, 'premier contrat rattaché : signal levé');
      await detacher(contrat.id);
      const second = await maintenance(cl, travaux.id);
      await rattacher(contrat.id, second.id);
      await o.modifierSite(cl.id, travaux.id, { adresse: '9 allée Nouvelle', ville: 'Bayeux', codePostal: '14400' });
      await o.emise(facture.id);
      const copie = await o.lieu(facture.id);
      assert.deepEqual(copie, { ...LIEU_TRAVAUX, lieuExecutionAdresse: '9 allée Nouvelle', lieuExecutionVille: 'Bayeux', lieuExecutionCodePostal: '14400' }, 'second contrat, site à sa nouvelle adresse');
      const ligne = 'Lieu des travaux : 9 allée Nouvelle, Porte 2, 14400 Bayeux';
      assert.ok((await b.pdf(facture.id)).includes(ligne), 'ligne de la copie');
      await o.modifierSite(cl.id, travaux.id, { adresse: '1 rue Après', ville: 'Lisieux', codePostal: '14100' });
      await b.prisma.contratMaintenance.update({ where: { id: second.id }, data: { siteId: facturationCl.id } });
      await detacher(contrat.id);
      assert.deepEqual(await o.lieu(facture.id), copie, 'copie figée');
      const texte = await b.pdf(facture.id);
      assert.ok(texte.includes(ligne) && !texte.includes('1 rue Après') && !texte.includes(LIGNE_FACTURATION), 'ligne figée');
      const total = await o.avoirTotal(facture.id);
      assert.deepEqual(await o.lieu(total.id), copie, 'avoir : copie figée recopiée');
      assert.ok((await b.pdf(total.id)).includes(ligne), 'avoir : ligne de la copie figée');
    });

    // Avoir partiel d'une échéance émis après des changements postérieurs à l'émission (adresse du site modifiée, contrat de
    // maintenance détaché, puis un autre rattaché sur le site de facturation) : comme l'avoir total (test précédent), il
    // recopie la copie figée de sa facture et imprime sa ligne, et non l'état du jour (copiesAvoir). Écarte un avoir partiel qui
    // relirait le contrat de maintenance rattaché ou son site à sa création (audit des montants de #890, mutant M20).
    test('avoir partiel d’une échéance émis après la modification du site et le remplacement du contrat de maintenance : il recopie et imprime la copie figée de sa facture (critère 2, B1)', async () => {
      const { client: cl, sites: [facturationCl, travaux] } = await client({ particulier: true, libelle: 'avoir partiel figé', sites: [SITE_FACTURATION, SITE_TRAVAUX] });
      const { contrat, facture } = await echeance(cl, { site: travaux });
      await o.emise(facture.id);
      const copie = await o.lieu(facture.id);
      assert.deepEqual(copie, LIEU_TRAVAUX, 'témoin : site du contrat de maintenance copié à l’émission');
      await o.modifierSite(cl.id, travaux.id, { adresse: '1 rue Après', ville: 'Lisieux', codePostal: '14100' });
      await detacher(contrat.id);
      const autre = await maintenance(cl, facturationCl.id);
      await rattacher(contrat.id, autre.id);
      assert.deepEqual(await o.lieu(facture.id), copie, 'facture : copie figée');
      const partiel = await avoirPartiel(facture.id);
      assert.deepEqual(await o.lieu(partiel.id), copie, 'avoir partiel : copie figée de la facture recopiée');
      const texte = await b.pdf(partiel.id);
      assert.ok(texte.includes(LIGNE_TRAVAUX), `avoir partiel : ligne « ${LIGNE_TRAVAUX} » attendue : ${texte}`);
      assert.ok(!texte.includes('1 rue Après') && !texte.includes(LIGNE_FACTURATION), 'avoir partiel : ni la nouvelle adresse, ni le site du contrat rattaché ensuite');
    });

    // B1 : « quel que soit le statut du contrat de maintenance rattaché » (lecture retenue, choix par défaut, à confirmer) : un
    // contrat de maintenance rattaché passé suspendu ou terminé (route existante) donne encore son site, sans signal. Écarte un
    // filtre sur le statut ACTIF.
    test('contrat de maintenance rattaché suspendu ou terminé : son site reste le lieu des travaux, sans signal (B1)', async () => {
      for (const statut of ['SUSPENDU', 'TERMINE']) {
        const { maintenance: cm, facture } = await echeance(c.part.client, { site: c.partTravaux });
        await b.ok(b.appeler('patch', `/contrats-maintenance/${cm.id}/statut`, { statut, motif: `TEST QL-1 passage à ${statut}` }));
        assert.equal((await b.prisma.contratMaintenance.findUnique({ where: { id: cm.id } })).statut, statut, `témoin : ${statut}`);
        assert.equal(await signal(facture.id), null, `${statut} : aucun signal`);
        await o.emise(facture.id);
        assert.deepEqual(await o.lieu(facture.id), LIEU_TRAVAUX, `${statut} : site copié`);
        assert.ok((await b.pdf(facture.id)).includes(LIGNE_TRAVAUX), `${statut} : ligne imprimée`);
      }
    });

    // Cadrage, section 2.2 : « refuserOrigineAnnulee lit déjà le contrat récurrent FOR SHARE, ce qui sérialise avec le
    // rattachement et le détachement (FOR UPDATE du contrat récurrent) ; le contrat de maintenance rattaché est lu ensuite ».
    // Une transaction qui tient le contrat récurrent FOR UPDATE, comme ces routes, et a retiré (puis, second cas, posé) le
    // lien sans le valider : l'émission attend sur sa lecture FOR SHARE du contrat récurrent, puis copie l'état validé —
    // aucun lieu après le détachement, le site après le rattachement. Écarte une lecture du contrat de maintenance hors de ce
    // verrou, qui verrait l'état d'avant (lieu copié d'un contrat détaché, ou aucun lieu d'un contrat rattaché).
    test('verrou : un détachement ou un rattachement en cours fait attendre l’émission sur le contrat récurrent ; elle copie ensuite l’état validé (critère 6)', async () => {
      const concurrence = async (contratId, travail, quoi) => {
        const tenu = await tenirVerrou(b.prisma, async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "ContratRecurrent" WHERE "id" = ${contratId} FOR UPDATE`;
          await travail(tx);
        }, { contexte: quoi });
        return tenu;
      };
      const emettreSous = async (tenu, factureId, quoi) => {
        let fini = false;
        const reponse = Promise.resolve(b.emettre(factureId)).finally(() => { fini = true; });
        let attend;
        try {
          attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini, requete: 'FROM "ContratRecurrent" WHERE "id" = \\$1 FOR SHARE' });
        } finally {
          tenu.liberer();
          await tenu.fin;
        }
        const res = await reponse;
        assert.ok(attend, `${quoi} : l’émission attend le verrou du contrat récurrent`);
        assert.equal(res.status, 200, JSON.stringify(res.body));
      };
      // Détachement en cours.
      const detache = await echeance(c.part.client, { site: c.partTravaux });
      const tenuDetachement = await concurrence(detache.contrat.id, (tx) => tx.contratMaintenance.update({ where: { id: detache.maintenance.id }, data: { contratRecurrentId: null } }), 'détachement concurrent');
      await emettreSous(tenuDetachement, detache.facture.id, 'détachement');
      assert.deepEqual(await o.lieu(detache.facture.id), LIEU_NUL, 'détachement validé avant la lecture : aucun lieu');
      // Rattachement en cours.
      const contrat = await recurrent(c.part.client, 'MAINTENANCE');
      const facture = await b.facturer(contrat.id, '2025-04-01');
      const cm = await maintenance(c.part.client, c.partTravaux.id);
      const tenuRattachement = await concurrence(contrat.id, (tx) => tx.contratMaintenance.update({ where: { id: cm.id }, data: { contratRecurrentId: contrat.id } }), 'rattachement concurrent');
      await emettreSous(tenuRattachement, facture.id, 'rattachement');
      assert.deepEqual(await o.lieu(facture.id), LIEU_TRAVAUX, 'rattachement validé avant la lecture : site copié');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Droits (aucune route nouvelle ; GET /api/factures inchangée)
    // -------------------------------------------------------------------------------------------------------------------
    // L'assistante technique lit, comme l'administration, le rappel de son brouillon hors affaire et le signal de son
    // brouillon d'échéance (périmètre du poste, AT-3 ; les deux assistantes partagent le poste) ; le brouillon de
    // l'administration n'est pas dans sa liste ; les sept autres types reçoivent 403, une clé d'intégration et un appel sans
    // session 401, sans rien écrire. Écarte un rappel ou un signal réservé à l'administration, et une liste ouverte aux clés.
    test('droits : l’assistante technique lit le rappel et le signal de ses brouillons comme l’administration ; autres types 403, clé d’intégration et sans session 401, sans écriture', async () => {
      const horsAffaireAt = await o.brouillon({ client: c.part.client, auth: b.par('AT') });
      const echeanceAt = (await echeance(c.part.client, { type: 'MAINTENANCE', auth: b.par('AT') })).facture;
      const attendus = { [horsAffaireAt.id]: SIGNAL_LIEU.HORS_AFFAIRE, [echeanceAt.id]: SIGNAL_LIEU.ECHEANCE_SANS_CONTRAT_MAINTENANCE };
      for (const code of [...ASSISTANTES, 'SA']) assert.deepEqual(await signaux(Object.keys(attendus), code), attendus, `lus par ${code}`);
      const sa = await o.brouillon({ client: c.part.client });
      const listeAt = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par('AT')), 200, 'liste de l’assistante');
      assert.ok(!listeAt.some((f) => f.id === sa.id), 'brouillon de l’administration hors du périmètre du poste');
      for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler('get', '/factures', undefined, b.par(code)), 403, REFUS.garde, `liste, ${code}`);
      const cle = await o.cleIntegration();
      await b.refuse(() => b.appeler('get', '/factures', undefined, b.entete(cle.apiKey)), 401, REFUS.session, 'liste, clé d’intégration');
      await b.refuse(() => b.appeler('get', '/factures', undefined, null), 401, REFUS.authentification, 'liste, sans session');
    });
  });
}

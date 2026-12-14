// Lot FE-2d-2 : identité (cadrage FE-2d-2 v2 du 14-12-2026, contrôlé ; § 2.2, § 2.4, § 4 critères 2, 3 et 5, § 5 choix par
// défaut 1, 2 et 6, § 8 N4 et N5). Les critères 1 et 4 (SIREN selon le type de client, contrôles de l'IBAN, du BIC et de la
// TVA) sont prouvés par identite-fiscale-clients.test.mjs et identite-fiscale-societe.test.mjs, qui portaient l'ancienne règle.
//
// Décisions appliquées :
//  - FE-1 Q3 A (réponses de Nelson du 13-12-2026, section 4 « FE-1 », lecture retenue) : « Garde-fou à la lettre, plus un refus
//    à l'émission quand le préfixe diffère de celui des pièces déjà numérotées dans l'année de la facture » ; extension aux
//    avoirs : « 2. A » (« Précisions », 13-12-2026), option A du complément du 06-12-2026 : « la règle A vaut pour les factures et
//    pour les avoirs ». Une pièce compte pour l'année de son numéro (sous-question, A, choix par défaut, à confirmer).
//  - FE-2a-2 Q1 A (« je valide tous les A », 13-12-2026 ; lecture retenue) : « un signal de cohérence entre le type de client et
//    le pays (par exemple un client « B2B France » facturé en Belgique), ajouté plus tard (FE-2d) ».
//
// Choix par défaut, à confirmer, éprouvés tels quels (cadrage, § 5) : 1 (pièces comparées : même type, même année, numéro non nul,
// annulées comprises ; une séquence entamée sans pièce ne compte pas) ; 2 (textes des deux refus ; refus placé en dernier, après
// les refus d'émission existants : l'identité du client passe avant) ; 6 (signal limité aux trois types « B2B », la France
// s'entendant du seul code FR ; texte du signal) ; N5 (libellés français du type et du pays dans le signal).
//
// Ce sont des tests de numérotation (règle 2 de la méthode) : chaque refus est prouvé sans aucune écriture (statut, message exact,
// empreinte de toute la base : ni numéro consommé, ni séquence, ni copie de l'identité de l'émetteur, ni journal), et chaque
// numéro admis est relu en base.
//
// Horloge : les scénarios de l'émission figent l'horloge du processus (`mock.timers`, `Date` seulement), comme
// prefixes-numerotation.test.mjs, à des instants passés, dans des années vierges de la base du fichier, parcourues dans l'ordre
// croissant (chronologie de la numérotation) : R-6 et R-5 (préfixe changé en janvier), R-4 (préfixe à chiffres et tiret), R-3
// (préfixe qui finit par une année et un tiret), R-2 et R-1 (pièces comparées). Les avoirs et le signal tournent ensuite, à
// l'heure réelle : l'année d'un avoir est le jour civil de son émission, au fuseau de la société (cadrage, § 2.2, « Inchangés »).
//
// Fichier propre au lot, avec sa base jetable (banc de aides/facture-echeance.mjs, copie du modèle migré) ; sans
// TEST_DATABASE_URL, la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite. Les fonctions pures (liste des États
// membres, signal, libellés des types, SIREN exigé) sont appelées depuis le serveur compilé, sans base.
import assert from 'node:assert/strict';
import test, { before, describe, mock } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, fr } from './aides/facture-echeance.mjs';

const TITRE = 'Lot FE-2d-2 : un seul préfixe par année pour les factures et les avoirs (Q3 A), signal du type de client et du pays (FE-2a-2 Q1 A)';
const TITRE_PUR = 'Lot FE-2d-2 : États membres, signal du type de client et du pays, libellés des types, SIREN exigé (fonctions du serveur compilé)';

// Refus de numérotation (cadrage, § 2.2, « Messages », choix par défaut 2, à confirmer), apostrophe typographique.
const refusFacture = (annee, ancien, nouveau) => `Numérotation refusée : les factures de ${annee} portent le préfixe « ${ancien} », différent du préfixe de facture en vigueur, « ${nouveau} » (un seul préfixe par année). Datez la facture dans l’année en cours : la date d’un brouillon ne se modifie que sur une facture d’échéance ; pour une autre facture, créez un nouveau brouillon daté de l’année en cours. Une facture au temps passé, unique, n’admet pas de second brouillon : tant qu’aucune facture de l’année en cours n’est numérotée, le super administrateur peut rétablir le préfixe « ${ancien} » le temps d’émettre ce brouillon, puis remettre « ${nouveau} ».`;
const refusAvoir = (annee, ancien, nouveau) => `Numérotation refusée : les avoirs de ${annee} portent le préfixe « ${ancien} », différent du préfixe d’avoir en vigueur, « ${nouveau} » (un seul préfixe par année). Le préfixe d’avoir ne pouvant plus changer en ${annee}, aucun avoir ne sera numéroté avant le 01-01-${annee + 1} : prévenez le super administrateur.`;
// Signal (cadrage, § 2.4, et N5 : libellés français du type et du pays).
const signal = (type, pays) => `Type de client « ${type} » et pays du site de facturation « ${pays} » incohérents : vérifiez la fiche client avant d’émettre.`;
// Refus d'identité du client, existant (documents/identiteClient.ts), libellé du SIREN de FE-2d-2 (cadrage, § 2.1).
const REFUS_SIREN_CLIENT = 'Identité du client incomplète : renseignez SIREN (exigé pour un client « B2B France » ou « Entité publique ») sur la fiche client avant d’émettre une facture.';

// Les 27 États membres de l'Union au 14-12-2026, en codes ISO 3166-1 alpha-2 (la Grèce sous GR, et non EL, son préfixe de TVA ;
// ni XI, ni GB). Liste écrite ici, indépendamment du code, qui la dérive de PREFIXES_TVA_INTRACOMMUNAUTAIRE (N4).
const UE = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'];
const TYPES = ['B2B_FRANCE', 'B2B_UE', 'B2B_HORS_UE', 'PARTICULIER', 'ENTITE_PUBLIQUE', 'ASSOCIATION'];
const LIBELLES = { B2B_FRANCE: 'B2B France', B2B_UE: 'B2B UE', B2B_HORS_UE: 'B2B hors UE', PARTICULIER: 'Particulier', ENTITE_PUBLIQUE: 'Entité publique', ASSOCIATION: 'Association' };
// Règle du signal (cadrage, § 2.4), écrite ici comme oracle indépendant : « B2B France » hors FR ; « B2B UE » en FR ou hors de
// l'Union ; « B2B hors UE » dans l'Union, FR compris ; aucun signal pour les trois autres types.
const incoherent = (type, code) => {
  if (type === 'B2B_FRANCE') return code !== 'FR';
  if (type === 'B2B_UE') return code === 'FR' || !UE.includes(code);
  if (type === 'B2B_HORS_UE') return UE.includes(code);
  return false;
};

// Année réelle au fuseau de la société (Europe/Paris), lue avant toute horloge figée.
const anneeReelleParis = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric' }).format(new Date()));
const numero = (prefixe, annee, rang) => `${prefixe}${annee}-${String(rang).padStart(4, '0')}`;

// ---------------------------------------------------------------------------------------------------------------------------
// Fonctions pures (sans base)
// ---------------------------------------------------------------------------------------------------------------------------
describe(TITRE_PUR, () => {
  let pays; let enTete; let metier; let fiscal;
  before(async () => {
    pays = await import('../dist/src/domaines/clients/pays.js');
    enTete = await import('../dist/src/domaines/factures/enTete.js');
    metier = await import('../dist/src/domaines/clients/metier.js');
    fiscal = await import('../dist/src/domaines/administration/identiteFiscale.js');
  });

  // N4 : « ETATS_MEMBRES_UE est dérivée de PREFIXES_TVA_INTRACOMMUNAUTAIRE (EL → GR, XI retiré), sans seconde liste ». Écarte la
  // Grèce sous EL (code de TVA, absent d'ISO 3166-1 : un site grec en GR serait pris pour un pays tiers), XI gardé (Irlande du
  // Nord, code réservé), GB ou un 28e État, et une liste qui divergerait des préfixes de TVA.
  test('les États membres sont les 27 codes ISO 3166-1 de l’Union, la Grèce sous GR, sans XI, dérivés des préfixes de TVA', () => {
    assert.deepEqual([...pays.ETATS_MEMBRES_UE].sort(), UE);
    assert.equal(new Set(pays.ETATS_MEMBRES_UE).size, 27);
    for (const code of pays.ETATS_MEMBRES_UE) assert.ok(pays.libellePays(code), `${code} : code de la liste des pays`);
    const derives = fiscal.PREFIXES_TVA_INTRACOMMUNAUTAIRE.filter((p) => p !== 'XI').map((p) => (p === 'EL' ? 'GR' : p)).sort();
    assert.deepEqual([...pays.ETATS_MEMBRES_UE].sort(), derives);
    for (const absent of ['EL', 'XI', 'GB', 'CH', 'NO', 'MC', 'RE']) assert.ok(!pays.ETATS_MEMBRES_UE.includes(absent), absent);
  });

  // N5 : « table LIBELLES_TYPE_CLIENT côté serveur (clients/metier.ts) ». Écarte un code brut dans le signal, un libellé qui
  // diffère de l'écran (client/tests/identiteClient.test.ts compare la copie de l'écran) ou du refus du type (REFUS_TYPE_CLIENT).
  test('les six types de client ont leur libellé français, ceux du refus du type', () => {
    assert.deepEqual({ ...metier.LIBELLES_TYPE_CLIENT }, LIBELLES);
    assert.deepEqual(Object.keys(metier.LIBELLES_TYPE_CLIENT).sort(), [...metier.TYPES_CLIENT].sort());
    const libelles = TYPES.map((t) => LIBELLES[t]);
    assert.equal(metier.REFUS_TYPE_CLIENT, `Type de client inconnu : choisissez ${libelles.slice(0, -1).join(', ')} ou ${libelles.at(-1)}.`);
  });

  // Q1 A : « SIREN exigé pour « B2B France » et « Entité publique », interdit pour « Particulier », facultatif pour les autres
  // types » ; cadrage, § 2.1 : « champsIdentiteClientManquants n'exige le SIREN que pour ces deux types ; nouveau libellé
  // LIBELLE_SIREN_CLIENT_MANQUANT ». Écarte la règle C (tout type sauf particulier), la réponse B (Association exigée), l'Entité
  // publique oubliée, un type inconnu tenu pour exigé, l'ancien libellé, et une fonction de l'émission qui n'appliquerait pas
  // sirenExige (le nom et l'adresse restent exigés de tous).
  test('le SIREN n’est exigé que pour « B2B France » et « Entité publique », par sirenExige comme par l’identité minimale de l’émission et de la signature', async () => {
    assert.deepEqual([...metier.TYPES_CLIENT_SIREN_EXIGE], ['B2B_FRANCE', 'ENTITE_PUBLIQUE']);
    for (const type of TYPES) assert.equal(metier.sirenExige(type), ['B2B_FRANCE', 'ENTITE_PUBLIQUE'].includes(type), type);
    for (const autre of ['', 'b2b_france', 'INCONNU', null, undefined]) assert.equal(metier.sirenExige(autre), false, String(autre));
    const identite = await import('../dist/src/domaines/documents/identiteClient.js');
    const LIBELLE = 'SIREN (exigé pour un client « B2B France » ou « Entité publique »)';
    assert.equal(identite.LIBELLE_SIREN_CLIENT_MANQUANT, LIBELLE);
    const site = { adresse: '1 rue A', codePostal: '14000', ville: 'Caen' };
    for (const typeClient of TYPES) {
      const attendu = ['B2B_FRANCE', 'ENTITE_PUBLIQUE'].includes(typeClient) ? [LIBELLE] : [];
      assert.deepEqual(identite.champsIdentiteClientManquants({ raisonSociale: 'TEST', siren: null, typeClient }, site), attendu, `${typeClient} sans SIREN`);
      assert.deepEqual(identite.champsIdentiteClientManquants({ raisonSociale: 'TEST', siren: '845845845', typeClient }, site), [], `${typeClient} avec SIREN`);
      const nom = typeClient === 'PARTICULIER' ? 'nom complet' : 'raison sociale';
      assert.deepEqual(identite.champsIdentiteClientManquants({ raisonSociale: ' ', siren: null, typeClient }, null), [nom, 'adresse de facturation', ...attendu], `${typeClient} vide`);
    }
  });

  // § 2.4 et choix 6 : chaque type face à chacun des 249 codes de la liste. Lectures écartées : la France prise au sens large
  // (outre-mer, Monaco : signal attendu pour un « B2B France ») ; FR hors de l'Union pour « B2B hors UE » (signal attendu en FR) ;
  // FR admis pour « B2B UE » (signal attendu) ; un signal pour un particulier, une entité publique ou une association ; le code
  // brut ou le libellé anglais dans le texte ; un signal sans site de facturation.
  test('signalTypePays : texte pour chaque couple incohérent des trois types « B2B », nul pour les autres types, sans site, ou pour un type inconnu', () => {
    let signales = 0;
    for (const type of TYPES) {
      for (const [code, libelle] of pays.PAYS_ISO_3166) {
        const obtenu = enTete.signalTypePays(type, code);
        const attendu = incoherent(type, code) ? signal(LIBELLES[type], libelle) : null;
        assert.equal(obtenu, attendu, `${type}, ${code}`);
        if (attendu) signales += 1;
      }
      for (const sansSite of [null, undefined, '']) assert.equal(enTete.signalTypePays(type, sansSite), null, `${type} sans site`);
    }
    // 248 codes hors FR, 222 hors de l'Union plus FR, 27 dans l'Union : témoin du dénombrement.
    assert.equal(signales, 248 + (249 - 27 + 1) + 27);
    // Libellés français écrits ici (et non tirés de la liste du code) : quelques couples du cadrage.
    assert.equal(enTete.signalTypePays('B2B_FRANCE', 'BE'), 'Type de client « B2B France » et pays du site de facturation « Belgique » incohérents : vérifiez la fiche client avant d’émettre.');
    assert.equal(enTete.signalTypePays('B2B_UE', 'FR'), signal('B2B UE', 'France'));
    assert.equal(enTete.signalTypePays('B2B_UE', 'CH'), signal('B2B UE', 'Suisse'));
    assert.equal(enTete.signalTypePays('B2B_HORS_UE', 'DE'), signal('B2B hors UE', 'Allemagne'));
    assert.equal(enTete.signalTypePays('B2B_FRANCE', 'RE'), signal('B2B France', 'La Réunion'));
    assert.equal(enTete.signalTypePays('B2B_HORS_UE', 'GR'), signal('B2B hors UE', 'Grèce'));
    assert.equal(enTete.signalTypePays('B2B_UE', 'GR'), null);
    assert.equal(enTete.signalTypePays('B2B_HORS_UE', 'GB'), null);
    for (const inconnu of ['INCONNU', '', null]) assert.equal(enTete.signalTypePays(inconnu, 'BE'), null, String(inconnu));
  });
});

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2d2_ident');
    const R = anneeReelleParis();

    // --- Horloge ---
    const sousHorloge = async (instantIso, corps) => {
      mock.timers.enable({ apis: ['Date'], now: Date.parse(instantIso) });
      try { return await corps(); } finally { mock.timers.reset(); }
    };

    // --- Société et pièces ---
    // Préfixes posés directement en SQL, sans journal ni garde-fou : préparation d'un scénario (modèle : `remettre` de
    // prefixes-numerotation.test.mjs). Hors de ce fichier, seule la manœuvre du fuseau du 31 décembre y mène pour un avoir
    // (cadrage, § 2.2, PARAMETRAGE-CIBLE.md:222) ; les contraintes de la base s'appliquent à cette écriture.
    const prefixes = async (prefixeFacture, prefixeAvoir = null) => {
      const n = await b.prisma.$executeRaw`UPDATE "CompanySettings" SET "prefixeFacture" = ${prefixeFacture}, "prefixeAvoir" = ${prefixeAvoir} WHERE "id" = 'singleton'`;
      assert.equal(n, 1, 'la ligne de la société existe');
    };
    const brouillon = (dateFr, { client = b.client, auth = b.par('SA') } = {}) => b.ok(b.appeler('post', '/factures', {
      clientId: client.id, dateEmission: dateFr, dateEcheance: dateFr, origine: 'HORS_AFFAIRE', motifHorsAffaire: `TEST FE-2d-2 numérotation ${b.suffixe()}`,
      lignes: [{ designation: 'TEST FE-2d-2 maintenance', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
    }, auth), 201);
    const emise = async (id, auth = b.par('SA')) => {
      const facture = await b.ok(b.emettre(id, auth));
      assert.equal(facture.statut, 'EMISE', JSON.stringify(facture));
      return facture;
    };
    const emettreLe = async (dateFr, options) => emise((await brouillon(dateFr, options)).id, options?.auth);
    const avoirPartiel = (factureId, auth = b.par('SA')) => b.avoirPartiel(factureId, [{ designation: 'TEST FE-2d-2 avoir partiel', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }], auth);
    // Numéros d'un type et d'une année, relus en base (annulées comprises).
    const numeros = async (type, annee) => (await b.sql.query('SELECT "numero" FROM "Facture" WHERE "type" = $1 AND "annee" = $2 AND "numero" IS NOT NULL ORDER BY "numero"', [type, annee])).rows.map((r) => r.numero);
    const sequenceAvoir = async (annee) => (await b.sql.query('SELECT "dernierNumero" FROM "SequenceAvoir" WHERE "annee" = $1', [annee])).rows[0]?.dernierNumero ?? 0;
    const sequenceFactureExiste = async (annee) => (await b.sql.query('SELECT 1 FROM "SequenceFacture" WHERE "annee" = $1', [annee])).rowCount > 0;
    const etat = async (id) => (await b.sql.query('SELECT "statut", "numero", "annee" FROM "Facture" WHERE "id" = $1', [id])).rows[0];
    // Client « B2B France » sans SIREN (permis sur la fiche, refusé à l'émission) avec son site de facturation.
    const clientSansSiren = async () => {
      const client = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST FE-2d-2 sans SIREN ${b.suffixe()}` }), 201);
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Facturation FE-2d-2', adresse: '2 rue des Préfixes', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      return client;
    };

    // -----------------------------------------------------------------------------------------------------------------------
    // Q3 A, factures (critère 2)
    // -----------------------------------------------------------------------------------------------------------------------

    // Critère 2 : « préfixe changé en janvier (année N+1 sans pièce), brouillon daté de décembre N alors que des factures N
    // portent l'ancien préfixe : 409, brouillon intact, séquence N inchangée ; même brouillon redaté en N+1 : émis avec le
    // nouveau préfixe ; témoin sans changement de préfixe : émis ». N = R-6. Chaque étape écarte une lecture :
    //  - témoin (brouillon de décembre émis en janvier avant le changement) : un refus fondé sur l'année du jour (N+1) et non sur
    //    celle de la facture ; il prouve aussi que l'émission d'un brouillon de décembre en janvier n'est pas refusée en soi ;
    //  - préfixe changé en janvier : admis par le garde-fou, inchangé (aucune pièce numérotée en N+1 : le témoin compte pour N) ;
    //  - brouillon de décembre après le changement : la réponse B de Q3, livrée par FE-1b (émis sous QB, deux préfixes en N) ;
    //    refus sans écriture pour chaque compte de l'administration (aucun numéro, séquence N à 2, pas de séquence N+1) ;
    //  - ordre des refus (choix 2) : un brouillon dont le client n'a pas de SIREN reçoit le refus d'identité, et non celui de la
    //    numérotation, placé en dernier ;
    //  - même brouillon redaté en N+1 : un refus qui porterait sur toute pièce d'une autre année, ou sur le seul fait d'un
    //    préfixe changé dans l'année du jour. La date d'un brouillon hors échéance ne se change pas par l'API
    //    (routesBrouillon.ts, REFUS_DATES_HORS_ECHEANCE) : elle est posée en SQL, l'émission relisant la date de la ligne.
    test('Q3 A : un brouillon de décembre émis en janvier après un changement du préfixe de facture est refusé en 409, sans rien écrire ; redaté de l’année en cours, il prend le nouveau préfixe ; sans changement de préfixe, il est émis', async () => {
      const N = R - 6;
      await prefixes('QA');
      const premiere = await sousHorloge(`${N}-12-15T10:00:00.000Z`, () => emettreLe(`15-12-${N}`));
      assert.deepEqual([premiere.numero, premiere.annee], [numero('QA', N, 1), N]);
      const [projet, temoin, sansSiren, deLAssistante] = await sousHorloge(`${N}-12-31T10:00:00.000Z`, async () => [
        await brouillon(`31-12-${N}`), await brouillon(`31-12-${N}`), await brouillon(`31-12-${N}`, { client: await clientSansSiren() }),
        await brouillon(`31-12-${N}`, { auth: b.par('AT') }),
      ]);
      await sousHorloge(`${N + 1}-01-05T10:00:00.000Z`, async () => {
        const t = await emise(temoin.id);
        assert.deepEqual([t.numero, t.annee], [numero('QA', N, 2), N], 'témoin : émis sous le préfixe de l’année, sans changement');
        await b.ok(b.appeler('put', '/company', { prefixeFacture: 'QB' }));
        assert.equal((await b.prisma.companySettings.findUniqueOrThrow({ where: { id: 'singleton' } })).prefixeFacture, 'QB', 'garde-fou à la lettre : aucune pièce de N+1');
        for (const code of ADMINISTRATION) {
          await b.refuse(() => b.emettre(projet.id, b.par(code)), 409, refusFacture(N, 'QA', 'QB'), `brouillon de décembre, ${code}`);
        }
        // Audit des droits de FE-2d-2 (T) : l'assistante technique reçoit le même refus sur le brouillon de son poste ; le
        // brouillon de l'administration lui répond 404, avant la numérotation, sans citer de préfixe (AT-3) ; les autres types de
        // compte reçoivent le refus de la garde.
        for (const code of ASSISTANTES) {
          await b.refuse(() => b.emettre(deLAssistante.id, b.par(code)), 409, refusFacture(N, 'QA', 'QB'), `brouillon de décembre de l’assistante, ${code}`);
          await b.refuse(() => b.emettre(projet.id, b.par(code)), 404, REFUS.factureIntrouvable, `brouillon de l’administration, ${code}`);
        }
        for (const code of AUTRES_TYPES) await b.refuse(() => b.emettre(deLAssistante.id, b.par(code)), 403, REFUS.garde, `brouillon de décembre, ${code}`);
        assert.deepEqual(await etat(deLAssistante.id), { statut: 'BROUILLON', numero: null, annee: null }, 'brouillon de l’assistante intact');
        assert.deepEqual(await etat(projet.id), { statut: 'BROUILLON', numero: null, annee: null }, 'brouillon intact');
        assert.equal(await b.sequence(N), 2, 'séquence de N inchangée');
        assert.equal(await sequenceFactureExiste(N + 1), false, 'aucune séquence ouverte pour N+1');
        await b.refuse(() => b.emettre(sansSiren.id), 409, REFUS_SIREN_CLIENT, 'identité incomplète : refus d’identité avant celui de la numérotation');
        await b.sql.query('UPDATE "Facture" SET "dateEmission" = $2, "dateEcheance" = $2 WHERE "id" = $1 AND "statut" = \'BROUILLON\'', [projet.id, `${N + 1}-01-05T00:00:00.000Z`]);
        const redatee = await emise(projet.id);
        assert.deepEqual([redatee.numero, redatee.annee], [numero('QB', N + 1, 1), N + 1], 'redaté en N+1 : nouveau préfixe, séquence de N+1');
      });
      assert.deepEqual(await numeros('FACTURE', N), [numero('QA', N, 1), numero('QA', N, 2)], 'un seul préfixe en N');
      assert.deepEqual(await numeros('FACTURE', N + 1), [numero('QB', N + 1, 1)], 'un seul préfixe en N+1');
    });

    // Choix par défaut 2 du cadrage, à confirmer : « refus de numérotation placé en dernier, juste avant le numéro, après les refus
    // d'émission de FE-2d-1 ». Le test précédent n'éprouve que l'identité du client ; ici, la date de la prestation d'un
    // particulier (FE-2c-1b, exigerDatePrestation), qui précède aussi le numéro. Fin de R-5 puis janvier R-4 (aucune pièce de R-4
    // avant le test suivant : le préfixe de facture change). Lecture écartée : le refus de numérotation avancé avant la date de
    // la prestation (le brouillon recevrait le refus de numérotation alors qu'il lui manque d'abord sa date). La date renseignée,
    // le même brouillon reçoit le refus de numérotation, sans rien écrire.
    test('choix par défaut 2 : le refus de la date de la prestation d’un particulier passe avant le refus de numérotation, placé en dernier', async () => {
      const N = R - 5;
      const REFUS_DATE = 'La facture d’un client particulier doit porter la date de la prestation : renseignez-la sur le brouillon avant de l’émettre.';
      const avant = await b.sequence(N);
      const prefixeAvant = (await b.prisma.companySettings.findUniqueOrThrow({ where: { id: 'singleton' } })).prefixeFacture;
      const projet = await sousHorloge(`${N}-12-30T10:00:00.000Z`, async () => {
        const client = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST FE-2d-2 particulier ${b.suffixe()}`, typeClient: 'PARTICULIER' }), 201);
        await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Domicile FE-2d-2', adresse: '3 rue des Dates', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
        const brouillonParticulier = await brouillon(`30-12-${N}`, { client });
        const { datePrestation } = await b.prisma.facture.findUniqueOrThrow({ where: { id: brouillonParticulier.id }, select: { datePrestation: true } });
        assert.equal(datePrestation, null, 'brouillon hors affaire sans date de la prestation');
        return brouillonParticulier;
      });
      await sousHorloge(`${N + 1}-01-05T10:00:00.000Z`, async () => {
        await b.ok(b.appeler('put', '/company', { prefixeFacture: 'QC' }));
        await b.refuse(() => b.emettre(projet.id), 409, REFUS_DATE, 'date de la prestation avant la numérotation');
        await b.ok(b.appeler('patch', `/factures/${projet.id}/brouillon`, { datePrestation: `30-12-${N}` }));
        await b.refuse(() => b.emettre(projet.id), 409, refusFacture(N, prefixeAvant, 'QC'), 'date renseignée : refus de numérotation');
        assert.deepEqual(await etat(projet.id), { statut: 'BROUILLON', numero: null, annee: null }, 'brouillon intact');
        assert.equal(await b.sequence(N), avant, 'séquence de N inchangée');
      });
    });

    // Cadrage, § 2.2, point 1 : « le préfixe d'un numéro est tout ce qui précède les 4 chiffres de l'année et le dernier tiret
    // [...] exacte même pour un préfixe qui contient des chiffres ou des tirets » ; critère 2 : « Préfixe contenant des chiffres
    // et un tiret (F2026-1) : extraction exacte ». Année Y = R-4, numéros F2026-1Y-0001 (« F2026-1 » suivi de l'année). Lectures
    // écartées :
    //  - préfixe lu jusqu'au premier groupe de quatre chiffres suivi d'un tiret (« F ») ou aux seules lettres (« F ») : la
    //    deuxième facture sous « F2026-1 » serait refusée ;
    //  - comparaison par préfixe de texte (le numéro commence-t-il par le préfixe en vigueur ?) : « F2026 » et « F2026-12 »,
    //    préfixes de « F2026-1Y-… » au sens du texte, seraient admis ; ils sont refusés, le message nommant les deux préfixes ;
    //  - préfixe rétabli : le même brouillon est alors émis, à la suite de la séquence.
    test('Q3 A : le préfixe d’un numéro est extrait exactement, même avec des chiffres et un tiret : « F2026-1 » continue sa séquence, « F2026 » et « F2026-12 » sont refusés', async () => {
      const Y = R - 4;
      await prefixes('F2026-1');
      await sousHorloge(`${Y}-03-10T10:00:00.000Z`, async () => {
        const f1 = await emettreLe(`10-03-${Y}`);
        const f2 = await emettreLe(`10-03-${Y}`);
        assert.deepEqual([f1.numero, f2.numero], [`F2026-1${Y}-0001`, `F2026-1${Y}-0002`]);
        const projet = await brouillon(`10-03-${Y}`);
        for (const nouveau of ['F2026', 'F2026-12', 'F']) {
          await prefixes(nouveau);
          await b.refuse(() => b.emettre(projet.id), 409, refusFacture(Y, 'F2026-1', nouveau), `préfixe ${nouveau}`);
        }
        assert.equal(await b.sequence(Y), 2);
        await prefixes('F2026-1');
        assert.equal((await emise(projet.id)).numero, `F2026-1${Y}-0003`);
      });
      assert.deepEqual(await numeros('FACTURE', Y), [1, 2, 3].map((n) => `F2026-1${Y}-000${n}`));
    });

    // Même règle d'extraction, autre sens : un préfixe qui finit par quatre chiffres et un tiret (« F<Y>- », admis par la saisie,
    // A-Z 0-9 -). Numéro F<Y>-<Y>-0001 ; le préfixe « F » en vigueur donnerait F<Y>-0002. Écarte une comparaison du numéro au
    // motif « préfixe en vigueur + année + tiret + suite quelconque » (F<Y>-% couvre F<Y>-<Y>-0001) : refus attendu, ancien
    // préfixe nommé « F<Y>- ». Année Y = R-3.
    test('Q3 A : un préfixe qui finit par une année et un tiret n’est pas confondu avec le préfixe « F » suivi de l’année', async () => {
      const Y = R - 3;
      await prefixes(`F${Y}-`);
      await sousHorloge(`${Y}-03-10T10:00:00.000Z`, async () => {
        assert.equal((await emettreLe(`10-03-${Y}`)).numero, `F${Y}-${Y}-0001`);
        const projet = await brouillon(`10-03-${Y}`);
        await prefixes('F');
        await b.refuse(() => b.emettre(projet.id), 409, refusFacture(Y, `F${Y}-`, 'F'), 'préfixe F après F<Y>-');
        await prefixes(null);
        await b.refuse(() => b.emettre(projet.id), 409, refusFacture(Y, `F${Y}-`, 'F'), 'préfixe vide, valeur effective F');
      });
      assert.deepEqual(await numeros('FACTURE', Y), [`F${Y}-${Y}-0001`]);
    });

    // Choix par défaut 1, à confirmer : « Pièces comparées pour Q3 : même type, même année, numéro non nul, annulées comprises ;
    // une séquence entamée sans pièce ne compte pas. » Année R-2, puis R-1. Lectures écartées :
    //  - pièces émises seules (statut EMISE ou REGLEE) : la seule facture de l'année, annulée, ne compterait plus ;
    //  - tous types confondus : l'avoir de l'année, sous « VA », ferait refuser une facture sous « PA » ; et, dans l'autre sens,
    //    la facture sous « PA » ferait refuser un avoir sous « VA » ;
    //  - préfixe d'avoir lu pour une facture (ou l'inverse) ;
    //  - séquence entamée tenue pour une pièce : en R-1, une séquence de factures à 5 sans pièce ne fait pas refuser « PC » ;
    //  - toutes années confondues : les factures de R-2 sous « PA » ne font pas refuser « PC » en R-1.
    test('choix par défaut, à confirmer : les pièces comparées sont du même type et de la même année, numérotées, annulées comprises ; une séquence entamée sans pièce ne compte pas', async () => {
      const Y = R - 2;
      await prefixes('PA', 'VA');
      await sousHorloge(`${Y}-03-10T10:00:00.000Z`, async () => {
        const annulee = await emettreLe(`10-03-${Y}`);
        const total = await b.ok(b.avoirTotal(annulee.id));
        assert.deepEqual([total.avoir.numero, (await etat(annulee.id)).statut], [numero('VA', Y, 1), 'ANNULEE']);
        // La seule facture de Y est annulée : elle compte.
        const projet = await brouillon(`10-03-${Y}`);
        await prefixes('PB', 'VA');
        await b.refuse(() => b.emettre(projet.id), 409, refusFacture(Y, 'PA', 'PB'), 'facture annulée sous un autre préfixe');
        // Même type seulement : un préfixe d'avoir changé ne gêne pas la facture ; la facture ne gêne pas l'avoir.
        await prefixes('PA', 'VB');
        const f = await emise(projet.id);
        assert.equal(f.numero, numero('PA', Y, 2), 'préfixe d’avoir changé : la facture est numérotée');
        await b.refuse(() => b.avoirTotal(f.id), 409, refusAvoir(Y, 'VA', 'VB'), 'avoir sous un autre préfixe que l’avoir de l’année');
        await prefixes('PA', 'VA');
        assert.equal((await b.ok(b.avoirTotal(f.id))).avoir.numero, numero('VA', Y, 2), 'préfixe d’avoir rétabli : l’avoir est numéroté');
      });
      const Y1 = R - 1;
      await b.sql.query('INSERT INTO "SequenceFacture" ("annee", "dernierNumero") VALUES ($1, 5)', [Y1]);
      await prefixes('PC', 'VA');
      await sousHorloge(`${Y1}-03-10T10:00:00.000Z`, async () => {
        const f = await emettreLe(`10-03-${Y1}`);
        assert.deepEqual([f.numero, f.annee], [numero('PC', Y1, 6), Y1], 'séquence entamée sans pièce, factures de l’année précédente sous un autre préfixe : admis');
      });
      assert.deepEqual(await numeros('FACTURE', Y), [numero('PA', Y, 1), numero('PA', Y, 2)]);
      assert.deepEqual(await numeros('AVOIR', Y), [numero('VA', Y, 1), numero('VA', Y, 2)]);
    });

    // -----------------------------------------------------------------------------------------------------------------------
    // Q3 A, avoirs (critère 3), à l'heure réelle
    // -----------------------------------------------------------------------------------------------------------------------

    // Critère 3 : « pièces de l'année sous un autre préfixe (posées en SQL) : annulation et avoir partiel refusés en 409, facture
    // inchangée, aucun avoir, séquence d'avoirs inchangée ; témoin : avoir numéroté ». Le préfixe d'avoir de l'année réelle est
    // changé en SQL après un premier avoir (le garde-fou refuserait ce changement par l'API : prefixes-numerotation.test.mjs).
    // Les deux routes, pour chaque compte de l'administration, et pour l'assistante technique sur la facture de son poste. Écarte
    // la règle A limitée aux factures (réponse B de la précision du 13-12-2026), un contrôle sur une seule des deux routes, un
    // refus qui laisserait la facture annulée sans avoir, ou consommerait un numéro d'avoir.
    test('Q3 A : sous un préfixe d’avoir différent de celui des avoirs de l’année, l’annulation et l’avoir partiel sont refusés en 409, sans rien écrire ; le préfixe rétabli, les avoirs sont numérotés', async () => {
      const annee = Number(b.jour.slice(0, 4));
      await prefixes('FX', 'AX');
      const premiere = await emettreLe(fr(b.jour));
      const facture = await emettreLe(fr(b.jour));
      const autre = await emettreLe(fr(b.jour));
      const deLAssistante = await emettreLe(fr(b.jour), { auth: b.par('AT') });
      const temoin = await b.ok(b.avoirTotal(premiere.id));
      assert.equal(temoin.avoir.numero, numero('AX', annee, 1), 'témoin : avoir numéroté sous le préfixe de l’année');
      await prefixes('FX', 'AY');
      const message = refusAvoir(annee, 'AX', 'AY');
      for (const code of ADMINISTRATION) {
        await b.refuse(() => b.avoirTotal(facture.id, b.par(code)), 409, message, `annulation, ${code}`);
        await b.refuse(() => avoirPartiel(facture.id, b.par(code)), 409, message, `avoir partiel, ${code}`);
      }
      for (const code of ASSISTANTES) {
        await b.refuse(() => b.avoirTotal(deLAssistante.id, b.par(code)), 409, message, `annulation, ${code}`);
        await b.refuse(() => avoirPartiel(deLAssistante.id, b.par(code)), 409, message, `avoir partiel, ${code}`);
      }
      assert.deepEqual(await etat(facture.id), { statut: 'EMISE', numero: facture.numero, annee }, 'facture émise et non annulée');
      assert.equal(await sequenceAvoir(annee), 1, 'séquence d’avoirs inchangée');
      // Les autres types ne gèrent pas les factures : 403, avant toute numérotation (droits inchangés).
      for (const code of AUTRES_TYPES) await b.refuse(() => b.avoirTotal(facture.id, b.par(code)), 403, REFUS.garde, `annulation, ${code}`);
      await prefixes('FX', 'AX');
      assert.equal((await b.ok(b.avoirTotal(facture.id))).avoir.numero, numero('AX', annee, 2));
      const partiel = await b.ok(avoirPartiel(autre.id), 201);
      assert.equal(partiel.numero, numero('AX', annee, 3));
      assert.deepEqual(await numeros('AVOIR', annee), [1, 2, 3].map((n) => numero('AX', annee, n)), 'un seul préfixe d’avoir dans l’année');
    });

    // -----------------------------------------------------------------------------------------------------------------------
    // Signal du type de client et du pays (critère 5), à l'heure réelle
    // -----------------------------------------------------------------------------------------------------------------------
    // Signal de chaque pièce `ids`, lu par `code` dans la liste complète et dans la liste paginée (toutes les pages), sans
    // écriture : le champ figure sur chaque pièce des deux listes, texte ou nul, et vaut la même chose dans les deux (modèle :
    // `signaux` de en-tete-facture.test.mjs, pour signalLieuTravaux).
    const signaux = async (ids, code = 'SA') => {
      const complete = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par(code)), 200, `liste complète, ${code}`);
      const paginee = [];
      for (let page = 1; ; page += 1) {
        const lue = await b.sansEcriture(() => b.appeler('get', `/factures?page=${page}&pageSize=100`, undefined, b.par(code)), 200, `liste paginée, page ${page}, ${code}`);
        paginee.push(...lue.items);
        if (page * 100 >= lue.total) break;
      }
      for (const piece of [...complete, ...paginee]) {
        assert.ok('signalTypePays' in piece, `${piece.id} : champ signalTypePays absent de la liste`);
        assert.ok(piece.signalTypePays === null || typeof piece.signalTypePays === 'string', `${piece.id} : texte ou nul`);
      }
      const lus = {};
      for (const id of ids) {
        const a = complete.find((f) => f.id === id);
        const p = paginee.find((f) => f.id === id);
        assert.ok(a && p, `${id} absente d’une liste lue par ${code}`);
        assert.equal(p.signalTypePays, a.signalTypePays, `${id} : même signal dans les deux listes`);
        lus[id] = a.signalTypePays;
      }
      return lus;
    };
    // Client d'un type, avec ses sites (`facturation: true` pour le site de facturation) ; SIREN pour les types qui l'exigent.
    const clientDuSignal = async (typeClient, sites) => {
      let client;
      for (let essai = 1; ; essai += 1) {
        const corps = { raisonSociale: `TEST FE-2d-2 signal ${typeClient} ${b.suffixe()}`, typeClient, ...(['B2B_FRANCE', 'ENTITE_PUBLIQUE'].includes(typeClient) ? { siren: b.sirenLibre() } : {}) };
        const res = await b.appeler('post', '/clients', corps);
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      for (const [rang, { codePays, facturation = false, nom }] of sites.entries()) {
        await b.ok(b.appeler('post', `/clients/${client.id}/sites`, {
          nom: nom ?? `TEST Site ${rang} ${codePays}`, adresse: `${rang + 1} rue du Signal`, codePostal: '1000', ville: 'Ville', codePays, estSiteFacturation: facturation,
        }), 201);
      }
      return { ...client, sites: (await b.ok(b.appeler('get', `/clients/${client.id}`))).sites };
    };
    const brouillonDe = (client, auth = b.par('SA')) => brouillon(fr(b.jour), { client, auth });

    // Critère 5 : « brouillon « B2B France » avec site de facturation BE → texte ; « B2B UE » en FR ou en CH → texte ; « B2B hors
    // UE » en DE → texte ; cas cohérents et autres types → null ». Site retenu : celui de SITE_FACTURATION_ORDRE, que copie
    // l'émission (§ 2.4). Lectures écartées : le premier site créé ou un site quelconque au lieu du site de facturation (un
    // « B2B France » dont le site de facturation est belge et l'autre site français est signalé ; l'inverse ne l'est pas) ; un
    // signal sans site ; un signal pour un particulier, une entité publique ou une association à l'étranger ; un code ou un
    // libellé anglais dans le texte ; un signal différent d'un compte à l'autre de l'administration.
    test('signal : chaque brouillon des trois types « B2B » dont le site de facturation contredit le type porte le texte, en français ; les cas cohérents, les autres types et un client sans site n’en portent pas (critère 5)', async () => {
      const cas = [
        ['B2B_FRANCE', [{ codePays: 'BE', facturation: true }], signal('B2B France', 'Belgique')],
        ['B2B_FRANCE', [{ codePays: 'FR', facturation: true }], null],
        ['B2B_FRANCE', [{ codePays: 'FR', nom: 'A siège à Paris' }, { codePays: 'BE', facturation: true, nom: 'Z facturation à Bruxelles' }], signal('B2B France', 'Belgique')],
        ['B2B_FRANCE', [{ codePays: 'BE', nom: 'A agence de Bruxelles' }, { codePays: 'FR', facturation: true, nom: 'Z facturation à Paris' }], null],
        ['B2B_FRANCE', [{ codePays: 'MC', facturation: true }], signal('B2B France', 'Monaco')],
        ['B2B_UE', [{ codePays: 'FR', facturation: true }], signal('B2B UE', 'France')],
        ['B2B_UE', [{ codePays: 'CH', facturation: true }], signal('B2B UE', 'Suisse')],
        ['B2B_UE', [{ codePays: 'DE', facturation: true }], null],
        ['B2B_UE', [{ codePays: 'GR', facturation: true }], null],
        ['B2B_HORS_UE', [{ codePays: 'DE', facturation: true }], signal('B2B hors UE', 'Allemagne')],
        ['B2B_HORS_UE', [{ codePays: 'FR', facturation: true }], signal('B2B hors UE', 'France')],
        ['B2B_HORS_UE', [{ codePays: 'CH', facturation: true }], null],
        ['PARTICULIER', [{ codePays: 'BE', facturation: true }], null],
        ['ENTITE_PUBLIQUE', [{ codePays: 'DE', facturation: true }], null],
        ['ASSOCIATION', [{ codePays: 'CH', facturation: true }], null],
        ['B2B_FRANCE', [], null],
      ];
      const attendus = {};
      for (const [type, sites, texte] of cas) attendus[(await brouillonDe(await clientDuSignal(type, sites))).id] = texte;
      for (const code of ADMINISTRATION) assert.deepEqual(await signaux(Object.keys(attendus), code), attendus, `signaux lus par ${code}`);
    });

    // Critère 5 : « pièce émise → null ». § 2.4 : le signal est lu à chaque lecture de la liste, d'après la fiche. Un « B2B France »
    // facturé en Belgique : le signal du brouillon disparaît quand le site de facturation passe en France, revient quand le type
    // passe à « B2B UE » (« B2B UE » en France) ; émise, la pièce n'a plus de signal, ni son avoir. Écarte un signal figé à la
    // création du brouillon, un signal tiré d'une copie et non de la fiche, un signal laissé sur une pièce émise ou un avoir.
    test('signal : relu à chaque lecture d’après la fiche (pays du site, type du client) ; aucun signal sur une pièce émise ni sur son avoir (critère 5)', async () => {
      const client = await clientDuSignal('B2B_FRANCE', [{ codePays: 'BE', facturation: true }]);
      const site = client.sites[0];
      const piece = await brouillonDe(client);
      assert.equal((await signaux([piece.id]))[piece.id], signal('B2B France', 'Belgique'));
      await b.ok(b.appeler('put', `/clients/${client.id}/sites/${site.id}`, { codePays: 'FR' }));
      assert.equal((await signaux([piece.id]))[piece.id], null, 'site de facturation passé en France');
      await b.ok(b.appeler('put', `/clients/${client.id}`, { typeClient: 'B2B_UE' }));
      assert.equal((await signaux([piece.id]))[piece.id], signal('B2B UE', 'France'), 'type passé à « B2B UE »');
      const emiseSignalee = await emise(piece.id);
      const avoir = (await b.ok(b.avoirTotal(emiseSignalee.id))).avoir;
      assert.deepEqual(await signaux([piece.id, avoir.id]), { [piece.id]: null, [avoir.id]: null }, 'pièce émise et avoir : aucun signal');
      // Le brouillon d'un autre client, cohérent : aucun signal, le champ présent.
      const autre = await brouillonDe(await clientDuSignal('B2B_UE', [{ codePays: 'BE', facturation: true }]));
      assert.equal((await signaux([autre.id]))[autre.id], null);
    });

    // Droits (inchangés) : l'assistante technique lit le signal de son brouillon (périmètre du poste), comme l'administration ;
    // les sept autres types ne lisent pas la liste (403), sans écriture.
    test('signal, droits : l’assistante technique lit le signal du brouillon de son poste comme l’administration ; autres types 403 sur la liste (critère 5)', async () => {
      const client = await clientDuSignal('B2B_HORS_UE', [{ codePays: 'IT', facturation: true }]);
      const piece = await brouillonDe(client, b.par('AT'));
      for (const code of [...ASSISTANTES, 'SA', 'DIR']) assert.equal((await signaux([piece.id], code))[piece.id], signal('B2B hors UE', 'Italie'), `lu par ${code}`);
      for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler('get', '/factures', undefined, b.par(code)), 403, REFUS.garde, `liste, ${code}`);
    });
  });
}

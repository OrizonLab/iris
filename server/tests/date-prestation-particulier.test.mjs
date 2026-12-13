// Lot FE-2c-1b : refus d'émettre la facture d'un client particulier sans date de la prestation (cadrage FE-2c-1b v2 du
// 13-12-2026, périmètre 3 et critères métier observables).
//
// Réponses et choix appliqués :
//  - « Qf-4: A » de Nelson du 13-12-2026 (option A : « refuser l'émission sans date de la prestation »), puis « QF-4: ok » sur
//    trois lectures : une période seule ne remplace pas la date (MC-16) ; le refus vise les factures d'intervention, de contrat
//    de maintenance et de chantier (MC-18) ; il s'applique sans réglage à activer, par exception à Q1 A du 06-12-2026 ;
//  - « QB-1: B » (option B : « le refus s'étend à toute facture hors affaire d'un particulier ») ;
//  - MC-21 (choix par défaut, à confirmer) : le refus vient juste après le contrôle de l'identité du client (type lu sous verrou,
//    celui que l'émission copie), avant les écritures et le numéro ; 409 au message exact ; aucun numéro consommé, aucune copie
//    posée, brouillon inchangé et modifiable ;
//  - MC-19 (choix par défaut, à confirmer) : la date se pose par PATCH /api/factures/:id/brouillon ;
//  - la facture d'échéance d'un contrat récurrent n'est pas visée (règles K-1b) ; aucun refus sur un avoir ;
//  - droits inchangés : l'administration et l'assistante technique (sur son poste) émettent, les autres types 403.
//
// Chaque refus est prouvé sans écriture (empreinte de toute la base : séquence, copies, écritures, journal compris), puis par
// l'état relu du brouillon. Les factures sont datées du jour de la société ; les jours de prestation sont en 2025. Fichier propre
// au lot, avec sa base jetable ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, AUTRES_TYPES, REFUS, banc } from './aides/facture-echeance.mjs';
import { MESSAGES, ORIGINES_DATE_EXIGEE, outilsFe2c } from './aides/en-tete-facture.mjs';

const TITRE = 'Lot FE-2c-1b : la facture d’un client particulier ne s’émet qu’avec sa date de la prestation (Qf-4 A, QB-1 B)';
const REFUS_DATE = MESSAGES.datePrestationParticulier;
const refusIdentite = (champs) => `Identité du client incomplète : renseignez ${champs} sur la fiche client avant d’émettre une facture.`;
const DATE = '15-03-2025';

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('fe2c1b_date');
    const o = outilsFe2c(b);
    const c = {};
    before(async () => {
      c.part = (await o.client({ particulier: true, libelle: 'particulier date', sites: [o.SITE_FACTURATION] })).client;
      c.pro = (await o.client({ libelle: 'professionnel date', sites: [o.SITE_FACTURATION] })).client;
      assert.equal(c.part.typeClient, 'PARTICULIER');
    });
    // Brouillon d'une origine visée, sans date préremplie : hors affaire, intervention sans heure ni planning, contrat de
    // maintenance, chantier en cours.
    const brouillonPour = async (origine, client, auth = o.sa()) => {
      if (origine === 'HORS_AFFAIRE') return o.brouillon({ client, auth });
      if (origine === 'INTERVENTION') return o.brouillon({ client, auth, affaire: { origine, id: (await o.intervention(client)).id } });
      if (origine === 'CONTRAT') return o.brouillon({ client, auth, affaire: { origine, id: (await o.contrat(client)).id } });
      return o.brouillon({ client, auth, affaire: { origine: 'CHANTIER', id: (await o.chantier(client, { statut: 'EN_COURS' })).id } });
    };
    // État relu en base : statut, numéro, émission, copies figées à l'émission, dates, écritures et journal de la facture.
    const etat = async (id) => {
      const { rows: [f] } = await b.sql.query(`SELECT "statut", "numero", "emisLe", "identiteEmetteurId", "mentionsLegalesVersionId", "clientAdresse", "clientTypeClient",
        "clientSiteAdresse", "optionDebitsEmission", "categorieOperation", "lieuExecutionAdresse", "lieuExecutionTexte", "ecrituresScellees",
        "periodeDebut"::text, "periodeFin"::text, "datePrestation"::text FROM "Facture" WHERE "id" = $1`, [id]);
      return { ...f, ecritures: (await o.ecritures(id)).length, journal: (await o.journal(id)).map((j) => j.action) };
    };
    const BROUILLON_INTACT = {
      statut: 'BROUILLON', numero: null, emisLe: null, identiteEmetteurId: null, mentionsLegalesVersionId: null, clientAdresse: null, clientTypeClient: null,
      clientSiteAdresse: null, optionDebitsEmission: null, categorieOperation: null, lieuExecutionAdresse: null, lieuExecutionTexte: null, ecrituresScellees: false,
      ecritures: 0, journal: ['CREATION_BROUILLON'],
    };
    const refuseSansDate = (id, quoi, auth = o.sa()) => o.refus(() => b.emettre(id, auth), 409, quoi, REFUS_DATE);
    const annee = () => Number(b.jour.slice(0, 4));
    const numeroSuivant = (numero, rang) => numero.replace(/\d+$/, String(rang).padStart(4, '0'));

    // Critère : « L'émission d'une facture hors affaire, d'intervention, de contrat de maintenance ou de chantier pour un
    // particulier sans date de la prestation répond 409 avec le message, […] et laisse le brouillon inchangé et modifiable ;
    // […] avec la date posée par l'API, elle s'émet. » Écarte : une émission admise sans date (règle d'avant le lot), une
    // origine oubliée (QB-1 B pour le hors affaire), un refus qui poserait une copie, une écriture, une entrée de journal, un
    // brouillon qui ne se modifierait plus après le refus.
    test('particulier sans date de la prestation : hors affaire, intervention, contrat de maintenance et chantier en cours refusés 409 au message exact, sans rien écrire ; la date posée par le brouillon, chacun s’émet', async () => {
      for (const origine of ORIGINES_DATE_EXIGEE) {
        const f = await brouillonPour(origine, c.part);
        const avant = await etat(f.id);
        const { periodeDebut, periodeFin, datePrestation, ...reste } = avant;
        assert.deepEqual(reste, BROUILLON_INTACT, `${origine} : témoin du brouillon`);
        assert.deepEqual([periodeDebut, periodeFin, datePrestation], [null, null, null], `${origine} : aucune date préremplie`);
        await refuseSansDate(f.id, `${origine} : particulier sans date`);
        assert.deepEqual(await etat(f.id), avant, `${origine} : brouillon inchangé après le refus`);
        // Modifiable : la date se pose par PATCH …/brouillon (MC-19), puis l'émission passe.
        await b.ok(o.patch(f.id, { datePrestation: DATE }));
        const emise = await o.emise(f.id);
        assert.equal(emise.statut, 'EMISE', `${origine} : émise`);
        const apres = await etat(f.id);
        assert.deepEqual([apres.statut, apres.datePrestation, apres.clientTypeClient, apres.journal.at(-1)], ['EMISE', '2025-03-15', 'PARTICULIER', 'EMISSION'], `${origine} : émise avec sa date`);
        assert.ok(apres.numero && apres.ecritures > 0, `${origine} : numérotée, écritures passées`);
      }
    });

    // MC-16, confirmée par « QF-4: ok » : une période seule ne remplace pas la date ; la date posée dans la période, l'émission
    // passe. Écarte : la période acceptée à la place de la date.
    test('période seule (MC-16) : la facture d’un particulier reste refusée 409 ; la date posée dans la période, elle s’émet', async () => {
      for (const origine of ['HORS_AFFAIRE', 'INTERVENTION']) {
        const f = await brouillonPour(origine, c.part);
        await b.ok(o.patch(f.id, { periodeDebut: '01-03-2025', periodeFin: '31-03-2025' }));
        const avant = await etat(f.id);
        assert.deepEqual([avant.periodeDebut, avant.periodeFin, avant.datePrestation], ['2025-03-01', '2025-03-31', null], `${origine} : période seule`);
        await refuseSansDate(f.id, `${origine} : période seule`);
        assert.deepEqual(await etat(f.id), avant, `${origine} : brouillon inchangé`);
        await b.ok(o.patch(f.id, { datePrestation: '31-03-2025' }));
        assert.equal((await o.emise(f.id)).statut, 'EMISE', `${origine} : émise`);
      }
    });

    // Critère : « ne consomme aucun numéro (la facture suivante prend le numéro attendu) ». Deux refus de suite laissent la
    // séquence intacte ; la facture suivante prend le numéro qui suit la dernière émise ; le brouillon refusé, une fois daté,
    // prend le suivant. Écarte : un numéro consommé puis perdu (trou dans la numérotation), un refus après l'incrément.
    test('numérotation : un refus ne consomme aucun numéro ; la facture suivante prend le numéro qui suit la dernière émise', async () => {
      const premiere = await o.emise((await o.brouillon({ client: c.pro })).id);
      const rang = await b.sequence(annee());
      assert.equal(premiere.numero, numeroSuivant(premiere.numero, rang), 'témoin : le numéro porte le rang de la séquence');
      const refusee = await o.brouillon({ client: c.part });
      await refuseSansDate(refusee.id, 'premier refus');
      await refuseSansDate(refusee.id, 'second refus');
      assert.equal(await b.sequence(annee()), rang, 'séquence intacte après deux refus');
      const suivante = await o.emise((await o.brouillon({ client: c.pro })).id);
      assert.equal(suivante.numero, numeroSuivant(premiere.numero, rang + 1), 'la facture suivante prend le numéro attendu');
      await b.ok(o.patch(refusee.id, { datePrestation: DATE }));
      assert.equal((await o.emise(refusee.id)).numero, numeroSuivant(premiere.numero, rang + 2), 'le brouillon daté prend le suivant');
    });

    // Critère : « Un client professionnel sans date de la prestation s'émet comme avant » (QB-1 B ne vise que le particulier).
    // Écarte : un refus étendu à tout client.
    test('client professionnel sans date de la prestation : chaque origine visée s’émet comme avant', async () => {
      for (const origine of ORIGINES_DATE_EXIGEE) {
        const f = await brouillonPour(origine, c.pro);
        const emise = await o.emise(f.id);
        const apres = await etat(f.id);
        assert.deepEqual([emise.statut, apres.datePrestation, apres.clientTypeClient], ['EMISE', null, 'B2B_FRANCE'], `${origine} : professionnel émis sans date`);
      }
    });

    // Une date préremplie à la création (intervention planifiée, chantier terminé) suffit : la facture d'un particulier s'émet
    // sans saisie. Écarte : un refus qui ne regarderait que la saisie du brouillon.
    test('date préremplie (intervention planifiée, chantier terminé) : la facture d’un particulier s’émet sans saisie', async () => {
      const intervention = await o.intervention(c.part);
      await o.planning(intervention.id, '2025-03-08', '2025-03-10');
      const fi = await o.brouillon({ client: c.part, affaire: { origine: 'INTERVENTION', id: intervention.id } });
      const chantier = await o.chantier(c.part, { dateDebut: '2025-02-03', dateFin: '2025-02-28' });
      const fc = await o.brouillon({ client: c.part, affaire: { origine: 'CHANTIER', id: chantier.id } });
      for (const [quoi, f, jour] of [['intervention planifiée', fi, '2025-03-10'], ['chantier terminé', fc, '2025-02-28']]) {
        assert.equal((await etat(f.id)).datePrestation, jour, `${quoi} : témoin, date préremplie`);
        assert.equal((await o.emise(f.id)).statut, 'EMISE', `${quoi} : émise`);
      }
    });

    // Critère : « un refus d'identité du client passe avant le refus de la date » (MC-21 : juste après le contrôle de
    // l'identité). Un particulier sans adresse, puis sans nom, et sans date : l'identité est refusée ; la fiche complétée, la
    // date l'est ; posée, l'émission passe. Écarte : le contrôle de la date avant celui de l'identité.
    test('ordre des refus : l’identité incomplète du client est refusée avant la date ; la fiche complétée, la date l’est ; posée, la facture s’émet', async () => {
      const { client: sansSite } = await o.client({ particulier: true, libelle: 'particulier sans site' });
      const f = await o.brouillon({ client: sansSite });
      await o.refus(() => b.emettre(f.id), 409, 'particulier sans adresse ni date', refusIdentite('adresse de facturation'));
      await b.ok(b.appeler('post', `/clients/${sansSite.id}/sites`, o.SITE_FACTURATION), 201);
      await refuseSansDate(f.id, 'adresse complétée, toujours sans date');
      await b.ok(o.patch(f.id, { datePrestation: DATE }));
      assert.equal((await o.emise(f.id)).statut, 'EMISE');

      const { client: sansNom } = await o.client({ particulier: true, libelle: 'particulier sans nom', sites: [o.SITE_FACTURATION] });
      const g = await o.brouillon({ client: sansNom });
      await b.sql.query('UPDATE "Client" SET "raisonSociale" = \'\' WHERE "id" = $1', [sansNom.id]);
      try {
        await o.refus(() => b.emettre(g.id), 409, 'particulier sans nom ni date', refusIdentite('nom complet'));
      } finally {
        await b.sql.query('UPDATE "Client" SET "raisonSociale" = $2 WHERE "id" = $1', [sansNom.id, sansNom.raisonSociale]);
      }
      await refuseSansDate(g.id, 'nom rétabli, toujours sans date');
    });

    // Le type est celui que l'émission lit et copie, au jour de l'émission (exigerIdentiteClient) : un professionnel devenu
    // particulier après la création du brouillon est refusé sans date ; un particulier devenu professionnel s'émet sans date.
    // Écarte : un type lu ailleurs (à la création du brouillon, ou figé sur lui).
    test('le type du client est celui du jour de l’émission : professionnel devenu particulier refusé sans date, particulier devenu professionnel émis', async () => {
      const { client: pro } = await o.client({ libelle: 'professionnel devenu particulier', sites: [o.SITE_FACTURATION] });
      const fPro = await o.brouillon({ client: pro });
      assert.equal((await b.ok(b.appeler('put', `/clients/${pro.id}`, { typeClient: 'PARTICULIER', siren: '' }))).typeClient, 'PARTICULIER');
      await refuseSansDate(fPro.id, 'professionnel devenu particulier');
      const { client: part } = await o.client({ particulier: true, libelle: 'particulier devenu professionnel', sites: [o.SITE_FACTURATION] });
      const fPart = await o.brouillon({ client: part });
      for (let essai = 1; ; essai += 1) {
        const res = await b.appeler('put', `/clients/${part.id}`, { typeClient: 'B2B_FRANCE', siren: b.sirenLibre() });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 200, JSON.stringify(res.body));
        break;
      }
      await o.emise(fPart.id);
      const apres = await etat(fPart.id);
      assert.deepEqual([apres.statut, apres.datePrestation, apres.clientTypeClient], ['EMISE', null, 'B2B_FRANCE']);
    });

    // Critère : « une facture d'échéance d'un particulier suit ses règles K-1b » : non visée, elle s'émet avec la date de sa
    // période (préremplie et exigée sur son brouillon par K-1b).
    test('facture d’échéance d’un contrat récurrent d’un particulier : non visée, elle s’émet avec la date de sa période (K-1b)', async () => {
      const contrat = await b.creerContrat({ client: c.part, lignes: [b.ligne()] });
      const echeance = await b.facturer(contrat.id, '2025-04-01');
      assert.equal((await etat(echeance.id)).datePrestation, '2025-04-30', 'témoin : date de l’échéance');
      assert.equal((await o.emise(echeance.id)).statut, 'EMISE');
    });

    // « Aucun refus sur un avoir (il naît émis et recopie la date de sa facture) » : avoirs partiel et total d'une facture d'un
    // particulier datée (date recopiée), et d'une facture d'un particulier émise sans date (avant le lot : date effacée en mode
    // réplica). Écarte : le refus étendu aux avoirs, qui empêcherait de corriger une facture émise avant le lot.
    test('avoirs : aucun refus — ceux d’une facture datée d’un particulier recopient sa date, ceux d’une facture émise sans date (avant le lot) se créent', async () => {
      const datee = async () => {
        const f = await o.brouillon({ client: c.part });
        await b.ok(o.patch(f.id, { datePrestation: DATE }));
        await o.emise(f.id);
        return f;
      };
      const sansDate = async () => {
        const f = await datee();
        await o.sqlReplica([['UPDATE "Facture" SET "datePrestation" = NULL WHERE "id" = $1', [f.id]]]);
        assert.equal((await etat(f.id)).datePrestation, null, 'témoin : facture émise sans date');
        return f;
      };
      const ligne = [{ ordre: 0, designation: 'TEST Reprise FE-2c-1b date', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1, tauxTva: 20 }];
      for (const [quoi, origine, attendue] of [['facture datée', datee, '2025-03-15'], ['facture émise sans date', sansDate, null]]) {
        const partiel = await o.avoirPartiel((await origine()).id, ligne);
        assert.equal((await etat(partiel.id)).datePrestation, attendue, `${quoi} : avoir partiel`);
        const total = await o.avoirTotal((await origine()).id);
        assert.equal((await etat(total.id)).datePrestation, attendue, `${quoi} : avoir total`);
      }
    });

    // Droits inchangés, règle commune : chaque compte de l'administration est refusé sans date ; l'assistante technique aussi,
    // sur le brouillon de son poste, et l'émet une fois la date posée ; hors de son poste, 404 avant le refus de la date ; les
    // autres types 403 et sans session 401, avant lui aussi.
    test('droits : le refus vaut pour chaque compte qui émet (administration, assistante technique sur son poste) ; 404 hors périmètre, 403 et 401 passent avant lui', async () => {
      const f = await o.brouillon({ client: c.part });
      for (const compte of ADMINISTRATION) await refuseSansDate(f.id, `${compte} : sans date`, b.par(compte));
      await o.refus(() => b.emettre(f.id, b.par('AT')), 404, 'AT : brouillon de l’administration', MESSAGES.introuvable);
      for (const compte of AUTRES_TYPES) await o.refus(() => b.emettre(f.id, b.par(compte)), 403, compte, REFUS.garde);
      await o.refus(() => b.emettre(f.id, null), 401, 'sans session', REFUS.authentification);
      const at = await brouillonPour('HORS_AFFAIRE', c.part, b.par('AT'));
      await refuseSansDate(at.id, 'AT : brouillon de son poste, sans date', b.par('AT'));
      await b.ok(o.patch(at.id, { datePrestation: DATE }, b.par('AT')));
      assert.equal((await o.emise(at.id, b.par('AT'))).statut, 'EMISE', 'AT : émise une fois datée');
    });
  });
}

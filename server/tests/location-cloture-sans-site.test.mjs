// Lot « refus de la clôture d'une location financée sans site de livraison ».
//
// Décision : réponse de Nelson du 26-12-2026 (13:28:01 UTC) à la carte « Location clôturée sans adresse : que faire, puisque
// l'émission sera bloquée ? » : « Refuser la clôture sans adresse » ; conséquence affichée : « Iris refuse de clôturer une location
// financée sans site de livraison ». Réserve R-1066-1 de l'avis de l'expert-comptable sur #1066 : une location clôturée ne se
// modifie plus ; sans site, les factures de son matériel en livraison de biens (B ou M) seraient refusées sans remède (refus de
// l'émission sans site, #1066, location-emission-sans-site.test.mjs).
//
// Règle testée (cadrage du lot transmis par Claude Code le 26-12-2026 ; code de 07f1414f) :
//  - PATCH /api/contrats-recurrents/:id/statut, statut TERMINE, sur une location financée (type LOCATION) sans site de livraison :
//    409, texte REFUS_CLOTURE_LOCATION_SANS_SITE (contratsRecurrents/locationFactures.ts) ; rien d'écrit (statut resté ACTIF, aucune
//    entrée CLOTURE au journal) ; après les refus « introuvable » (404) et « déjà terminé ou annulé » (409), avant les autres
//    contrôles de la clôture (lignes ouvertes, contrat de maintenance rattaché) ;
//  - la clôture passe une fois le site posé sur la location (« Modifier ») ; l'annulation (ANNULE) n'est pas visée ; un abonnement
//    (location de matériel en propre comprise : type ABONNEMENT) ou un contrat de maintenance se clôture comme avant ;
//  - garde en base : déclencheur contrat_recurrent_cloture_location_site, fonction garder_cloture_location_site (migration
//    20261226140000_cloture_location_sans_site), BEFORE INSERT OR UPDATE OF "statut" : une location ne passe à TERMINE, ni n'est
//    créée TERMINE, sans site (23514, check_violation) ; transition seulement (une location déjà TERMINE n'est pas refusée par lui) ;
//  - droits inchangés : administration et assistante technique, en session seulement (403, 401, aucune route /api/v1).
// Aucun montant ne change (règle 2 : droits, documents figés) : les prix saisis ne servent qu'à créer des pièces valides.
//
// Requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier (banc de aides/facture-echeance.mjs : société, comptes de
// chaque type, paramétrage comptable, mentions publiées, empreinte de toute la base). Chaque refus est vérifié par son statut, son
// texte exact et l'empreinte inchangée de toute la base (contrat, journal compris).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { describe } from 'node:test';
import { tablesChangees } from './matrice-droits/outils.mjs';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS as REFUS_BANC, banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';

const TITRE = 'Refus de la clôture d’une location financée sans site de livraison (réponse de Nelson du 26-12-2026, R-1066-1) — refus 409, remède, annulation et autres types non visés, ordre des refus, garde en base, droits';

// Textes exacts du code (apostrophe typographique, guillemets français).
const REFUS = {
  // contratsRecurrents/locationFactures.ts, REFUS_CLOTURE_LOCATION_SANS_SITE.
  cloture: 'Une location financée ne se clôture qu’avec son site de livraison : renseignez-le sur la location (« Modifier »), puis clôturez-la. Une location clôturée ne se modifie plus.',
  // contratsRecurrents/routes.ts (inchangés).
  introuvable: 'Contrat récurrent introuvable.',
  terminal: 'Un contrat récurrent terminé ou annulé ne change plus de statut.',
  statut: 'Statut de contrat récurrent invalide : terminé ou annulé.',
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  lignesOuvertes: 'Clôturez d’abord les lignes du contrat.',
  maintenanceVivante: 'Un contrat de maintenance actif ou suspendu est rattaché : détachez-le ou clôturez-le d’abord.',
  // contratsRecurrents/locationFactures.ts, REFUS_ANNULATION_LOCATION_FACTUREE (K-6d-1, inchangé).
  annulationFacturee: 'Cette location a une facture au financeur non annulée : retirez le lien de son brouillon (écran Factures), ou annulez par un avoir la facture émise. La location peut aussi se clôturer, une fois son site de livraison renseigné.',
  modificationTerminale: 'Un contrat récurrent terminé ou annulé ne se modifie plus.',
  garde: REFUS_BANC.garde,
  authentification: REFUS_BANC.authentification,
  session: REFUS_BANC.session,
};
// Messages de la base (SQLSTATE 23514 du déclencheur du lot ; P0001 de contrat_recurrent_fige, migration du registre).
const BASE = {
  cloture: 'Location financée : elle ne se clôture qu\'avec son site de livraison.',
  fige: 'Contrat récurrent terminé ou annulé : il ne se modifie plus.',
};
const MIGRATION = '20261226140000_cloture_location_sans_site';
const DECLENCHEUR = 'contrat_recurrent_cloture_location_site';
const SITE = { nom: 'TEST Dépôt du locataire, clôture', adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' };
const SITE_BIS = { nom: 'TEST Agence du locataire, clôture', adresse: '12 rue du Chantier', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' };
const sans = (objet, cles) => Object.fromEntries(Object.entries(objet).filter(([cle]) => !cles.includes(cle)));
const json = (valeur) => JSON.parse(JSON.stringify(valeur));

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k6clo');
    const o = outilsFe2c(b);
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const auteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);

    // --- Dossier : un financeur (fiche client complète), un locataire et deux de ses sites ---
    const dossier = async (libelle) => {
      const financeurClient = await b.nouveauClient(`clôture sans site, financeur ${libelle}`);
      const financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: financeurClient.id }), 201);
      const locataire = await b.nouveauClient(`clôture sans site, locataire ${libelle}`);
      const site = await b.ok(b.appeler('post', `/clients/${locataire.id}/sites`, SITE), 201);
      const siteBis = await b.ok(b.appeler('post', `/clients/${locataire.id}/sites`, SITE_BIS), 201);
      return { financeur, financeurClient, locataire, site, siteBis };
    };
    // Location valide : début le 15-01-2027, 36 mois, loyer trimestriel indicatif ; aucun site sauf `extra.siteLivraisonId`.
    const creerLocation = (d, extra = {}, auth = b.par('SA')) => b.ok(b.appeler('post', '/contrats-recurrents', {
      clientId: d.locataire.id, type: 'LOCATION', libelle: `TEST Location, clôture ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
      periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: d.financeur.id, numeroDossier: `TEST-CLO-${b.suffixe()}`, loyerHt: '1234,56', ...extra,
    }, auth), 201);
    const changerStatut = (id, statut, auth = b.par('SA'), motif = `TEST clôture sans site, passage à ${statut}`) => b.appeler('patch', `/contrats-recurrents/${id}/statut`, { statut, motif }, auth);
    const modifierLocation = (id, corps, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}`, { motif: 'TEST site de livraison de la location', ...corps }, auth);
    const fiche = (id, auth = b.par('SA')) => b.ok(b.appeler('get', `/contrats-recurrents/${id}`, undefined, auth));
    // Contrat tel que le journal le garde : la fiche sans ses lignes, sa date de fin ni ses factures au financeur (calculées à la lecture).
    const commeAuJournal = (contrat) => sans(contrat, ['lignes', 'dateFinLocation', 'facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf']);

    // --- Factures au financeur ---
    const ARTICLE = () => ({ designation: `TEST matériel loué, clôture ${b.suffixe()}`, nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 1000, tauxTva: 20 });
    const PRESTATION = () => ({ designation: `TEST mise en service, clôture ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 });
    const brouillon = (client, locationId, lignes = [ARTICLE()], auth = b.par('SA')) => b.ok(b.appeler('post', '/factures', {
      clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST vente du matériel au financeur, clôture', lignes,
      ...(locationId === undefined ? {} : { locationFinanceeId: locationId }),
    }, auth), 201);

    // --- Lectures en base (SQL brut) ---
    const enBase = async (id) => (await b.sql.query('SELECT "type", "statut", "siteLivraisonId" FROM "ContratRecurrent" WHERE "id" = $1', [id])).rows[0];
    const actions = async (id) => (await b.sql.query('SELECT "action" FROM "JournalSaisieChantier" WHERE "contratRecurrentId" = $1 ORDER BY "createdAt", "id"', [id])).rows.map((e) => e.action);
    // Écriture admise : statut ; tables changées ; entrées nouvelles du journal des contrats.
    const ecriture = async (appel, statut, quoi) => {
      const avant = await b.empreinte();
      const connues = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const res = await appel();
      assert.equal(res.status, statut, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      const tables = tablesChangees(avant, await b.empreinte());
      const nouvelles = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !connues.has(e.id));
      return { res, tables, nouvelles };
    };
    // Refus de la clôture : statut 409 et texte exacts, rien d'écrit (empreinte de toute la base), puis relecture explicite :
    // statut resté ACTIF en base et sur la fiche, aucune entrée CLOTURE au journal du contrat.
    const refusCloture = async (location, quoi, auth = b.par('SA')) => {
      await b.refuse(() => changerStatut(location.id, 'TERMINE', auth), 409, REFUS.cloture, quoi);
      assert.equal((await enBase(location.id)).statut, 'ACTIF', `${quoi} : statut resté ACTIF en base`);
      assert.equal((await fiche(location.id)).statut, 'ACTIF', `${quoi} : fiche toujours active`);
      assert.ok(!(await actions(location.id)).includes('CLOTURE'), `${quoi} : aucune entrée CLOTURE au journal`);
    };
    // Clôture admise : 200, seules les tables du contrat et du journal écrites, une entrée CLOTURE (auteur, motif, avant lu avant,
    // après rendu), statut TERMINE en base, site gardé.
    const clotureAdmise = async (location, quoi, code = 'SA') => {
      const avant = commeAuJournal(await fiche(location.id));
      const motif = `TEST clôture de la location par ${code}`;
      const { res, tables, nouvelles } = await ecriture(() => changerStatut(location.id, 'TERMINE', b.par(code), motif), 200, quoi);
      assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${quoi} : tables écrites`);
      assert.deepEqual([res.body.statut, res.body.siteLivraisonId], ['TERMINE', avant.siteLivraisonId], `${quoi} : réponse`);
      assert.deepEqual(await enBase(location.id), { type: 'LOCATION', statut: 'TERMINE', siteLivraisonId: avant.siteLivraisonId }, `${quoi} : en base`);
      assert.equal(nouvelles.length, 1, `${quoi} : une entrée`);
      assert.deepEqual([nouvelles[0].action, nouvelles[0].motif, nouvelles[0].auteurId, nouvelles[0].contratRecurrentId], ['CLOTURE', motif, auteur(code).id, location.id], `${quoi} : entrée`);
      assert.deepEqual(nouvelles[0].avant, avant, `${quoi} : avant`);
      assert.deepEqual(nouvelles[0].apres, json(res.body), `${quoi} : après`);
      return res.body;
    };
    // Essai SQL annulé : [code, contrainte ou message] de l'erreur PostgreSQL, ou null.
    const erreurSql = async (requetes) => {
      const e = await b.essaiSql(requetes);
      return e && [e.code, e.constraint ?? e.message];
    };
    const inserer = (table, ligne) => [`INSERT INTO "${table}" (${Object.keys(ligne).map((c) => `"${c}"`).join(', ')}) VALUES (${Object.keys(ligne).map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(ligne)];
    // Contrat écrit en SQL : une location valide par défaut (modèle : contrats-recurrents-location.test.mjs).
    const contratSql = (d, valeurs = {}) => ({
      id: randomUUID(), clientId: d.locataire.id, type: 'LOCATION', statut: 'ACTIF', libelle: 'TEST Location SQL, clôture', dateSignature: null, dateDebut: '2027-01-15T00:00:00.000Z',
      periodiciteFacturationMois: 3, terme: 'ECHU', dureeEngagementMois: 36, reconductionTacite: false, financeurId: d.financeur.id, numeroDossier: `TEST-SQL-CLO-${b.suffixe()}`, loyerHt: '100.00',
      createdById: b.secours.id, updatedAt: new Date().toISOString(), ...valeurs,
    });
    // Abonnement ou maintenance écrit en SQL : ni financeur, ni numéro, ni loyer, ni site ; reconduction tacite.
    const autreTypeSql = (d, type, valeurs = {}) => contratSql(d, { type, financeurId: null, numeroDossier: null, loyerHt: null, reconductionTacite: true, tauxAugmentation: type === 'ABONNEMENT' ? '0' : null, ...valeurs });
    const statutSql = (id, statut) => ['UPDATE "ContratRecurrent" SET "statut" = $2 WHERE "id" = $1', [id, statut]];
    // Location clôturée sans site : état hérité (l'API et la base le refusent désormais), posé en mode réplica.
    const clotureHeritee = (id) => o.sqlReplica([['UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\' WHERE "id" = $1', [id]]]);

    // ==================================================================================================================
    // Modèle.
    // ==================================================================================================================

    // Écarte : une migration absente ou non terminée ; un déclencheur absent, désactivé, posé après l'écriture (AFTER), limité à la
    // mise à jour (une location créée TERMINE passerait) ou déclenché sur une autre colonne que le statut.
    test('modèle : migration 20261226140000_cloture_location_sans_site appliquée ; déclencheur contrat_recurrent_cloture_location_site actif, BEFORE INSERT OR UPDATE OF statut sur ContratRecurrent, ligne par ligne, fonction garder_cloture_location_site', async () => {
      const { rows: migration } = await b.sql.query('SELECT finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name = $1', [MIGRATION]);
      assert.equal(migration.length, 1, 'migration du lot enregistrée');
      assert.ok(migration[0].finished_at && !migration[0].rolled_back_at, 'migration terminée, sans retour arrière');
      const { rows } = await b.sql.query(`SELECT tg.tgenabled::text AS etat, p.proname::text AS fonction, pg_get_triggerdef(tg.oid) AS definition FROM pg_trigger tg
        JOIN pg_proc p ON p.oid = tg.tgfoid WHERE tg.tgrelid = '"ContratRecurrent"'::regclass AND tg.tgname = $1 AND NOT tg.tgisinternal`, [DECLENCHEUR]);
      assert.equal(rows.length, 1, 'déclencheur présent');
      assert.deepEqual([rows[0].etat, rows[0].fonction], ['O', 'garder_cloture_location_site'], 'déclencheur actif, sur la fonction du lot');
      assert.match(rows[0].definition, /BEFORE INSERT OR UPDATE OF statut ON public\."ContratRecurrent" FOR EACH ROW EXECUTE FUNCTION garder_cloture_location_site\(\)/, rows[0].definition);
    });

    // ==================================================================================================================
    // Refus de la clôture (réponse de Nelson du 26-12-2026, « Refuser la clôture sans adresse »).
    // ==================================================================================================================

    // Chaque compte admis, sur une location qu'il a créée ou non. Le refus ne dépend que du site : début à venir ou passé, loyer
    // renseigné ou vide, aucune facture liée, un brouillon B lié, une facture S émise liée (admise sans site depuis #1066). Écarte :
    // un refus réservé à l'administration ; un refus limité à une location qui a une facture de matériel (la règle est sans
    // condition) ; une clôture admise avant le début de la location ; un refus qui écrirait (statut, journal) ; un autre texte ; un
    // refus figé à la création, ou lu sur un site déjà retiré (site posé puis retiré : le refus revient).
    test('refus 409 de la clôture d’une location active sans site, par chaque compte de l’administration et de l’assistante technique : texte exact, rien d’écrit, statut resté ACTIF, aucune entrée CLOTURE ; quels que soient le début, le loyer et les factures liées (aucune, brouillon B, facture S émise) ; site posé puis retiré : refus revenu', async () => {
      const d = await dossier('refus');
      for (const code of ADMIS) {
        await refusCloture(await creerLocation(d, {}, b.par(code)), `${code}, location qu’il a créée`, b.par(code));
        await refusCloture(await creerLocation(d), `${code}, location de l’accès de secours`, b.par(code));
      }
      const debutPasse = await creerLocation(d, { dateDebut: '01-01-2026', dateSignature: '15-12-2025' });
      await refusCloture(debutPasse, 'début passé', b.par('AT'));
      const sansLoyer = await creerLocation(d, { loyerHt: null });
      await refusCloture(sansLoyer, 'loyer vide', b.par('AD'));
      const avecBrouillon = await creerLocation(d);
      await brouillon(d.financeurClient, avecBrouillon.id);
      await refusCloture(avecBrouillon, 'brouillon B lié', b.par('DIR'));
      const avecS = await creerLocation(d);
      const s = await b.emise((await brouillon(d.financeurClient, avecS.id, [PRESTATION()])).id);
      assert.equal(s.statut, 'EMISE', 'témoin : facture S émise liée à la location sans site');
      await refusCloture(avecS, 'facture S émise liée', b.par('AT2'));
      // Site posé puis retiré, avant toute facture qui l'aurait copié : le refus suit l'état de la location.
      const retire = await creerLocation(d);
      await b.ok(modifierLocation(retire.id, { siteLivraisonId: d.site.id }));
      await b.ok(modifierLocation(retire.id, { siteLivraisonId: null }));
      assert.equal((await enBase(retire.id)).siteLivraisonId, null, 'site retiré');
      await refusCloture(retire, 'site posé puis retiré', b.par('AD-COM'));
    });

    // Remède : renseigner le site par « Modifier », puis clôturer, par chaque compte admis. Une location créée avec son site se
    // clôture directement. Le brouillon B lié, créé avant la clôture, s'émet après elle et copie le site : la raison de la règle
    // (R-1066-1). Écarte : un refus figé sur la location (il faudrait la recréer) ; une clôture qui écrirait d'autres tables, au nom
    // d'un autre compte, sans motif ou sans l'avant et l'après ; une clôture qui retirerait le site ; une émission après la clôture
    // refusée ou sans lieu.
    test('site posé par la modification, la clôture passe, par chaque compte admis : 200, statut TERMINE, site gardé, entrée CLOTURE (auteur, motif, avant, après), seules les tables du contrat et du journal écrites ; location créée avec son site : clôture directe ; le brouillon B lié s’émet ensuite et copie le site', async () => {
      const d = await dossier('remède');
      for (const code of ADMIS) {
        const location = await creerLocation(d);
        await refusCloture(location, `${code} : refus avant le site`, b.par(code));
        await b.ok(modifierLocation(location.id, { siteLivraisonId: (code === 'AT2' ? d.siteBis : d.site).id }, b.par(code)));
        await clotureAdmise(location, `${code} : clôture après le site`, code);
      }
      const creeeAvecSite = await creerLocation(d, { siteLivraisonId: d.site.id });
      await clotureAdmise(creeeAvecSite, 'location créée avec son site', 'AT');
      // Raison de la règle : le matériel se facture encore après la clôture, avec l'adresse de livraison.
      const facturee = await creerLocation(d);
      const f = await brouillon(d.financeurClient, facturee.id);
      await refusCloture(facturee, 'brouillon B lié, avant le site');
      await b.ok(modifierLocation(facturee.id, { siteLivraisonId: d.site.id }, b.par('AT')));
      await clotureAdmise(facturee, 'brouillon B lié, après le site');
      const emise = await b.emise(f.id);
      assert.deepEqual([emise.statut, await o.lieu(f.id)], ['EMISE', o.lieuDuSite(d.site)], 'brouillon B lié émis après la clôture, site copié comme lieu');
      // La location clôturée ne se modifie plus : son site ne se retire plus (refus existant, inchangé).
      await b.refuse(() => modifierLocation(facturee.id, { siteLivraisonId: null }), 409, REFUS.modificationTerminale, 'site d’une location clôturée');
    });

    // ==================================================================================================================
    // Ce que le lot ne vise pas : l'annulation, les autres types de contrat.
    // ==================================================================================================================

    // L'annulation n'est pas visée : sans facture vivante, elle passe sans site ; avec un brouillon lié vivant, le refus de K-6d-1
    // (et non celui du lot) ; lien retiré, elle passe. Écarte : un refus du lot étendu à l'annulation ; le texte du lot rendu pour une
    // annulation ; une annulation admise avec une facture vivante.
    test('annulation d’une location sans site toujours admise sans facture vivante, par chaque compte admis (entrée ANNULATION) ; avec un brouillon lié vivant : refus de K-6d-1, jamais celui du lot ; lien retiré : admise', async () => {
      const d = await dossier('annulation');
      for (const code of ADMIS) {
        const location = await creerLocation(d);
        const { res, tables, nouvelles } = await ecriture(() => changerStatut(location.id, 'ANNULE', b.par(code)), 200, `${code} : annulation sans site`);
        assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${code} : tables`);
        assert.deepEqual([res.body.statut, res.body.siteLivraisonId, (await enBase(location.id)).statut], ['ANNULE', null, 'ANNULE'], `${code} : annulée sans site`);
        assert.deepEqual([nouvelles.length, nouvelles[0].action, nouvelles[0].auteurId], [1, 'ANNULATION', auteur(code).id], `${code} : entrée ANNULATION`);
      }
      const liee = await creerLocation(d);
      const f = await brouillon(d.financeurClient, liee.id, [ARTICLE()], b.par('AT'));
      await b.refuse(() => changerStatut(liee.id, 'ANNULE', b.par('AT')), 409, REFUS.annulationFacturee, 'brouillon lié vivant : refus de K-6d-1');
      await b.ok(b.modifierBrouillon(f.id, { locationFinanceeId: null }, b.par('AT')));
      assert.equal((await b.ok(changerStatut(liee.id, 'ANNULE', b.par('AT')))).statut, 'ANNULE', 'lien retiré : annulation admise sans site');
    });

    // Le lot ne vise que le type LOCATION. Un abonnement (case « Location de matériel en propre » comprise, lot K-6c : un abonnement,
    // pas une location financée) et un contrat de maintenance n'ont pas de site de livraison, et se clôturent comme avant. Écarte : un
    // refus étendu à tout contrat sans site, ou à la location de matériel en propre (lue « location »).
    test('abonnement, abonnement « Location de matériel en propre » et contrat de maintenance, sans site : clôture admise comme avant, par l’administration et l’assistante technique (200, entrée CLOTURE)', async () => {
      for (const [quoi, extra] of [['abonnement', {}], ['location de matériel en propre', { locationMateriel: true }], ['maintenance', { type: 'MAINTENANCE' }]]) {
        for (const code of ['SA', 'AT']) {
          const contrat = await b.creerContrat({ ...extra, auth: b.par(code) });
          assert.equal(contrat.siteLivraisonId, null, `${quoi} : sans site`);
          const { res, tables, nouvelles } = await ecriture(() => changerStatut(contrat.id, 'TERMINE', b.par(code)), 200, `${quoi}, ${code}`);
          assert.deepEqual(tables, ['ContratRecurrent', 'JournalSaisieChantier'], `${quoi}, ${code} : tables`);
          assert.deepEqual([res.body.statut, (await enBase(contrat.id)).statut], ['TERMINE', 'TERMINE'], `${quoi}, ${code} : clôturé`);
          assert.deepEqual([nouvelles.length, nouvelles[0].action], [1, 'CLOTURE'], `${quoi}, ${code} : entrée CLOTURE`);
        }
      }
    });

    // ==================================================================================================================
    // Ordre des refus.
    // ==================================================================================================================

    // Avant le refus du lot : saisie (400), contrat introuvable (404), contrat déjà terminé ou annulé (409, texte propre), y compris
    // une location annulée sans site et une location clôturée sans site héritée (posée en mode réplica). Après lui : les autres
    // contrôles de la clôture, forcés en mode réplica (ligne ouverte, contrat de maintenance actif rattaché), que le refus du lot
    // précède sans site et que le site fait paraître. Écarte : le refus du lot rendu pour une location qui ne change plus de statut
    // (remède impossible) ; un refus du lot rendu après celui des lignes ou du contrat de maintenance ; un refus du lot qui
    // masquerait la validation de la saisie.
    test('ordre des refus : statut ou motif invalides (400) et contrat introuvable (404) d’abord ; location annulée ou clôturée (héritée) sans site : 409 « terminé ou annulé », jamais le refus du lot ; puis le refus du lot avant ceux des lignes ouvertes et du contrat de maintenance rattaché, qui paraissent une fois le site posé', async () => {
      const d = await dossier('ordre');
      const location = await creerLocation(d);
      await b.refuse(() => b.appeler('patch', `/contrats-recurrents/${location.id}/statut`, { statut: 'termine', motif: 'TEST statut en minuscules' }), 400, REFUS.statut, 'statut invalide');
      await b.refuse(() => b.appeler('patch', `/contrats-recurrents/${location.id}/statut`, { statut: 'TERMINE' }), 400, REFUS.motif, 'motif absent');
      await b.refuse(() => changerStatut(location.id, 'TERMINE', b.par('SA'), 'ab'), 400, REFUS.motif, 'motif trop court');
      await b.refuse(() => changerStatut(randomUUID(), 'TERMINE'), 404, REFUS.introuvable, 'contrat introuvable');
      const annulee = await creerLocation(d);
      await b.ok(changerStatut(annulee.id, 'ANNULE'));
      await b.refuse(() => changerStatut(annulee.id, 'TERMINE', b.par('AT')), 409, REFUS.terminal, 'location annulée sans site');
      const heritee = await creerLocation(d);
      await clotureHeritee(heritee.id);
      assert.deepEqual(await enBase(heritee.id), { type: 'LOCATION', statut: 'TERMINE', siteLivraisonId: null }, 'location clôturée sans site, héritée');
      for (const statut of ['TERMINE', 'ANNULE']) await b.refuse(() => changerStatut(heritee.id, statut), 409, REFUS.terminal, `location clôturée sans site héritée, vers ${statut}`);
      // Ligne ouverte forcée en mode réplica (une location n'en a pas : garde de K-6a, API et base).
      const avecLigne = await creerLocation(d);
      await o.sqlReplica([inserer('ContratRecurrentLigne', {
        id: randomUUID(), contratRecurrentId: avecLigne.id, ordre: 0, designation: 'TEST Ligne forcée, clôture', nature: 'PRESTATION', quantite: '1.000', prixUnitaireHt: '100.00',
        periodePrix: 'MOIS', tauxTva: '20', dateDebut: '2027-01-15T00:00:00.000Z', dateFin: null, createdById: b.secours.id,
      })]);
      await refusCloture(avecLigne, 'ligne ouverte, sans site : refus du lot d’abord');
      await b.ok(modifierLocation(avecLigne.id, { siteLivraisonId: d.site.id }));
      await b.refuse(() => changerStatut(avecLigne.id, 'TERMINE'), 409, REFUS.lignesOuvertes, 'ligne ouverte, avec site : refus des lignes');
      // Contrat de maintenance actif rattaché en mode réplica (une location n'en a pas : garde de K-6a, API et base).
      const avecMaintenance = await creerLocation(d);
      const maintenance = await b.ok(b.appeler('post', '/contrats-maintenance', {
        clientId: d.locataire.id, titre: `TEST Maintenance, clôture ${b.suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2027',
      }), 201);
      await o.sqlReplica([['UPDATE "ContratMaintenance" SET "contratRecurrentId" = $2 WHERE "id" = $1', [maintenance.id, avecMaintenance.id]]]);
      await refusCloture(avecMaintenance, 'contrat de maintenance rattaché, sans site : refus du lot d’abord', b.par('AT'));
      await b.ok(modifierLocation(avecMaintenance.id, { siteLivraisonId: d.site.id }));
      await b.refuse(() => changerStatut(avecMaintenance.id, 'TERMINE', b.par('AT')), 409, REFUS.maintenanceVivante, 'contrat de maintenance rattaché, avec site : refus du contrat de maintenance');
    });

    // ==================================================================================================================
    // Concurrence : pose du site et clôture.
    // ==================================================================================================================

    // Le site est lu sous le verrou du contrat (verrouillerContratRecurrent), que sa pose prend aussi. Le test tient le verrou
    // exclusif de la location ; l'ordre d'arrivée est garanti par l'arbre de blocage. Site d'abord : la clôture voit le site, admise.
    // Clôture d'abord : elle voit la location sans site, 409, puis la pose passe. Écarte : un site lu avant le verrou (site d'abord :
    // refus alors que le site est posé) ; une clôture admise sans site (clôture d'abord).
    test('concurrence : pose du site et clôture sérialisées par le verrou de la location — site d’abord : clôture admise, site gardé ; clôture d’abord : 409 sans écriture, puis site posé (200) et clôture admise', async () => {
      for (const ordre of ['site d’abord', 'clôture d’abord']) {
        const d = await dossier(`concurrence, ${ordre}`);
        const location = await creerLocation(d);
        const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${location.id} FOR UPDATE`, { contexte: 'verrou de la location tenu par le test' });
        let reponses;
        try {
          // `.then` envoie la requête (supertest ne l'envoie qu'à la première lecture de la promesse).
          const cloture = () => changerStatut(location.id, 'TERMINE').then((r) => r);
          const pose = () => modifierLocation(location.id, { siteLivraisonId: d.site.id }).then((r) => r);
          const [premiere, seconde] = ordre === 'site d’abord' ? [pose, cloture] : [cloture, pose];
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
        const [rPose, rCloture] = ordre === 'site d’abord' ? reponses : [reponses[1], reponses[0]];
        assert.equal(rPose.status, 200, `${ordre} : pose du site ${JSON.stringify(rPose.body)}`);
        if (ordre === 'site d’abord') {
          assert.deepEqual([rCloture.status, rCloture.body.statut, rCloture.body.siteLivraisonId], [200, 'TERMINE', d.site.id], `${ordre} : clôture ${JSON.stringify(rCloture.body)}`);
          assert.deepEqual(await actions(location.id), ['CREATION', 'MODIFICATION', 'CLOTURE'], `${ordre} : journal dans l’ordre`);
        } else {
          assert.deepEqual([rCloture.status, rCloture.body.error], [409, REFUS.cloture], `${ordre} : clôture refusée`);
          assert.deepEqual(await actions(location.id), ['CREATION', 'MODIFICATION'], `${ordre} : aucune entrée CLOTURE`);
          await clotureAdmise(location, `${ordre} : clôture après la pose du site`);
        }
        assert.deepEqual(await enBase(location.id), { type: 'LOCATION', statut: 'TERMINE', siteLivraisonId: d.site.id }, `${ordre} : état final`);
      }
    });

    // ==================================================================================================================
    // Garde en base (déclencheur contrat_recurrent_cloture_location_site).
    // ==================================================================================================================

    // Essais SQL, chacun dans une transaction annulée. Écarte : une garde de l'API seule (une écriture directe clôturerait une
    // location sans site) ; une garde limitée à la mise à jour (une location créée TERMINE sans site passerait) ; une garde qui lirait
    // le site d'avant l'écriture (site retiré et clôture dans la même requête) ; une garde trop large, qui viserait l'annulation, une
    // création active sans site (le site reste facultatif), un abonnement ou une maintenance, une location avec site (témoins admis).
    test('base : une location passée à TERMINE ou créée TERMINE sans site est refusée (23514, « Location financée : elle ne se clôture qu’avec son site de livraison. »), site retiré dans la même requête compris ; témoins admis : avec site, annulation et création active sans site, abonnement et maintenance sans site', async () => {
      const d = await dossier('base');
      const sansSite = await creerLocation(d);
      const avecSite = await creerLocation(d, { siteLivraisonId: d.site.id });
      const abonnement = await b.creerContrat();
      const maintenance = await b.creerContrat({ type: 'MAINTENANCE' });
      const refusee = ['23514', BASE.cloture];
      for (const [quoi, requetes, attendu] of [
        ['location sans site passée à TERMINE', [statutSql(sansSite.id, 'TERMINE')], refusee],
        ['location avec site passée à TERMINE en retirant son site', [['UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\', "siteLivraisonId" = NULL WHERE "id" = $1', [avecSite.id]]], refusee],
        ['location créée TERMINE sans site', [inserer('ContratRecurrent', contratSql(d, { statut: 'TERMINE' }))], refusee],
        // Témoins admis.
        ['témoin : location avec site passée à TERMINE', [statutSql(avecSite.id, 'TERMINE')], null],
        ['témoin : location sans site passée à TERMINE en posant son site', [['UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\', "siteLivraisonId" = $2 WHERE "id" = $1', [sansSite.id, d.site.id]]], null],
        ['témoin : location créée TERMINE avec site', [inserer('ContratRecurrent', contratSql(d, { statut: 'TERMINE', siteLivraisonId: d.site.id }))], null],
        ['témoin : location sans site passée à ANNULE', [statutSql(sansSite.id, 'ANNULE')], null],
        ['témoin : location créée ANNULE sans site', [inserer('ContratRecurrent', contratSql(d, { statut: 'ANNULE' }))], null],
        ['témoin : location créée ACTIF sans site', [inserer('ContratRecurrent', contratSql(d))], null],
        ['témoin : abonnement sans site passé à TERMINE', [statutSql(abonnement.id, 'TERMINE')], null],
        ['témoin : maintenance sans site passée à TERMINE', [statutSql(maintenance.id, 'TERMINE')], null],
        ['témoin : abonnement créé TERMINE', [inserer('ContratRecurrent', autreTypeSql(d, 'ABONNEMENT', { statut: 'TERMINE' }))], null],
        ['témoin : maintenance créée TERMINE', [inserer('ContratRecurrent', autreTypeSql(d, 'MAINTENANCE', { statut: 'TERMINE' }))], null],
      ]) assert.deepEqual(await erreurSql(requetes), attendu, quoi);
      assert.deepEqual([(await enBase(sansSite.id)).statut, (await enBase(avecSite.id)).statut], ['ACTIF', 'ACTIF'], 'essais annulés');
    });

    // Transition seulement : une location déjà TERMINE sans site (état hérité, posé en mode réplica) n'est pas refusée par le
    // déclencheur du lot sur une autre écriture. Toute mise à jour d'un contrat terminé reste refusée par contrat_recurrent_fige
    // (P0001, migration du registre, inchangée) ; le déclencheur du lot, qui passe avant lui (ordre des noms), ne la refuse pas : le
    // refus rendu est celui de contrat_recurrent_fige, et non 23514. contrat_recurrent_fige suspendu le temps de l'essai (comme la
    // migration 20261221120000_taux_augmentation_abonnements le fait), l'écriture passe. Écarte : une garde qui refuserait toute
    // écriture d'une location TERMINE sans site (« NEW.statut = 'TERMINE' » sans la transition), ce qui bloquerait une reprise
    // future de ces locations par une migration.
    test('base, transition seulement : location clôturée sans site héritée — statut réécrit TERMINE ou libellé changé refusés par contrat_recurrent_fige (P0001), jamais par le déclencheur du lot ; contrat_recurrent_fige suspendu dans l’essai : écritures admises', async () => {
      const d = await dossier('transition');
      const heritee = await creerLocation(d);
      await clotureHeritee(heritee.id);
      const reecrire = ['UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\' WHERE "id" = $1', [heritee.id]];
      const libelle = ['UPDATE "ContratRecurrent" SET "libelle" = \'TEST Libellé repris\' WHERE "id" = $1', [heritee.id]];
      const suspendre = ['ALTER TABLE "ContratRecurrent" DISABLE TRIGGER contrat_recurrent_fige', []];
      for (const [quoi, requetes, attendu] of [
        ['statut réécrit TERMINE', [reecrire], ['P0001', BASE.fige]],
        ['libellé changé', [libelle], ['P0001', BASE.fige]],
        ['contrat_recurrent_fige suspendu : statut réécrit TERMINE', [suspendre, reecrire], null],
        ['contrat_recurrent_fige suspendu : libellé changé', [suspendre, libelle], null],
        // Témoin : déclencheur du lot actif pendant l'essai (contrat_recurrent_fige seul suspendu) : une transition vers TERMINE
        // d'une location active sans site reste refusée.
        ['contrat_recurrent_fige suspendu : location active sans site passée à TERMINE', [suspendre, statutSql((await creerLocation(d)).id, 'TERMINE')], ['23514', BASE.cloture]],
      ]) assert.deepEqual(await erreurSql(requetes), attendu, quoi);
      const { rows } = await b.sql.query(`SELECT tgenabled::text AS etat FROM pg_trigger WHERE tgname = 'contrat_recurrent_fige' AND tgrelid = '"ContratRecurrent"'::regclass`);
      assert.deepEqual(rows, [{ etat: 'O' }], 'contrat_recurrent_fige réactivé (essais annulés)');
      assert.deepEqual(await enBase(heritee.id), { type: 'LOCATION', statut: 'TERMINE', siteLivraisonId: null }, 'location héritée inchangée');
    });

    // ==================================================================================================================
    // Droits (route inchangée : administration et assistante technique, session seulement).
    // ==================================================================================================================

    // Écarte : le refus du lot rendu à un compte sans droit (403 attendu d'abord), sans session ou par une clé d'intégration (401) ;
    // une route /api/v1 ; un refus qui écrirait.
    test('droits : clôture d’une location sans site refusée 403 aux sept autres types de compte, 401 sans session et par une clé d’intégration portant tous les scopes, route absente de /api/v1 ; rien d’écrit, le refus du lot jamais rendu', async () => {
      const d = await dossier('droits');
      const location = await creerLocation(d);
      const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
      const cle = b.entete((await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé clôture sans site ${b.suffixe()}`, scopes }), 201)).apiKey);
      for (const code of AUTRES_TYPES) await b.refuse(() => changerStatut(location.id, 'TERMINE', b.par(code)), 403, REFUS.garde, code);
      await b.refuse(() => changerStatut(location.id, 'TERMINE', null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => changerStatut(location.id, 'TERMINE', cle), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.appeler('patch', `/v1/contrats-recurrents/${location.id}/statut`, { statut: 'TERMINE', motif: 'TEST clé d’intégration' }, cle), 404, undefined, 'route /api/v1 absente');
      assert.deepEqual(await enBase(location.id), { type: 'LOCATION', statut: 'ACTIF', siteLivraisonId: null }, 'location inchangée');
      await refusCloture(location, 'témoin : l’administration reçoit le refus du lot');
    });
  });
}

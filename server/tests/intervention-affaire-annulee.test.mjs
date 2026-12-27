// Lot « Intervention d'une affaire annulée » (cadrage v2 du 05-12-2026, sections « Règles », « Écrans » et « Tests » ;
// contrôle de cohérence de mode 1, C1 à C5, N1 à N4 et T, puis sa vérification, C-A, C-B, C-C et N1 à N6).
//
// Décisions appliquées, mot pour mot :
//  - réponse 4 de Nelson du 05-12-2026 à 08:31:24 UTC : « 4. Intervention d'une affaire annulée : refusée au planning, mais
//    on peut encore la passer « planifiée », « en cours » puis « terminée » par la liste. Je bloquerais aussi ces changements
//    et mettrai annulé sur le planning et la possibilité de supprimer uniquement. » ;
//  - précisions du même jour à 09:20:36 UTC : annulation de l'intervention « Oui, annulation permise (Recommandé) » ; compte
//    rendu, signature, heures et achats « Refusés aussi (Recommandé) » ; « Supprimer » au planning « Retire l'événement
//    (Recommandé) », option décrite ainsi (texte de l'option, écrit par Claude Code) : « L'événement disparaît du planning
//    et la suppression est journalisée ; l'intervention elle-même reste dans la liste. »
//
// Lectures retenues du cadrage, éprouvées ici (à corriger par Nelson si besoin) : remise « à planifier » refusée (C1) ;
// heures et achats refusés en création, correction, archivage et restauration (N5, C5) ; marque « à suivre » refusée, pose
// comme retrait ; envoi du compte rendu refusé, sa lecture permise ; suppression de la projection sans changer le statut
// (C4) ; intervention terminée : suppression refusée (C-C, option (a), choix par défaut, le plus restrictif, à confirmer) ;
// file « à planifier » (#770 N3) et « Ma journée » (choix par défaut, à confirmer) sans les interventions d'une affaire
// annulée ; ordre des refus : 400 de saisie, 403 du rôle, 404 du périmètre, 409 de l'état propre à l'action, puis 409 de
// l'affaire.
//
// Notion (cadrage, « Notion ») : toute intervention dont l'affaire (chantierId) est au statut ANNULE. L'affaire s'obtient
// comme dans l'application : conversion d'un devis signé en chantier, puis annulation de ce devis, qui laisse en l'état les
// interventions qui n'en sont pas issues (lot 4, devis/annulation.ts). Les interventions du jeu sont donc ajoutées à
// l'affaire avant son annulation (la création sur une affaire annulée est refusée), mises dans leur état, puis l'affaire
// est annulée : intervention ajoutée par un conducteur qui n'en est pas le titulaire, et suite créée par le responsable du
// titulaire (une suite d'une intervention ajoutée n'est pas annulée avec le devis).
//
// Comptes : SA (accès de secours, super administrateur), AD (administration), DIR (directeur), AT (assistante technique),
// CT (conducteur, créateur des interventions : il les garde après l'annulation), CTT (conducteur titulaire de l'affaire :
// il la perd avec l'annulation, d'où ses 404), RESP (responsable de CTT, dont la fiche intervenant est affectée aux
// interventions placées, et créateur de la suite), TECH (technicien affecté), CT2 et RESP2 (sans relation), COM, DC, AC et
// CPT (types refusés du planning).
//
// Chaque refus est prouvé sans aucune écriture : empreinte de toute la base (chaque table du schéma public, contenu
// compris), relue après l'appel. Chaque action admise, par son effet relu en base. Chaque refus de l'affaire a son témoin :
// la même action, sur une intervention dans le même état d'une affaire en cours, est admise.
//
// Fichier propre au lot, avec sa base jetable (api.test.mjs est touché par d'autres PR ouvertes) : TEST_DATABASE_URL ne sert
// ici que de connexion administrative ; une base neuve est créée par copie du modèle migré (aides/base-modele.mjs), servie à
// l'application montée en mémoire, puis supprimée. Sans TEST_DATABASE_URL, le fichier s'annonce ignoré : un SKIP n'est pas
// une réussite.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test, { after, before, describe } from 'node:test';
import pg from 'pg';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { creerBaseMigree } from './aides/base-modele.mjs';
import { desactiverCommercialObligatoireDevis } from './aides/commercial-devis.mjs';

const TITRE = 'Lot « Intervention d’une affaire annulée » : seules son annulation et la suppression de sa projection restent (réponse 4 de Nelson du 05-12-2026 et précisions du même jour)';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

// Refus de l'affaire : forme unique « L’affaire de cette intervention est annulée : <conséquence>. » (cadrage, N1), au
// caractère près (apostrophe typographique).
const AFFAIRE = (consequence) => `L’affaire de cette intervention est annulée : ${consequence}.`;
const MSG = {
  planifiee: AFFAIRE('elle ne peut plus être planifiée ; seule son annulation reste possible'),
  enCours: AFFAIRE('elle ne peut plus être démarrée ; seule son annulation reste possible'),
  terminee: AFFAIRE('elle ne peut plus être terminée ; seule son annulation reste possible'),
  remise: AFFAIRE('elle ne se remet plus « à planifier » ; seule son annulation reste possible'),
  rapport: AFFAIRE('aucun compte rendu ne peut plus y être ajouté'),
  signature: AFFAIRE('aucun compte rendu ne peut plus y être signé'),
  couts: AFFAIRE('plus aucun coût ne peut y être saisi'),
  marque: AFFAIRE('sa marque « à suivre » ne change plus'),
  envoi: AFFAIRE('son compte rendu ne s’envoie plus'),
  // C-C du contrôle (option (a)) : message écrit dans le cadrage, mot pour mot.
  supprTerminee: AFFAIRE('l’affectation d’une intervention terminée reste au planning'),
  // #764, inchangés (N6).
  placement: 'L’affaire de cette intervention est annulée : elle ne peut plus être planifiée.',
  suite: 'L’affaire de cette intervention est annulée ou n’est plus celle de son client : aucune suite ne lui est rattachée.',
};
// Refus existants, mot pour mot : le lot ne les change pas.
const REFUS = {
  intervention: 'Intervention introuvable.',
  affectation: 'Affectation introuvable.',
  compteRendu: 'Compte rendu introuvable.',
  projectionLiee: 'Suppression impossible : cette projection est liée à une intervention SAV. Modifiez ou annulez le dossier SAV.',
  technicienPlanning: 'Un technicien ne modifie ni le planning ni les référentiels.',
  technicienStatut: 'Un technicien peut uniquement démarrer ou terminer son intervention.',
  commercial: 'Accès non autorisé pour un compte commercial.',
  dc: 'Accès non autorisé pour un compte directeur commercial.',
  ac: 'Accès non autorisé pour un compte assistante commerciale.',
  cpt: 'Accès non autorisé pour un compte comptable.',
  motifAnnulation: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire pour annuler l’intervention.',
  motifRemise: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  heures: 'Saisie d’heures réservée au technicien affecté.',
  materiel: 'Saisie de matériel réservée à l’encadrement.',
  coutsAcces: 'Accès non autorisé.',
  coutsInterdits: 'Cette intervention ne peut pas recevoir de coûts.',
  motifCorrection: 'Le motif de correction doit contenir entre 3 et 500 caractères.',
  clientsRead: 'Permission requise : clients:read',
  envoiTechnicien: 'L’envoi du compte rendu n’est pas ouvert au technicien.',
  destinataire: 'Adresse du destinataire invalide : indiquez une seule adresse électronique, de la forme nom@domaine.fr.',
  envoiAnnulee: 'Une intervention annulée ne s’envoie pas.',
  sansCompteRendu: 'Aucun compte rendu à envoyer.',
  rapportHorsCours: 'Un compte rendu s’ajoute pendant que l’intervention est en cours.',
  rapportLongueur: 'Le compte rendu doit contenir entre 3 et 5 000 caractères.',
  rapportCle: 'Clé d’envoi du compte rendu absente ou invalide : rechargez la page.',
  signataire: 'Le signataire et sa confirmation explicite sont obligatoires.',
  trace: 'La signature dessinée du client est absente ou invalide.',
  dejaSigne: 'Ce compte rendu est déjà signé.',
  signatureAnnulee: 'La signature est impossible sur une intervention annulée.',
  marqueBooleen: 'Indiquez si l’intervention est à suivre (oui ou non).',
  marqueTechnicien: 'Le technicien marque son intervention « à suivre » en la terminant ; il peut seulement retirer la marque ensuite.',
  marqueHorsTerminee: 'Seule une intervention terminée porte la marque « à suivre ».',
  statutInvalide: 'Statut d’intervention invalide.',
  motifSansSignatureHorsCloture: 'Un motif sans signature ne s’indique qu’en terminant l’intervention.',
  motifHorsAnnulation: 'Un motif ne s’indique qu’en annulant l’intervention.',
  projectionNonPlanifiable: 'Cette intervention ne peut plus être planifiée.',
};
const MOTIF_SUPPRESSION = 'Événement retiré du planning : affaire annulée';
const FUSEAU = 'Europe/Paris';
const TRACE = { ratio: 2, traits: [[[0.1, 0.6], [0.25, 0.3], [0.4, 0.7], [0.6, 0.35]]] };
// Coûts saisis avant l'annulation (montants seulement relus, jamais recalculés par le lot : son coût SAV est figé, N4).
const TAUX_CHARGE = '41.37';
const HEURES = 1.25;
const MATERIEL_HT = 87.65;

// Comptes qui changent le statut, annulent, remettent, marquent, suppriment au planning : l'administration (trois types),
// l'assistante technique, le conducteur créateur et le responsable affecté.
const ENCADREMENT = ['SA', 'AD', 'DIR', 'AT', 'CT', 'RESP'];
// Comptes qui écrivent le matériel, archivent et restaurent un coût (estEncadrementCoutIntervention), et qui lisent les
// clients (envoi du compte rendu).
const ENCADREMENT_COUTS = ['SA', 'AD', 'DIR', 'AT', 'CT'];

if (!TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const source = new URL(TEST_DATABASE_URL);
    // « test » comme mot (règle de client/scripts/base-jetable.mjs) et un suffixe tiré au hasard.
    const nomBase = `iris_test_affaire_annulee_${randomBytes(6).toString('hex')}`;
    const maintenance = new URL(source);
    maintenance.pathname = '/postgres';
    const cible = new URL(source);
    cible.pathname = `/${nomBase}`;
    const administrationPg = new pg.Client({ connectionString: maintenance.toString() });
    let baseCreee = false;

    let request; let app; let prisma; let appPrisma; let jwt; let jourCivilEntreprise; let annulerDevisEnCascade;
    let session = '';
    const entete = (jeton) => ({ Authorization: `Bearer ${jeton}` });
    let rang = 0;
    const suffixe = () => `${Date.now()}${(rang += 1)}`;
    // Comptes : clé → { id, name, role, auth }.
    const c = {};
    let client = null; let fournisseur = null; let ficheTech = null; let ficheResp = null;

    // --- Appels ---
    const appeler = (methode, chemin, corps, auth = c.SA.auth) => request(app)[methode](`/api${chemin}`).set(auth).send(corps ?? {});
    const ok = async (reponse, statut = 200) => {
      const res = await reponse;
      assert.equal(res.status, statut, `${res.req?.method} ${res.req?.path} : ${JSON.stringify(res.body)}`);
      return res.body;
    };
    const creerCompte = async (cle, role) => {
      const s = suffixe();
      const compte = await prisma.user.create({ data: { email: `affaire-annulee.${cle.toLowerCase()}.${s}@iris.test`, name: `TEST Affaire annulée ${cle} ${s}`, role } });
      c[cle] = { ...compte, auth: entete(jwt.sign({ id: compte.id }, process.env.JWT_SECRET)) };
      return c[cle];
    };
    // Jours de la société (Europe/Paris) au format JJ-MM-AAAA, à partir de son jour civil (décalage en jours du calendrier).
    const jourSociete = (decalage = 0) => {
      const [a, m, j] = jourCivilEntreprise(new Date(), FUSEAU).split('-').map(Number);
      const jour = new Date(Date.UTC(a, m - 1, j + decalage));
      const deux = (n) => String(n).padStart(2, '0');
      return `${deux(jour.getUTCDate())}-${deux(jour.getUTCMonth() + 1)}-${jour.getUTCFullYear()}`;
    };
    const isoDe = (jjmmaaaa) => jjmmaaaa.split('-').reverse().join('-');
    const statut = (id, corps, cle) => appeler('patch', `/interventions/${id}/statut`, corps, c[cle].auth);
    const supprimer = (projectionId, cle) => appeler('delete', `/planning/events/${projectionId}`, null, c[cle].auth);
    const fiche = (id, cle) => appeler('get', `/interventions/${id}`, null, c[cle].auth);
    const idsListe = async (cle) => (await ok(appeler('get', '/interventions', null, c[cle].auth))).map((i) => i.id);
    const idsFile = async (cle) => (await ok(appeler('get', '/planning/interventions-a-planifier', null, c[cle].auth))).map((i) => i.id);
    const evenementsDu = async (cle, jour) => ok(appeler('get', `/planning/events?start=${jour}&end=${jour}`, null, c[cle].auth));
    const journal = (interventionId) => prisma.journalSaisieChantier.findMany({ where: { interventionId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const etat = (id) => prisma.intervention.findUniqueOrThrow({ where: { id }, select: {
      statut: true, aSuivre: true, chantierId: true, createdById: true, interventionInitialeId: true,
      planningEvent: { select: { id: true, dateDebut: true, dateFin: true, creneau: true, heureDebut: true, heureFin: true, intervenants: { select: { id: true, nom: true }, orderBy: { nom: 'asc' } } } },
      affectations: { select: { intervenantId: true }, orderBy: { intervenantId: 'asc' } },
    } });

    // --- État de la base ---
    // Empreinte de toute la base : chaque table du schéma public (hors historique des migrations), nombre de lignes et
    // empreinte de leur contenu, en une seule requête (modèle : perimetre-curatives.test.mjs).
    const sqlEmpreinte = (table) => `SELECT '${table}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${table}" x`;
    let requeteEmpreinte = null;
    const empreinte = async () => {
      if (!requeteEmpreinte) {
        const tables = (await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`).map((t) => t.tablename);
        assert.ok(tables.includes('Intervention') && tables.includes('JournalSaisieChantier') && tables.includes('PlanningEvent') && tables.length > 40, `tables relevées : ${tables.join(', ')}`);
        assert.ok(tables.every((table) => /^[A-Za-z_]+$/.test(table)), 'noms de tables sans guillemet');
        requeteEmpreinte = tables.map(sqlEmpreinte).join(' UNION ALL ');
      }
      return Object.fromEntries((await prisma.$queryRawUnsafe(requeteEmpreinte)).map(({ t, n, h }) => [t, `${n}:${h}`]));
    };
    const tablesChangees = (avant, apres) => Object.keys({ ...avant, ...apres }).filter((t) => avant[t] !== apres[t]).sort();
    // Un refus : statut et message attendus, empreinte de toute la base inchangée.
    const sansEcriture = async (appel, statutAttendu, message, quoi) => {
      const avant = await empreinte();
      const res = await appel();
      assert.equal(res.status, statutAttendu, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      if (message !== undefined) assert.equal(res.body.error, message, quoi);
      assert.deepEqual(tablesChangees(avant, await empreinte()), [], `${quoi} : rien ne doit être écrit`);
      return res;
    };

    // --- Jeu de données ---
    // Ouvre une affaire (devis signé converti en chantier, titulaire CTT), y ajoute les interventions décrites, les met dans
    // leur état, puis, sauf `annuler: false`, annule le devis (donc l'affaire). Une spécification : `etat` (A_PLANIFIER,
    // PLANIFIEE, EN_COURS, TERMINEE), `parResp` (suite créée par RESP d'une intervention de l'affaire), `jour` (jour du
    // placement, JJ-MM-AAAA), `compteRendu` (non signé ; toujours pour TERMINEE), `signe` (compte rendu signé), `aSuivre`
    // (terminée « à suivre »), `heures` (heures du technicien), `couts` (heures et matériel, chacun avec une ligne archivée),
    // `sansAffaire` (intervention sans chantier). Les interventions sont créées par CT et placées par SA avec les fiches de
    // TECH et de RESP ; le compte rendu est écrit par TECH.
    const preparer = async (specs, { annuler = true } = {}) => {
      const s = suffixe();
      const devis = await ok(appeler('post', '/devis', { clientId: client.id, objet: `TEST Affaire ${annuler ? 'annulée' : 'en cours'} ${s}`, lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
      await ok(appeler('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' }));
      await ok(appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire affaire annulée', confirme: true }), 201);
      const chantier = await ok(appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER', responsableId: c.CTT.id }), 201);
      const it = {};
      for (const [nom, spec] of Object.entries(specs)) {
        const corps = { clientId: client.id, titre: `TEST ${nom} ${s}`, ...(spec.sansAffaire ? {} : { chantierId: chantier.id }) };
        let intervention = await ok(appeler('post', '/interventions', corps, c.CT.auth), 201);
        if (spec.parResp) intervention = await ok(appeler('post', `/interventions/${intervention.id}/suites`, {}, c.RESP.auth), 201);
        const id = intervention.id;
        let projectionId = null;
        if (['PLANIFIEE', 'EN_COURS', 'TERMINEE'].includes(spec.etat)) {
          projectionId = (await ok(appeler('put', `/interventions/${id}/planning`, { dateDebut: spec.jour ?? jourSociete(0), creneau: 'JOURNEE', intervenantIds: [ficheTech.id, ficheResp.id] }))).id;
        }
        if (['EN_COURS', 'TERMINEE'].includes(spec.etat)) await ok(statut(id, { statut: 'EN_COURS' }, 'SA'));
        let rapportId = null;
        if (spec.compteRendu || spec.signe || spec.etat === 'TERMINEE') {
          rapportId = (await ok(appeler('post', `/interventions/${id}/rapports`, { contenu: `TEST Compte rendu ${nom}`, cleEnvoi: randomUUID() }, c.TECH.auth), 201)).id;
        }
        if (spec.signe) await ok(appeler('post', `/interventions/rapports/${rapportId}/signature`, { signataire: 'TEST Client signataire', confirme: true, trace: TRACE }), 201);
        const couts = {};
        if (spec.heures || spec.couts) {
          couts.heure = await ok(appeler('post', `/interventions/${id}/couts/heures`, { date: jourSociete(0), nbrHeures: HEURES }, c.TECH.auth), 201);
        }
        if (spec.couts) {
          couts.heureArchivee = await ok(appeler('post', `/interventions/${id}/couts/heures`, { date: jourSociete(0), nbrHeures: 0.5 }, c.TECH.auth), 201);
          await ok(appeler('post', `/interventions/${id}/couts/heures/${couts.heureArchivee.id}/archiver`, { motif: 'TEST heure archivée avant l’annulation' }));
          couts.achat = await ok(appeler('post', `/interventions/${id}/couts/achats`, { date: jourSociete(0), description: 'TEST Matériel', montantHT: MATERIEL_HT, fournisseurId: fournisseur.id }), 201);
          couts.achatArchive = await ok(appeler('post', `/interventions/${id}/couts/achats`, { date: jourSociete(0), description: 'TEST Matériel archivé', montantHT: 12.4, fournisseurId: fournisseur.id }), 201);
          await ok(appeler('post', `/interventions/${id}/couts/achats/${couts.achatArchive.id}/archiver`, { motif: 'TEST achat archivé avant l’annulation' }));
        }
        if (spec.etat === 'TERMINEE') {
          await ok(statut(id, spec.signe ? { statut: 'TERMINEE', ...(spec.aSuivre ? { aSuivre: true } : {}) } : { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT', ...(spec.aSuivre ? { aSuivre: true } : {}) }, 'SA'));
        }
        it[nom] = { id, projectionId, rapportId, couts };
      }
      if (annuler) {
        await ok(appeler('post', `/devis/${devis.id}/annulation`, { motif: 'TEST le client renonce à l’affaire' }));
        assert.equal((await prisma.chantier.findUniqueOrThrow({ where: { id: chantier.id } })).statut, 'ANNULE', 'affaire annulée avec son devis');
      }
      // Faits : chaque intervention garde l'état demandé (l'annulation du devis laisse en l'état celles qui n'en sont pas
      // issues, lot 4) et, placée, sa projection.
      for (const [nom, spec] of Object.entries(specs)) {
        const lue = await etat(it[nom].id);
        assert.equal(lue.statut, spec.etat, `${nom} : statut après la préparation`);
        assert.equal(lue.chantierId, spec.sansAffaire ? null : chantier.id, `${nom} : affaire`);
        assert.equal(lue.planningEvent?.id ?? null, it[nom].projectionId, `${nom} : projection`);
        assert.equal(lue.aSuivre, !!spec.aSuivre, `${nom} : marque « à suivre »`);
      }
      return { devis, chantier, it };
    };

    // Jeu commun des refus (rien n'y est écrit) et des témoins (une intervention par témoin), construit une fois.
    let jeu = null;
    const jeuCommun = async () => {
      if (jeu) return jeu;
      const A = await preparer({
        aPlanifier: { etat: 'A_PLANIFIER' },
        suiteResp: { etat: 'A_PLANIFIER', parResp: true },
        planifiee: { etat: 'PLANIFIEE' },
        planifieeHeures: { etat: 'PLANIFIEE', heures: true },
        enCours: { etat: 'EN_COURS', compteRendu: true },
        enCoursSansRapport: { etat: 'EN_COURS' },
        enCoursAnnulee: { etat: 'EN_COURS', compteRendu: true },
        terminee: { etat: 'TERMINEE' },
        termineeSignee: { etat: 'TERMINEE', signe: true },
        termineeASuivre: { etat: 'TERMINEE', aSuivre: true },
        couts: { etat: 'EN_COURS', couts: true },
      });
      // Une intervention de l'affaire annulée qui est elle-même annulée, après l'affaire (son annulation est permise) : ses
      // propres refus (signature, envoi, coûts) passent avant celui de l'affaire.
      await ok(statut(A.it.enCoursAnnulee.id, { statut: 'ANNULEE', motif: 'TEST annulation après celle de l’affaire' }, 'SA'));
      const E = await preparer({
        aPlanifier: { etat: 'A_PLANIFIER' },
        planifiee: { etat: 'PLANIFIEE' },
        enCours: { etat: 'EN_COURS', compteRendu: true },
        planifieeRemise: { etat: 'PLANIFIEE' },
        enCoursRapport: { etat: 'EN_COURS', compteRendu: true },
        termineeSignature: { etat: 'TERMINEE' },
        couts: { etat: 'EN_COURS', couts: true },
        terminee: { etat: 'TERMINEE' },
        termineeASuivre: { etat: 'TERMINEE', aSuivre: true },
        planifieeSuppr: { etat: 'PLANIFIEE' },
        termineeSuppr: { etat: 'TERMINEE' },
      }, { annuler: false });
      jeu = { A, E };
      return jeu;
    };

    before(async () => {
      assert.ok(['127.0.0.1', 'localhost'].includes(source.hostname), 'seul un PostgreSQL local est autorisé');
      assert.notEqual(source.pathname.slice(1), nomBase);
      await administrationPg.connect();
      // Copie de la base modèle migrée une fois, sous verrou (mesure 3 du 12-12-2026, aides/base-modele.mjs).
      await creerBaseMigree(administrationPg, nomBase);
      baseCreee = true;
      process.env.DATABASE_URL = cible.toString();
      process.env.NODE_ENV = 'test';
      process.env.JWT_SECRET = 'secret-de-test-uniquement';
      process.env.BREAK_GLASS_EMAIL = 'secours@iris.test';
      process.env.BREAK_GLASS_TOKEN = 'jeton-de-secours-de-test-au-moins-32-caracteres';
      process.env.SUPERADMIN_EMAILS = 'secours@iris.test';
      request = (await import('supertest')).default;
      const serveur = await import('../dist/index.js');
      app = serveur.app;
      appPrisma = serveur.prisma;
      jourCivilEntreprise = serveur.jourCivilEntreprise;
      assert.equal(typeof jourCivilEntreprise, 'function', 'jourCivilEntreprise exportée par le serveur');
      ({ annulerDevisEnCascade } = await import('../dist/src/domaines/devis/annulation.js'));
      assert.equal(typeof annulerDevisEnCascade, 'function', 'annulerDevisEnCascade exportée (course avec l’annulation du devis)');
      const { PrismaClient } = await import('@prisma/client');
      prisma = new PrismaClient({ datasources: { db: { url: cible.toString() } } });
      jwt = (await import('jsonwebtoken')).default;
      await serveur.initDb();
      await serveur.ensureSuperAdmins();
      // Sous-lot I-1c (#1080) : ce fichier signe des devis sans commercial alors que ses comptes comptent un commercial ; le
      // réglage « commercial obligatoire pour signer un devis », activé par défaut, est désactivé sur sa base (comportement
      // d'avant le lot ; aides/commercial-devis.mjs). Les règles du lot sont prouvées par commercial-devis.test.mjs.
      await desactiverCommercialObligatoireDevis(prisma);
      const connexion = await request(app).post('/api/auth/secours').send({ token: process.env.BREAK_GLASS_TOKEN });
      assert.equal(connexion.status, 200, JSON.stringify(connexion.body));
      session = connexion.body.token;
      const secours = await prisma.user.findUniqueOrThrow({ where: { email: 'secours@iris.test' } });
      c.SA = { ...secours, auth: entete(session) };
      // Identité de la société, fuseau compris : un devis ne se signe et un compte rendu ne s'envoie qu'avec elle.
      await ok(appeler('put', '/company', { raisonSociale: 'TEST Émetteur affaire annulée', siret: '45245245200052', adresse: '67 rue de l’Affaire', codePostal: '14000', ville: 'Caen', fuseauHoraire: FUSEAU }));

      // Comptes (en base, comme les autres fichiers à base propre), puis rattachement de CTT à RESP par l'API.
      await creerCompte('AD', 'ADMIN');
      await creerCompte('DIR', 'DIRECTEUR');
      await creerCompte('AT', 'ASSISTANTE_TECHNIQUE');
      for (const cle of ['CT', 'CTT', 'CT2']) await creerCompte(cle, 'CONDUCTEUR_TRAVAUX');
      await creerCompte('RESP', 'RESPONSABLE');
      await creerCompte('RESP2', 'RESPONSABLE');
      await creerCompte('TECH', 'TECHNICIEN');
      await creerCompte('COM', 'COMMERCIAL');
      await creerCompte('DC', 'DIRECTEUR_COMMERCIAL');
      await creerCompte('AC', 'ASSISTANTE_COMMERCIALE');
      await creerCompte('CPT', 'COMPTABLE');
      await ok(appeler('patch', `/users/${c.CTT.id}/responsable-hierarchique`, { responsableHierarchiqueId: c.RESP.id }));

      // Client identifié (un devis ne se signe que pour lui), site de facturation, contact principal (destinataire proposé).
      client = await ok(appeler('post', '/clients', { raisonSociale: `TEST Client affaire annulée ${suffixe()}`, siren: '552100554' }), 201);
      await ok(appeler('post', `/clients/${client.id}/sites`, { nom: 'TEST Facturation affaire annulée', adresse: '5 rue des Annulations', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      await ok(appeler('post', `/clients/${client.id}/contacts`, { nom: 'TEST Contact affaire annulée', email: 'contact-affaire-annulee@iris.test', principal: true }), 201);
      fournisseur = await prisma.fournisseur.create({ data: { nom: `TEST Fournisseur affaire annulée ${suffixe()}` } });
      ficheTech = await prisma.intervenant.create({ data: { nom: `TEST A Technicien affaire annulée ${suffixe()}`, role: 'Technicien', tauxHoraireCharge: TAUX_CHARGE, userId: c.TECH.id } });
      ficheResp = await prisma.intervenant.create({ data: { nom: `TEST B Responsable affaire annulée ${suffixe()}`, role: 'Responsable', tauxHoraireCharge: '45', userId: c.RESP.id } });
      // Les réglages (getParametres, lu par la garde du module Planning) créent leur ligne à la première lecture : lus ici,
      // avant toute empreinte d'un refus.
      await ok(appeler('get', '/planning/interventions-a-planifier', null, c.AD.auth));
    });

    after(async () => {
      await prisma?.$disconnect().catch(() => {});
      await appPrisma?.$disconnect().catch(() => {});
      try {
        if (baseCreee) {
          for (let essai = 1; ; essai += 1) {
            try { await administrationPg.query(`DROP DATABASE IF EXISTS "${nomBase}" WITH (FORCE)`); break; } catch (erreur) {
              if (essai >= 5) throw erreur;
              await new Promise((r) => setTimeout(r, 500 * essai));
            }
          }
        }
      } finally {
        await administrationPg.end().catch(() => {});
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Faits du jeu : l'annulation du devis laisse en l'état les interventions ajoutées (lot 4, inchangé : « pas de cascade
    // nouvelle ») ; le titulaire perd l'affaire, le créateur, le responsable affecté et le technicien affecté la gardent.
    // ------------------------------------------------------------------------------------------------------------------
    test('faits du jeu : l’affaire annulée avec son devis garde ses interventions ajoutées dans leur état et au planning ; CTT, titulaire, les perd (404) ; CT, créateur, RESP et TECH, affectés, les gardent', async () => {
      const { A } = await jeuCommun();
      assert.deepEqual(await prisma.chantier.findUniqueOrThrow({ where: { id: A.chantier.id }, select: { statut: true, responsableId: true } }), { statut: 'ANNULE', responsableId: c.CTT.id });
      assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: c.CTT.id } })).responsableHierarchiqueId, c.RESP.id, 'CTT dans la branche de RESP');
      const planifiee = await etat(A.it.planifiee.id);
      assert.deepEqual([planifiee.createdById, planifiee.affectations.map((a) => a.intervenantId)], [c.CT.id, [ficheTech.id, ficheResp.id].sort()], 'créée par CT, affectée à TECH et à RESP');
      const suite = await etat(A.it.suiteResp.id);
      assert.deepEqual([suite.createdById, suite.interventionInitialeId !== null, suite.chantierId], [c.RESP.id, true, A.chantier.id], 'suite créée par RESP, sur l’affaire');
      assert.equal((await fiche(A.it.planifiee.id, 'CTT')).status, 404, 'CTT : le titulaire perd l’affaire annulée');
      for (const cle of ['SA', 'CT', 'RESP', 'TECH']) assert.equal((await fiche(A.it.planifiee.id, cle)).status, 200, `${cle} : fiche`);
      assert.equal((await fiche(A.it.suiteResp.id, 'RESP')).status, 200, 'RESP : la suite qu’il a créée');
      // L'intervention reste dans la liste de l'encadrement (« l'intervention elle-même reste dans la liste »).
      for (const cle of ENCADREMENT_COUTS) assert.equal((await idsListe(cle)).includes(A.it.planifiee.id), true, `${cle} : dans la liste`);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 1 (statut) : passages vers « planifiée », « en cours » et « terminée » refusés (409) pour tous les comptes,
    // technicien compris. Lecture écartée : le seul refus au planning de #764, sous lequel la liste les admet encore.
    // ------------------------------------------------------------------------------------------------------------------
    test('statut : les passages vers « planifiée », « en cours » et « terminée » sont refusés (409, message exact) pour chaque compte qui peut les demander, technicien compris, sans écriture ; une affaire en cours les admet', async () => {
      const { A, E } = await jeuCommun();
      for (const cle of ENCADREMENT) {
        const aPlanifier = cle === 'RESP' ? A.it.suiteResp.id : A.it.aPlanifier.id;
        await sansEcriture(() => statut(aPlanifier, { statut: 'PLANIFIEE' }, cle), 409, MSG.planifiee, `${cle} : vers « planifiée »`);
        await sansEcriture(() => statut(A.it.planifiee.id, { statut: 'EN_COURS' }, cle), 409, MSG.enCours, `${cle} : vers « en cours »`);
        await sansEcriture(() => statut(A.it.enCours.id, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' }, cle), 409, MSG.terminee, `${cle} : vers « terminée »`);
      }
      await sansEcriture(() => statut(A.it.planifiee.id, { statut: 'EN_COURS' }, 'TECH'), 409, MSG.enCours, 'TECH : vers « en cours »');
      await sansEcriture(() => statut(A.it.enCours.id, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' }, 'TECH'), 409, MSG.terminee, 'TECH : vers « terminée »');
      await sansEcriture(() => statut(A.it.enCours.id, { statut: 'TERMINEE', motifSansSignature: 'REFUS_SIGNATURE', aSuivre: true }, 'TECH'), 409, MSG.terminee, 'TECH : vers « terminée », « à suivre »');
      // Témoins : la même transition, sur une intervention dans le même état d'une affaire en cours, est admise.
      assert.equal((await ok(statut(E.it.aPlanifier.id, { statut: 'PLANIFIEE' }, 'SA'))).statut, 'PLANIFIEE', 'témoin : vers « planifiée »');
      assert.equal((await ok(statut(E.it.planifiee.id, { statut: 'EN_COURS' }, 'TECH'))).statut, 'EN_COURS', 'témoin : le technicien démarre');
      assert.equal((await ok(statut(E.it.enCours.id, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' }, 'TECH'))).statut, 'TERMINEE', 'témoin : le technicien termine');
    });

    // Règle 1 (suite) : « L'annulation reste permise (motif, créneau et affectations retirés, comme aujourd'hui), sauf pour
    // une intervention terminée, d'où aucune transition ne part. » (précision de 09:20:36 : « Oui, annulation permise »).
    test('statut : l’annulation reste permise pour chaque compte qui annule, depuis « à planifier », « planifiée » et « en cours » (motif au journal, créneau et affectations retirés) ; terminée, aucune transition (409) ; le technicien reste refusé (403)', async () => {
      const specs = {};
      for (const cle of ENCADREMENT) {
        specs[`aPlanifier${cle}`] = { etat: 'A_PLANIFIER', parResp: cle === 'RESP' };
        specs[`planifiee${cle}`] = { etat: 'PLANIFIEE' };
        specs[`enCours${cle}`] = { etat: 'EN_COURS' };
      }
      specs.terminee = { etat: 'TERMINEE' };
      const { it } = await preparer(specs);
      for (const cle of ENCADREMENT) {
        for (const quoi of ['aPlanifier', 'planifiee', 'enCours']) {
          const { id, projectionId } = it[`${quoi}${cle}`];
          const avant = await etat(id);
          const motif = `TEST annulation par ${cle} (${quoi})`;
          const reponse = await ok(statut(id, { statut: 'ANNULEE', motif }, cle));
          assert.equal(reponse.statut, 'ANNULEE', `${cle}, ${quoi} : réponse`);
          const apres = await etat(id);
          assert.deepEqual([apres.statut, apres.planningEvent, apres.affectations], ['ANNULEE', null, []], `${cle}, ${quoi} : annulée, créneau et affectations retirés`);
          if (projectionId) assert.equal(await prisma.planningEvent.count({ where: { id: projectionId } }), 0, `${cle}, ${quoi} : projection supprimée`);
          const entree = (await journal(id)).at(-1);
          assert.deepEqual([entree.action, entree.auteurId, entree.motif, entree.avant.statut, entree.apres.statut], ['CHANGEMENT_STATUT', c[cle].id, `Annulation : ${motif}`, avant.statut, 'ANNULEE'], `${cle}, ${quoi} : journal`);
          assert.equal(entree.avant.planningEvent?.id ?? null, projectionId, `${cle}, ${quoi} : le créneau retiré dans l’« avant »`);
        }
        await sansEcriture(() => statut(it.terminee.id, { statut: 'ANNULEE', motif: 'TEST annulation refusée' }, cle), 409, 'Transition impossible : TERMINEE vers ANNULEE.', `${cle} : terminée`);
      }
      // Le technicien, affecté à l'intervention terminée (les autres sont annulées, leurs affectations retirées), reste refusé.
      await sansEcriture(() => statut(it.terminee.id, { statut: 'ANNULEE', motif: 'TEST annulation par le technicien' }, 'TECH'), 403, REFUS.technicienStatut, 'TECH : annulation');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 2 : remise « à planifier » refusée (C1 ; lecture retenue, à corriger par Nelson si besoin).
    // ------------------------------------------------------------------------------------------------------------------
    test('remise « à planifier » : refusée (409) à chaque compte qui la demande, sans écriture ; le technicien reste refusé (403) ; une affaire en cours l’admet', async () => {
      const { A, E } = await jeuCommun();
      const remettre = (id, cle) => appeler('post', `/interventions/${id}/remise-a-planifier`, { motif: `TEST remise par ${cle}` }, c[cle].auth);
      for (const cle of ENCADREMENT) await sansEcriture(() => remettre(A.it.planifiee.id, cle), 409, MSG.remise, `${cle} : remise`);
      await sansEcriture(() => remettre(A.it.planifiee.id, 'TECH'), 403, REFUS.technicienPlanning, 'TECH : remise');
      const temoin = await ok(remettre(E.it.planifieeRemise.id, 'SA'));
      assert.deepEqual([temoin.statut, temoin.planningEvent], ['A_PLANIFIER', null], 'témoin : remise admise');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 3 : compte rendu et signature refusés (précision de 09:20:36 : « Refusés aussi »).
    // ------------------------------------------------------------------------------------------------------------------
    test('compte rendu et signature : refusés (409) à chaque compte, technicien compris, sans écriture, pendant comme après l’intervention ; une affaire en cours les admet', async () => {
      const { A, E } = await jeuCommun();
      const rapport = (id, cle) => appeler('post', `/interventions/${id}/rapports`, { contenu: `TEST compte rendu de ${cle}`, cleEnvoi: randomUUID() }, c[cle].auth);
      const signer = (rapportId, cle) => appeler('post', `/interventions/rapports/${rapportId}/signature`, { signataire: `TEST Client de ${cle}`, confirme: true, trace: TRACE }, c[cle].auth);
      for (const cle of [...ENCADREMENT, 'TECH']) {
        await sansEcriture(() => rapport(A.it.enCours.id, cle), 409, MSG.rapport, `${cle} : compte rendu`);
        await sansEcriture(() => signer(A.it.enCours.rapportId, cle), 409, MSG.signature, `${cle} : signature pendant l’intervention`);
        await sansEcriture(() => signer(A.it.terminee.rapportId, cle), 409, MSG.signature, `${cle} : signature après la clôture`);
      }
      // Témoins : compte rendu du technicien, signature pendant l'intervention et après sa clôture (#253, toujours possible).
      await ok(rapport(E.it.enCoursRapport.id, 'TECH'), 201);
      await ok(signer(E.it.enCoursRapport.rapportId, 'SA'), 201);
      await ok(signer(E.it.termineeSignature.rapportId, 'TECH'), 201);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 4 : heures et achats refusés en création, correction, archivage et restauration, pour une intervention de
    // l'affaire qui n'est ni suite ni issue du devis (branche « annulée » de verifierAffaireDeLaSuite étendue, C5, N5).
    // Lecture écartée : la seule « saisie » nommée par la précision de Nelson, sous laquelle correction, archivage et
    // restauration resteraient admis et changeraient le coût SAV.
    // ------------------------------------------------------------------------------------------------------------------
    test('heures et achats : création, correction, archivage et restauration refusés (409) à chaque compte qui les écrit, sans écriture ; le coût SAV lu reste celui d’avant l’annulation ; une affaire en cours les admet', async () => {
      const { A, E } = await jeuCommun();
      const { id, couts } = A.it.couts;
      const lireCouts = async () => {
        const lu = await ok(appeler('get', `/interventions/${id}/couts`));
        return { heures: lu.heures.map((h) => [h.id, h.nbrHeures, h.archivedAt !== null]).sort(), achats: lu.achats.map((a) => [a.id, a.montantHT, a.archivedAt !== null]).sort(), totalMainOeuvreHT: lu.totalMainOeuvreHT, totalMaterielHT: lu.totalMaterielHT, totalCoutsHT: lu.totalCoutsHT };
      };
      const avant = await lireCouts();
      // Le coût lu avant les refus : lignes actives seules (1,25 h au taux de 41,37 € ; 87,65 € de matériel), relu à
      // l'identique après eux (N4 : coût figé). Valeurs relues, non recalculées par le lot.
      assert.deepEqual([avant.totalMaterielHT, avant.heures.filter((h) => !h[2]).map((h) => h[1]), avant.achats.filter((a) => !a[2]).map((a) => a[1])], [MATERIEL_HT, [HEURES], [MATERIEL_HT]]);
      // Heures : le technicien affecté (seul à les écrire).
      await sansEcriture(() => appeler('post', `/interventions/${id}/couts/heures`, { date: jourSociete(0), nbrHeures: 0.75 }, c.TECH.auth), 409, MSG.couts, 'TECH : heures, création');
      await sansEcriture(() => appeler('patch', `/interventions/${id}/couts/heures/${couts.heure.id}`, { nbrHeures: 2, motifCorrection: 'TEST correction refusée' }, c.TECH.auth), 409, MSG.couts, 'TECH : heures, correction');
      for (const cle of ENCADREMENT_COUTS) {
        await sansEcriture(() => appeler('post', `/interventions/${id}/couts/achats`, { date: jourSociete(0), description: 'TEST Matériel refusé', montantHT: 10, fournisseurId: fournisseur.id }, c[cle].auth), 409, MSG.couts, `${cle} : matériel, création`);
        await sansEcriture(() => appeler('patch', `/interventions/${id}/couts/achats/${couts.achat.id}`, { montantHT: 90.1, motifCorrection: 'TEST correction refusée' }, c[cle].auth), 409, MSG.couts, `${cle} : matériel, correction`);
        await sansEcriture(() => appeler('post', `/interventions/${id}/couts/heures/${couts.heure.id}/archiver`, { motif: 'TEST archivage refusé' }, c[cle].auth), 409, MSG.couts, `${cle} : heures, archivage`);
        await sansEcriture(() => appeler('post', `/interventions/${id}/couts/heures/${couts.heureArchivee.id}/restaurer`, { motif: 'TEST restauration refusée' }, c[cle].auth), 409, MSG.couts, `${cle} : heures, restauration`);
        await sansEcriture(() => appeler('post', `/interventions/${id}/couts/achats/${couts.achat.id}/archiver`, { motif: 'TEST archivage refusé' }, c[cle].auth), 409, MSG.couts, `${cle} : matériel, archivage`);
        await sansEcriture(() => appeler('post', `/interventions/${id}/couts/achats/${couts.achatArchive.id}/restaurer`, { motif: 'TEST restauration refusée' }, c[cle].auth), 409, MSG.couts, `${cle} : matériel, restauration`);
      }
      // Toute intervention de l'affaire, dans tout état qui reçoit des coûts : à planifier, planifiée, terminée.
      for (const quoi of ['aPlanifier', 'planifiee', 'terminee']) {
        await sansEcriture(() => appeler('post', `/interventions/${A.it[quoi].id}/couts/achats`, { date: jourSociete(0), description: 'TEST Matériel refusé', montantHT: 10, fournisseurId: fournisseur.id }), 409, MSG.couts, `SA : matériel, ${quoi}`);
      }
      await sansEcriture(() => appeler('post', `/interventions/${A.it.planifiee.id}/couts/heures`, { date: jourSociete(0), nbrHeures: 0.5 }, c.TECH.auth), 409, MSG.couts, 'TECH : heures, intervention planifiée');
      assert.deepEqual(await lireCouts(), avant, 'coût SAV relu à l’identique');
      // Témoins, affaire en cours : création, correction, archivage et restauration admis.
      const t = E.it.couts;
      await ok(appeler('post', `/interventions/${t.id}/couts/heures`, { date: jourSociete(0), nbrHeures: 0.75 }, c.TECH.auth), 201);
      await ok(appeler('patch', `/interventions/${t.id}/couts/heures/${t.couts.heure.id}`, { nbrHeures: 2, motifCorrection: 'TEST correction admise' }, c.TECH.auth));
      await ok(appeler('post', `/interventions/${t.id}/couts/achats`, { date: jourSociete(0), description: 'TEST Matériel admis', montantHT: 10, fournisseurId: fournisseur.id }), 201);
      await ok(appeler('patch', `/interventions/${t.id}/couts/achats/${t.couts.achat.id}`, { montantHT: 90.1, motifCorrection: 'TEST correction admise' }));
      await ok(appeler('post', `/interventions/${t.id}/couts/heures/${t.couts.heureArchivee.id}/restaurer`, { motif: 'TEST restauration admise' }));
      await ok(appeler('post', `/interventions/${t.id}/couts/achats/${t.couts.achatArchive.id}/restaurer`, { motif: 'TEST restauration admise' }));
      await ok(appeler('post', `/interventions/${t.id}/couts/achats/${t.couts.achat.id}/archiver`, { motif: 'TEST archivage admis' }));
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 5 : marque « à suivre » refusée, pose comme retrait (lecture retenue) ; suites déjà refusées (inchangé).
    // ------------------------------------------------------------------------------------------------------------------
    test('marque « à suivre » : pose et retrait refusés (409) à chaque compte, technicien compris pour le retrait, sans écriture ; la suite reste refusée ; une affaire en cours les admet', async () => {
      const { A, E } = await jeuCommun();
      const marquer = (id, aSuivre, cle) => appeler('put', `/interventions/${id}/a-suivre`, { aSuivre }, c[cle].auth);
      for (const cle of ENCADREMENT) {
        await sansEcriture(() => marquer(A.it.terminee.id, true, cle), 409, MSG.marque, `${cle} : pose`);
        await sansEcriture(() => marquer(A.it.termineeASuivre.id, false, cle), 409, MSG.marque, `${cle} : retrait`);
        await sansEcriture(() => appeler('post', `/interventions/${A.it.termineeASuivre.id}/suites`, {}, c[cle].auth), 409, MSG.suite, `${cle} : suite (inchangé)`);
      }
      await sansEcriture(() => marquer(A.it.termineeASuivre.id, false, 'TECH'), 409, MSG.marque, 'TECH : retrait');
      assert.equal((await ok(marquer(E.it.terminee.id, true, 'SA'))).aSuivre, true, 'témoin : pose');
      assert.equal((await ok(marquer(E.it.termineeASuivre.id, false, 'TECH'))).aSuivre, false, 'témoin : retrait par le technicien');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 6 : envoi du compte rendu refusé, comme pour une intervention annulée ; la lecture des envois reste permise.
    // ------------------------------------------------------------------------------------------------------------------
    test('envoi du compte rendu : refusé (409) à chaque compte qui envoie, sans écriture ; la lecture des envois reste permise (200) ; une affaire en cours l’admet', async () => {
      const { A, E } = await jeuCommun();
      for (const cle of ENCADREMENT_COUTS) {
        for (const quoi of ['enCours', 'terminee']) {
          await sansEcriture(() => appeler('post', `/interventions/${A.it[quoi].id}/envois`, { destinataire: 'client-affaire-annulee@iris.test' }, c[cle].auth), 409, MSG.envoi, `${cle} : envoi, ${quoi}`);
          const lecture = await sansEcriture(() => appeler('get', `/interventions/${A.it[quoi].id}/envois`, null, c[cle].auth), 200, undefined, `${cle} : lecture des envois, ${quoi}`);
          assert.deepEqual([lecture.body.proposition.destinataire, lecture.body.envois], ['contact-affaire-annulee@iris.test', []], `${cle} : proposition lue, aucun envoi`);
        }
      }
      const temoin = await ok(appeler('post', `/interventions/${E.it.enCoursRapport.id}/envois`, { destinataire: 'client-affaire-en-cours@iris.test' }), 201);
      assert.equal(temoin.envoi.destinataire, 'client-affaire-en-cours@iris.test', 'témoin : envoi enregistré');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Lot QL-2 (réponse de Nelson du 14-12-2026 à la carte QL-2, option « Lot pour renseigner le site après » ; B1 du contrôle
    // de cohérence de son cadrage) : le site d'une intervention d'une affaire annulée ne se renseigne plus, comme ses autres
    // changements (réponse 4 du 05-12-2026). Refus de forme commune (« L’affaire de cette intervention est annulée : son site
    // ne peut plus être renseigné. »), après ceux du rôle (403), du périmètre (404) et de l'état propre à l'action
    // (intervention annulée), avant la saisie (400). Depuis le lot V-2 (réponse de Nelson du 15-12-2026, « Oui, avant toute
    // facture émise »), un site déjà renseigné n'est plus un refus (la route le corrige, avec un motif) : l'intervention qui en
    // a un reçoit aussi le refus de l'affaire, même sans motif. Lecture écartée : une saisie ou une correction du site admise
    // sur une intervention d'une affaire annulée, ou un refus de l'affaire qui masquerait l'état propre à l'action.
    // ------------------------------------------------------------------------------------------------------------------
    test('site renseigné (lot QL-2) : refusé (409, refus de l’affaire) à chaque compte de l’encadrement SAV, à tout statut, sans écriture ; rôle, périmètre et intervention annulée passent avant ; un site déjà renseigné ne se corrige pas non plus (lot V-2) ; une affaire en cours l’admet', async () => {
      const { A } = await jeuCommun();
      const MSG_SITE = AFFAIRE('son site ne peut plus être renseigné');
      const site = (await prisma.clientSite.findFirstOrThrow({ where: { clientId: client.id }, select: { id: true } })).id;
      const renseigner = (id, corps, cle) => appeler('post', `/interventions/${id}/site`, corps, c[cle].auth);
      for (const cle of ENCADREMENT_COUTS) {
        for (const nom of ['aPlanifier', 'planifiee', 'enCours', 'terminee', 'termineeASuivre']) {
          await sansEcriture(() => renseigner(A.it[nom].id, { siteId: site }, cle), 409, MSG_SITE, `${cle} : site, ${nom}`);
        }
      }
      await sansEcriture(() => renseigner(A.it.terminee.id, {}, 'SA'), 409, MSG_SITE, 'corps vide : l’affaire avant la saisie');
      await sansEcriture(() => renseigner(A.it.enCoursAnnulee.id, { siteId: site }, 'SA'), 409, 'Une intervention annulée ne reçoit plus de site.', 'intervention annulée : son refus avant celui de l’affaire');
      for (const cle of ['TECH', 'RESP', 'DC', 'AC', 'CPT']) await sansEcriture(() => renseigner(A.it.terminee.id, { siteId: site }, cle), 403, 'Saisie du site réservée à l’encadrement SAV.', `${cle} : le rôle avant l’affaire`);
      await sansEcriture(() => renseigner(A.it.terminee.id, { siteId: site }, 'COM'), 403, REFUS.commercial, 'COM : le rôle avant l’affaire');
      await sansEcriture(() => renseigner(A.it.terminee.id, { siteId: site }, 'CTT'), 404, REFUS.intervention, 'CTT, titulaire de l’affaire annulée : le périmètre avant l’affaire');
      // Témoin : sur une affaire en cours, le site d'une intervention terminée se renseigne (journal SAV) ; l'affaire annulée
      // ensuite, sa correction reçoit le refus de l'affaire (lot V-2 : avec un motif valide, et pour le même site sans motif),
      // comme une intervention de la même affaire restée sans site.
      const S = await preparer({ renseignee: { etat: 'TERMINEE' }, sansSite: { etat: 'TERMINEE' } }, { annuler: false });
      const admis = await ok(renseigner(S.it.renseignee.id, { siteId: site }, 'CT'));
      assert.equal(admis.siteId, site, 'témoin : affaire en cours, site renseigné');
      assert.deepEqual((await journal(S.it.renseignee.id)).filter((e) => e.action === 'SITE_RENSEIGNE').map((e) => [e.auteurId, e.motif?.startsWith('Site renseigné : ')]), [[c.CT.id, true]], 'témoin : entrée au journal SAV');
      await ok(appeler('post', `/devis/${S.devis.id}/annulation`, { motif: 'TEST le client renonce à l’affaire (QL-2)' }));
      assert.equal((await prisma.chantier.findUniqueOrThrow({ where: { id: S.chantier.id } })).statut, 'ANNULE', 'affaire annulée avec son devis');
      await sansEcriture(() => renseigner(S.it.renseignee.id, { siteId: site }, 'SA'), 409, MSG_SITE, 'site déjà renseigné, même site sans motif : le refus de l’affaire avant la saisie (lot V-2)');
      const autreSite = (await prisma.clientSite.create({ data: { clientId: client.id, nom: `TEST Autre site V-2 ${randomUUID().slice(0, 8)}`, adresse: '2 rue de la Correction', codePostal: '14000', ville: 'Caen' }, select: { id: true } })).id;
      await sansEcriture(() => renseigner(S.it.renseignee.id, { siteId: autreSite, motif: 'TEST correction refusée par l’affaire annulée (V-2)' }, 'SA'), 409, MSG_SITE, 'site déjà renseigné, correction valide : le refus de l’affaire (lot V-2)');
      await sansEcriture(() => renseigner(S.it.sansSite.id, { siteId: site }, 'SA'), 409, MSG_SITE, 'même affaire, sans site : refus de l’affaire');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 7 : suppression de la projection permise (réponse 4 : « la possibilité de supprimer uniquement » ; précision :
    // « Retire l'événement », dont l'option disait, texte écrit par Claude Code : « L'événement disparaît du planning et la
    // suppression est journalisée ; l'intervention elle-même reste dans la liste »). Statut inchangé (C4) ; le technicien affecté la perd de son périmètre (N4).
    // ------------------------------------------------------------------------------------------------------------------
    test('suppression de la projection : permise à chaque compte qui gère le planning pour une intervention planifiée ou en cours (200) ; événement et affectations retirés, statut inchangé, entrée RETRAIT_PLANNING au journal SAV ; elle reste dans la liste, sans créneau, hors de la file et du périmètre du technicien ; seule son annulation reste possible', async () => {
      const specs = {};
      for (const cle of ENCADREMENT) {
        specs[`planifiee${cle}`] = { etat: 'PLANIFIEE' };
        specs[`enCours${cle}`] = { etat: 'EN_COURS', compteRendu: true };
      }
      const { it } = await preparer(specs);
      const jour = jourSociete(0);
      for (const cle of ENCADREMENT) {
        for (const quoi of ['planifiee', 'enCours']) {
          const { id, projectionId } = it[`${quoi}${cle}`];
          const avant = await etat(id);
          assert.equal(avant.planningEvent.id, projectionId, `${cle}, ${quoi} : projection avant`);
          assert.equal((await fiche(id, 'TECH')).status, 200, `${cle}, ${quoi} : le technicien affecté la voit avant`);
          assert.equal((await evenementsDu('TECH', jour)).some((ev) => ev.id === projectionId), true, `${cle}, ${quoi} : au planning du technicien avant`);
          const empreinteAvant = await empreinte();
          const reponse = await supprimer(projectionId, cle);
          assert.deepEqual([reponse.status, reponse.body], [200, { success: true }], `${cle}, ${quoi} : ${JSON.stringify(reponse.body)}`);
          // Seuls l'événement, ses intervenants, les affectations et le journal SAV changent : l'intervention elle-même non.
          assert.deepEqual(tablesChangees(empreinteAvant, await empreinte()), ['InterventionAffectation', 'JournalSaisieChantier', 'PlanningEvent', '_PlanningEventIntervenants'], `${cle}, ${quoi} : tables écrites`);
          const apres = await etat(id);
          assert.deepEqual([apres.statut, apres.aSuivre, apres.planningEvent, apres.affectations], [avant.statut, avant.aSuivre, null, []], `${cle}, ${quoi} : statut inchangé, créneau et affectations retirés`);
          assert.equal(await prisma.planningEvent.count({ where: { id: projectionId } }), 0, `${cle}, ${quoi} : événement supprimé`);
          const entree = (await journal(id)).at(-1);
          assert.deepEqual([entree.cible, entree.cibleId, entree.action, entree.auteurId, entree.auteurNom, entree.motif], ['INTERVENTION', id, 'RETRAIT_PLANNING', c[cle].id, c[cle].name, MOTIF_SUPPRESSION], `${cle}, ${quoi} : entrée du journal`);
          assert.deepEqual([entree.avant.statut, entree.apres.statut], [avant.statut, avant.statut], `${cle}, ${quoi} : statut inchangé au journal`);
          assert.deepEqual(entree.avant.planningEvent, {
            id: projectionId, dateDebut: `${isoDe(jour)}T00:00:00.000Z`, dateFin: `${isoDe(jour)}T00:00:00.000Z`, creneau: 'JOURNEE', heureDebut: null, heureFin: null,
            intervenants: [{ id: ficheTech.id, nom: ficheTech.nom }, { id: ficheResp.id, nom: ficheResp.nom }],
          }, `${cle}, ${quoi} : le créneau retiré dans l’« avant »`);
          assert.deepEqual(entree.avant.affectations, [{ intervenantId: ficheTech.id }, { intervenantId: ficheResp.id }].sort((a, b) => a.intervenantId.localeCompare(b.intervenantId)), `${cle}, ${quoi} : affectations dans l’« avant »`);
          assert.deepEqual([entree.apres.planningEvent, entree.apres.affectations], [null, []], `${cle}, ${quoi} : « après » sans créneau`);
          // Le technicien affecté la perd de son périmètre et de son planning (N4).
          assert.equal((await fiche(id, 'TECH')).status, 404, `${cle}, ${quoi} : le technicien ne la voit plus`);
          assert.equal((await idsListe('TECH')).includes(id), false, `${cle}, ${quoi} : hors de la liste du technicien`);
          assert.equal((await evenementsDu('TECH', jour)).some((ev) => ev.id === projectionId), false, `${cle}, ${quoi} : hors du planning du technicien`);
          // Elle reste dans la liste de l'encadrement, sans créneau, et hors de la file « à planifier ».
          const liste = await ok(appeler('get', '/interventions'));
          const lue = liste.find((i) => i.id === id);
          assert.deepEqual([lue?.statut, lue?.planningEvent], [avant.statut, null], `${cle}, ${quoi} : dans la liste, sans créneau`);
          assert.equal((await idsFile('SA')).includes(id), false, `${cle}, ${quoi} : hors de la file « à planifier »`);
        }
      }
      // Seule son annulation reste possible : placement (#764), remise et démarrage refusés ; annulation admise.
      const { id } = it.planifieeSA;
      await sansEcriture(() => appeler('put', `/interventions/${id}/planning`, { dateDebut: jour, creneau: 'JOURNEE', intervenantIds: [ficheTech.id] }), 409, MSG.placement, 'placement après la suppression');
      await sansEcriture(() => appeler('post', `/interventions/${id}/remise-a-planifier`, { motif: 'TEST remise après la suppression' }), 409, MSG.remise, 'remise après la suppression');
      await sansEcriture(() => statut(id, { statut: 'EN_COURS' }, 'SA'), 409, MSG.enCours, 'démarrage après la suppression');
      assert.equal((await ok(statut(id, { statut: 'ANNULEE', motif: 'TEST annulation après la suppression' }, 'SA'))).statut, 'ANNULEE');
    });

    // C-C (option (a), choix par défaut, le plus restrictif, à confirmer) : la projection d'une intervention terminée reste.
    // Hors du lot, le 409 actuel (projection d'une intervention d'une affaire non annulée) est inchangé ; hors périmètre, 404.
    test('suppression de la projection : refusée (409, sans écriture) pour une intervention terminée d’une affaire annulée, et pour une intervention d’une affaire en cours (témoin) ; 404 hors périmètre, titulaire de l’affaire annulée compris ; 403 technicien, commercial et types sans planning', async () => {
      const { A, E } = await jeuCommun();
      for (const cle of ENCADREMENT) {
        await sansEcriture(() => supprimer(A.it.terminee.projectionId, cle), 409, MSG.supprTerminee, `${cle} : intervention terminée d’une affaire annulée`);
        await sansEcriture(() => supprimer(A.it.termineeSignee.projectionId, cle), 409, MSG.supprTerminee, `${cle} : intervention terminée et signée d’une affaire annulée`);
        await sansEcriture(() => supprimer(E.it.planifieeSuppr.projectionId, cle), 409, REFUS.projectionLiee, `${cle} : témoin planifiée, affaire en cours`);
        await sansEcriture(() => supprimer(E.it.termineeSuppr.projectionId, cle), 409, REFUS.projectionLiee, `${cle} : témoin terminée, affaire en cours`);
      }
      // Hors périmètre : 404. Le titulaire voit la projection d'une affaire en cours (409), et plus celle d'une affaire annulée.
      for (const cle of ['CTT', 'CT2', 'RESP2']) {
        await sansEcriture(() => supprimer(A.it.planifiee.projectionId, cle), 404, REFUS.affectation, `${cle} : hors périmètre`);
        await sansEcriture(() => supprimer(A.it.terminee.projectionId, cle), 404, REFUS.affectation, `${cle} : hors périmètre (terminée)`);
      }
      await sansEcriture(() => supprimer(E.it.planifieeSuppr.projectionId, 'CTT'), 409, REFUS.projectionLiee, 'CTT : titulaire d’une affaire en cours');
      await sansEcriture(() => supprimer(randomUUID(), 'SA'), 404, REFUS.affectation, 'projection inexistante');
      for (const [cle, message] of [['TECH', REFUS.technicienPlanning], ['COM', REFUS.commercial], ['DC', REFUS.dc], ['AC', REFUS.ac], ['CPT', REFUS.cpt]]) {
        await sansEcriture(() => supprimer(A.it.planifiee.projectionId, cle), 403, message, `${cle} : refusé`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Écrans : « L'API des événements du planning porte le statut de l'affaire de l'intervention. »
    // ------------------------------------------------------------------------------------------------------------------
    test('planning : la projection d’une intervention porte le statut de son affaire (ANNULE, EN_COURS), et rien sans affaire', async () => {
      const { A, E } = await jeuCommun();
      const { it: sans } = await preparer({ sansAffaire: { etat: 'PLANIFIEE', sansAffaire: true } }, { annuler: false });
      const evenements = await evenementsDu('SA', jourSociete(0));
      const projection = (id) => evenements.find((ev) => ev.id === id);
      assert.deepEqual(projection(A.it.planifiee.projectionId)?.intervention?.chantier, { statut: 'ANNULE' }, 'affaire annulée');
      assert.deepEqual(projection(E.it.planifieeSuppr.projectionId)?.intervention?.chantier, { statut: 'EN_COURS' }, 'affaire en cours');
      assert.equal(projection(sans.sansAffaire.projectionId)?.intervention?.chantier, null, 'sans affaire');
      // Le technicien affecté la voit aussi signalée.
      assert.deepEqual((await evenementsDu('TECH', jourSociete(0))).find((ev) => ev.id === A.it.planifiee.projectionId)?.intervention?.chantier, { statut: 'ANNULE' }, 'technicien');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 8 : file « à planifier » (#770 N3) : une intervention terminée « à suivre » d'une affaire annulée en sort aussi,
    // puisque sa suite est refusée.
    // ------------------------------------------------------------------------------------------------------------------
    test('file « à planifier » : une intervention terminée « à suivre » d’une affaire annulée n’y figure plus, ni ses interventions à planifier ; témoins d’une affaire en cours et sans affaire', async () => {
      const { A } = await jeuCommun();
      const { it: temoins } = await preparer({
        termineeASuivre: { etat: 'TERMINEE', aSuivre: true },
        aPlanifier: { etat: 'A_PLANIFIER' },
        sansAffaire: { etat: 'TERMINEE', aSuivre: true, sansAffaire: true },
      }, { annuler: false });
      // L'encadrement qui voit la file : administration, assistante technique et conducteur créateur.
      for (const cle of ENCADREMENT_COUTS) {
        const file = await idsFile(cle);
        assert.equal(file.includes(A.it.termineeASuivre.id), false, `${cle} : terminée « à suivre », affaire annulée`);
        assert.equal(file.includes(A.it.aPlanifier.id), false, `${cle} : à planifier, affaire annulée (#764)`);
        assert.equal(file.includes(temoins.termineeASuivre.id), true, `${cle} : témoin terminée « à suivre », affaire en cours`);
        assert.equal(file.includes(temoins.aPlanifier.id), true, `${cle} : témoin à planifier, affaire en cours`);
        assert.equal(file.includes(temoins.sansAffaire.id), true, `${cle} : témoin terminée « à suivre », sans affaire`);
      }
      assert.equal((await idsFile('RESP')).includes(A.it.suiteResp.id), false, 'RESP : sa suite à planifier, affaire annulée');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Règle 9 : « Ma journée » (choix par défaut, à confirmer) : les interventions d'une affaire annulée en sortent.
    // ------------------------------------------------------------------------------------------------------------------
    test('« Ma journée » : les interventions d’une affaire annulée n’y figurent plus (à faire, terminées, restées ouvertes), pour le technicien affecté, le conducteur créateur et l’administration ; témoins d’une affaire en cours', async () => {
      await horsDuPassageDeMinuit();
      const hier = jourSociete(-1);
      const specs = {
        planifiee: { etat: 'PLANIFIEE' },
        enCours: { etat: 'EN_COURS' },
        terminee: { etat: 'TERMINEE' },
        resteeOuverte: { etat: 'PLANIFIEE', jour: hier },
      };
      const A = await preparer(specs);
      const E = await preparer(specs, { annuler: false });
      const lire = async (cle, jour) => {
        const lu = await ok(appeler('get', `/interventions/journee${jour ? `?jour=${jour}` : ''}`, null, c[cle].auth));
        return { aFaire: lu.aFaire.map((i) => i.id), terminees: lu.terminees.map((i) => i.id), resteesOuvertes: lu.resteesOuvertes.map((i) => i.id) };
      };
      for (const cle of ['TECH', 'CT', 'SA']) {
        const aujourdhui = await lire(cle);
        const tous = [...aujourdhui.aFaire, ...aujourdhui.terminees, ...aujourdhui.resteesOuvertes];
        for (const nom of Object.keys(specs)) assert.equal(tous.includes(A.it[nom].id), false, `${cle} : ${nom}, affaire annulée, hors de la journée`);
        assert.deepEqual([E.it.planifiee.id, E.it.enCours.id].every((id) => aujourdhui.aFaire.includes(id)), true, `${cle} : témoins à faire`);
        assert.equal(aujourdhui.terminees.includes(E.it.terminee.id), true, `${cle} : témoin terminé`);
        assert.equal(aujourdhui.resteesOuvertes.includes(E.it.resteeOuverte.id), true, `${cle} : témoin resté ouvert`);
        const laVeille = await lire(cle, hier);
        assert.equal(laVeille.aFaire.includes(A.it.resteeOuverte.id), false, `${cle} : la veille, affaire annulée`);
        assert.equal(laVeille.aFaire.includes(E.it.resteeOuverte.id), true, `${cle} : la veille, témoin`);
      }
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Ordre des refus (cadrage, « Règles (serveur) ») : 400 de saisie, 403 du rôle, 404 du périmètre, 409 de transition ou
    // d'état propre à l'action, puis 409 de l'affaire. Chaque cas vise une intervention de l'affaire annulée : le refus
    // attendu est celui qui passe avant celui de l'affaire.
    // ------------------------------------------------------------------------------------------------------------------
    test('ordre des refus : la saisie (400), le rôle (403), le périmètre (404) et l’état propre à l’action (409) passent avant le refus de l’affaire, route par route, sans écriture', async () => {
      const { A } = await jeuCommun();
      const it = A.it;
      const cas = [
        // Statut.
        ['statut invalide', () => statut(it.planifiee.id, { statut: 'FINI' }, 'SA'), 400, REFUS.statutInvalide],
        ['motif sans signature hors clôture', () => statut(it.planifiee.id, { statut: 'EN_COURS', motifSansSignature: 'CLIENT_ABSENT' }, 'SA'), 400, REFUS.motifSansSignatureHorsCloture],
        ['motif hors annulation', () => statut(it.planifiee.id, { statut: 'EN_COURS', motif: 'TEST motif refusé' }, 'SA'), 400, REFUS.motifHorsAnnulation],
        ['annulation sans motif', () => statut(it.planifiee.id, { statut: 'ANNULEE' }, 'SA'), 400, REFUS.motifAnnulation],
        ['technicien vers « planifiée »', () => statut(it.planifiee.id, { statut: 'PLANIFIEE' }, 'TECH'), 403, REFUS.technicienStatut],
        ['titulaire vers « en cours »', () => statut(it.planifiee.id, { statut: 'EN_COURS' }, 'CTT'), 404, REFUS.intervention],
        ['transition à planifier vers en cours', () => statut(it.aPlanifier.id, { statut: 'EN_COURS' }, 'SA'), 409, 'Transition impossible : A_PLANIFIER vers EN_COURS.'],
        ['transition planifiée vers terminée', () => statut(it.planifiee.id, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' }, 'SA'), 409, 'Transition impossible : PLANIFIEE vers TERMINEE.'],
        ['transition terminée vers planifiée', () => statut(it.terminee.id, { statut: 'PLANIFIEE' }, 'SA'), 409, 'Transition impossible : TERMINEE vers PLANIFIEE.'],
        // Remise « à planifier ».
        ['remise sans motif', () => appeler('post', `/interventions/${it.planifiee.id}/remise-a-planifier`, {}), 400, REFUS.motifRemise],
        ['remise par le technicien', () => appeler('post', `/interventions/${it.planifiee.id}/remise-a-planifier`, { motif: 'TEST remise' }, c.TECH.auth), 403, REFUS.technicienPlanning],
        ['remise par le commercial', () => appeler('post', `/interventions/${it.planifiee.id}/remise-a-planifier`, { motif: 'TEST remise' }, c.COM.auth), 403, REFUS.commercial],
        ['remise par le titulaire', () => appeler('post', `/interventions/${it.planifiee.id}/remise-a-planifier`, { motif: 'TEST remise' }, c.CTT.auth), 404, REFUS.intervention],
        ['remise d’une intervention à planifier', () => appeler('post', `/interventions/${it.aPlanifier.id}/remise-a-planifier`, { motif: 'TEST remise' }), 409, 'Seule une intervention planifiée se remet « à planifier » : celle-ci est déjà à planifier.'],
        ['remise d’une intervention en cours', () => appeler('post', `/interventions/${it.enCours.id}/remise-a-planifier`, { motif: 'TEST remise' }), 409, 'Seule une intervention planifiée se remet « à planifier » : celle-ci est en cours.'],
        ['remise d’une intervention terminée', () => appeler('post', `/interventions/${it.terminee.id}/remise-a-planifier`, { motif: 'TEST remise' }), 409, 'Seule une intervention planifiée se remet « à planifier » : celle-ci est terminée.'],
        ['remise d’une intervention qui porte des heures', () => appeler('post', `/interventions/${it.planifieeHeures.id}/remise-a-planifier`, { motif: 'TEST remise' }), 409, 'Remise impossible : cette intervention porte déjà 1 saisie(s) d’heures du technicien et 0 achat(s) de matériel non archivés. Une intervention commencée ne se remet pas à planifier : déplacez son créneau au planning, ou terminez-la et, si une suite est nécessaire, créez sa suite, une intervention liée.'],
        // Compte rendu.
        ['compte rendu trop court', () => appeler('post', `/interventions/${it.enCours.id}/rapports`, { contenu: 'ok', cleEnvoi: randomUUID() }), 400, REFUS.rapportLongueur],
        ['compte rendu sans clé', () => appeler('post', `/interventions/${it.enCours.id}/rapports`, { contenu: 'TEST compte rendu' }), 400, REFUS.rapportCle],
        ['compte rendu du titulaire', () => appeler('post', `/interventions/${it.enCours.id}/rapports`, { contenu: 'TEST compte rendu', cleEnvoi: randomUUID() }, c.CTT.auth), 404, REFUS.intervention],
        ['compte rendu d’une intervention planifiée', () => appeler('post', `/interventions/${it.planifiee.id}/rapports`, { contenu: 'TEST compte rendu', cleEnvoi: randomUUID() }), 409, REFUS.rapportHorsCours],
        ['compte rendu d’une intervention terminée', () => appeler('post', `/interventions/${it.terminee.id}/rapports`, { contenu: 'TEST compte rendu', cleEnvoi: randomUUID() }, c.TECH.auth), 409, REFUS.rapportHorsCours],
        // Signature.
        ['signature sans confirmation', () => appeler('post', `/interventions/rapports/${it.enCours.rapportId}/signature`, { signataire: 'TEST Client', confirme: false, trace: TRACE }), 400, REFUS.signataire],
        ['signature sans tracé', () => appeler('post', `/interventions/rapports/${it.enCours.rapportId}/signature`, { signataire: 'TEST Client', confirme: true }), 400, REFUS.trace],
        ['signature par le titulaire', () => appeler('post', `/interventions/rapports/${it.enCours.rapportId}/signature`, { signataire: 'TEST Client', confirme: true, trace: TRACE }, c.CTT.auth), 404, REFUS.compteRendu],
        ['signature d’un compte rendu déjà signé', () => appeler('post', `/interventions/rapports/${it.termineeSignee.rapportId}/signature`, { signataire: 'TEST Client', confirme: true, trace: TRACE }), 409, REFUS.dejaSigne],
        ['signature sur une intervention annulée', () => appeler('post', `/interventions/rapports/${it.enCoursAnnulee.rapportId}/signature`, { signataire: 'TEST Client', confirme: true, trace: TRACE }), 409, REFUS.signatureAnnulee],
        // Marque « à suivre ».
        ['marque non booléenne', () => appeler('put', `/interventions/${it.terminee.id}/a-suivre`, { aSuivre: 'oui' }), 400, REFUS.marqueBooleen],
        ['pose par le technicien', () => appeler('put', `/interventions/${it.terminee.id}/a-suivre`, { aSuivre: true }, c.TECH.auth), 403, REFUS.marqueTechnicien],
        ['marque par le commercial', () => appeler('put', `/interventions/${it.terminee.id}/a-suivre`, { aSuivre: true }, c.COM.auth), 403, REFUS.commercial],
        ['marque par le titulaire', () => appeler('put', `/interventions/${it.terminee.id}/a-suivre`, { aSuivre: true }, c.CTT.auth), 404, REFUS.intervention],
        ['marque d’une intervention en cours', () => appeler('put', `/interventions/${it.enCours.id}/a-suivre`, { aSuivre: true }), 409, REFUS.marqueHorsTerminee],
        ['retrait de la marque d’une intervention planifiée', () => appeler('put', `/interventions/${it.planifiee.id}/a-suivre`, { aSuivre: false }, c.TECH.auth), 409, REFUS.marqueHorsTerminee],
        // Envoi du compte rendu.
        ['envoi par le technicien', () => appeler('post', `/interventions/${it.enCours.id}/envois`, { destinataire: 'client@iris.test' }, c.TECH.auth), 403, REFUS.envoiTechnicien],
        ['envoi sans le droit de lire les clients', () => appeler('post', `/interventions/${it.enCours.id}/envois`, { destinataire: 'client@iris.test' }, c.RESP.auth), 403, REFUS.clientsRead],
        ['envoi à un destinataire invalide', () => appeler('post', `/interventions/${it.enCours.id}/envois`, { destinataire: 'pas-un-courriel' }), 400, REFUS.destinataire],
        ['envoi par le titulaire', () => appeler('post', `/interventions/${it.enCours.id}/envois`, { destinataire: 'client@iris.test' }, c.CTT.auth), 404, REFUS.intervention],
        ['envoi d’une intervention annulée', () => appeler('post', `/interventions/${it.enCoursAnnulee.id}/envois`, { destinataire: 'client@iris.test' }), 409, REFUS.envoiAnnulee],
        ['envoi sans compte rendu', () => appeler('post', `/interventions/${it.enCoursSansRapport.id}/envois`, { destinataire: 'client@iris.test' }), 409, REFUS.sansCompteRendu],
        // Suppression de la projection.
        ['suppression par le technicien', () => supprimer(it.terminee.projectionId, 'TECH'), 403, REFUS.technicienPlanning],
        ['suppression par le commercial', () => supprimer(it.terminee.projectionId, 'COM'), 403, REFUS.commercial],
        ['suppression par le titulaire', () => supprimer(it.terminee.projectionId, 'CTT'), 404, REFUS.affectation],
        // Coûts : rôle, périmètre, saisie de la correction et état propre de l'intervention.
        ['heures par l’administration', () => appeler('post', `/interventions/${it.couts.id}/couts/heures`, { date: jourSociete(0), nbrHeures: 1 }), 403, REFUS.heures],
        ['matériel par le responsable', () => appeler('post', `/interventions/${it.couts.id}/couts/achats`, { date: jourSociete(0), description: 'TEST', montantHT: 1, fournisseurId: fournisseur.id }, c.RESP.auth), 403, REFUS.materiel],
        ['matériel par le technicien', () => appeler('post', `/interventions/${it.couts.id}/couts/achats`, { date: jourSociete(0), description: 'TEST', montantHT: 1, fournisseurId: fournisseur.id }, c.TECH.auth), 403, REFUS.materiel],
        ['correction d’heures par l’administration', () => appeler('patch', `/interventions/${it.couts.id}/couts/heures/${it.couts.couts.heure.id}`, { nbrHeures: 2, motifCorrection: 'TEST correction' }), 403, REFUS.coutsAcces],
        ['archivage par le technicien', () => appeler('post', `/interventions/${it.couts.id}/couts/heures/${it.couts.couts.heure.id}/archiver`, { motif: 'TEST archivage' }, c.TECH.auth), 403, REFUS.coutsAcces],
        ['archivage par le responsable', () => appeler('post', `/interventions/${it.couts.id}/couts/achats/${it.couts.couts.achat.id}/archiver`, { motif: 'TEST archivage' }, c.RESP.auth), 403, REFUS.coutsAcces],
        ['matériel par le titulaire', () => appeler('post', `/interventions/${it.couts.id}/couts/achats`, { date: jourSociete(0), description: 'TEST', montantHT: 1, fournisseurId: fournisseur.id }, c.CTT.auth), 404, REFUS.intervention],
        ['correction sans motif', () => appeler('patch', `/interventions/${it.couts.id}/couts/achats/${it.couts.couts.achat.id}`, { montantHT: 2 }), 400, REFUS.motifCorrection],
        ['correction d’heures sans motif', () => appeler('patch', `/interventions/${it.couts.id}/couts/heures/${it.couts.couts.heure.id}`, { nbrHeures: 2 }, c.TECH.auth), 400, REFUS.motifCorrection],
        ['matériel d’une intervention annulée', () => appeler('post', `/interventions/${it.enCoursAnnulee.id}/couts/achats`, { date: jourSociete(0), description: 'TEST', montantHT: 1, fournisseurId: fournisseur.id }), 409, REFUS.coutsInterdits],
      ];
      for (const [quoi, appel, code, message] of cas) await sansEcriture(appel, code, message, quoi);
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Course avec l'annulation du devis (cadrage, N2 et N3) : l'affaire se relit sous verrou partagé, après le verrou de
    // l'intervention ; une annulation du devis en cours est attendue. La transaction concurrente est l'annulation elle-même
    // (annulerDevisEnCascade, la fonction de la route POST /api/devis/:id/annulation), tenue ouverte après ses écritures.
    // Lecture écartée : une lecture de l'affaire hors verrou, qui verrait l'affaire encore en cours et admettrait l'action.
    // ------------------------------------------------------------------------------------------------------------------
    test('course avec l’annulation du devis : un démarrage engagé pendant l’annulation attend le verrou de l’affaire puis est refusé (409, rien d’écrit) ; une suppression de projection engagée pendant l’annulation l’attend puis est admise', async () => {
      const auteur = { user: { id: c.SA.id, name: c.SA.name, role: c.SA.role, accesFinance: false, permissions: [], equipeIds: [] } };
      const pendantLAnnulation = async (devisId, appel, quoi) => {
        const tenue = await tenirVerrou(prisma, (tx) => annulerDevisEnCascade(tx, devisId, `TEST annulation pendant ${quoi}`, auteur), { contexte: `annulation du devis (${quoi})` });
        let reponse;
        let finie = false;
        try {
          reponse = appel().then((r) => { finie = true; return r; });
          const bloquee = await attendreArbre(prisma, tenue.pid, { fini: () => finie, requete: '"Chantier".*FOR SHARE' });
          assert.equal(bloquee, true, `${quoi} : l’affaire doit être relue sous son verrou, après l’annulation engagée`);
        } finally {
          tenue.liberer();
          await tenue.fin;
        }
        return reponse;
      };
      // Démarrage : refusé après l'annulation, sans écriture sur l'intervention (ni statut, ni journal).
      const premier = await preparer({ planifiee: { etat: 'PLANIFIEE' } }, { annuler: false });
      const id = premier.it.planifiee.id;
      const avant = JSON.stringify({ etat: await etat(id), journal: (await journal(id)).length });
      const refus = await pendantLAnnulation(premier.devis.id, () => statut(id, { statut: 'EN_COURS' }, 'SA'), 'le démarrage');
      assert.deepEqual([refus.status, refus.body], [409, { error: MSG.enCours }], JSON.stringify(refus.body));
      assert.equal((await prisma.chantier.findUniqueOrThrow({ where: { id: premier.chantier.id } })).statut, 'ANNULE', 'l’annulation est passée');
      assert.equal(JSON.stringify({ etat: await etat(id), journal: (await journal(id)).length }), avant, 'démarrage : rien d’écrit');
      // Suppression de la projection : hors de la course, refusée (affaire en cours) ; pendant l'annulation, admise.
      const second = await preparer({ planifiee: { etat: 'PLANIFIEE' } }, { annuler: false });
      const { id: idSuppr, projectionId } = second.it.planifiee;
      const admise = await pendantLAnnulation(second.devis.id, () => supprimer(projectionId, 'SA'), 'la suppression de la projection');
      assert.deepEqual([admise.status, admise.body], [200, { success: true }], JSON.stringify(admise.body));
      const apres = await etat(idSuppr);
      assert.deepEqual([apres.statut, apres.planningEvent, apres.affectations], ['PLANIFIEE', null, []], 'projection retirée, statut inchangé');
      assert.equal((await journal(idSuppr)).at(-1).action, 'RETRAIT_PLANNING');
    });

    // Cadrage, règle 7 : la suppression se fait « sous le verrou de l'intervention » et « dans le périmètre du dossier » ; le
    // périmètre se relit une fois le verrou obtenu (interventionDansPerimetre, comptesRendus.ts). Le responsable n'a d'autre
    // lien avec l'intervention que l'affectation de sa fiche ; elle lui est retirée par une transaction qui tient le verrou
    // exclusif de l'intervention pendant qu'il demande la suppression. Lecture écartée : un périmètre lu une seule fois, avant
    // le verrou, qui laisserait supprimer la projection d'un dossier sorti du périmètre entre-temps.
    test('suppression de la projection : le périmètre se relit sous le verrou de l’intervention ; un responsable dont l’affectation est retirée pendant sa demande reçoit 404, sans écriture', async () => {
      const { it } = await preparer({ planifiee: { etat: 'PLANIFIEE' } });
      const { id, projectionId } = it.planifiee;
      assert.equal((await fiche(id, 'RESP')).status, 200, 'RESP, affecté, voit l’intervention avant');
      const journalAvant = (await journal(id)).length;
      const tenue = await tenirVerrou(prisma, async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Intervention" WHERE "id" = ${id} FOR UPDATE`;
        await tx.interventionAffectation.deleteMany({ where: { interventionId: id, intervenantId: ficheResp.id } });
      }, { contexte: 'retrait de l’affectation du responsable' });
      let reponse;
      let finie = false;
      try {
        reponse = supprimer(projectionId, 'RESP').then((r) => { finie = true; return r; });
        const bloquee = await attendreArbre(prisma, tenue.pid, { fini: () => finie, requete: '"Intervention".*FOR UPDATE' });
        assert.equal(bloquee, true, 'la suppression doit attendre le verrou de l’intervention');
      } finally {
        tenue.liberer();
        await tenue.fin;
      }
      const refus = await reponse;
      assert.deepEqual([refus.status, refus.body], [404, { error: REFUS.affectation }], JSON.stringify(refus.body));
      const apres = await etat(id);
      assert.deepEqual([apres.statut, apres.planningEvent?.id, apres.affectations.map((a) => a.intervenantId)], ['PLANIFIEE', projectionId, [ficheTech.id]], 'projection gardée, seule l’affectation retirée par la transaction concurrente');
      assert.equal((await journal(id)).length, journalAvant, 'rien au journal');
      assert.equal((await fiche(id, 'RESP')).status, 404, 'RESP ne voit plus l’intervention');
    });

    // Audit des droits de #784 (T1) : la projection se relit sous le verrou de l'intervention (planning/routes.ts,
    // « avant.planningEvent?.id !== existing.id »). Deux suppressions simultanées de la même projection : la seconde attend
    // le verrou exclusif de l'intervention, puis la trouve déjà retirée et répond 404, sans seconde entrée RETRAIT_PLANNING.
    // Lecture écartée : une projection lue une seule fois, avant le verrou, qui journaliserait un second retrait de rien.
    test('suppression de la projection : deux suppressions simultanées, la seconde attend le verrou de l’intervention puis répond 404, sans seconde entrée au journal', async () => {
      const { it } = await preparer({ planifiee: { etat: 'PLANIFIEE' } });
      const { id, projectionId } = it.planifiee;
      const journalAvant = (await journal(id)).length;
      // La première suppression est jouée dans une transaction tenue ouverte, comme la route : verrou exclusif de
      // l'intervention, puis retrait de l'événement et des affectations.
      const tenue = await tenirVerrou(prisma, async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Intervention" WHERE "id" = ${id} FOR UPDATE`;
        await tx.planningEvent.deleteMany({ where: { interventionId: id } });
        await tx.interventionAffectation.deleteMany({ where: { interventionId: id } });
      }, { contexte: 'première suppression de la projection' });
      let reponse;
      let finie = false;
      try {
        reponse = supprimer(projectionId, 'SA').then((r) => { finie = true; return r; });
        const bloquee = await attendreArbre(prisma, tenue.pid, { fini: () => finie, requete: '"Intervention".*FOR UPDATE' });
        assert.equal(bloquee, true, 'la seconde suppression doit attendre le verrou de l’intervention');
      } finally {
        tenue.liberer();
        await tenue.fin;
      }
      const refus = await reponse;
      assert.deepEqual([refus.status, refus.body], [404, { error: REFUS.affectation }], JSON.stringify(refus.body));
      assert.equal((await journal(id)).length, journalAvant, 'aucune entrée RETRAIT_PLANNING pour un retrait de rien');
      assert.equal((await etat(id)).statut, 'PLANIFIEE', 'statut inchangé');
    });

    // Audit des droits de #784 (T2) : le renvoi, sous la même clé d'envoi, d'un compte rendu enregistré avant l'annulation de
    // l'affaire relit ce compte rendu (200, dejaEnregistre), sans rien écrire (corps de la PR : « Le renvoi d'un compte rendu
    // déjà enregistré sous la même clé d'envoi le relit encore ») ; une clé neuve reste refusée (409).
    test('compte rendu : le renvoi sous la même clé d’un compte rendu enregistré avant l’annulation de l’affaire le relit (200), sans écriture ; une clé neuve est refusée (409)', async () => {
      const cleEnvoi = randomUUID();
      const contenu = 'TEST Compte rendu renvoyé après l’annulation';
      const { devis, it } = await preparer({ enCours: { etat: 'EN_COURS' } }, { annuler: false });
      const { id } = it.enCours;
      const premier = await ok(appeler('post', `/interventions/${id}/rapports`, { contenu, cleEnvoi }, c.TECH.auth), 201);
      await ok(appeler('post', `/devis/${devis.id}/annulation`, { motif: 'TEST le client renonce à l’affaire' }));
      const relu = await sansEcriture(() => appeler('post', `/interventions/${id}/rapports`, { contenu, cleEnvoi }, c.TECH.auth), 200, undefined, 'renvoi sous la même clé');
      assert.deepEqual([relu.body.id, relu.body.dejaEnregistre], [premier.id, true], 'le compte rendu déjà enregistré est relu');
      await sansEcriture(() => appeler('post', `/interventions/${id}/rapports`, { contenu, cleEnvoi: randomUUID() }, c.TECH.auth), 409, MSG.rapport, 'clé neuve');
    });

    // N6 du contrôle : placement et modification de la projection, déjà refusés par #764, inchangés.
    test('déjà refusés, inchangés (#764) : placement et modification de la projection d’une intervention d’une affaire annulée (409, sans écriture)', async () => {
      const { A } = await jeuCommun();
      for (const cle of ENCADREMENT) {
        const aPlacer = cle === 'RESP' ? A.it.suiteResp.id : A.it.aPlanifier.id;
        await sansEcriture(() => appeler('put', `/interventions/${aPlacer}/planning`, { dateDebut: jourSociete(1), creneau: 'JOURNEE', intervenantIds: [ficheTech.id] }, c[cle].auth), 409, MSG.placement, `${cle} : placement`);
        await sansEcriture(() => appeler('patch', `/planning/events/${A.it.planifiee.projectionId}`, { dateDebut: jourSociete(1), dateFin: jourSociete(1) }, c[cle].auth), 409, MSG.placement, `${cle} : déplacement de la projection`);
      }
      // Terminée : son propre refus passe avant celui de l'affaire (#764).
      await sansEcriture(() => appeler('patch', `/planning/events/${A.it.terminee.projectionId}`, { dateDebut: jourSociete(1), dateFin: jourSociete(1) }), 409, REFUS.projectionNonPlanifiable, 'terminée : déplacement de la projection');
    });

    // ------------------------------------------------------------------------------------------------------------------
    // Audit des montants de #784 (auditeur-montants), tests proposés. Règle 4 du cadrage : le coût SAV d'une intervention
    // de l'affaire annulée est figé (N4). Trois lectures plausibles en sont séparées ici :
    //  (a) une affaire relue sans verrou pour une intervention hors de la marge du chantier (portée du verrou d'avant le
    //      lot, réservé aux suites et à l'intervention rattachée) : une saisie engagée pendant l'annulation du devis
    //      passerait et changerait le coût après l'annulation ;
    //  (b) une intervention déjà au statut « annulée » laissée hors de la garde (« Les interventions annulées avec le devis
    //      […] ne changent pas ») : l'archivage et la restauration de ses coûts, qu'aucune autre garde ne ferme, resteraient
    //      admis ;
    //  (c) la suppression de la projection ou l'annulation de l'intervention qui toucheraient ses coûts (heures et matériel,
    //      archivés ou non) : elles n'écrivent ni dans les coûts ni dans le coût lu.
    // ------------------------------------------------------------------------------------------------------------------
    const lireCoutsDe = async (id) => {
      const lu = await ok(appeler('get', `/interventions/${id}/couts`));
      return {
        heures: lu.heures.map((h) => [h.id, h.nbrHeures, h.tauxHoraireApplique, h.archivedAt !== null]).sort(),
        achats: lu.achats.map((a) => [a.id, a.montantHT, a.archivedAt !== null]).sort(),
        totalMainOeuvreHT: lu.totalMainOeuvreHT, totalMaterielHT: lu.totalMaterielHT, totalCoutsHT: lu.totalCoutsHT,
      };
    };
    const lignesCouts = async (id) => JSON.stringify({
      heures: await prisma.coutInterventionHeure.findMany({ where: { interventionId: id }, orderBy: { id: 'asc' } }),
      achats: await prisma.coutInterventionAchat.findMany({ where: { interventionId: id }, orderBy: { id: 'asc' } }),
    });

    test('coût SAV figé (audit des montants) : une saisie, une correction, un archivage ou une restauration engagés pendant l’annulation du devis attendent le verrou de l’affaire, puis sont refusés (409), sans écriture', async () => {
      const auteur = { user: { id: c.SA.id, name: c.SA.name, role: c.SA.role, accesFinance: false, permissions: [], equipeIds: [] } };
      const cas = [
        ['heures du technicien', (id) => appeler('post', `/interventions/${id}/couts/heures`, { date: jourSociete(0), nbrHeures: 0.75 }, c.TECH.auth), 'Conflit concurrent : la saisie des heures n’a pas été enregistrée.'],
        ['matériel', (id) => appeler('post', `/interventions/${id}/couts/achats`, { date: jourSociete(0), description: 'TEST Matériel pendant l’annulation', montantHT: 10, fournisseurId: fournisseur.id }), 'Conflit concurrent : l’achat n’a pas été enregistré.'],
        ['correction du matériel', (id, couts) => appeler('patch', `/interventions/${id}/couts/achats/${couts.achat.id}`, { montantHT: 90.1, motifCorrection: 'TEST correction pendant l’annulation' }), 'Conflit concurrent : la correction n’a pas été enregistrée.'],
        ['archivage du matériel', (id, couts) => appeler('post', `/interventions/${id}/couts/achats/${couts.achat.id}/archiver`, { motif: 'TEST archivage pendant l’annulation' }), MSG.couts],
        ['restauration des heures', (id, couts) => appeler('post', `/interventions/${id}/couts/heures/${couts.heureArchivee.id}/restaurer`, { motif: 'TEST restauration pendant l’annulation' }), MSG.couts],
      ];
      for (const [quoi, appel, message] of cas) {
        // Intervention ajoutée à l'affaire (ni suite, ni issue du devis : hors de la marge du chantier), avec ses coûts.
        const { devis, chantier, it } = await preparer({ couts: { etat: 'EN_COURS', couts: true } }, { annuler: false });
        const { id, couts } = it.couts;
        const avant = await lignesCouts(id);
        const journalAvant = (await journal(id)).length;
        const tenue = await tenirVerrou(prisma, (tx) => annulerDevisEnCascade(tx, devis.id, `TEST annulation pendant ${quoi}`, auteur), { contexte: `annulation du devis (${quoi})` });
        let reponse;
        let finie = false;
        try {
          reponse = appel(id, couts).then((r) => { finie = true; return r; });
          const bloquee = await attendreArbre(prisma, tenue.pid, { fini: () => finie, requete: '"Chantier".*FOR SHARE' });
          assert.equal(bloquee, true, `${quoi} : l’affaire doit être relue sous son verrou partagé, après l’annulation engagée`);
        } finally {
          tenue.liberer();
          await tenue.fin;
        }
        const refus = await reponse;
        assert.deepEqual([refus.status, refus.body], [409, { error: message }], `${quoi} : ${JSON.stringify(refus.body)}`);
        assert.equal((await prisma.chantier.findUniqueOrThrow({ where: { id: chantier.id } })).statut, 'ANNULE', `${quoi} : l’annulation est passée`);
        assert.equal(await lignesCouts(id), avant, `${quoi} : coûts inchangés`);
        assert.equal((await journal(id)).length, journalAvant, `${quoi} : rien au journal SAV`);
      }
    });

    test('coût SAV figé (audit des montants) : la suppression de la projection et l’annulation de l’intervention gardent ses heures et son matériel, archivés ou non ; annulée, ses coûts ne s’archivent ni ne se restaurent (409, sans écriture)', async () => {
      const { it } = await preparer({ couts: { etat: 'EN_COURS', couts: true } });
      const { id, projectionId, couts } = it.couts;
      const coutAvant = await lireCoutsDe(id);
      // Valeurs relues, non recalculées : 1,25 h au taux figé de 41,37 € (51,7125 €, 51,71 € au centime), 0,5 h archivée ;
      // 87,65 € de matériel, 12,40 € archivés.
      assert.deepEqual([coutAvant.totalMainOeuvreHT, coutAvant.totalMaterielHT, coutAvant.totalCoutsHT], [51.71, MATERIEL_HT, 139.36], 'coût SAV avant');
      assert.deepEqual(coutAvant.heures.map((h) => [h[1], h[3]]).sort(), [[0.5, true], [HEURES, false]], 'heures avant');
      assert.deepEqual(coutAvant.achats.map((a) => [a[1], a[2]]).sort(), [[12.4, true], [MATERIEL_HT, false]], 'matériel avant');
      const lignesAvant = await lignesCouts(id);
      // Suppression de la projection : aucune table des coûts écrite, coût lu inchangé.
      let empreinteAvant = await empreinte();
      assert.deepEqual(await ok(supprimer(projectionId, 'SA')), { success: true });
      assert.deepEqual(tablesChangees(empreinteAvant, await empreinte()), ['InterventionAffectation', 'JournalSaisieChantier', 'PlanningEvent', '_PlanningEventIntervenants'], 'suppression : tables écrites');
      assert.equal(await lignesCouts(id), lignesAvant, 'suppression : lignes de coûts inchangées');
      assert.deepEqual(await lireCoutsDe(id), coutAvant, 'suppression : coût SAV relu à l’identique');
      // Annulation de l'intervention (seule action de statut qui reste) : ni ses coûts ni le coût lu ne changent.
      empreinteAvant = await empreinte();
      assert.equal((await ok(statut(id, { statut: 'ANNULEE', motif: 'TEST annulation, coûts gardés' }, 'SA'))).statut, 'ANNULEE');
      assert.deepEqual(tablesChangees(empreinteAvant, await empreinte()), ['Intervention', 'JournalSaisieChantier'], 'annulation : tables écrites');
      assert.equal(await lignesCouts(id), lignesAvant, 'annulation : lignes de coûts inchangées');
      assert.deepEqual(await lireCoutsDe(id), coutAvant, 'annulation : coût SAV relu à l’identique');
      // Annulée, l'intervention de l'affaire annulée garde son coût figé : archivage et restauration (actes de conservation
      // qu'aucune autre garde ne ferme sur une intervention annulée) refusés à l'encadrement, sans écriture.
      for (const cle of ENCADREMENT_COUTS) {
        await sansEcriture(() => appeler('post', `/interventions/${id}/couts/heures/${couts.heure.id}/archiver`, { motif: 'TEST archivage refusé' }, c[cle].auth), 409, MSG.couts, `${cle} : heures d’une intervention annulée, archivage`);
        await sansEcriture(() => appeler('post', `/interventions/${id}/couts/heures/${couts.heureArchivee.id}/restaurer`, { motif: 'TEST restauration refusée' }, c[cle].auth), 409, MSG.couts, `${cle} : heures d’une intervention annulée, restauration`);
        await sansEcriture(() => appeler('post', `/interventions/${id}/couts/achats/${couts.achat.id}/archiver`, { motif: 'TEST archivage refusé' }, c[cle].auth), 409, MSG.couts, `${cle} : matériel d’une intervention annulée, archivage`);
        await sansEcriture(() => appeler('post', `/interventions/${id}/couts/achats/${couts.achatArchive.id}/restaurer`, { motif: 'TEST restauration refusée' }, c[cle].auth), 409, MSG.couts, `${cle} : matériel d’une intervention annulée, restauration`);
      }
      assert.deepEqual(await lireCoutsDe(id), coutAvant, 'coût SAV relu à l’identique à la fin');
    });

    // Ordre des refus sur les routes des coûts (choix par défaut, à confirmer, déclaré dans affaireAnnulee.ts et
    // MODELE-DROITS-COMPTES.md) : la garde de l'affaire (affaireSuite.ts) passe à la création avant la saisie, à
    // l'archivage et à la restauration avant le coût et le motif, et à la correction après la saisie, avant le coût.
    test('ordre des refus des coûts (audit des montants) : l’affaire avant la saisie à la création, avant le coût et le motif à l’archivage, après la saisie et avant le coût à la correction, sans écriture', async () => {
      const { A } = await jeuCommun();
      const { id, couts } = A.it.couts;
      const absent = randomUUID();
      const cas = [
        ['création d’heures, nombre hors quart d’heure', () => appeler('post', `/interventions/${id}/couts/heures`, { date: jourSociete(0), nbrHeures: 1.1 }, c.TECH.auth), 409, MSG.couts],
        ['création de matériel, montant invalide', () => appeler('post', `/interventions/${id}/couts/achats`, { date: jourSociete(0), description: 'TEST', montantHT: 'abc', fournisseurId: fournisseur.id }), 409, MSG.couts],
        ['création de matériel, fournisseur absent', () => appeler('post', `/interventions/${id}/couts/achats`, { date: jourSociete(0), description: 'TEST', montantHT: 1, fournisseurId: absent }), 409, MSG.couts],
        ['archivage d’un coût absent', () => appeler('post', `/interventions/${id}/couts/achats/${absent}/archiver`, { motif: 'TEST archivage' }), 409, MSG.couts],
        ['archivage sans motif', () => appeler('post', `/interventions/${id}/couts/achats/${couts.achat.id}/archiver`, {}), 409, MSG.couts],
        ['archivage d’un coût déjà archivé', () => appeler('post', `/interventions/${id}/couts/achats/${couts.achatArchive.id}/archiver`, { motif: 'TEST archivage' }), 409, MSG.couts],
        ['correction au montant invalide', () => appeler('patch', `/interventions/${id}/couts/achats/${couts.achat.id}`, { montantHT: 'abc', motifCorrection: 'TEST correction' }), 400, 'Montant invalide.'],
        ['correction sans champ', () => appeler('patch', `/interventions/${id}/couts/achats/${couts.achat.id}`, { motifCorrection: 'TEST correction' }), 400, 'Aucun champ à corriger.'],
        ['correction d’un coût absent', () => appeler('patch', `/interventions/${id}/couts/achats/${absent}`, { montantHT: 2, motifCorrection: 'TEST correction' }), 409, MSG.couts],
      ];
      for (const [quoi, appel, code, message] of cas) await sansEcriture(appel, code, message, quoi);
    });

    // Garde de minuit (« Ma journée » se lit au jour de la société) : à moins de deux minutes de minuit, attendre le jour
    // suivant, pour que les placements et la lecture tombent le même jour.
    async function horsDuPassageDeMinuit() {
      const parties = new Intl.DateTimeFormat('en-GB', { timeZone: FUSEAU, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date());
      const valeur = (type) => Number(parties.find((partie) => partie.type === type).value);
      const reste = 86_400_000 - ((valeur('hour') * 60 + valeur('minute')) * 60 + valeur('second')) * 1000;
      if (reste < 120_000) await new Promise((r) => setTimeout(r, reste + 2_000));
    }
  });
}

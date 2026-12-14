// Lot QL-2 : site d'une intervention ou d'un contrat de maintenance renseigné après coup (cadrage QL-2 du 14-12-2026,
// sections 3 et 5, critères 1 à 5 ; contrôle de cohérence avant le code, B1 et B2 appliqués, N3, N5, N7, N9, N10, N13).
//
// Décision appliquée : réponse de Nelson du 14-12-2026 (13:03:02 UTC) à la carte QL-2 (« Comment facturer des travaux d'un
// particulier quand l'intervention n'a pas de site ? »), option « Lot pour renseigner le site après » ; textes de la carte rédigés par
// Claude Code, seul le choix est de Nelson : « Un lot ajoute une modification du site d'une intervention ou d'un contrat de
// maintenance, journalisée, avant la mise en service. » Raison donnée : « La voie existante ne couvre pas l'intervention terminée, cas ordinaire au moment de facturer. » Elle tranche
// N-28. S'y ajoutent QF-2 A (13-12-2026) et QL-1 (14-12-2026, « Rappel et site du contrat ») : la facture d'un particulier
// copie à l'émission le lieu tiré du site de l'affaire, et son brouillon porte un signal non bloquant quand aucun lieu ne
// serait copié.
//
// Règles éprouvées (choix par défaut du cadrage, à confirmer, sauf la décision citée) :
//  - POST /api/interventions/:id/site, corps { siteId } : l'encadrement du SAV (création d'une intervention :
//    l'administration, directeur compris, le conducteur dans son périmètre, l'assistante technique) ; les autres types de
//    compte 403, hors périmètre 404 ; une clé d'intégration et un appel sans session 401 ; tout statut sauf « Annulée »
//    (terminée comprise) ; seulement sans site ; refusé pour l'intervention d'une affaire annulée (B1), pour la visite d'un
//    contrat annulé et pour un client désactivé (N10) ; site du client de l'intervention ; sous verrou de la ligne ; journal
//    SAV `SITE_RENSEIGNE`, auteur, instantanés avant et après de même forme, motif automatique « Site renseigné : <nom>
//    (<ville>) » (B2) ;
//  - POST /api/contrats-maintenance/:id/site, corps { siteId } : l'administration et l'assistante technique ; tout statut
//    sauf « Annulé » (actif, suspendu et clos compris, N7) ; seulement sans site ; client désactivé refusé ; journal du contrat
//    `SITE_RENSEIGNE`, motif automatique, qu'exige la base (migration 20261007120000) ; les visites générées ensuite
//    portent le site, celles déjà créées non (N5) ;
//  - facturation : aucune copie ni aucune pièce émise ne change ; le brouillon perd son signal « Lieu des travaux absent » et
//    l'émission copie le site (critères 3 et 4) ; aucun montant ne change (critère 5).
//
// Messages exacts : ceux du cadrage quand il les donne (« L’intervention a déjà un site. », « Site introuvable. » du contrat,
// refus du contrat annulé, refus de l'affaire annulée de B1) ; sinon ceux du code livré (aa26fb5), relus au caractère près.
//
// Chaque refus est prouvé sans aucune écriture (empreinte de toute la base, chaque table, contenu compris). Chaque saisie
// admise, par sa réponse, par la base (seules la ligne visée et le journal changent) et par le journal, relu en base et par
// l'API (N13 : le journal n'est pas affiché à l'écran). Fichier propre au lot, sur sa base jetable copiée du modèle migré
// (banc de aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, REFUS, banc, fr, texteDuPdf } from './aides/facture-echeance.mjs';
import { LIEU_DES_TRAVAUX, LIEU_NUL, SIGNAL_LIEU, ligneLieuSite, outilsFe2c } from './aides/en-tete-facture.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot QL-2 : site d’une intervention ou d’un contrat de maintenance renseigné après coup — droits, refus, journal, verrou, signal du brouillon et copie à l’émission';

// Messages exacts (apostrophe typographique).
const MSG = {
  // Intervention.
  roleIntervention: 'Saisie du site réservée à l’encadrement SAV.',
  commercial: 'Accès non autorisé pour un compte commercial.',
  interventionIntrouvable: 'Intervention introuvable.',
  interventionAnnulee: 'Une intervention annulée ne reçoit plus de site.',
  interventionDejaSite: 'L’intervention a déjà un site.',
  affaireAnnulee: 'L’affaire de cette intervention est annulée : son site ne peut plus être renseigné.',
  visiteContratAnnule: 'Le contrat de cette visite a été annulé avec son devis : le site de la visite ne se renseigne plus.',
  clientDesactiveIntervention: 'Le client de cette intervention est désactivé : réactivez-le avant de renseigner son site.',
  siteAbsentIntervention: 'Choisissez le site de l’intervention.',
  siteIntrouvableIntervention: 'Site introuvable pour ce client.',
  // Contrat de maintenance.
  roleContrat: REFUS.garde,
  contratIntrouvable: 'Contrat de maintenance introuvable.',
  contratAnnule: 'Ce contrat a été annulé avec son devis : il ne se modifie plus.',
  contratDejaSite: 'Le contrat a déjà un site.',
  clientDesactiveContrat: 'Le client de ce contrat est désactivé : réactivez-le avant de renseigner son site.',
  siteAbsentContrat: 'Choisissez le site du contrat.',
  siteIntrouvableContrat: 'Site introuvable.',
};
const ACTION = 'SITE_RENSEIGNE';
// B2 du contrôle de cohérence, option (b) : motif automatique, même texte pour l'intervention et le contrat.
const motifAttendu = (site) => `Site renseigné : ${site.nom} (${site.ville})`;
// Encadrement du SAV (estEncadrementCoutIntervention) : l'administration, l'assistante technique, le conducteur.
const ENCADREMENT_SAV = [...ADMINISTRATION, ...ASSISTANTES, 'CT'];
// Refusés de la route de l'intervention : le message de la garde du rôle, ou celui du commercial (blockCommercial).
const REFUSES_INTERVENTION = [['TECH', MSG.roleIntervention], ['RESP', MSG.roleIntervention], ['DC', MSG.roleIntervention], ['AC', MSG.roleIntervention], ['CPT', MSG.roleIntervention], ['COM', MSG.commercial]];
// Gestion des contrats (requireGestionContrats) : l'administration et l'assistante technique ; les autres, 403.
const GESTION_CONTRATS = [...ADMINISTRATION, ...ASSISTANTES];
const REFUSES_CONTRAT = ['CT', 'RESP', 'DC', 'AC', 'CPT', 'TECH', 'COM'];

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('ql2_site');
    const o = outilsFe2c(b);

    // --- Sites types (adresses et villes distinctes : une copie du mauvais site se voit) ---
    const SITE_FACTURATION = { nom: 'TEST Domicile QL-2', adresse: '3 rue des Factures', codePostal: '14000', ville: 'Caen', estSiteFacturation: true };
    const SITE_TRAVAUX = { nom: 'TEST Maison de campagne QL-2', adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' };
    const SITE_GARAGE = { nom: 'TEST Garage QL-2', adresse: '21 chemin du Garage', codePostal: '14400', ville: 'Bayeux' };
    const SITE_AUTRE_CLIENT = { nom: 'TEST Site d’un autre client QL-2', adresse: '5 quai Étranger', codePostal: '76600', ville: 'Le Havre', estSiteFacturation: true };

    // Client particulier (nom complet, sans SIREN, type « Particulier ») ou professionnel (SIREN tiré au hasard), et ses sites,
    // créés par l'API dans l'ordre donné.
    const client = async ({ particulier = true, sites = [SITE_FACTURATION, SITE_TRAVAUX, SITE_GARAGE], libelle }) => {
      let cree;
      for (let essai = 1; ; essai += 1) {
        const corps = particulier
          ? { raisonSociale: `TEST QL-2 particulier ${libelle} ${b.suffixe()}`, typeClient: 'PARTICULIER' }
          : { raisonSociale: `TEST QL-2 professionnel ${libelle} ${b.suffixe()}`, siren: b.sirenLibre() };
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
    let fiche = null;
    before(async () => {
      c.part = await client({ libelle: 'principal' });
      [c.facturation, c.travaux, c.garage] = c.part.sites;
      c.autre = await client({ libelle: 'autre client', sites: [SITE_AUTRE_CLIENT] });
      [c.siteAutreClient] = c.autre.sites;
      // Fiche du technicien TECH : les interventions placées lui sont affectées (son périmètre), pour que son refus vienne du rôle.
      fiche = await b.prisma.intervenant.create({ data: { nom: `TEST QL-2 technicien ${b.suffixe()}`, role: 'Technicien', tauxHoraireCharge: 40, userId: b.comptes.TECH.id } });
    });

    // --- Appels ---
    const auteur = (code) => (code === 'SA' ? { id: b.secours.id, name: b.secours.name } : { id: b.comptes[code].id, name: b.comptes[code].name });
    const routeSite = (type, id) => (type === 'intervention' ? `/interventions/${id}/site` : `/contrats-maintenance/${id}/site`);
    const renseigner = (type, id, corps, auth = b.par('SA')) => b.appeler('post', routeSite(type, id), corps, auth);

    // Intervention créée par l'API (par SA, ou par le compte donné), sans site sauf demande.
    const intervention = async (cl = c.part.client, { siteId = null, code = 'SA', chantierId = null } = {}) => b.ok(b.appeler('post', '/interventions', {
      clientId: cl.id, titre: `TEST QL-2 intervention ${b.suffixe()}`, ...(siteId ? { siteId } : {}), ...(chantierId ? { chantierId } : {}),
    }, b.par(code)), 201);
    // Placement, démarrage, compte rendu, clôture sans signature : l'intervention passe par chaque statut, par l'API.
    const planifier = (id) => b.ok(b.appeler('put', `/interventions/${id}/planning`, { dateDebut: fr(b.jour), creneau: 'JOURNEE', intervenantIds: [fiche.id] }));
    const demarrer = async (id) => { await planifier(id); await b.ok(b.appeler('patch', `/interventions/${id}/statut`, { statut: 'EN_COURS' })); };
    const terminer = async (id) => {
      await demarrer(id);
      await b.ok(b.appeler('post', `/interventions/${id}/rapports`, { contenu: 'TEST Compte rendu QL-2', cleEnvoi: randomUUID() }), 201);
      await b.ok(b.appeler('patch', `/interventions/${id}/statut`, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' }));
    };
    const annulerIntervention = (id) => b.ok(b.appeler('patch', `/interventions/${id}/statut`, { statut: 'ANNULEE', motif: 'TEST annulation QL-2' }));
    const contrat = async (cl = c.part.client, { siteId = null, code = 'SA' } = {}) => b.ok(b.appeler('post', '/contrats-maintenance', {
      clientId: cl.id, titre: `TEST QL-2 contrat ${b.suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025', ...(siteId ? { siteId } : {}),
    }, b.par(code)), 201);
    const statutContrat = (id, statut) => b.ok(b.appeler('patch', `/contrats-maintenance/${id}/statut`, { statut, motif: `TEST passage à ${statut} QL-2` }));
    const desactiver = (cl) => b.ok(b.appeler('delete', `/clients/${cl.id}`));
    const reactiver = (cl) => b.ok(b.appeler('put', `/clients/${cl.id}`, { actif: true }));

    // --- Lectures en base (SQL brut) ---
    const ligne = async (type, id) => (await b.sql.query(`SELECT "siteId", "statut" FROM "${type === 'intervention' ? 'Intervention' : 'ContratMaintenance'}" WHERE "id" = $1`, [id])).rows[0];
    const journal = async (type, id) => (await b.sql.query(`SELECT "id", "cible", "cibleId", "action", "auteurId", "auteurNom", "avant", "apres", "motif", "interventionId",
      "contratMaintenanceId", "chantierId" FROM "JournalSaisieChantier" WHERE "${type === 'intervention' ? 'interventionId' : 'contratMaintenanceId'}" = $1 ORDER BY "createdAt", "id"`, [id])).rows;
    const siteCourt = (site) => ({ id: site.id, nom: site.nom, ville: site.ville });

    // Saisie admise : réponse 200 (la ligne avec son site), seules la ligne visée et le journal des saisies changent (empreinte
    // de toute la base : aucune facture, aucun montant), le site relu en base, une seule entrée nouvelle au journal, au nom de
    // l'auteur, motif automatique, instantanés avant et après de même forme qui ne diffèrent que par le site (et la date de mise
    // à jour). Lectures écartées : une entrée sans auteur ou sans motif ; un instantané d'une autre forme (N13) ; une écriture
    // d'une autre table (facture, copie, visite) ; un site autre que celui demandé.
    const admis = async (type, id, site, code = 'SA', quoi = `${type}, ${code}`) => {
      const empreinteAvant = await b.empreinte();
      const journalAvant = await journal(type, id);
      const res = await renseigner(type, id, { siteId: site.id }, b.par(code));
      assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
      assert.equal(res.body.id, id, `${quoi} : réponse`);
      assert.equal(res.body.siteId, site.id, `${quoi} : site rendu`);
      assert.deepEqual(res.body.site, siteCourt(site), `${quoi} : site rendu (nom, ville)`);
      // Données rendues (audit des droits de #902, T1) : le client se réduit à son identifiant et à sa raison sociale (et à son
      // état pour un contrat), sans aucune autre relation (contact, affaire, affectations, comptes rendus) : ni coordonnées du
      // client, données personnelles d'un particulier comprises, ni contact. Lecture écartée : un instantané élargi au client entier.
      const clesClient = type === 'intervention' ? ['id', 'raisonSociale'] : ['actif', 'id', 'raisonSociale'];
      assert.deepEqual(Object.keys(res.body.client).sort(), clesClient, `${quoi} : client rendu réduit`);
      for (const relation of ['contact', 'chantier', 'affectations', 'rapports', 'planningEvent', 'contratMaintenance']) assert.ok(!(relation in res.body), `${quoi} : ${relation} non rendu`);
      assert.deepEqual(tablesChangees(empreinteAvant, await b.empreinte()), [type === 'intervention' ? 'Intervention' : 'ContratMaintenance', 'JournalSaisieChantier'], `${quoi} : tables écrites`);
      assert.equal((await ligne(type, id)).siteId, site.id, `${quoi} : site en base`);
      const entrees = await journal(type, id);
      assert.equal(entrees.length, journalAvant.length + 1, `${quoi} : une seule entrée nouvelle`);
      const entree = entrees.at(-1);
      const { id: auteurId, name: auteurNom } = auteur(code);
      assert.deepEqual(
        { cible: entree.cible, cibleId: entree.cibleId, action: entree.action, auteurId: entree.auteurId, auteurNom: entree.auteurNom, motif: entree.motif, interventionId: entree.interventionId, contratMaintenanceId: entree.contratMaintenanceId, chantierId: entree.chantierId },
        { cible: type === 'intervention' ? 'INTERVENTION' : 'CONTRAT', cibleId: id, action: ACTION, auteurId, auteurNom, motif: motifAttendu(site), interventionId: type === 'intervention' ? id : null, contratMaintenanceId: type === 'intervention' ? null : id, chantierId: null },
        `${quoi} : entrée du journal`,
      );
      assert.deepEqual(Object.keys(entree.avant).sort(), Object.keys(entree.apres).sort(), `${quoi} : instantanés de même forme`);
      assert.deepEqual([entree.avant.siteId, entree.avant.site], [null, null], `${quoi} : avant, sans site`);
      assert.deepEqual([entree.apres.siteId, entree.apres.site], [site.id, siteCourt(site)], `${quoi} : après, le site`);
      for (const [nom, instantane] of [['avant', entree.avant], ['après', entree.apres]]) assert.deepEqual(Object.keys(instantane.client).sort(), clesClient, `${quoi} : client réduit dans l’instantané ${nom}`);
      const differents = Object.keys(entree.apres).filter((cle) => JSON.stringify(entree.avant[cle]) !== JSON.stringify(entree.apres[cle])).sort();
      assert.deepEqual(differents.filter((cle) => cle !== 'updatedAt'), ['site', 'siteId'], `${quoi} : seul le site change dans l’instantané`);
      return { res, entree };
    };
    // Refus sans écriture : statut, message exact, empreinte de toute la base inchangée ; le site de la ligne relu (s'il y en a).
    const refuse = async (type, id, corps, code, statut, message, quoi) => {
      const avant = id ? await ligne(type, id) : null;
      await b.refuse(() => renseigner(type, id, corps, code === null ? null : (typeof code === 'string' ? b.par(code) : code)), statut, message, quoi);
      if (avant) assert.deepEqual(await ligne(type, id), avant, `${quoi} : ligne inchangée`);
    };

    // -------------------------------------------------------------------------------------------------------------------
    // Critère 1 : intervention terminée sans site
    // -------------------------------------------------------------------------------------------------------------------
    // Cadrage, section 3.1 : « tout statut sauf « Annulée » (409) : terminée comprise, cas ordinaire au moment de facturer » ;
    // critère 1 : « le journal SAV porte l'entrée avec l'auteur et le site ; le bon d'intervention le montre ». Le journal
    // est relu par l'API (N13), entrée la plus récente en tête ; le PDF du compte rendu lit le site en direct. Lectures
    // écartées : une intervention terminée refusée (lecture « figée à la clôture ») ; un journal sans le site ; un bon qui
    // garderait l'absence de site.
    test('une intervention terminée sans site reçoit le site par l’encadrement SAV : réponse, base, journal SAV (auteur, motif, avant et après) relu par l’API, bon d’intervention qui imprime le site (critère 1)', async () => {
      const it = await intervention();
      await terminer(it.id);
      assert.equal((await ligne('intervention', it.id)).statut, 'TERMINEE', 'témoin : terminée');
      const avantPdf = await texteDuPdf(await b.ok(b.appeler('get', `/interventions/${it.id}/document.pdf`)));
      assert.ok(!avantPdf.includes(`Site : ${c.travaux.nom}`), 'témoin : le bon n’imprime aucun site');
      await admis('intervention', it.id, c.travaux, 'SA');
      const lus = await b.ok(b.appeler('get', `/interventions/${it.id}/journal-saisies`));
      assert.deepEqual({ action: lus[0].action, motif: lus[0].motif, auteurNom: lus[0].auteurNom, cible: lus[0].cible }, { action: ACTION, motif: 'Site renseigné : TEST Maison de campagne QL-2 (Saint-Lô)', auteurNom: b.secours.name, cible: 'INTERVENTION' }, 'journal lu par l’API');
      assert.deepEqual(lus[0].apres.site, siteCourt(c.travaux), 'journal lu par l’API : le site après');
      const fiche = await b.ok(b.appeler('get', `/interventions/${it.id}`));
      assert.deepEqual([fiche.statut, fiche.site?.id, fiche.site?.nom], ['TERMINEE', c.travaux.id, c.travaux.nom], 'fiche : terminée, avec son site');
      const pdf = await texteDuPdf(await b.ok(b.appeler('get', `/interventions/${it.id}/document.pdf`)));
      assert.ok(pdf.includes(`Site : ${c.travaux.nom}`), `bon d’intervention : « Site : ${c.travaux.nom} » attendu : ${pdf}`);
      assert.ok(pdf.includes('8 allée des Travaux') && pdf.includes('Saint-Lô'), 'bon d’intervention : adresse du site');
    });

    // Cadrage, section 3.1 : tout statut sauf « Annulée ». À planifier, planifiée, en cours : admis ; annulée : 409 (message
    // exact), sans écriture. Écarte une saisie limitée à la terminée, ou ouverte à l'annulée.
    test('intervention à planifier, planifiée ou en cours : admise ; annulée : 409, sans écriture (section 3.1)', async () => {
      const aPlanifier = await intervention();
      const planifiee = await intervention();
      await planifier(planifiee.id);
      const enCours = await intervention();
      await demarrer(enCours.id);
      const annulee = await intervention();
      await annulerIntervention(annulee.id);
      assert.deepEqual(await Promise.all([aPlanifier, planifiee, enCours, annulee].map(async (i) => (await ligne('intervention', i.id)).statut)), ['A_PLANIFIER', 'PLANIFIEE', 'EN_COURS', 'ANNULEE'], 'témoin : statuts');
      await admis('intervention', aPlanifier.id, c.travaux, 'SA', 'à planifier');
      await admis('intervention', planifiee.id, c.garage, 'SA', 'planifiée');
      await admis('intervention', enCours.id, c.facturation, 'SA', 'en cours');
      await refuse('intervention', annulee.id, { siteId: c.travaux.id }, 'SA', 409, MSG.interventionAnnulee, 'annulée');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Critère 2 : droits de la route de l'intervention
    // -------------------------------------------------------------------------------------------------------------------
    // Cadrage, section 3.1 : « droits : ceux de la création d'une intervention (encadrement SAV, estEncadrementCoutIntervention),
    // dans le périmètre de lecture du compte (404 hors périmètre) ; technicien et commercial refusés (403), clé d'intégration
    // non admise » ; N3 : responsable, directeur commercial, assistante commerciale, comptable 403, sans lecture préalable.
    // Chaque compte de l'encadrement renseigne une intervention neuve (le conducteur, celle qu'il a créée : son périmètre),
    // journal à son nom. Lectures écartées : une route ouverte au responsable ou au technicien affecté ; un conducteur admis
    // hors de son périmètre ; une clé admise.
    test('droits : l’administration, l’assistante technique et le conducteur (dans son périmètre) renseignent le site, journal à leur nom ; technicien, responsable, directeur commercial, assistante commerciale, comptable et commercial 403 ; conducteur hors périmètre 404 ; clé d’intégration et sans session 401 ; rien d’écrit sur un refus (critère 2)', async () => {
      for (const code of ENCADREMENT_SAV) {
        const it = await intervention(c.part.client, { code: code === 'CT' ? 'CT' : 'SA' });
        await admis('intervention', it.id, c.travaux, code);
      }
      const it = await intervention();
      // Placée et affectée à la fiche de TECH : le technicien affecté est refusé par son rôle, avant le périmètre.
      await planifier(it.id);
      assert.equal((await b.ok(b.appeler('get', `/interventions/${it.id}`, undefined, b.par('TECH')))).id, it.id, 'témoin : dans le périmètre du technicien');
      for (const [code, message] of REFUSES_INTERVENTION) await refuse('intervention', it.id, { siteId: c.travaux.id }, code, 403, message, `${code} : 403`);
      // Conducteur hors périmètre : intervention créée par SA, sans chantier ni affectation à sa fiche.
      await refuse('intervention', it.id, { siteId: c.travaux.id }, 'CT', 404, MSG.interventionIntrouvable, 'CT hors périmètre : 404');
      await refuse('intervention', randomUUID(), { siteId: c.travaux.id }, 'SA', 404, MSG.interventionIntrouvable, 'intervention inexistante : 404');
      const cle = await o.cleIntegration();
      await refuse('intervention', it.id, { siteId: c.travaux.id }, b.entete(cle.apiKey), 401, REFUS.session, 'clé d’intégration : 401');
      await refuse('intervention', it.id, { siteId: c.travaux.id }, null, 401, REFUS.authentification, 'sans session : 401');
      assert.equal((await ligne('intervention', it.id)).siteId, null, 'toujours sans site');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Refus d'état et de saisie (intervention)
    // -------------------------------------------------------------------------------------------------------------------
    // Cadrage, section 3.1 : « seulement si l'intervention n'a pas de site (siteId nul) : sinon 409 (« L’intervention a déjà un
    // site. ») ; une correction d'un site existant reste hors périmètre » ; « le site doit appartenir au client de
    // l'intervention (404) ». Corps sans site, d'un site blanc ou d'un autre type : 400. Site d'un autre client, site inexistant :
    // 404. Une intervention créée avec son site, et une intervention dont le site vient d'être renseigné, refusent toute
    // nouvelle saisie (le même site compris). Lectures écartées : une correction admise ; un site d'un autre client admis ; un
    // site vide qui effacerait le site.
    test('intervention qui a déjà un site (dès la création ou renseigné) : 409, même pour le même site ; site absent, blanc ou d’un autre type : 400 ; site d’un autre client ou inexistant : 404 ; rien d’écrit (section 3.1, critère 2)', async () => {
      const creeeAvecSite = await intervention(c.part.client, { siteId: c.garage.id });
      await refuse('intervention', creeeAvecSite.id, { siteId: c.travaux.id }, 'SA', 409, MSG.interventionDejaSite, 'créée avec son site');
      const renseignee = await intervention();
      await admis('intervention', renseignee.id, c.travaux);
      for (const site of [c.garage, c.travaux]) await refuse('intervention', renseignee.id, { siteId: site.id }, 'SA', 409, MSG.interventionDejaSite, `déjà renseignée, ${site.nom}`);
      await refuse('intervention', renseignee.id, {}, 'SA', 409, MSG.interventionDejaSite, 'déjà renseignée, corps vide (l’état avant la saisie)');
      const sansSite = await intervention();
      for (const [quoi, corps] of [['corps vide', {}], ['site nul', { siteId: null }], ['site blanc', { siteId: '   ' }], ['site nombre', { siteId: 12 }], ['site tableau', { siteId: [c.travaux.id] }]]) {
        await refuse('intervention', sansSite.id, corps, 'SA', 400, MSG.siteAbsentIntervention, quoi);
      }
      await refuse('intervention', sansSite.id, { siteId: c.siteAutreClient.id }, 'SA', 404, MSG.siteIntrouvableIntervention, 'site d’un autre client');
      await refuse('intervention', sansSite.id, { siteId: randomUUID() }, 'SA', 404, MSG.siteIntrouvableIntervention, 'site inexistant');
      await admis('intervention', sansSite.id, c.garage, 'SA', 'témoin : un site du client est admis');
    });

    // Identifiant entouré d'espaces : rogné (siteIdSaisi). Écarte un refus 404 d'un identifiant valide copié avec ses blancs.
    test('identifiant de site entouré d’espaces : rogné et admis', async () => {
      const it = await intervention();
      const res = await renseigner('intervention', it.id, { siteId: `  ${c.travaux.id}  ` });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal((await ligne('intervention', it.id)).siteId, c.travaux.id);
    });

    // B1 du contrôle de cohérence (réponse 4 de Nelson du 05-12-2026, affaireAnnulee.ts) : l'intervention d'une affaire annulée
    // est refusée (409, forme commune « L’affaire de cette intervention est annulée : … »), sans écriture ; une intervention
    // d'une affaire en cours est admise (témoin). L'affaire s'obtient comme dans l'application : devis signé converti en
    // chantier, intervention ajoutée, puis annulation du devis. Écarte une saisie admise sur une affaire annulée.
    test('intervention d’une affaire annulée : 409 (refus de l’affaire), sans écriture ; affaire en cours, témoin, admise (B1)', async () => {
      const affaire = async (annuler) => {
        const devis = await b.ok(b.appeler('post', '/devis', { clientId: b.client.id, objet: `TEST QL-2 affaire ${b.suffixe()}`, lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
        await b.ok(b.appeler('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' }));
        await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire QL-2', confirme: true }), 201);
        const chantier = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' }), 201);
        const it = await intervention(b.client, { chantierId: chantier.id });
        if (annuler) {
          await b.ok(b.appeler('post', `/devis/${devis.id}/annulation`, { motif: 'TEST le client renonce QL-2' }));
          assert.equal((await b.prisma.chantier.findUniqueOrThrow({ where: { id: chantier.id } })).statut, 'ANNULE', 'témoin : affaire annulée');
        }
        return it;
      };
      const [siteClient] = await b.prisma.clientSite.findMany({ where: { clientId: b.client.id } });
      const annulee = await affaire(true);
      assert.deepEqual([(await ligne('intervention', annulee.id)).statut, (await ligne('intervention', annulee.id)).siteId], ['A_PLANIFIER', null], 'témoin : laissée à planifier, sans site');
      for (const code of ['SA', 'AD', 'DIR', 'AT']) await refuse('intervention', annulee.id, { siteId: siteClient.id }, code, 409, MSG.affaireAnnulee, `${code} : affaire annulée`);
      await refuse('intervention', annulee.id, {}, 'SA', 409, MSG.affaireAnnulee, 'affaire annulée avant la saisie (corps vide)');
      const enCours = await affaire(false);
      await admis('intervention', enCours.id, { id: siteClient.id, nom: siteClient.nom, ville: siteClient.ville }, 'SA', 'témoin : affaire en cours');
    });

    // N10 du contrôle : la visite d'un contrat annulé est refusée (sa facture l'est aussi). La visite est terminée avant
    // l'annulation du devis (une visite non réalisée est annulée avec le contrat ; une visite terminée reste) : seul le contrat
    // annulé la refuse. Le contrat annulé lui-même est refusé (REFUS_CONTRAT_ANNULE). Écarte une visite d'un contrat annulé
    // admise parce qu'elle n'est pas elle-même annulée.
    test('visite terminée d’un contrat annulé avec son devis : 409 (contrat annulé), sans écriture ; le contrat annulé : 409 (N10, section 3.2)', async () => {
      const { client: pro, sites: [siteFacturationPro, siteChantierPro] } = await client({ particulier: false, libelle: 'contrat annulé', sites: [{ ...SITE_FACTURATION, nom: 'TEST Siège QL-2' }, SITE_TRAVAUX] });
      const devis = await b.ok(b.appeler('post', '/devis', { clientId: pro.id, objet: `TEST QL-2 contrat annulé ${b.suffixe()}`, lignes: [{ designation: 'TEST Maintenance', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
      await b.ok(b.appeler('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' }));
      await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire QL-2', confirme: true }), 201);
      const cm = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CONTRAT', periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025' }), 201);
      assert.equal((await ligne('contrat', cm.id)).siteId, null, 'témoin : contrat sans site');
      const visite = await b.ok(b.appeler('post', `/contrats-maintenance/${cm.id}/generer-intervention`, {}), 201);
      await terminer(visite.id);
      await b.ok(b.appeler('post', `/devis/${devis.id}/annulation`, { motif: 'TEST le client renonce au contrat QL-2' }));
      assert.deepEqual([(await ligne('contrat', cm.id)).statut, (await ligne('intervention', visite.id)).statut, (await ligne('intervention', visite.id)).siteId], ['ANNULE', 'TERMINEE', null], 'témoin : contrat annulé, visite terminée sans site');
      for (const code of ['SA', 'AT']) {
        await refuse('intervention', visite.id, { siteId: siteChantierPro.id }, code, 409, MSG.visiteContratAnnule, `${code} : visite du contrat annulé`);
        await refuse('contrat', cm.id, { siteId: siteChantierPro.id }, code, 409, MSG.contratAnnule, `${code} : contrat annulé`);
      }
      // Ordre : le contrat annulé passe avant la saisie et avant le client désactivé.
      await refuse('intervention', visite.id, {}, 'SA', 409, MSG.visiteContratAnnule, 'visite du contrat annulé, corps vide');
      await refuse('contrat', cm.id, {}, 'SA', 409, MSG.contratAnnule, 'contrat annulé, corps vide');
      await desactiver(pro);
      await refuse('intervention', visite.id, { siteId: siteFacturationPro.id }, 'SA', 409, MSG.visiteContratAnnule, 'visite du contrat annulé, client désactivé');
      await refuse('contrat', cm.id, { siteId: siteFacturationPro.id }, 'SA', 409, MSG.contratAnnule, 'contrat annulé, client désactivé');
    });

    // N10 du contrôle (« client désactivé : décider ») : le code refuse, comme la création d'une suite ; la fiche réactivée, la
    // même saisie est admise (témoin). Écarte une saisie admise sur la fiche d'un client désactivé.
    test('client désactivé : intervention et contrat refusés (409), sans écriture ; la fiche réactivée, la saisie est admise (N10)', async () => {
      const { client: cl, sites: [, travaux] } = await client({ libelle: 'désactivé' });
      const it = await intervention(cl);
      const cm = await contrat(cl);
      await desactiver(cl);
      assert.equal((await b.prisma.client.findUniqueOrThrow({ where: { id: cl.id } })).actif, false, 'témoin : fiche désactivée');
      for (const code of ['SA', 'AT']) {
        await refuse('intervention', it.id, { siteId: travaux.id }, code, 409, MSG.clientDesactiveIntervention, `${code} : intervention`);
        await refuse('contrat', cm.id, { siteId: travaux.id }, code, 409, MSG.clientDesactiveContrat, `${code} : contrat`);
      }
      // Ordre : le client désactivé passe avant la saisie du site.
      await refuse('intervention', it.id, {}, 'SA', 409, MSG.clientDesactiveIntervention, 'intervention, corps vide');
      await refuse('contrat', cm.id, {}, 'SA', 409, MSG.clientDesactiveContrat, 'contrat, corps vide');
      await reactiver(cl);
      await admis('intervention', it.id, travaux, 'SA', 'témoin : intervention après réactivation');
      await admis('contrat', cm.id, travaux, 'SA', 'témoin : contrat après réactivation');
    });

    // Ordre des refus (en-tête du code, cadrage et B1) : rôle (403), périmètre (404), état propre à l'action (annulée, puis site
    // déjà renseigné), affaire annulée, contrat annulé, client désactivé, puis la saisie (400 site absent, 404 site d'un autre
    // client). Chaque cas réunit deux causes : la première l'emporte. Écarte une lecture de la saisie avant le droit (un 400
    // qui masquerait un 403 ou un 404) et un état lu avant le périmètre.
    test('ordre des refus de l’intervention : rôle, périmètre, annulée, site déjà renseigné, client désactivé, puis la saisie ; sans écriture', async () => {
      const { client: cl, sites: [, travaux, garage] } = await client({ libelle: 'ordre' });
      const annuleeAvecSite = await intervention(cl, { siteId: garage.id });
      await annulerIntervention(annuleeAvecSite.id);
      const avecSite = await intervention(cl, { siteId: garage.id });
      const sansSite = await intervention(cl);
      await desactiver(cl);
      const cas = [
        ['technicien, intervention annulée, corps vide', annuleeAvecSite.id, {}, 'TECH', 403, MSG.roleIntervention],
        ['commercial, intervention annulée, corps vide', annuleeAvecSite.id, {}, 'COM', 403, MSG.commercial],
        ['conducteur hors périmètre, intervention annulée, corps vide', annuleeAvecSite.id, {}, 'CT', 404, MSG.interventionIntrouvable],
        ['annulée qui a un site, client désactivé', annuleeAvecSite.id, { siteId: travaux.id }, 'SA', 409, MSG.interventionAnnulee],
        ['site déjà renseigné, client désactivé, corps vide', avecSite.id, {}, 'SA', 409, MSG.interventionDejaSite],
        ['client désactivé, site d’un autre client', sansSite.id, { siteId: c.siteAutreClient.id }, 'SA', 409, MSG.clientDesactiveIntervention],
        ['conducteur hors périmètre, client désactivé, corps vide', sansSite.id, {}, 'CT', 404, MSG.interventionIntrouvable],
      ];
      for (const [quoi, id, corps, code, statut, message] of cas) await refuse('intervention', id, corps, code, statut, message, quoi);
      await reactiver(cl);
      await refuse('intervention', sansSite.id, {}, 'SA', 400, MSG.siteAbsentIntervention, 'fiche réactivée : la saisie');
    });

    // Devis signé d'un client, prêt à convertir (comme dans l'application : envoyé, puis signé).
    const devisSigne = async (cl, objet) => {
      const devis = await b.ok(b.appeler('post', '/devis', { clientId: cl.id, objet: `TEST QL-2 ${objet} ${b.suffixe()}`, lignes: [{ designation: 'TEST Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }), 201);
      await b.ok(b.appeler('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' }));
      await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire QL-2', confirme: true }), 201);
      return devis;
    };

    // Ordre des refus (suite ; en-tête du code : « affaire annulée, contrat annulé, client désactivé, puis la saisie ») :
    // l'affaire annulée l'emporte sur le client désactivé et sur la saisie, pour chaque compte de l'encadrement qui la voit.
    // Lecture écartée : le client désactivé lu avant l'affaire, qui donnerait un remède (« réactivez-le ») sans effet, puisque
    // l'affaire annulée refuserait encore.
    test('ordre des refus de l’intervention : l’affaire annulée avant le client désactivé et la saisie ; sans écriture', async () => {
      const { client: cl, sites: [, travaux] } = await client({ libelle: 'affaire annulée et désactivé' });
      const devis = await devisSigne(cl, 'affaire et client désactivé');
      const chantier = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' }), 201);
      const it = await intervention(cl, { chantierId: chantier.id });
      await b.ok(b.appeler('post', `/devis/${devis.id}/annulation`, { motif: 'TEST le client renonce QL-2 (ordre)' }));
      await desactiver(cl);
      assert.deepEqual([(await b.prisma.chantier.findUniqueOrThrow({ where: { id: chantier.id } })).statut, (await b.prisma.client.findUniqueOrThrow({ where: { id: cl.id } })).actif], ['ANNULE', false], 'témoin : affaire annulée, client désactivé');
      for (const code of ['SA', 'AT']) await refuse('intervention', it.id, { siteId: travaux.id }, code, 409, MSG.affaireAnnulee, `${code} : affaire annulée, client désactivé`);
      await refuse('intervention', it.id, { siteId: c.siteAutreClient.id }, 'SA', 409, MSG.affaireAnnulee, 'affaire annulée, client désactivé, site d’un autre client');
      await refuse('intervention', it.id, {}, 'SA', 409, MSG.affaireAnnulee, 'affaire annulée, client désactivé, corps vide');
    });

    // Ordre des refus du contrat (en-tête de contrats/siteRenseigne.ts) : rôle (403), contrat absent (404), annulé, site déjà
    // renseigné, client désactivé (409), puis la saisie (400 site absent, 404 site d'un autre client). Chaque cas réunit deux
    // causes : la première l'emporte. Le contrat annulé est converti d'un devis avec son site, puis annulé avec lui. Lectures
    // écartées : un 400 ou un 404 qui masquerait le rôle ; un remède « réactivez-le » donné sur un contrat annulé ou qui a déjà
    // un site.
    test('ordre des refus du contrat : rôle, contrat absent, annulé, site déjà renseigné, client désactivé, puis la saisie ; sans écriture', async () => {
      const { client: pro, sites: [facturation, travaux] } = await client({ particulier: false, libelle: 'ordre du contrat', sites: [{ ...SITE_FACTURATION, nom: 'TEST Siège ordre QL-2' }, SITE_TRAVAUX] });
      const devis = await devisSigne(pro, 'contrat annulé avec son site');
      const annuleAvecSite = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CONTRAT', siteId: travaux.id, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025' }), 201);
      await b.ok(b.appeler('post', `/devis/${devis.id}/annulation`, { motif: 'TEST le client renonce au contrat QL-2 (ordre)' }));
      const avecSite = await contrat(pro, { siteId: travaux.id });
      const sansSite = await contrat(pro);
      await desactiver(pro);
      assert.deepEqual(await ligne('contrat', annuleAvecSite.id), { siteId: travaux.id, statut: 'ANNULE' }, 'témoin : contrat annulé, avec son site');
      const cas = [
        ['conducteur, contrat annulé, corps vide', annuleAvecSite.id, {}, 'CT', 403, MSG.roleContrat],
        ['technicien, contrat inexistant, corps vide', randomUUID(), {}, 'TECH', 403, MSG.roleContrat],
        ['annulé qui a un site, client désactivé', annuleAvecSite.id, { siteId: facturation.id }, 'SA', 409, MSG.contratAnnule],
        ['site déjà renseigné, client désactivé, corps vide', avecSite.id, {}, 'AT', 409, MSG.contratDejaSite],
        ['client désactivé, site d’un autre client', sansSite.id, { siteId: c.siteAutreClient.id }, 'SA', 409, MSG.clientDesactiveContrat],
      ];
      for (const [quoi, id, corps, code, statut, message] of cas) await refuse('contrat', id, corps, code, statut, message, quoi);
      await reactiver(pro);
      await refuse('contrat', sansSite.id, {}, 'SA', 400, MSG.siteAbsentContrat, 'fiche réactivée : la saisie');
      await refuse('contrat', sansSite.id, { siteId: c.siteAutreClient.id }, 'SA', 404, MSG.siteIntrouvableContrat, 'fiche réactivée : site d’un autre client');
    });

    // Cadrage, section 3.1 : « sous verrou de la ligne (deux saisies concurrentes : la seconde reçoit 409) ». Une transaction
    // tient la ligne de l'intervention FOR UPDATE et y pose un site, comme une première saisie, sans valider : la seconde saisie
    // attend sur son verrou de l'intervention (arbre de blocage), puis, la première validée, relit le site et répond 409, sans
    // seconde écriture ni seconde entrée. Puis deux saisies lancées ensemble : une seule passe. Lecture écartée : une relecture
    // hors verrou, qui verrait la ligne sans site et écraserait le site de la première saisie (200).
    test('concurrence : une saisie engagée pendant une autre attend le verrou de l’intervention puis répond 409 sans écraser le site ; deux saisies simultanées, une seule passe et une seule entrée au journal', async () => {
      const it = await intervention();
      const tenu = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Intervention" WHERE "id" = ${it.id} FOR UPDATE`;
        await tx.intervention.update({ where: { id: it.id }, data: { siteId: c.garage.id } });
      }, { contexte: 'première saisie concurrente' });
      let fini = false;
      const reponse = Promise.resolve(renseigner('intervention', it.id, { siteId: c.travaux.id })).finally(() => { fini = true; });
      let attend;
      try {
        attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini, requete: 'FROM "Intervention" WHERE "id" = \\$1 FOR UPDATE' });
      } finally {
        tenu.liberer();
        await tenu.fin;
      }
      const res = await reponse;
      assert.ok(attend, 'la seconde saisie attend le verrou de l’intervention');
      assert.equal(res.status, 409, JSON.stringify(res.body));
      assert.equal(res.body.error, MSG.interventionDejaSite);
      assert.equal((await ligne('intervention', it.id)).siteId, c.garage.id, 'le site de la première saisie reste');
      assert.equal((await journal('intervention', it.id)).filter((e) => e.action === ACTION).length, 0, 'aucune entrée de la seconde saisie');

      const simultanee = await intervention();
      const reponses = await Promise.all([c.travaux, c.garage].map((site) => renseigner('intervention', simultanee.id, { siteId: site.id })));
      assert.deepEqual(reponses.map((r) => r.status).sort(), [200, 409], JSON.stringify(reponses.map((r) => r.body)));
      const gagnante = reponses.find((r) => r.status === 200);
      assert.equal(reponses.find((r) => r.status === 409).body.error, MSG.interventionDejaSite);
      assert.equal((await ligne('intervention', simultanee.id)).siteId, gagnante.body.siteId, 'le site de la saisie admise');
      assert.equal((await journal('intervention', simultanee.id)).filter((e) => e.action === ACTION).length, 1, 'une seule entrée');
    });

    // Audit des droits de #902, T2 (en-tête du code : « l'intervention (FOR UPDATE), puis, pour une visite, son contrat (FOR
    // UPDATE), puis l'affaire (FOR SHARE) ») : l'affaire se relit sous verrou partagé. Une transaction tient l'affaire FOR NO
    // KEY UPDATE, le verrou que prend l'annulation du devis, et la passe « annulée » sans valider : la saisie attend sur le
    // verrou de l'affaire (arbre de blocage), puis, l'annulation validée, reçoit le refus de l'affaire annulée, sans écriture.
    // Lecture écartée : une affaire relue hors verrou, qui verrait l'affaire encore en cours et poserait le site (200).
    test('concurrence : une saisie engagée pendant l’annulation de l’affaire attend son verrou, puis reçoit le refus de l’affaire annulée, sans écriture', async () => {
      const { client: cl, sites: [, travaux] } = await client({ libelle: 'annulation concurrente' });
      const devis = await devisSigne(cl, 'annulation concurrente');
      const chantier = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' }), 201);
      const it = await intervention(cl, { chantierId: chantier.id });
      const tenu = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Chantier" WHERE "id" = ${chantier.id} FOR NO KEY UPDATE`;
        await tx.chantier.update({ where: { id: chantier.id }, data: { statut: 'ANNULE', annuleLe: new Date() } });
      }, { contexte: 'annulation concurrente de l’affaire' });
      let fini = false;
      const reponse = Promise.resolve(renseigner('intervention', it.id, { siteId: travaux.id })).finally(() => { fini = true; });
      let attend;
      try {
        attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini, requete: 'FROM "Chantier" WHERE "id" = \\$1 FOR SHARE' });
      } finally {
        tenu.liberer();
        await tenu.fin;
      }
      const res = await reponse;
      assert.ok(attend, 'la saisie attend le verrou de l’affaire');
      assert.deepEqual([res.status, res.body.error], [409, MSG.affaireAnnulee], JSON.stringify(res.body));
      assert.equal((await ligne('intervention', it.id)).siteId, null, 'intervention toujours sans site');
      assert.equal((await journal('intervention', it.id)).filter((e) => e.action === ACTION).length, 0, 'aucune entrée au journal');
    });

    // Une suite déjà créée garde son site, ou son absence (copié à sa création, en-tête du code) ; une suite créée après la
    // saisie copie le site de l'intervention initiale. Écarte une propagation du site aux suites existantes (hors périmètre).
    test('suite : celle déjà créée reste sans site ; celle créée après la saisie reçoit le site de l’intervention initiale', async () => {
      const it = await intervention();
      await terminer(it.id);
      await b.ok(b.appeler('put', `/interventions/${it.id}/a-suivre`, { aSuivre: true }));
      const avant = await b.ok(b.appeler('post', `/interventions/${it.id}/suites`, {}), 201);
      assert.equal((await ligne('intervention', avant.id)).siteId, null, 'témoin : suite sans site');
      await admis('intervention', it.id, c.travaux);
      assert.equal((await ligne('intervention', avant.id)).siteId, null, 'la suite déjà créée reste sans site');
      const apres = await b.ok(b.appeler('post', `/interventions/${it.id}/suites`, {}), 201);
      assert.equal((await ligne('intervention', apres.id)).siteId, c.travaux.id, 'la suite créée ensuite porte le site');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Critère 3 : facturation d'une intervention (particulier)
    // -------------------------------------------------------------------------------------------------------------------
    // Signal de chaque pièce `ids`, lu par `code` dans la liste complète des factures, sans écriture.
    const signaux = async (ids, code = 'SA') => {
      const liste = await b.sansEcriture(() => b.appeler('get', '/factures', undefined, b.par(code)), 200, `liste, ${code}`);
      return Object.fromEntries(ids.map((id) => {
        const piece = liste.find((f) => f.id === id);
        assert.ok(piece && 'signalLieuTravaux' in piece, `${id} : absente de la liste ou sans signal, ${code}`);
        return [id, piece.signalLieuTravaux];
      }));
    };
    const totaux = async (id) => {
      const f = await b.facture(id);
      return { totalHt: f.totalHt, totalTva: f.totalTva, totalTtc: f.totalTtc, lignes: (await b.lignesFacture(id)).map((l) => [l.quantite, l.prixUnitaireHt, l.tauxTva, l.totalHt, l.totalTtc]) };
    };
    const DATE_PRESTATION = '15-03-2025';
    const emettre = async (id) => { await b.ok(o.patch(id, { datePrestation: DATE_PRESTATION })); return o.emise(id); };
    // Lignes de 12,34 € HT × 3 à 20 % (et non 10 € × 1) : un total recalculé à la saisie du site se verrait.
    const LIGNES = () => [o.ligne('PRESTATION', { quantite: 3, prixUnitaireHt: 12.34, tauxTva: 20 })];

    // Critère 3 et section 3.3 : « aucune copie ni aucune pièce émise ne change ; un brouillon existant de l'intervention […]
    // perd son signal « Lieu des travaux absent » et imprimera le lieu à l'émission (lecture du site au moment de
    // l'émission) ». Facture A émise avant la saisie (sans lieu) ; brouillon B créé avant la saisie : signal de l'intervention
    // (nouveau texte, qui dit le remède) pour chaque compte de l'administration ; site renseigné : B n'a plus de signal, A
    // garde sa copie nulle, ses totaux et son PDF sans « Lieu des travaux » ; B émise copie le site et l'imprime ; l'avoir de A,
    // émis après la saisie, recopie la copie nulle de A. Totaux de B identiques avant et après la saisie et l'émission
    // (critère 5). Lectures écartées : un signal figé à la création du brouillon ; une copie relue après l'émission (A
    // recevrait le site) ; un avoir qui relirait l'intervention ; une saisie du site qui toucherait une pièce ou un montant.
    test('facture d’une intervention d’un particulier : signal sur le brouillon, levé par la saisie du site ; l’émission copie et imprime le site ; la facture émise avant et son avoir gardent leur copie sans lieu ; aucun total ne change (critères 3 et 5)', async () => {
      const it = await intervention();
      await terminer(it.id);
      const emiseAvant = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: it.id }, lignes: LIGNES() });
      await emettre(emiseAvant.id);
      const brouillon = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: it.id }, lignes: LIGNES() });
      for (const code of ADMINISTRATION) assert.deepEqual(await signaux([brouillon.id, emiseAvant.id], code), { [brouillon.id]: SIGNAL_LIEU.INTERVENTION, [emiseAvant.id]: null }, `avant la saisie, lu par ${code}`);
      assert.equal(SIGNAL_LIEU.INTERVENTION, 'Lieu des travaux absent : l’intervention n’a pas de site ; renseignez-le sur l’intervention (« Renseigner le site »), sinon la facture n’imprimera que l’adresse du client, ce qui ne suffit que si les travaux y ont été exécutés.', 'texte du signal : il dit le remède (section 3.4)');
      assert.deepEqual(await o.lieu(emiseAvant.id), LIEU_NUL, 'témoin : émise sans lieu');
      const figeeAvant = { lieu: await o.lieu(emiseAvant.id), totaux: await totaux(emiseAvant.id), facture: await b.facture(emiseAvant.id) };
      const totauxBrouillon = await totaux(brouillon.id);

      await admis('intervention', it.id, c.travaux);

      for (const code of ADMINISTRATION) assert.deepEqual(await signaux([brouillon.id, emiseAvant.id], code), { [brouillon.id]: null, [emiseAvant.id]: null }, `après la saisie, lu par ${code}`);
      assert.deepEqual({ lieu: await o.lieu(emiseAvant.id), totaux: await totaux(emiseAvant.id), facture: await b.facture(emiseAvant.id) }, figeeAvant, 'facture émise avant : copie, totaux et pièce inchangés');
      assert.ok(!(await b.pdf(emiseAvant.id)).includes(LIEU_DES_TRAVAUX), 'facture émise avant : aucune ligne « Lieu des travaux »');
      assert.deepEqual(await o.lieu(brouillon.id), LIEU_NUL, 'brouillon : aucun lieu avant l’émission');
      assert.deepEqual(await totaux(brouillon.id), totauxBrouillon, 'brouillon : totaux inchangés par la saisie');
      await emettre(brouillon.id);
      assert.deepEqual(await o.lieu(brouillon.id), o.lieuDuSite(c.travaux), 'émission : le site copié');
      assert.deepEqual(await o.lieu(brouillon.id), {
        lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionComplementAdresse: 'Porte 2', lieuExecutionCodePostal: '50000', lieuExecutionVille: 'Saint-Lô', lieuExecutionCodePays: 'FR', lieuExecutionTexte: null,
      }, 'émission : le site de travaux, et non le site de facturation');
      assert.deepEqual(await totaux(brouillon.id), totauxBrouillon, 'émission : totaux inchangés');
      assert.deepEqual([totauxBrouillon.totalHt, totauxBrouillon.totalTva, totauxBrouillon.totalTtc], ['37.02', '7.40', '44.42'], 'témoin des totaux : 3 × 12,34 € HT à 20 %');
      const ligneAttendue = 'Lieu des travaux : 8 allée des Travaux, Porte 2, 50000 Saint-Lô';
      assert.equal(ligneLieuSite(c.travaux), ligneAttendue, 'témoin : ligne de l’aide');
      const texte = await b.pdf(brouillon.id);
      assert.ok(texte.includes(ligneAttendue), `PDF : « ${ligneAttendue} » attendue : ${texte}`);
      const avoir = await o.avoirTotal(emiseAvant.id);
      assert.deepEqual(await o.lieu(avoir.id), LIEU_NUL, 'avoir de la facture émise avant : copie nulle recopiée, non le site du jour');
      assert.ok(!(await b.pdf(avoir.id)).includes(LIEU_DES_TRAVAUX), 'avoir : aucune ligne « Lieu des travaux »');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Contrat de maintenance : droits, statuts, refus
    // -------------------------------------------------------------------------------------------------------------------
    // Cadrage, section 3.2 : « droits : ceux de la création d'un contrat (requireGestionContrats, administration et assistante
    // technique) » ; critère 2 : « assistante technique admise ». Chaque compte admis renseigne un contrat neuf, journal à son
    // nom, motif écrit (la base l'exige) ; les sept autres types 403 (message de la garde), clé d'intégration et sans session
    // 401, rien d'écrit. Lectures écartées : un contrat ouvert au conducteur ; une entrée sans motif (refusée par la base, 500).
    test('contrat, droits : l’administration et l’assistante technique renseignent le site, journal du contrat à leur nom avec le motif ; les autres types 403 ; clé d’intégration et sans session 401 ; rien d’écrit (critère 2)', async () => {
      for (const code of GESTION_CONTRATS) {
        const cm = await contrat();
        const { entree } = await admis('contrat', cm.id, c.travaux, code);
        assert.deepEqual(entree.apres.client, { id: c.part.client.id, raisonSociale: c.part.client.raisonSociale, actif: true }, `${code} : client dans l’instantané`);
      }
      const cm = await contrat();
      for (const code of REFUSES_CONTRAT) await refuse('contrat', cm.id, { siteId: c.travaux.id }, code, 403, MSG.roleContrat, `${code} : 403`);
      const cle = await o.cleIntegration();
      await refuse('contrat', cm.id, { siteId: c.travaux.id }, b.entete(cle.apiKey), 401, REFUS.session, 'clé d’intégration : 401');
      await refuse('contrat', cm.id, { siteId: c.travaux.id }, null, 401, REFUS.authentification, 'sans session : 401');
      const lus = await b.ok(b.appeler('get', `/contrats-maintenance/${(await contrat()).id}/journal-saisies`));
      assert.ok(lus.every((e) => e.action !== ACTION), 'témoin : un contrat neuf n’a aucune entrée de saisie du site');
    });

    // Cadrage, section 3.2 : « tout statut sauf « Annulé » (409) : brouillon, actif, suspendu et clos compris » ; N7 : le contrat
    // clos est admis par exception (option QL-2 : facturation d'un contrat récurrent clos). Le journal se relit aussi par
    // l'API. Contrat qui a déjà un site (dès la création ou renseigné) : 409 ; site absent : 400 ; site d'un autre client ou
    // inexistant : 404 ; contrat inexistant : 404. Lectures écartées : le clos refusé (règle de la couverture) ; une correction
    // d'un site existant admise.
    test('contrat actif, suspendu ou clos : admis ; déjà un site : 409 ; site absent : 400 ; site d’un autre client ou inexistant, contrat inexistant : 404 ; rien d’écrit (section 3.2, N7)', async () => {
      const actif = await contrat();
      const suspendu = await contrat();
      await statutContrat(suspendu.id, 'SUSPENDU');
      const clos = await contrat();
      await statutContrat(clos.id, 'TERMINE');
      assert.deepEqual(await Promise.all([actif, suspendu, clos].map(async (x) => (await ligne('contrat', x.id)).statut)), ['ACTIF', 'SUSPENDU', 'TERMINE'], 'témoin : statuts');
      await admis('contrat', actif.id, c.travaux, 'SA', 'actif');
      await admis('contrat', suspendu.id, c.garage, 'AT', 'suspendu');
      await admis('contrat', clos.id, c.facturation, 'SA', 'clos');
      const lus = await b.ok(b.appeler('get', `/contrats-maintenance/${clos.id}/journal-saisies`));
      assert.deepEqual({ action: lus[0].action, motif: lus[0].motif, cible: lus[0].cible }, { action: ACTION, motif: 'Site renseigné : TEST Domicile QL-2 (Caen)', cible: 'CONTRAT' }, 'journal du contrat lu par l’API');
      assert.equal((await ligne('contrat', clos.id)).statut, 'TERMINE', 'le contrat clos reste clos');
      const creeAvecSite = await contrat(c.part.client, { siteId: c.garage.id });
      for (const [quoi, id, site] of [['créé avec son site', creeAvecSite.id, c.travaux], ['déjà renseigné, autre site', actif.id, c.garage], ['déjà renseigné, même site', actif.id, c.travaux]]) {
        await refuse('contrat', id, { siteId: site.id }, 'SA', 409, MSG.contratDejaSite, quoi);
      }
      await refuse('contrat', actif.id, {}, 'SA', 409, MSG.contratDejaSite, 'déjà renseigné, corps vide (l’état avant la saisie)');
      const sansSite = await contrat();
      for (const [quoi, corps] of [['corps vide', {}], ['site nul', { siteId: null }], ['site blanc', { siteId: ' ' }], ['site nombre', { siteId: 7 }]]) {
        await refuse('contrat', sansSite.id, corps, 'SA', 400, MSG.siteAbsentContrat, quoi);
      }
      await refuse('contrat', sansSite.id, { siteId: c.siteAutreClient.id }, 'SA', 404, MSG.siteIntrouvableContrat, 'site d’un autre client');
      await refuse('contrat', sansSite.id, { siteId: randomUUID() }, 'SA', 404, MSG.siteIntrouvableContrat, 'site inexistant');
      await refuse('contrat', randomUUID(), { siteId: c.travaux.id }, 'SA', 404, MSG.contratIntrouvable, 'contrat inexistant');
      // Ordre : le rôle passe avant l'existence du contrat.
      await refuse('contrat', randomUUID(), {}, 'CT', 403, MSG.roleContrat, 'conducteur, contrat inexistant');
    });

    // Cadrage, section 3.2 : « verrou verrouillerContratMaintenance ». Même preuve que pour l'intervention : une saisie engagée
    // pendant une autre attend le verrou du contrat, puis répond 409 sans écraser le site. Lecture écartée : une relecture hors
    // verrou.
    test('contrat, concurrence : une saisie engagée pendant une autre attend le verrou du contrat puis répond 409 sans écraser le site', async () => {
      const cm = await contrat();
      const tenu = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "ContratMaintenance" WHERE "id" = ${cm.id} FOR UPDATE`;
        await tx.contratMaintenance.update({ where: { id: cm.id }, data: { siteId: c.garage.id } });
      }, { contexte: 'première saisie concurrente du contrat' });
      let fini = false;
      const reponse = Promise.resolve(renseigner('contrat', cm.id, { siteId: c.travaux.id })).finally(() => { fini = true; });
      let attend;
      try {
        attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini, requete: 'FROM "ContratMaintenance" WHERE "id" = \\$1 FOR UPDATE' });
      } finally {
        tenu.liberer();
        await tenu.fin;
      }
      const res = await reponse;
      assert.ok(attend, 'la seconde saisie attend le verrou du contrat');
      assert.deepEqual([res.status, res.body.error], [409, MSG.contratDejaSite]);
      assert.equal((await ligne('contrat', cm.id)).siteId, c.garage.id, 'le site de la première saisie reste');
      assert.equal((await journal('contrat', cm.id)).filter((e) => e.action === ACTION).length, 0, 'aucune entrée de la seconde saisie');
    });

    // -------------------------------------------------------------------------------------------------------------------
    // Critère 4 : visites du contrat, échéance d'un contrat récurrent rattaché, facture du contrat
    // -------------------------------------------------------------------------------------------------------------------
    // Section 3.2, « Effets » : « les visites générées ensuite reçoivent ce site ; les interventions déjà générées ne changent
    // pas (chacune se renseigne par la route 1) » ; N5. Contrat sans site : première visite générée sans site ; site renseigné :
    // la visite existante reste sans site (la génération la rend telle quelle, 200) ; terminée et l'échéance avancée, la visite
    // suivante, générée, porte le site ; la première se renseigne ensuite par la route de l'intervention. Lectures écartées : une
    // propagation aux visites existantes ; une génération qui garderait l'absence de site.
    test('contrat : la visite déjà générée reste sans site ; la visite générée après la saisie porte le site ; la première se renseigne par la route de l’intervention (critère 4, N5)', async () => {
      const cm = await contrat();
      const premiere = await b.ok(b.appeler('post', `/contrats-maintenance/${cm.id}/generer-intervention`, {}), 201);
      assert.equal((await ligne('intervention', premiere.id)).siteId, null, 'témoin : première visite sans site');
      await admis('contrat', cm.id, c.travaux);
      assert.equal((await ligne('intervention', premiere.id)).siteId, null, 'la visite existante reste sans site');
      const relue = await b.ok(b.appeler('post', `/contrats-maintenance/${cm.id}/generer-intervention`, {}), 200);
      assert.deepEqual([relue.id, relue.siteId], [premiere.id, null], 'la génération rend la visite existante, sans site');
      await terminer(premiere.id);
      await b.ok(b.appeler('post', `/contrats-maintenance/${cm.id}/avancer-echeance`, {}));
      const suivante = await b.ok(b.appeler('post', `/contrats-maintenance/${cm.id}/generer-intervention`, {}), 201);
      assert.notEqual(suivante.id, premiere.id, 'témoin : une nouvelle visite');
      assert.equal(suivante.siteId, c.travaux.id, 'la visite suivante porte le site (réponse)');
      assert.equal((await ligne('intervention', suivante.id)).siteId, c.travaux.id, 'la visite suivante porte le site (base)');
      assert.equal((await ligne('intervention', premiere.id)).siteId, null, 'la première reste sans site');
      await admis('intervention', premiere.id, c.garage, 'AT', 'première visite, terminée, renseignée par la route de l’intervention');
    });

    // Critère 4 et section 3.3 (QL-1 : l'échéance d'un contrat récurrent imprime le lieu tiré du contrat de maintenance
    // rattaché ; N7 : contrat clos). Contrat récurrent de type maintenance, client particulier, contrat de maintenance rattaché
    // sans site puis clos : échéance de mars émise avant la saisie (aucun lieu) ; brouillon d'avril : signal « sans site »
    // (nouveau texte) ; site renseigné sur le contrat clos : plus de signal, l'émission copie le site et l'imprime ; l'échéance
    // émise avant garde sa copie nulle et ses totaux ; les totaux du brouillon ne changent pas. Lectures écartées : le signal
    // figé ; la copie relue après l'émission ; le contrat clos refusé.
    test('échéance d’un contrat récurrent rattaché à un contrat de maintenance clos sans site : signal « sans site », levé par la saisie du site ; l’émission copie et imprime le site ; l’échéance émise avant garde sa copie sans lieu ; aucun total ne change (critères 4 et 5, N7)', async () => {
      const recurrent = await b.creerContrat({ client: c.part.client, type: 'MAINTENANCE', tauxRemise: null, lignes: [b.ligne({ designation: `TEST QL-2 maintenance ${b.suffixe()}`, prixUnitaireHt: '123.45' })] });
      const cm = await contrat();
      await b.ok(b.appeler('post', `/contrats-recurrents/${recurrent.id}/rattachement`, { contratMaintenanceId: cm.id, motif: 'TEST QL-2 rattachement' }));
      const emiseAvant = await b.facturer(recurrent.id, '2025-03-01');
      await o.emise(emiseAvant.id);
      const brouillon = await b.facturer(recurrent.id, '2025-04-01');
      await statutContrat(cm.id, 'TERMINE');
      assert.deepEqual(await signaux([brouillon.id, emiseAvant.id]), { [brouillon.id]: SIGNAL_LIEU.ECHEANCE_SANS_SITE, [emiseAvant.id]: null }, 'avant la saisie');
      assert.equal(SIGNAL_LIEU.ECHEANCE_SANS_SITE, 'Lieu des travaux absent : le contrat de maintenance rattaché au contrat récurrent n’a pas de site ; renseignez-le sur le contrat de maintenance (« Renseigner le site ») ou rattachez un contrat de maintenance qui en a un, sinon la facture n’imprimera que l’adresse du client, ce qui ne suffit que si les travaux y ont été exécutés.', 'texte du signal : il dit le remède (section 3.4)');
      const figeeAvant = { lieu: await o.lieu(emiseAvant.id), totaux: await totaux(emiseAvant.id), facture: await b.facture(emiseAvant.id) };
      assert.deepEqual(figeeAvant.lieu, LIEU_NUL, 'témoin : émise sans lieu');
      const totauxBrouillon = await totaux(brouillon.id);

      await admis('contrat', cm.id, c.travaux, 'AT', 'contrat de maintenance clos, rattaché');

      for (const code of ADMINISTRATION) assert.deepEqual(await signaux([brouillon.id, emiseAvant.id], code), { [brouillon.id]: null, [emiseAvant.id]: null }, `après la saisie, lu par ${code}`);
      assert.deepEqual({ lieu: await o.lieu(emiseAvant.id), totaux: await totaux(emiseAvant.id), facture: await b.facture(emiseAvant.id) }, figeeAvant, 'échéance émise avant : copie, totaux et pièce inchangés');
      assert.deepEqual(await totaux(brouillon.id), totauxBrouillon, 'brouillon : totaux inchangés par la saisie');
      await o.emise(brouillon.id);
      assert.deepEqual(await o.lieu(brouillon.id), o.lieuDuSite(c.travaux), 'émission : le site du contrat de maintenance copié');
      assert.deepEqual(await totaux(brouillon.id), totauxBrouillon, 'émission : totaux inchangés');
      assert.deepEqual([totauxBrouillon.totalHt, totauxBrouillon.totalTva, totauxBrouillon.totalTtc], ['123.45', '24.69', '148.14'], 'témoin des totaux : 123,45 € HT par mois à 20 %');
      assert.ok((await b.pdf(brouillon.id)).includes('Lieu des travaux : 8 allée des Travaux, Porte 2, 50000 Saint-Lô'), 'PDF : ligne du lieu');
      assert.ok(!(await b.pdf(emiseAvant.id)).includes(LIEU_DES_TRAVAUX), 'échéance émise avant : aucune ligne');
    });

    // Critère 4 (origine CONTRAT, comme l'intervention) : brouillon d'une facture d'un contrat de maintenance sans site, client
    // particulier : signal du contrat (nouveau texte) ; site renseigné : plus de signal, l'émission copie le site. Écarte un
    // signal ou une copie lus d'ailleurs que du contrat.
    test('facture d’un contrat de maintenance sans site d’un particulier : signal du contrat levé par la saisie du site ; l’émission copie le site ; totaux inchangés (critères 4 et 5)', async () => {
      const cm = await contrat();
      const brouillon = await o.brouillon({ client: c.part.client, affaire: { origine: 'CONTRAT', id: cm.id }, lignes: LIGNES() });
      assert.deepEqual(await signaux([brouillon.id]), { [brouillon.id]: SIGNAL_LIEU.CONTRAT }, 'avant la saisie');
      assert.equal(SIGNAL_LIEU.CONTRAT, 'Lieu des travaux absent : le contrat de maintenance n’a pas de site ; renseignez-le sur le contrat (« Renseigner le site »), sinon la facture n’imprimera que l’adresse du client, ce qui ne suffit que si les travaux y ont été exécutés.', 'texte du signal : il dit le remède (section 3.4)');
      const totauxBrouillon = await totaux(brouillon.id);
      await admis('contrat', cm.id, c.garage);
      assert.deepEqual(await signaux([brouillon.id]), { [brouillon.id]: null }, 'après la saisie');
      await emettre(brouillon.id);
      assert.deepEqual(await o.lieu(brouillon.id), o.lieuDuSite(c.garage), 'émission : le site du contrat copié');
      assert.deepEqual(await totaux(brouillon.id), totauxBrouillon, 'totaux inchangés');
    });
  });
}

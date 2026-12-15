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
// Messages exacts : ceux du cadrage quand il les donne (« Site introuvable. » du contrat, refus du contrat annulé, refus de
// l'affaire annulée de B1) ; sinon ceux du code livré (aa26fb5, puis 0ef8d1f pour V-2), relus au caractère près.
//
// Lot V-2 (bloc final du fichier ; réponse de Nelson du 15-12-2026, « Oui, avant toute facture émise ») : la règle « seulement
// sans site » de QL-2 est remplacée. Avec un site, les mêmes routes corrigent le site (motif saisi obligatoire, autre site
// que l'actuel, journal `SITE_CORRIGE`), sauf dès qu'une facture émise l'a copié (409). Les tests QL-2 qui attendaient
// « 409, déjà un site » attendent désormais le refus de la correction sans motif, ou celui du même site.
//
// Lot V-2/R (bloc imbriqué en fin du bloc V-2 ; point V-2/R de l'avis de l'expert-comptable sur #908, option R1 ; carte du
// 15-12-2026 rédigée par Claude Code, « Permettre de corriger un site copié par une facture, une fois cette facture
// annulée ? », réponse de Nelson du 15-12-2026 à 10:11:01 UTC : « Oui, après annulation ») : la facture annulée et son avoir
// d'annulation ne bloquent plus la correction ; une facture émise ou réglée, et un avoir partiel, la bloquent toujours ;
// variante restrictive C6 des échéances gardée (B3 du contrôle du cadrage). Les tests V-2 qui attendaient « 409 » après
// l'annulation par l'avoir total attendent désormais la correction admise. Textes du refus de B1 et N5 du contrôle du
// cadrage (choix par défaut, à confirmer) : `REFUS_SITE_COPIE` pour l'intervention, `REFUS_SITE_COPIE_CONTRAT` pour le
// contrat (il nomme le cas C6), relus au caractère près dans le code livré (0c29808 ; refus du contrat repris de N-2 de
// l'avis de l'expert-comptable sur #914 dans b2fc795, C1 de l'audit des droits).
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
  affaireAnnulee: 'L’affaire de cette intervention est annulée : son site ne peut plus être renseigné.',
  visiteContratAnnule: 'Le contrat de cette visite a été annulé avec son devis : le site de la visite ne se renseigne plus.',
  clientDesactiveIntervention: 'Le client de cette intervention est désactivé : réactivez-le avant de renseigner son site.',
  siteAbsentIntervention: 'Choisissez le site de l’intervention.',
  siteIntrouvableIntervention: 'Site introuvable pour ce client.',
  // Contrat de maintenance.
  roleContrat: REFUS.garde,
  contratIntrouvable: 'Contrat de maintenance introuvable.',
  contratAnnule: 'Ce contrat a été annulé avec son devis : il ne se modifie plus.',
  clientDesactiveContrat: 'Le client de ce contrat est désactivé : réactivez-le avant de renseigner son site.',
  siteAbsentContrat: 'Choisissez le site du contrat.',
  siteIntrouvableContrat: 'Site introuvable.',
  // Correction (lot V-2 ; clients/siteRenseigne.ts et contrats/siteRenseigne.ts, 0ef8d1f). Refus de la pièce qui a copié le
  // site réécrits par le lot V-2/R (B1 et N5 du contrôle du cadrage, 0c29808) : celui de l'intervention, et celui du contrat,
  // qui nomme en plus le cas de la variante C6 ; puis par le lot V-2/R0 (une facture émise à 0,00 € ne compte plus : clause
  // retirée du refus de l'intervention, puis incise N-R0-1 de l'avis de l'expert-comptable sur #919 dans les deux refus).
  siteCopie: 'Une ou plusieurs factures émises et non annulées ont déjà copié ce site comme lieu : il ne se corrige qu’une fois chacune annulée par son avoir total (une facture émise à 0,00 € ne compte pas ; une facture émise ne change pas ; une facture qui a reçu un règlement ou un avoir partiel ne peut plus être annulée).',
  // Refus du contrat corrigé par l'audit droits et sécurité de #914 (note N-2 de l'avis de l'expert-comptable sur #914) : le
  // contrat de maintenance dont l'échéance a copié le site peut avoir été rattaché avant ou après lui.
  siteCopieContrat: 'Une facture émise et non annulée a déjà copié ce site comme lieu, ou celui d’un autre contrat de maintenance rattaché au même contrat récurrent : il ne se corrige qu’une fois chacune de ces factures annulée par son avoir total (une facture émise à 0,00 € ne compte pas). Une échéance émise de nouveau copiera le site du contrat de maintenance alors rattaché : ne l’annulez que s’il porte le lieu des travaux de sa période (une facture émise ne change pas ; une facture qui a reçu un règlement ou un avoir partiel ne peut plus être annulée).',
  memeSite: 'Choisissez un autre site que le site actuel.',
  motifCorrection: 'Indiquez le motif de la correction du site (3 à 500 caractères, sans caractère de contrôle).',
  conflitRattachement: 'Conflit concurrent : le rattachement du contrat a changé ; rechargez la liste et réessayez.',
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
    // Cadrage QL-2, section 3.1 : « le site doit appartenir au client de l'intervention (404) ». Corps sans site, d'un site
    // blanc ou d'un autre type : 400. Site d'un autre client, site inexistant : 404. Le « 409 si l'intervention a déjà un site »
    // de QL-2 est remplacé par le lot V-2 (réponse de Nelson du 15-12-2026, « Oui, avant toute facture émise ») : une
    // intervention créée avec son site, ou dont le site vient d'être renseigné, reçoit une correction, refusée ici sans motif
    // (400), pour le même site (400) ou sans site (400) ; la correction admise est éprouvée dans le bloc V-2. Lectures écartées :
    // une correction admise sans motif (écrasement silencieux du site) ; un site d'un autre client admis ; un site vide qui
    // effacerait le site.
    test('intervention qui a déjà un site (dès la création ou renseigné) : autre site sans motif 400 (correction, lot V-2), même site 400, corps vide 400 ; site absent, blanc ou d’un autre type : 400 ; site d’un autre client ou inexistant : 404 ; rien d’écrit (section 3.1, critère 2)', async () => {
      const creeeAvecSite = await intervention(c.part.client, { siteId: c.garage.id });
      await refuse('intervention', creeeAvecSite.id, { siteId: c.travaux.id }, 'SA', 400, MSG.motifCorrection, 'créée avec son site, autre site sans motif');
      const renseignee = await intervention();
      await admis('intervention', renseignee.id, c.travaux);
      await refuse('intervention', renseignee.id, { siteId: c.garage.id }, 'SA', 400, MSG.motifCorrection, 'déjà renseignée, autre site sans motif');
      await refuse('intervention', renseignee.id, { siteId: c.travaux.id }, 'SA', 400, MSG.memeSite, 'déjà renseignée, même site sans motif');
      await refuse('intervention', renseignee.id, {}, 'SA', 400, MSG.siteAbsentIntervention, 'déjà renseignée, corps vide');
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

    // Ordre des refus (en-tête du code, cadrage et B1) : rôle (403), périmètre (404), état propre à l'action (annulée), affaire
    // annulée, contrat annulé, client désactivé, puis la saisie (400 site absent, 404 site d'un autre client). Depuis le lot V-2,
    // un site déjà renseigné n'est plus un refus : l'intervention qui en a un reçoit le refus du client désactivé. Chaque cas
    // réunit deux causes : la première l'emporte. Écarte une lecture de la saisie avant le droit (un 400 qui masquerait un 403
    // ou un 404) et un état lu avant le périmètre.
    test('ordre des refus de l’intervention : rôle, périmètre, annulée, client désactivé (site déjà renseigné compris, lot V-2), puis la saisie ; sans écriture', async () => {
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
        ['site déjà renseigné, client désactivé, corps vide', avecSite.id, {}, 'SA', 409, MSG.clientDesactiveIntervention],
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

    // Ordre des refus du contrat (en-tête de contrats/siteRenseigne.ts) : rôle (403), contrat absent (404), annulé, client
    // désactivé (409), puis la saisie (400 site absent, 404 site d'un autre client). Depuis le lot V-2, un site déjà renseigné
    // n'est plus un refus : le contrat qui en a un reçoit le refus du client désactivé. Chaque cas réunit deux causes : la
    // première l'emporte. Le contrat annulé est converti d'un devis avec son site, puis annulé avec lui. Lectures écartées : un
    // 400 ou un 404 qui masquerait le rôle ; un remède « réactivez-le » donné sur un contrat annulé.
    test('ordre des refus du contrat : rôle, contrat absent, annulé, client désactivé (site déjà renseigné compris, lot V-2), puis la saisie ; sans écriture', async () => {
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
        ['site déjà renseigné, client désactivé, corps vide', avecSite.id, {}, 'AT', 409, MSG.clientDesactiveContrat],
        ['client désactivé, site d’un autre client', sansSite.id, { siteId: c.siteAutreClient.id }, 'SA', 409, MSG.clientDesactiveContrat],
      ];
      for (const [quoi, id, corps, code, statut, message] of cas) await refuse('contrat', id, corps, code, statut, message, quoi);
      await reactiver(pro);
      await refuse('contrat', sansSite.id, {}, 'SA', 400, MSG.siteAbsentContrat, 'fiche réactivée : la saisie');
      await refuse('contrat', sansSite.id, { siteId: c.siteAutreClient.id }, 'SA', 404, MSG.siteIntrouvableContrat, 'fiche réactivée : site d’un autre client');
    });

    // Cadrage, section 3.1 : « sous verrou de la ligne (deux saisies concurrentes : la seconde reçoit 409) ». Une transaction
    // tient la ligne de l'intervention FOR UPDATE et y pose un site, comme une première saisie, sans valider : la seconde saisie
    // attend sur son verrou de l'intervention (arbre de blocage), puis, la première validée, relit le site et le refuse, sans
    // seconde écriture ni seconde entrée. Depuis le lot V-2, la relecture sous verrou voit un site : la seconde demande devient
    // une correction, refusée sans motif (400, et non plus 409). Puis deux saisies lancées ensemble : une seule passe. Lecture
    // écartée : une relecture hors verrou, qui verrait la ligne sans site et écraserait le site de la première saisie (200).
    test('concurrence : une saisie engagée pendant une autre attend le verrou de l’intervention puis est refusée (correction sans motif, lot V-2) sans écraser le site ; deux saisies simultanées, une seule passe et une seule entrée au journal', async () => {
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
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.equal(res.body.error, MSG.motifCorrection);
      assert.equal((await ligne('intervention', it.id)).siteId, c.garage.id, 'le site de la première saisie reste');
      assert.equal((await journal('intervention', it.id)).filter((e) => e.action === ACTION || e.action === 'SITE_CORRIGE').length, 0, 'aucune entrée de la seconde saisie');

      const simultanee = await intervention();
      const reponses = await Promise.all([c.travaux, c.garage].map((site) => renseigner('intervention', simultanee.id, { siteId: site.id })));
      assert.deepEqual(reponses.map((r) => r.status).sort(), [200, 400], JSON.stringify(reponses.map((r) => r.body)));
      const gagnante = reponses.find((r) => r.status === 200);
      assert.equal(reponses.find((r) => r.status === 400).body.error, MSG.motifCorrection);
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
    // l'API. Contrat qui a déjà un site (dès la création ou renseigné) : depuis le lot V-2, une correction, refusée ici sans
    // motif ou pour le même site (400) ; site absent : 400 ; site d'un autre client ou inexistant : 404 ; contrat inexistant :
    // 404. Lectures écartées : le clos refusé (règle de la couverture) ; une correction admise sans motif.
    test('contrat actif, suspendu ou clos : admis ; déjà un site : correction sans motif ou même site 400 (lot V-2) ; site absent : 400 ; site d’un autre client ou inexistant, contrat inexistant : 404 ; rien d’écrit (section 3.2, N7)', async () => {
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
      for (const [quoi, id, site, message] of [['créé avec son site, autre site sans motif', creeAvecSite.id, c.travaux, MSG.motifCorrection], ['déjà renseigné, autre site sans motif', actif.id, c.garage, MSG.motifCorrection], ['déjà renseigné, même site sans motif', actif.id, c.travaux, MSG.memeSite]]) {
        await refuse('contrat', id, { siteId: site.id }, 'SA', 400, message, quoi);
      }
      await refuse('contrat', actif.id, {}, 'SA', 400, MSG.siteAbsentContrat, 'déjà renseigné, corps vide');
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
    // pendant une autre attend le verrou du contrat, puis est refusée sans écraser le site (depuis le lot V-2, la relecture sous
    // verrou en fait une correction sans motif : 400). Lecture écartée : une relecture hors verrou.
    test('contrat, concurrence : une saisie engagée pendant une autre attend le verrou du contrat puis est refusée (correction sans motif, lot V-2) sans écraser le site', async () => {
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
      assert.deepEqual([res.status, res.body.error], [400, MSG.motifCorrection]);
      assert.equal((await ligne('contrat', cm.id)).siteId, c.garage.id, 'le site de la première saisie reste');
      assert.equal((await journal('contrat', cm.id)).filter((e) => e.action === ACTION || e.action === 'SITE_CORRIGE').length, 0, 'aucune entrée de la seconde saisie');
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

    // ===================================================================================================================
    // Lot V-2 : corriger un site renseigné par erreur, avec un motif, avant toute facture émise
    // ===================================================================================================================
    // Origine : point V-2 de l'avis de l'expert-comptable sur #902 (option (a) : « permettre de corriger un site déjà
    // renseigné, journalisé avec un motif, au moins tant qu'aucune facture émise ne l'a copié ») ; carte du 14-12-2026, rédigée
    // par Claude Code, « Permettre de corriger un site déjà renseigné par erreur, avec un motif ? » ; réponse de Nelson du
    // 15-12-2026 (04:16:35 UTC) : « Oui, avant toute facture émise ». Cadrage V-2, périmètre 1, choix par défaut C1 à C9 (à
    // confirmer) : mêmes routes, corps { siteId, motif } ; avec un site, correction, journal `SITE_CORRIGE`, motif saisi
    // obligatoire (motifContratValide ; pour l'intervention, motifInterventionValide), instantanés avant et après de même forme ;
    // mêmes comptes et mêmes refus d'état que la saisie (C2) ; même site 400 (C5) ; 409 dès qu'une pièce non brouillon de
    // l'origine, ou d'un contrat récurrent auquel le contrat a été rattaché un jour (C6, variante restrictive), porte un lieu
    // copié (C3) ; ordre : rôle, périmètre, annulée, affaire annulée, contrat annulé, client désactivé, facture émise qui a
    // copié le site, puis la saisie (site absent, site d'un autre client, même site, motif) ; verrous du contrat (C7).
    describe('Lot V-2 : correction d’un site renseigné par erreur, avec un motif, avant toute facture émise et non annulée', () => {
      const CORRIGE = 'SITE_CORRIGE';
      const MOTIF = 'TEST V-2 : site choisi par erreur, travaux exécutés ailleurs';
      const recurrent = (cl) => b.creerContrat({ client: cl, type: 'MAINTENANCE', tauxRemise: null, lignes: [b.ligne({ designation: `TEST V-2 maintenance ${b.suffixe()}`, prixUnitaireHt: '123.45' })] });
      const rattacher = (r, cm) => b.ok(b.appeler('post', `/contrats-recurrents/${r.id}/rattachement`, { contratMaintenanceId: cm.id, motif: 'TEST V-2 rattachement' }));
      const detacher = (r) => b.ok(b.appeler('post', `/contrats-recurrents/${r.id}/detachement`, { motif: 'TEST V-2 détachement' }));
      const professionnel = (libelle) => client({ particulier: false, libelle, sites: [{ ...SITE_FACTURATION, nom: `TEST Siège ${libelle}` }, SITE_TRAVAUX] });

      // Correction admise : réponse 200 (le nouveau site), seules la ligne visée et le journal des saisies changent (empreinte
      // de toute la base : aucune facture, aucune visite, aucun montant), le site relu en base, une seule entrée nouvelle
      // `SITE_CORRIGE` au nom de l'auteur, motif saisi écrit tel quel une fois rogné aux bords (C4 ; règle de
      // motifContratValide), « avant » avec l'ancien site et « après » avec le nouveau, de même forme, seul le site changeant.
      // Lectures écartées : un motif automatique ou absent ; une entrée `SITE_RENSEIGNE` (correction confondue avec la saisie) ;
      // un « avant » sans site ; une écriture d'une autre table (visite, facture, copie).
      const corrige = async (type, id, ancien, nouveau, { code = 'SA', motif = MOTIF, quoi = `${type}, ${code}` } = {}) => {
        const empreinteAvant = await b.empreinte();
        const journalAvant = await journal(type, id);
        const res = await renseigner(type, id, { siteId: nouveau.id, motif }, b.par(code));
        assert.equal(res.status, 200, `${quoi} : ${res.status} ${JSON.stringify(res.body)}`);
        assert.deepEqual([res.body.id, res.body.siteId, res.body.site], [id, nouveau.id, siteCourt(nouveau)], `${quoi} : réponse`);
        assert.deepEqual(tablesChangees(empreinteAvant, await b.empreinte()), [type === 'intervention' ? 'Intervention' : 'ContratMaintenance', 'JournalSaisieChantier'], `${quoi} : tables écrites`);
        assert.equal((await ligne(type, id)).siteId, nouveau.id, `${quoi} : site en base`);
        const entrees = await journal(type, id);
        assert.equal(entrees.length, journalAvant.length + 1, `${quoi} : une seule entrée nouvelle`);
        const entree = entrees.at(-1);
        const { id: auteurId, name: auteurNom } = auteur(code);
        assert.deepEqual(
          { cible: entree.cible, cibleId: entree.cibleId, action: entree.action, auteurId: entree.auteurId, auteurNom: entree.auteurNom, motif: entree.motif, interventionId: entree.interventionId, contratMaintenanceId: entree.contratMaintenanceId, chantierId: entree.chantierId },
          { cible: type === 'intervention' ? 'INTERVENTION' : 'CONTRAT', cibleId: id, action: CORRIGE, auteurId, auteurNom, motif: motif.trim(), interventionId: type === 'intervention' ? id : null, contratMaintenanceId: type === 'intervention' ? null : id, chantierId: null },
          `${quoi} : entrée du journal`,
        );
        assert.deepEqual(Object.keys(entree.avant).sort(), Object.keys(entree.apres).sort(), `${quoi} : instantanés de même forme`);
        assert.deepEqual([entree.avant.siteId, entree.avant.site], [ancien.id, siteCourt(ancien)], `${quoi} : avant, l’ancien site`);
        assert.deepEqual([entree.apres.siteId, entree.apres.site], [nouveau.id, siteCourt(nouveau)], `${quoi} : après, le nouveau site`);
        const differents = Object.keys(entree.apres).filter((cle) => JSON.stringify(entree.avant[cle]) !== JSON.stringify(entree.apres[cle]));
        assert.deepEqual(differents.filter((cle) => cle !== 'updatedAt').sort(), ['site', 'siteId'], `${quoi} : seul le site change dans l’instantané`);
        return entree;
      };
      const corpsCorrection = (siteId, motif) => ({ siteId, ...(motif === undefined ? {} : { motif }) });

      // ---------------------------------------------------------------------------------------------------------------
      // Intervention
      // ---------------------------------------------------------------------------------------------------------------
      // Critère « Intervention avec un site, sans facture émise : correction acceptée avec motif, journal SITE_CORRIGE (avant,
      // après, motif) » ; C2 (comptes de la saisie : l'encadrement du SAV) ; C4 (motif saisi tel quel). Chaque compte de
      // l'encadrement corrige une intervention créée avec un site (le conducteur, celle qu'il a créée : son périmètre) ; une
      // intervention terminée, dont le site a été renseigné (QL-2), se corrige, et son journal garde la saisie et la correction,
      // relues par l'API ; bornes du motif (3 à 500 caractères, comptés en caractères et non en octets : « ééé » en fait 6) :
      // 3 et 500 admis. Lectures écartées : une correction réservée à l'administration ; une intervention terminée figée ; une
      // correction qui effacerait la saisie au journal ; un motif réécrit, tronqué ou compté en octets.
      test('V-2 : chaque compte de l’encadrement SAV corrige avec un motif le site d’une intervention qui en a un, sans facture émise ; journal SAV `SITE_CORRIGE` (auteur, ancien et nouveau site, motif saisi) relu par l’API ; terminée comprise ; motifs de 3 et de 500 caractères admis', async () => {
        for (const code of ENCADREMENT_SAV) {
          const it = await intervention(c.part.client, { siteId: c.garage.id, code: code === 'CT' ? 'CT' : 'SA' });
          await corrige('intervention', it.id, c.garage, c.travaux, { code, motif: `${MOTIF} (${code})` });
        }
        const it = await intervention();
        await terminer(it.id);
        await admis('intervention', it.id, c.garage);
        await corrige('intervention', it.id, c.garage, c.travaux, { motif: `   ${MOTIF}  `, quoi: 'terminée, site renseigné puis corrigé, motif entouré d’espaces' });
        assert.equal((await ligne('intervention', it.id)).statut, 'TERMINEE', 'la terminée reste terminée');
        const lus = (await b.ok(b.appeler('get', `/interventions/${it.id}/journal-saisies`))).filter((e) => [ACTION, CORRIGE].includes(e.action));
        assert.deepEqual(lus.map((e) => [e.action, e.motif, e.avant?.site?.id ?? null, e.apres?.site?.id, e.auteurNom]), [
          [CORRIGE, MOTIF, c.garage.id, c.travaux.id, b.secours.name],
          [ACTION, motifAttendu(c.garage), null, c.garage.id, b.secours.name],
        ], 'journal lu par l’API : la correction en tête, la saisie gardée');
        await corrige('intervention', it.id, c.travaux, c.facturation, { motif: 'ééé', quoi: 'motif de 3 caractères (6 octets)' });
        await corrige('intervention', it.id, c.facturation, c.garage, { motif: 'é'.repeat(500), quoi: 'motif de 500 caractères' });
      });

      // Cadrage V-2 : « motif saisi obligatoire (même règle que le motif d'un contrat ou d'une intervention : 3 à 500
      // caractères, sans caractère de contrôle) » ; C5 (même site, 400) ; « même contrôle du site (site du client) » ; ordre de
      // la saisie : site absent, site d'un autre client, même site, motif. Chaque refus sans écriture, le site gardé. Témoin :
      // le même corps avec un motif valide passe. Lectures écartées : une correction sans motif (écrasement silencieux) ; un
      // motif blanc, trop court une fois rogné, trop long, avec un caractère de contrôle (saut de ligne compris) ou de format ;
      // le même site admis (entrée vide au journal) ; un motif contrôlé avant le site (un 400 de motif qui masquerait un site
      // d'un autre client).
      test('V-2 : correction d’une intervention refusée sans écriture : motif absent, blanc, trop court, trop long, avec un caractère de contrôle ou de format (400) ; même site (400) ; site absent (400) ; site d’un autre client ou inexistant (404) ; dans l’ordre site absent, site d’un autre client, même site, motif', async () => {
        const it = await intervention(c.part.client, { siteId: c.garage.id });
        const motifs = [
          ['motif absent', undefined], ['motif nul', null], ['motif vide', ''], ['motif blanc', '   '], ['motif nombre', 123], ['motif tableau', [MOTIF]],
          ['motif de 2 caractères', 'éé'], ['motif de 2 caractères une fois rogné', '   ab   '], ['motif de 501 caractères', 'é'.repeat(501)],
          ['saut de ligne', 'TEST V-2 première ligne\nseconde ligne'], ['caractère de contrôle', 'TEST V-2 erreur\u0007 de site'],
          ['espace sans chasse (format)', 'TEST V-2 erreur​ de site'], ['isolat bidirectionnel (format)', 'TEST V-2 erreur ⁦de site⁩'],
        ];
        for (const [quoi, motif] of motifs) await refuse('intervention', it.id, corpsCorrection(c.travaux.id, motif), 'SA', 400, MSG.motifCorrection, quoi);
        await refuse('intervention', it.id, corpsCorrection(c.garage.id, MOTIF), 'SA', 400, MSG.memeSite, 'même site, motif valide');
        await refuse('intervention', it.id, corpsCorrection(`  ${c.garage.id}  `, MOTIF), 'SA', 400, MSG.memeSite, 'même site entouré d’espaces');
        await refuse('intervention', it.id, { motif: 'ab' }, 'SA', 400, MSG.siteAbsentIntervention, 'ordre : site absent avant le motif');
        await refuse('intervention', it.id, corpsCorrection(c.siteAutreClient.id), 'SA', 404, MSG.siteIntrouvableIntervention, 'ordre : site d’un autre client avant le motif');
        await refuse('intervention', it.id, corpsCorrection(randomUUID(), MOTIF), 'SA', 404, MSG.siteIntrouvableIntervention, 'site inexistant');
        await refuse('intervention', it.id, corpsCorrection(c.garage.id), 'SA', 400, MSG.memeSite, 'ordre : même site avant le motif');
        await corrige('intervention', it.id, c.garage, c.travaux, { quoi: 'témoin : le même corps avec un motif valide' });
      });

      // C2 (mêmes comptes que la saisie) et critère « Comptes non autorisés : 403 ; hors périmètre : 404 ». Intervention qui a
      // un site, placée et affectée à la fiche du technicien (elle est dans son périmètre), corps de correction valide :
      // technicien, responsable, directeur commercial, assistante commerciale, comptable et commercial 403 ; conducteur hors
      // périmètre 404 ; clé d'intégration et sans session 401 ; rien d'écrit. Lecture écartée : une correction ouverte plus
      // largement que la saisie (au technicien affecté, qui voit l'intervention).
      test('V-2 : correction d’une intervention : technicien affecté, responsable, directeur commercial, assistante commerciale, comptable et commercial 403 ; conducteur hors périmètre 404 ; clé d’intégration et sans session 401 ; rien d’écrit', async () => {
        const it = await intervention(c.part.client, { siteId: c.garage.id });
        await planifier(it.id);
        const corps = corpsCorrection(c.travaux.id, MOTIF);
        for (const [code, message] of REFUSES_INTERVENTION) await refuse('intervention', it.id, corps, code, 403, message, `${code} : 403`);
        await refuse('intervention', it.id, corps, 'CT', 404, MSG.interventionIntrouvable, 'CT hors périmètre : 404');
        const cle = await o.cleIntegration();
        await refuse('intervention', it.id, corps, b.entete(cle.apiKey), 401, REFUS.session, 'clé d’intégration : 401');
        await refuse('intervention', it.id, corps, null, 401, REFUS.authentification, 'sans session : 401');
        assert.equal((await ligne('intervention', it.id)).siteId, c.garage.id, 'site gardé');
      });

      // Cadrage V-2 : « mêmes refus d'état (annulée, affaire annulée, contrat annulé, client désactivé) », avant la facture qui
      // a copié le site et avant la saisie. Chaque cas, sur un objet qui a un site, avec un corps de correction valide puis
      // avec le même site sans motif (l'état passe avant la saisie) ; le client désactivé passe aussi avant la facture émise
      // qui a copié le site. Témoin : la fiche réactivée, la correction passe. L'intervention de l'affaire annulée a reçu son
      // site pendant que l'affaire était en cours ; la visite du contrat annulé a copié le site du contrat. Lectures écartées :
      // un refus d'état réservé à la saisie (QL-2), que la correction contournerait ; une saisie lue avant l'état ; un remède
      // « réactivez-le » masqué par le refus de la facture.
      test('V-2 : correction refusée (409) pour une intervention annulée, d’une affaire annulée, une visite d’un contrat annulé et ce contrat, un client désactivé (avant la facture émise qui a copié le site), sans écriture ; la fiche réactivée, la correction passe', async () => {
        const { client: cl, sites: [, travaux, garage] } = await client({ libelle: 'V-2 états' });
        const annulee = await intervention(cl, { siteId: garage.id });
        await annulerIntervention(annulee.id);
        const devis = await devisSigne(cl, 'V-2 affaire annulée');
        const chantier = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' }), 201);
        const dAffaire = await intervention(cl, { chantierId: chantier.id });
        await admis('intervention', dAffaire.id, garage, 'SA', 'témoin : site renseigné pendant que l’affaire est en cours');
        await b.ok(b.appeler('post', `/devis/${devis.id}/annulation`, { motif: 'TEST le client renonce V-2' }));
        const devisContrat = await devisSigne(cl, 'V-2 contrat annulé');
        const cmAnnule = await b.ok(b.appeler('post', `/devis/${devisContrat.id}/convertir`, { cible: 'CONTRAT', siteId: garage.id, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025' }), 201);
        const visite = await b.ok(b.appeler('post', `/contrats-maintenance/${cmAnnule.id}/generer-intervention`, {}), 201);
        await terminer(visite.id);
        await b.ok(b.appeler('post', `/devis/${devisContrat.id}/annulation`, { motif: 'TEST le client renonce au contrat V-2' }));
        assert.deepEqual(
          [(await ligne('intervention', annulee.id)).statut, (await b.prisma.chantier.findUniqueOrThrow({ where: { id: chantier.id } })).statut, await ligne('contrat', cmAnnule.id), await ligne('intervention', visite.id)],
          ['ANNULEE', 'ANNULE', { siteId: garage.id, statut: 'ANNULE' }, { siteId: garage.id, statut: 'TERMINEE' }],
          'témoins : intervention annulée, affaire annulée, contrat annulé avec son site, visite terminée qui a copié le site',
        );
        for (const [type, id, message, quoi] of [
          ['intervention', annulee.id, MSG.interventionAnnulee, 'intervention annulée'],
          ['intervention', dAffaire.id, MSG.affaireAnnulee, 'affaire annulée'],
          ['intervention', visite.id, MSG.visiteContratAnnule, 'visite du contrat annulé'],
          ['contrat', cmAnnule.id, MSG.contratAnnule, 'contrat annulé'],
        ]) {
          await refuse(type, id, corpsCorrection(travaux.id, MOTIF), 'SA', 409, message, `${quoi}, correction valide`);
          await refuse(type, id, corpsCorrection(garage.id), 'AT', 409, message, `${quoi}, même site sans motif`);
        }
        // Client désactivé : un objet sans facture, et un objet dont une facture émise a copié le site (le client passe avant).
        const actif = await intervention(cl, { siteId: garage.id });
        const cmActif = await contrat(cl, { siteId: garage.id });
        const factureCopiee = await intervention(cl, { siteId: garage.id });
        const fIt = await o.brouillon({ client: cl, affaire: { origine: 'INTERVENTION', id: factureCopiee.id }, lignes: LIGNES() });
        await emettre(fIt.id);
        const cmCopie = await contrat(cl, { siteId: garage.id });
        const fCm = await o.brouillon({ client: cl, affaire: { origine: 'CONTRAT', id: cmCopie.id }, lignes: LIGNES() });
        await emettre(fCm.id);
        for (const f of [fIt, fCm]) assert.deepEqual(await o.lieu(f.id), o.lieuDuSite(garage), 'témoin : la facture émise a copié le site');
        await desactiver(cl);
        for (const [type, id, message, quoi] of [
          ['intervention', actif.id, MSG.clientDesactiveIntervention, 'intervention'],
          ['contrat', cmActif.id, MSG.clientDesactiveContrat, 'contrat'],
          ['intervention', factureCopiee.id, MSG.clientDesactiveIntervention, 'intervention dont la facture émise a copié le site'],
          ['contrat', cmCopie.id, MSG.clientDesactiveContrat, 'contrat dont la facture émise a copié le site'],
        ]) {
          await refuse(type, id, corpsCorrection(travaux.id, MOTIF), 'SA', 409, message, `${quoi}, client désactivé, correction valide`);
          await refuse(type, id, corpsCorrection(garage.id), 'AT', 409, message, `${quoi}, client désactivé, même site sans motif`);
        }
        await refuse('intervention', annulee.id, corpsCorrection(travaux.id, MOTIF), 'SA', 409, MSG.interventionAnnulee, 'annulée, client désactivé : l’annulation d’abord');
        await reactiver(cl);
        await refuse('intervention', factureCopiee.id, corpsCorrection(travaux.id, MOTIF), 'SA', 409, MSG.siteCopie, 'fiche réactivée : la facture émise refuse encore');
        await corrige('intervention', actif.id, garage, travaux, { quoi: 'témoin : intervention, fiche réactivée' });
        await corrige('contrat', cmActif.id, garage, travaux, { quoi: 'témoin : contrat, fiche réactivée' });
      });

      // Cadrage V-2 : « Sans site : comportement de QL-2 inchangé (renseigner, journal SITE_RENSEIGNE, motif automatique ; un
      // motif fourni est ignoré) ». Un motif valide, puis des motifs invalides (trop court, caractère de contrôle), fournis lors
      // d'une saisie : 200, entrée `SITE_RENSEIGNE` au motif automatique, aucune `SITE_CORRIGE`. Lectures écartées : le motif
      // saisi écrit à la place du motif automatique ; un motif invalide qui ferait refuser une saisie ; une saisie journalisée
      // comme une correction.
      test('V-2 : un motif fourni lors d’une saisie (intervention ou contrat sans site) est ignoré : 200, journal `SITE_RENSEIGNE` au motif automatique', async () => {
        for (const [type, creer] of [['intervention', () => intervention()], ['contrat', () => contrat()]]) {
          for (const [quoi, motif] of [['motif valide', MOTIF], ['motif trop court', 'ab'], ['caractère de contrôle', 'TEST V-2\u0007']]) {
            const cible = await creer();
            const res = await renseigner(type, cible.id, { siteId: c.travaux.id, motif });
            assert.equal(res.status, 200, `${type}, ${quoi} : ${JSON.stringify(res.body)}`);
            const entrees = await journal(type, cible.id);
            const derniere = entrees.at(-1);
            assert.deepEqual([derniere.action, derniere.motif, derniere.avant.siteId, derniere.apres.siteId], [ACTION, motifAttendu(c.travaux), null, c.travaux.id], `${type}, ${quoi} : journal`);
            assert.equal(entrees.filter((e) => e.action === CORRIGE).length, 0, `${type}, ${quoi} : aucune correction journalisée`);
          }
        }
      });

      // Critère « Après l'émission d'une facture de l'intervention qui a copié le lieu (particulier) : 409 ; un brouillon ne
      // bloque pas et copie le nouveau site à l'émission » ; C3. Le hors périmètre de V-2 (« Après une facture émise qui a copié
      // le site (annulée comprise) : aucune correction ») est remplacé par le lot V-2/R (réponse de Nelson du 15-12-2026,
      // « Oui, après annulation ») : la facture annulée par son avoir total ne bloque plus. Particulier : brouillon créé quand
      // l'intervention porte le garage ; correction admise (le brouillon ne bloque pas) ; émission : le site corrigé (travaux)
      // copié ; correction suivante 409 pour l'administration et l'assistante technique, et avant la saisie (corps vide, même
      // site sans motif) ; le rôle (403) et le périmètre (404) passent avant ; une autre intervention du client, sans facture,
      // se corrige encore ; la facture annulée par un avoir total (qui recopie le lieu) ne bloque plus : la correction passe,
      // avec son motif (V-2/R) ; une facture réglée bloque toujours. Lectures écartées : tout brouillon qui bloquerait ; une
      // copie figée à la création du brouillon ; un refus porté à toutes les interventions du client ; un refus maintenu après
      // l'annulation de la facture par son avoir total (lecture de V-2, remplacée par V-2/R) ; un refus limité au statut
      // « émise » (la facture réglée le lèverait) ; un refus de la facture qui masquerait le rôle ou le périmètre.
      test('V-2 : facture d’une intervention d’un particulier : le brouillon ne bloque pas et copie à l’émission le site corrigé ; la facture émise qui a copié le site bloque la correction (409), réglée aussi ; annulée par son avoir total, elle ne bloque plus (lot V-2/R) ; une autre intervention du client reste corrigeable', async () => {
        const it = await intervention(c.part.client, { siteId: c.garage.id });
        const temoin = await intervention(c.part.client, { siteId: c.garage.id });
        const brouillon = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: it.id }, lignes: LIGNES() });
        await corrige('intervention', it.id, c.garage, c.travaux, { quoi: 'brouillon existant : correction admise' });
        await emettre(brouillon.id);
        assert.deepEqual(await o.lieu(brouillon.id), o.lieuDuSite(c.travaux), 'émission : le site corrigé copié, et non l’ancien');
        for (const code of ['SA', 'AT']) await refuse('intervention', it.id, corpsCorrection(c.garage.id, MOTIF), code, 409, MSG.siteCopie, `${code} : facture émise qui a copié le site`);
        await refuse('intervention', it.id, {}, 'SA', 409, MSG.siteCopie, 'ordre : la facture avant la saisie (corps vide)');
        await refuse('intervention', it.id, corpsCorrection(c.travaux.id), 'SA', 409, MSG.siteCopie, 'ordre : la facture avant le même site et le motif');
        await refuse('intervention', it.id, corpsCorrection(c.garage.id, MOTIF), 'TECH', 403, MSG.roleIntervention, 'ordre : le rôle avant la facture');
        await refuse('intervention', it.id, corpsCorrection(c.garage.id, MOTIF), 'CT', 404, MSG.interventionIntrouvable, 'ordre : le périmètre avant la facture');
        await corrige('intervention', temoin.id, c.garage, c.travaux, { quoi: 'témoin : autre intervention du client, sans facture' });
        const avoir = await o.avoirTotal(brouillon.id);
        assert.equal((await b.facture(brouillon.id)).statut, 'ANNULEE', 'témoin : facture annulée');
        assert.deepEqual(await o.lieu(avoir.id), o.lieuDuSite(c.travaux), 'témoin : l’avoir recopie le lieu');
        await corrige('intervention', it.id, c.travaux, c.garage, { quoi: 'facture annulée par son avoir total : correction admise (lot V-2/R)' });
        const reglee = await intervention(c.part.client, { siteId: c.travaux.id });
        const facture = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: reglee.id }, lignes: LIGNES() });
        await emettre(facture.id);
        const { totalTtc } = await b.facture(facture.id);
        await b.ok(b.appeler('post', '/reglements', { clientId: c.part.client.id, dateReglement: fr(b.jour), montant: Number(totalTtc), moyen: 'VIREMENT', reference: `TEST-V2-${b.suffixe()}`, affectations: [{ factureId: facture.id, montant: Number(totalTtc) }] }), 201);
        assert.equal((await b.facture(facture.id)).statut, 'REGLEE', 'témoin : facture réglée');
        await refuse('intervention', reglee.id, corpsCorrection(c.garage.id, MOTIF), 'SA', 409, MSG.siteCopie, 'facture réglée qui a copié le site');
      });

      // C3 : « une facture émise sans lieu (client professionnel à son site de facturation, ou émise avant que le site soit
      // renseigné) ne bloque pas » ; critère : « professionnel sur un autre site que celui de facturation : 409 ».
      // Professionnel : intervention sur son site de facturation, facture émise sans lieu ; correction admise vers son site de
      // travaux ; une seconde facture émise copie ce site : 409. Particulier : facture émise sans site (aucun lieu), site
      // renseigné puis corrigé : admis. Lectures écartées : toute pièce émise de l'origine qui bloquerait (lecture « aucune
      // facture émise ») ; un professionnel jamais bloqué.
      test('V-2 : une facture émise sans lieu ne bloque pas (professionnel sur son site de facturation, particulier facturé avant que le site soit renseigné) ; le professionnel est bloqué (409) dès qu’une facture émise copie son site de travaux', async () => {
        const { client: pro, sites: [siege, chantierPro] } = await professionnel('V-2 intervention');
        const it = await intervention(pro, { siteId: siege.id });
        const sansLieu = await o.brouillon({ client: pro, affaire: { origine: 'INTERVENTION', id: it.id }, lignes: LIGNES() });
        await emettre(sansLieu.id);
        assert.deepEqual(await o.lieu(sansLieu.id), LIEU_NUL, 'témoin : facture émise sans lieu (site de facturation d’un professionnel)');
        await corrige('intervention', it.id, siege, chantierPro, { quoi: 'professionnel, facture émise sans lieu' });
        const avecLieu = await o.brouillon({ client: pro, affaire: { origine: 'INTERVENTION', id: it.id }, lignes: LIGNES() });
        await emettre(avecLieu.id);
        assert.deepEqual(await o.lieu(avecLieu.id), o.lieuDuSite(chantierPro), 'témoin : la seconde facture copie le site de travaux');
        await refuse('intervention', it.id, corpsCorrection(siege.id, MOTIF), 'SA', 409, MSG.siteCopie, 'professionnel, facture émise qui a copié son site de travaux');
        const particulier = await intervention();
        const avantSite = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: particulier.id }, lignes: LIGNES() });
        await emettre(avantSite.id);
        assert.deepEqual(await o.lieu(avantSite.id), LIEU_NUL, 'témoin : facture émise avant le site, sans lieu');
        await admis('intervention', particulier.id, c.garage);
        await corrige('intervention', particulier.id, c.garage, c.travaux, { quoi: 'particulier, facture émise avant que le site soit renseigné' });
      });

      // ---------------------------------------------------------------------------------------------------------------
      // Contrat de maintenance
      // ---------------------------------------------------------------------------------------------------------------
      // C2 (comptes de la saisie : la gestion des contrats), C8 (contrat clos admis), C9 et hors périmètre (« les visites déjà
      // créées gardent leur site »). Chaque compte de la gestion des contrats corrige un contrat créé avec un site ; un contrat
      // suspendu et un contrat clos se corrigent, le journal se relit par l'API ; la visite générée avant la correction garde
      // l'ancien site (la génération la rend telle quelle) ; terminée et l'échéance avancée, la visite suivante porte le nouveau
      // site. Les autres types 403, clé et sans session 401 ; motif absent ou invalide, même site, site absent 400, site d'un
      // autre client 404 ; rien d'écrit. Lectures écartées : une propagation de la correction aux visites existantes ; le contrat
      // clos refusé ; une correction ouverte au conducteur ; une correction sans motif ou vers le même site.
      test('V-2 : contrat de maintenance : la gestion des contrats corrige le site avec un motif (actif, suspendu, clos), journal du contrat `SITE_CORRIGE` ; la visite déjà générée garde l’ancien site, la suivante porte le nouveau ; autres types 403, clé et sans session 401 ; motif absent ou invalide, même site, site absent 400, site d’un autre client 404 ; rien d’écrit', async () => {
        for (const code of GESTION_CONTRATS) {
          const cm = await contrat(c.part.client, { siteId: c.garage.id });
          await corrige('contrat', cm.id, c.garage, c.travaux, { code });
        }
        const suspendu = await contrat(c.part.client, { siteId: c.garage.id });
        await statutContrat(suspendu.id, 'SUSPENDU');
        await corrige('contrat', suspendu.id, c.garage, c.travaux, { code: 'AT', quoi: 'suspendu' });
        const clos = await contrat(c.part.client, { siteId: c.garage.id });
        await statutContrat(clos.id, 'TERMINE');
        await corrige('contrat', clos.id, c.garage, c.travaux, { quoi: 'clos' });
        assert.equal((await ligne('contrat', clos.id)).statut, 'TERMINE', 'le contrat clos reste clos');
        const lus = await b.ok(b.appeler('get', `/contrats-maintenance/${clos.id}/journal-saisies`));
        assert.deepEqual([lus[0].action, lus[0].motif, lus[0].avant?.site?.id, lus[0].apres?.site?.id, lus[0].cible], [CORRIGE, MOTIF, c.garage.id, c.travaux.id, 'CONTRAT'], 'journal du contrat lu par l’API');

        const cm = await contrat(c.part.client, { siteId: c.garage.id });
        const premiere = await b.ok(b.appeler('post', `/contrats-maintenance/${cm.id}/generer-intervention`, {}), 201);
        assert.equal(premiere.siteId, c.garage.id, 'témoin : la visite copie le site du contrat');
        await corrige('contrat', cm.id, c.garage, c.travaux, { quoi: 'contrat avec sa visite' });
        assert.equal((await ligne('intervention', premiere.id)).siteId, c.garage.id, 'la visite déjà générée garde l’ancien site');
        const relue = await b.ok(b.appeler('post', `/contrats-maintenance/${cm.id}/generer-intervention`, {}), 200);
        assert.deepEqual([relue.id, relue.siteId], [premiere.id, c.garage.id], 'la génération rend la visite existante, avec l’ancien site');
        await terminer(premiere.id);
        await b.ok(b.appeler('post', `/contrats-maintenance/${cm.id}/avancer-echeance`, {}));
        const suivante = await b.ok(b.appeler('post', `/contrats-maintenance/${cm.id}/generer-intervention`, {}), 201);
        assert.deepEqual([suivante.id !== premiere.id, suivante.siteId, (await ligne('intervention', suivante.id)).siteId], [true, c.travaux.id, c.travaux.id], 'la visite suivante porte le nouveau site');
        assert.equal((await ligne('intervention', premiere.id)).siteId, c.garage.id, 'la première garde l’ancien site');

        const corps = corpsCorrection(c.garage.id, MOTIF);
        for (const code of REFUSES_CONTRAT) await refuse('contrat', cm.id, corps, code, 403, MSG.roleContrat, `${code} : 403`);
        const cle = await o.cleIntegration();
        await refuse('contrat', cm.id, corps, b.entete(cle.apiKey), 401, REFUS.session, 'clé d’intégration : 401');
        await refuse('contrat', cm.id, corps, null, 401, REFUS.authentification, 'sans session : 401');
        for (const [quoi, motif] of [['motif absent', undefined], ['motif blanc', '   '], ['motif de 2 caractères une fois rogné', '  éé  '], ['motif de 501 caractères', 'é'.repeat(501)], ['caractère de contrôle', 'TEST V-2 erreur\u0007'], ['espace sans chasse (format)', 'TEST V-2​ erreur']]) {
          await refuse('contrat', cm.id, corpsCorrection(c.garage.id, motif), 'SA', 400, MSG.motifCorrection, `contrat, ${quoi}`);
        }
        await refuse('contrat', cm.id, corpsCorrection(c.travaux.id, MOTIF), 'SA', 400, MSG.memeSite, 'contrat, même site');
        await refuse('contrat', cm.id, corpsCorrection(c.travaux.id), 'SA', 400, MSG.memeSite, 'contrat, ordre : même site avant le motif');
        await refuse('contrat', cm.id, { motif: MOTIF }, 'SA', 400, MSG.siteAbsentContrat, 'contrat, site absent');
        await refuse('contrat', cm.id, corpsCorrection(c.siteAutreClient.id), 'SA', 404, MSG.siteIntrouvableContrat, 'contrat, ordre : site d’un autre client avant le motif');
        assert.equal((await ligne('contrat', cm.id)).siteId, c.travaux.id, 'site gardé');
      });

      // Critère « Contrat de maintenance : idem avec ses factures » (origine CONTRAT) ; C3. Particulier : brouillon du contrat
      // créé avec le garage ; correction admise ; émission : le site corrigé copié ; correction suivante 409 (refus propre au
      // contrat, N5 du contrôle du cadrage V-2/R) pour chaque compte de la gestion des contrats, et avant la saisie (corps
      // vide) ; un autre contrat du client se corrige encore ; la facture annulée par un avoir total ne bloque plus : la
      // correction passe, avec son motif (lot V-2/R, réponse de Nelson du 15-12-2026, « Oui, après annulation »).
      // Professionnel sur son site de facturation : la facture du contrat émise sans lieu ne bloque pas. Lectures écartées : un
      // brouillon qui bloquerait ; une copie figée à la création du brouillon ; un refus porté à tous les contrats du client ;
      // un refus maintenu après l'annulation (lecture de V-2, remplacée par V-2/R) ; une facture sans lieu qui bloquerait.
      test('V-2 : facture d’un contrat de maintenance : le brouillon ne bloque pas et copie le site corrigé ; émise, elle bloque la correction (409) ; annulée par son avoir total, elle ne bloque plus (lot V-2/R) ; un autre contrat du client reste corrigeable ; une facture émise sans lieu (professionnel sur son site de facturation) ne bloque pas', async () => {
        const cm = await contrat(c.part.client, { siteId: c.garage.id });
        const temoin = await contrat(c.part.client, { siteId: c.garage.id });
        const brouillon = await o.brouillon({ client: c.part.client, affaire: { origine: 'CONTRAT', id: cm.id }, lignes: LIGNES() });
        await corrige('contrat', cm.id, c.garage, c.travaux, { quoi: 'brouillon du contrat : correction admise' });
        await emettre(brouillon.id);
        assert.deepEqual(await o.lieu(brouillon.id), o.lieuDuSite(c.travaux), 'émission : le site corrigé du contrat copié');
        for (const code of GESTION_CONTRATS) await refuse('contrat', cm.id, corpsCorrection(c.garage.id, MOTIF), code, 409, MSG.siteCopieContrat, `${code} : facture du contrat émise`);
        await refuse('contrat', cm.id, {}, 'SA', 409, MSG.siteCopieContrat, 'ordre : la facture avant la saisie (corps vide)');
        await refuse('contrat', cm.id, corpsCorrection(c.garage.id, MOTIF), 'CT', 403, MSG.roleContrat, 'ordre : le rôle avant la facture');
        await corrige('contrat', temoin.id, c.garage, c.travaux, { quoi: 'témoin : autre contrat du client, sans facture' });
        await o.avoirTotal(brouillon.id);
        assert.equal((await b.facture(brouillon.id)).statut, 'ANNULEE', 'témoin : facture annulée');
        await corrige('contrat', cm.id, c.travaux, c.garage, { quoi: 'facture du contrat annulée par son avoir total : correction admise (lot V-2/R)' });
        const { client: pro, sites: [siege, chantierPro] } = await professionnel('V-2 contrat');
        const cmPro = await contrat(pro, { siteId: siege.id });
        const sansLieu = await o.brouillon({ client: pro, affaire: { origine: 'CONTRAT', id: cmPro.id }, lignes: LIGNES() });
        await emettre(sansLieu.id);
        assert.deepEqual(await o.lieu(sansLieu.id), LIEU_NUL, 'témoin : facture du contrat émise sans lieu');
        await corrige('contrat', cmPro.id, siege, chantierPro, { quoi: 'professionnel, facture du contrat émise sans lieu' });
      });

      // Critère « Contrat de maintenance : idem avec […] les échéances du contrat récurrent rattaché ; contrat détaché après une
      // échéance qui a copié son site : 409, aussi après un nouveau rattachement ; contrat rattaché après des échéances qui ont
      // copié le site d'un autre contrat : 409 (variante restrictive, C6) » ; C3. Particulier : contrat récurrent de type
      // maintenance R1, contrat de maintenance M1 (garage) rattaché ; brouillon de l'échéance de mars : la correction passe
      // (garage → travaux) ; émise, l'échéance copie le site corrigé ; correction de M1 : 409 ; M1 détaché : 409 ; M1 rattaché
      // à un autre contrat récurrent R2, sans échéance : 409. Variante restrictive : M3, corrigé avant d'être rattaché (témoin),
      // rattaché ensuite à R1, qui a une échéance émise du site de M1 : 409. Professionnel : l'échéance émise sans lieu (site
      // de facturation) ne bloque pas. Lectures écartées : un refus limité au rattachement actuel (levé par le détachement) ;
      // la variante par périodes, non retenue (M3 serait admis) ; un brouillon d'échéance qui bloquerait ; une échéance sans
      // lieu qui bloquerait.
      test('V-2 : échéances du contrat récurrent rattaché : le brouillon ne bloque pas ; l’échéance émise qui a copié le site bloque la correction (409), encore après le détachement et après un rattachement à un autre contrat récurrent ; un contrat rattaché après une échéance émise du site d’un autre contrat est bloqué (variante restrictive C6) ; une échéance émise sans lieu ne bloque pas', async () => {
        const r1 = await recurrent(c.part.client);
        const m1 = await contrat(c.part.client, { siteId: c.garage.id });
        await rattacher(r1, m1);
        const echeance = await b.facturer(r1.id, '2025-03-01');
        await corrige('contrat', m1.id, c.garage, c.travaux, { quoi: 'brouillon d’échéance : correction admise' });
        await o.emise(echeance.id);
        assert.deepEqual(await o.lieu(echeance.id), o.lieuDuSite(c.travaux), 'émission de l’échéance : le site corrigé de M1 copié');
        await refuse('contrat', m1.id, corpsCorrection(c.garage.id, MOTIF), 'SA', 409, MSG.siteCopieContrat, 'M1 rattaché, échéance émise');
        await detacher(r1);
        assert.equal((await b.prisma.contratMaintenance.findUniqueOrThrow({ where: { id: m1.id } })).contratRecurrentId, null, 'témoin : M1 détaché');
        await refuse('contrat', m1.id, corpsCorrection(c.garage.id, MOTIF), 'AT', 409, MSG.siteCopieContrat, 'M1 détaché après l’échéance émise');
        const r2 = await recurrent(c.part.client);
        await rattacher(r2, m1);
        await refuse('contrat', m1.id, corpsCorrection(c.garage.id, MOTIF), 'SA', 409, MSG.siteCopieContrat, 'M1 rattaché à un autre contrat récurrent, sans échéance');
        const m3 = await contrat(c.part.client, { siteId: c.garage.id });
        await corrige('contrat', m3.id, c.garage, c.facturation, { quoi: 'témoin : M3, jamais rattaché' });
        await rattacher(r1, m3);
        await refuse('contrat', m3.id, corpsCorrection(c.garage.id, MOTIF), 'SA', 409, MSG.siteCopieContrat, 'M3 rattaché après une échéance émise du site de M1 (variante restrictive C6)');
        const { client: pro, sites: [siege, chantierPro] } = await professionnel('V-2 échéance');
        const rPro = await recurrent(pro);
        const mPro = await contrat(pro, { siteId: siege.id });
        await rattacher(rPro, mPro);
        const echeancePro = await b.facturer(rPro.id, '2025-03-01');
        await o.emise(echeancePro.id);
        assert.deepEqual(await o.lieu(echeancePro.id), LIEU_NUL, 'témoin : échéance émise sans lieu');
        await corrige('contrat', mPro.id, siege, chantierPro, { quoi: 'professionnel, échéance émise sans lieu' });
      });

      // C7 : « le contrat récurrent rattaché (lu sans verrou) est verrouillé FOR UPDATE avant le contrat de maintenance […], puis
      // le contrat est relu : rattachement changé entre-temps, 409 « conflit concurrent » ». Une transaction tient le contrat
      // récurrent FOR UPDATE (verrou du détachement) et retire le rattachement sans valider : la correction lit le rattachement
      // encore validé, attend le verrou du contrat récurrent (arbre de blocage), puis, le retrait validé, relit le contrat et
      // répond 409, sans écriture. Témoin : relancée, elle passe (contrat détaché, sans échéance émise). Lectures écartées : une
      // correction qui ne prendrait pas le verrou du contrat récurrent (non sérialisée avec l'émission d'une échéance, qui le lit
      // FOR SHARE) ; une correction qui ne relirait pas le rattachement sous verrou (échéances lues sur le mauvais contrat).
      test('V-2 : concurrence : une correction engagée pendant un détachement attend le verrou du contrat récurrent, puis répond 409 (conflit concurrent) sans écriture ; relancée, elle passe', async () => {
        const r = await recurrent(c.part.client);
        const cm = await contrat(c.part.client, { siteId: c.garage.id });
        await rattacher(r, cm);
        const tenu = await tenirVerrou(b.prisma, async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "ContratRecurrent" WHERE "id" = ${r.id} FOR UPDATE`;
          await tx.contratMaintenance.update({ where: { id: cm.id }, data: { contratRecurrentId: null } });
        }, { contexte: 'détachement concurrent (V-2)' });
        let fini = false;
        const reponse = Promise.resolve(renseigner('contrat', cm.id, corpsCorrection(c.travaux.id, MOTIF))).finally(() => { fini = true; });
        let attend;
        try {
          attend = await attendreArbre(b.prisma, tenu.pid, { fini: () => fini, requete: 'FROM "ContratRecurrent" WHERE "id" = \\$1 FOR UPDATE' });
        } finally {
          tenu.liberer();
          await tenu.fin;
        }
        const res = await reponse;
        assert.ok(attend, 'la correction attend le verrou du contrat récurrent');
        assert.deepEqual([res.status, res.body.error], [409, MSG.conflitRattachement], JSON.stringify(res.body));
        assert.equal((await ligne('contrat', cm.id)).siteId, c.garage.id, 'site gardé');
        assert.equal((await journal('contrat', cm.id)).filter((e) => e.action === CORRIGE).length, 0, 'aucune entrée de correction');
        await corrige('contrat', cm.id, c.garage, c.travaux, { quoi: 'témoin : relancée après le détachement' });
      });

      // Audit des droits de #908, T1 et T2 (mutants D7 et D8 survivants : pièces émises lues avant le verrou). La correction lit
      // les pièces émises sous le verrou que l'émission prend en partage avant de copier le site (refuserOrigineAnnulee :
      // l'intervention ; le contrat récurrent pour une échéance). Une transaction tient la fiche du client FOR UPDATE :
      // l'émission prend son verrou partagé puis attend la fiche du client (exigerIdentiteClient, FOR SHARE) ; la correction,
      // lancée ensuite, attend son verrou exclusif derrière l'émission (arbre de blocage). Le verrou relâché, l'émission copie
      // l'ancien site, puis la correction relit les pièces et répond 409, sans écriture. Lecture écartée : des pièces lues avant
      // le verrou (la correction passerait après une pièce qui a copié l'ancien site).
      const correctionPendantEmission = async ({ type, cibleId, factureId, verrou }) => {
        const tenu = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT "id" FROM "Client" WHERE "id" = ${c.part.client.id} FOR UPDATE`, { contexte: 'fiche du client tenue (V-2, émission)' });
        let emissionFinie = false;
        let correctionFinie = false;
        const emission = Promise.resolve(b.emettre(factureId)).finally(() => { emissionFinie = true; });
        let correction;
        try {
          assert.ok(await attendreArbre(b.prisma, tenu.pid, { fini: () => emissionFinie, requete: 'FROM "Client" WHERE "id" = \\$1 FOR SHARE' }), 'l’émission attend la fiche du client');
          correction = Promise.resolve(renseigner(type, cibleId, corpsCorrection(c.travaux.id, MOTIF))).finally(() => { correctionFinie = true; });
          assert.ok(await attendreArbre(b.prisma, tenu.pid, { fini: () => correctionFinie, requete: verrou }), 'la correction attend son verrou derrière l’émission');
        } finally {
          tenu.liberer();
          await tenu.fin;
        }
        const [resEmission, resCorrection] = await Promise.all([emission, correction]);
        assert.equal(resEmission.status, 200, JSON.stringify(resEmission.body));
        assert.deepEqual(await o.lieu(factureId), o.lieuDuSite(c.garage), 'l’émission a copié l’ancien site');
        assert.deepEqual([resCorrection.status, resCorrection.body.error], [409, type === 'contrat' ? MSG.siteCopieContrat : MSG.siteCopie], JSON.stringify(resCorrection.body));
        assert.equal((await ligne(type, cibleId)).siteId, c.garage.id, 'site gardé');
        assert.equal((await journal(type, cibleId)).filter((e) => e.action === CORRIGE).length, 0, 'aucune entrée de correction');
      };
      test('V-2 : concurrence : une correction engagée pendant l’émission d’une facture de l’intervention attend le verrou de l’intervention, puis répond 409 (la facture a copié l’ancien site), sans écriture', async () => {
        const it = await intervention(c.part.client, { siteId: c.garage.id });
        const brouillon = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: it.id }, lignes: LIGNES() });
        await b.ok(o.patch(brouillon.id, { datePrestation: DATE_PRESTATION }));
        await correctionPendantEmission({ type: 'intervention', cibleId: it.id, factureId: brouillon.id, verrou: 'FROM "Intervention" WHERE "id" = \\$1 FOR UPDATE' });
      });
      test('V-2 : concurrence : une correction engagée pendant l’émission d’une échéance du contrat récurrent rattaché attend le verrou du contrat récurrent, puis répond 409 (l’échéance a copié l’ancien site), sans écriture', async () => {
        const r = await recurrent(c.part.client);
        const cm = await contrat(c.part.client, { siteId: c.garage.id });
        await rattacher(r, cm);
        const echeance = await b.facturer(r.id, '2025-03-01');
        await correctionPendantEmission({ type: 'contrat', cibleId: cm.id, factureId: echeance.id, verrou: 'FROM "ContratRecurrent" WHERE "id" = \\$1 FOR UPDATE' });
      });

      // Audit des droits de #908, T3 (mutant D13 survivant : seules les pièces « émises » bloqueraient un contrat). Une facture du
      // contrat réglée, qui a copié le site, bloque la correction comme celle de l'intervention. Lecture écartée : un statut
      // « émise » seul (l'avoir d'une facture annulée, émis, masquait ce cas).
      test('V-2 : une facture réglée du contrat qui a copié le site bloque la correction (409), sans écriture', async () => {
        const cm = await contrat(c.part.client, { siteId: c.garage.id });
        const facture = await o.brouillon({ client: c.part.client, affaire: { origine: 'CONTRAT', id: cm.id }, lignes: LIGNES() });
        await emettre(facture.id);
        assert.deepEqual(await o.lieu(facture.id), o.lieuDuSite(c.garage), 'témoin : la facture du contrat copie le site');
        const { totalTtc } = await b.facture(facture.id);
        await b.ok(b.appeler('post', '/reglements', { clientId: c.part.client.id, dateReglement: fr(b.jour), montant: Number(totalTtc), moyen: 'VIREMENT', reference: `TEST-V2-AUD-${b.suffixe()}`, affectations: [{ factureId: facture.id, montant: Number(totalTtc) }] }), 201);
        assert.equal((await b.facture(facture.id)).statut, 'REGLEE', 'témoin : facture réglée');
        await refuse('contrat', cm.id, corpsCorrection(c.travaux.id, MOTIF), 'SA', 409, MSG.siteCopieContrat, 'facture réglée du contrat qui a copié le site');
      });

      // =================================================================================================================
      // Lot V-2/R : correction d'un site copié par une facture, une fois cette facture annulée
      // =================================================================================================================
      // Point V-2/R de l'avis de l'expert-comptable sur #908 (option R1 : « Permettre la correction, avec motif, quand toutes les
      // pièces non brouillon qui portent ce lieu sont annulées : la facture au statut annulée et son avoir total » ; « Une
      // facture réglée ou créditée en partie reste dans V-1 ») ; carte du 15-12-2026 rédigée par Claude Code, « Permettre de
      // corriger un site copié par une facture, une fois cette facture annulée ? », réponse de Nelson du 15-12-2026 (10:11:01
      // UTC) : « Oui, après annulation ». Cadrage V-2/R, périmètre 1 (règle) et 2 (aucun autre changement de la correction :
      // mêmes routes, comptes, motif obligatoire, journal `SITE_CORRIGE`, verrous, ordre des refus ; la facture annulée garde
      // ses copies, la nouvelle facture de la même origine copie le site corrigé), critères observables ; B1 et N5 du contrôle
      // du cadrage (textes des refus, choix par défaut, à confirmer) ; B3 (variante C6 gardée, plus restrictive que le texte de
      // l'option, critère des échéances scindé ; choix par défaut, à confirmer) ; N13 (concurrence, facultatif).
      describe('Lot V-2/R : correction d’un site copié par une facture, une fois chacune de ces factures annulée par son avoir total', () => {
        // Refus de l'annulation (factures/routes.ts, inchangés par le lot) : une facture créditée en partie ou réglée ne
        // s'annule pas, d'où le 409 de la correction qui demeure.
        const ANNULATION_AVOIRS_PARTIELS = 'Cette facture porte déjà un ou plusieurs avoirs partiels : elle ne peut plus être annulée en totalité.';
        const ANNULATION_REGLEMENT = 'Cette facture a reçu un règlement : elle ne peut plus être annulée en totalité. Émettez un avoir partiel ou, si le règlement a été saisi par erreur, l’administration doit d’abord le contre-passer.';
        const MOTIF_R = 'TEST V-2/R : facture annulée par son avoir total, travaux exécutés ailleurs';
        const CHEMIN_GARAGE = 'Lieu des travaux : 21 chemin du Garage, 14400 Bayeux';
        const CHEMIN_TRAVAUX = 'Lieu des travaux : 8 allée des Travaux, Porte 2, 50000 Saint-Lô';

        // Facture émise de l'origine : brouillon de lignes d'une seule nature (une ligne de prestation : aucune catégorie à
        // choisir depuis RI-2/C, #912), date de la prestation, émission ; le lieu copié relu en base.
        const factureEmise = async (affaire, site) => {
          const f = await o.brouillon({ client: c.part.client, affaire, lignes: LIGNES() });
          await emettre(f.id);
          assert.deepEqual(await o.lieu(f.id), o.lieuDuSite(site), 'témoin : la facture émise copie le site');
          return f;
        };
        // Annulation par l'avoir total (POST /api/factures/:id/annuler) : la facture passe « annulée », son avoir naît émis,
        // avoir d'annulation de cette facture, et recopie son lieu.
        const annuler = async (factureId, site) => {
          const avoir = await o.avoirTotal(factureId);
          assert.equal((await b.facture(factureId)).statut, 'ANNULEE', 'témoin : facture annulée');
          const a = await b.facture(avoir.id);
          assert.deepEqual([a.type, a.statut, a.estAvoirAnnulation, a.factureOrigineId], ['AVOIR', 'EMISE', true, factureId], 'témoin : avoir d’annulation émis');
          assert.deepEqual(await o.lieu(avoir.id), o.lieuDuSite(site), 'témoin : l’avoir recopie le lieu de sa facture');
          return avoir;
        };
        // Pièce figée : ligne de la facture (statut, numéro, origine, totaux), lieu copié, lignes.
        const figee = async (id) => ({ facture: await b.facture(id), lieu: await o.lieu(id), lignes: await b.lignesFacture(id) });
        const regler = async (f) => {
          const { totalTtc } = await b.facture(f.id);
          await b.ok(b.appeler('post', '/reglements', { clientId: c.part.client.id, dateReglement: fr(b.jour), montant: Number(totalTtc), moyen: 'VIREMENT', reference: `TEST-V2R-${b.suffixe()}`, affectations: [{ factureId: f.id, montant: Number(totalTtc) }] }), 201);
          assert.equal((await b.facture(f.id)).statut, 'REGLEE', 'témoin : facture réglée');
        };

        // ---------------------------------------------------------------------------------------------------------------
        // Intervention
        // ---------------------------------------------------------------------------------------------------------------
        // Critère « Intervention d'un particulier : facture émise avec lieu → correction 409 ; après annulation (avoir total) →
        // correction acceptée avec motif, journal SITE_CORRIGE ; nouveau brouillon de la même intervention émis avec le lieu
        // corrigé ; la facture annulée et son avoir gardent l'ancien lieu » ; périmètre 2. F1 émise avec le garage : 409, au
        // texte de l'intervention. F1 annulée par son avoir total A1 : le rôle (403), le périmètre (404), la clé et l'absence de
        // session (401) refusent toujours, puis le motif absent et le même site (400) : l'annulation n'ouvre la correction qu'avec
        // un motif. L'assistante technique corrige (garage → travaux) : réponse, base, une entrée `SITE_CORRIGE` à son nom, avec
        // son motif, relue par l'API. F1 et A1 gardent ligne, lieu (garage) et lignes, et leur PDF imprime encore le garage. F2,
        // nouveau brouillon de la même intervention, émis : il copie et imprime le site corrigé ; la correction est de nouveau
        // refusée (F2 la bloque). Lectures écartées : un refus maintenu après l'annulation (V-2) ; une annulation qui ouvrirait la
        // correction sans motif, ou à un autre compte ; une correction qui réécrirait la copie de la facture annulée ou de son
        // avoir (pièces figées) ; une nouvelle facture qui recopierait l'ancien lieu (celui de F1) ; une correction laissée ouverte
        // après l'émission de F2.
        test('V-2/R : intervention d’un particulier : la facture émise qui a copié le site refuse la correction (409) ; annulée par son avoir total, la correction passe avec un motif (journal `SITE_CORRIGE`), mêmes refus de rôle, de périmètre, de clé et de motif ; la facture annulée et son avoir gardent l’ancien lieu ; la nouvelle facture de l’intervention copie le site corrigé, puis bloque à son tour', async () => {
          const it = await intervention(c.part.client, { siteId: c.garage.id });
          const f1 = await factureEmise({ origine: 'INTERVENTION', id: it.id }, c.garage);
          for (const code of ['SA', 'AT']) await refuse('intervention', it.id, corpsCorrection(c.travaux.id, MOTIF_R), code, 409, MSG.siteCopie, `${code} : F1 émise, non annulée`);
          const a1 = await annuler(f1.id, c.garage);
          const figeesAvant = { f1: await figee(f1.id), a1: await figee(a1.id) };
          const corps = corpsCorrection(c.travaux.id, MOTIF_R);
          await refuse('intervention', it.id, corps, 'TECH', 403, MSG.roleIntervention, 'F1 annulée : le technicien reste refusé');
          await refuse('intervention', it.id, corps, 'COM', 403, MSG.commercial, 'F1 annulée : le commercial reste refusé');
          await refuse('intervention', it.id, corps, 'CT', 404, MSG.interventionIntrouvable, 'F1 annulée : le conducteur hors périmètre reste refusé');
          const cle = await o.cleIntegration();
          await refuse('intervention', it.id, corps, b.entete(cle.apiKey), 401, REFUS.session, 'F1 annulée : clé d’intégration 401');
          await refuse('intervention', it.id, corps, null, 401, REFUS.authentification, 'F1 annulée : sans session 401');
          await refuse('intervention', it.id, corpsCorrection(c.travaux.id), 'SA', 400, MSG.motifCorrection, 'F1 annulée : motif absent 400');
          await refuse('intervention', it.id, corpsCorrection(c.garage.id, MOTIF_R), 'SA', 400, MSG.memeSite, 'F1 annulée : même site 400');
          await corrige('intervention', it.id, c.garage, c.travaux, { code: 'AT', motif: MOTIF_R, quoi: 'F1 annulée par son avoir total : correction admise' });
          const lus = await b.ok(b.appeler('get', `/interventions/${it.id}/journal-saisies`));
          assert.deepEqual([lus[0].action, lus[0].motif, lus[0].auteurNom, lus[0].avant?.site?.id, lus[0].apres?.site?.id], ['SITE_CORRIGE', MOTIF_R, b.comptes.AT.name, c.garage.id, c.travaux.id], 'journal SAV lu par l’API');
          assert.deepEqual({ f1: await figee(f1.id), a1: await figee(a1.id) }, figeesAvant, 'F1 et A1 inchangées : ligne, lieu (garage), lignes');
          assert.deepEqual(figeesAvant.f1.lieu, o.lieuDuSite(c.garage), 'F1 garde l’ancien lieu');
          assert.deepEqual(figeesAvant.a1.lieu, o.lieuDuSite(c.garage), 'A1 garde l’ancien lieu');
          for (const [nom, id] of [['F1', f1.id], ['A1', a1.id]]) {
            const texte = await b.pdf(id);
            assert.ok(texte.includes(CHEMIN_GARAGE) && !texte.includes('8 allée des Travaux'), `${nom} : PDF à l’ancien lieu : ${texte}`);
          }
          const f2 = await factureEmise({ origine: 'INTERVENTION', id: it.id }, c.travaux);
          assert.equal(ligneLieuSite(c.travaux), CHEMIN_TRAVAUX, 'témoin : ligne de l’aide');
          assert.ok((await b.pdf(f2.id)).includes(CHEMIN_TRAVAUX), 'F2 : PDF au site corrigé');
          await refuse('intervention', it.id, corpsCorrection(c.garage.id, MOTIF_R), 'SA', 409, MSG.siteCopie, 'F2 émise : la correction de nouveau refusée');
        });

        // Critère « Deux factures avec lieu, une seule annulée → 409 ; les deux annulées → acceptée » (« toutes les pièces
        // non brouillon qui portent ce lieu sont annulées »). Intervention I1 (créée par le conducteur, dans son périmètre) :
        // F1 et F2 émises au garage ; F2, la plus récente, annulée seule : 409 ; F1 annulée à son tour : le conducteur corrige.
        // Intervention I2 : G1 annulée seule, la plus ancienne : 409 ; G2 annulée : correction admise. Lectures écartées : une
        // seule facture annulée qui suffirait ; la dernière facture émise (I1) ou la première (I2) qui déciderait seule ; une
        // correction réservée à l'administration après l'annulation.
        test('V-2/R : deux factures émises de l’intervention ont copié le site : une seule annulée (la plus récente, puis la plus ancienne), la correction reste refusée (409) ; les deux annulées, le conducteur dans son périmètre corrige', async () => {
          const i1 = await intervention(c.part.client, { siteId: c.garage.id, code: 'CT' });
          const f1 = await factureEmise({ origine: 'INTERVENTION', id: i1.id }, c.garage);
          const f2 = await factureEmise({ origine: 'INTERVENTION', id: i1.id }, c.garage);
          await annuler(f2.id, c.garage);
          await refuse('intervention', i1.id, corpsCorrection(c.travaux.id, MOTIF_R), 'CT', 409, MSG.siteCopie, 'I1 : F2 annulée, F1 émise');
          await annuler(f1.id, c.garage);
          await corrige('intervention', i1.id, c.garage, c.travaux, { code: 'CT', motif: MOTIF_R, quoi: 'I1 : F1 et F2 annulées' });
          const i2 = await intervention(c.part.client, { siteId: c.garage.id });
          const g1 = await factureEmise({ origine: 'INTERVENTION', id: i2.id }, c.garage);
          const g2 = await factureEmise({ origine: 'INTERVENTION', id: i2.id }, c.garage);
          await annuler(g1.id, c.garage);
          await refuse('intervention', i2.id, corpsCorrection(c.travaux.id, MOTIF_R), 'SA', 409, MSG.siteCopie, 'I2 : G1 annulée, G2 émise');
          await annuler(g2.id, c.garage);
          await corrige('intervention', i2.id, c.garage, c.travaux, { motif: MOTIF_R, quoi: 'I2 : G1 et G2 annulées' });
        });

        // Critère « Facture avec avoir partiel (non annulable) → 409 ; facture réglée → 409 » ; avis : « Une facture réglée ou
        // créditée en partie reste dans V-1 ». F, créditée en partie (avoir partiel qui recopie le lieu) : son annulation est
        // refusée (409, refus existant, rien d'écrit) et la correction aussi (409). G, réglée : même chose. Lectures écartées :
        // un avoir partiel pris pour une annulation ; un refus limité au statut « émise » (la facture réglée le lèverait) ; une
        // annulation de ces factures qui serait admise.
        test('V-2/R : facture créditée en partie ou réglée : elle ne s’annule pas (409, refus existants) et la correction du site qu’elle a copié reste refusée (409), sans écriture', async () => {
          const it = await intervention(c.part.client, { siteId: c.garage.id });
          const f = await factureEmise({ origine: 'INTERVENTION', id: it.id }, c.garage);
          const partiel = await o.avoirPartiel(f.id, [{ ordre: 0, designation: 'TEST V-2/R geste commercial', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }]);
          const p = await b.facture(partiel.id);
          assert.deepEqual([p.type, p.statut, p.estAvoirAnnulation, p.factureOrigineId, (await b.facture(f.id)).statut], ['AVOIR', 'EMISE', false, f.id, 'EMISE'], 'témoin : avoir partiel émis, facture restée émise');
          assert.deepEqual(await o.lieu(partiel.id), o.lieuDuSite(c.garage), 'témoin : l’avoir partiel recopie le lieu');
          await b.refuse(() => b.avoirTotal(f.id), 409, ANNULATION_AVOIRS_PARTIELS, 'facture créditée en partie : annulation refusée');
          await refuse('intervention', it.id, corpsCorrection(c.travaux.id, MOTIF_R), 'SA', 409, MSG.siteCopie, 'facture créditée en partie');
          const reglee = await intervention(c.part.client, { siteId: c.garage.id });
          const g = await factureEmise({ origine: 'INTERVENTION', id: reglee.id }, c.garage);
          await regler(g);
          await b.refuse(() => b.avoirTotal(g.id), 409, ANNULATION_REGLEMENT, 'facture réglée : annulation refusée');
          await refuse('intervention', reglee.id, corpsCorrection(c.travaux.id, MOTIF_R), 'AT', 409, MSG.siteCopie, 'facture réglée');
        });

        // N13 du contrôle du cadrage (facultatif) ; N4 et commentaire de siteCopieParPieceEmise : « L'annulation n'ajoute aucun
        // verrou : elle passe la facture ANNULEE et crée son avoir dans une même transaction […] ; une annulation pas encore
        // validée laisse la facture émise, et la correction est refusée ». Une transaction tient la ligne de l'année de la
        // séquence des avoirs ; l'annulation de F, lancée ensuite, prend le verrou de F puis attend la séquence (arbre de
        // blocage). Pendant cette attente, la correction répond 409, sans attendre l'annulation (elle n'entre pas dans l'arbre de
        // blocage) et sans écriture. Le verrou relâché, l'annulation aboutit ; la correction relancée passe. Lectures écartées :
        // une correction qui lirait l'annulation non validée (admise trop tôt) ; une correction qui attendrait le verrou de la
        // facture (elle ne répondrait qu'après l'annulation).
        test('V-2/R : concurrence : une correction engagée pendant une annulation pas encore validée répond 409 sans l’attendre, sans écriture ; l’annulation validée, la correction passe', async () => {
          const it = await intervention(c.part.client, { siteId: c.garage.id });
          const f = await factureEmise({ origine: 'INTERVENTION', id: it.id }, c.garage);
          const annee = Number(b.jour.slice(0, 4));
          const tenu = await tenirVerrou(b.prisma, (tx) => tx.$executeRaw`INSERT INTO "SequenceAvoir" ("annee", "dernierNumero") VALUES (${annee}, 0)
            ON CONFLICT ("annee") DO UPDATE SET "dernierNumero" = "SequenceAvoir"."dernierNumero"`, { contexte: 'séquence des avoirs tenue (V-2/R, annulation)' });
          let annulationFinie = false;
          let correctionFinie = false;
          const annulation = Promise.resolve(b.avoirTotal(f.id)).finally(() => { annulationFinie = true; });
          let correction;
          let correctionBloquee;
          let annulationEnCours;
          try {
            assert.ok(await attendreArbre(b.prisma, tenu.pid, { fini: () => annulationFinie, requete: 'SequenceAvoir' }), 'l’annulation attend la séquence des avoirs');
            correction = Promise.resolve(renseigner('intervention', it.id, corpsCorrection(c.travaux.id, MOTIF_R))).finally(() => { correctionFinie = true; });
            // Au moins deux sessions dans l'arbre : l'annulation et la correction, si elle attendait le verrou de la facture.
            correctionBloquee = await attendreArbre(b.prisma, tenu.pid, { auMoins: 2, fini: () => correctionFinie });
            // Bloquée, la correction ne répondrait qu'après l'annulation, donc après le relâchement du verrou.
            if (!correctionBloquee) await correction;
            annulationEnCours = !annulationFinie;
          } finally {
            tenu.liberer();
            await tenu.fin;
          }
          assert.equal(correctionBloquee, false, 'la correction n’attend pas l’annulation');
          assert.equal(annulationEnCours, true, 'la correction a répondu pendant l’annulation en cours');
          const resCorrection = await correction;
          assert.deepEqual([resCorrection.status, resCorrection.body.error], [409, MSG.siteCopie], JSON.stringify(resCorrection.body));
          assert.equal((await ligne('intervention', it.id)).siteId, c.garage.id, 'site gardé');
          assert.equal((await journal('intervention', it.id)).filter((e) => e.action === CORRIGE).length, 0, 'aucune entrée de correction');
          const resAnnulation = await annulation;
          assert.equal(resAnnulation.status, 200, JSON.stringify(resAnnulation.body));
          assert.equal((await b.facture(f.id)).statut, 'ANNULEE', 'l’annulation a abouti');
          await corrige('intervention', it.id, c.garage, c.travaux, { motif: MOTIF_R, quoi: 'relancée après l’annulation validée' });
        });

        // ---------------------------------------------------------------------------------------------------------------
        // Contrat de maintenance
        // ---------------------------------------------------------------------------------------------------------------
        // Critère « Contrat de maintenance : facture CONTRAT annulée → acceptée » ; périmètre 2. F1 du contrat émise au garage :
        // 409 au texte du contrat (N5), pour chaque compte de la gestion des contrats. F1 annulée par son avoir total : le
        // conducteur et le commercial (403), la clé (401), le motif absent (400) refusent toujours ; l'assistante technique
        // corrige (garage → travaux), journal du contrat `SITE_CORRIGE` relu par l'API ; F1 et A1 inchangées ; F2 du contrat,
        // émise, copie le site corrigé, et bloque à son tour. Lectures écartées : un refus maintenu après l'annulation ; le refus
        // de l'intervention donné au contrat ; une correction qui toucherait la facture annulée ou son avoir ; une nouvelle
        // facture qui recopierait l'ancien lieu.
        test('V-2/R : contrat de maintenance : sa facture émise refuse la correction (409, refus propre au contrat) ; annulée par son avoir total, la gestion des contrats corrige avec un motif, mêmes refus de rôle, de clé et de motif ; la facture annulée et son avoir gardent l’ancien lieu ; la nouvelle facture du contrat copie le site corrigé', async () => {
          const cm = await contrat(c.part.client, { siteId: c.garage.id });
          const f1 = await factureEmise({ origine: 'CONTRAT', id: cm.id }, c.garage);
          for (const code of GESTION_CONTRATS) await refuse('contrat', cm.id, corpsCorrection(c.travaux.id, MOTIF_R), code, 409, MSG.siteCopieContrat, `${code} : F1 du contrat émise`);
          const a1 = await annuler(f1.id, c.garage);
          const figeesAvant = { f1: await figee(f1.id), a1: await figee(a1.id) };
          const corps = corpsCorrection(c.travaux.id, MOTIF_R);
          for (const code of ['CT', 'COM']) await refuse('contrat', cm.id, corps, code, 403, MSG.roleContrat, `F1 annulée : ${code} reste refusé`);
          const cle = await o.cleIntegration();
          await refuse('contrat', cm.id, corps, b.entete(cle.apiKey), 401, REFUS.session, 'F1 annulée : clé d’intégration 401');
          await refuse('contrat', cm.id, corpsCorrection(c.travaux.id), 'SA', 400, MSG.motifCorrection, 'F1 annulée : motif absent 400');
          await corrige('contrat', cm.id, c.garage, c.travaux, { code: 'AT', motif: MOTIF_R, quoi: 'F1 du contrat annulée : correction admise' });
          const lus = await b.ok(b.appeler('get', `/contrats-maintenance/${cm.id}/journal-saisies`));
          assert.deepEqual([lus[0].action, lus[0].motif, lus[0].avant?.site?.id, lus[0].apres?.site?.id], ['SITE_CORRIGE', MOTIF_R, c.garage.id, c.travaux.id], 'journal du contrat lu par l’API');
          assert.deepEqual({ f1: await figee(f1.id), a1: await figee(a1.id) }, figeesAvant, 'F1 et A1 inchangées : ligne, lieu (garage), lignes');
          assert.deepEqual([figeesAvant.f1.lieu, figeesAvant.a1.lieu], [o.lieuDuSite(c.garage), o.lieuDuSite(c.garage)], 'F1 et A1 gardent l’ancien lieu');
          await factureEmise({ origine: 'CONTRAT', id: cm.id }, c.travaux);
          await refuse('contrat', cm.id, corpsCorrection(c.garage.id, MOTIF_R), 'SA', 409, MSG.siteCopieContrat, 'F2 du contrat émise : la correction de nouveau refusée');
        });

        // Critère scindé par B3 : « échéance du CR rattaché qui a copié ce site, annulée → 200 ». Contrat récurrent de type
        // maintenance R, contrat de maintenance M (garage) rattaché ; échéance de mars émise : elle copie le garage ; correction
        // 409 (texte du contrat). L'échéance annulée par son avoir total : M se corrige (garage → travaux) ; l'échéance annulée
        // et son avoir gardent le garage ; la même période facturée de nouveau et émise copie le site corrigé, et bloque à son
        // tour. Lectures écartées : une échéance annulée qui bloquerait encore (condition d'annulation limitée aux factures de
        // l'origine CONTRAT) ; une nouvelle échéance qui recopierait l'ancien lieu.
        test('V-2/R : échéance du contrat récurrent rattaché qui a copié le site : émise, elle refuse la correction (409) ; annulée par son avoir total, le contrat de maintenance se corrige ; l’échéance annulée et son avoir gardent l’ancien lieu ; l’échéance refacturée copie le site corrigé', async () => {
          const r = await recurrent(c.part.client);
          const m = await contrat(c.part.client, { siteId: c.garage.id });
          await rattacher(r, m);
          const e1 = await b.facturer(r.id, '2025-03-01');
          await o.emise(e1.id);
          assert.deepEqual(await o.lieu(e1.id), o.lieuDuSite(c.garage), 'témoin : l’échéance copie le site de M');
          await refuse('contrat', m.id, corpsCorrection(c.travaux.id, MOTIF_R), 'SA', 409, MSG.siteCopieContrat, 'échéance émise, non annulée');
          const a1 = await annuler(e1.id, c.garage);
          const figeesAvant = { e1: await figee(e1.id), a1: await figee(a1.id) };
          await corrige('contrat', m.id, c.garage, c.travaux, { motif: MOTIF_R, quoi: 'échéance annulée : correction admise' });
          assert.deepEqual({ e1: await figee(e1.id), a1: await figee(a1.id) }, figeesAvant, 'échéance annulée et avoir inchangés');
          const e2 = await b.facturer(r.id, '2025-03-01');
          await o.emise(e2.id);
          assert.deepEqual(await o.lieu(e2.id), o.lieuDuSite(c.travaux), 'échéance refacturée : le site corrigé copié');
          await refuse('contrat', m.id, corpsCorrection(c.garage.id, MOTIF_R), 'AT', 409, MSG.siteCopieContrat, 'échéance refacturée émise : la correction de nouveau refusée');
        });

        // Critère scindé par B3 : « échéance non annulée qui a copié le site d'un autre contrat → 409 ; échéance non annulée d'un
        // CR rattaché autrefois → 409 » (variante restrictive C6 gardée, plus restrictive que le texte de l'option ; choix par
        // défaut, à confirmer). R rattaché à M1 (garage) ; échéance émise : copie le garage ; R détaché de M1, puis rattaché à M3
        // (site de facturation). M1, rattaché autrefois : 409 ; M3, dont le contrat récurrent a une échéance émise du site de M1 :
        // 409 ; les deux au texte du contrat, qui nomme ce cas. L'échéance annulée par son avoir total : M1 et M3 se corrigent.
        // Lectures écartées : un refus limité au rattachement actuel (M1 serait admis) ; la variante par périodes (M3 serait
        // admis) ; le refus de l'intervention, qui ne nomme pas le contrat rattaché avant ; une échéance annulée qui bloquerait
        // encore un ancien rattachement ou un autre contrat.
        test('V-2/R : échéance non annulée d’un contrat récurrent rattaché autrefois, ou qui a copié le site d’un autre contrat de maintenance : 409 au refus propre au contrat (variante restrictive C6) ; l’échéance annulée par son avoir total, les deux contrats se corrigent', async () => {
          const r = await recurrent(c.part.client);
          const m1 = await contrat(c.part.client, { siteId: c.garage.id });
          await rattacher(r, m1);
          const e = await b.facturer(r.id, '2025-03-01');
          await o.emise(e.id);
          assert.deepEqual(await o.lieu(e.id), o.lieuDuSite(c.garage), 'témoin : l’échéance copie le site de M1');
          await detacher(r);
          const m3 = await contrat(c.part.client, { siteId: c.facturation.id });
          await rattacher(r, m3);
          assert.deepEqual([(await b.prisma.contratMaintenance.findUniqueOrThrow({ where: { id: m1.id } })).contratRecurrentId, (await b.prisma.contratMaintenance.findUniqueOrThrow({ where: { id: m3.id } })).contratRecurrentId], [null, r.id], 'témoin : M1 détaché, M3 rattaché');
          await refuse('contrat', m1.id, corpsCorrection(c.travaux.id, MOTIF_R), 'SA', 409, MSG.siteCopieContrat, 'M1 : échéance non annulée d’un contrat récurrent rattaché autrefois');
          await refuse('contrat', m3.id, corpsCorrection(c.travaux.id, MOTIF_R), 'AT', 409, MSG.siteCopieContrat, 'M3 : échéance non annulée qui a copié le site de M1');
          await annuler(e.id, c.garage);
          await corrige('contrat', m1.id, c.garage, c.travaux, { motif: MOTIF_R, quoi: 'M1 : échéance annulée' });
          await corrige('contrat', m3.id, c.facturation, c.travaux, { code: 'AT', motif: MOTIF_R, quoi: 'M3 : échéance annulée' });
        });

        // Audit droits et sécurité de #914 (C1) : variante C6, cas du contrat de maintenance rattaché APRÈS. R rattaché à M1
        // (garage), détaché sans échéance, puis rattaché à M3 (site de facturation) ; l'échéance émise copie le site de M3, et
        // jamais celui de M1. M1, rattaché autrefois à R, est refusé (409) au texte du contrat, qui ne dit plus « rattaché avant
        // lui » ; M3 aussi. L'échéance annulée par son avoir total, M1 se corrige. Lectures écartées : un refus qui ne viserait que
        // les contrats rattachés avant celui dont l'échéance a copié le site ; un refus qui dirait que le site de M1 a été copié.
        test('V-2/R : échéance qui a copié le site d’un contrat de maintenance rattaché après lui au même contrat récurrent : 409 au refus propre au contrat, qui ne le dit pas « rattaché avant lui » ; l’échéance annulée par son avoir total, le contrat se corrige', async () => {
          const r = await recurrent(c.part.client);
          const m1 = await contrat(c.part.client, { siteId: c.garage.id });
          await rattacher(r, m1);
          await detacher(r);
          const m3 = await contrat(c.part.client, { siteId: c.facturation.id });
          await rattacher(r, m3);
          const e = await b.facturer(r.id, '2025-03-01');
          await o.emise(e.id);
          assert.deepEqual(await o.lieu(e.id), o.lieuDuSite(c.facturation), 'témoin : l’échéance copie le site de M3, rattaché après M1');
          assert.deepEqual((await journal('contrat', m1.id)).map((x) => x.action).filter((a) => a.endsWith('CONTRAT_RECURRENT')).sort(), ['DETACHEMENT_CONTRAT_RECURRENT', 'RATTACHEMENT_CONTRAT_RECURRENT'], 'témoin : M1 rattaché puis détaché avant M3');
          assert.ok(!MSG.siteCopieContrat.includes('avant lui'), 'le refus ne restreint pas le cas aux contrats rattachés avant');
          await refuse('contrat', m1.id, corpsCorrection(c.travaux.id, MOTIF_R), 'SA', 409, MSG.siteCopieContrat, 'M1 : échéance qui a copié le site de M3, rattaché après lui');
          await refuse('contrat', m3.id, corpsCorrection(c.travaux.id, MOTIF_R), 'AT', 409, MSG.siteCopieContrat, 'M3 : échéance qui a copié son site');
          await annuler(e.id, c.facturation);
          await corrige('contrat', m1.id, c.garage, c.travaux, { motif: MOTIF_R, quoi: 'M1 : échéance annulée' });
        });

        // =================================================================================================================
        // Lot V-2/R0 : une facture émise à 0,00 € ne bloque plus la correction du site
        // =================================================================================================================
        // Point V-2/R0 de l'avis de l'expert-comptable sur #914 (option Z1 : « Ne pas compter, dans le blocage, une facture émise
        // à 0,00 € (TTC exactement nul), comme le repère « déjà facturée » depuis #529 ») ; carte du 15-12-2026 rédigée par
        // Claude Code, « Ne plus compter une facture à 0,00 € pour bloquer la correction d'un site ? », réponse de Nelson du
        // 15-12-2026 (14:02:24 UTC) : « Oui, l'ignorer (petit lot) » (option : « Une facture émise à 0,00 € garde l'ancien lieu
        // mais ne bloque plus : le site se corrige avec un motif qui la cite. »). Règle éprouvée : les deux requêtes de
        // siteCopieParPieceEmise (clients/siteRenseigne.ts ; intervention, puis contrat de maintenance avec les échéances des
        // contrats récurrents rattachés) écartent la pièce de TTC exactement nul, comme FACTURE_VIVANTE (factures/repere.ts).
        // Une telle facture ne s'annule pas (409) et ne reçoit aucun avoir (décisions de Nelson du 10-11-2026) : sans le lot,
        // elle bloquait la correction sans aucune voie. Une facture de montant non nul bloque toujours, même à côté d'une facture
        // à 0,00 €, et les refus de rôle, de périmètre, de clé et de motif restent ceux de V-2. Refus de l'intervention au texte
        // `REFUS_SITE_COPIE` réécrit par le lot (MSG.siteCopie) ; refus du contrat inchangé (MSG.siteCopieContrat).
        //
        // Montants (le lot place une frontière sur un montant, classé C) : chaque pièce est créée et émise par l'API, ses totaux
        // relus en base en décimal (numeric::text). Chaque construction écarte une lecture plausible de « facture émise à 0,00 € » :
        //  - Z, ligne offerte : 1 × 0,00 € HT à 20 % → 0.00 / 0.00 / 0.00. Ne bloque pas (lecture retenue : TTC exactement nul) ;
        //  - Z', nulle par l'arrondi de la ligne : 0,25 × 0,01 € HT = 0,0025 € → 0,00 € HT (arrondi commercial de la ligne au
        //    centime), TVA 0,00 €, TTC 0,00 €, prix unitaire NON nul. Ne bloque pas. Écarte la lecture « facture offerte » (prix
        //    unitaire nul sur chaque ligne), qui la compterait ;
        //  - U, un centime : 1 × 0,01 € HT à 20 % → TVA 0,002 € arrondie à 0,00 €, TTC 0,01 €. Bloque (409). Écarte « TTC au plus
        //    0,01 € » (mutant « ≤ 0,01 » de #529), « TVA nulle » (sa TVA vaut 0,00 €) et tout arrondi plus large que le centime
        //    (au dixième ou à l'euro, U vaudrait 0) ;
        //  - T, TVA seule : 0,00 € HT, 0,01 € de TVA à 20 %, 0,01 € TTC. Ne se crée pas par l'API, mais la base l'admet (la TVA n'est
        //    pas gardée par sa base, #243 ; même preuve que C2 de l'audit des montants de #530, avoir-non-nul.test.mjs) : écrite en
        //    SQL sur un brouillon, puis émise par l'API. Bloque (409). Écarte « HT nul » (audit des droits de #919, C1) ;
        //  - non départagées, et dites équivalentes : « > 0 » et « <> 0 » : toute pièce non brouillon a ses totaux positifs ou nuls
        //    (verifier_coherence_piece, migration 20261125120000_coherence_pieces_emises), et la requête écarte déjà les brouillons ;
        //    une facture réglée à 0,00 € ne se construit pas (#529).
        describe('Lot V-2/R0 : une facture émise à 0,00 € garde l’ancien lieu mais ne bloque plus la correction du site', () => {
          // Refus existants, au texte exact (factures/routes.ts et factures/metier.ts, inchangés par le lot).
          const ANNULATION_ZERO = 'Une facture à 0,00 € ne s’annule pas : Iris n’émet pas d’avoir à 0,00 €. Elle reste émise, sans rien à payer.';
          const AVOIR_LIGNE_ZERO = 'Une ligne d’avoir à 0,00 € n’est pas admise : Iris n’émet pas d’avoir à 0,00 €.';
          const LIGNE_OFFERTE = () => [o.ligne('PRESTATION', { quantite: 1, prixUnitaireHt: 0, tauxTva: 20 })];
          const LIGNE_ARRONDIE_A_ZERO = () => [o.ligne('PRESTATION', { quantite: 0.25, prixUnitaireHt: 0.01, tauxTva: 20 })];
          const LIGNE_UN_CENTIME = () => [o.ligne('PRESTATION', { quantite: 1, prixUnitaireHt: 0.01, tauxTva: 20 })];
          const ZERO = ['0.00', '0.00', '0.00'];
          const UN_CENTIME = ['0.01', '0.00', '0.01'];
          const totauxDe = async (id) => {
            const f = await b.facture(id);
            return [f.totalHt, f.totalTva, f.totalTtc];
          };
          // Facture de l'origine émise par l'API (brouillon, date de la prestation, émission) : statut, totaux attendus (écrits en
          // dur) et lieu copié relus en base ; rend la ligne relue (numéro compris).
          const emiseDe = async (affaire, lignes, site, totaux, quoi) => {
            const f = await o.brouillon({ client: c.part.client, affaire, lignes });
            await emettre(f.id);
            const relue = await b.facture(f.id);
            assert.deepEqual([relue.type, relue.statut, relue.numero !== null], ['FACTURE', 'EMISE', true], `${quoi} : facture émise, numérotée`);
            assert.deepEqual([relue.totalHt, relue.totalTva, relue.totalTtc], totaux, `${quoi} : totaux HT, TVA, TTC`);
            assert.deepEqual(await o.lieu(f.id), o.lieuDuSite(site), `${quoi} : le site copié comme lieu`);
            return relue;
          };
          // Une facture à 0,00 € ne s'annule pas et ne reçoit aucun avoir : annulation 409 ; avoir partiel dont la ligne
          // s'arrondit à 0,00 € (0,25 × 0,01 €, prix non nul), 400 ; rien d'écrit. D'où : aucun avoir n'est jamais à 0,00 €, et
          // l'exclusion du lot ne touche jamais un avoir.
          const sansAvoirPossible = async (id, quoi) => {
            await b.refuse(() => b.avoirTotal(id), 409, ANNULATION_ZERO, `${quoi} : annulation refusée`);
            await b.refuse(() => b.avoirPartiel(id, [{ designation: 'TEST V-2/R0 avoir à 0,00 €', nature: 'PRESTATION', quantite: 0.25, prixUnitaireHt: 0.01, tauxTva: 20 }]), 400, AVOIR_LIGNE_ZERO, `${quoi} : avoir partiel à 0,00 € refusé`);
            assert.equal((await b.facture(id)).statut, 'EMISE', `${quoi} : reste émise`);
          };
          const motifZero = (numero) => `TEST V-2/R0 : facture ${numero} émise à 0,00 € à l’ancien site, travaux exécutés ailleurs`;

          // -------------------------------------------------------------------------------------------------------------
          // Intervention
          // -------------------------------------------------------------------------------------------------------------
          // Option Z1, texte de l'option choisie : « Une facture émise à 0,00 € garde l'ancien lieu mais ne bloque plus : le site
          // se corrige avec un motif qui la cite. » Consigne du lot : « facture émise à 0,00 € qui a copié le site (elle ne
          // s'annule pas, 409) → la correction est acceptée avec un motif, journal SITE_CORRIGE ; la facture à 0,00 € garde
          // l'ancien lieu ; la facture émise ensuite copie le site corrigé ». Z (ligne offerte, 0.00 / 0.00 / 0.00) émise au
          // garage ; ni annulation ni avoir. Les refus de V-2 demeurent : technicien et commercial 403, conducteur hors
          // périmètre 404, clé et sans session 401 ; le motif absent répond 400, et non 409 (Z ne bloque pas, le contrôle passe à
          // la saisie) ; même site 400. L'assistante technique corrige (garage → travaux) avec un motif qui cite le numéro de Z :
          // réponse, base, une seule entrée `SITE_CORRIGE` à son nom, relue par l'API. Z garde ligne, totaux, lieu, lignes et PDF
          // au garage. F, facture non nulle émise ensuite (3 × 12,34 € HT à 20 %, 44,42 € TTC), copie le site corrigé et refuse
          // la correction suivante (409, texte de l'intervention). Lectures écartées : Z qui bloquerait encore (état d'avant le
          // lot : 409) ; Z qui lèverait les refus de rôle, de périmètre, de clé ou de motif ; une correction qui réécrirait le lieu
          // de Z (pièce figée) ; une nouvelle facture qui recopierait l'ancien lieu ; une exclusion étendue aux factures non nulles.
          test('V-2/R0 : intervention d’un particulier : la facture émise à 0,00 € qui a copié le site ne s’annule pas mais ne bloque plus ; l’assistante technique corrige avec un motif qui cite son numéro (journal `SITE_CORRIGE`), mêmes refus de rôle, de périmètre, de clé et de motif ; la facture à 0,00 € garde l’ancien lieu ; la facture émise ensuite copie le site corrigé, puis bloque', async () => {
            const it = await intervention(c.part.client, { siteId: c.garage.id });
            const z = await emiseDe({ origine: 'INTERVENTION', id: it.id }, LIGNE_OFFERTE(), c.garage, ZERO, 'Z, ligne offerte');
            await sansAvoirPossible(z.id, 'Z');
            const figeeAvant = await figee(z.id);
            const corps = corpsCorrection(c.travaux.id, motifZero(z.numero));
            await refuse('intervention', it.id, corps, 'TECH', 403, MSG.roleIntervention, 'Z à 0,00 € : le technicien reste refusé');
            await refuse('intervention', it.id, corps, 'COM', 403, MSG.commercial, 'Z à 0,00 € : le commercial reste refusé');
            await refuse('intervention', it.id, corps, 'CT', 404, MSG.interventionIntrouvable, 'Z à 0,00 € : le conducteur hors périmètre reste refusé');
            const cle = await o.cleIntegration();
            await refuse('intervention', it.id, corps, b.entete(cle.apiKey), 401, REFUS.session, 'Z à 0,00 € : clé d’intégration 401');
            await refuse('intervention', it.id, corps, null, 401, REFUS.authentification, 'Z à 0,00 € : sans session 401');
            await refuse('intervention', it.id, corpsCorrection(c.travaux.id), 'SA', 400, MSG.motifCorrection, 'Z à 0,00 € : motif absent 400, et non 409');
            await refuse('intervention', it.id, corpsCorrection(c.garage.id, motifZero(z.numero)), 'SA', 400, MSG.memeSite, 'Z à 0,00 € : même site 400');
            await corrige('intervention', it.id, c.garage, c.travaux, { code: 'AT', motif: motifZero(z.numero), quoi: 'Z à 0,00 € : correction admise' });
            const lus = await b.ok(b.appeler('get', `/interventions/${it.id}/journal-saisies`));
            assert.deepEqual([lus[0].action, lus[0].motif, lus[0].auteurNom, lus[0].avant?.site?.id, lus[0].apres?.site?.id], [CORRIGE, motifZero(z.numero), b.comptes.AT.name, c.garage.id, c.travaux.id], 'journal SAV lu par l’API : le motif cite le numéro de Z');
            assert.ok(lus[0].motif.includes(z.numero), 'le motif cite le numéro de la facture à 0,00 €');
            assert.deepEqual(await figee(z.id), figeeAvant, 'Z inchangée : ligne, totaux, lieu, lignes');
            assert.deepEqual(figeeAvant.lieu, o.lieuDuSite(c.garage), 'Z garde l’ancien lieu');
            const texteZ = await b.pdf(z.id);
            assert.ok(texteZ.includes(CHEMIN_GARAGE) && !texteZ.includes('8 allée des Travaux'), `Z : PDF à l’ancien lieu : ${texteZ}`);
            // F : 3 × 12,34 € HT à 20 % = 37,02 € HT, 7,40 € de TVA, 44,42 € TTC (témoin de la facture non nulle de ce fichier).
            const f = await emiseDe({ origine: 'INTERVENTION', id: it.id }, LIGNES(), c.travaux, ['37.02', '7.40', '44.42'], 'F, émise après la correction');
            assert.ok((await b.pdf(f.id)).includes(CHEMIN_TRAVAUX), 'F : PDF au site corrigé');
            await refuse('intervention', it.id, corpsCorrection(c.garage.id, MOTIF_R), 'SA', 409, MSG.siteCopie, 'F émise (non nulle) : la correction de nouveau refusée');
            assert.deepEqual(await figee(z.id), figeeAvant, 'Z toujours inchangée');
          });

          // Frontière du montant (classé C ; lectures écartées en tête du bloc) : « TTC exactement nul ». Intervention I1 : Z',
          // 0,25 × 0,01 € HT (prix non nul), 0.00 / 0.00 / 0.00 une fois la ligne arrondie, ne s'annule pas et ne bloque pas :
          // correction admise. Intervention I2 : U, 1 × 0,01 € HT à 20 %, 0.01 / 0.00 / 0.01, bloque (409, texte de l'intervention)
          // pour l'administration et l'assistante technique ; U, non nulle, s'annule par son avoir total (avoir de 0,01 €, et non à
          // 0,00 €) et la correction passe alors (V-2/R). Lectures écartées : « prix unitaire nul » (Z' bloquerait) ; « TTC ≤ 0,01 € »
          // ou « TVA nulle » (U ne bloquerait pas) ; une frontière lue sur le HT non arrondi (0,0025 €, non nul : Z' bloquerait).
          test('V-2/R0 : la frontière est le TTC exactement nul : une facture de 0,25 × 0,01 € HT (0,00 € une fois la ligne arrondie) ne bloque pas ; une facture de 0,01 € TTC, à la TVA arrondie à 0,00 €, bloque (409) jusqu’à son avoir total', async () => {
            const i1 = await intervention(c.part.client, { siteId: c.garage.id });
            const zPrime = await emiseDe({ origine: 'INTERVENTION', id: i1.id }, LIGNE_ARRONDIE_A_ZERO(), c.garage, ZERO, 'Z’, nulle par l’arrondi');
            const [ligneZPrime] = await b.lignesFacture(zPrime.id);
            assert.deepEqual([Number(ligneZPrime.quantite), Number(ligneZPrime.prixUnitaireHt), ligneZPrime.totalHt], [0.25, 0.01, '0.00'], 'témoin : prix unitaire non nul, ligne arrondie à 0,00 € HT');
            await sansAvoirPossible(zPrime.id, 'Z’');
            await corrige('intervention', i1.id, c.garage, c.travaux, { motif: motifZero(zPrime.numero), quoi: 'Z’ à 0,00 € (prix non nul) : correction admise' });
            const i2 = await intervention(c.part.client, { siteId: c.garage.id });
            const u = await emiseDe({ origine: 'INTERVENTION', id: i2.id }, LIGNE_UN_CENTIME(), c.garage, UN_CENTIME, 'U, un centime');
            for (const code of ['SA', 'AT']) await refuse('intervention', i2.id, corpsCorrection(c.travaux.id, MOTIF_R), code, 409, MSG.siteCopie, `${code} : U à 0,01 € TTC (TVA 0,00 €) bloque`);
            const avoirU = await annuler(u.id, c.garage);
            assert.deepEqual(await totauxDe(avoirU.id), UN_CENTIME, 'témoin : l’avoir total de U vaut 0,01 €, et non 0,00 €');
            await corrige('intervention', i2.id, c.garage, c.travaux, { motif: MOTIF_R, quoi: 'U annulée par son avoir total : correction admise' });
          });

          // Lecture « HT nul » écartée (audit des droits de #919, C1 ; même preuve que C2 de l'audit des montants de #530) : T, pièce
          // de TVA seule, pour l'intervention et pour le contrat (les deux requêtes). Brouillon d'une ligne offerte créé par l'API
          // (date de la prestation posée), porté en SQL à 0,01 € de TVA à 20 % (totaux, ventilation, TTC de la ligne ; le HT reste
          // nul), puis émis par l'API, qui copie le site et pose ses écritures depuis la ventilation (client 0,01 €, TVA 0,01 €) ;
          // la garde de cohérence l'admet au COMMIT. T doit 0,01 € : ce n'est pas une facture à 0,00 €, elle bloque (409, texte de
          // l'intervention ou du contrat) ; « HT nul » (`"totalHt" <> 0`) ne la compterait pas. Annulée par son avoir total de
          // 0,01 €, la correction passe (V-2/R).
          test('V-2/R0 : la frontière se lit sur le TTC, et non sur le HT : une facture de TVA seule (0,00 € HT, 0,01 € de TVA, 0,01 € TTC), écrite en SQL puis émise par l’API, bloque (409) la correction du site de l’intervention et du contrat jusqu’à son avoir total', async () => {
            const tvaSeule = async (affaire, site, quoi) => {
              const brouillon = await o.brouillon({ client: c.part.client, affaire, lignes: LIGNE_OFFERTE() });
              await b.ok(o.patch(brouillon.id, { datePrestation: DATE_PRESTATION }));
              await b.prisma.$transaction(async (tx) => {
                await tx.facture.update({ where: { id: brouillon.id }, data: { totalTva: 0.01, totalTtc: 0.01 } });
                await tx.factureLigne.updateMany({ where: { factureId: brouillon.id }, data: { totalTtc: 0.01 } });
                await tx.factureVentilationTva.deleteMany({ where: { factureId: brouillon.id } });
                await tx.factureVentilationTva.create({ data: { factureId: brouillon.id, tauxTva: 20, totalHt: 0, totalTva: 0.01, totalTtc: 0.01 } });
              });
              await o.emise(brouillon.id);
              const t = await b.facture(brouillon.id);
              assert.deepEqual([t.type, t.statut, t.numero !== null, t.totalHt, t.totalTva, t.totalTtc], ['FACTURE', 'EMISE', true, '0.00', '0.01', '0.01'], `témoin : ${quoi} émise, TVA seule`);
              assert.deepEqual(await o.lieu(t.id), o.lieuDuSite(site), `témoin : ${quoi} copie le site`);
              return t;
            };
            const it = await intervention(c.part.client, { siteId: c.garage.id });
            const ti = await tvaSeule({ origine: 'INTERVENTION', id: it.id }, c.garage, 'T de l’intervention');
            for (const code of ['SA', 'AT']) await refuse('intervention', it.id, corpsCorrection(c.travaux.id, MOTIF_R), code, 409, MSG.siteCopie, `${code} : T de l’intervention, 0,00 € HT mais 0,01 € TTC, bloque`);
            const avoirTi = await annuler(ti.id, c.garage);
            assert.deepEqual(await totauxDe(avoirTi.id), ['0.00', '0.01', '0.01'], 'témoin : l’avoir total de T vaut 0,01 € TTC');
            await corrige('intervention', it.id, c.garage, c.travaux, { motif: MOTIF_R, quoi: 'T de l’intervention annulée par son avoir total : correction admise' });
            const cm = await contrat(c.part.client, { siteId: c.garage.id });
            const tc = await tvaSeule({ origine: 'CONTRAT', id: cm.id }, c.garage, 'T du contrat');
            for (const code of GESTION_CONTRATS) await refuse('contrat', cm.id, corpsCorrection(c.travaux.id, MOTIF_R), code, 409, MSG.siteCopieContrat, `${code} : T du contrat, 0,00 € HT mais 0,01 € TTC, bloque`);
            await annuler(tc.id, c.garage);
            await corrige('contrat', cm.id, c.garage, c.travaux, { motif: MOTIF_R, quoi: 'T du contrat annulée par son avoir total : correction admise' });
          });

          // Consigne du lot : « facture à 0,00 € plus une facture à montant non nul non annulée → 409 au texte REFUS_SITE_COPIE ;
          // après l'avoir total de la seconde → acceptée ». Intervention I1 : Z émise, puis F (44,42 € TTC) : 409. Intervention
          // I2, créée par le conducteur (son périmètre) : F' émise, puis Z' (ligne offerte) : 409 pour le conducteur. F et F'
          // annulées par leur avoir total : les deux corrections passent, celle de I2 par le conducteur, Z et Z' ne s'annulant
          // pas. Lectures écartées : une facture à 0,00 € qui lèverait le blocage de toute l'origine ; une décision prise sur la
          // première ou la dernière facture émise seule (les deux ordres) ; un refus maintenu par la facture à 0,00 € une fois la
          // facture non nulle annulée.
          test('V-2/R0 : une facture à 0,00 € et une facture non nulle non annulée ont copié le site : 409 au refus de l’intervention, quel que soit l’ordre d’émission ; la facture non nulle annulée par son avoir total, la correction passe, par le conducteur dans son périmètre aussi', async () => {
            const i1 = await intervention(c.part.client, { siteId: c.garage.id });
            const z1 = await emiseDe({ origine: 'INTERVENTION', id: i1.id }, LIGNE_OFFERTE(), c.garage, ZERO, 'I1 : Z, d’abord');
            const f1 = await emiseDe({ origine: 'INTERVENTION', id: i1.id }, LIGNES(), c.garage, ['37.02', '7.40', '44.42'], 'I1 : F, ensuite');
            await refuse('intervention', i1.id, corpsCorrection(c.travaux.id, motifZero(z1.numero)), 'SA', 409, MSG.siteCopie, 'I1 : Z puis F non annulée');
            const i2 = await intervention(c.part.client, { siteId: c.garage.id, code: 'CT' });
            const f2 = await emiseDe({ origine: 'INTERVENTION', id: i2.id }, LIGNES(), c.garage, ['37.02', '7.40', '44.42'], 'I2 : F’, d’abord');
            const z2 = await emiseDe({ origine: 'INTERVENTION', id: i2.id }, LIGNE_OFFERTE(), c.garage, ZERO, 'I2 : Z’, ensuite');
            await refuse('intervention', i2.id, corpsCorrection(c.travaux.id, motifZero(z2.numero)), 'CT', 409, MSG.siteCopie, 'I2 : F’ non annulée puis Z’');
            await annuler(f1.id, c.garage);
            await corrige('intervention', i1.id, c.garage, c.travaux, { motif: motifZero(z1.numero), quoi: 'I1 : F annulée, Z à 0,00 € restée émise' });
            await annuler(f2.id, c.garage);
            await corrige('intervention', i2.id, c.garage, c.travaux, { code: 'CT', motif: motifZero(z2.numero), quoi: 'I2 : F’ annulée, Z’ à 0,00 € restée émise' });
            for (const z of [z1, z2]) assert.deepEqual([(await b.facture(z.id)).statut, await o.lieu(z.id)], ['EMISE', o.lieuDuSite(c.garage)], `${z.numero} : restée émise, à l’ancien lieu`);
          });

          // Consigne du lot : « un brouillon à 0,00 € ne bloque pas (déjà le cas) ». Brouillon B (ligne offerte) de l'intervention :
          // la correction passe (garage → travaux) ; B émis copie le site corrigé, à 0.00 / 0.00 / 0.00, et ne bloque pas non plus :
          // la correction suivante (travaux → garage) passe. Lectures écartées : un brouillon à 0,00 € qui bloquerait ; une
          // copie figée à la création du brouillon (B recopierait le garage).
          test('V-2/R0 : un brouillon à 0,00 € ne bloque pas ; émis après la correction, il copie le site corrigé et ne bloque pas non plus', async () => {
            const it = await intervention(c.part.client, { siteId: c.garage.id });
            const brouillon = await o.brouillon({ client: c.part.client, affaire: { origine: 'INTERVENTION', id: it.id }, lignes: LIGNE_OFFERTE() });
            assert.deepEqual([(await b.facture(brouillon.id)).statut, ...(await totauxDe(brouillon.id))], ['BROUILLON', ...ZERO], 'témoin : brouillon à 0,00 €');
            await corrige('intervention', it.id, c.garage, c.travaux, { quoi: 'brouillon à 0,00 € : correction admise' });
            await emettre(brouillon.id);
            assert.deepEqual([(await b.facture(brouillon.id)).statut, ...(await totauxDe(brouillon.id))], ['EMISE', ...ZERO], 'témoin : émis à 0,00 €');
            assert.deepEqual(await o.lieu(brouillon.id), o.lieuDuSite(c.travaux), 'émis : le site corrigé copié');
            await corrige('intervention', it.id, c.travaux, c.garage, { motif: motifZero((await b.facture(brouillon.id)).numero), quoi: 'émis à 0,00 € : correction admise' });
            assert.deepEqual(await o.lieu(brouillon.id), o.lieuDuSite(c.travaux), 'la facture à 0,00 € garde le lieu copié');
          });

          // -------------------------------------------------------------------------------------------------------------
          // Contrat de maintenance
          // -------------------------------------------------------------------------------------------------------------
          // Consigne du lot : « Contrat de maintenance : facture du contrat à 0,00 € → acceptée ; le refus du contrat garde son
          // texte pour une pièce non nulle » (seconde requête de siteCopieParPieceEmise, origine CONTRAT). Z du contrat (ligne
          // offerte) émise au garage ; ni annulation ni avoir ; le conducteur et le commercial (403), la clé (401) et le motif
          // absent (400, et non 409) refusent toujours ; l'assistante technique corrige (garage → travaux), journal du contrat
          // `SITE_CORRIGE` relu par l'API ; Z garde ligne, totaux, lieu et lignes. U du contrat, 0.01 / 0.00 / 0.01, émise ensuite :
          // elle copie le site corrigé et refuse la correction (409 au refus propre au contrat, inchangé) pour chaque compte de la
          // gestion des contrats. Lectures écartées : Z qui bloquerait encore le contrat ; l'exclusion appliquée à la seule
          // requête de l'intervention ; « TTC ≤ 0,01 € » ou « TVA nulle » sur la requête du contrat (U ne bloquerait pas) ; le
          // refus de l'intervention donné au contrat.
          test('V-2/R0 : contrat de maintenance : sa facture émise à 0,00 € ne s’annule pas mais ne bloque plus ; la gestion des contrats corrige avec un motif (journal du contrat `SITE_CORRIGE`), mêmes refus de rôle, de clé et de motif ; la facture à 0,00 € garde l’ancien lieu ; une facture du contrat à 0,01 € TTC refuse ensuite la correction, au refus propre au contrat', async () => {
            const cm = await contrat(c.part.client, { siteId: c.garage.id });
            const z = await emiseDe({ origine: 'CONTRAT', id: cm.id }, LIGNE_OFFERTE(), c.garage, ZERO, 'Z du contrat');
            await sansAvoirPossible(z.id, 'Z du contrat');
            const figeeAvant = await figee(z.id);
            const corps = corpsCorrection(c.travaux.id, motifZero(z.numero));
            for (const code of ['CT', 'COM']) await refuse('contrat', cm.id, corps, code, 403, MSG.roleContrat, `Z du contrat : ${code} reste refusé`);
            const cle = await o.cleIntegration();
            await refuse('contrat', cm.id, corps, b.entete(cle.apiKey), 401, REFUS.session, 'Z du contrat : clé d’intégration 401');
            await refuse('contrat', cm.id, corpsCorrection(c.travaux.id), 'SA', 400, MSG.motifCorrection, 'Z du contrat : motif absent 400, et non 409');
            await corrige('contrat', cm.id, c.garage, c.travaux, { code: 'AT', motif: motifZero(z.numero), quoi: 'Z du contrat à 0,00 € : correction admise' });
            const lus = await b.ok(b.appeler('get', `/contrats-maintenance/${cm.id}/journal-saisies`));
            assert.deepEqual([lus[0].action, lus[0].motif, lus[0].avant?.site?.id, lus[0].apres?.site?.id], [CORRIGE, motifZero(z.numero), c.garage.id, c.travaux.id], 'journal du contrat lu par l’API');
            assert.deepEqual(await figee(z.id), figeeAvant, 'Z du contrat inchangée : ligne, totaux, lieu (garage), lignes');
            await emiseDe({ origine: 'CONTRAT', id: cm.id }, LIGNE_UN_CENTIME(), c.travaux, UN_CENTIME, 'U du contrat, un centime');
            for (const code of GESTION_CONTRATS) await refuse('contrat', cm.id, corpsCorrection(c.garage.id, MOTIF_R), code, 409, MSG.siteCopieContrat, `${code} : U du contrat à 0,01 € TTC bloque`);
          });

          // Consigne du lot : « échéance à 0,00 € d'un contrat récurrent rattaché » (branche CONTRAT_RECURRENT de la seconde
          // requête). Contrat récurrent de maintenance R0 d'une seule ligne à 0,00 € HT par mois ; contrat de maintenance M
          // (garage) rattaché ; l'échéance de mars, 0.00 / 0.00 / 0.00, émise, copie le garage, ne s'annule pas et ne bloque pas :
          // M se corrige (garage → travaux) ; l'échéance garde le garage. M détaché de R0 puis rattaché à R1 (123,45 € HT par
          // mois à 20 % : 148,14 € TTC) : l'échéance de mars de R1, émise, copie le site corrigé et refuse la correction (409 au
          // refus propre au contrat). Lectures écartées : l'exclusion limitée aux factures de l'origine CONTRAT (l'échéance à
          // 0,00 € bloquerait encore) ; une échéance non nulle qui ne bloquerait plus.
          test('V-2/R0 : échéance à 0,00 € d’un contrat récurrent rattaché qui a copié le site : elle ne s’annule pas mais ne bloque plus, le contrat de maintenance se corrige ; elle garde l’ancien lieu ; l’échéance non nulle d’un contrat récurrent rattaché ensuite refuse la correction', async () => {
            const r0 = await b.creerContrat({ client: c.part.client, type: 'MAINTENANCE', tauxRemise: null, lignes: [b.ligne({ designation: `TEST V-2/R0 maintenance offerte ${b.suffixe()}`, prixUnitaireHt: '0' })] });
            const m = await contrat(c.part.client, { siteId: c.garage.id });
            await rattacher(r0, m);
            const e0 = await b.facturer(r0.id, '2025-03-01');
            await o.emise(e0.id);
            const relue = await b.facture(e0.id);
            assert.deepEqual([relue.origine, relue.statut, relue.numero !== null, relue.totalHt, relue.totalTva, relue.totalTtc], ['CONTRAT_RECURRENT', 'EMISE', true, ...ZERO], 'témoin : échéance émise à 0,00 €');
            assert.deepEqual(await o.lieu(e0.id), o.lieuDuSite(c.garage), 'témoin : l’échéance à 0,00 € copie le site de M');
            await sansAvoirPossible(e0.id, 'échéance à 0,00 €');
            const figeeAvant = await figee(e0.id);
            await corrige('contrat', m.id, c.garage, c.travaux, { motif: motifZero(relue.numero), quoi: 'échéance à 0,00 € : correction admise' });
            assert.deepEqual(await figee(e0.id), figeeAvant, 'échéance à 0,00 € inchangée : ligne, totaux, lieu (garage), lignes');
            await detacher(r0);
            const r1 = await recurrent(c.part.client);
            await rattacher(r1, m);
            const e1 = await b.facturer(r1.id, '2025-03-01');
            await o.emise(e1.id);
            assert.deepEqual(await totauxDe(e1.id), ['123.45', '24.69', '148.14'], 'témoin : échéance non nulle (123,45 € HT à 20 %)');
            assert.deepEqual(await o.lieu(e1.id), o.lieuDuSite(c.travaux), 'l’échéance non nulle copie le site corrigé');
            await refuse('contrat', m.id, corpsCorrection(c.garage.id, MOTIF_R), 'SA', 409, MSG.siteCopieContrat, 'échéance non nulle émise : la correction de nouveau refusée');
          });
        });
      });
    });
  });
}

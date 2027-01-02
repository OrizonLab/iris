// Lot R-1168-1 : correction du seul texte (désignation et unité) d'une ligne de contrat récurrent, côté serveur et base.
//
// Décision appliquée : réponse de Nelson du 02-01-2027 à 00:55:20 UTC à la carte R-1168-1 (issue #1146, c. 8295173922), option
// « Corriger le seul texte de la ligne », dont le texte dit, mot pour mot : « Un petit lot permet de corriger la désignation et
// l'unité d'une ligne, journalisé, sans toucher ni prix ni dates ; les factures émises gardent leur copie. » Exception, pour la
// seule désignation et la seule unité, à la décision du 28-11-2026 « Lignes d'un contrat actif : oui » (ajout et clôture, pas de
// réécriture) ; prix, quantité, TVA, nature et dates restent régis par elle (cadrage v2, C1).
// Cadrage v2 en vigueur (#1146 c. 8295463027), qui remplace la v1 (c. 8295224215). Choix par défaut du cadrage, à confirmer :
// lignes corrigeables (toute ligne d'un contrat actif ou terminé, ouverte ou close, facturée ou non ; refus pour un contrat
// annulé) ; textes des refus du code (contrat annulé) ; message « La ligne est inchangée. » (N1).
//
// Règles du cadrage v2, chacune éprouvée ici, par des requêtes HTTP réelles sur une base PostgreSQL jetable propre au fichier et
// en SQL direct :
//  1. route PATCH /api/contrats-recurrents/:id/lignes/:ligneId/texte, gardes requireAuth et requireGestionContratsRecurrents :
//     administration (super administrateur, administrateur, administrateur aussi commercial, directeur) et assistante technique ;
//     les sept autres types 403 ; clé d'intégration, jeton invalide et sans session 401 ; aucune route /api/v1. Désignation exigée
//     (1 à 500 caractères, sans caractère de contrôle) ; unité absente inchangée, null ou vide retirée, sinon 1 à 40 caractères ;
//     motif de 3 à 500 caractères. Ordre des refus : garde, motif (400), saisie (400), contrat introuvable (404), ligne
//     introuvable ou d'un autre contrat (404), contrat annulé (409), texte inchangé (409). Chaque refus sans écriture (empreinte
//     de toute la base) ;
//  2. lignes corrigeables : ouverte, close, retirée, facturée (brouillon ou émise), d'un contrat terminé ; contrat annulé refusé ;
//  3. base : figer_ligne_contrat_recurrent remplacé par la migration 20270102090000_correction_texte_ligne_contrat : mise à jour
//     du seul texte admise sur un contrat actif ou terminé, ligne close comprise, refusée sur un contrat annulé ; mise à jour mixte
//     refusée (texte avec chaque autre colonne) ; chaque autre colonne figée seule ; contraintes de longueur appliquées ; messages
//     du cadrage (C2) ;
//  4. journal : entrée CORRECTION_TEXTE_LIGNE, avant et après (ligne entière), motif, dans la même transaction (seules la ligne
//     et le journal écrits), sous le verrou du contrat ;
//  6. et critères observables : la facture d'échéance suivante (contrat actif et contrat terminé), la facture de l'engagement
//     restant et la ligne issue d'une augmentation posée reprennent le texte corrigé ; une facture émise et un brouillon déjà créé
//     gardent l'ancien (lignes, PDF, échéances figées), un brouillon abandonné puis recréé prend le nouveau ; copies
//     EcheanceFacturee.unite et EngagementRestantFacture.unite inchangées (N3) ; montants de l'échéancier, de l'aperçu et de la
//     facture suivante identiques ; l'échéancier affiche le texte corrigé même pour une période déjà facturée (N4) ; l'unité ne
//     s'imprime que dans la désignation, quand la quantité n'est pas 1, la colonne « Unité » restant « période » (N3) ; signal des
//     signes (suite exacte du cadrage v2, point 6) qui disparaît après la correction d'une ligne close, contrat terminé compris.
//  Copie figée : la fiche du catalogue d'une ligne n'est ni relue ni changée ; la ligne du devis signé d'un contrat converti garde
//  son texte (point déclaré N6 du cadrage : la correction change une désignation signée sans accord du client noté, aucun champ
//  d'accord n'étant décidé ; le test le constate sans rien décider).
//
// Montants : aucun montant ne change. Les valeurs sont choisies pour que la perte d'une colonne de prix par la correction se voie
// (prix de la période saisi à la main, remise du contrat, quantité différente de 1, prix annuel) ; chaque test de montant nomme,
// dans son commentaire « Écarte », les lectures que son attendu écarte, contre le témoin exact d'aides/facture-echeance.mjs.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, exact, fr, randomUUID } from './aides/facture-echeance.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot R-1168-1 : correction du seul texte d’une ligne de contrat récurrent (« Corriger le seul texte de la ligne ») — droits, refus dans l’ordre, lignes corrigeables, journal, factures et montants inchangés, signal des signes, déclencheur';

const ROUTE = (contratId, ligneId) => `/contrats-recurrents/${contratId}/lignes/${ligneId}/texte`;
const ACTION = 'CORRECTION_TEXTE_LIGNE';
// Messages exacts (apostrophe typographique) : ceux de la saisie d'une ligne et des autres écritures de ligne (cadrage v2, point
// 1), « La ligne est inchangée. » (N1), et le refus du contrat annulé, relevé dans le code (lignes.ts), que le cadrage ne fixe pas.
const MESSAGES = {
  motif: 'Un motif de 3 à 500 caractères sans caractère de contrôle est obligatoire.',
  designation: 'La désignation d’une ligne doit contenir entre 1 et 500 caractères, sans caractère de contrôle.',
  unite: 'L’unité d’une ligne contient au plus 40 caractères, sans caractère de contrôle.',
  contratIntrouvable: 'Contrat récurrent introuvable.',
  ligneIntrouvable: 'Ligne du contrat récurrent introuvable.',
  contratAnnule: 'Un contrat récurrent annulé ne se modifie plus : le texte de ses lignes ne se corrige pas.',
  inchangee: 'La ligne est inchangée.',
};
// Messages du déclencheur (cadrage v2, point 3, C2 ; apostrophe droite, texte SQL).
const BASE = {
  annule: 'Ligne de contrat récurrent : le contrat est annulé ; ses lignes ne se modifient plus.',
  pasActif: 'Ligne de contrat récurrent : le contrat n\'est pas actif ; seules la désignation et l\'unité d\'une ligne se corrigent.',
  close: 'Ligne de contrat récurrent déjà clôturée : seules sa désignation et son unité se corrigent.',
  reecrite: 'Ligne de contrat récurrent : elle ne se réécrit pas ; seule sa date de fin se pose, une fois, et seules sa désignation et son unité se corrigent.',
};
// Signal des signes de la fiche (lot R-1165-1) et sa suite, texte exact du cadrage v2 de ce lot (point 6, N8).
const PREFIXE_SIGNES = 'Les factures de ce contrat imprimeraient « ? » à la place de ';
const SUITE_SIGNES = 'Corrigez le texte là où il se saisit : la désignation et l’unité d’une ligne du contrat par « Corriger le texte », sur cette fiche ; le client, et le site du contrat de maintenance rattaché, sur la fiche du client ; la société, les mentions légales et la mention de régularisation dans l’administration.';
const signalUn = (signe, lieu, remplacement) => `${PREFIXE_SIGNES}ce signe : « ${signe} » (${lieu}), à remplacer par « ${remplacement} ». ${SUITE_SIGNES}`;
// Désignation de la ligne d'une facture d'échéance (facturationCalcul.ts) : « (quantité unité) » si la quantité diffère de 1, puis
// la sous-période.
const ligneEcheance = (designation, quantiteUnite, debutFr, finFr) => `${designation}${quantiteUnite ? ` (${quantiteUnite})` : ''} du ${debutFr} au ${finFr}`;
// Désignation de la ligne de la facture de l'engagement restant (engagementRestantCalcul.ts).
const ligneEngagement = (designation, quantiteUnite, debutFr, finFr, effetFr) => `${designation} (${quantiteUnite}) : sommes dues au titre de la période d’engagement restant à courir du ${debutFr} au ${finFr} (résiliation anticipée au ${effetFr})`;
// Colonne « Unité » d'une ligne de facture d'échéance ou de l'engagement restant (FE-2b Q4 A) : texte fixe.
const UNITE_FACTURE = 'période';

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('r11681');
    const ADMIS = [...ADMINISTRATION, ...ASSISTANTES];
    const acteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    let pose;
    before(async () => {
      // Même module que celui de l'application montée par le banc (cache des modules CommonJS) : même client Prisma, même base.
      pose = await import('../dist/src/domaines/contratsRecurrents/augmentationsPose.js');
      const db = await import('../dist/src/db.js');
      assert.equal(db.prisma, b.appPrisma, 'la tâche des augmentations écrit dans la base du banc');
    });

    // --- Appels ---
    const corriger = (contratId, ligneId, corps, auth = b.par('SA')) => b.appeler('patch', ROUTE(contratId, ligneId), corps, auth);
    const corrige = (contratId, ligneId, corps, auth = b.par('SA')) => b.ok(corriger(contratId, ligneId, { motif: 'TEST correction du texte de la ligne R-1168-1', ...corps }, auth));
    const signal = async (contratId, code = 'AT') => {
      const fiche = await b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${contratId}`, undefined, b.par(code)), 200, `fiche, ${code}`);
      assert.ok(Object.hasOwn(fiche, 'signalSignesPdf'), 'champ signalSignesPdf de la fiche');
      return fiche.signalSignesPdf;
    };
    const resilier = (contratId, corps) => b.ok(b.appeler('post', `/contrats-recurrents/${contratId}/resiliation`, {
      initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation R-1168-1', canal: 'LETTRE_RECOMMANDEE', jusquAuTerme: true, ...corps,
    }));
    const abandonner = (factureId) => b.ok(b.appeler('post', `/factures/${factureId}/abandon`, { motif: 'TEST abandon du brouillon R-1168-1' }));
    const facturerEngagement = async (contratId) => {
      const apercu = await b.ok(b.appeler('get', `/contrats-recurrents/${contratId}/engagement-restant/apercu-facture`));
      return b.ok(b.appeler('post', `/contrats-recurrents/${contratId}/engagement-restant/facture`, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu: apercu.totalHt }), 201);
    };
    let cleIntegration = null;
    const cle = async () => {
      if (!cleIntegration) {
        const { scopes } = await b.ok(b.appeler('get', '/admin/api-scopes'));
        cleIntegration = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé R-1168-1 ${b.suffixe()}`, scopes }), 201);
      }
      return cleIntegration;
    };
    // Écriture SQL déclencheurs suspendus (date de création figée, journal en ajout seul), le temps d'une transaction, comme
    // contrats-recurrents-augmentation-pose.test.mjs.
    const sousReplica = async (requetes) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query('SET LOCAL session_replication_role = replica');
        for (const [texte, valeurs] of requetes) await cx.query(texte, valeurs);
        await cx.query('COMMIT');
      } catch (erreur) {
        await cx.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally { cx.release(); }
    };

    // --- Lectures ---
    const lignePrisma = (id) => b.prisma.contratRecurrentLigne.findUniqueOrThrow({ where: { id } });
    // Ligne telle que le journal et la réponse l'écrivent (decimalToNumber puis JSON : décimaux en nombres, dates en ISO).
    const commeAuJournal = (v) => JSON.parse(JSON.stringify(v, function remplacer(cle, valeur) {
      const brut = this[cle];
      return brut !== null && typeof brut === 'object' && typeof brut.toFixed === 'function' && typeof brut.isZero === 'function' ? Number(brut.toString()) : valeur;
    }));
    // Colonnes d'une ligne relues en base, décimaux et dates en texte : aucune conversion entre la base et l'attendu.
    const colonnesEnBase = async (id) => (await b.sql.query(`SELECT "id", "contratRecurrentId", "ordre", "designation", "nature", "quantite"::text AS "quantite",
      "prixUnitaireHt"::text AS "prixUnitaireHt", "periodePrix", "prixPeriodeHt"::text AS "prixPeriodeHt", "tauxTva"::text AS "tauxTva", "unite", "reference",
      "catalogueFamille", "catalogueId", to_char("dateDebut", 'YYYY-MM-DD') AS "dateDebut", to_char("dateFin", 'YYYY-MM-DD') AS "dateFin", "createdById",
      "createdAt"::text AS "createdAt" FROM "ContratRecurrentLigne" WHERE "id" = $1`, [id])).rows[0];
    const lignesDuContrat = async (contratId) => (await b.sql.query(`SELECT "id", "ordre", "designation", "unite", "quantite"::text AS "quantite",
      "prixUnitaireHt"::text AS "prixUnitaireHt", to_char("dateDebut", 'YYYY-MM-DD') AS "dateDebut", to_char("dateFin", 'YYYY-MM-DD') AS "dateFin", "createdById"
      FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1 ORDER BY "ordre"`, [contratId])).rows;
    const lignesFacture = async (factureId) => (await b.sql.query(`SELECT "id", "ordre", "designation", "unite", "quantite"::text AS "quantite", "prixUnitaireHt"::text AS "prixUnitaireHt",
      "tauxTva"::text AS "tauxTva", "totalHt"::text AS "totalHt", "totalTtc"::text AS "totalTtc" FROM "FactureLigne" WHERE "factureId" = $1 ORDER BY "ordre"`, [factureId])).rows;
    const registreEngagement = async (factureId) => (await b.sql.query(`SELECT "contratRecurrentLigneId", "quantite"::text AS "quantite", "unite", "prixUnitaireHt"::text AS "prixUnitaireHt",
      "montantHt"::text AS "montantHt" FROM "EngagementRestantFacture" WHERE "factureId" = $1 ORDER BY "id"`, [factureId])).rows;
    const journalDuContrat = (contratId, action) => b.prisma.journalSaisieChantier.findMany({ where: { contratRecurrentId: contratId, ...(action ? { action } : {}) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // Écriture admise : réponse, tables changées (empreinte de toute la base) et entrées nouvelles du journal.
    const ecriture = async (appel) => {
      const avant = await b.empreinte();
      const anciennes = new Set((await b.prisma.journalSaisieChantier.findMany({ select: { id: true } })).map((e) => e.id));
      const res = await appel();
      const tables = tablesChangees(avant, await b.empreinte());
      const nouvelles = (await b.prisma.journalSaisieChantier.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).filter((e) => !anciennes.has(e.id));
      return { res, tables, nouvelles };
    };
    const contenu = (e) => ({
      chantierId: e.chantierId, interventionId: e.interventionId, contratMaintenanceId: e.contratMaintenanceId, contratRecurrentId: e.contratRecurrentId,
      cible: e.cible, cibleId: e.cibleId, action: e.action, auteurId: e.auteurId, auteurNom: e.auteurNom, avant: e.avant, apres: e.apres, motif: e.motif,
    });
    const entreeAttendue = (contratId, code, avant, apres, motif) => ({
      chantierId: null, interventionId: null, contratMaintenanceId: null, contratRecurrentId: contratId, cible: 'CONTRAT_RECURRENT', cibleId: contratId,
      action: ACTION, auteurId: acteur(code).id, auteurNom: acteur(code).name, avant, apres, motif,
    });
    // Copie profonde sans les textes (désignation de la ligne du contrat et de la ligne de facture) : ce qui reste, montants compris,
    // ne doit pas changer avec une correction du texte.
    // Retire les textes que la correction change ; l'aperçu expose aussi l'unité de la ligne du contrat (`lignes[].unite`), retirée
    // avec `avecUnite` et vérifiée à part.
    const sansTextes = (valeur, avecUnite = false) => {
      const retirees = avecUnite ? ['designation', 'designationContrat', 'unite'] : ['designation', 'designationContrat'];
      if (Array.isArray(valeur)) return valeur.map((v) => sansTextes(v, avecUnite));
      if (valeur && typeof valeur === 'object') return Object.fromEntries(Object.entries(valeur).filter(([cle]) => !retirees.includes(cle)).map(([cle, v]) => [cle, sansTextes(v, avecUnite)]));
      return valeur;
    };

    // ==================================================================================================================
    // Règle 1 : droits et journal (cadrage v2, points 1 et 4).
    // ==================================================================================================================

    // Chaque compte admis corrige une ligne d'un même contrat (quantité 3, prix 41,70 € par mois, unité « h ») : désignation et
    // unité envoyées avec des espaces autour, motif aussi. Écarte : une garde requireAdmin (assistante technique refusée) ; une
    // correction qui toucherait une autre colonne (prix, quantité, TVA, dates, référence, auteur, date de création), relue en texte
    // décimal ; une désignation, une unité ou un motif non rognés ; une autre table écrite (le contrat, sa version, une autre
    // ligne) ; une entrée absente, en double, à un autre nom, sous une autre action, sans motif, ou dont l'« avant » ou l'« après »
    // ne serait pas la ligne entière ; une réponse autre que la ligne après ; un journal que l'assistante technique ne lirait pas.
    test('correction par chaque compte admis (super administrateur, administrateur, administrateur aussi commercial, directeur, deux assistantes techniques) : 200, désignation et unité rognées et corrigées, toute autre colonne inchangée ; seules la ligne et le journal écrits ; une entrée CORRECTION_TEXTE_LIGNE à son nom (avant et après : la ligne entière, motif rogné) ; réponse : la ligne après ; journal lu par l’assistante technique', async () => {
      const s = b.suffixe();
      const contrat = await b.creerContrat({ lignes: ADMIS.map((code) => b.ligne({ designation: `TEST Ligne ${code} ${s}`, quantite: '3', prixUnitaireHt: '41,70', unite: 'h' })) });
      for (const [i, code] of ADMIS.entries()) {
        const ligne = contrat.lignes[i];
        const avant = await lignePrisma(ligne.id);
        const colonnesAvant = await colonnesEnBase(ligne.id);
        assert.deepEqual([colonnesAvant.quantite, colonnesAvant.prixUnitaireHt, colonnesAvant.unite], ['3.000', '41.70', 'h'], `${code} : ligne de départ`);
        const { res, tables, nouvelles } = await ecriture(() => corriger(contrat.id, ligne.id, {
          designation: `  TEST Ligne corrigée par ${code} ${s}  `, unite: '  jour  ', motif: `  TEST correction du texte par ${code}  `,
        }, b.par(code)));
        assert.equal(res.status, 200, `${code} : ${JSON.stringify(res.body)}`);
        assert.deepEqual(tables, ['ContratRecurrentLigne', 'JournalSaisieChantier'], `${code} : seules la ligne et le journal sont écrits`);
        assert.deepEqual(await colonnesEnBase(ligne.id), { ...colonnesAvant, designation: `TEST Ligne corrigée par ${code} ${s}`, unite: 'jour' }, `${code} : seuls la désignation et l’unité changent`);
        const apres = await lignePrisma(ligne.id);
        assert.deepEqual(res.body, commeAuJournal(apres), `${code} : réponse, la ligne après`);
        assert.equal(nouvelles.length, 1, `${code} : une seule entrée`);
        assert.deepEqual(contenu(nouvelles[0]), entreeAttendue(contrat.id, code, commeAuJournal(avant), commeAuJournal(apres), `TEST correction du texte par ${code}`), `${code} : entrée du journal`);
      }
      for (const [i, code] of ADMIS.entries()) assert.equal((await colonnesEnBase(contrat.lignes[i].id)).designation, `TEST Ligne corrigée par ${code} ${s}`, `${code} : chaque ligne garde sa propre correction`);
      const journal = await b.ok(b.appeler('get', `/contrats-recurrents/${contrat.id}/journal-saisies`, undefined, b.par('AT')));
      const corrections = journal.filter((e) => e.action === ACTION);
      assert.equal(corrections.length, ADMIS.length, 'journal du contrat : une correction par compte');
      assert.ok(corrections.every((e) => e.avant?.designation?.startsWith('TEST Ligne ') && e.apres?.designation?.startsWith('TEST Ligne corrigée par ') && e.motif?.startsWith('TEST correction du texte par ')), 'journal lu : avant, après et motif');
    });

    // Les sept autres types de compte, corps valide puis corps vide (la garde précède le motif et la saisie). Écarte : une garde
    // ouverte au technicien, au commercial, au comptable ou à un autre type ; un 400 du corps rendu avant la garde ; un refus qui
    // écrirait.
    test('les sept autres types de compte reçoivent 403 « Accès réservé à l’administration et à l’assistante technique. », corps valide comme corps vide, sans rien écrire', async () => {
      const s = b.suffixe();
      const contrat = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Droits ${s}` })] });
      const [ligne] = contrat.lignes;
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => corriger(contrat.id, ligne.id, { designation: `TEST Refusée ${s}`, unite: 'h', motif: 'TEST correction refusée' }, b.par(code)), 403, REFUS.garde, `${code} : corps valide`);
        await b.refuse(() => corriger(contrat.id, ligne.id, {}, b.par(code)), 403, REFUS.garde, `${code} : corps vide`);
      }
      assert.equal((await colonnesEnBase(ligne.id)).designation, `TEST Droits ${s}`, 'la ligne garde son texte');
    });

    // Session seulement (cadrage v2, point 1 : « une clé d'intégration reçoit 401 »). Écarte : une route ouverte sans session ou à
    // un jeton d'un autre secret ; une clé d'intégration admise, même portant tous les scopes ; une route /api/v1 de la correction.
    test('sans session, avec un jeton d’un autre secret ou avec une clé d’intégration portant tous les scopes : 401, rien d’écrit ; aucune route /api/v1 de la correction', async () => {
      const s = b.suffixe();
      const contrat = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Clé ${s}` })] });
      const [ligne] = contrat.lignes;
      const corps = { designation: `TEST Corrigée par une clé ${s}`, motif: 'TEST correction par une clé' };
      const { apiKey } = await cle();
      assert.match(apiKey, /^iris_/);
      await b.refuse(() => corriger(contrat.id, ligne.id, corps, null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => corriger(contrat.id, ligne.id, corps, b.entete(b.jwt.sign({ id: b.comptes.AD.id }, 'autre-secret'))), 401, REFUS.session, 'jeton d’un autre secret');
      await b.refuse(() => corriger(contrat.id, ligne.id, corps, b.entete(apiKey)), 401, REFUS.session, 'clé d’intégration');
      await b.refuse(() => b.appeler('patch', `/v1${ROUTE(contrat.id, ligne.id)}`, corps, b.entete(apiKey)), 404, undefined, 'clé d’intégration par /api/v1 : route absente');
      assert.equal((await colonnesEnBase(ligne.id)).designation, `TEST Clé ${s}`, 'la ligne garde son texte');
    });

    // ==================================================================================================================
    // Règle 1 : saisie et ordre des refus (cadrage v2, point 1 ; N1, N2).
    // ==================================================================================================================

    // Contrat A actif (ligne L, unité « u1 » ; ligne L2 sans unité), contrat B actif (ligne LB), contrat C annulé (ligne LC).
    // Chaque refus au statut et au message exacts, sans rien écrire. Écarte : la saisie lue avant le motif (un corps sans motif
    // et sans désignation dirait la désignation) ; la désignation après l'unité ; un 404 rendu avant la saisie (contrat
    // inexistant et corps invalide : 400) ; la ligne cherchée avant le contrat (contrat et ligne inexistants : le contrat) ; la
    // ligne d'un autre contrat admise, ou refusée par un 409 du contrat annulé (le 404 d'abord) ; le 409 « inchangée » avant celui
    // du contrat annulé ; une correction sans effet admise (texte identique après rognage ; unité absente, null ou vide sur une
    // ligne sans unité), qui écrirait une entrée vide au journal ; un motif ou une désignation faits d'un caractère invisible admis.
    test('ordre des refus : motif (400), saisie de la désignation puis de l’unité (400), contrat introuvable (404), ligne introuvable ou d’un autre contrat (404), contrat annulé (409), texte inchangé (409 « La ligne est inchangée. ») ; chaque refus sans écriture', async () => {
      const s = b.suffixe();
      const a = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Ordre L ${s}`, unite: 'u1' }), b.ligne({ designation: `TEST Ordre L2 ${s}` })] });
      const autre = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Ordre LB ${s}` })] });
      const annule = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Ordre LC ${s}` })] });
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      const [l, l2] = a.lignes; const [lb] = autre.lignes; const [lc] = annule.lignes;
      const valide = { designation: `TEST Ordre corrigée ${s}`, unite: 'u2', motif: 'TEST correction refusée' };
      const refus = (contratId, ligneId, corps, statut, message, quoi) => b.refuse(() => corriger(contratId, ligneId, corps), statut, message, quoi);
      // Motif (3 à 500 caractères, sans caractère de contrôle ni de mise en forme invisible), avant toute saisie et avant les 404.
      for (const [quoi, motif] of [['absent', undefined], ['null', null], ['deux caractères après rognage', '  ab  '], ['501 caractères', 'é'.repeat(501)], ['caractère de contrôle', 'TEST\u0007motif'], ['retour à la ligne', 'TEST\nmotif'], ['espace invisible', 'TEST mo\u200btif'], ['nombre', 12345]]) {
        await refus(a.id, l.id, { ...valide, motif }, 400, MESSAGES.motif, `motif ${quoi}`);
      }
      await refus(a.id, l.id, {}, 400, MESSAGES.motif, 'corps vide : le motif d’abord');
      await refus(a.id, l.id, { designation: '', unite: 'x'.repeat(41) }, 400, MESSAGES.motif, 'motif absent, désignation et unité invalides : le motif d’abord');
      await refus(randomUUID(), randomUUID(), { designation: `TEST ${s}` }, 400, MESSAGES.motif, 'motif absent sur un contrat inexistant : 400 avant 404');
      // Désignation exigée (1 à 500 caractères, sans caractère de contrôle), avant l'unité.
      for (const [quoi, designation] of [['absente', undefined], ['null', null], ['vide', ''], ['faite d’espaces', '   '], ['501 caractères', 'é'.repeat(501)], ['caractère de contrôle', 'TEST\nretour'], ['espace invisible', 'TEST\u200b'], ['nombre', 12], ['liste', ['TEST']]]) {
        await refus(a.id, l.id, { ...valide, designation }, 400, MESSAGES.designation, `désignation ${quoi}`);
      }
      await refus(a.id, l.id, { ...valide, designation: '', unite: 'x'.repeat(41) }, 400, MESSAGES.designation, 'désignation et unité invalides : la désignation d’abord');
      // Unité : 1 à 40 caractères, sans caractère de contrôle.
      for (const [quoi, unite] of [['41 caractères', 'é'.repeat(41)], ['caractère de contrôle', 'h\u0000'], ['tabulation', 'm\t2'], ['nombre', 5], ['objet', { u: 'h' }]]) {
        await refus(a.id, l.id, { ...valide, unite }, 400, MESSAGES.unite, `unité ${quoi}`);
      }
      // La saisie précède les 404 et le 409.
      await refus(randomUUID(), l.id, { ...valide, designation: '' }, 400, MESSAGES.designation, 'désignation vide sur un contrat inexistant');
      await refus(a.id, randomUUID(), { ...valide, unite: 'x'.repeat(41) }, 400, MESSAGES.unite, 'unité trop longue sur une ligne inexistante');
      await refus(annule.id, lc.id, { ...valide, designation: '' }, 400, MESSAGES.designation, 'désignation vide sur un contrat annulé');
      // Contrat, puis ligne.
      await refus(randomUUID(), l.id, valide, 404, MESSAGES.contratIntrouvable, 'contrat inexistant');
      await refus(randomUUID(), randomUUID(), valide, 404, MESSAGES.contratIntrouvable, 'contrat et ligne inexistants : le contrat d’abord');
      await refus(a.id, randomUUID(), valide, 404, MESSAGES.ligneIntrouvable, 'ligne inexistante');
      await refus(a.id, lb.id, valide, 404, MESSAGES.ligneIntrouvable, 'ligne d’un autre contrat');
      await refus(annule.id, lb.id, valide, 404, MESSAGES.ligneIntrouvable, 'ligne d’un autre contrat sous un contrat annulé : 404 avant 409');
      // Contrat annulé, avant le texte inchangé.
      await refus(annule.id, lc.id, valide, 409, MESSAGES.contratAnnule, 'contrat annulé');
      await refus(annule.id, lc.id, { designation: lc.designation, motif: 'TEST même texte' }, 409, MESSAGES.contratAnnule, 'contrat annulé, texte inchangé : le contrat annulé d’abord');
      // Texte inchangé.
      await refus(a.id, l.id, { designation: l.designation, motif: 'TEST même texte' }, 409, MESSAGES.inchangee, 'même désignation, unité absente (inchangée)');
      await refus(a.id, l.id, { designation: `  ${l.designation}  `, unite: ' u1 ', motif: 'TEST même texte' }, 409, MESSAGES.inchangee, 'même désignation et même unité après rognage');
      for (const [quoi, unite] of [['null', null], ['vide', ''], ['faite d’espaces', '   ']]) {
        await refus(a.id, l2.id, { designation: l2.designation, unite, motif: 'TEST même texte' }, 409, MESSAGES.inchangee, `ligne sans unité, même désignation, unité ${quoi}`);
      }
      assert.deepEqual([(await colonnesEnBase(l.id)).designation, (await colonnesEnBase(l.id)).unite, (await colonnesEnBase(lc.id)).designation], [l.designation, 'u1', lc.designation], 'rien n’a changé');
      assert.deepEqual(await journalDuContrat(a.id, ACTION), [], 'aucune entrée de correction');
    });

    // Cadrage v2, point 1 (N2) : unité absente, inchangée ; null ou vide (espaces compris, comme la saisie d'une ligne), retirée ;
    // sinon 1 à 40 caractères, rognée. Seule l'unité changée : admise. Bornes : désignation d'un caractère et de 500 caractères
    // accentués, unité de 40 caractères accentués (comptés en caractères, non en octets). Écarte : une unité absente lue comme un
    // retrait (ou l'inverse) ; une unité vide gardée telle quelle (contrainte ContratRecurrentLigne_unite_check) ; une unité seule
    // refusée comme « inchangée » ; des bornes comptées en octets ; un journal dont l'« après » ne porterait pas l'unité écrite.
    test('unité : absente, inchangée ; null, vide ou faite d’espaces, retirée ; seule l’unité changée, admise ; désignation et unité rognées ; bornes (1 et 500 caractères accentués, unité de 40) admises ; chaque correction journalisée avec l’unité écrite', async () => {
      const s = b.suffixe();
      const contrat = await b.creerContrat({ lignes: ['absente', 'null', 'vide', 'espaces', 'seule', 'bornes'].map((cas) => b.ligne({ designation: `TEST Unité ${cas} ${s}`, quantite: '2', unite: 'h' })) });
      const [absente, nulle, vide, espaces, seule, bornes] = contrat.lignes;
      const cas = [
        [absente, { designation: `TEST Unité absente corrigée ${s}` }, `TEST Unité absente corrigée ${s}`, 'h'],
        [nulle, { designation: nulle.designation, unite: null }, nulle.designation, null],
        [vide, { designation: `TEST Unité vide corrigée ${s}`, unite: '' }, `TEST Unité vide corrigée ${s}`, null],
        [espaces, { designation: espaces.designation, unite: '    ' }, espaces.designation, null],
        [seule, { designation: seule.designation, unite: ' m² ' }, seule.designation, 'm²'],
        [bornes, { designation: 'é'.repeat(500), unite: 'é'.repeat(40) }, 'é'.repeat(500), 'é'.repeat(40)],
      ];
      for (const [ligne, corps, designation, unite] of cas) {
        const { res, tables, nouvelles } = await ecriture(() => corriger(contrat.id, ligne.id, { ...corps, motif: 'TEST correction de l’unité' }));
        assert.equal(res.status, 200, `${ligne.designation} : ${JSON.stringify(res.body)}`);
        assert.deepEqual(tables, ['ContratRecurrentLigne', 'JournalSaisieChantier'], `${ligne.designation} : tables`);
        const enBase = await colonnesEnBase(ligne.id);
        assert.deepEqual([enBase.designation, enBase.unite, res.body.designation, res.body.unite], [designation, unite, designation, unite], `${ligne.designation} : désignation et unité écrites`);
        assert.deepEqual([nouvelles.length, nouvelles[0]?.avant?.unite, nouvelles[0]?.apres?.unite, nouvelles[0]?.apres?.designation], [1, 'h', unite, designation], `${ligne.designation} : journal`);
      }
      const court = await b.ok(b.ajouterLigne(contrat.id, b.ligne({ designation: `TEST Court ${s}` })), 201);
      await corrige(contrat.id, court.id, { designation: 'Z' });
      assert.equal((await colonnesEnBase(court.id)).designation, 'Z', 'désignation d’un caractère admise');
    });

    // ==================================================================================================================
    // Règle 2 : lignes corrigeables (cadrage v2, point 2 ; choix par défaut, à confirmer).
    // ==================================================================================================================

    // Contrat actif du 01-01-2025 : ligne close au 31-03-2025, ligne retirée (fin la veille de son début) ; contrat terminé (sa seule
    // ligne close au 31-03-2025, rien de facturé), corrigé puis facturé pour février : « un contrat terminé se facture encore »
    // (cadrage v2, point 2), et sa facture reprend le texte corrigé. Écarte : une correction réservée aux lignes ouvertes ou aux
    // contrats actifs (garde de modifiable reprise) ; une date de fin changée ou retirée par la correction ; une facture d'un contrat
    // terminé à l'ancien texte.
    test('lignes corrigeables : ligne close et ligne retirée d’un contrat actif, ligne close d’un contrat terminé : 200, date de fin et prix inchangés ; le contrat terminé se facture encore, au texte corrigé (« … du 01-02-2025 au 28-02-2025 »)', async () => {
      const s = b.suffixe();
      const actif = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Close ${s}` }), b.ligne({ designation: `TEST Retirée ${s}`, dateDebut: '01-03-2025' })] });
      const [close, retiree] = actif.lignes;
      await b.ok(b.cloturerLigne(actif.id, close.id, '31-03-2025'));
      await b.ok(b.cloturerLigne(actif.id, retiree.id, '28-02-2025'));
      for (const [ligne, quoi, dateFin] of [[close, 'close', '2025-03-31'], [retiree, 'retirée', '2025-02-28']]) {
        const avant = await colonnesEnBase(ligne.id);
        assert.equal(avant.dateFin, dateFin, `ligne ${quoi} : date de fin posée`);
        await corrige(actif.id, ligne.id, { designation: `TEST Ligne ${quoi} corrigée ${s}`, unite: 'mois' });
        assert.deepEqual(await colonnesEnBase(ligne.id), { ...avant, designation: `TEST Ligne ${quoi} corrigée ${s}`, unite: 'mois' }, `ligne ${quoi} : seul le texte change`);
      }
      const termine = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Terminé ${s}`, prixUnitaireHt: '100' })] });
      const [ligneTerminee] = termine.lignes;
      await b.ok(b.cloturerLigne(termine.id, ligneTerminee.id, '31-03-2025'));
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      const avant = await colonnesEnBase(ligneTerminee.id);
      const { res, tables, nouvelles } = await ecriture(() => corriger(termine.id, ligneTerminee.id, { designation: `TEST Terminé corrigé ${s}`, motif: 'TEST correction sur un contrat terminé' }, b.par('AT')));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(tables, ['ContratRecurrentLigne', 'JournalSaisieChantier'], 'contrat terminé : seules la ligne et le journal');
      assert.deepEqual(await colonnesEnBase(ligneTerminee.id), { ...avant, designation: `TEST Terminé corrigé ${s}` }, 'contrat terminé : seul le texte change');
      assert.deepEqual([nouvelles.length, nouvelles[0]?.action, nouvelles[0]?.auteurId], [1, ACTION, b.comptes.AT.id], 'contrat terminé : entrée au nom de l’assistante technique');
      assert.equal((await b.prisma.contratRecurrent.findUniqueOrThrow({ where: { id: termine.id } })).statut, 'TERMINE', 'le contrat reste terminé');
      const fevrier = await b.facturer(termine.id, '2025-02-01');
      const [lf] = await lignesFacture(fevrier.id);
      assert.deepEqual([lf.designation, lf.unite, lf.totalHt], [ligneEcheance(`TEST Terminé corrigé ${s}`, null, '01-02-2025', '28-02-2025'), UNITE_FACTURE, '100.00'], 'facture du contrat terminé au texte corrigé');
    });

    // ==================================================================================================================
    // Critères observables : factures, montants, unité imprimée (cadrage v2, point 6 ; N3, N4).
    // ==================================================================================================================

    // Abonnement trimestriel à échoir du 01-01-2025, remise du contrat 2,5 %, une ligne de 3 « m2 » à 33,33 € HT par mois avec un
    // prix de la période saisi à la main de 95,00 € par unité. Premier trimestre facturé et émis, deuxième en brouillon, puis le
    // texte corrigé (désignation, unité « m² »). Montants (témoin exact, prix saisi : HT = 3 × 95,00 = 285,00 € ; base 3 × 33,33 × 3
    // = 299,97 € ; remise 14,97 € ; TVA 57,00 € ; TTC 342,00 €), identiques avant et après. Écarte : un prix de la période saisi
    // perdu par la correction (la remise du contrat s'appliquerait : 292,47 €) ; la remise perdue (299,97 €) ; la quantité ramenée
    // à 1 (95,00 €) ; une ligne remplacée (clôture et ligne nouvelle) au lieu d'être corrigée, qui changerait les lignes et les
    // périodes de l'échéancier ; un aperçu ou une facture suivante à l'ancien texte ou à l'ancienne unité ; une facture émise, son
    // PDF, ses échéances figées (EcheanceFacturee.unite) ou un brouillon déjà créé réécrits ; un échéancier qui garderait l'ancien
    // texte pour les périodes déjà facturées (N4) ; un brouillon abandonné puis recréé à l'ancien texte.
    test('factures : l’aperçu et la facture de l’échéance suivante reprennent le texte corrigé (« … (3 m²) du 01-07-2025 au 30-09-2025 ») aux mêmes montants (285,00 € HT, TVA 57,00 €, TTC 342,00 €) ; l’échéancier garde ses montants et affiche le texte corrigé, période facturée comprise ; la facture émise (lignes, PDF, échéances figées) et le brouillon déjà créé gardent l’ancien texte ; le brouillon abandonné puis recréé prend le nouveau', async () => {
      const s = b.suffixe();
      const ancien = `TEST Entretien dalle ${s}`;
      const nouveau = `TEST Entretien de la dalle chauffante ${s}`;
      const temoin = exact.prixSaisi({ quantite: '3', prixPeriode: '95', prix: '33.33', periodicite: 3, debut: '2025-07-01', fin: '2025-09-30' });
      assert.deepEqual([temoin.ht, temoin.base, exact.tva(temoin.ht, '20')], [28500n, 29997n, 5700n], 'témoin : 285,00 € HT, base 299,97 €, TVA 57,00 €');
      for (const [quoi, ecartee] of [
        ['prix saisi perdu, remise du contrat', exact.abonnement({ quantite: '3', prix: '33.33', taux: '2.5', debut: '2025-07-01', fin: '2025-09-30' }).ht],
        ['sans remise', exact.abonnement({ quantite: '3', prix: '33.33', debut: '2025-07-01', fin: '2025-09-30' }).ht],
        ['quantité 1', exact.prixSaisi({ quantite: '1', prixPeriode: '95', prix: '33.33', periodicite: 3, debut: '2025-07-01', fin: '2025-09-30' }).ht],
      ]) assert.notEqual(ecartee, temoin.ht, `lecture écartée : ${quoi} (${ecartee})`);
      const contrat = await b.creerContrat({ periodiciteFacturationMois: 3, tauxRemise: '2,5', lignes: [b.ligne({ designation: ancien, quantite: '3', unite: 'm2', prixUnitaireHt: '33,33', prixPeriodeHt: '95' })] });
      const [ligne] = contrat.lignes;
      const p1 = await b.facturer(contrat.id, '2025-01-01');
      await b.emise(p1.id);
      const p2 = await b.facturer(contrat.id, '2025-04-01');
      const figes = async () => ({
        p1: await b.facture(p1.id), lignesP1: await lignesFacture(p1.id), echeancesP1: await b.echeancesDeFacture(p1.id),
        p2: await b.facture(p2.id), lignesP2: await lignesFacture(p2.id), echeancesP2: await b.echeancesDeFacture(p2.id),
      });
      const avant = await figes();
      assert.deepEqual([avant.p1.statut, avant.p1.totalHt, avant.p2.statut, avant.p2.totalHt], ['EMISE', '285.00', 'BROUILLON', '285.00'], 'premier trimestre émis, deuxième en brouillon, au prix saisi');
      assert.deepEqual([avant.lignesP1[0].designation, avant.echeancesP1[0].unite, avant.lignesP2[0].designation], [ligneEcheance(ancien, '3 m2', '01-01-2025', '31-03-2025'), 'm2', ligneEcheance(ancien, '3 m2', '01-04-2025', '30-06-2025')], 'ancien texte copié');
      const echeancierAvant = await b.echeancier(contrat.id);
      const apercuAvant = await b.sansEcriture(() => b.apercu(contrat.id, '2025-07-01'), 200, 'aperçu du troisième trimestre avant la correction');
      assert.equal(apercuAvant.lignes[0].designation, ligneEcheance(ancien, '3 m2', '01-07-2025', '30-09-2025'), 'aperçu avant : ancien texte');

      await corrige(contrat.id, ligne.id, { designation: nouveau, unite: 'm²' });

      const echeancierApres = await b.echeancier(contrat.id);
      assert.deepEqual(sansTextes(echeancierApres), sansTextes(echeancierAvant), 'échéancier : montants, périodes, lignes et factures identiques');
      const designations = (e) => [...new Set(e.periodes.flatMap((p) => p.lignes.map((l) => l.designation)))];
      assert.deepEqual([designations(echeancierAvant), designations(echeancierApres)], [[ancien], [nouveau]], 'échéancier : texte corrigé sur chaque période, facturée comprise (N4)');
      assert.ok(echeancierApres.periodes.some((p) => p.debut === '2025-01-01') && echeancierApres.periodes.some((p) => p.debut === '2025-04-01'), 'les périodes facturées restent à l’échéancier');
      const apercuApres = await b.sansEcriture(() => b.apercu(contrat.id, '2025-07-01'), 200, 'aperçu du troisième trimestre après la correction');
      assert.deepEqual(sansTextes(apercuApres, true), sansTextes(apercuAvant, true), 'aperçu : mêmes montants, même sous-ligne');
      assert.deepEqual([apercuAvant.lignes[0].unite, apercuApres.lignes[0].unite], ['m2', 'm²'], 'aperçu : unité de la ligne corrigée');
      assert.deepEqual([apercuApres.lignes[0].designation, apercuApres.totalHt], [ligneEcheance(nouveau, '3 m²', '01-07-2025', '30-09-2025'), 285], 'aperçu après : texte corrigé, 285,00 € HT');

      const p3 = await b.facturer(contrat.id, '2025-07-01');
      const f3 = await b.facture(p3.id);
      assert.deepEqual([f3.totalHt, f3.totalTva, f3.totalTtc], ['285.00', '57.00', '342.00'], 'facture suivante : montants du témoin');
      const [l3] = await lignesFacture(p3.id);
      assert.deepEqual([l3.designation, l3.unite, l3.quantite, l3.totalHt], [ligneEcheance(nouveau, '3 m²', '01-07-2025', '30-09-2025'), UNITE_FACTURE, '1.000', '285.00'], 'facture suivante : texte corrigé, unité de la colonne « période »');
      const [e3] = await b.echeancesDeFacture(p3.id);
      assert.deepEqual([e3.unite, e3.quantite, e3.prixUnitaireHt, e3.montantBaseHt, e3.remiseHt, e3.montantHt], ['m²', '3.000', '33.33', '299.97', '14.97', '285.00'], 'échéance figée de la facture suivante : unité corrigée, montants du témoin');

      assert.deepEqual(await figes(), avant, 'facture émise, brouillon déjà créé et leurs échéances figées inchangés');
      const pdf = await b.pdf(p1.id);
      // La colonne « Désignation » du PDF revient à la ligne : le suffixe suit les colonnes de montants dans le texte extrait.
      assert.ok(pdf.includes('TEST Entretien dalle ') && pdf.includes(`${s} (3 m2) du 01-01-2025 au 31-03-2025`) && !pdf.includes('chauffante') && !pdf.includes('m²'), `PDF de la facture émise : ancien texte et ancienne unité attendus dans ${pdf}`);

      await abandonner(p2.id);
      const p2bis = await b.facturer(contrat.id, '2025-04-01');
      const [l2bis] = await lignesFacture(p2bis.id);
      assert.deepEqual([l2bis.designation, (await b.facture(p2bis.id)).totalHt], [ligneEcheance(nouveau, '3 m²', '01-04-2025', '30-06-2025'), '285.00'], 'brouillon recréé : texte corrigé, même montant');
      assert.deepEqual(await lignesFacture(p2.id), avant.lignesP2, 'brouillon abandonné : ancien texte');
    });

    // Cadrage v2, critères observables (N3) : mensuel du 01-01-2025, ligne 1 au forfait (quantité 1, unité « forfait »), ligne 2 de
    // 12 « m2 » à 7,45 € ; seules les unités corrigées (« lot », « m² »). Facture de janvier : ligne 1 « … du 01-01-2025 au
    // 31-01-2025 » sans unité (100,00 €), ligne 2 « … (12 m²) du … » (12 × 7,45 = 89,40 €) ; colonne « Unité » « période » pour les
    // deux ; échéances figées à l'unité corrigée. Écarte : l'unité imprimée à la quantité 1 (« (1 lot) ») ; l'ancienne unité
    // imprimée (« (12 m2) ») ; l'unité du contrat dans la colonne « Unité » de la facture ; une unité corrigée qui ne serait pas
    // copiée dans l'échéance figée ; un montant changé (ligne 2 ramenée à la quantité 1 : 7,45 €).
    test('unité imprimée dans la désignation seulement quand la quantité n’est pas 1 : après correction des seules unités, facture « … du 01-01-2025 au 31-01-2025 » (quantité 1) et « … (12 m²) du … » (quantité 12), colonne « Unité » « période », échéances figées à l’unité corrigée, montants inchangés', async () => {
      const s = b.suffixe();
      const contrat = await b.creerContrat({ lignes: [
        b.ligne({ designation: `TEST Forfait ${s}`, quantite: '1', unite: 'forfait', prixUnitaireHt: '100' }),
        b.ligne({ designation: `TEST Chape ${s}`, quantite: '12', unite: 'm2', prixUnitaireHt: '7,45' }),
      ] });
      const [forfait, chape] = contrat.lignes;
      const apercuAvant = await b.sansEcriture(() => b.apercu(contrat.id, '2025-01-01'), 200, 'aperçu de janvier avant');
      assert.deepEqual(apercuAvant.lignes.map((l) => l.designation), [ligneEcheance(`TEST Forfait ${s}`, null, '01-01-2025', '31-01-2025'), ligneEcheance(`TEST Chape ${s}`, '12 m2', '01-01-2025', '31-01-2025')], 'avant : ancienne unité à la quantité 12');
      await corrige(contrat.id, forfait.id, { designation: forfait.designation, unite: 'lot' });
      await corrige(contrat.id, chape.id, { designation: chape.designation, unite: 'm²' });
      const janvier = await b.facturer(contrat.id, '2025-01-01');
      assert.deepEqual((await lignesFacture(janvier.id)).map((l) => [l.designation, l.unite, l.totalHt]), [
        [ligneEcheance(`TEST Forfait ${s}`, null, '01-01-2025', '31-01-2025'), UNITE_FACTURE, '100.00'],
        [ligneEcheance(`TEST Chape ${s}`, '12 m²', '01-01-2025', '31-01-2025'), UNITE_FACTURE, '89.40'],
      ], 'lignes de la facture de janvier');
      assert.deepEqual((await b.echeancesDeFacture(janvier.id)).map((e) => [e.contratRecurrentLigneId, e.unite, e.quantite]).sort(), [[forfait.id, 'lot', '1.000'], [chape.id, 'm²', '12.000']].sort(), 'échéances figées : unité corrigée');
    });

    // Cadrage v2, critères observables : « la facture de l'engagement restant […] reprend le texte corrigé » ; point 5 : « un
    // brouillon déjà créé aussi [garde son texte] : abandonnez-le […], puis recréez-le ». Exemple E4 de l'avis sur K-3a-3a transposé
    // (contrats-recurrents-engagement-restant.test.mjs), à la quantité 2 : abonnement à 49,90 € HT par mois et par poste, 36 mois du
    // 01-02-2024 (terme le 31-01-2027), résiliation reçue le 15-05-2025 à effet du 15-06-2025, jusqu'au terme ; juin raccourci
    // facturé et émis ; brouillon de l'engagement restant créé, puis le texte corrigé (désignation, unité « postes »). Montant
    // (témoin exact) : juin 99,80 − 49,90 = 49,90 € plus 19 × 99,80 € = 1 946,10 € HT, le même avant et après. Écarte : le
    // brouillon réécrit par la correction ; un brouillon recréé à l'ancien texte ou à l'ancienne unité ; la quantité perdue (973,05 €) ;
    // la copie EngagementRestantFacture.unite du brouillon abandonné réécrite (N3).
    test('engagement restant : le brouillon déjà créé garde l’ancien texte ; abandonné puis recréé, la facture reprend le texte corrigé (« … (2 postes) : sommes dues … »), au même montant (1 946,10 € HT) ; registre du brouillon abandonné inchangé', async () => {
      const s = b.suffixe();
      const ancien = `TEST Télésurveillance ${s}`;
      const nouveau = `TEST Télésurveillance du siège ${s}`;
      const mois = (debut, fin) => exact.abonnement({ quantite: '2', prix: '49.90', debut, fin }).ht;
      const temoin = mois('2025-06-01', '2025-06-30') - mois('2025-06-01', '2025-06-15') + 19n * mois('2025-07-01', '2025-07-31');
      assert.equal(temoin, 194610n, 'témoin : 1 946,10 €');
      assert.notEqual(temoin, 97305n, 'lecture écartée : quantité 1');
      const contrat = await b.creerContrat({ dateDebut: '01-02-2024', dureeEngagementMois: 36, reconductionTacite: false, lignes: [b.ligne({ designation: ancien, quantite: '2', unite: 'poste', prixUnitaireHt: '49,90', dateDebut: '01-02-2024' })] });
      const [ligne] = contrat.lignes;
      await resilier(contrat.id, { dateDemande: '15-05-2025', dateEffet: '15-06-2025' });
      const juin = await b.facturer(contrat.id, '2025-06-01');
      await b.emise(juin.id);
      const f1 = await facturerEngagement(contrat.id);
      const lignesF1 = await lignesFacture(f1.id);
      const registreF1 = await registreEngagement(f1.id);
      assert.deepEqual([lignesF1.length, lignesF1[0].designation, lignesF1[0].totalHt, lignesF1[0].unite], [1, ligneEngagement(ancien, '2 poste', '16-06-2025', '31-01-2027', '15-06-2025'), '1946.10', UNITE_FACTURE], 'brouillon de l’engagement restant, ancien texte');
      assert.deepEqual(registreF1.map((r) => [r.contratRecurrentLigneId, r.unite, r.quantite]), [[ligne.id, 'poste', '2.000']], 'registre du brouillon : ancienne unité');

      await corrige(contrat.id, ligne.id, { designation: nouveau, unite: 'postes' });
      assert.deepEqual([await lignesFacture(f1.id), await registreEngagement(f1.id)], [lignesF1, registreF1], 'le brouillon déjà créé garde son texte et son registre');

      await abandonner(f1.id);
      const f2 = await facturerEngagement(contrat.id);
      const [l2] = await lignesFacture(f2.id);
      assert.deepEqual([l2.designation, l2.totalHt, l2.unite, (await b.facture(f2.id)).totalHt], [ligneEngagement(nouveau, '2 postes', '16-06-2025', '31-01-2027', '15-06-2025'), '1946.10', UNITE_FACTURE, '1946.10'], 'facture recréée : texte corrigé, même montant');
      assert.deepEqual((await registreEngagement(f2.id)).map((r) => [r.contratRecurrentLigneId, r.unite, r.quantite, r.montantHt]), [[ligne.id, 'postes', '2.000', '1946.10']], 'registre de la facture recréée : unité corrigée');
      assert.deepEqual([await lignesFacture(f1.id), await registreEngagement(f1.id)], [lignesF1, registreF1], 'brouillon abandonné : ancien texte et ancien registre');
    });

    // Cadrage v2, critères observables : « la ligne issue d'une augmentation reprend le texte corrigé ». Abonnement à 2,5 %, ligne
    // de 2 « poste » à 49,90 € commencée le 01-01-(A-1), contrat, ligne et journal vieillis au 01-06-(A-1) (comme
    // contrats-recurrents-augmentation-pose.test.mjs), texte corrigé, puis la tâche des augmentations : la ligne close la veille du
    // 01-01-A garde le texte corrigé, la ligne nouvelle le reprend au prix augmenté (49,90 × 1,025 = 51,1475 → 51,15 €). Écarte : la
    // ligne nouvelle à l'ancien texte ou à l'ancienne unité (copie d'une autre source que la ligne en cours) ; un prix augmenté
    // changé par la correction (51,14 € à la troncature, 49,90 € sans augmentation).
    test('augmentation posée après la correction : la ligne close et la ligne nouvelle (51,15 € au 01-01) portent la désignation et l’unité corrigées', async () => {
      const A = Number(b.jour.slice(0, 4));
      const s = b.suffixe();
      const nouveau = `TEST Télésurveillance corrigée ${s}`;
      const contrat = await b.creerContrat({ tauxAugmentation: '2,5', dateDebut: `01-01-${A - 1}`, lignes: [b.ligne({ designation: `TEST Télésurveillance ${s}`, quantite: '2', unite: 'poste', prixUnitaireHt: '49,90', dateDebut: `01-01-${A - 1}` })] });
      const vieilli = `${A - 1}-06-01 10:00:00`;
      await sousReplica([
        ['UPDATE "ContratRecurrent" SET "createdAt" = $2::timestamp WHERE "id" = $1', [contrat.id, vieilli]],
        ['UPDATE "ContratRecurrentLigne" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [contrat.id, vieilli]],
        ['UPDATE "JournalSaisieChantier" SET "createdAt" = $2::timestamp WHERE "contratRecurrentId" = $1', [contrat.id, vieilli]],
      ]);
      await corrige(contrat.id, contrat.lignes[0].id, { designation: nouveau, unite: 'postes' });
      await pose.poserAugmentationsDues();
      const lignes = await lignesDuContrat(contrat.id);
      assert.equal(lignes.length, 2, 'une ligne nouvelle');
      assert.deepEqual(lignes.map((l) => [l.designation, l.unite, l.quantite, l.prixUnitaireHt, l.dateDebut, l.dateFin]), [
        [nouveau, 'postes', '2.000', '49.90', `${A - 1}-01-01`, `${A - 1}-12-31`],
        [nouveau, 'postes', '2.000', '51.15', `${A}-01-01`, null],
      ], 'ligne augmentée close la veille et ligne nouvelle, au texte corrigé');
      const [augmentation] = await journalDuContrat(contrat.id, 'AUGMENTATION_LIGNE');
      assert.equal(augmentation?.avant?.designation, nouveau, 'journal de l’augmentation : la ligne corrigée');
    });

    // ==================================================================================================================
    // Signal des signes (lot R-1165-1 ; cadrage v2 de ce lot, point 6 et critères observables).
    // ==================================================================================================================

    // Ligne close dont une période reste due (lue par le signal, lot R-1165-1, C1 du cadrage v2) : (a) « Dalle 12 ㎡ », janvier
    // facturé, close au 31-03-2025 ; (b) chape de 12 « ㎡ », close au 31-03-2025 (l'unité s'imprime à la quantité 12) ; (c) contrat
    // terminé, « Cuve 60 ℃ », close au 31-03-2025. Chaque signal porte la suite exacte du cadrage v2 ; après correction de la
    // désignation ou de l'unité, la fiche ne signale plus rien. Écarte : une ligne close ou un contrat terminé qui ne se
    // corrigeraient pas, laissant le signal (la limite d'avant le lot) ; la suite d'avant le lot (« clôturez-la… ») ; un signal
    // figé après la correction.
    test('signal des signes : ligne close portant « ㎡ » dans la désignation ou dans l’unité, ligne close d’un contrat terminé portant « ℃ » : signal avec la suite du cadrage v2 ; après correction du texte, plus de signal', async () => {
      const s = b.suffixe();
      const a = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Dalle 12 ㎡ ${s}` })] });
      await b.facturer(a.id, '2025-01-01');
      await b.ok(b.cloturerLigne(a.id, a.lignes[0].id, '31-03-2025'));
      const unite = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Chape ${s}`, quantite: '12', unite: '㎡' })] });
      await b.ok(b.cloturerLigne(unite.id, unite.lignes[0].id, '31-03-2025'));
      const termine = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Cuve 60 ℃ ${s}` })] });
      await b.ok(b.cloturerLigne(termine.id, termine.lignes[0].id, '31-03-2025'));
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      assert.equal(await signal(a.id), signalUn('㎡', 'ligne 1 du contrat', 'm²'), 'désignation : signal');
      assert.equal(await signal(unite.id), signalUn('㎡', 'ligne 1 du contrat', 'm²'), 'unité à la quantité 12 : signal');
      assert.equal(await signal(termine.id), signalUn('℃', 'ligne 1 du contrat', '°C'), 'contrat terminé : signal');
      await corrige(a.id, a.lignes[0].id, { designation: `TEST Dalle 12 m² ${s}` }, b.par('AT'));
      await corrige(unite.id, unite.lignes[0].id, { designation: `TEST Chape ${s}`, unite: 'm²' }, b.par('AT'));
      await corrige(termine.id, termine.lignes[0].id, { designation: `TEST Cuve 60 °C ${s}` }, b.par('AT'));
      for (const [contrat, quoi] of [[a, 'désignation'], [unite, 'unité'], [termine, 'contrat terminé']]) assert.equal(await signal(contrat.id), null, `${quoi} : plus de signal`);
    });

    // ==================================================================================================================
    // Règle 4 : verrou du contrat ; copie figée (catalogue, devis signé converti).
    // ==================================================================================================================

    // Cadrage v2, point 4 (« sous le verrou du contrat ») : une transaction du test tient le contrat (FOR UPDATE) et l'annule en
    // base ; la correction l'attend, puis relit le contrat annulé et refuse (409), sans rien écrire. Écarte une correction qui lirait
    // le statut sans verrou et corrigerait la ligne d'un contrat annulé pendant l'attente (mutant « verrou retiré » : le déclencheur
    // refuserait alors par une erreur 500, et non par le 409).
    test('verrou : la correction attend le verrou du contrat ; contrat annulé pendant l’attente, correction refusée 409 sans écriture', async () => {
      const s = b.suffixe();
      const contrat = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Verrou ${s}` })] });
      const [ligne] = contrat.lignes;
      const tenue = await tenirVerrou(b.prisma, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "ContratRecurrent" WHERE "id" = ${contrat.id} FOR UPDATE`;
        await tx.$executeRaw`UPDATE "ContratRecurrent" SET "statut" = 'ANNULE' WHERE "id" = ${contrat.id}`;
      }, { contexte: 'verrou du contrat tenu par le test' });
      let reponse;
      try {
        const enCours = corriger(contrat.id, ligne.id, { designation: `TEST Verrou corrigé ${s}`, motif: 'TEST correction pendant le verrou' }).then((r) => r);
        assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'la correction attend le verrou du contrat');
        tenue.liberer();
        await tenue.fin;
        reponse = await enCours;
      } finally {
        tenue.liberer();
        await tenue.fin.catch(() => {});
      }
      assert.equal(reponse.status, 409, JSON.stringify(reponse.body));
      assert.equal(reponse.body.error, MESSAGES.contratAnnule);
      assert.equal((await colonnesEnBase(ligne.id)).designation, `TEST Verrou ${s}`, 'la ligne garde son texte');
      assert.deepEqual(await journalDuContrat(contrat.id, ACTION), [], 'aucune entrée de correction');
    });

    // Copie figée : (a) ligne reprise d'une prestation du catalogue (référence, famille et fiche copiées) : la correction ne relit
    // ni ne change la fiche, et garde la référence copiée ; (b) contrat converti d'un devis signé (lot K-5a-2) : la ligne du
    // contrat se corrige, la ligne de l'abonnement du devis signé garde son texte (point déclaré N6 : aucun accord du client noté,
    // aucun champ ajouté). Écarte : une correction propagée au catalogue ou au devis signé ; une référence recopiée de la fiche du
    // jour ; une correction refusée pour un contrat issu d'un devis (aucune règle décidée en ce sens).
    test('copie figée : la fiche du catalogue d’une ligne reprise n’est ni relue ni changée, la référence copiée reste ; la ligne d’un contrat converti d’un devis signé se corrige, la ligne du devis signé garde son texte', async () => {
      const s = b.suffixe();
      const fiche = await b.ok(b.appeler('post', '/catalogue/prestations', { reference: `TEST-R11681-${s}`, nom: `TEST Fiche R-1168-1 ${s}`, prixVenteHt: '80', tauxTva: '20' }), 201);
      const contrat = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Reprise ${s}`, catalogueFamille: 'prestations', catalogueId: fiche.id })] });
      const [ligne] = contrat.lignes;
      const ficheAvant = await b.prisma.cataloguePrestation.findUniqueOrThrow({ where: { id: fiche.id } });
      const avant = await colonnesEnBase(ligne.id);
      assert.deepEqual([avant.reference, avant.catalogueFamille, avant.catalogueId], [`TEST-R11681-${s}`, 'prestations', fiche.id], 'copie du catalogue');
      await b.ok(b.appeler('put', `/catalogue/prestations/${fiche.id}`, { reference: `TEST-R11681-${s}-RENOMMEE`, nom: `TEST Fiche renommée ${s}`, prixVenteHt: '99', tauxTva: '20' }));
      const ficheRenommee = await b.prisma.cataloguePrestation.findUniqueOrThrow({ where: { id: fiche.id } });
      assert.notDeepEqual(ficheRenommee, ficheAvant, 'fiche renommée après la reprise');
      await corrige(contrat.id, ligne.id, { designation: `TEST Reprise corrigée ${s}` });
      assert.deepEqual(await colonnesEnBase(ligne.id), { ...avant, designation: `TEST Reprise corrigée ${s}` }, 'référence copiée gardée, fiche non relue');
      assert.deepEqual(await b.prisma.cataloguePrestation.findUniqueOrThrow({ where: { id: fiche.id } }), ficheRenommee, 'fiche du catalogue inchangée');

      const an = Number(b.jour.slice(0, 4)) + 1;
      const devis = await b.ok(b.appeler('post', '/devis', {
        clientId: b.client.id, objet: `TEST Devis R-1168-1 ${s}`, lignes: [],
        abonnement: { periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, tauxAugmentation: '0', dateDebutPrevue: `01-01-${an}`,
          lignes: [{ designation: `TEST Abonnement signé ${s}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: '100', tauxTva: '20', unite: 'mois' }] },
      }), 201);
      await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire R-1168-1', confirme: true }), 201);
      const converti = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'ABONNEMENT', regimeConsommateur: false }), 201);
      const lignesDevis = async () => (await b.sql.query(`SELECT l."id", l."designation", l."unite", l."quantite"::text AS "quantite", l."prixUnitaireHt"::text AS "prixUnitaireHt"
        FROM "DevisLigneAbonnement" l JOIN "DevisAbonnement" a ON a."id" = l."devisAbonnementId" WHERE a."devisId" = $1 ORDER BY l."id"`, [devis.id])).rows;
      const devisAvant = await lignesDevis();
      assert.deepEqual(devisAvant.map((l) => [l.designation, l.unite]), [[`TEST Abonnement signé ${s}`, 'mois']], 'ligne du devis signé');
      await corrige(converti.id, converti.lignes[0].id, { designation: `TEST Abonnement corrigé ${s}`, unite: 'mois civil' });
      assert.deepEqual([(await colonnesEnBase(converti.lignes[0].id)).designation, (await colonnesEnBase(converti.lignes[0].id)).unite], [`TEST Abonnement corrigé ${s}`, 'mois civil'], 'ligne du contrat converti corrigée');
      assert.deepEqual(await lignesDevis(), devisAvant, 'ligne du devis signé inchangée');
    });

    // ==================================================================================================================
    // Règle 3 : déclencheur figer_ligne_contrat_recurrent, en SQL direct, dans une transaction toujours annulée (cadrage v2, point
    // 3, C2 ; migration 20270102090000_correction_texte_ligne_contrat).
    // ==================================================================================================================

    // Quatre lignes : ouverte d'un contrat actif, close d'un contrat actif, close d'un contrat terminé, ouverte d'un contrat annulé ;
    // et, pour la colonne du contrat, un autre contrat de même statut (le déclencheur lit le contrat de la nouvelle valeur).
    const lignesDuDeclencheur = async () => {
      const s = b.suffixe();
      const actif = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST SQL ouverte ${s}`, unite: 'h' }), b.ligne({ designation: `TEST SQL close ${s}`, unite: 'h' })] });
      await b.ok(b.cloturerLigne(actif.id, actif.lignes[1].id, '31-03-2025'));
      const termine = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST SQL terminé ${s}`, unite: 'h' })] });
      await b.ok(b.cloturerLigne(termine.id, termine.lignes[0].id, '31-03-2025'));
      await b.ok(b.changerStatut(termine.id, 'TERMINE'));
      const annule = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST SQL annulé ${s}`, unite: 'h' })] });
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      const autreActif = await b.creerContrat({});
      const autreTermine = await b.creerContrat({});
      await b.ok(b.changerStatut(autreTermine.id, 'TERMINE'));
      const autreAnnule = await b.creerContrat({});
      await b.ok(b.changerStatut(autreAnnule.id, 'ANNULE'));
      return {
        ouverte: { id: actif.lignes[0].id, quoi: 'ligne ouverte d’un contrat actif', message: BASE.reecrite, autre: autreActif.id },
        close: { id: actif.lignes[1].id, quoi: 'ligne close d’un contrat actif', message: BASE.close, autre: autreActif.id },
        termine: { id: termine.lignes[0].id, quoi: 'ligne close d’un contrat terminé', message: BASE.pasActif, autre: autreTermine.id },
        annule: { id: annule.lignes[0].id, quoi: 'ligne ouverte d’un contrat annulé', message: BASE.pasActif, autre: autreAnnule.id },
      };
    };
    // Colonnes autres que la désignation et l'unité, chacune avec une valeur distincte de celle de la ligne (PRESTATION, quantité 1,
    // 100 € par mois, TVA 20 %, sans prix saisi, sans référence ni catalogue, début le 01-01-2025, créée par le super
    // administrateur) ; la famille du catalogue va avec une fiche (contrainte ContratRecurrentLigne_catalogue_check, évaluée après le
    // déclencheur).
    const colonnesFigees = (autre) => [
      ['id', '"id" = $2', randomUUID()], ['contratRecurrentId', '"contratRecurrentId" = $2', autre], ['ordre', '"ordre" = $2', 97], ['nature', '"nature" = $2', 'ARTICLE'],
      ['quantite', '"quantite" = $2', '7'], ['prixUnitaireHt', '"prixUnitaireHt" = $2', '1.23'], ['periodePrix', '"periodePrix" = $2', 'AN'], ['prixPeriodeHt', '"prixPeriodeHt" = $2', '5.00'],
      ['tauxTva', '"tauxTva" = $2', '10'], ['reference', '"reference" = $2', 'TEST-REF-SQL'], ['catalogueFamille', `"catalogueFamille" = $2, "catalogueId" = '${randomUUID()}'`, 'articles'],
      ['catalogueId', '"catalogueId" = $2', randomUUID()], ['dateDebut', '"dateDebut" = $2', '2025-02-01T00:00:00.000Z'], ['dateFin', '"dateFin" = $2', '2025-06-30T00:00:00.000Z'],
      ['createdById', '"createdById" = $2', b.comptes.AD.id], ['createdAt', '"createdAt" = $2', '2020-01-01T00:00:00.000Z'],
    ];
    const essai = (texte, valeurs) => b.essaiSql([[texte, valeurs]]);
    // Mise à jour et relecture de la ligne dans une transaction annulée : l'erreur, ou le texte relu après la mise à jour.
    const essaiRelu = async (texte, valeurs, id) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query(texte, valeurs);
        const { rows } = await cx.query('SELECT "designation", "unite" FROM "ContratRecurrentLigne" WHERE "id" = $1', [id]);
        return { erreur: null, ligne: rows[0] };
      } catch (erreur) {
        return { erreur: { code: erreur.code, contrainte: erreur.constraint ?? null, message: erreur.message }, ligne: null };
      } finally {
        await cx.query('ROLLBACK').catch(() => {});
        cx.release();
      }
    };
    const refuseParDeclencheur = (erreur, message, quoi) => assert.ok(erreur?.code === 'P0001' && erreur.message === message, `${quoi} : ${JSON.stringify(erreur)}`);

    // Texte seul (désignation, unité, les deux ; unité retirée) : admis et relu sur une ligne ouverte ou close d'un contrat actif
    // et sur la ligne close d'un contrat terminé ; refusé sur un contrat annulé, au message du cadrage ; contraintes de longueur et
    // de rognage (ContratRecurrentLigne_designation_check, ContratRecurrentLigne_unite_check) appliquées à la mise à jour admise.
    // Écarte : un déclencheur trop strict (texte refusé sur une ligne close ou un contrat terminé, comme avant le lot) ; un
    // déclencheur trop large (texte admis sur un contrat annulé) ; une exception qui contournerait les contraintes ; une mise à jour
    // admise sans effet (relue).
    test('base : mise à jour du seul texte admise (ligne ouverte ou close d’un contrat actif, ligne close d’un contrat terminé), refusée sur un contrat annulé (« le contrat est annulé ; ses lignes ne se modifient plus. ») ; contraintes de longueur appliquées', async () => {
      const lignes = await lignesDuDeclencheur();
      const textes = [
        ['désignation', '"designation" = $2', ['TEST Désignation SQL'], { designation: 'TEST Désignation SQL', unite: 'h' }],
        ['unité', '"unite" = $2', ['m²'], { unite: 'm²' }],
        ['unité retirée', '"unite" = NULL', [], { unite: null }],
        ['désignation et unité', '"designation" = $2, "unite" = $3', ['TEST Désignation SQL', 'm²'], { designation: 'TEST Désignation SQL', unite: 'm²' }],
      ];
      for (const cle of ['ouverte', 'close', 'termine']) {
        const { id, quoi } = lignes[cle];
        const depart = await colonnesEnBase(id);
        for (const [texte, ensemble, valeurs, attendu] of textes) {
          const { erreur, ligne } = await essaiRelu(`UPDATE "ContratRecurrentLigne" SET ${ensemble} WHERE "id" = $1`, [id, ...valeurs], id);
          assert.equal(erreur, null, `${quoi}, ${texte} : admis (${JSON.stringify(erreur)})`);
          assert.deepEqual(ligne, { designation: depart.designation, unite: depart.unite, ...attendu }, `${quoi}, ${texte} : relu`);
        }
      }
      for (const [texte, ensemble, valeurs] of textes) {
        refuseParDeclencheur(await essai(`UPDATE "ContratRecurrentLigne" SET ${ensemble} WHERE "id" = $1`, [lignes.annule.id, ...valeurs]), BASE.annule, `${lignes.annule.quoi}, ${texte}`);
      }
      for (const [contrainte, ensemble, valeur] of [
        ['ContratRecurrentLigne_designation_check', '"designation" = $2', ''], ['ContratRecurrentLigne_designation_check', '"designation" = $2', ' TEST non rogné'],
        ['ContratRecurrentLigne_designation_check', '"designation" = $2', 'x'.repeat(501)], ['ContratRecurrentLigne_unite_check', '"unite" = $2', ''],
        ['ContratRecurrentLigne_unite_check', '"unite" = $2', ' h'], ['ContratRecurrentLigne_unite_check', '"unite" = $2', 'x'.repeat(41)],
      ]) {
        const erreur = await essai(`UPDATE "ContratRecurrentLigne" SET ${ensemble} WHERE "id" = $1`, [lignes.termine.id, valeur]);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', contrainte], `${lignes.termine.quoi}, ${contrainte} ${JSON.stringify(valeur).slice(0, 20)} : ${erreur?.message}`);
      }
    });

    // Mise à jour mixte : le texte (désignation, et unité pour le prix et la date de fin) avec chaque autre colonne, sur chacune des
    // quatre lignes ; refusée au message de la ligne (cadrage v2, point 3 : « une mise à jour mixte suit les règles d'avant »,
    // messages C2). Écarte : une exception du texte qui laisserait passer une autre colonne avec lui (texte + prix, texte + date de
    // fin, texte + quantité, etc.) ; un message d'avant le lot ; un déclencheur qui ne testerait qu'une partie des colonnes.
    test('base : mise à jour mixte (texte avec chaque autre colonne : identifiant, contrat, ordre, nature, quantité, prix, base du prix, prix de la période, TVA, référence, catalogue, dates, auteur, création) refusée sur chaque ligne, au message du cadrage', async () => {
      // Chaque colonne de la table est éprouvée : les colonnes figées et les deux colonnes du texte, sans oubli ni colonne ajoutée
      // depuis.
      const { rows: colonnes } = await b.pool.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'ContratRecurrentLigne'`);
      assert.deepEqual(colonnes.map((c) => c.column_name).sort(), [...colonnesFigees(null).map(([colonne]) => colonne), 'designation', 'unite'].sort(), 'colonnes de ContratRecurrentLigne éprouvées');
      const lignes = await lignesDuDeclencheur();
      const ecarts = [];
      for (const { id, quoi, message, autre } of Object.values(lignes)) {
        const cas = [
          ...colonnesFigees(autre).map(([colonne, ensemble, valeur]) => [`désignation + ${colonne}`, `"designation" = 'TEST Désignation mixte', ${ensemble}`, valeur]),
          ['unité + prixUnitaireHt', '"unite" = \'m²\', "prixUnitaireHt" = $2', '1.23'],
          ['unité + dateFin', '"unite" = \'m²\', "dateFin" = $2', '2025-06-30T00:00:00.000Z'],
        ];
        for (const [colonnes, ensemble, valeur] of cas) {
          const erreur = await essai(`UPDATE "ContratRecurrentLigne" SET ${ensemble} WHERE "id" = $1`, [id, valeur]);
          if (erreur?.code !== 'P0001' || erreur.message !== message) ecarts.push(`${quoi}, ${colonnes} : ${erreur ? `${erreur.code} ${erreur.message}` : 'admise'}`);
        }
      }
      assert.deepEqual(ecarts, [], 'chaque mise à jour mixte est refusée au message de sa ligne');
    });

    // Une mutation par colonne figée, seule, sur chacune des quatre lignes (la date de fin d'une ligne ouverte d'un contrat actif
    // se pose : règle d'avant, éprouvée par contrats-recurrents-lignes.test.mjs). Écarte : une colonne oubliée par le déclencheur
    // remplacé ; un message d'avant le lot sur la ligne close ou le contrat terminé.
    test('base : chaque autre colonne, seule, reste figée sur chaque ligne (ouverte ou close d’un contrat actif, close d’un contrat terminé, d’un contrat annulé), au message du cadrage', async () => {
      const lignes = await lignesDuDeclencheur();
      const ecarts = [];
      for (const [cle, { id, quoi, message, autre }] of Object.entries(lignes)) {
        for (const [colonne, ensemble, valeur] of colonnesFigees(autre)) {
          if (cle === 'ouverte' && colonne === 'dateFin') continue;
          const erreur = await essai(`UPDATE "ContratRecurrentLigne" SET ${ensemble} WHERE "id" = $1`, [id, valeur]);
          if (erreur?.code !== 'P0001' || erreur.message !== message) ecarts.push(`${quoi}, ${colonne} : ${erreur ? `${erreur.code} ${erreur.message}` : 'admise'}`);
        }
      }
      assert.deepEqual(ecarts, [], 'chaque colonne figée est refusée au message de sa ligne');
      assert.equal(await essai('UPDATE "ContratRecurrentLigne" SET "dateFin" = $2 WHERE "id" = $1', [lignes.ouverte.id, '2025-06-30T00:00:00.000Z']), null, 'témoin : la date de fin d’une ligne ouverte se pose');
    });

    // Audit des droits et de la sécurité de #1171 (T1) : les tests ci-dessus changent la famille du catalogue avec la fiche (une ligne
    // sans catalogue l'exige, contrainte ContratRecurrentLigne_catalogue_check) ; la fiche seule suffit alors à refuser, et une
    // famille oubliée par la branche du texte du déclencheur passerait inaperçue (mutant survivant). Ici, sur une ligne reprise du
    // catalogue, la famille change seule, fiche gardée, avec ou sans la désignation. Et une mise à jour sans changement reste refusée
    // sur une ligne close et sur un contrat terminé, comme avant le lot (règle d'avant intacte). Écarte : une branche du texte sans
    // la famille du catalogue ; une branche du texte qui admettrait une mise à jour sans changement.
    test('base : famille du catalogue seule (fiche gardée) figée sur une ligne reprise du catalogue, avec ou sans la désignation ; mise à jour sans changement refusée sur une ligne close et sur un contrat terminé', async () => {
      const s = b.suffixe();
      const fiche = await b.ok(b.appeler('post', '/catalogue/prestations', { reference: `TEST-AUD1171-${s}`, nom: `TEST Fiche audit 1171 ${s}`, prixVenteHt: '80', tauxTva: '20' }), 201);
      const contrat = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST Reprise audit ${s}`, catalogueFamille: 'prestations', catalogueId: fiche.id })] });
      const [ligne] = contrat.lignes;
      for (const [quoi, ensemble] of [['famille seule', `"catalogueFamille" = 'articles'`], ['désignation et famille', `"designation" = 'TEST Désignation mixte', "catalogueFamille" = 'articles'`]]) {
        refuseParDeclencheur(await essai(`UPDATE "ContratRecurrentLigne" SET ${ensemble} WHERE "id" = $1`, [ligne.id]), BASE.reecrite, `ligne reprise du catalogue, ${quoi}`);
      }
      const lignes = await lignesDuDeclencheur();
      refuseParDeclencheur(await essai('UPDATE "ContratRecurrentLigne" SET "designation" = "designation" WHERE "id" = $1', [lignes.close.id]), BASE.close, 'ligne close, mise à jour sans changement');
      refuseParDeclencheur(await essai('UPDATE "ContratRecurrentLigne" SET "designation" = "designation" WHERE "id" = $1', [lignes.termine.id]), BASE.pasActif, 'contrat terminé, mise à jour sans changement');
    });
  });
}

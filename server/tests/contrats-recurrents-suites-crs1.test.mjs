// Lot « contrats récurrents, suites », premier sous-lot CR-S1 (cadrage du 15-12-2026 ; contrôle du cadrage, B1 à B4), côté
// serveur : règles et textes sans nouvelle pièce ni nouvelle route.
//
// Réponses de Nelson du 13-12-2026 appliquées, mot pour mot (section « 5. » de sa réponse) : « Q2: a' », « Q5: C », « Rc-6: A »,
// « QN-1: A », « QN-3: recommandée » ; section « 2. » : « Q4: A » (FE-2b Q4). Lectures retenues (historique, réponses du
// 13-12-2026) et choix du code :
//  - RC-6 A : « Quantité entière seulement sur une ligne à prix mensuel. » Lecture retenue par le contrôle du cadrage (B3) : sur
//    une ligne à prix mensuel d'un contrat de MAINTENANCE seulement (la question portait sur la maintenance ; un abonnement n'a
//    pas d'écart à corriger, règle A du 05-12-2026) ; refus 400 à la création du contrat et à l'ajout d'une ligne ; contrôle de
//    l'API seul (choix par défaut, à confirmer) ;
//  - QN-1 A : « Borne à l'API : la période facturée contient celle de chaque ligne et reste dans l'échéancier ; la date de la
//    prestation reste dans la période ; refus sinon. » Bornes : jours facturés de chaque ligne (`EcheanceFacturee.debut` à
//    `.fin`) ⊆ période couverte ⊆ période de l'échéancier (`periodeDebut` à `periodeFin`) ; ordre : période inversée, hors de
//    l'échéancier, sans les jours facturés, puis les contrôles existants ; textes des refus : choix par défaut, à confirmer ;
//    avertissement gardé pour l'écart permis (« … est plus courte que celle de l'échéancier … ») ;
//  - K-1b Q5 C : « Aucun réglage nouveau : la mention de l'option pour les débits s'écrit dans les mentions légales
//    versionnées. » Option « Oui » : émission admise, copie `OUI` ; aperçu : rappel sans refus `RAPPEL_MENTION_DEBITS` (B1 du
//    contrôle du cadrage, texte de l'option C : « l'aperçu rappelle de vérifier les mentions légales quand il vaut « oui » ») ;
//    « non renseigné » toujours refusé (K-1b Q1 A) ;
//  - FE-2b Q4 A : « L'unité d'une ligne d'échéance de contrat récurrent vaut « période » dès la création. » ; son code (BT-130)
//    se tire de la correspondance des unités saisie à l'installation (vide à l'installation, FE-2) : rien n'est inventé ; le
//    signal d'une unité sans code s'applique ;
//  - K-1b Q2 a' : texte (a') de l'avis de l'expert-comptable sur #821, valeur par défaut du paramètre (migration qui ne change
//    que la valeur par défaut de la colonne).
// QN-3 (aide de l'écran Société) est éprouvé par le parcours client/tests/e2e/identite-fiscale-societe.spec.ts.
//
// Montants : aucun calcul ne change dans ce lot. Les seuls attendus en euros sont des prix annuels imprimés dans la mention
// (a'), choisis au demi-centime (lecture écartée écrite à côté). Le code d'unité « C62 » posé pour « période » est une valeur
// d'essai de la liste officielle, et non une recommandation : la correspondance reste à saisir par la société.
//
// Chaque refus est prouvé sans aucune écriture (empreinte de toute la base). Fichier propre au lot, avec sa base jetable (copie
// du modèle migré, aides/base-modele.mjs, par le banc d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré :
// un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import {
  ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, MENTION_REGULARISATION_DEFAUT, RAPPEL_MENTION_DEBITS, REFUS, UNITE_LIGNE_ECHEANCE,
  aplatir, banc, fr, lendemain,
} from './aides/facture-echeance.mjs';
import { COPIES_NULLES, outilsFe2b } from './aides/lignes-tva-zero.mjs';
import { avecOptionsCycleDeVie } from './aides/options-cycle-de-vie.mjs';

const TITRE = 'Lot CR-S1 : contrats récurrents, suites — quantité entière (RC-6), bornes de la période (QN-1), option pour les débits « Oui » (Q5 C), unité « période » (FE-2b Q4 A), mention (a’) (Q2)';

// Messages exacts (apostrophe typographique), relevés dans le code du lot (contratsRecurrents/lignes.ts).
const REFUS_QUANTITE_ENTIERE = 'La quantité d’une ligne de maintenance à prix mensuel doit être un nombre entier.';
const REFUS_FIGES = 'Le client, le type et la date de début d’un contrat récurrent sont figés : annulez-le et créez-en un nouveau.';

const ABO = (periodicite, extra = {}) => ({ type: 'ABONNEMENT', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise: null, ...extra });
const MAINT = (periodicite, extra = {}) => ({ type: 'MAINTENANCE', periodiciteFacturationMois: periodicite, terme: 'A_ECHOIR', tauxRemise: null, ...extra });

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('crs1');
    const o = outilsFe2b(b);
    const annee = () => Number(b.jour.slice(0, 4));
    const ligne = (extra = {}) => b.ligne(extra);
    const an = (extra = {}) => b.ligne({ periodePrix: 'AN', ...extra });
    const quantiteEnBase = async (ligneId) => (await b.sql.query('SELECT "quantite"::text AS q, "periodePrix" AS p FROM "ContratRecurrentLigne" WHERE "id" = $1', [ligneId])).rows[0];
    // Lot K-3a-1 : options du cycle de vie complétées (aides/options-cycle-de-vie.mjs).
    const creationBrute = (corps, auth = b.par('SA')) => b.appeler('post', '/contrats-recurrents', avecOptionsCycleDeVie({
      clientId: b.client.id, libelle: `TEST Contrat CR-S1 ${b.suffixe()}`, dateDebut: '01-01-2025', dureeEngagementMois: null, ...corps,
    }), auth);
    const mc = () => import('../dist/src/domaines/factures/modeleCanonique.js');
    const signalDe = async (factureId, auth = b.par('SA')) => (await b.ok(b.appeler('get', '/factures', undefined, auth))).find((f) => f.id === factureId)?.signalFactureElectronique;

    // ==================================================================================================================
    // RC-6 A : quantité entière sur une ligne de maintenance à prix mensuel.
    // ==================================================================================================================

    // Création du contrat avec ses lignes (règle d'une ligne qui dépend de son contrat). Refusées en 400 au message exact, sans rien
    // écrire, ni contrat ni ligne ni journal : 2,5 et 0,001 et 2,001 sur une ligne à prix mensuel d'une maintenance, seule ou après
    // une ligne valide à prix annuel (la création est une seule transaction), et sur une ligne reprise du catalogue. Admises : 2 et
    // « 2,000 » (entiers) à prix mensuel, 2,5 à prix annuel sur la même maintenance, 1,5 à prix mensuel sur un abonnement (lecture
    // B3 : la règle ne vise pas l'abonnement). Écarte : un refus absent ; un refus étendu au prix annuel ou à l'abonnement (lecture
    // « toute ligne à prix mensuel » du cadrage, non retenue) ; un contrôle sur le texte saisi (« 2,000 » refusé pour sa virgule) ;
    // une tolérance au centième (2,001 admis) ; une ligne valide écrite avant le refus de la suivante.
    test('RC-6 A, création : quantité non entière refusée 400 sur une ligne de maintenance à prix mensuel, sans rien écrire ; entière, prix annuel et abonnement admis', async () => {
      const fiche = await b.ok(b.appeler('post', '/catalogue/prestations', { reference: `TEST-CRS1-${b.suffixe()}`, nom: `TEST Visite CR-S1 ${b.suffixe()}`, prixVenteHt: '45', tauxTva: '20' }), 201);
      for (const [quoi, lignes] of [
        ['2,5 à prix mensuel', [ligne({ quantite: '2,5' })]],
        ['0,001 à prix mensuel', [ligne({ quantite: '0,001' })]],
        ['2,001 à prix mensuel (nombre)', [ligne({ quantite: 2.001 })]],
        ['ligne annuelle valide puis 2,5 à prix mensuel', [an({ quantite: '2,5', prixUnitaireHt: '400' }), ligne({ quantite: '2,5' })]],
        ['ligne reprise du catalogue, 1,5 à prix mensuel', [ligne({ quantite: '1,5', prixUnitaireHt: '45', catalogueFamille: 'prestations', catalogueId: fiche.id })]],
      ]) {
        await b.refuse(() => creationBrute({ ...MAINT(1), lignes }), 400, REFUS_QUANTITE_ENTIERE, `création, maintenance mensuelle : ${quoi}`);
        await b.refuse(() => creationBrute({ ...MAINT(3), lignes }), 400, REFUS_QUANTITE_ENTIERE, `création, maintenance trimestrielle : ${quoi}`);
      }
      const maintenance = await b.ok(creationBrute({ ...MAINT(1), lignes: [ligne({ quantite: '2' }), ligne({ quantite: '2,000' }), an({ quantite: '2,5', prixUnitaireHt: '400' })] }), 201);
      assert.deepEqual(await Promise.all(maintenance.lignes.map((l) => quantiteEnBase(l.id))), [{ q: '2.000', p: 'MOIS' }, { q: '2.000', p: 'MOIS' }, { q: '2.500', p: 'AN' }], 'maintenance : entiers à prix mensuel et 2,5 à prix annuel, tels que saisis');
      const abonnement = await b.ok(creationBrute({ ...ABO(1), lignes: [ligne({ quantite: '1,5' })] }), 201);
      assert.deepEqual(await quantiteEnBase(abonnement.lignes[0].id), { q: '1.500', p: 'MOIS' }, 'abonnement : 1,5 à prix mensuel admis');
      // Le type d'un contrat est figé : un abonnement à quantité décimale ne devient pas une maintenance (aucun contournement).
      await b.refuse(() => b.modifierContrat(abonnement.id, { type: 'MAINTENANCE' }), 400, REFUS_FIGES, 'abonnement passé en maintenance');
    });

    // Ajout d'une ligne à un contrat existant, par chaque compte qui gère le registre (administration et assistante technique) :
    // même refus 400 au message exact, sans écriture ; les sept autres types reçoivent 403 avant toute lecture de la ligne ; sans
    // session ou par une clé d'intégration, 401. Puis admis : 2 à prix mensuel, 2,5 à prix annuel, et 1,5 sur un abonnement.
    // Écarte : un refus réservé à la création ; un refus qui dépendrait du compte ; une clé d'intégration qui passerait.
    test('RC-6 A, ajout d’une ligne : 2,5 à prix mensuel refusé 400 par chaque compte admis, sans écriture (403 aux autres, 401 sans session ou par une clé) ; entier, prix annuel et abonnement admis', async () => {
      const maintenance = await b.creerContrat({ ...MAINT(3) });
      for (const code of [...ADMINISTRATION, ...ASSISTANTES]) {
        await b.refuse(() => b.ajouterLigne(maintenance.id, ligne({ quantite: '2,5' }), b.par(code)), 400, REFUS_QUANTITE_ENTIERE, `${code} : ajout de 2,5 à prix mensuel`);
      }
      for (const code of AUTRES_TYPES) await b.refuse(() => b.ajouterLigne(maintenance.id, ligne({ quantite: '2,5' }), b.par(code)), 403, REFUS.garde, `${code} : garde du registre`);
      await b.refuse(() => b.ajouterLigne(maintenance.id, ligne({ quantite: '2,5' }), null), 401, REFUS.authentification, 'sans session');
      const cle = await o.cleIntegration();
      await b.refuse(() => b.ajouterLigne(maintenance.id, ligne({ quantite: '2,5' }), b.entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      const entiere = await b.ok(b.ajouterLigne(maintenance.id, ligne({ quantite: '2' }), b.par('AT')), 201);
      const annuelle = await b.ok(b.ajouterLigne(maintenance.id, an({ quantite: '2,5', prixUnitaireHt: '400' }), b.par('DIR')), 201);
      assert.deepEqual([await quantiteEnBase(entiere.id), await quantiteEnBase(annuelle.id)], [{ q: '2.000', p: 'MOIS' }, { q: '2.500', p: 'AN' }]);
      const abonnement = await b.creerContrat({ ...ABO(1) });
      const decimale = await b.ok(b.ajouterLigne(abonnement.id, ligne({ quantite: '1,5' }), b.par('AD')), 201);
      assert.deepEqual(await quantiteEnBase(decimale.id), { q: '1.500', p: 'MOIS' }, 'abonnement : 1,5 à prix mensuel admis à l’ajout');
    });

    // RC-6 A sur chaque périodicité et chaque terme d'une maintenance (audit des montants de #918) : la réponse de Nelson
    // (« Rc-6: A », « n'accepter qu'un entier ») vise toute ligne de maintenance à prix mensuel, sans condition de périodicité
    // ni de terme. Refus 400 au message exact, sans rien écrire, de 2,5 à prix mensuel, à la création du contrat et à l'ajout
    // d'une ligne, facturé au mois, au trimestre, au semestre et à l'année, à échoir et à terme échu ; 2 admis sur les mêmes
    // contrats. Écarte : un refus limité aux périodicités où l'exemple de la question montre un écart (2,5 × 33,33 € : 999,96 €
    // au mois et 999,92 € au trimestre pour 999,90 €, aucun écart au semestre ni à l'année), ou à celles que la régularisation
    // de fin d'année couvre (périodicité < 12, echeancier.ts) ; un refus limité au terme à échoir.
    test('RC-6 A : quantité non entière refusée 400 sur une ligne de maintenance à prix mensuel quelles que soient la périodicité (1, 3, 6, 12 mois) et le terme, à la création et à l’ajout, sans rien écrire ; entière admise', async () => {
      for (const periodicite of [1, 3, 6, 12]) {
        for (const terme of ['A_ECHOIR', 'ECHU']) {
          const quoi = `maintenance facturée tous les ${periodicite} mois, ${terme}`;
          await b.refuse(() => creationBrute({ ...MAINT(periodicite, { terme }), lignes: [ligne({ quantite: '2,5' })] }), 400, REFUS_QUANTITE_ENTIERE, `création, ${quoi}`);
          const contrat = await b.creerContrat({ ...MAINT(periodicite, { terme }) });
          await b.refuse(() => b.ajouterLigne(contrat.id, ligne({ quantite: '2,5' })), 400, REFUS_QUANTITE_ENTIERE, `ajout, ${quoi}`);
          const admise = await b.ok(b.ajouterLigne(contrat.id, ligne({ quantite: '2' })), 201);
          assert.deepEqual(await quantiteEnBase(admise.id), { q: '2.000', p: 'MOIS' }, `ajout de 2, ${quoi}`);
        }
      }
    });

    // ==================================================================================================================
    // QN-1 A : bornes de la période couverte d'un brouillon d'échéance (PATCH /api/factures/:id/brouillon).
    // ==================================================================================================================

    // Trimestre du 01-04-2025 au 30-06-2025 d'un abonnement trimestriel (sans remise), gardé entier par une ligne qui commence le
    // 01-07-2025. Trois lignes facturées, dans cet ordre : A du 15-04 au 10-06 (dernier jour facturé), B du 05-04 au 20-05 (premier
    // jour facturé), Z du 20-04 au 15-05 (ni l'un ni l'autre). Jours facturés : du 05-04 au 10-06 ; date de la prestation préremplie
    // au 10-06. La route lit les échéances facturées sans ordre (ordre observé variable d'un brouillon à l'autre) : avec Z, une
    // borne lue sur la première échéance seule est fausse deux fois sur trois pour chaque brouillon, et les tests de QN-1 en créent
    // plusieurs.
    const brouillonTroisLignes = async (auth = b.par('SA')) => {
      const contrat = await b.creerContrat({ ...ABO(3), auth, lignes: [
        ligne({ designation: `TEST QN-1 A ${b.suffixe()}`, dateDebut: '15-04-2025' }),
        ligne({ designation: `TEST QN-1 B ${b.suffixe()}`, dateDebut: '05-04-2025' }),
        ligne({ designation: `TEST QN-1 Z ${b.suffixe()}`, dateDebut: '20-04-2025' }),
        ligne({ designation: `TEST QN-1 suite ${b.suffixe()}`, dateDebut: '01-07-2025' }),
      ] });
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, '10-06-2025', auth));
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[1].id, '20-05-2025', auth));
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[2].id, '15-05-2025', auth));
      const facture = await b.facturer(contrat.id, '2025-04-01', { auth });
      return { contrat, facture };
    };

    // Bornes, sur le brouillon de trois lignes : refus 400 au message exact, sans écriture, d'une période qui sort de l'échéancier
    // (veille du début, lendemain de la fin) ou qui ne contient pas les jours facturés de chaque ligne (lendemain du premier jour
    // facturé, veille du dernier, et les jours de la ligne A seule ou de la ligne B seule) ; admise, la période réduite exactement aux jours
    // facturés ; puis la période de l'échéancier, sans avertissement de période. Depuis le lot CR-S3 (C3, B3 du contrôle de son
    // cadrage, changement déclaré pour toute facture d'échéance), la période réduite exactement aux jours facturés des lignes
    // (du 05-04 au 10-06) n'a plus d'avertissement ; une période entre les deux (du 03-04 au 10-06, puis du 05-04 au 20-06) garde
    // l'avertissement « est plus courte » au texte exact et au journal. Écarte : une borne absente ; une borne stricte décalée d'un
    // jour (« >= » pour « > ») ; les jours facturés d'une seule ligne (A seule, du 15-04 au 10-06 : le 06-04 serait admis ; B seule,
    // du 05-04 au 20-05 : la fin au 20-05 serait admise ; la première échéance lue, quelle qu'elle soit, sur cinq brouillons) ; un
    // avertissement de période donné pour la période de l'échéancier ou pour celle des jours facturés ; un avertissement retiré
    // pour toute période qui touche un des jours facturés (un seul côté comparé) ; l'ancien texte « s'écarte de celle de
    // l'échéancier ».
    test('QN-1 A : période hors de l’échéancier ou sans les jours facturés de chaque ligne refusée 400, sans écriture ; réduite exactement aux jours facturés, admise sans avertissement (CR-S3) ; entre les deux, admise avec l’avertissement « plus courte »', async () => {
      const { facture } = await brouillonTroisLignes();
      const avant = await b.facture(facture.id);
      assert.deepEqual([avant.periodeDebut, avant.periodeFin, avant.datePrestation], ['2025-04-01', '2025-06-30', '2025-06-10'], 'brouillon prérempli');
      const horsEcheancier = REFUS.periodeHorsEcheancier('01-04-2025', '30-06-2025');
      const sansLignes = REFUS.periodeSansLignes('05-04-2025', '10-06-2025');
      for (const [corps, message, quoi] of [
        [{ periodeDebut: '31-03-2025' }, horsEcheancier, 'début la veille de l’échéancier'],
        [{ periodeFin: '01-07-2025' }, horsEcheancier, 'fin le lendemain de l’échéancier'],
        [{ periodeDebut: '31-03-2025', periodeFin: '01-07-2025' }, horsEcheancier, 'période plus longue que l’échéancier des deux côtés'],
        [{ periodeDebut: '06-04-2025' }, sansLignes, 'début le lendemain du premier jour facturé (ligne B)'],
        [{ periodeFin: '09-06-2025' }, sansLignes, 'fin la veille du dernier jour facturé (ligne A)'],
        [{ periodeDebut: '15-04-2025', periodeFin: '10-06-2025' }, sansLignes, 'jours de la ligne A seule'],
        [{ periodeDebut: '05-04-2025', periodeFin: '20-05-2025' }, sansLignes, 'jours de la ligne B seule'],
      ]) await b.refuse(() => b.modifierBrouillon(facture.id, corps), 400, message, quoi);
      const res = await b.ok(b.modifierBrouillon(facture.id, { periodeDebut: '05-04-2025', periodeFin: '10-06-2025' }));
      assert.deepEqual(res.avertissements, [], 'période des jours facturés exactement : aucun avertissement (CR-S3, C3 ; la date de la prestation reste le dernier jour couvert)');
      const apres = await b.facture(facture.id);
      assert.deepEqual([apres.periodeDebut, apres.periodeFin, apres.datePrestation, apres.totalHt], ['2025-04-05', '2025-06-10', '2025-06-10', avant.totalHt], 'période réduite enregistrée, montant inchangé');
      const journalExact = (await b.journalEnBase(facture.id)).filter((j) => j.action === 'MODIFICATION_BROUILLON_ECHEANCE');
      assert.equal(journalExact.length, 1);
      assert.doesNotMatch(journalExact[0].detail, /plus courte/, `aucun avertissement au journal : ${journalExact[0].detail}`);
      const ecartDe = (debutFr, finFr) => ({ code: 'PERIODE_ECART_ECHEANCIER', message: `La période couverte (du ${debutFr} au ${finFr}) est plus courte que celle de l’échéancier (du 01-04-2025 au 30-06-2025).` });
      const ecart = ecartDe('03-04-2025', '10-06-2025');
      const entre = await b.ok(b.modifierBrouillon(facture.id, { periodeDebut: '03-04-2025' }));
      assert.deepEqual(entre.avertissements, [ecart], 'début entre l’échéancier et les jours facturés : un seul avertissement, au texte exact');
      const journal = (await b.journalEnBase(facture.id)).filter((j) => j.action === 'MODIFICATION_BROUILLON_ECHEANCE');
      assert.equal(journal.length, 2);
      assert.ok(journal[1].detail.includes(ecart.message), `avertissement au journal : ${journal[1].detail}`);
      const finEntre = await b.ok(b.modifierBrouillon(facture.id, { periodeDebut: '05-04-2025', periodeFin: '20-06-2025', datePrestation: '10-06-2025' }));
      assert.deepEqual(finEntre.avertissements, [ecartDe('05-04-2025', '20-06-2025')], 'fin entre les jours facturés et l’échéancier : l’avertissement reste (début sur le premier jour facturé)');
      const retour = await b.ok(b.modifierBrouillon(facture.id, { periodeDebut: '01-04-2025', periodeFin: '30-06-2025' }));
      assert.ok(!(retour.avertissements ?? []).some((a) => a.code === 'PERIODE_ECART_ECHEANCIER'), `période de l’échéancier : aucun avertissement de période (${JSON.stringify(retour.avertissements)})`);
      // Bornes des jours facturés rejouées sur quatre autres brouillons (ordre de lecture des échéances variable, voir plus haut).
      for (let i = 1; i <= 4; i += 1) {
        const { facture: autre } = await brouillonTroisLignes();
        await b.refuse(() => b.modifierBrouillon(autre.id, { periodeDebut: '06-04-2025' }), 400, sansLignes, `brouillon ${i} : début le lendemain du premier jour facturé`);
        await b.refuse(() => b.modifierBrouillon(autre.id, { periodeFin: '09-06-2025' }), 400, sansLignes, `brouillon ${i} : fin la veille du dernier jour facturé`);
        await b.ok(b.modifierBrouillon(autre.id, { periodeDebut: '05-04-2025', periodeFin: '10-06-2025' }));
      }
    });

    // Ordre des refus (consigne du lot : période inversée, hors de l'échéancier, sans les jours facturés, puis les contrôles
    // existants) : chaque corps viole deux règles, le premier refus de la liste répond. Puis une période admise ne court-circuite
    // pas les contrôles existants (date de la facture future, toujours refusée). Écarte un ordre inversé (la borne des lignes
    // avant celle de l'échéancier, ou après la date de la prestation), et un refus de période qui masquerait les autres.
    test('QN-1 A, ordre des refus : période inversée, puis hors de l’échéancier, puis sans les jours facturés, puis les contrôles existants', async () => {
      const { facture } = await brouillonTroisLignes();
      const demain = fr(lendemain(b.jour));
      const horsEcheancier = REFUS.periodeHorsEcheancier('01-04-2025', '30-06-2025');
      const sansLignes = REFUS.periodeSansLignes('05-04-2025', '10-06-2025');
      for (const [corps, message, quoi] of [
        [{ periodeDebut: '01-07-2025', periodeFin: '31-03-2025' }, REFUS.periodeInversee, 'inversée et hors de l’échéancier'],
        [{ periodeDebut: '31-03-2025', periodeFin: '09-06-2025' }, horsEcheancier, 'hors de l’échéancier et sans les jours facturés'],
        [{ periodeDebut: '06-04-2025', dateEmission: demain, dateEcheance: demain }, sansLignes, 'sans les jours facturés et date de la facture future'],
        [{ periodeFin: '09-06-2025', dateEmission: '31-03-2025', dateEcheance: '31-03-2025' }, sansLignes, 'sans les jours facturés et date avant la date prévue'],
        [{ periodeFin: '09-06-2025', datePrestation: '30-06-2025' }, sansLignes, 'sans les jours facturés et date de la prestation hors période'],
        [{ periodeDebut: '05-04-2025', periodeFin: '10-06-2025', dateEmission: demain, dateEcheance: demain }, REFUS.dateFuture, 'période admise, date de la facture future'],
        [{ periodeDebut: '05-04-2025', periodeFin: '10-06-2025', datePrestation: '11-06-2025' }, REFUS.datePrestationHorsPeriode('05-04-2025', '10-06-2025'), 'période admise, date de la prestation le lendemain'],
      ]) await b.refuse(() => b.modifierBrouillon(facture.id, corps), 400, message, quoi);
    });

    // Période de l'échéancier tronquée (toutes les lignes closes avant la fin du trimestre, aucune suite) : l'échéancier s'arrête au
    // 20-05-2025, dernier jour facturé, et la borne est cette fin-là, et non la fin du trimestre civil (30-06). Abonnement mensuel
    // d'une ligne entière : aucune période autre que celle de l'échéancier n'est admise. Écarte une borne lue sur le bloc civil ou
    // sur la fin théorique du trimestre ; un écart admis quand une ligne couvre toute la période.
    test('QN-1 A : borne sur la période de l’échéancier telle qu’elle est rendue (tronquée au dernier jour facturé) ; période d’une ligne entière non raccourcie', async () => {
      const tronque = await b.creerContrat({ ...ABO(3), lignes: [ligne({ designation: `TEST QN-1 tronqué ${b.suffixe()}` })] });
      await b.ok(b.cloturerLigne(tronque.id, tronque.lignes[0].id, '20-05-2025'));
      const ft = await b.facturer(tronque.id, '2025-04-01');
      assert.deepEqual([(await b.facture(ft.id)).periodeFin, (await b.echeancesDeFacture(ft.id))[0].periodeFin], ['2025-05-20', '2025-05-20'], 'période tronquée au dernier jour facturé');
      await b.refuse(() => b.modifierBrouillon(ft.id, { periodeFin: '30-06-2025' }), 400, REFUS.periodeHorsEcheancier('01-04-2025', '20-05-2025'), 'fin du trimestre civil au-delà de l’échéancier tronqué');
      await b.refuse(() => b.modifierBrouillon(ft.id, { periodeFin: '21-05-2025' }), 400, REFUS.periodeHorsEcheancier('01-04-2025', '20-05-2025'), 'lendemain de l’échéancier tronqué');
      const mensuel = await b.creerContrat({ ...ABO(1), lignes: [ligne({ designation: `TEST QN-1 mensuel ${b.suffixe()}` })] });
      const fm = await b.facturer(mensuel.id, '2025-04-01');
      for (const [corps, quoi] of [[{ periodeDebut: '02-04-2025' }, 'début le 02-04'], [{ periodeFin: '29-04-2025' }, 'fin le 29-04']]) {
        await b.refuse(() => b.modifierBrouillon(fm.id, corps), 400, REFUS.periodeSansLignes('01-04-2025', '30-04-2025'), `ligne entière : ${quoi}`);
      }
    });

    // Droits : le brouillon d'une assistante technique, modifié par l'autre assistante (périmètre du poste) et par l'administration,
    // reçoit les mêmes refus ; une clé d'intégration et l'absence de session reçoivent 401, les autres types 403, sans écriture. Le
    // brouillon raccourci aux jours facturés s'émet ; le PDF imprime la période couverte réduite. Écarte un contrôle réservé à un
    // type de compte, et un brouillon raccourci que l'émission refuserait (QN-1 : rien de nouveau à l'émission).
    test('QN-1 A, droits : mêmes refus pour l’assistante technique et l’administration ; 401 sans session ou par une clé, 403 aux autres types ; brouillon raccourci émis, période réduite imprimée', async () => {
      const { facture } = await brouillonTroisLignes(b.par('AT'));
      const sansLignes = REFUS.periodeSansLignes('05-04-2025', '10-06-2025');
      for (const code of ['AT2', 'AD-COM', 'DIR']) await b.refuse(() => b.modifierBrouillon(facture.id, { periodeFin: '09-06-2025' }, b.par(code)), 400, sansLignes, `${code} : fin la veille du dernier jour facturé`);
      for (const code of AUTRES_TYPES) {
        const res = await b.refuse(() => b.modifierBrouillon(facture.id, { periodeFin: '09-06-2025' }, b.par(code)), 403, undefined, `${code} : refusé avant toute borne`);
        assert.notEqual(res.body.error, sansLignes, `${code} : la garde répond, et non la borne`);
      }
      await b.refuse(() => b.modifierBrouillon(facture.id, { periodeFin: '09-06-2025' }, null), 401, REFUS.authentification, 'sans session');
      const cle = await o.cleIntegration();
      await b.refuse(() => b.modifierBrouillon(facture.id, { periodeFin: '09-06-2025' }, b.entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      await b.ok(b.modifierBrouillon(facture.id, { periodeDebut: '05-04-2025', periodeFin: '10-06-2025' }, b.par('AT2')));
      await b.emise(facture.id, b.par('AT'));
      const texte = await b.pdf(facture.id);
      assert.ok(texte.includes(aplatir('Période couverte : du 05-04-2025 au 10-06-2025')), `PDF : période réduite absente de ${texte}`);
    });

    // ==================================================================================================================
    // K-1b Q5 C : option pour les débits « Oui ».
    // ==================================================================================================================

    // Aperçu (lecture sans écriture), lu par l'administration et l'assistante technique : « Oui » → le seul rappel
    // RAPPEL_MENTION_DEBITS, au texte exact (et non plus l'alerte OPTION_DEBITS_OUI, qui annonçait un refus) ; « Non » → aucune
    // alerte ; non renseigné → l'alerte OPTION_DEBITS_NON_RENSEIGNEE au texte du refus, inchangé. Écarte : un rappel manquant sous
    // « Oui » (B1 du contrôle du cadrage) ; l'ancienne alerte de refus ; un rappel affiché sous « Non ».
    test('Q5 C, aperçu : « Oui » porte le seul rappel RAPPEL_MENTION_DEBITS ; « Non » aucune alerte ; non renseigné l’alerte de refus inchangée ; même aperçu pour l’assistante technique', async () => {
      const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne({ designation: `TEST Q5 aperçu ${b.suffixe()}` })] });
      try {
        for (const [reglage, attendu] of [
          [true, [{ code: 'RAPPEL_MENTION_DEBITS', message: RAPPEL_MENTION_DEBITS }]],
          [false, []],
          [null, [{ code: 'OPTION_DEBITS_NON_RENSEIGNEE', message: REFUS.debitsNonRenseigne }]],
        ]) {
          await b.reglerDebits(reglage);
          for (const code of ['SA', 'AD', 'AT']) {
            const apercu = await b.sansEcriture(() => b.apercu(contrat.id, '2025-04-01', b.par(code)), 200, `aperçu, réglage ${reglage}, ${code}`);
            assert.deepEqual(apercu.alertes, attendu, `réglage ${reglage}, ${code} : alertes de l’aperçu`);
          }
        }
      } finally {
        await b.reglerDebits(false);
      }
    });

    // Émission sous « Oui » par l'assistante technique (périmètre du poste) : 200, numéro, copie `OUI` ; modèle canonique de la
    // pièce émise : exigibilité d'après les débits posée (BT-8, EX-15 : catégorie S), aucune donnée BT-8 manquante. Copie figée :
    // réglage repassé à « Non » puis vidé, la facture, son PDF et son modèle ne changent pas ; son avoir total recopie `OUI`
    // (FE-2a-2) sous un réglage « Non ». Témoin « Non » : copie `NON`, exigibilité non posée. Écarte : « Oui » refusé de
    // nouveau ; « Oui » copié `NON` ; une copie relue au réglage du jour (facture ou avoir) ; un modèle sans l'exigibilité.
    test('Q5 C, émission : « Oui » émis par l’assistante technique, copié OUI et figé, exigibilité d’après les débits au modèle canonique, avoir qui recopie OUI ; témoin « Non »', async () => {
      const { lireModeleCanonique, donneesObligatoiresManquantes } = await mc();
      const contratOui = await b.creerContrat({ ...ABO(1), auth: b.par('AT'), lignes: [ligne({ designation: `TEST Q5 oui ${b.suffixe()}` })] });
      const contratNon = await b.creerContrat({ ...ABO(1), lignes: [ligne({ designation: `TEST Q5 non ${b.suffixe()}` })] });
      const factureOui = await b.facturer(contratOui.id, '2025-04-01', { auth: b.par('AT') });
      const factureNon = await b.facturer(contratNon.id, '2025-04-01');
      try {
        await b.reglerDebits(true);
        const sequence = await b.sequence(annee());
        const emise = await b.emise(factureOui.id, b.par('AT2'));
        assert.equal(emise.statut, 'EMISE');
        const f = await b.facture(factureOui.id);
        assert.deepEqual([f.statut, f.optionDebitsEmission, Boolean(f.numero)], ['EMISE', 'OUI', true], 'émise, copie OUI, numérotée');
        assert.equal(await b.sequence(annee()), sequence + 1, 'un numéro consommé');
        const modele = await lireModeleCanonique(b.prisma, factureOui.id);
        assert.equal(modele.exigibiliteDebits, true, 'BT-8 : exigibilité d’après les débits posée');
        assert.ok(!donneesObligatoiresManquantes(modele).some((m) => m.bt === 'BT-8'), 'aucune donnée BT-8 manquante');
        const pdf = await b.pdf(factureOui.id);
        await b.reglerDebits(false);
        await b.emise(factureNon.id);
        assert.equal((await b.facture(factureNon.id)).optionDebitsEmission, 'NON', 'témoin : copie NON');
        assert.equal((await lireModeleCanonique(b.prisma, factureNon.id)).exigibiliteDebits, false, 'témoin : exigibilité non posée');
        assert.equal((await b.facture(factureOui.id)).optionDebitsEmission, 'OUI', 'copie figée, réglage repassé à « Non »');
        assert.equal(await b.pdf(factureOui.id), pdf, 'PDF inchangé, réglage repassé à « Non »');
        await b.reglerDebits(null);
        assert.equal((await b.facture(factureOui.id)).optionDebitsEmission, 'OUI', 'copie figée, réglage vidé');
        assert.equal((await lireModeleCanonique(b.prisma, factureOui.id)).exigibiliteDebits, true, 'modèle figé, réglage vidé');
        await b.reglerDebits(false);
        const { avoir } = await b.ok(b.avoirTotal(factureOui.id));
        assert.equal((await b.facture(avoir.id)).optionDebitsEmission, 'OUI', 'avoir total : option de la facture d’origine recopiée, sous un réglage « Non »');
      } finally {
        await b.reglerDebits(false);
      }
    });

    // ==================================================================================================================
    // FE-2b Q4 A : unité « période » de la ligne d'une facture d'échéance.
    // ==================================================================================================================

    // Création du brouillon, par l'administration et par l'assistante technique : chaque ligne naît avec l'unité « période », quelle
    // que soit l'unité de la ligne du contrat (« licences » avec une quantité de 3, ou aucune), sans cas ni copie ; le registre des
    // échéances garde l'unité du contrat, et la désignation sa quantité et son unité. L'unité se modifie sur le brouillon (PATCH
    // d'une ligne, journal avant → après) ; à l'émission, chaque ligne garde l'unité du brouillon. Sans correspondance pour
    // « période » (vide à l'installation), le brouillon porte le signal du code d'unité (BT-130) et la pièce émise a la donnée
    // manquante ; le PDF imprime « 1 période ». Écarte : l'unité nulle (option B) ; l'unité du contrat copiée avec une quantité de
    // 1 ; une unité forcée qui ne se modifie plus ; un code d'unité inventé.
    test('FE-2b Q4 A : chaque ligne d’échéance naît avec l’unité « période » (registre : unité du contrat), modifiable sur le brouillon ; sans correspondance, signal BT-130 et code absent à l’émission ; PDF « 1 période »', async () => {
      const { lireModeleCanonique, donneesObligatoiresManquantes } = await mc();
      for (const code of ['SA', 'AT']) {
        const contrat = await b.creerContrat({ ...ABO(1), auth: b.par(code), lignes: [
          ligne({ designation: `TEST Q4 Lic ${b.suffixe()}`, quantite: '3', unite: 'licences' }), ligne({ designation: `TEST Q4 Sans ${b.suffixe()}` }),
        ] });
        const facture = await b.facturer(contrat.id, '2025-04-01', { auth: b.par(code) });
        const lignes = await o.lignes(facture.id);
        assert.deepEqual(lignes.map((l) => [l.unite, l.casTvaZeroId, o.copies(l), l.quantite]), [[UNITE_LIGNE_ECHEANCE, null, COPIES_NULLES, '1.000'], [UNITE_LIGNE_ECHEANCE, null, COPIES_NULLES, '1.000']], `${code} : unité « période », sans cas ni copie`);
        assert.match(lignes[0].designation, /\(3 licences\)/, `${code} : quantité et unité du contrat dans la désignation`);
        assert.deepEqual((await b.echeancesDeFacture(facture.id)).map((e) => [e.quantite, e.unite]).sort(), [['1.000', null], ['3.000', 'licences']], `${code} : le registre garde l’unité du contrat`);
        if (code !== 'SA') continue;
        assert.ok((await signalDe(facture.id))?.includes('code d’unité des lignes 1 et 2 (BT-130)'), `signal BT-130 du brouillon : ${await signalDe(facture.id)}`);
        await b.ok(o.patch(facture.id, lignes[0].id, { unite: 'forfait', casTvaZeroId: null }));
        const detail = (await b.journalEnBase(facture.id)).find((j) => j.action === 'MODIFICATION_BROUILLON_LIGNE')?.detail ?? '';
        assert.ok(aplatir(detail).includes('unité « période » → « forfait »'), `journal de la ligne : ${detail}`);
        await b.emise(facture.id);
        const emises = await o.lignes(facture.id);
        assert.deepEqual(emises.map((l) => [l.unite, l.uniteCode]), [['forfait', null], [UNITE_LIGNE_ECHEANCE, null]], 'émise : unités du brouillon, aucun code sans correspondance');
        const manque = donneesObligatoiresManquantes(await lireModeleCanonique(b.prisma, facture.id)).find((m) => m.bt === 'BT-130');
        assert.equal(manque?.libelle, 'code d’unité des lignes 1 et 2', 'pièce émise : code d’unité manquant pour les deux lignes');
        const texte = await b.pdf(facture.id);
        assert.ok(texte.includes('1 période') && texte.includes('1 forfait'), `PDF : « 1 période » et « 1 forfait » attendus dans ${texte}`);
      }
    });

    // Code de l'unité (BT-130) tiré de la correspondance saisie par la société : une correspondance « période » → C62 (valeur
    // d'essai) posée, le brouillon n'a plus de signal BT-130, l'émission copie le code sur la ligne et le modèle canonique le
    // porte ; la correspondance changée ensuite (DAY), la pièce émise garde C62 (copie figée). La correspondance est retirée en fin
    // de test. Écarte : un code écrit dans le code (« période » sans correspondance aurait un code) ; un code lu au jour de la
    // lecture ; un signal BT-130 restant malgré la correspondance.
    test('FE-2b Q4 A : avec une correspondance pour « période », plus de signal BT-130 ; le code est copié à l’émission et reste figé', async () => {
      const { lireModeleCanonique, donneesObligatoiresManquantes } = await mc();
      const correspondance = await o.creerCorrespondance(UNITE_LIGNE_ECHEANCE, 'C62');
      try {
        const contrat = await b.creerContrat({ ...ABO(1), lignes: [ligne({ designation: `TEST Q4 code ${b.suffixe()}` })] });
        const facture = await b.facturer(contrat.id, '2025-04-01');
        assert.ok(!String(await signalDe(facture.id) ?? '').includes('BT-130'), `aucun signal BT-130 : ${await signalDe(facture.id)}`);
        await b.emise(facture.id);
        assert.deepEqual((await o.lignes(facture.id)).map((l) => [l.unite, l.uniteCode]), [[UNITE_LIGNE_ECHEANCE, 'C62']], 'code copié de la correspondance');
        const modele = await lireModeleCanonique(b.prisma, facture.id);
        assert.deepEqual([modele.lignes.map((l) => l.codeUnite), donneesObligatoiresManquantes(modele).some((m) => m.bt === 'BT-130')], [['C62'], false]);
        await b.ok(o.modifierCorrespondance(correspondance.id, UNITE_LIGNE_ECHEANCE, 'DAY'));
        assert.deepEqual((await o.lignes(facture.id)).map((l) => l.uniteCode), ['C62'], 'copie figée après la modification de la correspondance');
        assert.deepEqual((await lireModeleCanonique(b.prisma, facture.id)).lignes.map((l) => l.codeUnite), ['C62'], 'modèle figé');
      } finally {
        await o.supprimerCorrespondance(correspondance.id);
      }
    });

    // ==================================================================================================================
    // K-1b Q2 a' : texte par défaut de la mention de régularisation.
    // ==================================================================================================================

    // Base neuve (copie du modèle migré) : la valeur par défaut de la colonne, posée par la migration, est le texte (a') ; le
    // paramètre lu par l'API aussi ; la facture de décembre d'une maintenance à 1,5 × 666,67 € par an, émise, copie (a') et imprime
    // le prix annuel figé : 1,5 × 666,67 = 1 000,005 → « 1 000,01 € » (demi au-dessus). Lectures écartées par ce prix : la
    // troncature (1 000,00 €), le prix unitaire seul (666,67 €), la quantité ignorée ; par le texte : l'ancien défaut (c), et une
    // valeur par défaut posée par le client Prisma seul sans la migration (la colonne garderait (c)).
    test('Q2 a’ : base neuve, défaut de la colonne et du paramètre au texte (a’) ; facture régularisée émise : (a’) copié, prix annuel 1 000,01 € imprimé', async () => {
      const { rows: [colonne] } = await b.sql.query(`SELECT column_default FROM information_schema.columns WHERE table_name = 'Parametres' AND column_name = 'mentionRegularisation'`);
      assert.equal(colonne.column_default, `'${MENTION_REGULARISATION_DEFAUT}'::text`, 'valeur par défaut de la colonne (migration)');
      assert.equal((await b.ok(b.appeler('get', '/parametres'))).mentionRegularisation, MENTION_REGULARISATION_DEFAUT, 'paramètre lu par l’API');
      const contrat = await b.creerContrat({ ...MAINT(1), lignes: [an({ designation: `TEST Q2 ${b.suffixe()}`, quantite: '1,5', prixUnitaireHt: '666,67' })] });
      const decembre = await b.facturer(contrat.id, '2025-12-01');
      await b.emise(decembre.id);
      assert.equal((await b.facture(decembre.id)).mentionRegularisation, MENTION_REGULARISATION_DEFAUT, 'copie du texte (a’), repère compris');
      const texte = await b.pdf(decembre.id);
      const imprimee = 'Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de 1 000,01 € HT et les autres échéances de l’année.';
      assert.ok(texte.includes(aplatir(imprimee)), `PDF : « ${imprimee} » absent de ${texte}`);
      assert.doesNotMatch(texte, /prix annuel :|\{prix annuel\}/, 'ni l’ancien texte (c), ni le repère');
    });
  });
}

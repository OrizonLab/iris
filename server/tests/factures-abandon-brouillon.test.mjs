// Lot V1 de #352 : abandon de tout brouillon de facture, de toute origine, côté serveur (cadrage v2 de #352, section 2,
// commentaire 8308439769 ; avis de l'expert-comptable, commentaire 8308420663, section 6, points 1 à 8 ; contrôle de cohérence,
// commentaire 8308405554, T1 et T2).
//
// Décision appliquée, mot pour mot : réponse de Nelson du 02-01-2027 à la carte A (« Faut-il pouvoir abandonner tout brouillon
// de facture ? »), « Oui, tout brouillon, motif au journal ». Lecture retenue du repère « déjà facturée » (réponse 2 d'AT-4 du
// 09-11-2026, « Toute facture non annulée (Recommandé) », à confirmer) : un brouillon abandonné n'est pas une facture, il ne
// compte plus. Choix par défaut, à confirmer (cadrage v2) : route et gardes inchangées (gestion des contrats récurrents et des
// factures, qui couvrent les mêmes comptes), périmètre `pieceVisible` (404), journal de la facture seul, textes des refus et
// des renvois.
//
// Ce que le fichier prouve, sur PostgreSQL jetable, par l'API et en SQL direct :
//  - chaque origine s'abandonne : intervention (saisie ligne par ligne et au temps passé), affaire, contrat de maintenance, hors
//    affaire (location financée comprise), échéance de contrat récurrent (inchangée) : 200, « ABANDONNEE », numéro nul ; seuls
//    le statut et le journal changent ; entrée ABANDON_BROUILLON (acteur, origine et sa référence, motif, horodatage) ;
//  - aucun rang consommé : la facture suivante prend le rang attendu, sans trou, y compris au changement d'année (avis, point 1) ;
//  - droits : administration et assistante technique dans leur périmètre ; 404 hors périmètre ; 403 aux autres types ; 401 ;
//  - refus dans l'ordre (motif 400, introuvable 404, avoir 400, statut 409, déjà abandonné 409), chacun sans écriture ;
//  - brouillon abandonné refusé à l'émission, à la modification (en-tête, ligne), au PDF, à l'envoi, au règlement, à l'avoir
//    et à l'annulation (avis, point 2) ; aucun total ne le compte (point 6) ;
//  - temps passé : intervention libérée, nouvelle facture (201) sur les heures saisies, ancien brouillon listé abandonné
//    (point 4) ; repère « déjà facturée » faux après l'abandon, vrai avec la nouvelle facture, pour chaque origine (point 5) ;
//  - textes de renvoi à l'abandon : chronologie, origine annulée (à l'émission seulement), signe refusé par le contrôle de la
//    facture électronique, temps passé, annulation d'un brouillon ; T2 : signe « ⌀ » repris d'un devis signé (facture au temps
//    passé) refusé de nouveau après abandon et recréation (R-352-2, limite écrite) ;
//  - en SQL direct (point 3) : abandon d'une autre origine admis ; Facture_abandon_check (numéroté, scellé, avoir) ; cycle des
//    pièces (émise → ABANDONNEE, retour à BROUILLON ou EMISE) ; ligne, écriture, suppression de la pièce ou de son journal
//    refusées ; index Facture_temps_passe_unique (définition, coexistence d'un brouillon abandonné et d'un nouveau) ;
//  - concurrence de l'abandon et d'une nouvelle facture au temps passé (T2) : ordre forcé dans les deux sens, jamais 500.
//
// Montants : aucun calcul ne change dans ce lot. Les attendus en euros du temps passé prouvent que la nouvelle facture se calcule
// sur les heures saisies de l'intervention, et non depuis le brouillon abandonné ; chaque test écrit la lecture qu'il écarte.
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, REFUS, banc, fr, randomUUID } from './aides/facture-echeance.mjs';
import { outilsFe2c } from './aides/en-tete-facture.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';
import { attendreArbre, tenirVerrou } from './aides/verrous.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot V1 de #352 : abandon de tout brouillon de facture, de toute origine (carte A, « Oui, tout brouillon, motif au journal ») — journal, rangs, droits, refus, temps passé, repère, renvois, gardes en base, concurrence';

// Messages exacts (apostrophe typographique), relevés dans le code du lot (factures/abandon.ts ; textes : choix par défaut, à
// confirmer).
const ABANDON = {
  motif: 'Indiquez le motif de l’abandon du brouillon (3 à 500 caractères, sans caractère de contrôle).',
  nature: 'Un avoir ne s’abandonne pas : seul un brouillon de facture s’abandonne.',
  statut: 'Seul un brouillon s’abandonne : une facture émise s’annule par un avoir.',
  dejaAbandonne: 'Ce brouillon est déjà abandonné.',
  pieceAbandonnee: 'Ce brouillon a été abandonné : il ne se modifie plus et ne s’émet pas.',
};
const ACTION_ABANDON = 'ABANDON_BROUILLON';
// Détail de l'entrée du journal : l'origine nommée par sa référence (avis de l'expert-comptable, § 5) et le motif sans ses
// espaces de bord ; la facture d'échéance garde le détail de CR-S2.
const DETAIL = {
  intervention: (reference, motif) => `Brouillon abandonné, intervention ${reference} ; motif : ${motif}`,
  tempsPasse: (reference, motif) => `Brouillon abandonné, intervention ${reference}, au temps passé ; motif : ${motif}`,
  affaire: (nom, motif) => `Brouillon abandonné, affaire ${nom} ; motif : ${motif}`,
  contratMaintenance: (titre, motif) => `Brouillon abandonné, contrat de maintenance ${titre} ; motif : ${motif}`,
  horsAffaire: (motif) => `Brouillon abandonné, hors affaire ; motif : ${motif}`,
  location: (libelle, motif) => `Brouillon abandonné, hors affaire, location financée ${libelle} ; motif : ${motif}`,
  echeance: (libelle, debutFr, finFr, motif) => `Brouillon abandonné, contrat ${libelle}, échéance du ${debutFr} au ${finFr} ; motif : ${motif}`,
};
// Renvois à l'abandon (cadrage v2, « Textes »), et refus existants que le brouillon abandonné reçoit.
const RENVOI = {
  chronologie: (limiteFr) => `La numérotation est chronologique : la dernière facture émise porte la date du ${limiteFr}. Ce brouillon ne peut plus être numéroté : abandonnez-le, puis recréez la facture.`,
  suiteOrigineAnnulee: 'Ce brouillon ne s’émettra plus : abandonnez-le.',
  interventionAnnulee: 'Une intervention annulée ne peut pas être facturée.',
  affaireAnnulee: 'Une affaire annulée ne peut pas être facturée.',
  annulationBrouillon: 'Un brouillon n’est pas numéroté : il ne s’annule pas, il s’abandonne.',
  tempsPasseAdministration: (numeros) => `Cette intervention ou l’une de ses suites a déjà une facture (${numeros}) : la facture au temps passé est unique. Pour la refaire, annulez d’abord la facture émise par son avoir total (un brouillon s’émet ou s’abandonne d’abord) ; une facture qui a reçu un avoir partiel, ou un règlement qui n’est pas contre-passé, ne s’annule plus en totalité et se corrige par des avoirs partiels.`,
  tempsPasseAt: 'Cette intervention ou l’une de ses suites a déjà une facture : la facture au temps passé est unique. Un brouillon s’émet ou s’abandonne d’abord. Pour refaire une facture émise de votre poste, annulez-la d’abord par son avoir total ; une facture qui a reçu un avoir partiel, ou un règlement qui n’est pas contre-passé, ne s’annule plus en totalité et se corrige par des avoirs partiels. Si la facture n’apparaît pas dans votre liste, adressez-vous à l’administration.',
  // Refus du contrôle de la facture électronique (signesFacturX.ts, refusSignes, brouillon émis à la main) : la suite renvoie à
  // l'abandon sans promettre qu'une désignation reprise d'un devis signé se corrige (C1 du contrôle, R-352-2 de l'avis).
  signe: (entree) => `Contrôle de la facture électronique : émission refusée, le Factur-X n’imprimerait pas ce signe : ${entree}. Corrigez le texte là où il se saisit, puis émettez de nouveau ; sur un brouillon, la désignation d’une ligne et la raison sociale du client, copiées à sa création, ne se corrigent pas : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.`,
  index: 'Cette intervention a déjà une facture au temps passé.',
};
const REFUS_DOCUMENT = 'Le document est disponible uniquement pour une facture émise.';
const REFUS_ANNULATION = 'Seule une facture émise peut être annulée.';
const REFUS_AVOIR_PARTIEL = 'Seule une facture émise ou réglée peut recevoir un avoir partiel.';
const REFUS_REGLEMENT = 'Seule une facture émise non soldée reçoit un règlement : le brouillon abandonné ne le peut pas.';
const REFUS_ANNULATION_LOCATION = 'Cette location a une facture au financeur non annulée : retirez le lien de son brouillon (écran Factures), ou annulez par un avoir la facture émise. La location peut aussi se clôturer, une fois son site de livraison renseigné.';
// Messages des gardes en base (migration 20261215180000_abandon_brouillon_echeance, inchangés par le lot).
const BASE = {
  transition: (avant, apres) => `Transition de statut hors du cycle des pièces : ${avant} → ${apres}.`,
  ecriture: 'Brouillon abandonné : insertion d’écriture comptable interdite',
};
// Définition de l'index unique partiel de la facture au temps passé (migration 20270102200000_abandon_tout_brouillon), telle que
// PostgreSQL la rend (pg_get_indexdef).
const INDEX_TEMPS_PASSE = `CREATE UNIQUE INDEX "Facture_temps_passe_unique" ON public."Facture" USING btree ("interventionId") WHERE ("tempsPasse" AND (statut <> ALL (ARRAY['ANNULEE'::text, 'ABANDONNEE'::text])) AND (NOT ((statut = ANY (ARRAY['EMISE'::text, 'REGLEE'::text])) AND ("totalTtc" = (0)::numeric))))`;

// --- Témoin des montants du temps passé, en décimal exact (BigInt), hors de l'application ---
// Règle existante (factures/tempsPasse.ts, inchangée) : heures non archivées additionnées ; au moins le minimum figé du devis
// (15 min ici), puis toute tranche du pas commencée (15 min) ; HT de ligne = quantité × prix, au centime, moitié vers le haut ;
// TVA sur la base HT du taux, moitié vers le haut. Prix de la main d'œuvre : 57,37 € HT de l'heure (cas C de l'avis, § 7).
const PRIX_HEURE = '57.37';
// Produit centièmes d'heure × centimes : dix-millièmes d'euro ; arrondi au centime, moitié vers le haut.
const temoin = (heures, { arrondir = (p) => (p + 50n) / 100n } = {}) => {
  const centiemes = heures.reduce((s, h) => s + BigInt(Math.round(Number(h) * 100)), 0n);
  const minutes = centiemes * 60n / 100n;
  const facturees = minutes <= 15n ? 15n : 15n + ((minutes - 15n + 14n) / 15n) * 15n;
  const centiHeures = facturees * 100n / 60n;
  const prix = BigInt(Math.round(Number(PRIX_HEURE) * 100));
  const ht = arrondir(centiHeures * prix);
  const tva = (ht * 20n + 50n) / 100n;
  return { centiHeures, ht, tva, ttc: ht + tva };
};
const euros = (centimes) => `${centimes / 100n}.${String(centimes % 100n).padStart(2, '0')}`;

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('v1abandon');
    const c = outilsFe2c(b);
    const l = outilsFe2b(b);
    let mainOeuvre = null;
    let technicien = null;
    let cle = null;

    // --- Appels ---
    const abandonner = (factureId, motif, auth = b.par('SA')) => b.appeler('post', `/factures/${factureId}/abandon`, { motif }, auth);
    const abandonnerBrut = (factureId, corps, auth = b.par('SA')) => b.appeler('post', `/factures/${factureId}/abandon`, corps, auth);
    const abandonne = async (factureId, motif = `TEST V1 abandon ${b.suffixe()}`, auth = b.par('SA')) => b.ok(abandonner(factureId, motif, auth));
    const acteur = (code) => (code === 'SA' ? b.secours.id : b.comptes[code].id);
    const annee = () => Number(b.jour.slice(0, 4));
    const rang = (numero) => Number(/-(\d+)$/.exec(numero)[1]);
    const numero = (an, r) => `F${an}-${String(r).padStart(4, '0')}`;
    const liste = async (auth = b.par('SA')) => b.ok(b.appeler('get', '/factures', undefined, auth));
    const dansLaListe = async (id, auth = b.par('SA')) => (await liste(auth)).filter((f) => f.id === id);
    const repere = (origine, id, auth = b.par('SA')) => b.appeler('get', `/factures/deja-facturee?origine=${origine}&id=${id}`, undefined, auth);
    const repereVaut = async (origine, id, attendu, quoi) => {
      for (const code of ['SA', 'AT']) {
        const res = await b.sansEcriture(() => repere(origine, id, b.par(code)), 200, `${quoi}, repère lu par ${code}`);
        assert.deepEqual(res, { dejaFacturee: attendu }, `${quoi}, par ${code}`);
      }
    };
    const horodatage = async () => (await b.sql.query('SELECT clock_timestamp() AS t')).rows[0].t;
    const journalComplet = async (id) => (await b.sql.query('SELECT "action", "detail", "acteurId", "createdAt" FROM "JournalFacture" WHERE "factureId" = $1 ORDER BY "createdAt", "id"', [id])).rows;
    const sql = (texte, valeurs = []) => [texte, valeurs];
    const refusSql = async (requetes, quoi, options) => {
      const erreur = await b.essaiSql(Array.isArray(requetes[0]) ? requetes : [requetes], options);
      assert.ok(erreur, `${quoi} : l’écriture SQL directe devait être refusée`);
      return erreur;
    };
    const admisSql = async (requetes, quoi, options) => assert.equal(await b.essaiSql(Array.isArray(requetes[0]) ? requetes : [requetes], options), null, `${quoi} : témoin admis en SQL direct`);

    // --- Pièces de chaque origine (POST /api/factures ; brouillon d'échéance par le banc) ---
    const ligne = (designation, prix = 10) => ({ designation: `TEST V1 ${designation} ${b.suffixe()}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: prix, tauxTva: 20 });
    const brouillonDe = async (affaire, { auth = b.par('SA'), dateEmission = fr(b.jour), client = b.client, designation = 'prestation' } = {}) => c.brouillon({ affaire, auth, dateEmission, client, lignes: [ligne(designation)] });
    const horsAffaire = (options = {}) => brouillonDe(null, options);
    const surIntervention = async (options = {}) => {
      const intervention = await c.intervention(options.client ?? b.client, { titre: 'intervention V1' });
      return { intervention, facture: await brouillonDe({ origine: 'INTERVENTION', id: intervention.id }, options) };
    };
    const surAffaire = async (options = {}) => {
      const chantier = await c.chantier(options.client ?? b.client);
      return { chantier, facture: await brouillonDe({ origine: 'CHANTIER', id: chantier.id }, options) };
    };
    const surContrat = async (options = {}) => {
      const contrat = await c.contrat(options.client ?? b.client);
      return { contrat, facture: await brouillonDe({ origine: 'CONTRAT', id: contrat.id }, options) };
    };
    // Location financée (lot K-6d-1) : un financeur (fiche client complète), un locataire, la location, puis le brouillon hors
    // affaire au financeur lié à la location (même corps que location-facture-financeur.test.mjs).
    const surLocation = async () => {
      const financeurClient = await b.nouveauClient('V1 financeur');
      const financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: financeurClient.id }), 201);
      const locataire = await b.nouveauClient('V1 locataire');
      const location = await b.ok(b.appeler('post', '/contrats-recurrents', {
        clientId: locataire.id, type: 'LOCATION', libelle: `TEST Location V1 ${b.suffixe()}`, dateDebut: '15-01-2027', dateSignature: '20-12-2026',
        periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: financeur.id, numeroDossier: `TEST-V1-${b.suffixe()}`, loyerHt: '1234,56',
      }), 201);
      const facture = await b.ok(b.appeler('post', '/factures', {
        clientId: financeurClient.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST V1 vente du matériel au financeur',
        lignes: [{ designation: `TEST V1 matériel loué ${b.suffixe()}`, nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 1000, tauxTva: 20 }], locationFinanceeId: location.id,
      }), 201);
      return { location, facture };
    };
    const changerStatutContrat = (id, statut, auth = b.par('SA')) => b.appeler('patch', `/contrats-recurrents/${id}/statut`, { statut, motif: `TEST V1 passage à ${statut}` }, auth);

    // --- Temps passé : devis au temps passé signé et converti, heures du technicien, intervention terminée ---
    const saisirHeures = (interventionId, heures) => b.ok(b.appeler('post', `/interventions/${interventionId}/couts/heures`, { date: fr(b.jour), nbrHeures: Number(heures) }, technicien.auth), 201);
    const terminer = async (interventionId) => {
      await b.ok(b.appeler('patch', `/interventions/${interventionId}/statut`, { statut: 'PLANIFIEE' }));
      await b.ok(b.appeler('patch', `/interventions/${interventionId}/statut`, { statut: 'EN_COURS' }));
      await b.ok(b.appeler('post', `/interventions/${interventionId}/rapports`, { contenu: 'TEST compte rendu V1', cleEnvoi: randomUUID() }), 201);
      await b.ok(b.appeler('patch', `/interventions/${interventionId}/statut`, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' }));
    };
    const chaineTempsPasse = async ({ client = b.client, heures = ['1.25'], designation = `TEST V1 main d’œuvre au temps passé ${b.suffixe()}` } = {}) => {
      const devis = await b.ok(b.appeler('post', '/devis', { clientId: client.id, objet: `TEST V1 dépannage ${b.suffixe()}`, auTempsPasse: true, lignes: [
        { tempsPasse: true, designation, quantite: 0.25, tarifTempsPasse: 'HORS_CONTRAT', catalogueFamille: 'prestations', catalogueId: mainOeuvre.id },
      ] }), 201);
      await b.ok(b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST signataire V1', confirme: true }), 201);
      const intervention = await b.ok(b.appeler('post', `/devis/${devis.id}/convertir`, { cible: 'INTERVENTION' }), 201);
      await b.prisma.interventionAffectation.create({ data: { interventionId: intervention.id, intervenantId: technicien.intervenantId } });
      for (const h of heures) await saisirHeures(intervention.id, h);
      await terminer(intervention.id);
      return { devis, intervention };
    };
    const apercuTempsPasse = (interventionId, auth = b.par('SA')) => b.appeler('get', `/interventions/${interventionId}/facture-temps-passe`, undefined, auth);
    const creerTempsPasse = (interventionId, totalHtAttendu, auth = b.par('SA')) => b.appeler('post', `/interventions/${interventionId}/facture-temps-passe`, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu }, auth);
    const factureTempsPasse = async (interventionId, auth = b.par('SA')) => {
      const lu = await b.ok(apercuTempsPasse(interventionId, auth));
      return b.ok(creerTempsPasse(interventionId, lu.totalHt, auth), 201);
    };
    const facturesDeLIntervention = async (interventionId) => (await b.sql.query(`SELECT "id", "statut", "numero", "tempsPasse", "totalHt"::text, "totalTva"::text, "totalTtc"::text
      FROM "Facture" WHERE "interventionId" = $1 ORDER BY "createdAt", "id"`, [interventionId])).rows;

    before(async () => {
      // Temps passé : minimum et pas de 15 minutes, figés ensuite sur chaque devis ; main d'œuvre du catalogue à 57,37 € HT de
      // l'heure ; un technicien relié à sa fiche, qui saisit ses heures.
      await b.ok(b.appeler('put', '/parametres', { pasTempsPasseMinutes: 15, tempsMinimumMinutes: 15 }));
      mainOeuvre = await b.ok(b.appeler('post', '/catalogue/prestations', {
        estMainOeuvre: true, reference: `TEST-V1-MO-${b.suffixe()}`, nom: `TEST V1 main d’œuvre ${b.suffixe()}`, tauxTva: '20',
        prixVenteHt: PRIX_HEURE, prixJourHorsContratHt: '0', prixHeureSousContratHt: '0', prixJourSousContratHt: '0', heuresParJour: '7',
      }), 201);
      const compte = await b.prisma.user.create({ data: { email: `v1.technicien.${b.suffixe()}@iris.test`, name: `TEST V1 technicien ${b.suffixe()}`, role: 'TECHNICIEN' } });
      const intervenant = await b.prisma.intervenant.create({ data: { nom: `TEST V1 technicien ${b.suffixe()}`, role: 'Technicien', tauxHoraireCharge: 40, userId: compte.id } });
      technicien = { auth: b.entete(b.jwt.sign({ id: compte.id }, process.env.JWT_SECRET)), intervenantId: intervenant.id };
      cle = await c.cleIntegration();
    });

    // ==================================================================================================================
    // Numérotation : aucun rang consommé, y compris au changement d'année (avis, point 1) ; chronologie (renvoi à l'abandon).
    // Premier test du fichier : il émet les premières factures de sa base, datées de l'année précédente puis du jour.
    // ==================================================================================================================

    // Avis de l'expert-comptable, § 6, point 1 (« Aucun rang consommé ; la nouvelle facture prend le rang suivant, y compris au
    // changement d'année ») et cas A1 du § 7 ; cadrage v2, « Textes » (emission.ts, chronologie). Année N−1 : témoin émis le
    // 28-12 (rang 1), brouillon d'intervention du 30-12 abandonné, brouillon d'affaire du 30-12 émis au rang 2 ; brouillon hors
    // affaire du 29-12, antérieur à la dernière facture émise, refusé 409 au texte qui renvoie à l'abandon (sans écriture ni
    // numéro), puis abandonné. Année N : brouillon de contrat de maintenance abandonné, puis facture hors affaire émise au rang 1
    // de N, la séquence de N−1 restant à 2. Écarte : un rang pris par l'abandon (F<N−1>-0003 ou F<N>-0002) ; un trou ; une
    // séquence de l'année N ouverte par un abandon ; l'ancien refus de la chronologie, sans issue (« Ce brouillon ne peut plus
    // être numéroté. »).
    test('numérotation : un brouillon abandonné ne prend aucun rang ; la facture suivante prend le rang attendu, sans trou, dans l’année et au changement d’année ; le brouillon que la chronologie refuse renvoie à l’abandon, puis s’abandonne', async () => {
      const an = annee();
      const precedente = an - 1;
      assert.deepEqual([await b.sequence(precedente), await b.sequence(an)], [0, 0], 'premier test qui émet : séquences vides');
      const temoinN1 = await b.emise((await horsAffaire({ dateEmission: `28-12-${precedente}` })).id);
      assert.equal(temoinN1.numero, numero(precedente, 1));
      const { facture: abandonN1 } = await surIntervention({ dateEmission: `30-12-${precedente}` });
      await abandonne(abandonN1.id);
      assert.equal(await b.sequence(precedente), 1, 'N−1 : aucun rang pris par l’abandon');
      const { facture: affaireN1 } = await surAffaire({ dateEmission: `30-12-${precedente}` });
      const emiseN1 = await b.emise(affaireN1.id);
      assert.equal(emiseN1.numero, numero(precedente, 2), 'N−1 : rang suivant, sans trou');
      const tardif = await horsAffaire({ dateEmission: `29-12-${precedente}` });
      await b.refuse(() => b.emettre(tardif.id), 409, RENVOI.chronologie(`30-12-${precedente}`), 'brouillon antérieur à la dernière facture émise');
      assert.deepEqual([(await b.facture(tardif.id)).statut, (await b.facture(tardif.id)).numero], ['BROUILLON', null]);
      await abandonne(tardif.id, 'TEST V1 brouillon daté avant la dernière facture émise');
      assert.equal(await b.sequence(precedente), 2, 'N−1 : aucun rang pris par le second abandon');
      const { facture: abandonN } = await surContrat();
      await abandonne(abandonN.id);
      assert.equal(await b.sequence(an), 0, 'N : aucune séquence ouverte par l’abandon');
      const emiseN = await b.emise((await horsAffaire()).id);
      assert.equal(emiseN.numero, numero(an, 1), 'N : premier rang de l’année de sa date');
      assert.deepEqual([await b.sequence(precedente), await b.sequence(an)], [2, 1]);
      const numerotees = (await b.sql.query('SELECT "numero" FROM "Facture" WHERE "numero" IS NOT NULL ORDER BY "numero"')).rows.map((r) => r.numero);
      assert.deepEqual(numerotees, [numero(precedente, 1), numero(precedente, 2), numero(an, 1)], 'trois numéros, sans trou');
      for (const id of [abandonN1.id, tardif.id, abandonN.id]) {
        const f = await b.facture(id);
        assert.deepEqual([f.statut, f.numero], ['ABANDONNEE', null], `${id} : abandonné, sans numéro`);
      }
    });

    // ==================================================================================================================
    // Chaque origine : effet, journal (avis, points 6 et 7 ; cadrage v2, « Journal »).
    // ==================================================================================================================

    // Cadrage v2, section 2 (toute origine) ; avis, § 5 (« ajouter la référence de l'origine ») et § 6, point 7 (« acteur,
    // horodatage de la base, origine avec sa référence, motif »). Pour chaque origine, un brouillon abandonné par
    // l'administrateur avec un motif entouré d'espaces : 200 avec la pièce (ABANDONNEE, sans numéro, même origine) ; en base,
    // seules la facture (son statut) et son journal changent (et, pour l'échéance, ses échéances libérées) ; lignes et montants
    // intacts ; une entrée ABANDON_BROUILLON au nom de l'administrateur, horodatée par la base pendant l'appel, qui nomme
    // l'origine par sa référence et porte le motif sans ses espaces ; séquence inchangée ; le journal se relit par l'API ; la
    // pièce reste listée « ABANDONNEE », sans numéro ni reste dû. Écarte : une origine oubliée (400 de l'ancienne garde de nature
    // ou 500 de la contrainte en base) ; une suppression ; une entrée au journal de l'origine ; un détail sans référence ; le
    // détail de CR-S2 changé.
    test('chaque origine (intervention, temps passé, affaire, contrat de maintenance, hors affaire, location financée, échéance) : 200, « ABANDONNEE » sans numéro, seuls le statut et le journal changent ; entrée ABANDON_BROUILLON (acteur, horodatage, origine et sa référence, motif)', async () => {
      const motif = 'TEST V1 brouillon créé par erreur';
      const { intervention, facture: fIntervention } = await surIntervention();
      const { intervention: itp } = await chaineTempsPasse();
      const fTempsPasse = await factureTempsPasse(itp.id);
      const { chantier, facture: fAffaire } = await surAffaire();
      const { contrat, facture: fContrat } = await surContrat();
      const fHorsAffaire = await horsAffaire();
      const { location, facture: fLocation } = await surLocation();
      const contratRecurrent = await b.creerContrat({ lignes: [b.ligne({ designation: `TEST V1 échéance ${b.suffixe()}` })] });
      const fEcheance = await b.facturer(contratRecurrent.id, '2025-03-01');
      const cas = [
        ['intervention', fIntervention, 'INTERVENTION', DETAIL.intervention(intervention.reference, motif)],
        ['temps passé', fTempsPasse, 'INTERVENTION', DETAIL.tempsPasse(itp.reference, motif)],
        ['affaire', fAffaire, 'CHANTIER', DETAIL.affaire(chantier.nom, motif)],
        ['contrat de maintenance', fContrat, 'CONTRAT', DETAIL.contratMaintenance(contrat.titre, motif)],
        ['hors affaire', fHorsAffaire, 'HORS_AFFAIRE', DETAIL.horsAffaire(motif)],
        ['location financée', fLocation, 'HORS_AFFAIRE', DETAIL.location(location.libelle, motif)],
        ['échéance', fEcheance, 'CONTRAT_RECURRENT', DETAIL.echeance(contratRecurrent.libelle, '01-03-2025', '31-03-2025', motif)],
      ];
      const exportComptable = () => b.request(b.app).get('/api/factures/export-comptable.csv').set(b.par('SA'));
      const exportAvant = await exportComptable();
      assert.equal(exportAvant.status, 200, 'export comptable lisible avant les abandons');
      for (const [quoi, f, origine, detail] of cas) {
        const [avantFacture, lignesAvant, ventilationAvant, journalAvant, sequenceAvant] = await Promise.all([b.facture(f.id), b.lignesFacture(f.id), b.ventilation(f.id), b.journalEnBase(f.id), b.sequence(annee())]);
        assert.deepEqual([avantFacture.statut, avantFacture.numero, avantFacture.origine], ['BROUILLON', null, origine], `${quoi} : brouillon`);
        const avant = await b.empreinte();
        const debut = await horodatage();
        const res = await abandonner(f.id, `   ${motif}   `, b.par('AD'));
        const fin = await horodatage();
        assert.equal(res.status, 200, `${quoi} : ${JSON.stringify(res.body)}`);
        assert.deepEqual([res.body.id, res.body.statut, res.body.numero, res.body.type, res.body.origine], [f.id, 'ABANDONNEE', null, 'FACTURE', origine], quoi);
        const attendues = origine === 'CONTRAT_RECURRENT' ? ['EcheanceFacturee', 'Facture', 'JournalFacture'] : ['Facture', 'JournalFacture'];
        assert.deepEqual(tablesChangees(avant, await b.empreinte()), attendues, `${quoi} : seules la facture et son journal changent`);
        assert.deepEqual(await b.facture(f.id), { ...avantFacture, statut: 'ABANDONNEE' }, `${quoi} : seul le statut change`);
        assert.deepEqual(await b.lignesFacture(f.id), lignesAvant, `${quoi} : lignes intactes`);
        assert.deepEqual(await b.ventilation(f.id), ventilationAvant, `${quoi} : ventilation intacte`);
        assert.equal(await b.sequence(annee()), sequenceAvant, `${quoi} : aucun numéro consommé`);
        const journal = await journalComplet(f.id);
        assert.deepEqual(journal.slice(0, -1).map(({ createdAt: _c, ...e }) => e), journalAvant, `${quoi} : entrées antérieures intactes`);
        const entree = journal.at(-1);
        assert.deepEqual([entree.action, entree.detail, entree.acteurId], [ACTION_ABANDON, detail, b.comptes.AD.id], `${quoi} : entrée du journal`);
        assert.ok(entree.createdAt >= debut && entree.createdAt <= fin, `${quoi} : horodatée pendant l’appel (${entree.createdAt.toISOString()})`);
        const lu = await b.journal(f.id, b.par('AD'));
        assert.deepEqual([lu.at(-1).action, lu.at(-1).detail], [ACTION_ABANDON, detail], `${quoi} : journal lisible par l’API`);
        assert.deepEqual((await dansLaListe(f.id)).map((x) => [x.statut, x.numero, x.resteDu ?? null, x.montantRegle ?? null]), [['ABANDONNEE', null, null, null]], `${quoi} : listé abandonné, sans reste dû`);
      }
      // Aucun total ne compte un brouillon abandonné (avis, point 6) : l'export comptable est inchangé par les sept abandons, et
      // aucun solde n'est lu pour la pièce. Écarte un export qui reprendrait toute pièce non brouillon (un abandonné, sans
      // écriture, le bloquerait en 409).
      const exportApres = await exportComptable();
      assert.deepEqual([exportApres.status, exportApres.text], [200, exportAvant.text], 'export comptable inchangé');
      assert.equal((await b.ok(b.appeler('get', `/factures/${fIntervention.id}/reglements`))).solde, null, 'aucun solde');
      // Aucune entrée au journal d'une origine (C3 de CR-S2, N5 du contrôle de #352) : les journaux des contrats récurrents ne
      // portent aucune entrée d'abandon.
      const journalOrigine = await b.prisma.journalSaisieChantier.findMany({ where: { OR: [{ contratRecurrentId: contratRecurrent.id }, { contratRecurrentId: location.id }] } });
      assert.ok(journalOrigine.every((e) => !/abandon/i.test(`${e.action} ${e.detail ?? ''}`)), 'aucune entrée d’abandon au journal de l’origine');
    });

    // Location financée (lot K-6d-1) : un brouillon lié bloque l'annulation de la location (409, sans écriture) ; abandonné, il ne
    // compte plus comme facture de son origine et la location s'annule (200). Écarte un brouillon abandonné compté par
    // locationAUneFactureVivante (annulation refusée pour toujours).
    test('location financée : l’abandon du brouillon lié libère l’annulation de la location, refusée avant', async () => {
      const { location, facture } = await surLocation();
      await b.refuse(() => changerStatutContrat(location.id, 'ANNULE'), 409, REFUS_ANNULATION_LOCATION, 'annulation avec un brouillon lié');
      await abandonne(facture.id, 'TEST V1 location abandonnée');
      const res = await changerStatutContrat(location.id, 'ANNULE');
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.statut, 'ANNULE');
    });

    // ==================================================================================================================
    // Droits et périmètre (cadrage v2, « Droits » : route et gardes inchangées, pieceVisible).
    // ==================================================================================================================

    // Cadrage v2, « Droits » (C2 du contrôle, voie (a)) : chaque compte de l'administration abandonne un brouillon d'une autre
    // origine que l'échéance ; l'assistante technique abandonne le sien, la seconde celui de la première (périmètre du poste),
    // l'administrateur celui d'une assistante ; chaque entrée porte son auteur. Les assistantes reçoivent 404 sur un brouillon de
    // l'administration (hors affaire, intervention, temps passé), sans écriture ; les sept autres types 403 avant le motif et la
    // pièce ; sans session 401 ; une clé d'intégration 401 (route de session). Écarte : une route réservée à l'administration ;
    // une assistante qui abandonnerait hors de son poste ; un refus rendu après la lecture de la pièce.
    test('droits : l’administration et l’assistante technique abandonnent toute origine dans leur périmètre (journal à leur nom) ; 404 aux assistantes hors de leur poste, 403 aux sept autres types, 401 sans session et par une clé, chacun sans écriture', async () => {
      const { facture: deLAdministration } = await surIntervention();
      const horsAffaireAdmin = await horsAffaire();
      const { intervention: itp } = await chaineTempsPasse();
      const tempsPasseAdmin = await factureTempsPasse(itp.id);
      for (const code of ASSISTANTES) {
        for (const [quoi, f] of [['intervention', deLAdministration], ['hors affaire', horsAffaireAdmin], ['temps passé', tempsPasseAdmin]]) {
          await b.refuse(() => abandonner(f.id, 'TEST V1 abandon hors périmètre', b.par(code)), 404, REFUS.factureIntrouvable, `${code} : ${quoi} de l’administration`);
        }
      }
      for (const code of AUTRES_TYPES) {
        await b.refuse(() => abandonner(deLAdministration.id, 'TEST V1 abandon sans droit', b.par(code)), 403, REFUS.garde, `${code} : garde`);
        await b.refuse(() => abandonnerBrut(deLAdministration.id, {}, b.par(code)), 403, REFUS.garde, `${code} : garde avant le motif`);
        await b.refuse(() => abandonner(randomUUID(), 'TEST V1 abandon sans droit', b.par(code)), 403, REFUS.garde, `${code} : garde avant la pièce`);
      }
      await b.refuse(() => abandonner(deLAdministration.id, 'TEST V1 abandon sans session', null), 401, REFUS.authentification, 'sans session');
      await b.refuse(() => abandonner(deLAdministration.id, 'TEST V1 abandon par une clé', b.entete(cle.apiKey)), 401, REFUS.session, 'clé d’intégration');
      assert.deepEqual([(await b.facture(deLAdministration.id)).statut, (await b.facture(tempsPasseAdmin.id)).statut], ['BROUILLON', 'BROUILLON']);

      const pieces = { SA: deLAdministration, AD: (await surAffaire()).facture, 'AD-COM': (await surContrat()).facture, DIR: horsAffaireAdmin };
      for (const code of ADMINISTRATION) {
        const motif = `TEST V1 abandon par ${code}`;
        assert.equal((await b.ok(abandonner(pieces[code].id, motif, b.par(code)))).statut, 'ABANDONNEE', code);
        const entree = (await b.journalEnBase(pieces[code].id)).at(-1);
        assert.deepEqual([entree.action, entree.acteurId, entree.detail.endsWith(`; motif : ${motif}`)], [ACTION_ABANDON, acteur(code), true], `${code} : entrée à son nom`);
      }
      const { facture: duPoste } = await surIntervention({ auth: b.par('AT') });
      await b.ok(abandonner(duPoste.id, 'TEST V1 abandon par l’assistante', b.par('AT')));
      assert.equal((await b.journalEnBase(duPoste.id)).at(-1).acteurId, b.comptes.AT.id);
      const deLaPremiere = await horsAffaire({ auth: b.par('AT') });
      await b.ok(abandonner(deLaPremiere.id, 'TEST V1 abandon par la seconde assistante', b.par('AT2')));
      assert.equal((await b.journalEnBase(deLaPremiere.id)).at(-1).acteurId, b.comptes.AT2.id);
      const { intervention: itpAt } = await chaineTempsPasse();
      const tempsPasseAt = await factureTempsPasse(itpAt.id, b.par('AT'));
      await b.ok(abandonner(tempsPasseAt.id, 'TEST V1 abandon par l’administrateur', b.par('AD')));
      assert.equal((await b.journalEnBase(tempsPasseAt.id)).at(-1).acteurId, b.comptes.AD.id);
      // L'assistante relit le journal de sa pièce abandonnée ; celui d'une pièce abandonnée de l'administration lui reste
      // introuvable.
      assert.deepEqual((await b.journal(duPoste.id, b.par('AT'))).map((e) => e.action), ['CREATION_BROUILLON', ACTION_ABANDON]);
      await b.refuse(() => b.appeler('get', `/factures/${deLAdministration.id}/journal`, undefined, b.par('AT')), 404, REFUS.factureIntrouvable, 'AT : journal d’une pièce de l’administration');
    });

    // ==================================================================================================================
    // Refus dans l'ordre (cadrage v2, « Ordre et verrous » : garde, motif, pièce, nature, statut), chacun sans écriture.
    // ==================================================================================================================

    // Cadrage v2 : motif lu avant la pièce (400 au message exact, y compris sur une pièce inconnue, émise, un avoir, et pour
    // l'assistante sur une pièce de l'administration) ; pièce inconnue 404 ; avoir total et avoir partiel d'une facture hors
    // affaire 400 au nouveau texte (« Un avoir ne s'abandonne pas… ») ; facture émise, réglée ou annulée d'une autre origine que
    // l'échéance 409 ; déjà abandonnée 409 ; assistante sur une pièce émise ou un avoir de l'administration 404 avant la nature
    // et le statut ; bornes du motif (3 caractères admis). Écarte : l'ancien 400 de nature rendu pour une autre origine ; un 409
    // pour l'avoir émis ; un 500 rendu par la contrainte en base (abandon d'une pièce émise tenté).
    test('refus dans l’ordre : motif 400 avant la pièce ; inconnue 404 ; avoir total et partiel 400 au nouveau texte ; facture émise, réglée ou annulée 409 ; déjà abandonnée 409 ; assistante hors périmètre 404 avant la nature et le statut — chacun sans écriture', async () => {
      const { facture: brouillon } = await surIntervention();
      const emise = await b.emise((await horsAffaire()).id);
      const annulee = await b.emise((await surAffaire()).facture.id);
      const { avoir } = await b.ok(b.avoirTotal(annulee.id));
      const partielle = await b.emise((await surContrat()).facture.id);
      const avoirPartiel = await b.ok(b.avoirPartiel(partielle.id, [{ designation: 'TEST V1 avoir partiel', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1, tauxTva: 20 }]), 201);
      const reglee = await b.emise((await horsAffaire()).id);
      const ttc = Number((await b.facture(reglee.id)).totalTtc);
      await b.ok(b.appeler('post', '/reglements', { clientId: b.client.id, dateReglement: fr(b.jour), montant: ttc, moyen: 'VIREMENT', reference: `TEST-V1-${b.suffixe()}`, affectations: [{ factureId: reglee.id, montant: ttc }] }), 201);
      assert.deepEqual([(await b.facture(reglee.id)).statut, (await b.facture(annulee.id)).statut, (await b.facture(avoir.id)).type, (await b.facture(avoirPartiel.id)).type], ['REGLEE', 'ANNULEE', 'AVOIR', 'AVOIR']);
      const idAvoirPartiel = avoirPartiel.id;

      for (const [quoi, id, auth] of [['pièce inconnue', randomUUID(), b.par('SA')], ['facture émise', emise.id, b.par('SA')], ['avoir', avoir.id, b.par('SA')], ['brouillon', brouillon.id, b.par('SA')], ['assistante, pièce de l’administration', brouillon.id, b.par('AT')]]) {
        await b.refuse(() => abandonnerBrut(id, { motif: 'ab' }, auth), 400, ABANDON.motif, `motif de 2 caractères avant la pièce : ${quoi}`);
        await b.refuse(() => abandonnerBrut(id, {}, auth), 400, ABANDON.motif, `corps vide avant la pièce : ${quoi}`);
        await b.refuse(() => abandonnerBrut(id, { motif: 'TEST V1\nsur deux lignes' }, auth), 400, ABANDON.motif, `retour à la ligne avant la pièce : ${quoi}`);
      }
      await b.refuse(() => abandonner(randomUUID(), 'TEST V1 pièce inconnue'), 404, REFUS.factureIntrouvable, 'facture inconnue');
      await b.refuse(() => abandonner(avoir.id, 'TEST V1 avoir total'), 400, ABANDON.nature, 'avoir total');
      await b.refuse(() => abandonner(idAvoirPartiel, 'TEST V1 avoir partiel'), 400, ABANDON.nature, 'avoir partiel');
      for (const [quoi, f] of [['émise', emise], ['réglée', reglee], ['annulée', annulee], ['créditée en partie', partielle]]) {
        await b.refuse(() => abandonner(f.id, `TEST V1 facture ${quoi}`), 409, ABANDON.statut, `facture ${quoi}`);
        await b.refuse(() => abandonner(f.id, `TEST V1 facture ${quoi}`, b.par('AT')), 404, REFUS.factureIntrouvable, `assistante : facture ${quoi} de l’administration`);
      }
      await b.refuse(() => abandonner(avoir.id, 'TEST V1 avoir', b.par('AT')), 404, REFUS.factureIntrouvable, 'assistante : avoir de l’administration, avant la nature');
      await b.ok(abandonner(brouillon.id, 'abc'));
      assert.equal((await b.journalEnBase(brouillon.id)).at(-1).detail.endsWith('; motif : abc'), true, 'motif de 3 caractères admis');
      await b.refuse(() => abandonner(brouillon.id, 'TEST V1 deuxième abandon'), 409, ABANDON.dejaAbandonne, 'déjà abandonné');
      await b.refuse(() => abandonner(brouillon.id, 'TEST V1 deuxième abandon', b.par('DIR')), 409, ABANDON.dejaAbandonne, 'déjà abandonné, directeur');
    });

    // Garde de statut (« brouillon », « numéro nul ») hors échéance : un brouillon hors affaire porteur d'un numéro n'existe pas
    // par l'API, mais la base l'admet en SQL direct ; posé ici à la main, il est refusé 409 au message de la garde de statut,
    // sans écriture. Écarte une garde qui ne regarderait que le statut : la contrainte Facture_abandon_check refuserait alors
    // l'abandon, rendu en 500.
    test('refus : un brouillon hors affaire porteur d’un numéro (posé en SQL direct) ne s’abandonne pas — 409 de la garde de statut, sans écriture', async () => {
      const f = await horsAffaire();
      const pose = `TEST-V1-${b.suffixe()}`;
      await b.pool.query('UPDATE "Facture" SET "numero" = $1 WHERE "id" = $2', [pose, f.id]);
      await b.refuse(() => abandonner(f.id, 'TEST V1 brouillon numéroté'), 409, ABANDON.statut, 'brouillon porteur d’un numéro');
      assert.deepEqual([(await b.facture(f.id)).statut, (await b.facture(f.id)).numero], ['BROUILLON', pose]);
    });

    // ==================================================================================================================
    // Brouillon abandonné : refus partout (avis, point 2), aucune copie, aucun numéro.
    // ==================================================================================================================

    // Avis, § 6, point 2 : sur un brouillon abandonné d'une intervention (saisie ligne par ligne) et sur un brouillon au temps
    // passé, l'émission, la modification de l'en-tête (PATCH …/brouillon, date de la prestation) et celle d'une ligne (unité)
    // sont refusées 409 « Ce brouillon a été abandonné… » ; PDF et envoi (lecture et enregistrement) 409 ; annulation, avoir
    // partiel et règlement reçoivent leur refus existant (409) ; rien d'écrit, aucun numéro consommé ; l'assistante, sur sa pièce
    // abandonnée, reçoit les mêmes refus. Écarte : un brouillon abandonné qui s'émettrait, se modifierait ou s'imprimerait ; le
    // refus générique « Seul un brouillon peut être émis. ».
    test('brouillon abandonné (intervention, temps passé) : émission, en-tête et ligne refusés 409 « Ce brouillon a été abandonné… » ; PDF, envoi, annulation, avoir partiel et règlement refusés 409 ; rien d’écrit, aucun numéro', async () => {
      const { facture: surUneIntervention } = await surIntervention();
      const { intervention: itp } = await chaineTempsPasse();
      const auTempsPasse = await factureTempsPasse(itp.id);
      const sequence = await b.sequence(annee());
      for (const f of [surUneIntervention, auTempsPasse]) {
        await abandonne(f.id);
        const [{ id: ligneId }] = await b.lignesFacture(f.id);
        for (const code of ['SA', 'AD', 'DIR']) {
          await b.refuse(() => b.emettre(f.id, b.par(code)), 409, ABANDON.pieceAbandonnee, `${code} : émission`);
          await b.refuse(() => b.modifierBrouillon(f.id, { datePrestation: fr(b.jour) }, b.par(code)), 409, ABANDON.pieceAbandonnee, `${code} : en-tête`);
          await b.refuse(() => l.patch(f.id, ligneId, { unite: 'TEST unité V1' }, b.par(code)), 409, ABANDON.pieceAbandonnee, `${code} : ligne`);
        }
        await b.refuse(() => b.request(b.app).get(`/api/factures/${f.id}/document.pdf`).set(b.par('SA')), 409, REFUS_DOCUMENT, 'PDF');
        await b.refuse(() => b.appeler('get', `/factures/${f.id}/envois`), 409, REFUS_DOCUMENT, 'lecture des envois');
        await b.refuse(() => b.appeler('post', `/factures/${f.id}/envois`, { destinataire: 'contact-v1@iris.test' }), 409, REFUS_DOCUMENT, 'envoi');
        await b.refuse(() => b.avoirTotal(f.id), 409, REFUS_ANNULATION, 'annulation');
        await b.refuse(() => b.avoirPartiel(f.id, [{ designation: 'TEST V1 avoir', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 1, tauxTva: 20 }]), 409, REFUS_AVOIR_PARTIEL, 'avoir partiel');
        await b.refuse(() => b.appeler('post', '/reglements', { clientId: b.client.id, dateReglement: fr(b.jour), montant: 12, moyen: 'VIREMENT', reference: `TEST-V1-${b.suffixe()}`, affectations: [{ factureId: f.id, montant: 12 }] }), 409, REFUS_REGLEMENT, 'règlement');
      }
      assert.equal(await b.sequence(annee()), sequence, 'aucun numéro consommé');
      const duPoste = await horsAffaire({ auth: b.par('AT') });
      await abandonne(duPoste.id, 'TEST V1 abandon par l’assistante', b.par('AT'));
      await b.refuse(() => b.emettre(duPoste.id, b.par('AT')), 409, ABANDON.pieceAbandonnee, 'AT : émission');
      await b.refuse(() => b.modifierBrouillon(duPoste.id, { datePrestation: fr(b.jour) }, b.par('AT')), 409, ABANDON.pieceAbandonnee, 'AT : en-tête');
      await b.refuse(() => b.request(b.app).get(`/api/factures/${duPoste.id}/document.pdf`).set(b.par('AT')), 409, REFUS_DOCUMENT, 'AT : PDF');
    });

    // ==================================================================================================================
    // Temps passé : intervention libérée, nouvelle facture sur les heures saisies (avis, point 4 ; cas C du § 7).
    // ==================================================================================================================

    // Avis, § 6, point 4 ; cadrage v2, « Base » (FACTURE_VIVANTE et l'index identiques) et « Textes » (tempsPasse.ts:196 et :199).
    // Intervention au temps passé, 1,25 h saisies : brouillon de 75 min × 57,37 € = 71,7125 → 71,71 € HT. Le technicien ajoute
    // 0,50 h (oubli) : le brouillon ne change pas, et une nouvelle facture reste refusée aux textes qui renvoient à l'abandon
    // (administration : « (brouillon) … (un brouillon s'émet ou s'abandonne d'abord) » ; assistante : « Un brouillon s'émet ou
    // s'abandonne d'abord. »). Abandonné, l'aperçu se lit (200) et la nouvelle facture se crée (201) sur les heures saisies :
    // 1,75 h = 105 min × 57,37 € = 100,3975 → 100,40 € HT, TVA 20,08 €, TTC 120,48 €. L'ancien brouillon reste listé
    // « ABANDONNEE » à 71,71 €. La nouvelle compte à son tour : un troisième essai est refusé, au message qui ne cite qu'elle.
    // Lectures écartées : 71,71 € (le brouillon abandonné repris) ; 172,11 € (les heures du brouillon abandonné ajoutées aux
    // heures saisies, 3,00 h) ; 28,69 € (les seules heures ajoutées depuis) ; 100,39 € (troncature) ; un 409 de l'index
    // (brouillon abandonné compté par la base) ; « (brouillon, brouillon) » (brouillon abandonné cité par le refus).
    test('temps passé : après l’abandon, l’aperçu se lit et la nouvelle facture se crée (201) sur les heures saisies, 1,75 h, 100,40 € HT (et non 71,71 €, 172,11 €, 28,69 € ni 100,39 €) ; l’ancien brouillon reste listé abandonné ; refus avant et après aux textes qui renvoient à l’abandon', async () => {
      const faux = temoin(['1.25']);
      const juste = temoin(['1.25', '0.50']);
      // Témoin : l'attendu et chaque lecture écartée, recalculés en décimal exact, sont distincts.
      assert.deepEqual([euros(faux.ht), euros(juste.ht), euros(juste.tva), euros(juste.ttc)], ['71.71', '100.40', '20.08', '120.48']);
      const lectures = { repris: faux.ht, cumulees: temoin(['1.25', '1.25', '0.50']).ht, ajoutSeul: temoin(['0.50']).ht, tronque: temoin(['1.25', '0.50'], { arrondir: (p) => p / 100n }).ht };
      assert.deepEqual(Object.values(lectures).map(euros), ['71.71', '172.11', '28.69', '100.39']);
      for (const [quoi, valeur] of Object.entries(lectures)) assert.notEqual(valeur, juste.ht, `lecture ${quoi} distincte de l’attendu`);

      const { intervention } = await chaineTempsPasse({ heures: ['1.25'] });
      const ancien = await factureTempsPasse(intervention.id);
      assert.deepEqual([ancien.totalHt, ancien.totalTva, ancien.totalTtc, ancien.tempsPasse], [71.71, 14.34, 86.05, true]);
      await saisirHeures(intervention.id, '0.50');
      for (const code of ['SA', 'AD', 'DIR']) {
        await b.refuse(() => apercuTempsPasse(intervention.id, b.par(code)), 409, RENVOI.tempsPasseAdministration('brouillon'), `${code} : aperçu avant l’abandon`);
        await b.refuse(() => creerTempsPasse(intervention.id, 100.4, b.par(code)), 409, RENVOI.tempsPasseAdministration('brouillon'), `${code} : création avant l’abandon`);
      }
      await b.refuse(() => apercuTempsPasse(intervention.id, b.par('AT')), 409, RENVOI.tempsPasseAt, 'AT : aperçu avant l’abandon');
      await b.refuse(() => creerTempsPasse(intervention.id, 100.4, b.par('AT')), 409, RENVOI.tempsPasseAt, 'AT : création avant l’abandon');
      await abandonne(ancien.id, 'TEST V1 heures oubliées : facture à refaire');

      const apercu = await b.sansEcriture(() => apercuTempsPasse(intervention.id), 200, 'aperçu après l’abandon');
      assert.deepEqual([apercu.heures.saisies, apercu.heures.facturees, apercu.totalHt, apercu.totalTva, apercu.totalTtc], [1.75, 1.75, 100.4, 20.08, 120.48]);
      const nouvelle = await b.ok(creerTempsPasse(intervention.id, apercu.totalHt), 201);
      assert.notEqual(nouvelle.id, ancien.id);
      const [ligneNouvelle] = await b.lignesFacture(nouvelle.id);
      const [ligneAncienne] = await b.lignesFacture(ancien.id);
      assert.deepEqual([ligneNouvelle.designation, ligneNouvelle.quantite, ligneNouvelle.prixUnitaireHt, ligneNouvelle.totalHt], [ligneAncienne.designation, '1.750', PRIX_HEURE, euros(juste.ht)], 'ligne : désignation du devis, 1,75 h au prix figé');
      assert.deepEqual((await b.ventilation(nouvelle.id)).map((v) => [v.totalHt, v.totalTva, v.totalTtc]), [[euros(juste.ht), euros(juste.tva), euros(juste.ttc)]], 'ventilation : TVA sur la base HT du taux');
      assert.deepEqual(await facturesDeLIntervention(intervention.id), [
        { id: ancien.id, statut: 'ABANDONNEE', numero: null, tempsPasse: true, totalHt: '71.71', totalTva: '14.34', totalTtc: '86.05' },
        { id: nouvelle.id, statut: 'BROUILLON', numero: null, tempsPasse: true, totalHt: '100.40', totalTva: '20.08', totalTtc: '120.48' },
      ], 'l’ancien brouillon abandonné reste à côté de la nouvelle facture');
      assert.deepEqual((await dansLaListe(ancien.id)).map((f) => [f.statut, f.numero, f.tempsPasse]), [['ABANDONNEE', null, true]], 'ancien brouillon toujours listé abandonné');
      // La nouvelle facture compte : un troisième essai est refusé, au message qui ne cite qu'elle (et non le brouillon abandonné).
      await b.refuse(() => creerTempsPasse(intervention.id, 100.4), 409, RENVOI.tempsPasseAdministration('brouillon'), 'troisième essai, administration');
      await b.refuse(() => apercuTempsPasse(intervention.id, b.par('AT')), 409, RENVOI.tempsPasseAt, 'troisième essai, assistante');
      // Émise, elle prend le rang suivant ; le refus cite alors son numéro seul.
      const emise = await b.emise(nouvelle.id);
      await b.refuse(() => apercuTempsPasse(intervention.id), 409, RENVOI.tempsPasseAdministration(emise.numero), 'après l’émission, administration');
    });

    // Le créateur de la nouvelle facture n'a pas à être celui du brouillon abandonné : l'assistante technique refait la facture
    // au temps passé d'un brouillon de l'administration qu'elle ne voit pas, une fois celui-ci abandonné par l'administration
    // (201, à son nom, creeParType de son poste). Écarte un brouillon abandonné qui bloquerait encore la facture pour un compte
    // qui ne le voit pas (FACTURE_VIVANTE lue sans le statut abandonné).
    test('temps passé : brouillon de l’administration abandonné, l’assistante technique refait la facture (201, à son poste)', async () => {
      const { intervention } = await chaineTempsPasse({ heures: ['0.75'] });
      const deLAdministration = await factureTempsPasse(intervention.id);
      await b.refuse(() => apercuTempsPasse(intervention.id, b.par('AT')), 409, RENVOI.tempsPasseAt, 'AT : avant l’abandon');
      await abandonne(deLAdministration.id);
      const refaite = await factureTempsPasse(intervention.id, b.par('AT'));
      assert.equal((await b.sql.query('SELECT "creeParType" FROM "Facture" WHERE "id" = $1', [refaite.id])).rows[0].creeParType, 'ASSISTANTE_TECHNIQUE');
      assert.equal(refaite.totalHt, 43.03, '0,75 h × 57,37 € = 43,0275 → 43,03 € HT');
    });

    // ==================================================================================================================
    // Repère « déjà facturée » (avis, point 5 ; cadrage v2, « Repère », lecture retenue d'AT-4, à confirmer).
    // ==================================================================================================================

    // Avis, § 6, point 5 (« faux après l'abandon, vrai avec la nouvelle facture, pour chaque origine ») : pour une intervention
    // (saisie ligne par ligne), une intervention au temps passé, une affaire et un contrat de maintenance, le repère lu par
    // l'administration et par l'assistante technique vaut faux sans facture, vrai avec le brouillon, faux après son abandon, vrai
    // avec la nouvelle facture ; aucune lecture n'écrit. Écarte un brouillon abandonné compté comme une facture vivante
    // (FACTURE_VIVANTE d'avant le lot : « toute facture non annulée »).
    test('repère « déjà facturée » : faux après l’abandon, vrai avec la nouvelle facture, pour l’intervention, le temps passé, l’affaire et le contrat de maintenance', async () => {
      const intervention = await c.intervention(b.client, { titre: 'repère V1' });
      const chantier = await c.chantier(b.client);
      const contrat = await c.contrat(b.client);
      const { intervention: itp } = await chaineTempsPasse({ heures: ['1'] });
      const cas = [
        ['intervention', 'INTERVENTION', intervention.id, () => brouillonDe({ origine: 'INTERVENTION', id: intervention.id })],
        ['temps passé', 'INTERVENTION', itp.id, () => factureTempsPasse(itp.id)],
        ['affaire', 'CHANTIER', chantier.id, () => brouillonDe({ origine: 'CHANTIER', id: chantier.id })],
        ['contrat de maintenance', 'CONTRAT', contrat.id, () => brouillonDe({ origine: 'CONTRAT', id: contrat.id })],
      ];
      for (const [quoi, origine, id, creer] of cas) {
        await repereVaut(origine, id, false, `${quoi} : sans facture`);
        const premier = await creer();
        await repereVaut(origine, id, true, `${quoi} : avec le brouillon`);
        await abandonne(premier.id);
        await repereVaut(origine, id, false, `${quoi} : après l’abandon`);
        await creer();
        await repereVaut(origine, id, true, `${quoi} : avec la nouvelle facture`);
      }
    });

    // ==================================================================================================================
    // Renvois à l'abandon (cadrage v2, « Textes »).
    // ==================================================================================================================

    // Cadrage v2, « Textes » (metier.ts:65-88 : renvoi à l'émission seulement, pas à la création ; C3 du contrôle). Brouillon
    // d'une intervention, puis intervention annulée depuis sa fiche : l'émission est refusée 409 au message existant suivi de
    // « Ce brouillon ne s'émettra plus : abandonnez-le. », sans écriture ni numéro ; la création d'une nouvelle facture de la même
    // intervention est refusée au message existant seul ; le brouillon s'abandonne (200 : l'origine annulée, lue en partage, ne
    // bloque pas l'abandon), avec la référence de l'intervention au journal. Même chose pour l'affaire annulée. Écarte : un renvoi
    // ajouté à la création (où aucun brouillon n'existe encore) ; un abandon refusé pour une origine annulée.
    test('origine annulée : l’émission renvoie à l’abandon (« Ce brouillon ne s’émettra plus : abandonnez-le. »), pas la création ; le brouillon s’abandonne', async () => {
      const { intervention, facture: surAnnulee } = await surIntervention();
      await b.ok(b.appeler('patch', `/interventions/${intervention.id}/statut`, { statut: 'ANNULEE', motif: 'TEST V1 annulée après le brouillon' }));
      const sequence = await b.sequence(annee());
      await b.refuse(() => b.emettre(surAnnulee.id), 409, `${RENVOI.interventionAnnulee} ${RENVOI.suiteOrigineAnnulee}`, 'émission, intervention annulée');
      await b.refuse(() => c.creerBrouillon({ affaire: { origine: 'INTERVENTION', id: intervention.id }, lignes: [ligne('création sur une intervention annulée')] }), 409, RENVOI.interventionAnnulee, 'création, intervention annulée : pas de renvoi');
      await b.ok(abandonner(surAnnulee.id, 'TEST V1 intervention annulée'));
      assert.equal((await b.journalEnBase(surAnnulee.id)).at(-1).detail, DETAIL.intervention(intervention.reference, 'TEST V1 intervention annulée'));

      const { chantier, facture: surAffaireAnnulee } = await surAffaire();
      await b.prisma.chantier.update({ where: { id: chantier.id }, data: { statut: 'ANNULE' } });
      await b.refuse(() => b.emettre(surAffaireAnnulee.id), 409, `${RENVOI.affaireAnnulee} ${RENVOI.suiteOrigineAnnulee}`, 'émission, affaire annulée');
      await b.refuse(() => c.creerBrouillon({ affaire: { origine: 'CHANTIER', id: chantier.id }, lignes: [ligne('création sur une affaire annulée')] }), 409, RENVOI.affaireAnnulee, 'création, affaire annulée : pas de renvoi');
      await b.ok(abandonner(surAffaireAnnulee.id, 'TEST V1 affaire annulée'));
      assert.equal(await b.sequence(annee()), sequence, 'aucun numéro consommé');
    });

    // Cadrage v2, « Textes » (routes.ts:540) : l'annulation d'un brouillon, de toute origine, est refusée 409 « Un brouillon n'est
    // pas numéroté : il ne s'annule pas, il s'abandonne. », sans écriture ; l'assistante reçoit le même refus sur le sien. Écarte
    // l'ancien texte, sans issue.
    test('annulation d’un brouillon : 409 « Un brouillon n’est pas numéroté : il ne s’annule pas, il s’abandonne. » (administration, assistante sur le sien)', async () => {
      const { facture } = await surIntervention();
      await b.refuse(() => b.avoirTotal(facture.id), 409, RENVOI.annulationBrouillon, 'administration');
      const sien = await horsAffaire({ auth: b.par('AT') });
      await b.refuse(() => b.avoirTotal(sien.id, b.par('AT')), 409, RENVOI.annulationBrouillon, 'assistante, son brouillon');
    });

    // Cadrage v2, « Textes » (refusSignes : renvoi pour une facture seulement, sans promesse pour un signe venu d'un devis ; C1 du
    // contrôle ; R-352-2 de l'avis) et T2 du contrôle. Contrôle de la facture électronique activé, client « B2B France » :
    //  - brouillon hors affaire saisi à la main avec « ⌀ » : émission refusée 409 au texte qui renvoie à l'abandon, sans numéro ;
    //    abandonné, puis recréé en « Ø », il s'émet au rang suivant (la voie que le renvoi promet) ;
    //  - facture au temps passé d'un devis signé dont la ligne porte « ⌀ » : même refus ; abandonnée et recréée, la nouvelle
    //    facture reprend la désignation du devis signé, « ⌀ » compris, et reçoit le même refus (le cas que le texte annonce :
    //    « reviendrait telle quelle ») ; R-352-2 reste une limite écrite, question D à Nelson.
    // Lectures écartées : un refus sans renvoi ; une promesse que recréer le brouillon corrige le signe d'un devis signé ; une
    // recréation au temps passé qui corrigerait ou retirerait le signe du devis.
    test('signe refusé par le contrôle de la facture électronique : le refus renvoie à l’abandon ; saisi à la main, recréé sans le signe, la facture s’émet ; repris d’un devis signé (temps passé), abandonné et recréé, il revient tel quel et le même refus suit (R-352-2)', async () => {
      const SIREN = '732829320';
      await b.ok(b.appeler('put', '/company', { siren: SIREN, tvaIntra: `FR44${SIREN}`, adresseReceptionStatuts: `${SIREN}_STATUTS` }));
      const uniteHeure = l.unite('h V1');
      await l.creerCorrespondance(uniteHeure, 'HUR');
      // Unité de la ligne d'une facture au temps passé (« heure », reprise du devis : lignesTva.ts, uniteReprise), rattachée à son
      // code : sans elle, le refus « code d'unité manquant » précéderait celui du signe.
      await l.creerCorrespondance('heure', 'HUR');
      let client;
      for (let essai = 1; ; essai += 1) {
        const s = b.sirenLibre();
        const res = await b.appeler('post', '/clients', { raisonSociale: `TEST V1 B2B ${b.suffixe()}`, typeClient: 'B2B_FRANCE', siren: s, adresseFacturationElectronique: s });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Facturation V1 ${b.suffixe()}`, adresse: '5 rue des Signes', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      await b.ok(b.appeler('put', '/company', { controleFactureElectronique: true }));
      try {
        const saisie = await b.ok(b.appeler('post', '/factures', { clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST V1 signes',
          lignes: [{ designation: 'TEST V1 tube ⌀ 22', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, unite: uniteHeure }] }), 201);
        const sequence = await b.sequence(annee());
        await b.refuse(() => b.emettre(saisie.id), 409, RENVOI.signe('« ⌀ » (ligne 1), à remplacer par « Ø »'), 'signe saisi à la main');
        assert.equal(await b.sequence(annee()), sequence, 'aucun numéro pris');
        await abandonne(saisie.id, 'TEST V1 désignation à corriger');
        const corrigee = await b.ok(b.appeler('post', '/factures', { clientId: client.id, dateEmission: fr(b.jour), dateEcheance: fr(b.jour), origine: 'HORS_AFFAIRE', motifHorsAffaire: 'TEST V1 signes',
          lignes: [{ designation: 'TEST V1 tube Ø 22', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20, unite: uniteHeure }] }), 201);
        assert.equal(rang((await b.emise(corrigee.id)).numero), sequence + 1, 'recréée sans le signe : émise au rang suivant');

        const { intervention } = await chaineTempsPasse({ client, heures: ['1'], designation: 'TEST V1 main d’œuvre ⌀ 22' });
        const premiere = await factureTempsPasse(intervention.id);
        const [lignePremiere] = await b.lignesFacture(premiere.id);
        assert.match(lignePremiere.designation, /⌀/, 'la désignation du devis signé est reprise');
        const refus = await b.emettre(premiere.id);
        assert.equal(refus.status, 409, JSON.stringify(refus.body));
        assert.match(refus.body.error, /^Contrôle de la facture électronique : émission refusée, le Factur-X n’imprimerait pas ce signe : « ⌀ » \(ligne 1\), à remplacer par « Ø »\./);
        assert.ok(refus.body.error.endsWith(' : abandonnez le brouillon, puis recréez la facture ; une désignation reprise d’un devis signé (facture au temps passé) reviendrait telle quelle.'), refus.body.error);
        await abandonne(premiere.id, 'TEST V1 signe du devis');
        const seconde = await factureTempsPasse(intervention.id);
        const [ligneSeconde] = await b.lignesFacture(seconde.id);
        assert.equal(ligneSeconde.designation, lignePremiere.designation, 'recréée : la désignation du devis signé revient telle quelle');
        await b.refuse(() => b.emettre(seconde.id), 409, refus.body.error, 'recréée : le même refus');
      } finally {
        await b.ok(b.appeler('put', '/company', { controleFactureElectronique: false }));
      }
    });

    // ==================================================================================================================
    // Gardes en base (avis, point 3 ; cadrage v2, « Base »), par SQL direct dans des transactions annulées.
    // ==================================================================================================================

    // Migration 20270102200000_abandon_tout_brouillon, point 1 : la base admet l'abandon d'un brouillon d'une autre origine que
    // l'échéance (intervention, hors affaire), ce que la contrainte d'avant refusait ; elle refuse ABANDONNEE sur un brouillon
    // hors affaire numéroté ou scellé, et sur un avoir brouillon hors affaire (23514, Facture_abandon_check). Écarte une
    // contrainte qui ne garderait que l'origine, ou plus rien.
    test('base : abandon d’une autre origine admis en SQL direct ; Facture_abandon_check refuse un brouillon numéroté, scellé, et un avoir brouillon (23514)', async () => {
      const abandonSql = (id) => sql('UPDATE "Facture" SET "statut" = \'ABANDONNEE\' WHERE "id" = $1', [id]);
      const { facture: fIntervention } = await surIntervention();
      const fHorsAffaire = await horsAffaire();
      await admisSql(abandonSql(fIntervention.id), 'brouillon d’intervention abandonné en SQL');
      await admisSql(abandonSql(fHorsAffaire.id), 'brouillon hors affaire abandonné en SQL');
      const attendu = ['23514', 'Facture_abandon_check'];
      const numerote = await refusSql([sql('UPDATE "Facture" SET "numero" = $2 WHERE "id" = $1', [fHorsAffaire.id, `TEST-V1-${b.suffixe()}`]), abandonSql(fHorsAffaire.id)], 'brouillon hors affaire numéroté abandonné');
      assert.deepEqual([numerote.code, numerote.constraint], attendu, JSON.stringify(numerote));
      const scelle = await refusSql([sql('UPDATE "Facture" SET "ecrituresScellees" = true WHERE "id" = $1', [fHorsAffaire.id]), abandonSql(fHorsAffaire.id)], 'brouillon hors affaire scellé abandonné');
      assert.deepEqual([scelle.code, scelle.constraint], attendu, JSON.stringify(scelle));
      const origine = await b.emise((await horsAffaire()).id);
      const idAvoir = randomUUID();
      const avoirBrouillon = sql(`INSERT INTO "Facture" SELECT (jsonb_populate_record(NULL::"Facture", to_jsonb(f) || jsonb_build_object('id', $2::text, 'type', 'AVOIR',
        'factureOrigineId', $3::text, 'totalHt', 1, 'totalTva', 0.2, 'totalTtc', 1.2))).* FROM "Facture" f WHERE f."id" = $1`, [fHorsAffaire.id, idAvoir, origine.id]);
      await admisSql([avoirBrouillon], 'témoin : avoir brouillon hors affaire écrit en SQL', { immediat: false });
      const avoir = await refusSql([avoirBrouillon, abandonSql(idAvoir)], 'avoir brouillon hors affaire abandonné', { immediat: false });
      assert.deepEqual([avoir.code, avoir.constraint], attendu, JSON.stringify(avoir));
      assert.deepEqual([(await b.facture(fIntervention.id)).statut, (await b.facture(fHorsAffaire.id)).statut, (await b.facture(fHorsAffaire.id)).numero], ['BROUILLON', 'BROUILLON', null], 'transactions annulées : rien n’est resté');
    });

    // Avis, § 6, point 3 : sur une pièce d'une autre origine que l'échéance, le cycle des pièces refuse émise → ABANDONNEE et le
    // retour d'un brouillon abandonné à BROUILLON ou EMISE ; une ligne et une écriture ne s'ajoutent pas à un brouillon abandonné,
    // sa ligne ne se modifie pas ; ni la pièce ni son journal ne se suppriment, et le journal ne se réécrit pas. Témoins : la même
    // ligne et la même écriture s'ajoutent à un brouillon. Écarte des gardes de CR-S2 limitées à l'échéance.
    test('base : autre origine — émise → ABANDONNEE et retour à BROUILLON ou EMISE refusés ; ligne, écriture, suppression de la pièce ou de son journal refusées sur un brouillon abandonné', async () => {
      const emise = await b.emise((await horsAffaire()).id);
      const emiseAbandonnee = await refusSql(sql('UPDATE "Facture" SET "statut" = \'ABANDONNEE\' WHERE "id" = $1', [emise.id]), 'émise → ABANDONNEE');
      assert.equal(emiseAbandonnee.message, BASE.transition('EMISE', 'ABANDONNEE'));
      const { facture: f } = await surIntervention();
      await abandonne(f.id);
      const versBrouillon = await refusSql(sql('UPDATE "Facture" SET "statut" = \'BROUILLON\' WHERE "id" = $1', [f.id]), 'ABANDONNEE → BROUILLON');
      assert.match(versBrouillon.message, /hors du cycle des pièces|ne redevient jamais brouillon/, versBrouillon.message);
      assert.equal((await refusSql(sql('UPDATE "Facture" SET "statut" = \'EMISE\' WHERE "id" = $1', [f.id]), 'ABANDONNEE → EMISE')).message, BASE.transition('ABANDONNEE', 'EMISE'));
      const temoinBrouillon = await horsAffaire();
      const nouvelleLigne = (id) => sql(`INSERT INTO "FactureLigne" ("id", "factureId", "ordre", "designation", "nature", "quantite", "prixUnitaireHt", "tauxTva", "totalHt", "totalTtc")
        VALUES ($1, $2, 9, 'TEST ligne SQL V1', 'PRESTATION', 1, 10, 20, 10, 12)`, [randomUUID(), id]);
      const ecriture = (id) => sql(`INSERT INTO "EcritureFacture" ("id", "factureId", "ordre", "cle", "tauxTva", "journalCode", "compteNum", "compteLib", "debit", "credit")
        VALUES ($1, $2, 90, 'CLIENT', NULL, 'VE', '411000', 'TEST Clients', 1, 0)`, [randomUUID(), id]);
      await refusSql(nouvelleLigne(f.id), 'ligne ajoutée au brouillon abandonné');
      assert.equal((await refusSql(ecriture(f.id), 'écriture ajoutée au brouillon abandonné')).message, BASE.ecriture);
      const [{ id: ligneId }] = await b.lignesFacture(f.id);
      await refusSql(sql('UPDATE "FactureLigne" SET "designation" = \'TEST désignation SQL V1\' WHERE "id" = $1', [ligneId]), 'ligne du brouillon abandonné modifiée');
      await refusSql(sql('DELETE FROM "Facture" WHERE "id" = $1', [f.id]), 'brouillon abandonné supprimé');
      await refusSql(sql('DELETE FROM "JournalFacture" WHERE "factureId" = $1', [f.id]), 'journal du brouillon abandonné supprimé');
      await refusSql(sql('UPDATE "JournalFacture" SET "detail" = \'TEST détail réécrit\' WHERE "factureId" = $1 AND "action" = $2', [f.id, ACTION_ABANDON]), 'entrée d’abandon réécrite');
      await admisSql(nouvelleLigne(temoinBrouillon.id), 'témoin : ligne ajoutée à un brouillon', { immediat: false });
      await admisSql(ecriture(temoinBrouillon.id), 'témoin : écriture ajoutée à un brouillon', { immediat: false });
      assert.equal((await b.facture(f.id)).statut, 'ABANDONNEE');
      assert.deepEqual((await b.journalEnBase(f.id)).map((e) => e.action), ['CREATION_BROUILLON', ACTION_ABANDON], 'journal intact');
    });

    // Migration 20270102200000_abandon_tout_brouillon, point 2 (prédicat identique à FACTURE_VIVANTE, repere.ts) : définition
    // exacte de l'index ; en SQL direct, un second brouillon au temps passé de la même intervention est refusé (23505) à côté d'un
    // brouillon vivant, admis à côté d'un brouillon abandonné, et deux brouillons abandonnés coexistent ; par l'API, le brouillon
    // abandonné et la nouvelle facture coexistent (test « temps passé », plus haut). Écarte l'index d'avant (seconde facture
    // refusée à côté d'un brouillon abandonné) et un index qui ne compterait plus les brouillons.
    test('base : index Facture_temps_passe_unique — définition exacte ; un brouillon abandonné et un nouveau brouillon au temps passé coexistent, deux brouillons vivants non (23505)', async () => {
      const [{ definition }] = await b.prisma.$queryRaw`SELECT pg_get_indexdef('"Facture_temps_passe_unique"'::regclass) AS definition`;
      assert.equal(definition, INDEX_TEMPS_PASSE);
      const { intervention } = await chaineTempsPasse({ heures: ['1'] });
      const premier = await factureTempsPasse(intervention.id);
      const copie = (statut) => sql(`INSERT INTO "Facture" SELECT (jsonb_populate_record(NULL::"Facture", to_jsonb(f) || jsonb_build_object('id', $2::text, 'statut', $3::text))).*
        FROM "Facture" f WHERE f."id" = $1`, [premier.id, randomUUID(), statut]);
      const doublon = await refusSql(copie('BROUILLON'), 'second brouillon vivant au temps passé', { immediat: false });
      assert.deepEqual([doublon.code, doublon.constraint], ['23505', 'Facture_temps_passe_unique'], JSON.stringify(doublon));
      await abandonne(premier.id);
      await admisSql(copie('BROUILLON'), 'nouveau brouillon à côté du brouillon abandonné', { immediat: false });
      const second = await factureTempsPasse(intervention.id);
      await abandonne(second.id);
      const vivants = (await facturesDeLIntervention(intervention.id)).map((f) => f.statut);
      assert.deepEqual(vivants, ['ABANDONNEE', 'ABANDONNEE'], 'deux brouillons abandonnés coexistent');
      await factureTempsPasse(intervention.id);
    });

    // ==================================================================================================================
    // Concurrence : abandon et nouvelle facture au temps passé (T2 du contrôle ; cadrage v2, « Ordre et verrous »).
    // ==================================================================================================================

    // Cadrage v2 (N6 du contrôle) : l'abandon prend la facture (FOR UPDATE) puis son intervention (FOR SHARE) ; la création d'une
    // facture au temps passé prend l'intervention (FOR UPDATE). Une transaction du test tient l'intervention (FOR UPDATE) :
    //  - abandon lancé d'abord, puis création : l'abandon attend l'intervention (arbre de blocage), la création aussi ; relâchées,
    //    l'abandon passe (200), puis la création voit le brouillon abandonné et passe (201) ;
    //  - création lancée d'abord, puis abandon : la création passe la première et voit le brouillon vivant (409, au texte de
    //    l'administration), puis l'abandon passe (200) ; la facture se refait ensuite (201).
    // Puis deux paires lancées ensemble sans ordre forcé : abandon toujours 200, création 201 ou 409 (jamais 500 ni le refus de
    // l'index), au plus une facture vivante au temps passé. Écarte : un abandon qui ne prendrait pas l'intervention (il passerait
    // sans attendre la transaction qui la tient) ; un interblocage (40P01 rendu en 500) ; deux factures vivantes.
    test('concurrence : abandon et nouvelle facture au temps passé simultanés, dans les deux ordres forcés puis sans ordre : abandon 200, création 201 ou 409, jamais 500 ; au plus une facture vivante', async () => {
      const { intervention } = await chaineTempsPasse({ heures: ['1.75'] });
      const totalHt = Number(euros(temoin(['1.75']).ht));
      const creation = () => creerTempsPasse(intervention.id, totalHt);
      const vivantes = async () => (await facturesDeLIntervention(intervention.id)).filter((f) => f.statut !== 'ABANDONNEE');
      const ordreForce = async (premier, second) => {
        const tenue = await tenirVerrou(b.prisma, (tx) => tx.$queryRaw`SELECT 1 FROM "Intervention" WHERE "id" = ${intervention.id} FOR UPDATE`, { contexte: 'verrou de l’intervention tenu par le test' });
        let reponses;
        try {
          const p1 = premier().then((r) => r);
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 1 }), 'la première demande attend le verrou de l’intervention');
          const p2 = second().then((r) => r);
          assert.ok(await attendreArbre(b.sql, tenue.pid, { auMoins: 2 }), 'la seconde demande attend aussi');
          tenue.liberer();
          await tenue.fin;
          reponses = await Promise.all([p1, p2]);
        } finally {
          tenue.liberer();
          await tenue.fin.catch(() => {});
        }
        return reponses;
      };
      {
        const x = await factureTempsPasse(intervention.id);
        const [a, cr] = await ordreForce(() => abandonner(x.id, 'TEST V1 abandon concurrent'), creation);
        assert.deepEqual([a.status, cr.status], [200, 201], JSON.stringify([a.body, cr.body]));
        assert.deepEqual((await vivantes()).map((f) => [f.id, f.statut]), [[cr.body.id, 'BROUILLON']]);
      }
      {
        const [x] = await vivantes();
        const [cr, a] = await ordreForce(creation, () => abandonner(x.id, 'TEST V1 abandon concurrent'));
        assert.deepEqual([cr.status, cr.body.error, a.status], [409, RENVOI.tempsPasseAdministration('brouillon'), 200], JSON.stringify([cr.body, a.body]));
        assert.deepEqual(await vivantes(), []);
        assert.equal((await b.ok(creation(), 201)).tempsPasse, true, 'la facture se refait ensuite');
      }
      for (let tour = 1; tour <= 2; tour += 1) {
        const [x] = await vivantes();
        const [a, cr] = await Promise.all([abandonner(x.id, 'TEST V1 abandon concurrent').then((r) => r), creation().then((r) => r)]);
        assert.equal(a.status, 200, `tour ${tour} : ${JSON.stringify(a.body)}`);
        assert.ok([201, 409].includes(cr.status), `tour ${tour} : ${cr.status} ${JSON.stringify(cr.body)}`);
        if (cr.status === 409) assert.equal(cr.body.error, RENVOI.tempsPasseAdministration('brouillon'), `tour ${tour} : refus de l’API, et non de l’index`);
        assert.ok((await vivantes()).length <= 1, `tour ${tour} : au plus une facture vivante`);
        if (cr.status === 409) await b.ok(creation(), 201);
      }
    });
  });
}

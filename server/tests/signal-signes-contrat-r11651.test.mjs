// Lot R-1165-1 : signal, sur la fiche du contrat récurrent, des signes que le PDF ordinaire de ses factures imprimerait « ? »
// (issue #1146 ; cadrage v1, commentaire 8291944797, et v2, commentaire 8292187473, qui remplace la v1 sur les points qu'elle
// cite : C1, C2, N1 à N12, T1 à T3).
//
// Décisions appliquées :
//  - réponse de Nelson du 01-01-2027 (21:56:55 UTC) à la carte R-1165-1, « Signal sur le contrat, consigne avoir » (c. 8291886391),
//    dont l'option dit : « Un petit lot signale les signes sur l'écran du contrat récurrent ; pour l'avoir partiel, une consigne
//    d'installation demande de relire ses lignes. » ; réserve visée : R-1165-1 de l'avis de l'expert-comptable sur #1165 (la
//    facturation automatique crée et émet ses factures sans brouillon visible, donc sans le signal de R-1157-2) ;
//  - avis de l'expert-comptable sur FE-3b (#1149, § 2.5) : remplacements ⌀ et ∅ en Ø, ℃ en °C, ㎡ en m², ㎥ en m³ (les seuls) ;
//  - choix par défaut du cadrage v2, à confirmer : lignes lues (C1 : toute ligne dont un jour reste à facturer, d'après sa fin de
//    facturation et le registre des échéances non annulées ; aucune ligne lue : null) ; « ligne n du contrat » = rang dans le
//    tableau des lignes, trié par ordre sans trou (N1) ; adresse de livraison lue dès qu'une ligne lue est un article (N8) ; pas
//    de marque « (l’émission sera refusée) » sur le contrat (N7).
//
// Critères du cadrage (v1, « Critères observables », réécrits par la v2), chacun éprouvé ici :
//  1. une ligne facturable qui porte « 12 ㎡ » : signal avec « ligne n du contrat » et « à remplacer par « m² » » ; après clôture
//     de la ligne au dernier jour déjà facturé (ou son retrait si rien ne l'est) et ajout d'une ligne corrigée à partir du
//     lendemain, le signal disparaît ;
//  2. une ligne close dont tous les jours sont facturés, ou retirée, ne donne plus de signal ; une ligne close dont une période
//     reste due le donne encore ;
//  3. un signe du pied de page de la société est nommé « société » ; le client « Łódź » est nommé « client » ;
//  4. un contrat entièrement facturé, annulé, ou une location financée : null ;
//  5. les sept autres types de compte : 403 ; une clé d'intégration : 401 (garde inchangée) ;
//  6. le passage automatique et ses refus sont inchangés (non bloquant) ; T1 : une facture émise par le passage automatique, PDF
//     relu : tout « ? » imprimé correspond à un signe signalé sur la fiche.
// Et, des textes lus (v1, point 1 ; v2, points 5 et 6) : société (en-tête et pied), client (raison sociale de la fiche, adresse
// du site de facturation), désignation de chaque ligne lue et son unité quand la quantité diffère de 1, lieu des travaux et
// adresse de livraison dans les seuls cas imprimés, mention de régularisation pour une ligne à prix annuel facturée plus souvent
// qu'une fois par an, mentions légales et CGV de la version active publiée, indemnité selon le type du client.
//
// Textes attendus : ceux du cadrage v2 (points 2 et 4), écrits ici en clair, apostrophe typographique (comme le signal du
// brouillon, signal-signes-pdf-r11572.test.mjs). Suite du signal : depuis le lot R-1168-1 (réponse de Nelson du 02-01-2027,
// « Corriger le seul texte de la ligne » ; cadrage v2 de ce lot, #1146 c. 8295463027, point 6, texte exact ; C2 de son contrôle de
// cohérence), elle renvoie à « Corriger le texte » sur la fiche (inversion voulue du texte cité). Le parcours des critères 1 et 2
// (clôture au dernier jour facturé, puis ligne corrigée) reste valable et reste éprouvé ici ; la correction du texte d'une ligne,
// close comprise, et la disparition du signal qui la suit le sont par contrats-recurrents-texte-ligne.test.mjs. Forme des entrées (ordre d'impression, trois lieux puis « , … », dix signes
// puis « ; … », singulier) : celle de listeSignes, commune au refus de FE-3c-3 et au signal du brouillon.
//
// Aucun montant n'est calculé ni changé par ce lot : ce fichier ne porte pas de témoin de montants.
//
// Fichier propre au lot, sur sa base jetable copiée du modèle migré (banc d'aides/facture-echeance.mjs) ; sans TEST_DATABASE_URL,
// la partie HTTP s'annonce ignorée : un SKIP n'est pas une réussite. Les fonctions pures de
// src/domaines/contratsRecurrents/signalSignesContrat.ts sont appelées depuis le serveur compilé, sans base.
import assert from 'node:assert/strict';
import test, { afterEach, before, describe } from 'node:test';
import { ADMINISTRATION, ASSISTANTES, AUTRES_TYPES, MENTION_REGULARISATION_DEFAUT, REFUS, banc, fr } from './aides/facture-echeance.mjs';
import { outilsFe2b } from './aides/lignes-tva-zero.mjs';

const TITRE_PUR = 'Lot R-1165-1 : signes que les factures d’un contrat récurrent imprimeraient « ? », fonctions du serveur compilé (lignes lues, textes lus, lieux, texte du signal)';
const TITRE = 'Lot R-1165-1 : signal `signalSignesPdf` de la fiche du contrat récurrent (GET /api/contrats-recurrents/:id ; lignes lues, lieux, droits, passage automatique et PDF émis)';

// ---------------------------------------------------------------------------------------------------------------------------
// Textes attendus (cadrage v2, points 2 et 4)
// ---------------------------------------------------------------------------------------------------------------------------
const PREFIXE = 'Les factures de ce contrat imprimeraient « ? » à la place de ';
const SUITE = 'Corrigez le texte là où il se saisit : la désignation et l’unité d’une ligne du contrat par « Corriger le texte », sur cette fiche ; le client, et le site du contrat de maintenance rattaché, sur la fiche du client ; la société, les mentions légales et la mention de régularisation dans l’administration.';
const SIGNAL = {
  un: (e) => `${PREFIXE}ce signe : ${e}. ${SUITE}`,
  plusieurs: (entrees, suite = false) => `${PREFIXE}ces signes : ${entrees.join(' ; ')}${suite ? ' ; …' : ''}. ${SUITE}`,
};
const VERS = (remplacement) => `à remplacer par « ${remplacement} »`;
const RETIRER = 'à retirer ou à écrire en toutes lettres';
const nomme = (signe, lieux, consigne) => `« ${signe} » (${lieux}), ${consigne}`;
const L = (n) => `ligne ${n} du contrat`;
const LIEUX = {
  societe: 'société', client: 'client', mentions: 'mentions légales et CGV', regularisation: 'mention de régularisation (paramètres)',
  travaux: 'lieu des travaux', livraison: 'adresse de livraison',
};

// ===========================================================================================================================
// Sans base : fonctions de signalSignesContrat.js (serveur compilé)
// ===========================================================================================================================
const SOCIETE_LUE = {
  raisonSociale: 'TEST Société R-1165-1', nomCommercial: 'TEST Enseigne R-1165-1', siret: '73282932000074', tvaIntra: 'FR44732829320',
  adresse: '1 place des Contrats', codePostal: '14000', ville: 'Caen', codePays: 'FR', telephone: '02 31 00 00 00', email: 'contact@iris.test',
  siteWeb: 'https://iris.test', piedFacture: 'TEST Pied de facture R-1165-1', couleurPrimaire: null, logoDocumentId: null, siren: '732829320',
  adresseReceptionStatuts: '732829320_STATUTS',
};
const FACTURATION = { adresse: '3 rue des Échéances', complementAdresse: 'Bâtiment B', codePostal: '75011', ville: 'Paris', codePays: 'FR' };
const SITE_TRAVAUX = { id: 'site-travaux', adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô', codePays: 'FR' };
const MENTIONS = { mentions: 'TEST Mentions R-1165-1', cgv: 'TEST CGV R-1165-1', penalites: 'TEST Pénalités R-1165-1', escompte: 'TEST Escompte R-1165-1', indemniteForfaitaire: 'TEST Indemnité R-1165-1' };
const LIEU_TRAVAUX_IMPRIME = 'Lieu des travaux : 8 allée des Travaux, Porte 2, 50000 Saint-Lô';
const LIVRAISON_IMPRIMEE = 'Adresse de livraison : 8 allée des Travaux, Porte 2, 50000 Saint-Lô';

describe(TITRE_PUR, () => {
  let s; let id;
  before(async () => {
    s = await import('../dist/src/domaines/contratsRecurrents/signalSignesContrat.js');
    id = await import('../dist/src/domaines/documents/identite.js');
  });

  // Ligne et contrat tels que la fiche les lit (ContratRecurrent et ses lignes, dates en AAAA-MM-JJ). Contrat de maintenance
  // mensuel à échoir, sans engagement, commencé le 01-01-2025 ; lignes de prestation au prix mensuel, quantité 1, sans fin.
  const ligne = (ordre, extra = {}) => ({
    id: `ligne-${ordre}`, ordre, designation: `TEST Maintenance R-1165-1 ${ordre + 1}`, quantite: '1', unite: null, tauxTva: '20', periodePrix: 'MOIS',
    nature: 'PRESTATION', dateDebut: '2025-01-01', dateFin: null, ...extra,
  });
  const contrat = ({ lignes = [ligne(0)], ...extra } = {}) => ({
    statut: 'ACTIF', type: 'MAINTENANCE', tauxRemise: null, dateDebut: '2025-01-01', periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
    dureeEngagementMois: null, reconductionTacite: null, resiliationEffetLe: null, resiliationJusquAuTerme: null, resiliationTermeLe: null, ...extra, lignes,
  });
  // Entrée de textesContrat / signalSignesContrat : société normalisée (identiteNormalisee, comme la fiche), client professionnel
  // « B2B France » avec son site de facturation, sans contrat de maintenance rattaché, mentions publiées, sans mention de
  // régularisation ; `derniers` : dernier jour facturé de chaque ligne (échéances non annulées).
  const entree = ({ c = contrat(), derniers = {}, societe = {}, client = {}, siteMaintenance = null, mentions = MENTIONS, mentionRegularisation = null } = {}) => ({
    contrat: c, derniersJoursFactures: new Map(Object.entries(derniers)), societe: id.identiteNormalisee({ ...SOCIETE_LUE, ...societe }),
    client: { raisonSociale: 'TEST Client R-1165-1', typeClient: 'B2B_FRANCE', facturation: { ...FACTURATION }, facturationId: 'site-facturation', ...client },
    siteMaintenance, mentions, mentionRegularisation,
  });
  const lieux = (textes, lieu) => textes.filter((t) => t.lieu === lieu).map((t) => t.texte);
  const idsLus = (c, derniers = {}) => s.lignesLues(c, new Map(Object.entries(derniers))).map((l) => l.id);

  // Cadrage v2, points 2 et 4, et N1 : textes exacts, exportés tels quels (le test ci-dessous les écrit en clair : un texte changé
  // dans le code se voit aux deux endroits). Lectures écartées : le préfixe ou la suite du brouillon (« Le PDF de la facture
  // imprimera… ») ; la suite de la v1 (« elle se clôture puis se remplace par une nouvelle ligne ») ; la suite d'avant le lot
  // R-1168-1 (« une ligne du contrat ne se modifie pas : clôturez-la… ; une ligne déjà close ne se corrige plus ») ; ligne comptée
  // depuis 0.
  test('textes exportés : préfixe et suite du cadrage v2 (apostrophe typographique), « ligne n du contrat » compté depuis 1', () => {
    assert.equal(s.PREFIXE_SIGNES_CONTRAT, PREFIXE);
    assert.equal(s.SUITE_SIGNES_CONTRAT, SUITE);
    assert.deepEqual([s.lieuLigneContrat(0), s.lieuLigneContrat(1), s.lieuLigneContrat(11)], ['ligne 1 du contrat', 'ligne 2 du contrat', 'ligne 12 du contrat']);
  });

  // Cadrage v1, point 1, et v2, point 6 : textes lus comme la création d'une facture d'échéance les copierait et comme le PDF
  // ordinaire les imprime, dans l'ordre de l'impression (société, client, lignes, en-tête, mentions, pied) : société (raison
  // sociale, nom commercial, adresse, code postal, ville, téléphone, e-mail, site web ; pied en dernier) ; client (raison sociale
  // de la fiche, adresse, complément, code postal, ville du site de facturation) ; ligne n du contrat (désignation ; unité quand
  // la quantité diffère de 1 ; mention de régularisation après une ligne à prix annuel facturée par mois) ; adresse de livraison
  // (professionnel, une ligne d'article lue, site du contrat de maintenance distinct du site de facturation) ; mentions légales et
  // CGV (mentions, CGV, pénalités, escompte, indemnité). Contrat professionnel de deux lignes de prestation et une ligne d'article.
  // Lectures écartées : unité lue à la quantité 1 (ligne 1, « h ») ; mention de régularisation sans ligne à prix annuel, ou une
  // fois par ligne à prix mensuel ; lieu « ligne n » du brouillon ; ligne comptée depuis 0 ; référence du bon de commande ou mention
  // de l'engagement restant lues (aucune facture d'échéance n'en porte) ; SIRET, numéro de TVA, pays lus ; lieu des travaux pour un
  // professionnel ; nom commercial lu deux fois quand il égale la raison sociale.
  test('textesContrat : chaque texte lu, dans l’ordre de l’impression, avec son lieu (société, client, ligne n du contrat, unité si la quantité diffère de 1, mention de régularisation, adresse de livraison, mentions légales et CGV, pied)', () => {
    const e = entree({
      c: contrat({
        lignes: [
          ligne(0, { unite: 'h' }),
          ligne(1, { designation: 'TEST Dalles R-1165-1', quantite: '12', unite: 'm2', nature: 'ARTICLE' }),
          ligne(2, { designation: 'TEST Maintenance annuelle R-1165-1', periodePrix: 'AN' }),
        ],
      }),
      siteMaintenance: { ...SITE_TRAVAUX }, mentionRegularisation: 'TEST Régularisation {prix annuel}',
    });
    assert.deepEqual(s.textesContrat(e), [
      ...['TEST Société R-1165-1', 'TEST Enseigne R-1165-1', '1 place des Contrats', '14000', 'Caen', '02 31 00 00 00', 'contact@iris.test', 'https://iris.test'].map((texte) => ({ texte, lieu: 'société' })),
      ...['TEST Client R-1165-1', '3 rue des Échéances', 'Bâtiment B', '75011', 'Paris'].map((texte) => ({ texte, lieu: 'client' })),
      { texte: 'TEST Maintenance R-1165-1 1', lieu: L(1) },
      { texte: 'TEST Dalles R-1165-1', lieu: L(2) }, { texte: 'm2', lieu: L(2) },
      { texte: 'TEST Maintenance annuelle R-1165-1', lieu: L(3) }, { texte: 'TEST Régularisation {prix annuel}', lieu: LIEUX.regularisation },
      { texte: LIVRAISON_IMPRIMEE, lieu: LIEUX.livraison },
      ...['TEST Mentions R-1165-1', 'TEST CGV R-1165-1', 'TEST Pénalités R-1165-1', 'TEST Escompte R-1165-1', 'Indemnité forfaitaire pour frais de recouvrement : TEST Indemnité R-1165-1'].map((texte) => ({ texte, lieu: LIEUX.mentions })),
      { texte: 'TEST Pied de facture R-1165-1', lieu: 'société' },
    ]);
    const sansEnseigne = s.textesContrat(entree({ societe: { nomCommercial: 'TEST Société R-1165-1' }, mentions: null }));
    assert.deepEqual(lieux(sansEnseigne, 'société').slice(0, 2), ['TEST Société R-1165-1', '1 place des Contrats'], 'nom commercial égal à la raison sociale : lu une fois');
    assert.deepEqual(lieux(sansEnseigne, LIEUX.mentions), [], 'sans mentions publiées : rien');
  });

  // C1 du cadrage v2 (choix par défaut, à confirmer) : est lue toute ligne dont un jour reste à facturer, d'après sa fin de
  // facturation (date de fin, bornée par la fin d'engagement sans reconduction tacite et par la date d'effet d'une résiliation) et
  // le dernier jour facturé par une échéance non annulée. Cas : sans fin (lue, même facturée) ; retirée, fin la veille du début
  // (non lue) ; close, tous ses jours facturés (non lue) ; close, rien de facturé (lue) ; close, une période due non facturée (lue :
  // cas d'un terme échu dont la date prévue tombait un jour non ouvré, facture attendue au jour ouvré suivant) ; sans fin, bornée par
  // l'engagement sans reconduction ou par la résiliation (non lue une fois la borne facturée, lue avant) ; contrat annulé et
  // location financée (aucune ligne). Lectures écartées : ligne close toujours exclue (v1 : « date de fin au jour civil ou après ») ;
  // ligne close toujours lue ; « dernier jour facturé ≤ fin » (la ligne entièrement facturée resterait lue) ; ligne sans fin exclue
  // une fois facturée ; borne du contrat ignorée ; contrat annulé ou location lus.
  test('lignesLues : sans fin lue ; retirée non lue ; close entièrement facturée non lue ; close avec une période due non facturée lue (terme échu, jour non ouvré) ; borne d’engagement et de résiliation ; contrat annulé et location financée : aucune', () => {
    const lignes = [
      ligne(0, { id: 'sans-fin' }),
      ligne(1, { id: 'retiree', dateDebut: '2025-03-01', dateFin: '2025-02-28' }),
      ligne(2, { id: 'close-facturee', dateFin: '2026-12-31' }),
      ligne(3, { id: 'close-rien', dateFin: '2026-12-31' }),
      ligne(4, { id: 'close-due', dateFin: '2026-12-31' }),
    ];
    const c = contrat({ terme: 'ECHU', lignes });
    const derniers = { 'sans-fin': '2026-12-31', 'close-facturee': '2026-12-31', 'close-due': '2026-11-30' };
    assert.deepEqual(idsLus(c, derniers), ['sans-fin', 'close-rien', 'close-due']);
    assert.deepEqual(idsLus(c, { ...derniers, 'close-due': '2026-12-31' }), ['sans-fin', 'close-rien'], 'dernière période facturée : la ligne close n’est plus lue');
    assert.deepEqual(idsLus(c, { ...derniers, 'close-due': null }), ['sans-fin', 'close-rien', 'close-due'], 'dernier jour nul : rien de facturé, lue');
    // Fin d'engagement sans reconduction tacite (veille du même jour, 12 mois plus tard : 31-12-2025) et date d'effet d'une résiliation.
    const engage = contrat({ dureeEngagementMois: 12, reconductionTacite: false, lignes: [ligne(0, { id: 'bornee' })] });
    assert.deepEqual(idsLus(engage, { bornee: '2025-11-30' }), ['bornee'], 'engagement : un mois reste à facturer');
    assert.deepEqual(idsLus(engage, { bornee: '2025-12-31' }), [], 'engagement : fin de l’engagement facturée, non lue');
    assert.deepEqual(idsLus(contrat({ dureeEngagementMois: 12, reconductionTacite: true, lignes: [ligne(0, { id: 'reconduite' })] }), { reconduite: '2025-12-31' }), ['reconduite'], 'reconduction tacite : pas de borne, lue');
    const resilie = contrat({ resiliationEffetLe: '2025-06-15', lignes: [ligne(0, { id: 'resiliee' })] });
    assert.deepEqual(idsLus(resilie, { resiliee: '2025-05-31' }), ['resiliee'], 'résiliation : jours dus jusqu’à la date d’effet');
    assert.deepEqual(idsLus(resilie, { resiliee: '2025-06-15' }), [], 'résiliation : facturée jusqu’à la date d’effet, non lue');
    assert.deepEqual(idsLus(contrat({ statut: 'ANNULE', lignes }), {}), [], 'contrat annulé : aucune ligne');
    assert.deepEqual(idsLus(contrat({ type: 'LOCATION', lignes }), {}), [], 'location financée : aucune ligne');
    assert.deepEqual(idsLus(contrat({ statut: 'TERMINE', lignes: [ligne(0, { id: 'terminee', dateFin: '2026-12-31' })] }), { terminee: '2026-11-30' }), ['terminee'], 'contrat clôturé dont une période reste due : lue');
  });

  // C1 et N1 du cadrage v2 : seules les lignes lues sont examinées ; « ligne n du contrat » est le rang dans le tableau des lignes
  // (ordre + 1, lignes retirées comprises, sans trou), et non le rang parmi les lignes lues. Ligne 1 retirée et ligne 2 close
  // entièrement facturée, portant chacune un signe : ni l'une ni l'autre n'est nommée ; ligne 3 (lue) nommée « ligne 3 du contrat ».
  // Lectures écartées : toutes les lignes examinées ; rang compté parmi les lignes lues (« ligne 1 du contrat »).
  test('signalSignesContrat : lignes non lues jamais examinées ; « ligne n du contrat » = rang dans le tableau (lignes retirées comprises)', () => {
    const e = entree({
      c: contrat({ lignes: [
        ligne(0, { designation: 'TEST retirée ⌀', dateDebut: '2025-03-01', dateFin: '2025-02-28' }),
        ligne(1, { designation: 'TEST close ℃', dateFin: '2025-06-30' }),
        ligne(2, { designation: 'TEST lue 12 ㎡' }),
      ] }),
      derniers: { 'ligne-1': '2025-06-30' },
    });
    assert.equal(s.signalSignesContrat(e), SIGNAL.un(nomme('㎡', L(3), VERS('m²'))));
  });

  // Texte exact du cadrage v2 (point 4) pour « ㎡ » à la ligne 1, puis pluriel (« ces signes ») pour le pied de la société et le
  // client « Łódź » (critère 3 de la v1). Aucun signe : null. Lectures écartées : ligne comptée depuis 0 ; signe sans guillemets (v1) ;
  // pluriel figé ; suite du brouillon ; signal sans signe ; lettre « ź » (imprimée « z », N3 de #1165) nommée ; « ó » nommé.
  test('signalSignesContrat : texte exact du cadrage v2 pour « ㎡ » (ligne 1 du contrat) ; pied « ⌀ » nommé « société » et client « Łódź » nommé « client », au pluriel ; null sans signe', () => {
    assert.equal(s.signalSignesContrat(entree({ c: contrat({ lignes: [ligne(0, { designation: 'TEST Dalle 12 ㎡' })] }) })),
      'Les factures de ce contrat imprimeraient « ? » à la place de ce signe : « ㎡ » (ligne 1 du contrat), à remplacer par « m² ». Corrigez le texte là où il se saisit : la désignation et l’unité d’une ligne du contrat par « Corriger le texte », sur cette fiche ; le client, et le site du contrat de maintenance rattaché, sur la fiche du client ; la société, les mentions légales et la mention de régularisation dans l’administration.');
    assert.equal(s.signalSignesContrat(entree({ societe: { piedFacture: 'TEST Pied ⌀ 22' }, client: { raisonSociale: 'TEST Łódź R-1165-1' } })),
      SIGNAL.plusieurs([nomme('Ł', 'client', RETIRER), nomme('⌀', 'société', VERS('Ø'))]));
    assert.equal(s.signalSignesContrat(entree()), null, 'aucun signe : null');
  });

  // Consignes de #1165 et de l'avis, § 2.5 (cadrage v1, point 2 : « liste et remplacements de #1165 ») : ⌀ et ∅ → Ø, ℃ → °C, ㎡ →
  // m², ㎥ → m³, tout autre signe (Ω, émoji) « à retirer ou à écrire en toutes lettres » ; ordre de la première rencontre ; un lieu
  // une fois par signe (désignation et unité de la même ligne) ; aucun signal pour ce que WinAnsi imprime (é, €, œ, « », ’, µ, ½, m²)
  // ou remplace par un équivalent (≤, μ, espaces typographiques), ni pour un « ? » saisi. Lectures écartées : remplacement inventé ;
  // lieu répété ; ordre alphabétique ; tout caractère hors ASCII signalé ; normaliseur du Factur-X (Ω signalé par le PDF ordinaire).
  test('signalSignesContrat : consignes (⌀ ∅ → Ø, ℃ → °C, ㎡ → m², ㎥ → m³ ; Ω et émoji à retirer ou à écrire en toutes lettres), ordre de rencontre, un lieu une fois ; é € œ « » ’ µ ½ m² ≤ μ espaces typographiques et « ? » sans signal', () => {
    const e = entree({ c: contrat({ lignes: [
      ligne(0, { designation: 'TEST ⌀ 22 ∅ 60 ℃ 🔧', quantite: '12', unite: '㎡' }),
      ligne(1, { designation: 'TEST ㎥ ⌀ 10 Ω', quantite: '2', unite: '⌀' }),
      ligne(2, { designation: 'TEST é € œ « » ’ µ ½ m² ≤ 10 μF 2\u202F€\u2009x ?' }),
    ] }) });
    assert.equal(s.signalSignesContrat(e), SIGNAL.plusieurs([
      nomme('⌀', `${L(1)}, ${L(2)}`, VERS('Ø')), nomme('∅', L(1), VERS('Ø')), nomme('℃', L(1), VERS('°C')), nomme('🔧', L(1), RETIRER),
      nomme('㎡', L(1), VERS('m²')), nomme('㎥', L(2), VERS('m³')), nomme('Ω', L(2), RETIRER),
    ]));
  });

  // Forme des entrées de listeSignes (commune à #1165) : trois lieux au plus puis « , … », dix signes au plus puis « ; … ». Lectures
  // écartées : quatre lieux nommés ; « , … » à trois lieux exacts ; onze signes nommés ; dix sans « ; … » quand il y en a onze.
  test('signalSignesContrat : trois lieux au plus puis « , … », dix signes au plus puis « ; … »', () => {
    const tubes = (n) => Array.from({ length: n }, (_, i) => ligne(i, { designation: `TEST tube ⌀ ${12 + 2 * i}` }));
    assert.equal(s.signalSignesContrat(entree({ c: contrat({ lignes: tubes(3) }) })), SIGNAL.un(nomme('⌀', `${L(1)}, ${L(2)}, ${L(3)}`, VERS('Ø'))));
    assert.equal(s.signalSignesContrat(entree({ c: contrat({ lignes: tubes(4) }) })), SIGNAL.un(nomme('⌀', `${L(1)}, ${L(2)}, ${L(3)}, …`, VERS('Ø'))));
    const dix = ['⌀', '∅', '℃', '㎡', '㎥', '🔧', '🔨', '🚿', '💧', '🔥'];
    const consignes = [VERS('Ø'), VERS('Ø'), VERS('°C'), VERS('m²'), VERS('m³'), RETIRER, RETIRER, RETIRER, RETIRER, RETIRER];
    const entrees = dix.map((signe, i) => nomme(signe, L(1), consignes[i]));
    assert.equal(s.signalSignesContrat(entree({ c: contrat({ lignes: [ligne(0, { designation: `TEST ${dix.join(' ')}` })] }) })), SIGNAL.plusieurs(entrees));
    assert.equal(s.signalSignesContrat(entree({ c: contrat({ lignes: [ligne(0, { designation: `TEST ${dix.join(' ')} ⚡` })] }) })), SIGNAL.plusieurs(entrees, true));
  });

  // Cadrage v1, point 1 (« unité quand la quantité diffère de 1, imprimée dans la désignation ») : l'unité « ㎡ » n'est lue qu'à une
  // quantité différente de 1 (12 ; 1,5 ; 0,5), jamais à 1 (écrite « 1 » ou « 1.000 »). Lectures écartées : unité toujours lue ;
  // unité jamais lue ; quantité comparée en texte (« 1.000 » pris pour différente de 1).
  test('signalSignesContrat : unité lue seulement quand la quantité diffère de 1 (12, 1,5, 0,5 : lue ; 1 et 1.000 : non)', () => {
    const avec = (quantite) => s.signalSignesContrat(entree({ c: contrat({ lignes: [ligne(0, { quantite, unite: '㎡' })] }) }));
    for (const quantite of ['12', '1.5', '0.5']) assert.equal(avec(quantite), SIGNAL.un(nomme('㎡', L(1), VERS('m²'))), `quantité ${quantite} : unité lue`);
    for (const quantite of ['1', '1.000']) assert.equal(avec(quantite), null, `quantité ${quantite} : unité non lue`);
  });

  // Cadrage v1, point 1 : « mention de régularisation des paramètres, si une ligne à prix annuel est facturée plus souvent qu'une
  // fois par an (seul cas où l'échéancier peut régulariser) ». Ligne à prix annuel lue, facturée par mois, trimestre ou semestre :
  // mention lue (lieu « mention de régularisation (paramètres) ») ; facturée par an : non ; ligne à prix mensuel : non ; ligne à prix
  // annuel non lue (close et facturée) : non. Lectures écartées : mention lue pour tout contrat ; pour toute ligne à prix annuel ;
  // pour toute périodicité inférieure ou égale à 12 ; pour une ligne non lue.
  test('signalSignesContrat : mention de régularisation lue pour une ligne à prix annuel facturée par mois, trimestre ou semestre ; ni par an, ni pour une ligne à prix mensuel, ni pour une ligne non lue', () => {
    const regul = 'TEST Régularisation ⌀ {prix annuel}';
    const avec = (periodicite, extra = {}, derniers = {}) => s.signalSignesContrat(entree({
      c: contrat({ periodiciteFacturationMois: periodicite, lignes: [ligne(0, { periodePrix: 'AN', ...extra })] }), mentionRegularisation: regul, derniers,
    }));
    for (const periodicite of [1, 3, 6]) assert.equal(avec(periodicite), SIGNAL.un(nomme('⌀', LIEUX.regularisation, VERS('Ø'))), `prix annuel facturé tous les ${periodicite} mois`);
    assert.equal(avec(12), null, 'prix annuel facturé par an : aucune régularisation possible');
    assert.equal(avec(1, { periodePrix: 'MOIS' }), null, 'prix mensuel : non');
    assert.equal(avec(1, { dateFin: '2025-12-31' }, { 'ligne-0': '2025-12-31' }), null, 'ligne à prix annuel entièrement facturée : non lue');
  });

  // Cadrage v1, point 1, et v2, point 5 (N8) : lieu des travaux et adresse de livraison dans les seuls cas où le PDF les imprime, avec
  // le lieu que copierait la facture (site du contrat de maintenance rattaché, decisionLieu) ; indemnité sauf pour un particulier.
  // Cas : particulier, site du contrat de maintenance (lieu des travaux ; avec une ligne d'article : les deux) ; particulier dont le
  // site est celui de facturation (lieu des travaux, adresse de facturation) ; particulier sans contrat de maintenance (rien) ;
  // professionnel de prestations (rien : catégorie S) ; professionnel, une ligne d'article lue, site distinct (adresse de livraison) ;
  // même site que celui de facturation (rien) ; autre site à la même adresse (rien) ; ligne d'article non lue (rien). Lectures
  // écartées : lieu lu dans tous les cas ; lieu des travaux pour un professionnel ; adresse de livraison en catégorie S ; catégorie
  // déduite de toutes les lignes, lues ou non ; indemnité lue pour un particulier.
  test('textesContrat : lieu des travaux (particulier) et adresse de livraison (ligne d’article lue, site distinct du site de facturation) dans les seuls cas imprimés ; indemnité sauf pour un particulier', () => {
    const particulier = { typeClient: 'PARTICULIER' };
    const article = ligne(1, { nature: 'ARTICLE', designation: 'TEST Article R-1165-1' });
    const textes = (extra) => s.textesContrat(entree({ siteMaintenance: { ...SITE_TRAVAUX }, ...extra }));
    const lieuEt = (t) => [lieux(t, LIEUX.travaux), lieux(t, LIEUX.livraison)];
    const part = textes({ client: particulier });
    assert.deepEqual(lieuEt(part), [[LIEU_TRAVAUX_IMPRIME], []], 'particulier, prestations : lieu des travaux');
    assert.ok(!lieux(part, LIEUX.mentions).some((t) => t.startsWith('Indemnité')), 'particulier : indemnité non lue');
    assert.deepEqual(lieuEt(textes({ client: particulier, c: contrat({ lignes: [ligne(0), article] }) })), [[LIEU_TRAVAUX_IMPRIME], [LIVRAISON_IMPRIMEE]], 'particulier, article : les deux');
    assert.deepEqual(lieuEt(textes({ client: particulier, siteMaintenance: { id: 'site-facturation', ...FACTURATION } })),
      [['Lieu des travaux : 3 rue des Échéances, Bâtiment B, 75011 Paris'], []], 'particulier, site de facturation : lieu des travaux');
    assert.deepEqual(lieuEt(textes({ client: particulier, siteMaintenance: null })), [[], []], 'particulier sans contrat de maintenance : rien');
    assert.deepEqual(lieuEt(textes({})), [[], []], 'professionnel, prestations (S) : rien');
    const pro = textes({ c: contrat({ lignes: [ligne(0), article] }) });
    assert.deepEqual(lieuEt(pro), [[], [LIVRAISON_IMPRIMEE]], 'professionnel, article, site distinct : adresse de livraison');
    assert.ok(lieux(pro, LIEUX.mentions).some((t) => t.startsWith('Indemnité forfaitaire pour frais de recouvrement : ')), 'professionnel : indemnité lue');
    assert.deepEqual(lieuEt(textes({ c: contrat({ lignes: [article] }), siteMaintenance: { ...SITE_TRAVAUX, id: 'site-facturation' } })), [[], []], 'professionnel, site du contrat = site de facturation : rien');
    assert.deepEqual(lieuEt(textes({ c: contrat({ lignes: [article] }), siteMaintenance: { id: 'autre-site', ...FACTURATION } })), [[], []], 'professionnel, autre site à l’adresse de facturation : rien');
    const articleClos = ligne(1, { nature: 'ARTICLE', dateFin: '2025-06-30' });
    assert.deepEqual(lieuEt(textes({ c: contrat({ lignes: [ligne(0), articleClos] }), derniers: { 'ligne-1': '2025-06-30' } })), [[], []], 'ligne d’article non lue : catégorie des seules lignes lues (S)');
  });

  // Signes du lieu des travaux et de l'adresse de livraison, nommés par leur lieu ; « ⌀ » du site du contrat de maintenance. Lectures
  // écartées : signe du site nommé « client » ; signe du site non lu.
  test('signalSignesContrat : « ⌀ » du site du contrat de maintenance nommé « lieu des travaux » (particulier) ou « adresse de livraison » (professionnel, article), et les deux pour un particulier avec un article', () => {
    const site = { ...SITE_TRAVAUX, adresse: '8 allée ⌀ des Travaux' };
    const article = ligne(0, { nature: 'ARTICLE' });
    assert.equal(s.signalSignesContrat(entree({ client: { typeClient: 'PARTICULIER' }, siteMaintenance: site })), SIGNAL.un(nomme('⌀', LIEUX.travaux, VERS('Ø'))));
    assert.equal(s.signalSignesContrat(entree({ c: contrat({ lignes: [article] }), siteMaintenance: site })), SIGNAL.un(nomme('⌀', LIEUX.livraison, VERS('Ø'))));
    assert.equal(s.signalSignesContrat(entree({ client: { typeClient: 'PARTICULIER' }, c: contrat({ lignes: [article] }), siteMaintenance: site })),
      SIGNAL.un(nomme('⌀', `${LIEUX.travaux}, ${LIEUX.livraison}`, VERS('Ø'))));
    assert.equal(s.signalSignesContrat(entree({ siteMaintenance: site })), null, 'professionnel, prestations : le site ne s’imprime pas');
  });

  // Audit droits et sécurité de #1168 (R1) : location de matériel en propre (K-6c, R-K6-1) : les lignes de ses factures naissent en
  // nature PRESTATION (natureLigneFacture), d'où la catégorie S : l'adresse de livraison ne s'imprime pas, même pour une ligne
  // d'article du contrat ; le lieu des travaux d'un particulier, si. Lecture écartée : catégorie lue sur la nature de la ligne du
  // contrat, et non sur celle que la facture copierait.
  test('signalSignesContrat : location de matériel en propre, ligne d’article, site distinct : pas d’adresse de livraison (factures en prestation, catégorie S)', () => {
    const site = { ...SITE_TRAVAUX, adresse: '8 allée ⌀ des Travaux' };
    const abonnement = (locationMateriel) => contrat({ type: 'ABONNEMENT', locationMateriel, lignes: [ligne(0, { nature: 'ARTICLE' })] });
    assert.equal(s.signalSignesContrat(entree({ c: abonnement(false), siteMaintenance: site })), SIGNAL.un(nomme('⌀', LIEUX.livraison, VERS('Ø'))), 'témoin : abonnement ordinaire');
    assert.equal(s.signalSignesContrat(entree({ c: abonnement(true), siteMaintenance: site })), null, 'location de matériel en propre : le site ne s’imprime pas');
    assert.equal(s.signalSignesContrat(entree({ c: abonnement(true), client: { typeClient: 'PARTICULIER' }, siteMaintenance: site })),
      SIGNAL.un(nomme('⌀', LIEUX.travaux, VERS('Ø'))), 'particulier : lieu des travaux seul');
  });

  // Lieux de chaque texte lu, un signe par texte (cadrage v1, point 1) : société (raison sociale, nom commercial, adresse, ville,
  // téléphone, e-mail, site web, pied), client (raison sociale, adresse, complément), mentions légales et CGV (mentions, CGV,
  // pénalités, escompte, indemnité). Lectures écartées : un de ces textes non lu ; lieu mal nommé.
  test('signalSignesContrat : lieux « société » (en-tête et pied), « client » (raison sociale et site de facturation), « mentions légales et CGV » (cinq textes)', () => {
    assert.equal(s.signalSignesContrat(entree({ societe: { raisonSociale: 'TEST ⌀', nomCommercial: 'TEST ∅', adresse: '1 ℃', ville: 'Caen ㎡', telephone: '02 ㎥', email: 'a🔧@iris.test', siteWeb: 'https://🔨.test', piedFacture: 'Pied 🚿' } })),
      SIGNAL.plusieurs([
        nomme('⌀', 'société', VERS('Ø')), nomme('∅', 'société', VERS('Ø')), nomme('℃', 'société', VERS('°C')), nomme('㎡', 'société', VERS('m²')),
        nomme('㎥', 'société', VERS('m³')), nomme('🔧', 'société', RETIRER), nomme('🔨', 'société', RETIRER), nomme('🚿', 'société', RETIRER),
      ]));
    assert.equal(s.signalSignesContrat(entree({ client: { raisonSociale: 'TEST Client ⌀', facturation: { ...FACTURATION, adresse: '3 rue ℃', complementAdresse: 'Bât. ㎡' } } })),
      SIGNAL.plusieurs([nomme('⌀', 'client', VERS('Ø')), nomme('℃', 'client', VERS('°C')), nomme('㎡', 'client', VERS('m²'))]));
    assert.equal(s.signalSignesContrat(entree({ mentions: { mentions: 'M ⌀', cgv: 'C ∅', penalites: 'P ℃', escompte: 'E ㎡', indemniteForfaitaire: 'I ㎥' } })),
      SIGNAL.plusieurs([nomme('⌀', LIEUX.mentions, VERS('Ø')), nomme('∅', LIEUX.mentions, VERS('Ø')), nomme('℃', LIEUX.mentions, VERS('°C')), nomme('㎡', LIEUX.mentions, VERS('m²')), nomme('㎥', LIEUX.mentions, VERS('m³'))]));
    assert.equal(s.signalSignesContrat(entree({ client: { typeClient: 'PARTICULIER' }, mentions: { ...MENTIONS, indemniteForfaitaire: 'I ㎥' } })), null, 'particulier : indemnité non imprimée, non lue');
  });

  // Cadrage v2, point 1 (N5) : « Aucune ligne lue : null (aucune facture à venir : ni la société ni les mentions ne sont signalées sur
  // un contrat entièrement facturé) » ; v1 : null pour un contrat annulé ou une location financée. Société, client, mentions et
  // mention de régularisation portant chacun un signe : textesContrat rend [] et le signal est null. Lectures écartées : société ou
  // mentions signalées sans ligne lue ; contrat annulé ou location signalés.
  test('aucune ligne lue (contrat entièrement facturé, annulé, location financée) : textesContrat vide et signal null, même quand la société, le client et les mentions portent un signe', () => {
    const signes = { societe: { piedFacture: 'TEST Pied ⌀' }, client: { raisonSociale: 'TEST Łódź' }, mentions: { ...MENTIONS, cgv: 'TEST CGV ㎥' }, mentionRegularisation: 'TEST ℃' };
    const facture = entree({ ...signes, c: contrat({ lignes: [ligne(0, { dateFin: '2025-12-31', periodePrix: 'AN' })] }), derniers: { 'ligne-0': '2025-12-31' } });
    assert.deepEqual(s.textesContrat(facture), []);
    assert.equal(s.signalSignesContrat(facture), null, 'contrat entièrement facturé');
    for (const extra of [{ statut: 'ANNULE' }, { type: 'LOCATION' }]) {
      const e = entree({ ...signes, c: contrat({ ...extra, lignes: [ligne(0, { designation: 'TEST ㎡' })] }) });
      assert.deepEqual(s.textesContrat(e), [], JSON.stringify(extra));
      assert.equal(s.signalSignesContrat(e), null, JSON.stringify(extra));
    }
    assert.equal(s.signalSignesContrat({ ...facture, derniersJoursFactures: new Map() }), SIGNAL.plusieurs([
      nomme('Ł', 'client', RETIRER), nomme('℃', LIEUX.regularisation, VERS('°C')), nomme('㎥', LIEUX.mentions, VERS('m³')), nomme('⌀', 'société', VERS('Ø')),
    ]), 'témoin : la même entrée, ligne due, nomme chacun de ces signes');
  });
});

// ===========================================================================================================================
// HTTP sur PostgreSQL jetable
// ===========================================================================================================================
if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('r11651');
    const o = outilsFe2b(b);
    const v = b.validateur;
    let annee;
    // SIRET du banc : 73282932000074, d'où le SIREN 732829320 (identité de la société complète pour le circuit « B2B France »).
    const SIREN_SOCIETE = '732829320';
    const RAISON_SOCIALE_BANC = 'TEST Émetteur K-1b-1';
    const regler = (champs) => b.ok(b.appeler('put', '/company', champs));
    const reglerParametres = (corps) => b.ok(b.appeler('put', '/parametres', corps));

    before(async () => {
      annee = Number(b.jour.slice(0, 4));
      await regler({ siren: SIREN_SOCIETE, tvaIntra: `FR44${SIREN_SOCIETE}`, adresseReceptionStatuts: `${SIREN_SOCIETE}_STATUTS` });
      await o.creerCorrespondance('période', 'C62');
    });
    // Entre deux tests : raison sociale du banc, pied de facture vide, contrôle de la facture électronique désactivé.
    afterEach(async () => {
      v.reinitialiser();
      process.env.EFACTURE_VALIDATEUR_URL = v.url;
      await regler({ controleFactureElectronique: false, raisonSociale: RAISON_SOCIALE_BANC, piedFacture: '' });
    });

    // --- Clients : « B2B France » complet (SIREN, BT-49, site en France), particulier avec un site de facturation ---
    async function clientDe(typeClient, { nom, adresse = '5 rue des Signes' } = {}) {
      let fiche;
      for (let essai = 1; ; essai += 1) {
        const siren = typeClient === 'B2B_FRANCE' ? b.sirenLibre() : null;
        const res = await b.appeler('post', '/clients', { raisonSociale: nom ?? `TEST R-1165-1 ${typeClient} ${b.suffixe()}`, typeClient, ...(siren ? { siren, adresseFacturationElectronique: siren } : {}) });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        fiche = res.body;
        break;
      }
      const site = await b.ok(b.appeler('post', `/clients/${fiche.id}/sites`, { nom: `TEST Facturation R-1165-1 ${b.suffixe()}`, adresse, codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true }), 201);
      return { ...fiche, site };
    }
    const autreSite = (client, adresse) => b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Travaux R-1165-1 ${b.suffixe()}`, adresse, complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô', codePays: 'FR' }), 201);
    const corrigerSite = (client, site, adresse) => b.ok(b.appeler('put', `/clients/${client.id}/sites/${site.id}`, { adresse }));

    // --- Contrats ---
    // Ligne de prestation au prix mensuel de 100 € HT, quantité 1, du 01-01-2025 (b.ligne), désignation donnée.
    const ligneDe = (designation, extra = {}) => b.ligne({ designation, ...extra });
    const contratDe = (client, lignes, extra = {}) => b.creerContrat({ client, libelle: `TEST R-1165-1 contrat ${b.suffixe()}`, lignes, ...extra });
    const maintenanceRattachee = async (client, contrat, site) => {
      const cm = await b.ok(b.appeler('post', '/contrats-maintenance', {
        clientId: client.id, titre: `TEST R-1165-1 contrat de maintenance ${b.suffixe()}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025', siteId: site.id,
      }), 201);
      await b.ok(b.appeler('post', `/contrats-recurrents/${contrat.id}/rattachement`, { contratMaintenanceId: cm.id, motif: 'TEST R-1165-1 rattachement du contrat de maintenance' }));
      return cm;
    };

    // --- Lecture de la fiche, sans écriture (empreinte de toute la base) : le champ figure toujours, texte ou null ---
    const fiche = (id, code = 'SA') => b.sansEcriture(() => b.appeler('get', `/contrats-recurrents/${id}`, undefined, b.par(code)), 200, `fiche, ${code}`);
    const signal = async (id, code = 'SA') => {
      const lu = await fiche(id, code);
      assert.ok(Object.hasOwn(lu, 'signalSignesPdf'), `${id} : champ signalSignesPdf absent de la fiche`);
      assert.ok(lu.signalSignesPdf === null || typeof lu.signalSignesPdf === 'string', `${id} : texte ou null`);
      return lu.signalSignesPdf;
    };

    // =======================================================================================================================
    // Critère 1 : texte exact ; administration et assistante technique ; unité ; liste des contrats
    // =======================================================================================================================

    // Cadrage v2, point 4 (texte exact), et v1, point 1 (garde inchangée : administration et assistante technique) : contrat dont la
    // ligne 1 porte « 12 ㎡ » : le même texte pour les quatre comptes de l'administration et les deux assistantes techniques ; contrat
    // sans signe : null ; ligne dont l'unité « ㎡ » accompagne la quantité 12 (imprimée « (12 ㎡) » dans la désignation) : signalée
    // « ligne 2 du contrat » ; à la quantité 1 (non imprimée) : null. La liste des contrats ne porte pas le champ (hors périmètre, v1).
    // Lectures écartées : signal réservé à l'administration ; ligne comptée depuis 0 ; unité lue à la quantité 1 ; signal posé dans la
    // liste.
    test('critère 1 : ligne 1 portant « 12 ㎡ », texte exact du cadrage v2, le même pour l’administration et l’assistante technique ; sans signe : null ; unité « ㎡ » lue à la quantité 12, pas à la quantité 1 ; la liste des contrats n’a pas le champ', async () => {
      const s = b.suffixe();
      const signe = await contratDe(b.client, [ligneDe(`TEST R-1165-1 dalle 12 ㎡ ${s}`)]);
      const propre = await contratDe(b.client, [ligneDe(`TEST R-1165-1 dalle 12 m² ${s}`)]);
      const unite12 = await contratDe(b.client, [ligneDe(`TEST R-1165-1 pose ${s}`), ligneDe(`TEST R-1165-1 chape ${s}`, { quantite: '12', unite: '㎡' })]);
      const unite1 = await contratDe(b.client, [ligneDe(`TEST R-1165-1 chape ${s}`, { quantite: '1', unite: '㎡' })]);
      const attendu = 'Les factures de ce contrat imprimeraient « ? » à la place de ce signe : « ㎡ » (ligne 1 du contrat), à remplacer par « m² ». Corrigez le texte là où il se saisit : la désignation et l’unité d’une ligne du contrat par « Corriger le texte », sur cette fiche ; le client, et le site du contrat de maintenance rattaché, sur la fiche du client ; la société, les mentions légales et la mention de régularisation dans l’administration.';
      for (const code of [...ADMINISTRATION, ...ASSISTANTES]) assert.equal(await signal(signe.id, code), attendu, `lu par ${code}`);
      assert.equal(await signal(propre.id), null, 'sans signe : null');
      assert.equal(await signal(unite12.id), SIGNAL.un(nomme('㎡', L(2), VERS('m²'))), 'unité à la quantité 12 : ligne 2 du contrat');
      assert.equal(await signal(unite1.id), null, 'unité à la quantité 1 : non imprimée, non lue');
      const liste = await b.sansEcriture(() => b.appeler('get', '/contrats-recurrents'), 200, 'liste des contrats');
      const dansLaListe = liste.find((c) => c.id === signe.id);
      assert.ok(dansLaListe, 'contrat présent dans la liste');
      assert.ok(!Object.hasOwn(dansLaListe, 'signalSignesPdf'), 'la liste ne porte pas le signal');
    });

    // Critère 5 (garde inchangée, requireGestionContratsRecurrents, session seulement) : les sept autres types de compte 403 au
    // message de la garde ; une clé d'intégration (tous les scopes) 401 « Session expirée ou invalide » ; sans session 401 ; chaque
    // refus sans écriture. Lectures écartées : route ouverte aux clés ou à un autre type de compte.
    test('critère 5 : les sept autres types de compte 403, clé d’intégration et sans session 401, sans écriture', async () => {
      const contrat = await contratDe(b.client, [ligneDe(`TEST R-1165-1 cuve 60 ℃ ${b.suffixe()}`)]);
      for (const code of AUTRES_TYPES) await b.refuse(() => b.appeler('get', `/contrats-recurrents/${contrat.id}`, undefined, b.par(code)), 403, REFUS.garde, `fiche, ${code}`);
      const cle = await o.cleIntegration();
      await b.refuse(() => b.appeler('get', `/contrats-recurrents/${contrat.id}`, undefined, b.entete(cle.apiKey)), 401, REFUS.session, 'fiche, clé d’intégration');
      await b.refuse(() => b.appeler('get', `/contrats-recurrents/${contrat.id}`, undefined, null), 401, REFUS.authentification, 'fiche, sans session');
      assert.equal(await signal(contrat.id, 'AT'), SIGNAL.un(nomme('℃', L(1), VERS('°C'))), 'témoin : l’assistante technique le lit');
    });

    // =======================================================================================================================
    // Critères 1 et 2 : lignes lues (C1 du cadrage v2) ; clôture et ligne corrigée
    // =======================================================================================================================

    // Critère 1 réécrit par la v2 et suite du signal (C2) : abonnement mensuel à échoir du 01-01-2025, ligne « dalle 12 ㎡ » ; janvier
    // facturé (brouillon : son échéance compte, non annulée) : la ligne, sans fin, reste lue ; close au 31-01-2025, dernier jour déjà
    // facturé : plus de signal ; ligne corrigée « dalle 12 m² » ajoutée le 01-02-2025, lendemain : toujours aucun signal. Brouillon de
    // janvier abandonné (échéance libérée) : janvier redevient dû, le signal revient. Lectures écartées : ligne close toujours lue ;
    // brouillon non compté comme facturé ; échéance abandonnée comptée comme facturée ; ligne corrigée signalée.
    test('critère 1 : ligne « 12 ㎡ » signalée tant qu’un jour reste à facturer ; close au dernier jour déjà facturé puis ligne corrigée à partir du lendemain : plus de signal ; brouillon abandonné : le signal revient', async () => {
      const s = b.suffixe();
      const contrat = await contratDe(b.client, [ligneDe(`TEST R-1165-1 dalle 12 ㎡ ${s}`)]);
      const [fautive] = contrat.lignes;
      const attendu = SIGNAL.un(nomme('㎡', L(1), VERS('m²')));
      assert.equal(await signal(contrat.id), attendu, 'avant toute facture');
      const janvier = await b.facturer(contrat.id, '2025-01-01');
      assert.equal(await signal(contrat.id), attendu, 'janvier facturé, ligne sans fin : lue');
      await b.ok(b.cloturerLigne(contrat.id, fautive.id, '31-01-2025'));
      assert.equal(await signal(contrat.id), null, 'close au dernier jour déjà facturé : plus de signal');
      const corrigee = await b.ok(b.ajouterLigne(contrat.id, ligneDe(`TEST R-1165-1 dalle 12 m² ${s}`, { dateDebut: '01-02-2025' })), 201);
      assert.equal(corrigee.ordre, 1, 'ligne corrigée au rang 2');
      assert.equal(await signal(contrat.id), null, 'ligne corrigée : aucun signal');
      await b.ok(b.appeler('post', `/factures/${janvier.id}/abandon`, { motif: 'TEST R-1165-1 abandon du brouillon de janvier' }));
      assert.equal(await signal(contrat.id), attendu, 'brouillon abandonné : janvier redevient dû, la ligne close est lue');
    });

    // Critères 1 et 2 réécrits par la v2 : (a) rien de facturé : ligne « chape ⌀ 22 » retirée (fin la veille de son début,
    // 31-12-2024), ligne corrigée à partir du 01-01-2025 : plus de signal ; la ligne retirée reste au tableau. (b) terme échu,
    // ligne « cuve ⌀ » close au 31-03-2025, janvier et février facturés : mars reste dû, signal (ligne close dont une période reste
    // due) ; mars facturé : contrat entièrement facturé, null, même avec « ⌀ » au pied de la société, qui se voit alors sur le
    // contrat (a), dont la ligne corrigée est lue. Lectures écartées : ligne close toujours exclue (v1) ; ligne retirée lue ; société
    // signalée sur un contrat entièrement facturé.
    test('critère 2 : rien de facturé, ligne retirée la veille de son début puis ligne corrigée : plus de signal ; terme échu, ligne close dont mars reste dû : signal ; mars facturé : null, même avec « ⌀ » au pied de la société', async () => {
      const s = b.suffixe();
      const a = await contratDe(b.client, [ligneDe(`TEST R-1165-1 chape ⌀ 22 ${s}`)]);
      assert.equal(await signal(a.id), SIGNAL.un(nomme('⌀', L(1), VERS('Ø'))));
      await b.ok(b.cloturerLigne(a.id, a.lignes[0].id, '31-12-2024'));
      assert.equal(await signal(a.id), null, 'ligne retirée : plus de signal');
      await b.ok(b.ajouterLigne(a.id, ligneDe(`TEST R-1165-1 chape Ø 22 ${s}`, { dateDebut: '01-01-2025' })), 201);
      assert.equal(await signal(a.id), null, 'ligne corrigée : aucun signal');
      assert.equal((await fiche(a.id)).lignes.length, 2, 'la ligne retirée reste au tableau');

      const echu = await contratDe(b.client, [ligneDe(`TEST R-1165-1 cuve ⌀ ${s}`)], { terme: 'ECHU' });
      await b.ok(b.cloturerLigne(echu.id, echu.lignes[0].id, '31-03-2025'));
      await b.facturer(echu.id, '2025-01-01');
      await b.facturer(echu.id, '2025-02-01');
      assert.equal(await signal(echu.id), SIGNAL.un(nomme('⌀', L(1), VERS('Ø'))), 'ligne close, mars dû : lue');
      await b.facturer(echu.id, '2025-03-01');
      assert.equal(await signal(echu.id), null, 'mars facturé : contrat entièrement facturé');
      await regler({ piedFacture: 'TEST Pied ⌀ R-1165-1' });
      assert.equal(await signal(echu.id), null, 'entièrement facturé : null, même avec un signe au pied de la société');
      assert.equal(await signal(a.id), SIGNAL.un(nomme('⌀', 'société', VERS('Ø'))), 'contrat dont une ligne est lue : le pied est nommé « société »');
    });

    // =======================================================================================================================
    // Critère 3 et textes lus : société, client, mentions légales et CGV
    // =======================================================================================================================

    // Critère 3 et cadrage v1, point 1 : société (raison sociale, pied), client « Łódź » (raison sociale de la fiche, copiée à la
    // création de chaque facture) et adresse du site de facturation, mentions légales de la version active publiée (escompte), dans
    // l'ordre de l'impression (société, client, lignes, mentions, pied). Client renommé sans signe, site corrigé : le signal suit la
    // fiche (les factures à venir copieront le nom du jour). Version portant « 🔧 » créée sans être publiée : non lue ; publiée : lue ;
    // version d'origine republiée : plus de signal. Indemnité portant « ㎥ » : lue pour un client professionnel, non pour un
    // particulier (non imprimée). Lectures écartées : raison sociale figée à la création du contrat ; version non publiée lue ;
    // ordre autre que celui de l'impression ; indemnité lue pour un particulier.
    test('critère 3 : raison sociale de la société et pied nommés « société », client « Łódź » et site de facturation nommés « client », mentions légales et CGV de la version active publiée ; client renommé : le signal suit ; version non publiée non lue ; indemnité non lue pour un particulier', async () => {
      const s = b.suffixe();
      try {
        const lodz = await clientDe('B2B_FRANCE', { nom: `TEST R-1165-1 Łódź ${s}`, adresse: '4 allée ∅ des Signes' });
        const contrat = await contratDe(lodz, [ligneDe(`TEST R-1165-1 tube ⌀ 22 ${s}`)]);
        await regler({ raisonSociale: 'TEST Émetteur ℃ R-1165-1', piedFacture: 'TEST Pied 🔨 R-1165-1' });
        await b.publierMentions({ escompte: 'TEST Escompte ㎥ R-1165-1.', nom: 'mentions R-1165-1' });
        assert.equal(await signal(contrat.id), SIGNAL.plusieurs([
          nomme('℃', 'société', VERS('°C')), nomme('Ł', 'client', RETIRER), nomme('∅', 'client', VERS('Ø')), nomme('⌀', L(1), VERS('Ø')),
          nomme('㎥', LIEUX.mentions, VERS('m³')), nomme('🔨', 'société', RETIRER),
        ]), 'ordre de l’impression : en-tête de la société, client, ligne, mentions, pied');
        await b.republier(b.mentions);
        await regler({ raisonSociale: RAISON_SOCIALE_BANC, piedFacture: '' });
        await b.ok(b.appeler('put', `/clients/${lodz.id}`, { raisonSociale: `TEST R-1165-1 Lodz ${s}` }));
        await corrigerSite(lodz, lodz.site, '4 allée Ø des Signes');
        assert.equal(await signal(contrat.id), SIGNAL.un(nomme('⌀', L(1), VERS('Ø'))), 'client renommé et site corrigé : le signal suit la fiche du client');
        const brouillonDeVersion = await b.ok(b.appeler('post', '/mentions-legales', { mentions: `TEST Mentions 🔧 ${s}`, cgv: 'TEST CGV', penalites: 'TEST Pénalités', escompte: 'TEST Escompte', indemniteForfaitaire: 'TEST Indemnité' }), 201);
        assert.equal(await signal(contrat.id), SIGNAL.un(nomme('⌀', L(1), VERS('Ø'))), 'version créée, non publiée : non lue');
        await b.ok(b.appeler('post', `/mentions-legales/${brouillonDeVersion.version}/publier`));
        assert.equal(await signal(contrat.id), SIGNAL.plusieurs([nomme('⌀', L(1), VERS('Ø')), nomme('🔧', LIEUX.mentions, RETIRER)]), 'version publiée : lue');
        await b.republier(b.mentions);
        assert.equal(await signal(contrat.id), SIGNAL.un(nomme('⌀', L(1), VERS('Ø'))), 'version d’origine republiée : plus de signal des mentions');
        // Indemnité (cinquième texte), imprimée sauf pour un particulier.
        const indemnite = await b.ok(b.appeler('post', '/mentions-legales', { mentions: 'TEST Mentions', cgv: 'TEST CGV', penalites: 'TEST Pénalités', escompte: 'TEST Escompte', indemniteForfaitaire: `TEST Indemnité ㎥ ${s}` }), 201);
        await b.ok(b.appeler('post', `/mentions-legales/${indemnite.version}/publier`));
        const particulier = await clientDe('PARTICULIER');
        const duParticulier = await contratDe(particulier, [ligneDe(`TEST R-1165-1 entretien ${s}`)]);
        const duPro = await contratDe(b.client, [ligneDe(`TEST R-1165-1 entretien ${s}`)]);
        assert.equal(await signal(duPro.id), SIGNAL.un(nomme('㎥', LIEUX.mentions, VERS('m³'))), 'professionnel : indemnité lue');
        assert.equal(await signal(duParticulier.id), null, 'particulier : indemnité non imprimée, non lue');
        await b.republier(b.mentions);
        // Site de facturation retenu comme à l'émission (SITE_FACTURATION_ORDRE : site de facturation d'abord) : sept autres sites
        // du client, créés avant lui et premiers par leur nom, portant « ⌀ », ne sont pas lus (sept, pour qu'un site pris sans cet
        // ordre soit presque toujours l'un d'eux, quel que soit l'ordre des identifiants tirés au hasard). Lecture écartée : premier
        // site du client lu, par sa création, son nom ou son identifiant.
        const plusieursSites = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST R-1165-1 plusieurs sites ${s}`, siren: b.sirenLibre() }), 201);
        for (let rang = 1; rang <= 7; rang += 1) {
          await b.ok(b.appeler('post', `/clients/${plusieursSites.id}/sites`, { nom: `A${rang} TEST dépôt R-1165-1`, adresse: `${rang} allée ⌀ du Dépôt`, codePostal: '50000', ville: 'Saint-Lô', codePays: 'FR' }), 201);
        }
        await b.ok(b.appeler('post', `/clients/${plusieursSites.id}/sites`, { nom: 'Z TEST facturation R-1165-1', adresse: '9 rue des Factures', codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true }), 201);
        const duPlusieursSites = await contratDe(plusieursSites, [ligneDe(`TEST R-1165-1 entretien ${s}`)]);
        assert.equal(await signal(duPlusieursSites.id), null, 'autres sites que celui de facturation : non lus');
      } finally {
        await b.republier(b.mentions);
      }
    });

    // =======================================================================================================================
    // Mention de régularisation (paramètres)
    // =======================================================================================================================

    // Cadrage v1, point 1 : mention de régularisation des paramètres, si une ligne à prix annuel est facturée plus souvent qu'une fois
    // par an. Paramètre portant « ⌀ » : maintenance mensuelle ou trimestrielle d'une ligne à 1 000 € HT par an : « ⌀ » (mention de
    // régularisation (paramètres)) ; même ligne facturée par an : null ; ligne à 100 € HT par mois facturée par mois : null.
    // Paramètre rétabli (texte par défaut, sans signe) : plus de signal. Lectures écartées : paramètre lu pour tout contrat ; pour
    // toute ligne à prix annuel ; paramètre lu d'une copie (aucune facture n'existe).
    test('mention de régularisation : paramètre portant « ⌀ », signalé pour une ligne à prix annuel facturée par mois ou par trimestre ; ni facturée par an, ni ligne à prix mensuel ; paramètre rétabli : plus de signal', async () => {
      const s = b.suffixe();
      const annuelle = (designation) => ligneDe(designation, { prixUnitaireHt: '1000', periodePrix: 'AN' });
      const mensuel = await contratDe(b.client, [annuelle(`TEST R-1165-1 maintenance annuelle ${s}`)], { type: 'MAINTENANCE', periodiciteFacturationMois: 1 });
      const trimestriel = await contratDe(b.client, [annuelle(`TEST R-1165-1 maintenance annuelle ${s}`)], { type: 'MAINTENANCE', periodiciteFacturationMois: 3 });
      const annuel = await contratDe(b.client, [annuelle(`TEST R-1165-1 maintenance annuelle ${s}`)], { type: 'MAINTENANCE', periodiciteFacturationMois: 12 });
      const prixMensuel = await contratDe(b.client, [ligneDe(`TEST R-1165-1 maintenance mensuelle ${s}`)], { type: 'MAINTENANCE', periodiciteFacturationMois: 1 });
      try {
        await reglerParametres({ mentionRegularisation: 'TEST Régularisation ⌀ : écart d’arrondi du prix annuel de {prix annuel} HT.' });
        const attendu = SIGNAL.un(nomme('⌀', LIEUX.regularisation, VERS('Ø')));
        assert.equal(await signal(mensuel.id), attendu, 'prix annuel facturé par mois');
        assert.equal(await signal(trimestriel.id), attendu, 'prix annuel facturé par trimestre');
        assert.equal(await signal(annuel.id), null, 'prix annuel facturé par an');
        assert.equal(await signal(prixMensuel.id), null, 'prix mensuel');
      } finally {
        await reglerParametres({ mentionRegularisation: MENTION_REGULARISATION_DEFAUT });
      }
      assert.equal(await signal(mensuel.id), null, 'paramètre rétabli : plus de signal');
    });

    // =======================================================================================================================
    // Lieu des travaux et adresse de livraison (site du contrat de maintenance rattaché)
    // =======================================================================================================================

    // Cadrage v1, point 1, et v2, point 5 (N8) : le site du contrat de maintenance rattaché, avec le lieu que copierait la facture.
    // Particulier, site des travaux « 8 allée ℃ des Travaux » : prestations, « ℃ » (lieu des travaux) ; ligne d'article en plus, les
    // deux lieux ; sans contrat de maintenance rattaché : rien. Professionnel, même adresse de site, distinct du site de facturation :
    // prestations seules, rien (catégorie S) ; une ligne d'article, « ℃ » (adresse de livraison) ; contrat de maintenance sur le site
    // de facturation : rien. Site corrigé sur la fiche du client (« Ø ») : plus de signal. Lectures écartées : site lu dans tous les
    // cas ; lieu des travaux pour un professionnel ; adresse de livraison en catégorie S ; site figé au rattachement.
    test('lieu des travaux et adresse de livraison : particulier, site du contrat de maintenance rattaché (lieu des travaux ; avec un article, les deux) ; professionnel, site distinct : adresse de livraison pour une ligne d’article seulement ; site corrigé : plus de signal', async () => {
      const s = b.suffixe();
      const particulier = await clientDe('PARTICULIER');
      const sitePart = await autreSite(particulier, '8 allée ℃ des Travaux');
      const partPrestations = await contratDe(particulier, [ligneDe(`TEST R-1165-1 entretien ${s}`)], { type: 'MAINTENANCE' });
      await maintenanceRattachee(particulier, partPrestations, sitePart);
      const partArticle = await contratDe(particulier, [ligneDe(`TEST R-1165-1 entretien ${s}`), ligneDe(`TEST R-1165-1 filtre ${s}`, { nature: 'ARTICLE' })], { type: 'MAINTENANCE' });
      await maintenanceRattachee(particulier, partArticle, sitePart);
      const partSansMaintenance = await contratDe(particulier, [ligneDe(`TEST R-1165-1 entretien ${s}`)], { type: 'MAINTENANCE' });
      assert.equal(await signal(partPrestations.id), SIGNAL.un(nomme('℃', LIEUX.travaux, VERS('°C'))), 'particulier, prestations : lieu des travaux');
      assert.equal(await signal(partArticle.id), SIGNAL.un(nomme('℃', `${LIEUX.travaux}, ${LIEUX.livraison}`, VERS('°C'))), 'particulier, article : les deux');
      assert.equal(await signal(partSansMaintenance.id), null, 'particulier sans contrat de maintenance rattaché : rien');

      const pro = await clientDe('B2B_FRANCE');
      const sitePro = await autreSite(pro, '8 allée ℃ des Travaux');
      const proPrestations = await contratDe(pro, [ligneDe(`TEST R-1165-1 entretien ${s}`)], { type: 'MAINTENANCE' });
      await maintenanceRattachee(pro, proPrestations, sitePro);
      const proArticle = await contratDe(pro, [ligneDe(`TEST R-1165-1 entretien ${s}`), ligneDe(`TEST R-1165-1 filtre ${s}`, { nature: 'ARTICLE' })], { type: 'MAINTENANCE' });
      await maintenanceRattachee(pro, proArticle, sitePro);
      const proMemeSite = await contratDe(pro, [ligneDe(`TEST R-1165-1 filtre ${s}`, { nature: 'ARTICLE' })], { type: 'MAINTENANCE' });
      await maintenanceRattachee(pro, proMemeSite, pro.site);
      assert.equal(await signal(proPrestations.id), null, 'professionnel, prestations (S) : le site ne s’imprime pas');
      assert.equal(await signal(proArticle.id), SIGNAL.un(nomme('℃', LIEUX.livraison, VERS('°C'))), 'professionnel, article, site distinct : adresse de livraison');
      assert.equal(await signal(proMemeSite.id), null, 'professionnel, contrat de maintenance sur le site de facturation : rien');

      await corrigerSite(particulier, sitePart, '8 allée Ø des Travaux');
      await corrigerSite(pro, sitePro, '8 allée Ø des Travaux');
      for (const c of [partPrestations, partArticle, proArticle]) assert.equal(await signal(c.id), null, `${c.libelle} : site corrigé, plus de signal`);
    });

    // Audit droits et sécurité de #1168 (R1) : location de matériel en propre (K-6c), client professionnel, ligne d'article, contrat
    // de maintenance rattaché sur un site distinct portant « ⌀ » : la facture d'échéance (lignes en prestation, catégorie S) n'imprime
    // pas l'adresse de livraison ; la fiche du contrat ne la signale donc pas, comme le brouillon (#1165), et le PDF émis ne la porte
    // pas. Témoin : le même contrat sans la case, signalé. Lecture écartée : adresse de livraison signalée sur la fiche seule.
    test('location de matériel en propre, ligne d’article, site distinct : ni la fiche ni le brouillon ne signalent l’adresse de livraison, que le PDF émis n’imprime pas', async () => {
      const s = b.suffixe();
      const pro = await clientDe('B2B_FRANCE');
      const sitePro = await autreSite(pro, '8 allée ⌀ des Travaux');
      const temoin = await contratDe(pro, [ligneDe(`TEST R-1165-1 nacelle ${s}`, { nature: 'ARTICLE' })]);
      await maintenanceRattachee(pro, temoin, sitePro);
      assert.equal(await signal(temoin.id), SIGNAL.un(nomme('⌀', LIEUX.livraison, VERS('Ø'))), 'témoin : abonnement ordinaire, adresse de livraison');
      const location = await contratDe(pro, [ligneDe(`TEST R-1165-1 nacelle ${s}`, { nature: 'ARTICLE' })], { locationMateriel: true });
      await maintenanceRattachee(pro, location, sitePro);
      assert.equal(await signal(location.id), null, 'location de matériel en propre : aucun signal de l’adresse de livraison');
      const brouillon = await b.facturer(location.id, '2025-01-01');
      const liste = await b.sansEcriture(() => b.appeler('get', '/factures'), 200, 'liste des factures');
      assert.equal(liste.find((f) => f.id === brouillon.id)?.signalSignesPdf, null, 'brouillon de la période : aucun signal (#1165)');
      await b.emise(brouillon.id);
      const texte = await b.pdf(brouillon.id);
      assert.ok(!texte.includes('Adresse de livraison'), `PDF émis : aucune adresse de livraison\n${texte}`);
      assert.ok(!texte.includes('?'), `PDF émis : aucun « ? »\n${texte}`);
    });

    // =======================================================================================================================
    // Critère 4 : contrat annulé, location financée
    // =======================================================================================================================

    // Cadrage v1, point 1 (« null pour un contrat annulé ou une location financée ; mêmes exclusions que le passage automatique »),
    // critère 4 : contrat annulé dont la ligne porte « ㎡ » : null ; location financée : null ; l'un et l'autre même avec « ⌀ » au pied
    // de la société. Lectures écartées : contrat annulé lu ; location lue (société signalée).
    test('critère 4 : contrat annulé (ligne « ㎡ ») et location financée : null, même avec « ⌀ » au pied de la société', async () => {
      const s = b.suffixe();
      const annule = await contratDe(b.client, [ligneDe(`TEST R-1165-1 dalle 12 ㎡ ${s}`)]);
      assert.equal(await signal(annule.id), SIGNAL.un(nomme('㎡', L(1), VERS('m²'))), 'témoin avant l’annulation');
      await b.ok(b.changerStatut(annule.id, 'ANNULE'));
      const financeurClient = await b.nouveauClient(`R-1165-1 financeur ${s}`);
      const financeur = await b.ok(b.appeler('post', '/financeurs', { clientId: financeurClient.id }), 201);
      const locataire = await b.nouveauClient(`R-1165-1 locataire ⌀ ${s}`);
      const location = await b.ok(b.appeler('post', '/contrats-recurrents', {
        clientId: locataire.id, type: 'LOCATION', libelle: `TEST Location R-1165-1 ${s}`, dateDebut: '15-01-2025', dateSignature: '20-12-2024',
        periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: financeur.id, numeroDossier: `TEST-R11651-${s}`,
      }), 201);
      await regler({ piedFacture: 'TEST Pied ⌀ R-1165-1' });
      assert.equal(await signal(annule.id), null, 'contrat annulé : null');
      assert.equal(await signal(location.id), null, 'location financée : null');
    });

    // =======================================================================================================================
    // Critère 6 et T1 : passage automatique non bloqué ; le PDF émis imprime « ? » exactement aux signes signalés par la fiche
    // =======================================================================================================================

    // T1 du contrôle de cohérence (cadrage v2, « Tests ajoutés ») et critère 6 (« le passage automatique ne change pas ») : abonnement
    // mensuel à échoir du premier jour du mois, client « B2B France » complet portant « ℃ » dans sa raison sociale et « ∅ » dans
    // l'adresse de son site de facturation, lignes « dalle 12 ㎡ », « chape » à 12 « ㎡ », « résistance 10 Ω » ; « ㎥ » dans
    // l'escompte des mentions publiées ; « ⌀ » au pied de la société. La fiche nomme les six signes, à sept endroits, dans l'ordre
    // de l'impression. Facturation automatique activée du premier jour du mois, tous les jours ouvrés, contrôle de la facture
    // électronique désactivé :
    // le passage lancé à la main crée et émet la facture de la période, sans refus (le signal ne bloque pas) ; son PDF porte « ? » à
    // chacun des sept endroits annoncés, et nulle part ailleurs ; aucun des signes n'y figure ; la fiche garde son signal (les
    // factures suivantes l'imprimeront encore). Tout passage ouvert ici traite tous les contrats de la base : ce test est le dernier
    // du fichier. Lectures écartées : un texte imprimé que la fiche tairait (un « ? » de plus) ; un signe annoncé que le PDF
    // imprimerait (texte non examiné par WinAnsi) ; un passage bloqué par le signal.
    test('T1 : facture émise par le passage automatique malgré le signal ; son PDF imprime « ? » exactement aux sept endroits annoncés par la fiche (client, lignes, escompte, pied), et nulle part ailleurs', async () => {
      const s = b.suffixe();
      const M0 = `${b.jour.slice(0, 7)}-01`;
      const { rows: [avant] } = await b.sql.query(`SELECT "joursOuvres", "joursFeries", to_char("facturationAutomatiqueDepuis", 'YYYY-MM-DD') AS depuis FROM "Parametres" WHERE "id" = 'singleton'`);
      const remettre = (joursOuvres, joursFeries, depuis) => b.sql.query('UPDATE "Parametres" SET "joursOuvres" = $1::int[], "joursFeries" = $2::text[], "facturationAutomatiqueDepuis" = $3::date WHERE "id" = \'singleton\'', [joursOuvres, joursFeries, depuis]);
      try {
        await b.publierMentions({ escompte: 'TEST Escompte ㎥ R-1165-1.', nom: 'mentions T1 R-1165-1' });
        await regler({ piedFacture: 'TEST Pied ⌀ R-1165-1' });
        const client = await clientDe('B2B_FRANCE', { nom: `TEST T1 client ℃ ${s}`, adresse: '4 allée ∅ des Signes' });
        const contrat = await contratDe(client, [
          ligneDe('TEST T1 dalle 12 ㎡', { prixUnitaireHt: '10', dateDebut: fr(M0) }),
          ligneDe('TEST T1 chape', { prixUnitaireHt: '10', quantite: '12', unite: '㎡', dateDebut: fr(M0) }),
          ligneDe('TEST T1 résistance 10 Ω', { prixUnitaireHt: '10', dateDebut: fr(M0) }),
        ], { dateDebut: fr(M0) });
        const annonce = SIGNAL.plusieurs([
          nomme('℃', 'client', VERS('°C')), nomme('∅', 'client', VERS('Ø')), nomme('㎡', `${L(1)}, ${L(2)}`, VERS('m²')), nomme('Ω', L(3), RETIRER),
          nomme('㎥', LIEUX.mentions, VERS('m³')), nomme('⌀', 'société', VERS('Ø')),
        ]);
        assert.equal(await signal(contrat.id), annonce, 'fiche : six signes, sept endroits');
        await remettre([1, 2, 3, 4, 5, 6, 7], [], M0);
        const sequence = await b.sequence(annee);
        v.reinitialiser();
        const corps = await b.ok(b.appeler('post', '/contrats-recurrents/facturation-automatique/passages', {}), 201);
        const passage = corps?.execution ?? corps;
        assert.equal(passage.statut, 'REUSSIE', JSON.stringify(passage));
        assert.deepEqual(passage.periodesRefusees.filter((r) => r.contratId === contrat.id), [], 'aucun refus pour ce contrat : le signal ne bloque pas le passage');
        const factures = (await b.sql.query('SELECT "id", "statut", "numero", "creeParType", "echeanceDebut"::text AS "echeanceDebut" FROM "Facture" WHERE "contratRecurrentId" = $1', [contrat.id])).rows;
        assert.equal(factures.length, 1, JSON.stringify(factures));
        const [facture] = factures;
        assert.deepEqual([facture.statut, facture.creeParType, facture.echeanceDebut], ['EMISE', 'SYSTEME', M0], 'facture de la période créée et émise par Iris');
        assert.ok(facture.numero && (await b.sequence(annee)) > sequence, 'numérotée');
        assert.equal(v.nombreAppels, 0, 'contrôle désactivé : aucun appel au validateur');
        const texte = await b.pdf(facture.id);
        assert.ok(texte.includes('Page 1 / 1'), `une seule page (le pied s’imprime sur chacune)\n${texte}`);
        const attendus = [
          `TEST T1 client ? ${s}`, '4 allée ? des Signes', 'TEST T1 dalle 12 ?', 'TEST T1 chape (12 ?)', 'TEST T1 résistance 10 ?',
          'Escompte : TEST Escompte ? R-1165-1.', 'TEST Pied ? R-1165-1',
        ];
        for (const morceau of attendus) assert.equal(texte.split(morceau).length - 1, 1, `« ${morceau} » imprimé une fois\n${texte}`);
        assert.equal(texte.split('?').length - 1, attendus.length, `« ? » exactement aux endroits annoncés, nulle part ailleurs\n${texte}`);
        for (const signe of ['℃', '∅', '㎡', 'Ω', '㎥', '⌀']) assert.ok(!texte.includes(signe), `${signe} absent du PDF`);
        assert.equal(await signal(contrat.id), annonce, 'après le passage : la fiche garde son signal (factures suivantes)');
      } finally {
        await remettre(avant.joursOuvres.map(Number), avant.joursFeries, avant.depuis);
        await b.republier(b.mentions);
      }
    });
  });
}

// Lot K-6d-2 : écrans de l'adresse de livraison du locataire sur la facture au financeur, règles d'affichage du client (ajouts du
// lot à lib/financeurs.ts, lib/contratsRecurrents.ts et lib/ecranFactures.ts). Cadrage K-6d-2 du 26-12-2026, périmètre points 1
// à 6 et critère « Unitaires client ». Suite de K-6d-1 (#1055, serveur).
//
// Réserve R-1055-1 de l'avis de l'expert-comptable sur #1055 (https://github.com/OrizonLab/iris/pull/1055#issuecomment-8082337893) :
//  - point 1 : choix de la location sur le brouillon hors affaire et du site sur la location ;
//  - point 2 : rappels visibles sur le brouillon et dans la confirmation de l'émission ;
//  - point 5 : libellé « Factures au financeur (vente du matériel) » sur la fiche de la location.
// Choix par défaut de K-6d (#1055), à confirmer : 1 site porté par la location, facultatif ; 2 lien facultatif ; 3 aucun refus
// d'émission sans site, un rappel ; 4 location annulée non liable, clôturée liable. Suivi #1056 : N-D (« ni facture de loyer »),
// N-E (historique du site, journalisé en MODIFICATION). Depuis la réponse de Nelson du 26-12-2026 à la carte CE-1055-1 (« Oui,
// bloquer dans ce seul cas »), le choix 3 ne vaut plus pour une facture B ou M liée à une location sans site : l'écran affiche
// le refus du serveur (`refusLivraison`) au lieu de la confirmation (parcours location-emission-sans-site.spec.ts).
//
// `test:unit` tourne avec TZ=Pacific/Gambier (UTC-9) : une date lue au fuseau du processus, et non telle qu'écrite, s'y voit (la
// veille). Aucun montant dans ce lot. Chaque attendu écarte une lecture nommée au test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AIDE_FACTURES_FINANCEUR, AIDE_LOCATION, AIDE_LOCATION_FACTURE, AIDE_SITE_LIVRAISON, corpsCreationLocation, corpsModificationLocation,
  LIBELLE_FACTURES_FINANCEUR, LIBELLE_LOCATION_FACTURE, LIBELLE_SITE_LIVRAISON, lignesFicheLocation, locationLisible, locationsDuFinanceur,
  locationsLiables, MENTION_LOYERS_LOCATION, optionLocationFinancee, pieceFinanceurLisible, saisieLocationDe, saisieLocationVide, siteLisible,
} from '../src/lib/financeurs.ts';
import { resumeEntree, type ContratRecurrent, type EntreeJournalContrat, type PieceFinanceur, type SiteLivraison } from '../src/lib/contratsRecurrents.ts';
import { confirmationEmissionLivraison } from '../src/lib/ecranFactures.ts';

// Sites du locataire, tels que le serveur les rend (CONTRAT_RECURRENT_INCLUDE.siteLivraison). Le site français porte un
// complément ; le site belge, un pays autre que la France.
const SITE_FR: SiteLivraison = { id: 'site-fr', nom: 'TEST Dépôt du locataire', adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô', codePays: 'FR' };
const SITE_BE: SiteLivraison = { id: 'site-be', nom: 'TEST Agence belge', adresse: '12 rue du Chantier', complementAdresse: null, codePostal: '1000', ville: 'Bruxelles', codePays: 'BE' };

// Location telle que le serveur la rend (liste du registre ou fiche) ; financeur « TEST Financement Normand » (fiche client
// client-fin), locataire « TEST Boulangerie du Port » (client-1).
const location = (extra: Partial<ContratRecurrent> = {}): ContratRecurrent => ({
  id: 'loc-1', clientId: 'client-1', client: { id: 'client-1', raisonSociale: 'TEST Boulangerie du Port' }, type: 'LOCATION', statut: 'ACTIF',
  libelle: 'TEST Location du four', dateDebut: '2027-01-15T00:00:00.000Z', dateSignature: '2026-12-20T00:00:00.000Z',
  periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, reconductionTacite: false,
  financeurId: 'fin-1', financeur: { id: 'fin-1', actif: true, client: { id: 'client-fin', raisonSociale: 'TEST Financement Normand' } },
  numeroDossier: 'DOS-2027-0001', loyerHt: 1234.56, dateFinLocation: '2030-01-14', siteLivraisonId: null, siteLivraison: null,
  contratMaintenance: null, preavisMois: null, dureeReconductionMois: null, regimeConsommateur: null, tauxRemise: null, tauxAugmentation: null,
  updatedAt: '2026-12-25T10:00:00.000Z', ...extra,
} as unknown as ContratRecurrent);
const avecSite = (site: SiteLivraison, extra: Partial<ContratRecurrent> = {}) => location({ siteLivraisonId: site.id, siteLivraison: site, ...extra });

// Textes du serveur (server/src/domaines/factures/locationFinancee.ts, SIGNAL_LIVRAISON_LOCATION ; SANS_SITE changé par le lot du
// refus sans site, CE-1055-1). Le rappel SANS_SITE reste repris dans la confirmation pour un brouillon de natures mêlées sans
// catégorie (aucun refus du lot tant que la catégorie n'est ni choisie ni déduite).
const SANS_SITE = 'Adresse de livraison absente : la location financée liée n’a pas de site de livraison ; renseignez-le sur la location (écran Contrats récurrents) : sans lui, Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).';
const SANS_LIEN = 'Ce client est le financeur d’une location financée : si cette facture lui vend le matériel d’une location, liez-la à cette location pour imprimer l’adresse de livraison chez le locataire.';

// ---------------------------------------------------------------------------------------------------------------------
// Libellés (cadrage, points 1, 2 et 4 ; R-1055-1, point 5 ; N-D de #1056).
// ---------------------------------------------------------------------------------------------------------------------

// Écarte : la mention de K-6b « ni facture dans Iris », fausse depuis K-6d (la vente du matériel au financeur se facture dans
// Iris : N-D de #1056) ; un libellé des factures qui ne dirait pas la vente du matériel (on le confondrait avec le loyer
// indicatif, R-1055-1 point 5) ; une liste de la facture qui ne dirait pas qu'elle est facultative (choix par défaut 2) ; des
// aides muettes sur l'effet du site (adresse de livraison imprimée) ou sur son gel après une facture émise (B1 de K-6d-1).
test('libellés : « Site de livraison », « Factures au financeur (vente du matériel) », « Location financée (facultatif) » ; mention « … ni facture de loyer dans Iris. » ; aides du site, des factures et de la liste ; apostrophes typographiques', () => {
  assert.equal(LIBELLE_SITE_LIVRAISON, 'Site de livraison');
  assert.equal(LIBELLE_FACTURES_FINANCEUR, 'Factures au financeur (vente du matériel)');
  assert.equal(LIBELLE_LOCATION_FACTURE, 'Location financée (facultatif)');
  assert.equal(MENTION_LOYERS_LOCATION, 'Les loyers sont facturés au client par le financeur : cette location n’a ni lignes de prix, ni échéancier, ni facture de loyer dans Iris.');
  assert.ok(!MENTION_LOYERS_LOCATION.includes('ni facture dans Iris'), 'ancienne mention de K-6b retirée');
  assert.match(AIDE_SITE_LIVRAISON, /^Site du client locataire où le matériel est livré/);
  assert.match(AIDE_SITE_LIVRAISON, /l’imprime comme adresse de livraison/);
  assert.match(AIDE_SITE_LIVRAISON, /Une fois copié par une facture émise, il ne se corrige plus/);
  assert.match(AIDE_FACTURES_FINANCEUR, /vendent le matériel de cette location au financeur/);
  assert.match(AIDE_FACTURES_FINANCEUR, /Les loyers ne se facturent pas dans Iris/);
  assert.match(AIDE_LOCATION_FACTURE, /imprimera le site de livraison de la location comme adresse de livraison/);
  assert.match(AIDE_LOCATION, /par une facture hors affaire liée à cette location, depuis l’écran Factures\.$/);
  for (const texte of [LIBELLE_FACTURES_FINANCEUR, MENTION_LOYERS_LOCATION, AIDE_SITE_LIVRAISON, AIDE_FACTURES_FINANCEUR, AIDE_LOCATION_FACTURE, AIDE_LOCATION]) {
    assert.ok(!texte.includes('\''), `apostrophe typographique : ${texte}`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Saisie et corps des requêtes du formulaire de la location (cadrage, point 1).
// ---------------------------------------------------------------------------------------------------------------------

// Écarte : un site proposé d'avance à la création ; un site repris en « null » ou en objet au lieu de son identifiant.
test('saisie : site vide à la création ; la modification reprend l’identifiant du site de la location, vide sans site (null ou clé absente)', () => {
  assert.equal(saisieLocationVide().siteLivraisonId, '');
  assert.equal(saisieLocationDe(avecSite(SITE_FR)).siteLivraisonId, 'site-fr');
  assert.equal(saisieLocationDe(location({ siteLivraisonId: null })).siteLivraisonId, '');
  const sansCle = location();
  delete (sansCle as Partial<ContratRecurrent>).siteLivraisonId;
  assert.equal(saisieLocationDe(sansCle).siteLivraisonId, '', 'location d’avant K-6d-1, sans la clé');
});

// Corps de POST /api/contrats-recurrents. Écarte : un site vide envoyé en chaîne vide (le serveur refuse une forme invalide) ou en
// null (inutile : le site est facultatif) ; un site choisi oublié.
test('création : le site choisi part dans `siteLivraisonId` ; sans site, la clé est absente du corps', () => {
  const entete = { clientId: 'client-1', financeurId: 'fin-1', dateDebut: '15-01-2027' };
  const saisie = { ...saisieLocationDe(location()), siteLivraisonId: 'site-fr' };
  assert.equal(corpsCreationLocation(entete, saisie).siteLivraisonId, 'site-fr');
  const sans = corpsCreationLocation(entete, { ...saisie, siteLivraisonId: '' });
  assert.ok(!Object.prototype.hasOwnProperty.call(sans, 'siteLivraisonId'), 'sans site : clé absente');
});

// Corps de PATCH /api/contrats-recurrents/:id (sans motif ni version). Écarte : un site renvoyé inchangé (le serveur dirait le
// contrat « inchangé » s'il était seul, et une facture émise qui l'a copié ferait refuser 409 une modification d'un autre champ) ;
// un retrait envoyé en chaîne vide (refus de forme du serveur) au lieu de null ; un site posé ou changé oublié.
test('modification : le site part seulement s’il change (posé ou changé → identifiant, retiré → null, inchangé → absent), avec les autres champs changés', () => {
  const sansSite = saisieLocationDe(location());
  const fr = saisieLocationDe(avecSite(SITE_FR));
  const cas: [string, ReturnType<typeof saisieLocationDe>, Partial<ReturnType<typeof saisieLocationDe>>, Record<string, unknown>][] = [
    ['site inchangé', fr, {}, {}],
    ['aucun site, inchangé', sansSite, {}, {}],
    ['site posé', sansSite, { siteLivraisonId: 'site-be' }, { siteLivraisonId: 'site-be' }],
    ['site changé', fr, { siteLivraisonId: 'site-be' }, { siteLivraisonId: 'site-be' }],
    ['site retiré', fr, { siteLivraisonId: '' }, { siteLivraisonId: null }],
    ['autre champ, site inchangé', fr, { numeroDossier: 'DOS-2027-0002' }, { numeroDossier: 'DOS-2027-0002' }],
    ['site et libellé', fr, { siteLivraisonId: 'site-be', libelle: 'TEST Location du four renommée' }, { libelle: 'TEST Location du four renommée', siteLivraisonId: 'site-be' }],
  ];
  for (const [quoi, avant, changement, attendu] of cas) assert.deepEqual(corpsModificationLocation(avant, { ...avant, ...changement }), attendu, quoi);
});

// ---------------------------------------------------------------------------------------------------------------------
// Fiche de la location (cadrage, point 2).
// ---------------------------------------------------------------------------------------------------------------------

// Écarte : le pays écrit pour la France (« France » ou « FR ») ; un pays étranger écrit par son code (« BE ») ; un complément
// absent écrit « null » ou laissant une virgule de trop ; le site désigné par son seul nom (l'adresse est ce que la facture
// imprimera) ; un site absent écrit « — » ou vide.
test('site lisible : « Nom — adresse, complément, CP ville », le pays en toutes lettres hors France seulement ; sans complément, sans virgule de trop ; sans site : « Non renseigné »', () => {
  assert.equal(siteLisible(SITE_FR), 'TEST Dépôt du locataire — 8 allée des Travaux, Porte 2, 50000 Saint-Lô');
  assert.equal(siteLisible(SITE_BE), 'TEST Agence belge — 12 rue du Chantier, 1000 Bruxelles, Belgique');
  assert.equal(siteLisible({ ...SITE_FR, complementAdresse: null }), 'TEST Dépôt du locataire — 8 allée des Travaux, 50000 Saint-Lô');
  for (const site of [null, undefined]) assert.equal(siteLisible(site), 'Non renseigné', String(site));
});

// Écarte : une fiche sans la ligne du site ; le site absent écrit « — » (les autres absents de la fiche) au lieu de « Non
// renseigné » (cadrage, point 2) ; le site lu dans `siteLivraisonId` (un identifiant) au lieu de l'objet rendu.
test('fiche : ligne « Site de livraison » avec l’adresse du site (France, hors France), « Non renseigné » sans site', () => {
  const site = (c: ContratRecurrent) => new Map(lignesFicheLocation(c)).get('Site de livraison');
  assert.equal(site(avecSite(SITE_FR)), 'TEST Dépôt du locataire — 8 allée des Travaux, Porte 2, 50000 Saint-Lô');
  assert.equal(site(avecSite(SITE_BE)), 'TEST Agence belge — 12 rue du Chantier, 1000 Bruxelles, Belgique');
  assert.equal(site(location()), 'Non renseigné');
  assert.equal(site(location({ siteLivraisonId: 'site-fr', siteLivraison: null })), 'Non renseigné', 'identifiant seul : jamais affiché');
});

// Pièces au financeur de la fiche (facturesFinanceur ; R-1055-1, point 5). Écarte : une date en ISO ou reculée d'un jour sous
// UTC-9 (04-01-2027) ; un statut affiché par son code (« EMISE ») ; un avoir dit « Émise » (féminin) ; un brouillon écrit
// « Facture null » ou sans mention de l'absence de numéro ; un avoir écrit « Facture ».
test('pièce au financeur lisible : « Facture FA-… · Émise · JJ-MM-AAAA », « Facture sans numéro · Brouillon · … », « Avoir AV-… · Émis · … », « Annulée », « Réglée », sans recul de fuseau', () => {
  const piece = (extra: Partial<PieceFinanceur>): PieceFinanceur => ({ id: 'p-1', numero: 'FA-2027-0012', type: 'FACTURE', statut: 'EMISE', dateEmission: '2027-01-05T00:00:00.000Z', ...extra });
  assert.equal(pieceFinanceurLisible(piece({})), 'Facture FA-2027-0012 · Émise · 05-01-2027');
  assert.equal(pieceFinanceurLisible(piece({ numero: null, statut: 'BROUILLON', dateEmission: '2027-01-06T00:00:00.000Z' })), 'Facture sans numéro · Brouillon · 06-01-2027');
  assert.equal(pieceFinanceurLisible(piece({ numero: 'AV-2027-0003', type: 'AVOIR', dateEmission: '2027-01-07T00:00:00.000Z' })), 'Avoir AV-2027-0003 · Émis · 07-01-2027');
  assert.equal(pieceFinanceurLisible(piece({ statut: 'ANNULEE' })), 'Facture FA-2027-0012 · Annulée · 05-01-2027');
  assert.equal(pieceFinanceurLisible(piece({ statut: 'REGLEE', dateEmission: '2028-02-29' })), 'Facture FA-2027-0012 · Réglée · 29-02-2028');
});

// ---------------------------------------------------------------------------------------------------------------------
// Historique de la location (cadrage, point 3 ; N-E de #1056).
// ---------------------------------------------------------------------------------------------------------------------

const entree = (avant: unknown, apres: unknown): EntreeJournalContrat => ({
  id: 'e-1', action: 'MODIFICATION', avant, apres, motif: 'TEST motif', auteurNom: 'TEST Assistante', createdAt: '2027-01-10T09:00:00.000Z',
} as unknown as EntreeJournalContrat);

// L'« avant » et l'« après » d'une MODIFICATION sont la location rendue (siteLivraison compris). Écarte : un changement de site tu
// (aucune ligne avant K-6d-2) ; le site désigné par son identifiant ou en JSON ; un site absent écrit « — », « null » ou vide ; une
// ligne de site pour une modification qui ne le change pas ; une entrée d'avant K-6d-1 (clé absente) prise pour un changement.
test('historique : « Site de livraison : Non renseigné → Dépôt », « Dépôt → Agence », « Agence → Non renseigné » ; une ligne de plus avec un autre champ changé ; aucune ligne de site s’il ne change pas', () => {
  const sans = location();
  const fr = avecSite(SITE_FR);
  const be = avecSite(SITE_BE);
  assert.deepEqual(resumeEntree(entree(sans, fr)), ['Site de livraison : Non renseigné → TEST Dépôt du locataire']);
  assert.deepEqual(resumeEntree(entree(fr, be)), ['Site de livraison : TEST Dépôt du locataire → TEST Agence belge']);
  assert.deepEqual(resumeEntree(entree(be, sans)), ['Site de livraison : TEST Agence belge → Non renseigné']);
  assert.deepEqual(resumeEntree(entree(fr, { ...fr, numeroDossier: 'DOS-2027-0002' })), ['Numéro de dossier : DOS-2027-0001 → DOS-2027-0002'], 'site inchangé : aucune ligne de site');
  const deux = resumeEntree(entree(sans, { ...fr, numeroDossier: 'DOS-2027-0002' }));
  assert.deepEqual(deux, ['Numéro de dossier : DOS-2027-0001 → DOS-2027-0002', 'Site de livraison : Non renseigné → TEST Dépôt du locataire']);
  const ancienne = { ...sans } as Record<string, unknown>;
  delete ancienne.siteLivraisonId;
  delete ancienne.siteLivraison;
  assert.deepEqual(resumeEntree(entree(ancienne, { ...sans, numeroDossier: 'X' })), ['Numéro de dossier : DOS-2027-0001 → X'], 'entrée d’avant K-6d-1 : pas de ligne de site');
  for (const ligne of [...deux, ...resumeEntree(entree(fr, be))]) assert.ok(!/site-fr|site-be|[{}]|null|siteLivraison/.test(ligne), ligne);
});

// ---------------------------------------------------------------------------------------------------------------------
// Location financée d'une facture hors affaire (cadrage, points 4 et 5).
// ---------------------------------------------------------------------------------------------------------------------

// Registre tel que GET /api/contrats-recurrents le rend (plus récents d'abord) : le client « client-fin » est le financeur de
// L1 (active) et de L4 (annulée) ; il est le locataire de L3, financée par un autre ; A1 est son abonnement ; L2 et L5 ne le
// concernent pas.
const L1 = location({ id: 'L1' });
const A1 = location({ id: 'A1', type: 'ABONNEMENT', clientId: 'client-fin', client: { id: 'client-fin', raisonSociale: 'TEST Financement Normand' }, financeurId: null, financeur: null } as Partial<ContratRecurrent>);
const L2 = location({ id: 'L2', financeurId: 'fin-2', financeur: { id: 'fin-2', actif: true, client: { id: 'client-autre', raisonSociale: 'TEST Autre financeur' } } });
const L3 = location({ id: 'L3', clientId: 'client-fin', client: { id: 'client-fin', raisonSociale: 'TEST Financement Normand' }, financeurId: 'fin-2', financeur: { id: 'fin-2', actif: true, client: { id: 'client-autre', raisonSociale: 'TEST Autre financeur' } } });
const L4 = location({ id: 'L4', statut: 'ANNULE' });
const L5 = location({ id: 'L5', financeurId: null, financeur: null });
const L6 = location({ id: 'L6', statut: 'TERMINE' });
// Témoin défensif : un contrat d'un autre type ne porte jamais de financeur (la base le refuse, K-6a) ; s'il en portait un, il ne
// serait pas proposé (cadrage, critère « locationsDuFinanceur (type, financeur) »).
const A2 = location({ id: 'A2', type: 'ABONNEMENT' });

// Écarte : un filtre sur le locataire (`client.id`) au lieu de la fiche client du financeur ; sur l'identifiant du financeur
// (`financeurId`, qui n'est pas la fiche client choisie sur la facture) ; un abonnement du même client gardé ; les annulées
// retirées dès ce filtre (l'écran en a besoin pour lire le lien d'une pièce ancienne) ; l'ordre du registre changé.
test('locations du financeur : type « LOCATION » dont la fiche client du financeur est le client de la facture, annulées comprises, dans l’ordre du registre ; ni locataire, ni abonnement, ni autre financeur ; aucun client : aucune', () => {
  const registre = [L1, A1, A2, L2, L3, L4, L5, L6];
  assert.deepEqual(locationsDuFinanceur(registre, 'client-fin').map((c) => c.id), ['L1', 'L4', 'L6']);
  assert.deepEqual(locationsDuFinanceur(registre, 'fin-1').map((c) => c.id), [], 'identifiant du financeur : pas la fiche client');
  assert.deepEqual(locationsDuFinanceur(registre, 'client-autre').map((c) => c.id), ['L2', 'L3']);
  assert.deepEqual(locationsDuFinanceur(registre, '').map((c) => c.id), []);
  assert.deepEqual(locationsDuFinanceur([], 'client-fin'), []);
});

// Choix par défaut 4 de #1055 : une location annulée ne reçoit pas de lien, une clôturée oui. Écarte : une annulée proposée ; une
// clôturée retirée ; le lien actuel d'un brouillon vers une location annulée depuis retiré de la liste (l'écran le perdrait sans
// le vouloir à l'enregistrement d'un autre champ) ; une autre valeur actuelle qui ferait revenir les annulées.
test('locations liables : sans les annulées, sauf la valeur actuelle ; les clôturées restent ; l’ordre est gardé', () => {
  const duFinanceur = [L1, L4, L6];
  assert.deepEqual(locationsLiables(duFinanceur).map((c) => c.id), ['L1', 'L6']);
  assert.deepEqual(locationsLiables(duFinanceur, '').map((c) => c.id), ['L1', 'L6']);
  assert.deepEqual(locationsLiables(duFinanceur, 'L4').map((c) => c.id), ['L1', 'L4', 'L6'], 'valeur actuelle annulée : gardée');
  assert.deepEqual(locationsLiables(duFinanceur, 'L1').map((c) => c.id), ['L1', 'L6']);
  assert.deepEqual(locationsLiables(duFinanceur, 'inconnue').map((c) => c.id), ['L1', 'L6']);
});

// Options de la liste « Location financée (facultatif) » et ligne en lecture d'une pièce émise. Écarte : un statut écrit par son
// code ou avec une majuscule au milieu du texte (« (Terminé) ») ; un état « actif » écrit ; l'absence de site tue (c'est ce qui
// compte pour l'adresse de livraison) ; un état mal joint (« (terminé) (sans site de livraison) ») ; un dossier absent écrit
// « null » ; le financeur nommé à la place du locataire.
test('option d’une location : « libellé — dossier n° X — locataire Y », suivi de « (terminé) », « (sans site de livraison) » ou « (terminé, sans site de livraison) » ; rien pour une location active avec site ; dossier absent « — »', () => {
  const base = 'TEST Location du four — dossier n° DOS-2027-0001 — locataire TEST Boulangerie du Port';
  assert.equal(locationLisible(avecSite(SITE_FR)), base);
  assert.equal(optionLocationFinancee(avecSite(SITE_FR)), base);
  assert.equal(optionLocationFinancee(location()), `${base} (sans site de livraison)`);
  assert.equal(optionLocationFinancee(avecSite(SITE_FR, { statut: 'TERMINE' })), `${base} (terminé)`);
  assert.equal(optionLocationFinancee(location({ statut: 'TERMINE' })), `${base} (terminé, sans site de livraison)`);
  assert.equal(optionLocationFinancee(location({ statut: 'ANNULE' })), `${base} (annulé, sans site de livraison)`);
  assert.equal(locationLisible(location({ numeroDossier: null })), 'TEST Location du four — dossier n° — — locataire TEST Boulangerie du Port');
});

// ---------------------------------------------------------------------------------------------------------------------
// Confirmation de l'émission (cadrage, point 6 ; R-1055-1, point 2).
// ---------------------------------------------------------------------------------------------------------------------

// Écarte : une confirmation qui ne reprendrait pas le rappel du serveur tel quel (texte recomposé par l'écran) ; une question
// muette sur l'effet de l'émission (numérotée et figée) ; un rappel placé après la question.
test('confirmation de l’émission : le rappel du serveur, une ligne vide, puis « Émettre cette facture telle quelle ? Une fois émise, elle est numérotée et figée. »', () => {
  const question = 'Émettre cette facture telle quelle ? Une fois émise, elle est numérotée et figée.';
  assert.equal(confirmationEmissionLivraison(SANS_SITE), `${SANS_SITE}\n\n${question}`);
  assert.equal(confirmationEmissionLivraison(SANS_LIEN), `${SANS_LIEN}\n\n${question}`);
});

// Lot K-6b : écrans des financeurs et de la location financée, règles d'affichage du client (lib/financeurs.ts et les ajouts du
// lot à lib/contratsRecurrents.ts). Suite de K-6a (#1050, serveur) ; cadrage de l'issue #1049 et réponses de Nelson du 25-12-2026
// (commentaire 8074960371), mot pour mot :
//  - 19:45:59 UTC, « Quand un financeur loue le matériel à votre client, qui facture les loyers ? » : « Le financeur » ;
//  - 19:46:05 UTC, « Que faut-il voir d'une location financée dans Iris ? » : « L'essentiel du contrat ».
// Lecture retenue (même commentaire) : suivi de l'essentiel (financeur, numéro de dossier, début, durée, date de fin, loyer et
// périodicité indicatifs), aucune facture de loyer, aucun calendrier des loyers. Choix par défaut 2 de #1049 (libellés
// « Location financée », « Financeur », « Numéro de dossier »), à confirmer. Condition C-K6-1 de l'avis de l'expert-comptable
// sur le cadrage : le loyer affiché est indicatif et ne se facture pas dans Iris. Points N-1 et N-3 de l'issue de suivi #1051 :
// libellé du type et de l'historique (numeroDossier, loyerHt) ; le loyer part toujours avec une périodicité changée (le serveur
// l'exige alors : REFUS_LOYER_EXIGE, server/src/domaines/contratsRecurrents/location.ts).
//
// Décision appliquée aussi : « Valeurs non decidees : pas de valeurs par defaut » (réponse de Nelson du 28-11-2026, 16:33:36 UTC) :
// aucune saisie préremplie à la création d'une location.
//
// `test:unit` tourne avec TZ=Pacific/Gambier (UTC-9) : une date lue au fuseau du processus, et non telle qu'écrite, s'y voit (la
// veille). Montants : le loyer est indicatif, stocké tel que saisi ; l'écran l'affiche au centime, au format français, avec sa
// période, sans aucun calcul. Chaque attendu écarte une lecture nommée au test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AIDE_LOCATION, AIDE_LOYER, corpsCreationLocation, corpsModificationLocation, LIBELLE_DATE_FIN, LIBELLE_DUREE_LOCATION, LIBELLE_FINANCEUR,
  LIBELLE_LOCATION, LIBELLE_LOYER, LIBELLE_NUMERO_DOSSIER, ligneListeLocation, lignesFicheLocation, loyerLisible, nomFinanceur,
  saisieLocationDe, saisieLocationVide, type SaisieLocation,
} from '../src/lib/financeurs.ts';
import { LIBELLES_TYPE, resumeEntree, type ContratRecurrent, type EntreeJournalContrat } from '../src/lib/contratsRecurrents.ts';

const NBSP = '\u00a0'; // espace insécable d'Intl avant « € »
const NNBSP = '\u202f'; // espace fine insécable d'Intl, séparateur des milliers en fr-FR
// Montant attendu écrit avec des espaces ordinaires : « _ » marque le séparateur des milliers (espace fine insécable), « € » est
// précédé d'une espace insécable, comme Intl fr-FR les écrit.
const euros = (texte: string) => texte.replace(/_/g, NNBSP).replace(/ €/g, `${NBSP}€`);

const SOURCES_CLIENT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const page = (relatif: string) => readFileSync(path.join(SOURCES_CLIENT, relatif), 'utf8').replace(/\s+/g, ' ');

// Location telle que le serveur la rend (fiche, liste ou réponse du PATCH) : début le 15-01-2027 à minuit UTC (la veille sous
// UTC-9), 36 mois, date de fin la veille de l'anniversaire, loyer trimestriel à échoir de 1 234,56 € HT, signature le 20-12-2026.
const location = (extra: Partial<ContratRecurrent> = {}): ContratRecurrent => ({
  id: 'loc-1', clientId: 'client-1', client: { id: 'client-1', raisonSociale: 'TEST Boulangerie du Port' }, type: 'LOCATION', statut: 'ACTIF',
  libelle: 'TEST Location du four', dateDebut: '2027-01-15T00:00:00.000Z', dateSignature: '2026-12-20T00:00:00.000Z',
  periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 36, reconductionTacite: false,
  financeurId: 'fin-1', financeur: { id: 'fin-1', actif: true, client: { id: 'client-fin', raisonSociale: 'TEST Financement Normand' } },
  numeroDossier: 'DOS-2027-0001', loyerHt: 1234.56, dateFinLocation: '2030-01-14',
  contratMaintenance: null, preavisMois: null, dureeReconductionMois: null, regimeConsommateur: null, tauxRemise: null, tauxAugmentation: null,
  updatedAt: '2026-12-25T10:00:00.000Z', ...extra,
} as unknown as ContratRecurrent);

// ---------------------------------------------------------------------------------------------------------------------
// Libellés (choix par défaut 2 de #1049 ; N-1 de #1051 ; condition C-K6-1 de l'expert-comptable).
// ---------------------------------------------------------------------------------------------------------------------

// Écarte : un type affiché par son code (« LOCATION ») ou par « Location » seul (la location en propre se saisit comme un
// abonnement, K-6c) ; un loyer présenté comme facturé ou dû ; une aide muette sur la facture du matériel au financeur (Q-K6-3,
// « Facture hors affaire au financeur »).
test('libellés : « Location financée » pour le type LOCATION (registre et écran), « Financeur », « Numéro de dossier », « Loyer indicatif HT », « Durée de la location », « Date de fin » ; loyer dit indicatif, facturé par le financeur et non par Iris ; matériel facturé au financeur hors affaire', () => {
  assert.equal(LIBELLES_TYPE.LOCATION, 'Location financée');
  assert.equal(LIBELLE_LOCATION, LIBELLES_TYPE.LOCATION, 'même mot sur la fiche et au registre');
  assert.deepEqual([LIBELLE_FINANCEUR, LIBELLE_NUMERO_DOSSIER, LIBELLE_LOYER, LIBELLE_DUREE_LOCATION, LIBELLE_DATE_FIN],
    ['Financeur', 'Numéro de dossier', 'Loyer indicatif HT', 'Durée de la location', 'Date de fin']);
  assert.equal(AIDE_LOYER, 'Indicatif, par période : les loyers sont facturés au client par le financeur, pas par Iris.');
  assert.match(AIDE_LOCATION, /loue au client et lui facture les loyers/);
  assert.match(AIDE_LOCATION, /se facture au financeur par une facture hors affaire/);
  for (const texte of [AIDE_LOYER, AIDE_LOCATION, LIBELLE_LOYER]) assert.ok(!texte.includes('\''), `apostrophe typographique : ${texte}`);
});

// ---------------------------------------------------------------------------------------------------------------------
// Saisie et corps des requêtes (FormulaireLocation).
// ---------------------------------------------------------------------------------------------------------------------

// « Pas de valeurs par defaut » (28-11-2026). Écarte : une périodicité, un terme ou une durée proposés d'avance.
// Lot K-6d-2 (cadrage, point 1) : site de livraison facultatif, vide à la création (aucun site proposé d'avance).
test('création : aucune valeur proposée (libellé, signature, dossier, loyer, périodicité, terme, durée, site de livraison vides)', () => {
  assert.deepEqual(saisieLocationVide(), {
    libelle: '', dateSignature: '', numeroDossier: '', loyerHt: '', periodiciteFacturationMois: '', terme: '', dureeEngagementMois: '',
    siteLivraisonId: '',
  });
});

// Écarte : une date relue au fuseau du processus (19-12-2026 au lieu du 20-12-2026 sous UTC-9) ou en ISO ; un loyer resaisi au
// point décimal (« 1234.5 », refusé à la relecture d'un Français) ou complété d'un zéro inventé ; un loyer absent écrit « null »
// ou « 0 » ; une durée absente écrite « null ». Lot K-6d-2 : une location sans site de livraison (clé absente, comme ici) reprend
// un site vide (le cas d'un site renseigné : adresseLivraisonLocation.test.ts).
test('modification : la saisie reprend la location (signature JJ-MM-AAAA sans recul de fuseau, loyer à la virgule, périodicité et durée en texte, site de livraison vide sans site) ; loyer et signature absents donnent des champs vides', () => {
  assert.deepEqual(saisieLocationDe(location({ loyerHt: 1234.5 })), {
    libelle: 'TEST Location du four', dateSignature: '20-12-2026', numeroDossier: 'DOS-2027-0001', loyerHt: '1234,5',
    periodiciteFacturationMois: '3', terme: 'A_ECHOIR', dureeEngagementMois: '36', siteLivraisonId: '',
  });
  const sansLoyer = saisieLocationDe(location({ loyerHt: null, dateSignature: null, numeroDossier: null }));
  assert.deepEqual([sansLoyer.loyerHt, sansLoyer.dateSignature, sansLoyer.numeroDossier], ['', '', '']);
});

const SAISIE: SaisieLocation = {
  libelle: 'TEST Location du four', dateSignature: ' 20-12-2026 ', numeroDossier: 'DOS-2027-0001', loyerHt: ' 1234,56 ',
  periodiciteFacturationMois: '3', terme: 'A_ECHOIR', dureeEngagementMois: '36', siteLivraisonId: '',
};

// Corps de POST /api/contrats-recurrents (serveur de K-6a : lireSaisieLocation). Écarte : une option d'abonnement envoyée
// (reconduction, préavis, régime, remise, augmentation, lignes : refusées avec une valeur, inutiles vides) ; un loyer vide envoyé
// en chaîne vide ou en zéro (« non connu » s'écrit null) ; une date de signature vide envoyée (elle est facultative) ; une date de
// début ou une signature non rognées ; un type autre que LOCATION.
test('création : corps de POST /api/contrats-recurrents (type LOCATION, client, financeur, début rogné, libellé, dossier, loyer rogné, périodicité, terme, durée, signature) ; loyer vide ou fait d’espaces → null ; signature vide → absente ; aucune option d’abonnement', () => {
  const entete = { clientId: 'client-1', financeurId: 'fin-1', dateDebut: ' 15-01-2027 ' };
  assert.deepEqual(corpsCreationLocation(entete, SAISIE), {
    type: 'LOCATION', clientId: 'client-1', financeurId: 'fin-1', dateDebut: '15-01-2027', libelle: 'TEST Location du four', numeroDossier: 'DOS-2027-0001',
    loyerHt: '1234,56', periodiciteFacturationMois: '3', terme: 'A_ECHOIR', dureeEngagementMois: '36', dateSignature: '20-12-2026',
  });
  for (const loyerHt of ['', '   ']) {
    const corps = corpsCreationLocation(entete, { ...SAISIE, loyerHt, dateSignature: '  ' });
    assert.equal(corps.loyerHt, null, `loyer ${JSON.stringify(loyerHt)} : « non connu »`);
    assert.ok(!Object.prototype.hasOwnProperty.call(corps, 'dateSignature'), 'signature vide : absente du corps');
  }
  for (const cle of ['reconductionTacite', 'preavisMois', 'dureeReconductionMois', 'regimeConsommateur', 'tauxRemise', 'tauxAugmentation', 'lignes']) {
    assert.ok(!Object.prototype.hasOwnProperty.call(corpsCreationLocation(entete, SAISIE), cle), `${cle} : jamais envoyé`);
  }
});

// Corps de PATCH /api/contrats-recurrents/:id (sans le motif ni la version, ajoutés par le formulaire) : seuls les champs changés.
// N-3 de #1051 : le serveur refuse une périodicité changée sans le loyer quand un loyer est en place (REFUS_LOYER_EXIGE) ; le
// formulaire envoie donc toujours le loyer avec une périodicité changée, même inchangé, et null s'il est vide. Écarte : un corps
// qui renverrait tous les champs (une modification du seul libellé journaliserait aussi le reste, et le serveur la dirait
// « inchangée » pour un champ identique) ; une périodicité changée envoyée seule (refus du serveur) ; un loyer vidé envoyé en chaîne
// vide (« non connu » s'écrit null) ; une signature vidée envoyée en chaîne vide ; un changement d'espaces seul pris pour un
// changement de loyer, de signature ou de durée ; le client, le financeur, le type ou la date de début envoyés (figés : refus 400).
test('modification : corps du PATCH, seuls les champs changés ; loyer toujours envoyé avec une périodicité changée (inchangé, vidé → null, même sans loyer en place) ; loyer vidé → null ; signature vidée → null ; espaces seuls sans effet ; jamais le client, le financeur, le type ni la date de début', () => {
  const avant = saisieLocationDe(location());
  assert.equal(avant.loyerHt, '1234,56', 'témoin : loyer en place');
  const cas: [string, Partial<SaisieLocation>, Record<string, unknown>][] = [
    ['rien', {}, {}],
    ['libellé', { libelle: 'TEST Location du four renommée' }, { libelle: 'TEST Location du four renommée' }],
    ['périodicité seule', { periodiciteFacturationMois: '12' }, { periodiciteFacturationMois: '12', loyerHt: '1234,56' }],
    ['périodicité et loyer vidé', { periodiciteFacturationMois: '1', loyerHt: '' }, { periodiciteFacturationMois: '1', loyerHt: null }],
    ['périodicité et loyer changé', { periodiciteFacturationMois: '6', loyerHt: '2400' }, { periodiciteFacturationMois: '6', loyerHt: '2400' }],
    ['loyer seul', { loyerHt: ' 1500,05 ' }, { loyerHt: '1500,05' }],
    ['loyer vidé', { loyerHt: '  ' }, { loyerHt: null }],
    ['loyer, espaces seuls', { loyerHt: '1234,56 ' }, {}],
    ['signature', { dateSignature: '22-12-2026' }, { dateSignature: '22-12-2026' }],
    ['signature vidée', { dateSignature: '' }, { dateSignature: null }],
    ['signature, espaces seuls', { dateSignature: ' 20-12-2026' }, {}],
    ['numéro de dossier', { numeroDossier: 'DOS-2027-0002' }, { numeroDossier: 'DOS-2027-0002' }],
    ['terme', { terme: 'ECHU' }, { terme: 'ECHU' }],
    ['durée', { dureeEngagementMois: '48' }, { dureeEngagementMois: '48' }],
    ['durée, espaces seuls', { dureeEngagementMois: ' 36 ' }, {}],
  ];
  for (const [quoi, changement, attendu] of cas) {
    const corps = corpsModificationLocation(avant, { ...avant, ...changement });
    assert.deepEqual(corps, attendu, quoi);
    for (const cle of ['clientId', 'financeurId', 'type', 'dateDebut', 'motif']) assert.ok(!Object.prototype.hasOwnProperty.call(corps, cle), `${quoi} : ${cle} jamais envoyé`);
  }
  // Location sans loyer : la périodicité changée part avec un loyer null (« non connu »), que le serveur admet.
  const sansLoyer = saisieLocationDe(location({ loyerHt: null }));
  assert.deepEqual(corpsModificationLocation(sansLoyer, { ...sansLoyer, periodiciteFacturationMois: '12' }), { periodiciteFacturationMois: '12', loyerHt: null });
});

// ---------------------------------------------------------------------------------------------------------------------
// Affichage : loyer, fiche, registre.
// ---------------------------------------------------------------------------------------------------------------------

// Montant (règle 2 de la méthode) : le loyer s'affiche tel que rendu, au centime, au format français, suivi de « HT » et de sa
// période, sans calcul. Chaque attendu écarte :
//  - « 1 234,56 € HT par mois » (1 234,56, mensuel) : un loyer écrit au point (« 1234.56 »), sans séparateur de milliers, arrondi
//    à l'euro (fmtEuro : « 1 235 € »), à la forme des documents (espace ordinaire avant « € »), sans « HT » ou sans période ;
//  - « 1 234,50 € HT par trimestre » (1 234,5) : des centimes tronqués (« 1 234,5 € ») ; un loyer multiplié par la périodicité
//    (3 703,50 €) ou ramené au mois (411,50 €) ; « par mois » écrit pour toute périodicité ;
//  - « 2 400,00 € HT par semestre » et « 9 999 999 999,99 € HT par an » : une période mal nommée (« semestriel », « par année ») ;
//    le plus grand loyer admis par le serveur perdu par un flottant (« 10 000 000 000,00 € ») ;
//  - « 0,01 € HT par mois » : un petit loyer effacé ou écrit « 0,00 € » ;
//  - « Non renseigné » : un loyer absent écrit « 0,00 € HT par mois » (un loyer nul n'existe pas : le serveur le refuse) ou « — ».
test('loyer lisible : au centime, au format français, « HT » et sa période (par mois, par trimestre, par semestre, par an) ; absent : « Non renseigné »', () => {
  for (const [loyerHt, periodiciteFacturationMois, attendu] of [
    [1234.56, 1, '1_234,56 € HT par mois'], [1234.5, 3, '1_234,50 € HT par trimestre'], [2400, 6, '2_400,00 € HT par semestre'],
    [9999999999.99, 12, '9_999_999_999,99 € HT par an'], [0.01, 1, '0,01 € HT par mois'],
  ] as const) {
    assert.equal(loyerLisible({ loyerHt, periodiciteFacturationMois }), euros(attendu), `${loyerHt} (${periodiciteFacturationMois} mois)`);
  }
  assert.equal(loyerLisible({ loyerHt: 1234.56, periodiciteFacturationMois: 1 }), `1${NNBSP}234,56${NBSP}€ HT par mois`, 'espaces exactes');
  for (const loyerHt of [null, undefined]) assert.equal(loyerLisible({ loyerHt, periodiciteFacturationMois: 3 }), 'Non renseigné');
});

// Fiche d'une location (ContratRecurrentDetail.tsx, lignesFicheLocation) : l'essentiel du contrat (Q-K6-2), et rien de ce qu'une
// location n'a pas. Écarte : des dates en ISO ou reculées d'un jour sous UTC-9 (14-01-2027, 13-01-2030, 19-12-2026) ; la date de
// fin recalculée par l'écran (« aucun second calcul de dates », D2 du contrôle de cohérence : elle vient du serveur) ; le jour
// anniversaire (15-01-2030) ; un financeur désactivé non signalé ; un financeur affiché par son identifiant ; un loyer sans sa
// période ; « Engagement », « Reconduction tacite », « Préavis », « Régime », « Remise » ou « Augmentation » montrés pour une
// location (choix par défaut 6 de #1049 et NK-16 : elle n'en a pas) ; « Périodicité de facturation » ou « Terme » seuls, qui
// laisseraient croire qu'Iris facture les loyers. Lot K-6d-2 (cadrage, point 2) : ligne « Site de livraison », « Non renseigné » sans
// site (le site renseigné : adresseLivraisonLocation.test.ts).
test('fiche d’une location : client, type « Location financée », financeur (« (désactivé) » s’il l’est), numéro de dossier, site de livraison, début, fin (du serveur), durée, signature en JJ-MM-AAAA sans recul de fuseau, loyer indicatif avec sa période, périodicité et terme des loyers ; aucune option d’abonnement ; « — » ou « Non renseigné » pour l’absent', () => {
  const lignes = (c: ContratRecurrent) => new Map(lignesFicheLocation(c));
  const fiche = lignes(location());
  const attendu: [string, string][] = [
    ['Client', 'TEST Boulangerie du Port'], ['Type', 'Location financée'], ['Financeur', 'TEST Financement Normand'], ['Numéro de dossier', 'DOS-2027-0001'],
    ['Site de livraison', 'Non renseigné'], ['Date de début', '15-01-2027'], ['Date de fin', '14-01-2030'], ['Durée de la location', '36 mois'], ['Date de signature', '20-12-2026'],
    ['Loyer indicatif HT', `1${NNBSP}234,56${NBSP}€ HT par trimestre`], ['Périodicité des loyers', 'Trimestrielle'], ['Terme des loyers', 'À échoir'],
  ];
  for (const [terme, valeur] of attendu) assert.equal(fiche.get(terme), valeur, terme);
  assert.deepEqual([...fiche.keys()].filter((terme) => terme !== 'Statut').sort(), attendu.map(([terme]) => terme).sort(), 'aucune autre ligne');
  for (const terme of ['Engagement', 'Reconduction tacite', 'Préavis de résiliation', 'Durée de chaque reconduction', 'Client consommateur ou non-professionnel', 'Périodicité de facturation', 'Terme']) {
    assert.ok(!fiche.has(terme), `${terme} : absent d’une location`);
  }
  assert.ok(![...fiche.keys()].some((terme) => /remise|augmentation/i.test(terme)), 'ni remise ni augmentation');
  // Date de fin : celle du serveur, jamais recalculée (une valeur arbitraire le montre).
  assert.equal(lignes(location({ dateFinLocation: '2031-06-30' })).get('Date de fin'), '30-06-2031', 'date de fin du serveur, telle quelle');
  const desactive = lignes(location({ financeur: { id: 'fin-1', actif: false, client: { id: 'client-fin', raisonSociale: 'TEST Financement Normand' } } }));
  assert.equal(desactive.get('Financeur'), 'TEST Financement Normand (désactivé)');
  const vide = lignes(location({ dateSignature: null, numeroDossier: null, loyerHt: null, dateFinLocation: null, financeur: null, periodiciteFacturationMois: 12, terme: 'ECHU' }));
  assert.deepEqual(['Date de signature', 'Numéro de dossier', 'Loyer indicatif HT', 'Date de fin', 'Financeur', 'Périodicité des loyers', 'Terme des loyers'].map((t) => vide.get(t)),
    ['—', '—', 'Non renseigné', '—', '—', 'Annuelle', 'Échu']);
  assert.equal(nomFinanceur(location({ financeur: null })), '—');
});

// La fiche d'un contrat récurrent montre son statut (ligne « Statut » de la fiche générique, lot K-1a-3) ; une location clôturée ou
// annulée doit le dire aussi, puisqu'elle n'a plus d'action. Écarte : une fiche de location sans statut (après la clôture, rien ne
// dirait qu'elle est terminée, hors de la liste du registre).
test('fiche d’une location : le statut se lit (« Actif », « Terminé », « Annulé »), comme sur la fiche de tout contrat récurrent', () => {
  for (const [statut, libelle] of [['ACTIF', 'Actif'], ['TERMINE', 'Terminé'], ['ANNULE', 'Annulé']] as const) {
    assert.equal(new Map(lignesFicheLocation(location({ statut }))).get('Statut'), libelle, statut);
  }
});

// Ligne du registre (ContratsRecurrents.tsx), sous « client · Location financée ». Écarte : la ligne d'un abonnement
// (« Facturation trimestrielle », « 36 mois » : N-1 de #1051) ; des dates en ISO ou reculées sous UTC-9 ; une fin inventée quand
// le serveur n'en rend pas ; le financeur absent.
test('registre : ligne d’une location « Financeur : … · Dossier n° … · Début : JJ-MM-AAAA · Fin : JJ-MM-AAAA », sans facturation ; sans date de fin du serveur, pas de « Fin »', () => {
  assert.equal(ligneListeLocation(location()), 'Financeur : TEST Financement Normand · Dossier n° DOS-2027-0001 · Début : 15-01-2027 · Fin : 14-01-2030');
  assert.equal(ligneListeLocation(location({ dateDebut: '2028-02-29T00:00:00.000Z', dateFinLocation: '2029-02-27' })), 'Financeur : TEST Financement Normand · Dossier n° DOS-2027-0001 · Début : 29-02-2028 · Fin : 27-02-2029');
  for (const dateFinLocation of [null, undefined]) {
    assert.equal(ligneListeLocation(location({ dateFinLocation })), 'Financeur : TEST Financement Normand · Dossier n° DOS-2027-0001 · Début : 15-01-2027', String(dateFinLocation));
  }
  assert.equal(ligneListeLocation(location({ financeur: null, numeroDossier: null })), 'Financeur : — · Dossier n° — · Début : 15-01-2027 · Fin : 14-01-2030');
  assert.doesNotMatch(ligneListeLocation(location()), /Facturation|Engagement|mois/, 'rien de la facturation d’un abonnement');
});

// ---------------------------------------------------------------------------------------------------------------------
// Historique (resumeEntree ; N-1 de #1051 : « Libellés de l'historique à ajouter pour numeroDossier et loyerHt »).
// ---------------------------------------------------------------------------------------------------------------------

const entree = (action: EntreeJournalContrat['action'], avant: unknown, apres: unknown): EntreeJournalContrat => ({
  id: 'e-1', action, avant, apres, motif: action === 'CREATION' ? null : 'TEST motif', auteurNom: 'TEST Assistante', createdAt: '2027-01-10T09:00:00.000Z',
} as unknown as EntreeJournalContrat);

// L'« après » de l'entrée CREATION d'une location est la fiche rendue (financeur avec la raison sociale de sa fiche, lignes vides).
// Écarte : le résumé d'un abonnement (« Contrat … créé, sans ligne ») ; le financeur par son identifiant ; un JSON brut.
test('historique : création d’une location « Location financée « … » créée, financeur …, dossier n° … » ; sans financeur dans l’entrée, sans lui', () => {
  const apres = { ...location(), lignes: [] };
  assert.deepEqual(resumeEntree(entree('CREATION', null, apres)), ['Location financée « TEST Location du four » créée, financeur TEST Financement Normand, dossier n° DOS-2027-0001.']);
  assert.deepEqual(resumeEntree(entree('CREATION', null, { ...apres, financeur: null })), ['Location financée « TEST Location du four » créée, dossier n° DOS-2027-0001.']);
  assert.deepEqual(resumeEntree(entree('CREATION', null, { type: 'ABONNEMENT', libelle: 'TEST Abonnement', lignes: [] })), ['Contrat « TEST Abonnement » créé, sans ligne.'], 'témoin : abonnement inchangé');
});

// Montant : le loyer de l'historique s'écrit au centime, au format français. Chaque attendu écarte : un champ changé tu (le numéro de
// dossier ou le loyer, absents du résumé avant K-6b) ; un code de champ affiché (« numeroDossier », « loyerHt ») ; un loyer en
// nombre brut (« 1234.56 → 1500.05 ») ou arrondi à l'euro (« 1 235 € ») ; 1 500,5 écrit « 1 500,5 € » ; un loyer vidé écrit
// « 0,00 € » ou « null » au lieu de « — » ; une ligne pour un champ inchangé.
test('historique : modification du numéro de dossier « Numéro de dossier : … → … » et du loyer « Loyer indicatif HT : 1 234,56 € → 1 500,50 € » (vidé : « → — » ; posé : « — → ») ; avec la périodicité, une ligne chacun', () => {
  const avant = location();
  assert.deepEqual(resumeEntree(entree('MODIFICATION', avant, { ...avant, numeroDossier: 'DOS-2027-0002' })), ['Numéro de dossier : DOS-2027-0001 → DOS-2027-0002']);
  assert.deepEqual(resumeEntree(entree('MODIFICATION', avant, { ...avant, loyerHt: 1500.5 })), [`Loyer indicatif HT : 1${NNBSP}234,56${NBSP}€ → 1${NNBSP}500,50${NBSP}€`]);
  assert.deepEqual(resumeEntree(entree('MODIFICATION', avant, { ...avant, loyerHt: null })), [`Loyer indicatif HT : 1${NNBSP}234,56${NBSP}€ → —`]);
  assert.deepEqual(resumeEntree(entree('MODIFICATION', { ...avant, loyerHt: null }, { ...avant, loyerHt: 99.9 })), [`Loyer indicatif HT : — → 99,90${NBSP}€`]);
  const deux = resumeEntree(entree('MODIFICATION', avant, { ...avant, periodiciteFacturationMois: 12, loyerHt: 5000 }));
  assert.equal(deux.length, 2, JSON.stringify(deux));
  assert.equal(deux[1], `Loyer indicatif HT : 1${NNBSP}234,56${NBSP}€ → 5${NNBSP}000,00${NBSP}€`);
  assert.match(deux[0], /Trimestrielle → Annuelle$/);
  for (const ligne of [...deux, ...resumeEntree(entree('MODIFICATION', avant, { ...avant, numeroDossier: 'X' }))]) assert.ok(!/[{}]|numeroDossier|loyerHt|\d{4}-\d{2}-\d{2}/.test(ligne), ligne);
});

// ---------------------------------------------------------------------------------------------------------------------
// Fiche : aides de la clôture et de l'annulation d'une location (ContratRecurrentDetail.tsx).
// ---------------------------------------------------------------------------------------------------------------------

// Choix par défaut 8 de #1049 (« Clôture motivée à tout moment ») et choix 4 (numéro unique par financeur hors location annulée).
// Écarte : l'aide d'un abonnement servie à une location (« toutes ses lignes doivent avoir une date de fin », « date d'effet de
// la résiliation » : elle n'a ni ligne ni résiliation) ; une annulation muette sur le numéro de dossier libéré.
test('location financée : aides de la clôture (« Le contrat passera « Terminé » et ne se modifiera plus. ») et de l’annulation (numéro de dossier réutilisable), servies avant celles des autres contrats', () => {
  const source = page('pages/ContratRecurrentDetail.tsx');
  assert.ok(source.includes("aide={location ? (dialogue === 'TERMINE' ? 'Le contrat passera « Terminé » et ne se modifiera plus. Une location financée ne se clôture qu’avec son site de livraison.' : 'Le contrat passera « Annulé » et ne se modifiera plus ; son numéro de dossier pourra resservir pour une autre location du même financeur.') :"), 'aides de la location, d’abord');
});

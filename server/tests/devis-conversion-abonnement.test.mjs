// Lot K-5a-2 : devis converti en abonnement (cadrage du lot K-5 ; issue de cadrage #1033).
//
// Décisions de Nelson appliquées (réponses du 24-12-2026 aux cartes du cadrage, mot pour mot, #1033) :
//  - 19:19:39 UTC : « Tout sur le devis, signé » (la conversion recopie tels quels les prix, la remise, la hausse annuelle, la
//    périodicité, l'engagement, la reconduction et le préavis signés) ;
//  - 19:19:00 UTC : « Oui, comme les autres paires » (un chantier et un abonnement depuis le même devis) ;
//  - 19:19:23 UTC : « Oui, trois avec un abonnement » (conséquence affichée : « Installation, maintenance et abonnement peuvent
//    naître du même devis, jamais deux du même type. ») ;
//  - 19:19:44 UTC : « Non, refusée tant qu'une facture vit » (annuler un devis dont l'abonnement a une facture).
// Avis de l'expert-comptable, R-K5-4 : la conversion recopie sans changement le signé ; seuls le libellé et la date de début,
// dans la limite de ce que le devis annonçait, se saisissent. Réponse de Nelson du 25-12-2026 (00:31:52 UTC) à R-1034-3, « Date
// de début obligatoire » : un client particulier exige la date de début avant la signature. Avis de l'expert-comptable sur
// #1040 : la phrase signée dit « Début de l’abonnement : le JJ-MM-AAAA. » (R-1040-1) ; une date de début passée ne se signe pas
// (V-1040-1 ; option recommandée de la question posée à Nelson le 25-12-2026, appliquée en attendant sa réponse).
// Choix par défaut du code, à confirmer : droits (C1 : session de l'administration ou de l'assistante technique, aucune clé),
// régime lu comme à la création directe, date de début, aucune relecture des paramètres ni du catalogue, devis d'abonnement seul
// sans chantier, contrat de maintenance étranger rattaché, garde de signature du particulier, textes des refus.
//
// Règles prouvées ici (numéros du cadrage du lot), par HTTP réel sur une base PostgreSQL propre au fichier et relecture de la
// base :
//  1. POST /api/devis/:id/convertir, cible ABONNEMENT : contrat récurrent ABONNEMENT actif ; conditions et lignes recopiées
//     exactement (copie du catalogue comprise, fiche désactivée depuis) ; bornes d'engagement, remise et taux d'augmentation
//     changés après la signature sans effet ; date de signature au jour civil de la signature, dans le fuseau figé avec elle ;
//     date de début (annoncée, ou saisie au plus tôt le jour de la signature) ; libellé ; régime selon le type du client ;
//     journal CREATION avec le motif ; DevisConversion ; réponse égale à la fiche ; refus aux messages exacts sans rien écrire
//     (empreinte de toute la base) ; droits par type de compte et clé d'intégration ; révision et duplication ;
//  2. limite : trois conversions avec un abonnement (abonnement en premier, en deuxième, en troisième), deux sinon, jamais deux
//     du même type ; messages de la limite ;
//  3. devis d'abonnement seul : chantier refusé, intervention et contrat de maintenance admis ; liste des devis à convertir ;
//  4. gardes en base (migration 20261224230000) : CHECK du type et du rang, déclencheur du troisième rang ;
//  5. annulation du devis en cascade : abonnement annulé et journalisé, déjà annulé laissé, refus (clôturé, échéance facturée
//     en brouillon ou émise, facture de l'engagement restant, contrat de maintenance étranger rattaché actif ou suspendu), ce qui
//     les lève (avoir, abandon du brouillon, clôture), contrat de maintenance du même devis annulé avec lui, ordre des refus ;
//  6. signature d'un devis d'abonnement sans date de début : refusée pour un client particulier, inchangée sinon ;
//  7. signature d'un devis d'abonnement dont la date de début est passée : refusée sans rien écrire, comparée au jour civil de
//     la société dans son fuseau ; le jour même et une date à venir admis ; révision et duplicata recopient la date et la
//     refusent de même.
//
// Montants (règle 2, classés C) : chaque attendu est écrit en dur, et la lecture qu'il écarte est écrite à côté (calculée hors
// de l'application en décimal exact). Jeu A (celui de devis-abonnement.test.mjs, début annoncé le 01-01 de l'année qui suit celle
// où le test tourne, voir DEBUT) : trimestriel à échoir, remise de 2,50 %, une ligne au prix de période saisi, TVA 20 % et 10 %.
// Le premier trimestre, entier quelle que soit l'année (le prix d'une période entière ne dépend pas de ses jours), vaut 174,34 € HT,
// 31,35 € de TVA, 205,69 € TTC, comme le total d'une période du devis signé (R-K5-2). Lectures écartées : remise relue du
// paramètre réglé à 5 % après la signature (42,99 + 34,34 + 94,97 = 172,30 € HT) ; remise relue du paramètre vide de la base
// neuve (45,26 + 36,15 + 94,97 = 176,38 € HT) ; prix de période saisi non recopié (44,12 + 35,25 + 97,49 = 176,86 € HT) ; total
// mensuel multiplié par trois (181,41 € HT) ; TVA arrondie ligne par ligne (31,34 €).
//
// Fichier propre au lot, avec sa base jetable (copie du modèle migré, aides/base-modele.mjs, par le banc
// d'aides/facture-echeance.mjs, qui installe la société, le paramétrage comptable, les mentions légales et le client) ; sans
// TEST_DATABASE_URL, il s'annonce ignoré : un SKIP n'est pas une réussite.
import assert from 'node:assert/strict';
import test, { before, describe } from 'node:test';
import { banc, fr, jourSociete, lendemain, veille } from './aides/facture-echeance.mjs';
import { tablesChangees } from './matrice-droits/outils.mjs';

const TITRE = 'Lot K-5a-2 : devis converti en abonnement (« Tout sur le devis, signé », « Oui, comme les autres paires », « Oui, trois avec un abonnement », « Non, refusée tant qu’une facture vit ») — recopie exacte, refus, droits, limite de trois, devis d’abonnement seul, gardes en base, annulation en cascade, signature (date de début du particulier, date de début passée)';

// Refus, mot pour mot (devis/conversion.ts, devis/conversionAbonnement.ts, devis/annulation.ts, devis/routes.ts, migration
// 20261224230000 ; refus repris de contratsRecurrents/metier.ts et devis/metier.ts).
const FIN_LIMITE = ' : une affaire se convertit au plus deux fois, ou trois quand l’une des conversions est un abonnement.';
const REFUS = {
  cle: 'Un abonnement ne se crée depuis un devis que dans une session de l’application.',
  reserve: 'La création d’un abonnement est réservée à l’administration et à l’assistante technique.',
  permission: 'Permission requise : devis:write',
  scope: 'Scope requis : devis:write',
  champsSignes: 'Les conditions et les lignes de l’abonnement sont celles du devis signé : elles ne se saisissent pas à la conversion. Pour en changer, faites signer une nouvelle version du devis.',
  chantierSeul: 'Le titulaire, le commercial et les types ne s’attribuent qu’à l’ouverture d’un chantier.',
  annule: 'Ce devis est annulé : il ne peut plus créer d’abonnement.',
  versionPlusRecente: 'Seule la dernière version non annulée du dossier peut être convertie.',
  nonAccepte: 'Seul un devis accepté peut être converti.',
  nonSigne: 'Seul un devis signé en interne peut être converti.',
  autreVersion: 'Une autre version de ce devis a déjà été convertie : les conversions d’une affaire partent toutes de la même version. Pour la reprendre, dupliquez le devis.',
  reference: (numero) => `L’affaire ${numero} a déjà un chantier : corrigez la référence de ce chantier avant de convertir le devis.`,
  clientDesactive: 'Le client de ce devis est désactivé : l’abonnement ne peut pas être créé. Réactivez d’abord sa fiche.',
  sansAbonnement: 'Ce devis ne porte pas d’abonnement : il ne peut pas en créer.',
  dateAnnoncee: (jourFr) => `L’abonnement commence le ${jourFr}, date annoncée par le devis signé : une autre date passe par une nouvelle version du devis, signée.`,
  dateExigee: 'Indiquez la date de début de l’abonnement (JJ-MM-AAAA) : le devis signé n’en annonce pas.',
  avantSignature: (jourFr) => `L’abonnement ne commence pas avant la signature du devis, le ${jourFr}.`,
  dateInvalide: 'La date de début de l’abonnement doit être valide au format JJ-MM-AAAA.',
  libelle: 'Le libellé du contrat doit contenir entre 3 et 200 caractères, sans caractère de contrôle.',
  regimeExige: 'Indiquez si le client relève du droit de la consommation (consommateur ou non-professionnel) : oui ou non.',
  regimeParticulier: 'Un client particulier relève toujours du droit de la consommation.',
  dejaCree: {
    ABONNEMENT: 'Ce devis a déjà créé son abonnement : chaque affaire n’en crée qu’un.',
    CHANTIER: 'Ce devis a déjà été converti : chaque affaire n’ouvre qu’un seul chantier.',
    INTERVENTION: 'Ce devis a déjà créé son intervention : chaque affaire n’en crée qu’une.',
    CONTRAT: 'Ce devis a déjà créé son contrat : chaque affaire n’en crée qu’un.',
  },
  chantierAbonnementSeul: 'Ce devis ne porte que son abonnement, sans prix unique : il n’ouvre pas de chantier.',
  chantierAttendAcompte: 'Ce devis attend son acompte : le chantier ne peut pas encore être ouvert.',
  signatureParticulier: 'Pour un client particulier, indiquez la date de début de l’abonnement avant de faire signer le devis.',
  debutPasse: (jourFr) => `La date de début de l’abonnement, le ${jourFr}, est passée : modifiez-la avant de faire signer le devis.`,
  identiteClient: 'Identité du client incomplète : renseignez adresse de facturation sur la fiche client avant d’enregistrer la signature d’un devis.',
  // Annulation du devis.
  annulationTermine: (libelle) => `Annulation impossible : l’abonnement « ${libelle} » issu de ce devis est clôturé. Une affaire commencée ne s’annule pas.`,
  annulationEcheance: (libelle) => `Annulation impossible : l’abonnement « ${libelle} » issu de ce devis a une facture d’échéance non annulée. Abandonnez d’abord son brouillon (écran Factures), ou annulez par un avoir la facture émise.`,
  annulationEngagement: (libelle) => `Annulation impossible : l’abonnement « ${libelle} » issu de ce devis a une facture de l’engagement restant non annulée. Abandonnez d’abord son brouillon (écran Factures), ou annulez par un avoir la facture émise.`,
  annulationRattache: (titre) => `Annulation impossible : le contrat de maintenance « ${titre} », qui ne vient pas de ce devis, est rattaché à son abonnement. Détachez-le ou clôturez-le d’abord.`,
  annulationInterventionEnCours: (reference) => `Annulation impossible : l’intervention ${reference} issue de ce devis est en cours. Une affaire commencée ne s’annule pas.`,
  annulationEncaisse: 'Annulation impossible : ce chantier est déjà encaissé. Une affaire encaissée ne s’annule pas.',
  adminSeul: 'Accès réservé aux administrateurs',
  contratAnnuleFacture: 'Un contrat récurrent annulé ne se facture pas.',
  // Base (migration 20261224230000_conversion_abonnement).
  troisiemeRang: 'Conversion de devis : une troisième conversion n\'est admise que si l\'affaire compte un abonnement.',
};

// Début annoncé par les devis signés de ce fichier : le 1er janvier de l'année qui suit celle où le test tourne (jour civil de la
// société, Europe/Paris). Depuis l'avis de l'expert-comptable sur #1040 (V-1040-1), une date de début passée ne se signe pas :
// ce jour est à venir quel que soit le jour où le test tourne, et ouvre un trimestre civil entier (jeu A) comme un mois entier
// (jeu M), si bien que les montants restent ceux du devis signé. Les tests qui facturent, clôturent ou résilient une période
// passée partent d'un devis signé dans le passé (devisSigneDansLePasse, plus bas).
const AN = Number(jourSociete().slice(0, 4)) + 1;
const DEBUT = `${AN}-01-01`;

// Jeu A (devis-abonnement.test.mjs), début annoncé le 01-01 de l'année qui suit : premier trimestre civil entier. Dates au format
// JJ-MM-AAAA, saisies comme à l'écran.
const CONDITIONS_A = {
  periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, preavisMois: 1,
  tauxRemise: '2,5', tauxAugmentation: '2,75', dateDebutPrevue: fr(DEBUT),
};
const LIGNES_A = [
  { designation: 'TEST Télésurveillance', nature: 'PRESTATION', quantite: '0,5', prixUnitaireHt: '30,17', tauxTva: '20', unite: 'mois' },
  { designation: 'TEST Location du transmetteur', nature: 'ARTICLE', quantite: '1', prixUnitaireHt: '12,05', tauxTva: '10' },
  { designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', quantite: '1,5', prixUnitaireHt: '22,22', prixPeriodeHt: '63,31', tauxTva: '20' },
];
const abonnementA = (extra = {}) => ({ ...CONDITIONS_A, lignes: LIGNES_A.map((l) => ({ ...l })), ...extra });
// Lignes de A telles que le contrat doit les garder (texte décimal à l'échelle des colonnes), dans l'ordre signé.
const LIGNES_A_EN_BASE = [
  { ordre: 0, designation: 'TEST Télésurveillance', nature: 'PRESTATION', quantite: '0.500', prixUnitaireHt: '30.17', periodePrix: 'MOIS', prixPeriodeHt: null, tauxTva: '20.00', unite: 'mois', reference: null, catalogueFamille: null, catalogueId: null },
  { ordre: 1, designation: 'TEST Location du transmetteur', nature: 'ARTICLE', quantite: '1.000', prixUnitaireHt: '12.05', periodePrix: 'MOIS', prixPeriodeHt: null, tauxTva: '10.00', unite: null, reference: null, catalogueFamille: null, catalogueId: null },
  { ordre: 2, designation: 'TEST Maintenance du détecteur', nature: 'PRESTATION', quantite: '1.500', prixUnitaireHt: '22.22', periodePrix: 'MOIS', prixPeriodeHt: '63.31', tauxTva: '20.00', unite: null, reference: null, catalogueFamille: null, catalogueId: null },
];
// Conditions de A telles que le contrat doit les garder.
const CONDITIONS_A_EN_BASE = {
  type: 'ABONNEMENT', statut: 'ACTIF', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12,
  preavisMois: 1, tauxRemise: '2.50', tauxAugmentation: '2.75', dateDebut: DEBUT,
};
// Prix affichés de chaque ligne du contrat, en euros : ceux du devis signé (devis-abonnement.test.mjs, ATTENDU_A).
//  - ligne 1 : 15,09 (demi-centime au-dessus ; 15,08 au pair) ; 44,12 (un seul arrondi ; 42,99 avec la remise du paramètre réglé à
//    5 % ; 45,26 sans remise) ; 14,71 ; 2,52 ;
//  - ligne 2 : 12,05 ; 35,25 (34,34 à 5 % ; 36,15 sans remise) ; 11,75 ; 2,49 ;
//  - ligne 3 : 33,33 ; 94,97 (1,5 × 63,31 = 94,965 ; prix saisi non recopié : 97,49) ; 31,66 ; 5,02.
const PRIX_AFFICHES_A = [[15.09, 44.12, 14.71, 2.52], [12.05, 35.25, 11.75, 2.49], [33.33, 94.97, 31.66, 5.02]];
const CLES_PRIX_AFFICHES = ['prixMensuelBase', 'prixPeriode', 'equivalentMensuel', 'remiseAffichee'];

// Abonnement mensuel à échoir, sans engagement, 100,00 € HT par mois, début annoncé le 01-01 de l'année qui suit (annulation et
// limite).
const abonnementM = (extra = {}) => ({
  periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 0, tauxAugmentation: '0', dateDebutPrevue: fr(DEBUT),
  lignes: [{ designation: 'TEST Abonnement mensuel K-5a-2', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: '100', tauxTva: '20' }], ...extra,
});
// Prix uniques du devis : 2 × 45 € + 1 × 120 €, TVA 20 %.
const LIGNES_UNIQUES = [
  { designation: 'TEST Pose du transmetteur', nature: 'MAIN_OEUVRE', quantite: 2, prixUnitaireHt: 45, tauxTva: 20 },
  { designation: 'TEST Transmetteur', nature: 'FOURNITURE', quantite: 1, prixUnitaireHt: 120, tauxTva: 20 },
];
// Corps de la conversion en contrat de maintenance (api.test.mjs, lot 4 suite).
const CORPS_CONTRAT = { periodiciteMois: 6, dureePrevisionnelleMinutes: 90, dateDebut: '01-11-2026' };
const DOSSIER = { CHANTIER: 'son chantier', INTERVENTION: 'son intervention', CONTRAT: 'son contrat', ABONNEMENT: 'son abonnement' };

if (!process.env.TEST_DATABASE_URL) {
  describe(TITRE, { skip: 'TEST_DATABASE_URL absent — voir tests/README.md' }, () => {
    test('non exécuté', () => {});
  });
} else {
  describe(TITRE, () => {
    const b = banc('k5a2');
    const SA = () => b.par('SA');
    const acteur = (code) => (code === 'SA' ? b.secours : b.comptes[code]);
    const cles = {};
    let parametresDeDepart = null;

    // --- Appels ---
    const corpsDevis = (extra = {}) => ({ clientId: b.client.id, objet: `TEST Devis K-5a-2 ${b.suffixe()}`, lignes: LIGNES_UNIQUES.map((l) => ({ ...l })), ...extra });
    const creerDevis = (extra = {}, auth = SA()) => b.ok(b.appeler('post', '/devis', corpsDevis(extra), auth), 201);
    const signer = (id, auth = SA()) => b.ok(b.appeler('post', `/devis/${id}/signature`, { signataire: 'TEST Signataire K-5a-2', confirme: true }, auth), 201);
    const devisSigne = async (extra = {}) => {
      const devis = await creerDevis(extra);
      const signature = await signer(devis.id);
      return { ...devis, signature };
    };
    // Conversion en abonnement ; le client du banc (B2B France) exige le régime : « non » par défaut.
    const convertir = (id, corps = { regimeConsommateur: false }, auth = SA(), porte = '/devis') => b.appeler('post', `${porte}/${id}/convertir`, { cible: 'ABONNEMENT', ...corps }, auth);
    const corpsDe = (cible) => (cible === 'CONTRAT' ? CORPS_CONTRAT : cible === 'ABONNEMENT' ? { regimeConsommateur: false } : {});
    const convertirEn = (id, cible, auth = SA()) => b.appeler('post', `/devis/${id}/convertir`, { cible, ...corpsDe(cible) }, auth);
    const converti = async (id, cible, auth = SA()) => b.ok(convertirEn(id, cible, auth), 201);
    const annuler = (id, motif = 'TEST annulation du devis K-5a-2', auth = SA()) => b.appeler('post', `/devis/${id}/annulation`, { motif }, auth);
    const aConvertir = async (devisId) => (await b.ok(b.appeler('get', '/devis/a-convertir'))).some((d) => d.id === devisId);
    const lireDevis = async (id, auth = SA(), porte = '/devis') => {
      const liste = await b.ok(b.appeler('get', porte, undefined, auth));
      const devis = liste.find((d) => d.id === id);
      assert.ok(devis, `devis ${id} absent de ${porte}`);
      return devis;
    };
    const fiche = (contratId) => b.ok(b.appeler('get', `/contrats-recurrents/${contratId}`));
    const statutContrat = (contratId, statut, motif = `TEST passage à ${statut}`) => b.appeler('patch', `/contrats-recurrents/${contratId}/statut`, { statut, motif });
    const creerMaintenance = (titre) => b.ok(b.appeler('post', '/contrats-maintenance', { clientId: b.client.id, titre, ...CORPS_CONTRAT }), 201);
    const rattacher = (contratId, contratMaintenanceId) => b.ok(b.appeler('post', `/contrats-recurrents/${contratId}/rattachement`, { contratMaintenanceId, motif: 'TEST rattachement K-5a-2' }));
    const statutMaintenance = (id, statut) => b.ok(b.appeler('patch', `/contrats-maintenance/${id}/statut`, { statut, motif: `TEST passage à ${statut}` }));
    const abandonner = (factureId) => b.ok(b.appeler('post', `/factures/${factureId}/abandon`, { motif: 'TEST abandon du brouillon K-5a-2' }));

    // Paramètres de la société (administration) ; chaque test qui les règle remet les valeurs lues au départ.
    const avecParametres = async (valeurs, corps) => {
      try {
        await b.ok(b.appeler('put', '/parametres', valeurs));
        return await corps();
      } finally {
        await b.ok(b.appeler('put', '/parametres', parametresDeDepart));
      }
    };
    // Écriture directe de l'instant de la signature (déclencheur devis_signature_figee suspendu le temps de la transaction,
    // session_replication_role) : aucune voie de l'API ne signe dans le passé. Sert à fixer un instant dont le jour civil
    // diffère selon le fuseau, pour que la lecture du jour soit prouvée quel que soit le moment où le test tourne.
    const signeLeEnBase = async (devisId, instant) => {
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query('SET LOCAL session_replication_role = replica');
        const { rowCount } = await cx.query('UPDATE "DevisSignature" SET "signeLe" = $2 WHERE "devisId" = $1', [devisId, instant]);
        assert.equal(rowCount, 1, 'signature du devis');
        await cx.query('COMMIT');
      } catch (erreur) { await cx.query('ROLLBACK').catch(() => {}); throw erreur; } finally { cx.release(); }
    };
    // Devis signé dans le passé, quand son début était encore à venir : état que l'API produisait ce jour-là et qu'aucune de ses
    // voies ne produit plus aujourd'hui (la signature refuse un début passé, V-1040-1). Le devis est signé par l'API avec le début
    // à venir de ce fichier, puis l'instant de la signature et le début annoncé sont réécrits en base, dans une transaction où
    // les déclencheurs de figement sont suspendus (session_replication_role, comme signeLeEnBase). Seuls les tests qui facturent,
    // clôturent ou résilient une période passée s'en servent ; la conversion reprend le début annoncé tel quel (R-K5-4).
    const devisSigneDansLePasse = async (extra, { signeLe, debut }) => {
      const devis = await devisSigne(extra);
      assert.ok(signeLe.slice(0, 10) <= debut, 'signé au plus tard le jour du début');
      const cx = await b.pool.connect();
      try {
        await cx.query('BEGIN');
        await cx.query('SET LOCAL session_replication_role = replica');
        assert.equal((await cx.query('UPDATE "DevisSignature" SET "signeLe" = $2 WHERE "devisId" = $1', [devis.id, signeLe])).rowCount, 1, 'signature du devis');
        assert.equal((await cx.query('UPDATE "DevisAbonnement" SET "dateDebutPrevue" = $2 WHERE "devisId" = $1', [devis.id, `${debut} 00:00:00`])).rowCount, 1, 'abonnement du devis');
        await cx.query('COMMIT');
      } catch (erreur) { await cx.query('ROLLBACK').catch(() => {}); throw erreur; } finally { cx.release(); }
      return { ...devis, signature: { ...devis.signature, signeLe } };
    };
    // Jour civil dans un fuseau (comme aujourdHuiEntreprise), et jour UTC du même instant.
    const jourDans = (fuseau, instant = new Date()) => {
      const parties = new Intl.DateTimeFormat('en-CA', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(instant);
      const v = (t) => parties.find((p) => p.type === t).value;
      return `${v('year')}-${v('month')}-${v('day')}`;
    };
    // Signature d'un devis préparé d'après le jour civil de la société (fuseau donné), avec l'empreinte de toute la base avant et
    // après. Le jour est relu après l'appel : s'il a changé (minuit franchi pendant l'essai), l'essai est rejoué avec un devis neuf,
    // pour que l'attendu porte toujours sur le jour que le serveur a lu. Rend aussi le jour UTC du même instant.
    const signerAuJour = async (fuseau, preparer, quoi) => {
      for (let essai = 1; essai <= 3; essai += 1) {
        const instant = new Date();
        const jour = jourDans(fuseau, instant);
        const devis = await preparer(jour);
        const avant = await b.empreinte();
        const res = await b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire K-5a-2', confirme: true });
        const ecrites = tablesChangees(avant, await b.empreinte());
        if (jourDans(fuseau) === jour) return { jour, jourUtc: instant.toISOString().slice(0, 10), jourParis: jourDans('Europe/Paris', instant), devis, res, ecrites };
      }
      return assert.fail(`${quoi} : le jour a changé pendant chacun des trois essais`);
    };

    // --- Lecture directe en base (SQL brut, montants et dates en texte : ni flottant ni fuseau) ---
    const contratEnBase = async (id) => (await b.sql.query(`SELECT "type", "statut", "libelle", "clientId", "createdById", "regimeConsommateur",
      "periodiciteFacturationMois", "terme", "dureeEngagementMois", "reconductionTacite", "dureeReconductionMois", "preavisMois", "tauxRemise"::text AS "tauxRemise",
      "tauxAugmentation"::text AS "tauxAugmentation", "dateDebut"::date::text AS "dateDebut", "dateSignature"::date::text AS "dateSignature"
      FROM "ContratRecurrent" WHERE "id" = $1`, [id])).rows[0];
    const lignesEnBase = async (id) => (await b.sql.query(`SELECT "ordre", "designation", "nature", "quantite"::text AS "quantite", "prixUnitaireHt"::text AS "prixUnitaireHt",
      "periodePrix", "prixPeriodeHt"::text AS "prixPeriodeHt", "tauxTva"::text AS "tauxTva", "unite", "reference", "catalogueFamille", "catalogueId",
      "dateDebut"::date::text AS "dateDebut", "dateFin"::date::text AS "dateFin", "createdById"
      FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = $1 ORDER BY "ordre"`, [id])).rows;
    const conversionsDe = async (devisId) => (await b.sql.query('SELECT "cibleType", "cibleId", "rang" FROM "DevisConversion" WHERE "devisId" = $1 ORDER BY "rang"', [devisId])).rows;
    const journalContrat = async (id) => (await b.sql.query(`SELECT "action", "avant", "apres", "motif", "auteurId", "auteurNom", "cible", "cibleId"
      FROM "JournalSaisieChantier" WHERE "contratRecurrentId" = $1 ORDER BY "createdAt", "id"`, [id])).rows;
    const statutEnBase = async (table, id) => (await b.sql.query(`SELECT "statut" FROM "${table}" WHERE "id" = $1`, [id])).rows[0]?.statut;
    const contratsDuClient = async (clientId) => Number((await b.sql.query('SELECT count(*) AS n FROM "ContratRecurrent" WHERE "clientId" = $1', [clientId])).rows[0].n);
    // Fiche du contrat telle que le journal la garde : sans les prix affichés, calculés pour la réponse.
    const sansPrixAffiches = (contrat) => ({ ...contrat, lignes: contrat.lignes.map((l) => Object.fromEntries(Object.entries(l).filter(([cle]) => !CLES_PRIX_AFFICHES.includes(cle)))) });
    const nouveauClient = async (typeClient, libelle, extra = {}) => {
      let client;
      for (let essai = 1; ; essai += 1) {
        const res = await b.appeler('post', '/clients', { raisonSociale: `TEST K-5a-2 ${libelle} ${b.suffixe()}`, typeClient, ...extra });
        if (res.status === 409 && essai < 5) continue;
        assert.equal(res.status, 201, JSON.stringify(res.body));
        client = res.body;
        break;
      }
      await b.ok(b.appeler('post', `/clients/${client.id}/sites`, { nom: `TEST Facturation ${libelle}`, adresse: '5 rue des Abonnements', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }), 201);
      return client;
    };

    before(async () => {
      // Conducteur de travaux à qui un super administrateur a accordé le droit devis (porteur du droit devis hors de la gestion
      // du registre, comme dans devis-abonnement.test.mjs).
      const s = b.suffixe();
      const ct = await b.prisma.user.create({ data: { email: `k5a2.ct-devis.${s}@iris.test`, name: `TEST K-5a-2 CT+devis ${s}`, role: 'CONDUCTEUR_TRAVAUX', permissions: ['devis:write'] } });
      b.comptes['CT+devis:write'] = { ...ct, auth: b.entete(b.jwt.sign({ id: ct.id }, process.env.JWT_SECRET)) };
      for (const [nom, scopes] of [['ecriture', ['devis:write']], ['lecture', ['devis:read']]]) {
        const cle = await b.ok(b.appeler('post', '/admin/api-keys', { nom: `TEST Clé K-5a-2 ${nom}`, scopes }), 201);
        cles[nom] = b.entete(cle.apiKey);
      }
      const p = await b.prisma.parametres.findUniqueOrThrow({ where: { id: 'singleton' } });
      parametresDeDepart = {
        tauxRemiseTrimestrielle: p.tauxRemiseTrimestrielle === null ? null : p.tauxRemiseTrimestrielle.toString(),
        tauxRemiseSemestrielle: p.tauxRemiseSemestrielle === null ? null : p.tauxRemiseSemestrielle.toString(),
        tauxRemiseAnnuelle: p.tauxRemiseAnnuelle === null ? null : p.tauxRemiseAnnuelle.toString(),
        tauxAugmentationAbonnements: p.tauxAugmentationAbonnements.toString(),
        engagementMinMois: p.engagementMinMois, engagementMaxMois: p.engagementMaxMois,
      };
      // Base neuve : remises vides, aucune augmentation, engagement de 12 à 60 mois (valeurs du schéma, lues).
      assert.deepEqual(parametresDeDepart, { tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null, tauxAugmentationAbonnements: '0', engagementMinMois: 12, engagementMaxMois: 60 });
      assert.equal(b.client.typeClient, 'B2B_FRANCE', 'client du banc : professionnel, régime exigé');
    });

    // ==================================================================================================================
    // Règle 1 : conversion, recopie exacte.
    // ==================================================================================================================

    // « Tout sur le devis, signé » et R-K5-4 : le contrat recopie sans changement les conditions et les lignes signées, dans leur
    // ordre ; il naît actif, au client du devis, au nom du compte en session ; sa date de signature est le jour civil de la
    // signature du devis ; son début est la date annoncée par le devis ; son libellé, sans titre saisi, l'objet du devis ; son
    // entrée CREATION porte le motif de la conversion. Seuls le contrat, ses lignes, la conversion et le journal sont écrits ; le
    // devis reste accepté, son abonnement inchangé ; la réponse est la fiche du contrat. Lectures écartées : une valeur arrondie
    // ou convertie (quantité, remise, taux) ; une ligne réordonnée ; un prix de période perdu ; un début au jour de la conversion
    // ou de la signature ; une date de signature vide ou au jour de la conversion ; un journal sans motif ; un devis qui change de
    // statut ; une écriture de plus (numérotation, devis).
    test('conversion nominale : contrat récurrent ABONNEMENT actif, conditions et lignes recopiées exactement dans leur ordre, début annoncé par le devis, date de signature, libellé de l’objet, régime saisi, journal CREATION avec le motif, DevisConversion ; seules ces tables écrites ; réponse égale à la fiche', async () => {
      const devis = await devisSigne({ abonnement: abonnementA() });
      const abonnementDuDevis = (await lireDevis(devis.id)).abonnement;
      const avant = await b.empreinte();
      const res = await convertir(devis.id);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), ['ContratRecurrent', 'ContratRecurrentLigne', 'DevisConversion', 'JournalSaisieChantier'], 'tables écrites par la conversion');
      const contrat = res.body;
      // Lot K-6a : la fiche porte en plus la date de fin d'une location (`dateFinLocation`, null pour un abonnement, calculée à la
      // lecture), que la réponse de la conversion ne porte pas ; la comparaison porte sur le reste.
      const ficheLue = await fiche(contrat.id);
      assert.equal(ficheLue.dateFinLocation, null, 'fiche : un abonnement n’a pas de date de fin de location');
      // Lot K-6d-1 : la fiche porte aussi les factures au financeur d'une location (`facturesFinanceur`, null pour un abonnement,
      // calculées à la lecture), que la réponse de la conversion ne porte pas.
      assert.equal(ficheLue.facturesFinanceur, null, 'fiche : un abonnement n’a pas de facture au financeur');
      assert.deepEqual(contrat, Object.fromEntries(Object.entries(ficheLue).filter(([cle]) => !['dateFinLocation', 'facturesFinanceur', 'signatureMoisArrete', 'commissionCompteeMois', 'remplacement', 'remplacementsPossibles', 'signalSignesPdf'].includes(cle))), 'réponse : la fiche du contrat, prix affichés compris');
      assert.deepEqual(await contratEnBase(contrat.id), {
        ...CONDITIONS_A_EN_BASE, libelle: devis.objet, clientId: b.client.id, createdById: b.secours.id, regimeConsommateur: false,
        dateSignature: jourSociete(new Date(devis.signature.signeLe)),
      }, 'contrat en base');
      assert.deepEqual(await lignesEnBase(contrat.id), LIGNES_A_EN_BASE.map((l) => ({ ...l, dateDebut: DEBUT, dateFin: null, createdById: b.secours.id })), 'lignes en base, dans l’ordre signé');
      assert.deepEqual(contrat.lignes.map((l) => CLES_PRIX_AFFICHES.map((c) => l[c])), PRIX_AFFICHES_A, 'prix affichés de chaque ligne');
      assert.deepEqual(await conversionsDe(devis.id), [{ cibleType: 'ABONNEMENT', cibleId: contrat.id, rang: 1 }], 'conversion enregistrée');
      assert.deepEqual(await journalContrat(contrat.id), [{
        action: 'CREATION', avant: null, apres: sansPrixAffiches(contrat), motif: `Conversion du devis ${devis.numero} (version 1).`,
        auteurId: b.secours.id, auteurNom: b.secours.name, cible: 'CONTRAT_RECURRENT', cibleId: contrat.id,
      }], 'journal du contrat : une entrée CREATION, la fiche dans l’après, le motif de la conversion');
      const relu = await lireDevis(devis.id);
      assert.equal(relu.statut, 'ACCEPTE', 'le devis reste accepté');
      assert.deepEqual(relu.abonnement, abonnementDuDevis, 'l’abonnement du devis ne change pas');
      assert.deepEqual(relu.conversions.map((c) => [c.cibleType, c.cibleId, c.rang]), [['ABONNEMENT', contrat.id, 1]], 'la liste des devis porte la conversion');
      const parCle = await lireDevis(devis.id, cles.lecture, '/v1/devis');
      assert.deepEqual(parCle.conversions.map((c) => c.cibleType), ['ABONNEMENT'], 'une clé de lecture lit aussi la conversion');
    });

    // Montants (règle 2, C) : le contrat issu du devis facture ce que le devis a signé, même quand les paramètres changent après la
    // signature (remise trimestrielle réglée à 5 %, taux d'augmentation à 4 %, engagement minimum porté à 24 mois, au-delà des 12
    // signés : choix par défaut, rien n'est relu des paramètres). Aperçu de la facture d'échéance du premier trimestre de l'année
    // qui suit (DEBUT), entier : 174,34 € HT, 31,35 € de TVA, 205,69 € TTC, égal au total d'une période du devis signé (R-K5-2).
    // Lectures écartées
    // (en-tête du fichier) : remise relue à 5 % (172,30 € HT, TVA 31,02 €) ; remise vide (176,38 € HT) ; prix de période saisi non
    // recopié (176,86 € HT) ; total mensuel × 3 (181,41 € HT) ; TVA ligne par ligne (31,34 €) ; conversion refusée par la borne
    // d'engagement relue (400). Taux d'augmentation gardé à 2,75 (et non 4, le paramètre).
    test('montants recopiés : prix de chaque ligne et total d’une période (aperçu du premier trimestre : 174,34 € HT, 31,35 € de TVA, 205,69 € TTC) égaux à ceux du devis signé, après un changement de la remise, du taux d’augmentation et des bornes de l’engagement', async () => {
      const devis = await devisSigne({ abonnement: abonnementA() });
      const signe = (await lireDevis(devis.id)).abonnement;
      assert.deepEqual(signe.totaux.periode, { totalHt: 174.34, totalTva: 31.35, totalTtc: 205.69 }, 'total d’une période du devis signé');
      const contrat = await avecParametres({ tauxRemiseTrimestrielle: '5', tauxAugmentationAbonnements: '4', engagementMinMois: 24 }, () => b.ok(convertir(devis.id), 201));
      const enBase = await contratEnBase(contrat.id);
      assert.deepEqual([enBase.tauxRemise, enBase.tauxAugmentation, enBase.dureeEngagementMois], ['2.50', '2.75', 12], 'remise, taux d’augmentation et engagement signés, et non ceux du jour (5, 4, minimum 24)');
      assert.deepEqual(contrat.lignes.map((l) => CLES_PRIX_AFFICHES.map((c) => l[c])), PRIX_AFFICHES_A, 'prix affichés de chaque ligne');
      assert.deepEqual(contrat.lignes.map((l) => CLES_PRIX_AFFICHES.map((c) => l[c])), signe.lignes.map((l) => CLES_PRIX_AFFICHES.map((c) => l[c])), 'mêmes prix que les lignes du devis signé');
      const apercu = await b.sansEcriture(() => b.apercu(contrat.id, DEBUT), 200, 'aperçu du premier trimestre');
      assert.deepEqual([apercu.totalHt, apercu.totalTva, apercu.totalTtc], [174.34, 31.35, 205.69], 'aperçu : totaux du premier trimestre');
      assert.deepEqual([apercu.totalHt, apercu.totalTva, apercu.totalTtc], [signe.totaux.periode.totalHt, signe.totaux.periode.totalTva, signe.totaux.periode.totalTtc], 'aperçu : total d’une période du devis signé');
      assert.deepEqual(apercu.lignes.map((l) => l.montantHt), [44.12, 35.25, 94.97], 'aperçu : montant de chaque ligne');
    });

    // Montants (règle 2, C ; audit des montants de #1040) : une remise vide et une augmentation nulle, signées, restent vides et
    // nulles sur le contrat, même quand la société règle ensuite une remise trimestrielle (5 %) et un taux d'augmentation (4 %).
    // Jeu A sans remise ni augmentation : le premier trimestre de l'année qui suit, entier, vaut 45,26 + 36,15 + 94,97 = 176,38 € HT, TVA 28,05 €
    // (20 % de 140,23) + 3,62 € (10 % de 36,15, demi-centime au-dessus) = 31,67 €, 208,05 € TTC, comme le total d'une période du
    // devis signé. Lectures écartées : remise vide prise pour « taux de la société », comme une clé absente à la création directe
    // (42,99 + 34,34 + 94,97 = 172,30 € HT, TVA 31,02 €, 203,32 € TTC) ; augmentation nulle prise pour « taux de la société » (4).
    test('montants recopiés : remise vide et augmentation nulle signées gardées (contrat sans remise, taux 0), après le réglage d’une remise de 5 % et d’un taux de 4 % par la société ; premier trimestre 176,38 € HT, 31,67 € de TVA, 208,05 € TTC', async () => {
      const devis = await devisSigne({ abonnement: abonnementA({ tauxRemise: '', tauxAugmentation: '0' }) });
      const signe = (await lireDevis(devis.id)).abonnement;
      assert.deepEqual(signe.totaux.periode, { totalHt: 176.38, totalTva: 31.67, totalTtc: 208.05 }, 'total d’une période du devis signé, sans remise');
      const contrat = await avecParametres({ tauxRemiseTrimestrielle: '5', tauxAugmentationAbonnements: '4' }, () => b.ok(convertir(devis.id), 201));
      const enBase = await contratEnBase(contrat.id);
      assert.deepEqual([enBase.tauxRemise, enBase.tauxAugmentation], [null, '0.00'], 'remise vide et augmentation nulle signées, et non celles du jour (5, 4)');
      const apercu = await b.sansEcriture(() => b.apercu(contrat.id, DEBUT), 200, 'aperçu du premier trimestre');
      assert.deepEqual([apercu.totalHt, apercu.totalTva, apercu.totalTtc], [176.38, 31.67, 208.05], 'aperçu : totaux du premier trimestre, sans remise');
      assert.deepEqual(apercu.lignes.map((l) => l.montantHt), [45.26, 36.15, 94.97], 'aperçu : montant de chaque ligne, sans remise');
    });

    // Copie du catalogue (choix par défaut, à confirmer) : la ligne recopie la référence, la famille et la fiche signées, sans
    // relire la fiche, même renommée, repricée puis désactivée après la signature ; prix et TVA restent ceux du devis. Témoin : la
    // création directe d'un contrat sur la fiche désactivée est refusée. Lectures écartées : la référence ou le prix de la fiche
    // du jour (« …-RENOMMEE », 999,99 €) ; une conversion refusée par la fiche désactivée ; une copie du catalogue perdue.
    test('copie du catalogue : référence, famille et fiche recopiées telles que signées, prix et TVA du devis, même fiche renommée, repricée et désactivée depuis (la création directe y est refusée)', async () => {
      const prestation = await b.ok(b.appeler('post', '/catalogue/prestations', { reference: `TEST-K5A2-PRE-${b.suffixe()}`, nom: 'TEST Supervision du catalogue K-5a-2', prixVenteHt: '80', tauxTva: '20' }), 201);
      const article = await b.ok(b.appeler('post', '/catalogue/articles', { reference: `TEST-K5A2-ART-${b.suffixe()}`, nom: 'TEST Article du catalogue K-5a-2', prixVenteHt: '8', tauxTva: '10' }), 201);
      const lignes = [
        { designation: 'TEST Supervision reprise', nature: 'PRESTATION', quantite: 2, prixUnitaireHt: '10', tauxTva: '5,5', catalogueFamille: 'prestations', catalogueId: prestation.id },
        { designation: 'TEST Article repris', nature: 'ARTICLE', quantite: 1, prixUnitaireHt: '3,10', tauxTva: '10', catalogueFamille: 'articles', catalogueId: article.id },
      ];
      const devis = await devisSigne({ abonnement: abonnementM({ dateDebutPrevue: `01-02-${AN}`, lignes }) });
      await b.ok(b.appeler('put', `/catalogue/prestations/${prestation.id}`, { reference: `${prestation.reference}-RENOMMEE`, nom: 'TEST Renommée', prixVenteHt: '999.99', tauxTva: '20' }));
      await b.ok(b.appeler('delete', `/catalogue/prestations/${prestation.id}`));
      await b.ok(b.appeler('delete', `/catalogue/articles/${article.id}`));
      const temoin = await b.appeler('post', '/contrats-recurrents', {
        type: 'ABONNEMENT', clientId: b.client.id, libelle: 'TEST Témoin fiche désactivée', dateDebut: `01-02-${AN}`, periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
        dureeEngagementMois: null, tauxRemise: null, preavisMois: 0, regimeConsommateur: false, lignes: [{ ...lignes[0], periodePrix: 'MOIS', dateDebut: `01-02-${AN}` }],
      });
      assert.deepEqual([temoin.status, temoin.body.error], [400, 'Fiche catalogue introuvable ou désactivée.'], 'témoin : la création directe relit la fiche');
      const contrat = await b.ok(convertir(devis.id), 201);
      assert.deepEqual((await lignesEnBase(contrat.id)).map((l) => [l.designation, l.nature, l.quantite, l.prixUnitaireHt, l.tauxTva, l.reference, l.catalogueFamille, l.catalogueId, l.dateDebut]), [
        ['TEST Supervision reprise', 'PRESTATION', '2.000', '10.00', '5.50', prestation.reference, 'prestations', prestation.id, `${AN}-02-01`],
        ['TEST Article repris', 'ARTICLE', '1.000', '3.10', '10.00', article.reference, 'articles', article.id, `${AN}-02-01`],
      ], 'copie du catalogue signée, prix et TVA du devis');
    });

    // Révision et duplication (copies du devis signé, lot K-5a-1) : la version 2 signée, ou le duplicata signé, se convertit avec
    // les mêmes conditions et lignes que la source ; le motif nomme leur numéro et leur version. Une version dépassée ne se
    // convertit pas (409) ; une fois la version 2 convertie puis annulée, la version 1 ne se convertit pas non plus (409, autre
    // version convertie). Lectures écartées : conditions reprises du devis d'origine plutôt que de la version convertie ; motif à
    // la version 1 ; conversion de l'ancienne version admise.
    test('révision et duplication : la version 2 et le duplicata signés se convertissent avec les conditions et lignes de la source, motif à leur numéro et version ; l’ancienne version est refusée (409) avant comme après l’annulation de la version convertie', async () => {
      const source = await devisSigne({ abonnement: abonnementA() });
      const revision = await b.ok(b.appeler('post', `/devis/${source.id}/revisions`, {}), 201);
      assert.equal(revision.version, 2);
      await b.refuse(() => convertir(source.id), 409, REFUS.versionPlusRecente, 'version 1, une version 2 existe');
      await signer(revision.id);
      const issu = await b.ok(convertir(revision.id), 201);
      const { libelle, createdById: _a, clientId: _c, regimeConsommateur: _r, dateSignature: _d, ...conditions } = await contratEnBase(issu.id);
      assert.equal(libelle, source.objet, 'libellé : l’objet, recopié par la révision');
      assert.deepEqual(conditions, CONDITIONS_A_EN_BASE, 'conditions de la version 2 : celles de la source');
      assert.deepEqual((await lignesEnBase(issu.id)).map(({ dateDebut: _x, dateFin: _y, createdById: _z, ...l }) => l), LIGNES_A_EN_BASE, 'lignes de la version 2');
      assert.equal((await journalContrat(issu.id))[0].motif, `Conversion du devis ${source.numero} (version 2).`);
      assert.deepEqual(await conversionsDe(revision.id), [{ cibleType: 'ABONNEMENT', cibleId: issu.id, rang: 1 }]);
      await b.ok(annuler(revision.id));
      await b.refuse(() => convertir(source.id), 409, REFUS.autreVersion, 'version 1, la version 2 a été convertie puis annulée');

      const duplicata = await b.ok(b.appeler('post', `/devis/${source.id}/duplication`, {}), 201);
      assert.notEqual(duplicata.numero, source.numero);
      await signer(duplicata.id);
      const duContrat = await b.ok(convertir(duplicata.id), 201);
      const { libelle: _l, createdById: _a2, clientId: _c2, regimeConsommateur: _r2, dateSignature: _d2, ...conditionsDuplicata } = await contratEnBase(duContrat.id);
      assert.deepEqual(conditionsDuplicata, CONDITIONS_A_EN_BASE, 'conditions du duplicata : celles de la source');
      assert.deepEqual((await lignesEnBase(duContrat.id)).map(({ dateDebut: _x, dateFin: _y, createdById: _z, ...l }) => l), LIGNES_A_EN_BASE, 'lignes du duplicata');
      assert.equal((await journalContrat(duContrat.id))[0].motif, `Conversion du devis ${duplicata.numero} (version 1).`);
    });

    // Date de signature (choix par défaut, à confirmer) : le jour civil de la signature du devis, dans le fuseau figé avec elle,
    // et non le jour UTC, ni le jour de la conversion, ni le fuseau de la société au moment de la conversion. Instants fixés en
    // base : 31-03-2026 à 22:30 UTC, signé à Paris (heure d'été : 01-04-2026 à 00:30), et 01-04-2026 à 05:00 UTC, signé à Tahiti
    // (UTC−10 : 31-03-2026 à 19:00), la société revenue à Paris avant la conversion. Le début, sans date annoncée par le devis,
    // se saisit au plus tôt ce jour-là. Lectures écartées : jour UTC (31-03-2026 admis pour Paris, refusé pour Tahiti) ; jour
    // de Paris pour Tahiti (01-04-2026) ; jour de la conversion (aujourd'hui).
    test('date de signature : jour civil de la signature dans le fuseau figé avec elle (Paris 01-04-2026, Tahiti 31-03-2026, et non le jour UTC ni le fuseau du jour) ; le début saisi n’est pas antérieur à ce jour', async () => {
      const sansDate = abonnementM({ dateDebutPrevue: null });
      const paris = await devisSigne({ abonnement: sansDate });
      await signeLeEnBase(paris.id, '2026-03-31T22:30:00.000Z');
      let tahiti;
      try {
        await b.ok(b.appeler('put', '/company', { fuseauHoraire: 'Pacific/Tahiti' }));
        tahiti = await devisSigne({ abonnement: sansDate });
      } finally {
        await b.ok(b.appeler('put', '/company', { fuseauHoraire: 'Europe/Paris' }));
      }
      await signeLeEnBase(tahiti.id, '2026-04-01T05:00:00.000Z');
      await b.refuse(() => convertir(paris.id, { regimeConsommateur: false, dateDebut: '31-03-2026' }), 400, REFUS.avantSignature('01-04-2026'), 'Paris : veille du jour de la signature');
      const deParis = await b.ok(convertir(paris.id, { regimeConsommateur: false, dateDebut: '01-04-2026' }), 201);
      const deTahiti = await b.ok(convertir(tahiti.id, { regimeConsommateur: false, dateDebut: '31-03-2026' }), 201);
      assert.deepEqual([(await contratEnBase(deParis.id)).dateSignature, (await contratEnBase(deParis.id)).dateDebut], ['2026-04-01', '2026-04-01'], 'Paris : signé le 01-04-2026');
      assert.deepEqual([(await contratEnBase(deTahiti.id)).dateSignature, (await contratEnBase(deTahiti.id)).dateDebut], ['2026-03-31', '2026-03-31'], 'Tahiti : signé le 31-03-2026');
      assert.deepEqual((await lignesEnBase(deTahiti.id)).map((l) => l.dateDebut), ['2026-03-31'], 'lignes : début du contrat');
    });

    // Date de début (choix par défaut, à confirmer ; R-K5-4) : la date annoncée par le devis, prise sans saisie, ou saisie à
    // l'identique (JJ-MM-AAAA ou AAAA-MM-JJ) ; toute autre date refusée, même plus tardive ; sans date annoncée, une date exigée
    // (absente, vide ou nulle), au plus tôt le jour de la signature ; une date invalide refusée avant la comparaison. Chaque refus
    // n'écrit rien. Lectures écartées : une autre date admise ; le jour de la conversion pris par défaut ; une date vide prise pour
    // aujourd'hui.
    test('date de début : celle annoncée par le devis (autre date refusée, même plus tardive) ; sans date annoncée, exigée et au plus tôt le jour de la signature ; date invalide refusée ; rien n’est écrit', async () => {
      const mars = `${AN}-03-15`;
      const annonce = await devisSigne({ abonnement: abonnementM({ dateDebutPrevue: fr(mars) }) });
      for (const date of [fr(veille(mars)), fr(lendemain(mars)), `01-01-${AN + 3}`]) {
        await b.refuse(() => convertir(annonce.id, { regimeConsommateur: false, dateDebut: date }), 400, REFUS.dateAnnoncee(fr(mars)), `date annoncée, saisie ${date}`);
      }
      for (const date of [`31-02-${AN}`, 'demain', `${AN}-13-01`]) {
        await b.refuse(() => convertir(annonce.id, { regimeConsommateur: false, dateDebut: date }), 400, REFUS.dateInvalide, `date invalide ${date}`);
      }
      const saisieIso = await b.ok(convertir(annonce.id, { regimeConsommateur: false, dateDebut: mars }), 201);
      assert.equal((await contratEnBase(saisieIso.id)).dateDebut, mars, 'date annoncée saisie à l’identique (AAAA-MM-JJ)');
      const parDefaut = await devisSigne({ abonnement: abonnementM({ dateDebutPrevue: fr(mars) }) });
      const pris = await b.ok(convertir(parDefaut.id, { regimeConsommateur: false, dateDebut: '' }), 201);
      assert.equal((await contratEnBase(pris.id)).dateDebut, mars, 'date vide : la date annoncée');

      const sansDate = await devisSigne({ abonnement: abonnementM({ dateDebutPrevue: null }) });
      const jourSignature = jourSociete(new Date(sansDate.signature.signeLe));
      for (const [quoi, corps] of [['absente', {}], ['vide', { dateDebut: '' }], ['nulle', { dateDebut: null }]]) {
        await b.refuse(() => convertir(sansDate.id, { regimeConsommateur: false, ...corps }), 400, REFUS.dateExigee, `sans date annoncée, date ${quoi}`);
      }
      await b.refuse(() => convertir(sansDate.id, { regimeConsommateur: false, dateDebut: 'bientôt' }), 400, REFUS.dateInvalide, 'sans date annoncée, date invalide');
      await b.refuse(() => convertir(sansDate.id, { regimeConsommateur: false, dateDebut: fr(veille(jourSignature)) }), 400, REFUS.avantSignature(fr(jourSignature)), 'veille de la signature');
      const plusTard = await b.ok(convertir(sansDate.id, { regimeConsommateur: false, dateDebut: `01-07-${AN}` }), 201);
      assert.deepEqual([(await contratEnBase(plusTard.id)).dateDebut, (await contratEnBase(plusTard.id)).dateSignature], [`${AN}-07-01`, jourSignature], 'date saisie après la signature');
      const leJour = await devisSigne({ abonnement: abonnementM({ dateDebutPrevue: null }) });
      const jour = jourSociete(new Date(leJour.signature.signeLe));
      const commenceLeJour = await b.ok(convertir(leJour.id, { regimeConsommateur: false, dateDebut: fr(jour) }), 201);
      assert.equal((await contratEnBase(commenceLeJour.id)).dateDebut, jour, 'début le jour de la signature : admis');
    });

    // Libellé : `titre` sans ses espaces de bord, sinon l'objet du devis (titre absent ou blanc) ; 3 à 200 caractères sans
    // caractère de contrôle (message de la création d'un contrat récurrent). Régime (lu comme à la création directe, choix par
    // défaut) : professionnel, exigé (absent ou non booléen refusé), oui ou non gardé ; particulier, imposé (absent : oui ; non
    // refusé) ; association, oui par défaut, non admis ; entité publique, exigé. Lectures écartées : titre gardé avec ses
    // espaces ; libellé vide accepté ; régime « non » par défaut pour un professionnel ; régime faux admis pour un particulier ;
    // association traitée comme un professionnel.
    test('libellé (titre ou objet du devis, 3 à 200 caractères) et régime du client selon son type (professionnel exigé, particulier imposé, association oui par défaut, entité publique exigé) ; refus aux messages exacts sans rien écrire', async () => {
      const devis = await devisSigne({ abonnement: abonnementM() });
      for (const [quoi, titre] of [['deux caractères', ' ab '], ['201 caractères', 'x'.repeat(201)], ['caractère de contrôle', 'TEST\u0007Libellé']]) {
        await b.refuse(() => convertir(devis.id, { regimeConsommateur: false, titre }), 400, REFUS.libelle, `libellé, ${quoi}`);
      }
      for (const [quoi, corps] of [['absent', {}], ['texte « non »', { regimeConsommateur: 'non' }], ['nul', { regimeConsommateur: null }]]) {
        await b.refuse(() => convertir(devis.id, corps), 400, REFUS.regimeExige, `professionnel, régime ${quoi}`);
      }
      const saisi = await b.ok(convertir(devis.id, { regimeConsommateur: true, titre: '   TEST Abonnement nommé à la conversion   ' }), 201);
      assert.deepEqual([(await contratEnBase(saisi.id)).libelle, (await contratEnBase(saisi.id)).regimeConsommateur], ['TEST Abonnement nommé à la conversion', true], 'titre sans espaces de bord, régime oui gardé');
      const blanc = await devisSigne({ abonnement: abonnementM() });
      const parObjet = await b.ok(convertir(blanc.id, { regimeConsommateur: false, titre: '   ' }), 201);
      assert.deepEqual([(await contratEnBase(parObjet.id)).libelle, (await contratEnBase(parObjet.id)).regimeConsommateur], [blanc.objet, false], 'titre blanc : l’objet du devis ; régime non gardé');

      // Un devis par type de client ; le particulier signe avec une date de début annoncée (règle 6).
      const cas = [
        ['PARTICULIER', {}, [[{}, true], [{ regimeConsommateur: true }, true]], [[{ regimeConsommateur: false }, REFUS.regimeParticulier]]],
        ['ASSOCIATION', {}, [[{}, true], [{ regimeConsommateur: false }, false]], []],
        ['ENTITE_PUBLIQUE', { siren: b.sirenLibre() }, [[{ regimeConsommateur: false }, false]], [[{}, REFUS.regimeExige]]],
      ];
      for (const [typeClient, extra, admis, refus] of cas) {
        const client = await nouveauClient(typeClient, typeClient.toLowerCase(), extra);
        for (const [corps, message] of refus) {
          const d = await devisSigne({ clientId: client.id, abonnement: abonnementM() });
          await b.refuse(() => convertir(d.id, corps), 400, message, `${typeClient}, ${JSON.stringify(corps)}`);
        }
        for (const [corps, attendu] of admis) {
          const d = await devisSigne({ clientId: client.id, abonnement: abonnementM() });
          const c = await b.ok(convertir(d.id, corps), 201);
          assert.deepEqual([(await contratEnBase(c.id)).regimeConsommateur, (await contratEnBase(c.id)).clientId], [attendu, client.id], `${typeClient}, ${JSON.stringify(corps)}`);
        }
      }
    });

    // Refus de la conversion, dans l'ordre des contrôles, chacun sans rien écrire (empreinte de toute la base) : conditions ou
    // lignes envoyées (les dix clés, même à la valeur signée, même nulles) ; champs du chantier ; puis, sous le verrou du devis,
    // les contrôles communs aux cibles (annulé, non accepté, non signé, déjà converti, référence prise, client désactivé), et le
    // devis sans abonnement. En attente d'acompte, l'abonnement se crée (l'acompte ne porte que sur les prix uniques), le chantier
    // reste retenu. Lectures écartées : une clé ignorée en silence ; un refus qui écrit ; l'acompte qui retient l'abonnement.
    test('refus aux messages exacts, sans rien écrire : conditions ou lignes saisies, champs du chantier, devis annulé, non accepté, non signé, déjà converti, référence prise, client désactivé, devis sans abonnement ; en attente d’acompte, l’abonnement se crée et le chantier reste retenu', async () => {
      const devis = await devisSigne({ abonnement: abonnementA() });
      for (const [cle, valeur] of [
        ['periodiciteFacturationMois', 3], ['terme', 'A_ECHOIR'], ['dureeEngagementMois', 12], ['reconductionTacite', true], ['dureeReconductionMois', 12],
        ['preavisMois', 1], ['tauxRemise', '2,5'], ['tauxAugmentation', '2,75'], ['lignes', LIGNES_A], ['dateSignature', null],
      ]) {
        await b.refuse(() => convertir(devis.id, { regimeConsommateur: false, [cle]: valeur }), 400, REFUS.champsSignes, `clé ${cle}`);
      }
      for (const [cle, valeur] of [['responsableId', b.comptes.CT.id], ['commercialId', b.comptes.COM.id], ['types', ['ALARME']]]) {
        await b.refuse(() => convertir(devis.id, { regimeConsommateur: false, [cle]: valeur }), 400, REFUS.chantierSeul, `champ du chantier ${cle}`);
      }
      const brouillon = await creerDevis({ abonnement: abonnementA() });
      const envoye = await creerDevis({ abonnement: abonnementA() });
      await b.ok(b.appeler('put', `/devis/${envoye.id}/statut`, { statut: 'ENVOYE' }));
      const refuse = await creerDevis({ abonnement: abonnementA() });
      await b.ok(b.appeler('put', `/devis/${refuse.id}/statut`, { statut: 'ENVOYE' }));
      await b.ok(b.appeler('put', `/devis/${refuse.id}/statut`, { statut: 'REFUSE' }));
      const annule = await devisSigne({ abonnement: abonnementA() });
      await b.ok(annuler(annule.id));
      // Accepté sans signature : état que les routes ne produisent pas, posé en base (comme devis-acompte-saisie.test.mjs).
      const sansSignature = await creerDevis({ abonnement: abonnementA() });
      await b.prisma.devis.update({ where: { id: sansSignature.id }, data: { statut: 'ACCEPTE' } });
      const reference = await devisSigne({ abonnement: abonnementA() });
      await b.prisma.chantier.create({ data: { nom: 'TEST Chantier saisi à la main K-5a-2', client: b.client.raisonSociale, numeroDevis: reference.numero, dateDebut: new Date('2026-10-01T00:00:00.000Z'), budgetGlobalVendu: 0 } });
      const clientDesactive = await nouveauClient('B2B_FRANCE', 'désactivé', { siren: b.sirenLibre() });
      const desactive = await devisSigne({ clientId: clientDesactive.id, abonnement: abonnementA() });
      await b.ok(b.appeler('delete', `/clients/${clientDesactive.id}`));
      const sansAbonnement = await devisSigne();
      for (const [d, statut, message, quoi] of [
        [brouillon, 400, REFUS.nonAccepte, 'brouillon'], [envoye, 400, REFUS.nonAccepte, 'envoyé'], [refuse, 400, REFUS.nonAccepte, 'refusé'],
        [annule, 400, REFUS.annule, 'annulé'], [sansSignature, 400, REFUS.nonSigne, 'accepté sans signature'],
        [reference, 409, REFUS.reference(reference.numero), 'référence d’affaire portée par un chantier'],
        [desactive, 409, REFUS.clientDesactive, 'client désactivé'], [sansAbonnement, 400, REFUS.sansAbonnement, 'devis sans abonnement'],
      ]) await b.refuse(() => convertir(d.id), statut, message, quoi);
      await b.ok(convertir(devis.id), 201);
      await b.refuse(() => convertir(devis.id), 409, REFUS.dejaCree.ABONNEMENT, 'déjà converti en abonnement');
      await b.refuse(() => convertir(devis.id, { regimeConsommateur: false, dateDebut: fr(DEBUT), titre: 'TEST Autre libellé' }), 409, REFUS.dejaCree.ABONNEMENT, 'déjà converti, corps valide différent');

      // En attente d'acompte (décision de Nelson du 17-11-2026, « L'acompte ne bloque que le chantier ») : l'abonnement se crée.
      const acompte = await devisSigne({ acompteExige: true, tauxAcompte: 30, abonnement: abonnementA() });
      await b.ok(b.appeler('put', `/devis/${acompte.id}/statut`, { statut: 'EN_ATTENTE_ACOMPTE' }));
      const depuisAttente = await b.ok(convertir(acompte.id), 201);
      assert.equal((await lireDevis(acompte.id)).statut, 'EN_ATTENTE_ACOMPTE', 'le devis reste en attente d’acompte');
      assert.deepEqual(await conversionsDe(acompte.id), [{ cibleType: 'ABONNEMENT', cibleId: depuisAttente.id, rang: 1 }]);
      await b.refuse(() => convertirEn(acompte.id, 'CHANTIER'), 400, REFUS.chantierAttendAcompte, 'chantier en attente d’acompte, après l’abonnement');
    });

    // Droits (choix par défaut C1, à confirmer ; cf. gereLesContratsRecurrents, comme la création directe) : l'administration
    // (super administrateur, administrateur, administrateur aussi commercial, directeur) et l'assistante technique convertissent,
    // le contrat et son entrée CREATION à leur nom ; les autres porteurs du droit devis (commercial, directeur commercial,
    // assistante commerciale, comptable, conducteur à qui le droit est accordé) reçoivent 403 « réservée », avant la lecture du
    // corps (conditions envoyées : 403, et non 400) ; sans le droit devis, 403 « Permission requise » ; une clé d'intégration
    // devis:write reçoit 403 « session », une clé de lecture 403 « Scope requis ». Aucun refus n'écrit. Lectures écartées : la
    // conversion ouverte à tout porteur du droit devis ; à une clé ; un auteur autre que le compte en session.
    test('droits : l’administration et l’assistante technique convertissent (contrat et journal à leur nom) ; les autres porteurs du droit devis 403 « réservée », même avec des conditions dans le corps ; sans le droit devis 403 ; clé d’intégration 403 ; rien n’est écrit par un refus', async () => {
      for (const code of ['SA', 'AD', 'AD-COM', 'DIR', 'AT', 'AT2']) {
        const devis = await devisSigne({ abonnement: abonnementM() });
        const contrat = await b.ok(convertir(devis.id, { regimeConsommateur: false }, b.par(code)), 201);
        assert.equal((await contratEnBase(contrat.id)).createdById, acteur(code).id, `${code} : auteur du contrat`);
        assert.deepEqual((await journalContrat(contrat.id)).map((e) => [e.action, e.auteurId, e.motif]), [['CREATION', acteur(code).id, `Conversion du devis ${devis.numero} (version 1).`]], `${code} : journal`);
        assert.ok((await lignesEnBase(contrat.id)).every((l) => l.createdById === acteur(code).id), `${code} : auteur des lignes`);
      }
      const devis = await devisSigne({ abonnement: abonnementA() });
      for (const code of ['COM', 'DC', 'AC', 'CPT', 'CT+devis:write']) {
        await b.refuse(() => convertir(devis.id, { regimeConsommateur: false }, b.par(code)), 403, REFUS.reserve, `${code}`);
        await b.refuse(() => convertir(devis.id, { regimeConsommateur: false, lignes: LIGNES_A }, b.par(code)), 403, REFUS.reserve, `${code}, conditions dans le corps`);
      }
      for (const code of ['CT', 'RESP', 'TECH']) {
        await b.refuse(() => convertir(devis.id, { regimeConsommateur: false }, b.par(code)), 403, REFUS.permission, `${code}`);
      }
      await b.refuse(() => convertir(devis.id, { regimeConsommateur: false }, cles.ecriture, '/v1/devis'), 403, REFUS.cle, 'clé devis:write');
      await b.refuse(() => convertir(devis.id, { regimeConsommateur: false }, cles.lecture, '/v1/devis'), 403, REFUS.scope, 'clé devis:read');
      assert.deepEqual(await conversionsDe(devis.id), [], 'aucune conversion');
    });

    // ==================================================================================================================
    // Règle 2 : trois conversions avec un abonnement, deux sinon ; règle 3 : devis d'abonnement seul.
    // ==================================================================================================================

    // « Oui, trois avec un abonnement » (« Installation, maintenance et abonnement peuvent naître du même devis, jamais deux du
    // même type. ») : l'abonnement en premier, en deuxième ou en troisième (après deux conversions sans abonnement) ; rangs 1, 2,
    // 3 ; la quatrième refusée (409) avec le message nouveau, qui nomme les trois dossiers dans l'ordre des rangs ; chaque type
    // déjà créé refusé par son message ; sans abonnement, la troisième refusée avec le même message nouveau, à deux dossiers. La
    // liste des devis à convertir garde un devis tant qu'il n'a ni chantier ni atteint sa limite. Aucun refus n'écrit. Lectures
    // écartées : la limite de deux toujours (abonnement en troisième refusé) ; la limite de trois sans abonnement ; l'ancien
    // message ; des dossiers nommés dans un autre ordre.
    test('limite : trois conversions quand l’une est un abonnement (en premier, en deuxième ou en troisième), deux sinon ; quatrième et doublons refusés (409) aux messages exacts, sans rien écrire ; liste des devis à convertir', async () => {
      const ORDRES = [
        [['ABONNEMENT', 'CHANTIER', 'INTERVENTION'], 'CONTRAT', 'Ce devis a déjà créé son abonnement, son chantier et son intervention'],
        [['INTERVENTION', 'ABONNEMENT', 'CONTRAT'], 'CHANTIER', 'Ce devis a déjà créé son intervention, son abonnement et son contrat'],
        [['CHANTIER', 'CONTRAT', 'ABONNEMENT'], 'INTERVENTION', 'Ce devis a déjà créé son chantier, son contrat et son abonnement'],
      ];
      for (const [cibles, quatrieme, debut] of ORDRES) {
        const quoi = cibles.join(' puis ');
        const devis = await devisSigne({ abonnement: abonnementM() });
        const crees = [];
        for (const [index, cible] of cibles.entries()) {
          if (index === 2 && cible === 'ABONNEMENT') {
            // Deux conversions sans abonnement : la troisième sans abonnement est refusée, au message nouveau à deux dossiers.
            await b.refuse(() => convertirEn(devis.id, quatrieme), 409, `Ce devis a déjà créé ${DOSSIER[cibles[0]]} et ${DOSSIER[cibles[1]]}${FIN_LIMITE}`, `${quoi} : troisième sans abonnement`);
            assert.equal(await aConvertir(devis.id), false, `${quoi} : chantier ouvert, hors de la liste`);
          }
          const cree = await converti(devis.id, cible);
          crees.push({ cibleType: cible, cibleId: cree.id, rang: index + 1 });
          const avecChantier = cibles.slice(0, index + 1).includes('CHANTIER');
          const avecAbonnement = cibles.slice(0, index + 1).includes('ABONNEMENT');
          assert.equal(await aConvertir(devis.id), !avecChantier && index + 1 < (avecAbonnement ? 3 : 2), `${quoi} : liste après ${cible}`);
        }
        assert.deepEqual(await conversionsDe(devis.id), crees, `${quoi} : conversions et rangs`);
        await b.refuse(() => convertirEn(devis.id, quatrieme), 409, `${debut}${FIN_LIMITE}`, `${quoi} : quatrième conversion`);
        for (const cible of cibles) await b.refuse(() => convertirEn(devis.id, cible), 409, REFUS.dejaCree[cible], `${quoi} : ${cible} une seconde fois`);
        assert.deepEqual((await lireDevis(devis.id)).conversions.map((c) => [c.cibleType, c.rang]), cibles.map((c, i) => [c, i + 1]), `${quoi} : liste des devis`);
        assert.equal((await lireDevis(devis.id)).statut, 'ACCEPTE');
      }
      // Sans abonnement : deux au plus, au message nouveau ; la cible ABONNEMENT reste admise en troisième.
      const sansAbonnement = await devisSigne({ abonnement: abonnementM() });
      await converti(sansAbonnement.id, 'CONTRAT');
      await converti(sansAbonnement.id, 'INTERVENTION');
      assert.equal(await aConvertir(sansAbonnement.id), false, 'deux conversions sans abonnement : hors de la liste');
      await b.refuse(() => convertirEn(sansAbonnement.id, 'CHANTIER'), 409, `Ce devis a déjà créé son contrat et son intervention${FIN_LIMITE}`, 'chantier en troisième, sans abonnement');
      const abonnement = await converti(sansAbonnement.id, 'ABONNEMENT');
      assert.deepEqual((await conversionsDe(sansAbonnement.id)).map((c) => [c.cibleType, c.rang]), [['CONTRAT', 1], ['INTERVENTION', 2], ['ABONNEMENT', 3]]);
      assert.equal(abonnement.type, 'ABONNEMENT');
      await b.refuse(() => convertirEn(sansAbonnement.id, 'CHANTIER'), 409, `Ce devis a déjà créé son contrat, son intervention et son abonnement${FIN_LIMITE}`, 'chantier en quatrième');
      // Chantier puis abonnement (« comme les autres paires ») : le devis reste dans la liste tant qu'il n'a pas de chantier.
      const paire = await devisSigne({ abonnement: abonnementM() });
      await converti(paire.id, 'CONTRAT');
      await converti(paire.id, 'ABONNEMENT');
      assert.equal(await aConvertir(paire.id), true, 'contrat et abonnement : le chantier reste possible, le devis reste dans la liste');
      await converti(paire.id, 'CHANTIER');
      assert.equal(await aConvertir(paire.id), false, 'chantier ouvert : hors de la liste');
    });

    // Devis d'abonnement seul (aucune ligne à prix unique ; choix par défaut, à confirmer) : il n'ouvre pas de chantier (400,
    // en session comme par clé, qui ouvre un chantier), avant comme après une première conversion ; il crée son intervention, son
    // contrat de maintenance et son abonnement ; il n'entre jamais dans la liste des devis à convertir. Lectures écartées : un
    // chantier au budget vendu nul ; l'intervention ou le contrat refusés ; le devis proposé à l'ouverture d'un chantier.
    test('devis d’abonnement seul : chantier refusé (400, en session et par clé), intervention, contrat de maintenance et abonnement admis ; jamais dans la liste des devis à convertir', async () => {
      const seul = await devisSigne({ lignes: [], abonnement: abonnementM() });
      assert.equal(seul.totalHt, 0);
      assert.equal(await aConvertir(seul.id), false, 'signé, sans conversion : hors de la liste');
      await b.refuse(() => convertirEn(seul.id, 'CHANTIER'), 400, REFUS.chantierAbonnementSeul, 'chantier en session');
      await b.refuse(() => b.appeler('post', `/v1/devis/${seul.id}/convertir`, { cible: 'CHANTIER' }, cles.ecriture), 400, REFUS.chantierAbonnementSeul, 'chantier par clé');
      await converti(seul.id, 'INTERVENTION');
      await b.refuse(() => convertirEn(seul.id, 'CHANTIER'), 400, REFUS.chantierAbonnementSeul, 'chantier après l’intervention');
      assert.equal(await aConvertir(seul.id), false, 'après l’intervention : hors de la liste');
      await converti(seul.id, 'CONTRAT');
      const abonnement = await converti(seul.id, 'ABONNEMENT');
      assert.deepEqual((await conversionsDe(seul.id)).map((c) => [c.cibleType, c.rang]), [['INTERVENTION', 1], ['CONTRAT', 2], ['ABONNEMENT', 3]]);
      assert.equal(abonnement.lignes.length, 1);
      assert.equal(await aConvertir(seul.id), false, 'trois conversions : hors de la liste');
      assert.equal(await b.prisma.chantier.count({ where: { numeroDevis: seul.numero } }), 0, 'aucun chantier');
    });

    // ==================================================================================================================
    // Règle 4 : gardes en base (migration 20261224230000_conversion_abonnement).
    // ==================================================================================================================

    // CHECK du type étendu à ABONNEMENT ; CHECK du rang (1 à 3) ; déclencheur devis_conversion_troisieme_rang : un rang 3 n'est
    // admis que si la ligne ou une autre du même dossier est un abonnement, à l'insertion comme à la modification. Essais en SQL
    // direct, dans une transaction toujours annulée. Lectures écartées : rang 3 admis sans abonnement ; rang 4 admis ; type
    // ABONNEMENT refusé ; garde à la seule insertion.
    test('gardes en base : type ABONNEMENT admis, rang 0 et 4 refusés (CHECK), rang 3 refusé sans abonnement dans le dossier (déclencheur, insertion et modification), admis avec', async () => {
      const inserer = (devis, cibleType, rang) => [`INSERT INTO "DevisConversion" ("id", "devisId", "dossierId", "cibleType", "cibleId", "rang")
        VALUES (gen_random_uuid()::text, $1, $2, $3, $4, $5)`, [devis.id, devis.dossierId, cibleType, `TEST-garde-${cibleType}-${rang}-${b.suffixe()}`, rang]];
      const sansAbonnement = await devisSigne({ abonnement: abonnementM() });
      await converti(sansAbonnement.id, 'CHANTIER');
      await converti(sansAbonnement.id, 'CONTRAT');
      const vierge = await devisSigne({ abonnement: abonnementM() });
      assert.equal(await b.essaiSql([inserer(vierge, 'ABONNEMENT', 1)]), null, 'type ABONNEMENT admis');
      for (const rang of [0, 4]) {
        const erreur = await b.essaiSql([inserer(vierge, 'ABONNEMENT', rang)]);
        assert.deepEqual([erreur?.code, erreur?.constraint], ['23514', 'DevisConversion_rang_check'], `rang ${rang}`);
      }
      const troisieme = await b.essaiSql([inserer(sansAbonnement, 'INTERVENTION', 3)]);
      assert.deepEqual([troisieme?.code, troisieme?.message], ['P0001', REFUS.troisiemeRang], 'rang 3 sans abonnement dans le dossier');
      assert.equal(await b.essaiSql([inserer(sansAbonnement, 'ABONNEMENT', 3)]), null, 'rang 3 : la ligne est l’abonnement');
      const avecAbonnement = await devisSigne({ abonnement: abonnementM() });
      await converti(avecAbonnement.id, 'ABONNEMENT');
      await converti(avecAbonnement.id, 'CHANTIER');
      assert.equal(await b.essaiSql([inserer(avecAbonnement, 'CONTRAT', 3)]), null, 'rang 3 : un abonnement au rang 1 du dossier');
      // Modification : la ligne de rang 3 qui cesse d'être l'abonnement, ou une ligne passée au rang 3 sans abonnement.
      const trois = await devisSigne({ abonnement: abonnementM() });
      await converti(trois.id, 'CHANTIER');
      await converti(trois.id, 'INTERVENTION');
      await converti(trois.id, 'ABONNEMENT');
      const changeType = await b.essaiSql([['UPDATE "DevisConversion" SET "cibleType" = \'CONTRAT\' WHERE "devisId" = $1 AND "rang" = 3', [trois.id]]]);
      assert.deepEqual([changeType?.code, changeType?.message], ['P0001', REFUS.troisiemeRang], 'rang 3 changé en contrat de maintenance');
      const changeRang = await b.essaiSql([['UPDATE "DevisConversion" SET "rang" = 3 WHERE "devisId" = $1 AND "rang" = 2', [sansAbonnement.id]]]);
      assert.deepEqual([changeRang?.code, changeRang?.message], ['P0001', REFUS.troisiemeRang], 'ligne passée au rang 3 sans abonnement');
      assert.deepEqual((await conversionsDe(trois.id)).map((c) => [c.cibleType, c.rang]), [['CHANTIER', 1], ['INTERVENTION', 2], ['ABONNEMENT', 3]], 'rien n’a changé');
      // Audit des droits de #1040 (N1) : l'abonnement d'un dossier qui compte un rang 3 ne cesse pas d'en être un, ni ne disparaît.
      const abonnementDe = (devis) => [`UPDATE "DevisConversion" SET "cibleType" = 'INTERVENTION' WHERE "devisId" = $1 AND "cibleType" = 'ABONNEMENT'`, [devis.id]];
      const abonnementModifie = await b.essaiSql([inserer(avecAbonnement, 'CONTRAT', 3), abonnementDe(avecAbonnement)]);
      assert.deepEqual([abonnementModifie?.code, abonnementModifie?.message], ['P0001', REFUS.troisiemeRang], 'abonnement du rang 1 changé en intervention, rang 3 sans abonnement');
      const abonnementSupprime = await b.essaiSql([inserer(avecAbonnement, 'CONTRAT', 3), ['DELETE FROM "DevisConversion" WHERE "devisId" = $1 AND "cibleType" = \'ABONNEMENT\'', [avecAbonnement.id]]]);
      assert.deepEqual([abonnementSupprime?.code, abonnementSupprime?.message], ['P0001', REFUS.troisiemeRang], 'abonnement du rang 1 supprimé, rang 3 sans abonnement');
      assert.equal(await b.essaiSql([['DELETE FROM "DevisConversion" WHERE "devisId" = $1', [trois.id]]]), null, 'toutes les conversions du dossier supprimées en une instruction');
    });

    // ==================================================================================================================
    // Règle 5 : annulation du devis en cascade.
    // ==================================================================================================================

    // Abonnement actif : il passe ANNULE dans la transaction de l'annulation du devis, avec une entrée ANNULATION (avant et après
    // sous la forme du registre, motif « Annulation du devis … : … ») ; la réponse le nomme (`abonnementAnnule`). Seuls le devis,
    // le contrat et le journal sont écrits. Le contrat annulé ne se facture plus. L'annulation reste réservée à l'administration
    // (403 pour l'assistante technique, rien d'écrit). Lectures écartées : abonnement laissé actif ; annulé sans journal, ou avec
    // le seul motif saisi ; réponse sans l'abonnement.
    test('annulation du devis : l’abonnement actif passe ANNULE, entrée ANNULATION au motif du devis, réponse `abonnementAnnule` ; seules ces tables écrites ; l’assistante technique refusée (403) sans écriture', async () => {
      const devis = await devisSigne({ abonnement: abonnementM() });
      const contrat = await converti(devis.id, 'ABONNEMENT');
      await b.refuse(() => annuler(devis.id, 'TEST annulation refusée', b.par('AT')), 403, REFUS.adminSeul, 'assistante technique');
      const avantFiche = await b.ok(b.appeler('get', '/contrats-recurrents'));
      const lu = avantFiche.find((c) => c.id === contrat.id);
      const avant = await b.empreinte();
      const res = await annuler(devis.id, '  TEST Le client renonce  ', b.par('AD'));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(tablesChangees(avant, await b.empreinte()), ['ContratRecurrent', 'Devis', 'JournalSaisieChantier'], 'tables écrites par l’annulation');
      assert.deepEqual([res.body.devis.statut, res.body.abonnementAnnule, res.body.contratAnnule, res.body.chantierArchive, res.body.interventionsAnnulees], ['ANNULE', contrat.id, null, null, []], 'réponse');
      assert.equal(await statutEnBase('ContratRecurrent', contrat.id), 'ANNULE');
      const journal = await journalContrat(contrat.id);
      assert.deepEqual(journal.map((e) => e.action), ['CREATION', 'ANNULATION']);
      const entree = journal.at(-1);
      assert.deepEqual([entree.motif, entree.auteurId, entree.avant.statut, entree.apres.statut], [`Annulation du devis ${devis.numero} (version 1) : TEST Le client renonce`, b.comptes.AD.id, 'ACTIF', 'ANNULE'], 'entrée ANNULATION');
      // Lot K-6b (N-2 de #1051) : la liste porte la date de fin d'une location (null pour un abonnement), calculée à la lecture, que
      // le journal ne garde pas.
      assert.equal(lu.dateFinLocation, null, 'liste : un abonnement n’a pas de date de fin de location');
      assert.deepEqual({ ...entree.avant, updatedAt: undefined }, { ...JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(lu).filter(([cle]) => cle !== 'dateFinLocation')))), updatedAt: undefined }, 'avant : le contrat sous la forme du registre');
      await b.refuse(() => b.creer(contrat.id, DEBUT, { totalHtAttendu: 100 }), 409, REFUS.contratAnnuleFacture, 'facture d’un abonnement annulé');
    });

    // Abonnement annulé depuis le registre avant le devis : laissé tel quel (`abonnementAnnule` nul, aucune entrée de plus).
    // Abonnement clôturé (TERMINE) : refus 409, rien d'écrit (« Une affaire commencée ne s'annule pas »). Son début étant à venir,
    // sa ligne est retirée la veille de son début, sans aucun jour couvert, ce qui permet de le clôturer dès aujourd'hui.
    // Lectures écartées : une seconde entrée ANNULATION ; un contrat terminé repassé annulé.
    test('abonnement déjà annulé depuis le registre : laissé, `abonnementAnnule` nul, aucune entrée de plus ; abonnement clôturé : 409 sans écriture', async () => {
      const devis = await devisSigne({ abonnement: abonnementM() });
      const contrat = await converti(devis.id, 'ABONNEMENT');
      await b.ok(statutContrat(contrat.id, 'ANNULE'));
      const res = await b.ok(annuler(devis.id));
      assert.deepEqual([res.devis.statut, res.abonnementAnnule], ['ANNULE', null]);
      assert.deepEqual((await journalContrat(contrat.id)).map((e) => e.action), ['CREATION', 'ANNULATION'], 'une seule annulation, celle du registre');

      const termine = await devisSigne({ abonnement: abonnementM() });
      const clos = await converti(termine.id, 'ABONNEMENT');
      await b.ok(b.cloturerLigne(clos.id, clos.lignes[0].id, fr(veille(DEBUT))));
      await b.ok(statutContrat(clos.id, 'TERMINE'));
      await b.refuse(() => annuler(termine.id), 409, REFUS.annulationTermine(clos.libelle), 'abonnement clôturé');
      assert.deepEqual([await statutEnBase('Devis', termine.id), await statutEnBase('ContratRecurrent', clos.id)], ['ACCEPTE', 'TERMINE']);
    });

    // « Non, refusée tant qu'une facture vit » : une facture d'échéance non annulée, brouillon compris, refuse l'annulation
    // (409), comme une facture émise ; l'avoir total de la facture émise, ou l'abandon du brouillon, la laisse passer.
    // Devis signés le 16-12-2024 pour un début au 01-01-2025 (devisSigneDansLePasse), pour facturer une période passée.
    // Lectures écartées : brouillon ignoré ; facture émise annulée par avoir qui bloque encore ; brouillon abandonné qui bloque.
    test('facture d’échéance non annulée, brouillon ou émise : 409 sans écriture ; facture annulée par avoir ou brouillon abandonné : l’annulation passe et annule l’abonnement', async () => {
      const autrefois = { signeLe: '2024-12-16T10:00:00.000Z', debut: '2025-01-01' };
      const devis = await devisSigneDansLePasse({ abonnement: abonnementM() }, autrefois);
      const contrat = await converti(devis.id, 'ABONNEMENT');
      const brouillon = await b.facturer(contrat.id, '2025-01-01');
      await b.refuse(() => annuler(devis.id), 409, REFUS.annulationEcheance(contrat.libelle), 'brouillon d’échéance');
      await b.emise(brouillon.id);
      await b.refuse(() => annuler(devis.id), 409, REFUS.annulationEcheance(contrat.libelle), 'facture d’échéance émise');
      await b.ok(b.avoirTotal(brouillon.id));
      const res = await b.ok(annuler(devis.id));
      assert.deepEqual([res.devis.statut, res.abonnementAnnule, await statutEnBase('ContratRecurrent', contrat.id)], ['ANNULE', contrat.id, 'ANNULE'], 'après l’avoir');

      const autre = await devisSigneDansLePasse({ abonnement: abonnementM() }, autrefois);
      const deuxieme = await converti(autre.id, 'ABONNEMENT');
      const abandonne = await b.facturer(deuxieme.id, '2025-01-01');
      await b.refuse(() => annuler(autre.id), 409, REFUS.annulationEcheance(deuxieme.libelle), 'brouillon d’échéance (second contrat)');
      await abandonner(abandonne.id);
      const apres = await b.ok(annuler(autre.id));
      assert.deepEqual([apres.abonnementAnnule, await statutEnBase('ContratRecurrent', deuxieme.id)], [deuxieme.id, 'ANNULE'], 'après l’abandon du brouillon');
    });

    // Facture de l'engagement restant (lot K-3a-3a) : vivante, elle refuse l'annulation (409) ; abandonnée, elle la laisse passer.
    // Abonnement mensuel signé avec 36 mois d'engagement sans reconduction, début le 01-02-2024, résilié par le client à effet du
    // 30-06-2025 (dernier jour d'une période : aucune échéance à facturer avant, la garde de l'échéance ne masque pas celle-ci),
    // facturé jusqu'au terme. Devis signé le 15-01-2024 (devisSigneDansLePasse). Lecture écartée : la seule échéance facturée
    // prise en compte.
    test('facture de l’engagement restant vivante : 409 sans écriture ; brouillon abandonné : l’annulation passe', async () => {
      const devis = await devisSigneDansLePasse({ abonnement: {
        periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 36, reconductionTacite: false, preavisMois: 1, tauxAugmentation: '0', dateDebutPrevue: fr(DEBUT),
        lignes: [{ designation: 'TEST Abonnement engagé K-5a-2', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: '49,90', tauxTva: '20' }],
      } }, { signeLe: '2024-01-15T10:00:00.000Z', debut: '2024-02-01' });
      const contrat = await converti(devis.id, 'ABONNEMENT');
      await b.ok(b.appeler('post', `/contrats-recurrents/${contrat.id}/resiliation`, {
        initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation K-5a-2', canal: 'LETTRE_RECOMMANDEE', jusquAuTerme: true, dateDemande: '15-05-2025', dateEffet: '30-06-2025',
      }));
      const apercu = await b.ok(b.appeler('get', `/contrats-recurrents/${contrat.id}/engagement-restant/apercu-facture`));
      const facture = await b.ok(b.appeler('post', `/contrats-recurrents/${contrat.id}/engagement-restant/facture`, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu: apercu.totalHt }), 201);
      assert.equal((await b.sql.query('SELECT count(*)::int AS n FROM "EcheanceFacturee" WHERE "contratRecurrentId" = $1', [contrat.id])).rows[0].n, 0, 'aucune échéance facturée');
      await b.refuse(() => annuler(devis.id), 409, REFUS.annulationEngagement(contrat.libelle), 'facture de l’engagement restant en brouillon');
      await abandonner(facture.id);
      const res = await b.ok(annuler(devis.id));
      assert.deepEqual([res.abonnementAnnule, await statutEnBase('ContratRecurrent', contrat.id)], [contrat.id, 'ANNULE']);
    });

    // « Non, refusée tant qu'une facture vit » (audit des montants de #1040, T) : la facture de l'engagement restant émise puis
    // annulée par un avoir total ne vit plus ; l'annulation du devis passe et annule l'abonnement. Même abonnement que le test
    // précédent. Lecture écartée : une facture de l'engagement restant annulée qui bloque encore (garde qui ne compterait que les
    // brouillons abandonnés comme morts). Devis signé le 15-01-2024 (devisSigneDansLePasse).
    test('facture de l’engagement restant émise puis annulée par un avoir : l’annulation du devis passe et annule l’abonnement', async () => {
      const devis = await devisSigneDansLePasse({ abonnement: {
        periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 36, reconductionTacite: false, preavisMois: 1, tauxAugmentation: '0', dateDebutPrevue: fr(DEBUT),
        lignes: [{ designation: 'TEST Abonnement engagé K-5a-2 avoir', nature: 'PRESTATION', quantite: 1, prixUnitaireHt: '49,90', tauxTva: '20' }],
      } }, { signeLe: '2024-01-15T10:00:00.000Z', debut: '2024-02-01' });
      const contrat = await converti(devis.id, 'ABONNEMENT');
      await b.ok(b.appeler('post', `/contrats-recurrents/${contrat.id}/resiliation`, {
        initiative: 'CLIENT', nature: 'ORDINAIRE', motif: 'TEST résiliation K-5a-2', canal: 'LETTRE_RECOMMANDEE', jusquAuTerme: true, dateDemande: '15-05-2025', dateEffet: '30-06-2025',
      }));
      const apercu = await b.ok(b.appeler('get', `/contrats-recurrents/${contrat.id}/engagement-restant/apercu-facture`));
      const facture = await b.ok(b.appeler('post', `/contrats-recurrents/${contrat.id}/engagement-restant/facture`, { dateEmission: fr(b.jour), dateEcheance: fr(b.jour), totalHtAttendu: apercu.totalHt }), 201);
      await b.emise(facture.id);
      await b.refuse(() => annuler(devis.id), 409, REFUS.annulationEngagement(contrat.libelle), 'facture de l’engagement restant émise');
      await b.ok(b.avoirTotal(facture.id));
      assert.equal(await statutEnBase('Facture', facture.id), 'ANNULEE', 'facture annulée par l’avoir');
      const res = await b.ok(annuler(devis.id));
      assert.deepEqual([res.abonnementAnnule, await statutEnBase('ContratRecurrent', contrat.id)], [contrat.id, 'ANNULE']);
    });

    // Contrat de maintenance étranger au devis, rattaché à l'abonnement (choix par défaut, à confirmer, comme l'annulation
    // directe) : actif ou suspendu, il refuse l'annulation (409) ; clôturé, il la laisse passer et reste rattaché, terminé. Un
    // contrat de maintenance issu du même devis et rattaché à l'abonnement est annulé avec lui, actif ou suspendu. Lectures
    // écartées : le contrat étranger annulé avec le devis ; le contrat du même devis qui bloque ; un abonnement annulé avec un
    // contrat de maintenance actif rattaché.
    test('contrat de maintenance étranger rattaché, actif ou suspendu : 409 sans écriture, clôturé : l’annulation passe ; contrat du même devis rattaché, actif ou suspendu : annulé avec l’abonnement', async () => {
      const devis = await devisSigne({ abonnement: abonnementM() });
      const contrat = await converti(devis.id, 'ABONNEMENT');
      const etranger = await creerMaintenance(`TEST Maintenance étrangère K-5a-2 ${b.suffixe()}`);
      await rattacher(contrat.id, etranger.id);
      await b.refuse(() => annuler(devis.id), 409, REFUS.annulationRattache(etranger.titre), 'contrat étranger actif');
      await statutMaintenance(etranger.id, 'SUSPENDU');
      await b.refuse(() => annuler(devis.id), 409, REFUS.annulationRattache(etranger.titre), 'contrat étranger suspendu');
      await statutMaintenance(etranger.id, 'TERMINE');
      const res = await b.ok(annuler(devis.id));
      assert.deepEqual([res.abonnementAnnule, res.contratAnnule, await statutEnBase('ContratRecurrent', contrat.id), await statutEnBase('ContratMaintenance', etranger.id)], [contrat.id, null, 'ANNULE', 'TERMINE']);
      assert.equal((await b.prisma.contratMaintenance.findUniqueOrThrow({ where: { id: etranger.id } })).contratRecurrentId, contrat.id, 'le contrat étranger reste rattaché, clôturé');

      for (const suspendu of [false, true]) {
        const meme = await devisSigne({ abonnement: abonnementM() });
        const maintenance = await converti(meme.id, 'CONTRAT');
        const abonnement = await converti(meme.id, 'ABONNEMENT');
        await rattacher(abonnement.id, maintenance.id);
        if (suspendu) await statutMaintenance(maintenance.id, 'SUSPENDU');
        const annule = await b.ok(annuler(meme.id));
        const quoi = suspendu ? 'contrat du même devis suspendu' : 'contrat du même devis actif';
        assert.deepEqual([annule.contratAnnule, annule.abonnementAnnule], [maintenance.id, abonnement.id], `${quoi} : réponse`);
        assert.deepEqual([await statutEnBase('ContratMaintenance', maintenance.id), await statutEnBase('ContratRecurrent', abonnement.id)], ['ANNULE', 'ANNULE'], quoi);
        const entree = (await journalContrat(abonnement.id)).at(-1);
        assert.deepEqual([entree.action, entree.avant.contratMaintenance?.statut, entree.apres.contratMaintenance?.statut], ['ANNULATION', suspendu ? 'SUSPENDU' : 'ACTIF', 'ANNULE'], `${quoi} : journal de l’abonnement, statut du contrat rattaché relu`);
      }
    });

    // Ordre des refus (cadrage, règle 5) : ceux d'avant le lot d'abord, messages inchangés (intervention issue du devis en cours,
    // avant l'abonnement clôturé), puis ceux de l'abonnement, puis le chantier encaissé (après la facture d'échéance de
    // l'abonnement ; le brouillon abandonné, le chantier encaissé refuse seul). Le premier abonnement, au début à venir, est clôturé
    // après le retrait de sa ligne la veille de son début ; le second part d'un devis signé le 16-12-2024 pour un début au
    // 01-01-2025 (devisSigneDansLePasse), pour facturer sa première période. Lectures écartées : l'abonnement contrôlé avant les
    // refus existants ; le chantier encaissé contrôlé avant l'abonnement.
    test('ordre des refus : l’intervention en cours avant l’abonnement clôturé ; la facture d’échéance de l’abonnement avant le chantier encaissé ; chacun sans écriture', async () => {
      const devis = await devisSigne({ abonnement: abonnementM() });
      const intervention = await converti(devis.id, 'INTERVENTION');
      const contrat = await converti(devis.id, 'ABONNEMENT');
      for (const statut of ['PLANIFIEE', 'EN_COURS']) await b.ok(b.appeler('patch', `/interventions/${intervention.id}/statut`, { statut }));
      await b.ok(b.cloturerLigne(contrat.id, contrat.lignes[0].id, fr(veille(DEBUT))));
      await b.ok(statutContrat(contrat.id, 'TERMINE'));
      await b.refuse(() => annuler(devis.id), 409, REFUS.annulationInterventionEnCours(intervention.reference), 'intervention en cours et abonnement clôturé');

      const encaisse = await devisSigneDansLePasse({ abonnement: abonnementM() }, { signeLe: '2024-12-16T10:00:00.000Z', debut: '2025-01-01' });
      const chantier = await converti(encaisse.id, 'CHANTIER');
      const abonnement = await converti(encaisse.id, 'ABONNEMENT');
      const brouillon = await b.facturer(abonnement.id, '2025-01-01');
      await b.ok(b.appeler('patch', `/chantiers/${chantier.id}/encaisse`, { encaisse: true }));
      await b.refuse(() => annuler(encaisse.id), 409, REFUS.annulationEcheance(abonnement.libelle), 'facture d’échéance et chantier encaissé');
      await abandonner(brouillon.id);
      await b.refuse(() => annuler(encaisse.id), 409, REFUS.annulationEncaisse, 'chantier encaissé seul');
      assert.equal(await statutEnBase('ContratRecurrent', abonnement.id), 'ACTIF');
    });

    // ==================================================================================================================
    // Règle 6 : signature d'un devis d'abonnement sans date de début.
    // ==================================================================================================================

    // Réponse de Nelson du 25-12-2026 (00:31:52 UTC) à R-1034-3, « Date de début obligatoire » : un client particulier exige la
    // date de début avant la signature (400, rien d'écrit : ni signature, ni copie d'identité, ni statut, ni journal) ; la date
    // ajoutée, la signature passe. Les autres types de client signent sans date ; un devis sans abonnement d'un particulier signe
    // comme avant. Lectures écartées : refus pour tout type de client ; refus d'un devis sans abonnement ; signature admise sans
    // date pour un particulier ; ancien message (« date de début prévue »).
    test('signature : un devis d’abonnement sans date de début est refusé pour un client particulier (400, rien d’écrit), admis une fois la date ajoutée ; les autres types de client et un devis sans abonnement signent comme avant', async () => {
      const particulier = await nouveauClient('PARTICULIER', 'particulier signature');
      const devis = await creerDevis({ clientId: particulier.id, abonnement: abonnementM({ dateDebutPrevue: null }) });
      await b.refuse(() => b.appeler('post', `/devis/${devis.id}/signature`, { signataire: 'TEST Signataire K-5a-2', confirme: true }), 400, REFUS.signatureParticulier, 'particulier, sans date de début');
      await b.ok(b.appeler('patch', `/devis/${devis.id}`, { clientId: particulier.id, objet: devis.objet, lignes: LIGNES_UNIQUES, abonnement: abonnementM({ dateDebutPrevue: `01-03-${AN}` }) }));
      await signer(devis.id);
      assert.equal((await lireDevis(devis.id)).statut, 'ACCEPTE');
      const sansAbonnement = await creerDevis({ clientId: particulier.id });
      await signer(sansAbonnement.id);
      for (const [typeClient, extra] of [['B2B_FRANCE', { siren: b.sirenLibre() }], ['ASSOCIATION', {}], ['ENTITE_PUBLIQUE', { siren: b.sirenLibre() }]]) {
        const client = await nouveauClient(typeClient, `${typeClient.toLowerCase()} signature`, extra);
        const d = await creerDevis({ clientId: client.id, abonnement: abonnementM({ dateDebutPrevue: null }) });
        await signer(d.id);
        assert.equal((await lireDevis(d.id)).statut, 'ACCEPTE', `${typeClient} : signé sans date de début`);
      }
      assert.equal(await contratsDuClient(particulier.id), 0, 'aucun contrat créé par la signature');
    });

    // ==================================================================================================================
    // Règle 7 : signature d'un devis d'abonnement dont la date de début est passée.
    // ==================================================================================================================

    // Avis de l'expert-comptable sur #1040 (V-1040-1 ; option recommandée de la question posée à Nelson le 25-12-2026, appliquée
    // en attendant sa réponse : choix par défaut, à confirmer) : une date de début antérieure au jour civil de la société ne se
    // signe pas (400, rien d'écrit : ni signature, ni copie des identités, ni statut, ni journal ; empreinte de toute la base) ;
    // le jour même et le lendemain se signent. Un particulier qui annonce une date passée reçoit ce refus, et non celui de la
    // date absente. Le contrôle suit celui de l'identité du client (client sans adresse de facturation : refus d'identité, 409,
    // d'abord). La révision et le duplicata d'un devis signé dont le début est passé depuis recopient la date (copie figée) :
    // leur signature est refusée de même, puis admise une fois la date modifiée. Lectures écartées : veille admise (« ≤ » au
    // lieu de « < », ou comparaison au lendemain) ; jour même refusé (comparaison au jour suivant) ; date de début corrigée en
    // silence par la révision ou le duplicata ; refus qui écrit une copie d'identité ou la signature ; date contrôlée avant
    // l'identité du client.
    test('signature : une date de début passée (la veille) est refusée sans rien écrire, le jour même et le lendemain admis, particulier compris ; contrôle après l’identité du client ; révision et duplicata d’un devis dont le début est passé depuis refusés de même, la révision admise une fois la date modifiée', async () => {
      const PARIS = 'Europe/Paris';
      const signerVeille = (extra = {}) => (jour) => creerDevis({ ...extra, abonnement: abonnementM({ dateDebutPrevue: fr(veille(jour)) }) });
      const veilleRefusee = await signerAuJour(PARIS, signerVeille(), 'veille');
      assert.deepEqual([veilleRefusee.res.status, veilleRefusee.res.body.error], [400, REFUS.debutPasse(fr(veille(veilleRefusee.jour)))], 'veille du jour de la société : refusée');
      assert.deepEqual(veilleRefusee.ecrites, [], 'veille : rien n’est écrit (ni signature, ni copie d’identité, ni statut, ni journal)');
      const relu = await lireDevis(veilleRefusee.devis.id);
      assert.deepEqual([relu.statut, relu.signature ?? null], ['BROUILLON', null], 'le devis reste en brouillon, sans signature');

      for (const [quoi, jourDuDebut] of [['jour même', (jour) => jour], ['lendemain', lendemain]]) {
        const admis = await signerAuJour(PARIS, (jour) => creerDevis({ abonnement: abonnementM({ dateDebutPrevue: fr(jourDuDebut(jour)) }) }), quoi);
        assert.equal(admis.res.status, 201, `${quoi} : ${JSON.stringify(admis.res.body)}`);
        assert.ok(admis.ecrites.includes('DevisSignature'), `${quoi} : signature écrite`);
        assert.equal((await lireDevis(admis.devis.id)).statut, 'ACCEPTE', `${quoi} : devis accepté`);
      }

      const particulier = await nouveauClient('PARTICULIER', 'particulier date passée');
      const duParticulier = await signerAuJour(PARIS, signerVeille({ clientId: particulier.id }), 'particulier, veille');
      assert.deepEqual([duParticulier.res.status, duParticulier.res.body.error], [400, REFUS.debutPasse(fr(veille(duParticulier.jour)))], 'particulier, date passée : refus de la date passée, et non de la date absente');
      assert.deepEqual(duParticulier.ecrites, [], 'particulier : rien n’est écrit');

      // Client sans adresse de facturation (association : aucun SIREN exigé) : l'identité du client est contrôlée d'abord.
      const association = await b.ok(b.appeler('post', '/clients', { raisonSociale: `TEST K-5a-2 association sans adresse ${b.suffixe()}`, typeClient: 'ASSOCIATION' }), 201);
      const sansIdentite = await signerAuJour(PARIS, signerVeille({ clientId: association.id }), 'client sans adresse, veille');
      assert.deepEqual([sansIdentite.res.status, sansIdentite.res.body.error], [409, REFUS.identiteClient], 'identité du client contrôlée avant la date de début');
      assert.deepEqual(sansIdentite.ecrites, [], 'client sans adresse : rien n’est écrit');

      // Début passé depuis la signature : devis signé le 16-12-2024 pour un début au 01-01-2025 (devisSigneDansLePasse).
      const ancien = await devisSigneDansLePasse({ abonnement: abonnementM() }, { signeLe: '2024-12-16T10:00:00.000Z', debut: '2025-01-01' });
      const signature = (id) => b.appeler('post', `/devis/${id}/signature`, { signataire: 'TEST Signataire K-5a-2', confirme: true });
      const revision = await b.ok(b.appeler('post', `/devis/${ancien.id}/revisions`, {}), 201);
      assert.equal(revision.abonnement.dateDebutPrevue, '2025-01-01T00:00:00.000Z', 'révision : début recopié tel quel');
      await b.refuse(() => signature(revision.id), 400, REFUS.debutPasse('01-01-2025'), 'révision, début passé');
      const duplicata = await b.ok(b.appeler('post', `/devis/${ancien.id}/duplication`, {}), 201);
      assert.equal(duplicata.abonnement.dateDebutPrevue, '2025-01-01T00:00:00.000Z', 'duplicata : début recopié tel quel');
      await b.refuse(() => signature(duplicata.id), 400, REFUS.debutPasse('01-01-2025'), 'duplicata, début passé');
      await b.ok(b.appeler('patch', `/devis/${revision.id}`, { clientId: b.client.id, objet: revision.objet, lignes: LIGNES_UNIQUES, abonnement: abonnementM() }));
      await b.ok(signature(revision.id), 201);
      assert.equal((await lireDevis(revision.id)).abonnement.dateDebutPrevue, `${DEBUT}T00:00:00.000Z`, 'révision signée avec la date modifiée');
    });

    // Fuseau de la société (V-1040-1 : « comparée au jour civil de la société, dans ce fuseau ») : la société réglée à Tahiti
    // (UTC−10), puis à Wallis (UTC+12), la veille du jour civil de ce fuseau est refusée et ce jour admis. Hors de la plage de
    // 10:00 à 12:00 UTC, le jour de l'un de ces fuseaux diffère du jour UTC et de celui de Paris, et ces attendus écartent une
    // comparaison au jour UTC ou au fuseau par défaut : à Wallis après 12:00 UTC, la veille du jour de Wallis est le jour UTC (et
    // de Paris), qu'une telle comparaison admettrait ; à Tahiti avant 10:00 UTC, le jour de Tahiti est la veille du jour UTC (et
    // de Paris), qu'elle refuserait. De 10:00 à 12:00 UTC, aucun fuseau français ne diffère du jour UTC (Wallis est le plus à
    // l'est, Tahiti le plus à l'ouest) : le test ne prouve alors que la veille et le jour même dans chaque fuseau, et le dit dans
    // son diagnostic. Lectures écartées : jour UTC ; jour de Paris (fuseau par défaut).
    test('signature : la date passée se juge au jour civil du fuseau de la société (Tahiti, Wallis), et non au jour UTC ni à celui de Paris', async (t) => {
      const discriminants = [];
      try {
        for (const fuseau of ['Pacific/Tahiti', 'Pacific/Wallis']) {
          await b.ok(b.appeler('put', '/company', { fuseauHoraire: fuseau }));
          const refus = await signerAuJour(fuseau, (jour) => creerDevis({ abonnement: abonnementM({ dateDebutPrevue: fr(veille(jour)) }) }), `${fuseau}, veille`);
          assert.deepEqual([refus.res.status, refus.res.body.error], [400, REFUS.debutPasse(fr(veille(refus.jour)))], `${fuseau} : veille du jour de la société (${refus.jour} ; UTC ${refus.jourUtc} ; Paris ${refus.jourParis})`);
          assert.deepEqual(refus.ecrites, [], `${fuseau} : rien n’est écrit`);
          const admis = await signerAuJour(fuseau, (jour) => creerDevis({ abonnement: abonnementM({ dateDebutPrevue: fr(jour) }) }), `${fuseau}, jour même`);
          assert.equal(admis.res.status, 201, `${fuseau} : jour même (${admis.jour} ; UTC ${admis.jourUtc} ; Paris ${admis.jourParis}) : ${JSON.stringify(admis.res.body)}`);
          for (const [quoi, essai] of [['veille refusée', refus], ['jour même admis', admis]]) {
            if (essai.jour !== essai.jourUtc || essai.jour !== essai.jourParis) discriminants.push(`${fuseau}, ${quoi} : jour ${essai.jour}, UTC ${essai.jourUtc}, Paris ${essai.jourParis}`);
          }
        }
      } finally {
        await b.ok(b.appeler('put', '/company', { fuseauHoraire: 'Europe/Paris' }));
      }
      t.diagnostic(discriminants.length
        ? `fuseau prouvé : ${discriminants.join(' ; ')}`
        : 'entre 10:00 et 12:00 UTC : aucun fuseau français ne diffère du jour UTC ; seuls la veille et le jour même de chaque fuseau sont prouvés');
    });

    // ==================================================================================================================
    // Audit des droits de #1040 (T1) : verrous de l'annulation en cascade, sous concurrence.
    // ==================================================================================================================

    // Une connexion tient le verrou du contrat de maintenance rattaché pendant que l'annulation du devis s'exécute ; on attend
    // que l'annulation soit bloquée sur un verrou (pg_stat_activity), puis on éprouve celui de l'abonnement sans attendre.
    const tenirLeVerrouPendant = async (contratMaintenanceId, avantLiberation, pendant) => {
      const tenant = await b.pool.connect();
      try {
        await tenant.query('BEGIN');
        await tenant.query('SELECT "id" FROM "ContratMaintenance" WHERE "id" = $1 FOR UPDATE', [contratMaintenanceId]);
        await avantLiberation(tenant);
        // supertest n'envoie la requête qu'à son premier then : on la lance ici, sans l'attendre.
        const reponse = pendant().then((r) => r);
        let bloquee = false;
        for (let essai = 0; essai < 200 && !bloquee; essai += 1) {
          const { rows } = await b.sql.query(`SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`);
          bloquee = rows[0].n > 0;
          if (!bloquee) await new Promise((r) => setTimeout(r, 25));
        }
        assert.ok(bloquee, 'l’annulation attend le verrou du contrat de maintenance rattaché');
        const essaiAbonnement = await b.pool.connect();
        let abonnementVerrouille = false;
        try {
          await essaiAbonnement.query('BEGIN');
          await essaiAbonnement.query('SELECT "id" FROM "ContratRecurrent" WHERE "id" = $1 FOR UPDATE NOWAIT', [pendant.abonnementId]);
        } catch (erreur) {
          if (erreur.code !== '55P03') throw erreur;
          abonnementVerrouille = true;
        } finally {
          await essaiAbonnement.query('ROLLBACK').catch(() => {});
          essaiAbonnement.release();
        }
        await tenant.query('COMMIT');
        return { reponse: await reponse, abonnementVerrouille };
      } catch (erreur) {
        await tenant.query('ROLLBACK').catch(() => {});
        throw erreur;
      } finally {
        tenant.release();
      }
    };

    // Ordre des verrous (annulation.ts) : l'abonnement avant les contrats de maintenance, comme le rattachement, le détachement et
    // le site renseigné après coup, qui prennent l'abonnement puis le contrat de maintenance. Bloquée sur le contrat de maintenance
    // rattaché, l'annulation tient donc déjà l'abonnement (NOWAIT refusé, 55P03). Lecture écartée : contrat de maintenance pris
    // avant l'abonnement, qui ouvrirait un interblocage avec ces parcours.
    test('verrous de l’annulation en cascade : l’abonnement est pris avant le contrat de maintenance rattaché (aucun interblocage avec le rattachement)', async () => {
      const devis = await devisSigne({ abonnement: abonnementM() });
      const contrat = await converti(devis.id, 'ABONNEMENT');
      const maintenance = await creerMaintenance(`TEST verrous K-5a-2 ${b.suffixe()}`);
      await rattacher(contrat.id, maintenance.id);
      const pendant = () => annuler(devis.id, 'TEST annulation sous verrou');
      pendant.abonnementId = contrat.id;
      const { reponse, abonnementVerrouille } = await tenirLeVerrouPendant(maintenance.id, async () => {}, pendant);
      assert.equal(abonnementVerrouille, true, 'l’abonnement est verrouillé avant le contrat de maintenance');
      assert.deepEqual([reponse.status, reponse.body.error], [409, REFUS.annulationRattache(maintenance.titre)], 'contrat de maintenance étranger actif : refus');
      assert.equal(await statutEnBase('ContratRecurrent', contrat.id), 'ACTIF');
    });

    // Le statut du contrat de maintenance rattaché est relu sous son verrou : une clôture validée pendant que l'annulation attend
    // ce verrou est celle qui décide (l'annulation passe) et celle que l'« avant » du journal de l'abonnement enregistre. Lecture
    // écartée : décision et journal sur le statut lu avant le verrou (refus « rattaché » sur un contrat déjà clôturé).
    test('annulation en cascade : le statut du contrat de maintenance rattaché, clôturé pendant l’attente de son verrou, est relu sous ce verrou (décision et « avant » du journal)', async () => {
      const devis = await devisSigne({ abonnement: abonnementM() });
      const contrat = await converti(devis.id, 'ABONNEMENT');
      const maintenance = await creerMaintenance(`TEST relecture K-5a-2 ${b.suffixe()}`);
      await rattacher(contrat.id, maintenance.id);
      const pendant = () => annuler(devis.id, 'TEST annulation après clôture concurrente');
      pendant.abonnementId = contrat.id;
      // Clôture concurrente, écrite en SQL direct par la connexion qui tient le verrou (la route de clôture ne prend que ce verrou).
      const { reponse } = await tenirLeVerrouPendant(maintenance.id, (tenant) => tenant.query('UPDATE "ContratMaintenance" SET "statut" = \'TERMINE\' WHERE "id" = $1', [maintenance.id]), pendant);
      assert.equal(reponse.status, 200, JSON.stringify(reponse.body));
      assert.equal(reponse.body.abonnementAnnule, contrat.id);
      const entree = (await journalContrat(contrat.id)).at(-1);
      assert.deepEqual([entree.action, entree.avant.contratMaintenance.statut], ['ANNULATION', 'TERMINE'], 'avant : statut relu sous le verrou');
    });
  });
}

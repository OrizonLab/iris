import { test } from 'node:test';
import assert from 'node:assert/strict';
// Ce module se charge sous tsx --test : il n'importe pas roles.ts, qui charge api.ts et lit
// import.meta.env, introuvable ici, mais lib/droits.ts (V-N6). Son import seul le prouve.
import { ACTIONS_JOURNAL, CHAMPS_JOURNAL, lisible } from '../src/lib/journalAdministration.ts';

// Lot 6b-2, « Journal d'administration » (cadrage du lot 6b, version 8 ; C-N1 de #410, N3) : le réglage
// du mode d'envoi des documents se lit en clair, « Mode d’envoi des documents », et ses valeurs
// « Microsoft 365 » et « Messagerie seule », jamais leurs codes. CHAMPS_JOURNAL et lisible() sortent de
// JournalAdministration.tsx sans changer pour les autres champs.

test('le mode d’envoi des documents se lit en clair dans le journal d’administration', () => {
  assert.equal(CHAMPS_JOURNAL.modeEnvoi, 'Mode d’envoi des documents');
  assert.equal(lisible('MICROSOFT_365', 'modeEnvoi'), 'Microsoft 365');
  assert.equal(lisible('MESSAGERIE', 'modeEnvoi'), 'Messagerie seule');
  // Le champ est celui de la ligne du serveur (administration/routes.ts, valeurs { modeEnvoi }) : le
  // planning garde son propre libellé.
  assert.equal(CHAMPS_JOURNAL.planningActif, 'Planning');
});

test('les autres champs du journal se lisent en clair, le type de compte sous son libellé unique (#203)', () => {
  assert.equal(lisible('ADMIN', 'role'), 'Administrateur');
  assert.equal(lisible('SUPERADMIN', 'role'), 'Super administrateur');
  assert.equal(lisible(true, 'planningActif'), 'oui');
  assert.equal(lisible(false, 'planningActif'), 'non');
  assert.equal(lisible(null, 'joursSansSaisie'), '—');
  assert.equal(lisible('', 'nom'), '—');
  assert.equal(lisible(17, 'joursSansSaisie'), '17');
  assert.equal(lisible([], 'permissions'), 'aucune');
  assert.equal(lisible(['clients:read', 'devis:write'], 'permissions'), 'clients:read, devis:write');
  assert.equal(lisible({ a: 1 }, 'detail'), '{"a":1}');
  // Le libellé du mode ne vaut que pour son champ : ailleurs, « MESSAGERIE » reste la valeur reçue.
  assert.equal(lisible('MESSAGERIE', 'nom'), 'MESSAGERIE');
  assert.equal(lisible('MICROSOFT_365'), 'MICROSOFT_365');
  assert.equal(CHAMPS_JOURNAL.role, 'Type de compte');
  // Lot K-6a : l'ajout d'un financeur journalise sa fiche client (financeurs.ts, apres.client) et son activation.
  assert.equal(CHAMPS_JOURNAL.client, 'Fiche client');
  assert.equal(CHAMPS_JOURNAL.actif, 'Actif');
  assert.equal(CHAMPS_JOURNAL.joursSansSaisie, 'Jours sans saisie');
  assert.equal(CHAMPS_JOURNAL.prixVenteHt, 'Prix de vente HT à l’heure, hors contrat');
});

// PR A4 du lot « anomalies d'écran », #206 ; N4 du contrôle de #491 (A3). Choix par défaut, à confirmer : depuis que
// roleLabel rend '' pour un rôle absent ou inconnu (menu et « Connecté en tant que » n'affichent rien), le journal
// d'administration garde sa propre lecture, celle de son commentaire : un code connu sous son libellé, un code inconnu tel
// quel, une valeur vide « — », comme toute valeur vide du journal.
test('au journal, le type de compte se lit sous son libellé ; un code inconnu reste tel quel, et un type vide s’affiche « — » (#206)', () => {
  // Code connu : son libellé, et non son code.
  assert.equal(lisible('CONDUCTEUR_TRAVAUX', 'role'), 'Conducteur de travaux');
  assert.equal(lisible('TECHNICIEN', 'role'), 'Technicien');
  // Code inconnu : tel quel. Lectures écartées : '' (une cellule vide, roleLabel seul) et « Conducteur » (ancien repli).
  for (const code of ['INCONNU', 'superadmin', 'Administrateur', 'constructor', 'toString']) {
    assert.equal(lisible(code, 'role'), code, code);
  }
  // Type vide ou absent : « — ». Lectures écartées : '' (cellule vide) et « Conducteur » (ancien repli).
  for (const vide of ['', null, undefined]) {
    assert.equal(lisible(vide, 'role'), '—', JSON.stringify(vide) ?? 'undefined');
  }
  // Même tiret que les autres champs vides : une seule convention dans le journal.
  assert.equal(lisible('', 'role'), lisible('', 'nom'));
});

// Lot « Assistante technique », PR AT-2b (cadrage AT-2, v4, C3 : « Libellé du journal : « Rentabilité : assistantes
// techniques », sur le modèle de journalAdministration.ts:25 ») : le quatrième destinataire de la rentabilité se lit en clair,
// à côté des trois autres, et sa valeur en oui ou non.
test('le réglage de rentabilité des assistantes techniques se lit en clair dans le journal d’administration, comme les trois autres destinataires (AT-2b)', () => {
  assert.equal(CHAMPS_JOURNAL.rentabiliteAssistantesTechniques, 'Rentabilité : assistantes techniques');
  assert.deepEqual([CHAMPS_JOURNAL.rentabiliteConducteur, CHAMPS_JOURNAL.rentabiliteHierarchie, CHAMPS_JOURNAL.rentabiliteDirecteurs],
    ['Rentabilité : conducteur', 'Rentabilité : hiérarchie', 'Rentabilité : directeurs']);
  assert.equal(lisible(true, 'rentabiliteAssistantesTechniques'), 'oui');
  assert.equal(lisible(false, 'rentabiliteAssistantesTechniques'), 'non');
});

// Correctif « sécurité de la connexion », #264 : les deux entrées que la connexion Microsoft écrit au nom du compte
// se lisent en clair, et le changement d'adresse montre son champ sous « Adresse e-mail », l'adresse telle quelle.
// Les libellés des actions sortent de JournalAdministration.tsx sans changer pour les autres actions.
test('les entrées de la connexion Microsoft (#264) se lisent en clair au journal d’administration', () => {
  assert.equal(ACTIONS_JOURNAL.LIAISON_MICROSOFT, 'Liaison Microsoft enregistrée');
  assert.equal(ACTIONS_JOURNAL.ADRESSE_MICROSOFT_CHANGEE, 'Changement d’adresse Microsoft détecté');
  // Arrêté des commissions (I-2b-1) : libellé français, et non le code ARRETE.
  assert.equal(ACTIONS_JOURNAL.ARRETE, 'Arrêté des commissions');
  assert.equal(CHAMPS_JOURNAL.email, 'Adresse e-mail');
  assert.equal(lisible('prenom.nom@exemple.test', 'email'), 'prenom.nom@exemple.test');
  assert.equal(ACTIONS_JOURNAL.DESACTIVATION, 'Désactivation');
  assert.equal(ACTIONS_JOURNAL.RATTACHEMENT_MAIN_OEUVRE, 'Main d’œuvre rattachée');
});

// Correctif des montants des contrats récurrents (règle des montants de Nelson du 05-12-2026 : « Les trois taux de remise sont
// des réglages de la société, vides par défaut ») ; cadrage du correctif, § Journaux (C8) : « libellés des trois réglages dans
// CHAMPS_JOURNAL ». Chaque taux se lit sous le libellé de son champ de l'administration (ReglageContratsRecurrents.tsx), jamais
// sous son nom technique ; un taux vide se lit « — ». Le mot « escompte » est proscrit (N1 du cadrage). Écarte : un libellé
// manquant (le journal afficherait « tauxRemiseAnnuelle »), deux réglages sous le même libellé, un taux vide affiché « null ».
test('les trois remises pour paiement d’avance se lisent en clair au journal d’administration, sous les libellés de leurs champs', () => {
  assert.deepEqual(
    [CHAMPS_JOURNAL.tauxRemiseTrimestrielle, CHAMPS_JOURNAL.tauxRemiseSemestrielle, CHAMPS_JOURNAL.tauxRemiseAnnuelle],
    ['Remise pour paiement d’avance : trimestrielle (%)', 'Remise pour paiement d’avance : semestrielle (%)', 'Remise pour paiement d’avance : annuelle (%)'],
  );
  for (const champ of ['tauxRemiseTrimestrielle', 'tauxRemiseSemestrielle', 'tauxRemiseAnnuelle']) {
    assert.doesNotMatch(CHAMPS_JOURNAL[champ], /escompte/i, champ);
    assert.equal(lisible(null, champ), '—', `${champ} vide`);
  }
  assert.equal(lisible(10, 'tauxRemiseAnnuelle'), '10');
});

// Lot K-4a (cadrage K-4, périmètre 1 : le taux d'augmentation annuelle des abonnements, réglé dans les paramètres avec les
// remises, mêmes droits, journalisé PARAMETRES ; NK-16, réponse de Nelson du 13-12-2026) : son changement se lit au journal
// d'administration sous le libellé de son champ (ReglageAugmentationAbonnements.tsx, « Augmentation annuelle des abonnements
// (%) »), jamais sous son nom technique. Écarte : un libellé manquant (le journal afficherait « tauxAugmentationAbonnements ») ;
// le libellé d'une remise ; un taux nul lu comme vide (« — » : 0 veut dire aucune augmentation, pas une valeur absente).
test('le taux d’augmentation annuelle des abonnements se lit en clair au journal d’administration, sous le libellé de son champ', () => {
  assert.equal(CHAMPS_JOURNAL.tauxAugmentationAbonnements, 'Augmentation annuelle des abonnements (%)');
  assert.doesNotMatch(CHAMPS_JOURNAL.tauxAugmentationAbonnements, /remise|escompte/i);
  assert.deepEqual(Object.keys(CHAMPS_JOURNAL).filter((champ) => CHAMPS_JOURNAL[champ] === CHAMPS_JOURNAL.tauxAugmentationAbonnements), ['tauxAugmentationAbonnements'], 'libellé propre à ce champ');
  assert.equal(lisible(0, 'tauxAugmentationAbonnements'), '0');
  assert.equal(lisible(null, 'tauxAugmentationAbonnements'), '—');
});

// Lot FE-1a, identité fiscale de la société (cadrage FE-1, version 2, « FE-1a », « Écrans » : « Libellés du journal : libellés
// français des champs de la société dans CHAMPS_JOURNAL ») et choix par défaut 4, à confirmer : l'IBAN et le BIC se lisent en
// clair au journal d'administration. test:unit tourne sous TZ=Pacific/Gambier (UTC−9) : la date seule n'y recule pas d'un jour.
test('les champs de la société se lisent sous leur libellé français au journal, identité fiscale comprise (FE-1a)', () => {
  assert.deepEqual(
    ['siren', 'categorieEntreprise', 'dateObligation', 'optionDebits', 'adresseReceptionStatuts', 'adresseReceptionFactures', 'iban', 'bic', 'moyenPaiementAttendu'].map((champ) => CHAMPS_JOURNAL[champ]),
    ['SIREN', 'Catégorie d’entreprise', 'Date d’obligation d’émission électronique', 'Option pour les débits', 'Adresse de réception des statuts (BT-34)', 'Adresse de réception des factures', 'IBAN', 'BIC', 'Moyen de paiement attendu'],
  );
  // Chaque champ que PUT /api/company peut journaliser a un libellé, distinct de sa clé.
  // Lot FE-2a-1 : la société journalise `codePays` au lieu de `pays` (retiré).
  const champsSociete = ['raisonSociale', 'nomCommercial', 'siret', 'tvaIntra', 'adresse', 'codePostal', 'ville', 'codePays', 'telephone', 'email', 'siteWeb', 'logoUrl',
    'prefixeFacture', 'prefixeAvoir', 'piedFacture', 'couleurPrimaire', 'couleurSecondaire', 'fuseauHoraire'];
  for (const champ of champsSociete) assert.ok(CHAMPS_JOURNAL[champ] && CHAMPS_JOURNAL[champ] !== champ, champ);
  assert.equal(CHAMPS_JOURNAL.siret, 'SIRET');
  assert.equal(CHAMPS_JOURNAL.tvaIntra, 'TVA intracommunautaire');
});

test('au journal, la catégorie et le moyen de paiement se lisent par leur libellé, la date en JJ-MM-AAAA, l’IBAN en clair (FE-1a)', () => {
  assert.equal(lisible('MICRO', 'categorieEntreprise'), 'Micro-entreprise');
  assert.equal(lisible('ETI', 'categorieEntreprise'), 'Entreprise de taille intermédiaire (ETI)');
  assert.equal(lisible('PRELEVEMENT', 'moyenPaiementAttendu'), 'Prélèvement');
  // Date seule journalisée en ISO (changementsJournal) : lectures écartées 04-09-2027 (relue au fuseau) et 09-05-2027.
  assert.equal(lisible('2027-09-05T00:00:00.000Z', 'dateObligation'), '05-09-2027');
  assert.deepEqual([lisible(true, 'optionDebits'), lisible(false, 'optionDebits'), lisible(null, 'optionDebits')], ['oui', 'non', '—']);
  assert.equal(lisible('FR7630006000011234567890189', 'iban'), 'FR7630006000011234567890189');
  assert.equal(lisible('AGRIFRPP882', 'bic'), 'AGRIFRPP882');
  assert.equal(lisible(null, 'siren'), '—');
  // Hors de son champ, un code reste tel quel.
  assert.equal(lisible('PME', 'nom'), 'PME');
});

// Lot FE-2a-1 (contrat de FE-2a-1, « Écrans », « Journal d'administration ») : « CHAMPS_JOURNAL.codePays = 'Pays' ; lisible passe
// par libellePays et affiche « Pays inconnu » hors liste ; un changement FR → BE se lit « Pays : France → Belgique ». Le libellé
// de pays reste (entrées anciennes) ». Écarte : le code brut au journal (FR, BE) ; un code hors liste affiché tel quel ; la clé
// `pays` des entrées écrites avant le lot devenue illisible ; un libellé de pays appliqué hors du champ codePays.
test('au journal, le code pays de la société se lit « Pays » et par le libellé de son pays, « Pays inconnu » hors liste ; le libellé des entrées d’avant le lot reste (FE-2a-1)', () => {
  assert.equal(CHAMPS_JOURNAL.codePays, 'Pays');
  assert.equal(CHAMPS_JOURNAL.pays, 'Pays', 'entrées écrites avant le lot');
  assert.deepEqual([lisible('FR', 'codePays'), lisible('BE', 'codePays'), lisible('CI', 'codePays'), lisible('RE', 'codePays')], ['France', 'Belgique', 'Côte d’Ivoire', 'La Réunion']);
  for (const code of ['ZZ', 'fr', 'FRA', 'EU']) assert.equal(lisible(code, 'codePays'), 'Pays inconnu', code);
  // Une valeur vide reste « — », comme toute valeur vide du journal.
  assert.deepEqual([lisible(null, 'codePays'), lisible('', 'codePays')], ['—', '—']);
  // Ancienne entrée : le libellé en texte, tel quel ; hors du champ, un code reste tel quel.
  assert.equal(lisible('Belgique', 'pays'), 'Belgique');
  assert.equal(lisible('BE', 'pays'), 'BE');
  assert.equal(lisible('BE', 'nom'), 'BE');
  // « Pays : France → Belgique » : libellé du champ, valeur avant, valeur après.
  assert.equal(`${CHAMPS_JOURNAL.codePays} : ${lisible('FR', 'codePays')} → ${lisible('BE', 'codePays')}`, 'Pays : France → Belgique');
});

// Lot K-1b-3 (cadrage K-1b-3 v2, § 3.7 et § 8.1 ; choix C13, choix par défaut, à confirmer ; E14 : le journal d'administration
// affichait la clé brute d'un champ sans libellé) : le paramètre `mentionRegularisation`, journalisé sous PARAMETRES depuis
// K-1b-1, se lit « Mention de régularisation de fin d’année », et sa valeur reste le texte saisi, repère compris. Lecture écartée :
// la clé brute « mentionRegularisation ».
test('le texte de la mention de régularisation se lit en clair dans le journal d’administration, sa valeur telle que saisie', () => {
  assert.equal(CHAMPS_JOURNAL.mentionRegularisation, 'Mention de régularisation de fin d’année');
  assert.equal(lisible('Régularisation de fin d’année (prix annuel : {prix annuel} HT)', 'mentionRegularisation'), 'Régularisation de fin d’année (prix annuel : {prix annuel} HT)');
});

// Lot « Date de clôture de l'exercice » (cadrage v3, § 3, « À l'écran du journal » ; C4 du contrôle de cohérence ; § 10 : « Le
// journal montre « Début de l'exercice » et « Clôture de l'exercice » en JJ-MM-AAAA ») : les champs `exerciceDebut`,
// `exerciceCloture` et `exerciceFinFevrier`, journalisés sous le type SOCIETE, se lisent « Début de l’exercice », « Clôture de
// l’exercice » et « Clôture en fin février » ; les dates, journalisées à minuit UTC, en JJ-MM-AAAA ; la règle de février en
// « Dernier jour de février » ou « 28 février ». Sous TZ=Pacific/Gambier (UTC−9), une date relue au fuseau du poste reculerait
// d'un jour (01-01-2027 → 31-12-2026). Lectures écartées : les clés techniques, la date ISO brute, « oui » ou « non » pour la règle
// de février, et le libellé de février appliqué à un autre booléen.
test('au journal, les dates de l’exercice se lisent en JJ-MM-AAAA et sa règle de fin février en clair, sous leurs libellés français', () => {
  assert.deepEqual(
    ['exerciceDebut', 'exerciceCloture', 'exerciceFinFevrier'].map((champ) => CHAMPS_JOURNAL[champ]),
    ['Début de l’exercice', 'Clôture de l’exercice', 'Clôture en fin février'],
  );
  assert.equal(lisible('2027-01-01T00:00:00.000Z', 'exerciceDebut'), '01-01-2027');
  assert.equal(lisible('2026-07-13T00:00:00.000Z', 'exerciceDebut'), '13-07-2026');
  assert.equal(lisible('2027-12-31T00:00:00.000Z', 'exerciceCloture'), '31-12-2027');
  assert.equal(lisible('2028-02-29T00:00:00.000Z', 'exerciceCloture'), '29-02-2028');
  assert.deepEqual([lisible(true, 'exerciceFinFevrier'), lisible(false, 'exerciceFinFevrier'), lisible(null, 'exerciceFinFevrier')], ['Dernier jour de février', '28 février', '—']);
  assert.deepEqual([lisible(null, 'exerciceDebut'), lisible(null, 'exerciceCloture')], ['—', '—']);
  // Les autres booléens gardent « oui » ou « non ».
  assert.deepEqual([lisible(true, 'optionDebits'), lisible(false, 'planningActif')], ['oui', 'non']);
  for (const libelle of ['Début de l’exercice', 'Clôture de l’exercice', 'Clôture en fin février']) assert.ok(!libelle.includes('\''), libelle);
});

// Lot FE-2b-2 (cadrage FE-2b-2 v2, § 2.5 et § 8.1, D9 ; #862, N5 ; contrat commun du lot, § 1) : les champs d'un cas de TVA
// à 0 % et d'un code d'unité, journalisés sous le type PARAMETRES depuis FE-2b-1, se lisent en clair : « Libellé », « Catégorie
// de TVA », « Code VATEX », « Motif d’exonération », « Mention imprimée », « Code d’unité » ; `unite` et `actif` gardent leurs
// libellés communs. La catégorie se lit « libellé (code) », comme à l'écran, jamais par son code seul. Chaque champ que le
// serveur journalise (CHAMPS_CAS et `actif`, CHAMPS_CORRESPONDANCE) a son libellé : un champ ajouté d'un seul côté fait
// échouer ce test. Lectures écartées : la clé brute (« tvaCategorie »), le code seul (« AE »), le libellé de catégorie appliqué
// à un autre champ (« Code VATEX : VATEX-EU-AE (VATEX-EU-AE) »).
test('au journal, les champs d’un cas de TVA à 0 % et d’un code d’unité se lisent en clair, la catégorie « libellé (code) »', async () => {
  const { CHAMPS_CAS, CHAMPS_CORRESPONDANCE } = await import('../../server/src/domaines/tvaZeroUnites/metier.ts');
  assert.deepEqual(
    ['libelle', 'tvaCategorie', 'tvaMotifCode', 'tvaMotifTexte', 'tvaMention', 'actif', 'unite', 'uniteCode'].map((champ) => CHAMPS_JOURNAL[champ]),
    ['Libellé', 'Catégorie de TVA', 'Code VATEX', 'Motif d’exonération', 'Mention imprimée', 'Actif', 'Unité', 'Code d’unité'],
  );
  for (const champ of [...CHAMPS_CAS, 'actif', ...CHAMPS_CORRESPONDANCE]) assert.ok(CHAMPS_JOURNAL[champ], champ);
  assert.deepEqual(
    ['E', 'AE', 'K', 'G', 'O', 'Z'].map((code) => lisible(code, 'tvaCategorie')),
    ['Exonération (E)', 'Autoliquidation (AE)', 'Livraison intracommunautaire (K)', 'Export (G)', 'Hors champ (O)', 'Taux zéro (Z)'],
  );
  assert.deepEqual([lisible(null, 'tvaCategorie'), lisible('', 'tvaCategorie')], ['—', '—']);
  // Les autres champs du cas gardent leur valeur telle quelle ; le motif nul se lit « — ».
  assert.equal(lisible('VATEX-EU-AE', 'tvaMotifCode'), 'VATEX-EU-AE');
  assert.equal(lisible('AE', 'libelle'), 'AE');
  assert.deepEqual([lisible(null, 'tvaMotifCode'), lisible(null, 'tvaMotifTexte')], ['—', '—']);
  assert.deepEqual([lisible('HUR', 'uniteCode'), lisible('heure', 'unite'), lisible(false, 'actif')], ['HUR', 'heure', 'non']);
  // « Catégorie de TVA : Autoliquidation (AE) → Exonération (E) » : libellé du champ, valeur avant, valeur après.
  assert.equal(`${CHAMPS_JOURNAL.tvaCategorie} : ${lisible('AE', 'tvaCategorie')} → ${lisible('E', 'tvaCategorie')}`, 'Catégorie de TVA : Autoliquidation (AE) → Exonération (E)');
  for (const champ of ['tvaMotifTexte', 'uniteCode']) assert.ok(!CHAMPS_JOURNAL[champ].includes('\''), champ);
});

// Lot FE-2c-1 (cadrage FE-2c v2, § 2.5 ; MC-8, choix par défaut, à confirmer) : la création, la publication et l'activation
// d'une version des mentions légales s'écrivent au journal des paramètres (type PARAMETRES) ; chaque champ que le serveur y
// écrit (après d'une CREATION : version et cinq textes ; d'une PUBLICATION : actif et publieeLe) se lit sous un libellé
// français, l'indemnité sous celui de l'écran ; le jour de première publication, écrit AAAA-MM-JJ (jour civil de la société),
// se lit en JJ-MM-AAAA sans conversion : sous TZ=Pacific/Gambier (UTC−9), une date relue au fuseau du poste reculerait d'un
// jour (13-12-2026 → 12-12-2026). Lectures écartées : la clé brute (« indemniteForfaitaire », « publieeLe »), la date ISO brute.
test('au journal, les champs d’une version des mentions légales se lisent sous leur libellé, le jour de publication en JJ-MM-AAAA', () => {
  assert.deepEqual(
    ['version', 'mentions', 'cgv', 'penalites', 'escompte', 'indemniteForfaitaire', 'actif', 'publieeLe'].map((champ) => CHAMPS_JOURNAL[champ]),
    ['Version', 'Mentions légales', 'CGV', 'Pénalités', 'Conditions d’escompte', 'Indemnité forfaitaire pour frais de recouvrement', 'Actif', 'Publiée le'],
  );
  assert.deepEqual(['CREATION', 'PUBLICATION', 'ACTIVATION'].map((action) => ACTIONS_JOURNAL[action]), ['Création', 'Publication', 'Activation']);
  assert.equal(lisible('2026-12-13', 'publieeLe'), '13-12-2026');
  assert.equal(lisible('2027-01-01', 'publieeLe'), '01-01-2027');
  assert.deepEqual([lisible(null, 'publieeLe'), lisible('', 'publieeLe')], ['—', '—']);
  const texte = 'TEST Texte de l’indemnité forfaitaire, saisi par la société.';
  assert.equal(lisible(texte, 'indemniteForfaitaire'), texte);
  assert.deepEqual([lisible(true, 'actif'), lisible(false, 'actif')], ['oui', 'non']);
  for (const champ of ['escompte', 'indemniteForfaitaire']) assert.ok(!CHAMPS_JOURNAL[champ].includes('\''), champ);
});

// Lot FE-2d-3b (FE-2 Q1 A de Nelson du 06-12-2026 : réglage de la société « désactivé par défaut, journalisé ») : le changement du
// contrôle de la facture électronique avant le numéro, journalisé par PUT /api/company sous le type SOCIETE, se lit sous son
// libellé français et ses valeurs en oui ou non. Lectures écartées : la clé technique affichée faute de libellé ; « true » ou
// « false » affichés tels quels.
test('le réglage du contrôle de la facture électronique avant le numéro se lit en clair au journal d’administration (FE-2d-3b)', () => {
  assert.equal(CHAMPS_JOURNAL.controleFactureElectronique, 'Contrôle de la facture électronique avant le numéro');
  assert.equal(lisible(true, 'controleFactureElectronique'), 'oui');
  assert.equal(lisible(false, 'controleFactureElectronique'), 'non');
});

// Lot « Régime de TVA de la société » (réponse de Nelson du 13-12-2026 à FE-1 Q2, « A » ; cadrage, « Écran » : « libellé du champ
// et des valeurs au journal d'administration (client/src/lib/journalAdministration.ts) » ; critère « journalisé (avant : vide,
// après : Franchise en base) »). Le changement, journalisé par PUT /api/company sous le type SOCIETE, se lit « Régime de TVA » et
// par le libellé de chaque code. Lectures écartées : la clé technique « regimeTva » affichée faute de libellé ; un code affiché
// brut ; une valeur vide affichée « Non renseigné » au lieu du tiret du journal ; un code d'un autre champ traduit comme un régime.
test('au journal, le régime de TVA se lit « Régime de TVA » et par le libellé de son code, « — » quand il est vide', () => {
  assert.equal(CHAMPS_JOURNAL.regimeTva, 'Régime de TVA');
  assert.deepEqual(
    ['REEL_NORMAL_MENSUEL', 'REEL_NORMAL_TRIMESTRIEL', 'FRANCHISE_EN_BASE'].map((code) => lisible(code, 'regimeTva')),
    ['Réel normal mensuel', 'Réel normal trimestriel', 'Franchise en base'],
  );
  for (const vide of [null, undefined, '']) assert.equal(lisible(vide, 'regimeTva'), '—', JSON.stringify(vide));
  assert.equal(`${CHAMPS_JOURNAL.regimeTva} : ${lisible(null, 'regimeTva')} → ${lisible('FRANCHISE_EN_BASE', 'regimeTva')}`, 'Régime de TVA : — → Franchise en base');
  // Un code inconnu reste tel quel ; hors de son champ, un code de régime n'est pas traduit.
  assert.equal(lisible('MINI_REEL', 'regimeTva'), 'MINI_REEL');
  assert.equal(lisible('REEL_NORMAL_MENSUEL', 'nom'), 'REEL_NORMAL_MENSUEL');
});

// Lot « Couleurs paramétrables de l'interface » (cadrage v2 du 18-12-2026, périmètre 2 : « Libellés de CHAMPS_JOURNAL
// (client/src/lib/journalAdministration.ts), distincts deux à deux » ; « Une valeur vide s'affiche « couleur d'Iris » pour les
// trois champs nouveaux » ; apostrophe typographique, comme les libellés récents du journal). La couleur dite « principale » de
// la page Société est celle des documents PDF (documents/gabarit.ts) ; la secondaire n'est lue par aucun traitement. Lectures
// écartées : deux champs sous le même libellé (« Couleur principale » pour la couleur des PDF et celle de l'interface) ; la clé
// technique affichée faute de libellé ; un réglage vide affiché « — » (le lecteur croirait la couleur retirée, alors qu'elle
// revient à celle d'Iris) ; « couleur d'Iris » étendu aux couleurs des documents, qui ont toujours une valeur.
test('au journal, les cinq couleurs de la société se lisent sous des libellés distincts deux à deux ; une couleur de l’interface vide se lit « couleur d’Iris »', () => {
  const libelles = {
    couleurPrimaire: 'Couleur des documents PDF',
    couleurSecondaire: 'Couleur secondaire (inutilisée)',
    couleurInterfaceFoncee: 'Couleur foncée de l’interface',
    couleurInterfacePrincipale: 'Couleur principale de l’interface',
    couleurInterfaceAccent: 'Couleur d’accent de l’interface',
  };
  for (const [champ, libelle] of Object.entries(libelles)) {
    assert.equal(CHAMPS_JOURNAL[champ], libelle, champ);
    assert.ok(!libelle.includes('\''), `apostrophe typographique : ${libelle}`);
  }
  assert.equal(new Set(Object.keys(libelles).map((champ) => CHAMPS_JOURNAL[champ])).size, 5, 'cinq libellés distincts');
  // Aucun autre champ du journal ne porte l'un de ces libellés.
  for (const [champ, libelle] of Object.entries(CHAMPS_JOURNAL)) {
    if (!Object.hasOwn(libelles, champ)) assert.ok(!Object.values(libelles).includes(libelle), `${champ} : ${libelle}`);
  }
  for (const champ of ['couleurInterfaceFoncee', 'couleurInterfacePrincipale', 'couleurInterfaceAccent']) {
    for (const vide of [null, undefined, '']) assert.equal(lisible(vide, champ), 'couleur d’Iris', `${champ} ${JSON.stringify(vide) ?? 'undefined'}`);
    // Une couleur réglée se lit telle quelle.
    assert.equal(lisible('#047857', champ), '#047857', champ);
  }
  // « Couleur d’accent de l’interface : couleur d’Iris → #047857 » : libellé du champ, valeur avant, valeur après.
  assert.equal(`${CHAMPS_JOURNAL.couleurInterfaceAccent} : ${lisible(null, 'couleurInterfaceAccent')} → ${lisible('#047857', 'couleurInterfaceAccent')}`,
    'Couleur d’accent de l’interface : couleur d’Iris → #047857');
  // Les couleurs des documents et tout autre champ gardent le tiret des valeurs vides.
  for (const champ of ['couleurPrimaire', 'couleurSecondaire', 'nom', undefined]) assert.equal(lisible(null, champ), '—', String(champ));
  assert.equal(lisible('#1e3a8a', 'couleurPrimaire'), '#1e3a8a');
});

// Lot C-b des durées de conservation (cadrage, point 9, B5 : journal GEL_CONSERVATION, actions CREATION et LEVEE, motif dans
// « apres » et « avant ») ; réponse de Claude Code du 19-12-2026 : « avant.poseLe est l'instant ISO ; l'écran du journal l'affiche
// « JJ-MM-AAAA » au fuseau de la société (champ « Posé le »), et l'action LEVEE se lit « Levée » ». Instant à cheval sur minuit :
// 19-12-2026 à 23 h 30 UTC est le 20-12-2026 à Paris et le 19-12-2026 en Martinique ; ces tests tournent sous
// TZ=Pacific/Gambier (UTC − 9), où ce serait le 19-12-2026 à 14 h 30. Lectures écartées : l'instant ISO affiché tel quel ; la date
// UTC ou celle du navigateur ; AAAA-MM-JJ ou JJ/MM/AAAA ; l'heure ajoutée ; le code LEVEE ou celui des champs affichés ; tout
// texte d'allure ISO formaté comme une date (le motif reste tel que saisi).
test('au journal, un gel en cas de litige se lit en clair : action « Levée », champs « Client (identifiant) », « Motif » et « Posé le », la date de pose en JJ-MM-AAAA au fuseau de la société', () => {
  assert.equal(ACTIONS_JOURNAL.LEVEE, 'Levée');
  assert.equal(ACTIONS_JOURNAL.CREATION, 'Création');
  assert.deepEqual([CHAMPS_JOURNAL.clientId, CHAMPS_JOURNAL.motif, CHAMPS_JOURNAL.poseLe], ['Client (identifiant)', 'Motif', 'Posé le']);
  assert.equal(lisible('2026-12-19T23:30:00.000Z', 'poseLe', 'Europe/Paris'), '20-12-2026');
  assert.equal(lisible('2026-12-19T23:30:00.000Z', 'poseLe', 'America/Martinique'), '19-12-2026');
  assert.equal(lisible('2027-01-01T02:00:00.000Z', 'poseLe', 'America/Martinique'), '31-12-2026');
  assert.equal(lisible('2027-01-01T02:00:00.000Z', 'poseLe', 'Europe/Paris'), '01-01-2027');
  assert.equal(lisible('2026-12-19T23:30:00.000Z', 'motif', 'Europe/Paris'), '2026-12-19T23:30:00.000Z', 'un motif d’allure ISO reste tel que saisi');
  assert.equal(lisible('TEST Litige sur la facture de mars', 'motif', 'Europe/Paris'), 'TEST Litige sur la facture de mars');
  for (const texte of [ACTIONS_JOURNAL.LEVEE, CHAMPS_JOURNAL.clientId, CHAMPS_JOURNAL.motif, CHAMPS_JOURNAL.poseLe]) assert.ok(!texte.includes('\''), texte);
});

// Lot (k), sous-lot K-2b (PR #984, « Journal d'administration » : « la clé `facturationAutomatiqueDepuis` s'affiche « Facturation
// automatique depuis », en JJ-MM-AAAA, « désactivée » quand elle est vide » ; N1 du contrôle avant fusion de #981). Le réglage,
// journalisé par PUT /api/parametres sous le type PARAMETRES, porte le jour d'activation en ISO à minuit UTC
// (« 2026-12-22T00:00:00.000Z », réponse (e) de Claude Code du 22-12-2026 sur K-2a), ou null une fois désactivé. Sous
// TZ=Pacific/Gambier (UTC−9), une date relue au fuseau du poste reculerait d'un jour (22-12-2026 → 21-12-2026). Lectures
// écartées : la clé technique affichée faute de libellé ; la date ISO brute ou AAAA-MM-JJ ; le jour de la veille ; un réglage
// vide affiché « — » (le lecteur ne verrait pas que la facturation automatique a été désactivée) ; « désactivée » étendu à
// un autre champ vide.
test('au journal, le réglage de la facturation automatique se lit « Facturation automatique depuis », sa date en JJ-MM-AAAA, « désactivée » quand il est vide (K-2b)', () => {
  assert.equal(CHAMPS_JOURNAL.facturationAutomatiqueDepuis, 'Facturation automatique depuis');
  assert.deepEqual(Object.keys(CHAMPS_JOURNAL).filter((champ) => CHAMPS_JOURNAL[champ] === CHAMPS_JOURNAL.facturationAutomatiqueDepuis), ['facturationAutomatiqueDepuis'], 'libellé propre à ce champ');
  assert.ok(!CHAMPS_JOURNAL.facturationAutomatiqueDepuis.includes('\''), 'pas d’apostrophe droite');
  assert.equal(lisible('2026-12-22T00:00:00.000Z', 'facturationAutomatiqueDepuis'), '22-12-2026');
  assert.equal(lisible('2027-01-01T00:00:00.000Z', 'facturationAutomatiqueDepuis'), '01-01-2027');
  assert.equal(lisible('2026-12-22', 'facturationAutomatiqueDepuis'), '22-12-2026', 'AAAA-MM-JJ de GET /api/parametres');
  for (const vide of [null, undefined, '']) assert.equal(lisible(vide, 'facturationAutomatiqueDepuis'), 'désactivée', JSON.stringify(vide) ?? 'undefined');
  // « Facturation automatique depuis : désactivée → 22-12-2026 » : libellé du champ, valeur avant, valeur après (activation), et
  // l'inverse à la désactivation.
  assert.equal(`${CHAMPS_JOURNAL.facturationAutomatiqueDepuis} : ${lisible(null, 'facturationAutomatiqueDepuis')} → ${lisible('2026-12-22T00:00:00.000Z', 'facturationAutomatiqueDepuis')}`,
    'Facturation automatique depuis : désactivée → 22-12-2026');
  assert.equal(`${CHAMPS_JOURNAL.facturationAutomatiqueDepuis} : ${lisible('2026-12-22T00:00:00.000Z', 'facturationAutomatiqueDepuis')} → ${lisible(null, 'facturationAutomatiqueDepuis')}`,
    'Facturation automatique depuis : 22-12-2026 → désactivée');
  // Les autres champs vides gardent le tiret ; une autre date ISO hors des champs de date reste telle quelle.
  for (const champ of ['anticipationVisitesJours', 'nom', undefined]) assert.equal(lisible(null, champ), '—', String(champ));
  assert.equal(lisible('2026-12-22T00:00:00.000Z', 'motif'), '2026-12-22T00:00:00.000Z');
});

// Lot K-2c (PR #986) : le calendrier de la société, journalisé par PUT /api/parametres (type PARAMETRES, avant et après, listes
// rangées par le serveur), se lit au journal sous « Jours ouvrés » et « Jours fériés retenus », en clair : « du lundi au
// vendredi », « lundi, mercredi et vendredi », « tous les jours » ; jours fériés énumérés dans l'ordre de la liste, « aucun »
// pour une liste vide (et non « — », qui laisserait croire à une valeur absente). Lectures écartées : la clé technique faute de
// libellé ; la liste brute (« 1, 2, 3, 4, 5 » ou les codes « JOUR_DE_L_AN, NOEL ») ; « — » pour une liste vide.
test('au journal, le calendrier de la société se lit « Jours ouvrés » et « Jours fériés retenus », en clair, « aucun » pour une liste vide (K-2c)', () => {
  assert.equal(CHAMPS_JOURNAL.joursOuvres, 'Jours ouvrés');
  assert.equal(CHAMPS_JOURNAL.joursFeries, 'Jours fériés retenus');
  assert.equal(lisible([1, 2, 3, 4, 5], 'joursOuvres'), 'du lundi au vendredi');
  assert.equal(lisible([1, 2, 3, 4, 5, 6, 7], 'joursOuvres'), 'tous les jours');
  assert.equal(lisible([1, 3, 5], 'joursOuvres'), 'lundi, mercredi et vendredi');
  assert.equal(lisible(['JOUR_DE_L_AN', 'NOEL', 'SAINT_ETIENNE'], 'joursFeries'), '1er janvier, 25 décembre et 26 décembre (Alsace-Moselle)');
  assert.equal(lisible([], 'joursFeries'), 'aucun');
  assert.equal(`${CHAMPS_JOURNAL.joursOuvres} : ${lisible([1, 2, 3, 4, 5, 6, 7], 'joursOuvres')} → ${lisible([1, 3, 5], 'joursOuvres')}`, 'Jours ouvrés : tous les jours → lundi, mercredi et vendredi');
  assert.equal(`${CHAMPS_JOURNAL.joursFeries} : ${lisible(['JOUR_DE_L_AN', 'NOEL', 'SAINT_ETIENNE'], 'joursFeries')} → ${lisible([], 'joursFeries')}`, 'Jours fériés retenus : 1er janvier, 25 décembre et 26 décembre (Alsace-Moselle) → aucun');
  // Une autre liste garde sa lecture (témoin).
  assert.equal(lisible([], 'permissions'), 'aucune');
  for (const texte of [CHAMPS_JOURNAL.joursOuvres, CHAMPS_JOURNAL.joursFeries]) assert.ok(!texte.includes('\''), texte);
});

// Lot J-2a (astreintes ; cadrage #1065, réponses de Nelson du 26-12-2026 à Q-J-1, Q-J-2 et Q-J-3). Le module (PUT /api/modules,
// type MODULES), la relève (PUT /api/parametres, type PARAMETRES : jour ISO 1 = lundi … 7 = dimanche, heure HH:MM) et le
// tableau (type ASTREINTE : liste du roulement en noms, technicien d'une astreinte) se lisent au journal sous des libellés
// français : « Liste du roulement : 1. Alice, 2. Bruno → vide ». Lectures écartées : la clé technique faute de libellé ; le
// numéro du jour (« 5 ») au lieu de son nom ; la liste brute sans rang (« Alice, Bruno »), qui ne dit pas l'ordre du roulement ;
// « — » ou « aucune » pour une liste vidée, qui laisserait croire à une valeur absente ; « true » au lieu de « oui ».
test('au journal, le module Astreintes, la relève et le tableau des astreintes se lisent en clair : jour de la relève par son nom, liste du roulement dans l’ordre avec ses rangs, « vide » pour une liste vidée (J-2a)', () => {
  assert.deepEqual(
    ['astreintesActives', 'releveAstreinteJour', 'releveAstreinteHeure', 'roulement', 'technicien'].map((champ) => CHAMPS_JOURNAL[champ]),
    ['Astreintes', 'Relève des astreintes : jour', 'Relève des astreintes : heure', 'Liste du roulement', 'Technicien d’astreinte'],
  );
  for (const champ of ['releveAstreinteJour', 'releveAstreinteHeure', 'roulement', 'technicien']) {
    assert.deepEqual(Object.keys(CHAMPS_JOURNAL).filter((c) => CHAMPS_JOURNAL[c] === CHAMPS_JOURNAL[champ]), [champ], `libellé propre à ${champ}`);
    assert.ok(!CHAMPS_JOURNAL[champ].includes('\''), 'pas d’apostrophe droite');
  }
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((jour) => lisible(jour, 'releveAstreinteJour')), ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']);
  assert.equal(lisible(null, 'releveAstreinteJour'), '—', 'relève effacée');
  assert.equal(lisible('17:45', 'releveAstreinteHeure'), '17:45');
  assert.equal(lisible(['TEST Alice', 'TEST Bruno', 'TEST Chloé'], 'roulement'), '1. TEST Alice, 2. TEST Bruno, 3. TEST Chloé');
  assert.equal(lisible([], 'roulement'), 'vide');
  assert.equal(lisible('TEST Alice', 'technicien'), 'TEST Alice');
  assert.equal(lisible(true, 'astreintesActives'), 'oui');
  assert.equal(lisible(false, 'astreintesActives'), 'non');
  // Lignes telles que l'écran les compose : libellé du champ, valeur avant, valeur après.
  assert.equal(`${CHAMPS_JOURNAL.roulement} : ${lisible([], 'roulement')} → ${lisible(['TEST Bruno', 'TEST Alice'], 'roulement')}`, 'Liste du roulement : vide → 1. TEST Bruno, 2. TEST Alice');
  assert.equal(`${CHAMPS_JOURNAL.releveAstreinteJour} : ${lisible(1, 'releveAstreinteJour')} → ${lisible(5, 'releveAstreinteJour')}`, 'Relève des astreintes : jour : lundi → vendredi');
  assert.equal(`${CHAMPS_JOURNAL.astreintesActives} : ${lisible(false, 'astreintesActives')} → ${lisible(true, 'astreintesActives')}`, 'Astreintes : non → oui');
  // Témoins : un autre champ numérique ou une autre liste gardent leur lecture.
  assert.equal(lisible(5, 'anticipationVisitesJours'), '5');
  assert.equal(lisible([], 'permissions'), 'aucune');
});

// Lot (i), sous-lot I-1a (plans commerciaux versionnés, #1080 ; réponses de Nelson du 27-12-2026, Q-I-1 « versions datées »,
// Q-I-3 « un seul jour de coupure pour la société ») : les entrées des plans (domaine REGLAGES, type REMUNERATION) se lisent
// en clair. Chaque action qu'écrivent les routes des plans a son libellé, et chaque champ de leurs instantanés avant et après
// (plansCommerciaux/routes.ts et metier.ts) a le sien : un champ absent de CHAMPS_JOURNAL garderait son nom technique.
test('au journal, les actions et les champs des plans commerciaux se lisent sous leur libellé, jamais sous leur code (I-1a)', () => {
  assert.deepEqual(
    ['VERSION_PLAN', 'ATTRIBUTION_PLAN', 'RETRAIT_PLAN'].map((action) => ACTIONS_JOURNAL[action]),
    ['Nouvelle version d’un plan commercial', 'Attribution d’un plan commercial', 'Retrait du plan commercial'],
  );
  // Actions communes que les routes des plans écrivent aussi (création, renommage, désactivation, réactivation, suppression).
  for (const action of ['CREATION', 'MODIFICATION', 'DESACTIVATION', 'REACTIVATION', 'SUPPRESSION']) assert.ok(ACTIONS_JOURNAL[action], `action ${action} sans libellé`);
  const champs = [
    'nom', 'actif', 'plan', 'version', 'dateEffet', 'attributionsAVenir', 'baremeStandard', 'baremeReduit', 'objectifCaMensuel', 'primeObjectifCa',
    'objectifMargeMensuel', 'primeObjectifMarge', 'primeSuiviAdministratif', 'commissionFaitGenerateur', 'commissionJourCoupure',
  ];
  for (const champ of champs) {
    assert.ok(Object.hasOwn(CHAMPS_JOURNAL, champ), `champ ${champ} sans libellé`);
    assert.notEqual(CHAMPS_JOURNAL[champ], champ, `champ ${champ} sous son nom technique`);
    assert.ok(!CHAMPS_JOURNAL[champ].includes('\''), `${champ} : pas d’apostrophe droite`);
  }
  // Libellés propres aux champs du plan : le montant de la prime de suivi d'une version ne se confond pas avec le drapeau du
  // suivi administratif d'une prime mensuelle, ni le fait générateur avec le jour de coupure.
  for (const champ of ['primeSuiviAdministratif', 'commissionFaitGenerateur', 'commissionJourCoupure', 'dateEffet', 'attributionsAVenir']) {
    assert.deepEqual(Object.keys(CHAMPS_JOURNAL).filter((c) => CHAMPS_JOURNAL[c] === CHAMPS_JOURNAL[champ]), [champ], `libellé propre à ${champ}`);
  }
  // Valeurs simples : un plan retiré (plan vide) se lit « — », le jour de coupure en chiffres, un réglage vidé « — ».
  assert.equal(lisible(null, 'plan'), '—');
  assert.equal(lisible('TEST Plan Atlantique', 'plan'), 'TEST Plan Atlantique');
  assert.equal(lisible(20, 'commissionJourCoupure'), '20');
  assert.equal(lisible(null, 'commissionJourCoupure'), '—');
  assert.equal(lisible(null, 'commissionFaitGenerateur'), '—');
  assert.equal(lisible(false, 'actif'), 'non');
});

// CLAUDE.md, « Mode de livraison » : « Dates saisies/affichées en JJ-MM-AAAA ». Les routes des plans écrivent la date d'effet
// d'une version ou d'une attribution en AAAA-MM-JJ dans les instantanés avant et après du journal (plansCommerciaux/routes.ts) ;
// l'écran du journal l'affiche par lisible(), comme les autres dates de jour qu'il met en JJ-MM-AAAA (exerciceDebut,
// exerciceCloture, publieeLe, dateObligation, facturationAutomatiqueDepuis).
test('au journal, la date d’effet d’une version ou d’une attribution de plan commercial s’affiche en JJ-MM-AAAA (I-1a)', () => {
  assert.equal(lisible('2027-01-15', 'dateEffet'), '15-01-2027');
  assert.equal(lisible('2027-12-31', 'dateEffet'), '31-12-2027');
  assert.equal(`${CHAMPS_JOURNAL.dateEffet} : ${lisible('2027-01-05', 'dateEffet')} → ${lisible('2027-02-01', 'dateEffet')}`, 'Date d’effet : 05-01-2027 → 01-02-2027');
  // Témoin : une date d'exercice garde sa lecture en JJ-MM-AAAA.
  assert.equal(lisible('2027-01-15', 'exerciceDebut'), '15-01-2027');
});

// Audit de cohérence de #1081, T3 : le fait générateur des commissions, journalisé par PUT /api/plans-commerciaux/reglages
// (type REMUNERATION, champ commissionFaitGenerateur), se lit au journal sous son libellé (décision A5 du 16-10-2026, confirmée
// le 13-12-2026 : la commande, la fin des travaux ou le paiement complet ; client/src/lib/plansCommerciaux.ts). Lectures
// écartées : le code « COMMANDE » affiché tel quel faute de libellé ; le libellé appliqué hors de son champ.
test('au journal, le fait générateur des commissions se lit « Commande », « Fin des travaux » ou « Paiement complet », jamais sous son code (I-1a)', () => {
  assert.equal(lisible('COMMANDE', 'commissionFaitGenerateur'), 'Commande');
  assert.equal(lisible('FIN_TRAVAUX', 'commissionFaitGenerateur'), 'Fin des travaux');
  assert.equal(lisible('PAIEMENT_COMPLET', 'commissionFaitGenerateur'), 'Paiement complet');
  // Ligne telle que l'écran la compose : libellé du champ, valeur avant (réglage vide), valeur après.
  assert.equal(`${CHAMPS_JOURNAL.commissionFaitGenerateur} : ${lisible(null, 'commissionFaitGenerateur')} → ${lisible('COMMANDE', 'commissionFaitGenerateur')}`, 'Fait générateur des commissions : — → Commande');
  // Témoin : hors de son champ, le code reste tel quel.
  assert.equal(lisible('COMMANDE', 'nom'), 'COMMANDE');
});

// Lot (i), sous-lot I-1b, cadrage v1, point 8 (#1082) : « barèmes lus « jusqu'à 10 000,00 € : 5 % ; au-delà : 8 % » et montants
// au format français, pour les entrées des plans et celles, existantes, de la rémunération » ; cadrage v2, M10 : « format français
// limité aux entrées REMUNERATION (plans et règles générales) ». Les routes des plans (création, nouvelle version, suppression d'une
// version à venir : plansCommerciaux/routes.ts) et, avant le retrait des anciennes règles générales (lot (i), migration
// 20261229080000, qui ne laisse à cette route que le libellé du barème réduit), celle des règles générales (PUT
// /api/parametres/remuneration, changementsJournal) journalisent les barèmes en tranches { plafond, taux } (plafond null pour la
// dernière, sans plafond) et les montants en nombres : les entrées existantes de ces règles se lisent toujours ainsi.
// Exemple du cadrage recopié mot pour mot (apostrophe typographique, U+202F des milliers de fr-FR). Lectures écartées : le JSON
// brut des tranches d'avant le lot (« {"plafond":10000,"taux":5}, {"plafond":null,"taux":8} ») ; « au-delà de 10 000,00 € : 8 % »
// (borne répétée, absente de l'exemple) ; « 10000 » ou « 10 000 » sans centimes ; « 10 000 € » à l'euro près.
test('au journal, un barème de rémunération se lit « jusqu’à 10 000,00 € : 5 % ; au-delà : 8 % », mot pour mot du cadrage (I-1b, point 8)', () => {
  const bareme = [{ plafond: 10000, taux: 5 }, { plafond: null, taux: 8 }];
  assert.equal(lisible(bareme, 'baremeStandard'), 'jusqu’à 10\u202f000,00 € : 5 % ; au-delà : 8 %');
  assert.equal(lisible(bareme, 'baremeReduit'), 'jusqu’à 10\u202f000,00 € : 5 % ; au-delà : 8 %');
  // Ligne telle que l'écran la compose (JournalAdministration.tsx : libellé, puis valeur) pour une version créée.
  assert.equal(`${CHAMPS_JOURNAL.baremeStandard} : ${lisible(bareme, 'baremeStandard')}`, 'Barème standard : jusqu’à 10\u202f000,00 € : 5 % ; au-delà : 8 %');
});

// Même point 8, hors de la dernière tranche sans plafond (exemple testé ci-dessus) : bornes au centime au format français, taux à
// deux décimales au plus, « aucune tranche » pour un barème vidé. Lectures écartées : le JSON brut ; « aucune » (lecture d'une
// liste vide des autres champs) ; « 1500.5 » ou « 12.5 » au point décimal.
test('au journal, les tranches d’un barème de rémunération se lisent au format français, « aucune tranche » pour un barème vide (I-1b, point 8)', () => {
  assert.equal(
    lisible([{ plafond: 1500.5, taux: 12.5 }, { plafond: 20000, taux: 7.25 }], 'baremeReduit'),
    'jusqu’à 1\u202f500,50 € : 12,5 % ; de 1\u202f500,50 € à 20\u202f000,00 € : 7,25 %',
  );
  assert.equal(lisible([{ plafond: null, taux: 4 }], 'baremeStandard'), 'sans plafond : 4 %');
  assert.equal(lisible([], 'baremeStandard'), 'aucune tranche');
  // Témoin : une liste d'un autre champ garde sa lecture (M10 : format limité aux entrées REMUNERATION).
  assert.equal(lisible([], 'permissions'), 'aucune');
  assert.equal(lisible([{ plafond: 10000, taux: 5 }], 'detail'), '{"plafond":10000,"taux":5}');
});

// Même point 8 : objectifs et primes, d'une version de plan comme des règles générales, « au format français », au centime comme
// l'exemple du cadrage (« 10 000,00 € »). 12 500,5 € écarte : « 12500.5 » (String, lecture d'avant le lot) ; « 12 501 € » (euro
// près) ; « 12 500,5 € » (sans décimales imposées) ; une espace insécable U+00A0 avant « € » (fmtEuroCentime). 0 écarte « — » et
// « 0 » : un objectif nul est une valeur. Témoins (M10) : un nombre d'un autre champ garde sa lecture, et un taux de remise des
// contrats récurrents sa virgule sans « € ».
test('au journal, les objectifs et primes de rémunération se lisent en euros au centime, au format français ; les autres nombres gardent leur lecture (I-1b, point 8)', () => {
  for (const champ of ['objectifCaMensuel', 'primeObjectifCa', 'objectifMargeMensuel', 'primeObjectifMarge', 'primeSuiviAdministratif']) {
    assert.equal(lisible(12500.5, champ), '12\u202f500,50 €', champ);
    assert.equal(lisible(0, champ), '0,00 €', `${champ} nul`);
    assert.equal(lisible(null, champ), '—', `${champ} vide`);
  }
  assert.equal(
    `${CHAMPS_JOURNAL.objectifCaMensuel} : ${lisible(10000, 'objectifCaMensuel')} → ${lisible(12500.5, 'objectifCaMensuel')}`,
    'Objectif de CA mensuel : 10\u202f000,00 € → 12\u202f500,50 €',
  );
  // Témoins hors rémunération.
  assert.equal(lisible(12500.5, 'joursSansSaisie'), '12500.5');
  assert.equal(lisible(2.5, 'tauxRemiseAnnuelle'), '2,5');
  assert.equal(lisible(20, 'commissionJourCoupure'), '20', 'jour de coupure : un jour, et non un montant');
});

// Lot (i), sous-lot I-2b-2a (régularisations motivées des commissions, #1080 ; cadrage d'I-2b, version 4, choix 6 : « journal
// REMUNERATION, actions REGULARISATION et ANNULATION_REGULARISATION ») : les deux actions se lisent sous leur libellé français,
// jamais sous leur code, avec l'apostrophe typographique des libellés de l'écran. Textes exacts : ceux du commit du code (e07d3b2a).
// Écarte : une action sans libellé (le journal afficherait « ANNULATION_REGULARISATION ») ; les deux actions sous le même libellé ;
// une apostrophe droite.
test('au journal, la régularisation des commissions et son annulation se lisent sous leur libellé, jamais sous leur code (I-2b-2a)', () => {
  assert.deepEqual(
    ['REGULARISATION', 'ANNULATION_REGULARISATION'].map((action) => ACTIONS_JOURNAL[action]),
    ['Régularisation des commissions', 'Annulation d’une régularisation des commissions'],
  );
  for (const action of ['REGULARISATION', 'ANNULATION_REGULARISATION']) assert.ok(!ACTIONS_JOURNAL[action].includes('\''), `${action} : apostrophe typographique`);
});

// R-1104-1 de l'avis de l'expert-comptable sur #1104 (option (a)), consigne de Claude Code du 28-12-2026 : la date de fin du contrat
// saisie dans un mois arrêté, portée au premier jour ouvert, est aussi écrite au journal de la rémunération (type REMUNERATION,
// action FIN_CONTRAT_PORTEE), qui l'affiche sous son libellé français. Texte exact : celui de la consigne et de
// client/src/lib/journalAdministration.ts. Écarte : une action sans libellé (le journal afficherait « FIN_CONTRAT_PORTEE ») ; le
// libellé d'une action voisine (désactivation, type de compte) ; un libellé qui dit la date saisie et non la date portée.
test('au journal, la date de fin du contrat portée au mois ouvert se lit sous son libellé, jamais sous son code (R-1104-1)', () => {
  assert.equal(ACTIONS_JOURNAL.FIN_CONTRAT_PORTEE, 'Date de fin du contrat portée au mois ouvert');
  const libelles = Object.entries(ACTIONS_JOURNAL).filter(([, libelle]) => libelle === ACTIONS_JOURNAL.FIN_CONTRAT_PORTEE).map(([action]) => action);
  assert.deepEqual(libelles, ['FIN_CONTRAT_PORTEE'], 'libellé propre à cette action');
});

// Sous-lot I-4a (cadrage d'I-4, version 2, #1080, commentaire 8185095911, règle 1) : les réglages des commissions sur contrat
// d'une version de plan entrent au journal d'administration (CREATION, VERSION_PLAN, SUPPRESSION, champs recurrent*). Ils se lisent
// sous leur libellé, jamais sous leur code, comme le fait générateur (plus haut, « jamais sous son code ») : le mode sous le libellé
// de l'écran (« En développé », « À la prise de commande », « Aucune » ; lib/plansCommerciaux.ts), le pourcentage à la virgule
// décimale (CLAUDE.md, « montants au format français »), comme les taux des contrats récurrents. Lectures écartées : « DEVELOPPE »
// affiché tel quel ; « 12.5 » au point décimal ; libellé partagé entre l'abonnement et la location.
test('au journal, les réglages des commissions sur contrat d’une version se lisent sous leur libellé, le mode en clair et le pourcentage à la virgule (I-4a)', () => {
  assert.deepEqual(
    ['recurrentAbonnementMode', 'recurrentAbonnementValeur', 'recurrentLocationMode', 'recurrentLocationValeur'].map((champ) => CHAMPS_JOURNAL[champ]),
    ['Commissions sur abonnements (mode)', 'Commissions sur abonnements (pourcentage)', 'Commissions sur locations financées (mode)', 'Commissions sur locations financées (pourcentage)'],
  );
  for (const champ of ['recurrentAbonnementMode', 'recurrentAbonnementValeur', 'recurrentLocationMode', 'recurrentLocationValeur']) {
    assert.deepEqual(Object.keys(CHAMPS_JOURNAL).filter((c) => CHAMPS_JOURNAL[c] === CHAMPS_JOURNAL[champ]), [champ], `libellé propre à ${champ}`);
  }
  for (const champ of ['recurrentAbonnementMode', 'recurrentLocationMode']) {
    assert.equal(lisible('AUCUNE', champ), 'Aucune', `${champ} AUCUNE`);
    assert.equal(lisible('DEVELOPPE', champ), 'En développé', `${champ} DEVELOPPE`);
    assert.equal(lisible('PRISE_COMMANDE', champ), 'À la prise de commande', `${champ} PRISE_COMMANDE`);
  }
  for (const champ of ['recurrentAbonnementValeur', 'recurrentLocationValeur']) {
    assert.equal(lisible(null, champ), '—', `${champ} vide`);
    assert.ok(lisible(12.5, champ).includes('12,5') && !lisible(12.5, champ).includes('12.5'), `${champ} : ${lisible(12.5, champ)}`);
    assert.ok(lisible(150, champ).includes('150'), `${champ} : ${lisible(150, champ)}`);
  }
  // Témoin : hors de son champ, le code reste tel quel.
  assert.equal(lisible('DEVELOPPE', 'nom'), 'DEVELOPPE');
});

// Sous-lot I-4b-1 (réponse de Nelson du 30-12-2026 à la carte C-5) : la case de la rétractation d'une version entre au journal
// d'administration (CREATION, VERSION_PLAN, SUPPRESSION) ; elle se lit sous le libellé de l'écran, cochée « oui », décochée « non ».
// Lectures écartées : « retractationAnnuleCommission » affiché tel quel ; « true » ou « false ».
test('au journal, la case de la rétractation d’une version se lit sous son libellé, « oui » ou « non » (I-4b-1)', () => {
  assert.equal(CHAMPS_JOURNAL.retractationAnnuleCommission, 'La rétractation du client annule la commission');
  assert.deepEqual(Object.keys(CHAMPS_JOURNAL).filter((c) => CHAMPS_JOURNAL[c] === CHAMPS_JOURNAL.retractationAnnuleCommission), ['retractationAnnuleCommission']);
  assert.deepEqual([lisible(true, 'retractationAnnuleCommission'), lisible(false, 'retractationAnnuleCommission')], ['oui', 'non']);
});

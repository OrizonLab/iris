// Lot (k), sous-lot K-1b-3 : écrans de la facture d'une échéance d'un contrat récurrent, règles d'affichage du client
// (client/src/lib/factureEcheance.ts). Cadrage K-1b-3 v2 du 12-12-2026, § 3.1 à § 3.3, § 3.6 a et § 8.1 ; choix d'affichage C4,
// C7, C8, C10 et C13 (choix par défaut, à confirmer) ; contrôle de cohérence de mode 1 : C2 (colonnes de l'aperçu égales à
// celles du PDF), C3 (ce fichier est inscrit au script `test:unit` de client/package.json, sans quoi il ne serait pas lancé), N4
// et T2 (période couverte toujours « du … au … », même sur un seul jour, comme le PDF), N5 (deux notions de période, deux
// noms), N11 (contrôle JJ-MM-AAAA par planningDayToIso).
//
// Le serveur reste juge : ces fonctions ne calculent aucun montant, ne recomposent aucun texte de montant (sauf l'aperçu du
// réglage, à 1 000,00 €, exemple d'affichage et non valeur métier) et reprennent les messages du serveur mot pour mot. Les
// libellés et les messages sont comparés aux sources du serveur (server/src/domaines/contratsRecurrents/) : un texte changé
// d'un côté sans l'autre fait échouer le test. `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : une date lue au fuseau
// du processus, et non telle qu'écrite, y reculerait d'un jour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fmtMontantDocument } from '../src/lib/formats.ts';
import {
  CHAMPS_MENTIONS, CODES_ALERTE_CREATION, CODES_RAPPEL, LIBELLES_MENTIONS, LIBELLES_STATUT_FACTURATION, PRIX_ANNUEL_APERCU, QUANTITE_LIGNE_ECHEANCE, RAPPEL_PERIODE_PLUS_COURTE,
  REFUS_DATES_MENTIONS, REFUS_PERIODE_INVERSEE, TITRE_ALERTES_CREATION, TITRE_ALERTES_EMISSION, TITRE_RAPPELS, apercuMentionRegularisation, champsModifies,
  colonnesLigneApercu, controleMentions, enTetePrixUnitaireApercu, groupesAlertes, libelleStatutFacturation, mentionsDeLaFacture, periodeCouverteLisible, periodeDuAu,
  joursFacturesDeTrace, periodeEcheancierDeTrace, periodeSEcarte, peutPreparer, refusPeriodeHorsEcheancier, refusPrestationHorsPeriode, type AlerteApercu, type SaisieMentions,
  CHAMPS_DATES_FACTURE, LIBELLE_PRESTATION_ENGAGEMENT_RESTANT, controleDatesFacture, titreMentions,
} from '../src/lib/factureEcheance.ts';

const NNBSP = ' '; // espace fine insécable d'Intl, séparateur des milliers en fr-FR

// --- Sources du serveur ---
const racineServeur = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server');
const source = (relatif: string) => readFileSync(path.join(racineServeur, relatif), 'utf8');
const FACTURATION = source('src/domaines/contratsRecurrents/facturation.ts');
// Route du brouillon, déplacée par FE-2c-1 (MC-4) : libellés du journal et refus des dates.
const BROUILLON = source('src/domaines/factures/routesBrouillon.ts');
const CALCUL = source('src/domaines/contratsRecurrents/facturationCalcul.ts');
// Unité de la ligne d'une facture d'échéance (FE-2b Q4 A, lot CR-S1).
const LIGNES_TVA = source('src/domaines/factures/lignesTva.ts');
// Valeur d'une constante « const NOM = '…'; » (exportée ou non) des sources du serveur.
const constanteDuServeur = (texte: string, nom: string) => {
  const trouvee = texte.match(new RegExp(`const ${nom} = '([^']+)';`));
  assert.ok(trouvee, `${nom} relevée dans les sources du serveur`);
  return trouvee[1];
};

// ---------------------------------------------------------------------------------------------------------------------
// Statuts de l'échéancier (§ 3.1 a ; choix 9 de la v3)
// ---------------------------------------------------------------------------------------------------------------------

// Depuis le lot CR-S3 (K-1b Q3, réponse A de Nelson du 13-12-2026, « Q3: A » ; choix C5, à confirmer ; B4 du contrôle de son
// cadrage) : « Complément à facturer » et « Complément à venir », statuts d'une période en partie facturée. Les sept codes sont
// relevés dans le type du serveur : un statut ajouté d'un côté sans l'autre se voit.
test('statut de facturation d’une échéance : « À venir », « À facturer », « Brouillon », « Facturée », « Annulée, à refacturer », « Complément à facturer », « Complément à venir », exactement les sept codes du serveur', () => {
  const type = CALCUL.match(/export type StatutFacturation = ([^;]+);/);
  assert.ok(type, 'type StatutFacturation relevé dans facturationCalcul.ts');
  const codes = [...type[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
  assert.equal(codes.length, 7, `sept codes relevés : ${codes.join(', ')}`);
  assert.deepEqual(Object.keys(LIBELLES_STATUT_FACTURATION).sort(), codes, 'mêmes codes que le serveur, ni plus ni moins');
  assert.equal(libelleStatutFacturation('A_VENIR'), 'À venir');
  assert.equal(libelleStatutFacturation('A_FACTURER'), 'À facturer');
  assert.equal(libelleStatutFacturation('BROUILLON'), 'Brouillon');
  assert.equal(libelleStatutFacturation('FACTUREE'), 'Facturée');
  assert.equal(libelleStatutFacturation('ANNULEE_A_REFACTURER'), 'Annulée, à refacturer');
  assert.equal(libelleStatutFacturation('COMPLEMENT_A_FACTURER'), 'Complément à facturer');
  assert.equal(libelleStatutFacturation('COMPLEMENT_A_VENIR'), 'Complément à venir');
});

// Un code inconnu reste affiché tel quel (comme libellesFacture.ts) ; lecture écartée : une table lue par `libelles[code] ?? code`,
// qui rendrait une fonction ou un objet pour une clé héritée (`toString`, `__proto__`).
test('statut de facturation inconnu affiché tel quel, y compris une clé héritée de l’objet ; absent : rien', () => {
  assert.equal(libelleStatutFacturation('PAYEE'), 'PAYEE');
  for (const cle of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf']) assert.equal(libelleStatutFacturation(cle), cle, cle);
  assert.equal(libelleStatutFacturation(null), '');
  assert.equal(libelleStatutFacturation(undefined), '');
});

// § 3.1 b et choix C4 (E17) : « Préparer la facture » sur « À facturer » et « Annulée, à refacturer » seulement, jamais sur un
// contrat annulé. Lectures écartées : le bouton sur « À venir » (date prévue future : le serveur refuserait), sur « Brouillon »
// ou « Facturée » (déjà facturée), son absence sur « Annulée, à refacturer » (statut sans action), sa présence sur un contrat annulé.
// Depuis le lot CR-S3 (point 9 du cadrage, « Préparer la facture complémentaire ») : vrai aussi pour « Complément à facturer »,
// faux pour « Complément à venir » (date au plus tôt future : le serveur refuserait la création).
test('« Préparer la facture » : vrai pour « À facturer », « Annulée, à refacturer » et « Complément à facturer » seulement, faux sur un contrat annulé', () => {
  const attendus: [string, boolean][] = [
    ['A_VENIR', false], ['A_FACTURER', true], ['BROUILLON', false], ['FACTUREE', false], ['ANNULEE_A_REFACTURER', true],
    ['COMPLEMENT_A_FACTURER', true], ['COMPLEMENT_A_VENIR', false], ['INCONNU', false],
  ];
  for (const [statut, attendu] of attendus) {
    assert.equal(peutPreparer(statut, false), attendu, `${statut}, contrat non annulé`);
    assert.equal(peutPreparer(statut, true), false, `${statut}, contrat annulé`);
  }
  assert.equal(peutPreparer(null, false), false);
  assert.equal(peutPreparer(undefined, false), false);
});

// ---------------------------------------------------------------------------------------------------------------------
// Aperçu (§ 3.2 ; choix C7 et C8)
// ---------------------------------------------------------------------------------------------------------------------

// Choix C8 : « La création sera refusée : » pour DEJA_FACTUREE, DATE_PREVUE_FUTURE et CONCORDANCE ; « Le brouillon peut être créé,
// mais son émission sera refusée : » pour les trois codes de refus d'émission du serveur et pour un code inconnu (il ne masque
// rien et n'empêche rien) ; depuis le lot CR-S1 (K-1b Q5, réponse C de Nelson du 13-12-2026 ; B1 du contrôle du cadrage),
// « À vérifier avant l’émission : » pour le rappel RAPPEL_MENTION_DEBITS de l'option pour les débits « Oui », qui ne refuse rien.
// Les sept codes sont relevés dans les sources du serveur : un code ajouté d'un côté sans l'autre se voit (OPTION_DEBITS_OUI,
// l'alerte de refus d'avant le lot, a disparu). Messages repris à l'identique, dans l'ordre reçu. Lectures écartées : un code
// inconnu rangé dans « création » (qui désactiverait la création sans raison) ; le rappel rangé dans « émission » (il
// annoncerait un refus que le serveur ne fait plus) ou en double dans deux groupes ; un message recomposé ; un ordre changé.
test('alertes de l’aperçu : DEJA_FACTUREE, DATE_PREVUE_FUTURE et CONCORDANCE vont dans « création », RAPPEL_MENTION_DEBITS et FACTURE_COMPLEMENTAIRE dans « rappels », les trois autres codes du serveur et un code inconnu dans « émission », messages repris à l’identique et dans l’ordre', () => {
  // Depuis K-3a-3a, les alertes des mentions et de l'option pour les débits sont dans alertesMentionsEtDebits, qu'alertesApercu
  // appelle en dernier : les deux corps sont relevés, dans cet ordre.
  const corps = (nom: string) => {
    const debut = FACTURATION.indexOf(nom);
    const fin = FACTURATION.indexOf('\n}\n', debut);
    assert.ok(debut > 0 && fin > debut, `${nom} relevée dans facturation.ts`);
    return FACTURATION.slice(debut, fin);
  };
  assert.ok(corps('async function alertesApercu').includes('...await alertesMentionsEtDebits(tx)'), 'alertesApercu finit par les alertes des mentions et des débits');
  const codesServeur = [...(corps('async function alertesApercu') + corps('export async function alertesMentionsEtDebits')).matchAll(/code: '([A-Z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(codesServeur, ['DEJA_FACTUREE', 'DATE_PREVUE_FUTURE', 'FACTURE_COMPLEMENTAIRE', 'CONCORDANCE', 'MENTIONS_LEGALES_ABSENTES', 'ESCOMPTE_ABSENT', 'OPTION_DEBITS_NON_RENSEIGNEE', 'RAPPEL_MENTION_DEBITS'], 'codes du serveur (témoin du relevé)');
  assert.deepEqual([...CODES_ALERTE_CREATION].sort(), ['CONCORDANCE', 'DATE_PREVUE_FUTURE', 'DEJA_FACTUREE']);
  // Lot CR-S3 (B4 du contrôle de son cadrage) : FACTURE_COMPLEMENTAIRE, rappel sans refus, entre dans les rappels.
  assert.deepEqual([...CODES_RAPPEL], ['RAPPEL_MENTION_DEBITS', 'FACTURE_COMPLEMENTAIRE']);
  const alertes: AlerteApercu[] = [...codesServeur, 'CODE_FUTUR'].map((code, rang) => ({ code, message: `Message ${rang} du serveur : ${code} (01-04-2025, 1 000,00 €).` }));
  // Ordre mêlé : un code d'émission avant un code de création, les rappels au milieu et à la fin.
  const recues = [alertes[5], alertes[0], alertes[7], alertes[8], alertes[3], alertes[4], alertes[1], alertes[6], alertes[2]];
  const { creation, emission, rappels } = groupesAlertes(recues);
  assert.deepEqual(creation, [alertes[0], alertes[3], alertes[1]], 'création : trois codes, dans l’ordre reçu');
  assert.deepEqual(emission, [alertes[5], alertes[8], alertes[4], alertes[6]], 'émission : trois codes et le code inconnu, dans l’ordre reçu, sans les rappels');
  assert.deepEqual(rappels, [alertes[7], alertes[2]], 'rappels : RAPPEL_MENTION_DEBITS et FACTURE_COMPLEMENTAIRE, dans l’ordre reçu');
  for (const alerte of [...creation, ...emission, ...rappels]) assert.ok(recues.includes(alerte), `${alerte.code} : objet reçu, non recomposé`);
  assert.equal(creation.length + emission.length + rappels.length, recues.length, 'chaque alerte dans un seul groupe');
  assert.deepEqual(groupesAlertes([]), { creation: [], emission: [], rappels: [] });
  assert.equal(TITRE_ALERTES_CREATION, 'La création sera refusée :');
  assert.equal(TITRE_ALERTES_EMISSION, 'Le brouillon peut être créé, mais son émission sera refusée :');
  assert.equal(TITRE_RAPPELS, 'À vérifier avant l’émission :');
  // Le message du rappel vient du serveur, tel quel (texte du lot, choix par défaut à confirmer) ; témoin du relevé.
  assert.equal(constanteDuServeur(FACTURATION, 'RAPPEL_MENTION_DEBITS'), 'La société a opté pour le paiement de la TVA d’après les débits : vérifiez que les mentions légales en vigueur portent la mention « Option pour le paiement de la taxe d’après les débits ».');
  assert.equal(constanteDuServeur(FACTURATION, 'RAPPEL_FACTURE_COMPLEMENTAIRE'), 'Cette échéance a déjà une facture : celle-ci facture à part les seules lignes qui n’y figurent pas.');
});

// Choix C7 et C2 du contrôle de mode 1 (montant affiché, requis avant la fusion) : les colonnes d'une ligne de l'aperçu sont
// celles de la ligne de facture que le PDF imprime (`quantite: 1, prixUnitaireHt: echeance.montantHt`, facturation.ts ; pdf.ts) :
// « Qté » « 1 période » (FE-2b Q4 A, réponse de Nelson du 13-12-2026, lot CR-S1 : la ligne naît avec l'unité « période »,
// UNITE_LIGNE_ECHEANCE du serveur, que le PDF imprime après la quantité ; N4 du contrôle du cadrage), « PU HT » et « Total HT »
// égaux au montant HT de l'échéance de la ligne, « TVA » son taux. La ligne du contrat porte 3 × 100,00 € par mois, remisée à
// 873,00 € : lectures écartées, « Qté » 3 ou « 3 licences » et « PU HT » 100,00 € (champs `quantite` et `prixUnitaireHt` de
// l'aperçu, ceux de la ligne du contrat, qui ne se lisent qu'à travers la sous-ligne), « Qté » « 1 » sans l'unité (écart avec le
// PDF), ou « PU HT » égal à la base avant remise (900,00 €). Le format est celui des documents (fmtMontantDocument), milliers à
// l'espace fine : « 1 234,50 € ».
test('colonnes d’une ligne de l’aperçu, comme la ligne de facture du PDF : « Qté » « 1 période », « PU HT » et « Total HT » égaux au montant HT de l’échéance, jamais la quantité ni le prix unitaire de la ligne du contrat', () => {
  assert.equal(constanteDuServeur(LIGNES_TVA, 'UNITE_LIGNE_ECHEANCE'), 'période', 'unité de la ligne d’échéance relevée dans lignesTva.ts');
  assert.equal(QUANTITE_LIGNE_ECHEANCE, `1 ${constanteDuServeur(LIGNES_TVA, 'UNITE_LIGNE_ECHEANCE')}`);
  const ligneContrat = { quantite: 3, prixUnitaireHt: 100, montantBaseHt: 900, remiseHt: 27, montantHt: 873, tauxTva: 20 };
  assert.deepEqual(colonnesLigneApercu(ligneContrat), { quantite: '1 période', prixUnitaireHt: '873,00 €', tva: '20 %', totalHt: '873,00 €' });
  assert.notEqual(colonnesLigneApercu(ligneContrat).prixUnitaireHt, fmtMontantDocument(ligneContrat.prixUnitaireHt), 'PU HT du contrat écarté');
  assert.notEqual(colonnesLigneApercu(ligneContrat).prixUnitaireHt, fmtMontantDocument(ligneContrat.montantBaseHt), 'base avant remise écartée');
  // Milliers, demi-centime déjà arrondi par le serveur (aucun arrondi ici), taux décimal.
  assert.deepEqual(colonnesLigneApercu({ montantHt: 1234.5, tauxTva: 5.5 }), { quantite: '1 période', prixUnitaireHt: `1${NNBSP}234,50 €`, tva: '5,5 %', totalHt: `1${NNBSP}234,50 €` });
  assert.deepEqual(colonnesLigneApercu({ montantHt: 83.37, tauxTva: 10 }), { quantite: '1 période', prixUnitaireHt: '83,37 €', tva: '10 %', totalHt: '83,37 €' });
});

// Lot « PDF des factures et des avoirs » (cadrage v1 du 14-12-2026, § 2.4) : en-tête de la colonne du prix unitaire de l'aperçu,
// comme celui du PDF (QN-2, réponse « option 1 » de Nelson du 13-12-2026 ; en-tête conditionnel, choix d'affichage par défaut, à
// confirmer). « PU HT net » dès qu'une ligne de l'aperçu porte une remise, « PU HT » sinon. Les deux libellés sont relevés dans
// l'en-tête du PDF (server/src/domaines/factures/pdf.ts, enTetePrixUnitaire) : un libellé changé d'un côté seulement fait
// échouer le test. Lectures écartées : en-tête constant ; « net » pour une remise nulle (0, ou « 0.00 » si le serveur la rendait
// en texte) ; la seule première ligne examinée.
test('en-tête du prix unitaire de l’aperçu : « PU HT net » dès qu’une ligne est remisée, « PU HT » sans remise, mêmes libellés que le PDF (QN-2)', () => {
  const PDF = source('src/domaines/factures/pdf.ts');
  // Depuis K-3a-3a, la signature et le corps portent des types objet (accolades) : relevé jusqu'au premier ternaire de la fonction.
  const ternaire = PDF.match(/export function enTetePrixUnitaire\([\s\S]*?\? '([^']+)' : '([^']+)';/);
  assert.ok(ternaire, 'enTetePrixUnitaire relevée dans pdf.ts');
  const [, netDuPdf, brutDuPdf] = ternaire;
  assert.deepEqual([netDuPdf, brutDuPdf], ['PU HT net', 'PU HT']);
  assert.equal(enTetePrixUnitaireApercu([]), brutDuPdf, 'aperçu sans ligne');
  assert.equal(enTetePrixUnitaireApercu([{ remiseHt: 0 }]), brutDuPdf, 'remise nulle');
  assert.equal(enTetePrixUnitaireApercu([{ remiseHt: '0.00' as unknown as number }, { remiseHt: 0 }]), brutDuPdf, 'remise nulle écrite en texte');
  assert.equal(enTetePrixUnitaireApercu([{ remiseHt: 27 }]), netDuPdf, 'une ligne remisée');
  assert.equal(enTetePrixUnitaireApercu([{ remiseHt: 0 }, { remiseHt: 0 }, { remiseHt: 0.01 }]), netDuPdf, 'la dernière ligne seule remisée, d’un centime');
});

// ---------------------------------------------------------------------------------------------------------------------
// Périodes (§ 3.2, § 3.4 b et g ; N4, N5 et T2 du contrôle de mode 1)
// ---------------------------------------------------------------------------------------------------------------------

// Mêmes mots que le PDF (« Période couverte : du … au … », pdf.ts), dates de l'API sous ses deux formes (AAAA-MM-JJ et ISO avec
// heure, N5 de #822), sans décalage sous UTC−9 ; T2 : une période d'un seul jour s'écrit aussi « du X au X ». Lectures écartées :
// « Période couverte : le 01-01-2025 » (periodeLisible de l'échéancier, N4), la veille (lecture par Date au fuseau du processus).
test('période couverte : « Période couverte : du 01-01-2025 au 31-03-2025 », y compris sur un seul jour (« du 01-01-2025 au 01-01-2025 », et non « le … »), depuis AAAA-MM-JJ ou l’ISO avec heure, sans décalage', () => {
  assert.equal(periodeCouverteLisible('2025-01-01', '2025-03-31'), 'Période couverte : du 01-01-2025 au 31-03-2025');
  assert.equal(periodeCouverteLisible('2025-01-01T00:00:00.000Z', '2025-03-31T00:00:00.000Z'), 'Période couverte : du 01-01-2025 au 31-03-2025');
  assert.equal(periodeCouverteLisible('2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z'), 'Période couverte : du 01-01-2025 au 01-01-2025');
  assert.equal(periodeDuAu('2025-12-01', '2025-12-31T23:00:00.000Z'), 'du 01-12-2025 au 31-12-2025');
  assert.equal(periodeDuAu('2025-02-28', '2025-02-28'), 'du 28-02-2025 au 28-02-2025');
});

// N5 du contrôle de mode 1 : la période de l'échéancier se lit dans `echeancesFacturees[0]` de la traçabilité, et non dans
// `periodeDebut`/`periodeFin` de la facture (période couverte, modifiable). Avoir, autre origine, compte qui ne gère pas les
// contrats récurrents (champ absent) : aucune. Lecture écartée : la période couverte prise pour celle de l'échéancier.
test('période de l’échéancier lue dans la traçabilité : la première échéance facturée, jamais la période couverte de la facture ; aucune pour un avoir, une autre origine ou un champ absent', () => {
  const facture = { periodeDebut: '2025-07-02T00:00:00.000Z', periodeFin: '2025-09-29T00:00:00.000Z', echeancesFacturees: [{ periodeDebut: '2025-07-01T00:00:00.000Z', periodeFin: '2025-09-30T00:00:00.000Z' }] };
  assert.deepEqual(periodeEcheancierDeTrace(facture), { debut: '2025-07-01T00:00:00.000Z', fin: '2025-09-30T00:00:00.000Z' });
  assert.equal(periodeEcheancierDeTrace({ echeancesFacturees: [] }), null, 'avoir, autre origine');
  assert.equal(periodeEcheancierDeTrace({}), null, 'champ absent');
  assert.equal(periodeEcheancierDeTrace({ echeancesFacturees: null }), null);
  assert.equal(periodeEcheancierDeTrace(null), null);
  assert.equal(periodeEcheancierDeTrace(undefined), null);
});

// Lot CR-S3 (C3, B3 du contrôle de son cadrage) : la traçabilité rend `joursFactures`, premier et dernier jours facturés des
// lignes ; l'écran les lit tels quels, et rien sans eux (avoir, autre origine : null ; compte qui ne gère pas les contrats
// récurrents : champ absent). Lectures écartées : la période couverte de la facture ou celle de l'échéancier prises pour les jours
// facturés ; une valeur inventée quand le champ manque.
test('jours facturés lus dans la traçabilité : `joursFactures` tel quel, jamais la période couverte ni celle de l’échéancier ; null sans lui', () => {
  const facture = {
    periodeDebut: '2025-04-01T00:00:00.000Z', periodeFin: '2025-06-30T00:00:00.000Z', joursFactures: { debut: '2025-04-10', fin: '2025-06-30' },
    echeancesFacturees: [{ periodeDebut: '2025-04-01T00:00:00.000Z', periodeFin: '2025-06-30T00:00:00.000Z' }],
  };
  assert.deepEqual(joursFacturesDeTrace(facture), { debut: '2025-04-10', fin: '2025-06-30' });
  assert.equal(joursFacturesDeTrace({ joursFactures: null }), null, 'avoir, autre origine');
  assert.equal(joursFacturesDeTrace({ periodeDebut: '2025-04-01', periodeFin: '2025-06-30' } as never), null, 'champ absent');
  assert.equal(joursFacturesDeTrace(null), null);
  assert.equal(joursFacturesDeTrace(undefined), null);
});

// ---------------------------------------------------------------------------------------------------------------------
// Mentions du brouillon (§ 3.3 ; choix C10 ; N11)
// ---------------------------------------------------------------------------------------------------------------------

const mentions = (extra: Partial<SaisieMentions> = {}): SaisieMentions => ({
  periodeDebut: '01-01-2025', periodeFin: '31-03-2025', datePrestation: '31-03-2025', dateEmission: '12-12-2026', dateEcheance: '12-12-2026', ...extra,
});

// Depuis FE-2c-1, les libellés sont ceux de la route du brouillon (factures/routesBrouillon.ts, LIBELLES), qui ajoute la
// référence du bon de commande et la catégorie d'opération : les cinq champs de l'échéance y gardent leurs libellés.
test('champs des mentions : les cinq du serveur, avec les libellés exacts de son journal (LIBELLES de la route du brouillon)', () => {
  const objet = BROUILLON.match(/const LIBELLES: Record<Champ, string> = \{([^}]+)\};/);
  assert.ok(objet, 'LIBELLES relevée dans routesBrouillon.ts');
  const duServeur = Object.fromEntries([...objet[1].matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual({ ...LIBELLES_MENTIONS }, Object.fromEntries(CHAMPS_MENTIONS.map((champ) => [champ, duServeur[champ]])));
  assert.deepEqual([...CHAMPS_MENTIONS], ['periodeDebut', 'periodeFin', 'datePrestation', 'dateEmission', 'dateEcheance']);
  assert.equal(LIBELLES_MENTIONS.dateEmission, 'Date de la facture');
  assert.equal(LIBELLES_MENTIONS.dateEcheance, 'Échéance de paiement');
});

// Préremplissage par jourDe depuis la facture (dates seules de l'API, ISO avec heure) : JJ-MM-AAAA, sans décalage sous UTC−9 ni
// sous une heure tardive (N5 de #822).
test('mentions préremplies depuis la facture, en JJ-MM-AAAA, sans décalage de fuseau', () => {
  assert.deepEqual(mentionsDeLaFacture({
    periodeDebut: '2025-01-01T00:00:00.000Z', periodeFin: '2025-03-31T23:00:00.000Z', datePrestation: '2025-03-31',
    dateEmission: '2026-12-12T00:00:00.000Z', dateEcheance: '2027-01-11T00:00:00.000Z',
  }), { periodeDebut: '01-01-2025', periodeFin: '31-03-2025', datePrestation: '31-03-2025', dateEmission: '12-12-2026', dateEcheance: '11-01-2027' });
});

// § 8.1, « controleMentions », messages exacts du serveur (relevés dans facturation.ts). Bornes incluses : la date de la
// prestation le premier ou le dernier jour de la période est admise (lecture écartée : « < » au lieu de « <= »). Lendemain de la
// fin et veille du début refusés avec la période saisie (lecture écartée : la période de l'échéancier dans le message).
test('mentions : date de la prestation admise aux deux bornes de la période, refusée le lendemain de la fin et la veille du début, avec le message exact du serveur', () => {
  assert.equal(REFUS_DATES_MENTIONS, constanteDuServeur(BROUILLON, 'REFUS_DATES'));
  assert.ok(FACTURATION.includes(`'${REFUS_PERIODE_INVERSEE}'`), 'message de la période inversée relevé dans facturation.ts');
  assert.ok(FACTURATION.includes('`La date de la prestation doit tomber dans la période couverte (du ${jourFr(debut)} au ${jourFr(fin)}).`'), 'message de la date de la prestation relevé dans facturation.ts');
  assert.equal(controleMentions(mentions({ datePrestation: '01-01-2025' })), null, 'premier jour');
  assert.equal(controleMentions(mentions({ datePrestation: '31-03-2025' })), null, 'dernier jour');
  assert.equal(controleMentions(mentions({ datePrestation: '15-03-2025' })), null, 'jour intérieur');
  const horsPeriode = 'La date de la prestation doit tomber dans la période couverte (du 01-01-2025 au 31-03-2025).';
  assert.equal(refusPrestationHorsPeriode('01-01-2025', '31-03-2025'), horsPeriode);
  assert.equal(controleMentions(mentions({ datePrestation: '01-04-2025' })), horsPeriode, 'lendemain de la fin');
  assert.equal(controleMentions(mentions({ datePrestation: '31-12-2024' })), horsPeriode, 'veille du début');
  // Message nommé avec la période saisie, et non avec celle de l'échéancier.
  assert.equal(controleMentions(mentions({ periodeDebut: '01-02-2025', periodeFin: '28-02-2025', datePrestation: '31-03-2025' })), 'La date de la prestation doit tomber dans la période couverte (du 01-02-2025 au 28-02-2025).');
  // Période d'un seul jour (T2) : la date de ce jour admise, le lendemain refusé.
  assert.equal(controleMentions(mentions({ periodeDebut: '31-03-2025', periodeFin: '31-03-2025', datePrestation: '31-03-2025' })), null, 'période d’un jour');
  assert.equal(controleMentions(mentions({ periodeDebut: '31-03-2025', periodeFin: '31-03-2025', datePrestation: '01-04-2025' })), 'La date de la prestation doit tomber dans la période couverte (du 31-03-2025 au 31-03-2025).');
});

// Comparaison des jours, et non des textes JJ-MM-AAAA : lecture écartée, une comparaison de chaînes « 31-01-2025 » > « 01-02-2025 »,
// qui refuserait une période correcte à cheval sur deux mois et admettrait « 15-02-2025 » hors d'une période du 31-01 au 01-02.
test('mentions : dates comparées comme des jours, et non comme des textes JJ-MM-AAAA (période à cheval sur deux mois ou deux années)', () => {
  assert.equal(controleMentions(mentions({ periodeDebut: '31-01-2025', periodeFin: '01-02-2025', datePrestation: '01-02-2025' })), null, 'du 31-01 au 01-02');
  assert.equal(controleMentions(mentions({ periodeDebut: '31-01-2025', periodeFin: '01-02-2025', datePrestation: '15-02-2025' })), 'La date de la prestation doit tomber dans la période couverte (du 31-01-2025 au 01-02-2025).');
  assert.equal(controleMentions(mentions({ periodeDebut: '15-12-2025', periodeFin: '15-01-2026', datePrestation: '10-01-2026' })), null, 'à cheval sur deux années');
  assert.equal(controleMentions(mentions({ periodeDebut: '15-12-2025', periodeFin: '15-01-2026', datePrestation: '16-01-2025' })), 'La date de la prestation doit tomber dans la période couverte (du 15-12-2025 au 15-01-2026).');
});

// Ordre du serveur : dates illisibles, puis période inversée, puis date de la prestation. Un jour inexistant (31-02-2025), l'ISO
// (2025-03-31), une barre oblique ou un champ vide, dans n'importe lequel des cinq champs, donnent le message du format ; la date
// de la facture et l'échéance de paiement comprises (le serveur les lit toutes). Lectures écartées : un jour inexistant
// normalisé au 03-03-2025 (lecture par Date), l'ISO admis, une période inversée signalée comme une date hors période.
test('mentions : jour inexistant, ISO, barre oblique ou champ vide refusés par « Les dates doivent être valides au format JJ-MM-AAAA. » ; période inversée par « La période couverte commence au plus tard le jour où elle finit. », dans l’ordre du serveur', () => {
  const format = 'Les dates doivent être valides au format JJ-MM-AAAA.';
  for (const champ of CHAMPS_MENTIONS) {
    for (const valeur of ['31-02-2025', '2025-03-31', '31/03/2025', '', '00-01-2025', '01-13-2025']) {
      assert.equal(controleMentions(mentions({ [champ]: valeur })), format, `${champ} = « ${valeur} »`);
    }
  }
  assert.equal(controleMentions(mentions({ datePrestation: '29-02-2024', periodeDebut: '01-02-2024', periodeFin: '29-02-2024' })), null, '29-02 d’une année bissextile');
  assert.equal(controleMentions(mentions({ periodeDebut: '01-04-2025', periodeFin: '31-03-2025', datePrestation: '31-03-2025' })), 'La période couverte commence au plus tard le jour où elle finit.');
  // Période inversée et date de la prestation hors de toute période : l'inversion d'abord, comme le serveur.
  assert.equal(controleMentions(mentions({ periodeDebut: '01-04-2025', periodeFin: '31-03-2025', datePrestation: '15-05-2025' })), 'La période couverte commence au plus tard le jour où elle finit.');
  // Date illisible et période inversée : le format d'abord.
  assert.equal(controleMentions(mentions({ periodeDebut: '01-04-2025', periodeFin: '31-03-2025', dateEcheance: '2025-04-01' })), format);
  // Espaces de bord tolérées (saisie collée).
  assert.equal(controleMentions(mentions({ datePrestation: ' 15-03-2025 ' })), null);
});

// § 3.3, « Il n'envoie que les champs modifiés, tels que saisis » ; rien de changé : un corps vide (le bouton reste désactivé).
// Lectures écartées : les cinq champs renvoyés à chaque fois (journal du serveur pollué, avertissements sur des champs non
// touchés), une valeur convertie en ISO, une espace de bord prise pour un changement.
test('champs modifiés : seuls ceux qui changent, tels que saisis en JJ-MM-AAAA ; aucun changement, un corps vide', () => {
  const initiales = mentions();
  assert.deepEqual(champsModifies(initiales, mentions()), {});
  assert.deepEqual(champsModifies(initiales, mentions({ datePrestation: '15-03-2025' })), { datePrestation: '15-03-2025' });
  assert.deepEqual(champsModifies(initiales, mentions({ periodeDebut: '02-01-2025', dateEcheance: '11-01-2027' })), { periodeDebut: '02-01-2025', dateEcheance: '11-01-2027' });
  assert.deepEqual(champsModifies(initiales, mentions({ datePrestation: ' 31-03-2025 ' })), {}, 'espaces de bord : inchangé');
  assert.deepEqual(champsModifies(initiales, mentions({ datePrestation: ' 15-03-2025' })), { datePrestation: '15-03-2025' }, 'valeur envoyée sans les espaces');
});

// Choix C10 (réponse d'écran à RC-1) : rappel tant que la période saisie s'écarte de celle de l'échéancier (dates de l'API sous
// leurs deux formes). Lecture écartée : une comparaison de la seule date de début, ou de textes de formats différents. Depuis
// QN-1 A (lot CR-S1), seul l'écart vers une période plus courte reste admis : test suivant.
test('rappel de l’écart à l’échéancier : vrai dès que le début ou la fin saisis diffèrent de la période de l’échéancier', () => {
  const echeancier = { debut: '2025-01-01T00:00:00.000Z', fin: '2025-03-31T00:00:00.000Z' };
  assert.equal(periodeSEcarte({ periodeDebut: '01-01-2025', periodeFin: '31-03-2025' }, echeancier), false);
  assert.equal(periodeSEcarte({ periodeDebut: '01-01-2025', periodeFin: '31-03-2025' }, { debut: '2025-01-01', fin: '2025-03-31' }), false);
  assert.equal(periodeSEcarte({ periodeDebut: '02-01-2025', periodeFin: '31-03-2025' }, echeancier), true, 'début déplacé');
  assert.equal(periodeSEcarte({ periodeDebut: '01-01-2025', periodeFin: '30-03-2025' }, echeancier), true, 'fin déplacée');
});

// QN-1 A (réponse de Nelson du 13-12-2026, « QN-1: A » ; lot CR-S1 ; B4 du contrôle du cadrage) : avec la période de l'échéancier
// lue dans la traçabilité, controleMentions refuse avant l'envoi une période qui en sort, au message exact du serveur
// (refusPeriodeHorsEcheancier de facturation.ts, dates de l'échéancier en JJ-MM-AAAA) ; ordre du serveur : format, période
// inversée, hors de l'échéancier, puis date de la prestation. Sans période d'échéancier connue (avoir, autre origine), rien de
// plus qu'avant. La borne des jours facturés de chaque ligne reste au serveur seul. Lectures écartées : une borne stricte (la
// période égale à l'échéancier refusée) ; une date ISO lue au fuseau du processus (sous UTC−9, « 2025-03-31T00:00:00.000Z »
// deviendrait le 30-03) ; la date de la prestation contrôlée avant la borne ; un refus sans échéancier connu.
test('QN-1 A : période hors de l’échéancier refusée avant l’envoi, au message exact du serveur, après le format et l’inversion et avant la date de la prestation ; sans échéancier connu, aucun refus de plus', () => {
  assert.ok(FACTURATION.includes('`La période couverte doit rester dans celle de l’échéancier (du ${jourFr(debut)} au ${jourFr(fin)}).`'), 'refusPeriodeHorsEcheancier relevée dans facturation.ts');
  const echeancier = { debut: '2025-01-01T00:00:00.000Z', fin: '2025-03-31T00:00:00.000Z' };
  const hors = 'La période couverte doit rester dans celle de l’échéancier (du 01-01-2025 au 31-03-2025).';
  assert.equal(refusPeriodeHorsEcheancier('01-01-2025', '31-03-2025'), hors);
  assert.equal(controleMentions(mentions(), echeancier), null, 'période égale à l’échéancier');
  assert.equal(controleMentions(mentions({ periodeDebut: '15-01-2025', periodeFin: '15-03-2025', datePrestation: '15-03-2025' }), echeancier), null, 'période plus courte, dans l’échéancier');
  assert.equal(controleMentions(mentions({ periodeDebut: '31-12-2024' }), echeancier), hors, 'début la veille de l’échéancier');
  assert.equal(controleMentions(mentions({ periodeFin: '01-04-2025' }), echeancier), hors, 'fin le lendemain de l’échéancier');
  assert.equal(controleMentions(mentions({ periodeFin: '01-04-2025' }), { debut: '2025-01-01', fin: '2025-03-31' }), hors, 'échéancier en AAAA-MM-JJ');
  assert.equal(controleMentions(mentions({ periodeFin: '31-03-2025' }), { debut: '2025-01-01T00:00:00.000Z', fin: '2025-03-31T23:00:00.000Z' }), null, 'fin ISO tardive lue telle qu’écrite');
  // Ordre : format, puis inversion, puis hors de l'échéancier, puis date de la prestation.
  assert.equal(controleMentions(mentions({ periodeDebut: '31-12-2024', dateEcheance: '2025-04-01' }), echeancier), REFUS_DATES_MENTIONS, 'format d’abord');
  assert.equal(controleMentions(mentions({ periodeDebut: '01-04-2025', periodeFin: '31-12-2024' }), echeancier), REFUS_PERIODE_INVERSEE, 'inversion avant la borne');
  assert.equal(controleMentions(mentions({ periodeFin: '01-04-2025', datePrestation: '15-04-2025' }), echeancier), hors, 'borne avant la date de la prestation');
  assert.equal(controleMentions(mentions({ datePrestation: '01-04-2025' }), echeancier), refusPrestationHorsPeriode('01-01-2025', '31-03-2025'), 'dans l’échéancier : la date de la prestation reste contrôlée');
  // Sans échéancier connu : comportement d'avant.
  for (const absent of [null, undefined]) assert.equal(controleMentions(mentions({ periodeFin: '01-04-2025', datePrestation: '01-04-2025' }), absent), null, `échéancier ${absent}`);
});

// QN-1 A et B4 du contrôle du cadrage : le rappel permanent ne vaut que pour l'écart admis, une période valide, dans l'échéancier
// et plus courte ; une période illisible, inversée ou hors de l'échéancier n'a pas de rappel (l'envoi la refuse). Texte « plus
// courte », comme l'avertissement du serveur (« … est plus courte que celle de l’échéancier … »). Lectures écartées : le rappel
// « s’écarte » d'avant le lot, affiché pour une période que le serveur refusera ; une comparaison de textes JJ-MM-AAAA.
test('rappel « plus courte » : vrai pour une période valide, dans l’échéancier et plus courte ; faux pour une période égale, illisible, inversée ou hors de l’échéancier', () => {
  assert.equal(RAPPEL_PERIODE_PLUS_COURTE, 'La période couverte est plus courte que celle de l’échéancier : elle s’imprimera telle quelle sur la facture.');
  assert.ok(FACTURATION.includes(') est plus courte que celle de l’échéancier (du'), 'avertissement « plus courte » relevé dans facturation.ts');
  const echeancier = { debut: '2025-01-31T00:00:00.000Z', fin: '2025-03-31T00:00:00.000Z' };
  for (const [saisie, attendu, quoi] of [
    [{ periodeDebut: '31-01-2025', periodeFin: '31-03-2025' }, false, 'égale'],
    [{ periodeDebut: '01-02-2025', periodeFin: '31-03-2025' }, true, 'début le lendemain (à cheval sur deux mois)'],
    [{ periodeDebut: '31-01-2025', periodeFin: '30-03-2025' }, true, 'fin la veille'],
    [{ periodeDebut: '30-01-2025', periodeFin: '31-03-2025' }, false, 'début avant l’échéancier'],
    [{ periodeDebut: '31-01-2025', periodeFin: '01-04-2025' }, false, 'fin après l’échéancier'],
    [{ periodeDebut: '30-01-2025', periodeFin: '15-03-2025' }, false, 'plus courte à la fin mais hors au début'],
    [{ periodeDebut: '15-03-2025', periodeFin: '01-02-2025' }, false, 'inversée'],
    [{ periodeDebut: '31-02-2025', periodeFin: '31-03-2025' }, false, 'jour inexistant'],
    [{ periodeDebut: '', periodeFin: '31-03-2025' }, false, 'champ vide'],
    [{ periodeDebut: ' 01-02-2025 ', periodeFin: '31-03-2025' }, true, 'espaces de bord'],
  ] as const) assert.equal(periodeSEcarte(saisie, echeancier), attendu, quoi);
});

// Lot CR-S3 (C3, B3 du contrôle de son cadrage) : pas de rappel « plus courte » quand la période saisie est exactement celle des
// jours facturés des lignes (lus dans la traçabilité, `joursFactures`), comme l'avertissement du serveur, qui ne le donne plus
// (facturation.ts, `surLesJoursFactures`) ; le rappel reste pour une période entre les deux, et sans jours facturés connus,
// comme avant. Dates de l'API sous leurs deux formes. Lectures écartées : un seul côté comparé (début égal au premier jour
// facturé, fin entre les deux : rappel retiré à tort) ; le rappel retiré pour toute période qui contient les jours facturés ;
// une comparaison de textes de formats différents ; le paramètre ignoré.
test('rappel « plus courte » et jours facturés : faux pour la période exacte des jours facturés ; vrai entre les jours facturés et l’échéancier ; sans jours facturés, comme avant', () => {
  assert.ok(FACTURATION.includes('const surLesJoursFactures = apres.periodeDebut === premierJourFacture && apres.periodeFin === dernierJourFacture;'), 'règle du serveur relevée dans facturation.ts');
  const echeancier = { debut: '2025-04-01T00:00:00.000Z', fin: '2025-06-30T00:00:00.000Z' };
  const jours = { debut: '2025-04-10', fin: '2025-06-30' };
  for (const [saisie, joursFactures, attendu, quoi] of [
    [{ periodeDebut: '10-04-2025', periodeFin: '30-06-2025' }, jours, false, 'jours facturés exactement'],
    [{ periodeDebut: '10-04-2025', periodeFin: '30-06-2025' }, { debut: '2025-04-10T00:00:00.000Z', fin: '2025-06-30T00:00:00.000Z' }, false, 'jours facturés en ISO avec heure'],
    [{ periodeDebut: '05-04-2025', periodeFin: '30-06-2025' }, jours, true, 'début entre l’échéancier et les jours facturés'],
    [{ periodeDebut: '10-04-2025', periodeFin: '29-06-2025' }, { debut: '2025-04-10', fin: '2025-06-20' }, true, 'début sur le premier jour facturé, fin entre les deux'],
    [{ periodeDebut: '01-04-2025', periodeFin: '30-06-2025' }, jours, false, 'période de l’échéancier'],
    [{ periodeDebut: '10-04-2025', periodeFin: '30-06-2025' }, null, true, 'sans jours facturés connus : comme avant'],
    [{ periodeDebut: '10-04-2025', periodeFin: '30-06-2025' }, undefined, true, 'paramètre absent : comme avant'],
    [{ periodeDebut: '31-03-2025', periodeFin: '30-06-2025' }, jours, false, 'hors de l’échéancier : pas de rappel (l’envoi la refuse)'],
  ] as const) assert.equal(periodeSEcarte(saisie, echeancier, joursFactures), attendu, quoi);
});

// ---------------------------------------------------------------------------------------------------------------------
// Réglage du texte de régularisation (§ 3.6 a ; « rendu du jeton » de la v4.1 ; E16)
// ---------------------------------------------------------------------------------------------------------------------

// Même remplacement que mentionRegularisationImprimee du serveur (première occurrence du repère, montant au format des documents,
// espace fine des milliers) ; prix de l'aperçu : 1 000,00 €. Lectures écartées : toutes les occurrences remplacées, un montant
// sans séparateur (« 1000,00 € ») ou au format monétaire d'Intl (espace insécable avant « € »), un repère laissé tel quel.
// Défaut : texte (a') de l'avis de l'expert-comptable sur #821 (K-1b Q2, « Q2: a' » de Nelson du 13-12-2026 ; lot CR-S1), à la
// place de (c).
test('aperçu du texte de régularisation : « {prix annuel} » remplacé une fois par « 1 000,00 € » (espace fine des milliers, comme fmtMontantDocument) ; texte sans repère inchangé', () => {
  assert.equal(constanteDuServeur(CALCUL, 'REPERE_PRIX_ANNUEL'), '{prix annuel}');
  assert.equal(PRIX_ANNUEL_APERCU, 1000);
  const defaut = constanteDuServeur(CALCUL, 'MENTION_REGULARISATION_PAR_DEFAUT');
  assert.equal(defaut, 'Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de {prix annuel} HT et les autres échéances de l’année.');
  assert.equal(apercuMentionRegularisation(defaut), `Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de 1${NNBSP}000,00 € HT et les autres échéances de l’année.`);
  assert.equal(apercuMentionRegularisation(defaut), `Régularisation de fin d’année : cette échéance porte l’écart d’arrondi entre le prix annuel de ${fmtMontantDocument(1000)} HT et les autres échéances de l’année.`);
  assert.equal(apercuMentionRegularisation('Ajustement annuel du contrat.'), 'Ajustement annuel du contrat.');
  assert.equal(apercuMentionRegularisation('{prix annuel} puis {prix annuel}'), `1${NNBSP}000,00 € puis {prix annuel}`, 'seule la première occurrence');
  // Un « $ » du texte n'est pas un motif de remplacement.
  assert.equal(apercuMentionRegularisation('Prix $& {prix annuel} $1'), `Prix $& 1${NNBSP}000,00 € $1`);
  // Le serveur remplace de même par une fonction (aucun motif « $ » interprété) : témoin du relevé.
  assert.ok(CALCUL.includes('texte.replace(REPERE_PRIX_ANNUEL, () => formatMontantFacture(prixAnnuelHt))'), 'mentionRegularisationImprimee relevée dans facturationCalcul.ts');
});

// ---------------------------------------------------------------------------------------------------------------------
// Facture de l'engagement restant jusqu'au terme (lot K-3a-3b, écran de #1016)
// ---------------------------------------------------------------------------------------------------------------------

// Groupes d'alertes paramétrés (N7 du contrôle du cadrage de K-3a-3b) : les codes de création sont ceux passés en paramètre, et
// eux seuls ; sans paramètre, ceux de la facture d'échéance ; les rappels ne dépendent pas du paramètre. Écarte : une liste de
// codes ignorée (CODES_ALERTE_CREATION toujours appliqués) ou ajoutée à celle de l'échéance au lieu de la remplacer (CONCORDANCE
// resterait une alerte de création pour une pièce qui ne la connaît pas).
test('groupes d’alertes : les codes de création passés en paramètre remplacent ceux de l’échéance ; rappels inchangés', () => {
  const alertes: AlerteApercu[] = ['CONCORDANCE', 'RIEN_A_FACTURER', 'RAPPEL_MENTION_DEBITS', 'DEJA_FACTUREE', 'ESCOMPTE_ABSENT'].map((code) => ({ code, message: `Message ${code}.` }));
  const parametres = groupesAlertes(alertes, ['RIEN_A_FACTURER', 'DEJA_FACTUREE']);
  assert.deepEqual(parametres.creation.map((a) => a.code), ['RIEN_A_FACTURER', 'DEJA_FACTUREE']);
  assert.deepEqual(parametres.emission.map((a) => a.code), ['CONCORDANCE', 'ESCOMPTE_ABSENT'], 'CONCORDANCE n’est plus une alerte de création');
  assert.deepEqual(parametres.rappels.map((a) => a.code), ['RAPPEL_MENTION_DEBITS']);
  const parDefaut = groupesAlertes(alertes);
  assert.deepEqual(parDefaut.creation.map((a) => a.code), ['CONCORDANCE', 'DEJA_FACTUREE'], 'sans paramètre : codes de l’échéance');
  assert.deepEqual(parDefaut.emission.map((a) => a.code), ['RIEN_A_FACTURER', 'ESCOMPTE_ABSENT']);
  assert.deepEqual(groupesAlertes(alertes, []).creation, [], 'liste vide : aucune alerte de création');
});

// B1 du contrôle du cadrage de K-3a-3b : sur le brouillon de la facture de l'engagement restant, seules la date de la facture et
// l'échéance de paiement se modifient et partent ; la période couverte et la date de la prestation suivent la résiliation (le
// serveur les refuse : REFUS_PERIODE_ENGAGEMENT, engagementRestant.ts). Écarte : une période ou une date de la prestation
// envoyées (refus 400 du serveur, alors que la saisie paraissait admise) ; une date changée non envoyée ; l'ordre des champs.
test('engagement restant : champs modifiés limités à la date de la facture et à l’échéance de paiement ; la période et la date de la prestation ne partent jamais', () => {
  assert.deepEqual([...CHAMPS_DATES_FACTURE], ['dateEmission', 'dateEcheance']);
  const initiales = mentions({ periodeDebut: '01-01-2027', periodeFin: '31-10-2027', datePrestation: '31-12-2026', dateEmission: '23-12-2026', dateEcheance: '22-01-2027' });
  const saisie = { ...initiales, periodeDebut: '02-01-2027', datePrestation: '01-01-2027', dateEmission: ' 31-12-2026 ' };
  assert.deepEqual(champsModifies(initiales, saisie, CHAMPS_DATES_FACTURE), { dateEmission: '31-12-2026' }, 'seule la date de la facture part, sans ses espaces');
  assert.deepEqual(champsModifies(initiales, { ...saisie, dateEcheance: '31-01-2027' }, CHAMPS_DATES_FACTURE), { dateEmission: '31-12-2026', dateEcheance: '31-01-2027' });
  assert.deepEqual(champsModifies(initiales, { ...initiales, periodeFin: '30-11-2027' }, CHAMPS_DATES_FACTURE), {}, 'période seule changée : rien à envoyer');
  // Témoin : les cinq champs sans le paramètre (brouillon d'une échéance).
  assert.deepEqual(champsModifies(initiales, saisie), { periodeDebut: '02-01-2027', datePrestation: '01-01-2027', dateEmission: '31-12-2026' });
});

// B1 : contrôle avant l'envoi limité au format des deux dates de la facture (pas de controleMentions) ; message du serveur pour
// des dates illisibles (REFUS_DATES de engagementRestant.ts, identique à celui de la route du brouillon). Sur cette facture, la
// date de la prestation (la date d'effet) précède la période couverte (du lendemain de l'effet au terme) : controleMentions la
// refuserait à tort. Écarte : controleMentions appliqué (refus « La date de la prestation doit tomber dans la période couverte »
// sur un brouillon valide) ; une date illisible de la période, en lecture seule, qui bloquerait l'envoi ; un jour inexistant
// admis (lecture par Date) ; l'ISO admis.
test('engagement restant : contrôle limité au format JJ-MM-AAAA de la date de la facture et de l’échéance ; la date de la prestation hors de la période couverte n’est pas refusée', () => {
  const brouillon = mentions({ periodeDebut: '01-01-2027', periodeFin: '31-10-2027', datePrestation: '31-12-2026', dateEmission: '23-12-2026', dateEcheance: '22-01-2027' });
  assert.equal(controleDatesFacture(brouillon), null);
  assert.equal(controleMentions(brouillon), refusPrestationHorsPeriode('01-01-2027', '31-10-2027'), 'témoin : controleMentions refuserait ce brouillon valide');
  for (const champ of CHAMPS_DATES_FACTURE) {
    for (const valeur of ['31-02-2027', '2027-01-22', '22/01/2027', '', '00-01-2027']) {
      assert.equal(controleDatesFacture({ ...brouillon, [champ]: valeur }), REFUS_DATES_MENTIONS, `${champ} = « ${valeur} »`);
    }
  }
  // Champs en lecture : illisibles ou inversés, ils ne bloquent pas (le serveur ne les reçoit pas).
  assert.equal(controleDatesFacture({ ...brouillon, periodeDebut: '', periodeFin: '2027-10-31', datePrestation: 'xx' }), null);
  assert.equal(controleDatesFacture({ ...brouillon, periodeDebut: '31-10-2027', periodeFin: '01-01-2027' }), null);
  assert.equal(controleDatesFacture({ ...brouillon, dateEmission: ' 31-12-2026 ' }), null, 'espaces de bord tolérées');
  assert.equal(controleDatesFacture({ ...brouillon, dateEmission: '29-02-2028' }), null, '29-02 d’une année bissextile');
  const engagement = source('src/domaines/contratsRecurrents/engagementRestant.ts');
  assert.equal(constanteDuServeur(engagement, 'REFUS_DATES'), REFUS_DATES_MENTIONS, 'même message que le serveur');
});

// Panneau des mentions de Factures (cadrage, périmètre 5 ; C4) : titre et bouton propres à la facture de l'engagement restant ;
// la date de la prestation, en lecture, se dit date d'effet de la résiliation (B1). Écarte : « Mentions de l’échéance » sur une
// pièce qui n'a pas d'échéance ; le titre de l'engagement restant servi à un brouillon d'échéance.
test('panneau des mentions : « Mentions de l’engagement restant » pour cette facture, « Mentions de l’échéance » sinon ; date de la prestation dite date d’effet de la résiliation', () => {
  assert.equal(titreMentions(true), 'Mentions de l’engagement restant');
  for (const autre of [false, undefined]) assert.equal(titreMentions(autre), 'Mentions de l’échéance', String(autre));
  assert.equal(LIBELLE_PRESTATION_ENGAGEMENT_RESTANT, 'Date de la prestation (date d’effet de la résiliation)');
  assert.equal(LIBELLES_MENTIONS.dateEmission, 'Date de la facture');
  assert.equal(LIBELLES_MENTIONS.dateEcheance, 'Échéance de paiement');
});

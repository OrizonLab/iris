// Lot K-3a-3b : écran de la facture unique de l'engagement restant jusqu'au terme (serveur livré par #1016, K-3a-3a). Règles
// d'affichage de client/src/lib/engagementRestant.ts : l'écran ne calcule aucun montant, le serveur rend tout
// (server/src/domaines/contratsRecurrents/engagementRestant.ts et engagementRestantCalcul.ts) et juge tout refus.
//
// Décisions appliquées : réponses de Nelson du 23-12-2026, « Une facture unique à la date d'effet », « Aussi pendant une
// reconduction » et « Oui, au même taux ». Cadrage K-3a-3b, périmètre 3 (bloc « Engagement restant » de l'échéancier) et 4
// (préparation de la facture unique), révisé après le contrôle de cohérence (mode 1) : N3 (seules les lignes à facturer), N6
// (statut seul, sans numéro, hors du périmètre du lecteur), N7 (groupes d'alertes paramétrés : création refusée pour
// DEJA_FACTUREE, DATE_EFFET_FUTURE et RIEN_A_FACTURER), N9 (avertissement avant la création), N11 (bouton masqué hors contrat
// actif, le plus restrictif). Textes : choix par défaut de Claude Code, à confirmer.
//
// Ce fichier doit être inscrit au script `test:unit` de client/package.json, sans quoi il n'est pas lancé (demande faite à
// Claude Code : le rédacteur des tests ne modifie pas package.json). `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : une
// date seule lue au fuseau du processus, et non telle qu'écrite, y reculerait d'un jour (le 31-12 pour un 1er janvier).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AVERTISSEMENT_CREATION_ENGAGEMENT_RESTANT, CODES_CREATION_ENGAGEMENT_RESTANT, LIBELLE_BOUTON_ENGAGEMENT_RESTANT, etatEngagementRestant, lignesAFacturer,
  preparationEngagementRestantProposee, type ApercuEngagementRestant, type LigneApercuEngagementRestant,
} from '../src/lib/engagementRestant.ts';
import { CODES_ALERTE_CREATION, CODES_RAPPEL, groupesAlertes, type AlerteApercu } from '../src/lib/factureEcheance.ts';
import type { EngagementRestantEcheancier } from '../src/lib/contratsRecurrents.ts';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const serveur = (relatif: string) => readFileSync(path.resolve(ICI, '..', '..', 'server', 'src', relatif), 'utf8');
const ENGAGEMENT_SERVEUR = serveur('domaines/contratsRecurrents/engagementRestant.ts');
const FACTURATION_SERVEUR = serveur('domaines/contratsRecurrents/facturation.ts');
const COMPOSANT = readFileSync(path.resolve(ICI, '..', 'src', 'components', 'PreparationFactureEngagementRestant.tsx'), 'utf8');
const ECHEANCIER = readFileSync(path.resolve(ICI, '..', 'src', 'components', 'EcheancierContrat.tsx'), 'utf8');

const ligne = (extra: Partial<LigneApercuEngagementRestant> = {}): LigneApercuEngagementRestant => ({
  ligneId: 'l-1', designationContrat: 'Télésurveillance', designation: 'Télésurveillance : sommes dues au titre de la période d’engagement restant à courir du 01-01-2027 au 31-10-2027 (résiliation anticipée au 31-12-2026)',
  debut: '2027-01-01', fin: '2027-10-31', montantBaseHt: 500, remiseHt: 0, montantBrutHt: 500, montantHt: 500, tauxTva: 20, totalTtc: 600, aFacturer: true, sousLigne: null, ...extra,
});

// --- Lignes affichées (N3) -------------------------------------------------------------------------------------------------
// Cadrage, périmètre 4 : « lignes à facturer » seulement ; une ligne sans rien à facturer (montant brut nul ou négatif, ligne
// au prix nul) reste au registre du serveur mais n'a pas de désignation de facture (designation null) et ne s'affiche pas.
// Écarte : toutes les lignes affichées (une ligne à 0,00 € montrée alors que la facture ne la porte pas) ; une ligne marquée à
// facturer sans désignation (réponse incohérente) affichée avec un titre vide ; l'ordre du serveur changé.
test('lignes de l’aperçu : seules les lignes à facturer, qui ont une désignation de facture, dans l’ordre du serveur', () => {
  const a = ligne({ ligneId: 'a' });
  const zero = ligne({ ligneId: 'zero', designation: null, aFacturer: false, montantBaseHt: 0, montantBrutHt: 0, montantHt: 0, totalTtc: 0 });
  const negative = ligne({ ligneId: 'negative', designation: null, aFacturer: false, montantBrutHt: -12.5, montantHt: 0, totalTtc: 0 });
  const b = ligne({ ligneId: 'b', tauxTva: 10, montantHt: 0.01, totalTtc: 0.01 });
  const sansDesignation = ligne({ ligneId: 'sans-designation', designation: null, aFacturer: true });
  const nonAFacturer = ligne({ ligneId: 'non-a-facturer', aFacturer: false });
  assert.deepEqual(lignesAFacturer([zero, a, negative, sansDesignation, b, nonAFacturer]).map((l) => l.ligneId), ['a', 'b']);
  assert.deepEqual(lignesAFacturer([zero, negative]), [], 'rien à facturer : aucune ligne');
  assert.deepEqual(lignesAFacturer([]), []);
  // Objets reçus, non recomposés.
  assert.equal(lignesAFacturer([a])[0], a);
});

// --- Phrase de l'échéancier (N6, N8) ---------------------------------------------------------------------------------------
// Cadrage, périmètre 3 : bloc « Engagement restant » quand l'échéancier rend `engagementRestant` : le terme, puis la facture
// vivante (numéro, ou brouillon sans numéro, et statut) ; hors du périmètre du lecteur, le serveur rend id et numéro nuls et un
// statut réduit à BROUILLON ou EMISE : statut seul, sans numéro. Terme en JJ-MM-AAAA tel qu'écrit (date seule ou minuit UTC).
// Écarte : un numéro affiché hors du périmètre ; un code de statut (BROUILLON, EMISE) ou un libellé capitalisé au milieu de la
// phrase ; une date ISO ou reculée d'un jour au fuseau du processus ; « pas encore facturé » quand une facture existe.
test('état de l’engagement restant : terme en JJ-MM-AAAA ; pas encore facturé ; brouillon ; facture n° et statut ; hors du périmètre, statut seul sans numéro', () => {
  const debut = 'Engagement restant facturé jusqu’au terme, le 31-12-2027, par une facture unique';
  const etat = (facture: EngagementRestantEcheancier['facture'], terme = '2027-12-31') => etatEngagementRestant({ terme, facture });
  assert.equal(etat(null), `${debut} : pas encore facturé.`);
  assert.equal(etat({ id: 'f-1', numero: null, statut: 'BROUILLON' }), `${debut} : facture brouillon.`);
  assert.equal(etat({ id: 'f-1', numero: 'FA-2027-0012', statut: 'EMISE' }), `${debut} : facture n° FA-2027-0012, émise.`);
  assert.equal(etat({ id: 'f-1', numero: 'FA-2027-0012', statut: 'REGLEE' }), `${debut} : facture n° FA-2027-0012, réglée.`);
  // Hors du périmètre du lecteur : identifiant et numéro nuls, statut réduit.
  assert.equal(etat({ id: null, numero: null, statut: 'EMISE' }), `${debut} : facture émise.`);
  assert.equal(etat({ id: null, numero: null, statut: 'BROUILLON' }), `${debut} : facture brouillon.`);
  // Terme rendu en date-heure (minuit UTC), un 1er janvier : le jour écrit, sans recul au 31-12.
  assert.equal(etat(null, '2028-01-01T00:00:00.000Z'), 'Engagement restant facturé jusqu’au terme, le 01-01-2028, par une facture unique : pas encore facturé.');
  for (const facture of [null, { id: 'f', numero: 'FA-1', statut: 'EMISE' }, { id: null, numero: null, statut: 'BROUILLON' }]) {
    const texte = etat(facture);
    assert.doesNotMatch(texte, /\d{4}-\d{2}-\d{2}|BROUILLON|EMISE|REGLEE|null|undefined/, texte);
  }
});

// --- Bouton « Préparer la facture de l'engagement restant » (N11) ------------------------------------------------------------
// Cadrage, périmètre 3 : sans facture vivante, le bouton, pour les comptes qui facturent, contrat non annulé ; N11 retient le
// plus restrictif : contrat actif seulement (un contrat terminé ne le propose pas). Le serveur reste juge (gardes de la facture
// d'échéance, refus du calcul). Écarte : le bouton proposé à un compte qui ne facture pas, sur un contrat terminé ou annulé,
// quand une facture vivante existe (brouillon ou émise, même hors du périmètre du lecteur), ou sans le choix noté.
test('préparation proposée : compte qui facture, contrat actif, aucune facture vivante ; jamais sans le choix noté', () => {
  const sansFacture: EngagementRestantEcheancier = { terme: '2027-12-31', facture: null };
  assert.equal(preparationEngagementRestantProposee(sansFacture, true, true), true);
  assert.equal(preparationEngagementRestantProposee(sansFacture, false, true), false, 'compte qui ne facture pas');
  assert.equal(preparationEngagementRestantProposee(sansFacture, true, false), false, 'contrat terminé ou annulé');
  assert.equal(preparationEngagementRestantProposee(sansFacture, false, false), false);
  for (const facture of [{ id: 'f', numero: null, statut: 'BROUILLON' }, { id: 'f', numero: 'FA-1', statut: 'EMISE' }, { id: null, numero: null, statut: 'EMISE' }, { id: null, numero: null, statut: 'BROUILLON' }]) {
    assert.equal(preparationEngagementRestantProposee({ terme: '2027-12-31', facture }, true, true), false, `facture vivante ${JSON.stringify(facture)}`);
  }
  for (const absent of [null, undefined]) assert.equal(preparationEngagementRestantProposee(absent, true, true), false, `sans le choix (${String(absent)})`);
  assert.equal(LIBELLE_BOUTON_ENGAGEMENT_RESTANT, 'Préparer la facture de l’engagement restant');
  // L'échéancier passe le droit de facturer et le statut actif du contrat (et non « non annulé »).
  assert.match(ECHEANCIER, /preparationEngagementRestantProposee\(engagementRestant, peutFacturer, contratActif\)/);
  assert.match(readFileSync(path.resolve(ICI, '..', 'src', 'pages', 'ContratRecurrentDetail.tsx'), 'utf8'), /contratActif=\{actif\}/);
});

// --- Groupes d'alertes de l'aperçu (N7) -------------------------------------------------------------------------------------
// Cadrage, périmètre 4 : « création refusée : DEJA_FACTUREE, DATE_EFFET_FUTURE, RIEN_A_FACTURER ; émission refusée : les autres ;
// rappels : RAPPEL_MENTION_DEBITS ». Les trois codes de création sont relevés dans la route de l'aperçu du serveur, qui les
// refuse aussi à la création (409) ; les autres viennent d'alertesMentionsEtDebits (facturation.ts), refusés à l'émission
// seulement. Écarte : les codes de création de la facture d'échéance (CODES_ALERTE_CREATION), qui rangeraient DATE_EFFET_FUTURE
// et RIEN_A_FACTURER dans « émission » et laisseraient le bouton de création actif sur un refus certain ; une alerte des
// mentions rangée dans « création » (qui bloquerait un brouillon que le serveur accepte) ; le rappel rangé dans « émission ».
test('alertes de l’aperçu : DEJA_FACTUREE, DATE_EFFET_FUTURE et RIEN_A_FACTURER refusent la création, les alertes des mentions l’émission, RAPPEL_MENTION_DEBITS est un rappel ; codes relevés dans le serveur', () => {
  const route = ENGAGEMENT_SERVEUR.slice(ENGAGEMENT_SERVEUR.indexOf("'/api/contrats-recurrents/:id/engagement-restant/apercu-facture'"));
  assert.ok(route.length < ENGAGEMENT_SERVEUR.length, 'route de l’aperçu relevée');
  const codesRoute = [...route.slice(0, route.indexOf('return {')).matchAll(/alertes\.push\(\{ code: '([A-Z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(codesRoute, ['DEJA_FACTUREE', 'DATE_EFFET_FUTURE', 'RIEN_A_FACTURER'], 'codes propres à l’aperçu de la facture de l’engagement restant (témoin du relevé)');
  assert.ok(route.includes('alertes: [...alertes, ...await alertesMentionsEtDebits(tx)]'), 'les alertes des mentions et des débits suivent');
  assert.deepEqual([...CODES_CREATION_ENGAGEMENT_RESTANT], codesRoute);
  const debut = FACTURATION_SERVEUR.indexOf('export async function alertesMentionsEtDebits');
  const codesMentions = [...FACTURATION_SERVEUR.slice(debut, FACTURATION_SERVEUR.indexOf('\n}\n', debut)).matchAll(/code: '([A-Z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(codesMentions, ['MENTIONS_LEGALES_ABSENTES', 'ESCOMPTE_ABSENT', 'OPTION_DEBITS_NON_RENSEIGNEE', 'RAPPEL_MENTION_DEBITS'], 'codes des mentions et des débits (témoin du relevé)');

  const alertes: AlerteApercu[] = [...codesRoute, ...codesMentions, 'CODE_FUTUR'].map((code, rang) => ({ code, message: `Message ${rang} du serveur : ${code} (31-12-2026).` }));
  // Ordre mêlé : un code d'émission d'abord, le rappel au milieu.
  const recues = [alertes[3], alertes[2], alertes[6], alertes[0], alertes[4], alertes[7], alertes[1], alertes[5]];
  const groupes = groupesAlertes(recues, CODES_CREATION_ENGAGEMENT_RESTANT);
  assert.deepEqual(groupes.creation, [alertes[2], alertes[0], alertes[1]], 'création : RIEN_A_FACTURER, DEJA_FACTUREE, DATE_EFFET_FUTURE, dans l’ordre reçu');
  assert.deepEqual(groupes.emission, [alertes[3], alertes[4], alertes[7], alertes[5]], 'émission : les trois alertes des mentions et le code inconnu, dans l’ordre reçu');
  assert.deepEqual(groupes.rappels, [alertes[6]], 'rappel : RAPPEL_MENTION_DEBITS');
  assert.equal(groupes.creation.length + groupes.emission.length + groupes.rappels.length, recues.length, 'chaque alerte dans un seul groupe');
  // Lecture écartée : les codes de création de la facture d'échéance rangeraient DATE_EFFET_FUTURE et RIEN_A_FACTURER dans
  // « émission ».
  assert.deepEqual(groupesAlertes(recues).creation.map((a) => a.code), ['DEJA_FACTUREE'], 'témoin : groupes de la facture d’échéance');
  assert.ok(!CODES_ALERTE_CREATION.includes('DATE_EFFET_FUTURE') && !CODES_ALERTE_CREATION.includes('RIEN_A_FACTURER'));
  assert.ok(CODES_RAPPEL.includes('RAPPEL_MENTION_DEBITS'));
  // Le composant range les alertes avec les codes de l'engagement restant, n'affiche que les lignes à facturer, et désactive la
  // création tant qu'une alerte de création est rendue.
  assert.match(COMPOSANT, /groupesAlertes\(apercu\?\.alertes \?\? \[\], CODES_CREATION_ENGAGEMENT_RESTANT\)/);
  assert.match(COMPOSANT, /lignesAFacturer\(apercu\.lignes\)/);
  assert.match(COMPOSANT, /disabled=\{[^}]*alertes\.creation\.length > 0[^}]*\}/);
});

// --- Création du brouillon ----------------------------------------------------------------------------------------------------
// Cadrage, périmètre 4 : POST …/engagement-restant/facture avec la date de la facture, l'échéance de paiement et le total HT
// lu dans l'aperçu (`totalHtAttendu`), rien d'autre : ni période ni date de la prestation (elles suivent la résiliation, le
// serveur les fixe) ; 409 : aperçu et fiche relus. Avertissement N9 : le brouillon fige la résiliation jusqu'à son abandon ; la
// facture émise, durablement. Écarte : un total recalculé par l'écran ; une période ou une date de la prestation envoyées ;
// l'avertissement de la facture d'échéance (« fige le contrat ») ; un brouillon présenté comme définitif.
test('création : corps limité aux deux dates et au total HT de l’aperçu, 409 relu ; avertissement N9 mot pour mot', () => {
  assert.match(COMPOSANT, /const corps = \{ dateEmission: dates\.dateEmission\.trim\(\), dateEcheance: dates\.dateEcheance\.trim\(\), totalHtAttendu: apercu\.totalHt \};/);
  assert.match(COMPOSANT, /apiFetch\(`\$\{chemin\}\/facture`, \{ method: 'POST', body: JSON\.stringify\(corps\) \}\)/);
  assert.match(COMPOSANT, /const chemin = `\/contrats-recurrents\/\$\{encodeURIComponent\(contratId\)\}\/engagement-restant`;/);
  assert.match(COMPOSANT, /apiFetch\(`\$\{chemin\}\/apercu-facture`\)/);
  assert.match(COMPOSANT, /if \(res\.status === 409\) relire\(\);/);
  assert.doesNotMatch(COMPOSANT, /periodeDebut:|periodeFin:|datePrestation:/, 'ni période ni date de la prestation envoyées');
  // Le serveur exige le total de l'aperçu sous ce nom (route de création).
  assert.ok(ENGAGEMENT_SERVEUR.includes('req.body?.totalHtAttendu'), 'totalHtAttendu lu par la route de création');
  assert.equal(AVERTISSEMENT_CREATION_ENGAGEMENT_RESTANT, 'Une fois créé, le brouillon fige la résiliation : elle ne s’annule plus, le contrat ne s’annule plus et aucune ligne ne s’ajoute. Un brouillon créé par erreur s’abandonne depuis l’écran Factures, avec un motif ; une facture émise fige la résiliation durablement.');
});

// --- Forme de l'aperçu ----------------------------------------------------------------------------------------------------------
// Les champs que l'écran lit dans l'aperçu (type ApercuEngagementRestant) sont ceux que la route du serveur rend : un champ
// renommé d'un côté sans l'autre laisserait un bloc vide. Écarte : un champ lu par l'écran que le serveur ne rend pas.
test('aperçu : chaque champ lu par l’écran est rendu par la route du serveur', () => {
  const route = ENGAGEMENT_SERVEUR.slice(ENGAGEMENT_SERVEUR.indexOf("'/api/contrats-recurrents/:id/engagement-restant/apercu-facture'"), ENGAGEMENT_SERVEUR.indexOf("'/api/contrats-recurrents/:id/engagement-restant/facture'"));
  const rendu = route.slice(route.indexOf('return {'));
  const exemple: ApercuEngagementRestant = {
    aujourdhui: '', effet: '', terme: '', dateAuPlusTot: '', facture: null, lignes: [ligne()], totalHt: 0, totalTva: 0, totalTtc: 0, ventilationTva: [],
    mentions: { periodeDebut: null, periodeFin: null, datePrestation: '' }, mentionResiliation: '', alertes: [],
  };
  for (const cle of Object.keys(exemple)) assert.match(rendu, new RegExp(`\\b${cle}(:|,)`), `champ de l’aperçu « ${cle} »`);
  for (const cle of Object.keys(exemple.mentions)) assert.match(rendu, new RegExp(`\\b${cle}:`), `mention « ${cle} »`);
  for (const cle of Object.keys(ligne())) assert.match(rendu, new RegExp(`\\b${cle}:`), `champ d’une ligne « ${cle} »`);
});

// --- « L'engagement restant » à la place de « l'échéance » (B4 du contrôle du cadrage) --------------------------------------
// Pour une facture `engagementRestant`, qui n'a pas d'échéance : rien après l'annulation dans la liste (au lieu de « ; l’échéance
// reste facturée ») ; avoir partiel : « ne libère pas l’engagement restant : il reste facturé et ne pourra pas être refacturé » ;
// abandon : aide et message « l’engagement restant redevient à facturer ». Les textes de la facture d'échéance restent pour les
// autres pièces. Relevé dans les sources (le parcours contrats-recurrents-engagement-restant.spec.ts joue l'abandon dans le
// navigateur ; l'avoir partiel et l'annulation demandent une facture émise). Écarte : « l’échéance » servi à cette facture ; le
// texte de l'engagement restant servi à une facture d'échéance.
test('B4 : pour la facture de l’engagement restant, ni « l’échéance reste facturée » après l’annulation, ni « l’échéance » dans l’avoir partiel et l’abandon ; textes de l’échéance inchangés sinon', () => {
  const src = (relatif: string) => readFileSync(path.resolve(ICI, '..', 'src', relatif), 'utf8');
  assert.match(src('components/FacturesListe.tsx'), /const suiteEcheance = \(facture: Facture\) => \(facture\.origine === 'CONTRAT_RECURRENT' && !facture\.engagementRestant \? ' ; l’échéance reste facturée' : ''\);/);
  const avoirPartiel = src('components/FacturesAvoirPartiel.tsx');
  assert.ok(avoirPartiel.includes("Un avoir partiel ne libère pas {factureAvoir.engagementRestant ? 'l’engagement restant : il reste facturé' : 'l’échéance : elle reste facturée'} et ne pourra pas être refacturé{factureAvoir.engagementRestant ? '' : 'e'} ;"), 'avoir partiel : texte de l’engagement restant, accordé au masculin');
  const abandon = src('components/AbandonBrouillonEcheance.tsx');
  assert.ok(abandon.includes("export const AIDE_ABANDON_BROUILLON_ENGAGEMENT_RESTANT = 'L’abandon est définitif : le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et l’engagement restant redevient à facturer. Le motif est écrit au journal de la facture.';"));
  assert.ok(abandon.includes("export const AIDE_ABANDON_BROUILLON = 'L’abandon est définitif : le brouillon reste visible, sans numéro, avec le statut « Abandonnée », et son échéance redevient à facturer. Le motif est écrit au journal de la facture.';"), 'aide de l’échéance inchangée');
  assert.match(abandon, /aide=\{engagementRestant \? AIDE_ABANDON_BROUILLON_ENGAGEMENT_RESTANT : AIDE_ABANDON_BROUILLON\}/);
  const factures = src('pages/Factures.tsx');
  assert.ok(factures.includes("engagementRestant={factureAbandon.engagementRestant === true}"));
  assert.ok(factures.includes("factureAbandon.engagementRestant ? 'Brouillon abandonné : l’engagement restant redevient à facturer.' : 'Brouillon abandonné : son échéance redevient à facturer.'"));
});

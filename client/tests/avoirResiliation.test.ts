// Lot K-3a-2b : avoir de la part d'une période facturée au-delà de la date d'effet d'une résiliation (« La lister jusqu'à son
// avoir », réponse de Nelson du 22-12-2026 ; avoirs déjà émis : option recommandée « Seulement ceux que je désigne », codée en
// attendant la réponse de Nelson à la carte du 23-12-2026, choix par défaut, à confirmer).
// Textes de client/src/lib/avoirResiliation.ts : l'écran n'additionne rien, le serveur calcule tout
// (server/src/domaines/contratsRecurrents/avoirResiliationCalcul.ts) ; ces fonctions ne font que mettre en forme ce qu'il rend.
// Textes : choix par défaut de Claude Code, à confirmer ; avertissement des avoirs déjà émis repris de l'avis de
// l'expert-comptable sur le cadrage (QA, options (c) et (d) : aucun avoir déduit sans être désigné).
//
// `test:unit` tourne avec TZ=Pacific/Gambier (UTC−9) : une date seule lue au fuseau du processus, et non telle qu'écrite,
// s'y verrait (la veille ; le 31-12 pour un 1er janvier). Les montants suivent le format français de fmtMontantDocument :
// espace fine insécable (U+202F) entre les milliers, virgule décimale, deux décimales, « € » après une espace.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LIBELLE_BOUTON_AVOIR_RESILIATION, aPartirDuLisible, avertissementAvoirsAnterieurs, mentionCreditee, messageApresAvoir, partCreditee, resteApresLisible,
  type AvoirAnterieurApercu,
} from '../src/lib/avoirResiliation.ts';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const SERVEUR = path.resolve(ICI, '..', '..', 'server', 'src', 'domaines', 'contratsRecurrents');
const FINE = '\u202f';
const avoir = (numero: string | null, id = `a-${numero ?? 'sans'}`): AvoirAnterieurApercu => ({ id, numero, dateEmission: '2026-03-02T10:00:00.000Z', totalHt: 10, totalTva: 2, totalTtc: 12 });

// Le refus de la facture d'une période au-delà de la date d'effet et l'avertissement de la résiliation (serveur) renvoient au
// bouton par son libellé, entre guillemets : le bouton de la fiche doit porter ce libellé, au caractère près (apostrophe
// typographique comprise), sans quoi le message désigne un bouton introuvable.
test('le libellé du bouton est celui que citent le refus de facturation et l’avertissement de la résiliation du serveur, au caractère près', () => {
  assert.equal(LIBELLE_BOUTON_AVOIR_RESILIATION, 'Créditer la part après la date d’effet');
  const calcul = readFileSync(path.join(SERVEUR, 'facturationCalcul.ts'), 'utf8');
  const resiliation = readFileSync(path.join(SERVEUR, 'resiliation.ts'), 'utf8');
  const cite = `(« ${LIBELLE_BOUTON_AVOIR_RESILIATION} »)`;
  assert.ok(calcul.includes(cite), 'facturationCalcul.ts cite le bouton (refus de la facture d’une période au-delà de la date d’effet)');
  // Depuis K-3a-3a, un troisième avertissement (facturation jusqu'au terme : part après le terme) cite aussi le bouton.
  assert.equal(resiliation.split(cite).length - 1, 3, 'resiliation.ts cite le bouton dans ses trois avertissements (une période, plusieurs périodes, jusqu’au terme)');
});

// Réponse « La lister jusqu'à son avoir » : avant la date d'effet, l'échéancier dit à partir de quel jour l'avoir est possible.
// Date ISO à minuit UTC et date seule : le jour écrit, et non la veille du fuseau UTC−9.
test('à partir de quand l’avoir est possible : le jour de la date d’effet en JJ-MM-AAAA, tel qu’écrit et non la veille du fuseau', () => {
  assert.equal(aPartirDuLisible('2026-06-23'), 'Avoir de la part après la date d’effet possible à partir du 23-06-2026.');
  assert.equal(aPartirDuLisible('2026-01-01T00:00:00.000Z'), 'Avoir de la part après la date d’effet possible à partir du 01-01-2026.');
});

// Reste dû après l'avoir, rendu par le serveur (resteDuApres) : négatif, un trop-perçu à rembourser (cas E1 réglé de l'avis de
// l'expert-comptable : 601,23 € TTC crédités sur une facture soldée) ; nul, facture soldée ; positif, reste dû (E1 non réglé :
// 556,24 €). Le signe décide du texte ; le montant affiché est sa valeur absolue, au format français.
test('reste dû après l’avoir : trop-perçu à rembourser s’il est négatif, facture soldée s’il est nul, reste dû sinon, au format français', () => {
  assert.equal(resteApresLisible(-601.23), 'Trop-perçu à rembourser au client après l’avoir : 601,23 €.');
  assert.equal(resteApresLisible(556.24), 'Reste dû sur la facture après l’avoir : 556,24 €.');
  assert.equal(resteApresLisible(0), 'La facture est soldée après l’avoir.');
  // Milliers et centime : l'espace fine insécable sépare les milliers, deux décimales toujours.
  assert.equal(resteApresLisible(-1157.4), `Trop-perçu à rembourser au client après l’avoir : 1${FINE}157,40 €.`);
  assert.equal(resteApresLisible(0.01), 'Reste dû sur la facture après l’avoir : 0,01 €.');
  assert.equal(resteApresLisible(-0.01), 'Trop-perçu à rembourser au client après l’avoir : 0,01 €.');
});

// QA de l'avis de l'expert-comptable sur le cadrage, option recommandée « Seulement ceux que je désigne » (question à Nelson
// sans réponse ; choix par défaut, à confirmer) : un avoir déjà émis
// sur la facture n'est déduit que s'il est désigné ; l'écran le dit, au singulier ou au pluriel, avec les numéros dans l'ordre
// rendu par le serveur ; rien sans avoir antérieur.
test('avoirs déjà émis sur la facture : aucun avertissement sans avoir ; au singulier, « désignez-le » ; au pluriel, « désignez ceux qui » ; numéro absent écrit « — »', () => {
  assert.equal(avertissementAvoirsAnterieurs([]), '');
  assert.equal(avertissementAvoirsAnterieurs([avoir('AV-2026-0004')]),
    'Cette facture porte déjà l’avoir n° AV-2026-0004 : s’il crédite déjà la part après la date d’effet, désignez-le ; sinon, il reste acquis au client.');
  assert.equal(avertissementAvoirsAnterieurs([avoir('AV-2026-0004'), avoir('AV-2026-0007')]),
    'Cette facture porte déjà les avoirs n° AV-2026-0004, n° AV-2026-0007 : désignez ceux qui créditent déjà la part après la date d’effet ; les autres restent acquis au client.');
  assert.equal(avertissementAvoirsAnterieurs([avoir(null)]),
    'Cette facture porte déjà l’avoir n° — : s’il crédite déjà la part après la date d’effet, désignez-le ; sinon, il reste acquis au client.');
});

// Ligne figée de l'échéancier une fois la part créditée : par un avoir (numéro et HT crédité de la ligne, au format français),
// par un avoir hors du périmètre du lecteur (numéro non rendu par le serveur : « un avoir »), ou sans avoir (cas E7 de l'avis :
// un avoir désigné couvrait déjà tout ; cas d'une ligne à 0,00 €). La date est celle de l'effet, tel qu'écrit.
test('mention d’une ligne créditée : par l’avoir n° et son HT, par « un avoir » quand le numéro n’est pas rendu, ou notée créditée sans avoir', () => {
  assert.equal(mentionCreditee({ avoirId: 'x', avoirNumero: 'AV-2026-0012', avecAvoir: true, montantCrediteHt: 501.03, effetLe: '2026-06-23' }),
    'part après le 23-06-2026 créditée par l’avoir n° AV-2026-0012 (501,03 € HT)');
  assert.equal(mentionCreditee({ avoirId: null, avoirNumero: null, avecAvoir: true, montantCrediteHt: 1234.5, effetLe: '2026-01-01T00:00:00.000Z' }),
    `part après le 01-01-2026 créditée par un avoir (1${FINE}234,50 € HT)`);
  assert.equal(mentionCreditee({ avoirId: null, avoirNumero: null, avecAvoir: false, montantCrediteHt: 0, effetLe: '2025-12-29' }),
    'part après le 29-12-2025 notée créditée sans avoir');
  // Sans avoir, le montant n'est pas affiché, même s'il était rendu non nul.
  assert.doesNotMatch(mentionCreditee({ avoirId: null, avoirNumero: null, avecAvoir: false, montantCrediteHt: 12, effetLe: '2025-12-29' }), /€/);
});

// Message après l'émission (réponse 201 du serveur : { avoir, sansAvoir }) : numéro et TTC de l'avoir émis, ou crédit noté sans
// avoir quand le serveur n'en a émis aucun (sansAvoir vrai, avoir nul).
test('message après l’émission : avoir n° et son TTC au format français, ou part notée créditée sans avoir', () => {
  assert.equal(messageApresAvoir({ avoir: { numero: 'AV-2026-0012', totalTtc: 601.23 }, sansAvoir: false }),
    'Avoir n° AV-2026-0012 émis : 601,23 € TTC. Il se retrouve dans Factures.');
  assert.equal(messageApresAvoir({ avoir: { numero: 'AV-2026-0013', totalTtc: 1097.47 }, sansAvoir: false }),
    `Avoir n° AV-2026-0013 émis : 1${FINE}097,47 € TTC. Il se retrouve dans Factures.`);
  assert.equal(messageApresAvoir({ avoir: { numero: null, totalTtc: 0.01 }, sansAvoir: false }), 'Avoir n° — émis : 0,01 € TTC. Il se retrouve dans Factures.');
  const sansAvoir = 'Rien n’était à créditer : la part après la date d’effet est notée créditée, sans avoir.';
  assert.equal(messageApresAvoir({ avoir: null, sansAvoir: true }), sansAvoir);
  assert.equal(messageApresAvoir({ avoir: null, sansAvoir: false }), sansAvoir);
});

// --- Facturation jusqu'au terme (lot K-3a-3b, B3 du contrôle du cadrage) ---------------------------------------------------
// Avec la facturation de l'engagement restant jusqu'au terme (#1016), la borne des sommes dues est le terme : l'avoir crédite ce
// qui a été facturé après le terme, et non après la date d'effet. Les textes le disent quand l'aperçu (`termeLe`) ou l'échéancier
// (`engagementRestant.terme`) rend un terme ; sans terme, ils restent ceux de K-3a-2b. Le libellé du bouton ne change pas (N-2 de
// #1017 : les textes du serveur le citent). Écarte : « après la date d'effet » servi avec un terme (l'avoir crédite moins que ce
// que le texte annonce) ; « après le terme » servi sans terme ; un terme vide ('') pris pour un terme ; le libellé du bouton changé.
test('part créditée : après le terme de l’engagement avec la facturation jusqu’au terme, après la date d’effet sinon ; bouton inchangé', () => {
  assert.equal(partCreditee('2027-12-31'), 'la part après le terme de l’engagement');
  assert.equal(partCreditee('2027-12-31T00:00:00.000Z'), 'la part après le terme de l’engagement');
  for (const sans of [null, undefined, '']) assert.equal(partCreditee(sans), 'la part après la date d’effet', `sans terme (${JSON.stringify(sans)})`);
  assert.equal(LIBELLE_BOUTON_AVOIR_RESILIATION, 'Créditer la part après la date d’effet', 'libellé du bouton inchangé (N-2 de #1017)');
});

// À partir de quand l'avoir est possible (la date rendue par le serveur, `aPartirDu`, telle qu'écrite) : seul le nom de la part
// change avec un terme. Écarte : la date du terme mise à la place de `aPartirDu` ; un recul d'un jour au fuseau UTC−9.
test('à partir de quand l’avoir est possible, avec un terme : « Avoir de la part après le terme de l’engagement possible à partir du JJ-MM-AAAA. »', () => {
  assert.equal(aPartirDuLisible('2026-11-30', '2027-10-31'), 'Avoir de la part après le terme de l’engagement possible à partir du 30-11-2026.');
  assert.equal(aPartirDuLisible('2027-01-01T00:00:00.000Z', '2027-12-31'), 'Avoir de la part après le terme de l’engagement possible à partir du 01-01-2027.');
  assert.equal(aPartirDuLisible('2026-06-23', null), 'Avoir de la part après la date d’effet possible à partir du 23-06-2026.');
  assert.equal(aPartirDuLisible('2026-06-23', undefined), aPartirDuLisible('2026-06-23'));
});

// Avoirs déjà émis et message après l'émission, avec un terme : même phrase, part après le terme. Le message d'un avoir émis ne
// nomme pas la part : il ne change pas. Écarte : « date d'effet » restée dans l'un des textes avec un terme.
test('avoirs déjà émis et message après l’émission, avec un terme : la part après le terme de l’engagement ; message d’un avoir émis inchangé', () => {
  const terme = '2027-10-31';
  assert.equal(avertissementAvoirsAnterieurs([], terme), '');
  assert.equal(avertissementAvoirsAnterieurs([avoir('AV-2027-0004')], terme),
    'Cette facture porte déjà l’avoir n° AV-2027-0004 : s’il crédite déjà la part après le terme de l’engagement, désignez-le ; sinon, il reste acquis au client.');
  assert.equal(avertissementAvoirsAnterieurs([avoir('AV-2027-0004'), avoir(null)], terme),
    'Cette facture porte déjà les avoirs n° AV-2027-0004, n° — : désignez ceux qui créditent déjà la part après le terme de l’engagement ; les autres restent acquis au client.');
  assert.equal(avertissementAvoirsAnterieurs([avoir('AV-2027-0004')], null), avertissementAvoirsAnterieurs([avoir('AV-2027-0004')]), 'sans terme : texte de K-3a-2b');
  for (const r of [{ avoir: null, sansAvoir: true }, { avoir: null, sansAvoir: false }]) {
    assert.equal(messageApresAvoir(r, terme), 'Rien n’était à créditer : la part après le terme de l’engagement est notée créditée, sans avoir.');
  }
  assert.equal(messageApresAvoir({ avoir: { numero: 'AV-2027-0012', totalTtc: 1234.5 }, sansAvoir: false }, terme), `Avoir n° AV-2027-0012 émis : 1${FINE}234,50 € TTC. Il se retrouve dans Factures.`);
});

// Mention d'une ligne figée créditée (B3) : la borne rendue par le serveur (`borneLe`, depuis #1016), suivie de « (terme de
// l'engagement) » quand elle diffère de la date d'effet ; égale à la date d'effet (résiliation sans le choix) ou absente (réponse
// d'avant #1016) : la date d'effet, sans ajout. Comparaison au jour (date seule ou minuit UTC). Écarte : la date d'effet affichée
// alors que la part créditée suit le terme ; « (terme de l'engagement) » ajouté quand la borne est la date d'effet (formes
// différentes du même jour comprises) ; un recul d'un jour au fuseau UTC−9 (borne au 1er janvier).
test('mention d’une ligne créditée : la borne des sommes dues, suivie de « (terme de l’engagement) » quand elle diffère de la date d’effet ; sans ajout quand elle lui est égale ou absente', () => {
  assert.equal(mentionCreditee({ avoirId: 'x', avoirNumero: 'AV-2027-0012', avecAvoir: true, montantCrediteHt: 150, effetLe: '2026-11-30', borneLe: '2027-10-31' }),
    'part après le 31-10-2027 (terme de l’engagement) créditée par l’avoir n° AV-2027-0012 (150,00 € HT)');
  assert.equal(mentionCreditee({ avoirId: null, avoirNumero: null, avecAvoir: true, montantCrediteHt: 0.01, effetLe: '2026-11-30', borneLe: '2028-01-01' }),
    'part après le 01-01-2028 (terme de l’engagement) créditée par un avoir (0,01 € HT)');
  assert.equal(mentionCreditee({ avoirId: null, avoirNumero: null, avecAvoir: false, montantCrediteHt: 0, effetLe: '2026-11-30', borneLe: '2027-10-31' }),
    'part après le 31-10-2027 (terme de l’engagement) notée créditée sans avoir');
  // Borne égale à la date d'effet, sous deux formes du même jour : la date d'effet, sans ajout.
  assert.equal(mentionCreditee({ avoirId: 'x', avoirNumero: 'AV-2027-0013', avecAvoir: true, montantCrediteHt: 501.03, effetLe: '2026-06-23T00:00:00.000Z', borneLe: '2026-06-23' }),
    'part après le 23-06-2026 créditée par l’avoir n° AV-2027-0013 (501,03 € HT)');
  assert.equal(mentionCreditee({ avoirId: null, avoirNumero: null, avecAvoir: false, montantCrediteHt: 0, effetLe: '2026-06-23', borneLe: '2026-06-23T00:00:00.000Z' }),
    'part après le 23-06-2026 notée créditée sans avoir');
  // Réponse d'avant #1016, sans borne : la date d'effet.
  assert.equal(mentionCreditee({ avoirId: 'x', avoirNumero: 'AV-2026-0012', avecAvoir: true, montantCrediteHt: 501.03, effetLe: '2026-06-23' }),
    'part après le 23-06-2026 créditée par l’avoir n° AV-2026-0012 (501,03 € HT)');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ciblesEncorePossibles, ciblesProposees, questionAnnulation, texteCible, type DevisAConvertir } from '../src/lib/ciblesDevis.ts';
import { INFORMATION_SANS_ACOMPTE, informationAcompte } from '../src/lib/acompteDevis.ts';

// Lot 4 suite : au plus deux conversions par devis, de types différents.
const conversion = (cibleType: string, rang = 1) => ({ cibleType, cibleId: `${cibleType}-1`, rang });

test('un devis sans conversion propose les trois cibles', () => {
  assert.deepEqual(ciblesEncorePossibles([]), ['CHANTIER', 'INTERVENTION', 'CONTRAT']);
});

test('après une conversion, les deux autres types restent proposés', () => {
  assert.deepEqual(ciblesEncorePossibles([conversion('CHANTIER')]), ['INTERVENTION', 'CONTRAT']);
  assert.deepEqual(ciblesEncorePossibles([conversion('CONTRAT')]), ['CHANTIER', 'INTERVENTION']);
  assert.deepEqual(ciblesEncorePossibles([conversion('INTERVENTION')]), ['CHANTIER', 'CONTRAT']);
});

test('après deux conversions, plus rien n’est proposé', () => {
  assert.deepEqual(ciblesEncorePossibles([conversion('CHANTIER'), conversion('CONTRAT', 2)]), []);
  assert.deepEqual(ciblesEncorePossibles([conversion('INTERVENTION'), conversion('CHANTIER', 2)]), []);
});

test('la question d’annulation dit ce qui sera annulé avec le devis', () => {
  assert.equal(questionAnnulation([]), 'Motif de l’annulation de ce devis ?');
  assert.equal(questionAnnulation([conversion('CHANTIER')]), 'L’annulation de ce devis annule aussi son chantier.\nMotif de l’annulation de ce devis ?');
  assert.equal(questionAnnulation([conversion('INTERVENTION'), conversion('CONTRAT', 2)]),
    'L’annulation de ce devis annule aussi son contrat de maintenance et les visites non réalisées de ce contrat, son intervention.\nMotif de l’annulation de ce devis ?');
  assert.equal(questionAnnulation([conversion('CONTRAT'), conversion('CHANTIER', 2)]),
    'L’annulation de ce devis annule aussi son chantier, son contrat de maintenance et les visites non réalisées de ce contrat.\nMotif de l’annulation de ce devis ?');
});

test('chaque cible a sa ligne, avant et après l’annulation du devis', () => {
  assert.equal(texteCible('CHANTIER', false), 'Chantier issu de ce devis');
  assert.equal(texteCible('CHANTIER', true), 'Chantier annulé avec le devis');
  assert.equal(texteCible('INTERVENTION', false), 'Intervention issue de ce devis');
  assert.equal(texteCible('INTERVENTION', true), 'Intervention issue de ce devis, annulée');
  assert.equal(texteCible('CONTRAT', false), 'Contrat de maintenance issu de ce devis');
  assert.equal(texteCible('CONTRAT', true), 'Contrat de maintenance annulé avec le devis');
});

// Lot K-5a-2 (décisions de Nelson du 24-12-2026, #1033 : « Oui, trois avec un abonnement », conséquence affichée :
// « Installation, maintenance et abonnement peuvent naître du même devis, jamais deux du même type. ») : un devis converti en
// abonnement (cible ABONNEMENT) se convertit au plus trois fois ; sans abonnement, deux. ciblesEncorePossibles ne rend que les
// trois types sans condition (chantier, intervention, contrat) : depuis le lot K-5b, la cible ABONNEMENT est ajoutée par
// ciblesProposees, et seulement quand le devis porte un abonnement (bloc K-5b, en fin de fichier). Lectures écartées : la limite
// de deux gardée avec un abonnement ; la limite de trois sans abonnement ; l'abonnement rendu par ciblesEncorePossibles, qui ne
// sait pas si le devis en porte un (il serait proposé pour tout devis) ; un abonnement compté comme un type d'écran (un type de
// moins proposé).
test('avec un abonnement, trois conversions au plus : les types d’écran non créés restent proposés jusqu’à la troisième', () => {
  assert.deepEqual(ciblesEncorePossibles([conversion('ABONNEMENT')]), ['CHANTIER', 'INTERVENTION', 'CONTRAT']);
  assert.deepEqual(ciblesEncorePossibles([conversion('ABONNEMENT'), conversion('CHANTIER', 2)]), ['INTERVENTION', 'CONTRAT']);
  assert.deepEqual(ciblesEncorePossibles([conversion('INTERVENTION'), conversion('ABONNEMENT', 2)]), ['CHANTIER', 'CONTRAT']);
  assert.deepEqual(ciblesEncorePossibles([conversion('CONTRAT'), conversion('INTERVENTION', 2), conversion('ABONNEMENT', 3)]), []);
  assert.deepEqual(ciblesEncorePossibles([conversion('ABONNEMENT'), conversion('CHANTIER', 2), conversion('CONTRAT', 3)]), []);
});

test('sans abonnement, deux conversions au plus ; les cibles encore possibles ne comptent jamais l’abonnement, que seul un devis qui en porte un propose (ciblesProposees)', () => {
  assert.deepEqual(ciblesEncorePossibles([conversion('CONTRAT'), conversion('INTERVENTION', 2)]), []);
  assert.deepEqual(ciblesEncorePossibles([conversion('CHANTIER')]), ['INTERVENTION', 'CONTRAT']);
  for (const conversions of [[], [conversion('CHANTIER')], [conversion('ABONNEMENT')]]) {
    assert.ok(!(ciblesEncorePossibles(conversions) as string[]).includes('ABONNEMENT'), JSON.stringify(conversions));
  }
});

test('la question d’annulation annonce aussi l’abonnement issu du devis', () => {
  assert.equal(questionAnnulation([conversion('ABONNEMENT')]), 'L’annulation de ce devis annule aussi son abonnement.\nMotif de l’annulation de ce devis ?');
  assert.equal(questionAnnulation([conversion('CONTRAT'), conversion('ABONNEMENT', 2)]),
    'L’annulation de ce devis annule aussi son contrat de maintenance et les visites non réalisées de ce contrat, son abonnement.\nMotif de l’annulation de ce devis ?');
  assert.equal(questionAnnulation([conversion('ABONNEMENT'), conversion('INTERVENTION', 2), conversion('CHANTIER', 3)]),
    'L’annulation de ce devis annule aussi son chantier, son intervention, son abonnement.\nMotif de l’annulation de ce devis ?');
});

test('la ligne de l’abonnement, avant et après l’annulation du devis', () => {
  assert.equal(texteCible('ABONNEMENT', false), 'Abonnement issu de ce devis');
  assert.equal(texteCible('ABONNEMENT', true), 'Abonnement annulé avec le devis');
});

// Lot « acompte des devis » (cadrage v3.1 du 17-11-2026, section 4, « Écran (`Devis.tsx:267`, `conversionsProposees`) :
// intervention et contrat : statut `ACCEPTE` ou `EN_ATTENTE_ACOMPTE`, devis signé, dernière version ; chantier : statut
// `ACCEPTE`, acompte non exigé ou constaté ») ; décision de Nelson du 17-11-2026, « L'acompte ne bloque que le chantier ».
// Lectures écartées : l'ancienne condition commune (rien n'est proposé tant que l'acompte exigé n'est pas constaté) ;
// l'intervention non proposée en attente d'acompte ; le chantier proposé avant la constatation ou en attente d'acompte.
const devisEcran = (extra: Partial<DevisAConvertir> = {}): DevisAConvertir => ({
  statut: 'ACCEPTE', signature: { signataire: 'Client' }, acompteExige: false, acompteRecuLe: null, conversions: [], ...extra,
});
const TOUTES = ['CHANTIER', 'INTERVENTION', 'CONTRAT'];

test('acompte exigé non constaté, devis accepté : l’intervention et le contrat sont proposés, pas le chantier', () => {
  assert.deepEqual(ciblesProposees(devisEcran({ acompteExige: true }), true), ['INTERVENTION', 'CONTRAT']);
});

test('en attente d’acompte : l’intervention et le contrat sont proposés, jamais le chantier, même acompte constaté', () => {
  assert.deepEqual(ciblesProposees(devisEcran({ statut: 'EN_ATTENTE_ACOMPTE', acompteExige: true }), true), ['INTERVENTION', 'CONTRAT']);
  // En attente d'acompte, acompte constaté : état que les routes ne produisent plus depuis #578 (la constatation repasse le
  // devis « accepté », et le retour en attente d'un devis constaté est refusé) ; reçu malgré tout, le chantier suit le statut.
  assert.deepEqual(ciblesProposees(devisEcran({ statut: 'EN_ATTENTE_ACOMPTE', acompteExige: true, acompteRecuLe: '2026-11-17T00:00:00.000Z' }), true), ['INTERVENTION', 'CONTRAT']);
});

test('acompte constaté ou non exigé, devis accepté : les trois cibles sont proposées', () => {
  assert.deepEqual(ciblesProposees(devisEcran({ acompteExige: true, acompteRecuLe: '2026-11-17T00:00:00.000Z' }), true), TOUTES);
  assert.deepEqual(ciblesProposees(devisEcran(), true), TOUTES);
});

test('conversions déjà faites : seules les cibles encore possibles, selon l’acompte', () => {
  const converti = devisEcran({ statut: 'EN_ATTENTE_ACOMPTE', acompteExige: true, conversions: [conversion('INTERVENTION')] });
  assert.deepEqual(ciblesProposees(converti, true), ['CONTRAT']);
  assert.deepEqual(ciblesProposees({ ...converti, statut: 'ACCEPTE', acompteRecuLe: '2026-11-17T00:00:00.000Z' }, true), ['CHANTIER', 'CONTRAT']);
  assert.deepEqual(ciblesProposees({ ...converti, conversions: [conversion('INTERVENTION'), conversion('CONTRAT', 2)] }, true), []);
});

// Lot K-5a-2 : un devis converti en abonnement (bloc plus haut) garde les règles de l’acompte pour les types d’écran.
test('conversions proposées d’un devis déjà converti en abonnement : selon l’acompte, jusqu’à la troisième conversion', () => {
  const converti = devisEcran({ statut: 'EN_ATTENTE_ACOMPTE', acompteExige: true, conversions: [conversion('INTERVENTION'), conversion('ABONNEMENT', 2)] });
  assert.deepEqual(ciblesProposees(converti, true), ['CONTRAT']);
  assert.deepEqual(ciblesProposees({ ...converti, statut: 'ACCEPTE', acompteRecuLe: '2026-12-24T00:00:00.000Z' }, true), ['CHANTIER', 'CONTRAT']);
  assert.deepEqual(ciblesProposees({ ...converti, conversions: [...converti.conversions, conversion('CONTRAT', 3)] }, true), []);
});

test('rien n’est proposé sans signature, hors de la dernière version, ni dans un autre statut', () => {
  assert.deepEqual(ciblesProposees(devisEcran({ signature: null }), true), []);
  assert.deepEqual(ciblesProposees(devisEcran({ statut: 'EN_ATTENTE_ACOMPTE', acompteExige: true, signature: null }), true), []);
  assert.deepEqual(ciblesProposees(devisEcran({ acompteExige: true }), false), []);
  assert.deepEqual(ciblesProposees(devisEcran({ statut: 'EN_ATTENTE_ACOMPTE', acompteExige: true }), false), []);
  for (const statut of ['BROUILLON', 'ENVOYE', 'REFUSE', 'ANNULE']) {
    assert.deepEqual(ciblesProposees(devisEcran({ statut }), true), [], statut);
    assert.deepEqual(ciblesProposees(devisEcran({ statut, acompteExige: true }), true), [], `${statut}, acompte exigé`);
  }
});

// Cadrage v3.1, section 3, « Information après l'enregistrement » (choix par défaut d'affichage, règle 5, à confirmer) :
// « quand la requête portait `acompteExige: true` et que la réponse porte `false`, l'écran affiche une information (…) :
// « Devis enregistré sans acompte : le taux d'acompte par défaut de la société est de 0 %. » ». Lectures écartées :
// information sans acompte demandé ; condition inversée (réponse exigée) ; information sur une réponse sans le champ.
test('information « enregistré sans acompte » : seulement quand l’acompte était demandé et que la réponse n’en exige pas', () => {
  assert.equal(INFORMATION_SANS_ACOMPTE, 'Devis enregistré sans acompte : le taux d’acompte par défaut de la société est de 0 %.');
  assert.equal(informationAcompte(true, { acompteExige: false }), INFORMATION_SANS_ACOMPTE);
  assert.equal(informationAcompte(true, { acompteExige: true }), '');
  assert.equal(informationAcompte(false, { acompteExige: false }), '');
  assert.equal(informationAcompte(false, { acompteExige: true }), '');
  assert.equal(informationAcompte(true, {}), '');
  assert.equal(informationAcompte(true, null), '');
  assert.equal(informationAcompte(true, undefined), '');
});

// Audit des droits de #1040 (T2) : le lien vers la fiche de l'abonnement (registre des contrats récurrents) n'est donné qu'à qui
// gère les contrats (administration et assistante technique, comme gereLesContratsRecurrents) ; un autre lecteur du devis lit
// « Abonnement issu de ce devis. » sans lien vers une route qui lui est fermée. Lecture écartée : lien pour tout lecteur.
test('écran Devis : le lien vers la fiche de l’abonnement n’est donné qu’à qui gère les contrats', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { MemoryRouter } = await import('react-router-dom');
  const { CiblesDuDevis } = await import('../src/components/CiblesDevis.tsx');
  // tsx compile ce composant avec le JSX classique (React.createElement) : React doit être visible globalement.
  (globalThis as { React?: unknown }).React = React;
  const rendu = (gereAbonnements: boolean, annule = false) => renderToStaticMarkup(React.createElement(MemoryRouter, null,
    React.createElement(CiblesDuDevis, { conversions: [{ cibleType: 'ABONNEMENT', cibleId: 'abo-1', rang: 1 }], annule, litTout: true, gereContrats: !gereAbonnements, gereAbonnements })));
  assert.match(rendu(true), /Abonnement issu de ce devis : <a aria-label="voir la fiche de l’abonnement"[^>]* href="\/contrats-recurrents\/abo-1"/);
  assert.equal(rendu(false).includes('<a '), false, 'aucun lien sans la gestion des contrats');
  assert.match(rendu(false), /Abonnement issu de ce devis\./);
  assert.match(rendu(true, true), /Abonnement annulé avec le devis : <a [^>]*href="\/contrats-recurrents\/abo-1"/);
});

// Audit des droits de #1040 (N3) : un devis qui ne porte que son abonnement (aucune ligne à prix unique) ne propose pas
// « Ouvrir le chantier », que le serveur refuse (400) ; l'intervention et le contrat de maintenance restent proposés.
test('devis d’abonnement seul : le chantier n’est pas proposé, l’intervention et le contrat le restent', () => {
  const base = { statut: 'ACCEPTE', signature: {}, acompteExige: false, acompteRecuLe: null, conversions: [] };
  assert.deepEqual(ciblesProposees({ ...base, lignes: [] }, true), ['INTERVENTION', 'CONTRAT']);
  assert.deepEqual(ciblesProposees({ ...base, lignes: [{}] }, true), ['CHANTIER', 'INTERVENTION', 'CONTRAT']);
});

// Lot K-5b (cadrage, section 4, « Conversion en abonnement » : « `client/src/lib/ciblesDevis.ts` : cible `ABONNEMENT` proposée
// seulement si le devis porte un abonnement, devis accepté ou en attente d'acompte (comme l'intervention et le contrat) ; limite
// de trois inchangée. ») ; décisions de Nelson du 24-12-2026 (#1033) : « Oui, trois avec un abonnement » (« Installation,
// maintenance et abonnement peuvent naître du même devis, jamais deux du même type. »). Lecture retenue des trois conversions
// (passation, section 4, K-5a-1) : trois au plus quand l'une est un abonnement, deux sinon ; l'abonnement peut donc être la
// troisième. L'ordre des boutons n'est pas fixé par le cadrage : les cibles sont comparées triées.
const trie = (cibles: readonly string[]) => [...cibles].sort();
// Abonnement tel que GET /api/devis le rend (seule sa présence compte ici).
const ABONNEMENT_LU = { id: 'abonnement-1', periodiciteFacturationMois: 3, terme: 'A_ECHOIR', lignes: [{ id: 'ligne-1' }] };
const devisAbonnement = (extra: Record<string, unknown> = {}) => ({
  statut: 'ACCEPTE', signature: { signataire: 'Client' }, acompteExige: false, acompteRecuLe: null, conversions: [] as ConversionEnregistreeTest[],
  lignes: [{}], abonnement: ABONNEMENT_LU, ...extra,
}) as unknown as DevisAConvertir;
type ConversionEnregistreeTest = { cibleType: string; cibleId: string; rang: number };
const proposees = (devis: DevisAConvertir, derniereVersion = true) => trie(ciblesProposees(devis, derniereVersion) as string[]);

// Écarte : l'abonnement proposé sans abonnement porté (le serveur refuse « Ce devis ne porte pas d’abonnement : il ne peut pas en
// créer. ») ; l'abonnement proposé avec un abonnement nul.
test('un devis signé qui porte un abonnement propose aussi l’abonnement ; sans abonnement (absent ou null), jamais', () => {
  assert.deepEqual(proposees(devisAbonnement()), trie(['CHANTIER', 'INTERVENTION', 'CONTRAT', 'ABONNEMENT']));
  assert.deepEqual(proposees(devisAbonnement({ abonnement: null })), trie(['CHANTIER', 'INTERVENTION', 'CONTRAT']));
  const { abonnement: _sans, ...sansCle } = devisAbonnement() as unknown as Record<string, unknown>;
  assert.deepEqual(proposees(sansCle as unknown as DevisAConvertir), trie(['CHANTIER', 'INTERVENTION', 'CONTRAT']));
});

// Comme l'intervention et le contrat : l'acompte ne bloque que le chantier (décision de Nelson du 17-11-2026). Écarte l'abonnement
// traité comme le chantier (non proposé en attente d'acompte ou avant la constatation).
test('abonnement porté : proposé en attente d’acompte et avant la constatation de l’acompte, comme l’intervention et le contrat', () => {
  assert.deepEqual(proposees(devisAbonnement({ acompteExige: true })), trie(['INTERVENTION', 'CONTRAT', 'ABONNEMENT']));
  assert.deepEqual(proposees(devisAbonnement({ statut: 'EN_ATTENTE_ACOMPTE', acompteExige: true })), trie(['INTERVENTION', 'CONTRAT', 'ABONNEMENT']));
  assert.deepEqual(proposees(devisAbonnement({ acompteExige: true, acompteRecuLe: '2026-12-24T00:00:00.000Z' })), trie(['CHANTIER', 'INTERVENTION', 'CONTRAT', 'ABONNEMENT']));
});

// Devis d'abonnement seul (aucune ligne à prix unique, devis-conversion-abonnement.test.mjs, règle 3) : le chantier n'est pas
// proposé (refusé par le serveur), l'abonnement l'est.
test('devis d’abonnement seul : l’abonnement, l’intervention et le contrat sont proposés, pas le chantier', () => {
  assert.deepEqual(proposees(devisAbonnement({ lignes: [] })), trie(['INTERVENTION', 'CONTRAT', 'ABONNEMENT']));
});

// Écarte l'abonnement proposé sans signature, hors de la dernière version, ou dans un autre statut que « accepté » ou « en
// attente d'acompte » (le serveur refuse « Seul un devis accepté peut être converti. »).
test('abonnement porté : rien n’est proposé sans signature, hors de la dernière version, ni en brouillon, envoyé, refusé ou annulé', () => {
  assert.deepEqual(proposees(devisAbonnement({ signature: null })), []);
  assert.deepEqual(proposees(devisAbonnement(), false), []);
  assert.deepEqual(proposees(devisAbonnement({ statut: 'EN_ATTENTE_ACOMPTE', acompteExige: true }), false), []);
  for (const statut of ['BROUILLON', 'ENVOYE', 'REFUSE', 'ANNULE']) {
    assert.deepEqual(proposees(devisAbonnement({ statut })), [], statut);
    assert.deepEqual(proposees(devisAbonnement({ statut, lignes: [] })), [], `${statut}, abonnement seul`);
  }
});

// Limite de trois inchangée, abonnement en premier, en deuxième ou en troisième ; jamais deux du même type. Écarte : l'abonnement
// reproposé après sa conversion ; la limite de deux appliquée avant l'abonnement (rien proposé après le chantier et le contrat,
// alors que l'abonnement peut être la troisième) ; une troisième conversion sans abonnement (l'intervention proposée après le
// chantier et le contrat, à côté de l'abonnement) ; une quatrième conversion.
test('abonnement porté, limite de trois : l’abonnement reste proposé jusqu’à la troisième conversion, jamais deux fois ; après deux conversions sans abonnement, seul l’abonnement', () => {
  const avec = (...types: string[]) => devisAbonnement({ conversions: types.map((cibleType, i) => conversion(cibleType, i + 1)) });
  assert.deepEqual(proposees(avec('ABONNEMENT')), trie(['CHANTIER', 'INTERVENTION', 'CONTRAT']));
  assert.deepEqual(proposees(avec('CHANTIER')), trie(['INTERVENTION', 'CONTRAT', 'ABONNEMENT']));
  assert.deepEqual(proposees(avec('CHANTIER', 'CONTRAT')), ['ABONNEMENT']);
  assert.deepEqual(proposees(avec('INTERVENTION', 'CHANTIER')), ['ABONNEMENT']);
  assert.deepEqual(proposees(avec('CHANTIER', 'ABONNEMENT')), trie(['INTERVENTION', 'CONTRAT']));
  assert.deepEqual(proposees(avec('ABONNEMENT', 'INTERVENTION', 'CONTRAT')), []);
  assert.deepEqual(proposees(avec('CHANTIER', 'CONTRAT', 'ABONNEMENT')), []);
  // Sans abonnement porté, la limite de deux reste : rien après deux conversions.
  assert.deepEqual(proposees(devisAbonnement({ abonnement: null, conversions: [conversion('CHANTIER'), conversion('CONTRAT', 2)] })), []);
});

// Lot K-3b-3 : confirmation au client d'une résiliation à son initiative, notée (code de la consommation, art. L215-1-1 ; report
// de N5 de l'audit de #1000 vers K-3b, issue #995). Règles d'affichage de client/src/lib/confirmationResiliation.ts, qui
// reflètent celles du serveur (contratsRecurrents/confirmationResiliation.ts), seul juge. Iris n'envoie rien : la société
// confirme hors d'Iris et note l'envoi. Aucun montant.
//
// Cadrage K-3b-3 v2, périmètre 2 : « canal LETTRE | COURRIEL ; référence facultative ; date d'envoi entre la réception et
// aujourd'hui (fuseau société) » ; critères : « Confirmation : canal absent/inconnu, date invalide, […] référence hors bornes » (400) ;
// « Alerte : apparaît pour un consommateur/particulier sans confirmation ; disparaît après confirmation ; revient après
// correction de la date d'effet (« à renouveler ») et après annulation de la confirmation ». Les quatre cartes posées à Nelson
// le 24-12-2026 sont sans réponse : le lot applique l'option recommandée de chacune (choix par défaut, à confirmer). Textes
// d'écran : choix d'affichage par défaut, à confirmer, relevés tels que la bibliothèque et le composant les écrivent.
//
// `test:unit` tourne avec TZ=Pacific/Gambier (UTC−9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AIDE_CONFIRMATION, corpsConfirmation, erreurSaisieConfirmation, LIBELLES_CANAL_CONFIRMATION, REFERENCE_CONFIRMATION_MAX, REFERENCE_CONFIRMATION_MIN,
  saisieConfirmationProposee, sectionConfirmationVisible, tonEtatConfirmation, type CodeConfirmation, type ConfirmationNotee, type EtatConfirmations,
  type SaisieConfirmation,
} from '../src/lib/confirmationResiliation.ts';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const racine = path.resolve(ICI, '..', '..');
const lire = (relatif: string) => readFileSync(path.join(racine, relatif), 'utf8');
const SERVEUR = lire('server/src/domaines/contratsRecurrents/confirmationResiliation.ts');
const COMPOSANT = lire('client/src/components/ConfirmationResiliation.tsx');
const BLOC_LISTE = lire('client/src/components/ResiliationsAConfirmer.tsx');
const constanteServeur = (nom: string) => {
  const trouvee = SERVEUR.match(new RegExp(`export const ${nom} = '([^']+)';`));
  assert.ok(trouvee, `${nom} relevée dans confirmationResiliation.ts`);
  return trouvee[1];
};
const listeServeur = (nom: string) => {
  const trouvee = SERVEUR.match(new RegExp(`export const ${nom} = \\[([^\\]]*)\\] as const;`));
  assert.ok(trouvee, `${nom} relevée dans confirmationResiliation.ts`);
  return [...trouvee[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
};

const COMPLETE: SaisieConfirmation = { dateEnvoi: '12-02-2027', canal: 'LETTRE', reference: '' };
const MESSAGE_DATE = 'La date d’envoi de la confirmation doit être valide au format JJ-MM-AAAA.';
const MESSAGE_CANAL = 'Choisissez le canal de la confirmation : lettre ou courriel.';
const MESSAGE_REFERENCE = 'La référence de la confirmation compte de 3 à 100 caractères, sans caractère de contrôle (ou laissez-la vide).';

// Canaux et libellés : la liste fermée du serveur (LETTRE | COURRIEL), en français. Écarte : un canal de la résiliation (lettre
// recommandée, remise en main propre…) proposé pour la confirmation ; un code affiché ; un ordre autre que celui du serveur.
test('canal de la confirmation : lettre ou courriel seulement, comme le serveur, libellés « Lettre » et « Courriel »', () => {
  assert.deepEqual(Object.keys(LIBELLES_CANAL_CONFIRMATION), listeServeur('CANAUX_CONFIRMATION_RESILIATION'));
  assert.deepEqual(LIBELLES_CANAL_CONFIRMATION, { LETTRE: 'Lettre', COURRIEL: 'Courriel' });
});

// Messages de saisie identiques aux refus du serveur (400) : l'écran dit, avant l'envoi, ce que le serveur dirait. Écarte : un
// message réécrit qui ne serait plus celui du serveur.
test('saisie d’une confirmation : messages identiques aux refus du serveur (date, canal, référence)', () => {
  assert.equal(MESSAGE_DATE, constanteServeur('REFUS_DATE_ENVOI_CONFIRMATION'));
  assert.equal(MESSAGE_CANAL, constanteServeur('REFUS_CANAL_CONFIRMATION'));
  assert.equal(MESSAGE_REFERENCE, constanteServeur('REFUS_REFERENCE_CONFIRMATION'));
  assert.equal(REFERENCE_CONFIRMATION_MIN, 3);
  assert.equal(REFERENCE_CONFIRMATION_MAX, 100);
  assert.ok(SERVEUR.includes('reference = texteSansControle(corps.reference, 3, 100);'), 'bornes du serveur : 3 à 100');
});

// Date d'envoi obligatoire en JJ-MM-AAAA ; canal obligatoire ; ordre de la bibliothèque : date, canal, référence (le serveur juge
// les bornes de la date : au plus tôt la réception, au plus tard aujourd'hui au fuseau de la société). Écarte : une date vide,
// ISO, impossible ou au format libre admise ; une confirmation sans canal laissée partir ; le 29-02 d'une année bissextile refusé.
test('saisie d’une confirmation : date d’envoi JJ-MM-AAAA valide, puis canal obligatoire', () => {
  assert.equal(erreurSaisieConfirmation(COMPLETE), null);
  assert.equal(erreurSaisieConfirmation({ ...COMPLETE, canal: 'COURRIEL' }), null);
  for (const date of ['', '   ', '2027-02-12', '31-02-2027', '12/02/2027', '1-2-2027', '00-01-0000', 'hier']) {
    assert.equal(erreurSaisieConfirmation({ ...COMPLETE, dateEnvoi: date }), MESSAGE_DATE, `date « ${date} »`);
  }
  assert.equal(erreurSaisieConfirmation({ ...COMPLETE, dateEnvoi: ' 29-02-2028 ' }), null, '29-02 d’une année bissextile, espaces de bord retirés');
  assert.equal(erreurSaisieConfirmation({ ...COMPLETE, canal: '' }), MESSAGE_CANAL);
  // Ordre : la date d'abord, puis le canal, puis la référence.
  assert.equal(erreurSaisieConfirmation({ dateEnvoi: '', canal: '', reference: 'x' }), MESSAGE_DATE);
  assert.equal(erreurSaisieConfirmation({ ...COMPLETE, canal: '', reference: 'x' }), MESSAGE_CANAL);
});

// Référence facultative : vide ou faite d'espaces, rien à contrôler (et rien d'envoyé) ; saisie, 3 à 100 caractères comptés en
// caractères (et non en unités UTF-16), espaces de bord retirés, sans caractère de contrôle ni de mise en forme invisible, comme
// texteSansControle du serveur. Écarte : une référence exigée ; 2 ou 101 caractères admis ; des espaces de bord comptés ; un emoji
// compté pour deux (99 emojis refusés) ; une tabulation, un saut de ligne ou U+200B admis.
test('saisie d’une confirmation : référence facultative, sinon de 3 à 100 caractères sans caractère de contrôle', () => {
  const reference = (valeur: string) => erreurSaisieConfirmation({ ...COMPLETE, reference: valeur });
  for (const vide of ['', '   ']) assert.equal(reference(vide), null, `référence ${JSON.stringify(vide)}`);
  for (const fautive of ['ab', ' ab ', 'a'.repeat(101), 'LR\u0009123', 'LR\n123', 'LR\u200B123', '😀'.repeat(101)]) {
    assert.equal(reference(fautive), MESSAGE_REFERENCE, `référence ${JSON.stringify(fautive)}`);
  }
  for (const admise of ['abc', ' abc ', 'a'.repeat(100), `  ${'a'.repeat(100)}  `, '😀😀😀', '😀'.repeat(99), 'LR 1A 234 567 8901 2']) {
    assert.equal(reference(admise), null, `référence ${JSON.stringify(admise)}`);
  }
});

// Corps envoyé : { dateEnvoi, canal, reference? } ; la date telle qu'écrite (le serveur lit JJ-MM-AAAA) et rognée ; la référence
// rognée, seulement si elle est saisie. Écarte : `reference: ''` envoyé (le serveur refuserait « '   ' » non rogné) ; une date
// convertie en AAAA-MM-JJ ou au fuseau du processus ; une clé en trop.
test('corps de la confirmation : date et canal tels que saisis, rognés ; référence rognée seulement si elle est saisie', () => {
  assert.deepEqual(corpsConfirmation({ dateEnvoi: ' 12-02-2027 ', canal: 'COURRIEL', reference: '  Objet : résiliation  ' }),
    { dateEnvoi: '12-02-2027', canal: 'COURRIEL', reference: 'Objet : résiliation' });
  for (const vide of ['', '   ']) {
    const corps = corpsConfirmation({ ...COMPLETE, reference: vide });
    assert.deepEqual(corps, { dateEnvoi: '12-02-2027', canal: 'LETTRE' }, `référence ${JSON.stringify(vide)} : aucune clé`);
    assert.ok(!('reference' in corps));
  }
  assert.equal(corpsConfirmation({ ...COMPLETE, dateEnvoi: '01-01-2027' }).dateEnvoi, '01-01-2027', 'premier janvier, sans recul au 31-12');
});

// État et visibilité (cadrage, périmètre 2 et 3) : la section de la fiche se montre pour une résiliation du client (à confirmer,
// à confirmer de nouveau, confirmation notée) ou dès qu'une confirmation est notée, même annulée et même si la résiliation est
// depuis annulée (code SANS_OBJET) ; la saisie n'est proposée que sans confirmation en vigueur (à confirmer, à confirmer de
// nouveau) et jamais sur un contrat annulé (409 du serveur) ; un contrat terminé la garde (N-K3b3-4). Écarte : la section cachée
// quand la résiliation est annulée alors que des confirmations sont notées (elles disparaîtraient de la fiche) ; la section
// montrée pour une résiliation de la société sans confirmation ; une seconde confirmation proposée quand l'état est
// « Confirmation notée » (le serveur la refuserait, 409) ; la saisie proposée sur un contrat annulé ; la saisie refusée à un
// contrat terminé.
const confirmation = (extra: Partial<ConfirmationNotee> = {}): ConfirmationNotee => ({
  id: 'c-1', dateFinAnnoncee: '2027-03-17', dateEnvoi: '2027-02-12', canal: 'LETTRE', reference: null, auteurNom: 'Assistante',
  createdAt: '2027-02-12T09:00:00.000Z', portee: 'En vigueur', annulation: null, ...extra,
});
const etat = (code: CodeConfirmation, confirmations: ConfirmationNotee[] = []): EtatConfirmations => ({
  aujourdhui: '2027-02-12', etat: { code, libelle: code, alerte: null, dateFin: code === 'SANS_OBJET' ? null : '2027-03-17' }, confirmations,
});
test('section de la fiche : montrée pour une résiliation du client ou dès qu’une confirmation est notée ; saisie proposée sans confirmation en vigueur, sauf sur un contrat annulé', () => {
  assert.equal(sectionConfirmationVisible(etat('SANS_OBJET')), false, 'sans objet, aucune confirmation');
  assert.equal(sectionConfirmationVisible(etat('SANS_OBJET', [confirmation({ annulation: { motif: 'Erreur', le: '2027-02-13T09:00:00.000Z', parNom: 'Administration' }, portee: 'Annulée' })])), true, 'confirmation annulée gardée');
  assert.equal(sectionConfirmationVisible(etat('SANS_OBJET', [confirmation({ portee: 'Résiliation annulée ou notée de nouveau depuis' })])), true, 'résiliation annulée depuis');
  for (const code of ['A_CONFIRMER', 'A_RENOUVELER', 'CONFIRMEE'] as const) assert.equal(sectionConfirmationVisible(etat(code)), true, code);
  for (const statut of ['ACTIF', 'TERMINE']) {
    assert.equal(saisieConfirmationProposee(etat('A_CONFIRMER'), statut), true, `à confirmer, ${statut}`);
    assert.equal(saisieConfirmationProposee(etat('A_RENOUVELER', [confirmation({ portee: 'Plus en vigueur : date d’effet corrigée depuis' })]), statut), true, `à confirmer de nouveau, ${statut}`);
    assert.equal(saisieConfirmationProposee(etat('CONFIRMEE', [confirmation()]), statut), false, `confirmation notée, ${statut}`);
    assert.equal(saisieConfirmationProposee(etat('SANS_OBJET'), statut), false, `sans objet, ${statut}`);
  }
  for (const code of ['A_CONFIRMER', 'A_RENOUVELER', 'CONFIRMEE', 'SANS_OBJET'] as const) assert.equal(saisieConfirmationProposee(etat(code), 'ANNULE'), false, `contrat annulé, ${code}`);
});

// Ton de l'état : vert pour une confirmation notée, gris sans objet, ambre pour ce qui reste à faire. Écarte : « à confirmer de
// nouveau » affiché en vert, comme s'il était réglé.
test('ton de l’état : « Confirmation notée » en vert, « Sans objet » en gris, « À confirmer » et « À confirmer de nouveau » en ambre', () => {
  assert.equal(tonEtatConfirmation('CONFIRMEE'), 'text-emerald-700');
  assert.equal(tonEtatConfirmation('SANS_OBJET'), 'text-gray-600');
  assert.equal(tonEtatConfirmation('A_CONFIRMER'), 'text-amber-800');
  assert.equal(tonEtatConfirmation('A_RENOUVELER'), 'text-amber-800');
});

// Libellés d'état du serveur (codes de l'écran = codes du serveur), affichés tels que le serveur les rend ; aide de la section,
// texte de R-1029-1 de l'avis de l'expert-comptable sur la PR #1029, mot pour mot (commit 3e32040d). Écarte : un code d'état que
// l'écran ne connaîtrait pas ; une aide qui dirait qu'Iris envoie la confirmation ; une aide muette sur la correction de la date
// d'effet ; l'aide d'avant l'avis (« La confirmation garde le dernier jour du service qu'elle annonce »), qui laissait croire
// qu'une confirmation ancienne vaut de nouveau quand la date d'effet revient à la date qu'elle annonçait.
test('états et aide : les quatre codes du serveur, libellés en français ; Iris n’envoie rien, seule la dernière confirmation notée fait foi (R-1029-1)', () => {
  assert.ok(SERVEUR.includes('SANS_OBJET: \'Sans objet\', A_CONFIRMER: \'À confirmer\', A_RENOUVELER: \'À confirmer de nouveau (date d’effet corrigée)\', CONFIRMEE: \'Confirmation notée\','), 'libellés du serveur');
  assert.ok(SERVEUR.includes('export type CodeConfirmation = \'SANS_OBJET\' | \'A_CONFIRMER\' | \'A_RENOUVELER\' | \'CONFIRMEE\';'), 'codes du serveur');
  assert.equal(AIDE_CONFIRMATION, 'Iris n’envoie rien : confirmez au client, hors d’Iris, la réception de sa résiliation, le dernier jour du service et les effets de la résiliation, par lettre ou par courriel, puis notez l’envoi. Seule la dernière confirmation notée fait foi : si la date d’effet est corrigée, une nouvelle confirmation se note, même pour une date déjà annoncée auparavant.');
  assert.doesNotMatch(AIDE_CONFIRMATION, /(?<!\p{L})\p{Lu}{2,}(?!\p{L})/u, 'aucun sigle');
});

// Garde du composant de la fiche et du bloc de la liste (critère E2E du cadrage : « bloc « Résiliations à confirmer » de la
// liste ; noter une confirmation, voir l'état « Confirmation notée », annuler la confirmation ») : libellés en français, dates
// en JJ-MM-AAAA (jourDe), saisie contrôlée avant l'envoi, annulation motivée par DialogueMotif, bloc placé en tête du registre et
// section placée sur la fiche. Écarte : une date ISO affichée ; une saisie envoyée sans contrôle ; une annulation sans motif ; un
// bouton d'annulation sur un contrat annulé (le serveur refuserait, 409) ; le bloc absent du registre.
test('écrans : section « Confirmation de la résiliation au client » sur la fiche, bloc « Résiliations à confirmer (N) » en tête du registre, libellés en français, dates JJ-MM-AAAA', () => {
  for (const texte of [
    'Confirmation de la résiliation au client', 'aria-label="Confirmations de la résiliation notées"', '>Noter une confirmation</button>',
    'aria-label="Noter une confirmation de la résiliation"', 'Date de l’envoi (JJ-MM-AAAA)', '<legend className="text-sm text-gray-700">Canal</legend>',
    'Référence (facultative)', '\'Noter la confirmation\'', 'titre="Annuler la confirmation notée"', 'libelleConfirmer="Annuler la confirmation"',
    '>Annuler la confirmation</button>', '{jourDe(c.dateFinAnnoncee)}', '{jourDe(c.dateEnvoi)}', '{jourDe(lu.etat.dateFin)}',
    'const incomplet = erreurSaisieConfirmation(saisie);', 'body: JSON.stringify(corpsConfirmation(saisie))', 'body: JSON.stringify({ motif })',
    '{lu.etat.alerte && <p role="alert"', 'if (!lu || !sectionConfirmationVisible(lu)) return null;', 'const peutNoter = saisieConfirmationProposee(lu, statutContrat);',
    '{modifiable && <button type="button" className="btn btn-secondary" onClick={() => setAnnulation(c)}>Annuler la confirmation</button>}',
  ]) assert.ok(COMPOSANT.includes(texte), `composant de la fiche : ${texte}`);
  assert.ok(COMPOSANT.includes('const modifiable = statutContrat !== \'ANNULE\';'));
  for (const texte of [
    'Résiliations à confirmer ({alertes.length})', '{jourDe(a.dateFin)}', '<p role="alert" className="m-0 text-sm text-amber-900">{a.message}</p>',
    'apiFetch(\'/contrats-recurrents/resiliations-a-confirmer\')', 'if (alertes.length === 0) return null;',
  ]) assert.ok(BLOC_LISTE.includes(texte), `bloc de la liste : ${texte}`);
  assert.ok(lire('client/src/pages/ContratsRecurrents.tsx').includes('<ResiliationsAConfirmer />'), 'bloc en tête du registre');
  assert.ok(lire('client/src/pages/ContratRecurrentDetail.tsx').includes('<ConfirmationResiliation contratId={contrat.id} statutContrat={contrat.statut} version={version} />'), 'section sur la fiche');
});

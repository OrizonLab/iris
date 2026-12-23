// Lot K-3b-2 : information avant reconduction d'un contrat récurrent (code de la consommation, art. L215-1), règles d'affichage et
// de saisie du client (client/src/lib/reconductionContrat.ts). Réponse de Nelson du 22-12-2026 (21:00:33 UTC) au choix 8, mot pour
// mot : « Oui, liste et envoi noté » (#995). Libellés des canaux et aide T-A3 : avis de l'expert-comptable du 23-12-2026 sur
// K-3b-2 (A3 et section 5). Le serveur calcule les dates et les statuts : ce fichier vérifie que l'écran dit la même chose que
// l'API (canaux, bornes et messages de refus) et ce qu'il envoie.
//
// Ce fichier doit être inscrit au script `test:unit` de client/package.json, sans quoi il n'est pas lancé (demande faite à Claude
// Code : le rédacteur des tests ne modifie pas package.json). `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AIDE_CANAL_INFORMATION, LIBELLES_CANAL_INFORMATION, REFERENCE_MAX, REFERENCE_MIN, corpsEnvoi, erreurSaisieEnvoi, sectionReconductionVisible,
  tonStatutReconduction, type SaisieEnvoi,
} from '../src/lib/reconductionContrat.ts';

// --- Source du serveur, pour vérifier que l'écran et l'API disent la même chose ---
const ici = path.dirname(fileURLToPath(import.meta.url));
const SERVEUR = readFileSync(path.resolve(ici, '..', '..', 'server', 'src/domaines/contratsRecurrents/reconduction.ts'), 'utf8');
const constanteServeur = (nom: string): string => {
  const trouve = SERVEUR.match(new RegExp(`export const ${nom} = '([^']*)'`));
  assert.ok(trouve, `constante ${nom} introuvable dans server/src/domaines/contratsRecurrents/reconduction.ts`);
  return trouve[1];
};
const saisie = (extra: Partial<SaisieEnvoi> = {}): SaisieEnvoi => ({ dateReconduction: '2026-03-31', dateEnvoi: '10-10-2025', canal: 'LETTRE_NOMINATIVE', reference: '', ...extra });

// A3 de l'avis : liste fermée de deux canaux, libellés recommandés « Lettre nominative dédiée » et « Courrier électronique
// dédié ». Écarte : un canal de plus ou de moins que le serveur ; un libellé qui ne dit pas « dédié(e) » ; une valeur brute.
test('K-3b-2, A3 : les canaux sont ceux du serveur, dans le même ordre, avec les libellés de l’avis (« Lettre nominative dédiée », « Courrier électronique dédié »)', () => {
  const ligne = SERVEUR.match(/export const CANAUX_INFORMATION_RECONDUCTION = \[([^\]]*)\] as const;/);
  assert.ok(ligne, 'liste des canaux introuvable côté serveur');
  const canauxServeur = [...ligne[1].matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(Object.keys(LIBELLES_CANAL_INFORMATION), canauxServeur);
  assert.deepEqual(LIBELLES_CANAL_INFORMATION, { LETTRE_NOMINATIVE: 'Lettre nominative dédiée', COURRIEL_DEDIE: 'Courrier électronique dédié' });
});

// T-A3 de l'avis (section 5), mot pour mot, apostrophes typographiques.
test('K-3b-2, T-A3 : l’aide du canal est le texte de l’avis, mot pour mot', () => {
  assert.equal(AIDE_CANAL_INFORMATION, 'Lettre nominative ou courrier électronique consacrés à cette information, avec la date limite dans un encadré apparent (code de la consommation, art. L215-1) : une mention sur une facture ou dans un message commercial ne suffit pas. Gardez une copie de l’envoi et sa preuve (accusé de réception, signature, trace de l’envoi).');
});

// Les messages de l'écran sont ceux de l'API (un utilisateur lit le même refus avant et après l'envoi). Écarte : une référence de
// 2 ou 101 caractères admise par l'écran puis refusée par l'API (ou l'inverse) ; une longueur comptée en unités UTF-16 (un
// emoji compterait 2) ; une référence entourée de blancs mesurée avant rognage ; un caractère de contrôle ou de mise en forme
// invisible admis ; une date en AAAA-MM-JJ ou impossible admise par l'écran ; un canal ou une reconduction non choisis admis.
test('saisie : reconduction et canal à choisir, date JJ-MM-AAAA valide, référence facultative de 3 à 100 caractères (points de code, rognée, sans caractère de contrôle) ; messages de l’API', () => {
  assert.deepEqual([REFERENCE_MIN, REFERENCE_MAX], [3, 100]);
  assert.match(SERVEUR, /texteSansControle\(corps\.reference, 3, 100\)/, 'mêmes bornes côté serveur');
  assert.equal(erreurSaisieEnvoi(saisie()), null, 'saisie complète, sans référence');
  assert.equal(erreurSaisieEnvoi(saisie({ dateReconduction: '' })), 'Choisissez la reconduction visée par l’envoi.');
  for (const dateEnvoi of ['', '2025-10-10', '31-09-2025', '10/10/2025', '1-10-2025', '00-10-2025', '10-10-0000']) {
    assert.equal(erreurSaisieEnvoi(saisie({ dateEnvoi })), constanteServeur('REFUS_DATE_ENVOI'), `date ${JSON.stringify(dateEnvoi)}`);
  }
  assert.equal(erreurSaisieEnvoi(saisie({ dateEnvoi: ' 29-02-2028 ' })), null, 'date entourée de blancs, 29 février d’une année bissextile');
  assert.equal(erreurSaisieEnvoi(saisie({ canal: '' })), constanteServeur('REFUS_CANAL'));
  const refusReference = constanteServeur('REFUS_REFERENCE');
  for (const reference of ['ab', '  ab  ', 'x'.repeat(101), 'TEST\nLR', 'TEST\u200bLR', 'TEST\u00adLR', '😀😀']) {
    assert.equal(erreurSaisieEnvoi(saisie({ reference })), refusReference, `référence ${JSON.stringify(reference)}`);
  }
  for (const reference of ['', '   ', 'abc', '  abc  ', 'x'.repeat(100), 'é'.repeat(100), '😀'.repeat(100), '1A 000 000 0001 2']) {
    assert.equal(erreurSaisieEnvoi(saisie({ reference })), null, `référence ${JSON.stringify(reference).slice(0, 40)}`);
  }
  assert.equal(erreurSaisieEnvoi(saisie({ reference: '😀'.repeat(101) })), refusReference, '101 points de code');
});

// Le serveur lit JJ-MM-AAAA ; la référence vide est omise (le serveur la garde nulle) ; l'avertissement confirmé est envoyé par
// son texte exact (comparé tel quel par le serveur). Écarte : une date convertie au fuseau du processus ; une référence vide
// envoyée ; une référence non rognée ; une confirmation envoyée sans avertissement, ou modifiée.
test('corps envoyé : reconduction telle que choisie, date telle que saisie (rognée), canal, référence rognée ou omise, avertissement confirmé par son texte exact seulement s’il existe', () => {
  assert.deepEqual(corpsEnvoi(saisie()), { dateReconduction: '2026-03-31', dateEnvoi: '10-10-2025', canal: 'LETTRE_NOMINATIVE' });
  assert.deepEqual(corpsEnvoi(saisie({ dateEnvoi: ' 01-12-2025 ', canal: 'COURRIEL_DEDIE', reference: '  1A 000 000 0001 2  ' })),
    { dateReconduction: '2026-03-31', dateEnvoi: '01-12-2025', canal: 'COURRIEL_DEDIE', reference: '1A 000 000 0001 2' });
  assert.deepEqual(corpsEnvoi(saisie({ reference: '   ' })), { dateReconduction: '2026-03-31', dateEnvoi: '10-10-2025', canal: 'LETTRE_NOMINATIVE' });
  const texte = 'L’information est tardive : elle devait être adressée au plus tard le 30-11-2025, … Confirmez pour noter cet envoi tel qu’il a eu lieu. ';
  assert.deepEqual(corpsEnvoi(saisie(), texte), { dateReconduction: '2026-03-31', dateEnvoi: '10-10-2025', canal: 'LETTRE_NOMINATIVE', avertissementConfirme: texte }, 'texte exact, blanc final compris');
  assert.equal('avertissementConfirme' in corpsEnvoi(saisie(), ''), false, 'confirmation vide omise');
  assert.equal(constanteServeur('CODE_AVERTISSEMENT_A_CONFIRMER'), 'AVERTISSEMENT_A_CONFIRMER');
  const composant = readFileSync(path.resolve(ici, '..', 'src/components/InformationReconduction.tsx'), 'utf8');
  assert.ok(composant.includes("data?.code === 'AVERTISSEMENT_A_CONFIRMER' && typeof data.avertissement === 'string'"), 'l’écran reconnaît le code du serveur');
});

// Section de la fiche : un contrat concerné, ou des options incomplètes à signaler (R-K3b2-4). Couleur du statut : alerte en rouge,
// information faite en vert, à informer en ambre. Écarte : une section montrée pour un contrat non concerné (un professionnel
// recevrait une aide qui ne le concerne pas, N-K3-3) ; une alerte d'options cachée ; une information tardive en vert.
test('fiche : section affichée pour un contrat concerné ou des options incomplètes, pas sinon ; statut en vert (informé), ambre (à informer), rouge (tardif, non informé)', () => {
  assert.equal(sectionReconductionVisible(null), false, 'calendrier non lu');
  assert.equal(sectionReconductionVisible({ concerne: false, alerteOptions: null }), false);
  assert.equal(sectionReconductionVisible({ concerne: true, alerteOptions: null }), true);
  assert.equal(sectionReconductionVisible({ concerne: true, alerteOptions: constanteServeur('ALERTE_PREAVIS_NON_RENSEIGNE') }), true);
  assert.deepEqual(['INFORME', 'A_INFORMER', 'TARDIVE', 'NON_INFORME'].map((code) => tonStatutReconduction(code as Parameters<typeof tonStatutReconduction>[0])),
    ['text-emerald-700', 'text-amber-800', 'text-red-700', 'text-red-700']);
});

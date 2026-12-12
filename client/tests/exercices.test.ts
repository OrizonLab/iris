import { test } from 'node:test';
import assert from 'node:assert/strict';
// Ce module se charge sous tsx --test (TZ=Pacific/Gambier, UTC−9) : lib/exercices.ts n'importe ni api.ts ni import.meta.env,
// introuvables ici. Son import seul le prouve.
import {
  choixDepuisFinFevrier, clotureDejaPassee, exerciceSuivant, exercicesClos, finFevrierAEnvoyer, libelleFinFevrier, libelleStatutExercice,
  periodeExercice, regleFevrier, type EtatExercices, type ExerciceLu,
} from '../src/lib/exercices.ts';

// Lot « Date de clôture de l'exercice » (décision de Nelson du 12-12-2026, en réponse à K-1b Q9 ; cadrage v3, § 4 « Écran
// « Société » » et § 11 « Unitaires client » : lecture et affichage JJ-MM-AAAA, règle de février proposée à l'écran ; contrat,
// « Client » ; libellés de l'écran précisés par Claude Code le 12-12-2026). Partie pure de l'écran « Exercice comptable ».

// Cadrage § 4 : « le choix « Dernier jour de février » ou « 28 février » n'est proposé que pour une clôture au 28-02 d'une année
// non bissextile. Au 29-02, la règle est « dernier jour », sans choix ; au 28-02 d'une année bissextile, « 28 février », sans
// choix. » Contrat : regleFevrier rend 'CHOIX', 'DERNIER_JOUR', 'VINGT_HUIT' ou null ; précision du 12-12-2026 : null aussi pour
// une saisie mal formée ou un 29-02 d'une année non bissextile. Écarte une année bissextile lue « divisible par 4 » (2100 ne
// l'est pas, 2000 l'est), un choix proposé pour le 27-02 ou le 01-03, et un choix proposé pendant la frappe.
test('la règle de février proposée à l’écran : un choix au 28-02 d’une année non bissextile, « dernier jour » au 29-02, « 28 février » au 28-02 d’une année bissextile, rien ailleurs', () => {
  assert.equal(regleFevrier('28-02-2027'), 'CHOIX');
  assert.equal(regleFevrier('28-02-2029'), 'CHOIX');
  assert.equal(regleFevrier('28-02-2100'), 'CHOIX');
  assert.equal(regleFevrier('29-02-2028'), 'DERNIER_JOUR');
  assert.equal(regleFevrier('29-02-2000'), 'DERNIER_JOUR');
  assert.equal(regleFevrier('28-02-2028'), 'VINGT_HUIT');
  assert.equal(regleFevrier('28-02-2032'), 'VINGT_HUIT');
  assert.equal(regleFevrier('28-02-2000'), 'VINGT_HUIT');
  for (const autre of ['31-03-2027', '27-02-2027', '01-03-2028', '30-06-2027', '31-12-2027']) assert.equal(regleFevrier(autre), null, autre);
  for (const malForme of ['', '28-02', '28-02-20', '28/02/2027', '29-02-2027', '29-02-2100', '32-01-2027']) assert.equal(regleFevrier(malForme), null, JSON.stringify(malForme));
  // L'écran envoie la clôture sans ses espaces de bord (ExerciceComptable.tsx) : la règle se lit sur la même valeur. Écarte un
  // choix caché pour « 28-02-2027 » tapé avec une espace, que le serveur recevrait sans la règle et refuserait.
  assert.equal(regleFevrier(' 28-02-2027 '), 'CHOIX');
  assert.equal(regleFevrier('29-02-2028 '), 'DERNIER_JOUR');
});

// Contrat, PUT : finFevrier n'est envoyé que pour une clôture au 28-02 ou au 29-02 (le serveur refuse une règle « présente et non
// nulle » pour une autre date) ; vrai au 29-02, faux au 28-02 d'une année bissextile ; au 28-02 d'une année non bissextile, le
// choix de l'utilisateur, « rien de coché d'office » (précision du 12-12-2026) : sans choix, rien n'est envoyé et le serveur
// demande la règle. Écarte un choix resté d'une saisie précédente envoyé pour une autre date, et un choix supposé par défaut.
test('la règle de février envoyée suit la date de clôture : imposée au 29-02 et au 28-02 bissextile, choisie au 28-02 non bissextile, absente ailleurs', () => {
  assert.equal(finFevrierAEnvoyer('CHOIX', 'DERNIER_JOUR'), true);
  assert.equal(finFevrierAEnvoyer('CHOIX', 'VINGT_HUIT'), false);
  assert.equal(finFevrierAEnvoyer('CHOIX', ''), undefined);
  for (const choix of ['', 'DERNIER_JOUR', 'VINGT_HUIT'] as const) {
    assert.equal(finFevrierAEnvoyer('DERNIER_JOUR', choix), true, `29-02, choix ${choix}`);
    assert.equal(finFevrierAEnvoyer('VINGT_HUIT', choix), false, `28-02 bissextile, choix ${choix}`);
    assert.equal(finFevrierAEnvoyer(null, choix), undefined, `autre date, choix ${choix}`);
  }
});

// Cadrage § 4 : « Dernier jour de février » ou « 28 février » ; la règle lue préremplit le choix au changement de la clôture.
test('la règle de février lue se nomme « Dernier jour de février » ou « 28 février », et préremplit le choix ; nulle, elle ne se nomme pas', () => {
  assert.equal(libelleFinFevrier(true), 'Dernier jour de février');
  assert.equal(libelleFinFevrier(false), '28 février');
  assert.equal(libelleFinFevrier(null), '');
  assert.equal(choixDepuisFinFevrier(true), 'DERNIER_JOUR');
  assert.equal(choixDepuisFinFevrier(false), 'VINGT_HUIT');
  assert.equal(choixDepuisFinFevrier(null), '');
});

// Cadrage § 4 : « les statuts ne s'affichent jamais en code » (N5 du contrôle : « Exercice clos », « Exercice en cours »,
// « Exercice suivant »). Écarte CLOS, EN_COURS ou A_VENIR affichés tels quels, et « Exercice à venir ».
test('les statuts d’un exercice se lisent « Exercice clos », « Exercice en cours » et « Exercice suivant », jamais en code', () => {
  assert.equal(libelleStatutExercice('CLOS'), 'Exercice clos');
  assert.equal(libelleStatutExercice('EN_COURS'), 'Exercice en cours');
  assert.equal(libelleStatutExercice('A_VENIR'), 'Exercice suivant');
});

// Contrat, GET : dates rendues en date-heure ISO à minuit UTC (« 2027-06-30T00:00:00.000Z ») ; cadrage § 3 : l'écran les affiche
// en JJ-MM-AAAA (jourFrancais). Sous TZ=Pacific/Gambier (UTC−9), une date lue dans le fuseau du poste reculerait d'un jour :
// le 01-01-2027 deviendrait le 31-12-2026. Écarte cette lecture et une lecture MM-JJ.
test('la période d’un exercice s’affiche « du JJ-MM-AAAA au JJ-MM-AAAA », sans décalage de fuseau', () => {
  assert.equal(periodeExercice({ debut: '2027-01-01T00:00:00.000Z', cloture: '2027-12-31T00:00:00.000Z' }), 'du 01-01-2027 au 31-12-2027');
  assert.equal(periodeExercice({ debut: '2026-07-01T00:00:00.000Z', cloture: '2027-06-30T00:00:00.000Z' }), 'du 01-07-2026 au 30-06-2027');
  assert.equal(periodeExercice({ debut: '2027-03-01T00:00:00.000Z', cloture: '2028-02-29T00:00:00.000Z' }), 'du 01-03-2027 au 29-02-2028');
});

const exercice = (debut: string, cloture: string, statut: ExerciceLu['statut'], saisi = false, finFevrier: boolean | null = null): ExerciceLu => ({
  debut: `${debut}T00:00:00.000Z`, cloture: `${cloture}T00:00:00.000Z`, finFevrier, saisi, statut,
});

// Cadrage § 4, « Renseigné » : « Exercice suivant : du … au … », « la liste « Exercices clos » », « Effacer les dates de l'exercice »,
// tant qu'aucune clôture n'est passée ; précision du 12-12-2026 : exercices clos du plus récent au plus ancien, une clôture passée
// dès qu'un exercice CLOS figure dans la liste. Écarte un exercice suivant pris dans l'ordre de la liste plutôt que par son
// statut, des exercices clos dans l'ordre de la liste, et un effacement proposé après une clôture passée.
test('l’état lu donne l’exercice suivant, les exercices clos du plus récent au plus ancien, et dit si une clôture est passée', () => {
  const vide: EtatExercices = { renseigne: false, exerciceEnCours: null, exercices: [] };
  assert.equal(clotureDejaPassee(vide), false);
  assert.equal(exerciceSuivant(vide), null);
  assert.deepEqual(exercicesClos(vide), []);

  const enCours = exercice('2026-07-01', '2027-06-30', 'EN_COURS', true);
  const suivant = exercice('2027-07-01', '2028-06-30', 'A_VENIR');
  const premier: EtatExercices = { renseigne: true, exerciceEnCours: enCours, exercices: [enCours, suivant] };
  assert.equal(clotureDejaPassee(premier), false);
  assert.deepEqual(exerciceSuivant(premier), suivant);
  assert.deepEqual(exercicesClos(premier), []);

  const ancien = exercice('2024-01-01', '2024-12-31', 'CLOS', true);
  const recent = exercice('2025-01-01', '2025-12-31', 'CLOS');
  const courant = exercice('2026-01-01', '2026-12-31', 'EN_COURS');
  const apres = exercice('2027-01-01', '2027-12-31', 'A_VENIR');
  const clos: EtatExercices = { renseigne: true, exerciceEnCours: courant, exercices: [ancien, recent, courant, apres] };
  assert.equal(clotureDejaPassee(clos), true);
  assert.deepEqual(exerciceSuivant(clos), apres);
  assert.deepEqual(exercicesClos(clos), [recent, ancien]);
  // La liste reçue n'est pas modifiée par le tri.
  assert.deepEqual(clos.exercices, [ancien, recent, courant, apres]);
});

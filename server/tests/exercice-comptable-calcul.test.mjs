// Lot « Date de clôture de l'exercice » : fonctions pures des exercices comptables, sans base ni horloge.
//
// Décision appliquée : message de Nelson du 12-12-2026 (vers 16:50 UTC), en réponse à K-1b Q9, mot pour mot : « la date de
// clôture de l'exercice n'est pas forcément le 31-12. Elle varie selon la société. Elle doit donc être un paramètre de la
// société, modifiable dans les paramètres de la société, et non une valeur écrite en dur. » ; « tant qu'il n'est pas renseigné,
// Iris ne suppose aucune date. » Avis de l'expert-comptable du 12-12-2026 (RC-2) : des dates complètes, une règle de
// reconduction avec le choix pour février, des exercices contigus, une clôture passée figée (BOI-BIC-DECLA-30-10-20-40 § 140).
// Cadrage v3 du lot (forme A, § 2 et § 3 ; critères du § 10 ; tests du § 11 : « Unitaires serveur : exerciceDe, la durée de
// douze mois, la borne de 24 mois et le contrôle de la saisie (février compris), avec « aujourd'hui » en argument ») ; contrat
// d'implémentation (fonctions pures, messages exacts, apostrophe typographique précisée par Claude Code le 12-12-2026).
//
// Les dates du § 10 du cadrage sont des exemples au 12-12-2026 : par l'API, certaines ne s'atteignent pas (une clôture au
// 28-02-2032, un exercice qui commence le 29-02-2036) ou cessent de s'atteindre (une première saisie du 01-07-2026 au
// 30-06-2027 est refusée dès le 01-07-2027). Elles se prouvent ici, par la fonction de contrôle de la saisie qui reçoit
// « aujourd'hui » en argument : chaque attendu est écrit en dur, et chaque commentaire « Écarte » nomme la lecture qu'il exclut.
// Les routes, les droits, le journal et les contraintes de la base sont éprouvés sur PostgreSQL par exercice-comptable.test.mjs.
//
// Fonctions compilées importées directement (`dist/src/…`), comme contrats-recurrents-echeancier-calcul.test.mjs.
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';

const exercicesJs = await import('../dist/src/domaines/administration/exercices.js');
const datesJs = await import('../dist/src/commun/dates.js');
const {
  clotureSuivante, estDouzeMois, dureeEnMois, listeExercices, exerciceDe, statutExercice, cloturePassee, controlerSaisieExercice,
  SaisieExerciceInvalide, ConflitExercice, ConfirmationDureeRequise, REFUS_EXERCICE,
} = exercicesJs.default ?? exercicesJs;
const { dateIsoStricte } = datesJs.default ?? datesJs;

// Messages exacts du contrat (« Refus 400 », « Refus 409 », DELETE), apostrophe typographique (précision du 12-12-2026).
const REFUS = {
  debut: 'La date de début de l’exercice doit être valide au format JJ-MM-AAAA.',
  cloture: 'La date de clôture de l’exercice doit être valide au format JJ-MM-AAAA.',
  debutRequis: 'La date de début de l’exercice en cours est requise.',
  ordre: 'La clôture de l’exercice doit être postérieure à son début.',
  cloturePassee: 'La clôture de l’exercice en cours ne peut pas être antérieure à aujourd’hui.',
  debutFutur: 'L’exercice saisi doit être l’exercice en cours : son début ne peut pas être postérieur à aujourd’hui.',
  duree: 'Un exercice ne peut pas durer plus de 24 mois.',
  fevrierChoix: 'Pour une clôture au 28-02, précisez la règle de fin février : dernier jour de février ou 28 février.',
  fevrier29: 'Une clôture au 29-02 suit la règle du dernier jour de février.',
  fevrier28Bissextile: 'Une clôture au 28-02 d’une année bissextile suit la règle du 28 février.',
  fevrierHors: 'La règle de fin février ne s’applique qu’à une clôture au 28-02 ou au 29-02.',
  confirmation: 'La confirmation de durée doit être vraie ou fausse.',
  debutFige: 'Une clôture d’exercice est déjà passée : le début de l’exercice en cours ne se change plus.',
  effacementFige: 'Une clôture d’exercice est déjà passée : les dates de l’exercice ne s’effacent plus.',
};
const confirmez = (du, au) => `L’exercice du ${du} au ${au} ne dure pas douze mois : confirmez cette durée.`;

// « Aujourd'hui » des exemples du cadrage (§ 10 : « Les dates ci-dessous sont des exemples au 12-12-2026 »).
const AUJOURDHUI = '2026-12-12';
// Lecture des dates saisies, celle que le serveur passe à la fonction (précision du 12-12-2026) : dateIsoStricte, en jour.
const lireDate = (valeur) => dateIsoStricte(valeur)?.slice(0, 10) ?? null;
const controler = (corps, { lignes = [], aujourdhui = AUJOURDHUI } = {}) => controlerSaisieExercice({ lignes, aujourdhui, corps, lireDate });
const dates = (exercice) => ({ debut: exercice.debut, cloture: exercice.cloture, finFevrier: exercice.finFevrier });
const ligne = (id, debut, cloture, finFevrier = null) => ({ id, debut, cloture, finFevrier });
const saisi = (id, debut, cloture, finFevrier = null) => ({ debut, cloture, finFevrier, saisi: true, id });
const deduit = (debut, cloture, finFevrier = null) => ({ debut, cloture, finFevrier, saisi: false, id: null });

// Refus de la saisie : classe d'erreur (400 ou 409 selon la classe), message exact. Un 409 n'est jamais une erreur de saisie
// (sinon la route le rendrait en 400), et une demande de confirmation n'est pas un conflit (champ distinct, N4 du contrôle).
const refuse = (corps, contexte, Classe, message, quoi) => {
  assert.throws(() => controler(corps, contexte), (erreur) => {
    assert.ok(erreur instanceof Classe, `${quoi} : ${erreur?.constructor?.name} « ${erreur?.message} », ${Classe.name} attendue`);
    assert.equal(erreur.message, message, quoi);
    if (Classe !== SaisieExerciceInvalide) assert.ok(!(erreur instanceof SaisieExerciceInvalide), `${quoi} : un refus 409 n’est pas une erreur de saisie`);
    if (Classe === ConfirmationDureeRequise) assert.ok(!(erreur instanceof ConflitExercice), `${quoi} : la confirmation n’est pas un conflit`);
    return true;
  }, quoi);
};
const confirmationDemandee = (corps, contexte, du, au, dureeMois, quoi) => {
  assert.throws(() => controler(corps, contexte), (erreur) => {
    assert.ok(erreur instanceof ConfirmationDureeRequise, `${quoi} : ${erreur?.constructor?.name} « ${erreur?.message} »`);
    assert.ok(!(erreur instanceof SaisieExerciceInvalide) && !(erreur instanceof ConflitExercice), `${quoi} : ni saisie invalide ni conflit`);
    assert.deepEqual([erreur.message, erreur.dureeMois], [confirmez(du, au), dureeMois], quoi);
    return true;
  }, quoi);
};

describe('Exercice comptable : fonctions pures (clôture suivante, douze mois, liste des exercices, contrôle de la saisie avec « aujourd’hui » en argument)', () => {
  // Contrat : messages fixes exportés par REFUS_EXERCICE (précision du 12-12-2026), au mot près, apostrophe typographique.
  // Écarte une apostrophe droite, un message reformulé et un message manquant ou en trop.
  test('les textes de refus fixes sont ceux du contrat, au mot près, avec l’apostrophe typographique', () => {
    assert.deepEqual(Object.values(REFUS_EXERCICE).sort(), Object.values(REFUS).sort());
    for (const message of Object.values(REFUS_EXERCICE)) assert.ok(!message.includes('\''), message);
  });

  // Contrat, clotureSuivante : « même jour et même mois de l'année suivante » ; février : finFevrier vrai → dernier jour de février
  // de l'année suivante ; faux ou nul → 28-02. Cadrage § 10 : « Clôture au 28-02-2027 avec « dernier jour » : l'exercice suivant se
  // clôt le 29-02-2028. Même clôture avec « 28 février » : il se clôt le 28-02-2028. » Écarte : une année comptée en 365 jours
  // (30-06-2027 → 29-06-2028, 2028 étant bissextile) ; un 29-02 reconduit par Date.UTC au 01-03 ; « dernier jour » appliqué sans
  // regarder si l'année suivante est bissextile (29-02-2029 inexistant) ; une année bissextile lue « divisible par 4 » (2100).
  test('la clôture suivante est le même jour du même mois l’année suivante, et en fin février suit la règle choisie', () => {
    assert.equal(clotureSuivante('2027-06-30', null), '2028-06-30');
    assert.equal(clotureSuivante('2027-12-31', null), '2028-12-31');
    assert.equal(clotureSuivante('2027-03-31', null), '2028-03-31');
    assert.equal(clotureSuivante('2027-02-27', null), '2028-02-27');
    // Exemples du cadrage.
    assert.equal(clotureSuivante('2027-02-28', true), '2028-02-29');
    assert.equal(clotureSuivante('2027-02-28', false), '2028-02-28');
    // Dernier jour de février : 29-02 les années bissextiles seulement.
    assert.equal(clotureSuivante('2028-02-29', true), '2029-02-28');
    assert.equal(clotureSuivante('2029-02-28', true), '2030-02-28');
    assert.equal(clotureSuivante('2031-02-28', true), '2032-02-29');
    assert.equal(clotureSuivante('2099-02-28', true), '2100-02-28');
    assert.equal(clotureSuivante('2099-02-28', false), '2100-02-28');
    assert.equal(clotureSuivante('2399-02-28', true), '2400-02-29');
    // 28 février : toujours le 28, même une année bissextile ; finFevrier nul vaut « 28 février ».
    assert.equal(clotureSuivante('2028-02-28', false), '2029-02-28');
    assert.equal(clotureSuivante('2031-02-28', false), '2032-02-28');
    assert.equal(clotureSuivante('2031-02-28', null), '2032-02-28');
  });

  // Cadrage § 2.4 : « Un exercice dure douze mois quand sa clôture est l'anniversaire, un an plus tard, de la veille de son début,
  // règle de février appliquée. Exemples : un exercice du 29-02-2036 au 28-02-2037 dure douze mois ; du 01-03-2027 au 29-02-2028,
  // avec « dernier jour de février », aussi. » Écarte la définition naïve du contrôle (N2) : début + 12 mois − 1 jour donne le
  // 27-02-2037 pour un début au 29-02-2036 ; écarte aussi « 365 jours », et une borne lâche (douze mois et un jour admis).
  test('un exercice dure douze mois quand sa clôture est l’anniversaire de la veille de son début, règle de février appliquée', () => {
    assert.equal(estDouzeMois('2026-07-01', '2027-06-30', null), true);
    assert.equal(estDouzeMois('2027-01-01', '2027-12-31', null), true);
    assert.equal(estDouzeMois('2026-12-13', '2027-12-12', null), true);
    // Un jour de plus ou de moins : pas douze mois.
    assert.equal(estDouzeMois('2026-07-01', '2027-07-01', null), false);
    assert.equal(estDouzeMois('2026-07-01', '2027-06-29', null), false);
    assert.equal(estDouzeMois('2026-07-01', '2027-12-31', null), false);
    // Exemples du cadrage.
    assert.equal(estDouzeMois('2036-02-29', '2037-02-28', false), true);
    assert.equal(estDouzeMois('2036-02-29', '2037-02-28', true), true);
    assert.equal(estDouzeMois('2027-03-01', '2028-02-29', true), true);
    // Même début, règle « 28 février » : la clôture de douze mois est le 28-02-2028, et non le 29.
    assert.equal(estDouzeMois('2027-03-01', '2028-02-28', false), true);
    assert.equal(estDouzeMois('2027-03-01', '2028-02-29', false), false);
    assert.equal(estDouzeMois('2027-03-01', '2028-02-28', true), false);
    // Début au lendemain d'un 29-02 : la veille est le 29-02-2028, suivie du 28-02-2029.
    assert.equal(estDouzeMois('2028-03-01', '2029-02-28', true), true);
    // 365 jours depuis le 01-03-2027 mènent au 29-02-2028 : sans la règle « dernier jour », ce n'est pas douze mois.
    assert.equal(estDouzeMois('2027-03-01', '2028-02-29', null), false);
  });

  // Contrat, 409 de confirmation : « dureeMois compte les mois entiers entre le début et le lendemain de la clôture ». Cadrage § 10 :
  // « 18 mois sans confirmation répond 409 confirmationDuree ». Écarte un arrondi au mois supérieur (douze mois et un jour → 13,
  // quinze jours → 1) et un compte des mois entre le début et la clôture elle-même (douze mois → 11).
  test('la durée en mois compte les mois entiers entre le début et le lendemain de la clôture', () => {
    assert.equal(dureeEnMois('2026-07-01', '2027-12-31'), 18);
    assert.equal(dureeEnMois('2026-07-01', '2027-06-30'), 12);
    assert.equal(dureeEnMois('2026-07-01', '2027-07-01'), 12);
    assert.equal(dureeEnMois('2026-07-01', '2027-07-14'), 12);
    assert.equal(dureeEnMois('2026-12-12', '2027-03-31'), 3);
    assert.equal(dureeEnMois('2026-07-01', '2028-07-01'), 24);
    assert.equal(dureeEnMois('2026-12-01', '2026-12-15'), 0);
  });

  // Contrat, exerciceDe : « rend { debut, cloture, finFevrier, saisi }, ou null avant la première ligne ou sans ligne » ; forme
  // { debut, cloture, finFevrier, saisi, id }, id nul pour un exercice déduit (précision du 12-12-2026). Cadrage § 2.2 : « Avant la
  // première ligne, l'exercice est inconnu : aucune date n'est supposée. » Écarte un exercice supposé avant la première ligne
  // (31-12 ou douze mois en arrière), des bornes exclusives, et un exercice déduit marqué saisi.
  test('l’exercice d’un jour est la ligne saisie qui le contient, ou un exercice déduit de douze mois ; il est inconnu sans ligne ou avant la première', () => {
    const lignes = [ligne('L1', '2026-07-01', '2027-06-30')];
    assert.equal(exerciceDe([], AUJOURDHUI), null);
    assert.equal(exerciceDe(lignes, '2026-06-30'), null);
    assert.equal(exerciceDe(lignes, '2020-01-01'), null);
    assert.deepEqual(exerciceDe(lignes, '2026-07-01'), saisi('L1', '2026-07-01', '2027-06-30'));
    assert.deepEqual(exerciceDe(lignes, AUJOURDHUI), saisi('L1', '2026-07-01', '2027-06-30'));
    assert.deepEqual(exerciceDe(lignes, '2027-06-30'), saisi('L1', '2026-07-01', '2027-06-30'));
    assert.deepEqual(exerciceDe(lignes, '2027-07-01'), deduit('2027-07-01', '2028-06-30'));
    assert.deepEqual(exerciceDe(lignes, '2031-03-15'), deduit('2030-07-01', '2031-06-30'));
  });

  // Cadrage § 2.2 : « En fin février, il suit finFevrier. » Exemples du § 10 prolongés. Avec « dernier jour », les exercices
  // déduits se clôturent le 29-02 des années bissextiles ; avec « 28 février », l'exercice qui suit un 28-02 d'une année
  // bissextile commence le 29-02 (c'est l'exemple du 29-02-2036 au 28-02-2037 du cadrage). Écarte une clôture déduite à jour
  // fixe, et une règle de février perdue d'un exercice déduit au suivant.
  test('les exercices déduits d’une clôture au 28-02 suivent la règle de fin février d’année en année', () => {
    const dernierJour = [ligne('F1', '2026-03-01', '2027-02-28', true)];
    assert.deepEqual(exerciceDe(dernierJour, '2028-02-29'), deduit('2027-03-01', '2028-02-29', true));
    assert.deepEqual(exerciceDe(dernierJour, '2028-03-01'), deduit('2028-03-01', '2029-02-28', true));
    assert.deepEqual(exerciceDe(dernierJour, '2032-02-29'), deduit('2031-03-01', '2032-02-29', true));
    const vingtHuit = [ligne('F2', '2026-03-01', '2027-02-28', false)];
    assert.deepEqual(exerciceDe(vingtHuit, '2028-02-28'), deduit('2027-03-01', '2028-02-28', false));
    assert.deepEqual(exerciceDe(vingtHuit, '2028-02-29'), deduit('2028-02-29', '2029-02-28', false));
    assert.deepEqual(exerciceDe(vingtHuit, '2036-02-29'), deduit('2036-02-29', '2037-02-28', false));
  });

  // Contrat, listeExercices : « les exercices, saisis puis déduits, de la première ligne jusqu'à l'exercice qui contient jusqua,
  // puis le suivant ». Cadrage § 10 : « Iris affiche l'exercice en cours, puis l'exercice suivant, du 01-07-2027 au 30-06-2028. »
  // Écarte une liste qui s'arrête à l'exercice en cours, qui oublie les exercices déduits déjà clos, ou qui ignore une ligne saisie
  // après des exercices déduits (exercice dont la clôture a été changée, § 2.1).
  test('la liste va de la première ligne saisie à l’exercice qui contient le jour donné, puis au suivant, lignes saisies et exercices déduits mêlés', () => {
    const une = [ligne('L1', '2026-07-01', '2027-06-30')];
    assert.deepEqual(listeExercices([], AUJOURDHUI), []);
    assert.deepEqual(listeExercices(une, AUJOURDHUI), [saisi('L1', '2026-07-01', '2027-06-30'), deduit('2027-07-01', '2028-06-30')]);
    // Le jour de la clôture appartient encore à l'exercice qui se clôt : la liste s'arrête à son suivant, sans un exercice de plus.
    assert.deepEqual(listeExercices(une, '2027-06-30'), [saisi('L1', '2026-07-01', '2027-06-30'), deduit('2027-07-01', '2028-06-30')]);
    assert.deepEqual(listeExercices(une, '2027-07-01'), [
      saisi('L1', '2026-07-01', '2027-06-30'), deduit('2027-07-01', '2028-06-30'), deduit('2028-07-01', '2029-06-30'),
    ]);
    assert.deepEqual(listeExercices(une, '2029-01-15'), [
      saisi('L1', '2026-07-01', '2027-06-30'), deduit('2027-07-01', '2028-06-30'), deduit('2028-07-01', '2029-06-30'), deduit('2029-07-01', '2030-06-30'),
    ]);
    // Exercice raccourci par un changement de clôture : deux lignes contiguës, puis les exercices déduits de la dernière.
    const changee = [ligne('L1', '2025-01-01', '2025-12-31'), ligne('L2', '2026-01-01', '2026-06-30')];
    assert.deepEqual(listeExercices(changee, AUJOURDHUI), [
      saisi('L1', '2025-01-01', '2025-12-31'), saisi('L2', '2026-01-01', '2026-06-30'), deduit('2026-07-01', '2027-06-30'), deduit('2027-07-01', '2028-06-30'),
    ]);
    assert.deepEqual(exerciceDe(changee, AUJOURDHUI), deduit('2026-07-01', '2027-06-30'));
    // Une ligne saisie après un exercice déduit : l'exercice déduit reste entre les deux.
    const apresDeduit = [ligne('L1', '2025-01-01', '2025-12-31'), ligne('L3', '2027-01-01', '2027-09-30')];
    assert.deepEqual(listeExercices(apresDeduit, '2027-05-01'), [
      saisi('L1', '2025-01-01', '2025-12-31'), deduit('2026-01-01', '2026-12-31'), saisi('L3', '2027-01-01', '2027-09-30'), deduit('2027-10-01', '2028-09-30'),
    ]);
    assert.deepEqual(exerciceDe(apresDeduit, '2026-06-15'), deduit('2026-01-01', '2026-12-31'));
    assert.deepEqual(exerciceDe(apresDeduit, '2027-05-01'), saisi('L3', '2027-01-01', '2027-09-30'));
  });

  // Cadrage § 3 : « CLOS veut dire « date de clôture passée » » ; contrat : « Une clôture passée signifie : une ligne existe, et la
  // clôture de la première ligne est antérieure à aujourd'hui. » Écarte une clôture du jour tenue pour passée (le jour de clôture
  // appartient encore à l'exercice), et une clôture passée sans ligne.
  test('un exercice est clos quand sa clôture précède aujourd’hui, en cours s’il contient aujourd’hui, à venir sinon ; une clôture du jour n’est pas passée', () => {
    const exercice = deduit('2026-07-01', '2027-06-30');
    assert.equal(statutExercice(exercice, '2027-07-01'), 'CLOS');
    assert.equal(statutExercice(exercice, '2027-06-30'), 'EN_COURS');
    assert.equal(statutExercice(exercice, '2026-07-01'), 'EN_COURS');
    assert.equal(statutExercice(exercice, '2026-06-30'), 'A_VENIR');
    assert.equal(cloturePassee([], AUJOURDHUI), false);
    assert.equal(cloturePassee([ligne('L1', '2026-01-01', '2026-12-12')], '2026-12-12'), false);
    assert.equal(cloturePassee([ligne('L1', '2026-01-01', '2026-12-11')], '2026-12-12'), true);
    assert.equal(cloturePassee([ligne('L1', '2025-01-01', '2025-12-31'), ligne('L2', '2026-01-01', '2027-03-31')], '2026-12-12'), true);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Contrôle de la saisie : première saisie
  // --------------------------------------------------------------------------------------------------------------------

  // Cadrage § 10 : « Le super administrateur saisit l'exercice en cours, du 01-07-2026 au 30-06-2027. » Dates en JJ-MM-AAAA ou en
  // AAAA-MM-JJ (contrat, dateIsoStricte). Écarte une lecture MM-JJ-AAAA (le 30-06 n'existe pas en mois 30), et une saisie qui
  // supposerait une autre date.
  test('première saisie : l’exercice en cours du 01-07-2026 au 30-06-2027 est créé, en JJ-MM-AAAA comme en AAAA-MM-JJ', () => {
    for (const corps of [{ debut: '01-07-2026', cloture: '30-06-2027' }, { debut: '2026-07-01', cloture: '2027-06-30' }, { debut: '01-07-2026', cloture: '30-06-2027', finFevrier: null }]) {
      const decision = controler(corps);
      assert.equal(decision.action, 'CREER', JSON.stringify(corps));
      assert.deepEqual(dates(decision.exercice), { debut: '2026-07-01', cloture: '2027-06-30', finFevrier: null });
      assert.ok(!decision.avant, 'pas d’état antérieur à une première saisie');
    }
  });

  // Cadrage § 10, refus 400 : « 31/12/2027, 31-06-2027, 2027-13-01 » ; contrat : « cloture absente, mal formée ou inexistante » ;
  // « debut mal formé ou inexistant » ; « Première saisie sans debut ». Écarte un message unique pour les deux dates, et une date
  // inexistante corrigée (31-06 lu 01-07).
  test('première saisie : une date mal formée ou inexistante, une clôture absente et un début absent sont refusés, chacun par son message', () => {
    for (const cloture of ['31/12/2027', '31-06-2027', '2027-13-01', '30-02-2027', '29-02-2027', '', '2027-6-30', 20270630, null, undefined]) {
      refuse({ debut: '01-07-2026', cloture }, {}, SaisieExerciceInvalide, REFUS.cloture, `clôture ${JSON.stringify(cloture)}`);
    }
    for (const debut of ['01/07/2026', '31-06-2026', '2026-13-01', '29-02-2026', 20260701]) {
      refuse({ debut, cloture: '30-06-2027' }, {}, SaisieExerciceInvalide, REFUS.debut, `début ${JSON.stringify(debut)}`);
    }
    refuse({ cloture: '30-06-2027' }, {}, SaisieExerciceInvalide, REFUS.debutRequis, 'première saisie sans début');
  });

  // Contrat : « Clôture avant ou égale au début ». Une clôture égale au début, le jour même, n'enfreint aucune autre règle. Une
  // clôture strictement antérieure au début est aussi antérieure à aujourd'hui (le début ne peut pas suivre aujourd'hui) : le
  // contrat ne dit pas lequel des deux messages l'emporte, et chacun est exact (point signalé à Claude Code).
  test('première saisie : une clôture égale au début est refusée ; une clôture antérieure au début aussi', () => {
    refuse({ debut: '12-12-2026', cloture: '12-12-2026' }, {}, SaisieExerciceInvalide, REFUS.ordre, 'clôture égale au début');
    assert.throws(() => controler({ debut: '12-12-2026', cloture: '11-12-2026', confirmerDuree: true }), (erreur) => {
      assert.ok(erreur instanceof SaisieExerciceInvalide, erreur?.message);
      assert.ok([REFUS.ordre, REFUS.cloturePassee].includes(erreur.message), erreur.message);
      return true;
    });
  });

  // Cadrage § 3 : « l'exercice saisi contient aujourd'hui : debut ≤ aujourd'hui ≤ cloture ». Bornes incluses : début le jour même,
  // clôture le jour même. Écarte des bornes strictes (un exercice qui commence ou se clôt aujourd'hui refusé) et des bornes
  // décalées d'un jour (clôture d'hier ou début de demain admis).
  test('première saisie : une clôture d’hier et un début de demain sont refusés ; début et clôture le jour même sont admis', () => {
    refuse({ debut: '01-01-2026', cloture: '11-12-2026', confirmerDuree: true }, {}, SaisieExerciceInvalide, REFUS.cloturePassee, 'clôture d’hier');
    refuse({ debut: '13-12-2026', cloture: '12-12-2027' }, {}, SaisieExerciceInvalide, REFUS.debutFutur, 'début de demain, douze mois');
    const clotureDuJour = controler({ debut: '01-01-2026', cloture: '12-12-2026', confirmerDuree: true });
    assert.deepEqual([clotureDuJour.action, dates(clotureDuJour.exercice)], ['CREER', { debut: '2026-01-01', cloture: '2026-12-12', finFevrier: null }]);
    const debutDuJour = controler({ debut: '12-12-2026', cloture: '11-12-2027' });
    assert.deepEqual([debutDuJour.action, dates(debutDuJour.exercice)], ['CREER', { debut: '2026-12-12', cloture: '2027-12-11', finFevrier: null }]);
  });

  // Cadrage § 2.4 : « cloture <= (debut + interval '24 months')::date, soit au plus 24 mois et un jour » ; § 10 : « 25 mois ».
  // Écarte une borne à 24 mois moins un jour (le 01-07-2028 refusé), à 730 jours (le 30-06-2028 serait la borne), et une borne
  // calculée sans ramener le 29-02 au 28-02 d'une année non bissextile (le 01-03-2030 admis pour un début au 29-02-2028).
  test('première saisie : 24 mois et un jour au plus, comme la contrainte de la base', () => {
    const borne = controler({ debut: '01-07-2026', cloture: '01-07-2028', confirmerDuree: true });
    assert.deepEqual([borne.action, dates(borne.exercice)], ['CREER', { debut: '2026-07-01', cloture: '2028-07-01', finFevrier: null }]);
    refuse({ debut: '01-07-2026', cloture: '02-07-2028', confirmerDuree: true }, {}, SaisieExerciceInvalide, REFUS.duree, '24 mois et deux jours');
    refuse({ debut: '01-07-2026', cloture: '31-07-2028', confirmerDuree: true }, {}, SaisieExerciceInvalide, REFUS.duree, '25 mois (exemple du cadrage)');
    const finFevrier = { lignes: [], aujourdhui: '2028-03-15' };
    const bissextile = controler({ debut: '29-02-2028', cloture: '28-02-2030', finFevrier: true, confirmerDuree: true }, finFevrier);
    assert.deepEqual([bissextile.action, dates(bissextile.exercice)], ['CREER', { debut: '2028-02-29', cloture: '2030-02-28', finFevrier: true }]);
    refuse({ debut: '29-02-2028', cloture: '01-03-2030', confirmerDuree: true }, finFevrier, SaisieExerciceInvalide, REFUS.duree, 'début au 29-02, 24 mois et deux jours');
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Contrôle de la saisie : fin février
  // --------------------------------------------------------------------------------------------------------------------

  // Cadrage § 9, règle 6 : « Au 28-02 d'une année non bissextile, la société choisit « dernier jour » ou « 28 février » » ; contrat :
  // finFevrier « absent ou non booléen » refusé. § 10 : « finFevrier absent pour une clôture au 28-02-2027 ». Écarte un choix
  // supposé par défaut (vrai ou faux), et une chaîne ou un nombre lus comme un booléen.
  test('clôture au 28-02 d’une année non bissextile : la règle de fin février est exigée, « dernier jour » ou « 28 février »', () => {
    for (const finFevrier of [undefined, null, 'oui', 'true', 1, 0, '']) {
      refuse({ debut: '01-03-2026', cloture: '28-02-2027', finFevrier }, {}, SaisieExerciceInvalide, REFUS.fevrierChoix, `finFevrier ${JSON.stringify(finFevrier)}`);
    }
    for (const finFevrier of [true, false]) {
      const decision = controler({ debut: '01-03-2026', cloture: '28-02-2027', finFevrier });
      assert.deepEqual([decision.action, dates(decision.exercice)], ['CREER', { debut: '2026-03-01', cloture: '2027-02-28', finFevrier }], `finFevrier ${finFevrier}`);
    }
  });

  // Cadrage § 2.5 et § 9, règle 6 : « vrai pour un 29-02 » ; « faux pour un 28-02 d'une année bissextile, qui n'est pas le dernier
  // jour de février » ; § 10 : « finFevrier faux pour une clôture au 29-02 », « finFevrier vrai pour une clôture au 28-02-2032 »
  // (T1 du contrôle : « Le 28-02 d'une année bissextile avec « dernier jour » est refusé »). Ces cas ne s'atteignent pas toujours
  // par l'API (§ 10) : « aujourd'hui » est ici donné. Écarte une règle « 29-02 jour fixe » (n'existe pas, règle 6) et un 28-02
  // bissextile admis en « dernier jour ».
  test('clôture au 29-02 : « dernier jour » seulement ; clôture au 28-02 d’une année bissextile : « 28 février » seulement', () => {
    const fin2027 = { lignes: [], aujourdhui: '2027-12-12' };
    for (const finFevrier of [false, undefined, null, 'oui']) {
      refuse({ debut: '01-03-2027', cloture: '29-02-2028', finFevrier }, fin2027, SaisieExerciceInvalide, REFUS.fevrier29, `29-02-2028, finFevrier ${JSON.stringify(finFevrier)}`);
    }
    const vingtNeuf = controler({ debut: '01-03-2027', cloture: '29-02-2028', finFevrier: true }, fin2027);
    assert.deepEqual([vingtNeuf.action, dates(vingtNeuf.exercice)], ['CREER', { debut: '2027-03-01', cloture: '2028-02-29', finFevrier: true }], 'douze mois, sans confirmation');
    const fin2031 = { lignes: [], aujourdhui: '2031-12-12' };
    for (const finFevrier of [true, undefined, null, 'non']) {
      refuse({ debut: '01-03-2031', cloture: '28-02-2032', finFevrier }, fin2031, SaisieExerciceInvalide, REFUS.fevrier28Bissextile, `28-02-2032, finFevrier ${JSON.stringify(finFevrier)}`);
    }
    const vingtHuit = controler({ debut: '01-03-2031', cloture: '28-02-2032', finFevrier: false }, fin2031);
    assert.deepEqual([vingtHuit.action, dates(vingtHuit.exercice)], ['CREER', { debut: '2031-03-01', cloture: '2032-02-28', finFevrier: false }], 'douze mois, sans confirmation');
    // 2100 n'est pas bissextile : son 28-02 est le dernier jour de février, et la règle se choisit.
    const fin2099 = { lignes: [], aujourdhui: '2099-12-12' };
    refuse({ debut: '01-03-2099', cloture: '28-02-2100' }, fin2099, SaisieExerciceInvalide, REFUS.fevrierChoix, '28-02-2100 sans règle');
    assert.equal(controler({ debut: '01-03-2099', cloture: '28-02-2100', finFevrier: true }, fin2099).exercice.finFevrier, true);
  });

  // Contrat : « finFevrier présent et non nul pour une autre date » ; § 10 : « finFevrier présent pour une clôture au 31-03 ».
  // Écarte un finFevrier gardé en base pour une autre date (que la contrainte refuserait : 500), et un nul refusé.
  test('la règle de fin février est refusée pour une clôture qui ne tombe ni le 28-02 ni le 29-02 ; nulle, elle est admise', () => {
    for (const finFevrier of [true, false, 'oui']) {
      refuse({ debut: '01-04-2026', cloture: '31-03-2027', finFevrier }, {}, SaisieExerciceInvalide, REFUS.fevrierHors, `31-03-2027, finFevrier ${JSON.stringify(finFevrier)}`);
    }
    refuse({ debut: '28-02-2026', cloture: '27-02-2027', finFevrier: true }, {}, SaisieExerciceInvalide, REFUS.fevrierHors, '27-02, la veille du 28');
    refuse({ debut: '02-03-2026', cloture: '01-03-2027', finFevrier: false }, {}, SaisieExerciceInvalide, REFUS.fevrierHors, '01-03, le lendemain du 28');
    const nulle = controler({ debut: '01-04-2026', cloture: '31-03-2027', finFevrier: null });
    assert.deepEqual([nulle.action, dates(nulle.exercice)], ['CREER', { debut: '2026-04-01', cloture: '2027-03-31', finFevrier: null }]);
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Contrôle de la saisie : confirmation d'une durée autre que douze mois
  // --------------------------------------------------------------------------------------------------------------------

  // Cadrage § 10 : « 18 mois sans confirmation répond 409 confirmationDuree. La même saisie avec confirmation est acceptée. » ;
  // contrat : message exact, dureeMois, confirmerDuree « présent mais non booléen » refusé en 400. Écarte une confirmation lue
  // dans une chaîne (« true », « oui »), une confirmation à faux qui vaudrait accord, et une confirmation demandée pour douze mois.
  test('une durée autre que douze mois demande une confirmation, avec la durée en mois ; confirmée, la saisie est acceptée', () => {
    confirmationDemandee({ debut: '01-07-2026', cloture: '31-12-2027' }, {}, '01-07-2026', '31-12-2027', 18, '18 mois sans confirmation');
    confirmationDemandee({ debut: '01-07-2026', cloture: '31-12-2027', confirmerDuree: false }, {}, '01-07-2026', '31-12-2027', 18, '18 mois, confirmation refusée');
    confirmationDemandee({ debut: '01-07-2026', cloture: '01-07-2027' }, {}, '01-07-2026', '01-07-2027', 12, 'douze mois et un jour');
    confirmationDemandee({ debut: '01-07-2026', cloture: '31-12-2026' }, {}, '01-07-2026', '31-12-2026', 6, 'six mois');
    const confirmee = controler({ debut: '01-07-2026', cloture: '31-12-2027', confirmerDuree: true });
    assert.deepEqual([confirmee.action, dates(confirmee.exercice)], ['CREER', { debut: '2026-07-01', cloture: '2027-12-31', finFevrier: null }]);
    for (const confirmerDuree of ['true', 'oui', 1, null]) {
      refuse({ debut: '01-07-2026', cloture: '31-12-2027', confirmerDuree }, {}, SaisieExerciceInvalide, REFUS.confirmation, `confirmerDuree ${JSON.stringify(confirmerDuree)}`);
    }
    // Douze mois : aucune confirmation, même refusée.
    assert.equal(controler({ debut: '01-07-2026', cloture: '30-06-2027', confirmerDuree: false }).action, 'CREER');
  });

  // Cadrage § 10 : « Du 29-02-2036 au 28-02-2037 : douze mois, sans demande de confirmation. » « Aujourd'hui » au 12-12-2036 : une
  // fonction qui lirait l'horloge (12-12-2026 ou après) refuserait ce début futur. Écarte la définition naïve de douze mois (N2).
  test('du 29-02-2036 au 28-02-2037, comme du 01-03-2027 au 29-02-2028 en « dernier jour », la saisie dure douze mois et n’est pas confirmée', () => {
    for (const finFevrier of [true, false]) {
      const decision = controler({ debut: '29-02-2036', cloture: '28-02-2037', finFevrier }, { lignes: [], aujourdhui: '2036-12-12' });
      assert.deepEqual([decision.action, dates(decision.exercice)], ['CREER', { debut: '2036-02-29', cloture: '2037-02-28', finFevrier }]);
    }
    assert.equal(controler({ debut: '01-03-2027', cloture: '29-02-2028', finFevrier: true }, { lignes: [], aujourdhui: '2027-06-01' }).action, 'CREER');
    // Même début, « 28 février » : douze mois au 28-02-2028, sans confirmation non plus.
    assert.equal(controler({ debut: '01-03-2027', cloture: '28-02-2028', finFevrier: false }, { lignes: [], aujourdhui: '2027-06-01' }).action, 'CREER');
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Contrôle de la saisie : correction, tant qu'aucune clôture n'est passée
  // --------------------------------------------------------------------------------------------------------------------

  // Contrat : « Une ligne, sans clôture passée (correction) : un debut absent vaut le début de la ligne. Mêmes conditions que la
  // première saisie ; action CORRIGER, qui modifie la ligne. » Écarte une correction traitée en création (nouvelle ligne,
  // chevauchement), un début absent refusé, et l'état antérieur perdu (le journal en a besoin).
  test('correction : début et clôture se corrigent aux mêmes conditions, un début absent valant celui de la ligne', () => {
    const lignes = [ligne('L1', '2026-07-01', '2027-06-30')];
    const clotureSeule = controler({ cloture: '31-12-2027', confirmerDuree: true }, { lignes });
    assert.equal(clotureSeule.action, 'CORRIGER');
    assert.deepEqual(clotureSeule.avant, saisi('L1', '2026-07-01', '2027-06-30'));
    assert.deepEqual(dates(clotureSeule.exercice), { debut: '2026-07-01', cloture: '2027-12-31', finFevrier: null });
    const lesDeux = controler({ debut: '01-01-2026', cloture: '31-12-2026' }, { lignes });
    assert.deepEqual([lesDeux.action, lesDeux.avant, dates(lesDeux.exercice)], ['CORRIGER', saisi('L1', '2026-07-01', '2027-06-30'), { debut: '2026-01-01', cloture: '2026-12-31', finFevrier: null }]);
    // Mêmes refus que la première saisie.
    refuse({ debut: '13-12-2026', cloture: '12-12-2027' }, { lignes }, SaisieExerciceInvalide, REFUS.debutFutur, 'correction : début de demain');
    refuse({ cloture: '11-12-2026', confirmerDuree: true }, { lignes }, SaisieExerciceInvalide, REFUS.cloturePassee, 'correction : clôture d’hier');
    refuse({ cloture: '02-07-2028', confirmerDuree: true }, { lignes }, SaisieExerciceInvalide, REFUS.duree, 'correction : 24 mois et deux jours');
    refuse({ cloture: '31/12/2027' }, { lignes }, SaisieExerciceInvalide, REFUS.cloture, 'correction : clôture mal formée');
    confirmationDemandee({ cloture: '31-12-2027' }, { lignes }, '01-07-2026', '31-12-2027', 18, 'correction : 18 mois sans confirmation');
  });

  // Contrat : « Valeurs identiques à E (saisi ou déduit), début, clôture et finFevrier : action INCHANGE, rien n'est écrit, ni la
  // ligne ni le journal. » T1 du contrôle : « Un PUT identique n'écrit rien au journal. » Écarte une comparaison sur la saisie
  // brute (JJ-MM-AAAA contre AAAA-MM-JJ), une comparaison des dates seules (la règle de février changée seule est une
  // correction), et une confirmation redemandée pour un exercice identique déjà confirmé.
  test('correction : une saisie identique, en JJ-MM-AAAA ou en AAAA-MM-JJ, début omis ou non, ne change rien ; la règle de février changée seule est une correction', () => {
    const lignes = [ligne('L1', '2026-07-01', '2027-06-30')];
    for (const corps of [{ debut: '01-07-2026', cloture: '30-06-2027' }, { debut: '2026-07-01', cloture: '2027-06-30' }, { cloture: '30-06-2027' }, { cloture: '30-06-2027', finFevrier: null }]) {
      const decision = controler(corps, { lignes });
      assert.equal(decision.action, 'INCHANGE', JSON.stringify(corps));
      assert.deepEqual(dates(decision.exercice), { debut: '2026-07-01', cloture: '2027-06-30', finFevrier: null });
    }
    const fevrier = [ligne('F1', '2026-03-01', '2027-02-28', true)];
    assert.equal(controler({ cloture: '28-02-2027', finFevrier: true }, { lignes: fevrier }).action, 'INCHANGE');
    const regleChangee = controler({ cloture: '28-02-2027', finFevrier: false }, { lignes: fevrier });
    assert.deepEqual([regleChangee.action, regleChangee.avant, dates(regleChangee.exercice)], ['CORRIGER', saisi('F1', '2026-03-01', '2027-02-28', true), { debut: '2026-03-01', cloture: '2027-02-28', finFevrier: false }]);
    // Un exercice de 18 mois enregistré avec confirmation, renvoyé tel quel sans confirmation.
    const long = [ligne('L2', '2026-07-01', '2027-12-31')];
    assert.equal(controler({ debut: '01-07-2026', cloture: '31-12-2027' }, { lignes: long }).action, 'INCHANGE');
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Contrôle de la saisie : changement de la clôture, une fois une clôture passée
  // --------------------------------------------------------------------------------------------------------------------

  // Contrat : « Une clôture passée : l'exercice en cours, E, est exerciceDe(aujourd'hui) ; un debut présent et différent du début de
  // E répond 409 ; la clôture doit être postérieure ou égale à aujourd'hui ; si E est une ligne, elle est modifiée ; sinon, une
  // ligne est créée pour E. L'action est CHANGER. » Cadrage § 10 : « changer le début répond 409 ; changer la clôture de l'exercice
  // en cours est accepté si elle n'est pas passée ; l'exercice clos ne change pas. » Écarte un début changé admis (exercices non
  // contigus), un refus en 400 (refus d'état : 409, N4), une correction de l'exercice clos (la première ligne), et une clôture
  // passée admise.
  test('après une clôture passée, seule la clôture de l’exercice en cours change : son début ne change pas (409), et la clôture n’est pas antérieure à aujourd’hui', () => {
    const lignes = [ligne('L1', '2025-01-01', '2025-12-31')];
    const E = deduit('2026-01-01', '2026-12-31');
    assert.deepEqual(exerciceDe(lignes, AUJOURDHUI), E);
    const change = controler({ cloture: '30-06-2027', confirmerDuree: true }, { lignes });
    assert.deepEqual([change.action, change.avant, dates(change.exercice)], ['CHANGER', E, { debut: '2026-01-01', cloture: '2027-06-30', finFevrier: null }]);
    const debutIdentique = controler({ debut: '01-01-2026', cloture: '30-06-2027', confirmerDuree: true }, { lignes });
    assert.deepEqual([debutIdentique.action, dates(debutIdentique.exercice)], ['CHANGER', { debut: '2026-01-01', cloture: '2027-06-30', finFevrier: null }]);
    for (const debut of ['02-01-2026', '31-12-2025', '01-01-2025', '12-12-2026']) {
      refuse({ debut, cloture: '30-06-2027', confirmerDuree: true }, { lignes }, ConflitExercice, REFUS.debutFige, `début ${debut} après une clôture passée`);
    }
    refuse({ cloture: '11-12-2026', confirmerDuree: true }, { lignes }, SaisieExerciceInvalide, REFUS.cloturePassee, 'clôture d’hier après une clôture passée');
    const duJour = controler({ cloture: '12-12-2026', confirmerDuree: true }, { lignes });
    assert.deepEqual([duJour.action, dates(duJour.exercice)], ['CHANGER', { debut: '2026-01-01', cloture: '2026-12-12', finFevrier: null }]);
    // Mêmes règles de durée, de confirmation et de février.
    confirmationDemandee({ cloture: '30-06-2027' }, { lignes }, '01-01-2026', '30-06-2027', 18, 'changement : 18 mois sans confirmation');
    refuse({ cloture: '02-01-2028', confirmerDuree: true }, { lignes }, SaisieExerciceInvalide, REFUS.duree, 'changement : 24 mois et un jour, plus un');
    assert.equal(controler({ cloture: '01-01-2028', confirmerDuree: true }, { lignes }).action, 'CHANGER');
    refuse({ cloture: '28-02-2027', confirmerDuree: true }, { lignes }, SaisieExerciceInvalide, REFUS.fevrierChoix, 'changement : 28-02 sans règle');
    refuse({ debut: '01/01/2026', cloture: '30-06-2027', confirmerDuree: true }, { lignes }, SaisieExerciceInvalide, REFUS.debut, 'changement : début mal formé');
  });

  // Contrat : « si E est une ligne, elle est modifiée » (action CHANGER, état antérieur : la ligne) ; « Valeurs identiques à E
  // (saisi ou déduit) : INCHANGE ». Écarte une seconde ligne créée pour un exercice déjà saisi, et une saisie identique à un
  // exercice déduit qui créerait une ligne.
  test('après une clôture passée, l’exercice en cours saisi est changé sur sa ligne ; une saisie identique à l’exercice en cours, déduit ou saisi, ne change rien', () => {
    const deuxLignes = [ligne('L1', '2025-01-01', '2025-12-31'), ligne('L2', '2026-01-01', '2027-03-31')];
    const change = controler({ cloture: '31-12-2026', confirmerDuree: true }, { lignes: deuxLignes });
    assert.deepEqual([change.action, change.avant, dates(change.exercice)], ['CHANGER', saisi('L2', '2026-01-01', '2027-03-31'), { debut: '2026-01-01', cloture: '2026-12-31', finFevrier: null }]);
    assert.equal(controler({ cloture: '31-03-2027' }, { lignes: deuxLignes }).action, 'INCHANGE');
    const uneLigne = [ligne('L1', '2025-01-01', '2025-12-31')];
    for (const corps of [{ cloture: '31-12-2026' }, { debut: '01-01-2026', cloture: '2026-12-31' }]) {
      const decision = controler(corps, { lignes: uneLigne });
      assert.equal(decision.action, 'INCHANGE', JSON.stringify(corps));
      assert.deepEqual(dates(decision.exercice), { debut: '2026-01-01', cloture: '2026-12-31', finFevrier: null });
    }
  });

  // --------------------------------------------------------------------------------------------------------------------
  // Contrôle de la saisie : début vide
  // --------------------------------------------------------------------------------------------------------------------

  // Réponse de Claude Code du 12-12-2026 à la question 1 du rédacteur des tests : « la règle voulue est qu'un debut: '' vaut un
  // début absent » (l'écran envoie debut: '' quand le champ est vide, ExerciceComptable.tsx). Le contrat dit d'un début absent :
  // « Première saisie sans debut » refusée par son message ; en correction, « un debut absent vaut le début de la ligne » ; après
  // une clôture passée, seul « un debut présent et différent du début de E répond 409 ». Écarte un début vide lu comme une date
  // mal formée (400 « au format JJ-MM-AAAA »), un début vide qui vaudrait aujourd'hui ou ferait créer une ligne, et un début vide
  // pris pour un début changé (409 du début figé).
  test('un début vide vaut un début absent : requis en première saisie, celui de la ligne en correction, celui de l’exercice en cours après une clôture passée', () => {
    // Première saisie : le message du début requis, et non celui du format.
    refuse({ debut: '', cloture: '30-06-2027' }, {}, SaisieExerciceInvalide, REFUS.debutRequis, 'première saisie, début vide');
    refuse({ debut: '', cloture: '31-12-2027', confirmerDuree: true }, {}, SaisieExerciceInvalide, REFUS.debutRequis, 'première saisie, début vide, durée confirmée');

    // Correction : le début de la ligne est gardé (CORRIGER si la clôture change, INCHANGE si tout est identique).
    const lignes = [ligne('L1', '2026-07-01', '2027-06-30')];
    const corrigee = controler({ debut: '', cloture: '31-12-2027', confirmerDuree: true }, { lignes });
    assert.deepEqual([corrigee.action, corrigee.avant, dates(corrigee.exercice)], ['CORRIGER', saisi('L1', '2026-07-01', '2027-06-30'), { debut: '2026-07-01', cloture: '2027-12-31', finFevrier: null }]);
    const identique = controler({ debut: '', cloture: '30-06-2027' }, { lignes });
    assert.deepEqual([identique.action, dates(identique.exercice)], ['INCHANGE', { debut: '2026-07-01', cloture: '2027-06-30', finFevrier: null }]);
    // La durée se compte depuis le début de la ligne (01-07-2026), et non depuis aujourd'hui (12-12-2026).
    confirmationDemandee({ debut: '', cloture: '31-12-2027' }, { lignes }, '01-07-2026', '31-12-2027', 18, 'correction, début vide : 18 mois sans confirmation');

    // Après une clôture passée : accepté comme absent, sans le 409 du début figé ; l'exercice en cours est déduit, puis saisi.
    const uneLigne = [ligne('L1', '2025-01-01', '2025-12-31')];
    const E = deduit('2026-01-01', '2026-12-31');
    const changee = controler({ debut: '', cloture: '30-06-2027', confirmerDuree: true }, { lignes: uneLigne });
    assert.deepEqual([changee.action, changee.avant, dates(changee.exercice)], ['CHANGER', E, { debut: '2026-01-01', cloture: '2027-06-30', finFevrier: null }]);
    const inchangee = controler({ debut: '', cloture: '31-12-2026' }, { lignes: uneLigne });
    assert.deepEqual([inchangee.action, dates(inchangee.exercice)], ['INCHANGE', { debut: '2026-01-01', cloture: '2026-12-31', finFevrier: null }]);
    const deuxLignes = [ligne('L1', '2025-01-01', '2025-12-31'), ligne('L2', '2026-01-01', '2027-03-31')];
    const ligneChangee = controler({ debut: '', cloture: '31-12-2026', confirmerDuree: true }, { lignes: deuxLignes });
    assert.deepEqual([ligneChangee.action, ligneChangee.avant, dates(ligneChangee.exercice)], ['CHANGER', saisi('L2', '2026-01-01', '2027-03-31'), { debut: '2026-01-01', cloture: '2026-12-31', finFevrier: null }]);
  });
});

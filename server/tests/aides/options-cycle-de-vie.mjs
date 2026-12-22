// Aide commune des tests qui créent un contrat récurrent par l'API (lot K-3a-1, options du cycle de vie ; réponses de
// Nelson du 22-12-2026 aux cartes de K-3, issue #995). Ce fichier n'est pas un fichier de tests (pas de suffixe
// « .test.mjs ») : le lanceur (run.mjs) ne l'exécute pas.
//
// Depuis K-3a-1, la création d'un contrat récurrent (POST /api/contrats-recurrents) exige :
//  - le préavis de résiliation (`preavisMois`, mois entiers, 0 pour aucun préavis ; « Saisi sur chaque contrat », aucune
//    valeur proposée) ;
//  - avec une reconduction tacite, la durée de chaque reconduction (`dureeReconductionMois`, « De 12 à 60 mois », bornes de
//    l'engagement des paramètres) ;
//  - pour un client qui n'est ni un particulier ni une association, le régime du client (`regimeConsommateur`, « Oui,
//    association proposée » : imposé pour un particulier, proposé pour une association, au choix sinon).
//
// Les fichiers dont l'objet n'est pas ces options (registre, lignes, échéancier, factures d'échéance, matrices…) complètent
// leur corps de création par `avecOptionsCycleDeVie`, sans changer ce qu'ils éprouvent. Les valeurs posées ici sont des
// valeurs de banc, et non des valeurs proposées par Iris (il n'en propose aucune) :
//  - préavis : 1 mois ;
//  - durée de reconduction : celle de l'engagement du corps (un engagement admis est entre les bornes en place, donc une
//    durée de reconduction égale l'est aussi, même quand un test resserre les bornes) ;
//  - régime : « non » (false) pour un client qui n'est ni particulier ni association ; sans la clé pour un particulier ou
//    une association (le serveur pose « oui »).
// Une clé déjà présente dans le corps, même nulle ou invalide, est gardée telle quelle : un test de refus garde son corps.
// Les options elles-mêmes sont éprouvées par contrats-recurrents-cycle-de-vie.test.mjs.

export const PREAVIS_BANC = 1;

// `typeClient` : le type du client du contrat, quand le test le connaît (B2B_FRANCE, celui d'un client créé sans type, sinon).
export function avecOptionsCycleDeVie(corps, typeClient = 'B2B_FRANCE') {
  const complet = { ...corps };
  if (!Object.prototype.hasOwnProperty.call(complet, 'preavisMois')) complet.preavisMois = PREAVIS_BANC;
  if (complet.reconductionTacite === true && !Object.prototype.hasOwnProperty.call(complet, 'dureeReconductionMois')) {
    complet.dureeReconductionMois = Number(complet.dureeEngagementMois);
  }
  if (!Object.prototype.hasOwnProperty.call(complet, 'regimeConsommateur') && typeClient !== 'PARTICULIER' && typeClient !== 'ASSOCIATION') {
    complet.regimeConsommateur = false;
  }
  return complet;
}

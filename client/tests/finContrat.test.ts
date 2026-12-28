import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  AIDE_FIN_CONTRAT, corpsAvecFinContrat, estCommercialActif, libelleFinContrat, modifierFinContrat, peutModifierFinContrat,
  questionFinContrat, quitteLesCommerciaux, type CompteFinContrat,
} from '../src/lib/finContrat.ts';
import { ACTIONS_JOURNAL, CHAMPS_JOURNAL, lisible } from '../src/lib/journalAdministration.ts';

// Lot (i), sous-lot I-2a-1 : date de fin du contrat d'un commercial, préavis compris. Réponse de Nelson du 27-12-2026 à Q-I-16,
// « Fin du contrat, préavis compris » (#1080, commentaire 8129985425). Cadrage d'I-2a, version 1 (#1080, commentaire 8133709552,
// règle 3 : « Écran des comptes : champ « Date de fin du contrat (préavis compris) » dans la désactivation et la sortie des
// commerciaux d'un tel compte, au format JJ-MM-AAAA ») et version 2 (commentaire 8133946390, B1 et M2 à M4 : « Celui qui désactive
// un compte, ou lui fait quitter les commerciaux, saisit la date de fin du contrat (préavis compris), exigée (400) quand le compte
// a eu une attribution avec plan […]. Ensuite, seul le super administrateur la modifie. Elle est effacée quand le compte redevient
// actif et commercial »). Fonctions pures de client/src/lib/finContrat.ts, appelées directement ; la saisie (window.prompt), l'appel
// au serveur et l'alerte sont remplacés par des fonctions d'essai. Le serveur reste juge (tests de
// server/tests/dates-calcul-commissions.test.mjs) : ce fichier prouve ce que l'écran demande, envoie et affiche.
//
// Ce fichier doit être inscrit au script `test:unit` de client/package.json, sans quoi il n'est pas lancé (demande faite à Claude
// Code : le rédacteur des tests ne modifie pas package.json). `test:unit` tourne sous TZ=Pacific/Gambier (UTC−9) : une date
// AAAA-MM-JJ lue comme un instant puis rendue au fuseau du processus tomberait la veille, ce que les attendus en JJ-MM-AAAA
// écartent.

const compte = (champs: Partial<CompteFinContrat> = {}): CompteFinContrat => ({ id: 'id-com', name: 'TEST Commercial Fin', role: 'COMMERCIAL', estCommercial: false, actif: true, dateFinContrat: null, ...champs });

// Saisie d'essai : rend la réponse donnée et garde chaque question posée.
const saisie = (reponse: string | null) => {
  const questions: Array<[string, string | undefined]> = [];
  const demander = (question: string, valeur?: string) => { questions.push([question, valeur]); return reponse; };
  return { demander, questions };
};

// --- Textes ---

// Cadrage v1, règle 3 : le champ dit « Date de fin du contrat », « préavis compris », au format JJ-MM-AAAA ; l'aide reprend la
// règle 7 du cadrage (« un fait générateur au plus tard le jour de fin du contrat compte ») et le cas facultatif de la v2 (la date
// n'est exigée que pour un compte qui a eu un plan). Les textes exacts sont ceux du code (commit 19a7d5f9), gardés ici contre un
// changement involontaire.
test('textes de la date de fin du contrat : question nommant le compte, « préavis compris », format JJ-MM-AAAA, aide sur le fait générateur et le cas sans plan, apostrophes typographiques', () => {
  assert.equal(AIDE_FIN_CONTRAT, 'Un fait générateur au plus tard ce jour-là ouvre une commission ; laissez vide si ce compte n’a jamais eu de plan commercial.');
  const question = questionFinContrat('TEST Jeanne Départ');
  assert.equal(question, `Date de fin du contrat de TEST Jeanne Départ, préavis compris (JJ-MM-AAAA).\n\n${AIDE_FIN_CONTRAT}`);
  for (const morceau of ['Date de fin du contrat', 'préavis compris', 'JJ-MM-AAAA', 'TEST Jeanne Départ']) assert.ok(question.includes(morceau), `question : ${morceau}`);
  for (const texte of [AIDE_FIN_CONTRAT, question]) assert.ok(!texte.includes('\''), `${texte} : apostrophe typographique`);
});

// --- Commercial actif et sortie des commerciaux (mêmes règles que le serveur, isCommercialLike et appliquerFinContrat) ---

// Écarte : un administrateur « aussi commercial » ignoré ; un directeur ou un technicien marqué « aussi commercial » compté (la
// marque ne vaut que pour l'administrateur et le super administrateur) ; un compte désactivé compté.
test('commercial actif : type commercial, ou administrateur et super administrateur marqués « aussi commercial », le compte actif ; la marque ne vaut pour aucun autre type', () => {
  assert.equal(estCommercialActif(compte()), true, 'commercial actif');
  assert.equal(estCommercialActif(compte({ actif: undefined })), true, 'activité absente de la liste : actif');
  assert.equal(estCommercialActif(compte({ actif: false })), false, 'commercial désactivé');
  assert.equal(estCommercialActif(compte({ role: 'ADMIN', estCommercial: true })), true, 'administrateur « aussi commercial »');
  assert.equal(estCommercialActif(compte({ role: 'SUPERADMIN', estCommercial: true })), true, 'super administrateur « aussi commercial »');
  assert.equal(estCommercialActif(compte({ role: 'ADMIN', estCommercial: false })), false, 'administrateur sans la marque');
  assert.equal(estCommercialActif(compte({ role: 'ADMIN', estCommercial: true, actif: false })), false, 'administrateur « aussi commercial » désactivé');
  for (const role of ['DIRECTEUR', 'DIRECTEUR_COMMERCIAL', 'CONDUCTEUR_TRAVAUX', 'TECHNICIEN', 'ASSISTANTE_COMMERCIALE']) {
    assert.equal(estCommercialActif(compte({ role, estCommercial: true })), false, `${role} marqué : la marque ne vaut pas`);
  }
});

// Cadrage v2 : la date est demandée à « celui qui désactive un compte, ou lui fait quitter les commerciaux » (type de compte,
// « aussi commercial »), et à lui seul. Écarte : une date demandée à l'entrée parmi les commerciaux, à la réactivation, à un compte
// qui n'est pas commercial ou déjà sorti ; une promotion de l'administrateur « aussi commercial » en super administrateur (qui
// garde la marque) prise pour une sortie ; un administrateur « aussi commercial » passé technicien (la marque tombe) qui
// resterait commercial.
test('sortie des commerciaux : désactivation, type de compte qui ne peut pas être « aussi commercial », marque retirée ; ni l’entrée, ni la réactivation, ni la promotion qui garde la marque, ni un compte déjà hors des commerciaux', () => {
  // Sorties.
  assert.equal(quitteLesCommerciaux(compte(), { actif: false }), true, 'commercial désactivé');
  assert.equal(quitteLesCommerciaux(compte(), { role: 'CONDUCTEUR_TRAVAUX' }), true, 'commercial devenu conducteur de travaux');
  assert.equal(quitteLesCommerciaux(compte(), { role: 'ADMIN' }), true, 'commercial devenu administrateur, sans la marque');
  assert.equal(quitteLesCommerciaux(compte({ role: 'ADMIN', estCommercial: true }), { estCommercial: false }), true, 'marque retirée');
  assert.equal(quitteLesCommerciaux(compte({ role: 'ADMIN', estCommercial: true }), { role: 'TECHNICIEN' }), true, 'administrateur « aussi commercial » devenu technicien : la marque tombe');
  assert.equal(quitteLesCommerciaux(compte({ role: 'SUPERADMIN', estCommercial: true }), { role: 'CONDUCTEUR_TRAVAUX' }), true, 'super administrateur « aussi commercial » rétrogradé');
  assert.equal(quitteLesCommerciaux(compte({ role: 'SUPERADMIN', estCommercial: true }), { actif: false }), true, 'super administrateur « aussi commercial » désactivé');
  // Pas de sortie.
  assert.equal(quitteLesCommerciaux(compte({ role: 'ADMIN', estCommercial: true }), { role: 'SUPERADMIN' }), false, 'promotion qui garde la marque');
  assert.equal(quitteLesCommerciaux(compte({ role: 'ADMIN', estCommercial: false }), { estCommercial: true }), false, 'marque posée');
  assert.equal(quitteLesCommerciaux(compte({ role: 'DIRECTEUR' }), { role: 'COMMERCIAL' }), false, 'entrée parmi les commerciaux');
  assert.equal(quitteLesCommerciaux(compte({ actif: false }), { actif: true }), false, 'réactivation');
  assert.equal(quitteLesCommerciaux(compte({ actif: false }), { role: 'TECHNICIEN' }), false, 'commercial déjà désactivé qui change de type');
  assert.equal(quitteLesCommerciaux(compte({ role: 'TECHNICIEN' }), { actif: false }), false, 'technicien désactivé');
  assert.equal(quitteLesCommerciaux(compte({ role: 'ADMIN', estCommercial: false }), { actif: false }), false, 'administrateur sans la marque désactivé');
  assert.equal(quitteLesCommerciaux(compte(), { role: 'COMMERCIAL' }), false, 'même type');
});

// --- Corps de la requête du changement ---

// Cadrage v2 : la date est saisie à la sortie, exigée par le serveur s'il le faut (« le serveur l'exige s'il le faut et le dit »,
// commentaire du code) : une saisie vide n'envoie pas de date ; une saisie annulée n'envoie rien. Écarte : une date demandée hors
// sortie ; une saisie annulée qui enverrait quand même le changement (le compte serait désactivé sans date) ; une saisie vide
// envoyée comme date ; des espaces de bord envoyés ; le corps d'origine modifié.
test('corps du changement : date demandée à la sortie seule, préremplie à vide ; saisie annulée : rien n’est envoyé ; saisie vide : corps sans date ; date envoyée sans espaces de bord', () => {
  const com = compte();
  // Pas de sortie, ou compte introuvable dans la liste : corps rendu tel quel, aucune question.
  for (const [quoi, cible, changement] of [
    ['réactivation', compte({ actif: false }), { actif: true }],
    ['marque posée', compte({ role: 'ADMIN' }), { estCommercial: true }],
    ['compte absent de la liste', undefined, { actif: false }],
  ] as Array<[string, CompteFinContrat | undefined, Partial<CompteFinContrat>]>) {
    const { demander, questions } = saisie('31-01-2028');
    const corps = { ...changement };
    assert.equal(corpsAvecFinContrat(cible, changement, corps, demander), corps, `${quoi} : même corps`);
    assert.deepEqual(questions, [], `${quoi} : aucune question`);
  }
  // Sortie, saisie annulée : null.
  const annulee = saisie(null);
  assert.equal(corpsAvecFinContrat(com, { actif: false }, { actif: false }, annulee.demander), null);
  assert.deepEqual(annulee.questions, [[questionFinContrat(com.name), '']], 'une question, préremplie à vide');
  // Sortie, saisie vide ou blanche : corps sans date.
  for (const reponse of ['', '   ']) {
    const vide = saisie(reponse);
    assert.deepEqual(corpsAvecFinContrat(com, { actif: false }, { actif: false }, vide.demander), { actif: false }, `saisie « ${reponse} »`);
  }
  // Sortie, date saisie : ajoutée au corps, sans espaces de bord, le corps d'origine intact.
  const corps = { role: 'CONDUCTEUR_TRAVAUX' };
  const date = saisie('  31-01-2028 ');
  assert.deepEqual(corpsAvecFinContrat(com, { role: 'CONDUCTEUR_TRAVAUX' }, corps, date.demander), { role: 'CONDUCTEUR_TRAVAUX', dateFinContrat: '31-01-2028' });
  assert.deepEqual(corps, { role: 'CONDUCTEUR_TRAVAUX' }, 'corps d’origine intact');
  assert.equal(date.questions.length, 1);
  // Marque retirée d'un administrateur « aussi commercial » : la question nomme le compte.
  const marque = saisie('15-02-2028');
  const adCom = compte({ id: 'id-adcom', name: 'TEST Admin Commercial', role: 'ADMIN', estCommercial: true });
  assert.deepEqual(corpsAvecFinContrat(adCom, { estCommercial: false }, { estCommercial: false }, marque.demander), { estCommercial: false, dateFinContrat: '15-02-2028' });
  assert.deepEqual(marque.questions, [[questionFinContrat('TEST Admin Commercial'), '']]);
});

// --- Affichage avec le compte ---

// Cadrage v1, règle 3 : format JJ-MM-AAAA. Écarte : la date rendue en AAAA-MM-JJ ; une date lue comme un instant puis rendue au
// fuseau du processus (Pacific/Gambier, UTC−9 : la veille, 30-01-2028) ; une mention affichée sans date.
test('mention affichée avec le compte : « Fin du contrat : JJ-MM-AAAA », le jour enregistré même sous un fuseau à l’ouest d’UTC ; aucune mention sans date', () => {
  assert.equal(libelleFinContrat('2028-01-31'), 'Fin du contrat : 31-01-2028');
  assert.equal(libelleFinContrat('2028-01-31T00:00:00.000Z'), 'Fin du contrat : 31-01-2028', 'colonne DATE lue à minuit UTC : même jour');
  assert.equal(libelleFinContrat('2028-02-29'), 'Fin du contrat : 29-02-2028');
  for (const vide of [null, undefined, '']) assert.equal(libelleFinContrat(vide), null, `${String(vide)} : aucune mention`);
});

// Cadrage v2 : « Ensuite, seul le super administrateur la modifie » ; code (règles du serveur, modifierFinContrat) : jamais la
// sienne, et pas sur un commercial actif. Écarte : le bouton proposé à l'administrateur ou au directeur ; sur son propre compte ;
// sur un commercial redevenu actif ; sur un compte sans date (rien à modifier).
test('bouton « Modifier la fin du contrat » : au super administrateur seul, sur un autre compte qui a une date et n’est pas commercial actif', () => {
  const parti = compte({ id: 'id-parti', actif: false, dateFinContrat: '2028-01-31' });
  assert.equal(peutModifierFinContrat(parti, 'id-sa', true), true, 'commercial désactivé avec une date');
  assert.equal(peutModifierFinContrat(parti, undefined, true), true, 'compte connecté inconnu : autre compte');
  assert.equal(peutModifierFinContrat(compte({ role: 'ADMIN', estCommercial: false, dateFinContrat: '2028-01-31' }), 'id-sa', true), true, 'administrateur sorti des commerciaux, actif');
  assert.equal(peutModifierFinContrat(compte({ role: 'CONDUCTEUR_TRAVAUX', dateFinContrat: '2028-01-31' }), 'id-sa', true), true, 'ancien commercial devenu conducteur de travaux');
  assert.equal(peutModifierFinContrat(parti, 'id-sa', false), false, 'administrateur ou directeur');
  assert.equal(peutModifierFinContrat(parti, 'id-parti', true), false, 'son propre compte');
  assert.equal(peutModifierFinContrat(compte({ dateFinContrat: '2028-01-31' }), 'id-sa', true), false, 'commercial actif');
  assert.equal(peutModifierFinContrat(compte({ role: 'ADMIN', estCommercial: true, dateFinContrat: '2028-01-31' }), 'id-sa', true), false, 'administrateur « aussi commercial » actif');
  assert.equal(peutModifierFinContrat(compte({ actif: false, dateFinContrat: null }), 'id-sa', true), false, 'compte sans date');
});

// --- Modification par le super administrateur ---

type Appel = [string, RequestInit];
const serveur = (reponse: () => Promise<Response>) => {
  const appels: Appel[] = [];
  const appeler = async (chemin: string, init: RequestInit) => { appels.push([chemin, init]); return reponse(); };
  return { appeler, appels };
};
const alertes = () => {
  const messages: string[] = [];
  return { avertir: (m: string) => { messages.push(m); }, messages };
};

// Route PATCH /api/users/:id/fin-contrat (code du serveur) : corps { dateFinContrat }, une date JJ-MM-AAAA ou vide (null) pour la
// retirer ; le serveur refuse ce qu'il doit (date exigée, son propre contrat, commercial actif) et l'écran affiche son refus tel
// quel. Écarte : une saisie préremplie en AAAA-MM-JJ ou à la veille ; un appel après une saisie annulée ; une saisie vide envoyée
// comme chaîne vide au lieu de null ; un refus du serveur tu ou remplacé par un texte générique.
test('modification de la date par le super administrateur : saisie préremplie en JJ-MM-AAAA, PATCH /users/:id/fin-contrat avec la date sans espaces de bord, ou null pour une saisie vide ; annulée : aucun appel ; refus du serveur affiché tel quel', async () => {
  const parti = compte({ id: 'id-parti', name: 'TEST Parti', actif: false, dateFinContrat: '2028-01-31T00:00:00.000Z' });
  // Saisie annulée : aucun appel, aucune alerte ; la question est préremplie avec la date en JJ-MM-AAAA.
  {
    const { demander, questions } = saisie(null);
    const { appeler, appels } = serveur(async () => new Response('{}', { status: 200 }));
    const { avertir, messages } = alertes();
    await modifierFinContrat(appeler, parti, demander, avertir);
    assert.deepEqual(questions, [[questionFinContrat('TEST Parti'), '31-01-2028']]);
    assert.deepEqual([appels, messages], [[], []]);
  }
  // Date saisie, admise : un appel, aucune alerte.
  {
    const { demander } = saisie(' 15-02-2028  ');
    const { appeler, appels } = serveur(async () => new Response(JSON.stringify({ id: 'id-parti', dateFinContrat: '2028-02-15' }), { status: 200 }));
    const { avertir, messages } = alertes();
    await modifierFinContrat(appeler, parti, demander, avertir);
    assert.deepEqual(appels.map(([chemin, init]) => [chemin, init.method, JSON.parse(String(init.body))]), [['/users/id-parti/fin-contrat', 'PATCH', { dateFinContrat: '15-02-2028' }]]);
    assert.deepEqual(messages, []);
  }
  // Saisie vide : null envoyé (retrait de la date) ; le refus du serveur (compte qui a eu un plan) est affiché tel quel.
  {
    const refus = 'Ce compte a eu un plan commercial : saisissez la date de fin de son contrat, préavis compris.';
    const { demander } = saisie('   ');
    const { appeler, appels } = serveur(async () => new Response(JSON.stringify({ error: refus }), { status: 400 }));
    const { avertir, messages } = alertes();
    await modifierFinContrat(appeler, parti, demander, avertir);
    assert.deepEqual(appels.map(([, init]) => JSON.parse(String(init.body))), [{ dateFinContrat: null }]);
    assert.deepEqual(messages, [refus]);
  }
  // Compte sans date : saisie préremplie à vide.
  {
    const { demander, questions } = saisie(null);
    await modifierFinContrat(serveur(async () => new Response('{}')).appeler, compte({ actif: false }), demander, alertes().avertir);
    assert.deepEqual(questions.map(([, valeur]) => valeur), ['']);
  }
  // Refus sans message lisible (corps vide ou non JSON) : texte de repli.
  for (const corps of ['{}', 'pas du JSON']) {
    const { avertir, messages } = alertes();
    await modifierFinContrat(serveur(async () => new Response(corps, { status: 500 })).appeler, parti, saisie('15-02-2028').demander, avertir);
    assert.deepEqual(messages, ['Modification de la date de fin du contrat impossible.'], `corps ${corps}`);
  }
  // Serveur injoignable.
  {
    const { avertir, messages } = alertes();
    await modifierFinContrat(serveur(async () => { throw new TypeError('Failed to fetch'); }).appeler, parti, saisie('15-02-2028').demander, avertir);
    assert.deepEqual(messages, ['Impossible de joindre le serveur.']);
  }
});

// --- Journal d'administration ---

// Code du serveur : l'action FIN_CONTRAT (route du super administrateur) et le champ dateFinContrat (AAAA-MM-JJ) des entrées
// DROITS. Écarte : un code affiché au lieu du libellé ; une date affichée en AAAA-MM-JJ ou à la veille sous un fuseau à l'ouest
// d'UTC.
test('journal d’administration : action « Date de fin du contrat », champ « Date de fin du contrat », date lue en JJ-MM-AAAA', () => {
  assert.equal(ACTIONS_JOURNAL.FIN_CONTRAT, 'Date de fin du contrat');
  assert.equal(CHAMPS_JOURNAL.dateFinContrat, 'Date de fin du contrat');
  assert.equal(lisible('2028-01-31', 'dateFinContrat'), '31-01-2028');
  assert.equal(lisible('2028-02-29', 'dateFinContrat'), '29-02-2028');
  assert.equal(lisible(null, 'dateFinContrat'), lisible(null), 'date vide : rendue comme tout champ vide');
});

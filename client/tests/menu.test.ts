import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sectionsMenu } from '../src/lib/menu.ts';
import {
  estEncadrementSav, estEncadrementSuivi, estExcluDesOperations, gereLesChantiersEnCours, gereLesClients, gereLesContrats, gereLesFactures, isAdminRole, isSuperAdminRole,
  litToutesLesAffaires, peutAccederAuxDevis, peutConsulterAnnuaire, peutConsulterPlanning, peutEtreAussiCommercial, peutModifierChantier, peutOuvrirAdministration, peutVoirFinance,
  peutVoirInterventions, peutVoirStatistiques, peutVoirTravaux, roleLabel, ROLES_ANNUAIRE, ROLES_CONTRATS, ROLES_FACTURES, ROLES_INTERVENTIONS, ROLES_TRAVAUX, TYPES_ADMINISTRATION, TYPES_COMPTE,
  voitPrixAchatDevis, gereLesContratsRecurrents, ROLES_CONTRATS_RECURRENTS,
} from '../src/lib/droits.ts';

const liens = (role: string, planningActif = true, permissions: string[] = []) =>
  sectionsMenu({ role, permissions }, planningActif).flatMap((s) => s.entrees.map((e) => e.to)).sort();

// Règles de visibilité de l'ancien menu à plat, réécrites ici à part : le regroupement ne
// doit ni montrer ni cacher une seule entrée par rapport à elles. Seules évolutions depuis :
// l'annuaire des clients ouvert au technicien (décision de Nelson du 13-10-2026), puis au
// conducteur de travaux (décision du 16-10-2026), l'écran des règlements, réservé à
// l'administration (décision A3 du 16-10-2026), le planning et l'administration fermés au
// directeur commercial, à l'assistante commerciale et au comptable (#179, décision 11), et le directeur, qui a les
// droits de l'administration depuis le lot « Directeur aligné sur l'administration » (décision de Nelson du 24-10-2026,
// point 14, « Tout, réglages compris »), hors réglages du super administrateur. Enfin l'assistante technique (lot
// « Assistante technique », PR AT-1, cadrage v2.1, « Écran ») : interventions SAV, planning, liste des chantiers, clients
// et administration réduite, sans devis (sauf permission), journaux Travaux, contrats, facturation, statistiques,
// performances ni catalogue ; puis, avec la PR AT-2a (réponses 3 et 9 de Nelson du 06-11-2026), les contrats de maintenance,
// comme l'administration (gereLesContrats, ROLES_CONTRATS) ; avec la PR AT-2b (réponse 10 du 06-11-2026), les journaux
// des achats et des heures (peutVoirTravaux, ROLES_TRAVAUX), sans les statistiques Travaux ; enfin, avec la PR AT-3 (décisions
// du 24-10-2026, points 27, 30 et 36), l'entrée « Factures » seule de la section Facturation (gereLesFactures, ROLES_FACTURES).
// Lot (k), sous-lot K-1a-3 (cadrage, « Navigation » ; réponse « 10.A » de Nelson du 28-11-2026) : « Contrats récurrents », pour
// l'administration et l'assistante technique (gereLesContratsRecurrents, ROLES_CONTRATS_RECURRENTS). Sous-lot FE-2b-2 (cadrage
// FE-2b-2 v2 du 13-12-2026, § 2.1, § 4 et D1) : « TVA à 0 % et unités », pour l'administration seule, comme le plan comptable.
function attendu(role: string, planningActif: boolean, permissions: string[]) {
  const admin = role === 'ADMIN' || role === 'SUPERADMIN' || role === 'DIRECTEUR';
  const commercial = role === 'COMMERCIAL';
  // Seul le commercial est exclu des opérations (estExcluDesOperations) : le directeur ne l'est plus.
  const exclu = commercial;
  const sansPlanning = ['DIRECTEUR_COMMERCIAL', 'ASSISTANTE_COMMERCIALE', 'COMPTABLE'].includes(role);
  const travaux = admin || role === 'CONDUCTEUR_TRAVAUX' || role === 'RESPONSABLE';
  const regles: [string, boolean][] = [
    ['/', true], ['/chantiers', true],
    ['/devis', role === 'SUPERADMIN' || permissions.includes('devis:read')],
    ['/interventions', travaux || role === 'TECHNICIEN' || role === 'ASSISTANTE_TECHNIQUE'],
    ['/contrats-maintenance', admin || role === 'ASSISTANTE_TECHNIQUE'], ['/contrats-recurrents', admin || role === 'ASSISTANTE_TECHNIQUE'], ['/prete-a-facturer', admin], ['/factures', admin || role === 'ASSISTANTE_TECHNIQUE'], ['/reglements', admin], ['/mentions-legales', admin],
    ['/comptabilite', admin], ['/tva-zero-et-unites', admin], ['/clients', admin || role === 'TECHNICIEN' || role === 'CONDUCTEUR_TRAVAUX' || role === 'ASSISTANTE_TECHNIQUE'], ['/catalogue', admin],
    ['/achats', travaux || role === 'ASSISTANTE_TECHNIQUE'], ['/heures', travaux || role === 'ASSISTANTE_TECHNIQUE'], ['/statistiques', travaux],
    ['/planning', !exclu && !sansPlanning && planningActif], ['/resultat-commercial', commercial],
    // Administration : plus pour le technicien, qui ne modifie plus les référentiels (lot pilote 3),
    // ni pour les trois types que #179 en écarte.
    ['/admin', !exclu && role !== 'TECHNICIEN' && !sansPlanning], ['/societe', admin], ['/administration/api', role === 'SUPERADMIN'],
    ['/performances', admin], ['/commerciaux', admin],
    // Lot (i), sous-lot I-3a (cadrage d'I-3, version 2, #1080, § 3, écran, point 1 : « Page séparée "Commissions", au menu de
    // l'administration (mêmes rôles que la route) ») : super administrateur, administrateur et directeur, comme GET /api/commissions.
    ['/commissions', admin],
  ];
  return regles.filter(([, visible]) => visible).map(([to]) => to).sort();
}

test('chaque rôle voit exactement les mêmes pages qu’avant le regroupement', () => {
  // Les onze types, relus de la table (une liste écrite ici oublierait un type ajouté), chacun nommé.
  const roles = TYPES_COMPTE.map((type) => type.valeur);
  assert.equal(roles.length, 11);
  for (const role of ['SUPERADMIN', 'ADMIN', 'CONDUCTEUR_TRAVAUX', 'RESPONSABLE', 'TECHNICIEN', 'COMMERCIAL', 'COMPTABLE', 'ASSISTANTE_COMMERCIALE', 'DIRECTEUR_COMMERCIAL', 'DIRECTEUR', 'ASSISTANTE_TECHNIQUE']) assert.ok(roles.includes(role), role);
  for (const role of roles) {
    for (const planningActif of [true, false]) {
      for (const permissions of [[], ['devis:read']]) {
        assert.deepEqual(liens(role, planningActif, permissions), attendu(role, planningActif, permissions), `${role} planning=${planningActif} ${permissions.join(',')}`);
      }
    }
  }
});

test('un administrateur voit les thèmes dans l’ordre du travail, sans section vide', () => {
  const sections = sectionsMenu({ role: 'ADMIN', permissions: ['devis:read'] }, true);
  assert.deepEqual(sections.map((s) => s.titre ?? 'Accueil'), ['Accueil', 'Chantiers', 'Interventions', 'Facturation', 'Pilotage', 'Référentiels', 'Réglages']);
  assert.deepEqual(sections[1].entrees.map((e) => e.libelle), ['Liste des chantiers', 'Devis', 'Planning', 'Journal des achats', 'Journal des heures']);
});

test('un commercial n’a que ses sections : ni facturation, ni réglages', () => {
  const sections = sectionsMenu({ role: 'COMMERCIAL', permissions: [] }, true);
  assert.deepEqual(sections.map((s) => s.titre ?? 'Accueil'), ['Accueil', 'Chantiers', 'Pilotage']);
  assert.deepEqual(sections[2].entrees.map((e) => e.to), ['/resultat-commercial']);
});

test('seuls l’accueil et la liste des chantiers sont actifs sur leur chemin exact', () => {
  const entrees = sectionsMenu({ role: 'SUPERADMIN' }, true).flatMap((s) => s.entrees);
  assert.deepEqual(entrees.filter((e) => e.exact).map((e) => e.to), ['/', '/chantiers']);
});

test('sans compte connu ni type de compte, le menu ne reprend plus celui d’un conducteur : l’accueil et la liste des chantiers seuls (#206)', () => {
  // PR A4 du lot « anomalies d'écran », #206 (cadrage, version 2, contrôlé : C1 et C7). Choix par défaut, à confirmer
  // (règle 5, option la plus restrictive) : un compte sans rôle n'a aucun rôle, et non celui d'un conducteur. Jusqu'à
  // A4, le menu traitait un rôle absent en conducteur (planning, journaux, interventions, administration) ; les
  // statistiques, l'annuaire et les devis, qui se décident sur le compte lui-même, restaient déjà masqués.
  const versListe = (sections: ReturnType<typeof sectionsMenu>) => sections.flatMap((s) => s.entrees.map((e) => e.to)).sort();
  const sansRole = ['/', '/chantiers'];
  for (const planningActif of [true, false]) {
    for (const [cas, compte] of [
      ['aucun compte (null)', null], ['aucun compte (undefined)', undefined], ['compte vide', {}],
      ['rôle vide', { role: '' }], ['rôle undefined', { role: undefined }], ['rôle null', { role: null as unknown as string }],
      // Compte d'un conducteur relu par /api/me, dont le rôle manque : ses permissions ne rendent pas son menu.
      ['permissions d’un conducteur sans rôle', { id: 'ct', name: 'Conducteur', permissions: ['chantiers:read', 'chantiers:write', 'clients:read'] }],
    ] as const) {
      const obtenu = versListe(sectionsMenu(compte, planningActif));
      assert.deepEqual(obtenu, sansRole, `${cas}, planning=${planningActif}`);
      // Lecture écartée, nommée : l'ancien repli sur le conducteur (moins statistiques et annuaire).
      const ancienRepli = attendu('CONDUCTEUR_TRAVAUX', planningActif, []).filter((to) => to !== '/statistiques' && to !== '/clients');
      assert.notDeepEqual(obtenu, ancienRepli, `${cas}, planning=${planningActif} : pas le menu d'un conducteur`);
      for (const to of ['/planning', '/achats', '/heures', '/interventions', '/admin']) assert.equal(obtenu.includes(to), false, `${cas} : ${to}`);
    }
  }
  // L'accueil garde son libellé commun, et non « Ma journée » du technicien.
  assert.deepEqual(sectionsMenu(null, true)[0].entrees.map((e) => [e.to, e.libelle]), [['/', 'Tableau de bord']]);
  assert.deepEqual(sectionsMenu(null, true).map((s) => s.titre ?? 'Accueil'), ['Accueil', 'Chantiers']);
});

// Lot « Directeur aligné sur l'administration » (cadrage version 3) : décision de Nelson du 24-10-2026, point 14 (« Tout,
// réglages compris »), la lecture de Claude Code consignée au même point gardant au super administrateur ses réglages.
// Le directeur a le menu de l'administrateur, permissions égales (celles que /api/me rend aux deux types sont les mêmes),
// planning actif ou coupé ; il n'a pas l'entrée « API d'intégration » du super administrateur.
test('un directeur a le menu de l’administrateur, sans les entrées du super administrateur ; seul le commercial reste exclu des opérations', () => {
  const droitsAdministration = ['devis:read', 'devis:write', 'clients:read', 'chantiers:read', 'chantiers:write', 'chantiers:archive'];
  for (const planningActif of [true, false]) {
    for (const permissions of [[], droitsAdministration]) {
      assert.deepEqual(liens('DIRECTEUR', planningActif, permissions), liens('ADMIN', planningActif, permissions), `planning=${planningActif} ${permissions.join(',')}`);
    }
    const directeur = liens('DIRECTEUR', planningActif, droitsAdministration);
    for (const to of ['/admin', '/catalogue', '/factures', '/reglements', '/comptabilite', '/contrats-maintenance', '/interventions', '/achats', '/heures', '/statistiques', '/performances', '/commerciaux', '/clients', '/societe', '/devis']) {
      assert.equal(directeur.includes(to), true, `planning=${planningActif} : ${to}`);
    }
    assert.equal(directeur.includes('/planning'), planningActif, `planning=${planningActif} : /planning`);
    // Entrée du super administrateur : jamais pour le directeur, toujours pour le super administrateur.
    assert.equal(directeur.includes('/administration/api'), false);
    assert.equal(liens('SUPERADMIN', planningActif, droitsAdministration).includes('/administration/api'), true);
    assert.equal(directeur.includes('/resultat-commercial'), false, 'pas « aussi commercial »');
  }
  // Mêmes sections que l'administrateur, dans le même ordre.
  assert.deepEqual(sectionsMenu({ role: 'DIRECTEUR', permissions: ['devis:read'] }, true).map((s) => [s.titre ?? 'Accueil', s.entrees.map((e) => e.to)]),
    sectionsMenu({ role: 'ADMIN', permissions: ['devis:read'] }, true).map((s) => [s.titre ?? 'Accueil', s.entrees.map((e) => e.to)]));
  assert.equal(roleLabel('DIRECTEUR'), 'Directeur');
  // Même exclusion que blockCommercial côté serveur : le commercial seulement (le directeur en sort avec ce lot).
  assert.deepEqual(['SUPERADMIN', 'ADMIN', 'CONDUCTEUR_TRAVAUX', 'RESPONSABLE', 'TECHNICIEN', 'COMMERCIAL', 'COMPTABLE', 'ASSISTANTE_COMMERCIALE', 'DIRECTEUR_COMMERCIAL', 'DIRECTEUR', 'ASSISTANTE_TECHNIQUE']
    .filter((role) => estExcluDesOperations(role)), ['COMMERCIAL']);
  assert.equal(estExcluDesOperations('DIRECTEUR'), false);
});

test('une seule liste des types de l’administration : le directeur y est, avec l’administrateur et le super administrateur ; « aussi commercial » reste aux deux derniers (décision 7 de #182)', () => {
  assert.deepEqual([...TYPES_ADMINISTRATION].sort(), ['ADMIN', 'DIRECTEUR', 'SUPERADMIN']);
  for (const { valeur } of TYPES_COMPTE) {
    assert.equal(isAdminRole(valeur), ['ADMIN', 'DIRECTEUR', 'SUPERADMIN'].includes(valeur), `isAdminRole(${valeur})`);
    assert.equal(isSuperAdminRole(valeur), valeur === 'SUPERADMIN', `isSuperAdminRole(${valeur})`);
    // Case « aussi commercial » : ni le directeur, qui a pourtant les droits de l'administration, ni un autre type.
    assert.equal(peutEtreAussiCommercial(valeur), ['ADMIN', 'SUPERADMIN'].includes(valeur), `peutEtreAussiCommercial(${valeur})`);
  }
  for (const role of ['', null, undefined]) {
    assert.equal(isAdminRole(role), false);
    assert.equal(peutEtreAussiCommercial(role), false);
  }
  // Lecture écartée, nommée : « aussi commercial » ouvert à tout type de l'administration (isAdminRole).
  assert.notEqual(peutEtreAussiCommercial('DIRECTEUR'), isAdminRole('DIRECTEUR'));
});

test('l’annuaire, les statistiques, le planning et l’administration s’ouvrent au directeur, comme à l’administrateur', () => {
  // Annuaire : la liste des routes privées (/clients) et du menu part des types de l'administration (R2 du contrôle).
  for (const role of TYPES_ADMINISTRATION) assert.ok(ROLES_ANNUAIRE.includes(role), role);
  // L'assistante technique y entre avec le lot AT-1 (elle choisit le client d'une intervention SAV ; clients:read).
  assert.deepEqual([...ROLES_ANNUAIRE].sort(), ['ADMIN', 'ASSISTANTE_TECHNIQUE', 'CONDUCTEUR_TRAVAUX', 'DIRECTEUR', 'SUPERADMIN', 'TECHNICIEN']);
  const directeur = { role: 'DIRECTEUR', permissions: [] };
  assert.equal(peutConsulterAnnuaire(directeur), true);
  assert.equal(peutVoirStatistiques(directeur), true);
  assert.equal(peutConsulterPlanning('DIRECTEUR'), true);
  assert.equal(peutOuvrirAdministration('DIRECTEUR'), true);
  // L'accès financier reste une décision du super administrateur : le directeur ne l'a pas par son type.
  assert.equal(peutVoirFinance(directeur), false);
  assert.equal(peutVoirFinance({ ...directeur, accesFinance: true }), true);
});

test('le technicien garde le planning en consultation, sans l’administration (lot pilote 3)', () => {
  const visibles = liens('TECHNICIEN', true, ['chantiers:read', 'clients:read']);
  assert.equal(visibles.includes('/planning'), true);
  assert.equal(visibles.includes('/admin'), false);
  assert.equal(peutOuvrirAdministration('TECHNICIEN'), false);
  assert.equal(peutOuvrirAdministration('CONDUCTEUR_TRAVAUX'), true);
  assert.equal(peutOuvrirAdministration('COMMERCIAL'), false);
});

test('l’accueil du technicien s’intitule « Ma journée », celui des autres « Tableau de bord » (lot pilote 3b-4)', () => {
  const accueil = (role: string) => sectionsMenu({ role, permissions: [] }, true)[0].entrees.map((e) => [e.to, e.libelle]);
  assert.deepEqual(accueil('TECHNICIEN'), [['/', 'Ma journée']]);
  for (const role of ['SUPERADMIN', 'ADMIN', 'CONDUCTEUR_TRAVAUX', 'RESPONSABLE', 'COMMERCIAL', 'DIRECTEUR']) assert.deepEqual(accueil(role), [['/', 'Tableau de bord']], role);
});

test('l’accès financier ne vaut jamais pour un technicien, même enregistré', () => {
  assert.equal(peutVoirFinance({ role: 'TECHNICIEN', permissions: [], accesFinance: true }), false);
  assert.equal(peutVoirFinance({ role: 'CONDUCTEUR_TRAVAUX', permissions: [], accesFinance: true }), true);
  assert.equal(peutVoirFinance({ role: 'CONDUCTEUR_TRAVAUX', permissions: [], accesFinance: false }), false);
  assert.equal(peutVoirFinance({ role: 'SUPERADMIN', permissions: [] }), true);
});

test('le technicien et le conducteur consultent l’annuaire des clients, dans les référentiels, sans le catalogue', () => {
  for (const [role, permissions] of [['TECHNICIEN', ['chantiers:read', 'clients:read']], ['CONDUCTEUR_TRAVAUX', ['chantiers:read', 'chantiers:write', 'clients:read']]] as const) {
    const sections = sectionsMenu({ role, permissions: [...permissions] }, true);
    const referentiels = sections.find((s) => s.titre === 'Référentiels');
    assert.deepEqual(referentiels?.entrees.map((e) => e.to), ['/clients'], role);
  }
  // Les autres profils qui portent clients:read (commercial, comptable…) n'ont pas l'écran ; le directeur, qui a les droits
  // de l'administration, l'a dans ses référentiels, avec le catalogue.
  for (const role of ['COMMERCIAL', 'COMPTABLE', 'ASSISTANTE_COMMERCIALE', 'DIRECTEUR_COMMERCIAL', 'RESPONSABLE']) {
    assert.equal(liens(role, true, ['clients:read']).includes('/clients'), false, role);
  }
  const referentielsDirecteur = sectionsMenu({ role: 'DIRECTEUR', permissions: ['clients:read'] }, true).find((s) => s.titre === 'Référentiels');
  assert.deepEqual(referentielsDirecteur?.entrees.map((e) => e.to), ['/clients', '/catalogue']);
});

// #179 (décision 11 de la proposition de droits) : le directeur commercial, l'assistante commerciale
// et le comptable n'ont ni le planning ni l'administration, comme le commercial. #206 (C7 du contrôle du
// cadrage de A4) : un rôle absent non plus, et non plus le repli du conducteur. Le directeur les a depuis le lot
// « Directeur aligné sur l'administration ».
test('le directeur commercial, l’assistante commerciale et le comptable n’ont ni planning ni administration (#179), ni un compte sans type (#206)', () => {
  for (const role of ['DIRECTEUR_COMMERCIAL', 'ASSISTANTE_COMMERCIALE', 'COMPTABLE', 'COMMERCIAL']) {
    assert.equal(peutConsulterPlanning(role), false, role);
    assert.equal(peutOuvrirAdministration(role), false, role);
    assert.equal(liens(role).includes('/planning'), false, role);
    assert.equal(liens(role).includes('/admin'), false, role);
  }
  for (const role of ['SUPERADMIN', 'ADMIN', 'DIRECTEUR', 'CONDUCTEUR_TRAVAUX', 'RESPONSABLE', 'TECHNICIEN']) {
    assert.equal(peutConsulterPlanning(role), true, role);
    assert.equal(liens(role).includes('/planning'), true, role);
  }
  // #206, choix par défaut, à confirmer (règle 5, option la plus restrictive) : sans compte connu, aucun rôle, donc ni
  // planning ni administration ; ce n'est plus le repli du conducteur, qui les avait.
  for (const role of [undefined, null, '']) {
    assert.equal(peutConsulterPlanning(role), false, `rôle absent (${JSON.stringify(role)}) : pas de planning`);
    assert.equal(peutOuvrirAdministration(role), false, `rôle absent (${JSON.stringify(role)}) : pas d'administration`);
  }
  assert.equal(peutConsulterPlanning(), false, 'sans argument : pas de planning');
  assert.equal(peutOuvrirAdministration(), false, 'sans argument : pas d’administration');
  assert.equal(liens('').includes('/planning') || liens('').includes('/admin'), false, 'rôle vide : ni planning ni administration au menu');
});

// Lot « Assistante technique », PR AT-1 (cadrage v2.1, « Écran » et « Fermé à AT-1 » ; décisions de Nelson du 24-10-2026,
// points 15, 16, 18 et 28, réponse 7 du 06-11-2026). Menu : Interventions SAV, Planning, Liste des chantiers, Clients et
// Administration ; ni Statistiques, Performances, Mes commerciaux (fermés, choix par défaut, à confirmer), ni catalogue
// (administration). PR AT-2a (réponses 3 et 9 du 06-11-2026 : « Tous, contrats compris ») : Devis, ouvert par la permission
// devis:read que son type porte désormais, et Contrats de maintenance (gereLesContrats). PR AT-2b (réponse 10 du 06-11-2026) :
// Journal des achats et Journal des heures (peutVoirTravaux). PR AT-3 (points 27, 30 et 36 du 24-10-2026 ; T7 du contrôle de
// cohérence) : la section Facturation, réduite à « Factures » (gereLesFactures) ; « Prêt à facturer », « Règlements »,
// « Mentions & CGV » et « Plan comptable » restent à l'administration. Lot K-1a-3 (réponse « 10.A » du 28-11-2026) : « Contrats
// récurrents », après « Contrats de maintenance » (gereLesContratsRecurrents).
test('assistante technique : menu exact (Liste des chantiers, Devis, Planning, Journal des achats, Journal des heures, Interventions SAV, Contrats de maintenance, Contrats récurrents, Factures, Clients, Administration), sans prêt à facturer, règlements, mentions, plan comptable, statistiques ni catalogue', () => {
  // Permissions par défaut du type (DEFAULT_USER_PERMISSIONS côté serveur) depuis AT-2b.
  const permissions = ['clients:read', 'chantiers:read', 'chantiers:write', 'devis:read', 'devis:write'];
  const sections = sectionsMenu({ role: 'ASSISTANTE_TECHNIQUE', permissions }, true);
  assert.deepEqual(sections.map((s) => [s.titre ?? 'Accueil', s.entrees.map((e) => e.libelle)]), [
    ['Accueil', ['Tableau de bord']],
    ['Chantiers', ['Liste des chantiers', 'Devis', 'Planning', 'Journal des achats', 'Journal des heures']],
    ['Interventions', ['Interventions SAV', 'Contrats de maintenance', 'Contrats récurrents']],
    ['Facturation', ['Factures']],
    ['Référentiels', ['Clients']],
    ['Réglages', ['Administration']],
  ]);
  const visibles = liens('ASSISTANTE_TECHNIQUE', true, permissions);
  for (const to of ['/devis', '/contrats-maintenance', '/contrats-recurrents', '/interventions', '/planning', '/chantiers', '/clients', '/admin', '/achats', '/heures', '/factures']) assert.equal(visibles.includes(to), true, to);
  for (const to of ['/prete-a-facturer', '/reglements', '/mentions-legales', '/comptabilite', '/tva-zero-et-unites',
    '/statistiques', '/resultat-commercial', '/performances', '/commerciaux', '/catalogue', '/societe', '/administration/api']) {
    assert.equal(visibles.includes(to), false, to);
  }
  // Devis : l'entrée suit la permission devis:read, et non le type (ses permissions d'AT-1, sans le droit devis, la cachent) ;
  // les contrats, eux, suivent le type.
  const sansDevis = liens('ASSISTANTE_TECHNIQUE', true, ['clients:read', 'chantiers:read', 'chantiers:write']);
  assert.deepEqual(sansDevis, visibles.filter((to) => to !== '/devis'));
  // Module Planning coupé : l'entrée disparaît, comme pour les autres comptes ; le reste ne bouge pas.
  assert.deepEqual(liens('ASSISTANTE_TECHNIQUE', false, permissions), visibles.filter((to) => to !== '/planning'));
  // Lectures écartées, nommées : le menu de l'assistante commerciale (sans planning, SAV ni contrats), celui du conducteur
  // (journaux Travaux et statistiques, sans contrats) et celui de l'administration. Les journaux Travaux suivent son type, et non
  // la permission chantiers:write (le serveur l'applique) : sans elle, l'entrée reste.
  for (const autre of ['ASSISTANTE_COMMERCIALE', 'CONDUCTEUR_TRAVAUX', 'ADMIN']) assert.notDeepEqual(visibles, liens(autre, true, permissions), autre);
  assert.equal(liens('CONDUCTEUR_TRAVAUX', true, permissions).includes('/statistiques'), true, 'témoin : le conducteur a les statistiques Travaux');
  assert.equal(liens('ASSISTANTE_TECHNIQUE', true, ['clients:read', 'chantiers:read', 'devis:read', 'devis:write']).includes('/achats'), true, 'journaux : selon le type');
  assert.equal(liens('CONDUCTEUR_TRAVAUX', true, permissions).includes('/contrats-maintenance'), false, 'contrats : pas au conducteur, même avec le droit devis');
  assert.equal(liens('ASSISTANTE_COMMERCIALE', true, permissions).includes('/contrats-maintenance'), false, 'contrats : pas à l’assistante commerciale');
  assert.equal(peutVoirStatistiques({ role: 'ASSISTANTE_TECHNIQUE', permissions }), false);
  assert.equal(peutAccederAuxDevis({ role: 'ASSISTANTE_TECHNIQUE', permissions }), true);
  assert.equal(peutAccederAuxDevis({ role: 'ASSISTANTE_TECHNIQUE', permissions: ['clients:read', 'chantiers:read'] }), false);
  assert.equal(peutConsulterAnnuaire({ role: 'ASSISTANTE_TECHNIQUE', permissions }), true);
  assert.equal(peutConsulterPlanning('ASSISTANTE_TECHNIQUE'), true);
  assert.equal(peutOuvrirAdministration('ASSISTANTE_TECHNIQUE'), true);
  assert.equal(estExcluDesOperations('ASSISTANTE_TECHNIQUE'), false);
  // L'accès financier n'est pas porté par le type.
  assert.equal(peutVoirFinance({ role: 'ASSISTANTE_TECHNIQUE', permissions }), false);
});

// Même cadrage (« Écran », « SAV sur toute la société ») : écran des interventions, encadrement du SAV (nouvelle
// intervention, matériel, coûts sans taux) et encadrement du suivi (« à suivre », suite), type par type, écrits ici à
// part et non relus du code ; mêmes règles que le serveur (estEncadrementCoutIntervention, estEncadrementSuivi).
test('écran des interventions, encadrement du SAV et du suivi : l’assistante technique y entre comme le conducteur, type par type', () => {
  const ATTENDU: Record<string, [boolean, boolean, boolean]> = {
    //                       interventions, encadrement SAV, encadrement suivi
    SUPERADMIN: [true, true, true],
    ADMIN: [true, true, true],
    DIRECTEUR: [true, true, true],
    CONDUCTEUR_TRAVAUX: [true, true, true],
    ASSISTANTE_TECHNIQUE: [true, true, true],
    RESPONSABLE: [true, false, true],
    TECHNICIEN: [true, false, false],
    COMMERCIAL: [false, false, false],
    DIRECTEUR_COMMERCIAL: [false, false, false],
    ASSISTANTE_COMMERCIALE: [false, false, false],
    COMPTABLE: [false, false, false],
  };
  assert.deepEqual(Object.keys(ATTENDU).sort(), TYPES_COMPTE.map((type) => type.valeur).sort(), 'les onze types, ni plus ni moins');
  for (const [role, [interventions, sav, suivi]] of Object.entries(ATTENDU)) {
    assert.equal(peutVoirInterventions(role), interventions, `interventions, ${role}`);
    assert.equal(ROLES_INTERVENTIONS.includes(role), interventions, `ROLES_INTERVENTIONS, ${role}`);
    assert.equal(liens(role, true, []).includes('/interventions'), interventions, `menu, ${role}`);
    assert.equal(estEncadrementSav(role), sav, `encadrement SAV, ${role}`);
    assert.equal(estEncadrementSuivi(role), suivi, `encadrement du suivi, ${role}`);
  }
  // Un rôle absent ou inconnu n'ouvre rien (#206).
  for (const role of ['', null, undefined, 'INCONNU', 'assistante_technique']) {
    assert.equal(peutVoirInterventions(role), false, String(role));
    assert.equal(estEncadrementSav(role), false, String(role));
    assert.equal(estEncadrementSuivi(role), false, String(role));
  }
});

// Lot « Assistante technique », PR AT-2a (cadrage AT-2, « Aides de capacité » ; réponses de Nelson du 06-11-2026, 3, 4, 5, 8
// et 9) : les miroirs client des aides du serveur (server/src/droits/roles.ts), type par type, écrits ici à part et non relus
// du code. Chacune vaut l'administration (directeur compris) ou l'assistante technique ; ROLES_CONTRATS est la liste de la
// route /contrats-maintenance (App.tsx), la même que le menu. La liste d'onglets d'Administration (ongletsHorsAdministration,
// non exportée d'Admin.tsx) est vérifiée à l'écran par la matrice des écrans (ecrans-AT.txt, T2 du contrôle).
test('aides de capacité d’AT-2a (gereLesClients, gereLesContrats, voitPrixAchatDevis, gereLesChantiersEnCours, litToutesLesAffaires) : l’administration et l’assistante technique, type par type ; la route des contrats suit la même liste que le menu', () => {
  const OUVERTS = ['SUPERADMIN', 'ADMIN', 'DIRECTEUR', 'ASSISTANTE_TECHNIQUE'];
  const aides: Record<string, (role?: string | null) => boolean> = { gereLesClients, gereLesContrats, voitPrixAchatDevis, gereLesChantiersEnCours, litToutesLesAffaires };
  assert.equal(TYPES_COMPTE.length, 11);
  for (const { valeur } of TYPES_COMPTE) {
    const attendu = OUVERTS.includes(valeur);
    for (const [nom, aide] of Object.entries(aides)) assert.equal(aide(valeur), attendu, `${nom}(${valeur})`);
    assert.equal(ROLES_CONTRATS.includes(valeur), attendu, `ROLES_CONTRATS, ${valeur}`);
    for (const permissions of [[], ['devis:read', 'devis:write']]) {
      assert.equal(liens(valeur, true, permissions).includes('/contrats-maintenance'), attendu, `menu des contrats, ${valeur} ${permissions.join(',')}`);
    }
  }
  // Lectures écartées, nommées : isAdminRole (sans l'assistante technique) et l'encadrement SAV (avec le conducteur).
  for (const [nom, aide] of Object.entries(aides)) {
    assert.notEqual(aide('ASSISTANTE_TECHNIQUE'), isAdminRole('ASSISTANTE_TECHNIQUE'), nom);
    assert.notEqual(aide('CONDUCTEUR_TRAVAUX'), estEncadrementSav('CONDUCTEUR_TRAVAUX'), nom);
  }
  // Rôle absent ou inconnu, ou écrit dans une autre casse : rien n'est ouvert (#206).
  for (const role of ['', null, undefined, 'INCONNU', 'assistante_technique']) {
    for (const [nom, aide] of Object.entries(aides)) assert.equal(aide(role), false, `${nom}(${String(role)})`);
  }
  assert.deepEqual([...ROLES_CONTRATS].sort(), ['ADMIN', 'ASSISTANTE_TECHNIQUE', 'DIRECTEUR', 'SUPERADMIN']);
});

// Lot « Assistante technique », PR AT-3 (cadrage AT-3 v1, « Écrans » : « préférer une aide de droits.ts (gereLesFactures) à des
// conditions dans l'écran » ; T7 du contrôle de cohérence de mode 1 ; décisions de Nelson du 24-10-2026, points 27, 30 et 36) :
// gereLesFactures, miroir client de la garde requireGestionFactures, et ROLES_FACTURES, liste de la route /factures (App.tsx),
// la même que le menu. Attendus écrits ici à part, type par type, et non relus du code. Les quatre autres entrées de la section
// Facturation restent à l'administration seule (isAdminRole) : « Prêt à facturer », « Règlements », « Mentions & CGV »,
// « Plan comptable ».
test('factures (gereLesFactures, ROLES_FACTURES) : l’administration et l’assistante technique, type par type ; l’entrée « Factures » du menu suit la même liste, les autres entrées de la facturation restent à l’administration', () => {
  const OUVERTS = ['SUPERADMIN', 'ADMIN', 'DIRECTEUR', 'ASSISTANTE_TECHNIQUE'];
  const ADMINISTRATION = ['SUPERADMIN', 'ADMIN', 'DIRECTEUR'];
  assert.deepEqual([...ROLES_FACTURES].sort(), [...OUVERTS].sort());
  assert.equal(TYPES_COMPTE.length, 11);
  for (const { valeur } of TYPES_COMPTE) {
    const attendu = OUVERTS.includes(valeur);
    assert.equal(gereLesFactures(valeur), attendu, `gereLesFactures(${valeur})`);
    assert.equal(ROLES_FACTURES.includes(valeur), attendu, `ROLES_FACTURES, ${valeur}`);
    for (const permissions of [[], ['devis:read', 'devis:write'], ['clients:read', 'chantiers:read', 'chantiers:write', 'devis:read', 'devis:write']]) {
      for (const planningActif of [true, false]) {
        const vus = liens(valeur, planningActif, permissions);
        assert.equal(vus.includes('/factures'), attendu, `menu des factures, ${valeur} ${permissions.join(',')} planning=${planningActif}`);
        for (const to of ['/prete-a-facturer', '/reglements', '/mentions-legales', '/comptabilite', '/tva-zero-et-unites']) assert.equal(vus.includes(to), ADMINISTRATION.includes(valeur), `${to}, ${valeur}`);
      }
    }
  }
  // Section Facturation de l'assistante technique : « Factures » seule ; de l'administration : les six entrées, « TVA à 0 % et
  // unités » après « Plan comptable » depuis le sous-lot FE-2b-2 (cadrage FE-2b-2 v2, § 2.1 et § 8.3).
  const section = (role: string) => sectionsMenu({ role, permissions: [] }, true).find((s) => s.titre === 'Facturation')?.entrees.map((e) => e.libelle);
  assert.deepEqual(section('ASSISTANTE_TECHNIQUE'), ['Factures']);
  for (const role of ADMINISTRATION) assert.deepEqual(section(role), ['Prêt à facturer', 'Factures', 'Règlements', 'Mentions & CGV', 'Plan comptable', 'TVA à 0 % et unités'], role);
  for (const role of ['CONDUCTEUR_TRAVAUX', 'COMPTABLE', 'ASSISTANTE_COMMERCIALE', 'TECHNICIEN']) assert.equal(section(role), undefined, `${role} : aucune section Facturation`);
  // Lectures écartées, nommées : isAdminRole (sans l'assistante technique), l'encadrement SAV (avec le conducteur) et la case
  // « Finance » (accesFinance, sans effet ici : N8 du contrôle de cohérence).
  assert.notEqual(gereLesFactures('ASSISTANTE_TECHNIQUE'), isAdminRole('ASSISTANTE_TECHNIQUE'));
  assert.notEqual(gereLesFactures('CONDUCTEUR_TRAVAUX'), estEncadrementSav('CONDUCTEUR_TRAVAUX'));
  assert.equal(peutVoirFinance({ role: 'ASSISTANTE_TECHNIQUE', permissions: [] }), false, 'la case « Finance » n’entre pas dans les factures');
  assert.equal(gereLesFactures('COMPTABLE'), false, 'le comptable, même type « finance », n’a pas les factures');
  // Rôle absent ou inconnu, ou écrit dans une autre casse : rien n'est ouvert (#206).
  for (const role of ['', null, undefined, 'INCONNU', 'assistante_technique']) assert.equal(gereLesFactures(role), false, String(role));
  assert.equal(gereLesFactures(), false, 'sans argument');
});

// Lot (k), sous-lot K-1a-3 (cadrage, « Navigation » : « entrée de menu « Contrats récurrents » à côté de « Contrats de
// maintenance », visible pour l'administration et l'assistante technique (miroir client du prédicat
// gereLesContratsRecurrents) ; route /contrats-recurrents et /contrats-recurrents/:id, PrivateRoute sur la même liste de
// rôles » ; réponse « 10.A » de Nelson du 28-11-2026 : l'assistante technique consulte et gère le registre). Attendus écrits ici
// à part, type par type, et non relus du code ; mêmes types que la garde du serveur (requireGestionContratsRecurrents, éprouvée
// par server/tests/contrats-recurrents.test.mjs).
test('contrats récurrents (gereLesContratsRecurrents, ROLES_CONTRATS_RECURRENTS) : l’administration et l’assistante technique, type par type ; l’entrée « Contrats récurrents » suit la même liste, juste après « Contrats de maintenance », quels que soient les permissions et le planning', () => {
  const OUVERTS = ['SUPERADMIN', 'ADMIN', 'DIRECTEUR', 'ASSISTANTE_TECHNIQUE'];
  assert.deepEqual([...ROLES_CONTRATS_RECURRENTS].sort(), [...OUVERTS].sort());
  assert.equal(TYPES_COMPTE.length, 11);
  for (const { valeur } of TYPES_COMPTE) {
    const attendu = OUVERTS.includes(valeur);
    assert.equal(gereLesContratsRecurrents(valeur), attendu, `gereLesContratsRecurrents(${valeur})`);
    assert.equal(ROLES_CONTRATS_RECURRENTS.includes(valeur), attendu, `ROLES_CONTRATS_RECURRENTS, ${valeur}`);
    for (const permissions of [[], ['devis:read', 'devis:write'], ['clients:read', 'chantiers:read', 'chantiers:write', 'devis:read', 'devis:write']]) {
      for (const planningActif of [true, false]) {
        assert.equal(liens(valeur, planningActif, permissions).includes('/contrats-recurrents'), attendu, `menu des contrats récurrents, ${valeur} ${permissions.join(',')} planning=${planningActif}`);
      }
    }
  }
  // Section Interventions : « Contrats récurrents » juste après « Contrats de maintenance », libellé exact, pour chaque type admis.
  for (const role of OUVERTS) {
    const section = sectionsMenu({ role, permissions: ['devis:read'] }, true).find((s) => s.titre === 'Interventions')!;
    assert.deepEqual(section.entrees.map((e) => [e.to, e.libelle]), [
      ['/interventions', 'Interventions SAV'], ['/contrats-maintenance', 'Contrats de maintenance'], ['/contrats-recurrents', 'Contrats récurrents'],
    ], role);
    assert.equal(section.entrees.find((e) => e.to === '/contrats-recurrents')!.exact, undefined, `${role} : actif aussi sur la fiche /contrats-recurrents/:id`);
  }
  // Le technicien, le conducteur et le responsable gardent leur section Interventions, sans le registre.
  for (const role of ['TECHNICIEN', 'CONDUCTEUR_TRAVAUX', 'RESPONSABLE']) {
    const section = sectionsMenu({ role, permissions: [] }, true).find((s) => s.titre === 'Interventions');
    assert.deepEqual(section?.entrees.map((e) => e.to), ['/interventions'], role);
  }
  // Lectures écartées, nommées : isAdminRole (sans l'assistante technique), l'encadrement SAV (avec le conducteur), la permission
  // devis (que le comptable ou l'assistante commerciale peuvent porter) et la case « Finance ».
  assert.notEqual(gereLesContratsRecurrents('ASSISTANTE_TECHNIQUE'), isAdminRole('ASSISTANTE_TECHNIQUE'));
  assert.notEqual(gereLesContratsRecurrents('CONDUCTEUR_TRAVAUX'), estEncadrementSav('CONDUCTEUR_TRAVAUX'));
  for (const role of ['COMPTABLE', 'ASSISTANTE_COMMERCIALE', 'COMMERCIAL']) assert.equal(liens(role, true, ['devis:read', 'devis:write']).includes('/contrats-recurrents'), false, `${role} avec le droit devis`);
  assert.equal(sectionsMenu({ role: 'CONDUCTEUR_TRAVAUX', permissions: [], accesFinance: true }, true).flatMap((s) => s.entrees).some((e) => e.to === '/contrats-recurrents'), false, 'la case « Finance » n’ouvre pas le registre');
  // Rôle absent ou inconnu, ou écrit dans une autre casse : rien n'est ouvert (#206).
  for (const role of ['', null, undefined, 'INCONNU', 'assistante_technique']) assert.equal(gereLesContratsRecurrents(role), false, String(role));
  assert.equal(gereLesContratsRecurrents(), false, 'sans argument');
});

// Lot « Assistante technique », PR AT-2b (cadrage AT-2, v1, « Saisies Travaux » et « Chantiers » ; v4, T1 : « tests unitaires du
// client : peutVoirTravaux, ROLES_TRAVAUX et canEditChantier ») ; réponses de Nelson du 06-11-2026, 5 et 10, et du 07-11-2026, 3.
// Écrans Travaux (journaux des achats et des heures) : l'administration, le conducteur, le responsable et l'assistante technique,
// une seule liste pour le menu et les routes /achats et /heures (App.tsx). Bouton « Modifier » de la fiche d'un chantier
// (peutModifierChantier, ex-canEditChantier de ChantierDetail.tsx) : jamais sur une affaire annulée ; l'administration sur toute
// affaire ; sur une affaire en cours seulement, l'assistante technique (toute la société) et le conducteur qui en est titulaire.
// Attendus écrits ici à part, type par type, et non relus du code.
test('écrans Travaux (peutVoirTravaux, ROLES_TRAVAUX) : l’administration, le conducteur, le responsable et l’assistante technique, type par type ; le menu suit la même liste', () => {
  const OUVERTS = ['SUPERADMIN', 'ADMIN', 'DIRECTEUR', 'CONDUCTEUR_TRAVAUX', 'RESPONSABLE', 'ASSISTANTE_TECHNIQUE'];
  assert.deepEqual([...ROLES_TRAVAUX].sort(), [...OUVERTS].sort());
  assert.equal(TYPES_COMPTE.length, 11);
  for (const { valeur } of TYPES_COMPTE) {
    const attendu = OUVERTS.includes(valeur);
    assert.equal(peutVoirTravaux(valeur), attendu, `peutVoirTravaux(${valeur})`);
    for (const to of ['/achats', '/heures']) assert.equal(liens(valeur, true, []).includes(to), attendu, `menu ${to}, ${valeur}`);
  }
  // Lectures écartées, nommées : l'ancienne liste (sans l'assistante technique) et les statistiques Travaux, qui ne s'ouvrent pas
  // à elle.
  assert.equal(peutVoirTravaux('ASSISTANTE_TECHNIQUE'), true);
  assert.equal(peutVoirStatistiques({ role: 'ASSISTANTE_TECHNIQUE', permissions: [] }), false);
  for (const role of ['', null, undefined, 'INCONNU', 'assistante_technique']) assert.equal(peutVoirTravaux(role), false, String(role));
});

test('bouton « Modifier » de la fiche d’un chantier (peutModifierChantier) : jamais sur une affaire annulée ; l’administration sur toute affaire ; l’assistante technique sur toute affaire en cours, titulaire ou non ; le conducteur sur son affaire en cours ; personne d’autre', () => {
  const MOI = 'compte-connecte';
  const AUTRE = 'autre-compte';
  // [en cours, titulaire] [en cours, autre] [terminé, titulaire] [terminé, autre] [annulé, titulaire]
  const ATTENDU: Record<string, [boolean, boolean, boolean, boolean, boolean]> = {
    SUPERADMIN: [true, true, true, true, false],
    ADMIN: [true, true, true, true, false],
    DIRECTEUR: [true, true, true, true, false],
    ASSISTANTE_TECHNIQUE: [true, true, false, false, false],
    CONDUCTEUR_TRAVAUX: [true, false, false, false, false],
    // Comportement antérieur conservé à l'écran : le bouton n'est proposé qu'au conducteur titulaire parmi les titulaires hors
    // administration (le serveur décide seul pour le responsable).
    RESPONSABLE: [false, false, false, false, false],
    TECHNICIEN: [false, false, false, false, false],
    COMMERCIAL: [false, false, false, false, false],
    DIRECTEUR_COMMERCIAL: [false, false, false, false, false],
    ASSISTANTE_COMMERCIALE: [false, false, false, false, false],
    COMPTABLE: [false, false, false, false, false],
  };
  assert.deepEqual(Object.keys(ATTENDU).sort(), TYPES_COMPTE.map((type) => type.valeur).sort(), 'les onze types, ni plus ni moins');
  const cas: [string, string][] = [['EN_COURS', MOI], ['EN_COURS', AUTRE], ['TERMINE', MOI], ['TERMINE', AUTRE], ['ANNULE', MOI]];
  for (const [role, attendus] of Object.entries(ATTENDU)) {
    cas.forEach(([statut, titulaire], i) => {
      assert.equal(peutModifierChantier(role, MOI, { statut, responsable: { id: titulaire } }), attendus[i], `${role}, ${statut}, ${titulaire === MOI ? 'titulaire' : 'non titulaire'}`);
    });
  }
  // Sans compte connu, ou sans titulaire, le conducteur ne modifie rien ; l'assistante technique, si (affaire en cours).
  assert.equal(peutModifierChantier('CONDUCTEUR_TRAVAUX', null, { statut: 'EN_COURS', responsable: null }), false);
  assert.equal(peutModifierChantier('CONDUCTEUR_TRAVAUX', undefined, { statut: 'EN_COURS', responsable: { id: null } }), false);
  assert.equal(peutModifierChantier('ASSISTANTE_TECHNIQUE', null, { statut: 'EN_COURS', responsable: null }), true);
  // Rôle absent ou inconnu : rien (#206).
  for (const role of ['', null, undefined, 'INCONNU', 'assistante_technique']) assert.equal(peutModifierChantier(role, MOI, { statut: 'EN_COURS', responsable: { id: MOI } }), false, String(role));
  // Lecture écartée : l'ancienne règle (administration, ou conducteur titulaire d'une affaire en cours), qui fermait la fiche à
  // l'assistante technique.
  const ancienne = (role: string, statut: string, titulaire: string) => statut !== 'ANNULE' && (isAdminRole(role) || (role === 'CONDUCTEUR_TRAVAUX' && titulaire === MOI && statut === 'EN_COURS'));
  assert.notEqual(peutModifierChantier('ASSISTANTE_TECHNIQUE', MOI, { statut: 'EN_COURS', responsable: { id: AUTRE } }), ancienne('ASSISTANTE_TECHNIQUE', 'EN_COURS', AUTRE));
});

// Sous-lot FE-2b-2 (cadrage FE-2b-2 v2 du 13-12-2026, § 2.1 « Accès », § 4 et critère D1 ; mutant du § 8.4 : « Entrée de menu
// visible hors administration ») : l'entrée « TVA à 0 % et unités » du menu « Facturation », juste après « Plan comptable »,
// pour l'administration seule (super administrateur, administrateur, directeur), quels que soient les permissions, le
// planning et la case « Finance » ; la route /tva-zero-et-unites de App.tsx est sous la même liste que /comptabilite
// (ROLES_ADMIN), d'où un accès direct ramené à l'accueil hors administration (le parcours dans le navigateur est
// e2e/lignes-tva-zero.spec.ts, scénario 5). Attendus écrits ici à part, type par type. Lectures écartées : l'entrée ouverte à
// l'assistante technique comme « Factures » (gereLesFactures) ; une route sous ROLES_FACTURES.
test('« TVA à 0 % et unités » (D1) : entrée de la Facturation juste après « Plan comptable », pour l’administration seule, type par type ; route /tva-zero-et-unites sous la liste de /comptabilite', () => {
  const ADMINISTRATION = ['SUPERADMIN', 'ADMIN', 'DIRECTEUR'];
  assert.deepEqual([...TYPES_ADMINISTRATION].sort(), [...ADMINISTRATION].sort());
  assert.equal(TYPES_COMPTE.length, 11);
  for (const { valeur } of TYPES_COMPTE) {
    for (const permissions of [[], ['devis:read', 'devis:write'], ['clients:read', 'chantiers:read', 'chantiers:write', 'devis:read', 'devis:write']]) {
      for (const planningActif of [true, false]) {
        for (const accesFinance of [false, true]) {
          const vue = sectionsMenu({ role: valeur, permissions, accesFinance }, planningActif).flatMap((s) => s.entrees).filter((e) => e.to === '/tva-zero-et-unites');
          assert.equal(vue.length, ADMINISTRATION.includes(valeur) ? 1 : 0, `${valeur} ${permissions.join(',')} planning=${planningActif} finance=${accesFinance}`);
        }
      }
    }
  }
  for (const role of ADMINISTRATION) {
    const facturation = sectionsMenu({ role, permissions: [] }, true).find((s) => s.titre === 'Facturation')!;
    const rang = facturation.entrees.findIndex((e) => e.to === '/tva-zero-et-unites');
    assert.equal(facturation.entrees[rang].libelle, 'TVA à 0 % et unités', role);
    assert.equal(facturation.entrees[rang - 1].to, '/comptabilite', `${role} : juste après « Plan comptable »`);
    assert.equal(rang, facturation.entrees.length - 1, `${role} : dernière entrée de la Facturation`);
  }
  assert.equal(gereLesFactures('ASSISTANTE_TECHNIQUE'), true, 'témoin : l’assistante technique gère les factures, sans cette entrée');
  // Route : même liste que /comptabilite (ROLES_ADMIN, soit TYPES_ADMINISTRATION).
  const app = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'App.tsx'), 'utf8');
  const garde = (chemin: string) => app.match(new RegExp(`<Route path="${chemin}" element=\\{\\s*<PrivateRoute requiredRoles=\\{(\\w+)\\}`))?.[1];
  assert.equal(garde('/comptabilite'), 'ROLES_ADMIN');
  assert.equal(garde('/tva-zero-et-unites'), 'ROLES_ADMIN', 'route sous ROLES_ADMIN, comme /comptabilite');
  assert.match(app, /const ROLES_ADMIN = \[\.\.\.TYPES_ADMINISTRATION\];/);
});

// Lot (i), sous-lot I-3a (cadrage d'I-3, version 2, #1080, commentaire 8157037985, § 3, écran, point 1 : « Page séparée
// "Commissions", au menu de l'administration (mêmes rôles que la route), et non un onglet de Mes commerciaux ni de Marges &
// Commissions » ; règle 10 du cadrage du lot : lecture des relevés par le super administrateur, l'administrateur et le directeur).
// Écarte : l'entrée montrée au commercial, au directeur commercial ou au comptable ; une entrée hors du Pilotage ; une route ouverte
// à d'autres types que ceux de GET /api/commissions (requireAdmin).
test('« Commissions » (I-3a) : entrée du Pilotage juste après « Mes commerciaux », pour l’administration seule, type par type ; route /commissions sous ROLES_ADMIN', () => {
  const ADMINISTRATION = ['SUPERADMIN', 'ADMIN', 'DIRECTEUR'];
  assert.equal(TYPES_COMPTE.length, 11);
  for (const { valeur } of TYPES_COMPTE) {
    for (const permissions of [[], ['devis:read', 'devis:write'], ['clients:read', 'chantiers:read', 'chantiers:write', 'devis:read', 'devis:write']]) {
      for (const planningActif of [true, false]) {
        for (const accesFinance of [false, true]) {
          const vue = sectionsMenu({ role: valeur, permissions, accesFinance }, planningActif).flatMap((s) => s.entrees).filter((e) => e.to === '/commissions');
          assert.equal(vue.length, ADMINISTRATION.includes(valeur) ? 1 : 0, `${valeur} ${permissions.join(',')} planning=${planningActif} finance=${accesFinance}`);
        }
      }
    }
  }
  for (const role of ADMINISTRATION) {
    const pilotage = sectionsMenu({ role, permissions: [] }, true).find((s) => s.titre === 'Pilotage')!;
    const rang = pilotage.entrees.findIndex((e) => e.to === '/commissions');
    assert.equal(pilotage.entrees[rang].libelle, 'Commissions', role);
    assert.equal(pilotage.entrees[rang - 1].to, '/commerciaux', `${role} : juste après « Mes commerciaux »`);
  }
  const app = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'App.tsx'), 'utf8');
  const garde = (chemin: string) => app.match(new RegExp(`<Route path="${chemin}" element=\\{\\s*<PrivateRoute requiredRoles=\\{(\\w+)\\}`))?.[1];
  assert.equal(garde('/commissions'), 'ROLES_ADMIN', 'route sous ROLES_ADMIN, comme GET /api/commissions (requireAdmin)');
  assert.match(app, /const ROLES_ADMIN = \[\.\.\.TYPES_ADMINISTRATION\];/);
});

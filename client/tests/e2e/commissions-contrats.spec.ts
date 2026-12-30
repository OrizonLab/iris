import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, choisirClient, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Sous-lot I-4a : données des commissions sur contrats récurrents (cadrage d'I-4, version 2, #1080, commentaire 8185095911 ; aucun
// montant calculé, I-4b). Réponse de Nelson du 27-12-2026 à Q-I-7, « Dans le plan, hors maintenance » : réglage par version de plan,
// « Aucune » par défaut, pour les abonnements et pour les locations financées (règle 1 : en développé, taux des paiements prévus ; à
// la prise de commande, pourcentage du montant mensuel, 150 % = 1,5 mois à l'écran ; textes T16 à T18 de l'avis de
// l'expert-comptable, commentaire 8185077143). Règle 8 du cadrage du lot (Q-I-11, « Oui, telles quelles ») et règle 3 du cadrage
// v2 : commercial facultatif du contrat, choisi à la création, changé depuis la fiche avec un motif, journal CHANGEMENT_COMMERCIAL ;
// plus de changement une fois arrêté le mois de commission de la signature (texte T28) ; jamais sur un contrat de maintenance.
//
// Parcours critique (règle 2 de la méthode : réglage de la rémunération, droits, journal), dans Chromium. Deux tests, chacun avec ses
// données (préfixe TEST et suffixe unique) : aucun ne dépend d'un autre fichier ni d'un autre test.
//  1. Le super administrateur crée un plan dont la version règle les commissions sur contrats (abonnements en développé à 12,5 %,
//     locations financées à la prise de commande à 150 %) : textes T16 à T18 affichés selon le mode, saisie hors motif refusée par le
//     navigateur sans requête ; la version se lit « En développé : 12,5 % des paiements prévus » et « À la prise de commande : 150 % du
//     montant mensuel (1,5 mois) » ; la nouvelle version part de ces réglages ; un taux de 150 % en développé est refusé par le serveur
//     et le refus affiché ; « Aucune » envoie un réglage vide ; le commercial attribué lit les réglages dans « Mon plan commercial » ;
//     le journal d'administration nomme les réglages et leurs valeurs en français.
//  2. L'assistante technique crée un abonnement avec un commercial (aucun choix pour une maintenance) ; depuis la fiche, elle le
//     change avec un motif (sans motif, rien ne part), un commercial inchangé est refusé et le refus affiché, puis le retire ;
//     l'historique dit « Commercial : A → B » ; un contrat signé dans un mois arrêté montre T28 et n'a plus de bouton ; depuis la
//     réponse de Nelson du 30-12-2026 à la question N1 de #1133 (« Correction motivée, sans second compte », qui lève le verrou de
//     #1130), sa date de signature reste modifiable dans le formulaire « Modifier », avec l'avertissement de la correction, pour un
//     abonnement comme pour une location financée, et son libellé se modifie sans elle ; sans date de signature, ni avertissement ni
//     verrou. La correction elle-même (motif, montants, historique) est le parcours commissions-contrats-date-corrigee.spec.ts.
// Le fait générateur et le jour de coupure, réglages de la société, sont relus au départ et rétablis à la fin du test 2 (l'arrêté de
// 01-2001, posé sur une base qui n'en a aucun comme le fait plans-commerciaux.spec.ts, en exige un).

// Textes de l'avis (T16, T17, T18, T28), recopiés mot pour mot, et refus du serveur (plansCommerciaux/metier.ts,
// contratsRecurrents/commercial.ts). T16 et T17 sont, depuis l'avis de l'expert-comptable sur #1134 (R-1134-1, option b), T16 bis
// et T17 bis : l'arrondi au centime du calcul est écrit dans le plan.
const T16 = 'En développé : un pourcentage des paiements prévus sur l’engagement, calculés ainsi : prix de la période de chaque ligne en vigueur au début du contrat, tel que le contrat l’affiche (remise ou prix saisi compris), multiplié par le nombre de périodes de l’engagement, fraction comprise, et arrondi au centime ; location financée : loyer HT multiplié par le nombre de loyers, arrondi de même. L’augmentation annuelle et les lignes qui commencent après le début n’y entrent pas. Ce total peut différer de la somme des factures, qui coupent la première et la dernière période au prorata. Aucune commission sans engagement ni à la reconduction.';
const T17 = 'À la prise de commande : un nombre de mois du montant mensuel, soit le prix de la période des mêmes lignes, remise déduite, divisé par ses mois et arrondi au centime (location financée : loyer HT divisé par ses mois, arrondi de même). 1,5 mois vaut 150 % du montant mensuel. Possible sans engagement ; aucune commission à la reconduction.';
const T18 = 'La commission d’un contrat est due à sa signature, pour son montant entier, dans le mois de commission de cette date, quel que soit le fait générateur réglé pour les affaires. Elle s’ajoute au montant dû du mois, hors barème et hors objectifs. Une résiliation, avant ou après l’arrêté, ne la change pas : rien n’est repris. Ce réglage doit figurer dans le plan écrit remis au commercial.';
const T28 = 'Contrat signé dans un mois déjà arrêté : sa commission sera comptée au premier mois ouvert. Vérifiez qu’elle n’a pas déjà été versée hors d’Iris.';
const REFUS_DEVELOPPE = 'En développé, le taux est un pourcentage de plus de 0 et d’au plus 100, à deux décimales au plus.';
const REFUS_INCHANGE = 'Ce contrat a déjà ce commercial.';
const MOTIF_ECRAN = 'Le motif doit compter de 3 à 500 caractères, sans retour à la ligne ni caractère de contrôle.';
const LIGNE_ABONNEMENTS = 'Commissions sur contrats : abonnements (location de matériel en propre comprise)';
const LIGNE_LOCATIONS = 'Commissions sur contrats : locations financées';
const COMMERCIAL_FIGE = 'Le mois de commission de la signature est arrêté : le commercial ne se change plus. Une erreur se corrige par une régularisation motivée.';
// Avertissement sous le champ de la date d'un contrat signé dans un mois arrêté (lib/commercialContrat.ts, TEXTE_DATE_SIGNATURE_CORRIGEE ;
// réponse de Nelson du 30-12-2026 à la question N1 de #1133).
const DATE_CORRIGEE = 'Le mois de commission de la signature est arrêté : tant qu’aucune facture d’échéance n’existe, une date erronée se corrige avec le motif de la modification. Une commission déjà comptée reste figée et n’est jamais recomptée ; sinon, la commission est comptée selon la nouvelle date.';
const LIBELLE_DATE_SIGNATURE = 'Date de signature (facultative, JJ-MM-AAAA)';

type Compte = { id: string; name: string };
type Version = { id: string; dateEffet: string; recurrentAbonnementMode: string; recurrentAbonnementValeur: number | null; recurrentLocationMode: string; recurrentLocationValeur: number | null };
type Etat = { jour: string; reglages: { faitGenerateur: string | null; jourCoupure: number | null }; dernierArrete: { mois: string; dernierJour: string } | null; plans: { id: string; nom: string; versions: Version[] }[] };

const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactement = (texte: string) => new RegExp(`^${echapper(texte)}$`);
const decaler = (iso: string, jours: number) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j + jours)).toISOString().slice(0, 10); };
const fr = (iso: string) => iso.split('-').reverse().join('-');
const valeur = (portee: Locator, libelle: string) => portee.locator('dt').filter({ hasText: exactement(libelle) }).locator('xpath=following-sibling::dd[1]');
const sectionPlan = (page: Page, nom: string) => page.getByRole('region', { name: `Plan ${nom}`, exact: true });
const ligneVersion = (section: Locator, jour: string) => section.locator('li').filter({ hasText: `À partir du ${fr(jour)}` });
const liste = (portee: Page | Locator, nom: string) => portee.getByRole('combobox', { name: nom, exact: true });
const zone = (portee: Page | Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
const enTete = async (page: Page) => Object.fromEntries(await page.locator('main dl:not(td dl) > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? ''])));

function clientApi(request: APIRequestContext, token: string) {
  return async <T>(methode: 'get' | 'post' | 'put' | 'patch', chemin: string, data?: object): Promise<T> => {
    const reponse = await request[methode](`${api}${chemin}`, { headers: { Authorization: `Bearer ${token}` }, ...(data ? { data } : {}) });
    expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return (await reponse.json()) as T;
  };
}

async function ouvrirOnglet(page: Page) {
  await page.goto('/admin', { waitUntil: 'networkidle' });
  const chargement = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/plans-commerciaux' && r.request().method() === 'GET');
  await page.getByRole('button', { name: 'Plans commerciaux', exact: true }).click();
  expect((await chargement).ok()).toBeTruthy();
  await expect(page.getByRole('form', { name: 'Réglages des commissions' })).toBeVisible();
}

test.describe('Commissions sur contrats, données (sous-lot I-4a)', () => {
  test('super administrateur : version de plan réglée « En développé » à 12,5 % pour les abonnements et « À la prise de commande » à 150 % pour les locations financées, textes T16 à T18, lecture au format français (150 % = 1,5 mois), nouvelle version reprise puis refus du serveur affiché, « Aucune », « Mon plan commercial » du commercial attribué, journal en français', async ({ request, session, connexion }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const secours = clientApi(request, session.token);
    const s = `${Date.now()}-${randomInt(1_000_000)}`;
    const j0 = (await secours<Etat>('get', '/plans-commerciaux')).jour;
    const nom = `TEST Plan contrats ${s}`;
    const page = await connexion('SA');
    await ouvrirOnglet(page);
    const ecritures: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && new URL(r.url()).pathname.startsWith('/api/plans-commerciaux')) ecritures.push(`${r.method()} ${new URL(r.url()).pathname}`); });

    // 1. Nouveau plan : réglages des contrats à « Aucune » par défaut, T18 toujours affiché, aucun champ de valeur.
    await page.getByRole('button', { name: 'Nouveau plan', exact: true }).click();
    let formulaire = page.getByRole('form', { name: 'Nouveau plan' });
    await formulaire.getByLabel('Nom du plan', { exact: true }).fill(nom);
    const reglages = formulaire.getByRole('group', { name: 'Commissions sur contrats' });
    await expect(reglages).toBeVisible();
    await expect(reglages.getByText(T18, { exact: true })).toBeVisible();
    const modeAbonnements = liste(reglages, 'Abonnements (location de matériel en propre comprise)');
    const modeLocations = liste(reglages, 'Locations financées');
    await expect(modeAbonnements).toHaveValue('AUCUNE');
    await expect(modeLocations).toHaveValue('AUCUNE');
    expect(await modeAbonnements.locator('option').allTextContents()).toEqual(['Aucune', 'En développé', 'À la prise de commande']);
    await expect(reglages.getByRole('textbox')).toHaveCount(0);
    // En développé : libellé et texte T16 ; à la prise de commande : libellé et texte T17.
    await modeAbonnements.selectOption({ label: 'En développé' });
    const valeurAbonnements = reglages.locator('#plan-recurrentAbonnement-valeur');
    await expect(reglages.getByLabel('Taux des paiements prévus (%)', { exact: true })).toBeVisible();
    await expect(reglages.getByText(T16, { exact: true })).toBeVisible();
    await modeLocations.selectOption({ label: 'À la prise de commande' });
    const valeurLocations = reglages.locator('#plan-recurrentLocation-valeur');
    await expect(reglages.getByLabel('Pourcentage du montant mensuel (%)', { exact: true })).toBeVisible();
    await expect(reglages.getByText(T17, { exact: true })).toBeVisible();
    // Trois décimales : refusées par le navigateur, aucune requête.
    await valeurAbonnements.fill('12,345');
    await valeurLocations.fill('150');
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    expect(await valeurAbonnements.evaluate((e) => (e as HTMLInputElement).validity.patternMismatch)).toBe(true);
    expect(ecritures, 'aucune requête pour trois décimales').toEqual([]);
    await valeurAbonnements.fill('12,5');
    const envoi = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/plans-commerciaux' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    const reponse = await envoi;
    expect(reponse.status(), await reponse.text()).toBe(201);
    // Saisie partie telle que tapée, à la virgule.
    expect(reponse.request().postDataJSON().version).toMatchObject({ recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: '12,5', recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: '150' });
    await expect(page.getByRole('form', { name: 'Nouveau plan' })).toHaveCount(0);
    const plan = (await secours<Etat>('get', '/plans-commerciaux')).plans.find((p) => p.nom === nom)!;
    expect(plan.versions.map(({ recurrentAbonnementMode, recurrentAbonnementValeur, recurrentLocationMode, recurrentLocationValeur }) => ({ recurrentAbonnementMode, recurrentAbonnementValeur, recurrentLocationMode, recurrentLocationValeur })))
      .toEqual([{ recurrentAbonnementMode: 'DEVELOPPE', recurrentAbonnementValeur: 12.5, recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: 150 }]);
    // Lecture de la version : virgule décimale ; 150 % = 1,5 mois (règle 1). Écarte « 12.5 % », « 150 mois », « 1,5 % ».
    const section = sectionPlan(page, nom);
    let ligne = ligneVersion(section, decaler(j0, 1));
    await expect(valeur(ligne, LIGNE_ABONNEMENTS)).toHaveText(exactement('En développé : 12,5 % des paiements prévus'));
    await expect(valeur(ligne, LIGNE_LOCATIONS)).toHaveText(exactement('À la prise de commande : 150 % du montant mensuel (1,5 mois)'));

    // 2. Nouvelle version : réglages repris de la version de référence ; 150 % en développé refusé par le serveur (le navigateur
    // l'admet : le motif ne borne pas la valeur), refus affiché tel quel, rien d'écrit ; puis « Aucune » pour les abonnements.
    await section.getByRole('button', { name: 'Nouvelle version', exact: true }).click();
    formulaire = page.getByRole('form', { name: `Nouvelle version du plan « ${nom} »` });
    const reglagesVersion = formulaire.getByRole('group', { name: 'Commissions sur contrats' });
    await expect(liste(reglagesVersion, 'Abonnements (location de matériel en propre comprise)')).toHaveValue('DEVELOPPE');
    await expect(reglagesVersion.locator('#plan-recurrentAbonnement-valeur')).toHaveValue('12,5');
    await expect(liste(reglagesVersion, 'Locations financées')).toHaveValue('PRISE_COMMANDE');
    await expect(reglagesVersion.locator('#plan-recurrentLocation-valeur')).toHaveValue('150');
    await formulaire.getByLabel('En vigueur à partir du (JJ-MM-AAAA)').fill(fr(decaler(j0, 10)));
    await reglagesVersion.locator('#plan-recurrentAbonnement-valeur').fill('150');
    const refus = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/plans-commerciaux/${plan.id}/versions` && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    const reponseRefus = await refus;
    expect([reponseRefus.status(), await reponseRefus.json()]).toEqual([400, { error: REFUS_DEVELOPPE }]);
    await expect(formulaire.getByRole('alert')).toHaveText(exactement(REFUS_DEVELOPPE));
    expect((await secours<Etat>('get', '/plans-commerciaux')).plans.find((p) => p.id === plan.id)!.versions, 'refus : rien d’écrit').toHaveLength(1);
    await liste(reglagesVersion, 'Abonnements (location de matériel en propre comprise)').selectOption({ label: 'Aucune' });
    await expect(reglagesVersion.locator('#plan-recurrentAbonnement-valeur')).toHaveCount(0);
    await expect(reglagesVersion.getByText(T16, { exact: true })).toHaveCount(0);
    const nouvelle = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/plans-commerciaux/${plan.id}/versions` && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    const reponseNouvelle = await nouvelle;
    // Valeur des locations reprise de la version de référence sans être retouchée : envoyée telle que relue (nombre), comme les
    // tranches reprises d'un barème (plans-commerciaux.spec.ts).
    expect(reponseNouvelle.status(), await reponseNouvelle.text()).toBe(201);
    expect(reponseNouvelle.request().postDataJSON()).toMatchObject({ dateEffet: fr(decaler(j0, 10)), recurrentAbonnementMode: 'AUCUNE', recurrentAbonnementValeur: null, recurrentLocationMode: 'PRISE_COMMANDE', recurrentLocationValeur: 150 });
    await expect(page.getByRole('form', { name: `Nouvelle version du plan « ${nom} »` })).toHaveCount(0);
    ligne = ligneVersion(section, decaler(j0, 10));
    await expect(valeur(ligne, LIGNE_ABONNEMENTS)).toHaveText(exactement('Aucune'));
    await expect(valeur(ligne, LIGNE_LOCATIONS)).toHaveText(exactement('À la prise de commande : 150 % du montant mensuel (1,5 mois)'));

    // 3. « Mon plan commercial » : le commercial attribué lit les réglages des contrats de ses versions (M10 du contrôle de cohérence).
    const commercial = await secours<Compte>('post', '/users', { email: `test.i4a.com.${s}@iris.test`, name: `TEST Commercial contrats ${s}`, role: 'COMMERCIAL' });
    await secours('post', '/plans-commerciaux/attributions', { commercialId: commercial.id, planId: plan.id, dateEffet: fr(decaler(j0, 1)) });
    const pageCommercial = await connexion(commercial);
    await pageCommercial.goto('/resultat-commercial', { waitUntil: 'networkidle' });
    const monPlan = pageCommercial.getByRole('region', { name: 'Mon plan commercial' });
    await expect(valeur(monPlan, LIGNE_ABONNEMENTS).first()).toHaveText(exactement('En développé : 12,5 % des paiements prévus'));
    await expect(valeur(monPlan, LIGNE_LOCATIONS).first()).toHaveText(exactement('À la prise de commande : 150 % du montant mensuel (1,5 mois)'));

    // 4. Journal d'administration : la création et la nouvelle version nomment les réglages en français, jamais par leur code ; le
    // pourcentage à la virgule.
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    // Entrées de la création et de la nouvelle version (celle de l'attribution nomme aussi le plan, sans réglage des contrats).
    const entrees = page.getByRole('table', { name: 'Entrées du journal' }).locator('tr', { hasText: nom }).filter({ hasText: 'Commissions sur locations financées (mode)' });
    await expect(entrees).toHaveCount(2);
    await expect(entrees.filter({ hasText: 'Commissions sur abonnements (mode) : En développé' })).toHaveCount(1);
    await expect(entrees.filter({ hasText: 'Commissions sur abonnements (pourcentage) : 12,5' })).toHaveCount(1);
    await expect(entrees.filter({ hasText: 'Commissions sur locations financées (mode) : À la prise de commande' })).toHaveCount(2);
    await expect(entrees.filter({ hasText: 'Commissions sur abonnements (mode) : Aucune' })).toHaveCount(1);
    for (const texte of await entrees.allTextContents()) expect(texte).not.toMatch(/DEVELOPPE|PRISE_COMMANDE|AUCUNE|12\.5|recurrent/);
  });

  test('assistante technique : abonnement créé avec un commercial (aucun choix pour une maintenance), changé depuis la fiche avec un motif, commercial inchangé refusé, retrait ; historique « Commercial : A → B » ; contrat signé dans un mois arrêté : T28, plus de changement, date de signature modifiable dans « Modifier » avec l’avertissement de la correction (abonnement et location), libellé modifié sans elle', async ({ request, session, connexion, creerClient }) => {
    test.slow();
    const secours = clientApi(request, session.token);
    const s = `${Date.now()}-${randomInt(1_000_000)}`;
    const etatInitial = await secours<Etat>('get', '/plans-commerciaux');
    try {
      const client = await creerClient(`contrats commercial ${s}`, false);
      const assistante = await secours<Compte>('post', '/users', { email: `test.i4a.at.${s}@iris.test`, name: `TEST Assistante contrats ${s}`, role: 'ASSISTANTE_TECHNIQUE' });
      const premier = await secours<Compte>('post', '/users', { email: `test.i4a.k1.${s}@iris.test`, name: `TEST Commercial Alpha ${s}`, role: 'COMMERCIAL' });
      const second = await secours<Compte>('post', '/users', { email: `test.i4a.k2.${s}@iris.test`, name: `TEST Commercial Bravo ${s}`, role: 'COMMERCIAL' });

      // 1. Création : le choix du commercial n'est proposé que pour un abonnement, avec son aide ; « Aucun » par défaut.
      const page = await connexion(assistante);
      await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Nouveau contrat récurrent' }).click();
      const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouveau contrat récurrent' }) });
      const typeDuClient = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/clients/${client.id}` && r.request().method() === 'GET');
      await choisirClient(page, client);
      await typeDuClient;
      const choixCommercial = formulaire.getByRole('combobox', { name: /^Commercial \(commissions\)/ });
      await liste(formulaire, 'Type').selectOption({ label: 'Maintenance' });
      await expect(choixCommercial, 'maintenance : aucun commercial').toHaveCount(0);
      await liste(formulaire, 'Type').selectOption({ label: 'Abonnement' });
      await expect(choixCommercial).toHaveValue('');
      await expect(formulaire).toContainText('Facultatif. Il se change ensuite depuis la fiche, avec un motif, tant que le mois de commission de la signature n’est pas arrêté.');
      const options = await choixCommercial.locator('option').allTextContents();
      expect(options[0]).toBe('Aucun');
      expect(options).toEqual(expect.arrayContaining([premier.name, second.name]));
      await choixCommercial.selectOption({ label: premier.name });
      const libelle = `TEST Télésurveillance commerciale ${s}`;
      await zone(formulaire, 'Date de début (JJ-MM-AAAA)').first().fill('01-02-2099');
      await zone(formulaire, 'Libellé').fill(libelle);
      await liste(formulaire, 'Périodicité de facturation').selectOption({ label: 'Mensuelle' });
      await liste(formulaire, 'Terme').selectOption({ label: 'À échoir' });
      await liste(formulaire, 'Engagement').selectOption({ label: 'Sans engagement' });
      await formulaire.getByRole('textbox', { name: 'Préavis de résiliation (mois)' }).fill('2');
      await liste(formulaire, 'Client consommateur ou non-professionnel').selectOption({ label: 'Non' });
      const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents' && r.request().method() === 'POST');
      await formulaire.getByRole('button', { name: 'Créer le contrat' }).click();
      const reponseCreation = await creation;
      expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
      expect(reponseCreation.request().postDataJSON()).toMatchObject({ clientId: client.id, type: 'ABONNEMENT', libelle, commercialId: premier.id });
      const contratId = (await reponseCreation.json()).id as string;
      expect((await secours<{ commercial: Compte | null }>('get', `/contrats-recurrents/${contratId}`)).commercial).toEqual({ id: premier.id, name: premier.name });
      await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${contratId}`);
      await expect(page.getByRole('heading', { level: 1, name: libelle })).toBeVisible();
      await expect.poll(async () => (await enTete(page))['Commercial (commissions)']).toBe(premier.name);

      // 2. Changement motivé depuis la fiche : sans motif, rien ne part ; avec un motif, le second commercial.
      const ecritures: string[] = [];
      page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/api/contrats-recurrents')) ecritures.push(`${r.method()} ${new URL(r.url()).pathname}`); });
      const route = `/api/contrats-recurrents/${contratId}/commercial`;
      await page.getByRole('button', { name: 'Changer le commercial', exact: true }).click();
      const edition = page.getByRole('form', { name: 'Changer le commercial du contrat' });
      await expect(edition.getByRole('heading', { name: 'Changer le commercial du contrat' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Changer le commercial', exact: true }), 'bouton masqué pendant la saisie').toHaveCount(0);
      await expect(edition).toContainText(`Commercial en place : ${premier.name}.`);
      const nouveau = liste(edition, 'Nouveau commercial');
      await expect(nouveau).toHaveValue(premier.id);
      await nouveau.selectOption({ label: second.name });
      await edition.getByRole('button', { name: 'Enregistrer le commercial' }).click();
      await expect(edition.getByRole('alert')).toHaveText(MOTIF_ECRAN);
      expect(ecritures, 'aucune écriture sans motif').toEqual([]);
      const motif = 'Affaire reprise par le commercial du secteur';
      await zone(edition, 'Motif (obligatoire)').fill(motif);
      const changement = page.waitForResponse((r) => new URL(r.url()).pathname === route && r.request().method() === 'PATCH');
      await edition.getByRole('button', { name: 'Enregistrer le commercial' }).click();
      const reponseChangement = await changement;
      expect(reponseChangement.status(), await reponseChangement.text()).toBe(200);
      expect(reponseChangement.request().postDataJSON()).toEqual({ commercialId: second.id, motif });
      await expect(edition).toHaveCount(0);
      await expect.poll(async () => (await enTete(page))['Commercial (commissions)']).toBe(second.name);
      // Commercial inchangé : refusé par le serveur, refus affiché tel quel, rien d'écrit.
      await page.getByRole('button', { name: 'Changer le commercial', exact: true }).click();
      await expect(liste(edition, 'Nouveau commercial')).toHaveValue(second.id);
      await zone(edition, 'Motif (obligatoire)').fill('Nouvel envoi du même commercial');
      const refus = page.waitForResponse((r) => new URL(r.url()).pathname === route && r.request().method() === 'PATCH');
      await edition.getByRole('button', { name: 'Enregistrer le commercial' }).click();
      expect((await refus).status()).toBe(409);
      await expect(edition.getByRole('alert')).toHaveText(REFUS_INCHANGE);
      // Retrait : « Aucun », avec un motif.
      await liste(edition, 'Nouveau commercial').selectOption({ label: 'Aucun' });
      await zone(edition, 'Motif (obligatoire)').fill('Contrat sans commercial');
      const retrait = page.waitForResponse((r) => new URL(r.url()).pathname === route && r.request().method() === 'PATCH');
      await edition.getByRole('button', { name: 'Enregistrer le commercial' }).click();
      const reponseRetrait = await retrait;
      expect(reponseRetrait.status(), await reponseRetrait.text()).toBe(200);
      expect(reponseRetrait.request().postDataJSON()).toEqual({ commercialId: null, motif: 'Contrat sans commercial' });
      await expect(edition).toHaveCount(0);
      await expect.poll(async () => (await enTete(page))['Commercial (commissions)']).toBe('Aucun');
      expect(ecritures).toEqual([`PATCH ${route}`, `PATCH ${route}`, `PATCH ${route}`]);
      expect((await secours<{ commercial: Compte | null }>('get', `/contrats-recurrents/${contratId}`)).commercial).toBeNull();

      // Historique : les deux changements en français, avec motif et auteur ; le refus n'y figure pas.
      const historique = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
      const entrees = historique.locator('li');
      await expect(entrees).toHaveCount(3);
      expect(await entrees.evaluateAll((items) => items.map((li) => li.querySelector('span')?.textContent ?? ''))).toEqual(['Changement du commercial', 'Changement du commercial', 'Création']);
      await expect(entrees.nth(0)).toContainText(`Commercial : ${second.name} → Aucun`);
      await expect(entrees.nth(0)).toContainText('Motif : Contrat sans commercial');
      await expect(entrees.nth(1)).toContainText(`Commercial : ${premier.name} → ${second.name}`);
      await expect(entrees.nth(1)).toContainText(`Motif : ${motif}`);
      await expect(entrees.nth(1)).toContainText(new RegExp(` · \\d{2}-\\d{2}-\\d{4} \\d{2}:\\d{2} · ${echapper(assistante.name)}`));
      expect((await historique.textContent()) ?? '').not.toMatch(/[{}]|\d{4}-\d{2}-\d{2}|commercialId|commercialNom|CHANGEMENT_COMMERCIAL|null|Nouvel envoi/);

      // 3. Contrat de maintenance : ni ligne « Commercial (commissions) », ni bouton.
      const maintenance = await secours<{ id: string }>('post', '/contrats-recurrents', {
        clientId: client.id, type: 'MAINTENANCE', libelle: `TEST Maintenance sans commercial ${s}`, dateDebut: '01-02-2099', periodiciteFacturationMois: '12',
        terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
      });
      await page.goto(`/contrats-recurrents/${maintenance.id}`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('button', { name: 'Modifier', exact: true }), 'actions du contrat actif affichées').toBeVisible();
      await expect(page.getByRole('button', { name: 'Changer le commercial', exact: true })).toHaveCount(0);
      expect(Object.keys(await enTete(page))).not.toContain('Commercial (commissions)');

      // 4. Contrat signé dans un mois arrêté (le 15-01-2000, réputé arrêté dès qu'un mois l'est ; sur une base sans arrêté, celui de
      // 01-2001 est posé, à la commande, comme plans-commerciaux.spec.ts) : T28, plus de bouton, texte du commercial figé.
      if (!etatInitial.dernierArrete) {
        await secours('put', '/plans-commerciaux/reglages', { faitGenerateur: 'COMMANDE', jourCoupure: null });
        await secours('post', '/commissions/arretes', { mois: '2001-01' });
      }
      const tardif = await secours<{ id: string }>('post', '/contrats-recurrents', {
        clientId: client.id, type: 'ABONNEMENT', libelle: `TEST Abonnement signé en 2000 ${s}`, dateDebut: '01-02-2099', dateSignature: '15-01-2000', periodiciteFacturationMois: '1',
        terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false, commercialId: premier.id,
      });
      expect((await secours<{ signatureMoisArrete: boolean }>('get', `/contrats-recurrents/${tardif.id}`)).signatureMoisArrete).toBe(true);
      await page.goto(`/contrats-recurrents/${tardif.id}`, { waitUntil: 'networkidle' });
      await expect(page.getByText(T28, { exact: true })).toBeVisible();
      await expect(page.getByText(COMMERCIAL_FIGE, { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Modifier l’augmentation annuelle', exact: true }), 'actions du contrat actif affichées').toBeVisible();
      await expect(page.getByRole('button', { name: 'Changer le commercial', exact: true })).toHaveCount(0);
      expect((await enTete(page))['Commercial (commissions)']).toBe(premier.name);
      // Réponse de Nelson du 30-12-2026 (N1 de #1133) : « Modifier » montre la date à sa valeur, modifiable, avec l'avertissement de la
      // correction ; le libellé se modifie sans elle : la date inchangée ne part pas, le serveur accepte.
      await page.getByRole('button', { name: 'Modifier', exact: true }).click();
      const modification = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
      const champDate = modification.getByRole('textbox', { name: new RegExp(`^${echapper(LIBELLE_DATE_SIGNATURE)}`) });
      await expect(champDate).toBeEnabled();
      await expect(champDate).toHaveValue('15-01-2000');
      await expect(modification.getByText(DATE_CORRIGEE, { exact: true })).toBeVisible();
      const libelleCorrige = `TEST Abonnement signé en 2000, libellé corrigé ${s}`;
      await zone(modification, 'Libellé').fill(libelleCorrige);
      await zone(modification, 'Motif (obligatoire)').fill('Libellé corrigé, date de signature inchangée');
      const correction = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${tardif.id}` && r.request().method() === 'PATCH');
      await modification.getByRole('button', { name: 'Enregistrer les modifications', exact: true }).click();
      const reponseCorrection = await correction;
      expect(reponseCorrection.status(), await reponseCorrection.text()).toBe(200);
      expect(reponseCorrection.request().postDataJSON()).toMatchObject({ libelle: libelleCorrige });
      expect(reponseCorrection.request().postDataJSON(), 'la date ne part pas').not.toHaveProperty('dateSignature');
      await expect(modification).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1, name: libelleCorrige })).toBeVisible();
      expect((await secours<{ dateSignature: string | null }>('get', `/contrats-recurrents/${tardif.id}`)).dateSignature).toBe('2000-01-15T00:00:00.000Z');
      // Location financée signée le même jour : même champ modifiable et même avertissement dans son propre formulaire.
      const clientFinanceur = await creerClient(`financeur commissions ${s}`);
      const financeur = await secours<{ id: string }>('post', '/financeurs', { clientId: clientFinanceur.id });
      const location = await secours<{ id: string }>('post', '/contrats-recurrents', {
        clientId: client.id, type: 'LOCATION', libelle: `TEST Location signée en 2000 ${s}`, dateDebut: '01-02-2099', dateSignature: '15-01-2000', periodiciteFacturationMois: 3,
        terme: 'A_ECHOIR', dureeEngagementMois: 36, financeurId: financeur.id, numeroDossier: `TEST-DOS-2000-${s}`, loyerHt: '1234,56',
      });
      expect((await secours<{ signatureMoisArrete: boolean }>('get', `/contrats-recurrents/${location.id}`)).signatureMoisArrete).toBe(true);
      await page.goto(`/contrats-recurrents/${location.id}`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Modifier', exact: true }).click();
      const modificationLocation = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier la location financée' }) });
      const champDateLocation = modificationLocation.getByRole('textbox', { name: new RegExp(`^${echapper(LIBELLE_DATE_SIGNATURE)}`) });
      await expect(champDateLocation).toBeEnabled();
      await expect(champDateLocation).toHaveValue('15-01-2000');
      await expect(modificationLocation.getByText(DATE_CORRIGEE, { exact: true })).toBeVisible();
      // Le contrat créé plus haut, sans date de signature, n'affiche pas T28, et son champ de date est ouvert, sans l'avertissement.
      await page.goto(`/contrats-recurrents/${contratId}`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('button', { name: 'Changer le commercial', exact: true })).toBeVisible();
      await expect(page.getByText(T28, { exact: true })).toHaveCount(0);
      await page.getByRole('button', { name: 'Modifier', exact: true }).click();
      const modificationOuverte = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
      await expect(modificationOuverte.getByRole('textbox', { name: LIBELLE_DATE_SIGNATURE, exact: true })).toBeEnabled();
      await expect(page.getByText(DATE_CORRIGEE, { exact: true })).toHaveCount(0);
    } finally {
      await secours('put', '/plans-commerciaux/reglages', { faitGenerateur: etatInitial.reglages.faitGenerateur, jourCoupure: etatInitial.reglages.jourCoupure });
    }
  });
});

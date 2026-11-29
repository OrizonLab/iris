import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-1a-4 : échéancier de facturation prévisionnel d'un contrat récurrent sur sa fiche, et règle de clôture
// (cadrage K-1a-4 ; consigne des tests du 29-11-2026). Décisions appliquées : réponses de Nelson du 29-11-2026, 20:06:54 UTC,
// mot pour mot « 1. B / 2. B / 3a. Oui / 3b. Oui / 4. C / 5. A / 6. A » (prix annuel : période incomplète au jour sur 365 ou 366,
// période civile entière à sa part en mois, dernière facture de l'année qui rattrape ; sans reconduction, fin de la facturation à
// la fin de l'engagement ; clôture refusée tant qu'il reste un jour à facturer ; un seul arrondi, quantité comprise ; fin
// d'engagement la veille du même jour N mois plus tard) ; réponse « 10.A » du 28-11-2026 (l'assistante technique consulte et
// gère le registre). Choix d'affichage du cadrage (choix par défaut, à confirmer) : titre et colonnes sans le mot « échéance »
// (N1 du contrôle) ; montants HT seulement, au format français, taux rappelé ; contrat annulé sans échéancier ; « À venir » pour
// une ligne qui n'a pas commencé et « Sans suite (contrat annulé) » pour une ligne ouverte d'un contrat annulé (#716, N5).
//
// Parcours critique (montants et documents), dans Chromium, par l'assistante technique : la fiche affiche l'échéancier calculé
// par le serveur (périodes « du JJ-MM-AAAA au JJ-MM-AAAA » ou « le JJ-MM-AAAA », date de facturation prévue à échoir ou échue,
// détail HT de chaque ligne avec son taux, ses dates quand elle ne couvre pas toute la période et la mention du rattrapage, total
// HT, « 1 000,00 € » avec l'espace fine insécable des milliers), les textes de l'engagement et de l'horizon ; la clôture d'une
// ligne recalcule l'échéancier ; la clôture du contrat est refusée tant qu'une ligne se facture encore (message du serveur), et
// admise une fois sa dernière date de fin atteinte ; un contrat annulé, un contrat sans ligne et un montant au-delà du plafond ont
// leur texte. Les dates sont choisies pour ne pas dépendre du jour : contrats de 2099-2100 (jamais atteintes) ou de 2025 (déjà
// atteintes), années non bissextiles.

const NNBSP = ' '; // espace fine insécable d'Intl, séparateur des milliers en fr-FR
const TITRE = 'Échéancier de facturation (prévisionnel)';
// Aide du dialogue de clôture (réponse 4 « C ») : texte revu par N3 de l'audit des droits de #718 (« son dernier jour facturé doit
// être atteint »).
const AIDE_CLOTURE = 'Le contrat passera « Terminé » et ne se modifiera plus. Il ne doit plus rien rester à facturer : toutes ses lignes doivent avoir une date de fin, et son dernier jour facturé doit être atteint. Un contrat de maintenance actif ou suspendu rattaché doit d’abord être détaché ou clôturé.';
const MONTANTS_HT = 'Montants hors taxes, calculés depuis les options et les lignes du contrat. Rien n’est encore facturé.';
type Ligne = { id: string; designation: string };
type Contrat = { id: string; libelle: string; lignes: Ligne[] };

const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: TITRE, exact: true }) });
const sectionLignes = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lignes de prix', exact: true }) });
// Rangées du tableau : [période, date de facturation prévue, détail par ligne, total HT], textes tels qu'affichés.
const rangees = (section: Locator) => section.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => {
  const td = [...tr.querySelectorAll('td')];
  return [td[0]?.textContent ?? '', td[1]?.textContent ?? '', [...(td[2]?.querySelectorAll('li') ?? [])].map((li) => li.textContent ?? ''), td[3]?.textContent ?? ''];
}));
const finDeLaLigne = (page: Page, designation: string) => sectionLignes(page).locator('tbody tr').filter({ hasText: designation }).locator('td').nth(6);
const enTete = async (page: Page) => Object.fromEntries(await page.locator('main dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? ''])));

test.describe('contrats récurrents : échéancier de facturation prévisionnel (K-1a-4)', () => {
  test.slow();

  // Contrat du 15-03-2099, mensuel, à échoir, engagé 24 mois avec reconduction tacite. Montants (calcul du serveur, relu) :
  //  - Abonnement, 12 000 € par an à 20 %, close le 31-12-2099 : mars 558,90 € (17 jours sur 365), avril à novembre 1 000,00 €
  //    (un douzième), décembre 1 041,10 € (rattrapage : 9 600,00 € sur l'année) ; écarte la lecture A de la question 1 (mars au
  //    prorata de ses 31 jours, 548,39 €), l'absence de rattrapage (décembre 1 000,00 €), un montant non formaté (« 1000 »,
  //    « 1 000.00 », « 1 000,00 € » sans l'espace fine) ;
  //  - Astreinte, 7 licences à 10 € par mois à 10 %, du 16-04-2099, sans date de fin : avril 35,00 € (15 jours sur 30, ses dates
  //    rappelées), 70,00 € ensuite ; « À venir » dans les lignes ; échéancier calculé jusqu'au 31-03-2100 (mars 2099 + 12 mois).
  // Puis l'astreinte est close au 31-12-2099 par l'écran : l'échéancier s'arrête au 31-12-2099 ; la clôture du contrat est
  // refusée (409, réponse 4 « C ») avec le message du serveur, le contrat reste actif.
  test('l’assistante technique lit l’échéancier de la fiche (périodes, dates prévues, détail HT par ligne et total au format français, engagement et horizon), clôt une ligne qui le recalcule, puis voit la clôture du contrat refusée tant qu’une ligne se facture encore', async ({ connexion, request, session, creerClient }) => {
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async (methode: 'post' | 'patch', path: string, data?: object) => {
      const reponse = await request[methode](`${api}${path}`, { headers, data });
      expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
      return reponse.json();
    };
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`échéancier ${suffixe}`, false);
    const abonnement = `Abonnement télésurveillance K1A4 ${suffixe}`;
    const astreinte = `Astreinte K1A4 ${suffixe}`;
    const contrat = await envoyer('post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Télésurveillance K1A4 ${suffixe}`, dateDebut: '15-03-2099',
      periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 24, reconductionTacite: true,
      lignes: [
        { designation: abonnement, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '12000', periodePrix: 'AN', tauxTva: '20', dateDebut: '15-03-2099' },
        { designation: astreinte, nature: 'PRESTATION', quantite: '7', prixUnitaireHt: '10', periodePrix: 'MOIS', tauxTva: '10', unite: 'licence', dateDebut: '16-04-2099' },
      ],
    }) as Contrat;
    await envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '31-12-2099', motif: 'Fin de l’abonnement E2E' });
    const assistante = await envoyer('post', '/users', { email: `k1a4.at.${suffixe}@iris.test`, name: `Assistante technique K1A4 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }) as { id: string };

    const page = await connexion(assistante);
    const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/echeancier`);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    expect((await lecture).status()).toBe(200);
    const section = sectionEcheancier(page);
    await expect(section).toBeVisible();
    // Lignes : la date de fin saisie, et « À venir » pour la ligne ouverte qui n'a pas commencé (#716, N5).
    await expect(finDeLaLigne(page, abonnement)).toHaveText('Jusqu’au 31-12-2099 inclus');
    await expect(finDeLaLigne(page, astreinte)).toHaveText('À venir');
    // Textes : HT, engagement avec reconduction, horizon de la ligne sans date de fin ; aucun texte de fin de facturation.
    await expect(section).toContainText(MONTANTS_HT);
    await expect(section).toContainText('Engagement jusqu’au 14-03-2101 inclus, puis reconduction tacite.');
    await expect(section).toContainText('Une ligne court sans date de fin : l’échéancier est calculé jusqu’au 31-03-2100.');
    await expect(section).not.toContainText('Facturation jusqu’au');
    expect(await section.locator('thead th').allTextContents()).toEqual(['Période', 'Date de facturation prévue', 'Détail par ligne (HT)', 'Total HT']);
    const mille = `1${NNBSP}000,00 €`;
    const mois = [['05', '31'], ['06', '30'], ['07', '31'], ['08', '31'], ['09', '30'], ['10', '31'], ['11', '30']];
    const attendu = [
      ['du 15-03-2099 au 31-03-2099', '15-03-2099', [`${abonnement} : 558,90 € (TVA 20 %)`], '558,90 €'],
      ['du 01-04-2099 au 30-04-2099', '01-04-2099', [`${abonnement} : ${mille} (TVA 20 %)`, `${astreinte} : 35,00 € (TVA 10 %, du 16-04-2099 au 30-04-2099)`], `1${NNBSP}035,00 €`],
      ...mois.map(([m, fin]) => [`du 01-${m}-2099 au ${fin}-${m}-2099`, `01-${m}-2099`, [`${abonnement} : ${mille} (TVA 20 %)`, `${astreinte} : 70,00 € (TVA 10 %)`], `1${NNBSP}070,00 €`]),
      ['du 01-12-2099 au 31-12-2099', '01-12-2099', [`${abonnement} : 1${NNBSP}041,10 € (TVA 20 %, rattrapage de l’année)`, `${astreinte} : 70,00 € (TVA 10 %)`], `1${NNBSP}111,10 €`],
      ['du 01-01-2100 au 31-01-2100', '01-01-2100', [`${astreinte} : 70,00 € (TVA 10 %)`], '70,00 €'],
      ['du 01-02-2100 au 28-02-2100', '01-02-2100', [`${astreinte} : 70,00 € (TVA 10 %)`], '70,00 €'],
      ['du 01-03-2100 au 31-03-2100', '01-03-2100', [`${astreinte} : 70,00 € (TVA 10 %)`], '70,00 €'],
    ];
    expect(await rangees(section)).toEqual(attendu);
    // Rien d'illisible : ni date ISO, ni objet, ni nombre non formaté (texte rendu, cellules séparées).
    const texte = await section.evaluate((e) => (e as HTMLElement).innerText);
    expect(texte).not.toMatch(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|[{}]|NaN|undefined|null|\d\.\d{2}(?!\d)/);

    // Clôture de l'astreinte par l'écran au 31-12-2099 : l'échéancier, relu, s'arrête au 31-12-2099, sans texte d'horizon.
    const rang = sectionLignes(page).locator('tbody tr').filter({ hasText: astreinte });
    await rang.getByRole('button', { name: 'Clôturer la ligne' }).click();
    const formulaireFin = sectionLignes(page).locator('form').filter({ has: page.getByRole('heading', { name: `Clôturer la ligne « ${astreinte} »` }) });
    await formulaireFin.getByRole('textbox', { name: 'Date de fin (JJ-MM-AAAA)', exact: true }).fill('31-12-2099');
    await formulaireFin.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true }).fill('Fin de l’astreinte avec l’abonnement');
    const relecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/echeancier`);
    await formulaireFin.getByRole('button', { name: 'Clôturer la ligne' }).click();
    expect((await relecture).status()).toBe(200);
    await expect(finDeLaLigne(page, astreinte)).toHaveText('Jusqu’au 31-12-2099 inclus');
    await expect.poll(async () => (await rangees(section)).length).toBe(10);
    expect(await rangees(section)).toEqual(attendu.slice(0, 10));
    await expect(section).not.toContainText('Une ligne court sans date de fin');

    // Clôture du contrat (réponse 4 « C ») : aide du dialogue, refus du serveur affiché, contrat resté actif.
    await page.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Clôturer le contrat récurrent' });
    await expect(dialogue).toContainText(AIDE_CLOTURE);
    await dialogue.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true }).fill('Fin du contrat demandée par le client');
    const statut = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/statut` && r.request().method() === 'PATCH');
    await dialogue.getByRole('button', { name: 'Clôturer le contrat' }).click();
    expect((await statut).status()).toBe(409);
    await expect(dialogue.getByRole('alert')).toHaveText('Une ligne se facture encore jusqu’au 31-12-2099 : le contrat se clôt à partir de cette date.');
    await dialogue.getByRole('button', { name: 'Fermer' }).click();
    await expect(dialogue).toHaveCount(0);
    expect((await enTete(page)).Statut).toBe('Actif');
    expect((await (await request.get(`${api}/contrats-recurrents/${contrat.id}`, { headers })).json()).statut).toBe('ACTIF');
  });

  // Contrat du 15-01-2025, mensuel, échu, sans engagement ; ligne à 30 € par mois close au 01-04-2025 (dates atteintes) : janvier
  // 16,45 € (17 jours sur 31) facturé le 31-01-2025, février et mars 30,00 €, avril un seul jour (« le 01-04-2025 ») 1,00 € ;
  // écarte une date prévue au début de la période en échu, un prorata sur 30 jours (17,00 €) ou une période d'un jour écrite « du
  // 01-04-2025 au 01-04-2025 ». La clôture est admise (le dernier jour facturé est passé) et l'échéancier reste affiché.
  // Contrat du 15-03-2099 engagé 12 mois sans reconduction, ligne ouverte : facturation jusqu'au 14-03-2100 (3a), dernière
  // période du 01-03-2100 au 14-03-2100 à 13,55 € (14 jours sur 31) ; écarte une fin le 15-03-2100 (14,52 €) ou au 31-03-2100.
  test('la clôture est admise une fois la dernière date de fin atteinte, l’échéancier restant lisible ; sans reconduction tacite, la fiche dit que la facturation s’arrête à la fin de l’engagement', async ({ connexion, request, session, creerClient }) => {
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async (methode: 'post' | 'patch', path: string, data?: object) => {
      const reponse = await request[methode](`${api}${path}`, { headers, data });
      expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
      return reponse.json();
    };
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`échéancier passé ${suffixe}`, false);
    const maintenance = `Maintenance mensuelle K1A4 ${suffixe}`;
    const passe = await envoyer('post', '/contrats-recurrents', {
      clientId: client.id, type: 'MAINTENANCE', libelle: `Maintenance 2025 K1A4 ${suffixe}`, dateDebut: '15-01-2025',
      periodiciteFacturationMois: 1, terme: 'ECHU', dureeEngagementMois: null,
      lignes: [{ designation: maintenance, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '30', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '15-01-2025' }],
    }) as Contrat;
    await envoyer('post', `/contrats-recurrents/${passe.id}/lignes/${passe.lignes[0].id}/cloture`, { dateFin: '01-04-2025', motif: 'Fin de la maintenance E2E' });
    const supervision = `Supervision K1A4 ${suffixe}`;
    const engage = await envoyer('post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Supervision engagée K1A4 ${suffixe}`, dateDebut: '15-03-2099',
      periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: 12, reconductionTacite: false,
      lignes: [{ designation: supervision, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '30', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '15-03-2099' }],
    }) as Contrat;
    const assistante = await envoyer('post', '/users', { email: `k1a4.at.passe.${suffixe}@iris.test`, name: `Assistante technique K1A4 passé ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }) as { id: string };
    const page = await connexion(assistante);

    // Contrat passé : échéancier échu, sans texte d'engagement ni d'horizon.
    await page.goto(`/contrats-recurrents/${passe.id}`, { waitUntil: 'networkidle' });
    const section = sectionEcheancier(page);
    await expect(section).toContainText(MONTANTS_HT);
    for (const absent of ['Engagement jusqu’au', 'Facturation jusqu’au', 'Une ligne court sans date de fin']) await expect(section).not.toContainText(absent);
    const attendu = [
      ['du 15-01-2025 au 31-01-2025', '31-01-2025', [`${maintenance} : 16,45 € (TVA 20 %)`], '16,45 €'],
      ['du 01-02-2025 au 28-02-2025', '28-02-2025', [`${maintenance} : 30,00 € (TVA 20 %)`], '30,00 €'],
      ['du 01-03-2025 au 31-03-2025', '31-03-2025', [`${maintenance} : 30,00 € (TVA 20 %)`], '30,00 €'],
      ['le 01-04-2025', '01-04-2025', [`${maintenance} : 1,00 € (TVA 20 %)`], '1,00 €'],
    ];
    expect(await rangees(section)).toEqual(attendu);
    await page.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Clôturer le contrat récurrent' });
    await expect(dialogue).toContainText(AIDE_CLOTURE);
    await dialogue.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true }).fill('Maintenance terminée');
    const statut = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${passe.id}/statut` && r.request().method() === 'PATCH');
    await dialogue.getByRole('button', { name: 'Clôturer le contrat' }).click();
    expect((await statut).status()).toBe(200);
    await expect(dialogue).toHaveCount(0);
    await expect.poll(async () => (await enTete(page)).Statut).toBe('Terminé');
    expect(await rangees(section)).toEqual(attendu);
    expect((await (await request.get(`${api}/contrats-recurrents/${passe.id}`, { headers })).json()).statut).toBe('TERMINE');

    // Engagement sans reconduction tacite : fin de la facturation à la fin de l'engagement, ligne ouverte « À venir ».
    await page.goto(`/contrats-recurrents/${engage.id}`, { waitUntil: 'networkidle' });
    await expect(sectionEcheancier(page)).toContainText('Facturation jusqu’au 14-03-2100 inclus : fin de l’engagement, sans reconduction tacite.');
    for (const absent of ['puis reconduction tacite', 'Une ligne court sans date de fin']) await expect(sectionEcheancier(page)).not.toContainText(absent);
    await expect(finDeLaLigne(page, supervision)).toHaveText('À venir');
    const rangs = await rangees(sectionEcheancier(page));
    expect(rangs.length).toBe(13);
    expect(rangs[0]).toEqual(['du 15-03-2099 au 31-03-2099', '15-03-2099', [`${supervision} : 16,45 € (TVA 20 %)`], '16,45 €']);
    expect(rangs.at(-1)).toEqual(['du 01-03-2100 au 14-03-2100', '01-03-2100', [`${supervision} : 13,55 € (TVA 20 %)`], '13,55 €']);
  });

  // Contrat annulé (choix du cadrage : aucun échéancier ; #716, N5 : ligne ouverte « Sans suite (contrat annulé) ») ; contrat sans
  // ligne (« Aucune période à facturer. ») ; montant au-delà du plafond (1,001 × 9 999 999 999,99 € par mois : refus 422 du
  // serveur affiché dans le bloc, la fiche et ses lignes restant lisibles). Écarte : un contrat annulé facturé ou dont la ligne
  // ouverte est dite « En cours » ; un tableau vide sans explication ; une erreur de calcul qui masquerait la fiche.
  test('contrat annulé : « Contrat annulé : aucune facturation prévue. » et ligne « Sans suite (contrat annulé) » ; contrat sans ligne : « Aucune période à facturer. » ; montant au-delà du plafond : le refus du serveur s’affiche dans le bloc', async ({ connexion, request, session, creerClient }) => {
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async (methode: 'post' | 'patch', path: string, data?: object) => {
      const reponse = await request[methode](`${api}${path}`, { headers, data });
      expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
      return reponse.json();
    };
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`échéancier annulé ${suffixe}`, false);
    const corps = (libelle: string, lignes: object[]) => ({
      clientId: client.id, type: 'ABONNEMENT', libelle: `${libelle} K1A4 ${suffixe}`, dateDebut: '15-03-2099', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, lignes,
    });
    const ouverte = `Ligne ouverte K1A4 ${suffixe}`;
    const annule = await envoyer('post', '/contrats-recurrents', corps('Contrat annulé', [{ designation: ouverte, nature: 'ARTICLE', quantite: '2', prixUnitaireHt: '15', periodePrix: 'MOIS', tauxTva: '5,5', dateDebut: '15-03-2099' }])) as Contrat;
    await envoyer('patch', `/contrats-recurrents/${annule.id}/statut`, { statut: 'ANNULE', motif: 'Annulation E2E du contrat' });
    const vide = await envoyer('post', '/contrats-recurrents', corps('Contrat sans ligne', [])) as Contrat;
    const enorme = `Ligne au-delà du plafond K1A4 ${suffixe}`;
    const plafond = await envoyer('post', '/contrats-recurrents', corps('Contrat au plafond', [{ designation: enorme, nature: 'PRESTATION', quantite: '1,001', prixUnitaireHt: '9999999999,99', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '15-03-2099' }])) as Contrat;
    const assistante = await envoyer('post', '/users', { email: `k1a4.at.annule.${suffixe}@iris.test`, name: `Assistante technique K1A4 annulé ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }) as { id: string };
    const page = await connexion(assistante);

    await page.goto(`/contrats-recurrents/${annule.id}`, { waitUntil: 'networkidle' });
    expect((await enTete(page)).Statut).toBe('Annulé');
    await expect(finDeLaLigne(page, ouverte)).toHaveText('Sans suite (contrat annulé)');
    await expect(sectionEcheancier(page)).toContainText('Contrat annulé : aucune facturation prévue.');
    await expect(sectionEcheancier(page).locator('table')).toHaveCount(0);

    await page.goto(`/contrats-recurrents/${vide.id}`, { waitUntil: 'networkidle' });
    await expect(sectionEcheancier(page)).toContainText('Aucune période à facturer.');
    await expect(sectionEcheancier(page).locator('table')).toHaveCount(0);

    const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${plafond.id}/echeancier`);
    await page.goto(`/contrats-recurrents/${plafond.id}`, { waitUntil: 'networkidle' });
    expect((await lecture).status()).toBe(422);
    await expect(sectionEcheancier(page).getByRole('alert')).toHaveText('Montant d’échéance hors des limites acceptées.');
    await expect(sectionEcheancier(page).locator('table')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Contrat au plafond K1A4 ${suffixe}`);
    await expect(sectionLignes(page).locator('tbody tr').filter({ hasText: enorme })).toHaveCount(1);
  });

  // #716, N5 (choix d'affichage du cadrage : « À venir » pour une ligne qui n'a pas commencé) : la ligne d'un contrat dont
  // l'échéancier est refusé (422, plafond) n'a pas commencé (15-03-2099) ; elle reste « À venir », et non « En cours ». Écarte un
  // affichage qui tirerait le jour de l'entreprise du seul échéancier calculé.
  test('ligne qui n’a pas commencé : « À venir », y compris quand l’échéancier du contrat est refusé (montant au-delà du plafond)', async ({ connexion, request, session, creerClient }) => {
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async (path: string, data: object) => {
      const reponse = await request.post(`${api}${path}`, { headers, data });
      expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
      return reponse.json();
    };
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`échéancier refusé ${suffixe}`, false);
    const enorme = `Ligne au-delà du plafond K1A4 ${suffixe}`;
    const plafond = await envoyer('/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Contrat au plafond K1A4 ${suffixe}`, dateDebut: '15-03-2099', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null,
      lignes: [{ designation: enorme, nature: 'PRESTATION', quantite: '1,001', prixUnitaireHt: '9999999999,99', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '15-03-2099' }],
    }) as Contrat;
    const assistante = await envoyer('/users', { email: `k1a4.at.avenir.${suffixe}@iris.test`, name: `Assistante technique K1A4 à venir ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }) as { id: string };
    const page = await connexion(assistante);
    const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${plafond.id}/echeancier`);
    await page.goto(`/contrats-recurrents/${plafond.id}`, { waitUntil: 'networkidle' });
    expect((await lecture).status()).toBe(422);
    await expect(finDeLaLigne(page, enorme)).toHaveText('À venir');
  });
});

import { randomInt } from 'node:crypto';
import type { Locator, Page, Response } from '@playwright/test';
import { test, expect, choisirClient, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-1a-3 : écran du registre des contrats récurrents (cadrage K-1a-3, « Périmètre » 1 à 8 et « Tests : E2E
// Playwright » ; consigne des tests de K-1a-3, point 3). Décisions appliquées : réponse « 10.A » de Nelson du 28-11-2026
// (l'administration et l'assistante technique consultent et gèrent le registre ; le technicien jamais) ; « Valeurs non
// decidees : pas de valeurs par defaut » (16:33:36 UTC : aucun champ prérempli, ni par la création, ni par la reprise d'une
// fiche du catalogue) ; sans engagement, pas de reconduction (question 7) ; prix saisi par mois ou par an, affiché tel quel
// (5 bis « A ») ; confirmations du 29-11-2026 : date de fin d'une ligne = dernier jour couvert, inclus, la veille du début
// retirant une ligne saisie par erreur ; contrat clos refusé avec une ligne ouverte ; main d'œuvre du catalogue refusée sur
// une ligne. Choix par défaut du lot, à confirmer (#710, N1) : la clôture d'un contrat récurrent est refusée tant qu'un contrat
// de maintenance actif ou suspendu lui est rattaché.
//
// Parcours critique, dans Chromium : l'assistante technique ouvre « Contrats récurrents » par le menu, crée un contrat (aucun
// champ prérempli, vérifié) avec deux lignes, l'une par mois reprise du catalogue (nature verrouillée, ni prix, ni TVA, ni
// base repris ; la main d'œuvre trouvée par la même recherche n'est pas proposée), l'autre par an ; relit la fiche (« 1 234,56 €
// par an » avec ses espaces insécables, « 5,5 % », dates JJ-MM-AAAA, « 24 mois ») ; passe le contrat sans engagement (motif) ;
// ajoute une ligne avec motif ; voit la clôture refusée tant qu'une ligne est ouverte (message du serveur) ; clôture les lignes
// (dont une « Retirée (aucun jour couvert) ») ; rattache un contrat de maintenance actif du même client (seul proposé) ; voit la
// clôture refusée tant qu'il est rattaché ; le détache ; clôture le contrat. L'historique dit chaque action en français, sans
// « { » ni date ISO ; la liste filtre par statut. Un technicien n'a ni l'entrée du menu ni les routes, et aucune requête du
// registre ni du catalogue n'aboutit pour lui. Chaque écriture est relue par l'API.
// Lot K-1a-4 (réponse de Nelson du 29-11-2026 à la question 4, « C » ; #716, N5) : la clôture du contrat attend le dernier jour
// facturé, et une ligne sans date de fin qui n'a pas commencé s'affiche « À venir » ; le premier parcours est donc daté en 2025
// (dates déjà atteintes, « En cours » et clôture admise quel que soit le jour), et l'aide du dialogue de clôture suit le lot.
// Correctif des montants des contrats récurrents (règle des montants de Nelson du 05-12-2026, A : « Le prix de base d'une ligne
// est toujours mensuel. Le choix « par an » disparaît pour les abonnements. » ; B : la maintenance garde le prix par mois ou par
// an) : le premier parcours crée désormais un contrat de MAINTENANCE, seul type où la ligne « par an » (« 1 234,56 € par an »)
// existe encore ; le corps de la création porte toujours la clé `tauxRemise`, vide (null) hors d'un abonnement remisable. La
// remise pour paiement d'avance, le prix de la période et les trois chiffres d'un abonnement sont prouvés par
// contrats-recurrents-remises.spec.ts.

const NBSP = ' ';
const NNBSP = ' ';
type Fiche = { id: string; reference: string; nom: string };
type LigneApi = Record<string, unknown>;

// Champs du formulaire, par leur libellé (les listes sont des combobox nommées par leur libellé, sans l'option choisie).
const liste = (portee: Page | Locator, nom: string) => portee.getByRole('combobox', { name: nom, exact: true });
const zone = (portee: Page | Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
// Valeurs de tous les champs d'une portée, et libellés des options d'une liste.
const valeurs = (portee: Locator) => portee.evaluate((racine) => [...racine.querySelectorAll('input, select')].map((e) => [(e as HTMLInputElement).name || e.closest('label')?.firstChild?.textContent?.trim() || e.id, (e as HTMLInputElement).value]));
const options = (champ: Locator) => champ.locator('option').evaluateAll((liste) => liste.map((o) => (o.textContent || '').trim()));

test('contrats récurrents : l’assistante technique crée un contrat sans valeur préremplie, avec une ligne reprise du catalogue (ni prix ni TVA repris) et une ligne par an, relit la fiche au format français, ajoute et clôture les lignes, rattache puis détache un contrat de maintenance, voit les refus du serveur, clôture le contrat ; l’historique est en français ; le technicien n’a ni le menu ni les routes', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async (methode: 'post' | 'patch', path: string, data?: object) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json();
  };
  const lire = async (path: string) => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
    return reponse.json();
  };
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const client = await creerClient(`contrats récurrents ${suffixe}`, false);
  const autreClient = await creerClient(`contrats récurrents autre ${suffixe}`, false);
  // Catalogue : une prestation ordinaire et une main d'œuvre que la même recherche trouve ; leurs prix et TVA (89,90 € à 10 %)
  // diffèrent de ceux saisis sur la ligne (49,90 € à 20 %) : une reprise du prix ou de la TVA se verrait.
  const recherche = `Télésurveillance K1A3 ${suffixe}`;
  const prestation = await envoyer('post', '/catalogue/prestations', { reference: `E2E-K1A3-P-${suffixe}`, nom: `${recherche} prestation`, unite: 'mois', prixVenteHt: '89.90', tauxTva: '10', prixAchatHt: '61.37' }) as Fiche;
  const mainOeuvre = await envoyer('post', '/catalogue/prestations', {
    estMainOeuvre: true, reference: `E2E-K1A3-MO-${suffixe}`, nom: `${recherche} main d’œuvre`, tauxTva: '20',
    prixVenteHt: '45.50', prixJourHorsContratHt: '320', prixHeureSousContratHt: '40', prixJourSousContratHt: '280.25', heuresParJour: '7.5',
  }) as Fiche;
  // Contrats de maintenance : un actif du client (seul proposé au rattachement), un suspendu du client, un actif d'un autre client.
  const maintenance = async (clientId: string, titre: string) => envoyer('post', '/contrats-maintenance', { clientId, titre, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2099' }) as Promise<{ id: string; titre: string }>;
  const visites = await maintenance(client.id, `Visites annuelles K1A3 ${suffixe}`);
  const suspendu = await maintenance(client.id, `Visites suspendues K1A3 ${suffixe}`);
  await envoyer('patch', `/contrats-maintenance/${suspendu.id}/statut`, { statut: 'SUSPENDU', motif: 'Suspension E2E du contrat de maintenance' });
  await maintenance(autreClient.id, `Visites d’un autre client K1A3 ${suffixe}`);
  const assistante = await envoyer('post', '/users', { email: `k1a3.at.${suffixe}@iris.test`, name: `Assistante technique K1A3 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }) as { id: string };
  const technicien = await envoyer('post', '/users', { email: `k1a3.tech.${suffixe}@iris.test`, name: `Technicien K1A3 ${suffixe}`, role: 'TECHNICIEN' }) as { id: string };

  const page = await connexion(assistante);
  // Requêtes d'écriture envoyées au registre, pour vérifier qu'un refus de l'écran (motif) n'en envoie aucune.
  const ecritures: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/api/contrats-recurrents')) ecritures.push(`${r.method()} ${new URL(r.url()).pathname}`); });

  // 1. Menu « Interventions › Contrats récurrents », juste après « Contrats de maintenance ».
  await page.goto('/', { waitUntil: 'networkidle' });
  const menu = page.locator('#menu-principal');
  const groupe = menu.getByRole('group', { name: 'Interventions' });
  expect(await groupe.locator('a').evaluateAll((liens) => liens.map((l) => (l.textContent || '').trim()))).toEqual(['Interventions SAV', 'Contrats de maintenance', 'Contrats récurrents']);
  await menu.getByRole('link', { name: 'Contrats récurrents', exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/contrats-recurrents');
  await expect(page.getByRole('heading', { level: 1, name: 'Contrats récurrents' })).toBeVisible();

  // 2. Création : aucun champ prérempli, aucune option choisie d'avance ; la durée et la reconduction n'apparaissent qu'avec un
  // engagement, vides elles aussi.
  await page.getByRole('button', { name: 'Nouveau contrat récurrent' }).click();
  const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouveau contrat récurrent' }) });
  await expect(formulaire).toBeVisible();
  // Onze champs : recherche et choix du client, type, date de début, libellé, date de signature, périodicité, terme, engagement,
  // préavis de résiliation et régime du client (lot K-3a-1 : exigés à la création, sans valeur préremplie tant qu'aucun client
  // n'est choisi). La durée de chaque reconduction n'apparaît qu'avec une reconduction tacite.
  const champsCreation = await valeurs(formulaire);
  expect(champsCreation.length, JSON.stringify(champsCreation)).toBe(11);
  for (const [nom, valeur] of champsCreation) expect(valeur, `création : ${nom} non prérempli`).toBe('');
  expect(await options(liste(formulaire, 'Type'))).toEqual(['Choisir…', 'Abonnement', 'Maintenance']);
  expect(await options(liste(formulaire, 'Périodicité de facturation'))).toEqual(['Choisir…', 'Mensuelle', 'Trimestrielle', 'Semestrielle', 'Annuelle']);
  expect(await options(liste(formulaire, 'Terme'))).toEqual(['Choisir…', 'À échoir', 'Échu']);
  expect(await options(liste(formulaire, 'Engagement'))).toEqual(['Choisir…', 'Sans engagement', 'Avec engagement']);
  expect(await options(liste(formulaire, 'Client consommateur ou non-professionnel'))).toEqual(['Choisir…', 'Oui', 'Non']);
  await expect(zone(formulaire, 'Durée d’engagement (mois)')).toHaveCount(0);
  await expect(liste(formulaire, 'Reconduction tacite')).toHaveCount(0);
  await expect(zone(formulaire, 'Durée de chaque reconduction (mois)')).toHaveCount(0);
  await expect(formulaire.locator('fieldset')).toHaveCount(0);
  await liste(formulaire, 'Engagement').selectOption({ label: 'Avec engagement' });
  await expect(zone(formulaire, 'Durée d’engagement (mois)')).toHaveValue('');
  await expect(liste(formulaire, 'Reconduction tacite')).toHaveValue('');
  expect(await options(liste(formulaire, 'Reconduction tacite'))).toEqual(['Choisir…', 'Oui', 'Non']);
  // Deux lignes de prix, vides à l'ajout.
  await formulaire.getByRole('button', { name: 'Ajouter une ligne de prix' }).click();
  await formulaire.getByRole('button', { name: 'Ajouter une ligne de prix' }).click();
  const lignesSaisies = formulaire.locator('fieldset');
  await expect(lignesSaisies).toHaveCount(2);
  // Neuf champs par ligne : recherche du catalogue, désignation, nature, unité, quantité, prix, base du prix, TVA, date de début.
  for (const rang of [0, 1]) {
    const champsLigne = await valeurs(lignesSaisies.nth(rang));
    expect(champsLigne.length, JSON.stringify(champsLigne)).toBe(9);
    for (const [nom, valeur] of champsLigne) expect(valeur, `ligne ${rang + 1} : ${nom} non prérempli`).toBe('');
  }
  expect(await options(liste(lignesSaisies.first(), 'Nature'))).toEqual(['Choisir…', 'Prestation', 'Article']);
  expect(await options(liste(lignesSaisies.first(), 'Base du prix'))).toEqual(['Choisir…', 'par mois', 'par an']);

  // 3. Ligne 1 reprise du catalogue : la recherche rend la main d'œuvre (réponse du serveur), l'écran ne la propose pas. La
  // reprise copie la désignation, l'unité et la nature (verrouillée), et laisse vides le prix, la base, la TVA et la quantité.
  const premiere = lignesSaisies.first();
  // N5 du contrôle de cohérence de #715 : une recherche qui ne trouve que la main d'œuvre dit pourquoi rien n'est proposé ; une
  // recherche qui ne trouve rien le dit autrement. Écarte : un même message pour les deux cas ; la main d'œuvre proposée.
  for (const [terme, message] of [
    [mainOeuvre.reference, 'Aucune fiche proposée : une main d’œuvre ne se reprend pas sur une ligne de contrat.'],
    [`Introuvable K1A3 ${suffixe}`, 'Aucune fiche trouvée.'],
  ] as const) {
    const reponse = page.waitForResponse((r) => r.url().includes('/api/devis/catalogue') && r.url().includes(encodeURIComponent(terme)));
    await zone(premiere, 'Reprendre une fiche du catalogue (facultatif)').fill(terme);
    expect((await (await reponse).json() as { id: string }[]).map((f) => f.id), terme).toEqual(terme === mainOeuvre.reference ? [mainOeuvre.id] : []);
    await expect(premiere.getByText(message, { exact: true })).toBeVisible();
    await expect(premiere.getByRole('listitem')).toHaveCount(0);
  }
  const reponseCatalogue = page.waitForResponse((r) => r.url().includes('/api/devis/catalogue') && r.url().includes(encodeURIComponent(recherche)));
  await zone(premiere, 'Reprendre une fiche du catalogue (facultatif)').fill(recherche);
  const fichesRendues = await (await reponseCatalogue).json() as { id: string; estMainOeuvre?: boolean; prixVenteHt?: number; prixAchatHt?: number; tauxTva?: number }[];
  expect(fichesRendues.map((f) => f.id).sort(), 'le serveur rend la prestation et la main d’œuvre').toEqual([prestation.id, mainOeuvre.id].sort());
  const proposees = premiere.getByRole('listitem');
  await expect(proposees).toHaveCount(1);
  await expect(proposees).toContainText(prestation.nom);
  // Audit des droits de #715, T1 : la proposition ne montre que le nom, la famille et la référence de la fiche, ni son prix de
  // vente, ni son prix d'achat, ni son taux de TVA, que la réponse du serveur porte pourtant. Écarte : un prix ou un taux
  // de la fiche affiché dans la liste des fiches proposées.
  expect(fichesRendues.find((f) => f.id === prestation.id), 'la réponse porte les prix de la fiche').toMatchObject({ prixVenteHt: 89.9, prixAchatHt: 61.37, tauxTva: 10 });
  await expect(proposees).toHaveText(`${prestation.nom} · Prestation · Réf. ${prestation.reference}`);
  await expect(premiere.getByRole('button', { name: new RegExp(mainOeuvre.nom) })).toHaveCount(0);
  await proposees.getByRole('button').click();
  await expect(zone(premiere, 'Désignation')).toHaveValue(prestation.nom);
  await expect(zone(premiere, 'Unité (facultative)')).toHaveValue('mois');
  await expect(liste(premiere, 'Nature')).toHaveValue('PRESTATION');
  await expect(liste(premiere, 'Nature')).toBeDisabled();
  await expect(premiere).toContainText(`Copiée du catalogue · Réf. ${prestation.reference}`);
  for (const nom of ['Quantité', 'Prix unitaire HT (€)', 'Taux de TVA (%)', 'Date de début (JJ-MM-AAAA)']) await expect(zone(premiere, nom), `${nom} : non repris de la fiche`).toHaveValue('');
  await expect(liste(premiere, 'Base du prix')).toHaveValue('');
  await zone(premiere, 'Quantité').fill('1');
  await zone(premiere, 'Prix unitaire HT (€)').fill('49,90');
  await liste(premiere, 'Base du prix').selectOption({ label: 'par mois' });
  await zone(premiere, 'Taux de TVA (%)').fill('20');
  await zone(premiere, 'Date de début (JJ-MM-AAAA)').fill('15-01-2025');
  // Ligne 2, saisie libre, prix par an.
  const seconde = lignesSaisies.nth(1);
  const supervision = `Supervision annuelle K1A3 ${suffixe}`;
  await zone(seconde, 'Désignation').fill(supervision);
  await liste(seconde, 'Nature').selectOption({ label: 'Article' });
  await zone(seconde, 'Quantité').fill('2,5');
  await zone(seconde, 'Prix unitaire HT (€)').fill('1234,56');
  await liste(seconde, 'Base du prix').selectOption({ label: 'par an' });
  await zone(seconde, 'Taux de TVA (%)').fill('5,5');
  await zone(seconde, 'Date de début (JJ-MM-AAAA)').fill('01-02-2025');
  // En-tête du contrat. Le type du client est relu au choix du client (lot K-3a-1) : attendu avant de choisir le régime, que
  // sa lecture remplace par la valeur proposée (aucune pour une entreprise).
  const typeDuClient = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/clients/${client.id}` && r.request().method() === 'GET');
  await choisirClient(page, client);
  await typeDuClient;
  const libelle = `Télésurveillance du siège K1A3 ${suffixe}`;
  await liste(formulaire, 'Type').selectOption({ label: 'Maintenance' });
  await zone(formulaire, 'Date de début (JJ-MM-AAAA)').first().fill('15-01-2025');
  await zone(formulaire, 'Libellé').fill(libelle);
  await zone(formulaire, 'Date de signature (facultative, JJ-MM-AAAA)').fill('20-12-2024');
  await liste(formulaire, 'Périodicité de facturation').selectOption({ label: 'Trimestrielle' });
  await liste(formulaire, 'Terme').selectOption({ label: 'À échoir' });
  await zone(formulaire, 'Durée d’engagement (mois)').fill('24');
  await liste(formulaire, 'Reconduction tacite').selectOption({ label: 'Oui' });
  await expect(zone(formulaire, 'Durée de chaque reconduction (mois)')).toHaveValue('');
  await zone(formulaire, 'Durée de chaque reconduction (mois)').fill('36');
  await expect(liste(formulaire, 'Client consommateur ou non-professionnel')).toHaveValue('');
  await formulaire.getByRole('textbox', { name: 'Préavis de résiliation (mois)' }).fill('3');
  await liste(formulaire, 'Client consommateur ou non-professionnel').selectOption({ label: 'Non' });
  const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents' && r.request().method() === 'POST');
  await formulaire.getByRole('button', { name: 'Créer le contrat' }).click();
  const reponseCreation = await creation;
  expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
  // Corps envoyé : les saisies telles que tapées ; la ligne reprise porte la trace du catalogue, sans référence ni prix de la fiche.
  expect(reponseCreation.request().postDataJSON()).toEqual({
    clientId: client.id, type: 'MAINTENANCE', libelle, dateDebut: '15-01-2025', periodiciteFacturationMois: '3', terme: 'A_ECHOIR', tauxRemise: null,
    dateSignature: '20-12-2024', dureeEngagementMois: '24', reconductionTacite: true, dureeReconductionMois: '36', preavisMois: '3', regimeConsommateur: false,
    lignes: [
      { designation: prestation.nom, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '49,90', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '15-01-2025', unite: 'mois', catalogueFamille: 'prestations', catalogueId: prestation.id },
      { designation: supervision, nature: 'ARTICLE', quantite: '2,5', prixUnitaireHt: '1234,56', periodePrix: 'AN', tauxTva: '5,5', dateDebut: '01-02-2025' },
    ],
  });
  const contratId = (await reponseCreation.json()).id as string;
  await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${contratId}`);

  // 4. Fiche : options en français, dates JJ-MM-AAAA ; lignes telles que saisies, prix « par mois » ou « par an » au centime,
  // avec les espaces insécables d'Intl (U+202F des milliers, U+00A0 avant « € »), jamais multiplié par la quantité (2,5 ×
  // 1 234,56 = 3 086,40 €) ni converti au mois (102,88 €).
  await expect(page.getByRole('heading', { level: 1, name: libelle })).toBeVisible();
  const enTete = async () => Object.fromEntries(await page.locator('main dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? ''])));
  expect(await enTete()).toEqual({
    Client: client.raisonSociale, Type: 'Maintenance', Statut: 'Actif', 'Date de début': '15-01-2025', 'Date de signature': '20-12-2024',
    'Périodicité de facturation': 'Trimestrielle', Terme: 'À échoir', Engagement: '24 mois', 'Reconduction tacite': 'Oui',
    'Durée de chaque reconduction': '36 mois', 'Préavis de résiliation': '3 mois', 'Client consommateur ou non-professionnel': 'Non',
  });
  const sectionLignes = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lignes de prix', exact: true }) });
  const tableau = async () => sectionLignes.locator('tbody tr').evaluateAll((rangs) => rangs.map((r) => [...r.querySelectorAll('td')].slice(0, 7).map((c) => c.textContent ?? '')));
  await expect(sectionLignes.locator('tbody tr')).toHaveCount(2);
  expect(await tableau()).toEqual([
    [`${prestation.nom}Réf. ${prestation.reference}`, 'Prestation', '1 mois', `49,90${NBSP}€ par mois`, '20 %', '15-01-2025', 'En cours'],
    [supervision, 'Article', '2,5', `1${NNBSP}234,56${NBSP}€ par an`, '5,5 %', '01-02-2025', 'En cours'],
  ]);
  await expect(sectionLignes).not.toContainText('89,90');
  // Relu par l'API : valeurs exactes, référence recopiée par le serveur.
  const lignesApi = (await lire(`/contrats-recurrents/${contratId}`)).lignes as LigneApi[];
  expect(lignesApi.map((l) => [l.designation, l.nature, l.quantite, l.prixUnitaireHt, l.periodePrix, l.tauxTva, l.unite, l.reference, l.catalogueFamille, l.catalogueId, l.dateDebut, l.dateFin])).toEqual([
    [prestation.nom, 'PRESTATION', 1, 49.9, 'MOIS', 20, 'mois', prestation.reference, 'prestations', prestation.id, '2025-01-15T00:00:00.000Z', null],
    [supervision, 'ARTICLE', 2.5, 1234.56, 'AN', 5.5, null, null, null, null, '2025-02-01T00:00:00.000Z', null],
  ]);

  // 5. Modification avec motif : passage sans engagement ; seul ce champ part, avec la version lue ; la reconduction disparaît.
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
  await expect(liste(edition, 'Type')).toHaveCount(0);
  await expect(zone(edition, 'Date de début (JJ-MM-AAAA)')).toHaveCount(0);
  await expect(liste(edition, 'Engagement')).toHaveValue('AVEC');
  await liste(edition, 'Engagement').selectOption({ label: 'Sans engagement' });
  await expect(liste(edition, 'Reconduction tacite')).toHaveCount(0);
  await zone(edition, 'Motif (obligatoire)').fill('Client passé sans engagement');
  const modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}` && r.request().method() === 'PATCH');
  await edition.getByRole('button', { name: 'Enregistrer les modifications' }).click();
  const reponseModification = await modification;
  expect(reponseModification.status(), await reponseModification.text()).toBe(200);
  const corpsModification = reponseModification.request().postDataJSON();
  expect(Object.keys(corpsModification).sort()).toEqual(['dureeEngagementMois', 'expectedUpdatedAt', 'motif']);
  expect([corpsModification.dureeEngagementMois, corpsModification.motif]).toEqual([null, 'Client passé sans engagement']);
  const versionModifiee = (await reponseModification.json()).updatedAt as string;
  await expect(edition).toHaveCount(0);
  await expect.poll(async () => (await enTete()).Engagement).toBe('Sans engagement');
  expect((await enTete())['Reconduction tacite']).toBe('—');
  // Lot K-3a-1 : sans reconduction, le serveur vide la durée de reconduction ; le préavis et le régime restent.
  expect((await enTete())['Durée de chaque reconduction']).toBe('—');
  expect(await lire(`/contrats-recurrents/${contratId}`)).toMatchObject({ dureeEngagementMois: null, reconductionTacite: null, dureeReconductionMois: null, preavisMois: 3, regimeConsommateur: false });

  // 6. Audit des montants de #715, R1 : l'éditeur fige les valeurs et la version lues à son ouverture. Il est ouvert ; un autre
  // poste change la périodicité (par l'API) ; une ligne est ajoutée depuis l'écran, ce qui relit la fiche ; l'enregistrement du
  // seul libellé est alors refusé (409, version périmée), et la périodicité de l'autre poste reste. Écarte : un éditeur qui
  // reprendrait la fiche relue comme base des champs changés et sa version (il renverrait la périodicité trimestrielle saisie
  // à son ouverture avec la version fraîche, et écraserait en silence l'écriture de l'autre poste).
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await expect(edition).toBeVisible();
  await expect(liste(edition, 'Périodicité de facturation')).toHaveValue('3');
  const autrePoste = await envoyer('patch', `/contrats-recurrents/${contratId}`, { periodiciteFacturationMois: 12, motif: 'Périodicité changée par un autre poste' }) as { updatedAt: string; periodiciteFacturationMois: number };
  expect(autrePoste.periodiciteFacturationMois).toBe(12);
  expect(autrePoste.updatedAt).not.toBe(versionModifiee);

  // Ajout d'une ligne avec motif : un motif manquant est refusé par l'écran, sans requête.
  await sectionLignes.getByRole('button', { name: 'Ajouter une ligne', exact: true }).click();
  const ajout = sectionLignes.locator('form').filter({ has: page.getByRole('button', { name: 'Ajouter la ligne' }) });
  const champsAjout = await valeurs(ajout);
  expect(champsAjout.length, JSON.stringify(champsAjout)).toBe(10);
  for (const [nom, valeur] of champsAjout) expect(valeur, `ajout : ${nom} non prérempli`).toBe('');
  const astreinte = `Astreinte K1A3 ${suffixe}`;
  await zone(ajout, 'Désignation').fill(astreinte);
  await liste(ajout, 'Nature').selectOption({ label: 'Prestation' });
  await zone(ajout, 'Quantité').fill('1');
  await zone(ajout, 'Prix unitaire HT (€)').fill('15');
  await liste(ajout, 'Base du prix').selectOption({ label: 'par mois' });
  await zone(ajout, 'Taux de TVA (%)').fill('10');
  await zone(ajout, 'Date de début (JJ-MM-AAAA)').fill('01-03-2025');
  const avantMotif = ecritures.length;
  await ajout.getByRole('button', { name: 'Ajouter la ligne' }).click();
  await expect(sectionLignes.getByRole('alert')).toHaveText(/^Le motif doit compter de \d+ à \d+ caractères/);
  expect(ecritures.length, 'aucune requête sans motif').toBe(avantMotif);
  await zone(ajout, 'Motif de l’ajout (obligatoire)').fill('Astreinte ajoutée au contrat');
  const ajoutLigne = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/lignes` && r.request().method() === 'POST');
  await ajout.getByRole('button', { name: 'Ajouter la ligne' }).click();
  expect((await ajoutLigne).status()).toBe(201);
  await expect(sectionLignes.locator('tbody tr')).toHaveCount(3);
  expect((await tableau())[2]).toEqual([astreinte, 'Prestation', '1', `15,00${NBSP}€ par mois`, '10 %', '01-03-2025', 'En cours']);
  // La fiche relue montre la périodicité de l'autre poste ; l'éditeur, resté ouvert, garde sa saisie et sa version.
  await expect.poll(async () => (await enTete())['Périodicité de facturation']).toBe('Annuelle');
  await expect(edition).toBeVisible();
  await expect(liste(edition, 'Périodicité de facturation')).toHaveValue('3');
  await zone(edition, 'Libellé').fill(`${libelle} (siège social)`);
  await zone(edition, 'Motif (obligatoire)').fill('Libellé précisé');
  const perimee = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}` && r.request().method() === 'PATCH');
  await edition.getByRole('button', { name: 'Enregistrer les modifications' }).click();
  const reponsePerimee = await perimee;
  expect(reponsePerimee.status(), await reponsePerimee.text()).toBe(409);
  expect(reponsePerimee.request().postDataJSON()).toEqual({ libelle: `${libelle} (siège social)`, motif: 'Libellé précisé', expectedUpdatedAt: versionModifiee });
  await expect(edition.getByRole('alert')).toHaveText('Le contrat a été modifié depuis l’ouverture de l’éditeur : actualisez la fiche.');
  expect(await lire(`/contrats-recurrents/${contratId}`)).toMatchObject({ libelle, periodiciteFacturationMois: 12, updatedAt: autrePoste.updatedAt });
  await edition.getByRole('button', { name: 'Fermer' }).click();
  await expect(edition).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: libelle, exact: true })).toBeVisible();

  // 7. Clôture refusée tant qu'une ligne est ouverte : le message du serveur s'affiche dans le dialogue ; rien ne change.
  const dialogueCloture = async (attendu: number, message?: string) => {
    await page.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Clôturer le contrat récurrent' });
    await expect(dialogue).toContainText('Le contrat passera « Terminé » et ne se modifiera plus. Il ne doit plus rien rester à facturer : toutes ses lignes doivent avoir une date de fin, et son dernier jour facturé doit être atteint. Un contrat de maintenance actif ou suspendu rattaché doit d’abord être détaché ou clôturé.');
    await zone(dialogue, 'Motif (obligatoire)').fill('Fin du contrat demandée par le client');
    const statut = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/statut` && r.request().method() === 'PATCH');
    await dialogue.getByRole('button', { name: 'Clôturer le contrat' }).click();
    expect((await statut).status()).toBe(attendu);
    if (message) {
      await expect(dialogue.getByRole('alert')).toHaveText(message);
      await dialogue.getByRole('button', { name: 'Fermer' }).click();
    }
    await expect(dialogue).toHaveCount(0);
  };
  // Aide de l'annulation : la même condition du contrat de maintenance ; fermée sans requête.
  const avantAnnulation = ecritures.length;
  await page.getByRole('button', { name: 'Annuler le contrat', exact: true }).click();
  const dialogueAnnulation = page.getByRole('dialog', { name: 'Annuler le contrat récurrent' });
  await expect(dialogueAnnulation).toContainText('Le contrat passera « Annulé » et ne se modifiera plus. Un contrat de maintenance actif ou suspendu rattaché doit d’abord être détaché ou clôturé.');
  await dialogueAnnulation.getByRole('button', { name: 'Fermer' }).click();
  await expect(dialogueAnnulation).toHaveCount(0);
  expect(ecritures.length, 'aucune requête à la fermeture du dialogue').toBe(avantAnnulation);
  await dialogueCloture(409, 'Clôturez d’abord les lignes du contrat.');
  expect((await lire(`/contrats-recurrents/${contratId}`)).statut).toBe('ACTIF');

  // 8. Clôture des lignes, chacune avec sa date de fin (dernier jour couvert) et un motif ; la veille du début retire une ligne.
  const cloturerLigne = async (designation: string, dateFin: string, fin: string) => {
    const rang = sectionLignes.locator('tbody tr').filter({ hasText: designation });
    await rang.getByRole('button', { name: 'Clôturer la ligne' }).click();
    const formulaireFin = sectionLignes.locator('form').filter({ has: page.getByRole('heading', { name: `Clôturer la ligne « ${designation} »` }) });
    await zone(formulaireFin, 'Date de fin (JJ-MM-AAAA)').fill(dateFin);
    await zone(formulaireFin, 'Motif (obligatoire)').fill(`Fin de la ligne au ${dateFin}`);
    const cloture = page.waitForResponse((r) => r.url().includes(`/api/contrats-recurrents/${contratId}/lignes/`) && r.url().endsWith('/cloture'));
    await formulaireFin.getByRole('button', { name: 'Clôturer la ligne' }).click();
    expect((await cloture).status()).toBe(200);
    await expect(rang.locator('td').nth(6)).toHaveText(fin);
    await expect(rang.getByRole('button', { name: 'Clôturer la ligne' })).toHaveCount(0);
  };
  const aideFin = async (designation: string) => {
    await sectionLignes.locator('tbody tr').filter({ hasText: designation }).getByRole('button', { name: 'Clôturer la ligne' }).click();
    const texte = await sectionLignes.locator('form').filter({ has: page.getByRole('heading', { name: `Clôturer la ligne « ${designation} »` }) }).textContent();
    await sectionLignes.locator('form').getByRole('button', { name: 'Fermer' }).click();
    return texte;
  };
  expect(await aideFin(astreinte)).toContain('La veille de la date de début (01-03-2025) retire une ligne saisie par erreur, sans aucun jour couvert.');
  await cloturerLigne(astreinte, '28-02-2025', 'Retirée (aucun jour couvert)');
  await cloturerLigne(prestation.nom, '31-03-2025', 'Jusqu’au 31-03-2025 inclus');
  await cloturerLigne(supervision, '31-12-2025', 'Jusqu’au 31-12-2025 inclus');
  expect(((await lire(`/contrats-recurrents/${contratId}`)).lignes as LigneApi[]).map((l) => [l.designation, l.dateFin])).toEqual([
    [prestation.nom, '2025-03-31T00:00:00.000Z'], [supervision, '2025-12-31T00:00:00.000Z'], [astreinte, '2025-02-28T00:00:00.000Z'],
  ]);

  // 9. Rattachement : seul le contrat de maintenance actif du même client, sans contrat récurrent, est proposé.
  const sectionMaintenance = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Contrat de maintenance rattaché', exact: true }) });
  await expect(sectionMaintenance).toContainText('Aucun.');
  const choix = liste(sectionMaintenance, 'Contrat de maintenance à rattacher');
  await expect(choix).toHaveValue('');
  expect(await options(choix)).toEqual(['Choisir…', visites.titre]);
  await choix.selectOption({ label: visites.titre });
  await zone(sectionMaintenance, 'Motif (obligatoire)').fill('Visites facturées par ce contrat');
  const rattachement = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/rattachement`);
  await sectionMaintenance.getByRole('button', { name: 'Rattacher' }).click();
  expect((await rattachement).status()).toBe(200);
  await expect(sectionMaintenance.locator('p').first()).toHaveText(`${visites.titre} · Actif`);
  await expect(sectionMaintenance.getByRole('link', { name: visites.titre })).toHaveAttribute('href', '/contrats-maintenance');
  expect((await lire(`/contrats-recurrents/${contratId}`)).contratMaintenance).toEqual({ id: visites.id, titre: visites.titre, statut: 'ACTIF' });

  // 10. Clôture refusée tant que le contrat de maintenance actif est rattaché (lot K-1a-3, #710 N1) : message du serveur.
  await dialogueCloture(409, 'Un contrat de maintenance actif ou suspendu est rattaché : détachez-le ou clôturez-le d’abord.');
  expect((await lire(`/contrats-recurrents/${contratId}`)).statut).toBe('ACTIF');

  // 11. Détachement avec motif.
  await sectionMaintenance.getByRole('button', { name: 'Détacher le contrat de maintenance' }).click();
  const dialogueDetachement = page.getByRole('dialog', { name: 'Détacher le contrat de maintenance' });
  await zone(dialogueDetachement, 'Motif (obligatoire)').fill('Visites reprises par un autre contrat');
  const detachement = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/detachement`);
  await dialogueDetachement.getByRole('button', { name: 'Détacher' }).click();
  expect((await detachement).status()).toBe(200);
  await expect(sectionMaintenance).toContainText('Aucun.');
  expect((await lire(`/contrats-recurrents/${contratId}`)).contratMaintenance).toBeNull();

  // 12. Clôture : le contrat passe « Terminé » ; plus aucune action du contrat ne lui est proposée (seul « Corriger le texte »
  // reste sur ses lignes, réserve R-1168-1).
  await dialogueCloture(200);
  await expect.poll(async () => (await enTete()).Statut).toBe('Terminé');
  expect((await lire(`/contrats-recurrents/${contratId}`)).statut).toBe('TERMINE');
  for (const action of ['Modifier', 'Clôturer le contrat', 'Annuler le contrat', 'Ajouter une ligne', 'Clôturer la ligne', 'Rattacher', 'Détacher le contrat de maintenance']) {
    await expect(page.locator('main').getByRole('button', { name: action, exact: true }), action).toHaveCount(0);
  }

  // 13. Historique : chaque action en français, du plus récent au plus ancien, sans les refus ; aucun « { » ni date ISO ; date et
  // heure en JJ-MM-AAAA HH:MM ; motifs affichés.
  const historique = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
  const entrees = historique.locator('li');
  await expect(entrees).toHaveCount(10);
  expect(await entrees.evaluateAll((liste) => liste.map((li) => li.querySelector('span')?.textContent ?? ''))).toEqual([
    'Clôture', 'Détachement du contrat de maintenance', 'Rattachement d’un contrat de maintenance', 'Clôture d’une ligne', 'Clôture d’une ligne',
    'Clôture d’une ligne', 'Ajout d’une ligne', 'Modification', 'Modification', 'Création',
  ]);
  const texteHistorique = (await historique.textContent()) ?? '';
  expect(texteHistorique).not.toMatch(/[{}]/);
  expect(texteHistorique).not.toMatch(/\d{4}-\d{2}-\d{2}|T\d{2}:\d{2}/);
  for (const [rang, contenu] of [
    [0, 'Statut : Actif → Terminé'], [1, `Contrat de maintenance détaché : ${visites.titre}`], [2, `Contrat de maintenance rattaché : ${visites.titre}`],
    [3, `Ligne « ${supervision} » : jusqu’au 31-12-2025 inclus`], [5, `Ligne « ${astreinte} » : retirée (aucun jour couvert)`],
    [6, `Ligne ajoutée : ${astreinte} · Prestation · quantité 1 · prix unitaire HT 15,00${NBSP}€ par mois · TVA 10 % · à partir du 01-03-2025`],
    [7, 'Périodicité de facturation : Trimestrielle → Annuelle'], [7, 'Motif : Périodicité changée par un autre poste'],
    [8, 'Engagement : 24 mois → Sans engagement'], [8, 'Reconduction tacite : Oui → —'], [8, 'Durée de chaque reconduction : 36 mois → —'],
    [8, 'Motif : Client passé sans engagement'],
    [9, `Contrat « ${libelle} » créé, avec 2 lignes.`],
  ] as const) {
    expect(await entrees.nth(rang).textContent(), `entrée ${rang + 1}`).toContain(contenu);
  }
  expect(texteHistorique, 'aucune entrée du libellé refusé').not.toContain('siège social');
  for (const rang of [0, 8, 9]) await expect(entrees.nth(rang)).toContainText(/ · \d{2}-\d{2}-\d{4} \d{2}:\d{2} · Assistante technique K1A3 /);

  // Historique illisible (réponse du journal interceptée) : l'erreur s'affiche à la place de l'historique, et non un historique
  // vide qui ferait croire à un contrat sans écriture ; le message du serveur quand il en donne un, sinon « Lecture de
  // l’historique impossible. ». La fiche reste lisible.
  const journal = `**/api/contrats-recurrents/${contratId}/journal-saisies`;
  for (const [statut, corps, message] of [
    [500, '{}', 'Lecture de l’historique impossible.'],
    [403, JSON.stringify({ error: 'Accès réservé à l’administration et à l’assistante technique.' }), 'Accès réservé à l’administration et à l’assistante technique.'],
  ] as const) {
    await page.route(journal, (route) => route.fulfill({ status: statut, contentType: 'application/json', body: corps }));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('main').getByRole('alert')).toHaveText(message);
    await expect(historique).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: libelle, exact: true })).toBeVisible();
    await page.unroute(journal);
  }
  await page.reload({ waitUntil: 'networkidle' });
  await expect(entrees).toHaveCount(10);

  // 14. Liste : le contrat, ses options en français ; filtre par statut, « Tous les statuts » au départ.
  await page.locator('main').getByRole('link', { name: 'Contrats récurrents', exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/contrats-recurrents');
  const filtre = liste(page.locator('main'), 'Statut');
  await expect(filtre).toHaveValue('');
  expect(await options(filtre)).toEqual(['Tous les statuts', 'Actif', 'Terminé', 'Annulé', 'Résiliés à clôturer']);
  const carte = page.locator('article').filter({ has: page.getByRole('link', { name: libelle, exact: true }) });
  await expect(carte).toContainText(`${client.raisonSociale} · Maintenance`);
  await expect(carte).toContainText('Début : 15-01-2025 · Facturation annuelle · Sans engagement');
  await expect(carte).toContainText('Terminé');
  await filtre.selectOption({ label: 'Actif' });
  await expect(carte).toHaveCount(0);
  await filtre.selectOption({ label: 'Terminé' });
  await expect(carte).toHaveCount(1);

  // 15. Technicien : ni l'entrée du menu, ni la liste, ni la fiche (retour à l'accueil) ; aucune réponse du registre ni du
  // catalogue ne lui parvient, et l'API lui refuse la fiche.
  const pageTechnicien = await connexion(technicien);
  const reponsesTechnicien: Response[] = [];
  pageTechnicien.on('response', (r) => { if (/\/api\/(contrats-recurrents|devis\/catalogue)/.test(r.url())) reponsesTechnicien.push(r); });
  await pageTechnicien.goto('/', { waitUntil: 'networkidle' });
  await expect(pageTechnicien.locator('#menu-principal').getByRole('link', { name: /Ma journée/ })).toBeVisible();
  await expect(pageTechnicien.locator('#menu-principal').getByRole('link', { name: 'Contrats récurrents' })).toHaveCount(0);
  for (const chemin of ['/contrats-recurrents', `/contrats-recurrents/${contratId}`]) {
    await pageTechnicien.goto(chemin, { waitUntil: 'networkidle' });
    await expect.poll(() => new URL(pageTechnicien.url()).pathname, chemin).toBe('/');
  }
  await expect(pageTechnicien.locator('main')).not.toContainText(libelle);
  expect(reponsesTechnicien.filter((r) => r.ok()).map((r) => r.url()), 'aucune réponse du registre ni du catalogue pour le technicien').toEqual([]);
  const refus = await request.get(`${api}/contrats-recurrents/${contratId}`, { headers: { Authorization: `Bearer ${jetonPour(technicien.id)}` } });
  expect(refus.status()).toBe(403);
});

// Lot K-1a-3 (#710, N1, et N2 du rapport des tests : texte ajouté à l'écran par #715) : un contrat de maintenance rattaché puis
// annulé avec son devis ne se modifie plus. La fiche le dit (« Annulé avec son devis, ce contrat de maintenance ne se modifie
// plus : … »), ne propose ni son détachement ni un autre rattachement, et la clôture du contrat récurrent reste admise (un
// contrat de maintenance annulé ne bloque pas). Écarte : un bouton « Détacher » qui mènerait au refus du serveur ; un formulaire
// de rattachement proposé ; une clôture refusée pour un contrat de maintenance annulé.
test('contrats récurrents : un contrat de maintenance rattaché puis annulé avec son devis est expliqué sur la fiche, sans détachement ni rattachement proposé ; la clôture du contrat récurrent reste admise', async ({ connexion, request, session, creerClient }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async (methode: 'post' | 'put', path: string, data?: object) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json();
  };
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const client = await creerClient(`contrats récurrents annulé ${suffixe}`);
  const devis = await envoyer('post', '/devis', { clientId: client.id, objet: `Visites K1A3 ${suffixe}`, lignes: [{ designation: 'Visite annuelle', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }) as { id: string };
  await envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
  await envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
  const maintenance = await envoyer('post', `/devis/${devis.id}/convertir`, { cible: 'CONTRAT', periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2099' }) as { id: string; titre: string };
  const libelle = `Maintenance au forfait K1A3 ${suffixe}`;
  const contrat = await envoyer('post', '/contrats-recurrents', { clientId: client.id, type: 'MAINTENANCE', libelle, dateDebut: '01-01-2027', periodiciteFacturationMois: 12, terme: 'ECHU', dureeEngagementMois: null, preavisMois: 1, regimeConsommateur: false }) as { id: string };
  await envoyer('post', `/contrats-recurrents/${contrat.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'Visites facturées par ce contrat' });
  await envoyer('post', `/devis/${devis.id}/annulation`, { motif: 'Annulation E2E du devis du contrat de maintenance' });
  const relu = await (await request.get(`${api}/contrats-recurrents/${contrat.id}`, { headers })).json();
  expect(relu.contratMaintenance).toEqual({ id: maintenance.id, titre: maintenance.titre, statut: 'ANNULE' });
  const assistante = await envoyer('post', '/users', { email: `k1a3.at.annule.${suffixe}@iris.test`, name: `Assistante technique K1A3 annulé ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }) as { id: string };

  const page = await connexion(assistante);
  await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
  const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Contrat de maintenance rattaché', exact: true }) });
  await expect(section.locator('p').first()).toHaveText(`${maintenance.titre} · Annulé avec son devis`);
  await expect(section).toContainText('Annulé avec son devis, ce contrat de maintenance ne se modifie plus : il reste rattaché, et ce contrat récurrent n’en reçoit pas d’autre.');
  await expect(section.getByRole('button')).toHaveCount(0);
  await expect(section.getByRole('combobox')).toHaveCount(0);
  // Clôture admise : aucune ligne ouverte, et le contrat de maintenance annulé ne bloque pas.
  await page.getByRole('button', { name: 'Clôturer le contrat', exact: true }).click();
  const dialogue = page.getByRole('dialog', { name: 'Clôturer le contrat récurrent' });
  await dialogue.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true }).fill('Fin du forfait de maintenance');
  const statut = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/statut` && r.request().method() === 'PATCH');
  await dialogue.getByRole('button', { name: 'Clôturer le contrat' }).click();
  expect((await statut).status()).toBe(200);
  await expect(dialogue).toHaveCount(0);
  await expect(page.locator('main dl')).toContainText('Terminé');
  await expect(section.locator('p').first()).toHaveText(`${maintenance.titre} · Annulé avec son devis`);
  expect(await (await request.get(`${api}/contrats-recurrents/${contrat.id}`, { headers })).json()).toMatchObject({ statut: 'TERMINE', contratMaintenance: { id: maintenance.id, statut: 'ANNULE' } });
});

import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect, choisirClient } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-4a : taux d'augmentation annuelle des abonnements. NK-16 (réponse de Nelson du 13-12-2026, mot pour mot :
// « un pourcentage a parametrer sera dans les parametre. Si 0 pas d'augmentation automatique ») et réponse de Nelson du
// 21-12-2026, « Copié sur chaque contrat ». Cadrage K-4, périmètre 1 (paramètre réglé avec les remises, mêmes droits, journalisé ;
// aide : 0 % = aucune augmentation, copié à la création d'un abonnement, sans effet sur les contrats existants) et périmètre 2
// (taux du contrat copié du paramètre à la création, le formulaire le préremplit, modifiable ; aucun taux sur une maintenance ;
// modification par sa propre route, mêmes droits que le registre, motif obligatoire, journalisée avec avant et après ;
// avertissement non bloquant : la hausse doit être prévue au contrat signé), choix par défaut C1 (bornes 0 à moins de 100) et C7
// (avertissement non bloquant). Ce parcours ne pose aucune augmentation sur les prix : leur pose, depuis le lot K-4b, est
// éprouvée par contrats-recurrents-augmentation-pose.spec.ts.
//
// Parcours critique (montants : le taux fixe la hausse future des prix), dans Chromium :
//  1. un administrateur règle le taux des abonnements à 2,5 % dans « Marges & Commissions », bloc « Contrats récurrents » : 0 par
//     défaut, 100 refusé par le navigateur sans requête, la saisie part telle que tapée ; le journal d'administration nomme le
//     réglage en français ;
//  2. l'assistante technique crée un abonnement : le champ « Augmentation annuelle (%) » est prérempli à « 2,5 » (absent pour une
//     maintenance), le rappel de la clause du contrat signé est affiché ; la fiche dit « 2,5 % » ;
//  3. « Modifier l’augmentation annuelle » : le rappel est affiché ; sans motif, rien ne part ; avec un motif, 3 % ; un taux
//     inchangé est refusé par le serveur et le refus affiché ; la fiche dit « 3 % » ; l'historique dit « Augmentation annuelle :
//     2,5 % → 3 % » avec le motif ;
//  4. un contrat de maintenance n'a ni ligne « Augmentation annuelle » ni bouton pour la modifier ;
//  5. le réglage remis à 0 ne change pas l'abonnement (copie figée), qui reste à 3 %.
// Chaque écriture est relue par l'API. Le réglage est remis à 0 au début et à la fin (base conservée entre deux passages ; 0 est
// sa valeur par défaut, que le parcours des remises attend).

const REFUS_INCHANGE = 'Le taux d’augmentation annuelle du contrat est inchangé.';
const RAPPEL = 'Le contrat signé avec le client doit prévoir cette augmentation';
const liste = (portee: Page | Locator, nom: string) => portee.getByRole('combobox', { name: nom, exact: true });
const zone = (portee: Page | Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
// Le libellé du champ du formulaire de création porte aussi son aide et le rappel : désigné par son début.
const champAugmentation = (portee: Locator) => portee.getByRole('textbox', { name: /^Augmentation annuelle \(%\)/ });
const enTete = async (page: Page) => Object.fromEntries(await page.locator('main dl:not(td dl) > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? ''])));

test('augmentation annuelle des abonnements : l’administrateur règle 2,5 %, l’abonnement créé par l’assistante technique est prérempli à 2,5 et sa fiche dit « 2,5 % » ; modifiée avec un motif, elle passe à 3 % et l’historique le dit ; une maintenance n’a ni taux ni bouton ; le réglage remis à 0 ne touche pas l’abonnement', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async (methode: 'post' | 'put', path: string, data?: object) => {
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
  await envoyer('put', '/parametres', { tauxAugmentationAbonnements: '0' });
  try {
    const client = await creerClient(`augmentation ${suffixe}`, false);
    const admin = await envoyer('post', '/users', { email: `augmentation.ad.${suffixe}@iris.test`, name: `Administrateur augmentation ${suffixe}`, role: 'ADMIN' }) as { id: string; name: string };
    const assistante = await envoyer('post', '/users', { email: `augmentation.at.${suffixe}@iris.test`, name: `Assistante technique augmentation ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }) as { id: string; name: string };

    // 1. Réglage de la société par l'administrateur, bloc « Contrats récurrents » de « Marges & Commissions ».
    const pageAdmin = await connexion(admin);
    const reglages: string[] = [];
    pageAdmin.on('request', (r) => { if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres') reglages.push(r.postData() ?? ''); });
    await pageAdmin.goto('/admin', { waitUntil: 'networkidle' });
    await pageAdmin.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
    const bloc = pageAdmin.locator('section').filter({ has: pageAdmin.getByRole('heading', { name: 'Contrats récurrents', exact: true }) });
    const formulaireReglage = bloc.getByRole('form', { name: 'Augmentation annuelle des abonnements' });
    await expect(formulaireReglage.getByRole('heading', { name: 'Augmentation annuelle des abonnements' })).toBeVisible();
    const champReglage = zone(formulaireReglage, 'Augmentation annuelle des abonnements (%)');
    await expect(champReglage, 'aucune augmentation par défaut').toHaveValue('0');
    // Aide (cadrage, périmètre 1) : 0 % sans augmentation ; copié à la création ; sans effet sur les contrats existants.
    await expect(formulaireReglage).toContainText('0 % : aucune augmentation.');
    await expect(formulaireReglage).toContainText('Ce taux est copié sur chaque abonnement à sa création');
    await expect(formulaireReglage).toContainText('Le changer ne touche aucun contrat existant.');
    // 100 % (le serveur exige moins de 100 %) : refusé par le navigateur, aucune requête.
    await champReglage.fill('100');
    await formulaireReglage.getByRole('button', { name: 'Enregistrer le taux' }).click();
    expect(await champReglage.evaluate((e) => (e as HTMLInputElement).validity.patternMismatch)).toBe(true);
    expect(reglages, 'aucune requête pour 100 %').toEqual([]);
    await champReglage.fill('2,5');
    const enregistrement = pageAdmin.waitForResponse((r) => new URL(r.url()).pathname === '/api/parametres' && r.request().method() === 'PUT');
    await formulaireReglage.getByRole('button', { name: 'Enregistrer le taux' }).click();
    const reponseReglage = await enregistrement;
    expect(reponseReglage.status(), await reponseReglage.text()).toBe(200);
    // Seul le taux part, tel que tapé.
    expect(reponseReglage.request().postDataJSON()).toEqual({ tauxAugmentationAbonnements: '2,5' });
    expect(reglages).toHaveLength(1);
    await expect(formulaireReglage.getByRole('status')).toHaveText('Augmentation annuelle des abonnements enregistrée. Elle est copiée sur les prochains abonnements créés.');
    expect((await lire('/parametres')).tauxAugmentationAbonnements).toBe(2.5);
    await pageAdmin.reload({ waitUntil: 'networkidle' });
    await pageAdmin.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
    await expect(champReglage, 'relu après rechargement').toHaveValue('2,5');
    // Journal d'administration : l'entrée de l'administrateur nomme le réglage en français, avant 0.
    await pageAdmin.getByRole('button', { name: 'Journal', exact: true }).click();
    const entreeJournal = pageAdmin.getByRole('table', { name: 'Entrées du journal' }).locator('tr', { hasText: admin.name }).filter({ hasText: 'Augmentation annuelle des abonnements (%)' });
    await expect(entreeJournal).toHaveCount(1);
    await expect(entreeJournal).toContainText('Augmentation annuelle des abonnements (%) : 0');
    await expect(entreeJournal).not.toContainText(/tauxAugmentation/);

    // 2. Création d'un abonnement par l'assistante technique : le taux est lu par la route des remises, ouverte à son compte.
    const page = await connexion(assistante);
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const lectureRemises = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents/remises');
    await page.getByRole('button', { name: 'Nouveau contrat récurrent' }).click();
    const reponseRemises = await lectureRemises;
    expect(reponseRemises.status()).toBe(200);
    const remises = await reponseRemises.json();
    expect(Object.keys(remises).sort()).toEqual(['tauxAugmentationAbonnements', 'tauxRemiseAnnuelle', 'tauxRemiseSemestrielle', 'tauxRemiseTrimestrielle']);
    expect(remises.tauxAugmentationAbonnements).toBe(2.5);
    const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouveau contrat récurrent' }) });
    // Lot K-3a-1 : le type du client, relu à son choix, remplace le régime par la valeur proposée ; attendu avant de le choisir.
    const typeDuClient = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/clients/${client.id}` && r.request().method() === 'GET');
    await choisirClient(page, client);
    await typeDuClient;
    const libelle = `Télésurveillance augmentée ${suffixe}`;
    await expect(champAugmentation(formulaire), 'type non choisi : pas de taux').toHaveCount(0);
    await liste(formulaire, 'Type').selectOption({ label: 'Maintenance' });
    await expect(champAugmentation(formulaire), 'maintenance : pas de taux').toHaveCount(0);
    await liste(formulaire, 'Type').selectOption({ label: 'Abonnement' });
    await expect(champAugmentation(formulaire), 'prérempli depuis les paramètres').toHaveValue('2,5');
    await expect(formulaire).toContainText('Proposée depuis les paramètres de la société ; 0 : aucune augmentation.');
    await expect(formulaire).toContainText(RAPPEL);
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
    // Corps : le taux prérempli, tel qu'affiché.
    expect(reponseCreation.request().postDataJSON()).toEqual({
      clientId: client.id, type: 'ABONNEMENT', libelle, dateDebut: '01-02-2099', periodiciteFacturationMois: '1', terme: 'A_ECHOIR', tauxRemise: null,
      tauxAugmentation: '2,5', dureeEngagementMois: null, preavisMois: '2', regimeConsommateur: false,
    });
    const contratId = (await reponseCreation.json()).id as string;
    expect((await lire(`/contrats-recurrents/${contratId}`)).tauxAugmentation).toBe(2.5);
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${contratId}`);
    await expect(page.getByRole('heading', { level: 1, name: libelle })).toBeVisible();
    expect(await enTete(page)).toEqual({
      Client: client.raisonSociale, Type: 'Abonnement', Statut: 'Actif', 'Date de début': '01-02-2099', 'Date de signature': '—',
      'Périodicité de facturation': 'Mensuelle', Terme: 'À échoir', Engagement: 'Sans engagement', 'Reconduction tacite': '—',
      'Durée de chaque reconduction': '—', 'Préavis de résiliation': '2 mois', 'Client consommateur ou non-professionnel': 'Non',
      'Remise pour paiement d’avance': '—', 'Augmentation annuelle': '2,5 %', 'Location de matériel en propre': 'Non',
      'Commercial (commissions)': 'Aucun',
    });

    // 3. Modification motivée depuis la fiche.
    const ecritures: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/api/contrats-recurrents')) ecritures.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    await page.getByRole('button', { name: 'Modifier l’augmentation annuelle', exact: true }).click();
    const edition = page.getByRole('form', { name: 'Modifier l’augmentation annuelle' });
    await expect(edition).toBeVisible();
    await expect(page.getByRole('button', { name: 'Modifier l’augmentation annuelle', exact: true }), 'bouton masqué pendant la saisie').toHaveCount(0);
    await expect(edition).toContainText('Taux en place : 2,5 %. 0 : aucune augmentation.');
    // Avertissement non bloquant (C7) : affiché avant l'envoi.
    await expect(edition).toContainText(RAPPEL);
    const champTaux = edition.getByRole('textbox', { name: 'Nouveau taux (%)' });
    await expect(champTaux).toHaveValue('2,5');
    // Sans motif : refus de l'écran, rien ne part.
    await champTaux.fill('3');
    await edition.getByRole('button', { name: 'Enregistrer le taux' }).click();
    await expect(edition.getByRole('alert')).toHaveText('Le motif doit compter de 3 à 500 caractères, sans retour à la ligne ni caractère de contrôle.');
    expect(ecritures, 'aucune écriture sans motif').toEqual([]);
    const motif = 'Hausse prévue au contrat signé, avenant du client';
    await edition.getByRole('textbox', { name: 'Motif (obligatoire)' }).fill(motif);
    const modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/taux-augmentation` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer le taux' }).click();
    const reponseModification = await modification;
    expect(reponseModification.status(), await reponseModification.text()).toBe(200);
    expect(reponseModification.request().postDataJSON()).toEqual({ tauxAugmentation: '3', motif });
    await expect(edition).toHaveCount(0);
    await expect.poll(async () => (await enTete(page))['Augmentation annuelle']).toBe('3 %');
    expect((await lire(`/contrats-recurrents/${contratId}`)).tauxAugmentation).toBe(3);
    // Taux inchangé : refusé par le serveur, refus affiché tel quel, rien d'écrit.
    await page.getByRole('button', { name: 'Modifier l’augmentation annuelle', exact: true }).click();
    await expect(edition.getByRole('textbox', { name: 'Nouveau taux (%)' })).toHaveValue('3');
    await edition.getByRole('textbox', { name: 'Motif (obligatoire)' }).fill('Nouvel envoi du même taux');
    const refus = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/taux-augmentation` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer le taux' }).click();
    expect((await refus).status()).toBe(409);
    await expect(edition.getByRole('alert')).toHaveText(REFUS_INCHANGE);
    await edition.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(edition).toHaveCount(0);
    expect(ecritures).toEqual([`PATCH /api/contrats-recurrents/${contratId}/taux-augmentation`, `PATCH /api/contrats-recurrents/${contratId}/taux-augmentation`]);
    expect((await lire(`/contrats-recurrents/${contratId}`)).tauxAugmentation).toBe(3);

    // Historique : la modification en français, avec son motif et son auteur ; le refus n'y figure pas.
    const historique = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
    const entrees = historique.locator('li');
    await expect(entrees).toHaveCount(2);
    expect(await entrees.evaluateAll((items) => items.map((li) => li.querySelector('span')?.textContent ?? ''))).toEqual(['Modification de l’augmentation annuelle', 'Création']);
    await expect(entrees.nth(0)).toContainText('Augmentation annuelle : 2,5 % → 3 %');
    await expect(entrees.nth(0)).toContainText(`Motif : ${motif}`);
    await expect(entrees.nth(0)).toContainText(new RegExp(` · \\d{2}-\\d{2}-\\d{4} \\d{2}:\\d{2} · ${assistante.name}`));
    const texteHistorique = (await historique.textContent()) ?? '';
    expect(texteHistorique).not.toMatch(/[{}]|\d{4}-\d{2}-\d{2}|tauxAugmentation|MODIFICATION_TAUX_AUGMENTATION|2\.5|null|Nouvel envoi/);

    // 4. Contrat de maintenance : ni ligne « Augmentation annuelle », ni bouton (le taux n'existe que pour un abonnement).
    const maintenance = await envoyer('post', '/contrats-recurrents', {
      clientId: client.id, type: 'MAINTENANCE', libelle: `Maintenance sans augmentation ${suffixe}`, dateDebut: '01-02-2099', periodiciteFacturationMois: '12',
      terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
    }) as { id: string; tauxAugmentation: unknown };
    expect(maintenance.tauxAugmentation).toBeNull();
    await page.goto(`/contrats-recurrents/${maintenance.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('button', { name: 'Modifier', exact: true }), 'actions du contrat actif affichées').toBeVisible();
    await expect(page.getByRole('button', { name: 'Modifier l’augmentation annuelle', exact: true })).toHaveCount(0);
    const enTeteMaintenance = await enTete(page);
    expect(enTeteMaintenance.Type).toBe('Maintenance');
    expect(Object.keys(enTeteMaintenance)).not.toContain('Augmentation annuelle');
    await expect(page.locator('main')).not.toContainText('Augmentation annuelle');

    // 5. Réglage remis à 0 : l'abonnement garde son taux (copié à sa création, modifié depuis sa fiche).
    await envoyer('put', '/parametres', { tauxAugmentationAbonnements: '0' });
    await page.goto(`/contrats-recurrents/${contratId}`, { waitUntil: 'networkidle' });
    await expect.poll(async () => (await enTete(page))['Augmentation annuelle']).toBe('3 %');
    expect((await lire(`/contrats-recurrents/${contratId}`)).tauxAugmentation).toBe(3);
  } finally {
    await envoyer('put', '/parametres', { tauxAugmentationAbonnements: '0' });
  }
});

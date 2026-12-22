import { createRequire } from 'node:module';
import { randomInt } from 'node:crypto';
import type { Locator, Page, Response } from '@playwright/test';
import { test, expect, choisirClient, creerClientAvecSiren } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-3a-1 : options du cycle de vie d'un contrat récurrent, à l'écran (cadrage K-3, issue #995). Décisions
// appliquées, mot pour mot (réponses de Nelson du 22-12-2026 aux cartes de K-3, consignées dans l'issue #995) :
//  - « Quel préavis de résiliation Iris doit-il proposer sur un contrat récurrent ? » : « Saisi sur chaque contrat » (aucune
//    valeur proposée ; un seul préavis pour le client et la société ; 0 : aucun préavis) ;
//  - « Quelles durées de reconduction tacite Iris doit-il accepter sur un contrat ? » : « De 12 à 60 mois » (mêmes bornes que
//    l'engagement) ;
//  - « Noter sur chaque contrat si le client relève du droit de la consommation ? » : « Oui, association proposée » (« Imposé
//    pour un particulier, proposé pour une association, au choix pour une autre personne morale. ») ;
//  - réponse de Nelson du 28-11-2026 à la question 12, « A » : options modifiables avec un motif tant qu'aucune facture n'est
//    émise ;
//  - avis de l'expert-comptable du 22-12-2026 sur K-3 (choix par défaut, à confirmer) : au-delà de 12 mois de reconduction pour
//    un consommateur ou un non-professionnel, un avertissement s'affiche, sans refus.
//
// Parcours critique (droit de la consommation et options d'un contrat qui fonde la facturation), dans Chromium, par une
// assistante technique (compte admis au registre), chaque écriture relue par l'API :
//  1. création : sans client, le régime est à choisir ; une entreprise le laisse à choisir (formulaire bloqué par le navigateur
//     tant qu'il manque, comme le préavis, sans requête) ; une association le propose à « Oui », modifiable ; un particulier
//     l'impose à « Oui » (liste verrouillée, « Non » désactivé) ; l'avertissement suit le régime « Oui » et une durée de
//     reconduction de plus de 12 mois, sans bloquer la création ; le corps envoyé et la fiche portent les trois options ; une
//     association passée à « Non », sans engagement et sans préavis, se crée telle quelle ;
//  2. modification : le préavis d'un contrat passe de 2 mois à « Aucun préavis » avec un motif (refusé à l'écran sans motif,
//     sans requête) ; seul le préavis part ; la fiche, le journal relu par l'API et l'historique le disent en français ; un
//     contrat d'avant le lot (options vides, écrites en base) affiche « Non renseigné », et ses trois options se renseignent par
//     une modification motivée.
// Données propres au fichier (clients, comptes et contrats créés ici) : aucun autre parcours n'en dépend, ni lui d'un autre.

type ResultatSql = { rowCount: number | null; rows: Record<string, unknown>[] };
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<ResultatSql>; end(): Promise<void> };
// Pilote PostgreSQL du serveur (comme contrats-recurrents-augmentation-pose.spec.ts) : le client n'en dépend pas.
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };

const AIDE_PREAVIS = 'Un seul préavis pour le client et la société ; 0 : aucun préavis.';
const AIDE_PARTICULIER = 'Imposé pour un client particulier.';
const AIDE_ASSOCIATION = 'Proposé pour une association : modifiable.';
const AVERTISSEMENT = 'Pour un consommateur ou un non-professionnel, une reconduction de plus de 12 mois peut être jugée abusive : faites vérifier cette durée par un juriste.';
const OPTIONS_LUES = ['Engagement', 'Reconduction tacite', 'Durée de chaque reconduction', 'Préavis de résiliation', 'Client consommateur ou non-professionnel'];

const liste = (portee: Page | Locator, nom: string) => portee.getByRole('combobox', { name: nom, exact: true });
const zone = (portee: Page | Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
// Champs dont le libellé porte aussi une aide (toujours pour le préavis ; pour un particulier ou une association, pour le
// régime) ou un avertissement : désignés par le début de leur libellé.
const champPreavis = (portee: Locator) => portee.getByRole('textbox', { name: /^Préavis de résiliation \(mois\)/ });
const regime = (portee: Locator) => portee.getByRole('combobox', { name: /^Client consommateur ou non-professionnel/ });
// La durée de reconduction porte l'avertissement dans son libellé quand il s'affiche.
const champDuree = (portee: Locator) => portee.getByRole('textbox', { name: /^Durée de chaque reconduction \(mois\)/ });
const options = (champ: Locator) => champ.locator('option').evaluateAll((l) => l.map((o) => [(o.textContent || '').trim(), (o as HTMLOptionElement).disabled]));
const manque = (champ: Locator) => champ.evaluate((e) => (e as HTMLInputElement).validity.valueMissing);
// Fiche : les options du cycle de vie et leurs voisines, dans l'ordre affiché.
const optionsFiche = async (page: Page) => (await page.locator('main dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? ''])))
  .filter(([terme]) => OPTIONS_LUES.includes(terme));
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });

test.describe('contrats récurrents : options du cycle de vie (lot K-3a-1)', () => {
  test('création : régime à choisir pour une entreprise (formulaire bloqué sans lui ni préavis), proposé « Oui » et modifiable pour une association, imposé « Oui » pour un particulier ; avertissement au-delà de 12 mois de reconduction pour un consommateur, sans refus ; corps envoyé, fiche et API portent les trois options', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async <T = Record<string, unknown>>(path: string, data: object, attendu = 201) => {
      const reponse = await request.post(`${api}${path}`, { headers, data });
      expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(attendu);
      return reponse.json() as Promise<T>;
    };
    const lire = async (path: string) => {
      const reponse = await request.get(`${api}${path}`, { headers });
      expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
      return reponse.json();
    };
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const entreprise = await creerClient(`K3A1 entreprise ${suffixe}`, false);
    const association = await creerClientAvecSiren(request, headers, { raisonSociale: `E2E K3A1 association ${suffixe}`, typeClient: 'ASSOCIATION' });
    const particulier = await envoyer<{ id: string; raisonSociale: string }>('/clients', { raisonSociale: `E2E K3A1 Camille Particulier ${suffixe}`, typeClient: 'PARTICULIER' });
    const assistante = await envoyer<{ id: string; name: string }>('/users', { email: `k3a1.at.${suffixe}@iris.test`, name: `Assistante technique K3A1 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });

    const page = await connexion(assistante);
    const creations: Response[] = [];
    page.on('response', (r) => { if (r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/contrats-recurrents') creations.push(r); });
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Nouveau contrat récurrent' }).click();
    const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouveau contrat récurrent' }) });
    await expect(formulaire).toBeVisible();
    // Choix d'un client par la recherche, puis attente de la lecture de son type, qui fixe le régime proposé.
    const choisir = async (client: { id: string; raisonSociale: string }) => {
      const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/clients/${client.id}` && r.request().method() === 'GET');
      await choisirClient(page, client);
      expect((await lecture).status()).toBe(200);
    };

    // 1. Sans client : préavis vide avec son aide, régime à choisir (aucune valeur proposée), aucune aide du régime.
    await expect(champPreavis(formulaire)).toHaveValue('');
    await expect(formulaire.getByText(AIDE_PREAVIS, { exact: true })).toBeVisible();
    await expect(regime(formulaire)).toHaveValue('');
    await expect(regime(formulaire)).toBeEnabled();
    expect(await options(regime(formulaire))).toEqual([['Choisir…', false], ['Oui', false], ['Non', false]]);
    for (const aide of [AIDE_PARTICULIER, AIDE_ASSOCIATION]) await expect(formulaire.getByText(aide, { exact: true })).toHaveCount(0);

    // Contrat de maintenance annuel échu, engagé 24 mois, reconduction tacite de 36 mois.
    const libelle = `Maintenance K3A1 ${suffixe}`;
    await liste(formulaire, 'Type').selectOption({ label: 'Maintenance' });
    await zone(formulaire, 'Date de début (JJ-MM-AAAA)').first().fill('01-03-2099');
    await zone(formulaire, 'Libellé').fill(libelle);
    await liste(formulaire, 'Périodicité de facturation').selectOption({ label: 'Annuelle' });
    await liste(formulaire, 'Terme').selectOption({ label: 'Échu' });
    await expect(champDuree(formulaire)).toHaveCount(0);
    await liste(formulaire, 'Engagement').selectOption({ label: 'Avec engagement' });
    await zone(formulaire, 'Durée d’engagement (mois)').fill('24');
    await expect(champDuree(formulaire), 'pas de durée de reconduction avant la reconduction tacite').toHaveCount(0);
    await liste(formulaire, 'Reconduction tacite').selectOption({ label: 'Non' });
    await expect(champDuree(formulaire), 'pas de durée sans reconduction tacite').toHaveCount(0);
    await liste(formulaire, 'Reconduction tacite').selectOption({ label: 'Oui' });
    await expect(champDuree(formulaire), 'aucune durée proposée').toHaveValue('');
    await champDuree(formulaire).fill('36');

    // 2. Entreprise : régime à choisir, sans aide ; sans lui ni préavis, le navigateur bloque l'envoi (aucune requête).
    await choisir(entreprise);
    await expect(regime(formulaire)).toHaveValue('');
    await expect(regime(formulaire)).toBeEnabled();
    expect(await options(regime(formulaire))).toEqual([['Choisir…', false], ['Oui', false], ['Non', false]]);
    for (const aide of [AIDE_PARTICULIER, AIDE_ASSOCIATION]) await expect(formulaire.getByText(aide, { exact: true })).toHaveCount(0);
    await formulaire.getByRole('button', { name: 'Créer le contrat' }).click();
    expect(await manque(champPreavis(formulaire)), 'préavis exigé').toBe(true);
    expect(await manque(regime(formulaire)), 'régime exigé').toBe(true);
    // Préavis décimal : refusé par le motif de saisie (mois entiers) ; puis 3 mois, le régime manquant toujours.
    await champPreavis(formulaire).fill('1,5');
    await formulaire.getByRole('button', { name: 'Créer le contrat' }).click();
    expect(await champPreavis(formulaire).evaluate((e) => (e as HTMLInputElement).validity.patternMismatch), 'préavis en mois entiers').toBe(true);
    await champPreavis(formulaire).fill('3');
    await formulaire.getByRole('button', { name: 'Créer le contrat' }).click();
    expect(await manque(regime(formulaire)), 'régime toujours exigé').toBe(true);
    // Avertissement : régime « Oui » et 36 mois ; il disparaît avec « Non ».
    await expect(formulaire.getByText(AVERTISSEMENT, { exact: true })).toHaveCount(0);
    await regime(formulaire).selectOption({ label: 'Oui' });
    await expect(formulaire.getByText(AVERTISSEMENT, { exact: true }), 'entreprise non professionnelle, 36 mois').toBeVisible();
    await regime(formulaire).selectOption({ label: 'Non' });
    await expect(formulaire.getByText(AVERTISSEMENT, { exact: true })).toHaveCount(0);
    expect(creations, 'aucune création envoyée tant que le formulaire est incomplet').toHaveLength(0);

    // 3. Association : « Oui » proposé (le « Non » choisi pour l'entreprise est remplacé), modifiable, avec son aide.
    await choisir(association);
    await expect(regime(formulaire)).toHaveValue('OUI');
    await expect(regime(formulaire)).toBeEnabled();
    expect(await options(regime(formulaire))).toEqual([['Choisir…', false], ['Oui', false], ['Non', false]]);
    await expect(formulaire.getByText(AIDE_ASSOCIATION, { exact: true })).toBeVisible();
    await expect(formulaire.getByText(AIDE_PARTICULIER, { exact: true })).toHaveCount(0);
    await expect(formulaire.getByText(AVERTISSEMENT, { exact: true }), 'association à « Oui », 36 mois').toBeVisible();
    await regime(formulaire).selectOption({ label: 'Non' });
    await expect(regime(formulaire)).toHaveValue('NON');
    await expect(formulaire.getByText(AVERTISSEMENT, { exact: true })).toHaveCount(0);

    // 4. Particulier : « Oui » imposé (le « Non » de l'association est remplacé), liste verrouillée, « Non » désactivé.
    await choisir(particulier);
    await expect(regime(formulaire)).toHaveValue('OUI');
    await expect(regime(formulaire)).toBeDisabled();
    expect(await options(regime(formulaire))).toEqual([['Choisir…', false], ['Oui', false], ['Non', true]]);
    await expect(formulaire.getByText(AIDE_PARTICULIER, { exact: true })).toBeVisible();
    await expect(formulaire.getByText(AIDE_ASSOCIATION, { exact: true })).toHaveCount(0);
    // Avertissement au-delà de 12 mois seulement : 36 et 13 l'affichent, 12 non.
    await expect(formulaire.getByText(AVERTISSEMENT, { exact: true }), '36 mois').toBeVisible();
    await champDuree(formulaire).fill('12');
    await expect(formulaire.getByText(AVERTISSEMENT, { exact: true }), '12 mois : pas d’avertissement').toHaveCount(0);
    await champDuree(formulaire).fill('13');
    await expect(formulaire.getByText(AVERTISSEMENT, { exact: true }), '13 mois').toBeVisible();

    // 5. L'avertissement ne bloque pas : création acceptée, corps tel que saisi, régime « Oui » envoyé.
    const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Créer le contrat' }).click();
    const reponse = await creation;
    expect(reponse.status(), await reponse.text()).toBe(201);
    expect(reponse.request().postDataJSON()).toEqual({
      clientId: particulier.id, type: 'MAINTENANCE', libelle, dateDebut: '01-03-2099', periodiciteFacturationMois: '12', terme: 'ECHU', tauxRemise: null,
      dureeEngagementMois: '24', reconductionTacite: true, dureeReconductionMois: '13', preavisMois: '3', regimeConsommateur: true,
    });
    expect(creations).toHaveLength(1);
    const contratId = (await reponse.json()).id as string;
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${contratId}`);
    await expect(page.getByRole('heading', { level: 1, name: libelle })).toBeVisible();
    // Fiche : les trois options, après la reconduction tacite, en français.
    expect(await optionsFiche(page)).toEqual([
      ['Engagement', '24 mois'], ['Reconduction tacite', 'Oui'], ['Durée de chaque reconduction', '13 mois'],
      ['Préavis de résiliation', '3 mois'], ['Client consommateur ou non-professionnel', 'Oui'],
    ]);
    expect(await lire(`/contrats-recurrents/${contratId}`)).toMatchObject({ clientId: particulier.id, dureeEngagementMois: 24, reconductionTacite: true, dureeReconductionMois: 13, preavisMois: 3, regimeConsommateur: true });
    const [entreeCreation] = await lire(`/contrats-recurrents/${contratId}/journal-saisies`) as { action: string; auteurId: string; apres: Record<string, unknown> }[];
    expect([entreeCreation.action, entreeCreation.auteurId]).toEqual(['CREATION', assistante.id]);
    expect(entreeCreation.apres).toMatchObject({ dureeReconductionMois: 13, preavisMois: 3, regimeConsommateur: true });
    await expect(historique(page).locator('li')).toHaveCount(1);
    await expect(historique(page).locator('li').first()).toContainText(`Contrat « ${libelle} » créé, sans ligne.`);

    // 6. Association passée à « Non », sans engagement, sans préavis : admis tel quel ; pas de durée de reconduction.
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Nouveau contrat récurrent' }).click();
    await expect(formulaire).toBeVisible();
    const libelleAssociation = `Maintenance association K3A1 ${suffixe}`;
    await choisir(association);
    await expect(regime(formulaire)).toHaveValue('OUI');
    await liste(formulaire, 'Type').selectOption({ label: 'Maintenance' });
    await zone(formulaire, 'Date de début (JJ-MM-AAAA)').first().fill('01-03-2099');
    await zone(formulaire, 'Libellé').fill(libelleAssociation);
    await liste(formulaire, 'Périodicité de facturation').selectOption({ label: 'Annuelle' });
    await liste(formulaire, 'Terme').selectOption({ label: 'Échu' });
    await liste(formulaire, 'Engagement').selectOption({ label: 'Sans engagement' });
    await expect(champDuree(formulaire)).toHaveCount(0);
    await champPreavis(formulaire).fill('0');
    await regime(formulaire).selectOption({ label: 'Non' });
    const creationAssociation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Créer le contrat' }).click();
    const reponseAssociation = await creationAssociation;
    expect(reponseAssociation.status(), await reponseAssociation.text()).toBe(201);
    expect(reponseAssociation.request().postDataJSON()).toEqual({
      clientId: association.id, type: 'MAINTENANCE', libelle: libelleAssociation, dateDebut: '01-03-2099', periodiciteFacturationMois: '12', terme: 'ECHU', tauxRemise: null,
      dureeEngagementMois: null, preavisMois: '0', regimeConsommateur: false,
    });
    const associationId = (await reponseAssociation.json()).id as string;
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${associationId}`);
    await expect(page.getByRole('heading', { level: 1, name: libelleAssociation })).toBeVisible();
    expect(await optionsFiche(page)).toEqual([
      ['Engagement', 'Sans engagement'], ['Reconduction tacite', '—'], ['Durée de chaque reconduction', '—'],
      ['Préavis de résiliation', 'Aucun préavis'], ['Client consommateur ou non-professionnel', 'Non'],
    ]);
    expect(await lire(`/contrats-recurrents/${associationId}`)).toMatchObject({ clientId: association.id, dureeEngagementMois: null, reconductionTacite: null, dureeReconductionMois: null, preavisMois: 0, regimeConsommateur: false });
    expect(creations).toHaveLength(2);
  });

  test('modification : préavis de 2 mois passé à « Aucun préavis » avec un motif (refusé à l’écran sans motif, sans requête), seul champ envoyé, relu sur la fiche, dans le journal et l’historique ; un contrat d’avant le lot affiche « Non renseigné » (« Non renseignée » pour la durée) et ses trois options se renseignent par une modification motivée', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async <T = Record<string, unknown>>(path: string, data: object) => {
      const reponse = await request.post(`${api}${path}`, { headers, data });
      expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(201);
      return reponse.json() as Promise<T>;
    };
    const lire = async (path: string) => {
      const reponse = await request.get(`${api}${path}`, { headers });
      expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
      return reponse.json();
    };
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`K3A1 modification ${suffixe}`, false);
    const assistante = await envoyer<{ id: string; name: string }>('/users', { email: `k3a1.at.modif.${suffixe}@iris.test`, name: `Assistante technique K3A1 modification ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
    const maintenance = (libelle: string) => envoyer<{ id: string; updatedAt: string }>('/contrats-recurrents', {
      clientId: client.id, type: 'MAINTENANCE', libelle, dateDebut: '01-03-2099', periodiciteFacturationMois: 12, terme: 'ECHU',
      dureeEngagementMois: 24, reconductionTacite: true, dureeReconductionMois: 24, preavisMois: 2, regimeConsommateur: false,
    });
    const libelle = `Maintenance préavis K3A1 ${suffixe}`;
    const contrat = await maintenance(libelle);

    const page = await connexion(assistante);
    const modifications: string[] = [];
    page.on('request', (r) => { if (r.method() === 'PATCH' && r.url().includes('/api/contrats-recurrents/')) modifications.push(r.postData() ?? ''); });
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: libelle })).toBeVisible();
    expect(await optionsFiche(page)).toEqual([
      ['Engagement', '24 mois'], ['Reconduction tacite', 'Oui'], ['Durée de chaque reconduction', '24 mois'],
      ['Préavis de résiliation', '2 mois'], ['Client consommateur ou non-professionnel', 'Non'],
    ]);

    // 1. L'éditeur reprend les options du contrat ; le préavis passe à 0 ; sans motif, l'écran refuse, sans requête.
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
    await expect(edition).toBeVisible();
    await expect(champDuree(edition)).toHaveValue('24');
    await expect(champPreavis(edition)).toHaveValue('2');
    await expect(regime(edition)).toHaveValue('NON');
    await expect(regime(edition)).toBeEnabled();
    await champPreavis(edition).fill('0');
    await edition.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    await expect(edition.getByRole('alert')).toContainText('Le motif doit compter de 3 à 500 caractères');
    expect(modifications, 'aucune modification envoyée sans motif').toEqual([]);
    expect((await lire(`/contrats-recurrents/${contrat.id}`)).preavisMois).toBe(2);

    // 2. Avec le motif : seul le préavis part, avec la version lue.
    const motif = 'Préavis supprimé à la demande du client';
    await zone(edition, 'Motif (obligatoire)').fill(motif);
    const modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    const reponse = await modification;
    expect(reponse.status(), await reponse.text()).toBe(200);
    expect(reponse.request().postDataJSON()).toEqual({ preavisMois: '0', motif, expectedUpdatedAt: contrat.updatedAt });
    await expect(edition).toHaveCount(0);
    await expect.poll(async () => Object.fromEntries(await optionsFiche(page))['Préavis de résiliation']).toBe('Aucun préavis');
    expect(await optionsFiche(page)).toEqual([
      ['Engagement', '24 mois'], ['Reconduction tacite', 'Oui'], ['Durée de chaque reconduction', '24 mois'],
      ['Préavis de résiliation', 'Aucun préavis'], ['Client consommateur ou non-professionnel', 'Non'],
    ]);
    expect(await lire(`/contrats-recurrents/${contrat.id}`)).toMatchObject({ preavisMois: 0, dureeReconductionMois: 24, regimeConsommateur: false });
    // Journal relu par l'API : une entrée MODIFICATION de l'assistante, avant 2, après 0, avec le motif.
    const [entree] = await lire(`/contrats-recurrents/${contrat.id}/journal-saisies`) as { action: string; auteurId: string; motif: string; avant: Record<string, unknown>; apres: Record<string, unknown> }[];
    expect([entree.action, entree.auteurId, entree.motif, entree.avant.preavisMois, entree.apres.preavisMois]).toEqual(['MODIFICATION', assistante.id, motif, 2, 0]);
    // Historique : en français, du plus récent au plus ancien, auteur et date JJ-MM-AAAA HH:MM, ni « { » ni date ISO ni clé.
    const entrees = historique(page).locator('li');
    await expect(entrees).toHaveCount(2);
    await expect(entrees.first()).toContainText('Modification');
    await expect(entrees.first()).toContainText('Préavis de résiliation : 2 mois → Aucun préavis');
    await expect(entrees.first()).toContainText(`Motif : ${motif}`);
    await expect(entrees.first()).toContainText(new RegExp(` · \\d{2}-\\d{2}-\\d{4} \\d{2}:\\d{2} · ${assistante.name}`));
    const texteHistorique = (await historique(page).textContent()) ?? '';
    expect(texteHistorique).not.toMatch(/[{}]|\d{4}-\d{2}-\d{2}|T\d{2}:\d{2}|preavisMois|null/);

    // 3. Contrat d'avant le lot : ses trois options vidées en base, comme les contrats créés avant la migration.
    const libelleAncien = `Maintenance d’avant le lot K3A1 ${suffixe}`;
    const ancien = await maintenance(libelleAncien);
    expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
    const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
    await pg.connect();
    try {
      const vide = await pg.query('UPDATE "ContratRecurrent" SET "preavisMois" = NULL, "dureeReconductionMois" = NULL, "regimeConsommateur" = NULL WHERE "id" = $1', [ancien.id]);
      expect(vide.rowCount).toBe(1);
    } finally {
      await pg.end();
    }
    const versionAncienne = (await lire(`/contrats-recurrents/${ancien.id}`)).updatedAt as string;
    await page.goto(`/contrats-recurrents/${ancien.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: libelleAncien })).toBeVisible();
    expect(await optionsFiche(page)).toEqual([
      ['Engagement', '24 mois'], ['Reconduction tacite', 'Oui'], ['Durée de chaque reconduction', 'Non renseignée'],
      ['Préavis de résiliation', 'Non renseigné'], ['Client consommateur ou non-professionnel', 'Non renseigné'],
    ]);
    // L'éditeur les montre vides (aucune valeur proposée) ; les trois renseignées partent ensemble, avec le motif.
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    await expect(edition).toBeVisible();
    await expect(champPreavis(edition)).toHaveValue('');
    await expect(regime(edition)).toHaveValue('');
    await expect(champDuree(edition)).toHaveValue('');
    await champDuree(edition).fill('24');
    await champPreavis(edition).fill('1');
    await regime(edition).selectOption({ label: 'Non' });
    await zone(edition, 'Motif (obligatoire)').fill('Options du contrat renseignées');
    const renseignement = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${ancien.id}` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    const reponseAncien = await renseignement;
    expect(reponseAncien.status(), await reponseAncien.text()).toBe(200);
    expect(reponseAncien.request().postDataJSON()).toEqual({
      dureeReconductionMois: '24', preavisMois: '1', regimeConsommateur: false, motif: 'Options du contrat renseignées', expectedUpdatedAt: versionAncienne,
    });
    await expect(edition).toHaveCount(0);
    await expect.poll(async () => Object.fromEntries(await optionsFiche(page))['Préavis de résiliation']).toBe('1 mois');
    expect(await optionsFiche(page)).toEqual([
      ['Engagement', '24 mois'], ['Reconduction tacite', 'Oui'], ['Durée de chaque reconduction', '24 mois'],
      ['Préavis de résiliation', '1 mois'], ['Client consommateur ou non-professionnel', 'Non'],
    ]);
    expect(await lire(`/contrats-recurrents/${ancien.id}`)).toMatchObject({ preavisMois: 1, regimeConsommateur: false, dureeReconductionMois: 24 });
    await expect(historique(page).locator('li').first()).toContainText('Durée de chaque reconduction : — → 24 mois');
    await expect(historique(page).locator('li').first()).toContainText('Préavis de résiliation : — → 1 mois');
    await expect(historique(page).locator('li').first()).toContainText('Client consommateur ou non-professionnel : — → Non');
  });
});

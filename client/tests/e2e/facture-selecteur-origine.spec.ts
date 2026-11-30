import type { Page } from '@playwright/test';
import { test, expect, choisirClient, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Factures : messages et traçabilité » (#521 N5 ; cadrage du 30-11-2026, périmètre 6, et amendement N4 de son contrôle de
// cohérence de mode 1) : dans le formulaire « Nouveau brouillon », changer d'origine ou de client vide l'intervention et le
// rattachement choisis dans le gestionnaire même, avant le rendu suivant. Avant le lot, deux effets les vidaient après ce rendu :
// le repère « déjà facturée » (GET /api/factures/deja-facturee, AT-4) partait alors avec l'identifiant d'une autre origine
// (« origine=CONTRAT&id=<affaire> », 404 « Origine introuvable. »), et l'avertissement d'une affaire déjà facturée restait affiché
// sous l'origine suivante le temps d'un rendu.
//
// Parcours dans Chromium, par l'administration, client A puis client B :
//  1. affaire A (déjà facturée) : le repère part pour elle et l'avertissement s'affiche ;
//  2. origine changée directement en « Contrat de maintenance » : sélection vide, avertissement retiré, aucune requête du repère
//     avec l'affaire comme contrat ; contrat A choisi : le repère part pour lui ;
//  3. retour direct à « Chantier / affaire » depuis le contrat choisi : aucune requête avec le contrat comme affaire ;
//  4. intervention A, puis client B choisi par la recherche : sélection vide ; affaire B ;
//  5. client A choisi de nouveau, affaire A, puis client B choisi directement dans la liste des clients (sans recherche) :
//     sélection vide, avertissement de l'affaire A retiré ; affaire B ;
//  6. brouillon créé pour le client B et l'affaire B, sans rattachement d'une autre origine ni d'un autre client.
// Toutes les requêtes du repère, relevées dans l'ordre, sont exactement celles des choix de l'utilisateur, chacune avec un
// identifiant de son origine (200, jamais 404). Les requêtes consécutives identiques sont fusionnées : le mode strict de React
// (serveur de développement) joue deux fois l'effet d'un repère monté. Lecture écartée : une requête avec l'identifiant d'une
// autre origine (état d'avant le lot). Le changement de client, lui, ne relançait pas de requête avant le lot (le repère gardait
// ses propriétés) : ses étapes prouvent la sélection vidée et l'avertissement retiré, et gardent l'absence de requête.
const TEXTE_AFFAIRE = 'Cette affaire a déjà une facture non annulée : vérifiez avant d’en créer une autre.';
const CHAMPS = { CHANTIER: 'chantierId', INTERVENTION: 'interventionId', CONTRAT: 'contratMaintenanceId' } as const;
type Origine = keyof typeof CHAMPS;

test('sélecteur du brouillon : changer d’origine ou de client vide le rattachement choisi, retire l’avertissement « déjà facturée » et ne demande jamais le repère avec l’identifiant d’une autre origine ou d’un autre client', async ({ page, allerSurPageAdmin, request, session, creerClient }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async <T>(path: string, data: object = {}) => {
    const reponse = await request.post(`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  // Le suffixe commun permet de lister les deux clients par une seule recherche (étape 5).
  const clientA = await creerClient(`sélecteur ${suffixe} A`);
  const clientB = await creerClient(`sélecteur ${suffixe} B`);
  const affaire = async (client: { id: string }, objet: string) => {
    const devis = await envoyer<{ id: string }>('/devis', { clientId: client.id, objet: `${objet} ${suffixe}`, lignes: [{ designation: 'Pose', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });
    await envoyer(`/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
    return envoyer<{ id: string }>(`/devis/${devis.id}/convertir`, { cible: 'CHANTIER' });
  };
  const affaireA = await affaire(clientA, 'Affaire A déjà facturée');
  const brouillonA = await envoyer<{ id: string }>('/factures', { clientId: clientA.id, origine: 'CHANTIER', chantierId: affaireA.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes: [{ designation: `Situation A ${suffixe}`, quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });
  await envoyer(`/factures/${brouillonA.id}/emettre`);
  const contratA = await envoyer<{ id: string }>('/contrats-maintenance', { clientId: clientA.id, titre: `Contrat A ${suffixe}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2026' });
  const interventionA = await envoyer<{ id: string }>('/interventions', { clientId: clientA.id, titre: `Intervention A ${suffixe}` });
  const affaireB = await affaire(clientB, 'Affaire B');

  // Requêtes et réponses du repère, relevées dès avant la navigation.
  const requetes: string[] = [];
  const reponses: string[] = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname === '/api/factures/deja-facturee') requetes.push(`${url.searchParams.get('origine')} ${url.searchParams.get('id')}`);
  });
  page.on('response', (r) => {
    const url = new URL(r.url());
    if (url.pathname === '/api/factures/deja-facturee') reponses.push(`${r.status()} ${url.searchParams.get('origine')} ${url.searchParams.get('id')}`);
  });
  const erreursPage: string[] = [];
  page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

  await allerSurPageAdmin('/factures');
  const origine = page.locator('select[name="origine"]');
  const clientChoisi = page.locator('select[name="clientId"]');
  const rattachement = (o: Origine) => page.locator(`select[name="${CHAMPS[o]}"]`);
  const repere = page.getByRole('status', { name: 'Origine déjà facturée' });
  // Choisit un rattachement et attend la réponse du repère pour lui.
  const choisir = async (pageCourante: Page, o: Origine, id: string) => {
    await expect(rattachement(o).locator(`option[value="${id}"]`)).toHaveCount(1);
    const reponse = pageCourante.waitForResponse((r) => {
      const url = new URL(r.url());
      return url.pathname === '/api/factures/deja-facturee' && url.searchParams.get('origine') === o && url.searchParams.get('id') === id;
    });
    await rattachement(o).selectOption(id);
    expect((await reponse).status(), `repère ${o} ${id}`).toBe(200);
  };
  // Après un changement : la sélection du rattachement de l'origine courante est vide, l'avertissement retiré.
  const selectionVide = async (o: Origine) => {
    await expect(rattachement(o)).toHaveValue('');
    await expect(repere).toHaveCount(0);
  };

  await page.getByRole('button', { name: /Nouvelle facture/ }).click();
  await expect(page.getByRole('heading', { name: 'Nouveau brouillon' })).toBeVisible();
  await choisirClient(page, clientA);

  // 1. Affaire A, déjà facturée.
  await origine.selectOption('CHANTIER');
  await choisir(page, 'CHANTIER', affaireA.id);
  await expect(repere).toHaveText(TEXTE_AFFAIRE);

  // 2. Origine changée directement en contrat.
  await origine.selectOption('CONTRAT');
  await selectionVide('CONTRAT');
  await choisir(page, 'CONTRAT', contratA.id);
  await expect(repere).toHaveCount(0);

  // 3. Retour direct à l'affaire, le contrat choisi.
  await origine.selectOption('CHANTIER');
  await selectionVide('CHANTIER');
  await choisir(page, 'CHANTIER', affaireA.id);
  await expect(repere).toHaveText(TEXTE_AFFAIRE);

  // 4. Intervention A, puis client B par la recherche.
  await origine.selectOption('INTERVENTION');
  await selectionVide('INTERVENTION');
  await choisir(page, 'INTERVENTION', interventionA.id);
  await choisirClient(page, clientB);
  await selectionVide('INTERVENTION');
  await expect(rattachement('INTERVENTION').locator(`option[value="${interventionA.id}"]`)).toHaveCount(0);
  await origine.selectOption('CHANTIER');
  await selectionVide('CHANTIER');
  await choisir(page, 'CHANTIER', affaireB.id);
  await expect(repere).toHaveCount(0);

  // 5. Une recherche qui liste les deux clients ; client A, affaire A ; puis client B choisi directement dans la liste.
  await page.getByRole('searchbox', { name: 'Rechercher un client' }).fill(`sélecteur ${suffixe}`);
  await expect(clientChoisi.locator(`option[value="${clientA.id}"]`)).toHaveCount(1);
  await expect(clientChoisi.locator(`option[value="${clientB.id}"]`)).toHaveCount(1);
  await expect(clientChoisi).toBeEnabled();
  await clientChoisi.selectOption(clientA.id);
  await selectionVide('CHANTIER');
  await choisir(page, 'CHANTIER', affaireA.id);
  await expect(repere).toHaveText(TEXTE_AFFAIRE);
  await clientChoisi.selectOption(clientB.id);
  await expect(clientChoisi).toHaveValue(clientB.id);
  await selectionVide('CHANTIER');
  await expect(rattachement('CHANTIER').locator(`option[value="${affaireA.id}"]`)).toHaveCount(0);
  await choisir(page, 'CHANTIER', affaireB.id);
  await expect(repere).toHaveCount(0);

  // 6. Brouillon du client B, rattaché à l'affaire B seule.
  await page.getByRole('textbox', { name: 'Désignation ligne 1' }).fill('Situation B');
  await page.getByRole('textbox', { name: 'Prix unitaire HT ligne 1' }).fill('150');
  const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/factures' && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
  const reponseCreation = await creation;
  expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
  const corps = reponseCreation.request().postDataJSON() as Record<string, unknown>;
  expect(corps).toMatchObject({ clientId: clientB.id, origine: 'CHANTIER', chantierId: affaireB.id });
  expect(corps).not.toHaveProperty('interventionId');
  expect(corps).not.toHaveProperty('contratMaintenanceId');
  await expect(page.getByText(/Brouillon créé/)).toBeVisible();

  // Requêtes du repère : exactement celles des choix, dans l'ordre, chacune avec un identifiant de son origine.
  const fusionner = (liste: string[]) => liste.filter((entree, rang) => rang === 0 || entree !== liste[rang - 1]);
  expect(fusionner(requetes)).toEqual([
    `CHANTIER ${affaireA.id}`,
    `CONTRAT ${contratA.id}`,
    `CHANTIER ${affaireA.id}`,
    `INTERVENTION ${interventionA.id}`,
    `CHANTIER ${affaireB.id}`,
    `CHANTIER ${affaireA.id}`,
    `CHANTIER ${affaireB.id}`,
  ]);
  expect(reponses.filter((r) => !r.startsWith('200 ')), 'aucun repère refusé (404 « Origine introuvable. »)').toEqual([]);
  expect(erreursPage, 'aucune erreur de la page').toEqual([]);
});

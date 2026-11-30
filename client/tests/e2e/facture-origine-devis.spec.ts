import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

type Devis = { id: string; numero: string; objet: string };
type Contrat = { id: string; titre: string };
type Intervention = { id: string; reference: string; titre: string; chantierId: string | null };

// Lot « Factures : messages et traçabilité » (#452 ; cadrage du 30-11-2026, périmètre 5, et amendements N5, N6 et N8 de son
// contrôle de cohérence de mode 1 ; choix par défaut, à confirmer) : le panneau « Origine de la facture » de l'écran Factures.
//  - Un contrat se désigne comme dans le sélecteur de rattachement (#450) : « <titre> — <site> — début le <JJ-MM-AAAA> », le site
//    omis en son absence (état d'avant : « Contrat : <titre> » seul).
//  - Le devis d'origine d'un contrat ou d'une intervention sans affaire, issus d'un devis, est affiché (état d'avant : « Aucun
//    devis lié. », la traçabilité ne lisant les conversions qu'avec une affaire).
//  - « Interventions liées à l’affaire » ne s'affiche qu'avec une affaire (état d'avant : affiché aussi sans affaire).
//  - Plusieurs devis pour une même origine : « Plusieurs devis correspondent à cette origine ; aucun lien de devis fiable ne peut
//    être affiché. » (état d'avant : « … à cette affaire … », faux pour un contrat).
// Le navigateur est à Gambier (UTC−9) : une date de début, stockée à minuit UTC, rendue au fuseau du navigateur afficherait la
// veille (« 14-03-2026 »). Les dates de début sont fixes, leur jour et leur mois diffèrent : une date au format MM-JJ-AAAA ou ISO
// s'en distingue. Aucun montant n'est en jeu : la ligne n'est que celle qu'exige un brouillon.
test.describe('navigateur à Gambier : panneau « Origine de la facture » d’une facture de contrat ou d’intervention issus d’un devis', () => {
  test.use({ timezoneId: 'Pacific/Gambier' });

  const preparer = (request: APIRequestContext, token: string) => {
    const headers = { Authorization: `Bearer ${token}` };
    return async <T>(methode: 'get' | 'post', path: string, data?: object) => {
      const response = await request[methode](`${api}${path}`, { headers, data });
      expect(response.ok(), `${methode.toUpperCase()} ${path} : ${response.status()} ${await response.text()}`).toBeTruthy();
      return response.json() as Promise<T>;
    };
  };

  // Ligne de la facture du client, cherchée de page en page depuis la première (liste triée par date d'émission décroissante),
  // puis ouverture de son panneau.
  const ouvrirOrigine = async (page: Page, raisonSociale: string) => {
    const ligne = page.locator('tbody tr', { hasText: raisonSociale });
    await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
    const precedente = page.getByRole('button', { name: 'Page précédente' });
    while (await precedente.isEnabled()) {
      await precedente.click();
      await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
    }
    while (!(await ligne.count())) {
      const suivante = page.getByRole('button', { name: 'Page suivante' });
      expect(await suivante.isEnabled(), `facture de ${raisonSociale} absente de la pagination`).toBeTruthy();
      await suivante.click();
      await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
    }
    await expect(ligne).toHaveCount(1);
    const lecture = page.waitForResponse((r) => /\/api\/factures\/[^/]+\/tracabilite$/.test(new URL(r.url()).pathname));
    await ligne.getByRole('button', { name: 'Voir l’origine' }).click();
    expect((await lecture).status()).toBe(200);
    const panneau = page.getByRole('region', { name: 'Origine de la facture' });
    await expect(panneau.getByRole('status')).toHaveCount(0);
    return panneau;
  };
  const paragraphe = (panneau: Locator, debut: string) => panneau.locator('p').filter({ hasText: new RegExp(`^${debut}`) });

  test('facture d’un contrat issu d’un devis : « Contrat : <titre> — <site> — début le 15-03-2026 », devis d’origine, aucune affaire, sans liste d’interventions ; contrat sans site : « Contrat : <titre> — début le 28-02-2026 »', async ({ request, session, creerClient, allerSurPageAdmin }) => {
    const envoyer = preparer(request, session.token);
    const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    // Deux clients, un par facture : chaque ligne de la liste se retrouve par sa raison sociale.
    const clientSite = await creerClient(`origine contrat site ${suffixe}`);
    const clientSansSite = await creerClient(`origine contrat sans site ${suffixe}`);
    // Site d'intervention dont la ville diffère du nom : le libellé porte le nom du site.
    const site = await envoyer<{ id: string; nom: string }>('post', `/clients/${clientSite.id}/sites`, { nom: `Bâtiment Est ${suffixe}`, adresse: '3 rue du Contrat', codePostal: '14100', ville: 'Lisieux' });
    const contratDuDevis = async (client: { id: string }, objet: string, corps: object) => {
      const devis = await envoyer<Devis>('post', '/devis', { clientId: client.id, objet: `${objet} ${suffixe}`, lignes: [{ designation: 'Maintenance annuelle', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });
      await envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
      const contrat = await envoyer<Contrat>('post', `/devis/${devis.id}/convertir`, { cible: 'CONTRAT', periodiciteMois: 12, dureePrevisionnelleMinutes: 60, ...corps });
      await envoyer('post', '/factures', { clientId: client.id, origine: 'CONTRAT', contratMaintenanceId: contrat.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes: [{ designation: 'Redevance', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }] });
      return { devis, contrat };
    };
    const avecSite = await contratDuDevis(clientSite, 'Devis de maintenance avec site', { titre: `Contrat SSI ${suffixe}`, siteId: site.id, dateDebut: '15-03-2026' });
    const sansSite = await contratDuDevis(clientSansSite, 'Devis de maintenance sans site', { titre: `Contrat désenfumage ${suffixe}`, dateDebut: '28-02-2026' });

    const page = await allerSurPageAdmin('/factures');
    // Texte exact : il écarte le titre seul (état d'avant), le site ou la date absents, la ville au lieu du nom du site, la date
    // rendue au fuseau du navigateur (« 14-03-2026 »), aux formats MM-JJ-AAAA ou ISO ; « Aucun devis lié. » (état d'avant) ; la liste
    // des interventions d'une affaire qui n'existe pas.
    const panneau = await ouvrirOrigine(page, clientSite.raisonSociale);
    await expect(paragraphe(panneau, 'Origine :')).toHaveText('Origine : Contrat de maintenance');
    await expect(paragraphe(panneau, 'Contrat :')).toHaveText(`Contrat : Contrat SSI ${suffixe} — ${site.nom} — début le 15-03-2026`);
    await expect(paragraphe(panneau, 'Devis :')).toHaveText(`Devis : ${avecSite.devis.numero} — ${avecSite.devis.objet}`);
    await expect(panneau.getByText('Aucune affaire liée.', { exact: true })).toBeVisible();
    await expect(panneau).not.toContainText('Interventions liées à l’affaire');
    await expect(panneau.getByRole('listitem')).toHaveCount(0);
    await panneau.getByRole('button', { name: 'Fermer' }).click();

    // Sans site : le segment est omis, sans tiret vide ni « undefined ».
    const panneauSansSite = await ouvrirOrigine(page, clientSansSite.raisonSociale);
    await expect(paragraphe(panneauSansSite, 'Contrat :')).toHaveText(`Contrat : Contrat désenfumage ${suffixe} — début le 28-02-2026`);
    await expect(paragraphe(panneauSansSite, 'Devis :')).toHaveText(`Devis : ${sansSite.devis.numero} — ${sansSite.devis.objet}`);
    await expect(panneauSansSite).not.toContainText('Interventions liées à l’affaire');
  });

  test('facture d’une intervention sans affaire issue d’un devis : intervention et devis d’origine, aucune affaire, sans liste d’interventions ; plusieurs devis pour cette origine : « Plusieurs devis correspondent à cette origine ; aucun lien de devis fiable ne peut être affiché. »', async ({ request, session, creerClient, allerSurPageAdmin }) => {
    const envoyer = preparer(request, session.token);
    const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    const client = await creerClient(`origine intervention ${suffixe}`);
    const devis = await envoyer<Devis>('post', '/devis', { clientId: client.id, objet: `Dépannage de la centrale ${suffixe}`, lignes: [{ designation: 'Dépannage', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] });
    await envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true });
    const intervention = await envoyer<Intervention>('post', `/devis/${devis.id}/convertir`, { cible: 'INTERVENTION' });
    expect(intervention.chantierId ?? null, 'intervention sans affaire').toBeNull();
    const facture = await envoyer<{ id: string }>('post', '/factures', { clientId: client.id, origine: 'INTERVENTION', interventionId: intervention.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes: [{ designation: 'Dépannage', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }] });

    const page = await allerSurPageAdmin('/factures');
    const panneau = await ouvrirOrigine(page, client.raisonSociale);
    await expect(paragraphe(panneau, 'Origine :')).toHaveText('Origine : Intervention SAV');
    await expect(paragraphe(panneau, 'Intervention d’origine :')).toHaveText(`Intervention d’origine : ${intervention.reference} — ${intervention.titre}`);
    await expect(paragraphe(panneau, 'Devis :')).toHaveText(`Devis : ${devis.numero} — ${devis.objet}`);
    await expect(panneau.getByText('Aucune affaire liée.', { exact: true })).toBeVisible();
    await expect(panneau).not.toContainText('Interventions liées à l’affaire');
    await panneau.getByRole('button', { name: 'Fermer' }).click();

    // Ambiguïté (deux conversions de devis du client vers la même origine, qu'aucune route n'écrit : réponse de la traçabilité
    // modifiée dans la page seule, comme le test #105 de facturation.spec.ts) : texte exact, sans numéro de devis.
    await page.route(`**/api/factures/${facture.id}/tracabilite`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), devis: null, devisAmbigu: true } });
    });
    const panneauAmbigu = await ouvrirOrigine(page, client.raisonSociale);
    await expect(panneauAmbigu.getByRole('alert')).toHaveText('Devis : Plusieurs devis correspondent à cette origine ; aucun lien de devis fiable ne peut être affiché.');
    await expect(panneauAmbigu).not.toContainText(devis.numero);
    await expect(panneauAmbigu).not.toContainText('Aucun devis lié.');
  });
});

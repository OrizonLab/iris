import { randomInt, randomUUID } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot QL-2 « site renseigné après ». Réponse de Nelson du 14-12-2026 (13:03:02 UTC) à la carte QL-2, option « Lot pour
// renseigner le site après » : « Un lot ajoute une modification du site d'une intervention ou d'un contrat de maintenance,
// journalisée, avant la mise en service. » Cadrage du lot :
//  - section 3.1 : POST /api/interventions/:id/site, encadrement SAV dans son périmètre, technicien refusé, intervention sans
//    site, tout statut sauf « Annulée », terminée comprise ; refus pour une affaire annulée (B1 du contrôle de cohérence) ;
//  - section 3.2 : POST /api/contrats-maintenance/:id/site, administration et assistante technique, tout statut sauf
//    « Annulé », clos compris ; les visites générées ensuite reçoivent ce site ;
//  - section 3.3 : le brouillon perd son signal « Lieu des travaux absent » et l'émission copie le lieu ;
//  - section 3.4 : le signal dit le remède ; section 3.5 : action « Renseigner le site » sur les deux listes, liste des sites du
//    client, message d'erreur du serveur ;
//  - section 6 : « E2E : renseigner le site d'une intervention terminée puis voir le signal du brouillon disparaître ».
// Chaque absence du bouton a son témoin, où le même bouton est offert : un bouton renommé ne rendrait pas le test vide de sens.

// Textes de l'écran (client/src/components/RenseignerSite.tsx, pages Interventions.tsx et ContratsMaintenance.tsx) et du serveur
// (server/src/domaines/factures/enTete.ts, interventions/siteRenseigne.ts, clients/siteRenseigne.ts), apostrophe typographique.
const RENSEIGNER = 'Renseigner le site';
const ENREGISTRER = 'Enregistrer le site';
// Aides réécrites par le lot V-2 (le site se corrige, avec un motif, tant qu'aucune facture émise ne l'a copié ; adresse de
// livraison d'une facture de biens, N2 du mode 2 de #906), puis par le lot V-2/R (« facture émise et non annulée » : une
// facture annulée par son avoir total ne compte plus ; B1 du contrôle du cadrage, choix par défaut, à confirmer), puis par
// le lot V-2/R0 (une facture émise à 0,00 € ne compte plus).
const SUITE_FACTURE = 'pour une facture de biens (catégorie B ou M), quel que soit le client, comme adresse de livraison s’il diffère de l’adresse de facturation. Le site se corrige ensuite, avec un motif, tant qu’aucune facture émise et non annulée ne l’a copié : une facture annulée par son avoir total ne compte plus, ni une facture émise à 0,00 €. Une facture déjà émise ne change pas.';
const AIDE_SITE_INTERVENTION = `La facture émise ensuite depuis cette intervention portera ce site comme lieu des travaux pour un client particulier et, ${SUITE_FACTURE} Une suite déjà créée garde son site.`;
const AIDE_SITE_CONTRAT = `Les visites générées ensuite porteront ce site ; les visites déjà créées gardent leur site, ou son absence (renseignez-le ou corrigez-le depuis la liste des interventions). La facture émise ensuite depuis ce contrat, ou pour l’échéance du contrat récurrent auquel il est rattaché, portera ce site comme lieu des travaux pour un client particulier et, ${SUITE_FACTURE}`;
const SANS_SITE_CLIENT = 'Ce client n’a aucun site : ajoutez-le d’abord sur la fiche du client.';
const CHOISISSEZ = 'Choisissez un site.';
const SUCCES_INTERVENTION = 'Site de l’intervention renseigné.';
const SUCCES_CONTRAT = 'Site du contrat renseigné : les visites générées ensuite le porteront.';
// Depuis le lot V-2, un site renseigné entre-temps fait de la demande une correction, refusée sans motif.
const REFUS_MOTIF_CORRECTION = 'Indiquez le motif de la correction du site (3 à 500 caractères, sans caractère de contrôle).';
const REFUS_ROLE = 'Saisie du site réservée à l’encadrement SAV.';
const SIGNAL_LIEU_INTERVENTION = 'Lieu des travaux absent : l’intervention n’a pas de site ; renseignez-le sur l’intervention (« Renseigner le site »), sinon la facture n’imprimera que l’adresse du client, ce qui ne suffit que si les travaux y ont été exécutés.';
const DEBUT_SIGNAL_LIEU = 'Lieu des travaux absent';
const MENTION_AFFAIRE_ANNULEE = 'Affaire annulée';
const motifSite = (nom: string, ville: string) => `Site renseigné : ${nom} (${ville})`;
// Lot V-2 (RenseignerSite.tsx en mode correction, Interventions.tsx, clients/siteRenseigne.ts).
const CORRIGER = 'Corriger le site';
// Aide du motif et refus de la facture qui a copié le site, réécrits par le lot V-2/R (N12 et B1 du contrôle du cadrage),
// puis par le lot V-2/R0 (facture émise à 0,00 € ; incise N-R0-1 de l'avis de l'expert-comptable sur #919).
const AIDE_MOTIF_CORRECTION = 'La correction est journalisée avec ce motif (3 à 500 caractères) ; citez le numéro de chaque facture annulée ou émise à 0,00 € qui porte l’ancien site, s’il y en a.';
const MOTIF_DEMANDE = 'Indiquez le motif de la correction (3 caractères au moins).';
const SUCCES_CORRECTION = 'Site de l’intervention corrigé.';
const REFUS_SITE_COPIE = 'Une ou plusieurs factures émises et non annulées ont déjà copié ce site comme lieu : il ne se corrige qu’une fois chacune annulée par son avoir total (une facture émise à 0,00 € ne compte pas ; une facture émise ne change pas ; une facture qui a reçu un règlement ou un avoir partiel ne peut plus être annulée).';
const MOTIF_V2 = 'Site choisi par erreur : les travaux ont eu lieu à la maison de campagne';

type Client = { id: string; raisonSociale: string };
type Site = { id: string; nom: string; ville: string };
type Intervention = { id: string; reference: string; titre: string; siteId?: string | null };
type Contrat = { id: string; titre: string };
type Compte = { id: string; name: string };
type Piece = { id: string; numero: string | null; statut: string; lieuExecutionAdresse?: string | null; lieuExecutionCodePostal?: string | null; lieuExecutionVille?: string | null };
type Entree = { action: string; motif: string | null; auteurNom?: string | null };

// --- Appels à l'API (accès de secours, ou jeton d'un compte) ---
type Api = {
  lire: <T>(chemin: string) => Promise<T>;
  envoyer: <T>(methode: 'post' | 'put' | 'patch', chemin: string, data?: object, attendu?: number) => Promise<T>;
};
function outilsApi(request: APIRequestContext, token: string): Api {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    lire: async <T>(chemin: string) => {
      const reponse = await request.get(`${api}${chemin}`, { headers });
      expect(reponse.ok(), `GET ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
    envoyer: async <T>(methode: 'post' | 'put' | 'patch', chemin: string, data?: object, attendu?: number) => {
      const reponse = await request[methode](`${api}${chemin}`, { headers, data });
      if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      else expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(attendu);
      return reponse.json() as Promise<T>;
    },
  };
}
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

// « Aujourd'hui » au fuseau de la société (AAAA-MM-JJ), jour où l'intervention est placée sur la fiche de l'intervenant.
async function aujourdhuiSociete(a: Api) {
  const { fuseauHoraire } = await a.lire<{ fuseauHoraire?: string | null }>('/company');
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseauHoraire || 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
  const partie = (type: string) => parties.find((p) => p.type === type)!.value;
  return `${partie('year')}-${partie('month')}-${partie('day')}`;
}
// Mène une intervention jusqu'à « Planifiée » ou « Terminée » (compte rendu, sans signature : client absent), comme le terrain.
async function mener(a: Api, interventionId: string, ficheId: string, jour: string, etat: 'PLANIFIEE' | 'TERMINEE') {
  await a.envoyer('put', `/interventions/${interventionId}/planning`, { dateDebut: jour, creneau: 'JOURNEE', intervenantIds: [ficheId] });
  if (etat === 'PLANIFIEE') return;
  await a.envoyer('patch', `/interventions/${interventionId}/statut`, { statut: 'EN_COURS' });
  await a.envoyer('post', `/interventions/${interventionId}/rapports`, { contenu: 'Compte rendu E2E QL-2', cleEnvoi: randomUUID() }, 201);
  await a.envoyer('patch', `/interventions/${interventionId}/statut`, { statut: 'TERMINEE', motifSansSignature: 'CLIENT_ABSENT' });
}
const intervention = (a: Api, data: object) => a.envoyer<Intervention>('post', '/interventions', data, 201);
const ficheIntervenant = (a: Api, suffixe: string) => a.envoyer<{ id: string; nom: string }>('post', '/intervenants', { nom: `E2E QL-2 ${suffixe}`, role: 'Technicien', tauxHoraireCharge: 40 });
const siteLu = async (a: Api, id: string) => (await a.lire<{ site: Site | null }>(`/interventions/${id}`)).site;
// Une intervention annulée ne se lit plus par sa fiche (404) : relue dans la liste, annulées comprises.
const siteLuAnnulee = async (a: Api, id: string) => {
  const trouvee = (await a.lire<Array<{ id: string; statut: string; site: Site | null }>>('/interventions?inclureAnnulees=true')).find((i) => i.id === id);
  expect(trouvee?.statut, 'intervention annulée relue').toBe('ANNULEE');
  return trouvee!.site;
};
const FICHE_INTROUVABLE = 'Intervention introuvable : annulée, ou retirée de vos dossiers.';

// --- Écran des factures (modèle : en-tete-facture.spec.ts) ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// Les lignes d'un client portant un texte, cherchées de page en page.
async function ligneDe(page: Page, raisonSociale: string, texte: string | RegExp): Promise<Locator> {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  const ligne = page.locator('tbody tr', { hasText: raisonSociale }).filter({ hasText: texte });
  const presente = async () => {
    try { await expect(ligne.first()).toBeVisible({ timeout: 3_000 }); return true; } catch { return false; }
  };
  while (!(await presente())) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    expect(await suivante.isEnabled(), `pièce ${String(texte)} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  return ligne;
}
// Textes en petit sous l'origine (signaux du brouillon).
const sousOrigine = (ligne: Locator) => ligne.locator('td').nth(3).locator('span');
async function ouvrirEnTete(ligne: Locator, libellePiece: string) {
  const bouton = ligne.getByRole('button', { name: `En-tête de ${libellePiece}`, exact: true });
  await expect(bouton).toHaveAttribute('aria-expanded', 'false');
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  const panneau = ligne.page().getByRole('region', { name: 'En-tête de la facture', exact: true });
  await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`En-tête de ${libellePiece}`);
  return panneau;
}
const fermer = (panneau: Locator) => panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

// --- Listes des interventions et des contrats ---
const carte = (page: Page, titre: string) => page.getByRole('article').filter({ hasText: titre });
const bouton = (portee: Locator, nom: string) => portee.getByRole('button', { name: nom, exact: true });
const dialogueIntervention = (page: Page, i: Intervention) => page.getByRole('dialog', { name: `Renseigner le site de ${i.reference}`, exact: true });
const dialogueContrat = (page: Page, c: Contrat) => page.getByRole('dialog', { name: `Renseigner le site du contrat ${c.titre}`, exact: true });
const listeSites = (dialogue: Locator) => dialogue.getByRole('combobox', { name: 'Site', exact: true });
const dialogueCorrection = (page: Page, i: Intervention) => page.getByRole('dialog', { name: `Corriger le site de ${i.reference}`, exact: true });
const nouveauSite = (dialogue: Locator) => dialogue.getByRole('combobox', { name: 'Nouveau site', exact: true });
const motifCorrection = (dialogue: Locator) => dialogue.getByRole('textbox', { name: /^Motif de la correction/ });
// Options de la liste des sites, attendues dans l'ordre (assertion qui attend le chargement des sites du client).
const optionsAttendues = (liste: Locator, textes: string[]) => expect(liste.locator('option')).toHaveText(textes);
const largeurPage = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

test.describe('Site renseigné après coup (lot QL-2)', () => {
  // Critères 1 et 3 (cadrage, sections 3.1, 3.3 et 3.5 ; section 6). Un particulier, deux sites : « Domicile » (facturation,
  // Caen) et « Maison de campagne » (Saint-Lô). Son intervention terminée sans site a un brouillon de facture qui porte le signal
  // « Lieu des travaux absent ». Depuis la liste des interventions, l'accès de secours ouvre « Renseigner le site » : le dialogue
  // porte l'aide, la liste des sites du client ; sans choix, l'écran le demande sans rien écrire ; « Annuler » n'écrit rien ; le
  // site choisi, le message de réussite s'affiche, la carte montre le site et n'offre plus le bouton ; le journal SAV porte
  // l'entrée et son motif automatique. La liste des factures relue, le brouillon n'a plus le signal ; émis depuis la liste, il
  // copie le site comme lieu des travaux. Refus du serveur (site renseigné entre-temps) : son message s'affiche dans le dialogue,
  // qui reste ouvert. Bouton absent : intervention qui a un site, intervention annulée (fiche), intervention d'une affaire
  // annulée ; témoins : l'intervention terminée et une intervention à planifier sans site, qui l'offrent.
  // Lectures écartées : un site changé sans motif une fois renseigné (lot V-2) ; un signal figé à la création du brouillon ; un lieu imprimé à partir
  // du domicile (adresse du client) ; un bouton offert là où le serveur refuse ; un refus du serveur muet à l'écran.
  test('intervention terminée sans site : l’encadrement SAV choisit le site parmi ceux du client depuis la liste des interventions ; le journal SAV le trace, le signal du brouillon d’un particulier disparaît et la facture émise copie le lieu ; aucun bouton pour une intervention qui a un site, annulée ou d’une affaire annulée', async ({ connexion, request, session }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const jour = await aujourdhuiSociete(a);
    const client = await a.envoyer<Client>('post', '/clients', { raisonSociale: `E2E QL-2 particulier ${suffixe}`, typeClient: 'PARTICULIER' }, 201);
    const domicile = await a.envoyer<Site>('post', `/clients/${client.id}/sites`, { nom: 'Domicile', adresse: '4 rue du Particulier', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }, 201);
    const travaux = await a.envoyer<Site>('post', `/clients/${client.id}/sites`, { nom: 'Maison de campagne', adresse: '8 allée des Travaux', codePostal: '50000', ville: 'Saint-Lô' }, 201);
    const fiche = await ficheIntervenant(a, suffixe);

    const terminee = await intervention(a, { clientId: client.id, titre: `E2E QL-2 terminée ${suffixe}` });
    await mener(a, terminee.id, fiche.id, jour, 'TERMINEE');
    const aPlanifier = await intervention(a, { clientId: client.id, titre: `E2E QL-2 à planifier ${suffixe}` });
    const avecSite = await intervention(a, { clientId: client.id, siteId: domicile.id, titre: `E2E QL-2 avec site ${suffixe}` });
    const annulee = await intervention(a, { clientId: client.id, titre: `E2E QL-2 annulée ${suffixe}` });
    await a.envoyer('patch', `/interventions/${annulee.id}/statut`, { statut: 'ANNULEE', motif: 'Annulation E2E QL-2' });
    // Affaire ouverte par la conversion d'un devis signé, son intervention ajoutée, puis annulée avec le devis.
    const devis = await a.envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet: `E2E QL-2 affaire ${suffixe}`, lignes: [{ designation: 'Pose et mise en service', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }, 201);
    await a.envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
    await a.envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true }, 201);
    const chantier = await a.envoyer<{ id: string }>('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' }, 201);
    const dAffaireAnnulee = await intervention(a, { clientId: client.id, chantierId: chantier.id, titre: `E2E QL-2 affaire annulée ${suffixe}` });
    await a.envoyer('post', `/devis/${devis.id}/annulation`, { motif: 'Annulation E2E de l’affaire QL-2' }, 200);
    const brouillon = await a.envoyer<Piece>('post', '/factures', {
      clientId: client.id, origine: 'INTERVENTION', interventionId: terminee.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
      lignes: [{ designation: `Dépannage E2E QL-2 ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }],
    }, 201);
    // Faits de départ : aucune de ces interventions n'a de site, sauf le témoin « avec site ».
    for (const i of [terminee, aPlanifier, dAffaireAnnulee]) expect(await siteLu(a, i.id), `${i.titre} : sans site`).toBeNull();
    expect(await siteLuAnnulee(a, annulee.id), 'intervention annulée : sans site').toBeNull();
    expect((await siteLu(a, avecSite.id))?.id).toBe(domicile.id);

    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

    // Le brouillon du particulier porte le signal de l'intervention sans site, qui dit le remède.
    await ouvrirFactures(page);
    const ligneBrouillon = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(ligneBrouillon).toHaveCount(1);
    await expect(sousOrigine(ligneBrouillon).filter({ hasText: DEBUT_SIGNAL_LIEU })).toHaveText(SIGNAL_LIEU_INTERVENTION);

    // Liste des interventions : le bouton sur les interventions sans site ; ni sur celle qui a un site, ni sur celle de l'affaire
    // annulée ; l'intervention annulée n'est pas dans la liste.
    await page.goto('/interventions', { waitUntil: 'networkidle' });
    for (const temoin of [terminee, aPlanifier]) {
      await expect(carte(page, temoin.titre), temoin.titre).toHaveCount(1);
      await expect(bouton(carte(page, temoin.titre), RENSEIGNER), `${temoin.titre} : bouton offert`).toBeVisible();
    }
    await expect(carte(page, avecSite.titre)).toContainText('Site : Domicile (Caen)');
    await expect(bouton(carte(page, avecSite.titre), RENSEIGNER), 'intervention qui a un site : sans bouton').toHaveCount(0);
    await expect(carte(page, dAffaireAnnulee.titre).getByText(MENTION_AFFAIRE_ANNULEE, { exact: true })).toBeVisible();
    await expect(bouton(carte(page, dAffaireAnnulee.titre), RENSEIGNER), 'affaire annulée : sans bouton').toHaveCount(0);
    await expect(carte(page, annulee.titre), 'intervention annulée : hors de la liste').toHaveCount(0);

    // Dialogue : titre, aide, sites du client ; sans choix, l'écran le demande sans rien écrire ; « Annuler » n'écrit rien.
    const carteTerminee = carte(page, terminee.titre);
    await bouton(carteTerminee, RENSEIGNER).click();
    let dialogue = dialogueIntervention(page, terminee);
    await expect(dialogue).toBeVisible();
    await expect(dialogue).toHaveAccessibleDescription(AIDE_SITE_INTERVENTION);
    await expect(listeSites(dialogue)).toBeVisible();
    await optionsAttendues(listeSites(dialogue), ['Choisir un site', 'Domicile — Caen', 'Maison de campagne — Saint-Lô']);
    await bouton(dialogue, ENREGISTRER).click();
    await expect(dialogue.getByRole('alert')).toHaveText(CHOISISSEZ);
    expect(await siteLu(a, terminee.id), 'aucun site écrit sans choix').toBeNull();
    await bouton(dialogue, 'Annuler').click();
    await expect(dialogue).toHaveCount(0);
    expect(await siteLu(a, terminee.id), 'aucun site écrit après « Annuler »').toBeNull();

    // Le site choisi : réussite, carte relue avec le site, bouton retiré.
    await bouton(carteTerminee, RENSEIGNER).click();
    dialogue = dialogueIntervention(page, terminee);
    await listeSites(dialogue).selectOption({ label: 'Maison de campagne — Saint-Lô' });
    const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/interventions/${terminee.id}/site` && r.request().method() === 'POST');
    await bouton(dialogue, ENREGISTRER).click();
    expect((await reponse).status()).toBe(200);
    await expect(dialogue).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: SUCCES_INTERVENTION })).toHaveText(SUCCES_INTERVENTION);
    await expect(carteTerminee).toContainText('Site : Maison de campagne (Saint-Lô)');
    await expect(bouton(carteTerminee, RENSEIGNER), 'site renseigné : bouton retiré').toHaveCount(0);
    expect((await siteLu(a, terminee.id))?.id).toBe(travaux.id);
    // Journal SAV : une entrée, son motif automatique, au nom du compte.
    const entrees = (await a.lire<Entree[]>(`/interventions/${terminee.id}/journal-saisies`)).filter((e) => e.action === 'SITE_RENSEIGNE');
    expect(entrees).toHaveLength(1);
    expect(entrees[0]).toMatchObject({ action: 'SITE_RENSEIGNE', motif: motifSite('Maison de campagne', 'Saint-Lô'), auteurNom: (session.user as { name: string }).name });

    // Fiche : celle de l'intervention à planifier sans site offre le bouton ; l'intervention annulée n'a plus de fiche (fait du
    // code existant : la fiche d'une annulée répond 404), donc aucun bouton ; son site reste vide.
    await page.goto(`/interventions/${aPlanifier.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('article')).toContainText(aPlanifier.titre);
    await expect(bouton(page.getByRole('article'), RENSEIGNER), 'fiche témoin : bouton offert').toBeVisible();
    await page.goto(`/interventions/${annulee.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByText(FICHE_INTROUVABLE, { exact: true })).toBeVisible();
    await expect(page.getByRole('article')).toHaveCount(0);
    await expect(bouton(page.locator('main'), RENSEIGNER), 'fiche annulée : sans bouton').toHaveCount(0);
    expect(await siteLuAnnulee(a, annulee.id), 'intervention annulée : toujours sans site').toBeNull();

    // Refus du serveur : le site de l'intervention à planifier renseigné entre-temps, le dialogue montre le message du serveur
    // (depuis le lot V-2, la demande devient une correction, refusée sans motif) et reste ouvert ; le premier site reste.
    await page.goto('/interventions', { waitUntil: 'networkidle' });
    await bouton(carte(page, aPlanifier.titre), RENSEIGNER).click();
    dialogue = dialogueIntervention(page, aPlanifier);
    await expect(listeSites(dialogue)).toBeVisible();
    await a.envoyer('post', `/interventions/${aPlanifier.id}/site`, { siteId: domicile.id }, 200);
    await listeSites(dialogue).selectOption({ label: 'Maison de campagne — Saint-Lô' });
    await bouton(dialogue, ENREGISTRER).click();
    await expect(dialogue.getByRole('alert')).toHaveText(REFUS_MOTIF_CORRECTION);
    await expect(dialogue).toBeVisible();
    expect((await siteLu(a, aPlanifier.id))?.id, 'le premier site reste').toBe(domicile.id);
    await bouton(dialogue, 'Annuler').click();
    await expect(dialogue).toHaveCount(0);

    // Factures relues : le brouillon n'a plus le signal, ni dans la liste ni dans le panneau.
    await ouvrirFactures(page);
    const relue = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(relue).toHaveCount(1);
    await expect(relue.getByText(DEBUT_SIGNAL_LIEU)).toHaveCount(0);
    const panneau = await ouvrirEnTete(relue, 'la facture');
    await expect(panneau.getByText(DEBUT_SIGNAL_LIEU)).toHaveCount(0);
    await fermer(panneau);

    // Émis depuis la liste (date de la prestation posée d'abord, FE-2c-1b) : la pièce copie le site comme lieu des travaux, et
    // non le domicile.
    await a.envoyer('patch', `/factures/${brouillon.id}/brouillon`, { datePrestation: '15-03-2025' });
    await ouvrirFactures(page);
    const aEmettre = await ligneDe(page, client.raisonSociale, 'Brouillon');
    const emission = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/emettre` && r.request().method() === 'POST');
    await bouton(aEmettre, 'Émettre').click();
    const emise = await emission;
    expect(emise.status(), await emise.text()).toBe(200);
    const piece = await emise.json() as Piece;
    expect(piece).toMatchObject({ statut: 'EMISE', lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionCodePostal: '50000', lieuExecutionVille: 'Saint-Lô' });
    await expect(page.getByText(`Facture ${piece.numero} émise et figée.`, { exact: true })).toBeVisible();
    await expect((await ligneDe(page, client.raisonSociale, piece.numero!)).getByText(DEBUT_SIGNAL_LIEU)).toHaveCount(0);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // Critères 2 et 4 (cadrage, sections 3.2 et 3.5), sur téléphone (375 px) : l'assistante technique, qui gère les contrats,
  // renseigne depuis la liste des contrats de maintenance le site d'un contrat actif sans site ; le dialogue porte l'aide propre
  // au contrat et les sites du client, sans déborder de l'écran ; le message de réussite s'affiche, la carte montre le site et
  // n'offre plus le bouton ; le journal du contrat porte l'entrée ; la visite générée ensuite porte ce site. Un contrat clos sans
  // site offre le bouton (clos admis) ; un contrat qui a un site et un contrat annulé avec son devis ne l'offrent pas.
  // Lectures écartées : le bouton réservé à l'administration ; un contrat clos exclu ; un bouton sur un contrat annulé ; une
  // visite générée qui garderait l'absence de site.
  test('sur téléphone, l’assistante technique renseigne le site d’un contrat de maintenance depuis la liste des contrats ; la visite générée ensuite porte ce site ; un contrat clos l’offre, un contrat qui a un site ou annulé ne l’offre pas', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`QL-2 contrat ${suffixe}`);
    const { sites } = await a.lire<{ sites: Site[] }>(`/clients/${client.id}`);
    expect(sites.map((s) => s.nom), 'site de facturation du client de parcours').toEqual(['Facturation']);
    const facturation = sites[0];
    const chaufferie = await a.envoyer<Site>('post', `/clients/${client.id}/sites`, { nom: 'Chaufferie', adresse: '12 rue de la Chaufferie', codePostal: '14400', ville: 'Bayeux' }, 201);
    const creerContrat = (titre: string, siteId?: string) => a.envoyer<Contrat>('post', '/contrats-maintenance', {
      clientId: client.id, titre, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: dateDuJour(), ...(siteId ? { siteId } : {}),
    }, 201);
    const sansSite = await creerContrat(`E2E QL-2 contrat sans site ${suffixe}`);
    const avecSite = await creerContrat(`E2E QL-2 contrat avec site ${suffixe}`, facturation.id);
    const clos = await creerContrat(`E2E QL-2 contrat clos ${suffixe}`);
    await a.envoyer('patch', `/contrats-maintenance/${clos.id}/statut`, { statut: 'TERMINE', motif: 'Clôture E2E QL-2' }, 200);
    const devis = await a.envoyer<{ id: string }>('post', '/devis', { clientId: client.id, objet: `E2E QL-2 devis du contrat ${suffixe}`, lignes: [{ designation: 'Visite annuelle', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }, 201);
    await a.envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
    await a.envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true }, 201);
    const annule = await a.envoyer<Contrat>('post', `/devis/${devis.id}/convertir`, { cible: 'CONTRAT', titre: `E2E QL-2 contrat annulé ${suffixe}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: dateDuJour() }, 201);
    await a.envoyer('post', `/devis/${devis.id}/annulation`, { motif: 'Annulation E2E du devis du contrat QL-2' }, 200);
    const assistante = await a.envoyer<Compte>('post', '/users', { email: `ql2.at.${suffixe}@iris.test`, name: `Assistante QL-2 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
    const aAssistante = outilsApi(request, jetonPour(assistante.id));
    const siteDuContrat = async (id: string) => (await a.lire<Array<{ id: string; site: Site | null }>>('/contrats-maintenance')).find((c) => c.id === id)?.site ?? null;
    for (const c of [sansSite, clos, annule]) expect(await siteDuContrat(c.id), `${c.titre} : sans site`).toBeNull();

    const page = await connexion(assistante, { viewport: { width: 375, height: 812 } });
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    await page.goto('/contrats-maintenance', { waitUntil: 'networkidle' });
    const article = (c: Contrat) => page.locator('article', { hasText: c.titre });
    const boutonContrat = (c: Contrat) => page.getByTestId(`renseigner-site-contrat-${c.id}`);
    for (const c of [sansSite, clos]) {
      await expect(article(c), c.titre).toHaveCount(1);
      await expect(boutonContrat(c), `${c.titre} : bouton offert`).toHaveText(RENSEIGNER);
    }
    await expect(article(avecSite)).toContainText('· Facturation (Caen)');
    await expect(boutonContrat(avecSite), 'contrat qui a un site : sans bouton').toHaveCount(0);
    await expect(article(annule).getByText('Annulé', { exact: true })).toBeVisible();
    await expect(boutonContrat(annule), 'contrat annulé : sans bouton').toHaveCount(0);
    await expect(article(annule).getByRole('button', { name: RENSEIGNER })).toHaveCount(0);

    // Dialogue du contrat : titre, aide propre au contrat, sites du client ; lisible à 375 px sans défilement horizontal.
    await boutonContrat(sansSite).scrollIntoViewIfNeeded();
    await boutonContrat(sansSite).click();
    const dialogue = dialogueContrat(page, sansSite);
    await expect(dialogue).toBeVisible();
    await expect(dialogue).toHaveAccessibleDescription(AIDE_SITE_CONTRAT);
    await optionsAttendues(listeSites(dialogue), ['Choisir un site', 'Chaufferie — Bayeux', 'Facturation — Caen']);
    expect(await largeurPage(page), 'dialogue ouvert : aucun défilement horizontal').toBeLessThanOrEqual(375);
    await listeSites(dialogue).selectOption({ label: 'Chaufferie — Bayeux' });
    await bouton(dialogue, ENREGISTRER).scrollIntoViewIfNeeded();
    const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-maintenance/${sansSite.id}/site` && r.request().method() === 'POST');
    await bouton(dialogue, ENREGISTRER).click();
    expect((await reponse).status()).toBe(200);
    await expect(dialogue).toHaveCount(0);
    await expect(page.getByText(SUCCES_CONTRAT, { exact: true })).toBeVisible();
    await expect(article(sansSite)).toContainText('· Chaufferie (Bayeux)');
    await expect(boutonContrat(sansSite), 'site renseigné : bouton retiré').toHaveCount(0);
    await expect(boutonContrat(clos), 'le contrat clos l’offre toujours').toHaveText(RENSEIGNER);
    expect((await siteDuContrat(sansSite.id))?.id).toBe(chaufferie.id);
    expect(await largeurPage(page), 'liste relue : aucun défilement horizontal').toBeLessThanOrEqual(375);
    // Journal du contrat : une entrée, son motif automatique, au nom de l'assistante.
    const entrees = (await a.lire<Entree[]>(`/contrats-maintenance/${sansSite.id}/journal-saisies`)).filter((e) => e.action === 'SITE_RENSEIGNE');
    expect(entrees).toHaveLength(1);
    expect(entrees[0]).toMatchObject({ action: 'SITE_RENSEIGNE', motif: motifSite('Chaufferie', 'Bayeux'), auteurNom: assistante.name });
    // La visite générée ensuite porte le site du contrat.
    const visite = await aAssistante.envoyer<Intervention>('post', `/contrats-maintenance/${sansSite.id}/generer-intervention`, {}, 201);
    expect(visite.siteId).toBe(chaufferie.id);
    expect((await siteLu(a, visite.id))?.id).toBe(chaufferie.id);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // Critère 2 (cadrage, section 3.1 : « technicien et commercial refusés (403) ») et section 3.5 (bouton offert « quand il manque
  // et que le compte peut le faire »), sur téléphone (375 px) : le technicien affecté voit son intervention planifiée sans site,
  // avec « Démarrer », sans « Renseigner le site » ; l'API le lui refuse, sans rien écrire. Témoin : l'accès de secours voit le
  // bouton sur la même carte ; le client n'ayant aucun site, le dialogue le dit et n'offre pas l'enregistrement.
  // Lectures écartées : un bouton offert au technicien ; un dialogue vide ou un enregistrement permis sans site au client.
  test('sur téléphone, le technicien affecté ne voit pas « Renseigner le site » sur son intervention sans site, que l’encadrement voit ; client sans site : le dialogue le dit', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const jour = await aujourdhuiSociete(a);
    const client = await creerClient(`QL-2 technicien ${suffixe}`, false);
    const fiche = await ficheIntervenant(a, suffixe);
    const technicien = await a.envoyer<Compte>('post', '/users', { email: `ql2.technicien.${suffixe}@iris.test`, name: `Technicien QL-2 ${suffixe}`, role: 'TECHNICIEN' });
    await a.envoyer('put', `/intervenants/${fiche.id}/compte`, { userId: technicien.id });
    const planifiee = await intervention(a, { clientId: client.id, titre: `E2E QL-2 technicien ${suffixe}` });
    await mener(a, planifiee.id, fiche.id, jour, 'PLANIFIEE');

    const pageTechnicien = await connexion(technicien, { viewport: { width: 375, height: 812 } });
    await pageTechnicien.goto('/interventions', { waitUntil: 'networkidle' });
    const carteTechnicien = carte(pageTechnicien, planifiee.titre);
    await expect(carteTechnicien).toHaveCount(1);
    await expect(bouton(carteTechnicien, 'Démarrer'), 'témoin : la carte du technicien porte ses actions').toBeVisible();
    await expect(bouton(carteTechnicien, RENSEIGNER), 'technicien : sans bouton').toHaveCount(0);
    expect(await largeurPage(pageTechnicien), 'aucun défilement horizontal').toBeLessThanOrEqual(375);
    // L'API le refuse aussi au technicien, sans rien écrire.
    const refus = await request.post(`${api}/interventions/${planifiee.id}/site`, { headers: { Authorization: `Bearer ${jetonPour(technicien.id)}` }, data: { siteId: randomUUID() } });
    expect([refus.status(), (await refus.json()).error]).toEqual([403, REFUS_ROLE]);
    expect(await siteLu(a, planifiee.id)).toBeNull();

    // Témoin : l'accès de secours voit le bouton sur la même intervention ; le client n'a aucun site.
    const page = await connexion('SA');
    await page.goto('/interventions', { waitUntil: 'networkidle' });
    await bouton(carte(page, planifiee.titre), RENSEIGNER).click();
    const dialogue = dialogueIntervention(page, planifiee);
    await expect(dialogue).toBeVisible();
    await expect(dialogue.getByText(SANS_SITE_CLIENT, { exact: true })).toBeVisible();
    await expect(listeSites(dialogue)).toHaveCount(0);
    await expect(bouton(dialogue, ENREGISTRER)).toBeDisabled();
    await bouton(dialogue, 'Annuler').click();
    await expect(dialogue).toHaveCount(0);
    expect(await siteLu(a, planifiee.id)).toBeNull();
  });

  // Lot V-2 : point V-2 de l'avis de l'expert-comptable sur #902 ; réponse de Nelson du 15-12-2026 (04:16:35 UTC) à la carte
  // « Permettre de corriger un site déjà renseigné par erreur, avec un motif ? » (texte de Claude Code) : « Oui, avant toute
  // facture émise ». Cadrage V-2, périmètre 2 et critère « Écran : bouton, dialogue, motif obligatoire, message de succès ;
  // refus du serveur affiché ». Un particulier, trois sites. Intervention A créée sur « Domicile » par erreur : la carte offre
  // « Corriger le site » (et non « Renseigner le site ») ; le dialogue « Corriger le site de … » porte l'aide, le site actuel,
  // les seuls autres sites du client et le champ « Motif de la correction » ; sans motif, l'écran le demande sans rien
  // écrire ; avec un motif, le message de réussite s'affiche, la carte montre le nouveau site et le journal SAV porte l'entrée
  // `SITE_CORRIGE` et le motif saisi. Intervention B, dont une facture émise a copié le site : le refus du serveur s'affiche
  // dans le dialogue, qui reste ouvert ; le site reste. Lot V-2/R (point V-2/R de l'avis de l'expert-comptable sur #908 ;
  // réponse de Nelson du 15-12-2026, 10:11:01 UTC, à la carte « Permettre de corriger un site copié par une facture, une fois
  // cette facture annulée ? », texte de Claude Code : « Oui, après annulation » ; critère « Écran : aide du dialogue au nouveau
  // texte ; refus affiché au nouveau texte ») : la facture de B annulée par son avoir total, le même dialogue, rouvert sur une
  // liste rechargée, corrige le site de B avec un motif qui cite le numéro de la facture annulée (aide N12) ; message de
  // réussite, carte et journal ; la facture annulée et son avoir gardent l'ancien lieu. Lectures écartées : une correction
  // sans motif ; le site actuel offert comme nouveau site ; un refus du serveur muet ; un succès affiché comme une saisie
  // (« renseigné ») ; un refus maintenu à l'écran après l'annulation ; une correction qui réécrirait le lieu des pièces annulées.
  test('corriger le site d’une intervention (lot V-2) : « Corriger le site », site actuel, autres sites du client, motif obligatoire, message de réussite et journal ; refus affiché quand une facture émise et non annulée a copié le site ; la facture annulée par son avoir total, la correction passe (lot V-2/R)', async ({ connexion, request, session }) => {
    test.slow();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await a.envoyer<Client>('post', '/clients', { raisonSociale: `E2E V-2 particulier ${suffixe}`, typeClient: 'PARTICULIER' }, 201);
    const domicile = await a.envoyer<Site>('post', `/clients/${client.id}/sites`, { nom: 'Domicile', adresse: '4 rue du Particulier', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }, 201);
    const travaux = await a.envoyer<Site>('post', `/clients/${client.id}/sites`, { nom: 'Maison de campagne', adresse: '8 allée des Travaux', codePostal: '50000', ville: 'Saint-Lô' }, 201);
    const garage = await a.envoyer<Site>('post', `/clients/${client.id}/sites`, { nom: 'Garage', adresse: '21 chemin du Garage', codePostal: '14400', ville: 'Bayeux' }, 201);
    const erronee = await intervention(a, { clientId: client.id, siteId: domicile.id, titre: `E2E V-2 site erroné ${suffixe}` });
    const facturee = await intervention(a, { clientId: client.id, siteId: travaux.id, titre: `E2E V-2 site facturé ${suffixe}` });
    // Facture de B émise par l'API (date de la prestation posée d'abord) : elle copie le site comme lieu des travaux.
    const facture = await a.envoyer<Piece>('post', '/factures', {
      clientId: client.id, origine: 'INTERVENTION', interventionId: facturee.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
      lignes: [{ designation: `Dépannage E2E V-2 ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 }],
    }, 201);
    await a.envoyer('patch', `/factures/${facture.id}/brouillon`, { datePrestation: '15-03-2025' });
    const emise = await a.envoyer<Piece>('post', `/factures/${facture.id}/emettre`, {}, 200);
    expect(emise).toMatchObject({ statut: 'EMISE', lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionVille: 'Saint-Lô' });

    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    await page.goto('/interventions', { waitUntil: 'networkidle' });
    const carteErronee = carte(page, erronee.titre);
    await expect(carteErronee).toContainText('Site : Domicile (Caen)');
    await expect(bouton(carteErronee, RENSEIGNER), 'site renseigné : pas de « Renseigner le site »').toHaveCount(0);

    // Dialogue de correction : titre, aide, site actuel, autres sites du client seulement, motif.
    await bouton(carteErronee, CORRIGER).click();
    let dialogue = dialogueCorrection(page, erronee);
    await expect(dialogue).toBeVisible();
    await expect(dialogue).toHaveAccessibleDescription(AIDE_SITE_INTERVENTION);
    await expect(dialogue.getByText('Site actuel : Domicile — Caen', { exact: true })).toBeVisible();
    await optionsAttendues(nouveauSite(dialogue), ['Choisir un site', 'Garage — Bayeux', 'Maison de campagne — Saint-Lô']);
    await expect(dialogue.getByText(AIDE_MOTIF_CORRECTION, { exact: true })).toBeVisible();
    await nouveauSite(dialogue).selectOption({ label: 'Maison de campagne — Saint-Lô' });
    await bouton(dialogue, CORRIGER).click();
    await expect(dialogue.getByRole('alert')).toHaveText(MOTIF_DEMANDE);
    expect((await siteLu(a, erronee.id))?.id, 'aucune correction écrite sans motif').toBe(domicile.id);
    await motifCorrection(dialogue).fill(MOTIF_V2);
    const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/interventions/${erronee.id}/site` && r.request().method() === 'POST');
    await bouton(dialogue, CORRIGER).click();
    expect((await reponse).status()).toBe(200);
    await expect(dialogue).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: SUCCES_CORRECTION })).toHaveText(SUCCES_CORRECTION);
    await expect(carteErronee).toContainText('Site : Maison de campagne (Saint-Lô)');
    expect((await siteLu(a, erronee.id))?.id).toBe(travaux.id);
    const entrees = (await a.lire<Entree[]>(`/interventions/${erronee.id}/journal-saisies`)).filter((e) => e.action === 'SITE_CORRIGE');
    expect(entrees).toHaveLength(1);
    expect(entrees[0]).toMatchObject({ action: 'SITE_CORRIGE', motif: MOTIF_V2, auteurNom: (session.user as { name: string }).name });

    // Intervention dont une facture émise a copié le site : le refus du serveur s'affiche, le dialogue reste ouvert.
    await bouton(carte(page, facturee.titre), CORRIGER).click();
    dialogue = dialogueCorrection(page, facturee);
    await expect(dialogue.getByText('Site actuel : Maison de campagne — Saint-Lô', { exact: true })).toBeVisible();
    await nouveauSite(dialogue).selectOption({ label: 'Garage — Bayeux' });
    await motifCorrection(dialogue).fill(MOTIF_V2);
    await bouton(dialogue, CORRIGER).click();
    await expect(dialogue.getByRole('alert')).toHaveText(REFUS_SITE_COPIE);
    await expect(dialogue).toBeVisible();
    expect((await siteLu(a, facturee.id))?.id, 'le site copié par la facture émise reste').toBe(travaux.id);
    await bouton(dialogue, 'Annuler').click();
    await expect(dialogue).toHaveCount(0);

    // Lot V-2/R : la facture de B annulée par son avoir total (par l'API) ; elle et son avoir portent le lieu copié.
    const annulation = await a.envoyer<Piece & { avoir: Piece }>('post', `/factures/${facture.id}/annuler`, {}, 200);
    expect(annulation).toMatchObject({ statut: 'ANNULEE', lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionVille: 'Saint-Lô' });
    expect(annulation.avoir).toMatchObject({ statut: 'EMISE', lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionVille: 'Saint-Lô' });
    // Liste rechargée (le message de la première correction disparaît) : le dialogue de B corrige le site, avec un motif.
    await page.goto('/interventions', { waitUntil: 'networkidle' });
    await expect(page.getByRole('status').filter({ hasText: SUCCES_CORRECTION })).toHaveCount(0);
    const carteFacturee = carte(page, facturee.titre);
    await expect(carteFacturee).toContainText('Site : Maison de campagne (Saint-Lô)');
    await bouton(carteFacturee, CORRIGER).click();
    dialogue = dialogueCorrection(page, facturee);
    await expect(dialogue).toHaveAccessibleDescription(AIDE_SITE_INTERVENTION);
    await expect(dialogue.getByText('Site actuel : Maison de campagne — Saint-Lô', { exact: true })).toBeVisible();
    await expect(dialogue.getByText(AIDE_MOTIF_CORRECTION, { exact: true })).toBeVisible();
    await nouveauSite(dialogue).selectOption({ label: 'Garage — Bayeux' });
    const motifApresAnnulation = `Facture ${emise.numero} annulée par son avoir total : les travaux ont eu lieu au garage`;
    await motifCorrection(dialogue).fill(motifApresAnnulation);
    const reponseApresAnnulation = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/interventions/${facturee.id}/site` && r.request().method() === 'POST');
    await bouton(dialogue, CORRIGER).click();
    const correction = await reponseApresAnnulation;
    expect(correction.status(), await correction.text()).toBe(200);
    await expect(dialogue).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: SUCCES_CORRECTION })).toHaveText(SUCCES_CORRECTION);
    await expect(carteFacturee).toContainText('Site : Garage (Bayeux)');
    expect((await siteLu(a, facturee.id))?.id).toBe(garage.id);
    const corrections = (await a.lire<Entree[]>(`/interventions/${facturee.id}/journal-saisies`)).filter((e) => e.action === 'SITE_CORRIGE');
    expect(corrections).toHaveLength(1);
    expect(corrections[0]).toMatchObject({ action: 'SITE_CORRIGE', motif: motifApresAnnulation, auteurNom: (session.user as { name: string }).name });
    // La facture annulée et son avoir gardent l'ancien lieu (pièces figées).
    const figees = (await a.lire<Piece[]>('/factures')).filter((f) => [facture.id, annulation.avoir.id].includes(f.id));
    expect(figees).toHaveLength(2);
    for (const piece of figees) expect(piece, `${piece.numero} : ancien lieu`).toMatchObject({ lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionCodePostal: '50000', lieuExecutionVille: 'Saint-Lô' });
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // Lot V-2/R0 : point V-2/R0 de l'avis de l'expert-comptable sur #914 (option Z1) ; carte du 15-12-2026 rédigée par Claude Code,
  // « Ne plus compter une facture à 0,00 € pour bloquer la correction d'un site ? », réponse de Nelson du 15-12-2026 (14:02:24
  // UTC) : « Oui, l'ignorer (petit lot) » (option : « Une facture émise à 0,00 € garde l'ancien lieu mais ne bloque plus : le
  // site se corrige avec un motif qui la cite. »). Intervention d'un particulier au site « Maison de campagne », dont la seule
  // facture émise, d'une visite offerte (1 × 0,00 € HT à 20 %), a copié ce site comme lieu ; elle ne s'annule pas (409 de l'API).
  // Liste des factures : la ligne montre 0,00 € TTC et « Aucun avoir possible : facture à 0,00 € », sans « Annuler la
  // facture » ni « Créer un avoir partiel ». Liste des interventions : « Corriger le site », aide du motif (citer le numéro de
  // chaque facture annulée ou émise à 0,00 €), motif qui cite le numéro de la facture ; réponse 200, message de réussite, carte
  // au nouveau site, journal `SITE_CORRIGE` avec ce motif ; la facture à 0,00 € reste émise, à l'ancien lieu. Lectures écartées :
  // un refus du serveur (état d'avant le lot, 409 sans voie de correction) ; une annulation offerte à l'écran pour la facture à
  // 0,00 € ; une correction qui réécrirait le lieu de la facture émise.
  test('corriger le site d’une intervention dont la seule facture émise est à 0,00 € (lot V-2/R0) : la liste des factures dit qu’aucun avoir n’est possible ; la correction passe avec un motif qui cite son numéro ; la facture à 0,00 € garde l’ancien lieu', async ({ connexion, request, session }) => {
    test.slow();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await a.envoyer<Client>('post', '/clients', { raisonSociale: `E2E V-2-R0 particulier ${suffixe}`, typeClient: 'PARTICULIER' }, 201);
    await a.envoyer<Site>('post', `/clients/${client.id}/sites`, { nom: 'Domicile', adresse: '4 rue du Particulier', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }, 201);
    const travaux = await a.envoyer<Site>('post', `/clients/${client.id}/sites`, { nom: 'Maison de campagne', adresse: '8 allée des Travaux', codePostal: '50000', ville: 'Saint-Lô' }, 201);
    const garage = await a.envoyer<Site>('post', `/clients/${client.id}/sites`, { nom: 'Garage', adresse: '21 chemin du Garage', codePostal: '14400', ville: 'Bayeux' }, 201);
    const visite = await intervention(a, { clientId: client.id, siteId: travaux.id, titre: `E2E V-2-R0 visite offerte ${suffixe}` });
    // Facture d'une visite offerte, émise par l'API (date de la prestation posée d'abord) : 0,00 € TTC, elle copie le site.
    const facture = await a.envoyer<Piece>('post', '/factures', {
      clientId: client.id, origine: 'INTERVENTION', interventionId: visite.id, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
      lignes: [{ designation: `Visite offerte E2E V-2-R0 ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 0, tauxTva: 20 }],
    }, 201);
    await a.envoyer('patch', `/factures/${facture.id}/brouillon`, { datePrestation: '15-03-2025' });
    const emise = await a.envoyer<Piece & { totalTtc: number }>('post', `/factures/${facture.id}/emettre`, {}, 200);
    expect(emise).toMatchObject({ statut: 'EMISE', totalTtc: 0, lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionVille: 'Saint-Lô' });
    const refusAnnulation = await a.envoyer<{ error: string }>('post', `/factures/${facture.id}/annuler`, {}, 409);
    expect(refusAnnulation.error).toBe('Une facture à 0,00 € ne s’annule pas : Iris n’émet pas d’avoir à 0,00 €. Elle reste émise, sans rien à payer.');

    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    // Liste des factures : 0,00 € TTC, aucun avoir possible, ni annulation ni avoir partiel offerts.
    await ouvrirFactures(page);
    const ligne = (await ligneDe(page, client.raisonSociale, emise.numero!)).first();
    await expect(ligne.locator('td').nth(4)).toHaveText(/^0,00\s€$/);
    await expect(ligne.getByText('Aucun avoir possible : facture à 0,00 €', { exact: true })).toBeVisible();
    await expect(ligne.getByRole('button', { name: 'Annuler la facture' })).toHaveCount(0);
    await expect(ligne.getByRole('button', { name: 'Créer un avoir partiel' })).toHaveCount(0);

    // Liste des interventions : la correction passe, avec un motif qui cite le numéro de la facture à 0,00 €.
    await page.goto('/interventions', { waitUntil: 'networkidle' });
    const carteVisite = carte(page, visite.titre);
    await expect(carteVisite).toContainText('Site : Maison de campagne (Saint-Lô)');
    await bouton(carteVisite, CORRIGER).click();
    const dialogue = dialogueCorrection(page, visite);
    await expect(dialogue).toBeVisible();
    await expect(dialogue).toHaveAccessibleDescription(AIDE_SITE_INTERVENTION);
    await expect(dialogue.getByText('Site actuel : Maison de campagne — Saint-Lô', { exact: true })).toBeVisible();
    await expect(dialogue.getByText(AIDE_MOTIF_CORRECTION, { exact: true })).toBeVisible();
    await nouveauSite(dialogue).selectOption({ label: 'Garage — Bayeux' });
    const motif = `Facture ${emise.numero} émise à 0,00 € à la maison de campagne : la visite a eu lieu au garage`;
    await motifCorrection(dialogue).fill(motif);
    const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/interventions/${visite.id}/site` && r.request().method() === 'POST');
    await bouton(dialogue, CORRIGER).click();
    const correction = await reponse;
    expect(correction.status(), await correction.text()).toBe(200);
    await expect(dialogue).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: SUCCES_CORRECTION })).toHaveText(SUCCES_CORRECTION);
    await expect(carteVisite).toContainText('Site : Garage (Bayeux)');
    expect((await siteLu(a, visite.id))?.id).toBe(garage.id);
    const corrections = (await a.lire<Entree[]>(`/interventions/${visite.id}/journal-saisies`)).filter((e) => e.action === 'SITE_CORRIGE');
    expect(corrections).toHaveLength(1);
    expect(corrections[0]).toMatchObject({ action: 'SITE_CORRIGE', motif, auteurNom: (session.user as { name: string }).name });
    // La facture à 0,00 € reste émise, à l'ancien lieu (pièce figée).
    const relue = (await a.lire<Piece[]>('/factures')).find((f) => f.id === facture.id);
    expect(relue, 'facture à 0,00 € relue').toMatchObject({ statut: 'EMISE', lieuExecutionAdresse: '8 allée des Travaux', lieuExecutionCodePostal: '50000', lieuExecutionVille: 'Saint-Lô' });
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });
});

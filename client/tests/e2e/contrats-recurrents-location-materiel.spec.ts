import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page, Request } from '@playwright/test';
import { test, expect, choisirClient, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot K-6c : location de matériel en propre, saisie comme un abonnement (catégorie S), à l'écran. Cadrage K-6c du 26-12-2026,
// dont la section « Révision après le contrôle avant le lot » fait foi (B1 : case à la conversion du devis ; B3 : catégorie S
// imposée, l'en-tête de la facture n'offre que S et la proposition).
// Décisions appliquées : réponse de Nelson du 25-12-2026 à Q-K6-4, « Oui, comme un abonnement » (conséquence affichée : « Les
// loyers se saisissent comme un abonnement, facturés en prestation de services ; la location simple seulement, sans option
// d'achat. ») ; réserve R-K6-1 de l'avis de l'expert-comptable sur le cadrage de K-6 (#1049) : « Toute facture d'échéance d'une
// location en propre est en catégorie S, quelle que soit la nature des lignes. » Textes d'écran : choix par défaut, à confirmer.
//
// Parcours critiques (catégorie d'opération d'une facture, mention obligatoire), dans Chromium, libellés en français, dates
// JJ-MM-AAAA, chaque écriture relue par l'API :
//  1. une assistante technique crée un abonnement coché depuis l'écran « Contrats récurrents » (case offerte pour un abonnement
//     seulement, avec son aide), la fiche dit « Location de matériel en propre : Oui », l'historique et le registre le disent ;
//     décochée par une modification motivée, la fiche dit « Non » ;
//  2. le brouillon de la facture d'échéance d'un abonnement coché aux lignes d'articles : la liste dit « Prestation de services
//     (imposée : location de matériel en propre) », l'en-tête n'offre que « Proposition d’après les lignes » et « Prestation de
//     services », avec l'aide ; le témoin non coché garde ses quatre choix et sa proposition « Livraison de biens » ; le contrat
//     facturé refuse alors la case (message du serveur à l'écran) ;
//  3. la conversion d'un devis signé en abonnement coche la case (décochée par défaut) : le corps envoyé la porte, le contrat
//     créé est coché.
// Données propres au fichier (clients, comptes, contrats et devis suffixés) : aucun autre parcours n'en dépend, ni lui d'un
// autre (parcours répartis en quatre parts, chacune sur sa base neuve). Les dates de 2025 sont des données de test.

// Textes de lib/locationMateriel.ts (apostrophe typographique).
const LIBELLE = 'Location de matériel en propre';
const AIDE = 'À cocher si votre société loue elle-même ce matériel au client et facture les loyers. Location simple seulement : le matériel reste la propriété de votre société, sans transfert ni réserve de propriété et sans option d’achat. Les factures sont en prestation de services (catégorie S), quelle que soit la nature des lignes. Désignez le bien loué dans chaque ligne (référence ou numéro de série).';
const AIDE_FIGEE = 'La case se fige, comme les autres options, dès que le contrat a une facture d’échéance.';
const AIDE_CATEGORIE_IMPOSEE = 'Facture d’une location de matériel en propre : prestation de services (catégorie S), quelle que soit la nature des lignes.';
const LIGNE_IMPOSEE = 'Catégorie d’opération : Prestation de services (imposée : location de matériel en propre)';
const OPTIONS_CATEGORIE = ['Proposition d’après les lignes', 'Livraison de biens', 'Prestation de services', 'Livraison de biens et prestation de services'];
// Message du serveur (contratsRecurrents/routes.ts) : contrat qui a une facture d'échéance.
const REFUS_CONTRAT_FACTURE = 'Ce contrat a une facture d’échéance : il ne se modifie plus.';
// Début du signal FE-2d-3a des clients de parcours (« B2B France » sans adresse électronique), affirmé ailleurs.
const DEBUT_SIGNAL_FE = 'Données manquantes pour la facture électronique : ';

type Compte = { id: string; name: string };
type Contrat = { id: string; libelle: string; updatedAt: string; locationMateriel: boolean; lignes: { id: string }[] };
type Piece = { id: string; statut: string; categorieOperation: string | null; categorieImposee?: string | null; contratRecurrentId?: string | null };
type Entree = { action: string; auteurId: string; motif: string | null; avant: Record<string, unknown> | null; apres: Record<string, unknown> | null };

// --- Appels à l'API (accès de secours) : préparation et relecture seulement ---
function outilsApi(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const lire = async <T>(chemin: string) => {
    const reponse = await request.get(`${api}${chemin}`, { headers });
    expect(reponse.ok(), `GET ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const envoyer = async <T>(methode: 'post' | 'put' | 'patch', chemin: string, data?: object, attendu?: number) => {
    const reponse = await request[methode](`${api}${chemin}`, { headers, data });
    if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    else expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(attendu);
    return reponse.json() as Promise<T>;
  };
  // Une pièce, cherchée de page en page dans la liste paginée (la base conservée en compte beaucoup).
  const piece = async (id: string): Promise<Piece> => {
    for (let page = 1; ; page += 1) {
      const { items, total } = await lire<{ items: Piece[]; total: number }>(`/factures?page=${page}&pageSize=100`);
      const trouvee = items.find((p) => p.id === id);
      if (trouvee) return trouvee;
      expect(page * 100 < total, `pièce ${id} absente de la liste`).toBeTruthy();
    }
  };
  const compte = (cle: string, role: string, suffixe: string) => envoyer<Compte>('post', '/users', { email: `k6c.${cle}.${suffixe}@iris.test`, name: `K6c ${cle} ${suffixe}`, role }, 201);
  return { lire, envoyer, piece, compte };
}
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

// --- Repères de l'écran ---
const liste = (portee: Page | Locator, nom: string | RegExp) => portee.getByRole('combobox', typeof nom === 'string' ? { name: nom, exact: true } : { name: nom });
const zone = (portee: Page | Locator, nom: string | RegExp) => portee.getByRole('textbox', typeof nom === 'string' ? { name: nom, exact: true } : { name: nom });
// La case porte son aide dans son libellé : désignée par le début de celui-ci.
const caseLocation = (portee: Page | Locator) => portee.getByRole('checkbox', { name: new RegExp(`^${LIBELLE}`) });
// Fiche : couples libellé (dt) et valeur (dd).
const fiche = async (page: Page) => Object.fromEntries(await page.locator('main dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? ''])));
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
// Registre : la ligne « client · type » d'un contrat, sous son titre.
const ligneRegistre = (page: Page, libelle: string) => page.locator('article').filter({ has: page.getByRole('heading', { name: libelle, exact: true }) }).locator('p').first();

// --- Écran des factures (modèle : en-tete-facture.spec.ts) ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
async function ligneDe(page: Page, raisonSociale: string, texte: string): Promise<Locator> {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  const ligne = page.locator('tbody tr', { hasText: raisonSociale }).filter({ hasText: texte });
  const presente = async () => {
    try { await expect(ligne.first()).toBeVisible({ timeout: 3_000 }); return true; } catch { return false; }
  };
  while (!(await presente())) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    expect(await suivante.isEnabled(), `pièce ${texte} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  return ligne;
}
// Textes en petit sous l'origine, sans le signal de la facture électronique.
const sousOrigine = (ligne: Locator) => ligne.locator('td').nth(3).locator('span').filter({ hasNotText: DEBUT_SIGNAL_FE });
const panneauEnTete = (page: Page) => page.getByRole('region', { name: 'En-tête de la facture', exact: true });
async function ouvrirEnTete(ligne: Locator) {
  const bouton = ligne.getByRole('button', { name: 'En-tête de la facture', exact: true });
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  const panneau = panneauEnTete(ligne.page());
  await expect(panneau.getByRole('heading', { level: 2 })).toHaveText('En-tête de la facture');
  return panneau;
}
const listeCategorie = (panneau: Locator) => panneau.getByRole('combobox', { name: 'Catégorie d’opération', exact: true });

// Abonnement mensuel à échoir de 2025, une ligne d'article (matériel), par l'API ; coché ou non.
async function abonnementParApi(a: ReturnType<typeof outilsApi>, clientId: string, libelle: string, designation: string, locationMateriel: boolean) {
  return a.envoyer<Contrat>('post', '/contrats-recurrents', {
    clientId, type: 'ABONNEMENT', libelle, dateDebut: '01-01-2025', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null,
    preavisMois: 1, regimeConsommateur: false, ...(locationMateriel ? { locationMateriel: true } : {}),
    lignes: [{ designation, nature: 'ARTICLE', quantite: '1', prixUnitaireHt: '49,90', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
  }, 201);
}
async function brouillonParApi(a: ReturnType<typeof outilsApi>, contratId: string, debut: string) {
  const apercu = await a.lire<{ totalHt: number }>(`/contrats-recurrents/${contratId}/echeances/${debut}/apercu-facture`);
  return a.envoyer<Piece>('post', `/contrats-recurrents/${contratId}/echeances/${debut}/facture`, { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), totalHtAttendu: apercu.totalHt }, 201);
}

test.describe('contrats récurrents : location de matériel en propre (lot K-6c)', () => {
  test.slow();

  // Écarte : une case offerte avant le choix du type ou pour une maintenance (le serveur la refuserait) ; une case cochée par
  // défaut ; une case perdue à l'envoi, sur la fiche, dans l'historique ou au registre ; une décoche non envoyée ou envoyée avec
  // d'autres champs ; une fiche qui afficherait le booléen.
  test('création par une assistante technique : la case n’est offerte que pour un abonnement, décochée, avec son aide ; cochée, elle part dans le corps, la fiche dit « Location de matériel en propre : Oui », l’historique « créé, location de matériel en propre » et le registre « · Abonnement · Location de matériel en propre » ; décochée avec un motif, seule elle part et la fiche dit « Non »', async ({ connexion, request, session, creerClient }) => {
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`K6C location ${suffixe}`, false);
    const assistante = await a.compte('at', 'ASSISTANTE_TECHNIQUE', suffixe);
    // Témoin du registre : abonnement non coché du même client.
    const temoin = await abonnementParApi(a, client.id, `Abonnement vendu K6C ${suffixe}`, `Groupe vendu K6C ${suffixe}`, false);

    const page = await connexion(assistante);
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Nouveau contrat récurrent' }).click();
    const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouveau contrat récurrent' }) });
    await expect(formulaire).toBeVisible();

    // Type non choisi, puis maintenance : pas de case. Abonnement : la case, décochée, avec son aide et la règle du gel.
    await expect(caseLocation(formulaire), 'type non choisi').toHaveCount(0);
    await liste(formulaire, 'Type').selectOption({ label: 'Maintenance' });
    await expect(caseLocation(formulaire), 'maintenance').toHaveCount(0);
    await liste(formulaire, 'Type').selectOption({ label: 'Abonnement' });
    await expect(caseLocation(formulaire)).toBeVisible();
    await expect(caseLocation(formulaire)).not.toBeChecked();
    await expect(formulaire).toContainText(`${LIBELLE}${AIDE} ${AIDE_FIGEE}`);

    const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/clients/${client.id}` && r.request().method() === 'GET');
    await choisirClient(page, client);
    expect((await lecture).status()).toBe(200);
    const libelle = `Location de la nacelle K6C ${suffixe}`;
    await zone(formulaire, 'Date de début (JJ-MM-AAAA)').first().fill('01-03-2099');
    await zone(formulaire, 'Libellé').fill(libelle);
    await liste(formulaire, 'Périodicité de facturation').selectOption({ label: 'Mensuelle' });
    await liste(formulaire, 'Terme').selectOption({ label: 'À échoir' });
    await liste(formulaire, 'Engagement').selectOption({ label: 'Sans engagement' });
    await formulaire.getByRole('textbox', { name: /^Préavis de résiliation \(mois\)/ }).fill('1');
    await liste(formulaire, /^Client consommateur ou non-professionnel/).selectOption({ label: 'Non' });
    await caseLocation(formulaire).check();
    const augmentation = await zone(formulaire, /^Augmentation annuelle/).inputValue();

    const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Créer le contrat' }).click();
    const reponse = await creation;
    expect(reponse.status(), await reponse.text()).toBe(201);
    expect(reponse.request().postDataJSON()).toEqual({
      clientId: client.id, type: 'ABONNEMENT', libelle, dateDebut: '01-03-2099', periodiciteFacturationMois: '1', terme: 'A_ECHOIR', tauxRemise: null, tauxAugmentation: augmentation,
      dureeEngagementMois: null, preavisMois: '1', regimeConsommateur: false, locationMateriel: true,
    });
    const contratId = (await reponse.json()).id as string;
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${contratId}`);
    await expect(page.getByRole('heading', { level: 1, name: libelle })).toBeVisible();
    expect((await fiche(page))[LIBELLE], 'fiche').toBe('Oui');
    expect((await a.lire<Contrat>(`/contrats-recurrents/${contratId}`)).locationMateriel, 'API : coché').toBe(true);
    const [creationLue] = await a.lire<Entree[]>(`/contrats-recurrents/${contratId}/journal-saisies`);
    expect([creationLue.action, creationLue.auteurId, creationLue.apres?.locationMateriel]).toEqual(['CREATION', assistante.id, true]);
    await expect(historique(page).locator('li')).toHaveCount(1);
    await expect(historique(page).locator('li').first()).toContainText(`Contrat « ${libelle} » créé, location de matériel en propre, sans ligne.`);

    // Registre : la location de matériel le dit après le type ; le témoin non coché, non.
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await expect(ligneRegistre(page, libelle)).toHaveText(`${client.raisonSociale} · Abonnement · ${LIBELLE}`);
    await expect(ligneRegistre(page, temoin.libelle)).toHaveText(`${client.raisonSociale} · Abonnement`);

    // Modification motivée : la case décochée part seule, avec le motif et la version lue ; fiche « Non », historique.
    const version = (await a.lire<Contrat>(`/contrats-recurrents/${contratId}`)).updatedAt;
    await page.goto(`/contrats-recurrents/${contratId}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
    await expect(edition).toBeVisible();
    await expect(caseLocation(edition)).toBeChecked();
    await caseLocation(edition).uncheck();
    const motif = 'Matériel finalement vendu au client';
    await zone(edition, 'Motif (obligatoire)').fill(motif);
    const modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    const modifiee = await modification;
    expect(modifiee.status(), await modifiee.text()).toBe(200);
    expect(modifiee.request().postDataJSON()).toEqual({ locationMateriel: false, motif, expectedUpdatedAt: version });
    await expect(edition).toHaveCount(0);
    await expect.poll(async () => (await fiche(page))[LIBELLE]).toBe('Non');
    expect((await a.lire<Contrat>(`/contrats-recurrents/${contratId}`)).locationMateriel, 'API : décoché').toBe(false);
    await expect(historique(page).locator('li')).toHaveCount(2);
    await expect(historique(page).locator('li').first()).toContainText(`${LIBELLE} : Oui → Non`);
    await expect(historique(page).locator('li').first()).toContainText(`Motif : ${motif}`);
  });

  // Lignes d'articles des deux contrats : sans la case, la proposition serait « Livraison de biens ». Écarte : B ou M offertes
  // sur la facture d'une location de matériel (le serveur les refuse) ; la proposition ou « (choix) » affichés à sa place dans la
  // liste ; l'aide de la catégorie imposée absente, ou montrée sur une facture ordinaire ; le témoin privé de ses choix ; un
  // enregistrement de S qui enverrait d'autres champs ; le gel de la case muet à l'écran.
  test('brouillon de la facture d’échéance d’un abonnement coché aux lignes d’articles : la liste dit « Prestation de services (imposée : location de matériel en propre) », l’en-tête n’offre que la proposition et « Prestation de services », avec l’aide ; S s’enregistre seule ; le témoin non coché garde ses quatre choix et sa proposition « Livraison de biens » ; la case du contrat facturé est refusée à l’écran', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`K6C échéance ${suffixe}`);
    const clientTemoin = await creerClient(`K6C échéance témoin ${suffixe}`);
    const location = await abonnementParApi(a, client.id, `Location du chariot K6C ${suffixe}`, `Chariot élévateur loué K6C ${suffixe}`, true);
    const temoin = await abonnementParApi(a, clientTemoin.id, `Vente du chariot K6C ${suffixe}`, `Chariot élévateur vendu K6C ${suffixe}`, false);
    expect([location.locationMateriel, temoin.locationMateriel]).toEqual([true, false]);
    const brouillon = await brouillonParApi(a, location.id, '2025-01-01');
    const brouillonTemoin = await brouillonParApi(a, temoin.id, '2025-01-01');
    expect([(await a.piece(brouillon.id)).categorieImposee, (await a.piece(brouillonTemoin.id)).categorieImposee], 'catégorie imposée lue par l’API').toEqual(['S', null]);

    const page = await connexion('SA');
    const patchs: unknown[] = [];
    page.on('request', (r: Request) => { if (r.method() === 'PATCH' && /^\/api\/factures\/[^/]+\/brouillon$/.test(new URL(r.url()).pathname)) patchs.push(r.postDataJSON()); });
    await ouvrirFactures(page);

    // Sans ouvrir le panneau : la catégorie imposée sous l'origine.
    const ligne = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(ligne).toHaveCount(1);
    await expect(sousOrigine(ligne)).toHaveText(['Période couverte : du 01-01-2025 au 31-01-2025', LIGNE_IMPOSEE]);

    // En-tête : la proposition (lignes en prestations) et « Prestation de services » seulement, avec l'aide.
    const panneau = await ouvrirEnTete(ligne);
    await expect(panneau.getByText('Proposition d’après les lignes : Prestation de services', { exact: true })).toBeVisible();
    await expect(listeCategorie(panneau).locator('option')).toHaveText(['Proposition d’après les lignes', 'Prestation de services']);
    await expect(listeCategorie(panneau)).toHaveValue('');
    await expect(panneau.getByText(AIDE_CATEGORIE_IMPOSEE, { exact: true })).toBeVisible();
    await listeCategorie(panneau).selectOption({ label: 'Prestation de services' });
    const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/brouillon` && r.request().method() === 'PATCH');
    await panneau.getByRole('button', { name: 'Enregistrer l’en-tête', exact: true }).click();
    const enregistre = await reponse;
    expect(enregistre.status(), await enregistre.text()).toBe(200);
    expect(patchs, 'la catégorie seule').toEqual([{ categorieOperation: 'S' }]);
    await expect(panneau.getByRole('status')).toHaveText('En-tête enregistré.');
    await expect(panneau.getByRole('alert')).toHaveCount(0);
    await expect(listeCategorie(panneau)).toHaveValue('S');
    await expect(sousOrigine(ligne)).toHaveText(['Période couverte : du 01-01-2025 au 31-01-2025', LIGNE_IMPOSEE]);
    expect((await a.piece(brouillon.id)).categorieOperation, 'API : S enregistrée').toBe('S');
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(panneauEnTete(page)).toHaveCount(0);

    // Témoin non coché : proposition « Livraison de biens », quatre choix, sans l'aide de la catégorie imposée.
    const ligneTemoin = await ligneDe(page, clientTemoin.raisonSociale, 'Brouillon');
    await expect(ligneTemoin).toHaveCount(1);
    await expect(sousOrigine(ligneTemoin)).toHaveText(['Période couverte : du 01-01-2025 au 31-01-2025', 'Catégorie d’opération : Livraison de biens (proposition)']);
    const panneauTemoin = await ouvrirEnTete(ligneTemoin);
    await expect(panneauTemoin.getByText('Proposition d’après les lignes : Livraison de biens', { exact: true })).toBeVisible();
    await expect(listeCategorie(panneauTemoin).locator('option')).toHaveText(OPTIONS_CATEGORIE);
    await expect(panneauTemoin.getByText(AIDE_CATEGORIE_IMPOSEE, { exact: true })).toHaveCount(0);
    await panneauTemoin.getByRole('button', { name: 'Fermer', exact: true }).click();

    // Contrat facturé : la case décochée est refusée par le serveur, dont le message s'affiche ; le contrat reste coché.
    await page.goto(`/contrats-recurrents/${location.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: location.libelle })).toBeVisible();
    expect((await fiche(page))[LIBELLE]).toBe('Oui');
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
    await expect(caseLocation(edition)).toBeChecked();
    await caseLocation(edition).uncheck();
    await zone(edition, 'Motif (obligatoire)').fill('Matériel vendu au client');
    const refus = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${location.id}` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    expect((await refus).status()).toBe(409);
    await expect(edition.getByRole('alert')).toHaveText(REFUS_CONTRAT_FACTURE);
    expect((await a.lire<Contrat>(`/contrats-recurrents/${location.id}`)).locationMateriel, 'API : toujours coché').toBe(true);
  });

  // Écarte (B1) : une case absente de la conversion (le contrat naîtrait non coché, et sa première facture le figerait avant
  // qu'on puisse la cocher) ; une case cochée par défaut ; une case cochée perdue à l'envoi ou à la création du contrat.
  test('conversion d’un devis signé en abonnement : la case « Location de matériel en propre » est offerte, décochée, avec son aide ; cochée, le corps envoyé porte locationMateriel vrai et le contrat créé est coché, ce que dit sa fiche', async ({ connexion, request, session, creerClient }) => {
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const an = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric' }).format(new Date())) + 1;
    const client = await creerClient(`K6C conversion ${suffixe}`, true);
    const assistante = await a.compte('at.conversion', 'ASSISTANTE_TECHNIQUE', suffixe);
    const objet = `Location de la mini-pelle K6C ${suffixe}`;
    const devis = await a.envoyer<{ id: string }>('post', '/devis', {
      clientId: client.id, objet, acompteExige: false,
      lignes: [{ designation: 'Livraison de la mini-pelle', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 45, tauxTva: 20 }],
      abonnement: {
        periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, preavisMois: 1, tauxAugmentation: '0', dateDebutPrevue: `01-03-${an}`,
        lignes: [{ designation: `Mini-pelle louée K6C ${suffixe}`, nature: 'ARTICLE', quantite: '1', prixUnitaireHt: '100', tauxTva: '20' }],
      },
    }, 201);
    await a.envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
    await a.envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E K-6c', confirme: true });

    const page = await connexion(assistante);
    await page.goto('/devis', { waitUntil: 'networkidle' });
    const ligne = page.locator('li', { hasText: objet });
    await ligne.getByRole('button', { name: 'Créer l’abonnement', exact: true }).click();
    const dialogue = page.getByRole('dialog', { name: 'Créer l’abonnement du devis' });
    await expect(dialogue).toBeVisible();
    await expect(caseLocation(dialogue)).toBeVisible();
    await expect(caseLocation(dialogue)).not.toBeChecked();
    await expect(dialogue).toContainText(`${LIBELLE}${AIDE}`);
    await liste(dialogue, /^Client consommateur ou non-professionnel/).selectOption({ label: 'Non' });
    await caseLocation(dialogue).check();
    const [requete] = await Promise.all([
      page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === `/api/devis/${devis.id}/convertir`),
      dialogue.getByRole('button', { name: 'Créer l’abonnement', exact: true }).click(),
    ]);
    expect(requete.postDataJSON()).toEqual({ cible: 'ABONNEMENT', titre: objet, regimeConsommateur: false, locationMateriel: true });
    await expect(dialogue).toHaveCount(0);
    await expect(ligne).toContainText('Abonnement issu de ce devis');
    const lu = (await a.lire<{ id: string; conversions: { cibleType: string; cibleId: string }[] }[]>('/devis')).find((d) => d.id === devis.id);
    const cible = lu?.conversions.find((c) => c.cibleType === 'ABONNEMENT')?.cibleId;
    expect(cible, 'abonnement créé').toBeTruthy();
    const contrat = await a.lire<Contrat & { type: string }>(`/contrats-recurrents/${cible}`);
    expect([contrat.type, contrat.libelle, contrat.locationMateriel]).toEqual(['ABONNEMENT', objet, true]);
    await page.goto(`/contrats-recurrents/${cible}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: objet })).toBeVisible();
    expect((await fiche(page))[LIBELLE]).toBe('Oui');
  });
});

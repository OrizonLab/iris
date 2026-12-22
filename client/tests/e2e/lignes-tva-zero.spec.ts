import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, choisirClient, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot FE-2b-2, écrans de l'unité et du cas de TVA à 0 % des lignes de facture (cadrage FE-2b-2 v2, § 2 et § 8.2, scénarios 1
// à 8 ; contrat commun du lot, § 2 ; décisions D1 à D14 du cadrage). Le serveur est celui de FE-2b-1 (#859) ; les écrans
// affichent ses refus tels quels. Réponses de Nelson du 13-12-2026 : FE-2b Q1 A (au plus un cas par facture ; déjà appliquée) ;
// Q3 A et Q4 A, lots prévus, jusqu'auxquels restaient appliquées Q3 B (unité non imprimée) et Q4 B (unité d'une ligne d'échéance
// vide à la création) ; Q4 A est appliquée depuis le lot CR-S1 (unité « période » dès la création d'une ligne d'échéance,
// scénario 6 inversé) ;
// choix par défaut du cadrage, à confirmer : MB-1 à MB-10 (dont MB-3, « code d’unité », MB-6, panneau sur toute pièce, MB-8,
// phrase de l'avoir, MB-9, champs de TVA des seules lignes à 0 %). FE-2b Q2 : réponse A de Nelson du 13-12-2026 (« Q2:A ») ;
// correctif FE-2b Q2 A (cadrage v2 du 13-12-2026) : le mélange, à 0 %, de lignes avec et sans cas est refusé à la création et
// à l'émission, et signalé dans le panneau d'un brouillon mêlé (MQ-1 et MQ-2, choix par défaut, à confirmer ; parcours du
// brouillon mêlé). Lot FE-2d-1 (cadrage FE-2d-1 v2 du 13-12-2026, § 2.1, § 2.3 et § 2.5 ; critères 1 et 7 ; réponse de
// Nelson du 13-12-2026, « Refus toujours actif », option (b) de l'avis sur #880) : l'émission d'une facture dont une
// ligne à 0 % est sans cas est refusée (409), et le panneau d'un tel brouillon le signale, avec un ajout quand la liste des
// cas actifs est vide ; textes réécrits (N-24 et N6 de #881). Toute pièce émise ici porte donc un cas sur ses lignes à 0 %
// (scénario 7 compris) ; dernier parcours.
//
// Parcours dans Chromium, libellés français, dates JJ-MM-AAAA. Aucun montant ne change (cadrage FE-2b, § 6) : les montants
// saisis ici ne servent qu'à créer des pièces valides. Base conservée : libellés, unités et clients suffixés ; un cas ne se
// supprime pas (M-3) : chaque parcours retire ses cas des brouillons qui restent (PATCH), puis les désactive, et supprime ses
// codes d'unité, même en échec. L'état vide de la page se vérifie sur des réponses interceptées (`page.route`), la base
// gardant les cas des passages précédents. Les données de test (« heure … » → HUR, « jour … » → DAY) ne sont pas des règles.

// Textes du cadrage (§ 2.1 à 2.4) et du contrat, apostrophe typographique.
const AIDE_CAS_AE = 'La mention doit contenir « Autoliquidation ». Un contrat de sous-traitance unique est autoliquidé en entier ; Iris ne vérifie pas le rattachement des lignes aux contrats.';
const AIDE_UNITES = 'L’unité est comparée au texte exact, majuscules comprises : saisissez chaque graphie employée, par exemple « heure » et « Heure ».';
const VIDE_CAS = 'Aucun cas saisi : le contenu se saisit à l’installation, sur avis du cabinet.';
const VIDE_UNITES = 'Aucun code d’unité saisi : le contenu se saisit à l’installation, sur avis du cabinet.';
// Aide relue par FE-2d-1 au regard de N-24 (cadrage v2, § 2.3, texte non fixé par le cadrage ; choix d'affichage par défaut, à
// confirmer) : texte de client/src/lib/lignesEtTva.ts ; « non renseigné » est l'option vide du choix du cas.
const AIDE_UN_CAS_PAR_FACTURE = 'Une facture porte au plus un cas de TVA à 0 % : pour changer de cas, passez les autres lignes à « non renseigné », puis indiquez le nouveau cas sur chaque ligne à 0 %.';
const PHRASE_BROUILLON = 'Unité et cas de TVA à 0 % modifiables tant que la pièce est un brouillon ; ils sont copiés à l’émission.';
const PHRASE_COPIES = 'Données copiées à l’émission : une modification ultérieure des réglages ne les change pas.';
// Signal du panneau d'un brouillon mêlé (correctif FE-2b Q2 A, MQ-2) ou dont une ligne à 0 % est sans cas (FE-2d-1) : un même
// texte, réécrit par FE-2d-1 (cadrage v2, § 2.5, N-24 ; choix par défaut, à confirmer).
const SIGNAL_MELANGE_CAS = 'L’émission sera refusée : indiquez sur chaque ligne à 0 % le cas qui la justifie (le même pour toute la facture).';
const SIGNAL_SANS_CAS = SIGNAL_MELANGE_CAS;
const CAS_LISTE_INDISPONIBLE = 'Liste des cas de TVA à 0 % indisponible : actualisez avant de choisir un cas.';
const CATEGORIES = ['Catégorie…', 'Exonération (E)', 'Autoliquidation (AE)', 'Livraison intracommunautaire (K)', 'Export (G)', 'Hors champ (O)', 'Taux zéro (Z)'];
// Messages du serveur (server/src/domaines/tvaZeroUnites/metier.ts et routes.ts, factures/routesLignes.ts).
const REFUS_MENTION_AE = 'La mention d’un cas de catégorie Autoliquidation (AE) doit contenir « Autoliquidation ».';
const DOUBLON_UNITE = 'Un code d’unité existe déjà pour cette unité.';
const SEUL_UN_BROUILLON = 'Seul un brouillon se modifie.';
// Correctif FE-2b Q2 A (server/src/domaines/factures/lignesTva.ts ; MQ-1) : création 400, émission 409 ; texte réécrit par
// FE-2d-1 (cadrage v2, § 2.5, N-24). FE-2d-1 (§ 2.1) : refus de l'émission d'une facture dont une ligne à 0 % est sans cas.
const REFUS_MELANGE_CAS = 'Une facture ne mêle pas, à 0 %, des lignes avec et sans cas de TVA à 0 % : indiquez sur chaque ligne à 0 % le cas qui la justifie (le même pour toute la facture), ou facturez à part l’opération qui relève d’un autre cas.';
const REFUS_SANS_CAS = 'Chaque ligne à 0 % porte le cas de TVA à 0 % qui la justifie : indiquez-le (le même pour toute la facture) ; si aucun cas ne convient, l’administration l’ajoute dans « TVA à 0 % et unités ».';
const MENU_ADMINISTRATION = ['Prêt à facturer', 'Factures', 'Règlements', 'Mentions & CGV', 'Plan comptable', 'TVA à 0 % et unités'];

type Compte = { id: string; name: string };
type Cas = { id: string; libelle: string; tvaCategorie: string; tvaMotifCode: string | null; tvaMotifTexte: string | null; tvaMention: string; actif: boolean; updatedAt: string };
type CodeUnite = { id: string; unite: string; uniteCode: string };
type LigneLue = {
  id: string; ordre: number; designation: string; tauxTva: number; unite: string | null; uniteCode: string | null; casTvaZeroId: string | null;
  tvaCategorie: string | null; tvaMotifCode: string | null; tvaMotifTexte: string | null; tvaMention: string | null;
};
type Piece = { id: string; numero: string | null; statut: string; type: string; creeParType?: string | null; lignes: LigneLue[] };

// --- Appels à l'API (accès de secours, ou jeton d'un compte) ---
type Api = {
  lire: <T>(chemin: string) => Promise<T>;
  envoyer: <T>(methode: 'post' | 'put' | 'patch' | 'delete', chemin: string, data?: object, attendu?: number) => Promise<T>;
};
function outilsApi(request: APIRequestContext, token: string): Api {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    lire: async <T>(chemin: string) => {
      const reponse = await request.get(`${api}${chemin}`, { headers });
      expect(reponse.ok(), `GET ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
    envoyer: async <T>(methode: 'post' | 'put' | 'patch' | 'delete', chemin: string, data?: object, attendu?: number) => {
      const reponse = await request[methode](`${api}${chemin}`, { headers, data });
      if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      else expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(attendu);
      const texte = await reponse.text();
      return (texte ? JSON.parse(texte) : null) as T;
    },
  };
}
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;
const creerCompte = (a: Api, suffixe: string, cle: string, role: string) =>
  a.envoyer<Compte>('post', '/users', { email: `fe2b2.${cle}.${suffixe}@iris.test`, name: `FE2b2 ${cle} ${suffixe}`, role });

// Cas de parcours (textes de test, et non textes proposés par Iris).
const motifAe = 'Autoliquidation, article 283-2 nonies du CGI (parcours E2E)';
const donneesAe = (suffixe: string, libelle = `Autoliquidation E2E ${suffixe}`) => ({
  libelle, tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: motifAe, tvaMention: `Autoliquidation : TVA due par le preneur (E2E ${suffixe})`,
});
const donneesK = (suffixe: string) => ({
  libelle: `Livraison UE E2E ${suffixe}`, tvaCategorie: 'K', tvaMotifCode: 'VATEX-EU-IC',
  tvaMotifTexte: 'Livraison intracommunautaire exonérée, article 262 ter I du CGI (parcours E2E)', tvaMention: `Exonération de TVA, article 262 ter I du CGI (E2E ${suffixe})`,
});
const optionCas = (cas: { libelle: string }, categorie: string) => `${cas.libelle} — ${categorie}`;

// Une pièce, cherchée de page en page dans la liste paginée de l'API (la base conservée en compte beaucoup).
async function lirePiece(a: Api, id: string): Promise<Piece> {
  for (let page = 1; ; page += 1) {
    const { items, total } = await a.lire<{ items: Piece[]; total: number }>(`/factures?page=${page}&pageSize=100`);
    const trouvee = items.find((piece) => piece.id === id);
    if (trouvee) return trouvee;
    expect(page * 100 < total, `pièce ${id} absente de la liste`).toBeTruthy();
  }
}
async function brouillonParApi(a: Api, clientId: string, motif: string, lignes: object[]) {
  return a.envoyer<Piece>('post', '/factures', { clientId, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes }, 201);
}

// Remise en état : les cas du passage sont retirés des brouillons qui restent (PATCH), puis désactivés ; les codes d'unité
// du passage sont supprimés. Appelée dans un finally, avec l'accès de secours.
async function remettreEnEtat(a: Api, casIds: string[], brouillonIds: string[], codeIds: string[]) {
  for (const id of brouillonIds) {
    const piece = await lirePiece(a, id);
    if (piece.statut !== 'BROUILLON') continue;
    for (const ligne of piece.lignes) {
      if (ligne.casTvaZeroId && casIds.includes(ligne.casTvaZeroId)) await a.envoyer('patch', `/factures/${id}/lignes/${ligne.id}`, { casTvaZeroId: null });
    }
  }
  const tous = await a.lire<Cas[]>('/cas-tva-zero');
  for (const id of casIds) {
    const cas = tous.find((c) => c.id === id);
    if (cas?.actif) await a.envoyer('put', `/cas-tva-zero/${id}`, { actif: false, expectedUpdatedAt: cas.updatedAt });
  }
  const codes = await a.lire<CodeUnite[]>('/correspondances-unites');
  for (const id of codeIds) if (codes.some((c) => c.id === id)) await a.envoyer('delete', `/correspondances-unites/${id}`);
}

// --- Écran des factures ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// La ligne d'une pièce, cherchée de page en page (modèle : assistante-technique-factures.spec.ts).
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
const panneauLignes = (page: Page) => page.getByRole('region', { name: 'Lignes et TVA', exact: true });
// Ouvre le panneau « Lignes et TVA » d'une ligne de la liste (bouton « Lignes et TVA de <pièce> », aria-expanded).
async function ouvrirPanneau(ligne: Locator, libellePiece: string) {
  const bouton = ligne.getByRole('button', { name: `Lignes et TVA de ${libellePiece}`, exact: true });
  await expect(bouton).toHaveAttribute('aria-expanded', 'false');
  await expect(bouton).toHaveAttribute('aria-controls', 'lignes-et-tva');
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  const panneau = panneauLignes(ligne.page());
  await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`Lignes et TVA de ${libellePiece}`);
  return panneau;
}
// Copies d'une pièce qui n'est pas un brouillon : par ligne, les couples libellé (dt) et valeur (dd).
const copiesDuPanneau = (panneau: Locator) => panneau.locator('ol > li').evaluateAll((lis) => lis.map((li) => (
  Array.from(li.querySelectorAll('dt')).map((dt) => [(dt.textContent || '').trim(), (dt.nextElementSibling?.textContent || '').trim()])
)));
async function emettreDepuisLaListe(page: Page, ligne: Locator, id: string) {
  const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${id}/emettre` && r.request().method() === 'POST');
  await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
  const emission = await reponse;
  expect(emission.status(), await emission.text()).toBe(200);
  const emise = await emission.json() as Piece;
  await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
  return emise;
}

// --- Page « TVA à 0 % et unités » ---
const sectionCas = (page: Page) => page.getByRole('region', { name: 'Cas de TVA à 0 %', exact: true });
const sectionUnites = (page: Page) => page.getByRole('region', { name: 'Codes d’unité', exact: true });
const rangCas = (page: Page, libelle: string) => sectionCas(page).locator('tbody tr').filter({ has: page.getByRole('cell', { name: libelle, exact: true }) });
const rangUnite = (page: Page, unite: string) => sectionUnites(page).locator('tbody tr').filter({ has: page.getByRole('cell', { name: unite, exact: true }) });
const cellules = (rang: Locator) => rang.locator('td').evaluateAll((tds) => tds.slice(0, -1).map((td) => (td.textContent || '').trim()));

// --- Largeur (scénario 8) : comme contrats-recurrents-facture-echeance.spec.ts, scénario 14 ---
const largeurs = (page: Page) => page.evaluate(() => {
  const main = document.querySelector('main')!;
  return { page: document.documentElement.scrollWidth, main: main.scrollWidth - main.clientWidth };
});
async function tientDansLaLargeur(page: Page, bloc: Locator, quoi: string) {
  const cadre = await bloc.evaluate((e) => { const r = e.getBoundingClientRect(); return { gauche: r.left, droite: r.right, deborde: e.scrollWidth - e.clientWidth }; });
  expect(cadre.gauche, `${quoi} : bord gauche dans l’écran`).toBeGreaterThanOrEqual(0);
  expect(cadre.droite, `${quoi} : bord droit dans les 375 px`).toBeLessThanOrEqual(375);
  expect(cadre.deborde, `${quoi} : contenu plus large que son cadre`).toBeLessThanOrEqual(0);
  const apres = await largeurs(page);
  expect(apres.main, `${quoi} : zone principale élargie`).toBeLessThanOrEqual(0);
  expect(apres.page, `${quoi} : défilement horizontal de la page`).toBeLessThanOrEqual(375);
}

test.describe('unité et cas de TVA à 0 % des lignes de facture : écrans (FE-2b-2)', () => {
  // Scénario 1 (C3, D1 à D4, D9, D12) : page, réglages et journal.
  test('l’administrateur ouvre « TVA à 0 % et unités » depuis la Facturation, saisit un cas AE (mention sans « Autoliquidation » refusée, puis acceptée) et un code d’unité (doublon refusé, puis supprimé) ; le journal nomme les champs en clair', async ({ connexion, request, session }) => {
    test.slow();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const admin = await creerCompte(a, suffixe, 'admin', 'ADMIN');
    const libelle = `Sous-traitance BTP E2E ${suffixe}`;
    const mention = `Autoliquidation : TVA due par le preneur (E2E ${suffixe})`;
    const unite = `heure ${suffixe}`;
    const casIds: string[] = [];
    const codeIds: string[] = [];
    try {
      const page = await connexion(admin);
      // État vide, sur des réponses interceptées : la base conservée garde les cas des passages précédents.
      await page.route((url) => url.pathname === '/api/cas-tva-zero', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.fallback()));
      await page.route((url) => url.pathname === '/api/correspondances-unites', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.fallback()));
      await page.goto('/tva-zero-et-unites', { waitUntil: 'networkidle' });
      await expect(sectionCas(page).getByText(VIDE_CAS, { exact: true })).toBeVisible();
      await expect(sectionUnites(page).getByText(VIDE_UNITES, { exact: true })).toBeVisible();
      await expect(sectionCas(page).locator('table')).toHaveCount(0);
      await page.unrouteAll();

      // Un cas Z, saisi par l'API : son code VATEX et son motif se lisent « Sans objet » (BR-Z-10).
      const z = await a.envoyer<Cas>('post', '/cas-tva-zero', { libelle: `Taux zéro E2E ${suffixe}`, tvaCategorie: 'Z', tvaMotifCode: null, tvaMotifTexte: null, tvaMention: 'Taux zéro (parcours E2E)' }, 201);
      casIds.push(z.id);

      // Entrée du menu (D1) : Facturation, juste après « Plan comptable ».
      await page.goto('/', { waitUntil: 'networkidle' });
      const facturation = page.locator('#menu-principal [role="group"][aria-label="Facturation"]');
      await expect(facturation.getByRole('link')).toHaveText(MENU_ADMINISTRATION);
      await facturation.getByRole('link', { name: 'TVA à 0 % et unités', exact: true }).click();
      await expect(page).toHaveURL(/\/tva-zero-et-unites$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('TVA à 0 % et unités');
      await expect(sectionCas(page).getByRole('heading', { level: 2 })).toHaveText('Cas de TVA à 0 %');
      await expect(sectionUnites(page).getByRole('heading', { level: 2 })).toHaveText('Codes d’unité');
      await expect(page.getByRole('alert')).toHaveCount(0);
      expect(await cellules(rangCas(page, z.libelle))).toEqual([z.libelle, 'Taux zéro (Z)', 'Sans objet', 'Sans objet', 'Taux zéro (parcours E2E)', 'Actif']);

      // Nouveau cas : les catégories « libellé (code) », sans S ; sous Z, ni code VATEX ni motif ; sous AE, les deux codes
      // de l'autoliquidation (categories[].codesVatex, N-11) et le texte d'aide AE.
      await sectionCas(page).getByRole('button', { name: 'Ajouter un cas', exact: true }).click();
      const formulaire = sectionCas(page).getByRole('form', { name: 'Nouveau cas de TVA à 0 %' });
      await formulaire.getByLabel('Libellé', { exact: true }).fill(libelle);
      const categorie = formulaire.getByRole('combobox', { name: 'Catégorie', exact: true });
      await expect(categorie.locator('option')).toHaveText(CATEGORIES);
      await categorie.selectOption({ label: 'Taux zéro (Z)' });
      await expect(formulaire.getByRole('combobox', { name: 'Code VATEX', exact: true })).toHaveCount(0);
      await expect(formulaire.getByLabel('Motif d’exonération', { exact: true })).toHaveCount(0);
      await expect(formulaire.getByText(AIDE_CAS_AE, { exact: true })).toHaveCount(0);
      await categorie.selectOption({ label: 'Autoliquidation (AE)' });
      await expect(formulaire.getByText(AIDE_CAS_AE, { exact: true })).toBeVisible();
      const codeVatex = formulaire.getByRole('combobox', { name: 'Code VATEX', exact: true });
      await expect(codeVatex.locator('option')).toHaveText(['Code VATEX…', 'VATEX-EU-AE', 'VATEX-FR-AE']);
      await expect(codeVatex).toHaveValue('');
      await codeVatex.selectOption('VATEX-EU-AE');
      await formulaire.getByLabel('Motif d’exonération', { exact: true }).fill(motifAe);
      await formulaire.getByRole('textbox', { name: 'Mention imprimée', exact: true }).fill(`TVA due par le preneur (E2E ${suffixe})`);
      const refus = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/cas-tva-zero' && r.request().method() === 'POST');
      await formulaire.getByRole('button', { name: 'Enregistrer le cas', exact: true }).click();
      expect((await refus).status()).toBe(400);
      await expect(sectionCas(page).getByRole('alert')).toHaveText(REFUS_MENTION_AE);
      await expect(formulaire).toBeVisible();
      expect((await a.lire<Cas[]>('/cas-tva-zero')).filter((c) => c.libelle === libelle), 'aucun cas écrit').toEqual([]);
      await formulaire.getByRole('textbox', { name: 'Mention imprimée', exact: true }).fill(mention);
      const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/cas-tva-zero' && r.request().method() === 'POST');
      await formulaire.getByRole('button', { name: 'Enregistrer le cas', exact: true }).click();
      const reponse = await creation;
      expect(reponse.status(), await reponse.text()).toBe(201);
      const cree = await reponse.json() as Cas;
      casIds.push(cree.id);
      expect(reponse.request().postDataJSON()).toEqual({ libelle, tvaCategorie: 'AE', tvaMotifCode: 'VATEX-EU-AE', tvaMotifTexte: motifAe, tvaMention: mention });
      await expect(sectionCas(page).getByRole('status')).toHaveText(`Cas « ${libelle} » ajouté.`);
      await expect(sectionCas(page).getByRole('alert')).toHaveCount(0);
      await expect(formulaire).toHaveCount(0);
      expect(await cellules(rangCas(page, libelle))).toEqual([libelle, 'Autoliquidation (AE)', 'VATEX-EU-AE', motifAe, mention, 'Actif']);
      await expect(rangCas(page, libelle).getByRole('button', { name: `Modifier le cas ${libelle}`, exact: true })).toBeVisible();
      await expect(rangCas(page, libelle).getByRole('button', { name: `Désactiver le cas ${libelle}`, exact: true })).toBeVisible();

      // Code d'unité : saisi par son code dans la liste officielle (datalist), doublon refusé avec le message de l'API.
      await expect(sectionUnites(page)).toContainText(AIDE_UNITES);
      await sectionUnites(page).getByRole('button', { name: 'Ajouter un code d’unité', exact: true }).click();
      let formUnite = sectionUnites(page).getByRole('form', { name: 'Nouveau code d’unité' });
      await formUnite.getByLabel('Unité', { exact: true }).fill(unite);
      const champCode = formUnite.getByLabel('Code d’unité', { exact: true });
      await expect(champCode).toHaveAttribute('list', 'codes-unite-officiels');
      await expect(page.locator('datalist#codes-unite-officiels option[value="HUR"]')).toHaveCount(1);
      await champCode.fill('HUR');
      const ajout = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/correspondances-unites' && r.request().method() === 'POST');
      await formUnite.getByRole('button', { name: 'Enregistrer le code d’unité', exact: true }).click();
      const reponseAjout = await ajout;
      expect(reponseAjout.status(), await reponseAjout.text()).toBe(201);
      codeIds.push((await reponseAjout.json() as CodeUnite).id);
      await expect(sectionUnites(page).getByRole('status')).toHaveText(`Code d’unité « ${unite} » ajouté.`);
      expect(await cellules(rangUnite(page, unite))).toEqual([unite, 'HUR']);
      await sectionUnites(page).getByRole('button', { name: 'Ajouter un code d’unité', exact: true }).click();
      formUnite = sectionUnites(page).getByRole('form', { name: 'Nouveau code d’unité' });
      await formUnite.getByLabel('Unité', { exact: true }).fill(unite);
      await formUnite.getByLabel('Code d’unité', { exact: true }).fill('C62');
      const doublon = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/correspondances-unites' && r.request().method() === 'POST');
      await formUnite.getByRole('button', { name: 'Enregistrer le code d’unité', exact: true }).click();
      expect((await doublon).status()).toBe(409);
      await expect(sectionUnites(page).getByRole('alert')).toHaveText(DOUBLON_UNITE);
      await expect(formUnite).toBeVisible();
      expect((await a.lire<CodeUnite[]>('/correspondances-unites')).filter((c) => c.unite === unite).map((c) => c.uniteCode)).toEqual(['HUR']);
      await formUnite.getByRole('button', { name: 'Annuler', exact: true }).click();

      // Journal d'administration (D9) : type « Paramètres (…) », champs en clair, catégorie « libellé (code) ».
      await page.goto('/admin', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Journal', exact: true }).click();
      const filtres = page.getByRole('form', { name: 'Filtres du journal' });
      await filtres.getByLabel(/^Auteur/).selectOption({ label: admin.name });
      await filtres.getByRole('button', { name: 'Filtrer' }).click();
      const tableau = page.getByRole('table', { name: 'Entrées du journal' });
      const entreeCas = tableau.locator('tbody tr', { hasText: `Cas de TVA à 0 % « ${libelle} »` });
      await expect(entreeCas).toHaveCount(1);
      await expect(entreeCas).toContainText('Paramètres (marge, acompte, alertes, destinataires, cas de TVA à 0 %, codes d’unité)');
      for (const texte of [`Libellé : ${libelle}`, 'Catégorie de TVA : Autoliquidation (AE)', 'Code VATEX : VATEX-EU-AE', `Motif d’exonération : ${motifAe}`, `Mention imprimée : ${mention}`]) {
        await expect(entreeCas.locator('td').nth(6)).toContainText(texte);
      }
      await expect(entreeCas).not.toContainText('tvaCategorie');
      const entreeUnite = tableau.locator('tbody tr', { hasText: `Code d’unité « ${unite} »` });
      await expect(entreeUnite).toHaveCount(1);
      await expect(entreeUnite.locator('td').nth(6)).toContainText(`Unité : ${unite}`);
      await expect(entreeUnite.locator('td').nth(6)).toContainText('Code d’unité : HUR');

      // Fin de parcours : le code d'unité se supprime, après confirmation.
      await page.goto('/tva-zero-et-unites', { waitUntil: 'networkidle' });
      await rangUnite(page, unite).getByRole('button', { name: `Supprimer le code d’unité ${unite}`, exact: true }).click();
      await expect(rangUnite(page, unite).getByRole('button', { name: 'Annuler', exact: true })).toBeVisible();
      const suppression = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/correspondances-unites/${codeIds[0]}` && r.request().method() === 'DELETE');
      await rangUnite(page, unite).getByRole('button', { name: `Confirmer la suppression du code d’unité ${unite}`, exact: true }).click();
      expect((await suppression).status()).toBe(204);
      await expect(sectionUnites(page).getByRole('status')).toHaveText(`Code d’unité « ${unite} » supprimé.`);
      await expect(rangUnite(page, unite)).toHaveCount(0);
      expect((await a.lire<CodeUnite[]>('/correspondances-unites')).filter((c) => c.unite === unite)).toEqual([]);
    } finally {
      await remettreEnEtat(a, casIds, [], codeIds);
    }
  });

  // Scénarios 2, 3 et 4 (D2, D5, D6, D8, MB-8, MB-9 ; FE-2b Q1 A et Q7 B du serveur).
  test('brouillon à une ligne à 0 % avec unité et cas, second cas d’une autre catégorie refusé ; émis, ses copies se lisent dans le panneau et ne suivent pas la mention modifiée ; l’avoir partiel annonce le cas repris, et son panneau le montre', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const admin = await creerCompte(a, suffixe, 'facturation', 'ADMIN');
    const unite = `heure ${suffixe}`;
    const casIds: string[] = [];
    const codeIds: string[] = [];
    const brouillonIds: string[] = [];
    try {
      const ae = await a.envoyer<Cas>('post', '/cas-tva-zero', donneesAe(suffixe), 201);
      casIds.push(ae.id);
      const k = await a.envoyer<Cas>('post', '/cas-tva-zero', donneesK(suffixe), 201);
      casIds.push(k.id);
      codeIds.push((await a.envoyer<CodeUnite>('post', '/correspondances-unites', { unite, uniteCode: 'HUR' }, 201)).id);
      const client = await creerClient(`TVA zéro E2E ${suffixe}`);
      const page = await connexion(admin);
      const erreursPage: string[] = [];
      page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

      // 2. Nouveau brouillon.
      await ouvrirFactures(page);
      await page.getByRole('button', { name: /Nouvelle facture/ }).click();
      await choisirClient(page, client);
      await page.locator('input[name="motifHorsAffaire"]').fill(`Sous-traitance FE-2b-2 ${suffixe}`);
      await page.getByRole('textbox', { name: 'Désignation ligne 1' }).fill(`Pose sous-traitée E2E ${suffixe}`);
      await page.getByRole('textbox', { name: 'Quantité ligne 1' }).fill('2');
      await page.getByRole('textbox', { name: 'Prix unitaire HT ligne 1' }).fill('150');
      // À 20 %, ni choix du cas ni texte d'aide.
      await expect(page.getByRole('combobox', { name: 'Cas de TVA à 0 % ligne 1' })).toHaveCount(0);
      await expect(page.getByText(AIDE_UN_CAS_PAR_FACTURE, { exact: true })).toHaveCount(0);
      await page.getByRole('textbox', { name: 'TVA ligne 1' }).fill('0');
      const choixCas1 = page.getByRole('combobox', { name: 'Cas de TVA à 0 % ligne 1' });
      await expect(choixCas1.locator('option').first()).toHaveText('— non renseigné —');
      await expect(choixCas1.locator('option', { hasText: optionCas(ae, 'Autoliquidation (AE)') })).toHaveCount(1);
      await expect(choixCas1.locator('option', { hasText: optionCas(k, 'Livraison intracommunautaire (K)') })).toHaveCount(1);
      await expect(page.getByText(AIDE_UN_CAS_PAR_FACTURE, { exact: true })).toBeVisible();
      await choixCas1.selectOption({ label: optionCas(ae, 'Autoliquidation (AE)') });
      // La TVA quitte 0 : le cas est vidé ; revenue à 0, la liste repart de « — non renseigné — ».
      await page.getByRole('textbox', { name: 'TVA ligne 1' }).fill('20');
      await expect(choixCas1).toHaveCount(0);
      await page.getByRole('textbox', { name: 'TVA ligne 1' }).fill('0');
      await expect(choixCas1).toHaveValue('');
      await choixCas1.selectOption({ label: optionCas(ae, 'Autoliquidation (AE)') });
      await page.getByRole('textbox', { name: 'Unité ligne 1' }).fill(unite);
      await page.getByRole('button', { name: 'Ajouter une ligne', exact: true }).click();
      await page.getByRole('textbox', { name: 'Désignation ligne 2' }).fill(`Fourniture E2E ${suffixe}`);
      await page.getByRole('textbox', { name: 'Quantité ligne 2' }).fill('1');
      await page.getByRole('textbox', { name: 'Prix unitaire HT ligne 2' }).fill('40');
      await page.getByRole('textbox', { name: 'TVA ligne 2' }).fill('0');
      await page.getByRole('combobox', { name: 'Cas de TVA à 0 % ligne 2' }).selectOption({ label: optionCas(k, 'Livraison intracommunautaire (K)') });
      // Second cas d'une autre catégorie : refusé par l'API, message affiché tel quel (texte non figé, cadrage § 8.2).
      const refus = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/factures' && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponseRefus = await refus;
      expect(reponseRefus.status()).toBe(400);
      const messageRefus = (await reponseRefus.json() as { error: string }).error;
      expect(messageRefus.length).toBeGreaterThan(0);
      await expect(page.getByRole('alert').filter({ hasText: messageRefus })).toHaveText(messageRefus);
      expect((await a.lire<{ items: { client: { id: string } }[] }>('/factures?page=1&pageSize=100')).items.filter((f) => f.client.id === client.id), 'aucun brouillon écrit').toEqual([]);
      // La ligne 2 passe à 20 % : son cas est vidé, le brouillon se crée.
      await page.getByRole('textbox', { name: 'TVA ligne 2' }).fill('20');
      await expect(page.getByRole('combobox', { name: 'Cas de TVA à 0 % ligne 2' })).toHaveCount(0);
      const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/factures' && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponseCreation = await creation;
      expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
      const corps = reponseCreation.request().postDataJSON() as { lignes: Record<string, unknown>[] };
      expect(corps.lignes.map((l) => [l.tauxTva, l.unite, l.casTvaZeroId])).toEqual([[0, unite, ae.id], [20, null, null]]);
      const brouillon = await reponseCreation.json() as Piece;
      brouillonIds.push(brouillon.id);
      expect(brouillon.lignes.map((l) => [l.unite, l.casTvaZeroId, l.tvaCategorie, l.uniteCode])).toEqual([[unite, ae.id, null, null], [null, null, null, null]]);
      await expect(page.getByText(/Brouillon créé/)).toBeVisible();

      // Panneau du brouillon : unité et cas modifiables ; rien à enregistrer tant que rien ne change.
      const rangBrouillon = await ligneDe(page, client.raisonSociale, 'Brouillon');
      let panneau = await ouvrirPanneau(rangBrouillon, 'la facture');
      await expect(panneau.getByText(PHRASE_BROUILLON, { exact: true })).toBeVisible();
      await expect(panneau.getByText(AIDE_UN_CAS_PAR_FACTURE, { exact: true })).toBeVisible();
      await expect(panneau.getByRole('textbox', { name: 'Unité de la ligne 1', exact: true })).toHaveValue(unite);
      await expect(panneau.getByRole('combobox', { name: 'Cas de TVA à 0 % de la ligne 1', exact: true })).toHaveValue(ae.id);
      await expect(panneau.getByRole('combobox', { name: 'Cas de TVA à 0 % de la ligne 2', exact: true })).toHaveCount(0);
      await expect(panneau.getByRole('button', { name: 'Enregistrer la ligne 1', exact: true })).toBeDisabled();
      await expect(panneau.getByRole('button', { name: 'Enregistrer la ligne 2', exact: true })).toBeDisabled();
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();
      await expect(panneau).toHaveCount(0);

      const emise = await emettreDepuisLaListe(page, rangBrouillon, brouillon.id);
      const rangEmise = await ligneDe(page, client.raisonSociale, emise.numero!);
      panneau = await ouvrirPanneau(rangEmise, `la facture ${emise.numero}`);
      await expect(panneau.getByText(PHRASE_COPIES, { exact: true })).toBeVisible();
      await expect(panneau.getByRole('textbox')).toHaveCount(0);
      await expect(panneau.getByRole('combobox')).toHaveCount(0);
      await expect(panneau.locator('ol > li').first()).toContainText(`Ligne 1 — Pose sous-traitée E2E ${suffixe}`);
      await expect(panneau.locator('ol > li').first()).toContainText('Quantité 2 — TVA 0 %');
      await expect(panneau.locator('ol > li').nth(1)).toContainText('Quantité 1 — TVA 20 %');
      const copiesEmission = [
        [['Unité', unite], ['Code d’unité', 'HUR'], ['Catégorie de TVA', 'Autoliquidation (AE)'], ['Code VATEX', 'VATEX-EU-AE'], ['Motif', motifAe], ['Mention', ae.tvaMention]],
        // Ligne à 20 % : l'unité et le code d'unité seuls (MB-9), absences au bon genre.
        [['Unité', 'Non renseignée'], ['Code d’unité', 'Non renseigné']],
      ];
      expect(await copiesDuPanneau(panneau)).toEqual(copiesEmission);

      // 3. Copies figées : la mention du cas change après l'émission, le panneau de la pièce émise ne change pas.
      const mentionModifiee = `Autoliquidation — mention modifiée après l’émission (E2E ${suffixe})`;
      await page.goto('/tva-zero-et-unites', { waitUntil: 'networkidle' });
      await rangCas(page, ae.libelle).getByRole('button', { name: `Modifier le cas ${ae.libelle}`, exact: true }).click();
      const formulaire = sectionCas(page).getByRole('form', { name: 'Modifier le cas de TVA à 0 %' });
      await expect(formulaire.getByRole('combobox', { name: 'Catégorie', exact: true })).toHaveValue('AE');
      await expect(formulaire.getByRole('combobox', { name: 'Code VATEX', exact: true })).toHaveValue('VATEX-EU-AE');
      await formulaire.getByRole('textbox', { name: 'Mention imprimée', exact: true }).fill(mentionModifiee);
      await formulaire.getByRole('button', { name: 'Enregistrer le cas', exact: true }).click();
      await expect(sectionCas(page).getByRole('status')).toHaveText(`Cas « ${ae.libelle} » enregistré.`);
      expect((await cellules(rangCas(page, ae.libelle)))[4]).toBe(mentionModifiee);
      await ouvrirFactures(page);
      panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, emise.numero!), `la facture ${emise.numero}`);
      expect(await copiesDuPanneau(panneau)).toEqual(copiesEmission);
      await expect(panneau).not.toContainText(mentionModifiee);
      expect((await lirePiece(a, emise.id)).lignes[0].tvaMention).toBe(ae.tvaMention);
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

      // 4. Avoir partiel : la phrase reprend les copies de la facture (mention de l'émission), aucun choix de cas.
      await (await ligneDe(page, client.raisonSociale, emise.numero!)).getByRole('button', { name: 'Créer un avoir partiel', exact: true }).click();
      const formAvoir = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouvel avoir partiel' }) });
      await expect(formAvoir.getByTestId('cas-repris-avoir')).toHaveText(`Une ligne à 0 % reprend le cas de TVA à 0 % de la facture : Autoliquidation (AE) — ${ae.tvaMention}.`);
      await expect(formAvoir.getByRole('combobox', { name: /Cas de TVA/ })).toHaveCount(0);
      await formAvoir.getByRole('textbox', { name: 'Désignation ligne avoir 1' }).fill(`Reprise partielle E2E ${suffixe}`);
      await formAvoir.getByRole('textbox', { name: 'Quantité ligne avoir 1' }).fill('1');
      await formAvoir.getByRole('textbox', { name: 'Prix unitaire HT ligne avoir 1' }).fill('50');
      await formAvoir.getByRole('textbox', { name: 'TVA ligne avoir 1' }).fill('0');
      await formAvoir.getByRole('textbox', { name: 'Unité ligne avoir 1' }).fill(` ${unite} `);
      const envoiAvoir = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${emise.id}/avoirs` && r.request().method() === 'POST');
      await formAvoir.getByRole('button', { name: 'Créer l’avoir partiel', exact: true }).click();
      const reponseAvoir = await envoiAvoir;
      expect(reponseAvoir.status(), await reponseAvoir.text()).toBe(201);
      // Corps d'une ligne d'avoir : l'unité nettoyée, jamais de cas (M-6, T1 de l'auditeur-montants sur #859).
      const corpsAvoir = reponseAvoir.request().postDataJSON() as { lignes: Record<string, unknown>[] };
      expect(corpsAvoir.lignes).toEqual([{ designation: `Reprise partielle E2E ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 50, tauxTva: 0, unite }]);
      const avoir = await reponseAvoir.json() as Piece;
      await expect(page.getByText(`Avoir ${avoir.numero} créé et émis.`, { exact: true })).toBeVisible();
      panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, avoir.numero!), `l’avoir ${avoir.numero}`);
      await expect(panneau.getByText(PHRASE_COPIES, { exact: true })).toBeVisible();
      expect(await copiesDuPanneau(panneau)).toEqual([
        [['Unité', unite], ['Code d’unité', 'HUR'], ['Catégorie de TVA', 'Autoliquidation (AE)'], ['Code VATEX', 'VATEX-EU-AE'], ['Motif', motifAe], ['Mention', ae.tvaMention]],
      ]);
      expect(erreursPage, 'aucune erreur de la page').toEqual([]);
    } finally {
      await remettreEnEtat(a, casIds, brouillonIds, codeIds);
    }
  });

  // Scénarios 5 et 6 (D1, D6, D10 ; C1 et C4 du contrôle) : l'assistante technique, dans le panneau, sur ses brouillons.
  test('l’assistante technique choisit l’unité et le cas dans le panneau, sur son brouillon puis sur le brouillon d’échéance qu’elle a créé ; elle n’a ni l’entrée de menu ni la page, dont l’accès direct la ramène au tableau de bord', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const unite = `jour ${suffixe}`;
    const casIds: string[] = [];
    const codeIds: string[] = [];
    const brouillonIds: string[] = [];
    try {
      const ae = await a.envoyer<Cas>('post', '/cas-tva-zero', donneesAe(suffixe), 201);
      casIds.push(ae.id);
      codeIds.push((await a.envoyer<CodeUnite>('post', '/correspondances-unites', { unite, uniteCode: 'DAY' }, 201)).id);
      const assistante = await creerCompte(a, suffixe, 'assistante', 'ASSISTANTE_TECHNIQUE');
      const at = outilsApi(request, jetonPour(assistante.id));
      // Son brouillon hors affaire, créé par elle, une ligne à 0 % sans unité ni cas.
      const clientHorsAffaire = await creerClient(`AT TVA zéro E2E ${suffixe}`);
      const brouillon = await brouillonParApi(at, clientHorsAffaire.id, `Dépannage FE-2b-2 ${suffixe}`, [{ designation: `Dépannage AT E2E ${suffixe}`, quantite: 1, prixUnitaireHt: 80, tauxTva: 0 }]);
      brouillonIds.push(brouillon.id);
      expect(brouillon.creeParType).toBe('ASSISTANTE_TECHNIQUE');
      // Le brouillon d'échéance qu'elle crée : contrat récurrent de l'administration, une ligne à 0 %.
      const clientContrat = await creerClient(`AT échéance TVA zéro E2E ${suffixe}`);
      const contrat = await a.envoyer<{ id: string; lignes: { id: string }[] }>('post', '/contrats-recurrents', {
        clientId: clientContrat.id, type: 'ABONNEMENT', libelle: `Abonnement FE-2b-2 ${suffixe}`, dateDebut: '01-01-2025',
        periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
        lignes: [{ designation: `Prestation export E2E ${suffixe}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '0', dateDebut: '01-01-2025' }],
      });
      await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin du contrat du parcours' });
      const apercu = await at.lire<{ totalHt: number }>(`/contrats-recurrents/${contrat.id}/echeances/2025-01-01/apercu-facture`);
      const echeance = await at.envoyer<Piece>('post', `/contrats-recurrents/${contrat.id}/echeances/2025-01-01/facture`, { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), totalHtAttendu: apercu.totalHt }, 201);
      brouillonIds.push(echeance.id);
      expect([echeance.creeParType, echeance.lignes.map((l) => [l.tauxTva, l.unite, l.casTvaZeroId])]).toEqual(['ASSISTANTE_TECHNIQUE', [[0, 'période', null]]]);

      const page = await connexion(assistante);
      // Ni l'entrée de menu, ni la page : l'accès direct ramène au tableau de bord (C1 du contrôle).
      await page.goto('/', { waitUntil: 'networkidle' });
      await expect(page.locator('#menu-principal [role="group"][aria-label="Facturation"]').getByRole('link')).toHaveText(['Factures']);
      await expect(page.getByRole('link', { name: 'TVA à 0 % et unités' })).toHaveCount(0);
      await page.goto('/tva-zero-et-unites', { waitUntil: 'networkidle' });
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole('heading', { name: 'TVA à 0 % et unités' })).toHaveCount(0);

      // 5. Son brouillon : l'unité et le cas, enregistrés ensemble.
      await ouvrirFactures(page);
      let panneau = await ouvrirPanneau(await ligneDe(page, clientHorsAffaire.raisonSociale, 'Brouillon'), 'la facture');
      await expect(panneau.getByText(PHRASE_BROUILLON, { exact: true })).toBeVisible();
      const enregistrer = panneau.getByRole('button', { name: 'Enregistrer la ligne 1', exact: true });
      await expect(enregistrer).toBeDisabled();
      await panneau.getByRole('textbox', { name: 'Unité de la ligne 1', exact: true }).fill(unite);
      await panneau.getByRole('combobox', { name: 'Cas de TVA à 0 % de la ligne 1', exact: true }).selectOption({ label: optionCas(ae, 'Autoliquidation (AE)') });
      await expect(enregistrer).toBeEnabled();
      let modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/lignes/${brouillon.lignes[0].id}` && r.request().method() === 'PATCH');
      await enregistrer.click();
      let reponse = await modification;
      expect(reponse.status(), await reponse.text()).toBe(200);
      expect(reponse.request().postDataJSON()).toEqual({ unite, casTvaZeroId: ae.id });
      await expect(panneau.getByRole('status')).toHaveText('Ligne 1 enregistrée.');
      await expect(enregistrer).toBeDisabled();
      // Aucune copie sur un brouillon (M-10) : elles naissent à l'émission.
      expect((await lirePiece(a, brouillon.id)).lignes.map((l) => [l.unite, l.casTvaZeroId, l.uniteCode, l.tvaCategorie, l.tvaMention])).toEqual([[unite, ae.id, null, null, null]]);
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

      // 6. Le brouillon d'échéance qu'elle a créé : unité « période » dès la création (FE-2b Q4, réponse A de Nelson du
      // 13-12-2026, appliquée par le lot CR-S1 ; test inversé, il attendait l'unité vide de Q4 B), seul le cas change.
      panneau = await ouvrirPanneau(await ligneDe(page, clientContrat.raisonSociale, 'Brouillon'), 'la facture');
      await expect(panneau.getByRole('textbox', { name: 'Unité de la ligne 1', exact: true })).toHaveValue('période');
      await panneau.getByRole('combobox', { name: 'Cas de TVA à 0 % de la ligne 1', exact: true }).selectOption({ label: optionCas(ae, 'Autoliquidation (AE)') });
      modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${echeance.id}/lignes/${echeance.lignes[0].id}` && r.request().method() === 'PATCH');
      await panneau.getByRole('button', { name: 'Enregistrer la ligne 1', exact: true }).click();
      reponse = await modification;
      expect(reponse.status(), await reponse.text()).toBe(200);
      expect(reponse.request().postDataJSON()).toEqual({ casTvaZeroId: ae.id });
      await expect(panneau.getByRole('status')).toHaveText('Ligne 1 enregistrée.');
      expect((await lirePiece(a, echeance.id)).lignes.map((l) => [l.unite, l.casTvaZeroId])).toEqual([['période', ae.id]]);
    } finally {
      await remettreEnEtat(a, casIds, brouillonIds, codeIds);
    }
  });

  // Scénario 7 (D7, T3) : la pièce émise par l'API pendant que le panneau est ouvert. Depuis FE-2d-1 (§ 2.1), la ligne à 0 %
  // porte un cas, sans quoi l'émission serait refusée : la pièce émise montre les copies du cas.
  test('panneau ouvert sur un brouillon émis entre-temps par l’API : l’enregistrement suivant est refusé (409) avec le message de l’API, et le panneau passe aux copies de la pièce relue', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const casIds: string[] = [];
    const brouillonIds: string[] = [];
    try {
      const ae = await a.envoyer<Cas>('post', '/cas-tva-zero', donneesAe(suffixe), 201);
      casIds.push(ae.id);
      const client = await creerClient(`TVA zéro D7 E2E ${suffixe}`);
      const brouillon = await brouillonParApi(a, client.id, `Refus D7 ${suffixe}`, [{ designation: `Ligne D7 E2E ${suffixe}`, quantite: 1, prixUnitaireHt: 60, tauxTva: 0, casTvaZeroId: ae.id }]);
      brouillonIds.push(brouillon.id);
      const page = await connexion('SA');
      await ouvrirFactures(page);
      const panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, 'Brouillon'), 'la facture');
      await panneau.getByRole('textbox', { name: 'Unité de la ligne 1', exact: true }).fill('forfait');
      const emise = await a.envoyer<Piece>('post', `/factures/${brouillon.id}/emettre`);
      const modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/lignes/${brouillon.lignes[0].id}` && r.request().method() === 'PATCH');
      await panneau.getByRole('button', { name: 'Enregistrer la ligne 1', exact: true }).click();
      const reponse = await modification;
      expect(reponse.status()).toBe(409);
      expect(await reponse.json()).toEqual({ error: SEUL_UN_BROUILLON });
      await expect(panneau.getByRole('alert')).toHaveText(SEUL_UN_BROUILLON);
      // Liste relue : le panneau suit la pièce émise, en copies, et le message reste.
      await expect(panneau.getByText(PHRASE_COPIES, { exact: true })).toBeVisible();
      await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`Lignes et TVA de la facture ${emise.numero}`);
      await expect(panneau.getByRole('textbox')).toHaveCount(0);
      await expect(panneau.getByRole('alert')).toHaveText(SEUL_UN_BROUILLON);
      expect(await copiesDuPanneau(panneau)).toEqual([[['Unité', 'Non renseignée'], ['Code d’unité', 'Non renseigné'], ['Catégorie de TVA', 'Autoliquidation (AE)'], ['Code VATEX', 'VATEX-EU-AE'], ['Motif', motifAe], ['Mention', ae.tvaMention]]]);
      expect((await lirePiece(a, brouillon.id)).lignes.map((l) => [l.unite, l.casTvaZeroId])).toEqual([[null, ae.id]]);
    } finally {
      await remettreEnEtat(a, casIds, brouillonIds, []);
    }
  });

  // Scénario 8 : 375 px, sans défilement horizontal, sur la page, le nouveau brouillon, le panneau et l'avoir partiel.
  test('à 375 px, la page « TVA à 0 % et unités », le nouveau brouillon, le panneau « Lignes et TVA » et l’avoir partiel tiennent dans la largeur', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const casIds: string[] = [];
    const brouillonIds: string[] = [];
    try {
      const ae = await a.envoyer<Cas>('post', '/cas-tva-zero', donneesAe(suffixe, `Autoliquidation des travaux de sous-traitance du bâtiment, parcours mobile E2E ${suffixe}`), 201);
      casIds.push(ae.id);
      const client = await creerClient(`TVA zéro mobile E2E ${suffixe}`);
      const lignes = [{ designation: `Pose sous-traitée mobile E2E ${suffixe}`, quantite: 2, prixUnitaireHt: 150, tauxTva: 0, unite: 'heure', casTvaZeroId: ae.id }];
      const brouillon = await brouillonParApi(a, client.id, `Mobile FE-2b-2 ${suffixe}`, lignes);
      brouillonIds.push(brouillon.id);
      const aEmettre = await brouillonParApi(a, client.id, `Mobile FE-2b-2 émise ${suffixe}`, lignes);
      const emise = await a.envoyer<Piece>('post', `/factures/${aEmettre.id}/emettre`);
      const page = await connexion('SA', { viewport: { width: 375, height: 800 } });

      await page.goto('/tva-zero-et-unites', { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('TVA à 0 % et unités');
      await tientDansLaLargeur(page, page.locator('main'), 'page « TVA à 0 % et unités »');
      await sectionCas(page).getByRole('button', { name: 'Ajouter un cas', exact: true }).click();
      const formulaire = sectionCas(page).getByRole('form', { name: 'Nouveau cas de TVA à 0 %' });
      await formulaire.getByRole('combobox', { name: 'Catégorie', exact: true }).selectOption({ label: 'Autoliquidation (AE)' });
      await expect(formulaire.getByText(AIDE_CAS_AE, { exact: true })).toBeVisible();
      await tientDansLaLargeur(page, formulaire, 'formulaire d’un cas');
      await formulaire.getByRole('button', { name: 'Annuler', exact: true }).click();
      await sectionUnites(page).getByRole('button', { name: 'Ajouter un code d’unité', exact: true }).click();
      await tientDansLaLargeur(page, sectionUnites(page).getByRole('form', { name: 'Nouveau code d’unité' }), 'formulaire d’un code d’unité');

      await ouvrirFactures(page);
      await page.getByRole('button', { name: /Nouvelle facture/ }).click();
      await page.getByRole('textbox', { name: 'TVA ligne 1' }).fill('0');
      await expect(page.getByRole('combobox', { name: 'Cas de TVA à 0 % ligne 1' })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Unité ligne 1' })).toBeVisible();
      await tientDansLaLargeur(page, page.locator('form').filter({ has: page.getByRole('button', { name: 'Créer le brouillon', exact: true }) }), 'nouveau brouillon');
      await page.reload({ waitUntil: 'networkidle' });

      const panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, 'Brouillon'), 'la facture');
      await expect(panneau.getByRole('combobox', { name: 'Cas de TVA à 0 % de la ligne 1', exact: true })).toHaveValue(ae.id);
      await tientDansLaLargeur(page, panneau, 'panneau « Lignes et TVA » d’un brouillon');
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();
      const panneauEmise = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, emise.numero!), `la facture ${emise.numero}`);
      await expect(panneauEmise.getByText(PHRASE_COPIES, { exact: true })).toBeVisible();
      await tientDansLaLargeur(page, panneauEmise, 'panneau « Lignes et TVA » d’une pièce émise');
      await panneauEmise.getByRole('button', { name: 'Fermer', exact: true }).click();

      await (await ligneDe(page, client.raisonSociale, emise.numero!)).getByRole('button', { name: 'Créer un avoir partiel', exact: true }).click();
      const formAvoir = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouvel avoir partiel' }) });
      await expect(formAvoir.getByTestId('cas-repris-avoir')).toHaveText(`Une ligne à 0 % reprend le cas de TVA à 0 % de la facture : Autoliquidation (AE) — ${ae.tvaMention}.`);
      await expect(formAvoir.getByRole('textbox', { name: 'Unité ligne avoir 1' })).toBeVisible();
      await tientDansLaLargeur(page, formAvoir, 'avoir partiel');
    } finally {
      await remettreEnEtat(a, casIds, brouillonIds, []);
    }
  });

  // Correctif FE-2b Q2 A (réponse de Nelson du 13-12-2026, « Q2:A » ; cadrage v2 du 13-12-2026, § 2.1 à 2.3, critères 1, 2 et
  // 5 du § 4 ; MQ-1 et MQ-2, choix par défaut, à confirmer). Le formulaire de création, inchangé, affiche tel quel le refus 400
  // d'un brouillon mêlé, rien n'est écrit. Un brouillon sans cas porte le signal depuis FE-2d-1 (§ 2.3 : même texte que le
  // mélange) ; mêlé par le panneau (le PATCH reste
  // admis, MQ-3), il porte le signal permanent ; « Émettre » est refusé (409), le message de l'API s'affiche en tête de page,
  // la pièce reste brouillon et garde le signal ; corrigé (cas sur chaque ligne à 0 %), le signal disparaît et la facture
  // s'émet ; émise, aucun signal. Lectures écartées : un signal calculé sur la saisie en cours plutôt que sur les lignes
  // enregistrées ; un signal resté après la correction ; un signal sur une pièce émise ; un refus d'émission non affiché.
  test('brouillon mêlé, à 0 %, de lignes avec et sans cas : création refusée par le formulaire (message de l’API) ; signal permanent dans « Lignes et TVA » ; « Émettre » refusé (409, message affiché), la pièce reste brouillon ; corrigée, le signal disparaît et la facture s’émet, sans signal', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const casIds: string[] = [];
    const brouillonIds: string[] = [];
    try {
      const ae = await a.envoyer<Cas>('post', '/cas-tva-zero', donneesAe(suffixe), 201);
      casIds.push(ae.id);
      const client = await creerClient(`TVA zéro mêlée E2E ${suffixe}`);
      const page = await connexion('SA');
      const erreursPage: string[] = [];
      page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

      // 1. Formulaire de création : ligne 1 à 0 % au cas AE, ligne 2 à 0 % sans cas ; refus 400 affiché tel quel, rien d'écrit.
      await ouvrirFactures(page);
      await page.getByRole('button', { name: /Nouvelle facture/ }).click();
      await choisirClient(page, client);
      await page.locator('input[name="motifHorsAffaire"]').fill(`Mélange FE-2b Q2 A ${suffixe}`);
      await page.getByRole('textbox', { name: 'Désignation ligne 1' }).fill(`Pose sous-traitée mêlée E2E ${suffixe}`);
      await page.getByRole('textbox', { name: 'Quantité ligne 1' }).fill('1');
      await page.getByRole('textbox', { name: 'Prix unitaire HT ligne 1' }).fill('100');
      await page.getByRole('textbox', { name: 'TVA ligne 1' }).fill('0');
      await page.getByRole('combobox', { name: 'Cas de TVA à 0 % ligne 1' }).selectOption({ label: optionCas(ae, 'Autoliquidation (AE)') });
      await page.getByRole('button', { name: 'Ajouter une ligne', exact: true }).click();
      await page.getByRole('textbox', { name: 'Désignation ligne 2' }).fill(`Fourniture sans cas E2E ${suffixe}`);
      await page.getByRole('textbox', { name: 'Quantité ligne 2' }).fill('1');
      await page.getByRole('textbox', { name: 'Prix unitaire HT ligne 2' }).fill('80');
      await page.getByRole('textbox', { name: 'TVA ligne 2' }).fill('0');
      await expect(page.getByRole('combobox', { name: 'Cas de TVA à 0 % ligne 2' })).toHaveValue('');
      const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/factures' && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponseCreation = await creation;
      expect(reponseCreation.status()).toBe(400);
      expect(await reponseCreation.json()).toEqual({ error: REFUS_MELANGE_CAS });
      expect((reponseCreation.request().postDataJSON() as { lignes: Record<string, unknown>[] }).lignes.map((l) => [l.tauxTva, l.casTvaZeroId])).toEqual([[0, ae.id], [0, null]]);
      await expect(page.getByRole('alert').filter({ hasText: REFUS_MELANGE_CAS })).toHaveText(REFUS_MELANGE_CAS);
      expect((await a.lire<{ items: { client: { id: string } }[] }>('/factures?page=1&pageSize=100')).items.filter((f) => f.client.id === client.id), 'aucun brouillon écrit').toEqual([]);

      // 2. Brouillon sans cas (deux lignes à 0 %, une à 20 %) : signal de l'absence de cas (FE-2d-1, même texte) ; le cas posé sur
      // la ligne 1 seule, le signal reste, pour le mélange.
      const brouillon = await brouillonParApi(a, client.id, `Mélange FE-2b Q2 A ${suffixe}`, [
        { designation: `Pose mêlée E2E ${suffixe}`, quantite: 1, prixUnitaireHt: 100, tauxTva: 0 },
        { designation: `Fourniture mêlée E2E ${suffixe}`, quantite: 1, prixUnitaireHt: 80, tauxTva: 0 },
        { designation: `Déplacement E2E ${suffixe}`, quantite: 1, prixUnitaireHt: 10, tauxTva: 20 },
      ]);
      brouillonIds.push(brouillon.id);
      await ouvrirFactures(page);
      let panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, 'Brouillon'), 'la facture');
      await expect(panneau.getByText(PHRASE_BROUILLON, { exact: true })).toBeVisible();
      await expect(panneau.getByText(SIGNAL_SANS_CAS, { exact: true })).toBeVisible();
      // Choisi sans être enregistré : le signal suit les lignes enregistrées, pas la saisie.
      await panneau.getByRole('combobox', { name: 'Cas de TVA à 0 % de la ligne 1', exact: true }).selectOption({ label: optionCas(ae, 'Autoliquidation (AE)') });
      await expect(panneau.getByText(SIGNAL_SANS_CAS, { exact: true })).toBeVisible();
      let modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/lignes/${brouillon.lignes[0].id}` && r.request().method() === 'PATCH');
      await panneau.getByRole('button', { name: 'Enregistrer la ligne 1', exact: true }).click();
      let reponse = await modification;
      expect(reponse.status(), await reponse.text()).toBe(200);
      await expect(panneau.getByRole('status')).toHaveText('Ligne 1 enregistrée.');
      await expect(panneau.getByText(SIGNAL_MELANGE_CAS, { exact: true })).toBeVisible();
      expect((await lirePiece(a, brouillon.id)).lignes.map((l) => l.casTvaZeroId)).toEqual([ae.id, null, null]);
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

      // 3. « Émettre » : refus 409, message de l'API en tête de page ; la pièce reste brouillon, sans numéro, et garde le signal.
      const emission = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/emettre` && r.request().method() === 'POST');
      await (await ligneDe(page, client.raisonSociale, 'Brouillon')).getByRole('button', { name: 'Émettre', exact: true }).click();
      const refusEmission = await emission;
      expect(refusEmission.status()).toBe(409);
      expect(await refusEmission.json()).toEqual({ error: REFUS_MELANGE_CAS });
      await expect(page.getByRole('alert').filter({ hasText: REFUS_MELANGE_CAS })).toHaveText(REFUS_MELANGE_CAS);
      const relue = await lirePiece(a, brouillon.id);
      expect([relue.statut, relue.numero, relue.lignes.map((l) => [l.casTvaZeroId, l.tvaCategorie, l.tvaMention])]).toEqual(['BROUILLON', null, [[ae.id, null, null], [null, null, null], [null, null, null]]]);
      panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, 'Brouillon'), 'la facture');
      await expect(panneau.getByText(SIGNAL_MELANGE_CAS, { exact: true })).toBeVisible();

      // 4. Correction : le même cas sur la ligne 2 ; le signal disparaît.
      await panneau.getByRole('combobox', { name: 'Cas de TVA à 0 % de la ligne 2', exact: true }).selectOption({ label: optionCas(ae, 'Autoliquidation (AE)') });
      modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/lignes/${brouillon.lignes[1].id}` && r.request().method() === 'PATCH');
      await panneau.getByRole('button', { name: 'Enregistrer la ligne 2', exact: true }).click();
      reponse = await modification;
      expect(reponse.status(), await reponse.text()).toBe(200);
      await expect(panneau.getByRole('status')).toHaveText('Ligne 2 enregistrée.');
      await expect(panneau.getByText(SIGNAL_MELANGE_CAS, { exact: true })).toHaveCount(0);
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

      // 5. Émission acceptée ; le panneau de la pièce émise montre ses copies, sans signal.
      const emise = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, 'Brouillon'), brouillon.id);
      expect(emise.lignes.map((l) => [l.casTvaZeroId, l.tvaCategorie])).toEqual([[ae.id, 'AE'], [ae.id, 'AE'], [null, null]]);
      panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, emise.numero!), `la facture ${emise.numero}`);
      await expect(panneau.getByText(PHRASE_COPIES, { exact: true })).toBeVisible();
      await expect(panneau.getByText(SIGNAL_MELANGE_CAS, { exact: true })).toHaveCount(0);
      expect(erreursPage, 'aucune erreur de la page').toEqual([]);
    } finally {
      await remettreEnEtat(a, casIds, brouillonIds, []);
    }
  });

  // FE-2d-1 (cadrage v2, § 2.1 et § 2.3 ; critères 1 et 7 ; réponse de Nelson du 13-12-2026, « Refus toujours actif »,
  // option (b) de l'avis sur #880). Un brouillon dont les lignes à 0 % sont sans cas porte le signal dans « Lignes et
  // TVA » ; « Émettre » est refusé (409), le message de l'API s'affiche en tête de page, la pièce reste brouillon, sans numéro
  // ni copie ; le cas choisi sur la ligne 1 seule, le signal reste (mélange) ; sur chaque ligne à 0 %, il disparaît, et la
  // facture s'émet avec les copies du cas. Liste des cas actifs vide (réponse interceptée, la base gardant des cas) : le signal
  // porte un ajout, aucun choix ne s'affiche. Liste illisible : le message de la liste s'affiche, le signal reste. Lectures
  // écartées : un brouillon sans cas émis (refus réservé au mélange) ; un refus non affiché ; un signal resté après la
  // correction ; l'ajout absent quand aucun cas n'est choisissable.
  test('brouillon aux lignes à 0 % sans cas : signal dans « Lignes et TVA » ; « Émettre » refusé (409, message affiché), la pièce reste brouillon ; le cas choisi sur chaque ligne à 0 %, le signal disparaît et la facture s’émet ; sans cas actif, le signal porte un ajout', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const casIds: string[] = [];
    const brouillonIds: string[] = [];
    try {
      const ae = await a.envoyer<Cas>('post', '/cas-tva-zero', donneesAe(suffixe), 201);
      casIds.push(ae.id);
      const client = await creerClient(`TVA zéro sans cas E2E ${suffixe}`);
      const brouillon = await brouillonParApi(a, client.id, `Sans cas FE-2d-1 ${suffixe}`, [
        { designation: `Pose sans cas E2E ${suffixe}`, quantite: 1, prixUnitaireHt: 120, tauxTva: 0 },
        { designation: `Fourniture sans cas E2E ${suffixe}`, quantite: 2, prixUnitaireHt: 15, tauxTva: 0 },
        { designation: `Déplacement sans cas E2E ${suffixe}`, quantite: 1, prixUnitaireHt: 10, tauxTva: 20 },
      ]);
      brouillonIds.push(brouillon.id);
      const page = await connexion('SA');
      const erreursPage: string[] = [];
      page.on('pageerror', (erreur) => erreursPage.push(erreur.message));

      // 1. Signal de l'absence de cas dans le panneau du brouillon (des cas sont choisissables : texte seul, sans ajout).
      await ouvrirFactures(page);
      let panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, 'Brouillon'), 'la facture');
      await expect(panneau.getByText(SIGNAL_SANS_CAS, { exact: true })).toBeVisible();
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

      // 2. « Émettre » : refus 409, message de l'API en tête de page ; la pièce reste brouillon, sans numéro ni copie.
      const emission = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/emettre` && r.request().method() === 'POST');
      await (await ligneDe(page, client.raisonSociale, 'Brouillon')).getByRole('button', { name: 'Émettre', exact: true }).click();
      const refusEmission = await emission;
      expect(refusEmission.status()).toBe(409);
      expect(await refusEmission.json()).toEqual({ error: REFUS_SANS_CAS });
      await expect(page.getByRole('alert').filter({ hasText: REFUS_SANS_CAS })).toHaveText(REFUS_SANS_CAS);
      const relue = await lirePiece(a, brouillon.id);
      expect([relue.statut, relue.numero, relue.lignes.map((l) => [l.casTvaZeroId, l.tvaCategorie, l.tvaMention])]).toEqual(['BROUILLON', null, [[null, null, null], [null, null, null], [null, null, null]]]);

      // 3. Le cas sur la ligne 1 seule : le signal reste (mélange) ; sur la ligne 2 aussi : il disparaît.
      panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, 'Brouillon'), 'la facture');
      await expect(panneau.getByText(SIGNAL_SANS_CAS, { exact: true })).toBeVisible();
      for (const [rang, signalAttendu] of [[1, 1], [2, 0]] as const) {
        await panneau.getByRole('combobox', { name: `Cas de TVA à 0 % de la ligne ${rang}`, exact: true }).selectOption({ label: optionCas(ae, 'Autoliquidation (AE)') });
        const modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/lignes/${brouillon.lignes[rang - 1].id}` && r.request().method() === 'PATCH');
        await panneau.getByRole('button', { name: `Enregistrer la ligne ${rang}`, exact: true }).click();
        const reponse = await modification;
        expect(reponse.status(), await reponse.text()).toBe(200);
        await expect(panneau.getByRole('status')).toHaveText(`Ligne ${rang} enregistrée.`);
        await expect(panneau.getByText(SIGNAL_MELANGE_CAS, { exact: true }), `après la ligne ${rang}`).toHaveCount(signalAttendu);
      }
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

      // 4. Émission acceptée, copies du cas sur les deux lignes à 0 % ; la pièce émise n'a pas de signal.
      const emise = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, 'Brouillon'), brouillon.id);
      expect(emise.lignes.map((l) => [l.casTvaZeroId, l.tvaCategorie, l.tvaMention])).toEqual([[ae.id, 'AE', ae.tvaMention], [ae.id, 'AE', ae.tvaMention], [null, null, null]]);
      panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, emise.numero!), `la facture ${emise.numero}`);
      await expect(panneau.getByText(PHRASE_COPIES, { exact: true })).toBeVisible();
      await expect(panneau.getByText(SIGNAL_SANS_CAS)).toHaveCount(0);
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

      // 5. Liste des cas actifs vide (réponse interceptée, retenue d'abord) : tant que la liste n'est pas lue, le signal est seul
      //    (`lue` de useCasActifs) ; lue vide, il est suivi de l'ajout (texte non fixé par le cadrage : il renvoie à
      //    l'administration et nomme « TVA à 0 % et unités », MB-1) ; aucun choix de cas ne s'affiche.
      const second = await brouillonParApi(a, client.id, `Sans cas FE-2d-1 bis ${suffixe}`, [{ designation: `Dépannage sans cas E2E ${suffixe}`, quantite: 1, prixUnitaireHt: 70, tauxTva: 0 }]);
      brouillonIds.push(second.id);
      let liberer: () => void = () => {};
      const retenue = new Promise<void>((resolve) => { liberer = resolve; });
      let demandee = false;
      await page.route((url) => url.pathname === '/api/cas-tva-zero/actifs', async (route) => { demandee = true; await retenue; await route.fulfill({ json: [] }); });
      await ouvrirFactures(page);
      panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, 'Brouillon'), 'la facture');
      await expect.poll(() => demandee, { message: 'liste des cas demandée' }).toBe(true);
      await expect(panneau.getByText(SIGNAL_SANS_CAS, { exact: true }), 'liste pas encore lue : signal seul').toBeVisible();
      liberer();
      const signalVide = panneau.getByText(SIGNAL_SANS_CAS);
      await expect(panneau.getByText(SIGNAL_SANS_CAS, { exact: true }), 'liste lue vide : plus de signal seul').toHaveCount(0);
      await expect(signalVide).toHaveCount(1);
      await expect(panneau.getByRole('combobox', { name: 'Cas de TVA à 0 % de la ligne 1', exact: true })).toHaveCount(0);
      const texteVide = ((await signalVide.textContent()) || '').replace(/\s+/g, ' ').trim();
      expect(texteVide.startsWith(`${SIGNAL_SANS_CAS} `) && texteVide.length > SIGNAL_SANS_CAS.length + 1, `signal avec ajout : « ${texteVide} »`).toBeTruthy();
      const ajout = texteVide.slice(SIGNAL_SANS_CAS.length);
      expect(ajout.includes('l’administration') && ajout.includes('« TVA à 0 % et unités »'), `l’ajout renvoie à l’administration et nomme la page : « ${ajout} »`).toBeTruthy();
      expect(texteVide.includes('\''), 'apostrophe typographique').toBeFalsy();
      await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();
      await page.unrouteAll();

      // 6. Liste illisible (réponse 500 interceptée) : le message de la liste s'affiche, et le signal reste, seul (une panne de
      //    lecture ne fait pas dire qu'aucun cas n'est saisi : MB-10).
      await page.route((url) => url.pathname === '/api/cas-tva-zero/actifs', (route) => route.fulfill({ status: 500, json: { error: 'Lecture impossible.' } }));
      await ouvrirFactures(page);
      panneau = await ouvrirPanneau(await ligneDe(page, client.raisonSociale, 'Brouillon'), 'la facture');
      await expect(panneau.getByText(CAS_LISTE_INDISPONIBLE)).toBeVisible();
      await expect(panneau.getByText(SIGNAL_SANS_CAS, { exact: true }), 'liste illisible : signal seul, sans ajout').toBeVisible();
      await expect(panneau.getByText(SIGNAL_SANS_CAS)).toHaveCount(1);
      await page.unrouteAll();
      expect([(await lirePiece(a, second.id)).statut]).toEqual(['BROUILLON']);
      expect(erreursPage, 'aucune erreur de la page').toEqual([]);
    } finally {
      await remettreEnEtat(a, casIds, brouillonIds, []);
    }
  });
});

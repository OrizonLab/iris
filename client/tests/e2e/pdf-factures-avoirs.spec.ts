import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « PDF des factures et des avoirs » (cadrage v1 du 14-12-2026 ; contrôle de cohérence du cadrage : N4, N10, N11). Parcours
// critique (montants, factures et avoirs figés), dans Chromium, par l'administration, libellés français, dates JJ-MM-AAAA,
// montants au format français. Sources appliquées :
//  - QN-2, réponse « option 1 » de Nelson du 13-12-2026 (cadrage § 2.4) : l'aperçu d'une échéance remisée et le PDF de sa facture
//    intitulent la colonne du prix unitaire « PU HT net » (en-tête conditionnel : choix d'affichage par défaut, à confirmer) ;
//    l'avoir, dont les lignes ne portent pas d'échéance, garde « PU HT » (cadrage § 4, hors périmètre : question à l'expert) ;
//  - RC-10, réponse « a » de Nelson du 13-12-2026 (cadrage § 2.3) : la facture imprime « Émise le … · Échéance : … », l'avoir
//    « Émis le … » seul ;
//  - AVO-1 avec RC-11 (réponse de Nelson du 13-12-2026 ; avis de l'expert-comptable sur #824 ; cadrage § 2.5) : le PDF de l'avoir
//    porte, après ses totaux, le bloc « Total hors taxes et TVA dus après application de la réduction », par taux de la facture
//    d'origine, facture moins avoirs, aux libellés distincts de ceux des totaux (N4 : « Taux τ % : X € HT, TVA Y € »,
//    « Total après réduction : X € HT, TVA Y € » ; choix d'affichage du code, à confirmer) ;
//  - RI-1 / RI-2 (réserves de l'avis sur #888 ; exception à Q12 A décidée par Nelson le 15-12-2026, « Oui aux deux », B1 du contrôle) : le
//    SIREN copié du client et la catégorie d'opération en toutes lettres, sur la facture comme sur l'avoir. Ces assertions sont
//    regroupées et portent « RI-1 / RI-2 » dans leur message.
//
// Données (dates passées de 2025 pour l'échéance ; la date de la facture est le jour de la société, chronologie de la
// numérotation) : abonnement trimestriel à échoir, remise du contrat 3 % (donnée de test saisie sur le contrat), une ligne de
// 1 × 100,00 € HT par mois à 20 % : le premier trimestre vaut 291,00 € HT (base 300,00 €, remise 9,00 €), TVA 58,20 €, TTC
// 349,20 €. Échéance de paiement saisie à J + 30 dans l'aperçu (distincte de la date de la facture). Avoir partiel, par l'API,
// de 1 × 91,00 € HT à 20 % : TVA 18,20 €, TTC 109,20 €. Bloc attendu : « Taux 20 % : 200,00 € HT, TVA 40,00 € » et « Total après
// réduction : 200,00 € HT, TVA 40,00 € ». Lectures écartées : les montants de l'avoir seul (91,00 / 18,20) ; ceux de la facture
// seule (291,00 / 58,20) ; un reste TTC (240,00) ; une TVA recalculée sur le reste (200,00 × 20 % = 40,00 : même valeur ici,
// écartée par les exemples E2 et E3 des tests du serveur, tests/pdf-factures-avoirs.test.mjs) ; un bloc avant les totaux de
// l'avoir.
//
// État partagé de la base conservée (option pour les débits, version active des mentions légales) : lu au début, rétabli à la
// fin, même en échec. Ce fichier ne dépend d'aucune donnée créée par un autre fichier (parcours répartis en quatre parts).

const TITRE_BLOC = 'Total hors taxes et TVA dus après application de la réduction';
const EN_TETES_APERCU_REMISE = ['Désignation', 'Qté', 'PU HT net', 'TVA', 'Total HT'];

type Client = { id: string; raisonSociale: string };
type Contrat = { id: string; designation: string; lignes: { id: string }[] };
type Piece = { id: string; numero: string | null; statut: string; type: string; totalHt: number; totalTva: number; totalTtc: number; dateEcheance?: string | null };

// --- Appels à l'API (accès de secours) ---
type Api = {
  lire: <T>(path: string) => Promise<T>;
  envoyer: <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, attendu?: number) => Promise<T>;
};
function outilsApi(request: APIRequestContext, token: string): Api {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    lire: async <T>(path: string) => {
      const reponse = await request.get(`${api}${path}`, { headers });
      expect(reponse.ok(), `GET ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
    envoyer: async <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, attendu?: number) => {
      const reponse = await request[methode](`${api}${path}`, { headers, data });
      if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      else expect(reponse.status(), `${methode.toUpperCase()} ${path} : ${await reponse.text()}`).toBe(attendu);
      return reponse.json() as Promise<T>;
    },
  };
}
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

// --- État partagé : lu au début, rétabli à la fin (modèle : contrats-recurrents-facture-echeance.spec.ts) ---
type Etat = { optionDebits: boolean | null; versionActive: number };
async function lireEtat(a: Api): Promise<Etat> {
  const societe = await a.lire<Record<string, unknown>>('/company');
  expect(Object.hasOwn(societe, 'optionDebits'), 'GET /api/company rend l’option pour les débits').toBe(true);
  const versions = await a.lire<{ version: number; actif: boolean; publieeLe: string | null }[]>('/mentions-legales');
  const active = versions.find((v) => v.actif && v.publieeLe);
  expect(active, 'une version des mentions légales est active (fixture session)').toBeTruthy();
  return { optionDebits: societe.optionDebits as boolean | null, versionActive: active!.version };
}
async function retablirEtat(a: Api, etat: Etat) {
  await a.envoyer('put', '/company', { optionDebits: etat.optionDebits });
  await a.envoyer('post', `/mentions-legales/${etat.versionActive}/publier`);
  expect(await lireEtat(a), 'état partagé rétabli').toEqual(etat);
}
// Émission d'une facture d'échéance possible : une version des mentions avec escompte (K-1b Q8 A) et l'option pour les débits à
// « Non » (K-1b Q1 A). Textes de parcours, et non textes légaux proposés.
async function preparerEmission(a: Api, suffixe: string) {
  const version = await a.envoyer<{ version: number }>('post', '/mentions-legales', {
    mentions: 'IRIS E2E — 1 rue des Tests, 14000 Caen', cgv: 'CGV de parcours', penalites: 'Pénalités de parcours',
    escompte: `Conditions d’escompte du parcours PDF ${suffixe}`, indemniteForfaitaire: 'Indemnité forfaitaire de parcours',
  }, 201);
  await a.envoyer('post', `/mentions-legales/${version.version}/publier`);
  await a.envoyer('put', '/company', { optionDebits: false });
}
async function abonnementTrimestrielRemise(a: Api, client: Client, suffixe: string): Promise<Contrat> {
  const designation = `Télésurveillance PDF ${suffixe}`;
  const contrat = await a.envoyer<Omit<Contrat, 'designation'>>('post', '/contrats-recurrents', {
    clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement trimestriel PDF ${suffixe}`, dateDebut: '01-01-2025',
    periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: '3', preavisMois: 1, regimeConsommateur: false,
    lignes: [{ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
  });
  await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin de l’abonnement du parcours' });
  return { ...contrat, designation };
}
// Jour JJ-MM-AAAA décalé de n jours (calendrier, sans fuseau).
function decaler(jourFr: string, jours: number) {
  const [j, m, a] = jourFr.split('-').map(Number);
  const date = new Date(Date.UTC(a, m - 1, j) + jours * 86_400_000);
  return `${String(date.getUTCDate()).padStart(2, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${date.getUTCFullYear()}`;
}

// --- Écrans ---
const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Échéancier de facturation (prévisionnel)', exact: true }) });
const rangEcheance = (page: Page, periode: string) => sectionEcheancier(page).locator('tbody tr').filter({ hasText: periode });
const panneauApercu = (page: Page) => page.getByRole('region', { name: 'Préparation de la facture de l’échéance' });
// Ligne d'une pièce dans la liste des factures, cherchée de page en page (base conservée) ; `sauf` écarte les lignes d'avoirs
// (« Origine : … ») quand la facture est cherchée par son numéro.
async function ligneDe(page: Page, raisonSociale: string, texte: string, sauf?: string): Promise<Locator> {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  while (await page.getByRole('button', { name: 'Page précédente' }).isEnabled()) {
    await page.getByRole('button', { name: 'Page précédente' }).click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  let ligne = page.locator('tbody tr', { hasText: raisonSociale }).filter({ hasText: texte });
  if (sauf) ligne = ligne.filter({ hasNotText: sauf });
  const presente = async () => {
    try { await expect(ligne.first()).toBeVisible({ timeout: 3_000 }); return true; } catch { return false; }
  };
  while (!(await presente())) {
    const suivante = page.getByRole('button', { name: 'Page suivante' });
    expect(await suivante.isEnabled(), `pièce ${texte} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  await expect(ligne).toHaveCount(1);
  return ligne;
}

// --- PDF téléchargé depuis l'écran, lu par pdf-parse (bibliothèque des tests du serveur), en lignes aux blancs réduits ---
type LecteurPdf = { getText: () => Promise<{ text: string }>; destroy: () => Promise<void> };
const { PDFParse } = createRequire(new URL('../../../server/package.json', import.meta.url))('pdf-parse') as { PDFParse: new (options: { data: Buffer }) => LecteurPdf };
async function pdfTelecharge(page: Page, ligne: Locator, numero: string) {
  const telechargement = page.waitForEvent('download');
  await ligne.getByRole('button', { name: 'PDF', exact: true }).click();
  const fichier = await telechargement;
  expect(fichier.suggestedFilename()).toBe(`${numero}.pdf`);
  const lecteur = new PDFParse({ data: await readFile(await fichier.path() as string) });
  try {
    const { text } = await lecteur.getText();
    const lignes = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !/^-- \d+ of \d+ --$/.test(l));
    return { lignes, texte: lignes.join('\n') };
  } finally { await lecteur.destroy(); }
}

test.describe('PDF des factures et des avoirs : « PU HT net » de l’aperçu au PDF, avoir partiel sans échéance avec ses totaux après réduction', () => {
  test.slow();

  test('l’administration prépare l’échéance remisée (« PU HT net » à l’écran), émet la facture, lit « PU HT net » et son échéance sur le PDF, puis lit sur le PDF de l’avoir partiel « Émis le » seul et les totaux dus après réduction (QN-2, RC-10 a, AVO-1)', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      await preparerEmission(a, suffixe);
      const client = await creerClient(`PDF factures avoirs ${suffixe}`);
      const { siren } = await a.lire<{ siren: string }>(`/clients/${client.id}`);
      const contrat = await abonnementTrimestrielRemise(a, client, suffixe);
      const jour = dateDuJour();
      const echeance = decaler(jour, 30);

      // 1. Aperçu de l'échéance du 01-01-2025 au 31-03-2025 : colonne « PU HT net » (QN-2), montants de l'échéance remisée.
      const page = await connexion('SA');
      const lectureEcheancier = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/echeancier`);
      await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
      expect((await lectureEcheancier).status()).toBe(200);
      const rang = rangEcheance(page, 'du 01-01-2025 au 31-03-2025');
      const lectureApercu = page.waitForResponse((r) => /\/apercu-facture$/.test(new URL(r.url()).pathname));
      await rang.getByRole('button', { name: 'Préparer la facture', exact: true }).click();
      expect((await lectureApercu).status()).toBe(200);
      const panneau = panneauApercu(page);
      await expect(panneau.getByRole('button', { name: 'Créer le brouillon', exact: true })).toBeVisible();
      const tableau = panneau.getByRole('table', { name: 'Lignes de la facture de l’échéance' });
      await expect(tableau.locator('thead th'), 'QN-2 : « PU HT net » dans l’aperçu').toHaveText(EN_TETES_APERCU_REMISE);
      await expect(tableau.locator('tbody tr')).toHaveCount(1);
      await expect(tableau.locator('tbody tr td').nth(0)).toContainText(contrat.designation);
      // « Qté » « 1 période » : unité de la ligne d'échéance (FE-2b Q4, réponse A de Nelson du 13-12-2026, lot CR-S1 ; attendu
      // repris par le lot, il était « 1 » sans unité).
      await expect(tableau.locator('tbody tr td')).toHaveText([/./, '1 période', '291,00 €', '20 %', '291,00 €']);

      // 2. Création du brouillon depuis l'aperçu, échéance de paiement à J + 30, puis émission depuis la liste des factures.
      await panneau.getByRole('textbox', { name: 'Échéance de paiement', exact: true }).fill(echeance);
      const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
      await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponseCreation = await creation;
      expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
      expect(reponseCreation.request().postDataJSON()).toEqual({ dateEmission: jour, dateEcheance: echeance, totalHtAttendu: 291 });
      await page.goto('/factures', { waitUntil: 'networkidle' });
      const ligneBrouillon = await ligneDe(page, client.raisonSociale, 'Brouillon');
      const emission = page.waitForResponse((r) => /^\/api\/factures\/[^/]+\/emettre$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
      await ligneBrouillon.getByRole('button', { name: 'Émettre', exact: true }).click();
      const reponseEmission = await emission;
      expect(reponseEmission.status(), await reponseEmission.text()).toBe(200);
      const facture = await reponseEmission.json() as Piece;
      expect([facture.totalHt, facture.totalTva, facture.totalTtc]).toEqual([291, 58.2, 349.2]);
      await expect(page.getByText(`Facture ${facture.numero} émise et figée.`, { exact: true })).toBeVisible();

      // 3. PDF de la facture, téléchargé depuis la liste : « Émise le J · Échéance : J + 30 » sous le titre (RC-10 a), en-tête
      //    « PU HT net » une fois (QN-2), aucun bloc après réduction (réservé à l'avoir).
      const pdfFacture = await pdfTelecharge(page, await ligneDe(page, client.raisonSociale, facture.numero!, 'Origine :'), facture.numero!);
      const rangTitre = pdfFacture.lignes.indexOf(`FACTURE ${facture.numero}`);
      expect(rangTitre, pdfFacture.texte).toBeGreaterThanOrEqual(0);
      expect(pdfFacture.lignes[rangTitre + 1], 'RC-10 a : dates de la facture').toBe(`Émise le ${jour} · Échéance : ${echeance}`);
      expect(pdfFacture.lignes, 'QN-2 : en-tête « PU HT net » du PDF').toContain('Désignation Qté PU HT net TVA Total HT');
      expect(pdfFacture.lignes.filter((l) => l.includes('PU HT')), 'un seul en-tête de prix unitaire').toHaveLength(1);
      for (const attendu of ['Total HT : 291,00 €', 'TVA 20 % sur 291,00 € : 58,20 €', 'TVA totale : 58,20 €', 'Total TTC : 349,20 €']) expect(pdfFacture.lignes, attendu).toContain(attendu);
      expect(pdfFacture.texte).not.toContain(TITRE_BLOC);

      // 4. Avoir partiel de 1 × 91,00 € HT à 20 %, par l'API ; sa ligne dans la liste.
      const avoir = await a.envoyer<Piece>('post', `/factures/${facture.id}/avoirs`, { lignes: [{ designation: `Geste commercial PDF ${suffixe}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 91, tauxTva: 20 }] }, 201);
      expect([avoir.type, avoir.totalHt, avoir.totalTva, avoir.totalTtc]).toEqual(['AVOIR', 91, 18.2, 109.2]);
      expect(avoir.dateEcheance, 'l’avoir garde sa date d’échéance en base (RC-10 a)').toBeTruthy();
      await page.reload({ waitUntil: 'networkidle' });
      const ligneAvoir = await ligneDe(page, client.raisonSociale, avoir.numero!);
      await expect(ligneAvoir).toContainText(`Origine : ${facture.numero}`);

      // 5. PDF de l'avoir : « Émis le J » seul, puis la facture d'origine ; aucune « Échéance : » ; en-tête « PU HT » (lignes sans
      //    échéance) ; le bloc juste après « Total TTC : 109,20 € », aux montants de la facture moins l'avoir.
      const pdfAvoir = await pdfTelecharge(page, ligneAvoir, avoir.numero!);
      const rangAvoir = pdfAvoir.lignes.indexOf(`AVOIR ${avoir.numero}`);
      expect(rangAvoir, pdfAvoir.texte).toBeGreaterThanOrEqual(0);
      expect(pdfAvoir.lignes.slice(rangAvoir + 1, rangAvoir + 3), 'RC-10 a : « Émis le » seul').toEqual([`Émis le ${jour}`, `Facture d’origine : ${facture.numero} du ${jour}`]);
      expect(pdfAvoir.lignes.filter((l) => /Échéance :/u.test(l)), 'RC-10 a : aucune échéance sur l’avoir').toEqual([]);
      expect(pdfAvoir.texte, 'l’échéance de la facture d’origine n’est pas reprise').not.toContain(echeance);
      expect(pdfAvoir.lignes, 'en-tête « PU HT » de l’avoir (cadrage § 4)').toContain('Désignation Qté PU HT TVA Total HT');
      const rangBloc = pdfAvoir.lignes.indexOf(TITRE_BLOC);
      expect(rangBloc, `AVO-1 : bloc présent\n${pdfAvoir.texte}`).toBeGreaterThan(0);
      expect(pdfAvoir.lignes.slice(rangBloc - 4, rangBloc + 3), 'AVO-1 : totaux de l’avoir, puis le bloc').toEqual([
        'Total HT : 91,00 €', 'TVA 20 % sur 91,00 € : 18,20 €', 'TVA totale : 18,20 €', 'Total TTC : 109,20 €',
        TITRE_BLOC, 'Taux 20 % : 200,00 € HT, TVA 40,00 €', 'Total après réduction : 200,00 € HT, TVA 40,00 €',
      ]);
      expect(pdfAvoir.lignes.filter((l) => l === TITRE_BLOC), 'bloc une seule fois').toHaveLength(1);

      // 6. RI-1 / RI-2 : SIREN copié du client sous son adresse et catégorie d'opération en toutes lettres, sur la facture comme
      //    sur l'avoir (copies de la facture d'origine).
      for (const [quoi, pdf] of [['facture', pdfFacture], ['avoir', pdfAvoir]] as const) {
        expect(pdf.lignes, `RI-1 / RI-2 : SIREN du client sur la ${quoi}`).toContain(`SIREN du client : ${siren}`);
        expect(pdf.lignes, `RI-1 / RI-2 : catégorie d’opération sur la ${quoi}`).toContain('Catégorie d’opération : Prestation de services');
      }
    } finally {
      await retablirEtat(a, etat);
    }
  });
});

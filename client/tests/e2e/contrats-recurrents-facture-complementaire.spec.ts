import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot CR-S3 (contrats récurrents, suites) : facture complémentaire d'une ligne ajoutée dans une période déjà facturée.
// Décision appliquée, mot pour mot : question K-1b Q3 posée à Nelson, « Exemple : le trimestre est facturé le 01-04-2027, puis
// une ligne est ajoutée le 10-04-2027. A (recommandée) : facture complémentaire pour cette seule ligne, du 10-04 au 30-06, datée
// au plus tôt du 10-04. […] La règle devient « une ligne et une période, une seule facture », au lieu de « une période, une
// facture » » ; réponse de Nelson du 13-12-2026 : « Q3: A ». Choix par défaut du cadrage, à confirmer : C1 (nom « facture
// complémentaire »), C2 (date au plus tôt : premier jour facturé de ses lignes), C3 (période couverte du premier au dernier jour
// facturé de ses lignes), C5 (statut « Complément à facturer », statut par ligne, une facture par entrée de la colonne
// « Facture »), C6 (textes : « Préparer la facture complémentaire », « Facture complémentaire de l’échéance », rappel
// FACTURE_COMPLEMENTAIRE de l'aperçu, « en partie figé par les factures », « figé par les factures »).
//
// Parcours critique (montants, factures figées ; règle 2 de la méthode), dans Chromium, de l'ajout de la ligne à l'émission
// depuis Factures et au PDF. Données créées par l'API, libellés suffixés (base conservée, fichier autonome : aucune donnée d'un
// autre fichier, CONFIGURATION-ENVIRONNEMENT, « Parcours répartis en quatre parts »), dates passées de 2025 ; la date des
// factures est le jour de la société (chronologie de la numérotation). État partagé de la base (option pour les débits, version
// active des mentions légales, texte de la mention de régularisation) : lu au début et rétabli à la fin, même en échec, comme
// contrats-recurrents-facture-echeance.spec.ts (R2 du cadrage K-1b-3).
//
// Montants (aucun calcul nouveau : la part de la ligne ajoutée est celle de l'échéancier ; règle de Nelson du 05-12-2026, « Une
// période incomplète (début ou fin en cours de période) est au prorata des jours de cette période, jamais des jours de
// l'année. » ; Q4 A du 06-12-2026, fraction mois par mois). L'écran affiche les montants du serveur tels quels ; les lectures
// écartées sont prouvées au centime par contrats-recurrents-facture-complementaire.test.mjs et rappelées ici :
//  - abonnement trimestriel à échoir sans remise, L1 : 1 × 100,00 € HT par mois à 20 %, du 01-01-2025 au 31-12-2025 ; facture
//    d'origine du 2e trimestre : 300,00 € HT, TVA 60,00 €, TTC 360,00 € ;
//  - L3, ajoutée par l'écran : 1 × 45,55 € HT par mois à 20 %, du 10-04-2025 ; sa part du trimestre, du 10-04-2025 au
//    30-06-2025 : 45,55 × (21/30 + 1 + 1) = 122,985 → 122,99 € HT. Écarte l'arrondi au pair ou la troncature (122,98), le
//    prorata des jours du trimestre (123,14), celui des jours de l'année (122,80), le trimestre entier (136,65) ; TVA 20 % de
//    122,99 = 24,598 → 24,60 € (troncature : 24,59), TTC 147,59 € ;
//  - montant de l'échéance : 300,00 figés + 122,99 calculés = 422,99 € HT (écarte 300,00, montants figés seuls, et 436,65,
//    trimestre recalculé entier) ; la facture complémentaire ne porte que L3 (écarte une facture de tout le trimestre, 422,99 €,
//    ou une facture d'origine modifiée).

const TITRE_ECHEANCIER = 'Échéancier de facturation (prévisionnel)';
const T2 = 'du 01-04-2025 au 30-06-2025';
const T3 = 'du 01-07-2025 au 30-09-2025';
// Textes des écrans (client/src/components/EcheancierContrat.tsx, PreparationFactureEcheance.tsx, lib/factureEcheance.ts) et du
// serveur (server/src/domaines/contratsRecurrents/facturation.ts), mot pour mot ; choix C5 et C6 du cadrage, à confirmer.
const BOUTON_COMPLEMENT = 'Préparer la facture complémentaire';
const BOUTON_FACTURE = 'Préparer la facture';
const TITRE_COMPLEMENT = `Facture complémentaire de l’échéance ${T2}`;
const RAPPEL_FACTURE_COMPLEMENTAIRE = 'Cette échéance a déjà une facture : celle-ci facture à part les seules lignes qui n’y figurent pas.';
const SUCCES_BROUILLON = 'Brouillon créé : il ne porte aucun numéro tant qu’il n’est pas émis. Ses mentions se modifient et il s’émet depuis Factures.';
const EN_PARTIE_FIGE = 'en partie figé par les factures';
const FIGE_PAR_LES_FACTURES = 'figé par les factures';
const EN_TETES_APERCU = ['Désignation', 'Qté', 'PU HT', 'TVA', 'Total HT'];
const QTE = '1 période';

type Client = { id: string; raisonSociale: string };
type Contrat = { id: string; libelle: string; designation: string; lignes: { id: string }[] };
type Facture = { id: string; numero: string | null; statut: string; totalHt: number; totalTva: number; totalTtc: number; contratRecurrentId?: string | null; echeanceDebut?: string | null; periodeDebut?: string | null; periodeFin?: string | null; datePrestation?: string | null };
type EntreeJournal = { action: string; detail: string | null };

// --- Appels à l'API (accès de secours), comme contrats-recurrents-facture-echeance.spec.ts ---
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

// --- État partagé : lu au début, rétabli à la fin (même aide que contrats-recurrents-facture-echeance.spec.ts) ---
type Etat = { optionDebits: boolean | null; versionActive: number; mentionRegularisation: string };
async function lireEtat(a: Api): Promise<Etat> {
  const societe = await a.lire<Record<string, unknown>>('/company');
  expect(Object.hasOwn(societe, 'optionDebits'), 'GET /api/company rend l’option pour les débits').toBe(true);
  const versions = await a.lire<{ version: number; actif: boolean; publieeLe: string | null }[]>('/mentions-legales');
  const active = versions.find((v) => v.actif && v.publieeLe);
  expect(active, 'une version des mentions légales est active (fixture session)').toBeTruthy();
  const parametres = await a.lire<{ mentionRegularisation: string }>('/parametres');
  expect(typeof parametres.mentionRegularisation).toBe('string');
  return { optionDebits: societe.optionDebits as boolean | null, versionActive: active!.version, mentionRegularisation: parametres.mentionRegularisation };
}
async function retablirEtat(a: Api, etat: Etat) {
  await a.envoyer('put', '/company', { optionDebits: etat.optionDebits });
  await a.envoyer('post', `/mentions-legales/${etat.versionActive}/publier`);
  await a.envoyer('put', '/parametres', { mentionRegularisation: etat.mentionRegularisation });
  const relu = await lireEtat(a);
  expect(relu, 'état partagé rétabli').toEqual(etat);
}
// Émission possible : une version des mentions légales avec les cinq textes qu'exige toute version nouvelle (FE-2c-1, Q10 A),
// publiée, et l'option pour les débits à « Non » (K-1b Q8 A, Q1 A). Textes de parcours, et non textes légaux proposés.
async function preparerEmission(a: Api, suffixe: string) {
  const version = await a.envoyer<{ version: number }>('post', '/mentions-legales', {
    mentions: 'IRIS E2E — 1 rue des Tests, 14000 Caen', cgv: 'CGV de parcours', penalites: 'Pénalités de parcours',
    escompte: `Conditions d’escompte du parcours CRS3 ${suffixe}`, indemniteForfaitaire: 'Indemnité forfaitaire de parcours',
  }, 201);
  await a.envoyer('post', `/mentions-legales/${version.version}/publier`);
  await a.envoyer('put', '/company', { optionDebits: false });
}

// --- Contrat et facture d'origine, par l'API ---
async function abonnementTrimestriel(a: Api, client: Client, suffixe: string): Promise<Contrat> {
  const designation = `Télésurveillance CRS3 ${suffixe}`;
  const contrat = await a.envoyer<Omit<Contrat, 'designation'>>('post', '/contrats-recurrents', {
    clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement trimestriel CRS3 ${suffixe}`, dateDebut: '01-01-2025',
    periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
    lignes: [{ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
  });
  await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin de l’abonnement du parcours' });
  return { ...contrat, designation };
}
async function brouillonParApi(a: Api, contratId: string, debut: string) {
  const apercu = await a.lire<{ totalHt: number }>(`/contrats-recurrents/${contratId}/echeances/${debut}/apercu-facture`);
  return a.envoyer<Facture>('post', `/contrats-recurrents/${contratId}/echeances/${debut}/facture`, { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), totalHtAttendu: apercu.totalHt }, 201);
}
const facturesDuContrat = async (a: Api, contratId: string) => (await a.lire<Facture[]>('/factures')).filter((f) => f.contratRecurrentId === contratId);
const etatDesFactures = async (a: Api, contratId: string) => (await facturesDuContrat(a, contratId))
  .map((f) => [f.statut, f.periodeDebut?.slice(0, 10), f.periodeFin?.slice(0, 10), f.totalHt, f.totalTva, f.totalTtc])
  .sort((x, y) => String(x[1]).localeCompare(String(y[1])));

// --- Fiche du contrat : lignes, échéancier et aperçu ---
const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: TITRE_ECHEANCIER, exact: true }) });
const rangEcheance = (page: Page, periode: string) => sectionEcheancier(page).locator('tbody tr').filter({ hasText: periode });
const detailLignes = (rang: Locator) => rang.locator('td').nth(2).locator('li');
const celluleMontant = (rang: Locator) => rang.locator('td').nth(3);
const celluleFacture = (rang: Locator) => rang.locator('td').nth(4);
const panneauApercu = (page: Page) => page.getByRole('region', { name: 'Préparation de la facture de l’échéance' });
async function ouvrirFiche(page: Page, contratId: string) {
  const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/echeancier`);
  await page.goto(`/contrats-recurrents/${contratId}`, { waitUntil: 'networkidle' });
  expect((await lecture).status()).toBe(200);
  await expect(sectionEcheancier(page)).toBeVisible();
}
// Lignes de l'aperçu : désignation (texte propre de la cellule), textes en petit dessous, puis Qté, PU HT, TVA, Total HT.
const lignesApercu = (panneau: Locator) => panneau.getByRole('table', { name: 'Lignes de la facture de l’échéance' }).locator('tbody tr').evaluateAll((trs) => trs.map((tr) => {
  const td = [...tr.querySelectorAll('td')];
  return {
    designation: [...td[0].childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join(''),
    dessous: [...td[0].querySelectorAll('span')].map((s) => s.textContent ?? ''),
    colonnes: td.slice(1).map((c) => c.textContent ?? ''),
  };
}));
const totauxApercu = (panneau: Locator) => panneau.locator('[aria-label="Totaux de la facture de l’échéance"] p').allTextContents();
const alertesCreation = (panneau: Locator) => panneau.getByRole('alert', { name: 'Refus de la création' });
const alertesEmission = (panneau: Locator) => panneau.getByRole('status', { name: 'Refus de l’émission' });
const rappelsApercu = (panneau: Locator) => panneau.getByRole('status', { name: 'Rappels avant l’émission' });

// --- Écran Factures ---
async function ligneDe(page: Page, raisonSociale: string, texte: string | RegExp, sauf?: string): Promise<Locator> {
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
    expect(await suivante.isEnabled(), `pièce ${String(texte)} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  return ligne;
}
const celluleOrigine = (ligne: Locator) => ligne.locator('td').nth(3);
async function emettreDepuisLaListe(page: Page, ligne: Locator) {
  const reponse = page.waitForResponse((r) => /^\/api\/factures\/[^/]+\/emettre$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
  await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
  return reponse;
}

// --- PDF émis, téléchargé depuis l'écran, lu par pdf-parse (bibliothèque des tests du serveur) ---
type LecteurPdf = { getText: () => Promise<{ text: string }>; destroy: () => Promise<void> };
const { PDFParse } = createRequire(new URL('../../../server/package.json', import.meta.url))('pdf-parse') as { PDFParse: new (options: { data: Buffer }) => LecteurPdf };
const aplatir = (texte: string) => texte.replace(/\s+/g, ' ').trim();
async function textePdf(page: Page, ligne: Locator, numero: string) {
  const telechargement = page.waitForEvent('download');
  await ligne.getByRole('button', { name: 'PDF', exact: true }).click();
  const fichier = await telechargement;
  expect(fichier.suggestedFilename()).toBe(`${numero}.pdf`);
  const lecteur = new PDFParse({ data: await readFile(await fichier.path() as string) });
  try {
    const { text } = await lecteur.getText();
    return aplatir(text.split('\n').filter((l) => !/^-- \d+ of \d+ --$/.test(l.trim())).join('\n'));
  } finally { await lecteur.destroy(); }
}
const rangNumero = (numero: string) => Number(/(\d+)$/.exec(numero)![1]);
const prefixeNumero = (numero: string) => numero.replace(/\d+$/, '');

test.describe('contrats récurrents : facture complémentaire d’une ligne ajoutée dans une période facturée (CR-S3)', () => {
  test.slow();

  // Critères observables du cadrage CR-S3 : 1 (exemple de la question), 2 (statut « Complément à facturer » et bouton
  // « Préparer la facture complémentaire »), 3 (aperçu de la seule ligne nouvelle, titre, rappel), 4 (création, l'émission se
  // fait depuis Factures), 5 (facture d'origine inchangée, numéro suivant, échéance « Facturée », figée par les deux factures).
  // Témoins : le 3e trimestre, sans facture, garde « Préparer la facture » (le libellé suit le statut, et non la présence d'une
  // ligne ajoutée) ; avant l'ajout, le 2e trimestre n'a aucun bouton (une période toute facturée ne se prépare plus).
  test('ligne ajoutée le 10-04-2025 dans le trimestre facturé : « Complément à facturer », « Préparer la facture complémentaire », aperçu de la seule ligne nouvelle (122,99 € HT), brouillon créé puis émis depuis Factures au numéro suivant, trimestre figé par les deux factures', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const etat = await lireEtat(a);
    try {
      const suffixe = suffixeUnique();
      await preparerEmission(a, suffixe);
      const client = await creerClient(`complement CRS3 ${suffixe}`);
      const contrat = await abonnementTrimestriel(a, client, suffixe);
      const origine = await brouillonParApi(a, contrat.id, '2025-04-01');
      expect([origine.statut, origine.numero, origine.totalHt, origine.totalTva, origine.totalTtc]).toEqual(['BROUILLON', null, 300, 60, 360]);

      const page = await connexion('SA');
      await ouvrirFiche(page, contrat.id);
      const rangT2 = rangEcheance(page, T2);
      const rangT3 = rangEcheance(page, T3);
      // Avant l'ajout : une facture, toutes les lignes figées par elle ; aucun bouton.
      await expect(celluleFacture(rangT2).locator('span')).toHaveText(['Brouillon']);
      await expect(celluleMontant(rangT2)).toHaveText(/^300,00\s€\s*figé par la facture$/);
      await expect(rangT2.getByRole('button')).toHaveCount(0);
      await expect(rangT3.getByRole('button', { name: BOUTON_FACTURE, exact: true })).toBeVisible();

      // Ajout de L3 par l'écran, au 10-04-2025, dans le trimestre facturé (borne : 01-04-2025, premier jour de la dernière
      // période facturée ; le refus d'une date antérieure est joué par le scénario 8 de contrats-recurrents-facture-echeance.spec.ts).
      const designationL3 = `Option vidéo CRS3 ${suffixe}`;
      const sectionLignes = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lignes de prix', exact: true }) });
      await sectionLignes.getByRole('button', { name: 'Ajouter une ligne', exact: true }).click();
      const ajout = sectionLignes.locator('form').filter({ has: page.getByRole('button', { name: 'Ajouter la ligne' }) });
      const zone = (nom: string) => ajout.getByRole('textbox', { name: nom, exact: true });
      await zone('Désignation').fill(designationL3);
      await ajout.getByRole('combobox', { name: 'Nature', exact: true }).selectOption({ label: 'Prestation' });
      await zone('Quantité').fill('1');
      await zone('Prix unitaire HT (€)').fill('45,55');
      await zone('Taux de TVA (%)').fill('20');
      await zone('Date de début (JJ-MM-AAAA)').fill('10-04-2025');
      await zone('Motif de l’ajout (obligatoire)').fill('Option ajoutée au parcours CRS3');
      const ajoutLigne = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/lignes` && r.request().method() === 'POST');
      const relecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/echeancier`);
      await ajout.getByRole('button', { name: 'Ajouter la ligne' }).click();
      const reponseAjout = await ajoutLigne;
      expect(reponseAjout.status(), await reponseAjout.text()).toBe(201);
      expect((await relecture).status()).toBe(200);

      // Échéancier relu : statut de chaque facture, puis « Complément à facturer » ; statut de chaque ligne ; montant en partie
      // figé (422,99 € = 300,00 figés + 122,99 calculés) ; « Préparer la facture complémentaire ».
      await expect(celluleFacture(rangT2).locator('span')).toHaveText(['Brouillon', 'Complément à facturer']);
      await expect(celluleMontant(rangT2)).toHaveText(/^422,99\s€\s*en partie figé par les factures$/);
      await expect(celluleMontant(rangT2).locator('span')).toHaveText(EN_PARTIE_FIGE);
      await expect(detailLignes(rangT2)).toHaveText([
        `${contrat.designation} : 300,00 € (TVA 20 %, base 300,00 €, remise 0,00 €, brouillon)`,
        `${designationL3} : 122,99 € (TVA 20 %, du 10-04-2025 au 30-06-2025, base 122,99 €, remise 0,00 €, à facturer)`,
      ]);
      await expect(rangT2.getByRole('link', { name: 'Ouvrir Factures' })).toHaveAttribute('href', '/factures');
      const bouton = rangT2.getByRole('button', { name: BOUTON_COMPLEMENT, exact: true });
      await expect(bouton).toHaveAttribute('aria-controls', 'preparation-facture-echeance');
      await expect(rangT2.getByRole('button', { name: BOUTON_FACTURE, exact: true })).toHaveCount(0);
      await expect(rangT3.getByRole('button', { name: BOUTON_FACTURE, exact: true })).toBeVisible();
      await expect(rangT3.getByRole('button', { name: BOUTON_COMPLEMENT, exact: true })).toHaveCount(0);

      // Aperçu : titre de la facture complémentaire, L3 seule au prorata, totaux, période couverte des jours facturés, rappel
      // sans refus, dates préremplies au jour de la société.
      const lecture = page.waitForResponse((r) => /\/apercu-facture$/.test(new URL(r.url()).pathname));
      await bouton.click();
      expect((await lecture).status()).toBe(200);
      const panneau = panneauApercu(page);
      await expect(bouton).toHaveAttribute('aria-expanded', 'true');
      await expect(panneau.getByRole('heading', { level: 3 })).toHaveText(TITRE_COMPLEMENT);
      expect(await panneau.getByRole('table').locator('thead th').allTextContents()).toEqual(EN_TETES_APERCU);
      expect(await lignesApercu(panneau)).toEqual([{ designation: `${designationL3} du 10-04-2025 au 30-06-2025`, dessous: [], colonnes: [QTE, '122,99 €', '20 %', '122,99 €'] }]);
      expect(await totauxApercu(panneau)).toEqual(['Total HT : 122,99 €', 'TVA 20 % sur 122,99 € : 24,60 €', 'TVA totale : 24,60 €', 'Total TTC : 147,59 €']);
      await expect(panneau.getByText('Période couverte : du 10-04-2025 au 30-06-2025', { exact: true })).toBeVisible();
      await expect(panneau.getByText('Date de la prestation : 30-06-2025', { exact: true })).toBeVisible();
      await expect(alertesCreation(panneau)).toHaveCount(0);
      await expect(alertesEmission(panneau)).toHaveCount(0);
      await expect(rappelsApercu(panneau).locator('li')).toHaveText([RAPPEL_FACTURE_COMPLEMENTAIRE]);
      await expect(panneau.getByRole('textbox', { name: 'Date de la facture', exact: true })).toHaveValue(dateDuJour());

      // Création : brouillon de L3 seule ; la facture d'origine est inchangée.
      const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
      await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponseCreation = await creation;
      expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
      const complement = await reponseCreation.json() as Facture;
      await expect(panneau.getByRole('status').filter({ hasText: SUCCES_BROUILLON })).toContainText(SUCCES_BROUILLON);
      expect(await etatDesFactures(a, contrat.id)).toEqual([
        ['BROUILLON', '2025-04-01', '2025-06-30', 300, 60, 360],
        ['BROUILLON', '2025-04-10', '2025-06-30', 122.99, 24.6, 147.59],
      ]);
      const journalComplement = await a.lire<EntreeJournal[]>(`/factures/${complement.id}/journal`);
      expect(journalComplement.map((j) => [j.action, j.detail])).toEqual([['CREATION_BROUILLON', `Origine CONTRAT_RECURRENT, contrat ${contrat.libelle}, échéance du 01-04-2025 au 30-06-2025, facture complémentaire`]]);
      // Échéancier relu : deux brouillons, toutes les lignes figées, plus de bouton.
      await expect(celluleFacture(rangT2).locator('span')).toHaveText(['Brouillon', 'Brouillon']);
      await expect(celluleMontant(rangT2)).toHaveText(/^422,99\s€\s*figé par les factures$/);
      await expect(rangT2.getByRole('button')).toHaveCount(0);

      // Factures : la facture complémentaire porte la période de ses jours facturés ; émission de la facture d'origine, puis de
      // la facture complémentaire, au numéro suivant.
      await rangT2.getByRole('link', { name: 'Ouvrir Factures' }).click();
      await expect(page).toHaveURL(/\/factures$/);
      await expect(celluleOrigine(await ligneDe(page, client.raisonSociale, /147,59\s€/))).toContainText('Période couverte : du 10-04-2025 au 30-06-2025');
      await expect(celluleOrigine(await ligneDe(page, client.raisonSociale, /360,00\s€/))).toContainText('Période couverte : du 01-04-2025 au 30-06-2025');
      const emissionOrigine = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, /360,00\s€/));
      expect(emissionOrigine.status(), await emissionOrigine.text()).toBe(200);
      const origineEmise = await emissionOrigine.json() as Facture;
      await expect(page.getByText(`Facture ${origineEmise.numero} émise et figée.`, { exact: true })).toBeVisible();
      const emissionComplement = await emettreDepuisLaListe(page, await ligneDe(page, client.raisonSociale, /147,59\s€/));
      expect(emissionComplement.status(), await emissionComplement.text()).toBe(200);
      const complementEmis = await emissionComplement.json() as Facture;
      await expect(page.getByText(`Facture ${complementEmis.numero} émise et figée.`, { exact: true })).toBeVisible();
      expect([prefixeNumero(complementEmis.numero!), rangNumero(complementEmis.numero!)]).toEqual([prefixeNumero(origineEmise.numero!), rangNumero(origineEmise.numero!) + 1]);
      expect([complementEmis.id, complementEmis.totalHt, complementEmis.totalTva, complementEmis.totalTtc]).toEqual([complement.id, 122.99, 24.6, 147.59]);

      // PDF de la facture complémentaire : L3 seule, ses jours facturés, ses totaux ; L1 absente.
      const pdf = await textePdf(page, await ligneDe(page, client.raisonSociale, complementEmis.numero!, 'Origine :'), complementEmis.numero!);
      for (const attendu of ['Période couverte : du 10-04-2025 au 30-06-2025', 'Date de la prestation : 30-06-2025', 'Total HT : 122,99 €', 'TVA 20 % sur 122,99 € : 24,60 €', 'Total TTC : 147,59 €']) expect(pdf, attendu).toContain(attendu);
      expect(pdf).not.toContain(contrat.designation);

      // Échéancier : trimestre « Facturée » par les deux factures, montants figés par elles, sans statut par ligne.
      await ouvrirFiche(page, contrat.id);
      await expect(celluleFacture(rangT2).locator('span')).toHaveText([`Facturée ${origineEmise.numero}`, `Facturée ${complementEmis.numero}`]);
      await expect(celluleMontant(rangT2).locator('span')).toHaveText(FIGE_PAR_LES_FACTURES);
      await expect(celluleMontant(rangT2)).toHaveText(/^422,99\s€\s*figé par les factures$/);
      await expect(detailLignes(rangT2)).toHaveText([
        `${contrat.designation} : 300,00 € (TVA 20 %, base 300,00 €, remise 0,00 €)`,
        `${designationL3} : 122,99 € (TVA 20 %, du 10-04-2025 au 30-06-2025, base 122,99 €, remise 0,00 €)`,
      ]);
      await expect(rangT2.getByRole('button')).toHaveCount(0);
      expect(await etatDesFactures(a, contrat.id)).toEqual([
        ['EMISE', '2025-04-01', '2025-06-30', 300, 60, 360],
        ['EMISE', '2025-04-10', '2025-06-30', 122.99, 24.6, 147.59],
      ]);
    } finally {
      await retablirEtat(a, etat);
    }
  });
});

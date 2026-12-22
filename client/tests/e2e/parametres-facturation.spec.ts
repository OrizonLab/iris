import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, choisirClient, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « paramètres de facturation » (RC-17, QN-4). Décisions appliquées (réponses de Nelson du 13-12-2026, questions groupées,
// mot pour mot) : RC-17, « 30jours par defaut mais reste parametrable » (l'échéance d'une nouvelle facture est préremplie à la
// date de la facture plus ce délai) ; QN-4, « avertissement parametrable », précision « A » (seuil vide à l'installation : aucun
// avertissement tant que la société ne l'a pas réglé). Choix par défaut du cadrage, à confirmer : C3 (lecture par l'assistante
// technique), C4 (l'échéance suit la date de la facture tant qu'elle n'est pas modifiée à la main ; les mentions d'un brouillon
// d'échéance ne la recalculent pas), C5 (avertissement à l'écran seulement, non bloquant, strictement au-delà du seuil), C6
// (section dans « Marges & Commissions ») ; corrections du contrôle de cohérence de mode 1 : B1 (échec de la lecture des
// réglages : dates désactivées sur le nouveau brouillon, échéance non préremplie et message sur la préparation d'une échéance,
// aucun avertissement), B2 (texte de l'avertissement), N2 (libellés), N4 (titre de la section), N10 (facture complémentaire,
// `role="status"`).
//
// Parcours critiques (factures ; règle 2 de la méthode), dans Chromium :
//  1. l'administrateur règle le délai et le seuil dans « Marges & Commissions », section « Échéance de paiement des factures » ;
//     un délai vide ou mal écrit est refusé par le navigateur, un délai de 366 jours par le serveur ; le journal
//     d'administration dit les deux réglages en français ; le seuil se vide ;
//  2. nouveau brouillon (Factures) : échéance préremplie à 30 jours, puis au délai réglé, pour l'administration et pour
//     l'assistante technique ; elle suit la date de la facture tant qu'elle n'est pas modifiée ; avertissement en
//     `role="status"` au-delà du seuil, rien au seuil ; la création n'est pas bloquée et envoie les dates affichées ;
//  3. facture d'une échéance de contrat récurrent et facture complémentaire : échéance préremplie au délai réglé, qui suit la
//     date de la facture ; avertissement ; mentions du brouillon : avertissement au-delà du seuil, échéance jamais recalculée ;
//  4. échec de la lecture des réglages (modèle echec-reseau-factures.spec.ts).
// Données créées par l'API, libellés suffixés (fichier autonome : aucune donnée d'un autre fichier, CONFIGURATION-ENVIRONNEMENT,
// « Parcours répartis en quatre parts »). Réglages de la société (délai, seuil) lus au début de chaque test et rétablis à la fin,
// même en échec : d'autres parcours lisent l'échéance préremplie au délai de l'installation (30 jours). Dates de 2025 pour les
// contrats ; la date d'une facture est le jour de la société (Europe/Paris, dateDuJour) ou un jour passé.

// Textes des écrans, mot pour mot (B2, N2, N4 ; textes du code du lot pour les messages que le cadrage ne fixe pas).
const avertissement = (ecart: string, seuil: string) => `L’échéance de paiement tombe ${ecart} après la date de la facture, au-delà du seuil de ${seuil} réglé par la société. Vérifiez les délais de paiement applicables.`;
const NOM_AVERTISSEMENT = 'Avertissement sur l’échéance de paiement';
const REFUS_DELAI = 'Le délai de paiement par défaut doit être un nombre entier de jours entre 0 et 365.';
const ECHEC_REGLAGES_PREPARATION = 'Le délai de paiement par défaut n’a pas pu être lu : saisissez l’échéance de paiement.';
const LIBELLE_DELAI = 'Délai de paiement par défaut (jours)';
const LIBELLE_SEUIL = 'Seuil d’avertissement de l’échéance de paiement (jours)';
const T1 = 'du 01-01-2025 au 31-03-2025';
const T2 = 'du 01-04-2025 au 30-06-2025';

// Jour JJ-MM-AAAA décalé de n jours civils (calcul en UTC, sur le jour écrit) ; AAAA-MM-JJ du même jour.
const plusJours = (jour: string, n: number) => {
  const [j, m, a] = jour.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + n));
  return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
};
const iso = (jour: string) => jour.split('-').reverse().join('-');
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

type Reglages = { delaiPaiementJours: number; seuilEcheancePaiementJours: number | null };
type Facture = { id: string; numero: string | null; statut: string; dateEmission: string; dateEcheance: string; contratRecurrentId?: string | null };
type Contrat = { id: string; libelle: string; lignes: { id: string }[] };

// --- Appels à l'API (accès de secours) ---
function outilsApi(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const lire = async <T>(path: string) => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `GET ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const envoyer = async <T>(methode: 'post' | 'put' | 'patch', path: string, data?: object, attendu?: number) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${path} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    else expect(reponse.status(), `${methode.toUpperCase()} ${path} : ${await reponse.text()}`).toBe(attendu);
    return reponse.json() as Promise<T>;
  };
  const reglages = async (): Promise<Reglages> => {
    const p = await lire<Reglages>('/parametres');
    return { delaiPaiementJours: p.delaiPaiementJours, seuilEcheancePaiementJours: p.seuilEcheancePaiementJours };
  };
  const regler = (r: Partial<Reglages>) => envoyer('put', '/parametres', r);
  return { lire, envoyer, reglages, regler };
}
type Api = ReturnType<typeof outilsApi>;
// Réglages lus au début du test et rétablis à la fin, même en échec.
async function avecReglages(a: Api, corps: () => Promise<void>) {
  const initiaux = await a.reglages();
  try {
    await corps();
  } finally {
    await a.regler(initiaux);
    expect(await a.reglages(), 'réglages de la société rétablis').toEqual(initiaux);
  }
}

// --- Écran Factures : nouveau brouillon ---
const champEmission = (page: Page) => page.getByRole('textbox', { name: 'Date d’émission', exact: true });
const champEcheance = (page: Page) => page.getByRole('textbox', { name: 'Date d’échéance', exact: true });
const avertissementDe = (portee: Page | Locator) => portee.getByRole('status', { name: NOM_AVERTISSEMENT, exact: true });
async function ouvrirNouveauBrouillon(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await page.getByRole('button', { name: /Nouvelle facture/ }).click();
  await expect(champEmission(page)).toBeEnabled();
  await expect(champEcheance(page)).toBeEnabled();
}

// --- Contrat récurrent et préparation de la facture d'une échéance ---
// Abonnement trimestriel à échoir, sans remise, une ligne de 100 € par mois du 01-01-2025 au 31-12-2025.
async function abonnementTrimestriel(a: Api, clientId: string, suffixe: string): Promise<Contrat> {
  const contrat = await a.envoyer<Contrat>('post', '/contrats-recurrents', {
    clientId, type: 'ABONNEMENT', libelle: `Abonnement échéance de paiement ${suffixe}`, dateDebut: '01-01-2025',
    periodiciteFacturationMois: 3, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1, regimeConsommateur: false,
    lignes: [{ designation: `Télésurveillance échéance ${suffixe}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
  });
  await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes/${contrat.lignes[0].id}/cloture`, { dateFin: '31-12-2025', motif: 'Fin de l’abonnement du parcours' });
  return contrat;
}
async function brouillonParApi(a: Api, contratId: string, debut: string, dates: { dateEmission: string; dateEcheance: string }) {
  const apercu = await a.lire<{ totalHt: number }>(`/contrats-recurrents/${contratId}/echeances/${debut}/apercu-facture`);
  return a.envoyer<Facture>('post', `/contrats-recurrents/${contratId}/echeances/${debut}/facture`, { ...dates, totalHtAttendu: apercu.totalHt }, 201);
}
const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Échéancier de facturation (prévisionnel)', exact: true }) });
const rangEcheance = (page: Page, periode: string) => sectionEcheancier(page).locator('tbody tr').filter({ hasText: periode });
const panneauApercu = (page: Page) => page.getByRole('region', { name: 'Préparation de la facture de l’échéance' });
async function ouvrirFiche(page: Page, contratId: string) {
  const lecture = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}/echeancier`);
  await page.goto(`/contrats-recurrents/${contratId}`, { waitUntil: 'networkidle' });
  expect((await lecture).status()).toBe(200);
  await expect(sectionEcheancier(page)).toBeVisible();
}
async function preparer(page: Page, rang: Locator, bouton = 'Préparer la facture') {
  const lecture = page.waitForResponse((r) => /\/apercu-facture$/.test(new URL(r.url()).pathname));
  await rang.getByRole('button', { name: bouton, exact: true }).click();
  expect((await lecture).status()).toBe(200);
  const panneau = panneauApercu(page);
  await expect(panneau.getByRole('button', { name: 'Créer le brouillon', exact: true })).toBeVisible();
  return panneau;
}
const champPanneau = (panneau: Locator, libelle: string) => panneau.getByRole('textbox', { name: libelle, exact: true });
const panneauMentions = (page: Page) => page.getByRole('region', { name: 'Mentions de l’échéance' });

// La ligne d'une pièce, cherchée de page en page (base conservée ; modèle : contrats-recurrents-facture-complementaire.spec.ts).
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

test.describe('paramètres de facturation : délai de paiement par défaut et seuil d’avertissement de l’échéance (RC-17, QN-4)', () => {
  test.slow();

  // Parcours 1 (périmètre 1 et 5 du cadrage ; C6, N2, N4, N5). Écarte : une section absente ou ailleurs ; un délai prérempli
  // autre que 30 ou un seuil prérempli (QN-4 « A ») ; un formulaire qui enverrait d'autres réglages ; un délai vide envoyé (C2)
  // ; un refus du serveur non affiché ; un journal qui montrerait les noms techniques ; un seuil vidé envoyé autrement que vide.
  test('réglage par l’administrateur dans « Marges & Commissions » : 30 jours et seuil vide à l’installation, délai et seuil enregistrés, refus du navigateur et du serveur, journal en français, seuil vidé', async ({ connexion, request, session }) => {
    const a = outilsApi(request, session.token);
    await avecReglages(a, async () => {
      await a.regler({ delaiPaiementJours: 30, seuilEcheancePaiementJours: null });
      const suffixe = suffixeUnique();
      const admin = await a.envoyer<{ id: string; name: string }>('post', '/users', { email: `echeance.ad.${suffixe}@iris.test`, name: `Administrateur échéance ${suffixe}`, role: 'ADMIN' });
      const page = await connexion(admin);
      const envois: string[] = [];
      page.on('request', (r) => { if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres') envois.push(r.postData() ?? ''); });
      await page.goto('/admin', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
      const section = page.getByRole('region', { name: 'Échéance de paiement des factures', exact: true });
      await expect(section).toBeVisible();
      await expect(section).toContainText('Le délai de paiement par défaut préremplit l’échéance de paiement d’une nouvelle facture, à la date de la facture plus ce délai');
      await expect(section).toContainText('Sans effet sur les factures existantes.');
      await expect(section).toContainText('article L441-10 du Code de commerce');
      const delai = section.getByRole('textbox', { name: LIBELLE_DELAI, exact: true });
      const seuil = section.getByRole('textbox', { name: LIBELLE_SEUIL, exact: true });
      const enregistrer = section.getByRole('button', { name: 'Enregistrer les réglages', exact: true });
      await expect(delai).toHaveValue('30');
      await expect(seuil).toHaveValue('');

      // Délai vide ou mal écrit : refusé par le navigateur (champ obligatoire, motif), aucune requête.
      await delai.fill('');
      await enregistrer.click();
      expect(await delai.evaluate((e) => (e as HTMLInputElement).validity.valueMissing)).toBe(true);
      await delai.fill('trente');
      await enregistrer.click();
      expect(await delai.evaluate((e) => (e as HTMLInputElement).validity.patternMismatch)).toBe(true);
      await delai.fill('45');
      await seuil.fill('4,5');
      await enregistrer.click();
      expect(await seuil.evaluate((e) => (e as HTMLInputElement).validity.patternMismatch)).toBe(true);
      expect(envois, 'aucune requête pour un délai vide ou mal écrit, ni pour un seuil mal écrit').toEqual([]);

      // Délai de 366 jours : chiffres admis par le navigateur, refusés par le serveur (C1), message affiché, rien d'écrit.
      await delai.fill('366');
      await seuil.fill('');
      const refus = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/parametres' && r.request().method() === 'PUT');
      await enregistrer.click();
      expect((await refus).status()).toBe(400);
      await expect(section.getByRole('alert')).toHaveText(REFUS_DELAI);
      expect(await a.reglages()).toEqual({ delaiPaiementJours: 30, seuilEcheancePaiementJours: null });

      // Délai de 45 jours et seuil de 40 jours : seuls ces deux réglages partent, tels que tapés.
      await delai.fill('45');
      await seuil.fill('40');
      const enregistrement = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/parametres' && r.request().method() === 'PUT');
      await enregistrer.click();
      const reponse = await enregistrement;
      expect(reponse.status(), await reponse.text()).toBe(200);
      expect(reponse.request().postDataJSON()).toEqual({ delaiPaiementJours: '45', seuilEcheancePaiementJours: '40' });
      await expect(section.getByRole('status')).toHaveText('Délai de paiement par défaut : 45 jours. Seuil d’avertissement : 40 jours.');
      await expect(section.getByRole('alert')).toHaveCount(0);
      expect(await a.reglages()).toEqual({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 40 });
      // Rechargé, le formulaire montre les réglages enregistrés.
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
      await expect(delai).toHaveValue('45');
      await expect(seuil).toHaveValue('40');

      // Journal d'administration : l'entrée de l'administrateur dit les deux réglages en français, avant et après.
      await page.getByRole('button', { name: 'Journal', exact: true }).click();
      const entree = page.getByRole('table', { name: 'Entrées du journal' }).locator('tr', { hasText: admin.name }).filter({ hasText: LIBELLE_DELAI });
      await expect(entree).toHaveCount(1);
      for (const morceau of [`${LIBELLE_DELAI} : 30`, `${LIBELLE_DELAI} : 45`, `${LIBELLE_SEUIL} : —`, `${LIBELLE_SEUIL} : 40`]) await expect(entree).toContainText(morceau);
      await expect(entree).not.toContainText(/delaiPaiementJours|seuilEcheancePaiementJours/);

      // Seuil vidé : envoyé vide, plus aucun avertissement ; le délai reste.
      await page.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
      await seuil.fill('');
      const vidage = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/parametres' && r.request().method() === 'PUT');
      await enregistrer.click();
      const reponseVidage = await vidage;
      expect(reponseVidage.status(), await reponseVidage.text()).toBe(200);
      expect(reponseVidage.request().postDataJSON()).toEqual({ delaiPaiementJours: '45', seuilEcheancePaiementJours: '' });
      await expect(section.getByRole('status')).toHaveText('Délai de paiement par défaut : 45 jours. Aucun seuil d’avertissement.');
      expect(await a.reglages()).toEqual({ delaiPaiementJours: 45, seuilEcheancePaiementJours: null });
    });
  });

  // Parcours 2 (périmètre 3 et 4 ; C4, C5 ; B2). Dates : J, jour de la société. Écarte : une échéance préremplie au jour même
  // (comportement d'avant le lot) ; un délai lu une fois pour toutes (30 au lieu de 45 après réglage) ; une échéance qui ne
  // suivrait pas la date de la facture, ou qui la suivrait encore après une saisie à la main ; un avertissement au seuil exact
  // (« au moins ») ou sous un seuil vide ; un avertissement qui bloquerait la création, ou une création qui enverrait d'autres
  // dates que celles affichées ; l'assistante technique sans échéance préremplie (route réservée à l'administration).
  test('nouveau brouillon : échéance préremplie à 30 jours puis au délai réglé, qui suit la date de la facture tant qu’elle n’est pas modifiée ; avertissement au-delà du seuil ; création non bloquée ; de même pour l’assistante technique', async ({ allerSurPageAdmin, connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    await avecReglages(a, async () => {
      const jour = dateDuJour();
      const suffixe = suffixeUnique();
      const client = await creerClient(`échéance brouillon ${suffixe}`);

      // Installation : 30 jours, seuil vide, aucun avertissement.
      await a.regler({ delaiPaiementJours: 30, seuilEcheancePaiementJours: null });
      const page = await allerSurPageAdmin('/factures');
      await ouvrirNouveauBrouillon(page);
      await expect(champEmission(page)).toHaveValue(jour);
      await expect(champEcheance(page)).toHaveValue(plusJours(jour, 30));
      await expect(avertissementDe(page)).toHaveCount(0);

      // Délai de 45 jours, seuil de 40 jours : relus à l'ouverture de l'écran.
      await a.regler({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 40 });
      await ouvrirNouveauBrouillon(page);
      await expect(champEmission(page)).toHaveValue(jour);
      await expect(champEcheance(page)).toHaveValue(plusJours(jour, 45));
      await expect(avertissementDe(page)).toHaveText(avertissement('45 jours', '40 jours'));
      // La date de la facture change : l'échéance la suit (J − 10 + 45 jours).
      const facture = plusJours(jour, -10);
      await champEmission(page).fill(facture);
      await expect(champEcheance(page)).toHaveValue(plusJours(facture, 45));
      await expect(avertissementDe(page)).toHaveText(avertissement('45 jours', '40 jours'));
      // Échéance modifiée à la main, au seuil exact : plus d'avertissement ; elle ne suit plus la date de la facture.
      await champEcheance(page).fill(plusJours(facture, 40));
      await expect(avertissementDe(page)).toHaveCount(0);
      const factureBis = plusJours(jour, -5);
      await champEmission(page).fill(factureBis);
      await expect(champEcheance(page)).toHaveValue(plusJours(facture, 40));
      await expect(avertissementDe(page)).toHaveCount(0, { timeout: 2_000 });
      // Un jour au-delà du seuil : avertissement (41 jours), non bloquant.
      await champEcheance(page).fill(plusJours(factureBis, 41));
      await expect(avertissementDe(page)).toHaveText(avertissement('41 jours', '40 jours'));
      await choisirClient(page, client);
      await page.locator('input[name="motifHorsAffaire"]').fill(`Échéance de paiement ${suffixe}`);
      await page.getByRole('textbox', { name: 'Désignation ligne 1' }).fill('Contrôle de l’échéance préremplie');
      await page.getByRole('textbox', { name: 'Prix unitaire HT ligne 1' }).fill('100');
      const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/factures' && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponse = await creation;
      expect(reponse.status(), await reponse.text()).toBe(201);
      expect(reponse.request().postDataJSON()).toMatchObject({ dateEmission: factureBis, dateEcheance: plusJours(factureBis, 41) });
      const brouillon = await reponse.json() as Facture;
      expect([brouillon.statut, brouillon.dateEmission.slice(0, 10), brouillon.dateEcheance.slice(0, 10)]).toEqual(['BROUILLON', iso(factureBis), iso(plusJours(factureBis, 41))]);
      await expect(page.getByText(/Brouillon créé/)).toBeVisible();

      // Assistante technique : même échéance préremplie, lue par la route des réglages de paiement (C3).
      const assistante = await a.envoyer<{ id: string }>('post', '/users', { email: `echeance.at.${suffixe}@iris.test`, name: `Assistante technique échéance ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
      const pageAt = await connexion(assistante);
      const lecture = pageAt.waitForResponse((r) => new URL(r.url()).pathname === '/api/factures/reglages-paiement');
      await pageAt.goto('/factures', { waitUntil: 'networkidle' });
      const reponseLecture = await lecture;
      expect(reponseLecture.status()).toBe(200);
      expect(await reponseLecture.json()).toEqual({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 40 });
      await pageAt.getByRole('button', { name: /Nouvelle facture/ }).click();
      await expect(champEmission(pageAt)).toHaveValue(jour);
      await expect(champEcheance(pageAt)).toHaveValue(plusJours(jour, 45));
      await expect(avertissementDe(pageAt)).toHaveText(avertissement('45 jours', '40 jours'));
    });
  });

  // Parcours 3 (périmètre 3 et 4 : préparation de la facture d'une échéance et facture complémentaire, mentions d'un brouillon
  // d'échéance ; C4 précisé ; N10). Écarte : une échéance de paiement préremplie au jour de la facture (comportement d'avant le
  // lot) ; une échéance qui ne suivrait pas la date de la facture ; la facture complémentaire laissée sans préremplissage ; un
  // avertissement absent des mentions, ou des mentions qui recalculeraient l'échéance quand la date de la facture change.
  test('facture d’une échéance de contrat récurrent et facture complémentaire : échéance de paiement préremplie au délai réglé, qui suit la date de la facture tant qu’elle n’est pas modifiée ; avertissement ; mentions du brouillon : avertissement, échéance jamais recalculée', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    await avecReglages(a, async () => {
      const jour = dateDuJour();
      const suffixe = suffixeUnique();
      await a.regler({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 40 });
      const client = await creerClient(`échéance contrat ${suffixe}`);
      const contrat = await abonnementTrimestriel(a, client.id, suffixe);
      const page = await connexion('SA');

      // Préparation du 1er trimestre : date de la facture au jour de la société, échéance à J + 45, avertissement.
      await ouvrirFiche(page, contrat.id);
      const panneau = await preparer(page, rangEcheance(page, T1));
      const dateFacture = champPanneau(panneau, 'Date de la facture');
      const echeance = champPanneau(panneau, 'Échéance de paiement');
      await expect(dateFacture).toHaveValue(jour);
      await expect(echeance).toHaveValue(plusJours(jour, 45));
      await expect(avertissementDe(panneau)).toHaveText(avertissement('45 jours', '40 jours'));
      await expect(panneau.getByRole('alert')).toHaveCount(0);
      // La date de la facture change : l'échéance la suit.
      const facture = plusJours(jour, -3);
      await dateFacture.fill(facture);
      await expect(echeance).toHaveValue(plusJours(facture, 45));
      const creation = page.waitForResponse((r) => /\/echeances\/[^/]+\/facture$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
      await panneau.getByRole('button', { name: 'Créer le brouillon', exact: true }).click();
      const reponse = await creation;
      expect(reponse.status(), await reponse.text()).toBe(201);
      expect(reponse.request().postDataJSON()).toMatchObject({ dateEmission: facture, dateEcheance: plusJours(facture, 45) });
      const brouillonT1 = await reponse.json() as Facture;
      expect([brouillonT1.dateEmission.slice(0, 10), brouillonT1.dateEcheance.slice(0, 10)]).toEqual([iso(facture), iso(plusJours(facture, 45))]);

      // Facture complémentaire (N10) : 2e trimestre facturé par l'API, ligne ajoutée le 10-04-2025, puis préparation du
      // complément depuis la fiche : échéance préremplie au délai réglé. Aucun brouillon n'est créé.
      await brouillonParApi(a, contrat.id, '2025-04-01', { dateEmission: jour, dateEcheance: jour });
      await a.envoyer('post', `/contrats-recurrents/${contrat.id}/lignes`, {
        designation: `Option complémentaire ${suffixe}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '45,55', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '10-04-2025', motif: 'Option ajoutée au parcours',
      }, 201);
      await ouvrirFiche(page, contrat.id);
      const complement = await preparer(page, rangEcheance(page, T2), 'Préparer la facture complémentaire');
      await expect(champPanneau(complement, 'Date de la facture')).toHaveValue(jour);
      await expect(champPanneau(complement, 'Échéance de paiement')).toHaveValue(plusJours(jour, 45));
      await expect(avertissementDe(complement)).toHaveText(avertissement('45 jours', '40 jours'));
      // Échéance saisie à la main (au seuil exact : plus d'avertissement), puis date de la facture changée : l'échéance ne
      // la suit plus (même règle que le nouveau brouillon, choix par défaut du cadrage, à confirmer). Écarte : une échéance
      // recalculée par-dessus la saisie de l'utilisateur (elle passerait à J − 1 + 45).
      await champPanneau(complement, 'Échéance de paiement').fill(plusJours(jour, 40));
      await expect(avertissementDe(complement)).toHaveCount(0);
      await champPanneau(complement, 'Date de la facture').fill(plusJours(jour, -1));
      await expect(champPanneau(complement, 'Échéance de paiement')).toHaveValue(plusJours(jour, 40));
      await expect(avertissementDe(complement)).toHaveText(avertissement('41 jours', '40 jours'));

      // Mentions du brouillon du 1er trimestre, depuis Factures : avertissement (45 jours, seuil 40) ; l'échéance modifiée au
      // seuil exact l'efface ; la date de la facture changée ne recalcule pas l'échéance (C4 précisé).
      await page.goto('/factures', { waitUntil: 'networkidle' });
      const ligne = await ligneDe(page, client.raisonSociale, `Période couverte : ${T1}`);
      await expect(ligne).toHaveCount(1);
      await ligne.getByRole('button', { name: 'Mentions de l’échéance', exact: true }).click();
      const mentions = panneauMentions(page);
      const echeanceMention = champPanneau(mentions, 'Échéance de paiement');
      const dateMention = champPanneau(mentions, 'Date de la facture');
      await expect(dateMention).toHaveValue(facture);
      await expect(echeanceMention).toHaveValue(plusJours(facture, 45));
      await expect(avertissementDe(mentions)).toHaveText(avertissement('45 jours', '40 jours'));
      await echeanceMention.fill(plusJours(facture, 40));
      await expect(avertissementDe(mentions)).toHaveCount(0);
      await dateMention.fill(plusJours(facture, -2));
      await expect(echeanceMention).toHaveValue(plusJours(facture, 40));
      await expect(avertissementDe(mentions)).toHaveText(avertissement('42 jours', '40 jours'));
    });
  });

  // Parcours 4 (B1, modèle echec-reseau-factures.spec.ts). Écarte : un repli sur un délai inventé (30 jours, défaut du serveur)
  // ou sur la date de la facture (0 jour, comportement d'avant le lot) ; des dates actives sur le nouveau brouillon alors que le
  // délai est inconnu ; un échec silencieux sur la préparation (échéance vide sans message) ; un avertissement affiché sur un
  // seuil inconnu.
  test('échec de la lecture des réglages de paiement : nouveau brouillon aux dates désactivées (« Actualisez la liste ») puis rétabli par Actualiser ; préparation d’une échéance sans échéance préremplie, avec un message ; mentions sans avertissement', async ({ allerSurPageAdmin, connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    await avecReglages(a, async () => {
      const jour = dateDuJour();
      const suffixe = suffixeUnique();
      await a.regler({ delaiPaiementJours: 45, seuilEcheancePaiementJours: 1 });
      const chemin = '**/api/factures/reglages-paiement';

      // 1. Nouveau brouillon, coupure réseau sur la seule route des réglages de paiement.
      const page = await allerSurPageAdmin('/');
      await page.route(chemin, (route) => route.abort('failed'));
      await page.goto('/factures', { waitUntil: 'networkidle' });
      await expect(page.getByText('Impossible de joindre le serveur.', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: /Nouvelle facture/ }).click();
      for (const champ of [champEmission(page), champEcheance(page)]) {
        await expect(champ).toBeDisabled();
        await expect(champ).toHaveValue('');
        await expect(champ).toHaveAttribute('placeholder', 'Actualisez la liste');
      }
      await page.unroute(chemin);
      // 2. Refus du serveur au corps JSON : son message, dates toujours désactivées.
      await page.route(chemin, (route) => route.fulfill({ status: 500, json: { error: 'Lecture des réglages de l’échéance de paiement impossible.' } }));
      await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
      await expect(page.getByText('Lecture des réglages de l’échéance de paiement impossible.', { exact: true }).first()).toBeVisible();
      await expect(champEcheance(page)).toBeDisabled();
      await expect(champEcheance(page)).toHaveValue('');
      await page.unroute(chemin);
      // 2 bis. Réponse 200 illisible (délai en texte) : traitée comme un échec de la lecture (C7), jamais un délai inventé ;
      //        écarte un repli sur 30 jours ou sur la date de la facture quand lireReglagesPaiement rend null.
      await page.route(chemin, (route) => route.fulfill({ status: 200, json: { delaiPaiementJours: '45', seuilEcheancePaiementJours: 1 } }));
      await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
      await expect(page.getByText('Réglages de l’échéance de paiement illisibles : actualisez la liste.', { exact: true }).first()).toBeVisible();
      await expect(champEcheance(page)).toBeDisabled();
      await expect(champEcheance(page)).toHaveValue('');
      await page.unroute(chemin);
      // 3. Réseau rétabli : Actualiser lit les réglages, les dates s'activent, l'échéance est à J + 45.
      await page.getByRole('button', { name: 'Actualiser', exact: true }).click();
      await expect(champEmission(page)).toBeEnabled();
      await expect(champEmission(page)).toHaveValue(jour);
      await expect(champEcheance(page)).toHaveValue(plusJours(jour, 45));

      // 4. Préparation d'une échéance, lecture des réglages en échec : date de la facture préremplie, échéance vide, message ;
      //    jamais la date de la facture ni un délai inventé ; aucun avertissement.
      const client = await creerClient(`échéance échec ${suffixe}`);
      const contrat = await abonnementTrimestriel(a, client.id, suffixe);
      const pageContrat = await connexion('SA');
      await pageContrat.route(chemin, (route) => route.fulfill({ status: 500, json: { error: 'Lecture des réglages de l’échéance de paiement impossible.' } }));
      await ouvrirFiche(pageContrat, contrat.id);
      const panneau = await preparer(pageContrat, rangEcheance(pageContrat, T1));
      await expect(champPanneau(panneau, 'Date de la facture')).toHaveValue(jour);
      await expect(panneau.getByRole('alert').filter({ hasText: ECHEC_REGLAGES_PREPARATION })).toHaveText(ECHEC_REGLAGES_PREPARATION);
      await expect(champPanneau(panneau, 'Échéance de paiement')).toHaveValue('');
      // La date de la facture changée ne remplit pas l'échéance.
      await champPanneau(panneau, 'Date de la facture').fill(plusJours(jour, -1));
      await expect(champPanneau(panneau, 'Échéance de paiement')).toHaveValue('');
      await expect(avertissementDe(panneau)).toHaveCount(0);
      // Coupure réseau : même message.
      await pageContrat.unroute(chemin);
      await pageContrat.route(chemin, (route) => route.abort('failed'));
      await ouvrirFiche(pageContrat, contrat.id);
      const panneauCoupure = await preparer(pageContrat, rangEcheance(pageContrat, T1));
      await expect(panneauCoupure.getByRole('alert').filter({ hasText: ECHEC_REGLAGES_PREPARATION })).toHaveText(ECHEC_REGLAGES_PREPARATION);
      await expect(champPanneau(panneauCoupure, 'Échéance de paiement')).toHaveValue('');
      // Réponse 200 illisible (délai décimal) : même message, échéance vide (C7).
      await pageContrat.unroute(chemin);
      await pageContrat.route(chemin, (route) => route.fulfill({ status: 200, json: { delaiPaiementJours: 30.5, seuilEcheancePaiementJours: null } }));
      await ouvrirFiche(pageContrat, contrat.id);
      const panneauIllisible = await preparer(pageContrat, rangEcheance(pageContrat, T1));
      await expect(panneauIllisible.getByRole('alert').filter({ hasText: ECHEC_REGLAGES_PREPARATION })).toHaveText(ECHEC_REGLAGES_PREPARATION);
      await expect(champPanneau(panneauIllisible, 'Échéance de paiement')).toHaveValue('');

      // 5. Mentions d'un brouillon d'échéance à J + 45 (seuil réglé à 1 jour) : la liste se charge (réglages lisibles), puis la
      //    lecture des réglages par le panneau des mentions échoue : aucun avertissement.
      await brouillonParApi(a, contrat.id, '2025-04-01', { dateEmission: jour, dateEcheance: plusJours(jour, 45) });
      await pageContrat.unroute(chemin);
      await pageContrat.goto('/factures', { waitUntil: 'networkidle' });
      const ligne = await ligneDe(pageContrat, client.raisonSociale, `Période couverte : ${T2}`);
      await pageContrat.route(chemin, (route) => route.fulfill({ status: 500, json: { error: 'Lecture des réglages de l’échéance de paiement impossible.' } }));
      const lectureMentions = pageContrat.waitForResponse((r) => new URL(r.url()).pathname === '/api/factures/reglages-paiement');
      await ligne.getByRole('button', { name: 'Mentions de l’échéance', exact: true }).click();
      expect((await lectureMentions).status()).toBe(500);
      const mentions = panneauMentions(pageContrat);
      await expect(champPanneau(mentions, 'Échéance de paiement')).toHaveValue(plusJours(jour, 45));
      await expect(avertissementDe(mentions)).toHaveCount(0);
      // Réglages lisibles : le même brouillon avertit (témoin).
      await pageContrat.unroute(chemin);
      await pageContrat.reload({ waitUntil: 'networkidle' });
      await (await ligneDe(pageContrat, client.raisonSociale, `Période couverte : ${T2}`)).getByRole('button', { name: 'Mentions de l’échéance', exact: true }).click();
      await expect(avertissementDe(panneauMentions(pageContrat))).toHaveText(avertissement('45 jours', '1 jour'));
    });
  });
});

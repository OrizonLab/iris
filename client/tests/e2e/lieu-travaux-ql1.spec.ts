import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot QL-1, lieu des travaux d'un particulier hors affaire et en échéance (cadrage QL-1 du 14-12-2026, sections 2 et 7,
// critères 1, 3 et 4 ter ; tests prévus section 5 : « rappel affiché sur un brouillon hors affaire d'un particulier, dans la
// liste et dans l'en-tête »). Décision appliquée : option « Rappel et site du contrat » de la carte QL-1, choisie par Nelson le
// 14-12-2026 (« Hors affaire : rappel non bloquant sur le brouillon. Échéance d'un contrat de maintenance : lieu tiré de son
// site »), d'après l'avis de l'expert-comptable sur #884. Les écrans n'ont aucun changement de comportement : ils affichent
// le texte du serveur (`signalLieuTravaux` de GET /api/factures) sous l'origine du brouillon, dans la liste, et dans le
// panneau « En-tête de la facture » (FacturesListe.tsx, EnTeteFacture.tsx). Textes de la section 7 du cadrage, choix par
// défaut, à confirmer. La copie du lieu à l'émission, son impression et les avoirs sont prouvés par l'API
// (server/tests/lieu-travaux-ql1.test.mjs).
//
// Parcours dans Chromium, libellés français, dates JJ-MM-AAAA. Aucun montant ne change : les montants saisis ne servent qu'à
// créer des pièces valides. Base conservée : clients et libellés suffixés ; chaque parcours crée ses propres pièces, sans
// dépendre d'un autre fichier (parcours répartis en quatre parts). L'état partagé de la base (option pour les débits,
// mentions légales) n'est pas changé : aucune facture d'échéance n'est émise ici. Les périodes de 2025 sont des données de
// test ; la date des factures est le jour de la société.

// Textes du serveur (server/src/domaines/factures/enTete.ts, SIGNAL_LIEU_TRAVAUX), apostrophe typographique.
const RAPPEL_HORS_AFFAIRE = 'Si cette facture porte des travaux exécutés ailleurs qu’à l’adresse du client, facturez-les depuis l’intervention, le contrat de maintenance ou le chantier qui porte ce lieu.';
const SIGNAL_SANS_CONTRAT_MAINTENANCE = 'Lieu des travaux absent : aucun contrat de maintenance n’est rattaché au contrat récurrent (rattachez celui des visites) ; la facture n’imprimera que l’adresse du client, ce qui ne suffit que si les travaux y ont été exécutés.';
// Lot QL-2 (cadrage, section 3.4) : le signal du contrat rattaché sans site dit désormais le remède, « Renseigner le site » sur
// ce contrat de maintenance.
const SIGNAL_SANS_SITE = 'Lieu des travaux absent : le contrat de maintenance rattaché au contrat récurrent n’a pas de site ; renseignez-le sur le contrat de maintenance (« Renseigner le site ») ou rattachez un contrat de maintenance qui en a un, sinon la facture n’imprimera que l’adresse du client, ce qui ne suffit que si les travaux y ont été exécutés.';
const DEBUT_RAPPEL = 'Si cette facture porte des travaux';
const DEBUT_SIGNAL_LIEU = 'Lieu des travaux absent';

type Client = { id: string; raisonSociale: string };
type Piece = { id: string; numero: string | null; statut: string; origine: string };

// --- Appels à l'API (accès de secours) ---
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

// Client particulier (nom complet, sans SIREN) avec son domicile pour site de facturation, et un second site de travaux.
async function particulier(a: Api, libelle: string) {
  const client = await a.envoyer<Client>('post', '/clients', { raisonSociale: `E2E QL-1 particulier ${libelle}`, typeClient: 'PARTICULIER' }, 201);
  await a.envoyer('post', `/clients/${client.id}/sites`, { nom: 'Domicile', adresse: '4 rue du Particulier', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }, 201);
  const travaux = await a.envoyer<{ id: string }>('post', `/clients/${client.id}/sites`, { nom: 'Maison de campagne', adresse: '8 allée des Travaux', codePostal: '50000', ville: 'Saint-Lô' }, 201);
  return { client, travaux };
}
const ligneSimple = (designation: string) => ({ designation, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 });
const brouillonHorsAffaire = (a: Api, clientId: string, motif: string) => a.envoyer<Piece>('post', '/factures', {
  clientId, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes: [ligneSimple(`Prestation ${motif}`)],
}, 201);
// Contrat récurrent mensuel à échoir d'une ligne de 100,00 € HT par mois, puis brouillon de son échéance d'avril 2025 (aperçu
// lu, création au total HT de l'aperçu, comme l'écran).
async function brouillonEcheance(a: Api, clientId: string, type: 'MAINTENANCE' | 'ABONNEMENT', libelle: string) {
  const contrat = await a.envoyer<{ id: string }>('post', '/contrats-recurrents', {
    clientId, type, libelle, dateDebut: '01-01-2025', periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1,
    lignes: [{ designation: `Visites ${libelle}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
  }, 201);
  const apercu = await a.lire<{ totalHt: number }>(`/contrats-recurrents/${contrat.id}/echeances/2025-04-01/apercu-facture`);
  const facture = await a.envoyer<Piece>('post', `/contrats-recurrents/${contrat.id}/echeances/2025-04-01/facture`, { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), totalHtAttendu: apercu.totalHt }, 201);
  return { contrat, facture };
}
const contratMaintenance = (a: Api, clientId: string, titre: string, siteId: string | null) => a.envoyer<{ id: string }>('post', '/contrats-maintenance', {
  clientId, titre, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-01-2025', ...(siteId ? { siteId } : {}),
}, 201);
const rattacher = (a: Api, contratId: string, maintenanceId: string) => a.envoyer('post', `/contrats-recurrents/${contratId}/rattachement`, { contratMaintenanceId: maintenanceId, motif: 'Rattachement du contrat des visites' });

// --- Écran des factures ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// Les lignes d'un client portant un texte, cherchées de page en page (modèle : en-tete-facture.spec.ts).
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
// Textes en petit sous l'origine (période couverte, catégorie d'opération, signaux du brouillon).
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

test.describe('Lieu des travaux d’un particulier hors affaire et en échéance (lot QL-1)', () => {
  // Critère 1 (option B de l'avis : « rappel non bloquant sur le brouillon »). Un particulier et un professionnel ont chacun
  // un brouillon hors affaire. La ligne du particulier porte, sous l'origine, le texte du rappel, que répète le panneau
  // « En-tête de la facture » ; celle du professionnel n'en porte aucun. À 375 px, le rappel reste lisible sans défilement
  // horizontal. Non bloquant : la date de la prestation posée (FE-2c-1b), le brouillon s'émet depuis la liste, et la pièce
  // émise n'a plus de rappel, ni dans la liste ni dans le panneau. Lectures écartées : un rappel pour un professionnel ; un
  // rappel bloquant ; un rappel laissé sur la pièce émise ; un texte recomposé par l'écran.
  test('rappel hors affaire : le brouillon d’un particulier le porte sous l’origine et dans « En-tête de la facture », lisible à 375 px ; aucun pour un professionnel ; non bloquant, absent de la pièce émise', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const { client: part } = await particulier(a, `rappel ${suffixe}`);
    const pro = await creerClient(`QL-1 rappel professionnel ${suffixe}`);
    const fPart = await brouillonHorsAffaire(a, part.id, `QL-1 rappel ${suffixe}`);
    await brouillonHorsAffaire(a, pro.id, `QL-1 rappel professionnel ${suffixe}`);

    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    await ouvrirFactures(page);
    const lignePart = await ligneDe(page, part.raisonSociale, 'Brouillon');
    await expect(lignePart).toHaveCount(1);
    await expect(sousOrigine(lignePart).filter({ hasText: DEBUT_RAPPEL })).toHaveText(RAPPEL_HORS_AFFAIRE);
    await expect(lignePart.getByText(DEBUT_SIGNAL_LIEU)).toHaveCount(0);
    await expect((await ligneDe(page, pro.raisonSociale, 'Brouillon')).getByText(DEBUT_RAPPEL)).toHaveCount(0);
    let panneau = await ouvrirEnTete(lignePart, 'la facture');
    await expect(panneau.getByText(RAPPEL_HORS_AFFAIRE, { exact: true })).toBeVisible();
    await fermer(panneau);

    // À 375 px : le rappel visible, sans défilement horizontal de la page.
    await page.setViewportSize({ width: 375, height: 800 });
    await ouvrirFactures(page);
    const ligneMobile = await ligneDe(page, part.raisonSociale, 'Brouillon');
    const rappelMobile = sousOrigine(ligneMobile).filter({ hasText: DEBUT_RAPPEL });
    await rappelMobile.scrollIntoViewIfNeeded();
    await expect(rappelMobile).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'aucun défilement horizontal').toBeLessThanOrEqual(375);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Non bloquant : émis depuis la liste une fois la date de la prestation posée ; la pièce émise n'a plus de rappel.
    await a.envoyer('patch', `/factures/${fPart.id}/brouillon`, { datePrestation: '15-03-2025' });
    await ouvrirFactures(page);
    const aEmettre = await ligneDe(page, part.raisonSociale, 'Brouillon');
    await expect(aEmettre.getByText(RAPPEL_HORS_AFFAIRE)).toHaveCount(1);
    const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${fPart.id}/emettre` && r.request().method() === 'POST');
    await aEmettre.getByRole('button', { name: 'Émettre', exact: true }).click();
    const emission = await reponse;
    expect(emission.status(), await emission.text()).toBe(200);
    const emise = await emission.json() as Piece;
    await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
    const ligneEmise = await ligneDe(page, part.raisonSociale, emise.numero!);
    await expect(ligneEmise.getByText(DEBUT_RAPPEL)).toHaveCount(0);
    panneau = await ouvrirEnTete(ligneEmise, `la facture ${emise.numero}`);
    await expect(panneau.getByText(DEBUT_RAPPEL)).toHaveCount(0);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // Critères 3 et 4 ter (cadrage, section 7). Un particulier a deux brouillons d'échéance d'avril 2025 : l'un d'un contrat
  // récurrent de type maintenance sans contrat de maintenance rattaché, l'autre d'un abonnement auquel est rattaché un contrat
  // de maintenance sans site. Chaque ligne porte, sous l'origine, le texte de sa cause, que répète le panneau « En-tête de la
  // facture ». Un contrat de maintenance sur le site de travaux rattaché au premier contrat (route existante), la liste relue
  // n'a plus son signal ; celui du second reste. Lectures écartées : un même texte pour les deux causes ; un signal figé à la
  // création du brouillon ; aucun signal pour l'abonnement dont le contrat rattaché n'a pas de site.
  test('signal du lieu d’une échéance : contrat de maintenance absent ou sans site, chacun son texte sous l’origine et dans « En-tête de la facture » ; un contrat de maintenance sur un site rattaché, le signal disparaît', async ({ connexion, request, session }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const { client: part, travaux } = await particulier(a, `échéance ${suffixe}`);
    const sansContrat = await brouillonEcheance(a, part.id, 'MAINTENANCE', `Entretien chaudière QL-1 ${suffixe}`);
    const abonnement = await brouillonEcheance(a, part.id, 'ABONNEMENT', `Télésurveillance QL-1 ${suffixe}`);
    const sansSite = await contratMaintenance(a, part.id, `Visites sans site QL-1 ${suffixe}`, null);
    await rattacher(a, abonnement.contrat.id, sansSite.id);

    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    await ouvrirFactures(page);
    const lignes = await ligneDe(page, part.raisonSociale, 'Brouillon');
    await expect(lignes).toHaveCount(2);
    const ligneSansContrat = lignes.filter({ hasText: SIGNAL_SANS_CONTRAT_MAINTENANCE });
    const ligneSansSite = lignes.filter({ hasText: SIGNAL_SANS_SITE });
    await expect(ligneSansContrat).toHaveCount(1);
    await expect(ligneSansSite).toHaveCount(1);
    await expect(sousOrigine(ligneSansContrat).filter({ hasText: DEBUT_SIGNAL_LIEU })).toHaveText(SIGNAL_SANS_CONTRAT_MAINTENANCE);
    await expect(sousOrigine(ligneSansSite).filter({ hasText: DEBUT_SIGNAL_LIEU })).toHaveText(SIGNAL_SANS_SITE);
    await expect(lignes.getByText(DEBUT_RAPPEL)).toHaveCount(0);
    let panneau = await ouvrirEnTete(ligneSansContrat, 'la facture');
    await expect(panneau.getByText(SIGNAL_SANS_CONTRAT_MAINTENANCE, { exact: true })).toBeVisible();
    await expect(panneau.getByText(SIGNAL_SANS_SITE)).toHaveCount(0);
    await fermer(panneau);
    panneau = await ouvrirEnTete(ligneSansSite, 'la facture');
    await expect(panneau.getByText(SIGNAL_SANS_SITE, { exact: true })).toBeVisible();
    await fermer(panneau);

    // Contrat de maintenance sur le site de travaux rattaché au contrat de type maintenance : son signal disparaît.
    const surSite = await contratMaintenance(a, part.id, `Visites chaudière QL-1 ${suffixe}`, travaux.id);
    await rattacher(a, sansContrat.contrat.id, surSite.id);
    await ouvrirFactures(page);
    const relues = await ligneDe(page, part.raisonSociale, 'Brouillon');
    await expect(relues).toHaveCount(2);
    await expect(relues.filter({ hasText: SIGNAL_SANS_CONTRAT_MAINTENANCE })).toHaveCount(0);
    await expect(relues.filter({ hasText: SIGNAL_SANS_SITE })).toHaveCount(1);
    const ligneRattachee = relues.filter({ hasNotText: DEBUT_SIGNAL_LIEU });
    await expect(ligneRattachee).toHaveCount(1);
    panneau = await ouvrirEnTete(ligneRattachee, 'la facture');
    await expect(panneau.getByText(DEBUT_SIGNAL_LIEU)).toHaveCount(0);
    await fermer(panneau);
    const brouillons = (await a.lire<Piece[]>('/factures')).filter((f) => [sansContrat.facture.id, abonnement.facture.id].includes(f.id));
    expect(brouillons.map((f) => [f.statut, f.origine])).toEqual([['BROUILLON', 'CONTRAT_RECURRENT'], ['BROUILLON', 'CONTRAT_RECURRENT']]);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });
});

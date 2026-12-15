import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page, Request } from '@playwright/test';
import { test, expect, creerClientAvecSiren, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot FE-2c-2, écrans de l'en-tête de la facture (cadrage FE-2c-2 v2 du 13-12-2026, § 2 et § 4, critères 2 à 6 et 8 ; le
// critère 1 est joué par identite-client.spec.ts, le critère 7 par contrats-recurrents-facture-echeance.spec.ts). Le serveur
// est celui de FE-2c-1 (#868) et FE-2c-1b (#876), inchangé : route PATCH /api/factures/:id/brouillon, droits
// requireGestionFactures et pieceVisible ; les écrans affichent ses refus tels quels.
// - Catégorie d'opération : réponse de Nelson du 13-12-2026, « Qf-3:A » (option A : « la déduction devient une simple
//   proposition, et l'on peut choisir B, S ou M sur tout brouillon ») ; avis de l'expert-comptable sur #876, RF-1a : « FE-2c-2
//   doit montrer, avant toute émission à l'écran, la proposition, le choix et un choix devenu contraire aux lignes ».
// - Lignes mêlées sans choix : « à choisir ». Depuis le lot RI-2/C (décision de Nelson du 15-12-2026, « Refus toujours actif »,
//   exception à Q1 A, qui lève MC-10), l'émission en est refusée tant qu'aucune catégorie n'est enregistrée ; le rappel le dit,
//   d'après la catégorie enregistrée (N6 du contrôle du cadrage RI-2/C).
// - Choix d'affichage par défaut, à confirmer, éprouvés tels quels : MC-23 (panneau sur toute pièce, lecture seule hors
//   brouillon de facture), MC-24 (proposition calculée à l'écran), MC-25 (« Proposition d’après les lignes » vaut absence de
//   choix ; rappels), MC-27 (aide de la date, note (b) de l'avis sur #876), MC-29 (catégorie sur la ligne du brouillon).
//
// - Lot FE-2d-1 (cadrage FE-2d-1 v2 du 13-12-2026, § 2.4, critère 8 ; QF-2 A de Nelson du 13-12-2026 : « A » à « la société
//   renseigne toujours le site ou l'adresse, puis FE-2d le signale ») : sous l'origine d'un brouillon d'un particulier, dans
//   la liste et dans le panneau « En-tête de la facture », le signal du lieu des travaux absent (textes du § 2.4, choix par
//   défaut, à confirmer ; celui de l'intervention changé par Claude Code) ; non bloquant ; avant-dernier parcours.
// - Lot FE-2d-2 (cadrage FE-2d-2 v2 du 14-12-2026, § 2.4 et critère 5 ; FE-2a-2 Q1 A, « je valide tous les A », 13-12-2026) :
//   signal du type de client et du pays du site de facturation, non bloquant, sur un brouillon seulement, sous l'origine dans la
//   liste et dans le panneau « En-tête de la facture », comme le signal du lieu ; dernier parcours.
// - Lot FE-2d-3a (cadrage FE-2d-3a v3 du 14-12-2026, section 3, point 4 ; FE-2 Q1 A de Nelson du 06-12-2026, « Les manques sont
//   signalés sur le brouillon ») : le brouillon d'un client « B2B France » porte en plus, en dernier texte sous l'origine, le
//   signal des données de la facture électronique manquantes. Les assertions exactes des textes sous l'origine portent sur les
//   autres textes ; le signal est affirmé à part (signalFeSousOrigine), son texte exact étant éprouvé par
//   signal-facture-electronique.spec.ts.
//
// Parcours dans Chromium, libellés français, dates JJ-MM-AAAA. Aucun montant ne change (cadrage, § 3) : les montants saisis ne
// servent qu'à créer des pièces valides. Base conservée : clients, comptes et références suffixés ; chaque parcours crée ses
// propres pièces, sans dépendre d'un autre fichier (parcours répartis en quatre parts). Les dates de 2025 sont des données de
// test, sans rapport avec la date de la facture (jour de la société).

// Textes du cadrage (§ 2.2, § 4), apostrophe typographique.
const OPTIONS_CATEGORIE = ['Proposition d’après les lignes', 'Livraison de biens', 'Prestation de services', 'Livraison de biens et prestation de services'];
const RAPPEL_ECART = 'La catégorie choisie s’écarte de la proposition d’après les lignes : elle sera retenue à l’émission.';
// RI-2/C (N6 du contrôle du cadrage, choix par défaut, à confirmer).
const RAPPEL_A_CHOISIR = 'À choisir : l’émission sera refusée tant qu’aucune catégorie d’opération n’est enregistrée sur ce brouillon.';
const AIDE_CATEGORIE = 'La catégorie d’opération ne change aucun montant ; elle est imprimée sur la facture et sur ses avoirs.';
const AIDE_DATE_PRESTATION = 'Pour des travaux sur plusieurs jours, la date de la dernière intervention. Obligatoire pour émettre la facture d’un client particulier.';
const ENREGISTRE = 'En-tête enregistré.';
const ECART_LISTE = ' — s’écarte de la proposition d’après les lignes';
// Messages du serveur (routesBrouillon.ts, contratsRecurrents/facturation.ts, enTete.ts).
const REFUS_DATES = 'Les dates doivent être valides au format JJ-MM-AAAA.';
const REFUS_PERIODE_PAIRE = 'La période couverte se donne par ses deux bornes, début et fin, ou pas du tout.';
const REFUS_PERIODE_INVERSEE = 'La période couverte commence au plus tard le jour où elle finit.';
const horsPeriode = (debut: string, fin: string) => `La date de la prestation doit tomber dans la période couverte (du ${debut} au ${fin}).`;
const REFUS_REFERENCE_LONGUE = 'La référence du bon de commande compte au plus 100 caractères.';
const SEUL_UN_BROUILLON = 'Seul un brouillon se modifie.';
// Lot RI-2/C (server/src/domaines/factures/controleFactureElectronique.ts, texte N2 du contrôle du cadrage, choix par défaut, à
// confirmer) : refus d'émettre une facture sans catégorie d'opération.
const REFUS_CATEGORIE = 'Mention obligatoire manquante : catégorie d’opération (BT-23), que les lignes ne permettent pas de proposer : choisissez-la sur le brouillon (livraison de biens, prestation de services, ou livraison de biens et prestation de services) avant d’émettre.';
// FE-2d-1 (cadrage v2, § 2.4) : signal du lieu des travaux, un texte par cause (server/src/domaines/factures/enTete.ts) ; celui
// de l'intervention constatait le manque, aucune route ne changeant alors le site d'une intervention existante ; depuis le lot
// QL-1, c'est celui de l'avis de l'expert-comptable sur #884 (N-28 ; cadrage QL-1, section 7, choix par défaut, à confirmer).
// Lot QL-2 (cadrage, section 3.4) : le signal dit désormais le remède, le bouton « Renseigner le site » de l'intervention.
const SIGNAL_LIEU_INTERVENTION = 'Lieu des travaux absent : l’intervention n’a pas de site ; renseignez-le sur l’intervention (« Renseigner le site »), sinon la facture n’imprimera que l’adresse du client, ce qui ne suffit que si les travaux y ont été exécutés.';
const SIGNAL_LIEU_CHANTIER = 'Lieu des travaux absent : renseignez l’adresse du chantier avant d’émettre.';
const DEBUT_SIGNAL_LIEU = 'Lieu des travaux absent';
// FE-2d-2 (cadrage v2, § 2.4 ; FE-2a-2 Q1 A) : signal du type de client et du pays du site de facturation, libellés en français.
const signalTypePays = (type: string, pays: string) => `Type de client « ${type} » et pays du site de facturation « ${pays} » incohérents : vérifiez la fiche client avant d’émettre.`;
const DEBUT_SIGNAL_TYPE_PAYS = 'Type de client « ';
// FE-2d-3a (server/src/domaines/factures/signalFactureElectronique.ts) : début du signal, et sa cause propre au client de parcours
// (fixtures.ts : « B2B France » créé sans adresse électronique de facturation, BT-49). Le reste du texte dépend de l'identité de
// la société, état partagé de la base conservée, et n'est pas vérifié ici.
const DEBUT_SIGNAL_FE = 'Données manquantes pour la facture électronique : ';
const SIGNAL_FE_SANS_ADRESSE_CLIENT = /^Données manquantes pour la facture électronique : .*adresse électronique de facturation du client \(BT-49\)/;

type Compte = { id: string; name: string };
type Piece = {
  id: string; numero: string | null; statut: string; type: string; categorieOperation: string | null; referenceAchat: string | null;
  periodeDebut: string | null; periodeFin: string | null; datePrestation: string | null;
};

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
const creerCompte = (a: Api, suffixe: string, cle: string, role: string) =>
  a.envoyer<Compte>('post', '/users', { email: `fe2c2.${cle}.${suffixe}@iris.test`, name: `FE2c2 ${cle} ${suffixe}`, role });

// Une pièce, cherchée de page en page dans la liste paginée de l'API (la base conservée en compte beaucoup).
async function lirePiece(a: Api, id: string): Promise<Piece> {
  for (let page = 1; ; page += 1) {
    const { items, total } = await a.lire<{ items: Piece[]; total: number }>(`/factures?page=${page}&pageSize=100`);
    const trouvee = items.find((piece) => piece.id === id);
    if (trouvee) return trouvee;
    expect(page * 100 < total, `pièce ${id} absente de la liste`).toBeTruthy();
  }
}
// En-tête lu par l'API : dates en jour (AAAA-MM-JJ), catégorie par son code, référence.
const enTeteLu = (piece: Piece) => ({
  statut: piece.statut, categorieOperation: piece.categorieOperation, referenceAchat: piece.referenceAchat,
  periodeDebut: piece.periodeDebut?.slice(0, 10) ?? null, periodeFin: piece.periodeFin?.slice(0, 10) ?? null, datePrestation: piece.datePrestation?.slice(0, 10) ?? null,
});
const ligneDeFacture = (designation: string, nature: 'PRESTATION' | 'ARTICLE') => ({ designation, nature, quantite: 1, prixUnitaireHt: 10, tauxTva: 20 });
async function brouillonParApi(a: Api, clientId: string, motif: string, lignes: object[]) {
  return a.envoyer<Piece>('post', '/factures', { clientId, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes }, 201);
}

// --- Écran des factures ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// La ligne d'une pièce, cherchée de page en page (modèle : lignes-tva-zero.spec.ts).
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
// Textes en petit sous l'origine (« Au temps passé », période couverte, catégorie d'opération du brouillon).
const sousOrigine = (ligne: Locator) => ligne.locator('td').nth(3).locator('span');
// Les mêmes, sans le signal FE-2d-3a, que signalFeSousOrigine affirme à part.
const sousOrigineSansSignalFe = (ligne: Locator) => sousOrigine(ligne).filter({ hasNotText: DEBUT_SIGNAL_FE });
// Brouillon d'un client « B2B France » de parcours : un seul signal FE-2d-3a, dernier texte sous l'origine, qui nomme l'adresse
// électronique de facturation absente du client.
async function signalFeSousOrigine(ligne: Locator) {
  await expect(sousOrigine(ligne).filter({ hasText: DEBUT_SIGNAL_FE })).toHaveCount(1);
  await expect(sousOrigine(ligne).last()).toHaveText(SIGNAL_FE_SANS_ADRESSE_CLIENT);
}
// Texte de la cellule « Origine » sans le signal FE-2d-3a (retiré d'une copie de la cellule), espaces réduits comme toHaveText.
const origineSansSignalFe = (ligne: Locator) => ligne.locator('td').nth(3).evaluate((cellule, debut) => {
  const copie = cellule.cloneNode(true) as Element;
  copie.querySelectorAll('span').forEach((span) => { if ((span.textContent ?? '').startsWith(debut)) span.remove(); });
  return (copie.textContent ?? '').replace(/\s+/g, ' ').trim();
}, DEBUT_SIGNAL_FE);
const panneauEnTete = (page: Page) => page.getByRole('region', { name: 'En-tête de la facture', exact: true });
// Ouvre le panneau d'une ligne de la liste (bouton « En-tête de <pièce> », aria-expanded), comme « Lignes et TVA ».
async function ouvrirEnTete(ligne: Locator, libellePiece: string) {
  const bouton = ligne.getByRole('button', { name: `En-tête de ${libellePiece}`, exact: true });
  await expect(bouton).toHaveAttribute('aria-expanded', 'false');
  await expect(bouton).toHaveAttribute('aria-controls', 'en-tete-facture');
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  const panneau = panneauEnTete(ligne.page());
  await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`En-tête de ${libellePiece}`);
  return panneau;
}
const listeCategorie = (panneau: Locator) => panneau.getByRole('combobox', { name: 'Catégorie d’opération', exact: true });
const champ = (panneau: Locator, libelle: string) => panneau.getByRole('textbox', { name: libelle, exact: true });
const boutonEnregistrer = (panneau: Locator) => panneau.getByRole('button', { name: 'Enregistrer l’en-tête', exact: true });
async function saisirDates(panneau: Locator, debut: string, fin: string, date: string) {
  await champ(panneau, 'Début de la période couverte').fill(debut);
  await champ(panneau, 'Fin de la période couverte').fill(fin);
  await champ(panneau, 'Date de la prestation').fill(date);
}
// Lecture seule : couples libellé (dt) et valeur (dd).
const lectureSeule = (panneau: Locator) => panneau.locator('dl dt').evaluateAll((dts) => dts.map((dt) => [(dt.textContent || '').trim(), (dt.nextElementSibling?.textContent || '').trim()]));
// Pièce émise, réglée ou annulée : aucun champ, aucune liste, aucun bouton d'enregistrement (critère 6).
async function sansSaisie(panneau: Locator) {
  await expect(panneau.getByRole('textbox')).toHaveCount(0);
  await expect(panneau.getByRole('combobox')).toHaveCount(0);
  await expect(panneau.locator('input, select, textarea')).toHaveCount(0);
  await expect(boutonEnregistrer(panneau)).toHaveCount(0);
  await expect(panneau.getByRole('button')).toHaveText(['Fermer']);
}
// Requêtes PATCH d'un en-tête de brouillon envoyées par l'écran (critère 4 : compteur de requêtes), corps lus.
function patchsDuBrouillon(page: Page) {
  const corps: unknown[] = [];
  page.on('request', (requete: Request) => {
    if (requete.method() === 'PATCH' && /^\/api\/factures\/[^/]+\/brouillon$/.test(new URL(requete.url()).pathname)) corps.push(requete.postDataJSON());
  });
  return corps;
}
async function enregistrer(panneau: Locator, id: string) {
  const reponse = panneau.page().waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${id}/brouillon` && r.request().method() === 'PATCH');
  await boutonEnregistrer(panneau).click();
  return reponse;
}
async function emettreDepuisLaListe(page: Page, ligne: Locator, id: string) {
  const reponse = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${id}/emettre` && r.request().method() === 'POST');
  await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
  const emission = await reponse;
  expect(emission.status(), await emission.text()).toBe(200);
  const emise = await emission.json() as Piece;
  await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
  return emise;
}
// Critère 8 : aucun code de catégorie isolé (B, S ou M), aucune date ISO, apostrophe typographique.
const CODE_ISOLE = /(^|[^\p{L}\p{N}])[BSM]([^\p{L}\p{N}]|$)/u;
async function sansCodeNiDateIso(bloc: Locator, quoi: string) {
  const texte = await bloc.innerText();
  expect(texte, `${quoi} : code de catégorie affiché`).not.toMatch(CODE_ISOLE);
  expect(texte, `${quoi} : date ISO affichée`).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  expect(texte, `${quoi} : apostrophe droite`).not.toContain('\'');
}

// --- Largeur (critère 8) : comme lignes-tva-zero.spec.ts, scénario 8 ---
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

test.describe('en-tête de la facture : écrans (FE-2c-2)', () => {
  test.slow();

  // Critères 2, 5 et 6 ; RF-1a (proposition, choix, choix contraire aux lignes, visibles avant « Émettre ») ; MC-25 et MC-29.
  // Lignes toutes ARTICLE : proposition B. Lectures écartées : un rappel d'écart pour le choix égal à la proposition ou sans
  // choix ; un envoi de tous les champs (seuls les champs modifiés partent) ; une référence envoyée avec ses espaces, ou vidée
  // envoyée en chaîne vide (elle doit partir à null) ; une catégorie relue de la proposition après l'émission, et non du choix.
  test('lignes toutes des articles : la ligne du brouillon annonce « Livraison de biens (proposition) » sans ouvrir le panneau ; le choix « Prestation de services » fait paraître le rappel d’écart et, enregistré, la liste dit « (choix) — s’écarte… » ; la référence s’enregistre rognée puis s’efface ; émise, la pièce se lit « Prestation de services », sans champ ni bouton', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`en-tête articles ${suffixe}`);
    const motif = `Vente de fournitures FE2c2 ${suffixe}`;
    const brouillon = await brouillonParApi(a, client.id, motif, [ligneDeFacture(`Fourniture A ${suffixe}`, 'ARTICLE'), ligneDeFacture(`Fourniture B ${suffixe}`, 'ARTICLE')]);
    const page = await connexion('SA');
    const patchs = patchsDuBrouillon(page);
    await ouvrirFactures(page);

    // Sans ouvrir le panneau : la catégorie que l'émission retiendrait, sous l'origine.
    const ligne = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(ligne).toHaveCount(1);
    await expect(panneauEnTete(page)).toHaveCount(0);
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText(['Catégorie d’opération : Livraison de biens (proposition)']);
    await expect.poll(() => origineSansSignalFe(ligne)).toBe(`Hors affaire — ${motif}Catégorie d’opération : Livraison de biens (proposition)`);
    await signalFeSousOrigine(ligne);

    // Panneau du brouillon : proposition, liste, aides ; rien à enregistrer tant que rien n'a changé.
    const panneau = await ouvrirEnTete(ligne, 'la facture');
    await expect(panneau.getByText('Proposition d’après les lignes : Livraison de biens', { exact: true })).toBeVisible();
    const categorie = listeCategorie(panneau);
    await expect(categorie.locator('option')).toHaveText(OPTIONS_CATEGORIE);
    await expect(categorie).toHaveValue('');
    await expect(categorie.locator('option:checked')).toHaveText('Proposition d’après les lignes');
    await expect(panneau.getByText(AIDE_CATEGORIE, { exact: true })).toBeVisible();
    await expect(panneau.getByText(AIDE_DATE_PRESTATION, { exact: true })).toBeVisible();
    await expect(panneau.getByText(RAPPEL_ECART, { exact: true })).toHaveCount(0);
    await expect(panneau.getByText(RAPPEL_A_CHOISIR, { exact: true })).toHaveCount(0);
    await expect(champ(panneau, 'Référence du bon de commande')).toHaveValue('');
    for (const libelle of ['Début de la période couverte', 'Fin de la période couverte', 'Date de la prestation']) await expect(champ(panneau, libelle)).toHaveValue('');
    await expect(boutonEnregistrer(panneau)).toBeDisabled();

    // Choix contraire aux lignes : rappel d'écart ; revenu à la proposition, le rappel disparaît et rien n'est à enregistrer.
    await categorie.selectOption({ label: 'Prestation de services' });
    await expect(panneau.getByText(RAPPEL_ECART, { exact: true })).toBeVisible();
    await expect(boutonEnregistrer(panneau)).toBeEnabled();
    await categorie.selectOption({ label: 'Livraison de biens' });
    await expect(panneau.getByText(RAPPEL_ECART, { exact: true })).toHaveCount(0);
    await categorie.selectOption({ label: 'Proposition d’après les lignes' });
    await expect(panneau.getByText(RAPPEL_ECART, { exact: true })).toHaveCount(0);
    await expect(boutonEnregistrer(panneau)).toBeDisabled();
    await categorie.selectOption({ label: 'Prestation de services' });
    const reference = `BC-FE2C2-${suffixe}`;
    await champ(panneau, 'Référence du bon de commande').fill(`   ${reference}  `);

    // Enregistrement : la catégorie et la référence rognée, seules ; relues.
    const reponse = await enregistrer(panneau, brouillon.id);
    expect(reponse.status(), await reponse.text()).toBe(200);
    expect(patchs).toEqual([{ categorieOperation: 'S', referenceAchat: reference }]);
    await expect(panneau.getByRole('status')).toHaveText(ENREGISTRE);
    await expect(panneau.getByRole('alert')).toHaveCount(0);
    await expect(categorie).toHaveValue('S');
    await expect(champ(panneau, 'Référence du bon de commande')).toHaveValue(reference);
    await expect(panneau.getByText(RAPPEL_ECART, { exact: true })).toBeVisible();
    await expect(boutonEnregistrer(panneau)).toBeDisabled();
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText([`Catégorie d’opération : Prestation de services (choix)${ECART_LISTE}`]);
    await signalFeSousOrigine(ligne);
    expect(enTeteLu(await lirePiece(a, brouillon.id))).toEqual({ statut: 'BROUILLON', categorieOperation: 'S', referenceAchat: reference, periodeDebut: null, periodeFin: null, datePrestation: null });

    // Critère 5 : la référence vidée part à null et s'efface ; la catégorie reste.
    await champ(panneau, 'Référence du bon de commande').fill('');
    const effacement = await enregistrer(panneau, brouillon.id);
    expect(effacement.status(), await effacement.text()).toBe(200);
    expect(patchs).toEqual([{ categorieOperation: 'S', referenceAchat: reference }, { referenceAchat: null }]);
    await expect(panneau.getByRole('status')).toHaveText(ENREGISTRE);
    await expect(champ(panneau, 'Référence du bon de commande')).toHaveValue('');
    await expect(boutonEnregistrer(panneau)).toBeDisabled();
    expect(enTeteLu(await lirePiece(a, brouillon.id))).toEqual({ statut: 'BROUILLON', categorieOperation: 'S', referenceAchat: null, periodeDebut: null, periodeFin: null, datePrestation: null });

    // Émise : la catégorie choisie est retenue (et non la proposition B) ; le panneau suit la pièce relue, en lecture seule.
    const emise = await emettreDepuisLaListe(page, ligne, brouillon.id);
    expect(emise.categorieOperation).toBe('S');
    await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`En-tête de la facture ${emise.numero}`);
    await sansSaisie(panneau);
    expect(await lectureSeule(panneau)).toEqual([
      ['Catégorie d’opération', 'Prestation de services'],
      ['Référence du bon de commande', 'Non renseignée'],
      ['Période couverte', 'Non renseignée'],
      ['Date de la prestation', 'Non renseignée'],
    ]);
    expect(enTeteLu(await lirePiece(a, brouillon.id))).toMatchObject({ statut: 'EMISE', categorieOperation: 'S', referenceAchat: null });
    // MC-29 : la catégorie ne s'affiche sous l'origine que sur un brouillon de facture.
    const ligneEmise = await ligneDe(page, client.raisonSociale, emise.numero!);
    await expect(sousOrigine(ligneEmise)).toHaveCount(0);
    await expect(ligneEmise).not.toContainText('Catégorie d’opération');
    // Le bouton referme le panneau.
    await ligneEmise.getByRole('button', { name: `En-tête de la facture ${emise.numero}`, exact: true }).click();
    await expect(panneauEnTete(page)).toHaveCount(0);
    expect(patchs, 'aucune requête PATCH après l’émission').toHaveLength(2);
  });

  // Critères 3 et 6, joués par une assistante technique (type de compte qui gère ses factures : requireGestionFactures, son
  // périmètre par pieceVisible ; route inchangée). Lignes mêlées sans choix : « à choisir ». Depuis le lot RI-2/C (décision de
  // Nelson du 15-12-2026, « Refus toujours actif », exception à Q1 A ; critère « E2E : l'émission refusée affiche le texte, puis
  // émission après choix » du cadrage RI-2/C), l'émission est refusée tant qu'aucune catégorie n'est enregistrée, et le rappel
  // suit la catégorie enregistrée, et non la liste avant l'enregistrement (N6 du contrôle du cadrage). Inversé par RI-2/C :
  // avant le lot, la pièce s'émettait sans catégorie (MC-10). Lectures écartées : une émission sans catégorie ; un refus qui
  // laisserait la pièce émise ou numérotée ; le rappel retiré dès le choix dans la liste, avant l'enregistrement ; une catégorie
  // déduite à l'émission pour des lignes mêlées ; une comparaison des textes JJ-MM-AAAA à l'écran (le 02-01-2025 précède le
  // 01-02-2025, le 25-01-2025 tombe dans la période, mais leurs textes se comparent à l'inverse : l'écran refuserait à tort) ;
  // des dates relues au fuseau du navigateur (Los Angeles, UTC−8 : la veille), et non telles qu'écrites.
  test('lignes mêlées sans choix : la ligne et le panneau disent « à choisir » ; l’assistante technique enregistre la période, la date et la référence de son brouillon ; « Émettre » est refusé au texte exact et la facture reste brouillon ; le rappel reste tant que la catégorie n’est pas enregistrée ; enregistrée, il disparaît et l’émission réussit ; émise, la catégorie se lit « Livraison de biens et prestation de services », le reste aux dates exactes, sans champ ni bouton', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const assistante = await creerCompte(a, suffixe, 'assistante', 'ASSISTANTE_TECHNIQUE');
    const aAssistante = outilsApi(request, jetonPour(assistante.id));
    const client = await creerClient(`en-tête mêlées ${suffixe}`);
    const brouillon = await brouillonParApi(aAssistante, client.id, `Pose et fournitures FE2c2 ${suffixe}`, [ligneDeFacture(`Pose ${suffixe}`, 'PRESTATION'), ligneDeFacture(`Fourniture ${suffixe}`, 'ARTICLE')]);
    const page = await connexion(assistante, { timezoneId: 'America/Los_Angeles' });
    const patchs = patchsDuBrouillon(page);
    await ouvrirFactures(page);

    const ligne = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(ligne).toHaveCount(1);
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText(['Catégorie d’opération : à choisir']);
    await signalFeSousOrigine(ligne);
    const panneau = await ouvrirEnTete(ligne, 'la facture');
    await expect(panneau.getByText('Proposition d’après les lignes : Aucune : les lignes mêlent prestations et articles', { exact: true })).toBeVisible();
    await expect(panneau.getByText(RAPPEL_A_CHOISIR, { exact: true })).toBeVisible();
    await expect(panneau.getByText(RAPPEL_ECART, { exact: true })).toHaveCount(0);
    // N6 : un choix dans la liste, non enregistré, laisse le rappel (l'émission serait encore refusée), sans rappel d'écart
    // (aucune proposition) ; revenu à la proposition, le rappel reste.
    const categorie = listeCategorie(panneau);
    await categorie.selectOption({ label: 'Livraison de biens et prestation de services' });
    await expect(panneau.getByText(RAPPEL_A_CHOISIR, { exact: true })).toBeVisible();
    await expect(panneau.getByText(RAPPEL_ECART, { exact: true })).toHaveCount(0);
    await categorie.selectOption({ label: 'Proposition d’après les lignes' });
    await expect(panneau.getByText(RAPPEL_A_CHOISIR, { exact: true })).toBeVisible();

    // Période, date et référence, sans choix de catégorie : le rappel reste.
    const reference = `Commande AT ${suffixe}`;
    await saisirDates(panneau, '02-01-2025', '01-02-2025', '25-01-2025');
    await champ(panneau, 'Référence du bon de commande').fill(reference);
    const reponse = await enregistrer(panneau, brouillon.id);
    expect(reponse.status(), await reponse.text()).toBe(200);
    expect(patchs).toEqual([{ periodeDebut: '02-01-2025', periodeFin: '01-02-2025', datePrestation: '25-01-2025', referenceAchat: reference }]);
    await expect(panneau.getByRole('status')).toHaveText(ENREGISTRE);
    await expect(champ(panneau, 'Début de la période couverte')).toHaveValue('02-01-2025');
    await expect(champ(panneau, 'Fin de la période couverte')).toHaveValue('01-02-2025');
    await expect(champ(panneau, 'Date de la prestation')).toHaveValue('25-01-2025');
    await expect(boutonEnregistrer(panneau)).toBeDisabled();
    await expect(panneau.getByText(RAPPEL_A_CHOISIR, { exact: true })).toBeVisible();
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText(['Catégorie d’opération : à choisir']);
    await signalFeSousOrigine(ligne);
    const enregistre = { statut: 'BROUILLON', categorieOperation: null, referenceAchat: reference, periodeDebut: '2025-01-02', periodeFin: '2025-02-01', datePrestation: '2025-01-25' };
    expect(enTeteLu(await lirePiece(a, brouillon.id))).toEqual(enregistre);

    // « Émettre » sans catégorie : refus du serveur affiché tel quel, en tête de page ; la facture reste brouillon, sans numéro.
    const refus = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/emettre` && r.request().method() === 'POST');
    await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
    const reponseRefus = await refus;
    expect(reponseRefus.status(), await reponseRefus.text()).toBe(409);
    expect((await reponseRefus.json() as { error: string }).error).toBe(REFUS_CATEGORIE);
    await expect(page.getByRole('alert')).toHaveText(REFUS_CATEGORIE);
    await expect(ligne).toHaveCount(1);
    await expect(ligne.getByRole('button', { name: 'Émettre', exact: true })).toBeVisible();
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText(['Catégorie d’opération : à choisir']);
    const refusee = await lirePiece(a, brouillon.id);
    expect(enTeteLu(refusee)).toEqual(enregistre);
    expect(refusee.numero).toBeNull();
    // Le rappel reste tant que la catégorie n'est pas enregistrée (N6), même choisie dans la liste.
    await expect(panneau.getByText(RAPPEL_A_CHOISIR, { exact: true })).toBeVisible();
    await categorie.selectOption({ label: 'Livraison de biens et prestation de services' });
    await expect(panneau.getByText(RAPPEL_A_CHOISIR, { exact: true })).toBeVisible();

    // Catégorie enregistrée : le rappel disparaît, la ligne dit le choix ; l'émission réussit et retient le choix.
    const reponseChoix = await enregistrer(panneau, brouillon.id);
    expect(reponseChoix.status(), await reponseChoix.text()).toBe(200);
    expect(patchs).toEqual([{ periodeDebut: '02-01-2025', periodeFin: '01-02-2025', datePrestation: '25-01-2025', referenceAchat: reference }, { categorieOperation: 'M' }]);
    await expect(panneau.getByRole('status')).toHaveText(ENREGISTRE);
    await expect(panneau.getByText(RAPPEL_A_CHOISIR, { exact: true })).toHaveCount(0);
    await expect(panneau.getByText(RAPPEL_ECART, { exact: true })).toHaveCount(0);
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText(['Catégorie d’opération : Livraison de biens et prestation de services (choix)']);
    expect(enTeteLu(await lirePiece(a, brouillon.id))).toEqual({ ...enregistre, categorieOperation: 'M' });
    const emise = await emettreDepuisLaListe(page, ligne, brouillon.id);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(emise.categorieOperation).toBe('M');
    await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`En-tête de la facture ${emise.numero}`);
    await sansSaisie(panneau);
    expect(await lectureSeule(panneau)).toEqual([
      ['Catégorie d’opération', 'Livraison de biens et prestation de services'],
      ['Référence du bon de commande', reference],
      ['Période couverte', 'du 02-01-2025 au 01-02-2025'],
      ['Date de la prestation', '25-01-2025'],
    ]);
    expect(enTeteLu(await lirePiece(a, brouillon.id))).toEqual({ ...enregistre, statut: 'EMISE', categorieOperation: 'M' });
  });

  // Critère 4 (contrôles avant l'envoi, compteur de requêtes PATCH), et cadrage § 2.2 : le serveur reste juge (son refus
  // s'affiche tel quel, rien n'est écrit), garde contre le double envoi, champ vidé → null, refus 409 qui relit la liste et
  // fait suivre au panneau la pièce relue. Lectures écartées : une requête envoyée malgré un refus de l'écran ; un double clic
  // qui enverrait deux demandes ; une date effacée envoyée en chaîne vide ; un panneau resté modifiable après le refus 409.
  test('contrôles avant l’envoi : période incomplète ou inversée, date hors période ou mal formée refusées au message exact sans aucune requête PATCH ; un refus du serveur s’affiche tel quel sans rien écrire ; un double clic n’envoie qu’une demande ; vidées, les dates s’effacent ; émis entre-temps, le brouillon refuse l’enregistrement et le panneau passe en lecture seule', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`en-tête contrôles ${suffixe}`);
    const brouillon = await brouillonParApi(a, client.id, `Dépannage FE2c2 ${suffixe}`, [ligneDeFacture(`Dépannage ${suffixe}`, 'PRESTATION')]);
    const page = await connexion('SA');
    const patchs = patchsDuBrouillon(page);
    await ouvrirFactures(page);
    const ligne = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText(['Catégorie d’opération : Prestation de services (proposition)']);
    await signalFeSousOrigine(ligne);
    const panneau = await ouvrirEnTete(ligne, 'la facture');
    const refus = panneau.getByRole('alert');

    const cas: [string, [string, string, string], string][] = [
      ['début seul', ['01-03-2025', '', ''], REFUS_PERIODE_PAIRE],
      ['fin seule, avec une date', ['', '31-03-2025', '15-03-2025'], REFUS_PERIODE_PAIRE],
      ['période inversée', ['01-02-2025', '02-01-2025', ''], REFUS_PERIODE_INVERSEE],
      ['date après la période', ['01-03-2025', '31-03-2025', '01-04-2025'], horsPeriode('01-03-2025', '31-03-2025')],
      ['date avant la période', ['01-03-2025', '31-03-2025', '28-02-2025'], horsPeriode('01-03-2025', '31-03-2025')],
      ['date ISO', ['', '', '2025-03-15'], REFUS_DATES],
      ['date inexistante', ['', '', '31-02-2025'], REFUS_DATES],
      ['date à barres obliques', ['', '', '15/03/2025'], REFUS_DATES],
      ['début mal formé', ['1-3-2025', '31-03-2025', ''], REFUS_DATES],
    ];
    for (const [quoi, [debut, fin, date], message] of cas) {
      await saisirDates(panneau, debut, fin, date);
      await expect(boutonEnregistrer(panneau), quoi).toBeEnabled();
      await boutonEnregistrer(panneau).click();
      await expect(refus, quoi).toHaveText(message);
      await expect(panneau.getByRole('status'), quoi).toHaveCount(0);
    }
    expect(patchs, 'aucune requête PATCH').toEqual([]);
    expect(enTeteLu(await lirePiece(a, brouillon.id)), 'rien n’est écrit').toEqual({ statut: 'BROUILLON', categorieOperation: null, referenceAchat: null, periodeDebut: null, periodeFin: null, datePrestation: null });

    // Le serveur reste juge : une référence de 101 caractères part, son refus s'affiche tel quel, rien n'est écrit.
    await saisirDates(panneau, '', '', '');
    await champ(panneau, 'Référence du bon de commande').fill('R'.repeat(101));
    const refusServeur = await enregistrer(panneau, brouillon.id);
    expect(refusServeur.status()).toBe(400);
    expect(patchs).toEqual([{ referenceAchat: 'R'.repeat(101) }]);
    await expect(refus).toHaveText(REFUS_REFERENCE_LONGUE);
    await expect(panneau.getByRole('status')).toHaveCount(0);
    expect(enTeteLu(await lirePiece(a, brouillon.id)).referenceAchat).toBeNull();

    // Un double clic n'envoie qu'une demande (garde synchrone, comme les mentions de l'échéance).
    await champ(panneau, 'Référence du bon de commande').fill('');
    await saisirDates(panneau, '01-03-2025', '31-03-2025', '31-03-2025');
    const reponse = panneau.page().waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${brouillon.id}/brouillon` && r.request().method() === 'PATCH');
    await boutonEnregistrer(panneau).dblclick();
    expect((await reponse).status()).toBe(200);
    await expect(panneau.getByRole('status')).toHaveText(ENREGISTRE);
    await expect(refus).toHaveCount(0);
    await expect(boutonEnregistrer(panneau)).toBeDisabled();
    expect(patchs, 'une seule demande pour le double clic').toEqual([{ referenceAchat: 'R'.repeat(101) }, { periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '31-03-2025' }]);
    expect(enTeteLu(await lirePiece(a, brouillon.id))).toMatchObject({ periodeDebut: '2025-03-01', periodeFin: '2025-03-31', datePrestation: '2025-03-31' });

    // Vidées, les trois dates partent à null et s'effacent.
    await saisirDates(panneau, '', '', '');
    const effacement = await enregistrer(panneau, brouillon.id);
    expect(effacement.status(), await effacement.text()).toBe(200);
    expect(patchs[2]).toEqual({ periodeDebut: null, periodeFin: null, datePrestation: null });
    await expect(panneau.getByRole('status')).toHaveText(ENREGISTRE);
    expect(enTeteLu(await lirePiece(a, brouillon.id))).toEqual({ statut: 'BROUILLON', categorieOperation: null, referenceAchat: null, periodeDebut: null, periodeFin: null, datePrestation: null });

    // Émis par ailleurs, le panneau ouvert sur une saisie : refus 409 du serveur affiché tel quel, liste relue, panneau en
    // lecture seule sur la pièce émise ; la date n'est pas écrite.
    await champ(panneau, 'Date de la prestation').fill('15-03-2025');
    const emise = await a.envoyer<Piece>('post', `/factures/${brouillon.id}/emettre`);
    const refusEmise = await enregistrer(panneau, brouillon.id);
    expect(refusEmise.status()).toBe(409);
    expect(patchs).toHaveLength(4);
    await expect(refus).toHaveText(SEUL_UN_BROUILLON);
    await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`En-tête de la facture ${emise.numero}`);
    await sansSaisie(panneau);
    expect(await lectureSeule(panneau)).toEqual([
      ['Catégorie d’opération', 'Prestation de services'],
      ['Référence du bon de commande', 'Non renseignée'],
      ['Période couverte', 'Non renseignée'],
      ['Date de la prestation', 'Non renseignée'],
    ]);
    expect(enTeteLu(await lirePiece(a, brouillon.id))).toEqual({ statut: 'EMISE', categorieOperation: 'S', referenceAchat: null, periodeDebut: null, periodeFin: null, datePrestation: null });
  });

  // Critère 8 : à 375 px, la ligne du brouillon, le panneau de saisie puis sa lecture seule tiennent dans la largeur ; ni code
  // B, S ou M, ni date ISO ; dates JJ-MM-AAAA exactes dans un navigateur à Los Angeles (UTC−8 : une date lue par Date au fuseau
  // du navigateur reculerait d'un jour, du 01-03-2025 au 28-02-2025). L'en-tête est posé par l'API avant l'ouverture : seul
  // l'affichage est éprouvé ici.
  test('à 375 px, la ligne du brouillon, le panneau de saisie puis sa lecture seule tiennent dans la largeur, sans code de catégorie ni date ISO, aux dates exactes quel que soit le fuseau du navigateur', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const client = await creerClient(`en-tête mobile ${suffixe}`);
    const brouillon = await brouillonParApi(a, client.id, `Fournitures mobile FE2c2 ${suffixe}`, [ligneDeFacture(`Fourniture mobile ${suffixe}`, 'ARTICLE')]);
    const reference = `BC-MOBILE-${suffixe}`;
    await a.envoyer('patch', `/factures/${brouillon.id}/brouillon`, { categorieOperation: 'M', referenceAchat: reference, periodeDebut: '01-03-2025', periodeFin: '31-03-2025', datePrestation: '01-03-2025' });
    const page = await connexion('SA', { viewport: { width: 375, height: 800 }, timezoneId: 'America/Los_Angeles' });
    await ouvrirFactures(page);
    expect((await largeurs(page)).page, 'liste sans défilement horizontal').toBeLessThanOrEqual(375);

    const ligne = await ligneDe(page, client.raisonSociale, 'Brouillon');
    await expect(sousOrigineSansSignalFe(ligne)).toHaveText([`Catégorie d’opération : Livraison de biens et prestation de services (choix)${ECART_LISTE}`]);
    await signalFeSousOrigine(ligne);
    await sansCodeNiDateIso(sousOrigineSansSignalFe(ligne), 'ligne de la liste');
    await sansCodeNiDateIso(sousOrigine(ligne).filter({ hasText: DEBUT_SIGNAL_FE }), 'signal FE-2d-3a de la ligne');
    const panneau = await ouvrirEnTete(ligne, 'la facture');
    await expect(listeCategorie(panneau)).toHaveValue('M');
    await expect(panneau.getByText(RAPPEL_ECART, { exact: true })).toBeVisible();
    await expect(champ(panneau, 'Référence du bon de commande')).toHaveValue(reference);
    await expect(champ(panneau, 'Début de la période couverte')).toHaveValue('01-03-2025');
    await expect(champ(panneau, 'Fin de la période couverte')).toHaveValue('31-03-2025');
    await expect(champ(panneau, 'Date de la prestation')).toHaveValue('01-03-2025');
    for (const libelle of ['Début de la période couverte', 'Fin de la période couverte', 'Date de la prestation']) {
      await expect(champ(panneau, libelle)).toHaveAttribute('placeholder', 'JJ-MM-AAAA');
    }
    await boutonEnregistrer(panneau).scrollIntoViewIfNeeded();
    await tientDansLaLargeur(page, panneau, 'panneau de saisie');
    await sansCodeNiDateIso(panneau, 'panneau de saisie');

    // Émise : la lecture seule tient aussi dans la largeur, aux mêmes dates.
    const emise = await a.envoyer<Piece>('post', `/factures/${brouillon.id}/emettre`);
    await ouvrirFactures(page);
    const ligneEmise = await ligneDe(page, client.raisonSociale, emise.numero!);
    const lecture = await ouvrirEnTete(ligneEmise, `la facture ${emise.numero}`);
    expect(await lectureSeule(lecture)).toEqual([
      ['Catégorie d’opération', 'Livraison de biens et prestation de services'],
      ['Référence du bon de commande', reference],
      ['Période couverte', 'du 01-03-2025 au 31-03-2025'],
      ['Date de la prestation', '01-03-2025'],
    ]);
    await lecture.getByRole('button', { name: 'Fermer', exact: true }).scrollIntoViewIfNeeded();
    await tientDansLaLargeur(page, lecture, 'lecture seule');
    await sansCodeNiDateIso(lecture, 'lecture seule');
  });

  // FE-2d-1 (cadrage v2, § 2.4, critère 8 ; QF-2 A). Un particulier : brouillon d'une intervention sans site, brouillon d'un
  // chantier ouvert par la conversion d'un devis (né sans adresse) ; un professionnel : brouillon d'une intervention sans site.
  // La ligne de chaque brouillon du particulier porte, sous l'origine, le texte de sa cause, que répète le panneau « En-tête de
  // la facture » ; celle du professionnel n'en porte aucun. L'adresse du chantier renseignée (PATCH /api/chantiers/:id), la
  // liste relue n'a plus le signal du chantier ; émise (date de la prestation posée d'abord, FE-2c-1b), la pièce n'en a pas.
  // Lectures écartées : un signal pour un professionnel ; un seul texte pour toutes les causes ; un signal figé à la création
  // du brouillon ; un signal sur une pièce émise.
  test('signal du lieu des travaux : le brouillon d’un particulier sur une intervention sans site ou un chantier sans adresse le porte sous l’origine et dans « En-tête de la facture » ; l’adresse du chantier renseignée, il disparaît ; aucun signal pour un professionnel ni sur la pièce émise', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const particulier = await a.envoyer<{ id: string; raisonSociale: string }>('post', '/clients', { raisonSociale: `E2E particulier lieu ${suffixe}`, typeClient: 'PARTICULIER' }, 201);
    await a.envoyer('post', `/clients/${particulier.id}/sites`, { nom: 'Domicile', adresse: '4 rue du Particulier', codePostal: '14000', ville: 'Caen', estSiteFacturation: true }, 201);
    const pro = await creerClient(`en-tête lieu professionnel ${suffixe}`);
    const ligneSimple = (designation: string) => ({ designation, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 10, tauxTva: 20 });
    const brouillonSurAffaire = (clientId: string, rattachement: object, designation: string) => a.envoyer<Piece>('post', '/factures', {
      clientId, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), ...rattachement, lignes: [ligneSimple(designation)],
    }, 201);
    const interventionPart = await a.envoyer<{ id: string }>('post', '/interventions', { clientId: particulier.id, titre: `Dépannage lieu E2E ${suffixe}` }, 201);
    const fIntervention = await brouillonSurAffaire(particulier.id, { origine: 'INTERVENTION', interventionId: interventionPart.id }, `Dépannage lieu E2E ${suffixe}`);
    const devis = await a.envoyer<{ id: string }>('post', '/devis', { clientId: particulier.id, objet: `Rénovation lieu E2E ${suffixe}`, lignes: [{ designation: 'Pose et mise en service', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] }, 201);
    await a.envoyer('put', `/devis/${devis.id}/statut`, { statut: 'ENVOYE' });
    await a.envoyer('post', `/devis/${devis.id}/signature`, { signataire: 'Client E2E', confirme: true }, 201);
    const chantier = await a.envoyer<{ id: string; adresse: string | null }>('post', `/devis/${devis.id}/convertir`, { cible: 'CHANTIER' }, 201);
    expect(chantier.adresse, 'chantier né sans adresse').toBeNull();
    const fChantier = await brouillonSurAffaire(particulier.id, { origine: 'CHANTIER', chantierId: chantier.id }, `Rénovation lieu E2E ${suffixe}`);
    const interventionPro = await a.envoyer<{ id: string }>('post', '/interventions', { clientId: pro.id, titre: `Dépannage professionnel E2E ${suffixe}` }, 201);
    await brouillonSurAffaire(pro.id, { origine: 'INTERVENTION', interventionId: interventionPro.id }, `Dépannage professionnel E2E ${suffixe}`);

    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    await ouvrirFactures(page);
    // Liste : sous l'origine, le texte de chaque cause ; le professionnel, aucun.
    const lignesPart = await ligneDe(page, particulier.raisonSociale, 'Brouillon');
    await expect(lignesPart).toHaveCount(2);
    const ligneIntervention = lignesPart.filter({ hasText: SIGNAL_LIEU_INTERVENTION });
    const ligneChantier = lignesPart.filter({ hasText: SIGNAL_LIEU_CHANTIER });
    await expect(ligneIntervention).toHaveCount(1);
    await expect(ligneChantier).toHaveCount(1);
    await expect(sousOrigine(ligneIntervention).filter({ hasText: SIGNAL_LIEU_INTERVENTION })).toHaveText(SIGNAL_LIEU_INTERVENTION);
    await expect(sousOrigine(ligneChantier).filter({ hasText: SIGNAL_LIEU_CHANTIER })).toHaveText(SIGNAL_LIEU_CHANTIER);
    await expect(ligneIntervention.getByText(SIGNAL_LIEU_CHANTIER)).toHaveCount(0);
    await expect((await ligneDe(page, pro.raisonSociale, 'Brouillon')).getByText(DEBUT_SIGNAL_LIEU)).toHaveCount(0);
    // Panneau « En-tête de la facture » : le même texte.
    let panneau = await ouvrirEnTete(ligneIntervention, 'la facture');
    await expect(panneau.getByText(SIGNAL_LIEU_INTERVENTION, { exact: true })).toBeVisible();
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();
    panneau = await ouvrirEnTete(ligneChantier, 'la facture');
    await expect(panneau.getByText(SIGNAL_LIEU_CHANTIER, { exact: true })).toBeVisible();
    await expect(panneau.getByText(SIGNAL_LIEU_INTERVENTION)).toHaveCount(0);
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

    // L'adresse du chantier renseignée : la liste relue n'a plus le signal du chantier ; celui de l'intervention reste.
    await a.envoyer('patch', `/chantiers/${chantier.id}`, { adresse: '7 rue Neuve, 14000 Caen' });
    await ouvrirFactures(page);
    const relues = await ligneDe(page, particulier.raisonSociale, 'Brouillon');
    await expect(relues).toHaveCount(2);
    await expect(relues.filter({ hasText: SIGNAL_LIEU_CHANTIER })).toHaveCount(0);
    await expect(relues.filter({ hasText: SIGNAL_LIEU_INTERVENTION })).toHaveCount(1);
    const ligneChantierRenseigne = relues.filter({ hasNotText: DEBUT_SIGNAL_LIEU });
    await expect(ligneChantierRenseigne).toHaveCount(1);
    panneau = await ouvrirEnTete(ligneChantierRenseigne, 'la facture');
    await expect(panneau.getByText(DEBUT_SIGNAL_LIEU)).toHaveCount(0);
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

    // Émise (date de la prestation posée d'abord) : la pièce n'a pas de signal, ni dans la liste ni dans le panneau.
    await a.envoyer('patch', `/factures/${fChantier.id}/brouillon`, { datePrestation: '15-03-2025' });
    const emise = await emettreDepuisLaListe(page, ligneChantierRenseigne, fChantier.id);
    const ligneEmise = await ligneDe(page, particulier.raisonSociale, emise.numero!);
    await expect(ligneEmise.getByText(DEBUT_SIGNAL_LIEU)).toHaveCount(0);
    panneau = await ouvrirEnTete(ligneEmise, `la facture ${emise.numero}`);
    await expect(panneau.getByText(DEBUT_SIGNAL_LIEU)).toHaveCount(0);
    expect((await lirePiece(a, fIntervention.id)).statut).toBe('BROUILLON');
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // FE-2d-2 (cadrage v2, § 2.4 et critère 5). Trois clients : « B2B France » facturé à un site belge, « B2B UE » sans SIREN
  // facturé à un site français (Q1 A : son SIREN est facultatif), « B2B France » facturé en France (témoin). La ligne de chaque
  // brouillon incohérent porte, sous l'origine, le texte du cadrage avec le type et le pays en français, que répète le panneau ;
  // le témoin n'en porte aucun. Le site belge passé en France (PUT du site), la liste relue n'a plus ce signal ; le brouillon du
  // client « B2B UE » s'émet depuis l'écran (signal non bloquant, SIREN facultatif), et la pièce émise n'a plus de signal.
  // Lectures écartées : un signal bloquant ; un code brut (B2B_FRANCE, BE) au lieu du libellé ; un signal figé à la création du
  // brouillon ; un signal pour un client cohérent ; un signal sur une pièce émise ; un client « B2B UE » sans SIREN refusé à
  // l'émission (règle C).
  test('signal du type de client et du pays : un brouillon « B2B France » facturé en Belgique ou « B2B UE » facturé en France le porte sous l’origine et dans « En-tête de la facture » ; le site corrigé, il disparaît ; non bloquant, absent de la pièce émise et d’un client cohérent', async ({ connexion, request, session, creerClient }) => {
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const francaisEnBelgique = await creerClientAvecSiren(request, { Authorization: `Bearer ${session.token}` }, { raisonSociale: `E2E type pays France ${suffixe}`, typeClient: 'B2B_FRANCE' });
    const siteBelge = await a.envoyer<{ id: string }>('post', `/clients/${francaisEnBelgique.id}/sites`, { nom: 'Siège belge', adresse: '12 rue Principale', codePostal: '1000', ville: 'Bruxelles', codePays: 'BE', estSiteFacturation: true }, 201);
    const ueEnFrance = await a.envoyer<{ id: string; raisonSociale: string }>('post', '/clients', { raisonSociale: `E2E type pays UE ${suffixe}`, typeClient: 'B2B_UE' }, 201);
    await a.envoyer('post', `/clients/${ueEnFrance.id}/sites`, { nom: 'Établissement de Caen', adresse: '3 rue des Tests', codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true }, 201);
    const coherent = await creerClient(`type pays témoin ${suffixe}`);
    await brouillonParApi(a, francaisEnBelgique.id, `Type pays France ${suffixe}`, [ligneDeFacture('Maintenance du site belge', 'PRESTATION')]);
    const fUe = await brouillonParApi(a, ueEnFrance.id, `Type pays UE ${suffixe}`, [ligneDeFacture('Maintenance de l’établissement', 'PRESTATION')]);
    await brouillonParApi(a, coherent.id, `Type pays témoin ${suffixe}`, [ligneDeFacture('Maintenance du témoin', 'PRESTATION')]);
    const SIGNAL_FRANCE_BELGIQUE = signalTypePays('B2B France', 'Belgique');
    const SIGNAL_UE_FRANCE = signalTypePays('B2B UE', 'France');

    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    await ouvrirFactures(page);
    const ligneBelge = await ligneDe(page, francaisEnBelgique.raisonSociale, 'Brouillon');
    await expect(ligneBelge).toHaveCount(1);
    await expect(sousOrigine(ligneBelge).filter({ hasText: DEBUT_SIGNAL_TYPE_PAYS })).toHaveText(SIGNAL_FRANCE_BELGIQUE);
    const ligneUe = await ligneDe(page, ueEnFrance.raisonSociale, 'Brouillon');
    await expect(sousOrigine(ligneUe).filter({ hasText: DEBUT_SIGNAL_TYPE_PAYS })).toHaveText(SIGNAL_UE_FRANCE);
    await expect((await ligneDe(page, coherent.raisonSociale, 'Brouillon')).getByText(DEBUT_SIGNAL_TYPE_PAYS)).toHaveCount(0);
    for (const ligne of [ligneBelge, ligneUe]) {
      await expect(ligne.getByText(/B2B_FRANCE|B2B_UE|« BE »|« FR »/)).toHaveCount(0);
    }
    // Panneau « En-tête de la facture » : le même texte.
    let panneau = await ouvrirEnTete(ligneBelge, 'la facture');
    await expect(panneau.getByText(SIGNAL_FRANCE_BELGIQUE, { exact: true })).toBeVisible();
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();
    panneau = await ouvrirEnTete(ligneUe, 'la facture');
    await expect(panneau.getByText(SIGNAL_UE_FRANCE, { exact: true })).toBeVisible();
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

    // Le site belge passé en France : la liste relue n'a plus le signal de ce brouillon ; celui du client « B2B UE » reste.
    await a.envoyer('put', `/clients/${francaisEnBelgique.id}/sites/${siteBelge.id}`, { adresse: '8 rue du Client', codePostal: '75008', ville: 'Paris', codePays: 'FR' });
    await ouvrirFactures(page);
    const ligneBelgeRelue = await ligneDe(page, francaisEnBelgique.raisonSociale, 'Brouillon');
    await expect(ligneBelgeRelue.getByText(DEBUT_SIGNAL_TYPE_PAYS)).toHaveCount(0);
    panneau = await ouvrirEnTete(ligneBelgeRelue, 'la facture');
    await expect(panneau.getByText(DEBUT_SIGNAL_TYPE_PAYS)).toHaveCount(0);
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();

    // Non bloquant : le brouillon du client « B2B UE » sans SIREN s'émet depuis l'écran ; la pièce émise n'a plus de signal.
    const ligneUeRelue = await ligneDe(page, ueEnFrance.raisonSociale, 'Brouillon');
    await expect(ligneUeRelue.getByText(SIGNAL_UE_FRANCE)).toHaveCount(1);
    const emise = await emettreDepuisLaListe(page, ligneUeRelue, fUe.id);
    const ligneEmise = await ligneDe(page, ueEnFrance.raisonSociale, emise.numero!);
    await expect(ligneEmise.getByText(DEBUT_SIGNAL_TYPE_PAYS)).toHaveCount(0);
    panneau = await ouvrirEnTete(ligneEmise, `la facture ${emise.numero}`);
    await expect(panneau.getByText(DEBUT_SIGNAL_TYPE_PAYS)).toHaveCount(0);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });
});

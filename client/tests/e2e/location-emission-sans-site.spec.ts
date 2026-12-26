import { createRequire } from 'node:module';
import { randomInt } from 'node:crypto';
import type { APIRequestContext, Dialog, Locator, Page, Request } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « refus de l'émission d'une facture de matériel au financeur sans site de livraison ». Réponse de Nelson du 26-12-2026 à
// la carte CE-1055-1, « Oui, bloquer dans ce seul cas » ; conséquence affichée : « Iris refuse d'émettre une facture de matériel
// liée à une location sans site de livraison ; dans les autres cas, il affiche seulement un rappel. » Réserve R-1059-2 de l'avis
// de l'expert-comptable sur #1059 : « refuser avant le numéro un brouillon B ou M lié à une location sans site ».
//
// Écran Factures (cadrage du lot) : si la pièce porte `refusLivraison` (GET /api/factures), le bouton « Émettre » affiche ce texte
// en tête de page, sans boîte de confirmation ni appel à l'API ; sinon, comportement inchangé (confirmation avec le rappel, puis
// émission). Parcours critique (règle 2 de la méthode : factures figées et numérotation), dans Chromium, libellés français, dates
// JJ-MM-AAAA. Aucun montant ne change. Base conservée : chaque test crée ses clients, son financeur, ses locations et ses pièces,
// d'un suffixe propre, sans dépendre d'un autre fichier (parcours répartis en quatre parts).

// Textes du code (server/src/domaines/factures/locationFinancee.ts ; client/src/lib/ecranFactures.ts), apostrophe typographique.
const REFUS_ACTIVE = 'Émission refusée : cette facture de livraison de biens (catégorie B ou M) est liée à une location financée sans site de livraison. Renseignez le site de livraison sur la location (écran Contrats récurrents), puis émettez.';
const REFUS_CLOTUREE = 'Émission refusée : cette facture de livraison de biens (catégorie B ou M) est liée à une location financée clôturée sans site de livraison, qui ne se modifie plus.';
const SANS_SITE = 'Adresse de livraison absente : la location financée liée n’a pas de site de livraison ; renseignez-le sur la location (écran Contrats récurrents) : sans lui, Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).';
const SANS_SITE_CLOTUREE = 'Adresse de livraison absente : la location financée liée est clôturée sans site de livraison et ne se modifie plus : Iris refuse d’émettre cette facture en livraison de biens (catégorie B ou M).';
const QUESTION_EMISSION = 'Émettre cette facture telle quelle ? Une fois émise, elle est numérotée et figée.';
const DEBUT_RAPPELS = /Adresse de livraison absente|Ce client est le financeur/;

type Client = { id: string; raisonSociale: string };
type Site = { id: string; nom: string };
type Location = { id: string; libelle: string; numeroDossier: string | null; statut: string; siteLivraisonId: string | null };
type Piece = { id: string; numero: string | null; statut: string; locationFinanceeId: string | null; refusLivraison?: string | null; lieuExecutionAdresse?: string | null; categorieOperation?: string | null };

// --- Appels à l'API (accès de secours, ou jeton d'un compte) ---
function outilsApi(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const lire = async <T>(chemin: string) => {
    const reponse = await request.get(`${api}${chemin}`, { headers });
    expect(reponse.ok(), `GET ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  const envoyer = async <T>(methode: 'post' | 'patch', chemin: string, data?: object, attendu?: number) => {
    const reponse = await request[methode](`${api}${chemin}`, { headers, data });
    if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
    else expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(attendu);
    return reponse.json() as Promise<T>;
  };
  return { lire, envoyer };
}
type Api = ReturnType<typeof outilsApi>;
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;

// Location clôturée sans site : depuis la réponse de Nelson du 26-12-2026 (13:28:01 UTC) à la carte « Location clôturée sans
// adresse : que faire, puisque l'émission sera bloquée ? » (« Refuser la clôture sans adresse » ; réserve R-1066-1), l'API et la
// base refusent cette clôture (location-cloture-sans-site.spec.ts). L'état n'existe plus qu'hérité ; le code garde pour lui son
// refus et son rappel propres : il est posé par une écriture directe en mode réplica (déclencheurs coupés), sur la base des
// parcours (E2E_DATABASE_URL), comme le vieillissement de contrats-recurrents-augmentation-pose.spec.ts.
type ResultatSql = { rowCount: number | null };
type ClientPg = { connect(): Promise<void>; query(texte: string, valeurs?: unknown[]): Promise<ResultatSql>; end(): Promise<void> };
// Pilote PostgreSQL du serveur : le client n'en dépend pas.
const { Client } = createRequire(new URL('../../../server/package.json', import.meta.url))('pg') as { Client: new (config: { connectionString: string }) => ClientPg };
async function clotureHeritee(locationId: string) {
  expect(process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL vise la base des parcours').toBeTruthy();
  const pg = new Client({ connectionString: String(process.env.E2E_DATABASE_URL || '') });
  await pg.connect();
  try {
    await pg.query('BEGIN');
    await pg.query('SET LOCAL session_replication_role = replica');
    expect((await pg.query('UPDATE "ContratRecurrent" SET "statut" = \'TERMINE\' WHERE "id" = $1 AND "type" = \'LOCATION\' AND "siteLivraisonId" IS NULL', [locationId])).rowCount).toBe(1);
    await pg.query('COMMIT');
  } catch (erreur) {
    await pg.query('ROLLBACK').catch(() => undefined);
    throw erreur;
  } finally {
    await pg.end();
  }
}

// Dossier : un financeur (fiche client professionnelle complète), un locataire et son site de livraison.
async function dossier(a: Api, creerClient: (libelle: string, avecSite?: boolean) => Promise<Client>, libelle: string) {
  const clientFinanceur = await creerClient(`Financement CE1055 ${libelle}`);
  const financeur = await a.envoyer<{ id: string }>('post', '/financeurs', { clientId: clientFinanceur.id }, 201);
  const locataire = await creerClient(`Locataire CE1055 ${libelle}`, false);
  const site = await a.envoyer<Site>('post', `/clients/${locataire.id}/sites`, { nom: `Dépôt CE1055 ${libelle}`, adresse: '8 allée des Travaux', complementAdresse: 'Porte 2', codePostal: '50000', ville: 'Saint-Lô' }, 201);
  return { clientFinanceur, financeur, locataire, site };
}
type Dossier = Awaited<ReturnType<typeof dossier>>;
const creerLocation = (a: Api, d: Dossier, libelle: string) => a.envoyer<Location>('post', '/contrats-recurrents', {
  clientId: d.locataire.id, type: 'LOCATION', libelle, dateDebut: '15-01-2027', dateSignature: '20-12-2026', periodiciteFacturationMois: 3, terme: 'A_ECHOIR',
  dureeEngagementMois: 36, financeurId: d.financeur.id, numeroDossier: `DOS-${libelle.replace(/\s+/g, '-')}`, loyerHt: '1234,56',
}, 201);
const ARTICLE = (motif: string) => ({ designation: `Matériel loué ${motif}`, nature: 'ARTICLE', quantite: 1, prixUnitaireHt: 1500, tauxTva: 20 });
const PRESTATION = (motif: string) => ({ designation: `Mise en service ${motif}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 200, tauxTva: 20 });
// Brouillon hors affaire au financeur, lié à la location ; lignes données (articles seuls : catégorie B déduite).
const brouillonApi = (a: Api, client: Client, motif: string, locationFinanceeId: string, lignes: object[]) => a.envoyer<Piece>('post', '/factures', {
  clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: dateDuJour(), dateEcheance: dateDuJour(), lignes, locationFinanceeId,
}, 201);
const pieceApi = async (a: Api, id: string) => {
  for (let page = 1; ; page += 1) {
    const { items, total } = await a.lire<{ items: Piece[]; total: number }>(`/factures?page=${page}&pageSize=100`);
    const trouvee = items.find((f) => f.id === id);
    if (trouvee) return trouvee;
    expect(page * 100 < total, `pièce ${id} absente de la liste`).toBeTruthy();
  }
};
const cheminDe = (r: Request) => new URL(r.url()).pathname;

// --- Écran des factures (modèle : location-facture-financeur.spec.ts) ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
async function ligneDe(page: Page, raisonSociale: string, texte: string): Promise<Locator> {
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
    expect(await suivante.isEnabled(), `pièce ${texte} de ${raisonSociale} absente de la pagination`).toBeTruthy();
    await suivante.click();
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
  }
  await expect(ligne).toHaveCount(1);
  return ligne;
}
const sousOrigine = (ligne: Locator) => ligne.locator('td').nth(3).locator('span');
// Refus en tête de page (Factures.tsx : `<p role="alert">` sous le titre de la page, au-dessus de la liste).
const alerteEnTete = (page: Page) => page.getByRole('alert').filter({ hasText: /^Émission refusée/ });
async function ouvrirEnTete(ligne: Locator, libellePiece: string) {
  const bouton = ligne.getByRole('button', { name: `En-tête de ${libellePiece}`, exact: true });
  await bouton.click();
  await expect(bouton).toHaveAttribute('aria-expanded', 'true');
  const panneau = ligne.page().getByRole('region', { name: 'En-tête de la facture', exact: true });
  await expect(panneau.getByRole('heading', { level: 2 })).toHaveText(`En-tête de ${libellePiece}`);
  return panneau;
}
// Dialogues de l'émission : chaque dialogue est relevé, puis accepté ou refusé selon la file des décisions ; sans décision, il
// est refusé (aucune émission silencieuse).
function dialogues(page: Page) {
  const releves: { type: string; message: string }[] = [];
  const decisions: ('accepter' | 'refuser')[] = [];
  page.on('dialog', async (dialogue: Dialog) => {
    releves.push({ type: dialogue.type(), message: dialogue.message() });
    if (decisions.shift() === 'accepter') await dialogue.accept();
    else await dialogue.dismiss();
  });
  return { releves, decisions };
}
// Clic sur « Émettre » d'une pièce que l'écran refuse : le refus s'affiche en tête de page, dans la vue, sans dialogue ni requête
// d'émission ; la pièce reste brouillon, sans numéro, avec son bouton « Émettre ».
async function emissionRefuseeParLEcran(page: Page, a: Api, ligne: Locator, piece: Piece, refus: string, releves: unknown[], requetes: Request[], quoi: string) {
  const dialoguesAvant = releves.length;
  const emissionsAvant = requetes.filter((r) => cheminDe(r).endsWith('/emettre')).length;
  await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
  const alerte = alerteEnTete(page);
  await expect(alerte, `${quoi} : refus en tête de page`).toHaveText(refus);
  await expect(alerte, `${quoi} : refus visible dans la vue`).toBeInViewport();
  await page.waitForLoadState('networkidle');
  expect(releves.length, `${quoi} : aucune boîte de confirmation`).toBe(dialoguesAvant);
  expect(requetes.filter((r) => cheminDe(r).endsWith('/emettre')).length, `${quoi} : aucune demande d’émission`).toBe(emissionsAvant);
  const relue = await pieceApi(a, piece.id);
  expect([relue.statut, relue.numero, relue.refusLivraison], `${quoi} : toujours brouillon, sans numéro, refus relu par l’API`).toEqual(['BROUILLON', null, refus]);
  await expect(ligne.getByRole('button', { name: 'Émettre', exact: true }), `${quoi} : bouton « Émettre » toujours offert`).toBeVisible();
}

test.describe('Refus de l’émission d’une facture de matériel au financeur sans site de livraison (CE-1055-1)', () => {
  // Une administratrice : brouillon B (articles) lié à une location active sans site : rappel sous l'origine ; « Émettre » affiche
  // le refus en tête de page, sans confirmation ni requête, la facture reste brouillon. Brouillon de natures mêlées sans catégorie :
  // pas de refus du lot (`refusLivraison` null), « Émettre » demande confirmation avec le rappel (refusée, rien ne part) ; la
  // catégorie M choisie dans l'en-tête, « Émettre » affiche le refus. Une facture S (prestations) liée à la même location s'émet
  // (« dans ce seul cas »). Le site posé sur la location depuis sa fiche, les deux brouillons s'émettent sans confirmation et
  // copient le site. Lectures écartées : une confirmation demandée avant le refus ; une requête d'émission partie malgré le refus ;
  // un refus recomposé par l'écran ; un refus étendu à la catégorie S ou aux natures mêlées sans catégorie ; un refus figé après
  // la pose du site ; une émission qui ne copierait pas le site.
  test('location active sans site : « Émettre » affiche le refus en tête de page, sans confirmation ni requête, brouillon resté brouillon (B déduite, puis M choisie dans l’en-tête) ; natures mêlées sans catégorie : confirmation avec le rappel ; S émise ; après la pose du site, l’émission passe et copie le site', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const d = await dossier(a, creerClient, `active ${suffixe}`);
    const location = await creerLocation(a, d, `Copieur CE1055 active ${suffixe}`);
    const motifB = `Vente du copieur CE1055 ${suffixe}`;
    const motifMelees = `Vente du copieur et mise en service CE1055 ${suffixe}`;
    const motifS = `Mise en service seule CE1055 ${suffixe}`;
    const fB = await brouillonApi(a, d.clientFinanceur, motifB, location.id, [ARTICLE(motifB)]);
    const fMelees = await brouillonApi(a, d.clientFinanceur, motifMelees, location.id, [ARTICLE(motifMelees), PRESTATION(motifMelees)]);
    const fS = await brouillonApi(a, d.clientFinanceur, motifS, location.id, [PRESTATION(motifS)]);
    expect([(await pieceApi(a, fB.id)).refusLivraison, (await pieceApi(a, fMelees.id)).refusLivraison, (await pieceApi(a, fS.id)).refusLivraison], 'refus lus par l’API').toEqual([REFUS_ACTIVE, null, null]);

    const page = await connexion('SA');
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    const { releves, decisions } = dialogues(page);
    const requetes: Request[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/')) requetes.push(r); });

    // 1. Brouillon B lié sans site : rappel, puis refus en tête de page au clic sur « Émettre ».
    await ouvrirFactures(page);
    let ligneB = await ligneDe(page, d.clientFinanceur.raisonSociale, motifB);
    await expect(sousOrigine(ligneB).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_SITE]);
    await emissionRefuseeParLEcran(page, a, ligneB, fB, REFUS_ACTIVE, releves, requetes, 'B déduite');

    // 2. Natures mêlées sans catégorie : pas de refus du lot ; confirmation avec le rappel, refusée : rien ne part.
    let ligneMelees = await ligneDe(page, d.clientFinanceur.raisonSociale, motifMelees);
    await expect(sousOrigine(ligneMelees).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_SITE]);
    decisions.push('refuser');
    await ligneMelees.getByRole('button', { name: 'Émettre', exact: true }).click();
    await expect.poll(() => releves.length).toBe(1);
    expect(releves[0]).toEqual({ type: 'confirm', message: `${SANS_SITE}\n\n${QUESTION_EMISSION}` });
    await page.waitForLoadState('networkidle');
    expect(requetes.filter((r) => cheminDe(r).endsWith('/emettre')), 'confirmation refusée : aucune demande d’émission').toEqual([]);
    expect((await pieceApi(a, fMelees.id)).statut).toBe('BROUILLON');

    // 3. Catégorie M choisie dans l'en-tête : « Émettre » affiche alors le refus, sans confirmation.
    const panneau = await ouvrirEnTete(ligneMelees, 'la facture');
    await panneau.getByRole('combobox', { name: 'Catégorie d’opération', exact: true }).selectOption('M');
    const reponseEnTete = page.waitForResponse((r) => cheminDe(r.request()) === `/api/factures/${fMelees.id}/brouillon` && r.request().method() === 'PATCH');
    await panneau.getByRole('button', { name: 'Enregistrer l’en-tête', exact: true }).click();
    const enTete = await reponseEnTete;
    expect(enTete.status(), await enTete.text()).toBe(200);
    expect(enTete.request().postDataJSON()).toEqual({ categorieOperation: 'M' });
    await expect(panneau.getByRole('status')).toContainText('En-tête enregistré.');
    await panneau.getByRole('button', { name: 'Fermer', exact: true }).click();
    ligneMelees = await ligneDe(page, d.clientFinanceur.raisonSociale, motifMelees);
    await emissionRefuseeParLEcran(page, a, ligneMelees, fMelees, REFUS_ACTIVE, releves, requetes, 'M choisie');

    // 4. Facture S liée à la même location : ni rappel ni refus, émise sans confirmation.
    const ligneS = await ligneDe(page, d.clientFinanceur.raisonSociale, motifS);
    await expect(sousOrigine(ligneS).filter({ hasText: DEBUT_RAPPELS })).toHaveCount(0);
    const reponseS = page.waitForResponse((r) => cheminDe(r.request()) === `/api/factures/${fS.id}/emettre` && r.request().method() === 'POST');
    await ligneS.getByRole('button', { name: 'Émettre', exact: true }).click();
    const emissionS = await reponseS;
    expect(emissionS.status(), await emissionS.text()).toBe(200);
    const emiseS = await emissionS.json() as Piece;
    await expect(page.getByText(`Facture ${emiseS.numero} émise et figée.`, { exact: true })).toBeVisible();
    await expect(alerteEnTete(page), 'le refus précédent est effacé').toHaveCount(0);
    expect(releves, 'aucune autre confirmation').toHaveLength(1);

    // 5. Le site de livraison posé sur la location, depuis sa fiche.
    await page.goto(`/contrats-recurrents/${location.id}`, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier la location financée' }) });
    await expect(edition).toBeVisible();
    const listeSite = edition.getByRole('combobox', { name: /^Site de livraison \(facultatif\)/ });
    await expect(listeSite).toBeEnabled();
    await listeSite.selectOption(d.site.id);
    await edition.getByRole('textbox', { name: 'Motif (obligatoire)', exact: true }).fill(`Site de livraison renseigné CE1055 ${suffixe}`);
    const reponseSite = page.waitForResponse((r) => cheminDe(r.request()) === `/api/contrats-recurrents/${location.id}` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer les modifications', exact: true }).click();
    const pose = await reponseSite;
    expect(pose.status(), await pose.text()).toBe(200);
    expect(pose.request().postDataJSON()).toMatchObject({ siteLivraisonId: d.site.id });
    expect((await a.lire<Location>(`/contrats-recurrents/${location.id}`)).siteLivraisonId, 'site relu par l’API').toBe(d.site.id);

    // 6. Retour aux factures : plus de rappel ni de refus ; les deux brouillons s'émettent sans confirmation et copient le site.
    await ouvrirFactures(page);
    for (const [quoi, piece, motif] of [['B déduite', fB, motifB], ['M choisie', fMelees, motifMelees]] as const) {
      const ligne = await ligneDe(page, d.clientFinanceur.raisonSociale, motif);
      await expect(sousOrigine(ligne).filter({ hasText: DEBUT_RAPPELS }), `${quoi} : plus de rappel`).toHaveCount(0);
      const reponse = page.waitForResponse((r) => cheminDe(r.request()) === `/api/factures/${piece.id}/emettre` && r.request().method() === 'POST');
      await ligne.getByRole('button', { name: 'Émettre', exact: true }).click();
      const emission = await reponse;
      expect(emission.status(), `${quoi} : ${await emission.text()}`).toBe(200);
      const emise = await emission.json() as Piece;
      await expect(page.getByText(`Facture ${emise.numero} émise et figée.`, { exact: true })).toBeVisible();
      expect(await pieceApi(a, piece.id), `${quoi} : émise, lieu copié du site`).toMatchObject({ statut: 'EMISE', lieuExecutionAdresse: '8 allée des Travaux', refusLivraison: null });
    }
    expect(releves, 'aucune confirmation après la pose du site').toHaveLength(1);
    ligneB = await ligneDe(page, d.clientFinanceur.raisonSociale, motifB);
    await expect(ligneB.getByRole('button', { name: 'Émettre', exact: true })).toHaveCount(0);
    expect(requetes.filter((r) => r.method() !== 'GET').map((r) => `${r.method()} ${cheminDe(r)}`), 'écritures de l’écran').toEqual([
      `PATCH /api/factures/${fMelees.id}/brouillon`, `POST /api/factures/${fS.id}/emettre`, `PATCH /api/contrats-recurrents/${location.id}`,
      `POST /api/factures/${fB.id}/emettre`, `POST /api/factures/${fMelees.id}/emettre`,
    ]);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });

  // Une assistante technique, sur une location clôturée sans site (son site ne se renseigne plus ; état hérité, posé en mode
  // réplica depuis le refus de la clôture sans site du 26-12-2026) : une facture S liée s'émet
  // (message de succès), puis « Émettre » sur le brouillon B affiche le refus propre à la location clôturée, à la place du message
  // de succès, sans confirmation ni requête. Lectures écartées : le texte de la location active (remède impossible) ; un refus
  // réservé à l'administration ; un message de succès laissé à côté du refus ; une confirmation demandée.
  test('assistante technique, location clôturée sans site (état hérité) : facture S émise, puis « Émettre » sur le brouillon B affiche le refus propre à la location clôturée à la place du succès, sans confirmation ni requête ; le brouillon reste brouillon', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const a = outilsApi(request, session.token);
    const suffixe = suffixeUnique();
    const d = await dossier(a, creerClient, `clôturée ${suffixe}`);
    const location = await creerLocation(a, d, `Traceur CE1055 clôturé ${suffixe}`);
    await clotureHeritee(location.id);
    expect(await a.lire<Location>(`/contrats-recurrents/${location.id}`), 'location clôturée sans site, relue par l’API').toMatchObject({ statut: 'TERMINE', siteLivraisonId: null });
    const assistante = await a.envoyer<{ id: string }>('post', '/users', { email: `ce1055.at.${suffixe}@iris.test`, name: `Assistante CE1055 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
    // Brouillons de l'assistante (créés avec son jeton : ceux de l'administration ne sont pas dans sa liste).
    const aAt = outilsApi(request, jetonPour(assistante.id));
    const motifB = `Vente du traceur CE1055 ${suffixe}`;
    const motifS = `Reprise du paramétrage CE1055 ${suffixe}`;
    const fB = await brouillonApi(aAt, d.clientFinanceur, motifB, location.id, [ARTICLE(motifB)]);
    const fS = await brouillonApi(aAt, d.clientFinanceur, motifS, location.id, [PRESTATION(motifS)]);

    const page = await connexion(assistante);
    const erreursPage: string[] = [];
    page.on('pageerror', (erreur) => erreursPage.push(erreur.message));
    const { releves } = dialogues(page);
    const requetes: Request[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/')) requetes.push(r); });

    await ouvrirFactures(page);
    const ligneS = await ligneDe(page, d.clientFinanceur.raisonSociale, motifS);
    const reponseS = page.waitForResponse((r) => cheminDe(r.request()) === `/api/factures/${fS.id}/emettre` && r.request().method() === 'POST');
    await ligneS.getByRole('button', { name: 'Émettre', exact: true }).click();
    const emissionS = await reponseS;
    expect(emissionS.status(), await emissionS.text()).toBe(200);
    const succes = page.getByText(`Facture ${(await emissionS.json() as Piece).numero} émise et figée.`, { exact: true });
    await expect(succes).toBeVisible();

    const ligneB = await ligneDe(page, d.clientFinanceur.raisonSociale, motifB);
    await expect(sousOrigine(ligneB).filter({ hasText: DEBUT_RAPPELS })).toHaveText([SANS_SITE_CLOTUREE]);
    await emissionRefuseeParLEcran(page, aAt, ligneB, fB, REFUS_CLOTUREE, releves, requetes, 'location clôturée');
    await expect(succes, 'le message de succès est remplacé par le refus').toHaveCount(0);
    expect(releves, 'aucune confirmation').toEqual([]);
    expect(requetes.filter((r) => r.method() !== 'GET').map((r) => `${r.method()} ${cheminDe(r)}`), 'écritures de l’écran').toEqual([`POST /api/factures/${fS.id}/emettre`]);
    expect(erreursPage, 'aucune erreur de la page').toEqual([]);
  });
});

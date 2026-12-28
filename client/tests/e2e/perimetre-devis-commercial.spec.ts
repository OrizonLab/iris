import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

// Lot « périmètre des devis d'un commercial » (issue #1080 ; cadrage, commentaires 8136310110 et 8136515198). Réponse de Nelson
// du 28-12-2026 (00:42:10 UTC) à « Un commercial peut-il modifier ou signer le devis d'un collègue ? » : « Non, ses devis et
// ceux sans commercial ». Cadrage, point 6 (choix par défaut, à confirmer) : « pour un compte commercial, les actions refusées
// ne s'affichent pas sur le devis d'un autre commercial (Envoyer, Modifier, Faire signer le client, Créer une révision, Marquer
// envoyé, Repasser en brouillon, Refuser, Attendre l'acompte, Ouvrir le chantier) ; PDF, Historique et Dupliquer restent. Une
// mention « Devis d'un autre commercial : lecture seule. » s'affiche à leur place » ; critère observable 5 : « L'écran n'offre à
// A, sur le devis de B, que PDF, Historique et Dupliquer. » Les refus de l'API sont prouvés par
// server/tests/perimetre-devis-commercial.test.mjs. Le parcours ne change aucun réglage global (la préparation commune,
// fixtures.ts, désactive déjà le réglage « commercial obligatoire pour signer un devis » : les devis sans commercial s'y signent)
// et ne dépend d'aucune donnée d'un autre fichier : ses commerciaux, son client et ses devis sont créés ici.

// Texte de l'écran, recopié du cadrage : un texte changé doit faire échouer le parcours.
const MENTION = 'Devis d’un autre commercial : lecture seule.';

type Compte = { id: string; name: string };
type DevisLu = { id: string; numero: string; version: number; objet: string; statut: string; commercialId: string | null };
type Etat = 'brouillon' | 'envoyé' | 'signé' | 'signé, acompte exigé';

// Actions de chaque état pour un compte commercial sur son devis ou un devis sans commercial (écran Devis : un commercial ne
// gère ni les interventions, ni les contrats, ni les abonnements, ni l'acompte, ni l'annulation). Comparées sans l'ordre.
const ACTIONS: Record<Etat, string[]> = {
  brouillon: ['PDF', 'Envoyer', 'Modifier', 'Faire signer le client', 'Dupliquer', 'Historique des statuts', 'Marquer envoyé'],
  envoyé: ['PDF', 'Envoyer', 'Modifier', 'Faire signer le client', 'Dupliquer', 'Historique des statuts', 'Repasser en brouillon', 'Refuser'],
  signé: ['PDF', 'Envoyer', 'Créer une révision', 'Dupliquer', 'Historique des statuts', 'Ouvrir le chantier'],
  'signé, acompte exigé': ['PDF', 'Envoyer', 'Créer une révision', 'Dupliquer', 'Historique des statuts', 'Attendre l’acompte'],
};
const LECTURE_SEULE = ['PDF', 'Dupliquer', 'Historique des statuts'];
const trier = (liste: string[]) => [...liste].map((t) => t.trim()).sort((a, b) => a.localeCompare(b, 'fr'));

async function appel<T>(request: APIRequestContext, token: string, methode: 'get' | 'post' | 'put', chemin: string, data?: unknown): Promise<T> {
  const reponse = await request[methode](`${api}${chemin}`, { headers: auth(token), ...(data === undefined ? {} : { data }) });
  expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
  return await reponse.json() as T;
}
// Ligne de l'historique des devis, désignée par son numéro et sa version (même procédé que commercial-devis.spec.ts).
const ligneDevis = (page: Page, devis: { numero: string; version: number }): Locator => page.getByRole('listitem').filter({ hasText: `${devis.numero} — ` }).filter({ hasText: `v${devis.version} · ` });
const actions = async (ligne: Locator) => trier(await ligne.getByRole('button').allInnerTexts());

test('périmètre des devis d’un commercial : sur le devis d’un autre commercial, l’écran ne lui offre que PDF, Historique des statuts et Dupliquer, avec la mention « Devis d’un autre commercial : lecture seule. » ; sur son devis et sur un devis sans commercial, les actions habituelles ; il lit l’historique, télécharge le PDF et duplique le devis de l’autre, dont le duplicata est le sien', async ({ request, session, creerClient, connexion }) => {
  test.slow();
  const s = `${Date.now()}`;
  const creerCommercial = (cle: string, nom: string) => appel<Compte>(request, session.token, 'post', '/users', { email: `e2e.perimetre.devis.${cle}.${s}@iris.test`, name: `${nom} ${s}`, role: 'COMMERCIAL' });
  const commercialA = await creerCommercial('a', 'E2E Commerciale Périmètre');
  const commercialB = await creerCommercial('b', 'E2E Commercial Collègue');
  const client = await creerClient('périmètre des devis');
  // Devis préparés par l'accès de secours (super administrateur, qui choisit tout commercial actif), dans l'état voulu.
  const preparer = async (commercial: Compte | null, etat: Etat, libelle: string): Promise<DevisLu> => {
    const acompte = etat === 'signé, acompte exigé';
    const d = await appel<DevisLu>(request, session.token, 'post', '/devis', {
      clientId: client.id, objet: `E2E Périmètre ${libelle} ${etat} ${s}`, acompteExige: acompte, ...(acompte ? { tauxAcompte: 30 } : {}),
      lignes: [{ designation: 'Mise en service', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 90, tauxTva: 20 }], ...(commercial ? { commercialId: commercial.id } : {}),
    });
    if (etat === 'envoyé') await appel(request, session.token, 'put', `/devis/${d.id}/statut`, { statut: 'ENVOYE' });
    if (etat.startsWith('signé')) await appel(request, session.token, 'post', `/devis/${d.id}/signature`, { signataire: 'Client E2E', confirme: true });
    return d;
  };
  const etats: Etat[] = ['brouillon', 'envoyé', 'signé', 'signé, acompte exigé'];
  const deB: Record<Etat, DevisLu> = {} as Record<Etat, DevisLu>;
  const deA: Record<Etat, DevisLu> = {} as Record<Etat, DevisLu>;
  const sans: Record<Etat, DevisLu> = {} as Record<Etat, DevisLu>;
  for (const etat of etats) {
    deB[etat] = await preparer(commercialB, etat, 'de B');
    deA[etat] = await preparer(commercialA, etat, 'de A');
    sans[etat] = await preparer(null, etat, 'sans commercial');
  }

  const page = await connexion(commercialA);
  await page.goto('/devis', { waitUntil: 'networkidle' });

  // 1. Devis du commercial B : PDF, Historique des statuts et Dupliquer seulement, et la mention, dans chaque état.
  for (const etat of etats) {
    const ligne = ligneDevis(page, deB[etat]);
    await expect(ligne.getByTestId('commercial-devis')).toHaveText(`Commercial : ${commercialB.name}`);
    await expect(ligne.getByText(MENTION, { exact: true }), `devis ${etat} de B : mention`).toBeVisible();
    expect(await actions(ligne), `devis ${etat} de B : lecture seule`).toEqual(trier(LECTURE_SEULE));
  }

  // 2. Son devis et un devis sans commercial : les actions habituelles de chaque état, sans la mention.
  for (const [quoi, liste] of [['de A', deA], ['sans commercial', sans]] as const) {
    for (const etat of etats) {
      const ligne = ligneDevis(page, liste[etat]);
      await expect(ligne.getByRole('button', { name: 'Dupliquer' })).toBeVisible();
      await expect(ligne.getByText(MENTION, { exact: true }), `devis ${etat} ${quoi} : pas de mention`).toHaveCount(0);
      expect(await actions(ligne), `devis ${etat} ${quoi} : actions habituelles`).toEqual(trier(ACTIONS[etat]));
    }
  }

  // 3. Lecture du devis de B : son historique des statuts (Brouillon → Envoyé) et son PDF.
  const ligneEnvoyeB = ligneDevis(page, deB.envoyé);
  const nomHistorique = `Historique des statuts du devis ${deB.envoyé.numero} version 1`;
  await ligneEnvoyeB.getByRole('button', { name: nomHistorique, exact: true }).click();
  const historique = page.getByRole('region', { name: nomHistorique, exact: true });
  await expect(historique.getByRole('listitem')).toHaveCount(1);
  await expect(historique.getByRole('listitem').first()).toContainText('Brouillon → Envoyé');
  await historique.getByRole('button', { name: 'Fermer', exact: true }).click();
  const telechargement = page.waitForEvent('download');
  await ligneDevis(page, deB.brouillon).getByRole('button', { name: `PDF du devis ${deB.brouillon.numero} version 1`, exact: true }).click();
  expect((await telechargement).suggestedFilename()).toBe(`${deB.brouillon.numero}-v1.pdf`);

  // 4. Duplication du devis de B : le duplicata, nouvelle affaire, la nomme commerciale et lui offre les actions d'un brouillon.
  const reponse = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/devis/${deB.brouillon.id}/duplication`);
  await ligneDevis(page, deB.brouillon).getByRole('button', { name: 'Dupliquer', exact: true }).click();
  const duplication = await reponse;
  expect(duplication.status(), await duplication.text()).toBe(201);
  const duplicata = await duplication.json() as DevisLu;
  expect(duplicata.commercialId).toBe(commercialA.id);
  const ligneDuplicata = ligneDevis(page, duplicata);
  await expect(ligneDuplicata.getByTestId('commercial-devis')).toHaveText(`Commercial : ${commercialA.name}`);
  await expect(ligneDuplicata.getByText(MENTION, { exact: true })).toHaveCount(0);
  expect(await actions(ligneDuplicata), 'duplicata : actions d’un brouillon').toEqual(trier(ACTIONS.brouillon));
  // Le devis de B reste en lecture seule après la duplication.
  expect(await actions(ligneDevis(page, deB.brouillon))).toEqual(trier(LECTURE_SEULE));

  // 5. Une action de son devis, depuis l'écran : « Marquer envoyé » ; puis les actions d'un devis envoyé.
  const ligneA = ligneDevis(page, deA.brouillon);
  const statut = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/devis/${deA.brouillon.id}/statut`);
  await ligneA.getByRole('button', { name: 'Marquer envoyé', exact: true }).click();
  expect((await statut).status()).toBe(200);
  await expect(ligneA).toContainText('v1 · Envoyé');
  await expect.poll(() => actions(ligneA)).toEqual(trier(ACTIONS.envoyé));
});

// Cadrage, point 6, à la largeur d'un téléphone : la mention et les trois actions restantes du devis d'un autre commercial tiennent
// dans l'écran, sans défilement horizontal.
test('périmètre des devis d’un commercial, à 375 px : sur le devis d’un autre commercial, la mention et les actions PDF, Historique des statuts et Dupliquer tiennent dans la largeur de l’écran', async ({ request, session, creerClient, connexion }) => {
  const s = `${Date.now()}`;
  const creerCommercial = (cle: string, nom: string) => appel<Compte>(request, session.token, 'post', '/users', { email: `e2e.perimetre.mobile.${cle}.${s}@iris.test`, name: `${nom} ${s}`, role: 'COMMERCIAL' });
  const commercialA = await creerCommercial('a', 'E2E Commerciale mobile');
  const commercialB = await creerCommercial('b', 'E2E Commercial mobile collègue');
  const client = await creerClient('périmètre des devis mobile');
  const devisB = await appel<DevisLu>(request, session.token, 'post', '/devis', {
    clientId: client.id, objet: `E2E Périmètre mobile ${s}`, acompteExige: false, commercialId: commercialB.id,
    lignes: [{ designation: 'Mise en service', nature: 'MAIN_OEUVRE', quantite: 1, prixUnitaireHt: 90, tauxTva: 20 }],
  });
  const page = await connexion(commercialA, { viewport: { width: 375, height: 800 } });
  await page.goto('/devis', { waitUntil: 'networkidle' });
  const ligne = ligneDevis(page, devisB);
  const mention = ligne.getByText(MENTION, { exact: true });
  await mention.scrollIntoViewIfNeeded();
  await expect(mention).toBeVisible();
  expect(await actions(ligne)).toEqual(trier(LECTURE_SEULE));
  for (const element of [mention, ...await ligne.getByRole('button').all()]) {
    const boite = await element.boundingBox();
    expect(boite, 'élément affiché').not.toBeNull();
    expect(boite!.x).toBeGreaterThanOrEqual(0);
    expect(boite!.x + boite!.width).toBeLessThanOrEqual(375);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

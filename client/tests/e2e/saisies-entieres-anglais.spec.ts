import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Devis et catalogue : saisies entières et calculs prévisionnels » (#659 ; cadrage du 30-11-2026, point 1 et « Tests »,
// amendements N1, N2, N3 et N9 du contrôle de cohérence de mode 1 ; règle 2 de la méthode, montants, classés C). Deux champs
// entiers restaient en `type="number"`, qu'un navigateur réglé en anglais lit autrement : « 1,5 » y devient 15, un entier valide,
// enregistré sans refus :
//  - la durée indicative d'une prestation du catalogue (Catalogue > Prestations), recopiée en minutes prévues des lignes de devis,
//    donc dans les heures vendues du chantier ;
//  - le temps minimum facturé (Administration > Marges & Commissions > Devis au temps passé), qui fixe la facture au temps passé ;
//    « 15 » est un multiple de 15 que le serveur admet.
// Ils deviennent des champs texte à chiffres seuls (`inputMode="numeric"`, motif entier, titre en français) ; la borne reste au
// serveur, dont le refus s'affiche. Choix par défaut du cadrage, à confirmer : chiffres seuls, sans signe ni séparateur.
//
// Chromium en anglais, comme saisies-decimales-anglais.spec.ts (#658), devis-saisie-anglais.spec.ts (#571) et
// saisie-montants-anglais.spec.ts (#564) : sous Linux, la langue qui lit un champ `type="number"` est celle de LANG/LANGUAGE du
// processus du navigateur ; `--lang=en-US` et la locale `en-US` du contexte sont posés en plus. Le témoin `navigateurAnglais`
// prouve, dans chaque test, qu'un champ `type="number"` de ce navigateur fausse bien « 1,5 » : sans lui, un poste réglé en
// français ferait passer ces tests même avec les anciens champs. La saisie se fait touche à touche (`pressSequentially`), comme
// au clavier. Les écrans d'Iris écrivent leurs montants, dates et durées en français quelle que soit la locale (formats.ts).
test.use({ locale: 'en-US', launchOptions: { args: ['--lang=en-US'], env: { ...process.env, LANG: 'en_US.UTF-8', LANGUAGE: 'en_US' } } });

// Témoin : dans ce navigateur, un champ `type="number"` ne garde pas « 1,5 » tel quel (Chromium en anglais y lit 15).
async function navigateurAnglais(page: Page) {
  const id = await page.evaluate(() => {
    const champ = document.createElement('input');
    champ.type = 'number';
    champ.id = 'temoin-langue-saisies-entieres';
    document.body.appendChild(champ);
    return champ.id;
  });
  const temoin = page.locator(`#${id}`);
  await temoin.pressSequentially('1,5');
  const valeur = await temoin.inputValue();
  await temoin.evaluate((element) => element.remove());
  expect(valeur, 'témoin : un champ number de ce navigateur fausse « 1,5 » (Chromium en anglais)').not.toBe('1.5');
  expect(valeur, 'témoin : un champ number de ce navigateur fausse « 1,5 » (Chromium en anglais)').not.toBe('1,5');
}

// Saisie au clavier dans un champ vidé : le champ garde exactement ce qui est tapé (un champ number en anglais y lirait 15).
async function saisir(champ: Locator, valeur: string) {
  await champ.fill('');
  await champ.pressSequentially(valeur, { delay: 10 });
  await expect(champ).toHaveValue(valeur);
}

const validite = (champ: Locator) => champ.evaluate((element) => {
  const { valid, patternMismatch, valueMissing } = (element as HTMLInputElement).validity;
  return { valid, patternMismatch, valueMissing };
});
const ADMIS = { valid: true, patternMismatch: false, valueMissing: false };
const HORS_MOTIF = { valid: false, patternMismatch: true, valueMissing: false };

// Champ entier du lot : texte, clavier numérique, motif présent, titre exact, jamais obligatoire.
async function champEntier(champ: Locator, titre: string) {
  await expect(champ).toHaveAttribute('type', 'text');
  await expect(champ).toHaveAttribute('inputmode', 'numeric');
  await expect(champ).toHaveAttribute('pattern', /.+/);
  await expect(champ).toHaveAttribute('title', titre);
  await expect(champ).not.toHaveAttribute('required', /.*/);
}

const entete = (token: string) => ({ Authorization: `Bearer ${token}` });
async function envoyer(request: APIRequestContext, token: string, methode: 'post' | 'put', chemin: string, data: object) {
  const reponse = await request[methode](`${api}${chemin}`, { headers: entete(token), data });
  expect(reponse.ok(), `${chemin} : ${await reponse.text()}`).toBeTruthy();
  return reponse.json();
}
async function lire<T>(request: APIRequestContext, token: string, chemin: string): Promise<T> {
  const reponse = await request.get(`${api}${chemin}`, { headers: entete(token) });
  expect(reponse.ok(), `${chemin} : ${await reponse.text()}`).toBeTruthy();
  return reponse.json() as Promise<T>;
}

// Requêtes d'écriture émises par la page vers un chemin de l'API (refus du navigateur : aucune ne part).
function suivreEnvois(page: Page, motif: RegExp) {
  const envois: string[] = [];
  page.on('request', (requete) => {
    const chemin = new URL(requete.url()).pathname;
    if (['POST', 'PUT', 'PATCH'].includes(requete.method()) && motif.test(chemin)) envois.push(`${requete.method()} ${chemin}`);
  });
  return envois;
}

// Le formulaire qui porte le champ, sans contrôle du navigateur : la saisie part telle quelle, comme d'un écran dont le motif
// serait absent ou contourné. Le refus vient alors du serveur, et l'écran l'affiche.
const sansControleDuNavigateur = (champ: Locator) => champ.evaluate((element) => { (element as HTMLInputElement).form!.noValidate = true; });

const REFUS_DUREE = 'Durée indicative : nombre entier de minutes, positif ou nul.';
const REFUS_MINIMUM = 'Le temps minimum facturé est un nombre de minutes multiple de 15, de 15 minutes à 8 heures (480 minutes), ou vide pour revenir à une heure.';

type PrestationLue = { id: string; reference: string; nom: string; prixVenteHt: number; dureeIndicativeMin: number | null };

// Cadrage, point 1 et « Tests » : « 1,5 » refusé, « 15 » admis, rien d'enregistré sur refus ; message du serveur affiché (N1).
// Lectures écartées : « 1,5 » enregistré 15 minutes (champ number en anglais, code d'avant le lot), 1 minute (lecture arrêtée à
// la virgule) ou 1,5 minute (tronquée à 1 par la colonne entière) ; « 15 » enregistré 150 ou 1,5 ; « 30 » enregistré 3. En aval,
// 2 unités de la prestation à 15 minutes font 0,5 h prévues (et non 5 h pour 150 minutes, ni 0,05 h pour 1,5 minute), et 2 unités
// à 30 minutes 1 h.
test('Catalogue > Prestations, Chromium en anglais : durée indicative « 1,5 », « 1.5 », « 12,0 », « -1 » et « 1e3 » refusées par le navigateur sans envoi, « 1,5 » refusée par le serveur avec son message, rien d’enregistré ; « 15 » et « 30 » enregistrées 15 et 30 minutes, 0,5 h et 1 h prévues pour 2 unités au devis', async ({ page, request, session, allerSurPageAdmin, creerClient }) => {
  const suffixe = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const envois = suivreEnvois(page, /^\/api\/catalogue\/prestations$/);
  const prestations = () => lire<PrestationLue[]>(request, session.token, '/catalogue/prestations');
  await allerSurPageAdmin('/catalogue');
  await navigateurAnglais(page);
  await expect(page.getByRole('button', { name: 'Prestations', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const reference = page.getByLabel('Référence *', { exact: true });
  const designation = page.getByLabel('Désignation *', { exact: true });
  const prix = page.getByLabel('Prix de vente HT (€)', { exact: true });
  const duree = page.getByLabel('Durée indicative (min)', { exact: true });
  const creer = page.getByRole('button', { name: 'Créer la fiche' });

  // Refus du navigateur (motif à chiffres seuls) : le champ garde la saisie, aucune création n'est envoyée. Sur le code d'avant le
  // lot (`type="number"`), le test échoue ici, sur la saisie lue (« 15 » pour « 1,5 »), et non faute de trouver le champ.
  const refusee = `E2E-659-REF-${suffixe}`;
  await reference.fill(refusee);
  await designation.fill(`Durée refusée 659 E2E ${suffixe}`);
  await saisir(prix, '80');
  for (const saisie of ['1,5', '1.5', '12,0', '-1', '1e3']) {
    await saisir(duree, saisie);
    expect(await validite(duree), `« ${saisie} »`).toEqual(HORS_MOTIF);
    await creer.click();
    await expect(duree).toHaveValue(saisie);
  }
  expect(envois, 'aucune création envoyée pour une durée hors motif').toEqual([]);
  // Champ texte à clavier numérique (N3 : `inputMode` passé à `champ()`), motif et titre en français, facultatif.
  await champEntier(duree, 'Nombre entier de minutes, positif ou nul');

  // Refus du serveur, contrôle du navigateur levé : « 1,5 » part tel quel, le serveur refuse (400) et l'écran affiche son message.
  await saisir(duree, '1,5');
  await sansControleDuNavigateur(duree);
  const refus = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/catalogue/prestations');
  await creer.click();
  const reponseRefus = await refus;
  expect(reponseRefus.status()).toBe(400);
  expect(reponseRefus.request().postDataJSON()).toMatchObject({ reference: refusee, dureeIndicativeMin: '1,5' });
  expect(await reponseRefus.json()).toEqual({ error: REFUS_DUREE });
  await expect(page.getByText(REFUS_DUREE, { exact: true })).toBeVisible();
  await expect(duree).toHaveValue('1,5');
  expect((await prestations()).filter((f) => f.reference === refusee), 'rien d’enregistré').toEqual([]);
  // Le contrôle du navigateur revient avec la page.
  await page.reload({ waitUntil: 'networkidle' });
  await navigateurAnglais(page);

  // Admises : « 15 » et « 30 », chiffres seuls, enregistrées en minutes exactes.
  const fiches: Record<string, PrestationLue> = {};
  for (const [saisie, minutes] of [['15', 15], ['30', 30]] as const) {
    const ref = `E2E-659-DUREE-${saisie}-${suffixe}`;
    await reference.fill(ref);
    await designation.fill(`Réglage ${saisie} min 659 E2E ${suffixe}`);
    await saisir(prix, '80');
    await saisir(duree, saisie);
    expect(await validite(duree), `« ${saisie} »`).toEqual(ADMIS);
    const creation = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/catalogue/prestations');
    await creer.click();
    const reponse = await creation;
    expect(reponse.status(), await reponse.text()).toBe(201);
    expect(reponse.request().postDataJSON()).toMatchObject({ reference: ref, dureeIndicativeMin: saisie });
    const [fiche] = (await prestations()).filter((f) => f.reference === ref);
    expect(fiche.dureeIndicativeMin, `« ${saisie} »`).toBe(minutes);
    fiches[saisie] = fiche;
    await expect(page.getByRole('row').filter({ hasText: ref })).toHaveCount(1);
  }
  expect(envois).toEqual(['POST /api/catalogue/prestations', 'POST /api/catalogue/prestations', 'POST /api/catalogue/prestations']);

  // En aval (motif du lot) : la durée devient les minutes prévues des lignes de devis, donc les heures vendues.
  const client = await creerClient(`Durée 659 ${suffixe}`);
  for (const [saisie, heures] of [['15', 0.5], ['30', 1]] as const) {
    const fiche = fiches[saisie];
    const devis = await envoyer(request, session.token, 'post', '/devis', { clientId: client.id, objet: `TEST Durée ${saisie} min 659 ${suffixe}`, lignes: [
      { designation: fiche.nom, nature: 'MAIN_OEUVRE', quantite: 2, prixUnitaireHt: fiche.prixVenteHt, tauxTva: 20, catalogueFamille: 'prestations', catalogueId: fiche.id },
    ] }) as { heuresPrevues: number; lignes: { minutesPrevuesUnite: number | null }[] };
    expect([devis.lignes[0].minutesPrevuesUnite, devis.heuresPrevues], `2 × ${saisie} min`).toEqual([Number(saisie), heures]);
  }
});

// Cadrage, point 1 et « Tests » : « 1,5 » refusé, « 15 » admis, rien d'enregistré sur refus ; le refus du serveur (message de
// lireReglageTempsMinimum, déjà explicite) s'affiche ; vide revient à une heure (N2 : sans `required`). Lectures écartées :
// « 1,5 » enregistré 15 minutes (champ number en anglais, code d'avant le lot, sans refus : multiple de 15 admis) ; « 3,0 »
// enregistré 30 ; « 20 » bloqué par le navigateur sans le message du serveur (borne recopiée dans le motif) ; « 15 » ou « 30 »
// enregistrés autrement ; un refus journalisé ; vide refusé par le navigateur.
test('Administration > Marges & Commissions, Chromium en anglais : temps minimum « 1,5 », « 3,0 », « 1.5 », « -15 » et « 1e2 » refusés par le navigateur sans envoi ; « 20 » et « 1,5 » refusés par le serveur avec son message ; rien d’enregistré ni journalisé ; « 15 », « 30 » et vide enregistrés 15, 30 et 60 minutes', async ({ page, request, session, allerSurPageAdmin }) => {
  const parametres = () => lire<{ pasTempsPasseMinutes: number | null; tempsMinimumMinutes: number }>(request, session.token, '/parametres');
  const journal = async () => (await lire<{ entrees: { avant: Record<string, unknown> | null; apres: Record<string, unknown> | null }[] }>(request, session.token, '/journal-administration?type=PARAMETRES')).entrees;
  const avant = await parametres();
  const envois = suivreEnvois(page, /^\/api\/parametres$/);
  try {
    // Réglages connus : pas de 30 minutes, minimum de 90 minutes (distinct de chaque saisie, une écriture se verrait).
    await envoyer(request, session.token, 'put', '/parametres', { pasTempsPasseMinutes: 30, tempsMinimumMinutes: 90 });
    await allerSurPageAdmin('/admin');
    await navigateurAnglais(page);
    await page.getByRole('button', { name: 'Marges & Commissions' }).click();
    const section = page.getByRole('region', { name: 'Devis au temps passé' });
    // Champ repéré par son libellé, et non par son rôle : sur le code d'avant le lot (`type="number"`), le test échoue sur la saisie
    // lue (« 15 » pour « 1,5 »), et non faute de trouver le champ ; son rôle est vérifié plus bas.
    const champ = section.getByLabel('Temps minimum facturé (minutes)', { exact: true });
    const enregistrer = section.getByRole('button', { name: 'Enregistrer les réglages' });
    await expect(champ).toHaveValue('90');
    const journalAvant = await journal();

    // Refus du navigateur : rien n'est envoyé, le réglage et le journal restent tels quels.
    for (const saisie of ['1,5', '3,0', '1.5', '-15', '1e2']) {
      await saisir(champ, saisie);
      expect(await validite(champ), `« ${saisie} »`).toEqual(HORS_MOTIF);
      await enregistrer.click();
      await expect(champ).toHaveValue(saisie);
    }
    expect(envois, 'aucun enregistrement envoyé pour un minimum hors motif').toEqual([]);
    expect((await parametres()).tempsMinimumMinutes).toBe(90);
    // Champ texte (rôle textbox) à clavier numérique, motif et titre (N9) en français, facultatif (N2 : vide pour 60).
    await expect(section.getByRole('textbox', { name: 'Temps minimum facturé (minutes)' })).toHaveCount(1);
    await champEntier(champ, 'Multiple de 15 minutes, de 15 à 480, ou vide pour 60');

    // Refus du serveur : « 20 » passe le motif (chiffres seuls) ; « 1,5 », contrôle du navigateur levé, part tel quel. Le serveur
    // refuse (400), l'écran affiche son message, rien n'est enregistré ni journalisé.
    for (const [saisie, sansControle] of [['20', false], ['1,5', true]] as const) {
      await saisir(champ, saisie);
      if (sansControle) await sansControleDuNavigateur(champ);
      else expect(await validite(champ), `« ${saisie} »`).toEqual(ADMIS);
      const envoi = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
      await enregistrer.click();
      const reponse = await envoi;
      expect(reponse.status(), `« ${saisie} »`).toBe(400);
      expect(reponse.request().postDataJSON()).toEqual({ pasTempsPasseMinutes: '30', tempsMinimumMinutes: saisie });
      expect(await reponse.json()).toEqual({ error: REFUS_MINIMUM });
      await expect(section.getByRole('alert')).toHaveText(REFUS_MINIMUM);
      await expect(champ).toHaveValue(saisie);
      expect((await parametres()).tempsMinimumMinutes, `« ${saisie} » : rien d’enregistré`).toBe(90);
    }
    expect(await journal(), 'aucune entrée au journal pour un refus').toEqual(journalAvant);
    await page.reload({ waitUntil: 'networkidle' });
    await navigateurAnglais(page);
    await page.getByRole('button', { name: 'Marges & Commissions' }).click();
    await expect(champ).toHaveValue('90');

    // Admis : « 15 », « 30 », puis vide (une heure) ; chacun enregistré et journalisé, avant et après.
    let precedent = 90;
    for (const [saisie, minutes, message] of [
      ['15', 15, 'Réglages du temps passé enregistrés : minimum de 15 min, puis tranches de 30 minutes.'],
      ['30', 30, 'Réglages du temps passé enregistrés : minimum de 30 min, puis tranches de 30 minutes.'],
      ['', 60, 'Réglages du temps passé enregistrés : minimum de 1 h, puis tranches de 30 minutes.'],
    ] as const) {
      if (saisie) await saisir(champ, saisie);
      else await champ.fill('');
      expect(await validite(champ), `« ${saisie} »`).toEqual(ADMIS);
      const envoi = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres');
      await enregistrer.click();
      const reponse = await envoi;
      expect(reponse.status(), await reponse.text()).toBe(200);
      expect(reponse.request().postDataJSON()).toEqual({ pasTempsPasseMinutes: '30', tempsMinimumMinutes: saisie });
      await expect(section.getByRole('status')).toHaveText(message);
      expect((await parametres()).tempsMinimumMinutes, `« ${saisie} »`).toBe(minutes);
      const [entree] = await journal();
      expect([entree.avant, entree.apres], `« ${saisie} » : journalisé`).toEqual([{ tempsMinimumMinutes: precedent }, { tempsMinimumMinutes: minutes }]);
      await expect(champ).toHaveValue(String(minutes));
      precedent = minutes;
    }
  } finally {
    await request.put(`${api}/parametres`, { headers: entete(session.token), data: { pasTempsPasseMinutes: avant.pasTempsPasseMinutes ?? '', tempsMinimumMinutes: avant.tempsMinimumMinutes } });
  }
});

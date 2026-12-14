import type { APIRequestContext, Page, Request } from '@playwright/test';
import { test, expect, dateDuJour, sirenAuHasard } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

// Lot 6a-2 bis (décisions de Nelson du 23-10-2026) : un devis ne se signe et une facture ne s'émet que pour un client
// identifié. Lot FE-1c (cadrage FE-1, version 2 du 05-12-2026, section FE-1c ; contrat commun du lot, « Écrans ») : une liste
// « Type de client » remplace la case « pas de SIRET ». Un client de tout type sauf « Particulier » porte une raison sociale,
// une adresse de facturation et un SIREN ; un particulier, son nom complet et son adresse (Q1 sans réponse : la règle
// actuelle, réponse C, est gardée). « Particulier » vide et retire le SIREN, le SIRET et l'adresse électronique de
// facturation ; « Nom complet » remplace « Raison sociale ». Les autres types montrent SIREN, SIRET, TVA et « Adresse
// électronique de facturation », avec une aide qui dit que c'est un identifiant qui commence par le SIREN, et non un
// courriel. Le formulaire de site propose la liste des pays, « France » présélectionnée, et envoie le code seul (codePays),
// jamais `pays`. Le type est en clair dans la liste et sur la fiche ; aucun code brut n'est affiché.
// Lot FE-2c-1b (« Qf-4: A » et « QB-1: B » de Nelson du 13-12-2026 ; cadrage FE-2c-1b v2, périmètre 3, MC-21, choix par défaut,
// à confirmer) : la facture hors affaire d'un particulier ne s'émet qu'avec sa date de la prestation : refus 409 au message
// exact, sans numéro. Lot FE-2c-2 (cadrage FE-2c-2 v2, critère 1 ; l'écart d'écran de MC-19 est levé) : la date se saisit à
// l'écran, en JJ-MM-AAAA, dans le panneau « En-tête de la facture » de la ligne du brouillon, qui ne s'ouvre pas de lui-même
// après le refus (MC-28) ; enregistrée, l'émission passe, sans recharger la page ni passer par l'API.
const AIDE_DATE_PRESTATION = 'Pour des travaux sur plusieurs jours, la date de la dernière intervention. Obligatoire pour émettre la facture d’un client particulier.';
// Lot FE-2d-2 (cadrage FE-2d-2 v2, § 2.1 et § 2.3 (4), critère « E2E » : « aide du SIREN selon le type, champ TVA retiré pour un
// particulier ») : réponse Q1 A de Nelson du 13-12-2026, le SIREN est exigé d'un client « B2B France » ou « Entité publique »,
// interdit à un « Particulier », facultatif pour les autres types ; réponse Q4 A, point 4, un particulier n'a pas de TVA :
// choisir « Particulier » vide et retire aussi le champ TVA. Aides du type et du SIREN, textes de IdentiteClient.tsx.
const AIDE_TYPE_PARTICULIER = 'Un particulier n’a ni SIREN, ni SIRET, ni TVA intracommunautaire, ni adresse électronique de facturation.';
const AIDE_TYPE_SIREN_EXIGE = 'Le SIREN est exigé pour signer un devis ou émettre une facture.';
const AIDE_TYPE_SIREN_FACULTATIF = 'Le SIREN est facultatif pour ce type de client.';
const AIDE_SIREN_EXIGE = '9 chiffres, exigé pour signer un devis ou émettre une facture.';
const AIDE_SIREN_FACULTATIF = 'Facultatif : 9 chiffres.';

const TYPES = ['B2B France', 'B2B UE', 'B2B hors UE', 'Particulier', 'Entité publique', 'Association'];
const AIDE_ADRESSE = 'Facultatif : identifiant d’adressage de la facturation électronique, et non une adresse e-mail. Il commence par le SIREN : le SIREN seul, ou le SIREN suivi d’un tiret bas et d’un complément.';
const REFUS_SIRET_AUTRE_SIREN = 'Le SIRET du client doit commencer par son SIREN (ses 9 premiers chiffres) : corrigez le SIRET ou le SIREN.';
const ACTION = 'Modification de l’identité fiscale';
const REFUS_DATE_PARTICULIER = 'La facture d’un client particulier doit porter la date de la prestation : renseignez-la sur le brouillon avant de l’émettre.';

type ClientLu = {
  raisonSociale: string; typeClient: string; siren: string | null; siret: string | null; tvaIntra: string | null;
  adresseFacturationElectronique: string | null; sites: Array<{ id: string; nom: string; codePays: string } & Record<string, unknown>>;
} & Record<string, unknown>;

const sansDefilementHorizontal = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
};

async function lireClient(request: APIRequestContext, token: string, id: string) {
  const reponse = await request.get(`${api}/clients/${id}`, { headers: auth(token) });
  expect(reponse.status(), await reponse.text()).toBe(200);
  return reponse.json() as Promise<ClientLu>;
}

const identite = (client: ClientLu) => ({
  raisonSociale: client.raisonSociale, typeClient: client.typeClient, siren: client.siren, siret: client.siret, tvaIntra: client.tvaIntra,
  adresseFacturationElectronique: client.adresseFacturationElectronique,
});

// « JJ-MM-AAAA HH:MM » d'un instant au fuseau de la société, calculé ici indépendamment de l'écran (journal-client.spec.ts).
function horodatage(fuseau: string, instant: string) {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: fuseau, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant));
  const valeur = (type: string) => parties.find((partie) => partie.type === type)!.value;
  return `${valeur('day')}-${valeur('month')}-${valeur('year')} ${valeur('hour')}:${valeur('minute')}`;
}

// Corps JSON d'une requête envoyée par l'écran.
const corps = (requete: Request) => requete.postDataJSON() as Record<string, unknown>;

// Bloc d'en-tête de la fiche (titre, type, SIREN) et section qui le porte (SIRET, TVA, adresse électronique, formulaire).
const enteteFiche = (page: Page, nom: string) => page.getByRole('heading', { level: 1, name: nom }).locator('xpath=..');
const sectionFiche = (page: Page) => page.locator('section', { has: page.getByRole('heading', { level: 1 }) });

test('fiche client : la liste « Type de client » propose les six types ; l’aide du SIREN suit le type ; un SIRET d’un autre SIREN est refusé à l’écran sans rien écrire ; SIRET, TVA et adresse électronique s’enregistrent mis en forme ; « Particulier » vide et retire SIREN, SIRET, TVA et adresse, renomme le champ en « Nom complet » et s’inscrit au journal, à 375 px', async ({ allerSurPageAdmin, creerClient, request, session, apiAdmin }) => {
  test.slow();
  const client = await creerClient('identité type de client', false);
  const depart = await lireClient(request, session.token, client.id);
  const siren = depart.siren!;
  expect(siren).toMatch(/^\d{9}$/);
  expect(depart.typeClient).toBe('B2B_FRANCE');
  const { fuseauHoraire } = await (await apiAdmin.get('/company')).json() as { fuseauHoraire?: string | null };
  const fuseau = fuseauHoraire || 'Europe/Paris';
  const nomAdministration = (session.user as { name: string }).name;

  const page = await allerSurPageAdmin(`/clients/${client.id}`);
  await page.setViewportSize({ width: 375, height: 800 });
  const formulaire = page.getByRole('form', { name: 'Identité du client' });
  const type = formulaire.getByLabel('Type de client', { exact: true });
  const champSiren = formulaire.getByLabel('SIREN', { exact: true });
  const champSiret = formulaire.getByLabel('SIRET', { exact: true });
  const champTva = formulaire.getByLabel('TVA intracommunautaire', { exact: true });
  const champAdresse = formulaire.getByLabel('Adresse électronique de facturation', { exact: true });
  const enregistrer = formulaire.getByRole('button', { name: 'Enregistrer l’identité' });
  const entete = enteteFiche(page, client.raisonSociale);
  const fiche = sectionFiche(page);
  const journal = page.getByRole('region', { name: 'Journal', exact: true });

  // Six types, dans l'ordre du cadrage, libellés en clair ; « B2B France » est le type d'un client créé sans type.
  await expect(type.locator('option')).toHaveText(TYPES);
  await expect(type).toHaveValue('B2B_FRANCE');
  await expect(type.locator('option:checked')).toHaveText('B2B France');
  await expect(formulaire.getByLabel('Raison sociale', { exact: true })).toHaveValue(client.raisonSociale);
  await expect(champSiren).toHaveValue(siren);
  await expect(champSiret).toHaveValue('');
  await expect(champTva).toHaveValue('');
  await expect(champAdresse).toHaveValue('');
  // L'aide de l'adresse dit que ce n'est pas un courriel, et qu'elle commence par le SIREN.
  await expect(formulaire.getByText(AIDE_ADRESSE, { exact: true })).toBeVisible();
  // « B2B France » (Q1 A) : le SIREN est exigé, l'aide du type et celle du SIREN le disent.
  await expect(type).toHaveAccessibleDescription(AIDE_TYPE_SIREN_EXIGE);
  await expect(champSiren).toHaveAccessibleDescription(AIDE_SIREN_EXIGE);
  await expect(entete.getByText(`B2B France · SIREN ${siren}`, { exact: true })).toBeVisible();
  await expect(fiche.getByText('SIRET : —', { exact: true })).toBeVisible();
  await expect(fiche.getByText('Adresse électronique de facturation : —', { exact: true })).toBeVisible();

  // Refus du serveur (SIRET d'un autre SIREN, état final), affiché tel quel : rien n'est écrit, ni la fiche, ni le journal.
  const autreSiren = siren === '111111111' ? '222222222' : '111111111';
  await champSiret.fill(`${autreSiren}00017`);
  const refus = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  await enregistrer.click();
  expect((await refus).status()).toBe(400);
  await expect(formulaire.getByRole('alert')).toHaveText(REFUS_SIRET_AUTRE_SIREN);
  await expect(formulaire.getByRole('status')).toHaveCount(0);
  expect(identite(await lireClient(request, session.token, client.id))).toEqual(identite(depart));
  expect(await (await apiAdmin.get(`/clients/${client.id}/journal-saisies`)).json()).toEqual([]);

  // SIRET avec espaces, TVA en minuscules avec espaces, adresse « SIREN_complément » : enregistrés mis en forme (SIRET sans
  // espaces, TVA en majuscules sans espaces, adresse inchangée).
  await champSiret.fill(`${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)} 00017`);
  await champTva.fill(`fr 12 ${siren}`);
  await champAdresse.fill(`${siren}_ACHATS`);
  const envoi1 = page.waitForRequest((r) => r.method() === 'PUT' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  const reponse1 = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  await enregistrer.click();
  expect((await reponse1).status()).toBe(200);
  // L'écran n'envoie jamais la case retirée : le serveur la refuserait.
  const envoye1 = corps(await envoi1);
  expect(envoye1).not.toHaveProperty('sansSiret');
  expect(envoye1).toMatchObject({ typeClient: 'B2B_FRANCE' });
  await expect(formulaire.getByRole('status')).toHaveText('Identité du client enregistrée.');
  await expect(formulaire.getByRole('alert')).toHaveCount(0);
  const enregistre1 = await lireClient(request, session.token, client.id);
  expect(identite(enregistre1)).toEqual({
    raisonSociale: client.raisonSociale, typeClient: 'B2B_FRANCE', siren, siret: `${siren}00017`, tvaIntra: `FR12${siren}`,
    adresseFacturationElectronique: `${siren}_ACHATS`,
  });
  await expect(fiche.getByText(`SIRET : ${siren}00017`, { exact: true })).toBeVisible();
  await expect(fiche.getByText(`TVA : FR12${siren}`, { exact: true })).toBeVisible();
  await expect(fiche.getByText(`Adresse électronique de facturation : ${siren}_ACHATS`, { exact: true })).toBeVisible();
  // La saisie relue est celle du serveur, mise en forme.
  await expect(champSiret).toHaveValue(`${siren}00017`);
  await expect(champTva).toHaveValue(`FR12${siren}`);

  // Journal : une entrée, avec les seules données changées (le SIREN, inchangé, n'y est pas).
  const entrees1 = await (await apiAdmin.get(`/clients/${client.id}/journal-saisies`)).json() as Array<{ action: string; createdAt: string; auteurNom: string }>;
  expect(entrees1.map((e) => [e.action, e.auteurNom])).toEqual([['MODIFICATION_IDENTITE_FISCALE', nomAdministration]]);
  const ligne1 = journal.getByRole('listitem');
  await expect(ligne1).toHaveCount(1);
  await expect(ligne1).toContainText(`${ACTION} · ${horodatage(fuseau, entrees1[0].createdAt)} · ${nomAdministration}`);
  await expect(ligne1.getByText(`SIRET : — → ${siren}00017`, { exact: true })).toBeVisible();
  await expect(ligne1.getByText(`TVA intracommunautaire : — → FR12${siren}`, { exact: true })).toBeVisible();
  await expect(ligne1.getByText(`Adresse électronique de facturation : — → ${siren}_ACHATS`, { exact: true })).toBeVisible();
  await expect(ligne1.getByText(/^(SIREN|Type de client) :/)).toHaveCount(0);

  // « Particulier » : SIREN, SIRET, TVA (Q4 A, point 4 : pas de TVA pour un particulier, lot FE-2d-2) et adresse vidés et
  // retirés. Avant le lot, la TVA était gardée : l'écran l'enverrait et le serveur la refuserait (REFUS_PARTICULIER_TVA).
  await type.selectOption({ label: 'Particulier' });
  await expect(champSiren).toHaveCount(0);
  await expect(champSiret).toHaveCount(0);
  await expect(champTva).toHaveCount(0);
  await expect(champAdresse).toHaveCount(0);
  await expect(formulaire.getByLabel('Nom complet', { exact: true })).toHaveValue(client.raisonSociale);
  await expect(formulaire.getByLabel('Raison sociale', { exact: true })).toHaveCount(0);
  await expect(type).toHaveAccessibleDescription(AIDE_TYPE_PARTICULIER);
  await expect(formulaire.getByText(AIDE_TYPE_PARTICULIER, { exact: true })).toBeVisible();
  await sansDefilementHorizontal(page);
  await expect(enregistrer).toBeInViewport({ ratio: 1 });

  const envoi2 = page.waitForRequest((r) => r.method() === 'PUT' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  const reponse2 = page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === `/api/clients/${client.id}`);
  await enregistrer.click();
  expect((await reponse2).status()).toBe(200);
  // Le corps envoyé vide le SIREN, le SIRET, la TVA et l'adresse, et ne porte pas la case retirée.
  const envoye2 = corps(await envoi2);
  expect(envoye2).not.toHaveProperty('sansSiret');
  expect(envoye2).toMatchObject({ typeClient: 'PARTICULIER', siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '' });
  await expect(formulaire.getByRole('status')).toHaveText('Identité du client enregistrée.');
  await expect(formulaire.getByRole('alert')).toHaveCount(0);
  expect(identite(await lireClient(request, session.token, client.id))).toEqual({
    raisonSociale: client.raisonSociale, typeClient: 'PARTICULIER', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null,
  });
  // En-tête : le type en clair, sans SIREN ; ni SIRET ni adresse électronique pour un particulier ; la TVA vidée n'est plus
  // affichée ; aucun code brut.
  await expect(entete.getByText('Particulier', { exact: true })).toBeVisible();
  await expect(fiche.getByText(/^SIRET :/)).toHaveCount(0);
  await expect(fiche.getByText(/^Adresse électronique de facturation :/)).toHaveCount(0);
  await expect(fiche.getByText(`TVA : FR12${siren}`, { exact: true })).toHaveCount(0);
  await expect(page.getByText(/PARTICULIER|B2B_FRANCE/)).toHaveCount(0);

  // Journal : la plus récente d'abord, type en clair, valeurs vidées notées « — », la TVA comprise.
  const entrees2 = await (await apiAdmin.get(`/clients/${client.id}/journal-saisies`)).json() as Array<{ action: string; createdAt: string }>;
  expect(entrees2.map((e) => e.action)).toEqual(['MODIFICATION_IDENTITE_FISCALE', 'MODIFICATION_IDENTITE_FISCALE']);
  const lignes = journal.getByRole('listitem');
  await expect(lignes).toHaveCount(2);
  await expect(lignes.nth(0)).toContainText(`${ACTION} · ${horodatage(fuseau, entrees2[0].createdAt)} · ${nomAdministration}`);
  await expect(lignes.nth(0).getByText('Type de client : B2B France → Particulier', { exact: true })).toBeVisible();
  await expect(lignes.nth(0).getByText(`SIREN : ${siren} → —`, { exact: true })).toBeVisible();
  await expect(lignes.nth(0).getByText(`SIRET : ${siren}00017 → —`, { exact: true })).toBeVisible();
  await expect(lignes.nth(0).getByText(`TVA intracommunautaire : FR12${siren} → —`, { exact: true })).toBeVisible();
  await expect(lignes.nth(0).getByText(`Adresse électronique de facturation : ${siren}_ACHATS → —`, { exact: true })).toBeVisible();
  await expect(lignes.nth(1).getByText(`SIRET : — → ${siren}00017`, { exact: true })).toBeVisible();
  await sansDefilementHorizontal(page);

  // La fiche relue garde le type et le champ « Nom complet », sans SIREN ni TVA.
  await page.reload({ waitUntil: 'networkidle' });
  const relu = page.getByRole('form', { name: 'Identité du client' });
  const typeRelu = relu.getByLabel('Type de client', { exact: true });
  await expect(typeRelu).toHaveValue('PARTICULIER');
  await expect(relu.getByLabel('SIREN', { exact: true })).toHaveCount(0);
  await expect(relu.getByLabel('TVA intracommunautaire', { exact: true })).toHaveCount(0);
  await expect(relu.getByLabel('Nom complet', { exact: true })).toHaveValue(client.raisonSociale);
  await expect(typeRelu).toHaveAccessibleDescription(AIDE_TYPE_PARTICULIER);

  // Un autre type rend les champs, vides (le SIREN et la TVA vidés ne reviennent pas) et le libellé « Raison sociale ».
  // « Entité publique » (Q1 A) : SIREN exigé, comme « B2B France ».
  await typeRelu.selectOption({ label: 'Entité publique' });
  const sirenRelu = relu.getByLabel('SIREN', { exact: true });
  await expect(sirenRelu).toHaveValue('');
  await expect(relu.getByLabel('SIRET', { exact: true })).toHaveValue('');
  await expect(relu.getByLabel('TVA intracommunautaire', { exact: true })).toHaveValue('');
  await expect(relu.getByLabel('Adresse électronique de facturation', { exact: true })).toHaveValue('');
  await expect(relu.getByLabel('Raison sociale', { exact: true })).toHaveValue(client.raisonSociale);
  await expect(typeRelu).toHaveAccessibleDescription(AIDE_TYPE_SIREN_EXIGE);
  await expect(relu.getByText(AIDE_TYPE_SIREN_EXIGE, { exact: true })).toBeVisible();
  await expect(sirenRelu).toHaveAccessibleDescription(AIDE_SIREN_EXIGE);
  // « B2B UE », « B2B hors UE » et « Association » (Q1 A) : SIREN facultatif ; les aides le disent, sans retirer le champ.
  // Une aide restée « exigé » pour tout type professionnel (règle C de FE-1c) ne passe pas.
  for (const libelle of ['B2B UE', 'B2B hors UE', 'Association']) {
    await typeRelu.selectOption({ label: libelle });
    await expect(typeRelu).toHaveAccessibleDescription(AIDE_TYPE_SIREN_FACULTATIF);
    await expect(sirenRelu).toHaveAccessibleDescription(AIDE_SIREN_FACULTATIF);
    await expect(relu.getByLabel('TVA intracommunautaire', { exact: true })).toBeVisible();
  }
  await sansDefilementHorizontal(page);
});

test('nouveau client : le type se choisit dès la création ; « Particulier » retire le SIREN et la TVA saisis, qui ne reviennent pas ; la liste affiche le type en clair', async ({ allerSurPageAdmin, request, session }) => {
  const page = await allerSurPageAdmin('/clients');
  await page.getByRole('button', { name: 'Nouveau client' }).click();
  const formulaire = page.getByRole('form', { name: 'Nouveau client' });
  const type = formulaire.getByLabel('Type de client', { exact: true });
  await expect(type.locator('option')).toHaveText(TYPES);
  // « B2B France » présélectionné : le type d'un client créé sans type (choix par défaut 15, à confirmer).
  await expect(type).toHaveValue('B2B_FRANCE');
  await formulaire.getByLabel('SIREN', { exact: true }).fill('123456789');
  // Lot FE-2d-2 (Q4 A, point 4) : la TVA saisie est retirée aussi, et ne revient pas.
  await formulaire.getByLabel('TVA intracommunautaire', { exact: true }).fill('FR12123456789');
  await type.selectOption({ label: 'Particulier' });
  await expect(formulaire.getByLabel('SIREN', { exact: true })).toHaveCount(0);
  await expect(formulaire.getByLabel('SIRET', { exact: true })).toHaveCount(0);
  await expect(formulaire.getByLabel('TVA intracommunautaire', { exact: true })).toHaveCount(0);
  await expect(formulaire.getByLabel('Adresse électronique de facturation', { exact: true })).toHaveCount(0);
  await expect(type).toHaveAccessibleDescription(AIDE_TYPE_PARTICULIER);
  await type.selectOption({ label: 'B2B France' });
  await expect(formulaire.getByLabel('SIREN', { exact: true })).toHaveValue('');
  await expect(formulaire.getByLabel('TVA intracommunautaire', { exact: true })).toHaveValue('');
  await expect(formulaire.getByLabel('SIREN', { exact: true })).toHaveAccessibleDescription(AIDE_SIREN_EXIGE);
  await type.selectOption({ label: 'Particulier' });
  const nom = `E2E Particulier ${Date.now()}`;
  await formulaire.getByLabel('Nom complet', { exact: true }).fill(nom);
  const envoi = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/api/clients');
  const reponse = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/clients');
  await formulaire.getByRole('button', { name: 'Créer la fiche' }).click();
  const creation = await reponse;
  expect(creation.status()).toBe(201);
  const envoye = corps(await envoi);
  expect(envoye).not.toHaveProperty('sansSiret');
  expect(envoye).toMatchObject({ raisonSociale: nom, typeClient: 'PARTICULIER', siren: '', siret: '', tvaIntra: '', adresseFacturationElectronique: '' });
  const { id } = await creation.json() as { id: string };
  await expect(page.getByRole('heading', { level: 1, name: nom })).toBeVisible();
  await expect(enteteFiche(page, nom).getByText('Particulier', { exact: true })).toBeVisible();
  expect(identite(await lireClient(request, session.token, id))).toEqual({
    raisonSociale: nom, typeClient: 'PARTICULIER', siren: null, siret: null, tvaIntra: null, adresseFacturationElectronique: null,
  });

  // Une association, créée avec SIREN, SIRET et adresse électronique saisis avec des espaces : enregistrée mise en forme.
  const siren = sirenAuHasard();
  const raisonSociale = `E2E Association ${Date.now()}`;
  await page.goto('/clients', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Nouveau client' }).click();
  const second = page.getByRole('form', { name: 'Nouveau client' });
  await second.getByLabel('Type de client', { exact: true }).selectOption({ label: 'Association' });
  // « Association » (Q1 A) : SIREN facultatif, saisi ici quand même.
  await expect(second.getByLabel('SIREN', { exact: true })).toHaveAccessibleDescription(AIDE_SIREN_FACULTATIF);
  await second.getByLabel('Raison sociale', { exact: true }).fill(raisonSociale);
  await second.getByLabel('SIREN', { exact: true }).fill(`${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)}`);
  await second.getByLabel('SIRET', { exact: true }).fill(`${siren}.00025`);
  await second.getByLabel('Adresse électronique de facturation', { exact: true }).fill(`  ${siren}  `);
  const reponse2 = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/clients');
  await second.getByRole('button', { name: 'Créer la fiche' }).click();
  const creation2 = await reponse2;
  expect(creation2.status(), await creation2.text()).toBe(201);
  const { id: id2 } = await creation2.json() as { id: string };
  expect(identite(await lireClient(request, session.token, id2))).toEqual({
    raisonSociale, typeClient: 'ASSOCIATION', siren, siret: `${siren}00025`, tvaIntra: null, adresseFacturationElectronique: siren,
  });
  await expect(enteteFiche(page, raisonSociale).getByText(`Association · SIREN ${siren}`, { exact: true })).toBeVisible();

  // Liste : le type en clair, puis le SIREN s'il existe, puis la ville du premier site.
  await page.goto('/clients', { waitUntil: 'networkidle' });
  const liste = page.getByRole('list', { name: 'Liste des clients' });
  await page.getByRole('searchbox', { name: 'Rechercher un client' }).fill(nom);
  await expect(liste.getByRole('link', { name: new RegExp(nom) }).getByText('Particulier · Adresse à compléter', { exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Rechercher un client' }).fill(raisonSociale);
  await expect(liste.getByRole('link', { name: new RegExp(raisonSociale) }).getByText(`Association · SIREN ${siren} · Adresse à compléter`, { exact: true })).toBeVisible();
  await expect(liste.getByText(/ASSOCIATION|PARTICULIER/)).toHaveCount(0);
});

// Lot FE-2a-1 (contrat de FE-2a-1, #801 : « Session : si changement → une entrée au journal des clients [...] action
// CHANGEMENT_PAYS_FACTURATION » ; « Écrans », « Journal des clients ») : les deux sites, sans drapeau ni site principal, se
// rangent par leur nom ; « Siège de Bruxelles » passe devant « Siège de Paris » et devient le site de facturation retenu : son
// ajout change le pays du site de facturation (FR → BE) et s'inscrit au journal, en français. La création du premier site,
// elle, n'est pas un changement (aucun site avant).
test('site : le pays se choisit dans la liste, « France » présélectionnée ; l’écran envoie le code pays seul, jamais le pays ; la fiche affiche le pays en clair ; un site belge qui devient le site de facturation s’inscrit au journal « Pays de facturation changé », à 375 px', async ({ allerSurPageAdmin, creerClient, request, session, apiAdmin }) => {
  const client = await creerClient('site pays', false);
  const page = await allerSurPageAdmin(`/clients/${client.id}`);
  await page.setViewportSize({ width: 375, height: 800 });
  const pays = page.getByRole('combobox', { name: 'Pays', exact: true });
  await expect(pays).toHaveValue('FR');
  await expect(pays.locator('option:checked')).toHaveText('France');
  // Liste en clair, triée à la française (« Égypte » entre « Danemark » et « Espagne ») ; aucun code brut.
  const libelles = await pays.locator('option').allTextContents();
  // 249 codes ISO 3166-1 alpha-2 attribués (liste du contrat, BR-CL-14 filtrée) ; l'égalité avec la liste du serveur est
  // prouvée par client/tests/identiteClient.test.ts.
  expect(libelles).toHaveLength(249);
  expect(new Set(libelles).size).toBe(249);
  expect([...libelles].sort(new Intl.Collator('fr', { sensitivity: 'base' }).compare)).toEqual(libelles);
  expect(libelles.filter((libelle) => /^[A-Z]{2}$/.test(libelle))).toEqual([]);
  expect(libelles.indexOf('Danemark')).toBeLessThan(libelles.indexOf('Égypte'));
  expect(libelles.indexOf('Égypte')).toBeLessThan(libelles.indexOf('Espagne'));
  expect(libelles).toEqual(expect.arrayContaining(['Belgique', 'France', 'Suisse', 'Côte d’Ivoire']));

  const ajouter = async (site: { nom: string; adresse: string; codePostal: string; ville: string; pays?: string }) => {
    await page.getByPlaceholder('Nom du site *').fill(site.nom);
    await page.getByPlaceholder('Adresse *').fill(site.adresse);
    await page.getByPlaceholder('Code postal *').fill(site.codePostal);
    await page.getByPlaceholder('Ville *').fill(site.ville);
    if (site.pays) await pays.selectOption({ label: site.pays });
    const envoi = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === `/api/clients/${client.id}/sites`);
    const reponse = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/clients/${client.id}/sites`);
    await page.getByRole('button', { name: 'Ajouter le site' }).click();
    expect((await reponse).status()).toBe(201);
    return corps(await envoi);
  };

  // Pays laissé à « France » : le code FR part seul.
  const envoye1 = await ajouter({ nom: 'Siège de Paris', adresse: '8 rue du Client', codePostal: '75008', ville: 'Paris' });
  expect(envoye1).toMatchObject({ codePays: 'FR' });
  expect(envoye1).not.toHaveProperty('pays');
  await expect(page.getByText('8 rue du Client, 75008 Paris, France', { exact: true })).toBeVisible();
  // Le formulaire revient à « France » après l'ajout.
  await expect(pays).toHaveValue('FR');

  // Premier site : aucun changement du pays du site de facturation, le journal reste vide.
  const journal = page.getByRole('region', { name: 'Journal', exact: true });
  await expect(journal.getByRole('listitem')).toHaveCount(0);

  // « Belgique » choisie : le code BE part seul ; la fiche en affiche le libellé (lot FE-2a-1 : aucun libellé enregistré).
  const envoye2 = await ajouter({ nom: 'Siège de Bruxelles', adresse: '12 rue Principale', codePostal: '1000', ville: 'Bruxelles', pays: 'Belgique' });
  expect(envoye2).toMatchObject({ codePays: 'BE' });
  expect(envoye2).not.toHaveProperty('pays');
  await expect(page.getByText('12 rue Principale, 1000 Bruxelles, Belgique', { exact: true })).toBeVisible();
  await sansDefilementHorizontal(page);

  const relu = await lireClient(request, session.token, client.id);
  expect(relu.sites.map((s) => [s.nom, s.codePays]).sort()).toEqual([
    ['Siège de Bruxelles', 'BE'],
    ['Siège de Paris', 'FR'],
  ]);
  // Lot FE-2a-1 : aucune réponse ne porte plus `pays` (contrat de FE-2a-1, « Réponses qui perdent pays »).
  for (const site of relu.sites) expect(site).not.toHaveProperty('pays');
  const paris = relu.sites.find((s) => s.nom === 'Siège de Paris')!;
  const bruxelles = relu.sites.find((s) => s.nom === 'Siège de Bruxelles')!;
  // Une seule entrée, celle du changement du pays du site de facturation retenu, au nom de l'auteur : la création du premier
  // site n'est pas journalisée.
  const entrees = await (await request.get(`${api}/clients/${client.id}/journal-saisies`, { headers: auth(session.token) })).json() as Array<{ action: string; auteurNom: string; createdAt: string; avant: unknown; apres: unknown }>;
  const nomAuteur = (session.user as { name: string }).name;
  expect(entrees.map((e) => [e.action, e.auteurNom, e.avant, e.apres])).toEqual([
    ['CHANGEMENT_PAYS_FACTURATION', nomAuteur, { siteId: paris.id, codePays: 'FR' }, { siteId: bruxelles.id, codePays: 'BE' }],
  ]);
  // À l'écran, relu avec la fiche : l'action en français, la date JJ-MM-AAAA et l'heure au fuseau de la société, l'auteur, puis
  // les sites retenus avant et après, nommés, le pays en clair.
  const { fuseauHoraire } = await (await apiAdmin.get('/company')).json() as { fuseauHoraire?: string | null };
  const ligne = journal.getByRole('listitem');
  await expect(ligne).toHaveCount(1);
  await expect(ligne).toContainText(`Pays de facturation changé · ${horodatage(fuseauHoraire || 'Europe/Paris', entrees[0].createdAt)} · ${nomAuteur}`);
  await expect(ligne.getByText('Site de facturation : « Siège de Paris » (France) → « Siège de Bruxelles » (Belgique)', { exact: true })).toBeVisible();
  await sansDefilementHorizontal(page);
  await expect(page.getByText(/^(BE|FR)$/)).toHaveCount(0);
  await expect(journal).not.toContainText(/CHANGEMENT_PAYS_FACTURATION|\(BE\)|\(FR\)/);
});

test('signature : refusée à l’écran pour un client sans adresse de facturation, sans rien enregistrer, puis acceptée après ajout d’un site, « France » présélectionnée, à 375 px', async ({ allerSurPageAdmin, creerClient, request, session }) => {
  const headers = auth(session.token);
  const client = await creerClient('signature client incomplet', false);
  const objet = `E2E signature client incomplet ${Date.now()}`;
  const cree = await request.post(`${api}/devis`, { headers, data: { clientId: client.id, objet, lignes: [{ designation: 'Diagnostic', quantite: 1, prixUnitaireHt: 80, tauxTva: 20 }] } });
  expect(cree.status(), await cree.text()).toBe(201);
  const devis = await cree.json() as { id: string };

  const page = await allerSurPageAdmin('/devis');
  await page.setViewportSize({ width: 375, height: 700 });
  const signer = async () => {
    await page.getByRole('listitem').filter({ hasText: objet }).getByRole('button', { name: 'Faire signer le client' }).click();
    const dialogue = page.getByRole('dialog', { name: 'Signature client' });
    await dialogue.getByRole('textbox', { name: 'Autre signataire client' }).fill('Client E2E');
    await dialogue.getByRole('checkbox', { name: 'Confirmation du client' }).check();
    const reponse = page.waitForResponse((r) => r.url().endsWith(`/api/devis/${devis.id}/signature`) && r.request().method() === 'POST');
    await dialogue.getByRole('button', { name: 'Enregistrer la signature client' }).click();
    return { dialogue, statut: (await reponse).status() };
  };
  const premier = await signer();
  expect(premier.statut).toBe(409);
  const alerte = page.getByRole('alert');
  await expect(alerte).toHaveText('Identité du client incomplète : renseignez adresse de facturation sur la fiche client avant d’enregistrer la signature d’un devis.');
  await expect(alerte).toBeInViewport();
  await expect(premier.dialogue).toBeVisible();
  await sansDefilementHorizontal(page);
  const relu = (await (await request.get(`${api}/devis`, { headers })).json() as { id: string; statut: string; signature: unknown }[]).find((d) => d.id === devis.id);
  expect(relu?.signature).toBeNull();
  expect(relu?.statut).toBe('BROUILLON');

  // La fiche est complétée depuis l'écran du client : un site de facturation, pays laissé à « France », code envoyé seul.
  await page.goto(`/clients/${client.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('combobox', { name: 'Pays', exact: true })).toHaveValue('FR');
  await page.getByPlaceholder('Nom du site *').fill('Facturation');
  await page.getByPlaceholder('Adresse *').fill('3 rue Complétée');
  await page.getByPlaceholder('Code postal *').fill('14000');
  await page.getByPlaceholder('Ville *').fill('Caen');
  await page.getByRole('checkbox', { name: 'Facturation', exact: true }).check();
  const envoi = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === `/api/clients/${client.id}/sites`);
  await page.getByRole('button', { name: 'Ajouter le site' }).click();
  const envoye = corps(await envoi);
  expect(envoye).toMatchObject({ codePays: 'FR', estSiteFacturation: true });
  expect(envoye).not.toHaveProperty('pays');
  await expect(page.getByText('3 rue Complétée, 14000 Caen, France', { exact: true })).toBeVisible();

  await page.goto('/devis', { waitUntil: 'networkidle' });
  const second = await signer();
  expect(second.statut).toBe(201);
  await expect(second.dialogue).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('listitem').filter({ hasText: objet })).toContainText('Signature client : Client E2E');
  const signe = (await (await request.get(`${api}/devis`, { headers })).json() as { id: string; statut: string; signature: unknown }[]).find((d) => d.id === devis.id);
  expect(signe?.statut).toBe('ACCEPTE');
  expect(signe?.signature).toBeTruthy();
});

// Lot FE-2d-2 (Q1 A, cadrage v2, § 2.1 et critère 1) : le SIREN reste exigé d'un client « B2B France », sous le nouveau libellé
// LIBELLE_SIREN_CLIENT_MANQUANT ; la règle par type est prouvée par identite-fiscale-clients.test.mjs.
test('émission : refusée à l’écran pour un client « B2B France » sans SIREN, sans numéro, avec le libellé « SIREN (exigé pour un client « B2B France » ou « Entité publique ») », puis, le type « Particulier » choisi, refusée sans date de la prestation et acceptée une fois la date saisie dans le panneau « En-tête », à 375 px', async ({ allerSurPageAdmin, request, session }) => {
  const headers = auth(session.token);
  const raisonSociale = `E2E Émission sans SIREN ${Date.now()}`;
  const creation = await request.post(`${api}/clients`, { headers, data: { raisonSociale } });
  expect(creation.status(), await creation.text()).toBe(201);
  const client = await creation.json() as { id: string; typeClient: string };
  expect(client.typeClient).toBe('B2B_FRANCE');
  const site = await request.post(`${api}/clients/${client.id}/sites`, { headers, data: { nom: 'Facturation', adresse: '4 rue du Particulier', codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true } });
  expect(site.status(), await site.text()).toBe(201);
  const jour = dateDuJour();
  const brouillon = await request.post(`${api}/factures`, { headers, data: { clientId: client.id, origine: 'HORS_AFFAIRE', motifHorsAffaire: 'Parcours identité du client', dateEmission: jour, dateEcheance: jour, lignes: [{ designation: 'Prestation identité du client', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }] } });
  expect(brouillon.status(), await brouillon.text()).toBe(201);
  const facture = await brouillon.json() as { id: string };

  const page = await allerSurPageAdmin('/factures');
  await page.setViewportSize({ width: 375, height: 700 });
  const ligne = async () => {
    const trouvee = page.locator('tbody tr', { hasText: raisonSociale }).filter({ hasText: 'Facture' });
    await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
    await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
    const precedente = page.getByRole('button', { name: 'Page précédente' });
    while (await precedente.isEnabled()) {
      await precedente.click();
      await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
    }
    while (!(await trouvee.count())) {
      const suivante = page.getByRole('button', { name: 'Page suivante' });
      expect(await suivante.isEnabled(), `facture ${raisonSociale} absente de la pagination`).toBeTruthy();
      await suivante.click();
      await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
    }
    return trouvee;
  };
  const emettre = async () => {
    const reponse = page.waitForResponse((r) => r.url().endsWith(`/api/factures/${facture.id}/emettre`) && r.request().method() === 'POST');
    await (await ligne()).getByRole('button', { name: /Émettre/ }).click();
    return (await reponse).status();
  };
  expect(await emettre()).toBe(409);
  const alerte = page.getByRole('alert');
  await expect(alerte).toHaveText('Identité du client incomplète : renseignez SIREN (exigé pour un client « B2B France » ou « Entité publique ») sur la fiche client avant d’émettre une facture.');
  await expect(alerte).toBeInViewport();
  await sansDefilementHorizontal(page);
  await expect(await ligne()).toContainText('Brouillon');
  const relue = (await (await request.get(`${api}/factures`, { headers })).json() as { id: string; statut: string; numero: string | null }[]).find((f) => f.id === facture.id);
  expect([relue?.statut, relue?.numero]).toEqual(['BROUILLON', null]);

  // Le client est un particulier : le type est choisi sur sa fiche. Sans date de la prestation, l'émission est refusée à
  // l'écran (FE-2c-1b), message affiché tel quel, brouillon sans numéro ; la date saisie dans le panneau « En-tête » de la
  // ligne et enregistrée (FE-2c-2, critère 1), l'émission passe, sans recharger la page ni passer par l'API.
  await page.goto(`/clients/${client.id}`, { waitUntil: 'networkidle' });
  const formulaire = page.getByRole('form', { name: 'Identité du client' });
  await formulaire.getByLabel('Type de client', { exact: true }).selectOption({ label: 'Particulier' });
  await formulaire.getByRole('button', { name: 'Enregistrer l’identité' }).click();
  await expect(formulaire.getByRole('status')).toHaveText('Identité du client enregistrée.');
  expect((await lireClient(request, session.token, client.id)).typeClient).toBe('PARTICULIER');
  await page.goto('/factures', { waitUntil: 'networkidle' });
  expect(await emettre()).toBe(409);
  await expect(alerte).toHaveText(REFUS_DATE_PARTICULIER);
  await expect(alerte).toBeInViewport();
  await sansDefilementHorizontal(page);
  await expect(await ligne()).toContainText('Brouillon');
  const sansDate = (await (await request.get(`${api}/factures`, { headers })).json() as { id: string; statut: string; numero: string | null; datePrestation: string | null }[]).find((f) => f.id === facture.id);
  expect([sansDate?.statut, sansDate?.numero, sansDate?.datePrestation ?? null]).toEqual(['BROUILLON', null, null]);
  // MC-28 : le refus n'ouvre pas le panneau ; l'utilisateur l'ouvre depuis la ligne du brouillon.
  const enTete = page.getByRole('region', { name: 'En-tête de la facture', exact: true });
  await expect(enTete).toHaveCount(0);
  const boutonEnTete = (await ligne()).getByRole('button', { name: 'En-tête de la facture', exact: true });
  await expect(boutonEnTete).toHaveAttribute('aria-expanded', 'false');
  await boutonEnTete.click();
  await expect(boutonEnTete).toHaveAttribute('aria-expanded', 'true');
  await expect(enTete.getByRole('heading', { level: 2 })).toHaveText('En-tête de la facture');
  await expect(enTete.getByText(AIDE_DATE_PRESTATION, { exact: true })).toBeVisible();
  const champDate = enTete.getByRole('textbox', { name: 'Date de la prestation', exact: true });
  await expect(champDate).toHaveValue('');
  await expect(champDate).toHaveAttribute('placeholder', 'JJ-MM-AAAA');
  await champDate.fill(jour);
  const patchs: unknown[] = [];
  page.on('request', (r) => { if (r.method() === 'PATCH' && /^\/api\/factures\/[^/]+\/brouillon$/.test(new URL(r.url()).pathname)) patchs.push(r.postDataJSON()); });
  const datation = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/factures/${facture.id}/brouillon` && r.request().method() === 'PATCH');
  await enTete.getByRole('button', { name: 'Enregistrer l’en-tête', exact: true }).click();
  const reponseDatation = await datation;
  expect(reponseDatation.status(), await reponseDatation.text()).toBe(200);
  // Seule la date part, telle que saisie (JJ-MM-AAAA).
  expect(patchs).toEqual([{ datePrestation: jour }]);
  await expect(enTete.getByRole('status')).toHaveText('En-tête enregistré.');
  await expect(champDate).toHaveValue(jour);
  await enTete.getByRole('button', { name: 'Enregistrer l’en-tête', exact: true }).scrollIntoViewIfNeeded();
  await sansDefilementHorizontal(page);
  const datee = (await (await request.get(`${api}/factures`, { headers })).json() as { id: string; statut: string; numero: string | null; datePrestation: string | null }[]).find((f) => f.id === facture.id);
  expect([datee?.statut, datee?.numero, datee?.datePrestation?.slice(0, 10)]).toEqual(['BROUILLON', null, jour.split('-').reverse().join('-')]);
  expect(await emettre()).toBe(200);
  await expect(page.getByText(/émise et figée/)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const emise = (await (await request.get(`${api}/factures`, { headers })).json() as { id: string; statut: string; numero: string | null }[]).find((f) => f.id === facture.id);
  expect(emise?.statut).not.toBe('BROUILLON');
  expect(emise?.numero).toBeTruthy();
});

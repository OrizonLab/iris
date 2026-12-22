import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, creerClientAvecSiren, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot K-2d : transmission d'une facture ou d'un avoir émis faite hors d'Iris, notée avec sa date et son canal. Réponse de Nelson
// du 22-12-2026 (10:34:07 UTC) à Q-981-5, mot pour mot : « Oui, date et canal » ; huit choix du commentaire 7953976007 de #980 :
// liste fermée des canaux (choix 1) ; annulation motivée, la transmission restant visible et barrée ; avertissement à confirmer,
// et non un refus, pour un canal hors plateforme d'un client « B2B France » à partir de la date d'obligation de la société
// (choix 6 ; texte daté de N-989-2 de l'avis de l'expert-comptable sur #989) ; une facture d'Iris notée transmise sort de la liste
// « à transmettre » de la facturation automatique. Avis sur #989, notes appliquées par le code : date de la transmission vide par
// défaut, exigée par l'écran avant tout envoi, vidée après une saisie réussie (N-989-8, option (a), choix d'affichage par défaut,
// à confirmer) ; rappel des doubles quand la pièce a déjà une transmission non annulée (N-989-7). Lot K-2e : réponse de Nelson du
// 22-12-2026 (18:25:20 UTC) à Q-989-1, mot pour mot : « Oui, une raison obligatoire » ; la confirmation d'un avertissement exige une
// raison de 3 à 500 caractères (option (c) de l'avis sur #989), refusée par l'écran avant tout envoi si elle est invalide, envoyée
// sans ses espaces de bord, effacée avec l'avertissement quand le canal ou la date changent, et affichée sous l'avertissement
// confirmé dans la liste (textes : D2 du cadrage, choix par défaut, à confirmer). Serveur :
// server/src/domaines/factures/transmissions.ts ; écrans : components/TransmissionsFacture.tsx, ouvert depuis l'écran « Factures »
// et depuis la liste « à transmettre ».
//
// Parcours critique (pièces émises, droits de l'administration), dans Chromium : libellés français, dates JJ-MM-AAAA. Base
// conservée : clients, comptes et libellés suffixés ; chaque parcours crée ses propres pièces, sans dépendre d'un autre fichier
// (parcours répartis en quatre parts, chacune sur sa base neuve). L'état partagé qu'un parcours change (option pour les débits,
// date d'obligation, réglage et calendrier de la facturation automatique) est relu avant et rétabli après.

// --- Textes de l'écran et du serveur, mot pour mot (apostrophe typographique) ---
const NOTE_SAISIE = 'Notez ici une transmission faite hors d’Iris, avec sa date et son canal : Iris ne transmet rien par ces canaux. Une transmission notée par erreur s’annule avec un motif ; elle reste visible, barrée.';
const OPTIONS_CANAL = ['Choisir…', 'Plateforme agréée', 'Chorus Pro', 'Courrier', 'Remise en main propre', 'Courriel envoyé hors d’Iris'];
const CANAL_ABSENT = 'Choisissez le canal de la transmission.';
const DATE_ABSENTE = 'Indiquez la date de la transmission (JJ-MM-AAAA).';
// N-989-7 de l'avis sur #989 (BOI-TVA-DECLA-30-20-30-20 § 120 ; guide pratique de la DGFiP, réponse 15).
const RAPPEL_DOUBLE = 'Cette pièce a déjà une transmission notée : une seconde transmission est un double, à présenter au client comme « duplicata », « copie » ou « copie de continuité », et non comme une nouvelle facture.';
const MOTIF_INVALIDE = 'Le motif doit compter de 3 à 500 caractères, sans caractère de contrôle.';
const ANNULEE = 'Transmission annulée : elle reste visible, barrée, avec son motif.';
const REFUS_DATE = 'La date de la transmission doit être valide au format JJ-MM-AAAA.';
const refusAvantEmission = (emission: string) => `La transmission ne peut pas précéder l’émission de la pièce, le ${emission}.`;
const refusFuture = (aujourdhui: string) => `La transmission ne peut pas être datée après aujourd’hui, le ${aujourdhui}.`;
// N-989-2 de l'avis sur #989 (guide pratique de la DGFiP, réponses 9, 10, 13 et 14), mot pour mot. Lecture écartée : le texte
// d'avant l'avis, « un envoi direct (courrier, courriel, remise en main propre) n’est plus conforme ».
const avertissementB2bFrance = (obligation: string) => `Depuis le ${obligation}, date à laquelle la société doit émettre ses factures électroniques, une facture à un client assujetti établi en France se transmet par une plateforme agréée : une transmission par un autre canal (Chorus Pro, courrier, courriel, remise en main propre) ne satisfait plus à cette obligation, même quand elle sert à assurer la continuité (plateforme indisponible, facture rejetée, destinataire introuvable). Vérifiez le canal, ou le type du client s’il n’est pas un assujetti établi en France.`;
const TITRE_FACTURES_A_TRANSMETTRE = 'Factures émises par Iris à transmettre au client';
// Lot K-2e (client/src/lib/transmissionFacture.ts) : libellé du champ, refus de l'écran, ligne de la liste.
const LIBELLE_RAISON = 'Raison de la transmission malgré l’avertissement (obligatoire)';
const REFUS_RAISON_ECRAN = 'La raison doit compter de 3 à 500 caractères, sans caractère de contrôle.';
const ligneRaison = (raison: string) => `Raison de la transmission malgré l’avertissement : ${raison}`;

type Compte = { id: string; name: string };
type Piece = { id: string; numero: string | null; statut: string; type: string };
type Transmission = {
  id: string; canal: string; dateTransmission: string; apresEmission: boolean; avertissement: string | null; raisonAvertissement: string | null;
  auteurNom: string; createdAt: string;
  annulation: { motif: string; le: string; parNom: string } | null;
};
type Etat = { facturesAEnvoyer: { id: string; numero: string | null; contrat: { id: string } | null }[] };
type Calendrier = { joursOuvres: number[]; joursFeries: string[] };

// --- Appels à l'API (accès de secours) ---
type Api = {
  lire: <T>(chemin: string) => Promise<T>;
  envoyer: <T>(methode: 'post' | 'put', chemin: string, data?: object, attendu?: number) => Promise<T>;
};
function outilsApi(request: APIRequestContext, token: string): Api {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    lire: async <T>(chemin: string) => {
      const reponse = await request.get(`${api}${chemin}`, { headers });
      expect(reponse.ok(), `GET ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      return reponse.json() as Promise<T>;
    },
    envoyer: async <T>(methode: 'post' | 'put', chemin: string, data?: object, attendu?: number) => {
      const reponse = await request[methode](`${api}${chemin}`, { headers, data });
      if (attendu === undefined) expect(reponse.ok(), `${methode.toUpperCase()} ${chemin} : ${reponse.status()} ${await reponse.text()}`).toBeTruthy();
      else expect(reponse.status(), `${methode.toUpperCase()} ${chemin} : ${await reponse.text()}`).toBe(attendu);
      return reponse.json() as Promise<T>;
    },
  };
}
const suffixeUnique = () => `${Date.now()}-${randomInt(1_000_000)}`;
const pad = (n: number) => String(n).padStart(2, '0');
// Jours JJ-MM-AAAA autour du jour de la société (Europe/Paris, dateDuJour), et leur forme AAAA-MM-JJ de l'API.
const decaler = (jour: string, jours: number) => {
  const [j, m, a] = jour.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1, j + jours));
  return `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
};
const isoDe = (jour: string) => `${jour.slice(6, 10)}-${jour.slice(3, 5)}-${jour.slice(0, 2)}`;
// Heure de saisie au fuseau de la société, assemblée de ses parties (et non par le format de l'écran) : « JJ-MM-AAAA HH:MM ».
const heureSociete = (instant: string) => {
  const parties = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant));
  const v = (type: string) => parties.find((p) => p.type === type)!.value;
  return `${v('day')}-${v('month')}-${v('year')} ${v('hour')}:${v('minute')}`;
};

// État partagé lu avant chaque parcours et rétabli après : option pour les débits (une pièce ne s'émet qu'avec elle, K-1b Q1 A)
// et date d'obligation d'émission électronique (elle décide de l'avertissement).
type Societe = { optionDebits: boolean | null; dateObligation: string | null };
async function lireSociete(a: Api): Promise<Societe> {
  const societe = await a.lire<Societe>('/company');
  expect(Object.hasOwn(societe, 'optionDebits') && Object.hasOwn(societe, 'dateObligation'), 'GET /api/company rend l’option pour les débits et la date d’obligation').toBe(true);
  return { optionDebits: societe.optionDebits, dateObligation: societe.dateObligation ? String(societe.dateObligation).slice(0, 10) : null };
}
const retablirSociete = (a: Api, societe: Societe) => a.envoyer('put', '/company', { optionDebits: societe.optionDebits, dateObligation: societe.dateObligation });

// Client d'un type donné, identifié (SIREN tiré au hasard) et avec son site de facturation en France.
async function clientDeType(request: APIRequestContext, a: Api, token: string, typeClient: 'ASSOCIATION' | 'B2B_FRANCE', libelle: string) {
  const client = await creerClientAvecSiren(request, { Authorization: `Bearer ${token}` }, { raisonSociale: `E2E ${libelle}`, typeClient });
  await a.envoyer('post', `/clients/${client.id}/sites`, { nom: 'Facturation', adresse: '2 rue du Parcours', codePostal: '14000', ville: 'Caen', codePays: 'FR', estSiteFacturation: true }, 201);
  return client;
}
// Facture hors affaire émise aujourd'hui par l'API (une ligne de prestation).
async function factureEmise(a: Api, clientId: string, motif: string): Promise<Piece> {
  const brouillon = await a.envoyer<Piece>('post', '/factures', {
    clientId, origine: 'HORS_AFFAIRE', motifHorsAffaire: motif, dateEmission: dateDuJour(), dateEcheance: dateDuJour(),
    lignes: [{ designation: `TEST ${motif}`, nature: 'PRESTATION', quantite: 1, prixUnitaireHt: 100, tauxTva: 20 }],
  }, 201);
  const emise = await a.envoyer<Piece>('post', `/factures/${brouillon.id}/emettre`, {});
  expect([emise.statut, emise.type, Boolean(emise.numero)], 'facture émise et numérotée').toEqual(['EMISE', 'FACTURE', true]);
  return emise;
}

// --- Écran des factures ---
async function ouvrirFactures(page: Page) {
  await page.goto('/factures', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Factures', level: 1 })).toBeVisible();
}
// La ligne d'une pièce, cherchée de page en page (modèle : en-tete-facture.spec.ts).
async function ligneDe(page: Page, raisonSociale: string, texte: string): Promise<Locator> {
  await expect(page.getByTestId('pagination-factures')).toContainText('document(s)');
  await expect(page.locator('tbody [role="status"]')).toHaveCount(0);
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
  return ligne;
}
const panneau = (page: Page, libellePiece: string) => page.getByRole('region', { name: `Transmissions de ${libellePiece}`, exact: true });
const formulaireSaisie = (zone: Locator) => zone.getByRole('form', { name: 'Noter une transmission' });
const elements = (zone: Locator) => zone.getByRole('list', { name: 'Transmissions notées' }).getByRole('listitem');
// Réponse d'une écriture du panneau, attendue pendant le clic.
async function cliquerEtAttendre(page: Page, bouton: Locator, chemin: string) {
  const reponse = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === chemin);
  await bouton.click();
  return reponse;
}
// Ni date AAAA-MM-JJ, ni code de canal, ni valeur technique dans le texte du panneau.
async function sansCodeNiDateIso(zone: Locator) {
  const texte = (await zone.innerText()).replace(/[\u00a0\u202f]/g, ' ');
  expect(texte).not.toMatch(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|PLATEFORME_AGREE|CHORUS_PRO|COURRIER|REMISE_EN_MAIN_PROPRE|COURRIEL_HORS_IRIS|AVERTISSEMENT_A_CONFIRMER|undefined|null|NaN|T\d{2}:\d{2}/);
}

test('écran Factures : l’administration note la transmission par courrier d’une facture émise, datée JJ-MM-AAAA (champ vide par défaut, exigé par l’écran), après les refus de saisie affichés tels quels, voit le rappel des doubles, puis l’annule avec un motif : elle reste listée, barrée, avec son motif, et le rappel disparaît', async ({ connexion, request, session }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const a = outilsApi(request, session.token);
  const societe = await lireSociete(a);
  try {
    await a.envoyer('put', '/company', { optionDebits: false });
    const suffixe = suffixeUnique();
    const aujourdhui = dateDuJour();
    const admin = await a.envoyer<Compte>('post', '/users', { email: `k2d.admin.${suffixe}@iris.test`, name: `K2D Administration ${suffixe}`, role: 'ADMIN' });
    // Client « Association » : aucun canal n'y appelle d'avertissement (choix 6), le parcours porte sur la saisie et l'annulation.
    const client = await clientDeType(request, a, session.token, 'ASSOCIATION', `transmission courrier K2D ${suffixe}`);
    const facture = await factureEmise(a, client.id, `K2D courrier ${suffixe}`);
    const libelle = `la facture ${facture.numero}`;
    const cheminTransmissions = `/api/factures/${facture.id}/transmissions`;
    const ecritures: string[] = [];

    const page = await connexion(admin);
    page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname.startsWith(cheminTransmissions)) ecritures.push(new URL(r.url()).pathname); });
    await ouvrirFactures(page);
    const ligne = await ligneDe(page, client.raisonSociale, facture.numero!);
    // 1. Bouton « Transmissions » d'une pièce émise, qui ouvre le panneau (aria-expanded, aria-controls).
    const bouton = ligne.getByRole('button', { name: `Transmissions de ${libelle}`, exact: true });
    await expect(bouton).toHaveAttribute('aria-expanded', 'false');
    await expect(bouton).toHaveAttribute('aria-controls', 'transmissions-facture');
    await bouton.click();
    await expect(bouton).toHaveAttribute('aria-expanded', 'true');
    const zone = panneau(page, libelle);
    await expect(zone.getByRole('heading', { name: `Transmissions de ${libelle}`, exact: true })).toBeVisible();
    await expect(zone.getByText(NOTE_SAISIE, { exact: true })).toBeVisible();
    await expect(zone.getByText('Aucune transmission notée.', { exact: true })).toBeVisible();
    const formulaire = formulaireSaisie(zone);
    const canal = formulaire.getByLabel('Canal');
    const date = formulaire.getByLabel('Date de la transmission');
    const noter = formulaire.getByRole('button', { name: 'Noter la transmission', exact: true });
    // Liste fermée des canaux, en français (choix 1) ; date vide par défaut, au format JJ-MM-AAAA indiqué (N-989-8 de l'avis sur
    // #989 ; lecture écartée : la date du jour préremplie). Aucune transmission : pas de rappel des doubles (N-989-7).
    await expect(canal.locator('option')).toHaveText(OPTIONS_CANAL);
    await expect(canal).toHaveValue('');
    await expect(date).toHaveValue('');
    await expect(date).toHaveAttribute('placeholder', 'JJ-MM-AAAA');
    await expect(zone.getByText(RAPPEL_DOUBLE, { exact: true })).toHaveCount(0);

    // 2. Sans canal : refus de l'écran, rien n'est envoyé. Avec un canal et sans date (ou des espaces seuls) : refus de l'écran,
    // rien n'est envoyé (N-989-8).
    await noter.click();
    await expect(formulaire.getByRole('alert')).toHaveText(CANAL_ABSENT);
    expect(ecritures, 'aucune écriture sans canal').toEqual([]);
    await canal.selectOption({ label: 'Courrier' });
    for (const saisie of ['', '   ']) {
      await date.fill(saisie);
      await noter.click();
      await expect(formulaire.getByRole('alert'), `date « ${saisie} »`).toHaveText(DATE_ABSENTE);
    }
    expect(ecritures, 'aucune écriture sans date').toEqual([]);

    // 3. Refus du serveur, affichés tels quels : date mal formée, date d'avant l'émission, date de demain ; rien n'est écrit.
    await canal.selectOption({ label: 'Courrier' });
    for (const [saisie, refus] of [
      [`31-02-${aujourdhui.slice(6)}`, REFUS_DATE],
      [decaler(aujourdhui, -1), refusAvantEmission(aujourdhui)],
      [decaler(aujourdhui, 1), refusFuture(aujourdhui)],
    ] as const) {
      await date.fill(saisie);
      const reponse = await cliquerEtAttendre(page, noter, cheminTransmissions);
      expect(reponse.status(), saisie).toBe(400);
      await expect(formulaire.getByRole('alert'), saisie).toHaveText(refus);
      await expect(zone.getByText('Aucune transmission notée.', { exact: true })).toBeVisible();
    }
    expect((await a.lire<{ transmissions: Transmission[] }>(`/factures/${facture.id}/transmissions`)).transmissions, 'aucune transmission écrite par un refus').toEqual([]);

    // 4. Transmission par courrier, datée du jour : notée, listée, sans avertissement ni pastille (même jour que l'émission) ;
    // canal et date vidés pour la saisie suivante (N-989-8) ; le rappel des doubles apparaît (N-989-7).
    await date.fill(aujourdhui);
    const reponse = await cliquerEtAttendre(page, noter, cheminTransmissions);
    expect(reponse.status(), await reponse.text()).toBe(201);
    await expect(formulaire.getByRole('status')).toHaveText(`Transmission de ${libelle} notée.`);
    await expect(formulaire.getByRole('alert')).toHaveCount(0);
    await expect(canal, 'canal remis à « Choisir… » après la saisie').toHaveValue('');
    await expect(date, 'date vidée après la saisie').toHaveValue('');
    await expect(formulaire.getByText(RAPPEL_DOUBLE, { exact: true }), 'rappel des doubles après une transmission notée').toBeVisible();
    const [lue] = (await a.lire<{ transmissions: Transmission[] }>(`/factures/${facture.id}/transmissions`)).transmissions;
    expect(lue && [lue.canal, lue.dateTransmission, lue.apresEmission, lue.avertissement, lue.auteurNom, lue.annulation])
      .toEqual(['COURRIER', isoDe(aujourdhui), false, null, admin.name, null]);
    const element = elements(zone);
    await expect(element).toHaveCount(1);
    // « Transmise le JJ-MM-AAAA par courrier ; notée le JJ-MM-AAAA HH:MM par <auteur> » : l'heure de saisie au fuseau de la société.
    await expect(element.locator('p').first()).toHaveText(`Transmise le ${aujourdhui} par courrier ; notée le ${heureSociete(lue.createdAt)} par ${admin.name}`);
    await expect(element.getByText('Transmise après le jour de son émission')).toHaveCount(0);
    await expect(element.getByText(/^Avertissement confirmé/)).toHaveCount(0);
    await expect(element.locator('p').first()).not.toHaveClass(/line-through/);
    await sansCodeNiDateIso(zone);

    // 5. Annulation : un motif trop court est refusé par l'écran, sans envoi ; « Garder la transmission » referme le formulaire.
    const annuler = element.getByRole('button', { name: `Annuler la transmission du ${aujourdhui}`, exact: true });
    await expect(annuler).toHaveText('Annuler cette transmission');
    await annuler.click();
    const formAnnulation = zone.getByRole('form', { name: 'Annuler la transmission' });
    const motif = formAnnulation.getByLabel('Motif de l’annulation (obligatoire)');
    await motif.fill('  ab  ');
    const avantMotifCourt = ecritures.length;
    await formAnnulation.getByRole('button', { name: 'Confirmer l’annulation', exact: true }).click();
    await expect(zone.getByRole('alert')).toHaveText(MOTIF_INVALIDE);
    expect(ecritures.length, 'aucun envoi pour un motif trop court').toBe(avantMotifCourt);
    await formAnnulation.getByRole('button', { name: 'Garder la transmission', exact: true }).click();
    await expect(formAnnulation).toHaveCount(0);
    await expect(annuler).toBeVisible();
    // Motif valide : annulée, elle reste listée, barrée, avec son motif, son auteur et l'heure de l'annulation.
    await annuler.click();
    await motif.fill('TEST Saisie en double K2D');
    const reponseAnnulation = await cliquerEtAttendre(page, formAnnulation.getByRole('button', { name: 'Confirmer l’annulation', exact: true }), `${cheminTransmissions}/${lue.id}/annulation`);
    expect(reponseAnnulation.status(), await reponseAnnulation.text()).toBe(200);
    await expect(zone.getByRole('status')).toHaveText(ANNULEE);
    const [annulee] = (await a.lire<{ transmissions: Transmission[] }>(`/factures/${facture.id}/transmissions`)).transmissions;
    expect(annulee.id).toBe(lue.id);
    expect(annulee.annulation && [annulee.annulation.motif, annulee.annulation.parNom]).toEqual(['TEST Saisie en double K2D', admin.name]);
    await expect(element).toHaveCount(1);
    await expect(element.locator('p').first()).toHaveClass(/line-through/);
    await expect(element.locator('p').first()).toHaveText(`Transmise le ${aujourdhui} par courrier ; notée le ${heureSociete(lue.createdAt)} par ${admin.name}`);
    await expect(element.locator('p').nth(1)).toHaveText(`Annulée le ${heureSociete(annulee.annulation!.le)} par ${admin.name} : TEST Saisie en double K2D`);
    await expect(element.getByRole('button', { name: /^Annuler la transmission du / })).toHaveCount(0);
    // La seule transmission est annulée : plus de rappel des doubles (lecture écartée : les annulées comptées).
    await expect(zone.getByText(RAPPEL_DOUBLE, { exact: true }), 'aucun rappel quand la seule transmission est annulée').toHaveCount(0);
    await sansCodeNiDateIso(zone);

    // 6. Relue après un rechargement : la même transmission, toujours barrée, sans rappel des doubles.
    await page.reload({ waitUntil: 'networkidle' });
    const ligneRelue = await ligneDe(page, client.raisonSociale, facture.numero!);
    await ligneRelue.getByRole('button', { name: `Transmissions de ${libelle}`, exact: true }).click();
    const zoneRelue = panneau(page, libelle);
    await expect(elements(zoneRelue)).toHaveCount(1);
    await expect(elements(zoneRelue).locator('p').first()).toHaveClass(/line-through/);
    await expect(elements(zoneRelue).locator('p').nth(1)).toHaveText(`Annulée le ${heureSociete(annulee.annulation!.le)} par ${admin.name} : TEST Saisie en double K2D`);
    await expect(zoneRelue.getByText(RAPPEL_DOUBLE, { exact: true })).toHaveCount(0);
    // « Fermer » referme le panneau.
    await zoneRelue.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(zoneRelue).toHaveCount(0);
    await expect(ligneRelue.getByRole('button', { name: `Transmissions de ${libelle}`, exact: true })).toHaveAttribute('aria-expanded', 'false');
  } finally {
    await retablirSociete(a, societe);
  }
});

test('écran Factures : pour un client « B2B France » à partir de la date d’obligation, un canal hors plateforme affiche l’avertissement, que l’administration confirme avec sa raison obligatoire (refusée par l’écran si trop courte, effacée quand le canal ou la date changent) ; la transmission garde l’avertissement et la raison, affichés dans la liste ; la plateforme agréée n’en appelle aucun', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const a = outilsApi(request, session.token);
  const societe = await lireSociete(a);
  try {
    const aujourdhui = dateDuJour();
    // Date d'obligation de la société : aujourd'hui, jour d'émission de la pièce (avertissement daté, choix 6). Rétablie après.
    await a.envoyer('put', '/company', { optionDebits: false, dateObligation: aujourdhui });
    const suffixe = suffixeUnique();
    const admin = await a.envoyer<Compte>('post', '/users', { email: `k2d.avertissement.${suffixe}@iris.test`, name: `K2D Avertissement ${suffixe}`, role: 'ADMIN' });
    // Client « B2B France » (type par défaut), identifié, avec son site de facturation (fixture creerClient).
    const client = await creerClient(`transmission B2B K2D ${suffixe}`);
    const facture = await factureEmise(a, client.id, `K2D avertissement ${suffixe}`);
    const libelle = `la facture ${facture.numero}`;
    const cheminTransmissions = `/api/factures/${facture.id}/transmissions`;
    const corpsEnvoyes: Record<string, unknown>[] = [];

    const page = await connexion(admin);
    page.on('request', (r) => { if (r.method() === 'POST' && new URL(r.url()).pathname === cheminTransmissions) corpsEnvoyes.push(r.postDataJSON()); });
    await ouvrirFactures(page);
    const ligne = await ligneDe(page, client.raisonSociale, facture.numero!);
    await ligne.getByRole('button', { name: `Transmissions de ${libelle}`, exact: true }).click();
    const zone = panneau(page, libelle);
    const formulaire = formulaireSaisie(zone);
    const canal = formulaire.getByLabel('Canal');
    const date = formulaire.getByLabel('Date de la transmission');
    const noter = formulaire.getByRole('button', { name: 'Noter la transmission', exact: true });
    const confirmer = formulaire.getByRole('button', { name: 'Confirmer et noter la transmission', exact: true });
    const raison = formulaire.getByLabel(LIBELLE_RAISON);
    const texte = avertissementB2bFrance(aujourdhui);
    const raisonTexte = `TEST K2E plateforme agréée du client indisponible ${suffixe}`;

    // 1. Courriel envoyé hors d'Iris, daté du jour (champ vide par défaut, N-989-8) : 409, l'avertissement daté s'affiche, avec le
    // champ de la raison, vide (K-2e) ; « Noter la transmission » attend la confirmation.
    await expect(date).toHaveValue('');
    await expect(raison, 'aucun champ de raison sans avertissement').toHaveCount(0);
    await canal.selectOption({ label: 'Courriel envoyé hors d’Iris' });
    await date.fill(aujourdhui);
    let reponse = await cliquerEtAttendre(page, noter, cheminTransmissions);
    expect(reponse.status()).toBe(409);
    expect(await reponse.json()).toMatchObject({ code: 'AVERTISSEMENT_A_CONFIRMER', avertissement: texte });
    await expect(formulaire.getByRole('alert')).toHaveText([texte]);
    await expect(raison).toBeVisible();
    await expect(raison).toHaveValue('');
    await expect(raison).toHaveAttribute('placeholder', 'De 3 à 500 caractères');
    await expect(confirmer).toBeEnabled();
    await expect(noter).toBeDisabled();
    expect((await a.lire<{ transmissions: Transmission[] }>(`/factures/${facture.id}/transmissions`)).transmissions, 'rien d’écrit avant la confirmation').toEqual([]);
    // 2. Changer de canal, ou de date, efface l'avertissement, qui ne vaut que pour la saisie qui l'a fait naître, et la raison
    // saisie (K-2e) : l'avertissement suivant repart d'une raison vide.
    await raison.fill(raisonTexte);
    await canal.selectOption({ label: 'Courrier' });
    await expect(formulaire.getByRole('alert')).toHaveCount(0);
    await expect(raison, 'canal changé : champ de la raison retiré').toHaveCount(0);
    await expect(noter).toBeEnabled();
    reponse = await cliquerEtAttendre(page, noter, cheminTransmissions);
    expect(reponse.status()).toBe(409);
    await expect(formulaire.getByRole('alert')).toHaveText([texte]);
    await expect(raison, 'canal changé : raison effacée').toHaveValue('');
    await raison.fill(raisonTexte);
    await date.fill('');
    await expect(formulaire.getByRole('alert'), 'date changée : avertissement effacé').toHaveCount(0);
    await date.fill(aujourdhui);
    reponse = await cliquerEtAttendre(page, noter, cheminTransmissions);
    expect(reponse.status()).toBe(409);
    await expect(formulaire.getByRole('alert')).toHaveText([texte]);
    await expect(raison, 'date changée : raison effacée').toHaveValue('');
    // 3. Raison vide, de deux caractères après retrait des espaces, ou qui porte une tabulation (caractère de contrôle) : refus de
    // l'écran sous l'avertissement, qui reste affiché ; rien n'est envoyé (K-2e). Le champ tient sur une ligne, comme le motif
    // d'une annulation : Entrée n'y insère pas de retour à la ligne, que la règle refuserait, et n'envoie rien.
    const envoisAvantRaison = corpsEnvoyes.length;
    await expect(raison, 'champ d’une ligne').toHaveJSProperty('tagName', 'INPUT');
    await raison.fill('Plateforme indisponible');
    await raison.press('Enter');
    await expect(raison, 'Entrée : aucun retour à la ligne').toHaveValue('Plateforme indisponible');
    for (const saisie of ['', '  ab  ', 'Plateforme\tindisponible']) {
      await raison.fill(saisie);
      await confirmer.click();
      await expect(formulaire.getByRole('alert'), `raison ${JSON.stringify(saisie)}`).toHaveText([texte, REFUS_RAISON_ECRAN]);
      await expect(confirmer).toBeEnabled();
    }
    expect(corpsEnvoyes.length, 'aucun envoi pour une raison invalide').toBe(envoisAvantRaison);
    // 4. Confirmation : la saisie est renvoyée avec le texte exact de l'avertissement et la raison sans ses espaces de bord, et
    // notée avec eux.
    await raison.fill(`   ${raisonTexte}  `);
    reponse = await cliquerEtAttendre(page, confirmer, cheminTransmissions);
    expect(reponse.status(), await reponse.text()).toBe(201);
    expect(corpsEnvoyes.at(-1)).toEqual({ canal: 'COURRIER', dateTransmission: aujourdhui, avertissementConfirme: texte, raisonAvertissement: raisonTexte });
    expect(corpsEnvoyes.slice(0, -1).every((corps) => !('avertissementConfirme' in corps) && !('raisonAvertissement' in corps)), 'aucune confirmation ni raison envoyée avant le clic').toBe(true);
    await expect(formulaire.getByRole('status')).toHaveText(`Transmission de ${libelle} notée.`);
    await expect(formulaire.getByRole('alert')).toHaveCount(0);
    await expect(raison, 'champ de la raison retiré après la saisie confirmée').toHaveCount(0);
    await expect(canal, 'canal vidé après la saisie confirmée').toHaveValue('');
    await expect(date, 'date vidée après la saisie confirmée').toHaveValue('');
    const [courrier] = (await a.lire<{ transmissions: Transmission[] }>(`/factures/${facture.id}/transmissions`)).transmissions;
    expect([courrier.canal, courrier.avertissement, courrier.raisonAvertissement, courrier.auteurNom]).toEqual(['COURRIER', texte, raisonTexte, admin.name]);
    await expect(elements(zone)).toHaveCount(1);
    await expect(elements(zone).first().locator('p').nth(1)).toHaveText(`Avertissement confirmé à la saisie : ${texte}`);
    await expect(elements(zone).first().locator('p').nth(2), 'la raison suit l’avertissement confirmé').toHaveText(ligneRaison(raisonTexte));
    await expect(formulaire.getByText(RAPPEL_DOUBLE, { exact: true }), 'rappel des doubles après la première transmission').toBeVisible();

    // 5. Plateforme agréée : la date n'est pas reprise de la saisie précédente (refus de l'écran, rien n'est envoyé) ; datée du jour,
    // aucun avertissement ni raison, notée d'emblée ; la plus récente s'affiche en tête.
    await canal.selectOption({ label: 'Plateforme agréée' });
    const envoisAvant = corpsEnvoyes.length;
    await noter.click();
    await expect(formulaire.getByRole('alert')).toHaveText(DATE_ABSENTE);
    expect(corpsEnvoyes.length, 'aucun envoi sans date').toBe(envoisAvant);
    await date.fill(aujourdhui);
    reponse = await cliquerEtAttendre(page, noter, cheminTransmissions);
    expect(reponse.status(), await reponse.text()).toBe(201);
    expect(corpsEnvoyes.at(-1)).toEqual({ canal: 'PLATEFORME_AGREEE', dateTransmission: aujourdhui });
    await expect(formulaire.getByRole('alert')).toHaveCount(0);
    const lues = (await a.lire<{ transmissions: Transmission[] }>(`/factures/${facture.id}/transmissions`)).transmissions;
    expect(lues.map((t) => [t.canal, t.avertissement, t.raisonAvertissement])).toEqual([['PLATEFORME_AGREEE', null, null], ['COURRIER', texte, raisonTexte]]);
    await expect(elements(zone)).toHaveCount(2);
    await expect(elements(zone).first().locator('p').first()).toHaveText(`Transmise le ${aujourdhui} par plateforme agréée ; notée le ${heureSociete(lues[0].createdAt)} par ${admin.name}`);
    await expect(elements(zone).first().getByText(/^Avertissement confirmé/)).toHaveCount(0);
    await expect(elements(zone).first().getByText(/^Raison de la transmission/)).toHaveCount(0);
    await expect(elements(zone).nth(1).locator('p').first()).toHaveText(`Transmise le ${aujourdhui} par courrier ; notée le ${heureSociete(courrier.createdAt)} par ${admin.name}`);
    await expect(elements(zone).nth(1).locator('p').nth(2)).toHaveText(ligneRaison(raisonTexte));
    await sansCodeNiDateIso(zone);

    // 6. Relue après un rechargement : l'avertissement confirmé et sa raison restent affichés sous la transmission par courrier.
    await page.reload({ waitUntil: 'networkidle' });
    const ligneRelue = await ligneDe(page, client.raisonSociale, facture.numero!);
    await ligneRelue.getByRole('button', { name: `Transmissions de ${libelle}`, exact: true }).click();
    const zoneRelue = panneau(page, libelle);
    await expect(elements(zoneRelue)).toHaveCount(2);
    await expect(elements(zoneRelue).nth(1).locator('p').nth(1)).toHaveText(`Avertissement confirmé à la saisie : ${texte}`);
    await expect(elements(zoneRelue).nth(1).locator('p').nth(2)).toHaveText(ligneRaison(raisonTexte));
  } finally {
    await retablirSociete(a, societe);
  }
});

test('facturation automatique : « Noter la transmission » d’une facture émise par Iris, dans la liste à transmettre, la sort de la liste et fait paraître le rappel des doubles ; la transmission annulée, la facture y revient et le rappel disparaît', async ({ connexion, request, session }) => {
  test.slow();
  await horsDuPassageDeMinuit();
  const a = outilsApi(request, session.token);
  const societe = await lireSociete(a);
  const calendrierOrigine = await a.lire<Calendrier>('/parametres');
  expect(Array.isArray(calendrierOrigine.joursOuvres) && Array.isArray(calendrierOrigine.joursFeries), 'GET /api/parametres rend le calendrier').toBe(true);
  try {
    const aujourdhui = dateDuJour();
    await a.envoyer('put', '/company', { optionDebits: false });
    // Réglage vide au départ, puis tous les jours ouvrés (aujourd'hui l'est, quel que soit le jour du parcours), puis activé.
    await a.envoyer('put', '/parametres', { facturationAutomatique: false });
    await a.envoyer('put', '/parametres', { joursOuvres: [1, 2, 3, 4, 5, 6, 7], joursFeries: [] });
    await a.envoyer('put', '/parametres', { facturationAutomatique: true });
    const suffixe = suffixeUnique();
    const admin = await a.envoyer<Compte>('post', '/users', { email: `k2d.liste.${suffixe}@iris.test`, name: `K2D Liste ${suffixe}`, role: 'ADMIN' });
    const client = await clientDeType(request, a, session.token, 'ASSOCIATION', `facturation automatique K2D ${suffixe}`);
    const libelleContrat = `Télésurveillance K2D ${suffixe}`;
    const contrat = await a.envoyer<{ id: string }>('post', '/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: libelleContrat, dateDebut: aujourdhui, periodiciteFacturationMois: 1, terme: 'A_ECHOIR', dureeEngagementMois: null, tauxRemise: null, preavisMois: 1,
      lignes: [{ designation: `Ligne ${libelleContrat}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '310', periodePrix: 'MOIS', tauxTva: '20', dateDebut: aujourdhui }],
    });
    // Passage lancé par l'API : la facture de la période du jour, créée et émise par Iris, à transmettre.
    const { etat } = await a.envoyer<{ etat: Etat }>('post', '/contrats-recurrents/facturation-automatique/passages', {}, 201);
    const aTransmettre = etat.facturesAEnvoyer.filter((f) => f.contrat?.id === contrat.id);
    expect(aTransmettre, 'une facture d’Iris à transmettre pour le contrat').toHaveLength(1);
    const [facture] = aTransmettre;
    expect(facture.numero, 'facture numérotée').toBeTruthy();
    const libelle = `la facture ${facture.numero}`;

    const page = await connexion(admin);
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const section = page.getByRole('region', { name: 'Facturation automatique' });
    const bloc = section.locator('div', { has: page.getByRole('heading', { level: 3, name: TITRE_FACTURES_A_TRANSMETTRE, exact: true }) });
    const rang = bloc.locator('li').filter({ hasText: libelleContrat });
    await expect(rang).toHaveCount(1);
    await expect(rang.locator(':scope > span').first()).toHaveText(`${facture.numero} du ${aujourdhui} · ${client.raisonSociale} · ${libelleContrat}`);
    // 1. Bouton de la facture, nommé par son numéro, qui ouvre le panneau des transmissions de la pièce.
    const bouton = rang.getByRole('button', { name: `Noter la transmission de ${libelle}`, exact: true });
    await expect(bouton).toHaveText('Noter la transmission');
    await expect(bouton).toHaveAttribute('aria-expanded', 'false');
    await bouton.click();
    await expect(bouton).toHaveAttribute('aria-expanded', 'true');
    const zone = panneau(page, libelle);
    await expect(zone.getByText('Aucune transmission notée.', { exact: true })).toBeVisible();
    const formulaire = formulaireSaisie(zone);
    // Date vide par défaut (N-989-8 de l'avis sur #989) ; aucun rappel des doubles avant la première transmission (N-989-7).
    await expect(formulaire.getByLabel('Date de la transmission')).toHaveValue('');
    await expect(zone.getByText(RAPPEL_DOUBLE, { exact: true })).toHaveCount(0);
    // 2. Remise en main propre, datée du jour : la facture sort de la liste à transmettre ; le panneau reste ouvert, avec le
    // rappel des doubles.
    await formulaire.getByLabel('Canal').selectOption({ label: 'Remise en main propre' });
    await formulaire.getByLabel('Date de la transmission').fill(aujourdhui);
    const reponse = await cliquerEtAttendre(page, formulaire.getByRole('button', { name: 'Noter la transmission', exact: true }), `/api/factures/${facture.id}/transmissions`);
    expect(reponse.status(), await reponse.text()).toBe(201);
    await expect(formulaire.getByRole('status')).toHaveText(`Transmission de ${libelle} notée.`);
    await expect(rang).toHaveCount(0);
    await expect(elements(zone)).toHaveCount(1);
    await expect(elements(zone).locator('p').first()).toHaveText(new RegExp(`^Transmise le ${aujourdhui} par remise en main propre ; notée le ${aujourdhui} \\d{2}:\\d{2} par K2D Liste ${suffixe}$`));
    expect((await a.lire<Etat>('/contrats-recurrents/facturation-automatique')).facturesAEnvoyer.map((f) => f.id), 'facture sortie de la liste de l’API').not.toContain(facture.id);
    await expect(formulaire.getByText(RAPPEL_DOUBLE, { exact: true })).toBeVisible();
    // 3. Transmission annulée (saisie par erreur) : la facture revient dans la liste à transmettre ; plus de rappel des doubles.
    await elements(zone).getByRole('button', { name: `Annuler la transmission du ${aujourdhui}`, exact: true }).click();
    const formAnnulation = zone.getByRole('form', { name: 'Annuler la transmission' });
    await formAnnulation.getByLabel('Motif de l’annulation (obligatoire)').fill('TEST Remise notée sur la mauvaise facture K2D');
    const transmissionId = (await a.lire<{ transmissions: Transmission[] }>(`/factures/${facture.id}/transmissions`)).transmissions[0].id;
    const annulation = await cliquerEtAttendre(page, formAnnulation.getByRole('button', { name: 'Confirmer l’annulation', exact: true }), `/api/factures/${facture.id}/transmissions/${transmissionId}/annulation`);
    expect(annulation.status(), await annulation.text()).toBe(200);
    await expect(zone.getByRole('status')).toHaveText(ANNULEE);
    await expect(rang).toHaveCount(1);
    await expect(elements(zone).locator('p').first()).toHaveClass(/line-through/);
    await expect(zone.getByText(RAPPEL_DOUBLE, { exact: true }), 'aucun rappel quand la seule transmission est annulée').toHaveCount(0);
    expect((await a.lire<Etat>('/contrats-recurrents/facturation-automatique')).facturesAEnvoyer.map((f) => f.id), 'facture revenue dans la liste de l’API').toContain(facture.id);
    await sansCodeNiDateIso(zone);
  } finally {
    // État partagé rétabli : réglage vide, factures d'Iris notées transmises (plateforme agréée, sans avertissement), option pour
    // les débits, date d'obligation et calendrier d'origine.
    await a.envoyer('put', '/parametres', { facturationAutomatique: false });
    for (const f of (await a.lire<Etat>('/contrats-recurrents/facturation-automatique')).facturesAEnvoyer) {
      await a.envoyer('post', `/factures/${f.id}/transmissions`, { canal: 'PLATEFORME_AGREEE', dateTransmission: dateDuJour() }, 201);
    }
    await a.envoyer('put', '/parametres', { joursOuvres: calendrierOrigine.joursOuvres, joursFeries: calendrierOrigine.joursFeries });
    await retablirSociete(a, societe);
  }
});

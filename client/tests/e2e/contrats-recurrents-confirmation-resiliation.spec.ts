import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-3b-3 : canal de la résiliation d'un contrat récurrent et confirmation notée (code de la consommation,
// art. L215-1-1 ; report de N5 de l'audit de #1000 vers K-3b, issue #995). Les quatre cartes posées à Nelson le 24-12-2026 sont
// sans réponse : le lot applique l'option recommandée de chacune (choix par défaut, à confirmer) : canal dans une liste fixe et
// obligatoire ; alerte pour un client consommateur ou non-professionnel seulement ; trace gardée jusqu'à la fin du contrat plus
// cinq ans ; l'alerte rappelle la condition de l'article L215-1-1 (contrat conclu par voie électronique). Textes d'écran : choix
// d'affichage par défaut, à confirmer, relevés tels que le code les écrit (commit a3123f58) ; depuis le commit 3e32040d, l'alerte
// A, l'aide de la section et le libellé « Remise en main propre contre décharge » sont mot pour mot ceux de l'avis de
// l'expert-comptable sur la PR #1029 (N-1029-1, R-1029-1, N-1029-2), le libellé de la date d'envoi et l'ordre des lignes (canal
// juste après la réception, sur la fiche et dans l'historique) ceux de N2 du contrôle de cohérence.
//
// Cadrage K-3b-3 v2, critère E2E : « noter une résiliation avec canal (et AUTRE + précision), voir « Reçue par » sur la fiche ;
// bloc « Résiliations à confirmer » de la liste ; noter une confirmation, voir l'état « Confirmation notée », annuler la
// confirmation ». Parcours critique (document de preuve donné au client, droits), dans Chromium, par l'assistante technique
// (mêmes droits que le registre) :
//  1. un abonnement d'un client « Particulier », sans engagement ni préavis : la résiliation du client se note depuis la fiche ;
//     sans canal, l'écran le demande ; une date d'envoi postérieure à la réception est refusée par l'écran ; notée avec une
//     lettre recommandée envoyée la veille, la fiche montre « Reçue par » et la date d'envoi en JJ-MM-AAAA, l'historique aussi ;
//     la section « Confirmation de la résiliation au client » dit « À confirmer », avec l'alerte du serveur (texte A, condition
//     de l'article L215-1-1) ;
//  2. le registre montre le bloc « Résiliations à confirmer (N) », avec le contrat, son client, le dernier jour du service et
//     l'alerte ; le lien mène à la fiche ;
//  3. une confirmation datée de la veille de la réception est refusée par le serveur (texte affiché, saisie gardée, rien
//     d'écrit) ; datée du jour, par courriel, avec une référence : l'état devient « Confirmation notée », l'alerte disparaît, la
//     confirmation est listée « En vigueur » ; le contrat quitte le bloc du registre ;
//  4. la confirmation s'annule avec un motif : elle reste listée, « Annulée le … par … : motif » ; l'état revient « À confirmer »,
//     avec l'alerte, et le contrat revient dans le bloc du registre ;
//  5. un second abonnement du même client : canal « Autre » ; la précision n'apparaît que pour lui, une précision de deux
//     caractères est refusée par l'écran ; notée, la fiche montre « Reçue par » « Autre : <précision> ».
// Données propres au fichier (client, compte et contrats créés ici, nommés avec un suffixe unique) : aucun autre parcours n'en
// dépend ; le bloc du registre peut lister des contrats d'autres parcours ou d'un passage précédent sur une base conservée, d'où
// des attendus portés sur les seuls contrats de ce fichier.

// --- Dates du parcours, au jour de la société (fixtures.dateDuJour, Europe/Paris) ---
const isoDe = (jjmmaaaa: string) => `${jjmmaaaa.slice(6, 10)}-${jjmmaaaa.slice(3, 5)}-${jjmmaaaa.slice(0, 2)}`;
const fr = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const decalerJours = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00.000Z`) + n * 86_400_000).toISOString().slice(0, 10);
const premierDuMois = (iso: string, n: number) => {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 10);
};

// Alerte du serveur (texteAlerteConfirmation, texte A : R-K3b3-1 de l'avis de l'expert-comptable sur le cadrage, condition de
// l'article L215-1-1 rappelée, texte de N-1029-1 de l'avis sur la PR #1029 mot pour mot ; carte « Signez-vous des contrats par
// voie électronique ? » sans réponse, option recommandée « Je ne sais pas » appliquée, choix par défaut, à confirmer). Lecture
// écartée : une alerte sans sa condition, qui imposerait la confirmation à toute société.
const ALERTE_A = (reception: string, fin: string) => `Résiliation reçue le ${fr(reception)} d’un client consommateur ou non-professionnel, sans confirmation notée. Si le contrat a été conclu par voie électronique, ou si, le jour de la résiliation, la société proposait aux consommateurs de conclure des contrats par voie électronique, confirmez au client la réception de sa résiliation et informez-le, sur un support durable et dans des délais raisonnables, de la date à laquelle le contrat prend fin (dernier jour du service : le ${fr(fin)}) et des effets de la résiliation (code de la consommation, art. L215-1-1). Notez ensuite la confirmation.`;
// Aide de la section (R-1029-1 de l'avis sur la PR #1029, mot pour mot).
const AIDE_CONFIRMATION = 'Iris n’envoie rien : confirmez au client, hors d’Iris, la réception de sa résiliation, le dernier jour du service et les effets de la résiliation, par lettre ou par courriel, puis notez l’envoi. Seule la dernière confirmation notée fait foi : si la date d’effet est corrigée, une nouvelle confirmation se note, même pour une date déjà annoncée auparavant.';
const CHAMP_DATE_ENVOI = 'Date d’envoi, facultative (JJ-MM-AAAA)';
const LETTRE_RECOMMANDEE = 'Lettre recommandée avec avis de réception (papier ou électronique)';

// --- Écran ---
const bouton = (portee: Page | Locator, nom: string) => portee.getByRole('button', { name: nom, exact: true });
const formulaireNoter = (page: Page) => page.getByRole('form', { name: 'Noter une résiliation' });
const champ = (portee: Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
const listeCanal = (f: Locator) => f.getByRole('combobox', { name: 'Canal de réception de la résiliation', exact: true });
const blocResiliation = (page: Page) => page.locator('div[aria-labelledby="titre-resiliation"]');
const definitions = (portee: Locator) => portee.locator('dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? '']));
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
const sectionConfirmation = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: 'Confirmation de la résiliation au client', exact: true }) });
const formulaireConfirmation = (page: Page) => sectionConfirmation(page).getByRole('form', { name: 'Noter une confirmation de la résiliation' });
// Rangées du tableau des confirmations : [dernier jour annoncé, date d'envoi, canal, référence, notée, état], textes affichés.
const confirmations = (page: Page) => sectionConfirmation(page).getByRole('table', { name: 'Confirmations de la résiliation notées' }).locator('tbody tr')
  .evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td as HTMLElement).innerText.replace(/\s+/g, ' ').trim())));
const blocRegistre = (page: Page) => page.locator('section[aria-labelledby="titre-resiliations-a-confirmer"]');
const echapper = (texte: string) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Requêtes POST envoyées à un chemin exact (et non à ses sous-chemins : /resiliation ne compte pas /resiliation/confirmations).
const ecoute = (page: Page, chemin: string) => {
  const envois: Record<string, unknown>[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === `/api${chemin}`) envois.push(JSON.parse(r.postData() || '{}'));
  });
  return envois;
};

type Contrat = { id: string; libelle: string };

test.describe('confirmation de la résiliation d’un contrat récurrent (K-3b-3, L215-1-1)', () => {
  test('client particulier : la résiliation se note avec son canal (« Reçue par » et date d’envoi sur la fiche et dans l’historique) ; « À confirmer » avec l’alerte, sur la fiche et dans le bloc du registre ; une confirmation datée avant la réception est refusée ; notée, « Confirmation notée » sans alerte et le contrat quitte le bloc ; annulée avec un motif, elle reste listée et l’alerte revient', async ({ connexion, request, session }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async <T>(path: string, data: object, statut = 201): Promise<T> => {
      const reponse = await request.post(`${api}${path}`, { headers, data });
      expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
      return reponse.json() as Promise<T>;
    };
    const lire = async <T>(path: string): Promise<T> => {
      const reponse = await request.get(`${api}${path}`, { headers });
      expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(200);
      return reponse.json() as Promise<T>;
    };
    const aujourdhui = isoDe(dateDuJour());
    const hier = decalerJours(aujourdhui, -1);
    const demain = decalerJours(aujourdhui, 1);
    const effet = decalerJours(aujourdhui, 20);
    const debut = premierDuMois(aujourdhui, -2);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await envoyer<{ id: string; raisonSociale: string }>('/clients', { raisonSociale: `E2E particulier K3B3 ${suffixe}`, typeClient: 'PARTICULIER' });
    const contrat = await envoyer<Contrat>('/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement à confirmer K3B3 ${suffixe}`, dateDebut: fr(debut), periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
      dureeEngagementMois: null, preavisMois: 0, regimeConsommateur: true,
      lignes: [{ designation: `Télésurveillance K3B3 ${suffixe}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '30', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut) }],
    });
    const assistante = await envoyer<{ id: string; name: string }>('/users', { email: `k3b3.at.${suffixe}@iris.test`, name: `Assistante confirmation K3B3 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });
    const nombreConfirmations = async () => (await lire<{ confirmations: unknown[] }>(`/contrats-recurrents/${contrat.id}/resiliation/confirmations`)).confirmations.length;

    // 1. Résiliation du client notée depuis la fiche, avec son canal.
    const page = await connexion(assistante);
    const envoisResiliation = ecoute(page, `/contrats-recurrents/${contrat.id}/resiliation`);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: contrat.libelle })).toBeVisible();
    // Sans résiliation : aucune section de confirmation.
    await expect(sectionConfirmation(page)).toHaveCount(0);
    await bouton(page, 'Noter une résiliation').click();
    const f = formulaireNoter(page);
    await expect(f).toBeVisible();
    await f.getByRole('radio', { name: 'Le client', exact: true }).check();
    await f.getByRole('combobox', { name: 'Nature', exact: true }).selectOption('ORDINAIRE');
    const motif = `Déménagement du client ${suffixe}`;
    await champ(f, 'Date de réception de la résiliation (JJ-MM-AAAA)').fill(fr(aujourdhui));
    await champ(f, 'Date d’effet (dernier jour du service, inclus) (JJ-MM-AAAA)').fill(fr(effet));
    await champ(f, 'Motif (obligatoire)').fill(motif);
    // Aucun canal choisi d'avance : la liste propose les sept canaux, en français, après « Choisir le canal ».
    await expect(listeCanal(f)).toHaveValue('');
    expect(await listeCanal(f).locator('option').allTextContents()).toEqual([
      'Choisir le canal', LETTRE_RECOMMANDEE, 'Lettre simple', 'Courriel', 'Remise en main propre contre décharge', 'Acte de commissaire de justice',
      'Fonctionnalité de résiliation en ligne', 'Autre',
    ]);
    await expect(f.getByRole('textbox', { name: 'Précision du canal (obligatoire)', exact: true })).toHaveCount(0);
    await bouton(f, 'Noter la résiliation').click();
    await expect(f.getByRole('alert')).toHaveText('Indiquez le canal de la résiliation.');
    await listeCanal(f).selectOption({ label: LETTRE_RECOMMANDEE });
    // Date d'envoi le lendemain de la réception : refusée par l'écran, sans requête.
    await champ(f, CHAMP_DATE_ENVOI).fill(fr(demain));
    await bouton(f, 'Noter la résiliation').click();
    await expect(f.getByRole('alert')).toHaveText('La date d’envoi de la résiliation ne peut pas suivre sa date de réception.');
    expect(envoisResiliation).toHaveLength(0);
    // Envoyée la veille de la réception : notée.
    await champ(f, CHAMP_DATE_ENVOI).fill(fr(hier));
    const note = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/resiliation` && r.request().method() === 'POST');
    await bouton(f, 'Noter la résiliation').click();
    expect((await note).status()).toBe(200);
    expect(envoisResiliation).toEqual([{ dateDemande: fr(aujourdhui), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: fr(effet), motif, canal: 'LETTRE_RECOMMANDEE', dateEnvoi: fr(hier) }]);
    await expect(f).toHaveCount(0);
    const fiche = await lire<Record<string, unknown>>(`/contrats-recurrents/${contrat.id}`);
    expect([fiche.resiliationCanal, fiche.resiliationCanalPrecision, fiche.resiliationEnvoyeeLe]).toEqual(['LETTRE_RECOMMANDEE', null, `${hier}T00:00:00.000Z`]);
    // Fiche : « Reçue par » et la date d'envoi, en JJ-MM-AAAA et en français, juste après la date de réception (N2).
    await expect(blocResiliation(page)).toBeVisible();
    expect(await definitions(blocResiliation(page))).toEqual([
      ['Date d’effet (dernier jour du service, inclus)', fr(effet)], ['Date de réception de la résiliation', fr(aujourdhui)],
      ['Reçue par', LETTRE_RECOMMANDEE], ['Date d’envoi de la résiliation', fr(hier)], ['Initiative', 'Le client'],
      ['Nature', 'Ordinaire, avec le préavis du contrat'], ['Motif', motif],
    ]);
    await expect(blocResiliation(page)).not.toContainText(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|LETTRE_RECOMMANDEE|CLIENT|ORDINAIRE|null/);
    // Historique : le canal et la date d'envoi dans l'entrée « Résiliation notée », juste après « Résiliation reçue le … » et
    // avant l'initiative (N2), puis le motif.
    const entree = historique(page).locator('li').nth(0);
    await expect(entree.locator('span').first()).toHaveText('Résiliation notée');
    await expect(entree.locator('p')).toHaveText([
      new RegExp(`^Résiliation notée · ${fr(aujourdhui)} \\d{2}:\\d{2} · ${echapper(assistante.name)}$`),
      `Résiliation reçue le ${fr(aujourdhui)} ; dernier jour du service : ${fr(effet)}`, `Reçue par : ${LETTRE_RECOMMANDEE}`,
      `Date d’envoi de la résiliation : ${fr(hier)}`, 'Initiative : le client ; nature : Ordinaire, avec le préavis du contrat', `Motif : ${motif}`,
    ]);
    // Section de la confirmation : « À confirmer », alerte du serveur (client particulier), aide, bouton de saisie.
    const section = sectionConfirmation(page);
    await expect(section).toBeVisible();
    await expect(section).toContainText(`État : À confirmer ; dernier jour du service noté : ${fr(effet)}`);
    await expect(section.getByRole('alert')).toHaveText(ALERTE_A(aujourdhui, effet));
    await expect(section).toContainText(AIDE_CONFIRMATION);
    await expect(section.getByRole('table', { name: 'Confirmations de la résiliation notées' })).toHaveCount(0);
    await expect(bouton(section, 'Noter une confirmation')).toBeVisible();

    // 2. Registre : le bloc « Résiliations à confirmer » liste le contrat, avec son client, le dernier jour et l'alerte.
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const bloc = blocRegistre(page);
    await expect(bloc.getByRole('heading', { level: 2 })).toHaveText(/^Résiliations à confirmer \(\d+\)$/);
    const element = bloc.locator('li').filter({ has: page.getByRole('link', { name: contrat.libelle, exact: true }) });
    await expect(element).toHaveCount(1);
    await expect(element.locator('p').first()).toHaveText(`${contrat.libelle} (${client.raisonSociale}) : à confirmer ; dernier jour du service : ${fr(effet)}`);
    await expect(element.getByRole('alert')).toHaveText(ALERTE_A(aujourdhui, effet));
    await expect(bloc).not.toContainText(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|A_CONFIRMER/);
    await element.getByRole('link', { name: contrat.libelle, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/contrats-recurrents/${contrat.id}$`));
    await expect(page.getByRole('heading', { level: 1, name: contrat.libelle })).toBeVisible();

    // 3. Confirmation : datée avant la réception, refusée par le serveur (saisie gardée, rien d'écrit) ; datée du jour, notée.
    const envoisConfirmation = ecoute(page, `/contrats-recurrents/${contrat.id}/resiliation/confirmations`);
    await bouton(sectionConfirmation(page), 'Noter une confirmation').click();
    const g = formulaireConfirmation(page);
    await expect(g).toBeVisible();
    await expect(g.getByRole('group', { name: 'Canal' }).getByRole('radio')).toHaveCount(2);
    for (const canal of ['Lettre', 'Courriel']) await expect(g.getByRole('radio', { name: canal, exact: true })).not.toBeChecked();
    // Saisie incomplète : un message de l'écran, sans requête.
    await bouton(g, 'Noter la confirmation').click();
    await expect(g.getByRole('alert')).toHaveText('La date d’envoi de la confirmation doit être valide au format JJ-MM-AAAA.');
    await champ(g, 'Date de l’envoi (JJ-MM-AAAA)').fill(fr(hier));
    await bouton(g, 'Noter la confirmation').click();
    await expect(g.getByRole('alert')).toHaveText('Choisissez le canal de la confirmation : lettre ou courriel.');
    expect(envoisConfirmation).toHaveLength(0);
    await g.getByRole('radio', { name: 'Courriel', exact: true }).check();
    const reference = `Objet : confirmation de résiliation ${suffixe}`;
    await champ(g, 'Référence (facultative)').fill(reference);
    const refus = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/resiliation/confirmations` && r.request().method() === 'POST');
    await bouton(g, 'Noter la confirmation').click();
    expect((await refus).status()).toBe(400);
    await expect(g.getByRole('alert')).toHaveText(`La confirmation ne peut pas être datée avant la réception de la résiliation, le ${fr(aujourdhui)}.`);
    await expect(champ(g, 'Date de l’envoi (JJ-MM-AAAA)')).toHaveValue(fr(hier));
    await expect(g.getByRole('radio', { name: 'Courriel', exact: true })).toBeChecked();
    await expect(champ(g, 'Référence (facultative)')).toHaveValue(reference);
    expect(await nombreConfirmations()).toBe(0);
    await champ(g, 'Date de l’envoi (JJ-MM-AAAA)').fill(fr(aujourdhui));
    const confirmation = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/resiliation/confirmations` && r.request().method() === 'POST');
    await bouton(g, 'Noter la confirmation').click();
    expect((await confirmation).status()).toBe(201);
    expect(envoisConfirmation).toEqual([
      { dateEnvoi: fr(hier), canal: 'COURRIEL', reference },
      { dateEnvoi: fr(aujourdhui), canal: 'COURRIEL', reference },
    ]);
    await expect(g).toHaveCount(0);
    // « Confirmation notée », sans alerte ni bouton de saisie ; la confirmation listée « En vigueur ».
    await expect(sectionConfirmation(page)).toContainText(`État : Confirmation notée ; dernier jour du service noté : ${fr(effet)}`);
    await expect(sectionConfirmation(page).getByRole('alert')).toHaveCount(0);
    await expect(bouton(sectionConfirmation(page), 'Noter une confirmation')).toHaveCount(0);
    await expect.poll(() => confirmations(page)).toHaveLength(1);
    expect(await sectionConfirmation(page).getByRole('table', { name: 'Confirmations de la résiliation notées' }).locator('thead th').allTextContents())
      .toEqual(['Dernier jour annoncé', 'Date d’envoi', 'Canal', 'Référence', 'Notée', 'État']);
    const [notee] = await confirmations(page);
    expect(notee.slice(0, 4)).toEqual([fr(effet), fr(aujourdhui), 'Courriel', reference]);
    expect(notee[4]).toMatch(new RegExp(`^${fr(aujourdhui)} \\d{2}:\\d{2} par ${echapper(assistante.name)}$`));
    expect(notee[5]).toBe('En vigueur Annuler la confirmation');
    // Aucune date ISO ni code (les textes des cellules se suivent sans séparateur : la référence, qui finit par des chiffres, suivie
    // d'une date JJ-MM-AAAA, ne passe pas pour une date ISO).
    await expect(sectionConfirmation(page)).not.toContainText(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|COURRIEL|CONFIRMEE|null/);
    // Le registre ne liste plus le contrat.
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(blocRegistre(page).getByRole('link', { name: contrat.libelle, exact: true })).toHaveCount(0);
    // Témoin : le contrat reste dans la liste du registre (son article), hors du bloc.
    await expect(page.locator('article').filter({ has: page.getByRole('link', { name: contrat.libelle, exact: true }) })).toHaveCount(1);

    // 4. Annulation motivée : la confirmation reste listée, marquée annulée ; « À confirmer » et l'alerte reviennent.
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await bouton(sectionConfirmation(page), 'Annuler la confirmation').click();
    const dialogue = page.getByRole('dialog', { name: 'Annuler la confirmation notée' });
    await expect(dialogue).toBeVisible();
    await expect(dialogue).toContainText('La confirmation reste dans la liste, marquée annulée, avec le motif de son annulation ; elle ne compte plus.');
    const motifAnnulation = `Courriel adressé à un autre client ${suffixe}`;
    await dialogue.getByRole('textbox', { name: 'Motif (obligatoire)' }).fill(motifAnnulation);
    const annulation = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/annulation') && r.request().method() === 'POST');
    await bouton(dialogue, 'Annuler la confirmation').click();
    expect((await annulation).status()).toBe(200);
    await expect(dialogue).toHaveCount(0);
    await expect(sectionConfirmation(page)).toContainText(`État : À confirmer ; dernier jour du service noté : ${fr(effet)}`);
    await expect(sectionConfirmation(page).getByRole('alert')).toHaveText(ALERTE_A(aujourdhui, effet));
    await expect(bouton(sectionConfirmation(page), 'Noter une confirmation')).toBeVisible();
    await expect.poll(async () => (await confirmations(page))[0]?.[5]).toMatch(new RegExp(`^Annulée le ${fr(aujourdhui)} \\d{2}:\\d{2} par ${echapper(assistante.name)} : ${echapper(motifAnnulation)}$`));
    const [annulee] = await confirmations(page);
    expect(annulee.slice(0, 4)).toEqual([fr(effet), fr(aujourdhui), 'Courriel', reference]);
    await expect(bouton(sectionConfirmation(page), 'Annuler la confirmation')).toHaveCount(0);
    expect(await nombreConfirmations()).toBe(1);
    // Le registre liste de nouveau le contrat.
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    await expect(blocRegistre(page).locator('li').filter({ has: page.getByRole('link', { name: contrat.libelle, exact: true }) })).toHaveCount(1);
  });

  test('canal « Autre » : la précision n’apparaît que pour lui, deux caractères sont refusés par l’écran ; notée, la fiche montre « Reçue par » « Autre : précision »', async ({ connexion, request, session }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const headers = { Authorization: `Bearer ${session.token}` };
    const envoyer = async <T>(path: string, data: object, statut = 201): Promise<T> => {
      const reponse = await request.post(`${api}${path}`, { headers, data });
      expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
      return reponse.json() as Promise<T>;
    };
    const aujourdhui = isoDe(dateDuJour());
    const effet = decalerJours(aujourdhui, 10);
    const debut = premierDuMois(aujourdhui, -1);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await envoyer<{ id: string }>('/clients', { raisonSociale: `E2E particulier autre canal K3B3 ${suffixe}`, typeClient: 'PARTICULIER' });
    const contrat = await envoyer<Contrat>('/contrats-recurrents', {
      clientId: client.id, type: 'ABONNEMENT', libelle: `Abonnement résilié par un autre canal K3B3 ${suffixe}`, dateDebut: fr(debut), periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
      dureeEngagementMois: null, preavisMois: 0, regimeConsommateur: true,
      lignes: [{ designation: `Supervision K3B3 ${suffixe}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '45', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut) }],
    });
    const assistante = await envoyer<{ id: string }>('/users', { email: `k3b3.autre.${suffixe}@iris.test`, name: `Assistante autre canal K3B3 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' });

    const page = await connexion(assistante);
    const envois = ecoute(page, `/contrats-recurrents/${contrat.id}/resiliation`);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await bouton(page, 'Noter une résiliation').click();
    const f = formulaireNoter(page);
    await f.getByRole('radio', { name: 'Le client', exact: true }).check();
    await f.getByRole('combobox', { name: 'Nature', exact: true }).selectOption('ORDINAIRE');
    await champ(f, 'Date de réception de la résiliation (JJ-MM-AAAA)').fill(fr(aujourdhui));
    await champ(f, 'Date d’effet (dernier jour du service, inclus) (JJ-MM-AAAA)').fill(fr(effet));
    const motif = `Résiliation par message ${suffixe}`;
    await champ(f, 'Motif (obligatoire)').fill(motif);
    const precision = f.getByRole('textbox', { name: 'Précision du canal (obligatoire)', exact: true });
    await listeCanal(f).selectOption('COURRIEL');
    await expect(precision).toHaveCount(0);
    await listeCanal(f).selectOption({ label: 'Autre' });
    await expect(precision).toBeVisible();
    await precision.fill('ab');
    await bouton(f, 'Noter la résiliation').click();
    await expect(f.getByRole('alert')).toHaveText('Précisez le canal « autre » (de 3 à 100 caractères, sans caractère de contrôle).');
    expect(envois).toHaveLength(0);
    const texte = `Message laissé au standard ${suffixe}`;
    await precision.fill(`  ${texte}  `);
    const note = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contrat.id}/resiliation` && r.request().method() === 'POST');
    await bouton(f, 'Noter la résiliation').click();
    expect((await note).status()).toBe(200);
    // Précision rognée ; aucune date d'envoi saisie : aucune clé.
    expect(envois).toEqual([{ dateDemande: fr(aujourdhui), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: fr(effet), motif, canal: 'AUTRE', canalPrecision: texte }]);
    await expect(f).toHaveCount(0);
    await expect(blocResiliation(page)).toBeVisible();
    expect(await definitions(blocResiliation(page))).toEqual([
      ['Date d’effet (dernier jour du service, inclus)', fr(effet)], ['Date de réception de la résiliation', fr(aujourdhui)], ['Reçue par', `Autre : ${texte}`],
      ['Initiative', 'Le client'], ['Nature', 'Ordinaire, avec le préavis du contrat'], ['Motif', motif],
    ]);
    await expect(historique(page).locator('li').nth(0)).toContainText(`Reçue par : Autre : ${texte}`);
    await expect(sectionConfirmation(page)).toContainText(`État : À confirmer ; dernier jour du service noté : ${fr(effet)}`);
  });
});

import { randomInt } from 'node:crypto';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour, horsDuPassageDeMinuit } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-3b-1 : formulaires pour noter et annuler la résiliation d'un contrat récurrent depuis sa fiche, et
// filtre « Résiliés à clôturer » de la liste (issue #995 ; après K-3a-2a, #1000, qui notait la résiliation par l'API seule).
// Réponses de Nelson du 22-12-2026 aux cartes de K-3, mot pour mot : « Oui, motifs légaux compris » ; « Au jour près » ;
// « À la main » (carte du choix 5 : « Clôture manuelle, comme aujourd'hui : Iris liste les contrats résiliés dont la date
// d'effet est passée ») ; « Avant l'effet, accord noté » ; « Non, Iris avertit seulement ».
// Cadrage K-3b-1 après le contrôle de cohérence (mode 1) : formulaires dans la page, un seul ouvert à la fois ; aucune
// initiative par défaut ; la société n'a que l'ordinaire (passer à « La société » vide un motif légal, T3) ; aides selon la
// nature (préavis du contrat, T4 et délai de rétractation N-1000-3) ; T7 pendant la saisie, avec sa seconde phrase pour la
// société et le régime « Oui » ; date d'effet passée : rien n'est envoyé sans la confirmation (R1, T4) ; refus du serveur
// affiché, saisie gardée ; avertissements du serveur affichés jusqu'à leur fermeture ; « Notée le JJ-MM-AAAA HH:MM par Nom »
// (C1) ; annulation jusqu'au jour de la date d'effet inclus, bouton absent après (T5) ; liste « Résiliés à clôturer » (T1).
// Choix d'affichage par défaut, à confirmer (cadrage, « Choix par défaut »).
//
// Parcours critiques (règle 2 : la date d'effet arrête la facturation, sans retour une fois passée), dans Chromium, par une
// assistante technique (mêmes droits que le registre), chaque écriture relue par l'API, chaque refus vérifié sans écriture :
//  1. noter une résiliation ordinaire reçue aujourd'hui : aide du préavis, T7, date d'effet trop tôt refusée par le serveur
//     (message affiché, formulaire rempli), puis notée au plus tôt ; avertissement du contrat de maintenance rattaché affiché
//     jusqu'à sa fermeture ; bloc « Résiliation notée », « Notée le … par … », historique « Résiliation reçue le … » ;
//  2. la société : seule la nature ordinaire, T7 avec sa seconde phrase ; date d'effet passée : confirmation demandée, rien
//     n'est envoyé sans elle ; notée après confirmation, avertissement R212-2 ; plus de bouton d'annulation après l'effet ;
//  3. annuler une résiliation le jour de sa date d'effet : refus du serveur affiché, saisie gardée ; annulée avec l'accord du
//     client, la fiche n'a plus de résiliation ;
//  4. liste filtrée « Résiliés à clôturer » : contrats actifs dont la date d'effet est atteinte (aujourd'hui inclus, demain
//     exclu ; terminé, annulé et sans résiliation exclus).
// Dates relatives au jour de la société (Europe/Paris, `dateDuJour`) : l'horloge du serveur n'est pas figée ; chaque test
// attend, au besoin, le passage de minuit (`horsDuPassageDeMinuit`). Données propres au fichier (clients, comptes et contrats
// créés ici) : aucun autre parcours n'en dépend, ni lui d'un autre.

// --- Dates (AAAA-MM-JJ ↔ JJ-MM-AAAA), au jour près, sans fuseau du processus ---
const isoDe = (jourFr: string) => jourFr.split('-').reverse().join('-');
const fr = (iso: string) => iso.split('-').reverse().join('-');
const decalerJours = (iso: string, jours: number) => new Date(Date.parse(`${iso}T00:00:00.000Z`) + jours * 86_400_000).toISOString().slice(0, 10);
// Même quantième, n mois plus tard, ou le dernier jour du mois s'il n'existe pas.
const decalerMois = (iso: string, mois: number) => {
  const [annee, m, jour] = iso.split('-').map(Number);
  const cible = new Date(Date.UTC(annee, m - 1 + mois, 1));
  const dernier = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  cible.setUTCDate(Math.min(jour, dernier));
  return cible.toISOString().slice(0, 10);
};
const premierDuMois = (iso: string, decalage: number) => decalerMois(`${iso.slice(0, 8)}01`, decalage);

// --- Textes attendus (cadrage, mot pour mot ; T7 : avis de l'expert-comptable du 23-12-2026, apostrophes typographiques) ---
const NATURES = ['Ordinaire, avec le préavis du contrat', 'Défaut d’information avant reconduction (art. L215-1 du code de la consommation)', 'Rétractation', 'Inexécution ou mauvaise exécution par le prestataire', 'Motif prévu au contrat'];
const CHOISIR = 'Choisir la nature';
const T4 = 'Le client ne doit rien pour le service rendu avant sa rétractation si vous n’avez pas recueilli, sur papier ou sur support durable, sa demande expresse de commencer avant la fin du délai, ou si vous ne l’avez pas informé des frais dus dans ce cas. Date d’effet : la veille du début du contrat. Sinon : le jour où il vous a communiqué sa rétractation.';
const T7 = (finFr: string) => `La date d’effet précède la fin de l’engagement (${finFr}) : la facturation s’arrête à la date d’effet et l’engagement restant n’est pas facturé.`;
const T7_SOCIETE = 'Sauf faute du client ou clause du contrat, un contrat à durée déterminée s’exécute jusqu’à son terme.';
// Depuis K-3a-4 (réponse de Nelson du 23-12-2026, « Oui, correction motivée » ; N6 du contrôle du cadrage) : plus « ni corrigée ».
const EFFET_PASSE = (effetFr: string) => `La date d’effet, le ${effetFr}, est passée : une fois notée, la résiliation ne pourra plus être annulée (sa date d’effet se corrigera seulement avec un motif, tant qu’aucune part n’est créditée ni l’engagement restant facturé), et la facturation s’arrêtera à cette date.`;
// Depuis K-3a-3b (N10 du contrôle du cadrage) : troisième phrase sur la facture de l'engagement restant.
const AIDE_ANNULATION = 'La résiliation s’annule jusqu’au jour de sa date d’effet inclus, avec l’accord du client. Une facture d’échéance qui couvre la période raccourcie doit d’abord être annulée par un avoir total, ou son brouillon abandonné. Une fois la facture de l’engagement restant créée, la résiliation ne s’annule plus.';
const AVERTISSEMENT_R2122 = 'La société résilie sans préavis un contrat de consommateur ou de non-professionnel : la clause qui permet au professionnel de résilier sans préavis d’une durée raisonnable est présumée abusive, sauf preuve contraire (code de la consommation, art. R212-2, 4°, et R212-5). Vérifiez votre contrat avec votre conseil.';
const AVERTISSEMENT_MAINTENANCE = (titre: string) => `Le contrat de maintenance « ${titre} » est rattaché : il n’est pas résilié. Résiliez-le ou détachez-le avant la clôture de ce contrat.`;
// Actions de la fiche d'un contrat actif, toutes masquées tant qu'un formulaire est ouvert (cadrage, point 4 : un seul formulaire
// ouvert à la fois ; réponse 3 de Claude Code du 23-12-2026 : Modifier, augmentation, noter, annuler la résiliation, clôturer et
// annuler le contrat).
const ACTIONS_FICHE = ['Modifier', 'Modifier l’augmentation annuelle', 'Noter une résiliation', 'Annuler la résiliation', 'Clôturer le contrat', 'Annuler le contrat'];
const DELAI_RETRACTATION = 'pour un contrat conclu à distance ou hors établissement, le délai de rétractation est de 14 jours après sa conclusion, prolongé de 12 mois si le client n’a pas reçu l’information sur ce droit.';
const ISO_OU_CODE = /\d{4}-\d{2}-\d{2}|T\d{2}:\d{2}|\b(?:CLIENT|SOCIETE|ORDINAIRE|RETRACTATION|ACTIF|RESILIES_A_CLOTURER|null|undefined)\b/;

// --- Écran ---
const formulaireNoter = (page: Page) => page.getByRole('form', { name: 'Noter une résiliation' });
const formulaireAnnuler = (page: Page) => page.getByRole('form', { name: 'Annuler la résiliation' });
const bouton = (portee: Page | Locator, nom: string) => portee.getByRole('button', { name: nom, exact: true });
const champ = (portee: Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
const champReception = (f: Locator) => champ(f, 'Date de réception de la résiliation (JJ-MM-AAAA)');
const champEffet = (f: Locator) => champ(f, 'Date d’effet (dernier jour du service, inclus) (JJ-MM-AAAA)');
const champMotif = (f: Locator) => champ(f, 'Motif (obligatoire)');
const listeNature = (f: Locator) => f.getByRole('combobox', { name: 'Nature', exact: true });
// Lot K-3b-3 : canal obligatoire (carte du 24-12-2026 sans réponse, option recommandée appliquée, choix par défaut, à confirmer) ;
// son intitulé suit l'initiative (reçue par la société quand le client résilie, envoyée par elle sinon).
const listeCanalReception = (f: Locator) => f.getByRole('combobox', { name: 'Canal de réception de la résiliation', exact: true });
const listeCanalEnvoi = (f: Locator) => f.getByRole('combobox', { name: 'Canal d’envoi de la résiliation au client', exact: true });
// Texte de R-1029-2 de l'avis de l'expert-comptable sur la PR #1029, mot pour mot (commit 3e32040d).
const AVERTISSEMENT_CANAL_SANS_PREUVE = 'La société résilie par un moyen qui ne prouve pas, à lui seul, la date à laquelle le client a reçu la résiliation ; or Iris compte le préavis depuis cette date. Gardez une preuve de la réception (accusé de réception, réponse du client).';
const optionsDe = (liste: Locator) => liste.locator('option').evaluateAll((l) => l.map((o) => (o.textContent || '').trim()));
const avertissements = (page: Page) => page.getByRole('region', { name: 'Avertissements de la résiliation' });
const blocResiliation = (page: Page) => page.locator('div[aria-labelledby="titre-resiliation"]');
const definitions = (portee: Locator) => portee.locator('dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? '']));
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
// Requêtes d'écriture de la résiliation envoyées par la page (corps tels quels).
const ecoute = (page: Page, suffixe: string) => {
  const envois: { url: string; corps: Record<string, unknown> }[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes(suffixe)) envois.push({ url: r.url(), corps: JSON.parse(r.postData() || '{}') });
  });
  return envois;
};

type Contrat = { id: string; libelle: string };
type Journal = { action: string; motif: string | null }[];

// Outils d'API du parcours : la session de secours de la fixture écrit les données ; chaque écriture est relue.
function outils(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const envoyer = async <T>(methode: 'post' | 'patch', path: string, data?: object, statut = 200): Promise<T> => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.status(), `${path} : ${await reponse.text()}`).toBe(statut);
    return reponse.json() as Promise<T>;
  };
  const lire = async <T>(path: string): Promise<T> => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
    return reponse.json() as Promise<T>;
  };
  // Abonnement mensuel à 100,00 € HT par mois, engagement de 12 mois reconduit tacitement par 12 mois.
  const abonnement = (clientId: string, libelle: string, debut: string, options: { preavisMois: number; regimeConsommateur: boolean }) => envoyer<Contrat>('post', '/contrats-recurrents', {
    clientId, type: 'ABONNEMENT', libelle, dateDebut: fr(debut), dateSignature: fr(debut), periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
    dureeEngagementMois: 12, reconductionTacite: true, dureeReconductionMois: 12, ...options,
    lignes: [{ designation: `Télésurveillance ${libelle}`, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: fr(debut) }],
  }, 201);
  const resiliation = (id: string) => lire<Record<string, unknown>>(`/contrats-recurrents/${id}`).then((c) => [c.resiliationDemandeLe ?? null, c.resiliationInitiative ?? null, c.resiliationNature ?? null, c.resiliationEffetLe ?? null, c.resiliationMotif ?? null]);
  const journal = (id: string) => lire<Journal>(`/contrats-recurrents/${id}/journal-saisies`);
  return { envoyer, lire, abonnement, resiliation, journal };
}

test.describe('contrats récurrents : formulaires de la résiliation et contrats résiliés à clôturer (lot K-3b-1)', () => {
  test('noter une résiliation ordinaire depuis la fiche : aide du préavis et T7 pendant la saisie ; date d’effet trop tôt refusée par le serveur, saisie gardée, rien d’écrit ; notée au plus tôt, avertissement affiché jusqu’à sa fermeture, « Notée le … par … », historique « Résiliation reçue le … »', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const { envoyer, lire, abonnement, resiliation, journal } = outils(request, session.token);
    const aujourdhui = isoDe(dateDuJour());
    const debut = premierDuMois(aujourdhui, 0);
    const finEngagement = decalerJours(decalerMois(debut, 12), -1);
    // Préavis de 1 mois compté « la veille du même jour » (réponse de Nelson du 23-12-2026, lot K-3 « préavis veille ») : le jour
    // ramené au dernier jour du mois, puis la veille. Écarte « de date à date » (règle d'avant, un jour plus tard : refusée par le
    // serveur sous la nouvelle règle, l'écran afficherait l'autre date).
    const auPlusTot = decalerJours(decalerMois(aujourdhui, 1), -1);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`résiliation formulaire ${suffixe}`);
    const contrat = await abonnement(client.id, `Abonnement à résilier ${suffixe}`, debut, { preavisMois: 1, regimeConsommateur: false });
    expect((await lire<{ finEngagement: string }>(`/contrats-recurrents/${contrat.id}/echeancier`)).finEngagement).toBe(finEngagement);
    // Contrat de maintenance rattaché : le serveur avertit qu'il n'est pas résilié (« Non, Iris avertit seulement »).
    const maintenance = await envoyer<{ id: string; titre: string }>('post', '/contrats-maintenance', { clientId: client.id, titre: `Visites K3B1 ${suffixe}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2099' }, 201);
    await envoyer('post', `/contrats-recurrents/${contrat.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'Rattachement E2E K-3b-1' });
    const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k3b1.noter.${suffixe}@iris.test`, name: `Assistante technique K3B1 ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const entreesAvant = (await journal(contrat.id)).length;

    const page = await connexion(assistante);
    const envois = ecoute(page, `/contrats-recurrents/${contrat.id}/resiliation`);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { level: 1, name: contrat.libelle })).toBeVisible();
    await expect(bouton(page, 'Annuler la résiliation')).toHaveCount(0);

    // Un seul formulaire ouvert à la fois (cadrage, point 4) : la modification du contrat, puis l'augmentation annuelle,
    // masquent toutes les actions de la fiche, dont « Noter une résiliation » ; les fermer les rend.
    for (const nom of ['Modifier', 'Modifier l’augmentation annuelle', 'Noter une résiliation', 'Clôturer le contrat', 'Annuler le contrat']) await expect(bouton(page, nom)).toBeVisible();
    await bouton(page, 'Modifier').click();
    const modification = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
    await expect(modification).toBeVisible();
    for (const nom of ACTIONS_FICHE) await expect(bouton(page, nom), `${nom} masqué pendant la modification`).toHaveCount(0);
    await bouton(modification, 'Fermer').click();
    await expect(modification).toHaveCount(0);
    await bouton(page, 'Modifier l’augmentation annuelle').click();
    await expect(page.getByRole('form', { name: 'Modifier l’augmentation annuelle' })).toBeVisible();
    for (const nom of ACTIONS_FICHE) await expect(bouton(page, nom), `${nom} masqué pendant l’augmentation`).toHaveCount(0);
    await bouton(page.getByRole('form', { name: 'Modifier l’augmentation annuelle' }), 'Fermer').click();

    await bouton(page, 'Noter une résiliation').click();
    const f = formulaireNoter(page);
    await expect(f).toBeVisible();
    await expect(f.getByRole('heading', { level: 2, name: 'Noter une résiliation' })).toBeVisible();
    for (const nom of ACTIONS_FICHE) await expect(bouton(page, nom), `${nom} masqué pendant la résiliation`).toHaveCount(0);
    // Saisie incomplète : un message de l'écran, sans requête.
    await bouton(f, 'Noter la résiliation').click();
    await expect(f.getByRole('alert')).toHaveText('Indiquez qui résilie : le client ou la société.');
    expect(envois).toHaveLength(0);
    // Aucune initiative par défaut ; sans elle, aucune nature.
    await expect(f.getByRole('group', { name: 'Initiative' })).toBeVisible();
    for (const nom of ['Le client', 'La société']) await expect(f.getByRole('radio', { name: nom, exact: true })).not.toBeChecked();
    expect(await optionsDe(listeNature(f))).toEqual([CHOISIR]);
    await f.getByRole('radio', { name: 'Le client', exact: true }).check();
    // Le client : les cinq natures (reconduction tacite prévue : le défaut d'information est proposé).
    expect(await optionsDe(listeNature(f))).toEqual([CHOISIR, ...NATURES]);
    await listeNature(f).selectOption({ label: NATURES[0] });
    await expect(f).toContainText('Préavis du contrat : 1 mois. Date d’effet au plus tôt la veille du même jour, 1 mois après la réception (le jour ramené au dernier jour du mois s’il n’existe pas).');

    // Date d'effet le jour de la réception : T7 s'affiche (effet avant la fin de l'engagement), sans refus de l'écran ; le
    // serveur refuse (préavis d'un mois), le formulaire reste ouvert et rempli, rien n'est écrit.
    const motif = `Déménagement du client ${suffixe}`;
    await champReception(f).fill(fr(aujourdhui));
    await champEffet(f).fill(fr(aujourdhui));
    await champMotif(f).fill(motif);
    await expect(f).toContainText(T7(fr(finEngagement)));
    await expect(f).not.toContainText(T7_SOCIETE);
    // Lot K-3b-3 : sans canal, un message de l'écran, sans requête ; puis le canal choisi.
    await expect(listeCanalReception(f)).toHaveValue('');
    await bouton(f, 'Noter la résiliation').click();
    await expect(f.getByRole('alert')).toHaveText('Indiquez le canal de la résiliation.');
    expect(envois).toHaveLength(0);
    await listeCanalReception(f).selectOption('REMISE_EN_MAIN_PROPRE');
    const refus = page.waitForResponse((r) => r.url().endsWith(`/contrats-recurrents/${contrat.id}/resiliation`) && r.request().method() === 'POST');
    await bouton(f, 'Noter la résiliation').click();
    expect((await refus).status()).toBe(400);
    await expect(f.getByRole('alert')).toHaveText(`La date d’effet est au plus tôt le ${fr(auPlusTot)} (veille du même jour, 1 mois après la réception de la résiliation).`);
    await expect(f).toBeVisible();
    await expect(f.getByRole('radio', { name: 'Le client', exact: true })).toBeChecked();
    await expect(listeNature(f)).toHaveValue('ORDINAIRE');
    await expect(champReception(f)).toHaveValue(fr(aujourdhui));
    await expect(champEffet(f)).toHaveValue(fr(aujourdhui));
    await expect(champMotif(f)).toHaveValue(motif);
    await expect(listeCanalReception(f)).toHaveValue('REMISE_EN_MAIN_PROPRE');
    expect(await resiliation(contrat.id)).toEqual([null, null, null, null, null]);
    expect(await journal(contrat.id)).toHaveLength(entreesAvant);

    // Date d'effet au plus tôt : notée. Dates envoyées telles que saisies, sans « jusqu'au terme ».
    await champEffet(f).fill(fr(auPlusTot));
    expect(auPlusTot < finEngagement).toBe(true);
    await expect(f).toContainText(T7(fr(finEngagement)));
    const note = page.waitForResponse((r) => r.url().endsWith(`/contrats-recurrents/${contrat.id}/resiliation`) && r.request().method() === 'POST');
    await bouton(f, 'Noter la résiliation').click();
    expect((await note).status()).toBe(200);
    expect(envois.map((e) => e.corps)).toEqual([
      { dateDemande: fr(aujourdhui), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: fr(aujourdhui), motif, canal: 'REMISE_EN_MAIN_PROPRE' },
      { dateDemande: fr(aujourdhui), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: fr(auPlusTot), motif, canal: 'REMISE_EN_MAIN_PROPRE' },
    ]);
    await expect(f).toHaveCount(0);
    expect(await resiliation(contrat.id)).toEqual([`${aujourdhui}T00:00:00.000Z`, 'CLIENT', 'ORDINAIRE', `${auPlusTot}T00:00:00.000Z`, motif]);

    // Avertissements du serveur, affichés jusqu'à leur fermeture.
    const zone = avertissements(page);
    await expect(zone).toBeVisible();
    await expect(zone).toContainText('Résiliation notée. Points à vérifier :');
    await expect(zone).toContainText(AVERTISSEMENT_MAINTENANCE(maintenance.titre));
    // Cadrage, périmètre 1 : avertissements « affichés au-dessus des options » (liste des options du contrat, qui commence par
    // « Client »). Vérification non bloquante pour la suite du parcours (expect.soft) : le test échoue quand même s'ils sont
    // affichés ailleurs. Écarte : la zone placée sous les options, le bloc de la résiliation ou les actions de la fiche.
    const position = await zone.evaluate((z) => {
      const options = [...document.querySelectorAll('main dl')].find((dl) => dl.querySelector('dt')?.textContent === 'Client');
      if (!options) return 'options du contrat introuvables';
      return z.compareDocumentPosition(options) & Node.DOCUMENT_POSITION_FOLLOWING ? 'au-dessus des options' : 'sous les options';
    });
    expect.soft(position, 'avertissements affichés au-dessus des options du contrat (cadrage, périmètre 1)').toBe('au-dessus des options');
    // Bloc « Résiliation notée », avec qui l'a notée et quand.
    const bloc = blocResiliation(page);
    await expect(page.getByRole('heading', { level: 2, name: 'Résiliation notée', exact: true })).toBeVisible();
    // Canal juste après la date de réception (N2 du contrôle de cohérence de la PR #1029) ; libellé de N-1029-2 (commit 3e32040d).
    expect(await definitions(bloc)).toEqual([
      ['Date d’effet (dernier jour du service, inclus)', fr(auPlusTot)], ['Date de réception de la résiliation', fr(aujourdhui)],
      ['Reçue par', 'Remise en main propre contre décharge'], ['Initiative', 'Le client'], ['Nature', 'Ordinaire, avec le préavis du contrat'], ['Motif', motif],
    ]);
    await expect(bloc).toContainText(new RegExp(`Notée le ${fr(aujourdhui)} \\d{2}:\\d{2} par ${assistante.name}`));
    await expect(bloc).not.toContainText(ISO_OU_CODE);
    // Historique : « Résiliation notée », résumé en français.
    const entrees = historique(page).locator('li');
    await expect(entrees.nth(0).locator('span').first()).toHaveText('Résiliation notée');
    await expect(entrees.nth(0)).toContainText(`Résiliation reçue le ${fr(aujourdhui)} ; dernier jour du service : ${fr(auPlusTot)}`);
    await expect(entrees.nth(0)).toContainText(`Motif : ${motif}`);
    await expect(entrees.nth(0)).toContainText(assistante.name);
    // Avant l'effet : l'annulation est proposée ; plus de « Noter une résiliation ».
    await expect(bouton(page, 'Annuler la résiliation')).toBeVisible();
    await expect(bouton(page, 'Noter une résiliation')).toHaveCount(0);
    await bouton(zone, 'Fermer les avertissements').click();
    await expect(zone).toHaveCount(0);
    await expect(blocResiliation(page)).toBeVisible();
    expect(envois).toHaveLength(2);
  });

  test('la société ne note qu’une résiliation ordinaire (un motif légal choisi est vidé) ; T7 avec sa seconde phrase ; date d’effet passée : rien n’est envoyé sans la confirmation, notée après elle, avertissement R212-2 ; plus de bouton d’annulation après l’effet', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const { envoyer, abonnement, resiliation, journal } = outils(request, session.token);
    const aujourdhui = isoDe(dateDuJour());
    const hier = decalerJours(aujourdhui, -1);
    const debut = premierDuMois(aujourdhui, -2);
    const finEngagement = decalerJours(decalerMois(debut, 12), -1);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`résiliation société ${suffixe}`);
    // Client au régime « Oui » (au choix pour une personne morale), sans préavis.
    const contrat = await abonnement(client.id, `Abonnement résilié par la société ${suffixe}`, debut, { preavisMois: 0, regimeConsommateur: true });
    const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k3b1.societe.${suffixe}@iris.test`, name: `Assistante technique K3B1 société ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const entreesAvant = (await journal(contrat.id)).length;

    const page = await connexion(assistante);
    const envois = ecoute(page, `/contrats-recurrents/${contrat.id}/resiliation`);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await bouton(page, 'Noter une résiliation').click();
    const f = formulaireNoter(page);
    // Le client, rétractation : T4 et le délai de rétractation, avec la date de signature.
    await f.getByRole('radio', { name: 'Le client', exact: true }).check();
    await listeNature(f).selectOption({ label: 'Rétractation' });
    await expect(f).toContainText(T4);
    await expect(f).toContainText(`Contrat signé le ${fr(debut)} : ${DELAI_RETRACTATION}`);
    // La société : la rétractation choisie est vidée, seule l'ordinaire est proposée (T3).
    await f.getByRole('radio', { name: 'La société', exact: true }).check();
    await expect(listeNature(f)).toHaveValue('');
    expect(await optionsDe(listeNature(f))).toEqual([CHOISIR, NATURES[0]]);
    await expect(f).not.toContainText(T4);
    await listeNature(f).selectOption({ label: NATURES[0] });
    await expect(f).toContainText('Aucun préavis : date d’effet au plus tôt le jour de la réception.');
    const motif = `Fin de la collaboration ${suffixe}`;
    await champReception(f).fill(fr(hier));
    await champEffet(f).fill(fr(hier));
    await champMotif(f).fill(motif);
    // Lot K-3b-3 : la société envoie sa résiliation ; un courriel ne prouve pas la réception (R-K3b3-4 : avertissement du serveur).
    await expect(listeCanalReception(f)).toHaveCount(0);
    await listeCanalEnvoi(f).selectOption('COURRIEL');
    // T7, avec sa seconde phrase : la société résilie le contrat d'un client au régime « Oui ».
    await expect(f).toContainText(`${T7(fr(finEngagement))} ${T7_SOCIETE}`);

    // Date d'effet passée : le premier envoi ne part pas, la confirmation est demandée.
    await bouton(f, 'Noter la résiliation').click();
    await expect(f).toContainText(EFFET_PASSE(fr(hier)));
    await expect(bouton(f, 'Confirmer la date passée')).toBeVisible();
    expect(envois).toHaveLength(0);
    expect(await resiliation(contrat.id)).toEqual([null, null, null, null, null]);
    // Changer la date d'effet retire la confirmation ; revenir à la date passée la redemande.
    await champEffet(f).fill(fr(aujourdhui));
    await expect(bouton(f, 'Confirmer la date passée')).toHaveCount(0);
    await expect(f).not.toContainText(EFFET_PASSE(fr(hier)));
    await champEffet(f).fill(fr(hier));
    await expect(bouton(f, 'Confirmer la date passée')).toHaveCount(0);
    await bouton(f, 'Noter la résiliation').click();
    await expect(f).toContainText(EFFET_PASSE(fr(hier)));
    expect(envois).toHaveLength(0);
    expect(await journal(contrat.id)).toHaveLength(entreesAvant);
    const note = page.waitForResponse((r) => r.url().endsWith(`/contrats-recurrents/${contrat.id}/resiliation`) && r.request().method() === 'POST');
    await bouton(f, 'Confirmer la date passée').click();
    expect((await note).status()).toBe(200);
    expect(envois.map((e) => e.corps)).toEqual([{ dateDemande: fr(hier), initiative: 'SOCIETE', nature: 'ORDINAIRE', dateEffet: fr(hier), motif, canal: 'COURRIEL' }]);
    expect(await resiliation(contrat.id)).toEqual([`${hier}T00:00:00.000Z`, 'SOCIETE', 'ORDINAIRE', `${hier}T00:00:00.000Z`, motif]);
    await expect(f).toHaveCount(0);
    await expect(avertissements(page)).toContainText(AVERTISSEMENT_R2122);
    await expect(avertissements(page)).toContainText(AVERTISSEMENT_CANAL_SANS_PREUVE);
    // Les avertissements s'affichent dès la réponse, avant la relecture de la fiche : attendre le bloc relu avant de le lire
    // (`evaluateAll` n'attend pas) et avant de juger les boutons d'après la résiliation notée.
    await expect(blocResiliation(page)).toBeVisible();
    expect(await definitions(blocResiliation(page))).toEqual([
      ['Date d’effet (dernier jour du service, inclus)', fr(hier)], ['Date de réception de la résiliation', fr(hier)], ['Envoyée par', 'Courriel'],
      ['Initiative', 'La société'], ['Nature', 'Ordinaire, avec le préavis du contrat'], ['Motif', motif],
    ]);
    // Après l'effet (hier), l'annulation n'est plus proposée (le serveur la refuserait) ; la clôture l'est.
    await expect(bouton(page, 'Annuler la résiliation')).toHaveCount(0);
    await expect(bouton(page, 'Noter une résiliation')).toHaveCount(0);
    await expect(bouton(page, 'Clôturer le contrat')).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(blocResiliation(page)).toBeVisible();
    await expect(bouton(page, 'Annuler la résiliation')).toHaveCount(0);
  });

  test('annuler une résiliation le jour de sa date d’effet : bouton proposé, refus du serveur affiché et saisie gardée, rien d’écrit ; annulée avec l’accord du client, la fiche n’a plus de résiliation et l’historique le dit', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const { envoyer, abonnement, resiliation, journal } = outils(request, session.token);
    const aujourdhui = isoDe(dateDuJour());
    const hier = decalerJours(aujourdhui, -1);
    const debut = premierDuMois(aujourdhui, -2);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`annulation résiliation ${suffixe}`);
    const contrat = await abonnement(client.id, `Abonnement dont la résiliation s’annule ${suffixe}`, debut, { preavisMois: 0, regimeConsommateur: false });
    const motifResiliation = `Départ du client ${suffixe}`;
    await envoyer('post', `/contrats-recurrents/${contrat.id}/resiliation`, { dateDemande: fr(aujourdhui), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: fr(aujourdhui), motif: motifResiliation, canal: 'LETTRE_RECOMMANDEE' });
    const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k3b1.annuler.${suffixe}@iris.test`, name: `Assistante technique K3B1 annulation ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);
    const entreesAvant = (await journal(contrat.id)).length;

    const page = await connexion(assistante);
    const envois = ecoute(page, `/contrats-recurrents/${contrat.id}/resiliation/annulation`);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    // Le jour même de la date d'effet : l'annulation est proposée (T5).
    await expect(blocResiliation(page)).toBeVisible();
    await bouton(page, 'Annuler la résiliation').click();
    const f = formulaireAnnuler(page);
    await expect(f.getByRole('heading', { level: 2, name: 'Annuler la résiliation' })).toBeVisible();
    await expect(f).toContainText(AIDE_ANNULATION);
    for (const nom of ACTIONS_FICHE) await expect(bouton(page, nom), `${nom} masqué pendant l’annulation`).toHaveCount(0);
    const moyen = champ(f, 'Moyen de l’accord du client');
    await expect(moyen).toHaveAttribute('placeholder', /courriel du client/);
    const motif = `Le client renonce à résilier ${suffixe}`;
    await champMotif(f).fill(motif);
    // Accord daté de la veille de la réception : refusé par le serveur, saisie gardée, rien d'écrit.
    await champ(f, 'Date de l’accord du client (JJ-MM-AAAA)').fill(fr(hier));
    await moyen.fill('Courriel du client');
    const refus = page.waitForResponse((r) => r.url().endsWith('/resiliation/annulation'));
    await bouton(f, 'Confirmer l’annulation').click();
    expect((await refus).status()).toBe(400);
    await expect(f.getByRole('alert')).toHaveText(`La date de l’accord du client est comprise entre la date de réception de la résiliation, le ${fr(aujourdhui)}, et aujourd’hui.`);
    await expect(champMotif(f)).toHaveValue(motif);
    await expect(champ(f, 'Date de l’accord du client (JJ-MM-AAAA)')).toHaveValue(fr(hier));
    await expect(moyen).toHaveValue('Courriel du client');
    expect(await resiliation(contrat.id)).toEqual([`${aujourdhui}T00:00:00.000Z`, 'CLIENT', 'ORDINAIRE', `${aujourdhui}T00:00:00.000Z`, motifResiliation]);
    expect(await journal(contrat.id)).toHaveLength(entreesAvant);

    // Accord du jour : annulée.
    await champ(f, 'Date de l’accord du client (JJ-MM-AAAA)').fill(fr(aujourdhui));
    const annulation = page.waitForResponse((r) => r.url().endsWith('/resiliation/annulation'));
    await bouton(f, 'Confirmer l’annulation').click();
    expect((await annulation).status()).toBe(200);
    expect(envois.map((e) => e.corps)).toEqual([
      { motif, dateAccordClient: fr(hier), moyenAccordClient: 'Courriel du client' },
      { motif, dateAccordClient: fr(aujourdhui), moyenAccordClient: 'Courriel du client' },
    ]);
    expect(await resiliation(contrat.id)).toEqual([null, null, null, null, null]);
    await expect(f).toHaveCount(0);
    await expect(blocResiliation(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Résiliation notée', exact: true })).toHaveCount(0);
    await expect(bouton(page, 'Noter une résiliation')).toBeVisible();
    await expect(bouton(page, 'Annuler la résiliation')).toHaveCount(0);
    const entrees = historique(page).locator('li');
    await expect(entrees.nth(0).locator('span').first()).toHaveText('Annulation de la résiliation');
    await expect(entrees.nth(0)).toContainText(`Résiliation annulée (dernier jour du service prévu : ${fr(aujourdhui)})`);
    await expect(entrees.nth(0)).toContainText(`Accord du client du ${fr(aujourdhui)} : Courriel du client`);
    await expect(entrees.nth(0)).toContainText(`Motif : ${motif}`);
    const actions = (await journal(contrat.id)).map((e) => e.action);
    expect(actions[0]).toBe('ANNULATION_RESILIATION');
    expect(actions).toHaveLength(entreesAvant + 1);
  });

  test('liste des contrats récurrents : « Résiliation notée : dernier jour du service le JJ-MM-AAAA » sous un contrat résilié ; le filtre « Résiliés à clôturer » ne montre que les contrats actifs dont la date d’effet est atteinte (aujourd’hui inclus, demain exclu ; terminé, annulé et sans résiliation exclus)', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const { envoyer, abonnement } = outils(request, session.token);
    const aujourdhui = isoDe(dateDuJour());
    const hier = decalerJours(aujourdhui, -1);
    const demain = decalerJours(aujourdhui, 1);
    const debut = premierDuMois(aujourdhui, -2);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`résiliés à clôturer ${suffixe}`);
    const creer = async (nom: string, reception: string | null, effet: string | null) => {
      const contrat = await abonnement(client.id, `K3B1 ${nom} ${suffixe}`, debut, { preavisMois: 0, regimeConsommateur: false });
      if (reception && effet) await envoyer('post', `/contrats-recurrents/${contrat.id}/resiliation`, { dateDemande: fr(reception), initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: fr(effet), motif: `Résiliation E2E ${nom}`, canal: 'LETTRE_RECOMMANDEE' });
      return contrat;
    };
    const effetAujourdhui = await creer('effet aujourd’hui', aujourdhui, aujourdhui);
    const effetHier = await creer('effet hier', hier, hier);
    const effetDemain = await creer('effet demain', aujourdhui, demain);
    const sansResiliation = await creer('sans résiliation', null, null);
    const termine = await creer('terminé', hier, hier);
    await envoyer('patch', `/contrats-recurrents/${termine.id}/statut`, { statut: 'TERMINE', motif: 'Clôture E2E K-3b-1' });
    const annule = await creer('annulé', hier, hier);
    await envoyer('patch', `/contrats-recurrents/${annule.id}/statut`, { statut: 'ANNULE', motif: 'Annulation E2E K-3b-1' });
    const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k3b1.liste.${suffixe}@iris.test`, name: `Assistante technique K3B1 liste ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);

    const page = await connexion(assistante);
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const article = (contrat: Contrat) => page.locator('article').filter({ has: page.getByRole('link', { name: contrat.libelle, exact: true }) });
    const nosArticles = () => page.locator('article').filter({ hasText: suffixe });
    const libelles = async () => (await nosArticles().getByRole('heading', { level: 2 }).allTextContents()).map((t) => t.trim()).sort();
    const ligne = (effet: string) => `Résiliation notée : dernier jour du service le ${fr(effet)}`;
    // Tous les statuts : la ligne de la résiliation sous chaque contrat résilié, en JJ-MM-AAAA ; aucune sous l'autre.
    await expect(nosArticles()).toHaveCount(6);
    for (const [contrat, effet] of [[effetAujourdhui, aujourdhui], [effetHier, hier], [effetDemain, demain], [termine, hier], [annule, hier]] as const) {
      await expect(article(contrat)).toContainText(ligne(effet));
    }
    await expect(article(sansResiliation)).not.toContainText('Résiliation notée');
    for (const texte of await nosArticles().allTextContents()) expect(texte).not.toMatch(/\d{4}-\d{2}-\d{2}/);

    // Filtre « Statut » : l'option « Résiliés à clôturer », après les statuts.
    const filtre = page.getByRole('combobox', { name: 'Statut' });
    expect(await optionsDe(filtre)).toEqual(['Tous les statuts', 'Actif', 'Terminé', 'Annulé', 'Résiliés à clôturer']);
    await filtre.selectOption({ label: 'Résiliés à clôturer' });
    await expect(nosArticles()).toHaveCount(2);
    expect(await libelles()).toEqual([effetAujourdhui.libelle, effetHier.libelle].sort());
    for (const contrat of [effetAujourdhui, effetHier]) await expect(article(contrat)).toContainText('Actif');
    // Tout contrat listé, de ce parcours ou d'un autre, est actif et résilié à effet atteint.
    for (const texte of await page.locator('article').allTextContents()) {
      const effet = /Résiliation notée : dernier jour du service le (\d{2}-\d{2}-\d{4})/.exec(texte);
      expect(effet, texte).not.toBeNull();
      expect(isoDe(effet![1]) <= aujourdhui, texte).toBe(true);
      expect(texte).toContain('Actif');
    }
    // Les statuts gardent leur filtre : « Actif » montre aussi l'effet de demain et le contrat sans résiliation.
    await filtre.selectOption({ label: 'Actif' });
    expect(await libelles()).toEqual([effetAujourdhui.libelle, effetHier.libelle, effetDemain.libelle, sansResiliation.libelle].sort());
    await filtre.selectOption({ label: 'Terminé' });
    expect(await libelles()).toEqual([termine.libelle]);
  });

  // Audit des droits et de la sécurité de #1002 (T1) : les avertissements du serveur, affichés après une résiliation notée depuis
  // la fiche, s'effacent quand cette résiliation est annulée depuis la fiche (choix par défaut 4 du corps de la PR, « effacés par
  // une annulation »). Écarte : des avertissements laissés à l'écran après l'annulation, alors qu'ils parlent d'une résiliation
  // qui n'existe plus (mutant survivant MC12 de l'audit : `setAvertissements([])` retiré de l'annulation).
  test('annuler depuis la fiche une résiliation qui vient d’y être notée efface ses avertissements', async ({ connexion, request, session, creerClient }) => {
    test.slow();
    await horsDuPassageDeMinuit();
    const { envoyer, abonnement, resiliation } = outils(request, session.token);
    const aujourdhui = isoDe(dateDuJour());
    const debut = premierDuMois(aujourdhui, -2);
    const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
    const client = await creerClient(`avertissements effacés ${suffixe}`);
    const contrat = await abonnement(client.id, `Abonnement aux avertissements effacés ${suffixe}`, debut, { preavisMois: 0, regimeConsommateur: false });
    const maintenance = await envoyer<{ id: string; titre: string }>('post', '/contrats-maintenance', { clientId: client.id, titre: `Visites K3B1 effacées ${suffixe}`, periodiciteMois: 12, dureePrevisionnelleMinutes: 60, dateDebut: '01-03-2099' }, 201);
    await envoyer('post', `/contrats-recurrents/${contrat.id}/rattachement`, { contratMaintenanceId: maintenance.id, motif: 'Rattachement E2E K-3b-1' });
    const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k3b1.effaces.${suffixe}@iris.test`, name: `Assistante technique K3B1 effacés ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);

    const page = await connexion(assistante);
    await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
    await bouton(page, 'Noter une résiliation').click();
    const f = formulaireNoter(page);
    await f.getByRole('radio', { name: 'Le client', exact: true }).check();
    await listeNature(f).selectOption({ label: NATURES[0] });
    await champReception(f).fill(fr(aujourdhui));
    await champEffet(f).fill(fr(aujourdhui));
    await champMotif(f).fill(`Départ du client ${suffixe}`);
    await listeCanalReception(f).selectOption('LETTRE_RECOMMANDEE');
    const note = page.waitForResponse((r) => r.url().endsWith(`/contrats-recurrents/${contrat.id}/resiliation`) && r.request().method() === 'POST');
    await bouton(f, 'Noter la résiliation').click();
    expect((await note).status()).toBe(200);
    await expect(f).toHaveCount(0);
    const zone = avertissements(page);
    await expect(zone).toContainText(AVERTISSEMENT_MAINTENANCE(maintenance.titre));

    // Annulation le jour même de la date d'effet, avec l'accord du client du jour : la zone disparaît avec la résiliation.
    await bouton(page, 'Annuler la résiliation').click();
    const a = formulaireAnnuler(page);
    await champMotif(a).fill(`Le client reste ${suffixe}`);
    await champ(a, 'Date de l’accord du client (JJ-MM-AAAA)').fill(fr(aujourdhui));
    await champ(a, 'Moyen de l’accord du client').fill('Courriel du client');
    const annulation = page.waitForResponse((r) => r.url().endsWith(`/contrats-recurrents/${contrat.id}/resiliation/annulation`));
    await bouton(a, 'Confirmer l’annulation').click();
    expect((await annulation).status()).toBe(200);
    await expect(a).toHaveCount(0);
    expect(await resiliation(contrat.id)).toEqual([null, null, null, null, null]);
    await expect(blocResiliation(page)).toHaveCount(0);
    await expect(zone).toHaveCount(0);
  });
});

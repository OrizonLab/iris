import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect, dateDuJour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot (k), sous-lot K-3a-2a : résiliation d'un contrat récurrent, notée par l'API (ses formulaires viennent avec K-3b) et lue sur
// la fiche. Réponses de Nelson du 22-12-2026 aux cartes de K-3 (issue #995), mot pour mot : « Oui, motifs légaux compris » ;
// « Au jour près » ; « Oui, la date d'effet arrête tout » ; « La lister jusqu'à son avoir » ; « Non, prix gelé à la résiliation ».
// Choix d'affichage par défaut, à confirmer (corps de la PR) : bloc « Résiliation notée » en lecture sous les options, boutons
// « Modifier » et « Modifier l’augmentation annuelle » masqués tant qu'elle l'est (le serveur refuse ces modifications),
// phrase de l'échéancier « Facturation jusqu’au … inclus : date d’effet de la résiliation notée. », alerte « Périodes facturées
// au-delà de la résiliation ». Textes de la correction ce7a1410 (avis de l'expert-comptable du 23-12-2026, R-1000-4 : la
// « demande » est la date de réception de la résiliation) : « Date de réception de la résiliation », historique « Résiliation
// reçue le … ; dernier jour du service : … », pièces de la période nommées dans le périmètre du lecteur (numéro, ou
// « brouillon »).
//
// Parcours critique (montants : la date d'effet borne la facturation ; documents : une facture au-delà reste listée), dans
// Chromium, par l'assistante technique (mêmes droits que le registre) :
//  1. un abonnement mensuel à 100,00 € HT par mois du 01-01-2025 est résilié par l'API (réception le 10-02-2025, effet le
//     17-03-2025, préavis de 1 mois, à l'initiative du client, ordinaire) ; la fiche montre le bloc « Résiliation notée » en
//     JJ-MM-AAAA et en français, sans bouton « Modifier » ni « Modifier l’augmentation annuelle » ; l'échéancier s'arrête au
//     17-03-2025, mars raccourci à 54,84 € (17/31 de 100 € ; écarte 100,00 € non borné et 51,61 € date d'effet exclue), avec la
//     phrase de la date d'effet ; l'historique dit « Résiliation notée » avec son résumé et son motif ;
//  2. un second abonnement dont mars est en brouillon (créé par l'administration) avant la résiliation : l'échéancier liste la
//     période au-delà de la date d'effet, avec le texte du serveur, sans écart de concordance ; l'assistante technique, hors du
//     périmètre de ce brouillon, ne le voit pas nommé ; l'administration le voit nommé « brouillon ».
// Données propres au fichier (client, comptes et contrats créés ici) : aucun autre parcours n'en dépend.

const TITRE_ECHEANCIER = 'Échéancier de facturation (prévisionnel)';
const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: TITRE_ECHEANCIER, exact: true }) });
const historique = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
// Rangées du tableau : [période, date de facturation prévue, détail par ligne, total HT], textes tels qu'affichés.
const rangees = (section: Locator) => section.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => {
  const td = [...tr.querySelectorAll('td')];
  return [td[0]?.textContent ?? '', td[1]?.textContent ?? '', [...(td[2]?.querySelectorAll('li') ?? [])].map((li) => li.textContent ?? ''), td[3]?.textContent ?? ''];
}));
// Termes et valeurs d'une liste de définitions, tels qu'affichés.
const definitions = (portee: Locator) => portee.locator('dl > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? '']));

type Contrat = { id: string; libelle: string; lignes: { id: string; designation: string }[] };

test('résiliation notée : la fiche de l’assistante technique la montre en lecture (JJ-MM-AAAA, en français), sans « Modifier » ni « Modifier l’augmentation annuelle » ; l’échéancier s’arrête à la date d’effet (mars : 54,84 €) et le dit ; l’historique dit « Résiliation reçue le … » ; une période déjà facturée au-delà est listée, son brouillon nommé dans le périmètre du lecteur', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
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
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  const client = await creerClient(`résiliation ${suffixe}`, false);
  const abonnement = (libelle: string, designation: string) => envoyer<Contrat>('post', '/contrats-recurrents', {
    clientId: client.id, type: 'ABONNEMENT', libelle, dateDebut: '01-01-2025', periodiciteFacturationMois: 1, terme: 'A_ECHOIR',
    dureeEngagementMois: null, preavisMois: 1, regimeConsommateur: false,
    lignes: [{ designation, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '01-01-2025' }],
  }, 201);
  const motif = `Déménagement du client ${suffixe}`;
  // Lot K-3b-3 : le canal est obligatoire (carte du 24-12-2026 sans réponse, option recommandée appliquée, choix par défaut, à
  // confirmer) ; la fiche le montre sous « Reçue par ».
  const resiliation = { dateDemande: '10-02-2025', initiative: 'CLIENT', nature: 'ORDINAIRE', dateEffet: '17-03-2025', motif, canal: 'LETTRE_RECOMMANDEE' };
  const assistante = await envoyer<{ id: string; name: string }>('post', '/users', { email: `k3a2a.at.${suffixe}@iris.test`, name: `Assistante technique résiliation ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }, 201);

  // 1. Abonnement résilié par l'API, relu par l'API.
  const designation = `Télésurveillance résiliée ${suffixe}`;
  const contrat = await abonnement(`Abonnement résilié ${suffixe}`, designation);
  const note = await envoyer<Record<string, unknown>>('post', `/contrats-recurrents/${contrat.id}/resiliation`, resiliation);
  expect(note.avertissements).toEqual([]);
  expect([note.resiliationDemandeLe, note.resiliationEffetLe, note.resiliationInitiative, note.resiliationNature, note.resiliationMotif])
    .toEqual(['2025-02-10T00:00:00.000Z', '2025-03-17T00:00:00.000Z', 'CLIENT', 'ORDINAIRE', motif]);

  const page = await connexion(assistante);
  await page.goto(`/contrats-recurrents/${contrat.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: contrat.libelle })).toBeVisible();
  const bloc = page.locator('div[aria-labelledby="titre-resiliation"]');
  await expect(page.getByRole('heading', { level: 2, name: 'Résiliation notée', exact: true })).toBeVisible();
  // Canal juste après la date de réception (N2 du contrôle de cohérence de la PR #1029, commit 3e32040d).
  expect(await definitions(bloc)).toEqual([
    ['Date d’effet (dernier jour du service, inclus)', '17-03-2025'], ['Date de réception de la résiliation', '10-02-2025'],
    ['Reçue par', 'Lettre recommandée avec avis de réception (papier ou électronique)'], ['Initiative', 'Le client'],
    ['Nature', 'Ordinaire, avec le préavis du contrat'], ['Motif', motif],
  ]);
  await expect(bloc).not.toContainText(/\d{4}-\d{2}-\d{2}|CLIENT|ORDINAIRE|LETTRE_RECOMMANDEE|null/);
  // Le contrat ne se modifie plus tant que la résiliation est notée : boutons « Modifier » et « Modifier l’augmentation
  // annuelle » masqués (prix gelé, le serveur refuse aussi le taux) ; la clôture reste proposée.
  await expect(page.getByRole('button', { name: 'Modifier', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Modifier l’augmentation annuelle', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Clôturer le contrat', exact: true })).toBeVisible();

  // Échéancier : borné à la date d'effet, phrase de la résiliation, mars raccourci au prorata (17/31 de 100 €).
  const section = sectionEcheancier(page);
  await expect(section).toContainText('Facturation jusqu’au 17-03-2025 inclus : date d’effet de la résiliation notée.');
  for (const absent of ['fin de l’engagement', 'Une ligne court sans date de fin', 'Engagement jusqu’au']) await expect(section).not.toContainText(absent);
  await expect(section.getByRole('alert')).toHaveCount(0);
  expect(await rangees(section)).toEqual([
    ['du 01-01-2025 au 31-01-2025', '01-01-2025', [`${designation} : 100,00 € (TVA 20 %)`], '100,00 €'],
    ['du 01-02-2025 au 28-02-2025', '01-02-2025', [`${designation} : 100,00 € (TVA 20 %)`], '100,00 €'],
    ['du 01-03-2025 au 17-03-2025', '01-03-2025', [`${designation} : 54,84 € (TVA 20 %)`], '54,84 €'],
  ]);
  const echeancier = await lire<{ finFacturation: string; finResiliation: string; periodes: { totalHt: number }[] }>(`/contrats-recurrents/${contrat.id}/echeancier`);
  expect([echeancier.finFacturation, echeancier.finResiliation, echeancier.periodes.at(-1)?.totalHt]).toEqual(['2025-03-17', '2025-03-17', 54.84]);

  // Historique : « Résiliation notée », résumé en français, motif et auteur (compte de secours), ni JSON ni date ISO ni code.
  const entrees = historique(page).locator('li');
  await expect(entrees).toHaveCount(2);
  expect(await entrees.evaluateAll((items) => items.map((li) => li.querySelector('span')?.textContent ?? ''))).toEqual(['Résiliation notée', 'Création']);
  await expect(entrees.nth(0)).toContainText('Résiliation reçue le 10-02-2025 ; dernier jour du service : 17-03-2025');
  await expect(entrees.nth(0)).toContainText('Initiative : le client ; nature : Ordinaire, avec le préavis du contrat');
  await expect(entrees.nth(0)).toContainText('Reçue par : Lettre recommandée avec avis de réception (papier ou électronique)');
  await expect(entrees.nth(0)).toContainText(`Motif : ${motif}`);
  await expect(entrees.nth(0)).toContainText(/ · \d{2}-\d{2}-\d{4} \d{2}:\d{2} · /);
  expect((await historique(page).textContent()) ?? '').not.toMatch(/[{}]|\d{4}-\d{2}-\d{2}|T\d{2}:\d{2}|resiliation|RESILIATION|CLIENT|ORDINAIRE|null/);

  // 2. Second abonnement : mars en brouillon (100,00 €, du 01-03 au 31-03) avant la résiliation, listé au-delà de l'effet.
  const designationFacturee = `Supervision facturée ${suffixe}`;
  const facture = await abonnement(`Abonnement facturé puis résilié ${suffixe}`, designationFacturee);
  const apercu = await lire<{ totalHt: number }>(`/contrats-recurrents/${facture.id}/echeances/2025-03-01/apercu-facture`);
  expect(apercu.totalHt).toBe(100);
  await envoyer('post', `/contrats-recurrents/${facture.id}/echeances/2025-03-01/facture`, { dateEmission: dateDuJour(), dateEcheance: dateDuJour(), totalHtAttendu: apercu.totalHt }, 201);
  const noteFacturee = await envoyer<{ avertissements: string[] }>('post', `/contrats-recurrents/${facture.id}/resiliation`, { ...resiliation, motif: `Résiliation après facture ${suffixe}` });
  // Lot K-3a-2b : la part au-delà de la date d'effet se crédite depuis la fiche, à partir de cette date (texte du serveur,
  // contratsRecurrents/resiliation.ts ; choix par défaut, à confirmer).
  expect(noteFacturee.avertissements).toEqual(['Une période est déjà facturée au-delà de la date d’effet : à partir du 17-03-2025, créditez la part qui suit cette date depuis la fiche du contrat (« Créditer la part après la date d’effet »), ou abandonnez son brouillon puis facturez la période raccourcie.']);
  await page.goto(`/contrats-recurrents/${facture.id}`, { waitUntil: 'networkidle' });
  const alerte = sectionEcheancier(page).getByRole('alert', { name: 'Périodes facturées au-delà de la résiliation' });
  const texteAuDela = 'facturée au-delà de la date d’effet de la résiliation (17-03-2025). À partir de cette date, créditez la part qui la suit (« Créditer la part après la date d’effet ») ; un brouillon s’abandonne, puis la période raccourcie se facture.';
  // L'assistante technique : brouillon de l'administration, hors de son périmètre, non nommé.
  await expect(alerte).toHaveText(`Période du 01-03-2025 au 31-03-2025 ${texteAuDela}`);
  // Aucun écart de concordance : la seule alerte de la section est celle des périodes au-delà.
  await expect(sectionEcheancier(page).getByRole('alert')).toHaveCount(1);
  await expect(sectionEcheancier(page)).not.toContainText('ne concordent plus');
  await expect(sectionEcheancier(page)).toContainText('Facturation jusqu’au 17-03-2025 inclus : date d’effet de la résiliation notée.');
  // L'administration : le même brouillon, nommé « brouillon » (il n'a pas de numéro).
  const pageAdministration = await connexion('SA');
  await pageAdministration.goto(`/contrats-recurrents/${facture.id}`, { waitUntil: 'networkidle' });
  await expect(sectionEcheancier(pageAdministration).getByRole('alert', { name: 'Périodes facturées au-delà de la résiliation' }))
    .toHaveText(`Période du 01-03-2025 au 31-03-2025 (brouillon) ${texteAuDela}`);
});

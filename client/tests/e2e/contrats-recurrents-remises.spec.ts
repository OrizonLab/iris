import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { test, expect, choisirClient } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Correctif des montants des contrats récurrents : règle des montants de Nelson du 05-12-2026, partie A (« Contrats de type
// ABONNEMENT : un prix par périodicité, avec remise »), mots cités : « Le prix de base d'une ligne est toujours mensuel. » ;
// « Une remise dépend de la périodicité de facturation du contrat : trimestrielle, semestrielle, annuelle. Aucune remise en
// mensuel. » ; « Les trois taux de remise sont des réglages de la société, vides par défaut (pas de valeur inventée). Ils
// préremplissent le contrat à sa création. » ; « Prix d'une période = prix mensuel × nombre de mois × (1 − remise), arrondi une
// seule fois. » ; « Sur le contrat, le prix de la période reste modifiable à la main pour tomber sur un prix rond. La remise
// affichée est alors recalculée. Exemple : 1 000,00 € par an au lieu de 1 200,00 €, remise affichée 16,67 %. » ; « L'écran
// montre toujours trois chiffres : le prix mensuel de base, le prix de la période, et l'équivalent par mois. » ; « La remise ne
// s'applique qu'au terme « à échoir » » ; partie C : « Une période incomplète […] est au prorata des jours de cette période,
// jamais des jours de l'année. ». Cadrage du correctif (v2), « Tests (redacteur-tests) », E2E : « réglages ; création d'un
// abonnement annuel prérempli ; ligne au prix rond ; trois chiffres ; échéancier ; historique « Remise pour paiement
// d'avance » » ; règles 1 (prix de la période, période incomplète au prorata du prix exact [Q4, Q7]), 3 (réglages), 4 (lecture
// des taux par l'assistante technique, choix par défaut confirmé par Nelson le 06-12-2026), 5 (préremplissage), 6 (R1 :
// périodicité figée par un prix saisi, choix par défaut confirmé le même jour, « 4. Confirme les deux »), 7 (prix saisi par
// unité, borné à arrondi(pu × P) [Q3, Q9], envoyé seulement s'il a été changé, C7), 8 (quatre chiffres de la fiche) ; écrans
// (« Remise pour paiement d’avance : trimestrielle (%) »…, « Prix de la période (par unité) », échéancier avec base et remise,
// historique « Remise pour paiement d’avance : 10 % → 5 % »). Les points marqués [Qn] suivent l'option recommandée de la
// question, retenue par Nelson le 06-12-2026 (« Q3: A », « Q4: A », « Q7: A », « Q9: A »).
//
// Parcours critique (montants et documents), dans Chromium :
//  1. un administrateur règle les trois taux de la société (3 %, 5 %, 10 %, exemple de Nelson) dans « Marges & Commissions »,
//     bloc « Contrats récurrents » ; une remise de 100 % est refusée par le navigateur, sans requête ; le journal
//     d'administration dit chaque taux en français ;
//  2. l'assistante technique crée un abonnement annuel à échoir : la remise est préremplie à 10 % (taux lus par la route des
//     remises), re-proposée à 3 % et 5 % au trimestre et au semestre, absente en mensuel et à terme échu ; chaque ligne est
//     « par mois » sans choix ; le prix de la période d'une unité est prérempli ; une ligne passe au prix rond de 1 000,00 € ;
//     l'aperçu montre les trois chiffres et la remise ;
//  3. la fiche montre la remise du contrat, les trois chiffres et la remise de chaque ligne, et l'échéancier avec la base et la
//     remise de chaque ligne de chaque période ;
//  4. un changement de périodicité est refusé (409, R1 : une ligne porte un prix saisi), sans écriture ; la remise passe de 10 %
//     à 5 %, ce qui recalcule la seule ligne sans prix saisi ; l'historique dit « Remise pour paiement d’avance : 10 % → 5 % ».
// Chaque écriture est relue par l'API. Les taux de la société sont vidés au début et à la fin (base conservée entre deux
// passages ; aucun autre parcours ne dépend de leur valeur, et vides est leur valeur par défaut).
//
// Montants (règle du 05-12-2026, recalculés à la main en fractions exactes, demi-centime au-dessus) : contrat du 15-03-2099,
// annuel, à échoir, engagé 24 mois sans reconduction (facturation jusqu'au 14-03-2101), trois périodes civiles : du 15-03-2099
// au 31-12-2099 (F = 9 + 17/31 mois), l'année 2100 entière, du 01-01-2101 au 14-03-2101 (F = 2 + 14/31 mois).
//  - L1, 1 × 100 € par mois, prix de la période saisi 1 000,00 € (au lieu de 1 080,00 € à 10 %) : fiche 100,00 € / 1 000,00 € /
//    83,33 € / remise 16,67 % (1 − 1 000 / 1 200) ; écarte la remise du contrat affichée (10 %, 90,00 € par mois) et le prix
//    calculé (1 080,00 €). Échéancier : 795,70 € (1 000 × F / 12 ; base 954,84 €, remise 159,14 €), 1 000,00 € (base
//    1 200,00 €, remise 200,00 €), 204,30 € (base 245,16 €, remise 40,86 €) ; écarte l'ancien prorata au jour sur 365
//    (800,00 € pour 292 jours) et un prorata de la base sans le prix saisi.
//  - L2, 1,5 × 29,95 € par mois (44,925 € : le prix mensuel de base au centime, demi au-dessus, vaut 44,93 €, et non 44,92 €), à
//    10 % : prix de la période 485,19 € (539,10 × 0,9, un seul arrondi ; un arrondi par mois donnerait 40,43 × 12 = 485,16 €),
//    équivalent 40,43 €, remise 10 % ; prérempli par unité 323,46 € (29,95 × 12 × 0,9). Échéancier : 386,07 € (base 428,96 €,
//    remise 42,89 €), 485,19 € (539,10 € ; 53,91 €), 99,12 € (110,14 € ; 11,02 €).
//  - À 5 %, L2 vaut 512,145 € exactement : 512,15 € (demi au-dessus ; 512,14 € à l'arrondi au pair, 512,16 € par mois),
//    équivalent 42,68 €, remise 5 % ; période incomplète au prorata du prix exact : 407,51 € (le prix arrondi 512,15 €
//    donnerait 407,52 €), puis 104,63 € ; L1, au prix saisi, ne change pas.

const NBSP = ' '; // espace insécable d'Intl avant « € » (fmtEuroCentime)
const NNBSP = ' '; // espace fine insécable d'Intl, séparateur des milliers en fr-FR
const euros = (texte: string) => `${texte.replace(' ', NNBSP)}${NBSP}€`; // « 1 000,00 » → forme de la fiche et de l'aperçu
const doc = (texte: string) => `${texte.replace(' ', NNBSP)} €`; // forme des documents (échéancier) : espace ordinaire avant « € »
const REFUS_PRIX_SAISI = 'Une ligne du contrat porte un prix de période saisi à la main : la périodicité et le terme ne changent plus. Pour les changer, annulez le contrat et créez-en un autre.';
const REMISES_VIDES = { tauxRemiseTrimestrielle: null, tauxRemiseSemestrielle: null, tauxRemiseAnnuelle: null };

const liste = (portee: Page | Locator, nom: string) => portee.getByRole('combobox', { name: nom, exact: true });
const zone = (portee: Page | Locator, nom: string) => portee.getByRole('textbox', { name: nom, exact: true });
// Champs dont le libellé porte aussi une aide ou un bouton : désignés par le début de leur libellé.
const champRemise = (portee: Locator) => portee.getByRole('textbox', { name: /^Remise pour paiement d’avance \(%\)/ });
const champPrixPeriode = (portee: Locator) => portee.getByRole('textbox', { name: /^Prix de la période \(par unité, € HT\)/ });
const sectionEcheancier = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Échéancier de facturation (prévisionnel)', exact: true }) });
const sectionLignes = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Lignes de prix', exact: true }) });
// Rangées de l'échéancier : [période, date de facturation prévue, détail par ligne, total HT], textes tels qu'affichés.
const rangees = (section: Locator) => section.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => {
  const td = [...tr.querySelectorAll('td')];
  return [td[0]?.textContent ?? '', td[1]?.textContent ?? '', [...(td[2]?.querySelectorAll('li') ?? [])].map((li) => li.textContent ?? ''), td[3]?.textContent ?? ''];
}));
// Lignes de la fiche : chaque cellule ; la cellule « Prix de la ligne HT » rendue en paires [terme, valeur].
const lignesFiche = (page: Page) => sectionLignes(page).locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => {
  const dl = td.querySelector('dl');
  return dl ? [...dl.querySelectorAll(':scope > div')].map((d) => [d.querySelector('dt')?.textContent ?? '', d.querySelector('dd')?.textContent ?? '']) : td.textContent ?? '';
})));
const enTete = async (page: Page) => Object.fromEntries(await page.locator('main dl:not(td dl) > div').evaluateAll((blocs) => blocs.map((b) => [b.querySelector('dt')?.textContent ?? '', b.querySelector('dd')?.textContent ?? ''])));

test('abonnement annuel avec remise pour paiement d’avance : l’administrateur règle les trois taux, l’assistante technique crée le contrat prérempli à 10 %, passe une ligne au prix rond de 1 000,00 €, lit les trois chiffres et l’échéancier (base et remise), voit la périodicité figée par le prix saisi, ramène la remise à 5 % ; l’historique le dit en français', async ({ connexion, request, session, creerClient }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const envoyer = async (methode: 'post' | 'put', path: string, data?: object) => {
    const reponse = await request[methode](`${api}${path}`, { headers, data });
    expect(reponse.ok(), `${path} : ${await reponse.text()}`).toBeTruthy();
    return reponse.json();
  };
  const lire = async (path: string) => {
    const reponse = await request.get(`${api}${path}`, { headers });
    expect(reponse.ok(), `${path} : ${reponse.status()}`).toBeTruthy();
    return reponse.json();
  };
  const suffixe = `${Date.now()}-${randomInt(1_000_000)}`;
  await envoyer('put', '/parametres', REMISES_VIDES);
  try {
    const client = await creerClient(`remises ${suffixe}`, false);
    const admin = await envoyer('post', '/users', { email: `remises.ad.${suffixe}@iris.test`, name: `Administrateur remises ${suffixe}`, role: 'ADMIN' }) as { id: string; name: string };
    const assistante = await envoyer('post', '/users', { email: `remises.at.${suffixe}@iris.test`, name: `Assistante technique remises ${suffixe}`, role: 'ASSISTANTE_TECHNIQUE' }) as { id: string; name: string };

    // 1. Réglages de la société par l'administrateur : bloc « Contrats récurrents » de « Marges & Commissions », vide par défaut.
    const pageAdmin = await connexion(admin);
    const reglages: string[] = [];
    pageAdmin.on('request', (r) => { if (r.method() === 'PUT' && new URL(r.url()).pathname === '/api/parametres') reglages.push(r.postData() ?? ''); });
    await pageAdmin.goto('/admin', { waitUntil: 'networkidle' });
    await pageAdmin.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
    const blocReglages = pageAdmin.locator('section').filter({ has: pageAdmin.getByRole('heading', { name: 'Contrats récurrents', exact: true }) });
    await expect(blocReglages).toBeVisible();
    await expect(blocReglages).toContainText('Aucune remise en mensuel, ni à terme échu, ni sur un contrat de maintenance. Vide : aucune remise n’est proposée.');
    const taux = (periodicite: string) => zone(blocReglages, `Remise pour paiement d’avance : ${periodicite} (%)`);
    for (const periodicite of ['trimestrielle', 'semestrielle', 'annuelle']) await expect(taux(periodicite), `${periodicite} : vide par défaut`).toHaveValue('');
    // Mot proscrit par le cadrage (N1) : « escompte ».
    await expect(blocReglages).not.toContainText(/escompte/i);
    // Remise de 100 % (le serveur exige moins de 100 %) : refusée par le navigateur (motif du champ), aucune requête.
    await taux('trimestrielle').fill('3');
    await taux('semestrielle').fill('5');
    await taux('annuelle').fill('100');
    await blocReglages.getByRole('button', { name: 'Enregistrer les remises' }).click();
    expect(await taux('annuelle').evaluate((e) => (e as HTMLInputElement).validity.patternMismatch)).toBe(true);
    expect(reglages, 'aucune requête pour une remise de 100 %').toEqual([]);
    await taux('annuelle').fill('10');
    const enregistrement = pageAdmin.waitForResponse((r) => new URL(r.url()).pathname === '/api/parametres' && r.request().method() === 'PUT');
    await blocReglages.getByRole('button', { name: 'Enregistrer les remises' }).click();
    const reponseReglages = await enregistrement;
    expect(reponseReglages.status(), await reponseReglages.text()).toBe(200);
    // Seuls les trois réglages partent, tels que tapés.
    expect(reponseReglages.request().postDataJSON()).toEqual({ tauxRemiseTrimestrielle: '3', tauxRemiseSemestrielle: '5', tauxRemiseAnnuelle: '10' });
    expect(reglages, 'une seule requête : celle de la remise de 10 %').toHaveLength(1);
    await expect(blocReglages.getByRole('status')).toHaveText('Remises pour paiement d’avance enregistrées. Elles préremplissent les prochains abonnements créés.');
    expect(await lire('/parametres')).toMatchObject({ tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: 5, tauxRemiseAnnuelle: 10 });
    // Rechargé, le bloc montre les taux enregistrés.
    await pageAdmin.reload({ waitUntil: 'networkidle' });
    await pageAdmin.getByRole('button', { name: 'Marges & Commissions', exact: true }).click();
    await expect(taux('trimestrielle')).toHaveValue('3');
    await expect(taux('semestrielle')).toHaveValue('5');
    await expect(taux('annuelle')).toHaveValue('10');
    // Journal d'administration : l'entrée de l'administrateur dit chaque taux en français, avant (vide) et après.
    await pageAdmin.getByRole('button', { name: 'Journal', exact: true }).click();
    const entreeJournal = pageAdmin.getByRole('table', { name: 'Entrées du journal' }).locator('tr', { hasText: admin.name }).filter({ hasText: 'Remise pour paiement d’avance' });
    await expect(entreeJournal).toHaveCount(1);
    for (const [periodicite, valeur] of [['trimestrielle', '3'], ['semestrielle', '5'], ['annuelle', '10']]) {
      await expect(entreeJournal).toContainText(`Remise pour paiement d’avance : ${periodicite} (%) : —`);
      await expect(entreeJournal).toContainText(`Remise pour paiement d’avance : ${periodicite} (%) : ${valeur}`);
    }
    await expect(entreeJournal).not.toContainText(/tauxRemise|escompte/);

    // 2. Création par l'assistante technique : les taux de la société sont lus par la route des remises (ouverte à son compte).
    const page = await connexion(assistante);
    await page.goto('/contrats-recurrents', { waitUntil: 'networkidle' });
    const lectureRemises = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents/remises');
    await page.getByRole('button', { name: 'Nouveau contrat récurrent' }).click();
    const reponseRemises = await lectureRemises;
    expect(reponseRemises.status()).toBe(200);
    // Depuis le lot K-4a, la route des remises rend aussi le taux d'augmentation annuelle des abonnements (0 par défaut : aucun
    // parcours ne le laisse changé).
    expect(await reponseRemises.json()).toEqual({ tauxRemiseTrimestrielle: 3, tauxRemiseSemestrielle: 5, tauxRemiseAnnuelle: 10, tauxAugmentationAbonnements: 0 });
    const formulaire = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Nouveau contrat récurrent' }) });
    // Lot K-3a-1 : le type du client, relu à son choix, remplace le régime par la valeur proposée ; attendu avant de le choisir.
    const typeDuClient = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/clients/${client.id}` && r.request().method() === 'GET');
    await choisirClient(page, client);
    await typeDuClient;
    const libelle = `Télésurveillance annuelle remisée ${suffixe}`;
    await liste(formulaire, 'Type').selectOption({ label: 'Abonnement' });
    await zone(formulaire, 'Date de début (JJ-MM-AAAA)').first().fill('15-03-2099');
    await zone(formulaire, 'Libellé').fill(libelle);
    await expect(champRemise(formulaire)).toHaveCount(0);
    await liste(formulaire, 'Périodicité de facturation').selectOption({ label: 'Annuelle' });
    await expect(champRemise(formulaire), 'sans terme choisi, pas de remise').toHaveCount(0);
    await liste(formulaire, 'Terme').selectOption({ label: 'À échoir' });
    // Préremplie depuis les réglages, re-proposée à chaque périodicité ; absente en mensuel et à terme échu.
    await expect(champRemise(formulaire)).toHaveValue('10');
    await expect(formulaire).toContainText('Proposée depuis les réglages de la société pour cette périodicité ; vide : aucune remise.');
    for (const [periodicite, attendu] of [['Trimestrielle', '3'], ['Semestrielle', '5'], ['Mensuelle', null], ['Annuelle', '10']] as const) {
      await liste(formulaire, 'Périodicité de facturation').selectOption({ label: periodicite });
      if (attendu === null) await expect(champRemise(formulaire), `${periodicite} : aucune remise`).toHaveCount(0);
      else await expect(champRemise(formulaire), periodicite).toHaveValue(attendu);
    }
    await liste(formulaire, 'Terme').selectOption({ label: 'Échu' });
    await expect(champRemise(formulaire), 'terme échu : aucune remise').toHaveCount(0);
    await liste(formulaire, 'Terme').selectOption({ label: 'À échoir' });
    await expect(champRemise(formulaire)).toHaveValue('10');
    await liste(formulaire, 'Engagement').selectOption({ label: 'Avec engagement' });
    await zone(formulaire, 'Durée d’engagement (mois)').fill('24');
    await liste(formulaire, 'Reconduction tacite').selectOption({ label: 'Non' });
    // Lot K-3a-1 : préavis (0 : aucun préavis) et régime du client ; sans reconduction tacite, aucune durée de reconduction.
    await expect(zone(formulaire, 'Durée de chaque reconduction (mois)')).toHaveCount(0);
    await formulaire.getByRole('textbox', { name: 'Préavis de résiliation (mois)' }).fill('0');
    await liste(formulaire, 'Client consommateur ou non-professionnel').selectOption({ label: 'Non' });

    // Deux lignes : « par mois » sans choix ; prix de la période d'une unité prérempli ; aperçu des trois chiffres et de la remise.
    await formulaire.getByRole('button', { name: 'Ajouter une ligne de prix' }).click();
    await formulaire.getByRole('button', { name: 'Ajouter une ligne de prix' }).click();
    const lignesSaisies = formulaire.locator('fieldset');
    await expect(lignesSaisies).toHaveCount(2);
    const l1 = `Télésurveillance remises ${suffixe}`;
    const l2 = `Supervision remises ${suffixe}`;
    const saisir = async (fieldset: Locator, designation: string, quantite: string, prix: string) => {
      await zone(fieldset, 'Désignation').fill(designation);
      await liste(fieldset, 'Nature').selectOption({ label: 'Prestation' });
      await zone(fieldset, 'Quantité').fill(quantite);
      await zone(fieldset, 'Prix unitaire HT (€)').fill(prix);
      await zone(fieldset, 'Taux de TVA (%)').fill('20');
      await zone(fieldset, 'Date de début (JJ-MM-AAAA)').fill('15-03-2099');
    };
    const apercu = (fieldset: Locator) => fieldset.locator('[aria-live="polite"] p').first();
    const premiere = lignesSaisies.nth(0);
    const seconde = lignesSaisies.nth(1);
    await saisir(premiere, l1, '1', '100');
    await saisir(seconde, l2, '1,5', '29,95');
    for (const fieldset of [premiere, seconde]) {
      await expect(liste(fieldset, 'Base du prix'), 'abonnement : pas de choix de la base du prix').toHaveCount(0);
      await expect(fieldset).toContainText('Base du prixpar mois (abonnement)');
    }
    await expect(champPrixPeriode(premiere)).toHaveValue('1080,00');
    await expect(apercu(premiere)).toHaveText(`Prix mensuel de base : ${euros('100,00')} · Prix de la période : ${euros('1 080,00')} · Équivalent par mois : ${euros('90,00')} · Remise : 10 %`);
    await expect(champPrixPeriode(seconde)).toHaveValue('323,46');
    await expect(apercu(seconde)).toHaveText(`Prix mensuel de base : ${euros('44,93')} · Prix de la période : ${euros('485,19')} · Équivalent par mois : ${euros('40,43')} · Remise : 10 %`);
    // Prix de la période au-delà du prix mensuel × 12 (1 200,00 € par unité) : l'aperçu l'annonce refusé.
    await champPrixPeriode(premiere).fill('1200,01');
    await expect(premiere).toContainText('Le prix de la période dépasse le prix mensuel multiplié par le nombre de mois : il sera refusé.');
    // Prix rond : 1 000,00 € par an au lieu de 1 080,00 € ; la remise affichée est recalculée (exemple de Nelson).
    await champPrixPeriode(premiere).fill('1000');
    await expect(premiere).not.toContainText('il sera refusé');
    await expect(apercu(premiere)).toHaveText(`Prix mensuel de base : ${euros('100,00')} · Prix de la période : ${euros('1 000,00')} · Équivalent par mois : ${euros('83,33')} · Remise : 16,67 %`);
    await expect(premiere.getByRole('button', { name: 'Reprendre le prix calculé avec la remise' })).toBeVisible();
    await expect(seconde.getByRole('button', { name: 'Reprendre le prix calculé avec la remise' })).toHaveCount(0);

    const creation = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/contrats-recurrents' && r.request().method() === 'POST');
    await formulaire.getByRole('button', { name: 'Créer le contrat' }).click();
    const reponseCreation = await creation;
    expect(reponseCreation.status(), await reponseCreation.text()).toBe(201);
    // Corps : la remise préremplie, chaque ligne « par mois » ; le prix de la période n'est envoyé que pour la ligne où il a été
    // changé (C7). Lot K-4a : l'augmentation annuelle préremplie depuis les paramètres (0 par défaut), telle qu'affichée.
    expect(reponseCreation.request().postDataJSON()).toEqual({
      clientId: client.id, type: 'ABONNEMENT', libelle, dateDebut: '15-03-2099', periodiciteFacturationMois: '12', terme: 'A_ECHOIR', tauxRemise: '10', tauxAugmentation: '0',
      dureeEngagementMois: '24', reconductionTacite: false, preavisMois: '0', regimeConsommateur: false,
      lignes: [
        { designation: l1, nature: 'PRESTATION', quantite: '1', prixUnitaireHt: '100', periodePrix: 'MOIS', prixPeriodeHt: '1000', tauxTva: '20', dateDebut: '15-03-2099' },
        { designation: l2, nature: 'PRESTATION', quantite: '1,5', prixUnitaireHt: '29,95', periodePrix: 'MOIS', tauxTva: '20', dateDebut: '15-03-2099' },
      ],
    });
    const contratId = (await reponseCreation.json()).id as string;
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/contrats-recurrents/${contratId}`);

    // 3. Fiche : remise du contrat ; trois chiffres et remise de chaque ligne ; échéancier avec base et remise.
    await expect(page.getByRole('heading', { level: 1, name: libelle })).toBeVisible();
    expect(await enTete(page)).toEqual({
      Client: client.raisonSociale, Type: 'Abonnement', Statut: 'Actif', 'Date de début': '15-03-2099', 'Date de signature': '—',
      'Périodicité de facturation': 'Annuelle', Terme: 'À échoir', Engagement: '24 mois', 'Reconduction tacite': 'Non',
      'Durée de chaque reconduction': '—', 'Préavis de résiliation': 'Aucun préavis', 'Client consommateur ou non-professionnel': 'Non',
      'Remise pour paiement d’avance': '10 %', 'Augmentation annuelle': 'Aucune (0 %)', 'Location de matériel en propre': 'Non',
      'Commercial (commissions)': 'Aucun',
    });
    expect(await sectionLignes(page).locator('thead th').allTextContents()).toEqual(['Désignation', 'Nature', 'Quantité', 'Prix unitaire HT', 'Prix de la ligne HT', 'TVA', 'Début', 'Fin', 'Actions']);
    // Cellule des actions : depuis le lot R-1168-1 (#1171), « Corriger le texte » suit « Clôturer la ligne » sur chaque ligne d'un
    // contrat actif (textContent de la cellule, sans séparateur).
    const actions = 'Clôturer la ligneCorriger le texte';
    const ficheL1 = (periode: string) => [
      l1, 'Prestation', '1', `${euros('100,00')} par mois`,
      [['Prix mensuel de base : ', euros('100,00')], ['Prix de la période (annuelle) : ', `${euros('1 000,00')} (prix saisi : ${euros('1 000,00')} par unité)`], ['Équivalent par mois : ', euros('83,33')], ['Remise : ', periode]],
      '20 %', '15-03-2099', 'À venir', actions,
    ];
    const ficheL2 = (prixPeriode: string, equivalent: string, remise: string) => [
      l2, 'Prestation', '1,5', `${euros('29,95')} par mois`,
      [['Prix mensuel de base : ', euros('44,93')], ['Prix de la période (annuelle) : ', euros(prixPeriode)], ['Équivalent par mois : ', euros(equivalent)], ['Remise : ', remise]],
      '20 %', '15-03-2099', 'À venir', actions,
    ];
    expect(await lignesFiche(page)).toEqual([ficheL1('16,67 %'), ficheL2('485,19', '40,43', '10 %')]);
    const chiffresApi = async () => ((await lire(`/contrats-recurrents/${contratId}`)).lignes as Record<string, unknown>[])
      .map((l) => [l.designation, l.quantite, l.prixUnitaireHt, l.periodePrix, l.prixPeriodeHt, l.prixMensuelBase, l.prixPeriode, l.equivalentMensuel, l.remiseAffichee]);
    expect(await chiffresApi()).toEqual([
      [l1, 1, 100, 'MOIS', 1000, 100, 1000, 83.33, 16.67],
      [l2, 1.5, 29.95, 'MOIS', null, 44.93, 485.19, 40.43, 10],
    ]);
    expect((await lire(`/contrats-recurrents/${contratId}`)).tauxRemise).toBe(10);

    const section = sectionEcheancier(page);
    await expect(section).toContainText('Facturation jusqu’au 14-03-2101 inclus : fin de l’engagement, sans reconduction tacite.');
    const echeancier = (l2Montants: [string, string, string][], totaux: string[]) => [
      ['du 15-03-2099 au 31-12-2099', '15-03-2099', [`${l1} : ${doc('795,70')} (TVA 20 %, base ${doc('954,84')}, remise ${doc('159,14')})`, `${l2} : ${doc(l2Montants[0][0])} (TVA 20 %, base ${doc(l2Montants[0][1])}, remise ${doc(l2Montants[0][2])})`], doc(totaux[0])],
      ['du 01-01-2100 au 31-12-2100', '01-01-2100', [`${l1} : ${doc('1 000,00')} (TVA 20 %, base ${doc('1 200,00')}, remise ${doc('200,00')})`, `${l2} : ${doc(l2Montants[1][0])} (TVA 20 %, base ${doc(l2Montants[1][1])}, remise ${doc(l2Montants[1][2])})`], doc(totaux[1])],
      ['du 01-01-2101 au 14-03-2101', '01-01-2101', [`${l1} : ${doc('204,30')} (TVA 20 %, base ${doc('245,16')}, remise ${doc('40,86')})`, `${l2} : ${doc(l2Montants[2][0])} (TVA 20 %, base ${doc(l2Montants[2][1])}, remise ${doc(l2Montants[2][2])})`], doc(totaux[2])],
    ];
    expect(await rangees(section)).toEqual(echeancier(
      [['386,07', '428,96', '42,89'], ['485,19', '539,10', '53,91'], ['99,12', '110,14', '11,02']],
      ['1 181,77', '1 485,19', '303,42'],
    ));
    // Rien d'illisible : ni date ISO, ni objet, ni nombre au point, ni mot proscrit.
    const texte = await section.evaluate((e) => (e as HTMLElement).innerText);
    expect(texte).not.toMatch(/(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)|[{}]|NaN|undefined|null|\d\.\d{2}(?!\d)|escompte|rattrapage/i);

    // 4. Périodicité figée par le prix saisi (R1) : passage au semestre, remise re-proposée à 5 %, refus 409 affiché, rien d'écrit.
    const ecritures: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/api/contrats-recurrents')) ecritures.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const edition = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Modifier le contrat récurrent' }) });
    await expect(champRemise(edition)).toHaveValue('10');
    await liste(edition, 'Périodicité de facturation').selectOption({ label: 'Semestrielle' });
    await expect(champRemise(edition)).toHaveValue('5');
    await zone(edition, 'Motif (obligatoire)').fill('Passage au semestre demandé par le client');
    const refus = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    const reponseRefus = await refus;
    expect(reponseRefus.status(), await reponseRefus.text()).toBe(409);
    expect(reponseRefus.request().postDataJSON()).toMatchObject({ periodiciteFacturationMois: '6', tauxRemise: '5', motif: 'Passage au semestre demandé par le client' });
    await expect(edition.getByRole('alert')).toHaveText(REFUS_PRIX_SAISI);
    expect(await lire(`/contrats-recurrents/${contratId}`)).toMatchObject({ periodiciteFacturationMois: 12, tauxRemise: 10 });
    // Retour à l'annuel : la remise en place revient (10 %) ; elle passe à 5 %, seule envoyée.
    await liste(edition, 'Périodicité de facturation').selectOption({ label: 'Annuelle' });
    await expect(champRemise(edition)).toHaveValue('10');
    await champRemise(edition).fill('5');
    await zone(edition, 'Motif (obligatoire)').fill('Remise ramenée à 5 % à la demande du client');
    const modification = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/contrats-recurrents/${contratId}` && r.request().method() === 'PATCH');
    await edition.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    const reponseModification = await modification;
    expect(reponseModification.status(), await reponseModification.text()).toBe(200);
    const corpsModification = reponseModification.request().postDataJSON();
    expect(Object.keys(corpsModification).sort()).toEqual(['expectedUpdatedAt', 'motif', 'tauxRemise']);
    expect([corpsModification.tauxRemise, corpsModification.motif]).toEqual(['5', 'Remise ramenée à 5 % à la demande du client']);
    expect(ecritures).toEqual([`PATCH /api/contrats-recurrents/${contratId}`, `PATCH /api/contrats-recurrents/${contratId}`]);
    await expect(edition).toHaveCount(0);
    await expect.poll(async () => (await enTete(page))['Remise pour paiement d’avance']).toBe('5 %');
    // La ligne au prix saisi ne change pas ; l'autre suit la nouvelle remise (512,145 € → 512,15 €).
    await expect.poll(async () => (await lignesFiche(page))[1]).toEqual(ficheL2('512,15', '42,68', '5 %'));
    expect((await lignesFiche(page))[0]).toEqual(ficheL1('16,67 %'));
    expect(await chiffresApi()).toEqual([
      [l1, 1, 100, 'MOIS', 1000, 100, 1000, 83.33, 16.67],
      [l2, 1.5, 29.95, 'MOIS', null, 44.93, 512.15, 42.68, 5],
    ]);
    expect(await lire(`/contrats-recurrents/${contratId}`)).toMatchObject({ periodiciteFacturationMois: 12, tauxRemise: 5 });
    await expect.poll(async () => rangees(section)).toEqual(echeancier(
      [['407,51', '428,96', '21,45'], ['512,15', '539,10', '26,95'], ['104,63', '110,14', '5,51']],
      ['1 203,21', '1 512,15', '308,93'],
    ));

    // Historique : la modification de la remise en français, avec son motif ; le refus n'y figure pas.
    const historique = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Historique', exact: true }) });
    const entrees = historique.locator('li');
    await expect(entrees).toHaveCount(2);
    expect(await entrees.evaluateAll((items) => items.map((li) => li.querySelector('span')?.textContent ?? ''))).toEqual(['Modification', 'Création']);
    await expect(entrees.nth(0)).toContainText('Remise pour paiement d’avance : 10 % → 5 %');
    await expect(entrees.nth(0)).toContainText('Motif : Remise ramenée à 5 % à la demande du client');
    await expect(entrees.nth(0)).toContainText(/ · \d{2}-\d{2}-\d{4} \d{2}:\d{2} · Assistante technique remises /);
    await expect(entrees.nth(1)).toContainText(`Contrat « ${libelle} » créé, avec 2 lignes.`);
    const texteHistorique = (await historique.textContent()) ?? '';
    expect(texteHistorique).not.toMatch(/[{}]|\d{4}-\d{2}-\d{2}|tauxRemise|Semestrielle|semestre demandé/);
  } finally {
    await envoyer('put', '/parametres', REMISES_VIDES);
  }
});

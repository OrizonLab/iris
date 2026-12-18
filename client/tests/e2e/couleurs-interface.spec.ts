import type { Locator, Page } from '@playwright/test';
import { test, expect, jetonPour } from './fixtures';

const api = `http://127.0.0.1:${process.env.E2E_API_PORT || '3001'}/api`;

// Lot « Couleurs paramétrables de l'interface » (cadrage v2 du 18-12-2026 ; réponse de Nelson du 13-12-2026, mot pour mot :
// « Charte graphique : possibilité de parametrer les couleurs de maniere basique. », lecture retenue : « un réglage simple des
// couleurs principales de l'interface, par la société, journalisé ; la charte par défaut reste celle d'Iris » ; choix du lot par
// Nelson le 18-12-2026). Critères observables du cadrage, joués dans Chromium :
//  - sans réglage, interface d'Iris, sauf le survol du bouton principal (#1d4ed8 au lieu de #024080, #299) ;
//  - le super administrateur choisit une couleur d'accent valide : après enregistrement, sans recharger, le lien actif du menu et
//    les boutons principaux la prennent ; après rechargement aussi ; une ligne du journal « Société » montre avant et après ;
//  - une couleur trop claire est refusée (message exact sous le sélecteur), rien n'est écrit ; points tranchés par Claude Code le
//    18-12-2026 : l'écran n'envoie pas la fiche tant qu'une couleur est refusée (bouton actif, aucune requête, message repris en
//    erreur de page) ; la couleur foncée est contrôlée contre #dde1e4 seul ; textes d'écran à l'apostrophe typographique ;
//    « Revenir aux couleurs d’Iris » absent pour un compte qui n'est pas super administrateur ; `couleurSecondaire` n'est plus
//    envoyée par l'écran ;
//  - « Revenir aux couleurs d’Iris » puis « Enregistrer » remet les trois réglages à vide ; l'interface reprend les couleurs d'Iris ;
//  - fin de session : la page de connexion reprend les couleurs d'Iris ; avec une session ouverte et un accent réglé, la connexion,
//    l'accès de secours, l'accès refusé, le retour de connexion Microsoft et le planning public gardent les couleurs d'Iris
//    (choix par défaut, à confirmer : elles gardent l'identité d'Iris, comme le nom depuis le lot P0).
// Les réglages sont remis à vide par l'API au début et dans un `finally` : le parcours ne dépend d'aucune donnée d'un autre fichier
// et n'en laisse aucune (CI : quatre parts, chacune sur sa base neuve ; en local, base conservée).

const CHAMPS = ['couleurInterfaceFoncee', 'couleurInterfacePrincipale', 'couleurInterfaceAccent'] as const;
type Champ = typeof CHAMPS[number];
const LIBELLES: Record<Champ, string> = {
  couleurInterfaceFoncee: 'Couleur foncée de l’interface',
  couleurInterfacePrincipale: 'Couleur principale de l’interface',
  couleurInterfaceAccent: 'Couleur d’accent de l’interface',
};
const IRIS: Record<Champ, string> = { couleurInterfaceFoncee: '#172554', couleurInterfacePrincipale: '#1e3a8a', couleurInterfaceAccent: '#2563eb' };
const VIDES = { couleurInterfaceFoncee: null, couleurInterfacePrincipale: null, couleurInterfaceAccent: null };
const JETONS: Record<Champ, string> = { couleurInterfaceFoncee: '--color-primary-dark', couleurInterfacePrincipale: '--color-primary', couleurInterfaceAccent: '--color-accent' };
// #777777 : contraste de 4,478089 avec le blanc ; message arrondi vers le bas (cadrage : `Math.floor(r × 100 + 1e-9) / 100`) :
// « 4,47 », et non « 4,48 » (arrondi au plus proche).
const REFUS_777777 = 'Couleur d’accent de l’interface trop claire : contraste de 4,47:1 avec le blanc, il faut au moins 4,5:1.';
// #767676 : 4,54:1 avec le blanc (admise comme accent ou principale), 3,453130 avec #dde1e4 : refusée comme couleur foncée, au
// message du fond gris (« 3,45 »). Écarte un écran qui ne contrôlerait la couleur foncée qu'avec le blanc.
const REFUS_FONCEE_767676 = 'Couleur foncée de l’interface trop claire : contraste de 3,45:1 avec le fond gris des boutons secondaires, il faut au moins 4,5:1.';
// Couleurs foncée et principale réglées (contraste 9,11 et 9,37 avec le blanc ; la foncée 6,93 avec #dde1e4).
const FONCEE = '#14532d';
const PRINCIPALE = '#7c2d12';

const hexEnRgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const rgb = (hex: string) => `rgb(${hexEnRgb(hex).join(', ')})`;
// Accent propre à ce passage, pour que la ligne du journal lue soit la sienne (base conservée en local) : chaque canal entre 0 et
// 100, donc au plus #646464, à 5,92:1 avec le blanc (admise) ; jamais la couleur d'accent d'Iris (#2563eb, bleu à 235).
const accentDuPassage = () => `#${Array.from({ length: 3 }, () => Math.floor(Math.random() * 101).toString(16).padStart(2, '0')).join('')}`;

// Couleur calculée lue telle que le navigateur la rend : « rgb(r, g, b) » ou, pour un color-mix, « color(srgb r g b) ».
function composantes(valeur: string): number[] {
  const enRgb = valeur.match(/^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
  if (enRgb) return enRgb.slice(1, 4).map(Number);
  const enSrgb = valeur.match(/^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)/);
  if (enSrgb) return enSrgb.slice(1, 4).map((v) => Number(v) * 255);
  throw new Error(`couleur illisible : ${valeur}`);
}
const fond = (element: Locator) => element.evaluate((noeud) => getComputedStyle(noeud).backgroundColor);
// Survol attendu quand un accent est réglé : color-mix(in srgb, ACCENT 85%, black), soit 85 % de chaque canal (choix par défaut, à
// confirmer). Écarte un survol resté à #1d4ed8 (accent d'Iris foncé), un mélange au blanc (plus clair) ou dans une autre proportion.
async function verifierSurvol(page: Page, bouton: Locator, attendu: number[]) {
  await bouton.hover();
  await expect.poll(async () => composantes(await fond(bouton)).map((v, i) => Math.abs(v - attendu[i]) <= 1).every(Boolean), {
    message: `survol de ${await bouton.textContent()} : ${attendu.join(', ')} attendu`,
  }).toBe(true);
  await page.mouse.move(0, 0);
}
const survolDe = (hex: string) => hexEnRgb(hex).map((v) => v * 0.85);
// Dégradé du menu (.sidebar : linear-gradient(180deg, foncée 0%, principale 100%)), tel que Chromium le sérialise (sens par défaut
// omis ou écrit).
const echapper = (texte: string) => texte.replace(/[()]/g, '\\$&');
const degrade = (haut: string, bas: string) => new RegExp(`^linear-gradient\\((180deg, )?${echapper(rgb(haut))} 0%, ${echapper(rgb(bas))} 100%\\)$`);

// Sans transition, le style calculé s'applique aussitôt (modèle : boutons-desactives.spec.ts).
async function sansTransition(page: Page) {
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
}
// Valeur effective d'un jeton sur <html>, et propriétés posées en ligne.
const jetonEffectif = (page: Page, jeton: string) => page.evaluate((nom) => getComputedStyle(document.documentElement).getPropertyValue(nom).trim().toLowerCase(), jeton);
async function verifierCouleursIris(page: Page, ou: string) {
  for (const champ of CHAMPS) {
    await expect.poll(() => jetonEffectif(page, JETONS[champ]), { message: `${ou} : ${JETONS[champ]}` }).toBe(IRIS[champ]);
  }
  await expect.poll(() => jetonEffectif(page, '--color-accent-survol'), { message: `${ou} : survol` }).toBe('#1d4ed8');
  const enLigne = await page.evaluate(() => ['--color-primary-dark', '--color-primary', '--color-accent', '--color-accent-survol']
    .map((nom) => document.documentElement.style.getPropertyValue(nom)).filter(Boolean));
  expect(enLigne, `${ou} : aucune couleur réglée en ligne sur <html>`).toEqual([]);
}

test('le super administrateur règle les couleurs de l’interface : appliquées sans recharger puis après rechargement, journalisées ; une couleur trop claire est refusée sans rien écrire ; « Revenir aux couleurs d’Iris » les remet à vide', async ({ allerSurPageAdmin, request, session }) => {
  test.slow();
  const headers = { Authorization: `Bearer ${session.token}` };
  const lireSociete = async () => (await (await request.get(`${api}/company`, { headers })).json()) as Record<string, string | null>;
  const couleursEnBase = async () => { const societe = await lireSociete(); return Object.fromEntries(CHAMPS.map((champ) => [champ, societe[champ]])); };
  const entreesSociete = async () => ((await (await request.get(`${api}/journal-administration?type=SOCIETE`, { headers })).json()) as { entrees: { id: string; avant: Record<string, unknown> | null; apres: Record<string, unknown> | null }[] }).entrees;
  const remettreAVide = async () => {
    const reponse = await request.put(`${api}/company`, { headers, data: VIDES });
    expect(reponse.ok(), await reponse.text()).toBeTruthy();
  };
  const accent = accentDuPassage();
  await remettreAVide();
  try {
    const page = await allerSurPageAdmin('/societe');
    await sansTransition(page);
    const bloc = page.getByTestId('couleurs-interface');
    await expect(bloc).toBeVisible();
    await expect(bloc.getByRole('heading', { name: 'Couleurs de l’interface', exact: true })).toBeVisible();
    await expect(bloc.getByText('Vide : couleur d’Iris. En mode sombre, titres et liens gardent des teintes claires fixes : la couleur réglée se voit sur le menu et les boutons.', { exact: true })).toBeVisible();
    // Descriptions des trois sélecteurs (cadrage, périmètre 5), et « (couleur d’Iris) » à côté de chacun tant que le réglage est vide.
    for (const description of ['Couleur foncée : haut du menu, titres', 'Couleur principale : bas du menu, cadres', 'Couleur d’accent : boutons, liens, élément actif du menu']) {
      await expect(bloc.getByText(description)).toBeVisible();
    }
    await expect(bloc.getByText('(couleur d’Iris)', { exact: true })).toHaveCount(3);
    const selecteur = (champ: Champ) => bloc.getByLabel(LIBELLES[champ], { exact: true });
    const lienActif = page.locator('.sidebar .nav-link.active');
    const menu = page.locator('.sidebar');
    const enregistrer = page.getByRole('button', { name: 'Enregistrer', exact: true });
    await expect(lienActif).toHaveCount(1);

    // Bloc des documents (périmètre 5) : la couleur des PDF seule, sous son nouveau nom ; la couleur secondaire, inutilisée, n'a
    // plus de sélecteur (gardée en base et dans l'API). Quatre sélecteurs en tout : celui des documents et les trois de l'interface.
    await expect(page.getByRole('heading', { name: 'Couleurs des documents', exact: true })).toBeVisible();
    await expect(page.getByText('Couleurs de marque')).toHaveCount(0);
    await expect(page.getByText('Couleur secondaire')).toHaveCount(0);
    await expect(page.getByLabel('Couleur des documents PDF', { exact: true })).toHaveCount(1);
    await expect(page.getByText('En-tête des devis, factures, avoirs, comptes rendus, contrats et rapports de chantier.')).toBeVisible();
    await expect(page.locator('input[type="color"]')).toHaveCount(4);
    await expect(bloc.locator('input[type="color"]')).toHaveCount(3);

    // Sans réglage : chaque sélecteur montre la couleur d'Iris ; menu et bouton principal aux couleurs d'Iris ; survol #1d4ed8 (#299).
    for (const champ of CHAMPS) await expect(selecteur(champ)).toHaveValue(IRIS[champ]);
    await expect(lienActif).toHaveCSS('background-color', rgb(IRIS.couleurInterfaceAccent));
    await expect(enregistrer).toHaveCSS('background-color', rgb(IRIS.couleurInterfaceAccent));
    await expect(menu).toHaveCSS('background-image', degrade(IRIS.couleurInterfaceFoncee, IRIS.couleurInterfacePrincipale));
    await verifierSurvol(page, enregistrer, hexEnRgb('#1d4ed8'));
    await verifierCouleursIris(page, 'page Société, sans réglage');

    // Couleur trop claire : le message exact du serveur sous le sélecteur. Point tranché le 18-12-2026 : le bouton reste actif ;
    // à l'enregistrement, l'écran n'envoie rien (aucune requête PUT /api/company) et reprend le message en erreur de page ; rien
    // n'est écrit (ni réglage, ni journal) et l'interface garde ses couleurs. Écarte un écran qui enverrait quand même (le serveur
    // refuserait, mais le cadrage veut l'avertissement avant l'envoi), qui griserait le bouton, ou qui ne dirait rien en tête.
    const envoisSociete: string[] = [];
    page.on('request', (requete) => {
      if (requete.method() === 'PUT' && new URL(requete.url()).pathname === '/api/company') envoisSociete.push(requete.postData() ?? '');
    });
    const journalAvant = (await entreesSociete()).map((e) => e.id);
    await selecteur('couleurInterfaceAccent').fill('#777777');
    await expect(bloc.getByTestId('refus-couleurInterfaceAccent')).toHaveText(REFUS_777777);
    await expect(selecteur('couleurInterfaceAccent')).toHaveValue('#777777');
    await expect(bloc.getByText('(couleur d’Iris)', { exact: true })).toHaveCount(2);
    await expect(enregistrer).toBeEnabled();
    await enregistrer.click();
    // Le message en tête de page est posé avant tout envoi : quand il est visible, le gestionnaire a rendu la main sans requête.
    await expect(page.getByText(REFUS_777777, { exact: true })).toHaveCount(2);
    await expect(bloc.getByText(REFUS_777777, { exact: true })).toHaveCount(1);
    await expect(page.getByText('Identité de la société enregistrée.', { exact: true })).toHaveCount(0);
    expect(envoisSociete, 'aucun envoi de la fiche tant qu’une couleur est refusée').toEqual([]);
    expect(await couleursEnBase()).toEqual(VIDES);
    expect((await entreesSociete()).map((e) => e.id)).toEqual(journalAvant);
    await page.mouse.move(0, 0);
    await expect(lienActif).toHaveCSS('background-color', rgb(IRIS.couleurInterfaceAccent));
    await expect(enregistrer).toHaveCSS('background-color', rgb(IRIS.couleurInterfaceAccent));
    // Couleur foncée contrôlée contre le fond gris des boutons secondaires (#dde1e4) : #767676, admise avec le blanc, est refusée.
    await selecteur('couleurInterfaceFoncee').fill('#767676');
    await expect(bloc.getByTestId('refus-couleurInterfaceFoncee')).toHaveText(REFUS_FONCEE_767676);
    // Le premier refus des trois, dans l'ordre foncée, principale, accent, passe en tête de page à l'enregistrement.
    await enregistrer.click();
    await expect(page.getByText(REFUS_FONCEE_767676, { exact: true })).toHaveCount(2);
    expect(envoisSociete, 'aucun envoi de la fiche tant qu’une couleur est refusée').toEqual([]);
    expect(await couleursEnBase()).toEqual(VIDES);

    // Couleurs valides : le message disparaît ; après enregistrement, sans recharger, le menu (dégradé foncée → principale, lien
    // actif) et le bouton principal les prennent, survol compris.
    await selecteur('couleurInterfaceFoncee').fill(FONCEE);
    await selecteur('couleurInterfacePrincipale').fill(PRINCIPALE);
    await selecteur('couleurInterfaceAccent').fill(accent);
    await expect(bloc.getByTestId('refus-couleurInterfaceAccent')).toHaveCount(0);
    await expect(bloc.getByTestId('refus-couleurInterfaceFoncee')).toHaveCount(0);
    await expect(bloc.getByText('(couleur d’Iris)', { exact: true })).toHaveCount(0);
    const secondaireAvant = (await lireSociete()).couleurSecondaire;
    await enregistrer.click();
    await expect(page.getByText('Identité de la société enregistrée.', { exact: true })).toBeVisible();
    await expect(page.getByText(REFUS_FONCEE_767676, { exact: true })).toHaveCount(0);
    expect(await couleursEnBase()).toEqual({ couleurInterfaceFoncee: FONCEE, couleurInterfacePrincipale: PRINCIPALE, couleurInterfaceAccent: accent });
    // Corps envoyé : les trois couleurs, la couleur des documents, et plus la couleur secondaire (point tranché le 18-12-2026 :
    // inutilisée, elle n'est plus affichée ni envoyée ; gardée en base et dans l'API, inchangée).
    expect(envoisSociete).toHaveLength(1);
    const corps = JSON.parse(envoisSociete[0]) as Record<string, unknown>;
    expect(Object.fromEntries(CHAMPS.map((champ) => [champ, corps[champ]]))).toEqual({ couleurInterfaceFoncee: FONCEE, couleurInterfacePrincipale: PRINCIPALE, couleurInterfaceAccent: accent });
    expect(corps).toHaveProperty('couleurPrimaire');
    expect(corps).not.toHaveProperty('couleurSecondaire');
    expect((await lireSociete()).couleurSecondaire).toBe(secondaireAvant);
    const verifierReglees = async (ou: string) => {
      // Souris hors des boutons : après un clic sur « Enregistrer », elle y reste, et le bouton prendrait sa couleur de survol.
      await page.mouse.move(0, 0);
      await expect(lienActif, `${ou} : lien actif du menu`).toHaveCSS('background-color', rgb(accent));
      await expect(enregistrer, `${ou} : bouton principal`).toHaveCSS('background-color', rgb(accent));
      await expect(menu, `${ou} : dégradé du menu`).toHaveCSS('background-image', degrade(FONCEE, PRINCIPALE));
      await verifierSurvol(page, enregistrer, survolDe(accent));
      for (const champ of CHAMPS) await expect(selecteur(champ), `${ou} : ${champ}`).toHaveValue({ couleurInterfaceFoncee: FONCEE, couleurInterfacePrincipale: PRINCIPALE, couleurInterfaceAccent: accent }[champ]);
    };
    await verifierReglees('sans recharger');
    // Rechargement, la lecture de la société retenue : les couleurs viennent du cache local, posées au démarrage (main.tsx) parce
    // qu'une session est ouverte (cadrage, périmètre 4 : « cache local des trois couleurs, comme le nom, appliqué au démarrage
    // seulement si une session est ouverte »). Écarte un démarrage aux couleurs d'Iris jusqu'à la réponse de l'API (clignotement).
    let libererSociete!: () => void;
    const lectureRetenue = new Promise<void>((resoudre) => { libererSociete = resoudre; });
    await page.route('**/api/company', async (route) => { await lectureRetenue; await route.continue(); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect.poll(() => page.evaluate(() => ['--color-primary-dark', '--color-primary', '--color-accent']
      .map((nom) => document.documentElement.style.getPropertyValue(nom).trim())), { message: 'couleurs du cache avant la réponse de /api/company' })
      .toEqual([FONCEE, PRINCIPALE, accent]);
    libererSociete();
    // Retrait après la fin des gestionnaires en cours (sinon Playwright laisse passer la requête retenue, puis refuse son second
    // traitement).
    await page.unrouteAll({ behavior: 'wait' });
    await page.waitForLoadState('networkidle');
    await sansTransition(page);
    await verifierReglees('après rechargement');

    // Journal : une entrée « Société », avant « couleur d’Iris », après les couleurs réglées, sous les libellés français.
    const entree = (await entreesSociete()).find((e) => e.apres?.couleurInterfaceAccent === accent);
    expect(entree, `entrée du journal pour ${accent}`).toBeTruthy();
    expect([entree!.avant, entree!.apres]).toEqual([VIDES, { couleurInterfaceFoncee: FONCEE, couleurInterfacePrincipale: PRINCIPALE, couleurInterfaceAccent: accent }]);
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Journal', exact: true }).click();
    const ligne = page.getByRole('table', { name: 'Entrées du journal' }).locator('tr', { hasText: accent });
    await expect(ligne).toHaveCount(1);
    await expect(ligne).toContainText('Société (identité et exercice comptable)');
    await expect(ligne).toContainText('Couleur d’accent de l’interface : couleur d’Iris');
    await expect(ligne).toContainText(`Couleur d’accent de l’interface : ${accent}`);
    await expect(ligne).toContainText(`Couleur foncée de l’interface : ${FONCEE}`);
    await expect(ligne).toContainText(`Couleur principale de l’interface : ${PRINCIPALE}`);
    await expect(ligne.locator('td').first()).toHaveText(/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}$/);

    // Pages sans session, ouvertes avec la session du super administrateur et l'accent réglé : couleurs d'Iris.
    const partage = await request.post(`${api}/planning/share`, { headers });
    expect(partage.ok(), await partage.text()).toBeTruthy();
    const { token } = await partage.json() as { token: string };
    await page.goto('/login', { waitUntil: 'networkidle' });
    await verifierCouleursIris(page, '/login');
    await expect(page.locator('h2.text-primary')).toHaveCSS('color', rgb(IRIS.couleurInterfacePrincipale));
    await page.goto(`/planning/public/${token}`, { waitUntil: 'networkidle' });
    await expect(page.getByText('IRIS — lecture seule', { exact: true })).toBeVisible();
    await verifierCouleursIris(page, 'planning public');
    await expect(page.locator('header.bg-primary')).toHaveCSS('background-color', rgb(IRIS.couleurInterfacePrincipale));
    await page.goto('/secours', { waitUntil: 'networkidle' });
    await verifierCouleursIris(page, '/secours');
    await page.goto('/acces-refuse', { waitUntil: 'networkidle' });
    await verifierCouleursIris(page, '/acces-refuse');
    await page.goto('/auth/callback', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/Connexion en cours…|Erreur/)).toBeVisible();
    await verifierCouleursIris(page, '/auth/callback');

    // Retour sur une page de session : les couleurs réglées reviennent.
    await page.goto('/societe', { waitUntil: 'networkidle' });
    await sansTransition(page);
    await verifierReglees('retour sur la page Société');

    // « Revenir aux couleurs d’Iris » vide les trois sélecteurs du formulaire (chacun montre la couleur d'Iris) ; l'effet vient à
    // l'enregistrement : les trois réglages à vide, l'interface aux couleurs d'Iris, sans recharger.
    await bloc.getByRole('button', { name: 'Revenir aux couleurs d’Iris', exact: true }).click();
    for (const champ of CHAMPS) await expect(selecteur(champ)).toHaveValue(IRIS[champ]);
    await expect(bloc.getByText('(couleur d’Iris)', { exact: true })).toHaveCount(3);
    // Sans enregistrer, rien n'a changé : l'effet vient à l'enregistrement (option la plus simple du cadrage).
    expect(await couleursEnBase()).toEqual({ couleurInterfaceFoncee: FONCEE, couleurInterfacePrincipale: PRINCIPALE, couleurInterfaceAccent: accent });
    await expect(lienActif).toHaveCSS('background-color', rgb(accent));
    const envoiRetour = page.waitForRequest((requete) => requete.method() === 'PUT' && new URL(requete.url()).pathname === '/api/company');
    await enregistrer.click();
    // Les trois réglages partent vides (null : retour à la couleur d'Iris, NULL en base).
    const corpsRetour = (await envoiRetour).postDataJSON() as Record<string, unknown>;
    expect(Object.fromEntries(CHAMPS.map((champ) => [champ, corpsRetour[champ]]))).toEqual(VIDES);
    await expect(page.getByText('Identité de la société enregistrée.', { exact: true })).toBeVisible();
    await expect.poll(couleursEnBase).toEqual(VIDES);
    await page.mouse.move(0, 0);
    await expect(lienActif).toHaveCSS('background-color', rgb(IRIS.couleurInterfaceAccent));
    await expect(enregistrer).toHaveCSS('background-color', rgb(IRIS.couleurInterfaceAccent));
    await verifierCouleursIris(page, 'après « Revenir aux couleurs d’Iris »');
    await verifierSurvol(page, enregistrer, hexEnRgb('#1d4ed8'));
  } finally {
    await remettreAVide();
  }
});

// Lecture par tout compte connecté (cadrage, périmètre 3) et application par CompanyTimezoneProvider, monté par chaque route de
// session ; modification par le super administrateur seul (périmètre 5 : « même règle que le reste de la page »). Fin de session :
// effacerCacheSociete efface le cache et rétablit les couleurs d'Iris ; la page de connexion les garde après rechargement.
test('un administrateur voit les couleurs réglées sans pouvoir les changer ; à la déconnexion, le cache est effacé et la connexion reprend les couleurs d’Iris', async ({ browser, request, session }) => {
  const headers = { Authorization: `Bearer ${session.token}` };
  const accent = accentDuPassage();
  const remettreAVide = async () => {
    const reponse = await request.put(`${api}/company`, { headers, data: VIDES });
    expect(reponse.ok(), await reponse.text()).toBeTruthy();
  };
  const suffixe = Date.now();
  const creation = await request.post(`${api}/users`, { headers, data: { email: `couleurs.admin.${suffixe}@iris.test`, name: `Administrateur couleurs ${suffixe}`, role: 'ADMIN' } });
  expect(creation.ok(), await creation.text()).toBeTruthy();
  const administrateur = await creation.json() as { id: string };
  const jeton = jetonPour(administrateur.id);
  const moi = await (await request.get(`${api}/me`, { headers: { Authorization: `Bearer ${jeton}` } })).json();
  const reglage = await request.put(`${api}/company`, { headers, data: { couleurInterfaceAccent: accent } });
  expect(reglage.ok(), await reglage.text()).toBeTruthy();
  // Contexte à lui, session posée une seule fois (et non à chaque chargement) : la déconnexion la retire pour de bon.
  const contexte = await browser.newContext();
  try {
    const page = await contexte.newPage();
    await page.goto('/login', { waitUntil: 'networkidle' });
    await page.evaluate(([t, u]) => { localStorage.setItem('token', t); localStorage.setItem('user', u); }, [jeton, JSON.stringify(moi)]);
    await page.goto('/societe', { waitUntil: 'networkidle' });
    await sansTransition(page);
    const bloc = page.getByTestId('couleurs-interface');
    await expect(bloc).toBeVisible();
    // Lecture et application pour un compte qui n'est pas super administrateur.
    await expect(page.locator('.sidebar .nav-link.active')).toHaveCSS('background-color', rgb(accent));
    await expect(bloc.getByLabel(LIBELLES.couleurInterfaceAccent, { exact: true })).toHaveValue(accent);
    // Modification réservée au super administrateur : sélecteurs désactivés, bouton « Revenir aux couleurs d’Iris » absent (point
    // tranché le 18-12-2026), comme le reste de la page en lecture seule.
    for (const champ of CHAMPS) await expect(bloc.getByLabel(LIBELLES[champ], { exact: true })).toBeDisabled();
    await expect(page.getByLabel('Couleur des documents PDF', { exact: true })).toBeDisabled();
    await expect(bloc.getByRole('button', { name: 'Revenir aux couleurs d’Iris', exact: true })).toHaveCount(0);
    await expect(page.getByText('Seul un super administrateur peut modifier ces informations.', { exact: true })).toBeVisible();
    // Le cache des couleurs est tenu pendant la session.
    expect(await page.evaluate(() => localStorage.getItem('couleursInterface'))).toContain(accent);

    // Déconnexion : cache effacé, couleurs d'Iris rétablies sur la page de connexion, et après rechargement.
    await page.getByRole('button', { name: 'Déconnexion' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(() => [localStorage.getItem('token'), localStorage.getItem('couleursInterface')])).toEqual([null, null]);
    await verifierCouleursIris(page, 'connexion après déconnexion');
    await page.reload({ waitUntil: 'networkidle' });
    await verifierCouleursIris(page, 'connexion rechargée après déconnexion');
  } finally {
    await contexte.close();
    await remettreAVide();
  }
});

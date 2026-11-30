// Messages des erreurs serveur (lot 5 « Administration, référentiels, intervenants et paramétrage de la TVA », #414 ;
// cadrage du 30-11-2026, amendements C2 et T1 du contrôle de cohérence de mode 1).
//
// T1, mot pour mot : « test structurel : aucun littéral 'Error ou "Error dans server/src, et aucun renvoi de
// error.message sur un 500 ». C2 : les 63 messages « Error … » passent en français, sur le modèle « <Action> …
// impossible. », et PUT /api/company ne renvoie plus le message brut de l'exception sur un 500 (« fuite de détail
// interne »), en gardant les refus 400 triés par préfixe.
//
// Comme environnement.test.mjs et client/tests/identite.test.ts, ce fichier lit les sources (exception à la règle de
// server/tests/README.md, « Pourquoi pas de test qui relit le code source ») : la propriété vérifiée porte sur le texte
// lui-même, à savoir qu'aucun message anglais n'est écrit dans le code et qu'aucune réponse 500 n'envoie un texte que le
// code ne fixe pas. Le comportement est prouvé par requête HTTP dans api.test.mjs (bloc du lot 5). Les sources sont lues
// par l'analyseur syntaxique de TypeScript (dépendance du serveur), et non par expressions régulières : une chaîne, un
// commentaire ou une expression conditionnelle n'y sont pas confondus. Le premier test est un témoin de l'analyseur :
// il éprouve chaque règle sur des extraits, dont les formes d'avant le lot, pour qu'une règle cassée échoue au lieu de
// laisser passer les autres à vide. Le test ne demande ni base ni compilation.
//
// Ce que l'analyseur lit d'une réponse : `….status(S).json(C)` ou `….status(S).send(C)`. S est un nombre, ou une
// expression conditionnelle dont chaque branche est lue (`a ? 400 : 500`) ; un statut calculé autrement (error.statut,
// resultat.statut) n'est pas lu : il vient d'un refus métier typé, hors de ce contrôle. Pour chaque branche à 500, le
// message (`error` de C) doit être fixé par le code : une chaîne littérale ; une constante du fichier initialisée à une
// chaîne ; ou un paramètre d'une fonction nommée du fichier, dont chaque appel passe une chaîne littérale à cette place
// (repondreErreur des envois). Quand C choisit son message par la même condition que S (`saisie ? message : '…'`), la
// branche de 500 est seule lue. Aucune autre clé de C ne lit `.message`. Un message fixé ne porte aucun mot anglais
// courant des anciens messages.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import test, { describe } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ici = fileURLToPath(import.meta.url);
const racineServeur = join(dirname(ici), '..');

// Code applicatif du serveur : server/src entier, et server/index.ts, qui monte l'application (son gestionnaire final des
// erreurs y vit). Les tests, les scripts et le code compilé n'en sont pas.
function fichiersTs(dossier) {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((entree) => {
    const chemin = join(dossier, entree.name);
    if (entree.isDirectory()) return fichiersTs(chemin);
    return entree.name.endsWith('.ts') && !entree.name.endsWith('.d.ts') ? [chemin] : [];
  });
}
const FICHIERS = [...fichiersTs(join(racineServeur, 'src')), join(racineServeur, 'index.ts')].filter((f) => statSync(f).isFile()).sort();

// Anciens messages : « Error fetching chantiers », « Error updating categorie »… Le littéral est cherché au début d'une
// chaîne, d'un gabarit sans substitution ou de la tête d'un gabarit.
const DEBUT_ANGLAIS = /^Error\s/;
// Mots anglais des anciens messages 500 et des formes voisines, cherchés dans chaque message 500 fixé par le code.
const MOTS_ANGLAIS = /\b(?:Error|error|Failed|failed|Unable|unable|Cannot|cannot|Could not|could not|fetching|creating|updating|deleting|checking|resolving|publishing|Internal|internal)\b/;

const ligneDe = (source, noeud) => source.getLineAndCharacterOfPosition(noeud.getStart(source)).line + 1;
const sansParentheses = (noeud) => { let n = noeud; while (n && ts.isParenthesizedExpression(n)) n = n.expression; return n; };
const texteLitteral = (noeud) => (noeud && (ts.isStringLiteral(noeud) || ts.isNoSubstitutionTemplateLiteral(noeud)) ? noeud.text : null);

// Branches d'un statut : [{ statut, chemin }] ; chemin : les conditions traversées et le sens pris.
function branchesDuStatut(expression, chemin = []) {
  const e = sansParentheses(expression);
  if (e && ts.isNumericLiteral(e)) return [{ statut: Number(e.text), chemin }];
  if (e && ts.isConditionalExpression(e)) {
    const condition = e.condition.getText();
    return [...branchesDuStatut(e.whenTrue, [...chemin, { condition, sens: true }]), ...branchesDuStatut(e.whenFalse, [...chemin, { condition, sens: false }])];
  }
  return [{ statut: null, chemin }];
}

// Message de la branche : une conditionnelle du corps sur une condition du chemin est réduite à la branche prise.
function reduireSelonChemin(expression, chemin) {
  let e = sansParentheses(expression);
  for (;;) {
    if (!e || !ts.isConditionalExpression(e)) return e;
    const pas = chemin.find((p) => p.condition === e.condition.getText());
    if (!pas) return e;
    e = sansParentheses(pas.sens ? e.whenTrue : e.whenFalse);
  }
}

function nomDeFonction(fonction) {
  if (ts.isFunctionDeclaration(fonction) && fonction.name) return fonction.name.text;
  if ((ts.isArrowFunction(fonction) || ts.isFunctionExpression(fonction)) && ts.isVariableDeclaration(fonction.parent) && ts.isIdentifier(fonction.parent.name)) return fonction.parent.name.text;
  return null;
}

// Un identifiant est-il fixé par le code ? Constante du fichier initialisée à une chaîne, ou paramètre d'une fonction nommée
// du fichier dont chaque appel passe une chaîne littérale à sa place. Rend { ok, messages, raison }.
function identifiantFixe(source, identifiant) {
  const nom = identifiant.text;
  for (let n = identifiant.parent; n; n = n.parent) {
    if (!ts.isFunctionLike(n) || !n.parameters) continue;
    const rang = n.parameters.findIndex((p) => ts.isIdentifier(p.name) && p.name.text === nom);
    if (rang < 0) {
      // Une déclaration locale du même nom dans cette fonction masque tout paramètre plus haut : elle n'est pas fixée.
      let locale = false;
      const chercher = (m) => { if (locale) return; if (m !== n && ts.isFunctionLike(m)) return; if (ts.isVariableDeclaration(m) && ts.isIdentifier(m.name) && m.name.text === nom) locale = true; ts.forEachChild(m, chercher); };
      if (n.body) chercher(n.body);
      if (locale) return { ok: false, raison: `« ${nom} » est une variable locale : son contenu n’est pas fixé par le code` };
      continue;
    }
    const fonction = nomDeFonction(n);
    if (!fonction) return { ok: false, raison: `« ${nom} » est le paramètre d’une fonction anonyme : ses appels ne sont pas lus` };
    const appels = [];
    const visiter = (m) => { if (ts.isCallExpression(m) && ts.isIdentifier(m.expression) && m.expression.text === fonction) appels.push(m); ts.forEachChild(m, visiter); };
    visiter(source);
    if (!appels.length) return { ok: false, raison: `« ${fonction} » n’est appelée nulle part dans le fichier` };
    const messages = [];
    for (const appel of appels) {
      const texte = texteLitteral(sansParentheses(appel.arguments[rang]));
      if (texte === null) return { ok: false, raison: `l’appel de « ${fonction} », ligne ${ligneDe(source, appel)}, ne passe pas une chaîne littérale pour « ${nom} »` };
      messages.push(texte);
    }
    return { ok: true, messages };
  }
  // Constante du fichier : const NOM = '…'.
  let constante = null;
  const visiter = (m) => {
    if (ts.isVariableDeclaration(m) && ts.isIdentifier(m.name) && m.name.text === nom && ts.isVariableDeclarationList(m.parent) && (m.parent.flags & ts.NodeFlags.Const)) {
      const texte = texteLitteral(m.initializer && sansParentheses(m.initializer));
      if (texte !== null) constante = texte;
    }
    ts.forEachChild(m, visiter);
  };
  visiter(source);
  if (constante !== null) return { ok: true, messages: [constante] };
  return { ok: false, raison: `« ${nom} » n’est ni une constante du fichier ni un paramètre : son contenu n’est pas fixé par le code` };
}

// Analyse d'un texte TypeScript : littéraux « Error … », et chaque branche 500 d'une réponse avec son verdict.
function analyser(texte, nomFichier = 'extrait.ts') {
  const source = ts.createSourceFile(nomFichier, texte, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const litterauxAnglais = [];
  const reponses500 = [];
  const visiter = (noeud) => {
    const texteDebut = ts.isStringLiteral(noeud) || ts.isNoSubstitutionTemplateLiteral(noeud) ? noeud.text : ts.isTemplateExpression(noeud) ? noeud.head.text : null;
    if (texteDebut !== null && DEBUT_ANGLAIS.test(texteDebut)) litterauxAnglais.push({ ligne: ligneDe(source, noeud), texte: noeud.getText() });
    if (ts.isCallExpression(noeud) && ts.isPropertyAccessExpression(noeud.expression) && ['json', 'send'].includes(noeud.expression.name.text)) {
      const appelStatut = noeud.expression.expression;
      if (ts.isCallExpression(appelStatut) && ts.isPropertyAccessExpression(appelStatut.expression) && appelStatut.expression.name.text === 'status' && appelStatut.arguments.length === 1) {
        for (const { statut, chemin } of branchesDuStatut(appelStatut.arguments[0])) {
          if (statut !== 500) continue;
          const reponse = { ligne: ligneDe(source, noeud), extrait: noeud.getText().replace(/\s+/g, ' ').slice(0, 200), ok: true, messages: [], raison: '' };
          const refuser = (raison) => { reponse.ok = false; reponse.raison = raison; };
          const corps = sansParentheses(noeud.arguments[0]);
          let valeur = null;
          if (noeud.expression.name.text === 'send') valeur = corps;
          else if (!corps || !ts.isObjectLiteralExpression(corps)) refuser('le corps de la réponse n’est pas un objet écrit dans le code');
          else {
            for (const propriete of corps.properties) {
              const nom = propriete.name && (ts.isIdentifier(propriete.name) || ts.isStringLiteral(propriete.name)) ? propriete.name.text : null;
              if (nom === 'error') {
                if (ts.isPropertyAssignment(propriete)) valeur = propriete.initializer;
                else if (ts.isShorthandPropertyAssignment(propriete)) valeur = propriete.name;
                else refuser('forme du message non lue');
              } else if (/\.message\b/.test(propriete.getText())) refuser(`la clé « ${nom ?? propriete.getText()} » lit .message`);
            }
            if (valeur === null && reponse.ok) refuser('aucun message « error » écrit dans le corps');
          }
          if (reponse.ok) {
            const message = reduireSelonChemin(valeur, chemin);
            const texteFixe = texteLitteral(message);
            if (texteFixe !== null) reponse.messages.push(texteFixe);
            else if (message && ts.isIdentifier(message)) {
              const fixe = identifiantFixe(source, message);
              if (fixe.ok) reponse.messages.push(...fixe.messages); else refuser(fixe.raison);
            } else refuser(`message calculé (« ${message ? message.getText().slice(0, 80) : '?'} ») : son contenu n’est pas fixé par le code`);
          }
          for (const m of reponse.messages) if (MOTS_ANGLAIS.test(m)) refuser(`message en anglais : « ${m} »`);
          reponses500.push(reponse);
        }
      }
    }
    ts.forEachChild(noeud, visiter);
  };
  visiter(source);
  return { litterauxAnglais, reponses500 };
}

const analyses = FICHIERS.map((chemin) => ({ fichier: relative(racineServeur, chemin), ...analyser(readFileSync(chemin, 'utf8'), chemin) }));

describe('Messages des erreurs serveur (lot 5, #414 ; cadrage, C2 et T1) : en français, sans le détail interne d’une exception sur un 500', () => {
  // Témoin de l'analyseur : chaque règle éprouvée sur des extraits. Les formes refusées reprennent le code d'avant le lot
  // (referentiels/routes.ts, administration/routes.ts:125, parametres/routes.ts:118) ; les formes admises, celles du code du
  // lot (repondreErreur des envois, clientApiError, PUT /api/company et PUT /api/parametres/remuneration).
  test('témoin : l’analyseur trouve les messages anglais et les 500 qui renvoient un texte non fixé, et admet les formes fixées', () => {
    const refuse = (extrait, quoi) => {
      const { reponses500 } = analyser(extrait);
      assert.ok(reponses500.length >= 1, `${quoi} : une réponse 500 lue`);
      assert.ok(reponses500.some((r) => !r.ok), `${quoi} : refusé (${JSON.stringify(reponses500)})`);
    };
    const admis = (extrait, quoi, messages) => {
      const { reponses500, litterauxAnglais } = analyser(extrait);
      assert.deepEqual(litterauxAnglais, [], `${quoi} : aucun littéral anglais`);
      assert.ok(reponses500.length >= 1, `${quoi} : une réponse 500 lue`);
      assert.deepEqual(reponses500.filter((r) => !r.ok), [], `${quoi} : admis`);
      assert.deepEqual(reponses500.flatMap((r) => r.messages), messages, `${quoi} : messages lus`);
    };
    // Littéraux anglais : chaîne simple, double, gabarit sans substitution et tête de gabarit ; un commentaire n'en est pas un.
    for (const [extrait, n] of [
      ["res.status(500).json({ error: 'Error creating categorie' });", 1],
      ['res.status(500).json({ error: "Error updating fournisseur" });', 1],
      ['const m = `Error deleting planning type`;', 1],
      ['const m = `Error fetching ${quoi}`;', 1],
      ["// 'Error fetching chantiers' cité en commentaire\nconst m = 'Lecture des chantiers impossible.';", 0],
      ["const m = 'Erreur client.';", 0],
    ]) assert.equal(analyser(extrait).litterauxAnglais.length, n, extrait);
    // Messages 500 refusés.
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { res.status(500).json({ error: 'Error fetching chantiers' }); } });", 'message anglais (avant le lot)');
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { res.status(500).json({ error: 'Failed to load' }); } });", 'autre message anglais');
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { res.status(500).json({ error: error.message }); } });", 'error.message direct');
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { res.status(500).json({ error: (error as Error).message }); } });", 'error.message converti');
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { res.status(500).json({ error: String(error) }); } });", 'exception convertie en texte');
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { res.status(500).json({ error: `Lecture impossible : ${error}` }); } });", 'gabarit qui cite l’exception');
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { res.status(500).json({ error: 'Lecture impossible.', detail: error.message }); } });", 'autre clé qui lit .message');
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { res.status(500).json(error); } });", 'corps qui n’est pas un objet écrit');
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { res.status(500).send(error.message); } });", 'send du message');
    refuse("app.get('/x', (req, res) => { try { f(); } catch (error) { const message = error instanceof Error ? error.message : 'x'; res.status(500).json({ error: message }); } });", 'variable locale tirée de l’exception');
    // PUT /api/company avant le lot (administration/routes.ts:125) : statut conditionnel, message brut sur la branche 500.
    refuse(`app.put('/api/company', async (req, res) => { try { f(); } catch (error) {
      const message = error instanceof Error ? error.message : 'Error updating company settings';
      res.status(message.startsWith('Champ société invalide') || message.startsWith('Couleur invalide') || message.startsWith('Fuseau horaire invalide') ? 400 : 500)
        .json({ error: message });
    } });`, 'PUT /api/company avant le lot');
    // PUT /api/parametres/remuneration avant le lot (parametres/routes.ts:118) : même défaut.
    refuse(`app.put('/x', async (req, res) => { try { f(); } catch (error) {
      const message = error instanceof Error ? error.message : 'Enregistrement impossible.';
      res.status(message.includes('Barème') || message.includes('montant') || message.includes('libellé') ? 400 : 500).json({ error: message });
    } });`, 'statut conditionnel et message tiré de l’exception');
    // Paramètre d'une fonction dont un appel passe autre chose qu'une chaîne littérale.
    refuse(`function repondreErreur(res, error, contexte, message) { res.status(500).json({ error: message }); }
      app.get('/a', (req, res) => { try { f(); } catch (error) { repondreErreur(res, error, 'A :', 'Lecture impossible.'); } });
      app.get('/b', (req, res) => { try { f(); } catch (error) { repondreErreur(res, error, 'B :', (error as Error).message); } });`, 'appel d’un assistant avec le message de l’exception');
    refuse("const repondre = (res, message) => res.status(500).json({ error: message });", 'assistant jamais appelé');
    // Formes admises.
    admis("app.get('/x', (req, res) => { try { f(); } catch { res.status(500).json({ error: 'Lecture des chantiers impossible.' }); } });", 'littéral français', ['Lecture des chantiers impossible.']);
    admis('app.get(\'/x\', (req, res) => { try { f(); } catch { res.status(500).json({ error: "Erreur d\'authentification de la clé API" }); } });', 'guillemets doubles', ["Erreur d'authentification de la clé API"]);
    admis("const ECHEC = 'Création de la catégorie impossible.';\napp.post('/x', (req, res) => { try { f(); } catch { return res.status(500).json({ error: ECHEC }); } });", 'constante du fichier', ['Création de la catégorie impossible.']);
    admis(`function repondreErreur(res, error, contexte, message) {
        if (error instanceof RefusEnvoi) return void res.status(error.statut).json({ error: error.message });
        console.error(contexte, error);
        res.status(500).json({ error: message });
      }
      app.get('/a', (req, res) => { try { f(); } catch (error) { repondreErreur(res, error, 'A :', 'Lecture des envois impossible.'); } });
      app.post('/b', (req, res) => { try { f(); } catch (error) { repondreErreur(res, error, 'B :', 'Enregistrement de l’envoi impossible.'); } });`, 'assistant appelé avec des chaînes littérales', ['Lecture des envois impossible.', 'Enregistrement de l’envoi impossible.']);
    admis(`function clientApiError(res, error) {
        const message = error instanceof Error ? error.message : 'Erreur client.';
        const saisie = message.startsWith('Champ client invalide');
        return res.status(saisie ? 400 : 500).json({ error: saisie ? message : 'Erreur client.' });
      }`, 'statut et message choisis par la même condition', ['Erreur client.']);
    // PUT /api/company du lot : les refus de saisie en 400 avec leur message, tout autre échec en 500 au message fixé.
    admis(`app.put('/api/company', async (req, res) => { try { f(); } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.startsWith('Champ société invalide') || message.startsWith('Couleur invalide') || message.startsWith('Fuseau horaire invalide')) return res.status(400).json({ error: message });
      res.status(500).json({ error: 'Modification des réglages de la société impossible.' });
    } });`, 'PUT /api/company du lot', ['Modification des réglages de la société impossible.']);
    // PUT /api/parametres/remuneration du lot : refus de saisie typé en 400 avec son message, tout autre échec en 500 au message fixé.
    admis(`app.put('/api/parametres/remuneration', async (req, res) => { try { f(); } catch (error) {
      if (error instanceof SaisieRemunerationInvalide) return res.status(400).json({ error: error.message });
      res.status(500).json({ error: 'Modification des réglages de rémunération impossible.' });
    } });`, 'PUT /api/parametres/remuneration du lot', ['Modification des réglages de rémunération impossible.']);
    // Statut calculé par un refus typé : hors du contrôle (aucune branche à 500 lue).
    assert.deepEqual(analyser('res.status(error.statut).json({ error: error.message });').reponses500, []);
  });

  // Le relevé n'est pas vide : sans cela, un analyseur qui ne lirait plus rien passerait à vide.
  test('le relevé lit tout le code applicatif du serveur : server/src et server/index.ts, et plus de 150 réponses 500', () => {
    assert.ok(FICHIERS.length > 50, `fichiers lus : ${FICHIERS.length}`);
    assert.ok(FICHIERS.some((f) => f.endsWith(join('src', 'http', 'auth.ts'))), 'http/auth.ts lu (« Vérification de la session impossible. », cadrage C2)');
    assert.ok(FICHIERS.some((f) => f.endsWith(join('server', 'index.ts'))), 'server/index.ts lu');
    const total = analyses.reduce((n, a) => n + a.reponses500.length, 0);
    assert.ok(total > 150, `réponses 500 lues : ${total}`);
    // Les messages que le cadrage et le code du lot nomment sont bien lus dans leur fichier (témoins du relevé réel).
    const lus = new Map(analyses.map((a) => [a.fichier, a.reponses500.flatMap((r) => r.messages)]));
    for (const [fichier, message] of [
      [join('src', 'http', 'auth.ts'), 'Vérification de la session impossible.'],
      [join('src', 'domaines', 'referentiels', 'routes.ts'), 'Création de la catégorie impossible.'],
      [join('src', 'domaines', 'planning', 'routes.ts'), 'Modification du type d’événement impossible.'],
      [join('src', 'domaines', 'chantiers', 'routes.ts'), 'Lecture des chantiers impossible.'],
      [join('src', 'domaines', 'statistiques', 'routes.ts'), 'Calcul des statistiques globales impossible.'],
      [join('src', 'domaines', 'administration', 'routes.ts'), 'Modification des réglages de la société impossible.'],
      [join('src', 'domaines', 'parametres', 'routes.ts'), 'Modification des réglages de rémunération impossible.'],
      [join('src', 'domaines', 'chantiers', 'envois.ts'), 'Lecture des envois du rapport de chantier impossible.'],
    ]) assert.ok((lus.get(fichier) ?? []).includes(message), `${fichier} : « ${message} » lu parmi ${JSON.stringify(lus.get(fichier) ?? [])}`);
  });

  // T1, première moitié : « aucun littéral 'Error ou "Error dans server/src ».
  test('aucun littéral « Error … » dans le code applicatif du serveur (T1)', () => {
    const trouves = analyses.flatMap((a) => a.litterauxAnglais.map((l) => `${a.fichier}:${l.ligne} ${l.texte}`));
    assert.deepEqual(trouves, [], `messages anglais restants :\n${trouves.join('\n')}`);
  });

  // T1, seconde moitié : « aucun renvoi de error.message sur un 500 » ; C2 : messages 500 en français.
  test('chaque réponse 500 envoie un message fixé par le code, en français, et jamais le texte d’une exception (T1, C2)', () => {
    const fautives = analyses.flatMap((a) => a.reponses500.filter((r) => !r.ok).map((r) => `${a.fichier}:${r.ligne} — ${r.raison}\n    ${r.extrait}`));
    assert.deepEqual(fautives, [], `réponses 500 dont le message n’est pas fixé par le code ou est en anglais :\n${fautives.join('\n')}`);
  });
});

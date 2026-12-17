# Entrer dans Iris sans passer par Microsoft

Iris n'a plus de mot de passe applicatif : la connexion normale des utilisateurs de la
société passe par **Microsoft Entra ID**. C'est un bon choix de sécurité, mais il crée une
dépendance à un service extérieur. Deux portes complètent donc l'entrée principale, chacune
pour un besoin différent.

| Porte | Pour qui | Ce qu'elle ouvre | Durée |
|---|---|---|---|
| Microsoft Entra ID | les personnes de la société | selon leur rôle | 7 jours |
| Accès de secours | le super administrateur, en panne de SSO | tous les droits | 1 heure |
| Clé d'intégration | un agent (Hermes) ou un connecteur | ses scopes, rien de plus | jusqu'à révocation |

---

## 1. Accès de secours du super administrateur

### À quoi il sert

À entrer quand Entra ID ne répond plus : panne du tenant Microsoft, application Azure
supprimée ou mal reconfigurée, migration de tenant, compte de direction verrouillé. Sans
cette porte, une instance dont le SSO tombe devient **inadministrable** — personne ne peut
plus entrer, pas même pour réparer.

Ce n'est pas une connexion de confort : c'est une porte de service.

### Activation

Dans `server/.env`, sur le VPS uniquement :

```env
BREAK_GLASS_EMAIL="direction@votre-societe.fr"
BREAK_GLASS_TOKEN="<le résultat de : openssl rand -hex 32>"
TRUST_PROXY=2
```

Ajouter la même adresse à `SUPERADMIN_EMAILS`, pour que le compte existe avec le rôle `SUPERADMIN`.
Générer le jeton en hexadécimal, et non en base64 : un `+` du jeton serait lu comme une espace
dans le signet `#token=` ci-dessous (#262).

`TRUST_PROXY` est le nombre de proxys inverses de confiance devant le backend (#261), un entier
de 0 à 5 ; absente ou vide, elle vaut 0. Pour la chaîne de production Docker (navigateur, Nginx
Proxy Manager, nginx du frontend, backend), la valeur est **2**, tant que le frontend n'est
joignable que par Nginx Proxy Manager (le réseau partagé `nginx-proxy` ne doit porter que des
conteneurs de confiance) : le backend retient alors l'adresse du client, et non celle du nginx du
frontend. Une valeur trop grande laisse un client forger son adresse (en-tête
`X-Forwarded-For`), et donc contourner la limite des essais ; une valeur trop petite fait compter
tous les clients pour une seule adresse, si bien qu'un tiers peut bloquer l'accès de secours pour
tous. Une valeur hors forme (texte, nombre négatif ou décimal, liste d'adresses, `true`) refuse le
démarrage du serveur. Détail : `docs/CONFIGURATION-ENVIRONNEMENT.md`.

Puis recréer le conteneur du backend (`docker compose up -d --force-recreate backend` ; un
simple `restart` ne relit pas `server/.env`). Au démarrage, il confirme dans ses journaux :

```
[SECOURS] Accès de secours actif pour direction@votre-societe.fr (session limitée à 1 h).
```

Si le jeton fait moins de 32 caractères, le mécanisme **reste inactif** et le dit — un
secret trop court accepté en silence serait pire que pas de secours du tout.

### Utilisation

Aller sur `https://<votre-instance>/secours` et coller le jeton.

Pour un accès en un clic, enregistrer ce signet :

```
https://<votre-instance>/secours#token=LE_JETON
```

Ce qui suit le `#` est un *fragment* : le navigateur ne l'envoie **jamais** au serveur. Il
n'apparaît donc ni dans les journaux nginx, ni dans ceux d'un proxy intermédiaire. La page
l'efface de la barre d'adresse dès qu'elle l'a lu.

### Ce qui protège cette porte

- Le jeton ne vit que dans `server/.env` sur le VPS. Il n'est ni en base, ni dans Git.
- Il n'ouvre **qu'un compte précis** (`BREAK_GLASS_EMAIL`), qui doit exister, être actif et
  être `SUPERADMIN`. Un compte rétrogradé ou désactivé referme la porte, jeton valide ou non.
- La comparaison se fait à temps constant, sur les empreintes SHA-256 des deux valeurs :
  ni la durée de la réponse ni la longueur du secret attendu ne fuient.
- Cinq tentatives par quart d'heure et par adresse IP, puis blocage. Derrière les proxys de
  production, l'adresse retenue est celle du client si `TRUST_PROXY` est réglée (2 pour la
  chaîne Docker décrite plus haut) ; sans ce réglage, c'est celle du conteneur nginx, si bien
  que le blocage est commun à tous (#261). La fenêtre de quinze minutes court depuis le premier
  essai ; les fenêtres passées sont retirées du compteur au fil des essais (#563). Elle est comptée
  sur l'horloge monotone du processus, que ne déplace aucun réglage de l'horloge du serveur : un
  recul ou une avance de celle-ci (correction NTP) ne prolonge ni ne raccourcit le blocage (#614 ;
  choix par défaut, à confirmer).
- Le compteur des essais garde au plus 10 000 adresses. Au-delà, la fenêtre la plus ancienne
  sort et l'adresse nouvelle est comptée : une rafale d'adresses ne peut ni saturer la mémoire
  du serveur, ni bloquer l'accès pour tous (#563 ; valeur et règle de sortie : choix par défaut,
  à confirmer). Table pleine, il retient quelques mégaoctets ; si `TRUST_PROXY` est réglée plus
  haut que le nombre réel de proxys, l'adresse est celle qu'écrit le client, jusqu'à la taille
  d'un en-tête (16 Ko), soit environ 160 Mo pour une table pleine.
- La session dure **1 heure**, contre 7 jours pour une connexion Microsoft.
- Chaque refus du jeton et chaque accès réussi sont écrits dans les journaux du conteneur avec
  l'IP, celle du client lorsque `TRUST_PROXY` est réglée (sinon l'adresse interne du proxy,
  #261). Un jeton valide pour un compte absent, inactif ou non `SUPERADMIN`, ou suivi d'une
  erreur à l'ouverture de la session (réponse 500), l'est aussi, avec l'IP et sans le détail de
  l'erreur (#608 ; textes des lignes : choix par défaut, à confirmer). Pendant un blocage, seul le
  premier essai bloqué de la fenêtre l'est, avec l'IP (#589 ; une ligne par adresse et par
  fenêtre : choix par défaut, à confirmer) : `docker logs iris_backend | grep SECOURS`.

### Après usage

Changer le jeton (`openssl rand -hex 32`), le remplacer dans `server/.env`, recréer le conteneur
du backend.
Un jeton utilisé est un jeton qui a circulé.

---

## 2. Clé d'intégration pour un agent (Hermes)

### Le principe

Un agent n'a pas de compte Microsoft et ne doit pas en avoir : lui en donner un
reviendrait à créer un utilisateur fantôme dans l'annuaire de la société. Il s'authentifie
avec une clé Iris, limitée à ce dont il a besoin.

### Créer une clé

Dans l'application, **API d'intégration** (menu latéral, super administrateur uniquement) :
nommer la clé, cocher ses scopes, valider. Le secret n'est affiché **qu'une fois** — il
n'est pas stocké, seule son empreinte SHA-256 l'est. Perdu, il se remplace ; il ne se
retrouve pas.

### Scopes disponibles

| Scope | Donne accès à |
|---|---|
| `clients:read` | lire les clients, leurs contacts et leurs sites ; depuis le lot FE-2a-1 (11-12-2026), le pays d'un site se lit par son seul code `codePays` (ISO 3166-1 alpha-2, liste du lot FE-1c) : la clé `pays`, son libellé français, n'est plus rendue, et l'API ne rend plus aucun libellé de pays |
| `clients:write` | créer et modifier clients, contacts et sites ; la désactivation et la réactivation d'un client (`DELETE /api/v1/clients/:id`, et `PUT /api/v1/clients/:id` dont le corps porte `actif`) sont refusées à une clé (403), le journal des clients exigeant un compte auteur, et un client se crée actif (`actif: false` refusé, 400) : choix par défaut, à confirmer ([droits](MODELE-DROITS-COMPTES.md)) ; depuis le lot FE-1c, une modification qui change le type, le SIREN, le SIRET, la TVA ou l'adresse électronique de facturation d'un client, ou le code pays d'un site, est refusée à une clé (403), un renvoi des mêmes valeurs restant accepté, et la création garde l'identité fiscale complète : choix par défaut, à confirmer ([droits](MODELE-DROITS-COMPTES.md), bloc « Identité fiscale des clients ») ; depuis le lot FE-2a-1 (11-12-2026), un corps de site qui porte la clé `pays`, quelle que soit sa valeur (même `null` ou concordante avec `codePays`), est refusé (400), le pays se choisissant par son code seul, et une création ou une modification de site qui change le pays du site de facturation retenu du client (#801) est refusée à une clé (403, rien n'est écrit), sauf pour le premier site du client : choix par défaut, à confirmer (même bloc) |
| `equipements:read` | lire le parc d'équipements d'un client ; depuis le lot FE-2a-1 (11-12-2026), le site joint à un équipement (`clientSite`) porte son code pays `codePays`, et non plus la clé `pays` |
| `equipements:write` | installer un équipement chez un client et l'archiver |
| `catalogue:read` | lire les prestations, articles, équipements et catégories |
| `catalogue:write` | créer une catégorie, créer et modifier les fiches du catalogue, et désactiver une fiche (`DELETE /api/v1/catalogue/:family/:id`) ; les corps de main d'œuvre, et la modification ou la désactivation d'une main d'œuvre existante, sont refusés à une clé (403) |
| `devis:read` | lire les devis |
| `devis:write` | créer et modifier un devis, changer son statut, en créer une révision et le convertir en chantier ; la conversion en intervention ou en contrat, les champs d'ouverture du chantier (titulaire, date de début) et le prix d'achat prévu d'une ligne de devis sont refusés à une clé (403), même avec `finances:read` |
| `company:read` | lire l'identité de la société (en-tête de documents), sans l'IBAN ni le BIC de la fiche de la société, réservés à l'administration en session (lot FE-1a ; choix par défaut, à confirmer : `MODELE-DROITS-COMPTES.md`, bloc « Identité fiscale de la société ») ; la clé ne lit toujours aucune facture : la copie figée de l'IBAN et du BIC sur une facture (lot FE-2a-2, #837) se lit avec la facture, en session, et jamais par une clé ; depuis le lot FE-2a-1 (11-12-2026), le pays de la société se lit par son code `codePays` (ISO 3166-1 alpha-2, `FR` par défaut) : la clé `pays` n'est plus rendue ; la clé ne lit pas non plus les exercices comptables de la société (lot « Date de clôture de l'exercice », 12-12-2026 : `GET /api/company/exercices` en session seulement, aucune route `/api/v1`) |
| `chantiers:read` | lire les chantiers, leurs achats et leurs heures |
| `chantiers:write`, `chantiers:archive` | aucune des 28 routes `/api/v1` actuelles n'exige ces scopes : la saisie, la correction et l'archivage des écritures d'un chantier ne se font qu'en session |
| `finances:read` | ajoute les montants vendus et la marge aux chantiers, le coût matériel prévu d'un chantier, et le prix d'achat des fiches du catalogue, du modèle joint à un équipement du parc et des lignes de devis |

Les valeurs numériques du catalogue (prix, stock, TVA) sont lues par une règle commune depuis le lot « saisies décimales » (#658, 22-11-2026) : la virgule décimale est admise, ainsi que les nombres JSON et le point, dans les bornes des colonnes. Sont refusés (400, rien n'est écrit) : la notation scientifique, une décimale ou un chiffre en trop, un booléen, un tableau, le signe « + », les notations hexadécimale, binaire et octale, un séparateur sans chiffre d'un côté (« .5 », « 5. ») et une durée indicative non entière. La TVA reste limitée aux taux français (0 %, 5,5 %, 10 % et 20 %) ; tout autre taux reçoit le message des taux admis. Détail : [historique](HISTORIQUE-DECISIONS.md#lot-du-22-11-2026-658).

Pays codés (lot FE-2a-1, 11-12-2026 ; réponses Q2 A et Q13 A de Nelson du 06-12-2026, #801) : changement de comportement de `/api/v1`, sans version nouvelle, aucune intégration réelle n'existant (règle 4 de la méthode). Le pays ne se lit et ne s'écrit plus que par son code ISO 3166-1 alpha-2 (`codePays`, liste du lot FE-1c) : la clé `pays` n'est plus rendue (sites lus par `clients:read` et `equipements:read`, société lue par `company:read`) ; un corps de site qui la porte est refusé (400) ; et `clients:write` reçoit 403 quand son écriture change le pays du site de facturation retenu d'un client, sauf pour le premier site du client (choix par défaut, à confirmer : [droits](MODELE-DROITS-COMPTES.md), bloc « Identité fiscale des clients »).

Donnez le minimum : un agent qui rédige des devis n'a pas besoin d'écrire dans le
référentiel client.

### Pourquoi `finances:read` est séparé de `chantiers:read`

Dans l'interface, les montants vendus et la marge sont déjà réservés à certains rôles :
un conducteur de travaux ne les voit pas sur la liste des chantiers. La même règle vaut
pour une clé d'intégration — lire un chantier ne doit pas suffire à connaître ce qu'il a
rapporté. Un agent qui prépare un planning ou un rapport d'intervention travaille très
bien avec `chantiers:read` seul ; `finances:read` ne se donne qu'à un agent dont c'est
justement le sujet.

### Ce qu'un agent voit, et pourquoi ce n'est pas ce que voit un humain

Côté interface, le périmètre dépend du **rôle** : un conducteur ne voit que les chantiers
dont il est responsable, un commercial ceux qu'il a vendus, un administrateur voit tout.

Côté clé d'intégration, il dépend du **scope** : une clé ne représente personne en
particulier, elle n'a donc pas de rôle à interroger. Porter `chantiers:read` vaut
autorisation sur l'ensemble du domaine, et c'est au superadmin de ne délivrer que les
scopes utiles à l'agent.

Ce n'est pas un chemin plus permissif accordé aux robots : les deux portes exécutent le
**même handler** (cf. `routeMixte` dans `server/src/http/routes-mixtes.ts`), avec les mêmes validations et
les mêmes réponses d'erreur, à quelques refus près qu'une clé reçoit là où l'administration est admise
(voir « Réponses possibles »). Seule la façon de calculer le périmètre diffère, comme elle
diffère déjà entre un administrateur et un conducteur.

### Utilisation

```bash
curl -H "Authorization: Bearer iris_xxxxxxxx" https://<instance>/api/v1/clients
curl -H "Authorization: Bearer iris_xxxxxxxx" https://<instance>/api/v1/catalogue/articles
curl -H "Authorization: Bearer iris_xxxxxxxx" https://<instance>/api/v1/chantiers
curl -H "Authorization: Bearer iris_xxxxxxxx" https://<instance>/api/v1/achats
curl -H "Authorization: Bearer iris_xxxxxxxx" https://<instance>/api/v1/heures
```

`GET /api/v1/clients` (comme `GET /api/clients`) renvoie au plus 200 clients actifs (les désactivés seulement avec `actif=false`), triés par raison sociale, avec leur
détail (contacts, sites) ; `q` filtre par nom commercial, raison sociale ou SIREN. Avec `vue=selecteur`
(par exemple `/api/v1/clients?q=dupont&vue=selecteur`), la réponse est allégée : `{ "clients": [{ "id", "raisonSociale" }] }`,
mêmes clients, même ordre et même limite, sous le même scope (lot « sélecteur de clients commun », 17-12-2026 ;
choix par défaut, à confirmer). Toute autre valeur de `vue` est ignorée.

Vingt-sept des 28 routes `/api/v1/…` sont servies par **exactement les mêmes handlers** que l'interface
(cf. `routeMixte` dans `server/src/http/routes-mixtes.ts`) ; seule `GET /api/v1/company` a son propre gestionnaire.
Un agent ne dispose donc d'aucun chemin plus permissif qu'un humain : mêmes validations, mêmes messages d'erreur,
mêmes règles métier, sauf les refus propres aux clés listés dans « Réponses possibles ».
Une correction faite pour l'interface vaut aussitôt pour l'agent.

### Réponses possibles

| Code | Signification |
|---|---|
| 401 | clé absente, inconnue, inactive, expirée ou révoquée |
| 403 | clé valide, mais le scope demandé lui manque ; ou refus du gestionnaire, qu'une clé reçoit là où l'administration est admise : conversion d'un devis en intervention ou en contrat, champs d'ouverture du chantier, main d'œuvre du catalogue, prix d'achat prévu d'une ligne de devis, désactivation et réactivation d'un client (`DELETE /api/v1/clients/:id`, et `PUT /api/v1/clients/:id` dont le corps porte `actif` ; choix par défaut, à confirmer) |
| 404 | ressource introuvable (identifiant inexistant, ou contact ou site qui n'appartient pas au client indiqué) |
| 400 | la requête est refusée par la validation métier (même règle que l'interface) |

### Révoquer

Bouton **Révoquer** dans le même écran : l'effet est immédiat, à la requête suivante.
La clé reste listée avec sa date de révocation, pour garder trace de ce qui a existé.

La colonne « dernière utilisation » sert à repérer une clé oubliée : jamais utilisée depuis
sa création, elle n'a probablement plus de raison d'exister.

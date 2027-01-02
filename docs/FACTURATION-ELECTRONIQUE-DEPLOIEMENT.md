# Facturation électronique : liste de contrôle du déploiement

> **Première version de la liste de contrôle par installation**, PR a du lot FE-DOC, rédigée le 19-11-2026 sur `main` à `f1d3ef3`, après la fusion de la [proposition](FACTURATION-ELECTRONIQUE-CIBLE.md) (#620, lot FE-0). Elle suit la [fiche FE-DOC](FACTURATION-ELECTRONIQUE-CIBLE.md#fe-doc--connexion-à-une-pa-et-déploiement) et le cadrage de Nelson du 19-11-2026 ([historique](HISTORIQUE-DECISIONS.md#décision-du-19-11-2026-sur-la-facturation-électronique)), mot pour mot : « docs/FACTURATION-ELECTRONIQUE-DEPLOIEMENT.md : liste de contrôle par installation : ». Ses douze points sont repris en section 3.
>
> **Statut.**
> - Presque rien de ce que la liste désigne dans Iris n'existe encore. Chaque point dit ce qui est implémenté et ce qui est prévu, avec son lot.
> - La PR b de FE-DOC complétera la liste avec FE-4 et FE-5 : écrans, variables et commandes réels (section 5).
> - **Cette liste ne vaut pas feu vert.** Son dernier point est la « validation du cabinet et mon feu vert » (Nelson). Une liste entièrement cochée n'autorise pas la mise en production : seul Nelson la décide.
>
> **Note du 26-11-2026** (réponses de Nelson à N-01, N-02 et N-09, [historique](HISTORIQUE-DECISIONS.md#réponses-de-nelson-du-26-11-2026-facturation-électronique-lot-k)) : lectures retenues, à corriger par Nelson si besoin. Les faits de la société (catégorie, régime de TVA, option pour les débits) sont des réglages de chaque installation, sans valeur par défaut inventée ; pour la société pilote ils servent au calendrier et à la recette, et se saisissent à la configuration (point 4.1) ; N-01 ne bloque plus aucun lot de code. La PA se choisit et se connecte dans Iris (FE-4) ; la PA de recette et son contrat restent ouverts (N-02). Le type de client suit la réponse à N-09 (point 4.5). Le texte ci-dessous n'est pas réécrit.
>
> Ce document ne vaut pas avis juridique ou comptable. Les identifiants S1 à S20, EX-01 à EX-52, N-01 à N-17 et Q-01 à Q-25 sont ceux de la proposition ; Q-PA-1 à Q-PA-3 et N-PA-1 sont ceux du [document de connexion](FACTURATION-ELECTRONIQUE-CONNEXION-PA.md#6-questions-nouvelles).

## 1. Avant même Iris

- **La réception est déjà obligatoire.** Selon la proposition ([section 3](FACTURATION-ELECTRONIQUE-CIBLE.md#3-calendrier-et-conséquences-pour-la-société-pilote)), tout assujetti établi en France doit recevoir ses factures par une PA depuis le 01-09-2026. Le texte légal (S14, S8) n'a **pas été vérifié** ; S3 §1.4.2, vérifié, est cohérent.
- S3 §1.4.2 : les destinataires « DOIVENT définir une ou plusieurs adresses de facturation électroniques de réception sous SchemeId 0225 et les faire enregistrer dans l'Annuaire PPF par la PA-R qu'ils ont désignée » (EX-35).
- Un assujetti sans PA reçoit des factures « Déposée NON_TRANSMISE » et ne peut pas exiger de papier (EX-35 ; S3 §1.4.4).
- **Conséquence : la société pilote doit disposer d'une PA de réception dès maintenant, qu'elle utilise Iris ou non** (N-01). Iris ne la remplace pas : il récupérera ses factures par l'API de cette PA (FE-9). Cadrage de Nelson : « La réception légale est assurée par la PA de la société. Iris récupère les factures par l'API de la PA, sans agrément. »
- **Si elle est une grande entreprise ou une ETI**, l'émission et l'e-reporting sont déjà obligatoires (non vérifié). Iris ne transmet rien avant FE-5 : elle devrait émettre par sa PA en attendant (proposition, section 3).

À faire tout de suite :

| Action | Qui | Question liée |
|---|---|---|
| Dire si la société pilote a déjà une PA de réception, et donner sa catégorie, son régime de TVA et son option pour les débits | Nelson, avec la société | N-01 |
| Sans PA, en choisir une avec les [critères de choix](FACTURATION-ELECTRONIQUE-CONNEXION-PA.md#2-critères-de-choix), pour qu'elle serve aussi Iris : une installation n'a qu'une PA | Nelson | N-02 |
| Avec une PA, l'évaluer la première avec la [grille](FACTURATION-ELECTRONIQUE-CONNEXION-PA.md#3-grille-dévaluation) (choix par défaut, à confirmer) | Nelson | N-02 |
| Vérifier l'inscription des adresses de réception de la société à l'annuaire (section 4.3) | PA ; administrateur de l'installation | N-01 |
| Confirmer la catégorie et la date d'obligation de la société, et la sanction d'un défaut de réception | Cabinet | Q-09, Q-17 |

## 2. Lecture de la liste

- **Ordre et texte.** Les douze points sont ceux du cadrage de Nelson, dans son ordre. Le texte de chaque point est repris mot pour mot.
- **Qui.** Nelson ; le cabinet ; l'administrateur de l'installation, qui tient le serveur et `server/.env` et détient un compte `SUPERADMIN` ; la PA.
- **Où dans Iris.** L'écran ou la variable concernés. « Implémenté » pour ce qui existe au 19-11-2026, « prévu » avec le lot pour le reste.
- **Preuve.** Ce qui atteste le point. Elle est conservée avec la liste remplie, hors du dépôt : aucune donnée personnelle ni aucun secret n'entre dans le dépôt (choix par défaut, à confirmer).
- **État.** « À faire » : action hors d'Iris, possible dès maintenant. « Prévu dans Iris (lot FE-x) » : le point attend ce lot.

## 3. Vue d'ensemble

| # | Point (cadrage de Nelson, mot pour mot) | État | Fait le (JJ-MM-AAAA) |
|---|---|---|---|
| 1 | identité fiscale de la société (SIREN, TVA, option débits, catégorie et date d'obligation) | À faire ; saisie implémentée dans Iris par FE-1a et, pour le régime de TVA, par son lot du 16-12-2026 (FE-1 Q2 A), non validée pour mise en service ; cas de TVA à 0 % et codes d'unité : écrans de saisie implémentés par FE-2b-2, non validés pour mise en service, contenu à saisir à l'installation (section 4.1) | |
| 2 | PA choisie et contrat signé | À faire | |
| 3 | inscription à l'annuaire vérifiée | À faire ; adresses de réception implémentées dans Iris par FE-1a, non validées pour mise en service ; consultation de l'annuaire prévue (lot FE-4) | |
| 4 | identifiants configurés | Prévu dans Iris (lot FE-4) | |
| 5 | SIREN et type de chaque client professionnel | À faire ; saisie implémentée dans Iris par FE-1c, non validée pour mise en service ; vérification dans l'annuaire prévue (lot FE-4) | |
| 6 | catégorie d'opération par article, validée par le cabinet | À faire ; catégorie d'opération portée par la facture, proposée d'après la nature des lignes et au choix sur tout brouillon (FE-2c-1, FE-2c-1b, FE-2c-2 : #868, #876, #878), **implémentée**, non validée comptablement ni pour mise en service ; modèle canonique : implémenté (FE-2d-3), non validé comptablement ni pour mise en service ; refus avant le numéro d'une facture sans catégorie, pour tout client : implémenté (lot RI-2/C), non validé comptablement ni pour mise en service ; impression de la catégorie : implémentée (lot du PDF des factures et des avoirs, #904), non validée comptablement ni pour mise en service | |
| 7 | contrôle de compatibilité au vert | Prévu dans Iris (lots FE-4, FE-5, FE-7, FE-8, FE-9) | |
| 8 | première facture réelle suivie jusqu'au statut attendu | Prévu dans Iris (lot FE-5) | |
| 9 | e-reporting paramétré | À faire ; prévu dans Iris (lots FE-1, FE-7, FE-8) | |
| 10 | conservation des factures (durée et lieu, à valider par le cabinet) | À faire ; prévu dans Iris (lots FE-5, FE-9, FE-10) | |
| 11 | personnes chargées des rejets et des refus | À faire ; prévu dans Iris (lots FE-5, FE-6, FE-9) | |
| 12 | validation du cabinet et mon feu vert | À faire | |

## 4. Les douze points

### 4.1 Identité fiscale de la société

> « identité fiscale de la société (SIREN, TVA, option débits, catégorie et date d'obligation) »

- **Activité connue** (réponse de Nelson du 20-11-2026, [historique](HISTORIQUE-DECISIONS.md#réponses-de-nelson-du-20-11-2026-sur-la-facturation-électronique)) : sûreté électronique et revente d'accès internet et télécom (lecture retenue, à corriger par Nelson si besoin). Les autres faits restent à fournir : catégorie d'entreprise, régime de TVA, option pour les débits, PA de réception.
- **Qui.** Nelson donne les faits de la société pilote (N-01, répondue en partie). Le cabinet confirme la catégorie, le régime de TVA et l'option pour les débits (Q-09). L'administrateur de l'installation saisit.
- **Où dans Iris.**
  - Écran Société : raison sociale, SIRET et TVA intracommunautaire : **implémentés** ; depuis le sous-lot FE-1a, SIRET contrôlé (14 chiffres, SIREN en tête) et TVA contrôlée sur son format ; depuis le sous-lot FE-2d-2 (réponse Q4 A de Nelson du 13-12-2026 ; implémenté, non validé pour mise en service), une TVA française finit par le SIREN de la société quand il est renseigné, l'IBAN est contrôlé par son format et sa clé (ISO 13616) et le BIC par son format (ISO 9362). SIREN distinct, catégorie, date d'obligation, option pour les débits (avec « Oui », la mention de l'option s'écrit dans les mentions légales : K-1b Q5, réponse C de Nelson du 13-12-2026, lot CR-S1 ; la facture d'échéance copie le réglage et son aperçu le rappelle), adresses de réception des statuts (BT-34) et des factures, IBAN, BIC et moyen de paiement attendu : **implémentés** par FE-1a, non validés pour mise en service ; régime de TVA : **implémenté** par son lot du 16-12-2026 (FE-1 Q2 A, réponse de Nelson du 13-12-2026), non validé pour mise en service ; liste des trois valeurs (« Réel normal mensuel », « Réel normal trimestriel », « Franchise en base ») à confirmer par le cabinet (Q-10) ; « Simplifié » retiré, le régime simplifié d'imposition à la TVA étant supprimé au 01-01-2027 (réserve R-932-1 de l'avis de l'`expert-comptable` sur #932). Le régime saisi, et tout changement de régime, est aussi à communiquer à la plateforme agréée (actualité de la DGFiP du 22-09-2026, citée par cet avis). Préremplissage depuis le registre national des entreprises (raison sociale, SIRET du siège, SIREN, adresse) : **implémenté**.
  - Les données nouvelles de FE-1a n'ont aucune valeur par défaut ; elles ne seront exigées qu'à l'activation du connecteur (FE-4). Raison sociale, SIRET, adresse, code postal et ville restent exigés pour émettre une facture.
  - Code pays de la société (BT-40), choisi dans la liste ISO 3166-1 des sites : **implémenté** par le sous-lot FE-2a-1 (11-12-2026), non validé pour mise en service ; il remplace le pays en texte libre, retiré. À l'installation de FE-2a-1, la migration met `FR` (France) à la société, sans reprendre le pays en texte (aucune donnée réelle, règle 4 de la méthode) : le code pays de la société est à vérifier sur l'écran Société. L'en-tête des documents imprime le nom du pays tiré de ce code, « France » compris, comme avant.
  - Copies figées à l'émission, **implémentées** par le sous-lot FE-2a-2 (#837, 12-12-2026), non validées pour mise en service : le SIREN, le code pays et l'adresse de réception des statuts (BT-34) de la société sont copiés sur l'identité figée de l'émetteur ; le moyen de paiement attendu, l'IBAN et le BIC (virement seulement) sont copiés sur chaque facture, avec l'option pour les débits ; un avoir porte l'identité de l'émetteur du jour et n'a aucun bloc paiement. Aucune pièce émise avant le lot n'est reprise (règle 4). Le PDF ne les imprime pas encore (Q12 A).
  - Écran « Prêt à facturer » : **implémenté** ; le signalement de ces nouvelles données manquantes est **implémenté** par FE-1a (contrôle non bloquant « Identité fiscale (facturation électronique) »), complété du régime de TVA par son lot du 16-12-2026 (FE-1 Q2 A).
  - **Cas de TVA à 0 % et codes d'unité** : page « TVA à 0 % et unités » du menu « Facturation » (administration). Écrans de saisie **implémentés** par le sous-lot FE-2b-2, non validés pour mise en service ; les deux listes sont livrées vides et se remplissent à l'installation. Contenu proposé à saisir, d'après l'avis de l'`expert-comptable` sur le cadrage FE-2b du 13-12-2026 (questions E-1 et E-3, § 3.1 et § 3.3 ; publié sur #806, commentaire 7667174135). C'est une proposition à confirmer avec le cabinet, et non une valeur du code :
    - **Autoliquidation de la sous-traitance du BTP** (catégorie `AE`), seulement « Si la société intervient comme sous-traitante d'une entreprise principale, pour des travaux immobiliers » (avis, § 3.1) : code VATEX `VATEX-EU-AE`, texte du motif « Autoliquidation », mention « Autoliquidation : TVA due par le preneur assujetti (art. 283, 2 nonies du CGI) ». Si la plateforme agréée retenue impose `VATEX-FR-AE`, le cas est à revoir avant la mise en service (avis, note N-3).
    - **Livraison intracommunautaire** (`K`, `VATEX-EU-IC`) et **exportation hors de l'Union européenne** (`G`, `VATEX-EU-G`) : seulement si la société pratique l'opération, avec le motif et la mention du § 3.1 de l'avis.
    - **À ne pas saisir** : ni `O` (hors champ), ni `Z` (taux zéro), ni la franchise en base, ni `VATEX-FR-CNWVAT`.
    - **Depuis le sous-lot FE-2d-1** (#884, implémenté, non validé comptablement ni pour mise en service) : aucune facture dont une ligne est à 0 % ne s'émet tant que cette ligne ne porte pas un cas de la liste (refus sans réglage, réponse de Nelson du 13-12-2026, « Refus toujours actif »). La liste doit donc être saisie avant la première facture à 0 %, y compris tout autre vrai cas de la société (par exemple une prestation de services à un client établi hors de l'Union européenne, catégorie à vérifier, AV-4).
    - **Frais refacturés et lignes offertes** (avis de l'`expert-comptable` sur #884, § 5 et N-30 ; proposition à confirmer avec le cabinet) : une ligne de frais refacturés suit le taux de l'opération, jamais 0 % (BOI-TVA-BASE-10-10-30, § 210 et 230) ; une ligne offerte garde aussi le taux de l'opération : la porter à 0 % avec un cas imprimerait une mention fausse. La consigne « ni `O` » ci-dessus reste : Iris impute toute ligne en vente, alors que de vrais débours (CGI, art. 267, II-2°, quatre conditions dont les comptes de passage) exigent un compte de tiers. Fait à demander à la société (AV-4) : réalise-t-elle de vrais débours ? Si oui, un lot dédié, sur décision de Nelson (facture de débours distincte, cas `O`, compte de tiers paramétrable).
    - **Codes d'unité** (avis, § 3.3) : « unité » `C62`, « heure » `HUR`, « jour » `DAY`, « demi-journée » `C62` (jamais `DAY` ni `HUR`), « forfait » `LS`. L'unité est comparée au texte exact, majuscules comprises : chaque graphie employée se saisit (par exemple « heure » et « Heure »).
    - **Ligne d'une facture d'échéance** : l'avis propose `C62`, une période (« par exemple « période » ; jamais l'unité du contrat avec la quantité 1 » : avis sur #864, note N-22 ; avis sur le cadrage, § 3.3 : « Ne jamais reprendre l'unité du contrat avec une quantité de 1 : « 1 licence à 150,00 € » serait faux pour cinq licences à 30,00 € »). Depuis le lot CR-S1 (FE-2b Q4, réponse A de Nelson du 13-12-2026, « Q4: A » ; implémenté, non validé comptablement ni pour mise en service), la ligne d'une facture d'échéance porte le texte fixe « période » dès sa création (modifiable sur le brouillon, dans le panneau « Lignes et TVA » de l'écran Factures) : c'est ce texte que la société associe, dans la table de correspondance, au code que l'avis propose (`C62`). L'avis de l'`expert-comptable` sur #918 (recommandation RC-C) confirme `C62` ; `E48` et `LS` sont aussi licites ; `MON`, `QAN`, `SAN` et `ANN` sont à écarter, une période incomplète n'étant pas un mois entier.
    - **Qui confirme quoi** (avis de l'`expert-comptable` sur #864, note N-22) : le porteur du projet confirme les opérations réellement pratiquées (sous-traitance du BTP, livraisons intracommunautaires, exportations) ; un nouvel avis de l'`expert-comptable` porte ensuite sur la liste saisie : c'est la condition NC-1/1 de levée de R-1 (NC-1 : [passation](ROADMAP-PASSATION.md#5-préalables-à-la-mise-en-service-et-contrat-dune-pr)).
    - **Rappels** (même note) : AV-4 (repris de #809) : un service rendu à un assujetti d'un autre État membre ne se saisit pas avant d'être tranché ; un cas `E` (exonération domestique) ne se saisit que sur une opération réelle, avec le code VATEX propre à l'article (avis sur le cadrage, § 3.1).
    - Ce contenu n'entre pas dans le code : ni valeur par défaut, ni amorçage, ni test qui le présente comme une règle.
- **Preuve.** Réponse écrite du cabinet à Q-09 ; écran Société complet, sans manque signalé par « Prêt à facturer » ; journal des changements (FE-1) ; page « TVA à 0 % et unités » remplie selon l'avis du cabinet, et journal d'administration (type « Paramètres »).
- **Questions liées.** N-01, Q-09, Q-10 ; Q-06 pour l'option pour les débits dans les travaux.
- **État.** À faire (faits et réponse du cabinet) ; saisie implémentée dans Iris par FE-1a et, pour le régime de TVA, par son lot du 16-12-2026 (FE-1 Q2 A), non validée pour mise en service ; cas de TVA à 0 % et codes d'unité : écrans de saisie implémentés par FE-2b-2, non validés pour mise en service, contenu à saisir à l'installation.

### 4.2 PA choisie et contrat signé

> « PA choisie et contrat signé »

- **Qui.** Nelson choisit (N-02, ouverte : aucune PA n'est choisie au 20-11-2026), avec la société. Suite du 31-12-2026 : Nelson a choisi « Super PDP » ([historique](HISTORIQUE-DECISIONS.md#décisions-de-nelson-du-31-12-2026-soir--plateforme-agréée-r-1149-1-r-1149-2-et-repli)) ; rien n'est souscrit à cette date. La PA fournit le contrat et l'accès au bac à sable. Le cabinet répond aux points juridiques. **Qui signe : la société** (N-PA-1, réponse de Nelson du 20-11-2026, [historique](HISTORIQUE-DECISIONS.md#réponses-de-nelson-du-20-11-2026-sur-la-facturation-électronique) ; lecture retenue, à corriger par Nelson si besoin ; le point juridique reste non vérifié, EX-49).
- **Où dans Iris.** Hors d'Iris. Critères, grille, questionnaire et points contractuels : [document de connexion](FACTURATION-ELECTRONIQUE-CONNEXION-PA.md).
- **Preuve.** Copie datée de la liste officielle (S10) ; grille remplie et datée ; réponses écrites de la PA au questionnaire ; contrat signé ; date d'accès au bac à sable.
- **Questions liées.** N-01, N-02, N-PA-1 ; Q-16, Q-PA-1 à Q-PA-3.
- **Échéance.** Le contrat précède la recette, demandée avant le 01-06-2027 ; l'accès au bac à sable, la fin de FE-4 (proposition, [section 8.4](FACTURATION-ELECTRONIQUE-CIBLE.md#84-ordre-et-faisabilité-de-la-recette)).
- **État.** À faire.

### 4.3 Inscription à l'annuaire vérifiée

> « inscription à l'annuaire vérifiée »

- **Qui.** La PA inscrit les adresses de réception de la société (EX-44). L'administrateur de l'installation vérifie.
- **Où dans Iris.**
  - Aujourd'hui, hors d'Iris : portail public de l'annuaire, cité par l'annexe (EX-43 : portail.chorus-pro.gouv.fr).
  - Adresses de réception des statuts (BT-34) et des factures dans l'écran Société : **implémentées** par FE-1a, non validées pour mise en service ; texte sans contrôle de format, en attente de la relecture de la norme (BR-FR-22 à 25).
  - Consultation de l'annuaire par le connecteur, résultat conservé avec sa date : **prévue** (FE-4).
- **Preuve.** Pour chaque adresse de réception de la société : sa ligne d'annuaire, au statut `PA_ACTIVE`, rattachée à la PA choisie, avec la date de consultation.
- **Questions liées.** N-01.
- **État.** À faire ; adresses de réception implémentées dans Iris par FE-1a, non validées pour mise en service ; consultation de l'annuaire prévue (lot FE-4).

### 4.4 Identifiants configurés

> « identifiants configurés »

- **Qui.** La PA fournit les identifiants. L'administrateur de l'installation les renseigne dans `server/.env`, puis active le connecteur avec un compte `SUPERADMIN`.
- **Où dans Iris.**
  - Variables `EFACTURE_PA_*`, **noms proposés** par la proposition, à documenter par FE-4 ([document de connexion](FACTURATION-ELECTRONIQUE-CONNEXION-PA.md#73-variables-denvironnement), section 7.3) : **prévues** (FE-4).
  - Écran Connecteurs, réservé au `SUPERADMIN` : **prévu** (FE-4).
  - Adresse du service de validation, selon N-15 : `EFACTURE_VALIDATEUR_URL`, imposée par `docker-compose.yml`, et délai `EFACTURE_VALIDATEUR_DELAI_MS` ([configuration](CONFIGURATION-ENVIRONNEMENT.md#contrôle-de-la-facture-électronique)) : **implémentées** (FE-3c-2).
  - Panne du validateur (réponse de Nelson du 31-12-2026, « Suspendre l'émission B2B ») : contrôle activé, les factures et avoirs du circuit « B2B France » sont refusés à l'émission, sans numéro, jusqu'au retour du service ; aucun interrupteur de secours, le contrôle n'est pas décoché pour passer outre. Diagnostic (`docker compose ps`, `logs` et `restart` du service `efacture-validateur`, réponse de `/sante` vue du backend) : [guide de déploiement](../deploy_guide.md). Au retour du service, on émet les pièces restées en brouillon et on lance à la main la facturation automatique ; un brouillon daté avant une facture émise entre-temps ne peut plus être numéroté (chronologie) : facture d'échéance ou d'engagement restant à redater, facture libre à recréer, facture au temps passé bloquée (limite connue). Le délai légal d'émission court pendant la panne ; qui prévenir et au bout de combien de temps : question ouverte à Nelson (réserve R-1155-1 de l'avis de l'expert-comptable du 31-12-2026) : **implémenté** (FE-3c-2), procédure à compléter.
- **Preuve.** L'écran Connecteurs montre le connecteur actif et l'environnement ; le journal porte l'activation ; aucun secret n'apparaît à l'écran, dans un journal ou une réponse (critère de FE-4).
- **Questions liées.** N-02, N-15.
- **État.** Prévu dans Iris (lot FE-4).

### 4.5 SIREN et type de chaque client professionnel

> « SIREN et type de chaque client professionnel »

- **Qui.** L'administrateur de l'installation, avec les comptes qui gèrent les clients. Le type des cas ambigus suit la réponse de Nelson à N-09.
- **Où dans Iris.**
  - Fiche client : SIREN de 9 chiffres : **implémenté**. Depuis le sous-lot FE-1c, une liste « Type de client » à six valeurs (B2B France, B2B UE, B2B hors UE, Particulier, Entité publique, Association, selon N-09) remplace la case « Pas de SIRET (particulier) » ; le SIREN est exigé pour émettre une facture et signer un devis des seuls clients « B2B France » et « Entité publique » depuis le sous-lot FE-2d-2 (réponse Q1 A de Nelson du 13-12-2026 ; implémenté, non validé pour mise en service ; auparavant, pour tout type sauf « Particulier »), et un particulier n'a ni SIREN, ni SIRET, ni adresse électronique de facturation, ni, depuis FE-2d-2, de TVA intracommunautaire. SIRET facultatif, contrôlé (14 chiffres, SIREN en tête) ; TVA intracommunautaire contrôlée sur son format et, pour une TVA française, finissant par le SIREN du client, qu'elle suppose (FE-2d-2, Q4 A) ; adresse électronique de facturation (BT-49) facultative, contrôlée (le SIREN seul, ou le SIREN suivi d'un tiret bas et d'un complément) ; code pays de chaque site, choisi dans la liste ISO 3166-1 : **implémentés** par FE-1c, non validés pour mise en service. Un client créé sans type est « B2B France » (choix par défaut, à confirmer). À l'installation de FE-1c, une fiche cochée « Pas de SIRET » devient « Particulier », toute autre fiche « B2B France », et tout site « France » : le type de chaque fiche existante et le pays de chaque site sont à vérifier. Chaque changement de cette identité entre au journal de la fiche ; une clé d'intégration ne la modifie pas ([droits](MODELE-DROITS-COMPTES.md), bloc « Identité fiscale des clients »). Depuis le sous-lot FE-2a-1 (11-12-2026), le code pays est la seule source du pays d'un site ; un changement du pays du site de facturation retenu entre au journal de la fiche, et une clé d'intégration ne le fait pas, sauf pour le premier site du client (#801, même bloc).
  - Écran « Prêt à facturer » : contrôle non bloquant « Identité des clients (facturation électronique) », qui compte les clients actifs « B2B France » ou « Entité publique » sans SIREN (depuis le sous-lot FE-2d-2, réponse Q1 A de Nelson du 13-12-2026 ; implémenté, non validé pour mise en service ; auparavant, les clients sans SIREN d'un type autre que « Particulier ») et les clients « B2B France » sans adresse électronique de facturation : **implémenté** par FE-1c, non validé pour mise en service. Ni la TVA d'un client B2B UE ni l'adresse d'une entité publique n'y sont contrôlées (points 5 et 6 de la question Q4 de FE-1, non retenus par la réponse A de Nelson du 13-12-2026).
  - Vérification du client dans l'annuaire avant le dépôt : **prévue** (FE-4).
- **Preuve.** Aucun client sans type ; aucun client « B2B France » ou « Entité publique » sans SIREN (depuis le sous-lot FE-2d-2, réponse « A » de Nelson du 13-12-2026 à Q1 de FE-1 ; auparavant, aucun client professionnel sans SIREN) ; consultation de l'annuaire conservée pour chacun (FE-4).
- **Questions liées.** N-09 ; Q-15 pour un client absent de l'annuaire.
- **État.** À faire ; saisie implémentée dans Iris par FE-1c, non validée pour mise en service ; vérification dans l'annuaire prévue (lot FE-4).

### 4.6 Catégorie d'opération par article

> « catégorie d'opération par article, validée par le cabinet »

- **Qui.** Le cabinet fixe la catégorie (bien, service ou mixte) de chaque type d'opération (Q-05). L'administrateur de l'installation vérifie la nature des lignes facturées.
- **Où dans Iris.**
  - Écran Factures : nature de chaque ligne, `PRESTATION` ou `ARTICLE` (`PRESTATION` par défaut), utilisée par la comptabilité : **implémentée**.
  - Catégorie d'opération (BT-23) déduite de cette nature, `PRESTATION` vers service et `ARTICLE` vers bien : **implémentée** comme proposition modifiable sur tout brouillon (voir l'état ci-dessous), à valider par le cabinet.
  - **Question pour Nelson, à poser au cadrage de FE-2.** Le cadrage dit « par article » ; la proposition déduit la catégorie de la nature des lignes. Une catégorie portée par chaque fiche du catalogue n'est pas prévue. L'ajouter changerait le modèle de données : la décision revient à Nelson (règle 5 de la méthode), après la réponse du cabinet à Q-05.
- **Preuve.** Réponse écrite du cabinet à Q-05, pour le SAV, la maintenance, le dépannage, le forfait, les pièces et la main-d'œuvre, les travaux ; une facture de chaque cas contrôlée sur le bac à sable.
- **Questions liées.** Q-05, Q-06, Q-14.
- **État.** À faire (réponse du cabinet). Dans Iris, depuis le 14-12-2026 : catégorie d'opération par facture (B, S ou M), proposée d'après la nature des lignes (`PRESTATION` vers S, `ARTICLE` vers B) et au choix sur tout brouillon (QF-3 A de Nelson du 13-12-2026, lecture retenue), **implémentée** par FE-2c-1, FE-2c-1b et FE-2c-2 (#868, #876, #878), non validée comptablement ni pour mise en service ; modèle canonique et signal : **implémentés** par FE-2d-3 (#894, #896, #899) ; le refus avant le numéro d'une facture sans catégorie, pour tout client et sans réglage (réponse de Nelson du 15-12-2026, « Refus toujours actif »), est **implémenté** par le lot RI-2/C à la fusion de sa PR, non validé comptablement ni pour mise en service ; impression du SIREN et du numéro de TVA du client et de la catégorie d'opération, **implémentée** par le lot du PDF des factures et des avoirs ([#904](https://github.com/OrizonLab/iris/pull/904), 15-12-2026, exception à Q12 A : « Oui aux deux » de Nelson), non validée comptablement ni pour mise en service. Recommandation de l'avis de l'`expert-comptable` sur #904, à porter à la société : « Une réparation avec pièces intégrées peut relever de la catégorie S. » Précision de l'avis sur #912 (R-G), texte de l'avis : « Catégorie d'une facture qui mêle main-d'œuvre et pièces (avis de l'`expert-comptable` sur #904, précisé sur #912). Une même opération, par exemple une réparation avec les pièces qu'elle intègre, ne prend qu'une catégorie : celle de ses éléments prédominants, les services ou les biens (BOI-TVA-CHAMP-60-30, § 30 à 60). Une réparation avec pièces intégrées peut ainsi relever de la catégorie S ; une fourniture posée sans être modifiée ni adaptée, dont le prix est prépondérant, peut relever de la catégorie B (même BOI, § 60). La catégorie M (« Livraison de biens et prestation de services ») ne vaut que pour une facture qui regroupe des livraisons et des prestations indépendantes l'une de l'autre (FAQ DGFiP, Q 3.4). Iris refuse d'émettre une facture de natures mêlées tant que sa catégorie n'est pas choisie : la société écrit sa règle par type de facture (dépannage, maintenance, temps passé, travaux) et la fait valider par son cabinet (Q-05). » Note N-2 de l'avis sur [#906](https://github.com/OrizonLab/iris/pull/906) (adresse de livraison des biens, RI-3) : Iris présume que les biens sont livrés au site de l'affaire ; une pièce expédiée ailleurs rendrait la mention « Adresse de livraison » inexacte. *Suite, 26-12-2026 : une facture hors affaire qui vend au financeur le matériel d'une location financée, liée à cette location, copie à l'émission le site de livraison de la location, chez le locataire (lot K-6d-1, [#1055](https://github.com/OrizonLab/iris/pull/1055) ; écrans K-6d-2) ; procédure écrite en [§ 7.2](#72-vente-du-matériel-au-financeur-dune-location-financée).* Une catégorie portée par la fiche du catalogue reste non prévue.

### 4.7 Contrôle de compatibilité au vert

> « contrôle de compatibilité au vert »

- **Qui.** L'administrateur de l'installation le lance. La PA fournit le bac à sable.
- **Où dans Iris.** Commande `npm run efacture:verifier` et bouton « Tester la connexion » de l'écran Connecteurs : **prévus** (FE-4). Ils vérifient l'authentification et l'annuaire (FE-4), le dépôt jusqu'au statut Déposée (FE-5), la réception d'une facture test (FE-9), l'envoi de statuts (FE-7, FE-9) et un e-reporting test (FE-8).
- **Preuve.** Rapport daté qui dit « conforme » sur le bac à sable, sans secret ni donnée personnelle. En production, le contrôle se limite aux lectures (authentification, état des services, annuaire) : il ne dépose ni facture, ni statut, ni e-reporting ([document de connexion](FACTURATION-ELECTRONIQUE-CONNEXION-PA.md#75-contrôle-de-compatibilité), section 7.5).
- **Questions liées.** N-02.
- **État.** Prévu dans Iris (lots FE-4, FE-5, FE-7, FE-8, FE-9).

### 4.8 Première facture réelle suivie jusqu'au statut attendu

> « première facture réelle suivie jusqu'au statut attendu »

- **Qui.** Un compte qui émet les factures ; l'administrateur de l'installation suit le statut. La PA renvoie les statuts.
- **Où dans Iris.** Journal des statuts de la facture, statut Iris et statut de la PA affichés séparément, alerte sur un rejet ou un refus : **prévus** (FE-5).
- **Statut attendu** (choix par défaut, à confirmer) : au moins Déposée (200), ni Rejetée ni Refusée ; la suite dépend des statuts que renvoie la PA ([critère 3](FACTURATION-ELECTRONIQUE-CONNEXION-PA.md#23-critère-3--flux-couverts)) et, après le règlement d'une facture dont la TVA est due à l'encaissement, d'Encaissée (FE-7).
- **Preuve.** Numéro de la facture ; identifiant du flux ; statut Déposée avec la preuve de la PA ; fichier transmis retéléchargé à l'identique (critère de FE-5).
- **Limite de l'unicité du numéro (BR-FR-CO-02).** Avis de l'`expert-comptable` du 12-12-2026 sur le cadrage de FE-2a-2 (commentaire 7653585927, point Q-D) : « Iris ne voit pas les factures que la société aurait émises sous le même SIREN avec un autre outil la même année. Un numéro identique serait rejeté par la plateforme. C'est une question d'installation (choix du préfixe), sans donnée réelle aujourd'hui (règle 4). » Iris satisfait la règle par construction pour ses propres pièces (numéro unique, factures et avoirs confondus) ; un test d'invariant est prévu avec FE-2d.
- **Questions liées.** N-14 (canal avant la date d'obligation), N-08.
- **État.** Prévu dans Iris (lot FE-5).

### 4.9 E-reporting paramétré

> « e-reporting paramétré »

- **Qui.** Le cabinet confirme le régime de TVA et la périodicité (Q-09, Q-10). L'administrateur de l'installation saisit le régime. La PA reçoit les dépôts.
- **Où dans Iris.**
  - Régime de TVA dans l'écran Société : **implémenté** (lot « Régime de TVA de la société », réponse de Nelson du 13-12-2026 à FE-1 Q2, « A »), non validé pour mise en service ; liste des trois valeurs (« Réel normal mensuel », « Réel normal trimestriel », « Franchise en base ») à confirmer par le cabinet (Q-10) ; « Simplifié » retiré, le régime simplifié d'imposition à la TVA étant supprimé au 01-01-2027 (réserve R-932-1 de l'avis de l'`expert-comptable` sur #932). Le régime saisi, et tout changement de régime, est aussi à communiquer à la plateforme agréée (actualité de la DGFiP du 22-09-2026, citée par cet avis).
  - Données de paiement : **prévues** (FE-7) ; e-reporting des transactions et des paiements : **prévu** (FE-8).
  - La périodicité de chaque régime reste dans le code, avec sa source, après Q-10 (fiche FE-8).
- **Preuve.** Réponse écrite du cabinet à Q-10 ; e-reporting test accepté par le bac à sable (critère de FE-8) ; première période réelle transmise.
- **Questions liées.** Q-09, Q-10, Q-15 ; N-13 pour les prélèvements des contrats. Les périodicités connues (EX-41) ne sont pas vérifiées.
- **État.** À faire (réponse du cabinet) ; prévu dans Iris (lots FE-1, FE-7, FE-8).

### 4.10 Conservation des factures

> « conservation des factures (durée et lieu, à valider par le cabinet) »

- **Qui.** Le cabinet fixe la durée, le point de départ et le détenteur (Q-11), et dit si la piste d'audit fiable reste due (Q-12). Nelson décide du lieu (N-16). La PA conserve selon son contrat ([critère 7](FACTURATION-ELECTRONIQUE-CONNEXION-PA.md#27-critère-7--archivage)). L'administrateur de l'installation tient les sauvegardes.
- **Où dans Iris.**
  - Aujourd'hui : données des factures émises figées en base, **implémenté** ; aucun fichier émis conservé, le PDF étant recalculé à chaque demande (proposition, section 6, choix 3).
  - Pièce transmise et son empreinte : **prévues** (FE-5) ; fichiers reçus : **prévus** (FE-9).
  - Durée, lieu, vérification périodique des empreintes, restitution : **prévus** (FE-10). D'ici la réponse du cabinet, rien n'est supprimé.
  - Variables du stockage, selon N-16 : **prévues** (FE-10).
- **Preuve.** Réponses écrites du cabinet à Q-11 et Q-12 ; décision de Nelson sur N-16 ; essai de restitution et contrôle des empreintes (FE-10).
- **Questions liées.** Q-11, Q-12, N-16. Les durées de 6 et 10 ans (EX-46) ne sont pas vérifiées.
- **État.** À faire (réponses) ; prévu dans Iris (lots FE-5, FE-9, FE-10).

### 4.11 Personnes chargées des rejets et des refus

> « personnes chargées des rejets et des refus »

- **Qui.** Nelson décide du cycle de correction (N-03 à N-07). L'administrateur de l'installation désigne les comptes et leur donne les droits.
- **Où dans Iris.**
  - Alerte visible sur toute facture rejetée ou refusée, avec son motif : **prévue** (FE-5).
  - Correction après un rejet ou un refus : **prévue** (FE-6), après les réponses.
  - Droits par défaut de la proposition (section 13, choix 8, à confirmer) : la transmission suit l'émission (`factures.emettre`), la lecture des statuts suit la consultation (`factures.consulter`). Selon FE-9, l'approbation et le refus d'une facture reçue sont réservés à l'administration (choix par défaut, à confirmer).
  - Aujourd'hui, l'accès aux factures tient au type de compte : l'administration (`SUPERADMIN`, `ADMIN`, `DIRECTEUR`) et l'assistante technique pour les factures de son poste ; le comptable est refusé (403). Les permissions `factures.*` sont celles du [modèle de droits cible](MODELE-DROITS-CIBLE.md), prévues par les lots D1 à D3 : d'ici là, les comptes se désignent par leur type.
- **Preuve.** Comptes désignés, avec les droits voulus ; parcours de rejet et de refus éprouvés sur le bac à sable (critère de FE-5).
- **Questions liées.** N-03 à N-07 ; Q-01 à Q-03 ; EX-28 pour les trois cas où une facture reçue peut être refusée.
- **État.** À faire (désignation) ; prévu dans Iris (lots FE-5, FE-6, FE-9).

### 4.12 Validation du cabinet et feu vert de Nelson

> « validation du cabinet et mon feu vert »

- **Qui.** Le cabinet, puis Nelson.
- **Où dans Iris.** Hors d'Iris.
- **Preuve.** Avis écrit du cabinet sur les questions utiles à la société (section 11.2 de la proposition) et validation des montants ([passation](ROADMAP-PASSATION.md#5-préalables-à-la-mise-en-service-et-contrat-dune-pr), section 5) ; décision de Nelson consignée dans l'historique.
- **Rappel.** Seul Nelson décide de la mise en production. Ni une CI verte, ni la fusion d'un lot, ni une liste cochée ne la décident.
- **Procédures écrites.** Les procédures de la société de la [section 7](#7-procédures-écrites-de-la-société-nc-3) sont adoptées avant l'avis du cabinet, qui les relit (RF-3).
- **État.** À faire.

## 5. Ce que la PR b ajoutera

- Les écrans, variables et commandes réels de FE-4 et FE-5, et le pas à pas de l'activation ([document de connexion](FACTURATION-ELECTRONIQUE-CONNEXION-PA.md#7-connexion-pas-à-pas), section 7).
- Le passage du bac à sable à la production.
- Les points complétés après les réponses, notamment N-01, N-02, N-09, N-14 à N-16, Q-05 et Q-09 à Q-12.
- La fiche FE-DOC fixe le critère de la liste complète : « un administrateur suit la liste sans autre document ; chaque point renvoie à l'écran ou à la variable concernés ». Cette première version ne le remplit pas encore : les écrans et les variables n'existent pas.

## 6. Choix par défaut de ce document, à confirmer

1. Preuves et liste remplie conservées hors du dépôt (section 2).
2. Statut attendu de la première facture réelle : au moins Déposée, ni Rejetée ni Refusée (section 4.8).
3. PA de réception déjà en place, évaluée la première (section 1).
4. Contrôle de compatibilité limité aux lectures en production (section 4.7).
5. Contenu des cas de TVA à 0 % et des codes d'unité rangé au point 1 (section 4.1), sans treizième point ajouté à la liste de Nelson (lot FE-2b-2).
6. Procédures écrites de la société rangées hors des douze points, en section 7, sans treizième point ajouté à la liste de Nelson (lot QL-1).

## 7. Procédures écrites de la société (NC-3)

Ajoutée le 14-12-2026 par le lot QL-1. Hors des douze points (choix 6). Ces procédures complètent ce qu'Iris contrôle ; la société les adopte et les applique, et le cabinet les relit avec la non-conformité NC-3 et la réserve RF-3 (avis de l'`expert-comptable` sur #868, levée en partie par celui sur #884 ; section 5 de la [passation](ROADMAP-PASSATION.md#5-préalables-à-la-mise-en-service-et-contrat-dune-pr)). Texte de la section 7.1 proposé par Claude Code, à adopter par la société (choix par défaut, à confirmer). La section 7.2, ajoutée le 26-12-2026, reprend le texte des avis de l'`expert-comptable` sur [#1055](https://github.com/OrizonLab/iris/pull/1055) et [#1059](https://github.com/OrizonLab/iris/pull/1059), et non un texte de Claude Code, sauf sa partie « Dans Iris ». La section 7.3, ajoutée le 26-12-2026 par le lot K-6c, reprend le texte de l'avis de l'`expert-comptable` sur [#1061](https://github.com/OrizonLab/iris/pull/1061).

### 7.1 Lieu des travaux d'une facture à un particulier

Le lieu des travaux est une mention de la note, ou de la facture qui en tient lieu, d'une prestation comprenant des travaux immobiliers fournie à un particulier, quand il diffère de l'adresse de son domicile (BOI-TVA-DECLA-30-20-20-30 § 180 et 200). Iris l'imprime sur toute facture d'un particulier dont il connaît le lieu, sans distinguer les travaux immobiliers de l'entretien simple (BOI-TVA-CHAMP-10-10-40-30 § 240). Texte de l'avis de l'`expert-comptable` sur #890 (C-a). Point « à vérifier » de cet avis (AV-N) : la note de prestation du droit de la consommation pourrait exiger le lieu pour toute prestation à un particulier ; s'il se confirme, cette procédure est à revoir. Iris ne le saisit pas sur le brouillon (QF-2, réponse « A » de Nelson du 13-12-2026) : il le copie à l'émission de ce que la société a renseigné, et l'imprime.

1. **Toujours renseigner le lieu à la source** (QF-2 A) : le site de l'intervention et celui du contrat de maintenance à leur création, l'adresse du chantier avant d'émettre. Une intervention ou un contrat de maintenance créés sans site reçoivent leur site après coup par l'action « Renseigner le site » de leur liste (lot QL-2, réponse de Nelson du 14-12-2026 à la carte QL-2, option « Lot pour renseigner le site après »), journalisée, tant que l'intervention ou le contrat n'est pas annulé. Un site renseigné par erreur se corrige par l'action « Corriger le site » de la même liste, avec un motif journalisé (lot V-2, réponse de Nelson du 15-12-2026, « Oui, avant toute facture émise » ; lot V-2/R, réponse de Nelson du 15-12-2026, « Oui, après annulation »), tant qu'aucune facture émise et non annulée ne l'a copié comme lieu : pour une intervention, une facture émise depuis elle ; pour un contrat de maintenance, une facture émise depuis lui, ou l'échéance de tout contrat récurrent auquel il a été rattaché. Une facture annulée par son avoir total ne compte plus, ni une facture émise à 0,00 € (lot V-2/R0, réponse de Nelson du 15-12-2026, « Oui, l'ignorer (petit lot) »), qui garde l'ancien lieu : le motif de la correction cite son numéro. Cette règle vaut même si l'échéance a copié le site d'un autre contrat de maintenance : vérifier le site d'un contrat de maintenance avant de le rattacher à un contrat récurrent qui a déjà une échéance émise de montant non nul portant un lieu, car il ne se corrige plus dès ce rattachement (C-4 de l'avis de l'`expert-comptable` sur #908, précisé par N-R0-3 de l'avis sur #919). Vérifier le site avant la première facture émise qui le copie. Un site faux déjà copié se corrige ainsi : annuler chaque facture émise et non annulée qui l'a copié, hors facture à 0,00 €, qui ne compte pas (« Annuler la facture », ce qui émet son avoir total, qui la cite par son numéro et sa date et recopie l'ancien lieu) ; corriger le site, avec un motif ; puis créer et émettre une nouvelle facture depuis la même intervention, le même contrat de maintenance ou la même échéance, qui copie le site corrigé, après les vérifications du point 2 (lignes, quantités, prix, taux de TVA, date de la prestation et période de la facture annulée). Une échéance émise de nouveau copie le site du contrat de maintenance rattaché à son contrat récurrent au moment de l'émission : ne l'annuler pour lever le refus que si ce contrat de maintenance, une fois corrigé, porte le lieu des travaux de sa période ; sinon (échéance qui a copié le site d'un autre contrat de maintenance, ou contrat récurrent rattaché depuis à un autre), ne pas l'annuler et noter le cas (numéro de l'échéance, lieu réel des travaux) ; hors de la voie de la phrase suivante, réservée au contrat récurrent actif, la voie de correction reste à décider par Nelson (C-6 de l'avis de l'`expert-comptable` sur #914). Pour l'échéance d'un contrat récurrent actif, on peut aussi détacher le contrat de maintenance, puis rattacher un contrat de maintenance actif qui porte le bon site, avant l'avoir total et la nouvelle échéance. Iris refuse d'annuler une facture qui a reçu un règlement non contre-passé ou un avoir partiel, ainsi qu'une facture à 0,00 € (Iris n'émet pas d'avoir à 0,00 €), qui ne bloque toutefois pas la correction du site (lot V-2/R0, qui remplace la fin de C-7 du même avis, comme l'avis le prévoyait) ; ne pas contre-passer un règlement réellement reçu pour la rendre annulable (point 2). Ne pas contourner ces refus en créant une intervention, une suite ou une facture hors affaire pour des travaux déjà facturés : la facture ne se rattacherait plus à la prestation réellement exécutée. Noter le cas (numéro de la facture, lieu réel des travaux) ; pour ces factures, la voie de correction de la facture elle-même reste à décider par Nelson (C-5 de l'avis sur #908, précisé par N-R0-4 de l'avis sur #919). Si le compte rendu a déjà été envoyé au client avec l'ancien site, lui envoyer le compte rendu corrigé : Iris le réimprime avec le site corrigé et ne garde pas le PDF envoyé (N-9 de l'avis sur #908). Corriger le site d'un contrat ne change ni ses visites ni les suites déjà créées : les corriger une à une depuis la liste des interventions. La saisie est aussi refusée pour l'intervention d'une affaire annulée et la visite d'un contrat annulé, qui ne se facturent pas non plus, et pour un client désactivé, à réactiver d'abord.
2. **Lire les signaux du brouillon** (FE-2d-1, QL-1) : un brouillon d'un particulier sans lieu porte un signal dans la liste des factures et dans l'en-tête de la facture, sauf la facture hors affaire, qui porte un rappel (point 3), et l'échéance d'un abonnement sans contrat de maintenance rattaché, qui n'a ni lieu ni signal (point 5) ; avant d'émettre, renseigner le lieu à sa source, ou s'assurer que les travaux ont bien été exécutés à l'adresse du client. Une facture de travaux à un particulier dont le lieu, différent de son adresse, manque ne s'émet pas (C-b de l'avis sur #890). Pour une échéance, renseigner le site du contrat de maintenance rattaché, ou détacher le contrat de maintenance sans site et rattacher celui qui porte le site. Pour une intervention ou un contrat de maintenance sans site, renseigner son site (point 1) avant d'émettre. Une facture déjà émise ne change pas. Une facture d'un particulier émise sans lieu alors que les travaux ont été exécutés ailleurs qu'à l'adresse de son domicile se corrige ainsi : renseigner d'abord le site (point 1) ; annuler la facture (« Annuler la facture »), ce qui émet son avoir total, qui la cite par son numéro et sa date et recopie son lieu vide ; puis créer et émettre une nouvelle facture depuis la même intervention, le même contrat de maintenance ou la même échéance. Avant de l'émettre, vérifier qu'elle reprend les lignes, les quantités, les prix, les taux de TVA, la date de la prestation et la période de la facture annulée : une facture au temps passé ou d'échéance est recalculée à sa création, et une heure, une suite ou un prix changés depuis en changent le montant. Iris refuse d'annuler une facture qui a reçu un règlement non contre-passé ou un avoir partiel, ainsi qu'une facture à 0,00 €. Ne pas contre-passer un règlement réellement reçu pour la rendre annulable : Iris ne le laisserait ressaisir qu'à une date postérieure à la nouvelle facture, ce qui fausserait la date d'encaissement. Pour ces factures, la voie reste à décider par Nelson.
3. **Facture hors affaire** : le brouillon d'un particulier porte un rappel. Tout travail exécuté ailleurs qu'à l'adresse du client se facture depuis l'intervention, le contrat de maintenance ou le chantier qui porte ce lieu, et non hors affaire.
4. **Échéance d'un contrat récurrent** : le lieu est le site du contrat de maintenance rattaché au contrat récurrent, quel que soit le type du contrat récurrent (maintenance ou abonnement). Les visites comprises dans un contrat de maintenance au forfait ou dans un abonnement avec visites passent par ce contrat de maintenance rattaché, créé avec son site, et rattaché avant la première échéance.
5. **Abonnement sans contrat de maintenance rattaché** (option « Rappel et site du contrat » de la carte QL-1, choisie par Nelson le 14-12-2026 : « Abonnement : procédure écrite ») : sa facture ne porte aucun lieu des travaux. Tout travail exécuté chez un particulier ailleurs qu'à son adresse se facture depuis l'intervention, le contrat de maintenance ou le chantier qui porte ce lieu, et non sur l'échéance de l'abonnement.

### 7.2 Vente du matériel au financeur d'une location financée

Ajoutée le 26-12-2026 par le lot K-6d-2. Réserve R-1055-2 de l'avis de l'`expert-comptable` sur [#1055](https://github.com/OrizonLab/iris/pull/1055) ([avis](https://github.com/OrizonLab/iris/pull/1055#issuecomment-8082337893)), devenue R-1059-1 dans son avis sur [#1059](https://github.com/OrizonLab/iris/pull/1059) : tant que le lien d'une facture à sa location et le site de livraison restent facultatifs, la société adopte une procédure écrite. Texte proposé par l'avis sur #1055, repris tel quel, avec la seconde phrase du point 1 ajoutée par l'avis sur #1059 (location clôturée), puis remplacée, et les phrases ajoutées aux points 2, 4 et 6, par l'avis sur [#1066](https://github.com/OrizonLab/iris/pull/1066) ([avis](https://github.com/OrizonLab/iris/pull/1066#issuecomment-8092804099), § 1.3, textes retenus pour la réponse « Refuser la clôture sans adresse »). La phrase ajoutée au point 6 a ensuite été remplacée par la variante du même point donnée par l'avis sur [#1068](https://github.com/OrizonLab/iris/pull/1068) ([avis](https://github.com/OrizonLab/iris/pull/1068#issuecomment-8095047842), § 1.2), parce que la première interdisait d'annuler la facture même quand le site de la location clôturée est exact ; le même avis ajoute une source au point 6 (la citation de BOI-TVA-DECLA-30-20-20-30 § 380, voisine du sujet, est gardée). Texte à relire par Nelson et à faire adopter par la société (il ne fixe aucune valeur commerciale) ; la réserve se lève par cette adoption, puis un nouvel avis.

1. Avant de facturer le matériel au financeur, la location financée est enregistrée dans Iris avec son site de livraison, le site du locataire où le matériel est livré. Iris refuse de clôturer une location financée sans site de livraison ; vérifier le site avant de la clôturer, car une location clôturée ne se modifie plus et un site erroné ne se corrige plus.
2. Chaque facture du matériel au financeur est une facture hors affaire liée à sa location. Une facture ne porte que le matériel d'une seule location. Le lien n'est jamais retiré pour lever un refus d'émission.
3. Quand la livraison a eu lieu à une autre date que celle de la facture, la date de livraison, celle du procès-verbal signé par le locataire, est saisie comme date de la prestation.
4. La catégorie est « Livraison de biens » ; « Livraison de biens et prestation de services » seulement si la facture porte aussi des services qui ne sont pas l'accessoire du matériel. La catégorie n'est jamais changée pour lever un refus d'émission.
5. Aucun loyer d'une location financée n'est facturé par la société : les loyers sont facturés au locataire par le financeur.
6. Une facture émise sans adresse de livraison, ou avec une adresse erronée, est annulée par un avoir total ; le site de la location est renseigné ou corrigé, puis une nouvelle facture est émise. Pour une location clôturée, dont le site ne se renseigne ni ne se corrige plus dans Iris : si son site est le lieu réel de livraison, la facture est annulée par un avoir total, puis une nouvelle facture liée à la location est émise, qui reprend ce site ; sinon, ne pas annuler la facture, car la nouvelle facture reprendrait l'adresse erronée, ou serait refusée faute de site. Noter alors le cas (numéro de la facture, adresse réelle de livraison) ; la voie de correction reste à décider par Nelson.

Sources citées par l'avis : point 3, BOI-TVA-DECLA-30-20-20-10 § 160 ; point 4, BOI-TVA-CHAMP-60-10 § 70 ; point 5, BOI-TVA-DECLA-30-20-20-30 § 350 et 430 ; point 6, même BOI § 380 et, ajoutés par l'avis sur [#1068](https://github.com/OrizonLab/iris/pull/1068#issuecomment-8095047842), BOI-TVA-DECLA-30-20-20-20 § 180, 210 et 220. La seconde phrase du point 2 est confirmée par la réponse de Nelson du 26-12-2026 (11:14:49 UTC) à la question V-1055-1, « Une facture de matériel au financeur couvre-t-elle parfois plusieurs locations ? » : « Non, une facture par location ».

Dans Iris (lot K-6d-2, puis refus de l'émission et de la clôture sans site, #1066 et #1068) :
- le site de livraison se choisit dans le formulaire de la location (écran Contrats récurrents), tant que la location est active ; une location clôturée ne se modifie plus ;
- la location se choisit à la création du brouillon hors affaire ou dans son en-tête (écran Factures) ;
- le rappel de l'adresse de livraison s'affiche dans la liste des factures, dans l'en-tête du brouillon et dans la confirmation de son émission, pour un brouillon hors affaire adressé au financeur d'une location : catégorie « Livraison de biens » ou « Livraison de biens et prestation de services », choisie ou déduite des lignes, ou, sans catégorie choisie, dès qu'une ligne d'article existe ; une catégorie « Prestation de services » choisie l'écarte (texte proposé par l'avis sur #1059) ;
- depuis la réponse de Nelson du 26-12-2026 (11:14:42 UTC) à la carte CE-1055-1, « Bloquer l'émission d'une facture de matériel au financeur si la location n'a pas d'adresse de livraison ? » : « Oui, bloquer dans ce seul cas », Iris refuse d'émettre un brouillon lié à une location sans site de livraison quand sa catégorie, choisie ou déduite des lignes, est « Livraison de biens » ou « Livraison de biens et prestation de services » (réserve R-1059-2 de l'avis sur #1059) ; l'écran Factures affiche ce refus au lieu de la confirmation. Le brouillon d'un financeur sans lien à une location garde un simple rappel ;
- depuis la réponse de Nelson du 26-12-2026 (13:28:01 UTC) à la carte « Location clôturée sans adresse : que faire, puisque l'émission sera bloquée ? » : « Refuser la clôture sans adresse », Iris refuse de clôturer une location financée sans site de livraison (réserve R-1066-1 de l'avis sur #1066) ;
- la fiche de la location liste ses factures au financeur, sous « Factures au financeur (vente du matériel) ».

### 7.3 Location de matériel en propre

Ajoutée le 26-12-2026 par le lot K-6c. Recommandation N-1061-2 de l'avis de l'`expert-comptable` sur [#1061](https://github.com/OrizonLab/iris/pull/1061), qui lève les réserves R-K6-1 et R-K6-2 sans en faire une condition. Texte de l'avis, repris tel quel ; à relire par Nelson et à faire adopter par la société (il ne fixe aucune valeur commerciale). La voie de correction d'une facture émise sans la case (point 2) reste à décider par Nelson.

La société loue elle-même du matériel et facture les loyers comme un abonnement, case « Location de matériel en propre » cochée (lot K-6c). Iris facture alors toutes les lignes du contrat en prestation de services (catégorie « Prestation de services ») et refuse les deux autres catégories. Il ne lit pas le contrat signé : les points suivants relèvent de la société.

1. **Location simple seulement.** Le matériel reste la propriété de la société pendant et après le contrat. Ne se saisissent pas ainsi : une location-vente ou une vente à tempérament (propriété acquise au plus tard au dernier loyer), une vente avec réserve de propriété, une location avec option d'achat ou un crédit-bail. Les deux premières sont des livraisons de biens, taxées à la remise du bien ; les dernières relèvent d'une activité réglementée, à soumettre à un juriste.
2. **Cocher la case avant la première facture** : à la création de l'abonnement, ou à la conversion du devis (la facturation automatique peut créer la facture le jour même). Dès qu'une facture du contrat existe, la case se fige ; tant que cette facture n'est qu'un brouillon, l'abandonner permet de cocher la case. Une facture émise sans la case ne se modifie pas, et la case reste figée même après son avoir total : la correction (avoir, puis facturation des périodes depuis un contrat coché) se décide avec le cabinet, dans la voie que Nelson aura retenue.
3. **Désigner la location et le bien loué** dans chaque ligne : « Location de … », avec la référence ou le numéro de série.
4. **Fixer le taux de TVA de chaque ligne pour la location**, avec le cabinet. Le taux d'une vente ou d'une pose du même bien ne vaut pas, de ce seul fait, pour sa location.
5. **Ne porter sur le contrat que les loyers et les services rendus avec la location** (par exemple la maintenance du matériel loué). Une vente de biens (consommables, pièces, vente du bien usagé en fin de contrat) se facture hors de ce contrat, en « Livraison de biens ». Les loyers ne se facturent jamais par une facture hors affaire.
6. **Dépôt de garantie** : il ne se facture jamais comme un loyer et ne se saisit pas sur le contrat. Il se comptabilise hors d'Iris. Il n'est soumis à la TVA que lorsque survient la cause contractuelle de sa conservation (loyers impayés, remise en état) ; la part qui excède la réalité des risques l'est dès son encaissement.
7. **Résiliation anticipée** : la facturation jusqu'au terme ne s'utilise que si le contrat signé prévoit le paiement des loyers restant dus jusqu'au terme. Ces sommes sont un élément du prix, facturées en prestation de services au taux des loyers ; la facture ne porte ni « indemnité » ni « pénalité ».
8. **Locataire particulier** : les règles des abonnements à un particulier s'appliquent (information avant reconduction, résiliation), par prudence, en attendant la relecture d'un juriste.

Sources citées par l'avis : point 1, BOI-TVA-CHAMP-10-10-40-10 § 80 et 100 ; point 3, BOI-TVA-DECLA-30-20-20-10 § 190 ; point 5, BOI-TVA-CHAMP-10-10-50-30 § 10 ; point 6, BOI-TVA-BASE-10-10-10 § 20 ; point 7, BOI-TVA-BASE-10-10-50 § 260. Le point 2 décrit Iris (lot K-6c) ; le point 4 renvoie à la question QK-02 du cabinet ; le point 8 à V-K6-2.

# IRIS — ERP pour métiers techniques

**Propriété logicielle** : propriété exclusive de Nelson Cabral (OrizonLab), tous droits réservés ([LICENSE](LICENSE))\
**Repo** : https://github.com/OrizonLab/iris
**Déploiement** : une instance Iris dédiée par société cliente, avec sa propre base PostgreSQL

## Configuration d’une instance

La procédure de création d’une instance vierge, les variables PostgreSQL, Microsoft Entra ID, JWT, accès de secours, frontend et tests sont documentées dans [`docs/CONFIGURATION-ENVIRONNEMENT.md`](docs/CONFIGURATION-ENVIRONNEMENT.md). Les modèles versionnés sont [`.env.example`](.env.example) et [`server/.env.example`](server/.env.example) ; les fichiers `.env` réels ne doivent jamais être ajoutés au dépôt.

**Portée du journal des règles comptables.** Les contraintes et triggers SQL vérifient les
transitions et journaux dans les deux sens pour un rôle SQL non propriétaire. Le propriétaire
de la base est **de confiance** : il peut désactiver les triggers, modifier les fonctions et
fabriquer des lignes dans `TransitionRegleComptable`. La configuration actuelle ne démontre
pas une garantie contre des `INSERT` SQL arbitraires faits avec ce rôle propriétaire.
Avant de revendiquer cette garantie face aux écritures directes, déployer l’application avec
un rôle non propriétaire distinct du rôle de migration, lui accorder seulement les droits
nécessaires sur les tables métier (pas d’écriture sur le ledger ni de DDL), et tester les
permissions effectives du rôle déployé. Ne jamais partager le rôle migrateur avec l’API.

## Vision
Iris est un ERP français pour métiers techniques : interventions SAV et travaux, facturation récurrente, abonnements télécom (4G/fibre), financeurs, raccordement bancaire automatique, web app mobile pour techniciens, branding personnalisé (couleurs + logo) et identité légale de la société exploitante. Une installation Iris correspond à une seule société : déploiement à la demande, sans inscription publique ni mutualisation de base de données.

## Modules prévus

> Référence fonctionnelle et UX : [`docs/PRODUCT-VISION-ERP-TECHNIQUE.md`](docs/PRODUCT-VISION-ERP-TECHNIQUE.md). Iris possède son propre référentiel clients, contacts, sites, devis, interventions, contrats et factures ; les intégrations externes ne sont jamais sa source de vérité.

1. **Interventions SAV** — suivi, historique client, rapports signés
2. **Interventions Travaux** — planning, heures, achats, devis, facture
3. **Contrats & Maintenance récurrente** — échéances automatiques ; un contrat facturé au forfait passera par la facturation périodique du lot (k), partiel (NK-02, réponse du 28-11-2026) ; décidés le 28-11-2026 : première période au prorata jusqu'à la fin du mois civil en facturation mensuelle (NK-05), du trimestre, du semestre ou de l'année civils pour les autres périodicités (question 6, « C »), dernière période incomplète et ligne ajoutée ou close en cours de période au prorata des jours (questions 8 et 11, « A »), montant HT de la ligne arrondi au centime (question 9, « A »), règle des montants du 05-12-2026 ([historique](docs/HISTORIQUE-DECISIONS.md#ordre-de-travail-et-règle-des-montants-de-nelson-du-05-12-2026-135113-utc) ; message de Nelson : « L'année ne se compte plus au jour. » ; elle remplace, pour les abonnements, la question 5 bis, « A », du 28-11-2026) : un abonnement a un prix de base mensuel et, à échoir et facturé par trimestre, semestre ou année, une remise pour paiement d'avance (trois taux réglés par la société, vides par défaut) ; le prix de sa période se saisit aussi à la main pour tomber sur un prix rond ; un contrat de maintenance garde un prix par mois ou par an, ses périodes entières valent toutes le même montant et la dernière facture d'une année civile entièrement couverte porte la régularisation de l'arrondi ; une période incomplète est au prorata des jours de cette période ; le renouvellement (NK-12) n'est décidé qu'en partie ([proposition du lot (k)](docs/ABONNEMENTS-LOCATIONS-CIBLE.md)) ; lot **partiel** : registre des contrats récurrents (K-1a-1, #709), lignes de prix (K-1a-2, #712, base du prix « par mois » ou « par an », « par mois » seul pour un abonnement depuis le 05-12-2026, date de fin = dernier jour couvert, inclus), écran du registre pour l'administration et l'assistante technique (K-1a-3, #715) et échéancier de facturation prévisionnel (K-1a-4, #718 : calculé à la lecture, non stocké, hors taxes ; facturation jusqu'à la fin de l'engagement sans reconduction tacite, jusqu'à la fin des lignes sinon ; clôture d'un contrat une fois son dernier jour facturé atteint) et correctif des montants du 05-12-2026 (remises, prix de période saisi, trois chiffres affichés par ligne d'abonnement, régularisation de fin d'année ; options recommandées des questions Q2 à Q4 et Q6 à Q9, retenues par Nelson le 06-12-2026) **implémentés**, non validés pour mise en service, montants de l'échéancier non validés comptablement ; la facture d'une échéance est **implémentée côté serveur** (K-1b-1, #821, 12-12-2026 : aperçu, brouillon, émission, montants copiés de l'échéancier et figés, une facture par période ; lot 4 de l'ordre de travail du 05-12-2026), non validée comptablement (avis de l'`expert-comptable` favorable sous réserves) ni pour mise en service, et ses écrans (K-1b-3, #829, 12-12-2026 : préparation et aperçu depuis l'échéancier, mentions du brouillon, réglage du texte de régularisation, traçabilité) sont **implémentés**, sans calcul de montant à l'écran, non validés comptablement (avis favorable sous réserves, sans réserve nouvelle) ni pour mise en service ; réponses de Nelson du 30-11-2026 aux questions de #719 et sur le module : la date de fin d'une ligne se corrigera avec un motif tant que rien n'est facturé (#724) et le module « Abonnements » sera activable par le super administrateur (#723), tous deux **prévus** ; le rattrapage négatif, qui devait se régler par un avoir, n'existe plus (« Il ne doit plus exister de montant négatif. », 05-12-2026) : une ligne à prix annuel ou un changement de périodicité qui rendrait négative la régularisation est refusé (question Q6, option B, retenue par Nelson le 06-12-2026, « Q6: B » ; une dernière échéance à 0,00 € reste admise, « Q6-N: je suis ta recommandation pour l'admettre »)
4. **Abonnements** (la télécom, avec la 4G, la fibre et les box, n'en est qu'un exemple) — cycle de facturation, suspension, résiliation : lot (k), **partiel** (registre des contrats récurrents, lignes de prix, écran du registre et échéancier de facturation prévisionnel implémentés ; facture d'une échéance implémentée côté serveur par K-1b-1, #821, et à l'écran par K-1b-3, #829 ; facturation automatique, augmentations, résiliation, devis converti en abonnement, location financée et location en propre implémentées par K-2 à K-6, non validées comptablement ni pour mise en service, suspension reportée, voir la [passation](docs/ROADMAP-PASSATION.md)), hors pilote, générique ; rien de propre à la télécom n'est écrit en dur ([proposition](docs/ABONNEMENTS-LOCATIONS-CIBLE.md))
5. **Financeurs** (Grenke et LPB sont des exemples ; aucun financeur n'est écrit en dur, le périmètre de l'API reste à décider) — location financée par un financeur : lot (k), K-6, **partiel** (référentiel des financeurs et location financée implémentés, serveur par K-6a, #1050, et écrans par K-6b, #1053 ; adresse du locataire sur la facture au financeur implémentée, serveur par K-6d-1, #1055, et écrans par K-6d-2, #1059 ; location de matériel en propre, saisie comme un abonnement, implémentée par K-6c, #1061 ; non validées comptablement ; non validés pour mise en service ; API de simulation, K-7, prévue ; [proposition](docs/ABONNEMENTS-LOCATIONS-CIBLE.md), NK-21 et NK-22, [#1049](https://github.com/OrizonLab/iris/issues/1049))
6. **Rapprochement bancaire** — relevés automatiques + rapprochement factures / paiements
7. **Identité client** — logo, couleurs, informations légales (SIRET, adresse, conditions)
8. **Comptes & Droits** — profil technique, commercial, comptable, admin, super-admin ; séparation stricte plateforme/client
9. **Web mobile technicien** — planning, détails intervention, saisie info, signature numérique
10. **Déploiement** — Docker/VPS dédiée par société ; instance et base de données propres

## Règles métier : aucune valeur de société dans le code

Les barèmes de commission, objectifs mensuels et primes sont stockés en base et se règlent
par plan commercial, en versions datées, dans **Administration > Plans commerciaux**, par un
super administrateur (lot (i) de la passation, sous-lots I-1a et I-1b ; commercial du devis, obligatoire pour signer, et périmètre des devis d'un commercial depuis I-1c et #1091 ; dates du calcul depuis I-2a-1 ; calcul en lecture depuis I-2a-2) ; le libellé du barème
réduit se règle dans **Administration > Marges & Commissions**. Ils étaient auparavant écrits
en dur dans `server/index.ts` : changer un taux imposait un redéploiement, et chaque instance
livrée portait les règles de rémunération d'une autre société.

Les anciennes règles générales (barèmes, objectifs et primes de `ParametresRemuneration`) sont
retirées de la base depuis le lot (i) (#1123, migration `20261229080000`) ; ce modèle n'y garde
que le libellé du barème réduit et les réglages des plans commerciaux (fait générateur, jour de
coupure, commercial obligatoire pour signer un devis). Sans plan commercial attribué, un commercial ne touche aucune
commission ni prime (décision du 17-10-2026, #159). Depuis le
sous-lot I-2a-2 (#1096), les commissions se calculent selon les plans (`GET /api/commissions`) :
montants indicatifs tant que le mois n'est pas arrêté. Depuis le sous-lot I-2b (#1102, #1104,
#1106), le super administrateur arrête un mois, ce qui fige un relevé, avec ses régularisations
et les compléments des affaires tardives. Depuis I-3 (#1110, #1112, #1116, #1118, #1120), l'écran
« Commissions » de l'administration, « Mes commissions » du commercial et les statistiques des
commerciaux (CA et marge des affaires du mois de commission, commission due) suivent ce calcul.
Iris ne verse rien en paie : le relevé est un état préparatoire.

De même, aucun email d'administration n'est codé en dur : `SUPERADMIN_EMAILS` est
obligatoire au premier démarrage d'une instance neuve, faute de quoi aucun compte
d'administration n'est créé.

## Périmètre de lecture

Les listes du domaine chantier (chantiers, achats, heures) ne renvoient que ce que le
demandeur a le droit de voir : un conducteur ses chantiers, un responsable les siens et
ceux de toute sa branche hiérarchique (ses collaborateurs directs, puis les leurs), un
commercial ceux qu'il a vendus, un directeur ou un administrateur l'ensemble. Une clé
d'intégration, qui n'a pas de rôle, est cadrée par ses scopes — `chantiers:read` pour le
domaine, `finances:read` pour y ajouter les montants vendus et la marge.

La **rentabilité** d'un chantier (montant vendu global, marge du jour, marge estimée,
alertes `EN_PERTE` et `MARGE_FAIBLE`, facturation de la fiche) est décidée chantier par
chantier. Les administrateurs la voient toujours ; les autres destinataires, actifs par
défaut, se retirent un par un dans **Administration > Marges** pour s'adapter à
l'organisation : le conducteur du chantier, ses responsables hiérarchiques à tous les
niveaux (comptes Responsable), les directeurs. Les assistantes techniques, sur tous les
chantiers et sans la facturation de la fiche, ne la reçoivent que si la société coche leur
case, décochée par défaut. La chaîne hiérarchique se règle compte par
compte dans **Administration > Utilisateurs**. Les budgets par poste (matériel,
main-d'œuvre, heures) restent visibles de tous ceux qui voient le chantier, pour suivre les
dépassements (le technicien ne voit que le budget d'heures, voir ci-dessous) : ils permettent
d'en déduire le vendu, donc la marge du jour.

Le **taux horaire** de chacun et le **coût de main-d'œuvre** sont réservés à l'administration
(décisions de Nelson des 13 et 16-10-2026, #134). Les autres comptes gardent les heures,
jamais un montant horaire : ni taux (intervenants, pointages, journaux des saisies du chantier
et du SAV), ni coût de main-d'œuvre, ni dépenses qui l'incluent (fiche et liste des chantiers,
coûts SAV, statistiques), ni coût horaire de référence de la marge estimée. Les destinataires
de la rentabilité gardent la marge du jour, la marge estimée et les alertes ; le dépassement
de main-d'œuvre leur est signalé sans montant. Une clé d'intégration garde son accès.

Le **technicien** consulte le chantier dont il est chargé, avec son budget d'heures et ses
heures réalisées, sans aucun montant : ni budgets matériel et main-d'œuvre, ni coûts (achats,
main-d'œuvre, totaux), ni taux horaires, ni alertes de dépassement, dans la liste, la fiche,
les journaux d'achats, d'heures et de saisies, le tableau de bord et la liste des
intervenants. Il ne modifie pas l'affaire, n'en réattribue pas le commercial et ne la clôture
pas : le serveur refuse avec un message explicite, et la fiche l'indique. La clôture d'une
affaire revient à l'administration et aux directeurs, sur tout chantier (décision de Nelson du
14-10-2026), à son titulaire s'il n'est ni technicien ni commercial (un conducteur clôture
l'affaire dont il est chargé) et, pour l'affaire d'un technicien, aux comptes Responsable dont
la branche contient le technicien, à tout niveau. Seule l'administration rouvre un chantier
clôturé. Les droits
devis, saisie ou archivage Travaux et l'accès financier ne s'accordent pas à un technicien ;
ceux d'un compte qui devient technicien restent enregistrés, mais sans effet :
l'écran Utilisateurs les signale « Sans effet » et un super administrateur peut les retirer.
Il consulte l'**annuaire des clients** (décision de Nelson), par exemple pour retrouver une
adresse : son type de compte porte `clients:read`, et le menu Clients lui ouvre la liste et la
fiche de chaque client (coordonnées, contacts avec leur téléphone, sites avec leur adresse), en
consultation seule, sans parc d'équipements ni catalogue, donc sans prix. La fiche montre
l'historique des chantiers du client, sans montant (nom, adresse, statut, dates), limité aux
chantiers dont il est chargé (confirmé par Nelson le 14-10-2026) ; l'administration y voit
tous les chantiers non annulés reliés à la fiche. Dans l'annuaire, les clients désactivés lui
sont fermés, en liste comme à l'unité ; une intervention SAV qui lui est affectée montre
encore le client, le site et le contact, même désactivés (choix par défaut, à confirmer : il les garde ; voir la passation).
Il ne voit aucun devis.

Le **conducteur de travaux** lit lui aussi les clients (décision de Nelson du 16-10-2026, #143) :
son type de compte porte `clients:read`, pour choisir par la recherche le client d'une
intervention SAV qu'il crée. Il ne modifie pas l'annuaire et ne voit pas de devis ; l'historique
d'un client ne lui montre que ses chantiers, sans montant. Depuis #145 (décision du 16-10-2026), le
menu Clients lui ouvre l'annuaire, en consultation seule comme pour le technicien ; à la différence de celui-ci, il ouvre encore par son adresse la fiche d'un client désactivé, qui le signale (question ouverte sur les clients désactivés).

Les deux portes (interface et `/api/v1`) exécutent le même handler, pour qu'aucune règle
ne puisse être appliquée d'un seul côté. L'historique des chantiers d'un client
(`GET /api/clients/:id/chantiers`) n'existe que côté interface.

Chaque chantier porte des alertes de suivi calculées par le serveur (`metrics.alertes`) :

- `HEURES_DEPASSEES`, `MAIN_OEUVRE_DEPASSEE`, `MATERIEL_DEPASSE` : le réel dépasse ce qui a
  été vendu ;
- `SANS_SAISIE` : chantier en cours sans achat ni heure depuis le délai réglé dans
  **Administration > Marges** (14 jours par défaut, champ vide = alerte désactivée) ;
- `EN_PERTE` : dépenses réelles supérieures au montant vendu ;
- `MARGE_FAIBLE` : marge **estimée en fin de chantier** négative, ou sous le seuil réglé
  dans **Administration > Marges** (15 % par défaut, champ vide = seuil désactivé).

La marge estimée (`metrics.margeEstimee`, hypothèses dans `metrics.estimation`) compte,
pour chaque poste, le plus élevé du réel déjà dépensé et du coût attendu : heures vendues
au coût horaire moyen réellement appliqué sur le chantier (à défaut celui de la société,
à défaut le budget main-d'œuvre vendu) ; matériel : pour un chantier ouvert depuis un devis
depuis #368, le coût d'achat prévu de ses lignes (fournitures, et main-d'œuvre qui porte un
prix d'achat prévu ; une fourniture sans prix d'achat prévu comptant pour zéro), sinon (chantier ouvert avant) le matériel vendu multiplié par le ratio
achats / matériel vendu observé sur les chantiers terminés (à défaut, au prix de vente). Un
chantier terminé est estimé à son réel. `EN_PERTE`, `MARGE_FAIBLE` et l'estimation suivent
la visibilité de la marge : ils ne sont jamais envoyés à un rôle ou une clé à qui la marge
est masquée. Les dépassements et `SANS_SAISIE` restent visibles de tous ceux qui voient le
chantier, sauf les dépassements pour le technicien. La liste des chantiers et le tableau de bord s'en servent pour mettre les
affaires à surveiller en tête.

## Cycle de vie d'une affaire

Une affaire n'existe que par un devis. La conversion d'un devis accepté crée le chantier
et vaut, par le même geste, validation définitive du devis — il n'y a pas d'autre porte :
`POST /api/chantiers` répond 410, et un chantier ne se supprime plus.

Chaque affaire a son chantier, un seul (décision de Nelson du 14-10-2026) : un devis déjà
converti en chantier, un dossier dont une autre version est déjà convertie, y compris entre deux
conversions simultanées, et une référence d'affaire déjà portée par un autre chantier sont refusés
(409). Depuis le lot 4 suite (décisions de Nelson des 22 et 23-10-2026), une affaire se convertit
au plus deux fois, en deux cibles de types différents parmi chantier, intervention et contrat de
maintenance ; l'annulation du devis annule aussi le contrat, ses visites non réalisées (choix
par défaut, à confirmer) et l'intervention qu'il a créés, avec les suites de celle-ci (lecture
retenue de la décision de Nelson du 27-10-2026, à confirmer). Le chantier s'ouvre depuis l'écran Devis (« Ouvrir le chantier ») ou depuis **Administration >
Chantiers** (« Ouvrir le chantier d'une affaire »). Ce second formulaire part du devis signé,
dont le chantier reprend le client, la référence, le montant et les heures vendus, et fixe en
même temps le responsable, le commercial, les types et la date de début ; ces choix
d'ouverture sont réservés à l'administration. Le chantier se modifie et se réattribue ensuite
depuis sa fiche (bouton « Modifier »), par l'administration ou par son titulaire, par exemple
au départ d'un conducteur.

```text
BROUILLON → ENVOYÉ → ACCEPTÉ ─┬─ valider ───────────────────────→ chantier ouvert
                              └─ en attente d'acompte → acompte constaté → chantier ouvert

ACCEPTÉ ou converti ──[annulation administrateur + motif]──→ ANNULÉ (terminal)
                                                             ↳ chantier archivé, motif conservé
                                                             ↳ contrat annulé, visites non réalisées annulées
                                                             ↳ intervention annulée, avec ses suites
                                                             ↳ créneaux des interventions annulées retirés du planning
```

**Acompte.** Une case sur le devis, cochée d'office sur un nouveau devis, conditionne
l'ouverture du chantier (et d'elle seule : une intervention ou un contrat se créent sans
attendre) à la réception d'un acompte. Le taux par défaut, de 40 % sur une nouvelle
installation, se règle dans **Administration > Marges & Commissions** ; à 0 %, aucun
acompte n'est exigé. Chaque devis **fige le sien à l'émission** : changer la politique de
la société ne réécrit aucun devis déjà émis. Tant que le module paiements n'existe pas, un administrateur
constate la réception à la main (date, montant, référence) ; le rapprochement bancaire
alimentera ces mêmes champs plus tard sans changer la règle.

**Annulation.** C'est le seul retour en arrière possible sur une affaire ouverte par
erreur. Réservée aux administrateurs, elle exige un motif, **archive** le chantier lié au
lieu de le détruire — sa raison doit rester lisible — et elle est **refusée dès qu'une
heure ou un achat y a été saisi** : une affaire commencée se mène à son terme, elle ne
s'efface pas. Depuis le lot 4 suite, elle annule aussi le contrat de maintenance issu du devis
et ses visites non réalisées, ainsi que l'intervention SAV qu'il a créée et, depuis la décision
de Nelson du 27-10-2026 (lecture retenue, à confirmer), les suites de celle-ci ; elle est
également refusée si cette intervention ou l'une de ses suites est en cours ou terminée, si une
visite du contrat est en cours, ou si les suites rattachées au chantier, ou l'intervention du
devis rattachée à lui, portent des coûts non archivés (sort des visites et refus : choix par
défaut, à confirmer, passation section 4) ; chaque
intervention annulée perd son créneau au planning (décision de Nelson du 24-10-2026). Une affaire
archivée sort des listes, des coûts, des marges et des commissions, n'accepte plus aucune
écriture, mais reste consultable avec son motif. L'annulation s'inscrit au journal de la fiche
chantier (auteur, date, statut avant et après, motif).

**Reprise.** On n'annule pas une annulation. La reprise passe par la duplication du devis :
même client, même objet, mêmes lignes, mais un numéro d'affaire neuf et un retour en
brouillon — dupliquer ne contourne pas l'accord du client. Le duplicata garde le lien vers
le devis dont il est issu.

## Dates au jour et à l'heure de la société

Toutes les dates suivent le fuseau de la société qui utilise Iris (Administration > Société),
où que se trouve celui qui consulte ou saisit (décision de Nelson du 14-10-2026, #130) :

- une **date métier** (début et fin d'un chantier, date d'achat, d'heures, de facture…) est
  une date-seule, saisie et affichée en `JJ-MM-AAAA` (#132) et stockée à minuit UTC ; elle se
  lit telle quelle, sans conversion ;
- un **instant** (horodatage d'une signature, d'une écriture de journal, d'une mise à jour)
  s'affiche à la date et à l'heure de la société, la date en `JJ-MM-AAAA` ;
- « aujourd'hui » est le jour de la société : préremplissages, semaine et mois affichés par
  défaut (statistiques, performances, commissions, planning, planning public), jour surligné.
  Tant que son fuseau n'est pas lu, aucune date du jour n'est préremplie ; la période affichée
  par les écrans connectés suit Europe/Paris jusqu'à une lecture réussie du fuseau, puis se
  recale, et une réponse dépassée est ignorée ; les dates de la fiche chantier ne se modifient pas (enregistrer la
  fiche garde alors ses dates), et la création d'une facture est refusée. Le planning public
  n'affiche aucune semaine avant la première réponse du serveur, qui lui donne le jour et le
  fuseau de la société ;
- un chantier ouvert sans date choisie commence le jour civil de la société. Un début
  horodaté plus ancien (conversion antérieure) se lit dans ce fuseau, et enregistrer la fiche
  le fixe à ce même jour ;
- une date-heure ISO reçue par l'API pour une date métier lue par `dateIsoStricte` (chantier,
  heures, achats, interventions, factures, contrats, acompte, équipements, planning) retient la
  date telle qu'elle est écrite, sans tenir compte de l'heure ni du décalage, présent ou non ;
  l'heure et le décalage doivent être valides. Avec un décalage aussi, la date écrite est
  retenue, et non le jour de la société de l'instant (décision de Nelson du 15-10-2026). La date
  de demande curative n'accepte que `JJ-MM-AAAA` (choix par défaut, à confirmer : l'aligner sur les autres dates ; voir la passation) ;
- la semaine de la société commence le lundi.

Toutes les dates s'affichent et se saisissent au même format `JJ-MM-AAAA` (décision de Nelson
du 14-10-2026, #132), jusque dans les libellés de semaine, les en-têtes du planning et les
messages du journal ; aucun sélecteur de date du navigateur ne subsiste.

## Hors périmètre

- **Dépôt et galerie de photos.** La galerie photos de chantier a été retirée : Iris n'a
  pas vocation à héberger des médias, ni sur le suivi de chantier, ni sur les modules à
  venir. Cela supprime du même coup un volume disque à sauvegarder, un service de fichiers
  statiques et une route d'envoi de fichiers à sécuriser.

## Authentification
Microsoft Entra ID uniquement — adaptée par client futur (tenant client). Pas de page d'inscription publique, de connexion locale ni de mot de passe applicatif. L'application SPA utilise MSAL ; le backend vérifie la signature Microsoft (JWKS/RS256), l'issuer et l'audience avant d'appliquer sa liste blanche locale. Chaque utilisateur doit exister dans le tenant Microsoft et, actif, dans Iris (Administration > Utilisateurs). À sa première connexion réussie, son compte, retrouvé par son adresse, est lié aux identifiants Microsoft immuables (`oid` et `tid`) ; il se connecte ensuite par eux, et un changement d'adresse côté Microsoft est journalisé (#264).

L'application n'a plus aucun mot de passe. Deux portes complètent Entra ID sans le
remplacer — voir [`docs/ACCES-SANS-MICROSOFT.md`](docs/ACCES-SANS-MICROSOFT.md) :

- **Accès de secours** (`/secours`) : réservé au super administrateur, pour entrer quand le
  SSO est indisponible ou mal configuré. Jeton dans `server/.env`, session d'une heure,
  tentatives journalisées. Sans lui, une instance dont le SSO tombe est inadministrable.
- **Clés d'intégration** : pour un agent (Hermes) ou un connecteur, avec des scopes
  restreints et une révocation immédiate. Aucun compte Microsoft n'est créé pour un robot.

### Configuration Entra ID à réaliser
- Type d'application : **Single-page application (SPA)**.
- URI de redirection : `https://<domaine-de-l-instance>/auth/callback` (par exemple `https://iris.exemple.test/auth/callback`), et non l'origine seule.
- Renseigner ensuite `AZURE_TENANT_ID` (GUID de l'annuaire) et `AZURE_CLIENT_ID` (GUID de l'application) uniquement dans `server/.env` sur le VPS ; ces valeurs sont publiques par nature pour une SPA. Procédure complète : [`docs/CONFIGURATION-ENVIRONNEMENT.md`](docs/CONFIGURATION-ENVIRONNEMENT.md#microsoft-entra-id-microsoft-365).
- Ne pas créer de secret client pour ce flux SPA. Aucun secret Microsoft ne doit être ajouté au dépôt.

## Stack technique
- Backend : TypeScript / Node
- Frontend : React / Vite
- Base : PostgreSQL 16 (dockerisé)
- Déploiement : Docker Compose sur VPS CommercePro 46.202.129.169
- Réseaux : `iris-network` + `nginx-proxy` (NPM) + `backup-net` (pgBackWeb)

## Propriété
Copyright © 2026 Nelson Cabral (OrizonLab). Tous droits réservés.

Iris est la propriété exclusive de Nelson Cabral (OrizonLab), son unique propriétaire. Aucune utilisation, copie, modification ni distribution du code n'est permise sans son autorisation écrite et préalable : voir la licence propriétaire [LICENSE](LICENSE). Les clients obtiennent un accès à leur instance sans accès au code source. Chaque client dispose de son propre déploiement et de sa propre base de données ; aucune donnée métier n'est partagée entre sociétés.

## Roadmap et état de livraison

**Source de passation à jour : [`docs/ROADMAP-PASSATION.md`](docs/ROADMAP-PASSATION.md)**, qui indique en tête le commit de `main` qu'elle décrit. Le détail des lots livrés, des décisions déjà appliquées et des constats corrigés est dans [`docs/HISTORIQUE-DECISIONS.md`](docs/HISTORIQUE-DECISIONS.md). « Code présent » ne signifie ni conformité validée ni mise en production. L'état de chaque domaine, les questions ouvertes pour Nelson et les choix par défaut, à confirmer, sont détaillés dans la passation.

- [x] Phases 0–4 : identité du projet, accès Entra/secours, configuration d'instance, référentiel clients/sites/contacts, catalogue et parc d'équipements. Le catalogue et le plan comptable démarrent vides. L'écran Utilisateurs est allégé (#124) ; sur une installation neuve, la création des réglages uniques (paramètres, société) ne provoque plus d'erreur lors des premières requêtes simultanées, et une liste d'Administration qui ne se charge pas est signalée sans plantage (#125). Sur téléphone et tablette, le tableau du catalogue défile au lieu d'être rogné (#331). Mains d'œuvre en prix de vente au catalogue, avec leurs quatre prix (hors contrat et sous contrat, à l'heure et au forfait jour) et leurs heures par jour, écrites par l'administration seule et journalisées, et rattachement de chaque intervenant à une main d'œuvre (lot « main d'œuvre au catalogue », décisions de Nelson du 24-10-2026) : implémentés (la valorisation des heures et la marge d'un SAV hors contrat sont implémentées par le lot « marge d'un SAV hors contrat », non validé pour mise en service, phase 7 ; la valorisation sous contrat des heures des visites de contrat et la marge d'un contrat, par le lot « marge d'un contrat de maintenance » (#550), validé comptablement le 16-11-2026, non validé pour mise en service, phase 7 ; le devis au temps passé, qui reprend leurs prix à l'heure, est implémenté, phase 5), validés pour mise en service par Nelson le 24-10-2026, validation comptable des montants comprise, l'activation chez une société suivant les préalables de la passation (section 5) ; paramétrage vide au départ.
- [ ] Phase 5 — **partielle** : devis versionnés, signature, acompte constaté, cycle de vie et conversion en chantier livrés ; conversions en intervention et en contrat implémentées (A7, lot pilote 4, #281), puis deux conversions par affaire et annulation du devis en cascade (lot 4 suite), non validées pour mise en service. Sélection d'un client hors des 200 premiers livrée pour Devis (#114). Lignes reprises du catalogue et copiées figées dans le devis, avec un prix d'achat prévu facultatif réservé à l'administration et, depuis la PR AT-2a du lot « Assistante technique », à l'assistante technique ; devis signé figé en base (lot pilote 2, #161). Devis au temps passé (ligne de main d'œuvre au prix de l'heure d'une main d'œuvre du catalogue, une heure au moins, pas du temps passé réglé par la société, marqueur reporté sur l'intervention) implémenté (#326, tests complétés par #330), validé pour mise en service par Nelson le 26-10-2026 tel que livré par #326, validation comptable des montants comprise, l'activation chez une société suivant les préalables de la passation (section 5) ; la facture au temps passé, lot à part placé après l'intervention de suivi liée, avec un temps minimum facturé réglé par la société, une heure à l'installation, et le pas au-delà de ce minimum, tous deux par multiples de 15 minutes (décisions des 26 et 27-10-2026), est implémentée par ses deux PR, non validées pour mise en service (ci-dessous). Temps minimum facturé réglé par la société, pas de 15, 30, 45 ou 60 minutes, ligne du devis au minimum puis au pas et mention annonçant les deux, les devis antérieurs gardant la règle d'alors : implémentés par la première PR du lot « facture au temps passé » (#348), non validés pour mise en service ; mention confirmée et facture cadrée par Nelson le 28-10-2026 ([historique](docs/HISTORIQUE-DECISIONS.md#décisions-du-28-10-2026-sur-la-facture-au-temps-passé)). La facture au temps passé d'une intervention, qui reprend les heures saisies sur l'intervention et ses suites, une fois au total, est implémentée par la seconde PR du lot (#351), non validée pour mise en service. Heures prévues du devis et du chantier, implémentées (#376 : durée indicative des prestations du catalogue, quantité d'une main d'œuvre à l'heure ou d'une ligne saisie à la main, total des heures prévues affiché à l'écran du devis seulement, heures vendues du chantier à la conversion), et ligne de main d'œuvre au jour ou à la demi-journée, au prix de la fiche, avec deux prix facultatifs de la demi-journée au catalogue, implémentée (#379) : validées comptablement par Nelson le 30-10-2026 (#379 d'avance, telle que cadrée par ses réponses du matin du 30-10-2026, lecture retenue, à confirmer), non validées pour mise en service. Avec le coût matériel prévu (#368), elles forment le lot « budget et heures prévues du chantier ».
- [ ] Suivi Travaux — **livré**, place dans le pilote en question ; commissionnement — **fermé** : sécurité, journaux, achats/heures et fiche chantier déjà présents ; suivi de rentabilité (alertes, marge estimée en fin de chantier) implémenté par #117, et adressé selon la chaîne hiérarchique et au profil Directeur depuis #121 ; marge estimée d'un chantier ouvert depuis un devis à partir du coût d'achat prévu au devis implémentée (#368), validée comptablement par Nelson le 30-10-2026, non validée pour mise en service ; ne pas recréer un écran fictif. Plans commerciaux versionnés par date d'effet et attribués à chaque commercial (proposition de l'issue #15, lot (i)) : **partiels**, plans, versions, attributions et réglages implémentés avec leurs écrans (I-1a, #1081 ; I-1b, #1083), commercial du devis (I-1c, #1087), dates du calcul (I-2a-1, #1089), périmètre des devis d'un commercial (#1091) et calcul des commissions en lecture (I-2a-2, #1096 ; montants indicatifs, sans écran) implémentés, non validés comptablement ni pour mise en service ; arrêté du mois et relevé figé (I-2b, #1102, #1104, #1106), écrans des commissions et statistiques des commerciaux (I-3a à I-3d, #1110, #1112, #1116, #1118, #1120) implémentés, non validés comptablement ni pour mise en service ; état des commissions acquises à une date (I-3c-3, #1125, #1127 ; validé comptablement, avis de l'`expert-comptable` du 29-12-2026) et données des commissions sur contrats (I-4a, #1129) implémentés, non validés pour mise en service ; calcul et arrêté des commissions sur contrats, contrat remplacé et correction motivée de la date de signature (I-4b-1, I-4b-2, #1132 à #1140) implémentés, non validés comptablement ni pour mise en service ; état à une date avec les contrats (I-4b-3, #1143) implémenté (validé comptablement, avis de l'`expert-comptable` du 31-12-2026), non validé pour mise en service ; réévaluer les reliquats des issues #16 et #19 contre le code.
- [ ] Phase 6 — **partielle** : SAV, rapports, planning et suivi chantier présents ; navigation utilisable sur téléphone depuis #118, et, depuis #147, écrans de l'administration (320 à 1024 px) et écrans principaux du conducteur et du technicien (320 et 375 px, hors `/admin`, voir #150) sans contenu coupé, rogné ni débordant, ni titre recouvert, dans leur état initial ; client hors des 200 premiers sélectionnable à la création d'une intervention SAV et d'un contrat de maintenance (#137), et sur la fiche chantier, où le client lié reste affiché même désactivé (#138) et où une réaffectation reprend la raison sociale du nouveau client (#142), s'écrit au journal de la fiche et se refuse tant qu'une intervention SAV y est rattachée (#146) ; une intervention SAV se rattache à un chantier par la fiche client, et non par son libellé (#144) ; la liste Clients annonce sa limite de 200 et retrouve les autres par la recherche (#139) ; comptes rendus en ajout seul et signatures figées en base (#255) ; heures du technicien sur une intervention hors contrat (#257) ; compte rendu et signature dessinée au doigt dans la page, sans fenêtre du navigateur, et clôture exigeant un compte rendu, signé ou accompagné d'un motif (#268) ; « Ma journée » et fiche intervention sur téléphone (#272) ; planning du technicien limité aux affectations dont il est chargé (#275) ; autres parcours terrain à qualifier.
- [ ] Lots décidés par Nelson : technicien sans montants ni alertes de dépassement, en consultation seule sur l'affaire — **implémenté** par #123 ; annuaire des clients pour le technicien, sans montant ni devis — **implémenté** par #127 ; clôture de tout chantier par les directeurs et clients désactivés fermés au technicien dans l'annuaire — **implémentés** par #128 ; ouverture du chantier d'une affaire depuis l'Administration, sans doublon, et réattribution par le titulaire depuis la fiche corrigée — **implémentées** par #129 ; toutes les dates au jour et à l'heure de la société — **implémenté** par #130 ; correctif « socket hang up » (connexions inactives gardées plus longtemps par le serveur, parcours E2E qui attendent leurs alertes) — **implémenté** par #131 ; toutes les dates au format `JJ-MM-AAAA` — **implémenté** par #132 ; journal des paramètres et des droits (Administration > Journal) — **implémenté** par #133 ; taux horaire et coût de main-d'œuvre réservés aux administrateurs — **implémenté** par #134 ; **hors pilote** : plan commercial (plans de commission paramétrables attribués à chaque commercial, décidé le 14-10-2026 et précisé le 16-10-2026, choisi par Nelson le 27-12-2026) : **partiel**, plans, attributions, calcul et relevé des affaires implémentés (#1081 à #1127), données, calcul et arrêté des commissions sur contrats implémentés (#1129 à #1140), non validés comptablement ni pour mise en service, hors l'état des commissions acquises à une date (I-3c-3, #1125, #1127), validé comptablement (avis de l'`expert-comptable` du 29-12-2026) et non validé pour mise en service ; l'état à une date des commissions sur contrats implémenté (I-4b-3, #1143), validé comptablement pour ses seules règles (avis de l'`expert-comptable` du 31-12-2026), non validé pour mise en service ([cadrage](https://github.com/OrizonLab/iris/issues/1080)) ; hors pilote aussi, horaires de la société et astreintes (décidés le 14-10-2026) : **implémentés** par #1070, #1072 et #1076, non validés pour mise en service. Ordre : le pilote d'abord, voir la passation.
- [ ] Phase 7 — **partielle** : contrats cycliques et génération idempotente d'interventions à planifier depuis une action métier ; génération automatique quotidienne des visites implémentée (A9, lot pilote 5, #293), non validée pour mise en service ; remise « à planifier » d'une visite planifiée, son créneau libéré, implémentée (lot « visite à replanifier »), étendue aux interventions curatives, créneau retiré du planning à l'annulation d'une intervention et motif obligatoire pour l'annuler depuis sa fiche, implémentés (lot « remise et annulation », décisions de Nelson du 24-10-2026), non validés pour mise en service ; intervention de suivi liée, implémentée en entier (#335, #339, #341, #343, #344 ; facturation par #351) : « À suivre » et la suite, nouvelle intervention liée à l'intervention initiale, sans montants, implémentés (première PR du lot, décisions de Nelson des 24 et 26-10-2026), non validés pour mise en service ; coûts des suites dans la marge du chantier, marge de l'intervention issue d'un devis et rappel d'informer le client pour la suite d'une intervention hors contrat implémentés (seconde PR, décisions de Nelson du 24-10-2026 et de la nuit du 26 au 27-10-2026), non validés pour mise en service ; refus des coûts d'une suite, et de sa création, sur une affaire clôturée ou annulée, et annulation des suites avec l'intervention issue d'un devis annulé, implémentés (décisions de Nelson du 27-10-2026), non validés pour mise en service ; heures des suites hors des heures réalisées du chantier, implémentées (décision de Nelson du 27-10-2026), non validées pour mise en service ; intervention d'un devis converti en chantier et en intervention rattachée à ce chantier, ses coûts et ceux de ses suites dans sa marge, implémentée (même décision), non validée pour mise en service ; facturation de la suite d'une intervention au temps passé implémentée avec la facture au temps passé de l'intervention initiale (#351, phase 8), non validée pour mise en service ; marge à l'heure d'une intervention SAV hors contrat, sans devis ni chantier, ses suites comprises, au prix de vente à l'heure hors contrat de la main d'œuvre de chaque intervenant figé à la saisie, implémentée (lot « marge d'un SAV hors contrat », décisions de Nelson de la nuit du 26 au 27-10-2026 et du 27-10-2026), non validée pour mise en service ; marge d'un contrat de maintenance, ses heures valorisées au prix à l'heure sous contrat de la main d'œuvre de l'intervenant, figé à la saisie, lue par l'administration sur l'écran des contrats, implémentée (lot « marge d'un contrat de maintenance », #550, décisions de Nelson du 15-11-2026), validée comptablement le 16-11-2026 ([historique](docs/HISTORIQUE-DECISIONS.md#décisions-du-16-11-2026)), non validée pour mise en service ; matériel d'une intervention curative, saisi par l'encadrement et compté à son coût seul, implémenté (lot « matériel d'une intervention curative », #357, décisions de Nelson des 28 et 29-10-2026), validé comptablement par Nelson le 26-11-2026, non validé pour mise en service.
- [ ] Phase 8 — **partielle** : factures, avoirs, PDF, plan comptable paramétrable et export CSV déjà présents ; facture au temps passé d'une intervention et de ses suites implémentée (#351), non validée pour mise en service ; refus de facturer un contrat ou une intervention annulés implémenté (#361), validé comptablement par Nelson le 29-10-2026, non validé pour mise en service ; taux de TVA limités aux taux français, 0 %, 5,5 %, 10 % et 20 %, implémentés (#364), validés comptablement par Nelson le 30-10-2026, non validés pour mise en service. La conformité de facturation électronique est décrite par la proposition [`docs/FACTURATION-ELECTRONIQUE-CIBLE.md`](docs/FACTURATION-ELECTRONIQUE-CIBLE.md) (lot 0, #620, fusionnée comme base de travail ; portée : choix par défaut, à confirmer ; socle légal non vérifié) ; le premier sous-lot du lot FE-1, FE-1a (identité fiscale de la société : SIREN, catégorie, date d'obligation, option pour les débits, adresses de réception, IBAN, BIC, moyen de paiement attendu, contrôles de saisie et signalement non bloquant dans « Prêt à facturer »), est implémenté (#793), non validé pour mise en service ; FE-1b (préfixes et numérotation des factures et des avoirs) est implémenté (#798), non validé pour mise en service ; FE-1c (identité fiscale des clients et des sites : type de client à six valeurs, SIREN, SIRET, TVA, adresse électronique de facturation, code pays des sites, signalement non bloquant dans « Prêt à facturer ») est implémenté (#799), non validé pour mise en service ; FE-1 est ainsi implémenté hors le régime de TVA de la société, prévu (question Q2 sans réponse) ; *suite, 16-12-2026 : le régime de TVA de la société est implémenté (lot « Régime de TVA de la société », réponse de Nelson du 13-12-2026 à FE-1 Q2, « A »), non validé pour mise en service* ; la première partie de FE-2, FE-2a-1 (pays de la société et des sites tenus en codes, refus d'un changement du pays du site de facturation par une clé d'intégration), est implémentée (#810), non validée pour mise en service ; FE-2a-2 (copies figées, à l'émission, des identités de l'émetteur et du client, de l'option pour les débits et du bloc paiement d'une facture ; un avoir recopie les copies du client et l'option de sa facture d'origine, sans bloc paiement) est implémentée (#837), non validée comptablement ni pour mise en service ; FE-2b-1 (unité et cas de TVA à 0 % des lignes de facture, côté serveur : réglages des cas et des codes d'unité, copies à l'émission, avoirs, mention imprimée du cas) est implémenté (#859), non validé comptablement ni pour mise en service, sans changement de montant ; FE-2b-2 (écrans « TVA à 0 % et unités » et « Lignes et TVA ») est implémenté (#864), non validé comptablement ni pour mise en service, sans changement de montant ; FE-2c-1 (en-tête de la facture : période, date de la prestation, référence du bon de commande, catégorie d'opération et lieu des travaux, sans leurs écrans ; indemnité forfaitaire des mentions légales) est implémenté (#868), non validé comptablement ni pour mise en service, sans changement de montant ; FE-2c-1b (#876), FE-2c-2 (#878), le correctif FE-2b Q2 A (#880), FE-2d-1 (#884), FE-2d-2 (#888, identité : SIREN selon le type de client, un préfixe par année, IBAN, BIC et TVA, signal du type et du pays) et le lot QL-1 (#890, lieu des travaux hors affaire et en échéance) sont implémentés, non validés comptablement ni pour mise en service ; FE-2 est ainsi partiel, FE-2d-3 et le lot « PDF des factures et des avoirs » restant prévus (*suite, 21-12-2026 : FE-2d-3a (#894), FE-2d-3b (#896) et FE-2d-3c (#899), le lot « PDF des factures et des avoirs » (#904) et RI-3 (#906) sont implémentés, non validés comptablement ni pour mise en service ; état à jour : [passation](docs/ROADMAP-PASSATION.md#1-état-actuel-par-domaine), ligne « Facturation et comptabilité »*) ; les autres lots, dont l'adaptateur de plateforme, sont prévus, et rien n'en est validé. Le journal des paramètres et des droits garde dix ans les entrées qui tracent un référentiel de facturation (non-conformité NC-2 de l'avis de l'agent `expert-comptable`, #809 ; implémenté par #811, non validé pour mise en service), comptés depuis le 31-12 de l'année de l'entrée ou, si elle est plus tardive, depuis la clôture de l'exercice qui la contient, et sans suppression tant que cet exercice n'est pas connu (E6 (2), implémenté par #942, non validé pour mise en service ; puis option (d) de l'erratum E-1 de l'avis du 17-12-2026 sur #942, réponse de Nelson du 17-12-2026 « Oui, la date la plus tardive », implémentée par #946, non validée pour mise en service) ; les non-conformités NC-1 et NC-3 restent ouvertes et bloquent la mise en service (la part « lieu » de NC-3 est levée sous la condition de fait F-3a, adoption par la société de la procédure écrite avant la mise en service ; avis de l'agent `expert-comptable` sur #890), ainsi que les réserves RI-1 et RI-2 de l'avis sur #888 (numéro de TVA du client sur une facture intracommunautaire ; SIREN du client et catégorie d'opération non imprimés). Les critères de choix d'une plateforme agréée et la liste de contrôle du déploiement sont dans [`docs/FACTURATION-ELECTRONIQUE-CONNEXION-PA.md`](docs/FACTURATION-ELECTRONIQUE-CONNEXION-PA.md) et [`docs/FACTURATION-ELECTRONIQUE-DEPLOIEMENT.md`](docs/FACTURATION-ELECTRONIQUE-DEPLOIEMENT.md) (#624, première version ; la connexion pas à pas et la liste de contrôle complète restent prévues). Avoirs et règlements, tous **implémentés** et non validés pour mise en service ; ceux qui touchent des montants ne sont pas validés comptablement (leur fusion ne vaut pas validation comptable) : avoirs de l'assistante technique et repère « déjà facturée » (AT-4, #520, 09-11-2026 ; aucun calcul ne change) ; statut d'une facture couverte par des avoirs, « réglée » ou « partiellement réglée » (#524, 10-11-2026) ; pas d'avoir à 0,00 € (#530, 10-11-2026) ; détail des avoirs comme règlements, à l'écran et sur le PDF (#534, 10-11-2026) ; facture émise à 0,00 € qui ne bloque plus la facture au temps passé (#568, 16-11-2026) ; cumuls et plafonds de l'avoir partiel en décimal exact (#573, 17-11-2026). Facturation électronique, lot FE-3 (choisi par Nelson le 31-12-2026, #1146) : fichier CII D22B au profil EN 16931 des pièces émises du circuit « B2B France », validé en CI par les validateurs officiels (FE-3a, #1147), et Factur-X PDF/A-3b portant ce fichier, validé par veraPDF (FE-3b, #1149), et service de validation officiel `efacture-validateur` (image figée, réseau interne, jugeant comme la CI ; FE-3c-1, #1152), appel de ce service à l'émission, avec refus avant le numéro et émission B2B suspendue si le service ne répond pas (FE-3c-2, #1155), refus avant le numéro des signes que le Factur-X imprimerait « ? » (FE-3c-3, #1157) et échéance d'un avoir imprimée au Factur-X (R-1149-2, #1159), **implémentés**, non validés comptablement (avis de l'`expert-comptable` favorables sous réserves) ni pour mise en service ; UBL (FE-3d) reporté, prévu ; ni connexion ni transmission à une plateforme agréée (FE-4, FE-5). Requalifier les anciennes issues #31, #33 et #35 avant de coder leur reliquat.
- [ ] Phase 9 — **future comme chaîne automatisée** : paiements, abonnements télécom, financeurs, banque et rapprochement ; les règlements sont saisis à la main et affectés aux factures (lot pilote 1, P1a : reste dû, statut « réglée » déduit, contre-passation), sans banque ni rapprochement.
- [ ] Phase 10 — **partielle** : la connexion Entra existe ; l'envoi des documents par Microsoft Graph est **implémenté**, par l'API (lot 6b-1b, #410) et par l'écran (lot 6b-2, #419), non validé pour mise en service : les permissions `Mail.Send` et `User.Read` restent à ajouter à l'inscription Entra, puis à éprouver par une recette sur le locataire de Nelson ; le reste d'Outlook/Graph (lecture des boîtes, calendrier, synchronisation, modèles d'e-mails) et la personnalisation documentaire restante sont à réaliser ou qualifier ; le SSO Entra seul n'est pas un connecteur Outlook. Depuis le dialogue d'envoi, devis, factures et avoirs émis (lot 6a-3), comptes rendus d'intervention et contrats de maintenance (lot 6a-4d, #395) et rapports de chantier remis au client (lot 6a-4e, #401) s'envoient par Microsoft 365 quand le serveur le propose, et toujours par la messagerie de l'utilisateur (lien mailto), sans qu'Iris envoie alors le courriel. Envoi par Microsoft 365 (lot 6b) : implémenté en entier, en trois PR, 6b-1a, production commune des PDF (#405), 6b-1b, envoi côté serveur (#410), et 6b-2, écran (#419), non validées pour mise en service ; le super administrateur seul règle le mode d'envoi (`Parametres.modeEnvoi`, « Microsoft 365 » ou « Messagerie seule ») à l'écran, dans l'onglet Modules (choix par défaut, à confirmer).
- [ ] Phase 11 — **partielle** : paramètres Entra et secours d'instance existants ; installation guidée et secours plateforme distinct non démontrés.
- [ ] Phase 12 — **préparée, non validée** : Compose, migrations et CI existent ; recette, isolation SQL, sauvegarde/restauration, validations client et décision de mise en service restent requises.

**Validation comptable du 28-10-2026.** Nelson a validé comptablement les montants de sept PR des phases 5, 7 et 8 : l'intervention de suivi liée et ses compléments (#339, #341, #343, #344), la facture au temps passé (#348, #351) et la marge d'un SAV hors contrat (#354) ([historique](docs/HISTORIQUE-DECISIONS.md#validation-comptable-du-28-10-2026)). Ces lots restent non validés pour mise en service. Cette validation ne couvre pas le matériel que #357 ajoute depuis à la marge d'un SAV hors contrat.

**Validation comptable du 30-10-2026.** Nelson a validé comptablement les montants de quatre PR des phases 5 et 8 et du suivi Travaux : la TVA française (#364), le coût matériel prévu du chantier (#368), les heures prévues du devis et du chantier (#376, avant sa fusion) et la ligne de main d'œuvre au jour ou à la demi-journée (#379, d'avance, telle que cadrée par ses réponses du matin, lecture retenue, à confirmer) ([historique](docs/HISTORIQUE-DECISIONS.md#validation-comptable-du-30-10-2026)). Ces lots restent non validés pour mise en service.

**Validation comptable du 26-11-2026.** Nelson a donné la validation comptable de tout ce qui l'attendait : « Tu as la validation comptable sur tout ce qui est en attente ». La liste des lots et des lectures couverts est dans l'[historique](docs/HISTORIQUE-DECISIONS.md#validation-comptable-du-26-11-2026). Aucun n'est validé pour mise en service : seul Nelson décide de la mise en production.

**Prochains découpages : le pilote (décisions de Nelson des 16 et 21-10-2026).** Option 1, SAV et maintenance. Décidés pour le premier jour : règlements, catalogue dans les devis, parcours technicien sur téléphone (tous trois implémentés, non validés pour mise en service). À livrer avant le premier jour (décision de Nelson du 21-10-2026) : conversion des devis en intervention et en contrat (#281) et génération automatique des visites (#293), implémentées, non validées pour mise en service ; envoi des documents (Microsoft 365 par défaut ; repli « du style mailto » décidé le 22-10-2026), implémenté en entier, non validé pour mise en service : le modèle PDF commun et l'identité de l'émetteur figée sur les factures et les avoirs (6a-1, #300), puis le PDF du devis, avec les copies prises à sa signature (6a-2, #301), l'identité minimale du client exigée pour signer un devis et émettre une facture, avec, depuis FE-1c (#799), le type de client à six valeurs, qui remplace la case « pas de SIRET » du particulier (6a-2 bis), l'envoi d'un devis, d'une facture ou d'un avoir émis par la messagerie de l'utilisateur, PDF joint à la main, avec le journal des envois en ajout seul (6a-3), et, pour le compte rendu d'intervention et le contrat de maintenance, leur PDF (6a-4a, #382 ; 6a-4b, #383) et leur envoi par la messagerie (6a-4d, #395), ainsi que le rapport de chantier remis au client, produit par le serveur, sans montant ni heures (6a-4c, #397), et son envoi par la messagerie (6a-4e, #401), sont implémentés, non validés pour mise en service : 6a-4 est implémenté ; 6b (Microsoft 365) l'est aussi, en trois PR, 6b-1a, production commune des PDF (#405), 6b-1b, envoi par Microsoft 365 côté serveur (#410), et 6b-2, écran (#419), non validées pour mise en service. Le lot 6 est donc implémenté en entier ; avant toute mise en service, il reste à ajouter `Mail.Send` et `User.Read` à l'inscription Entra et à faire une recette sur le locataire de Nelson. Hors pilote : banque, abonnements et locations, financeurs, télécom, plan commercial, astreintes. Détail dans la [passation](docs/ROADMAP-PASSATION.md#2-pilote) ; une CI verte seule n'autorise ni fusion ni production.

## Tests

```bash
cd server && npm test
```

Les tests appellent le code : fonctions de validation exécutées directement, requêtes HTTP
réelles sur l'application montée en mémoire. Les tests HTTP ont besoin d'une base jetable
via `TEST_DATABASE_URL` et s'annoncent ignorés sans elle — voir
[`server/tests/README.md`](server/tests/README.md).

Un test qui relit le code source en texte n'en est pas un : il reste vert sur une branche
qui ne compile même pas. Cette règle est la seule qui compte ici, avec une exception documentée
dans [`server/tests/README.md`](server/tests/README.md) : `environnement.test.mjs` relève dans le
texte les variables d'environnement lues, pour vérifier qu'elles sont documentées (consigne de
Nelson du 20-10-2026 ; l'exception est un choix par défaut, à confirmer) ; il ne prouve aucun
comportement.

Parcours navigateur (Playwright, base PostgreSQL jetable) :

```bash
cd client && E2E_DATABASE_URL=postgresql://…/iris_e2e npm run test:e2e:local
```

Cette commande recompile le backend et migre la base avant chaque exécution ; sans elle, Playwright
peut tester un ancien `server/dist`. Détails dans
[`docs/CONFIGURATION-ENVIRONNEMENT.md`](docs/CONFIGURATION-ENVIRONNEMENT.md#tests-et-ci).

## Audit de clôture des liens hérités

Contrôlé le 04/09/2026 sur la branche dédiée `chore/phase-1-anti-amalgame-final` :

- [x] Recherche complète des anciennes identités techniques (nom de dépôt, services et conteneurs Docker, base PostgreSQL, variables d'environnement, URL de connexion et comptes de démonstration) : aucune occurrence active.
- [x] `docker-compose.yml`, `.env.example` et `server/.env.example` : services, base et utilisateur PostgreSQL nommés `iris`.
- [x] `server/prisma/schema.prisma` et migrations : aucune liaison technique active à une ancienne instance.
- [x] `package.json` : aucune identité d'ancien produit exposée.
- [x] `.agents/` : aucune instruction utile au projet Iris ne renvoie vers une ancienne application.
- [x] `brand/` : retiré le 14-11-2026 par Nelson. Ce dossier portait la charte graphique d'autres marques, déposée par erreur ; ce n'était pas celle d'Iris. L'identité de chaque société cliente reste configurable par instance (lot P0).
- [ ] Charte graphique propre à Iris : à définir (décision de Nelson du 14-11-2026, [historique](docs/HISTORIQUE-DECISIONS.md#décisions-du-14-11-2026-sur-la-propriété-le-dépôt-et-la-charte-graphique)).
- [x] Documentation courante nettoyée des comparaisons et libellés historiques.

Les occurrences restantes du mot français « marge » sont intentionnelles : elles désignent la marge commerciale, les commissions et les règles métier d'Iris.

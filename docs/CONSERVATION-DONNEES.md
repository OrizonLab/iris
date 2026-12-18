# Durées de conservation des données d'Iris

**Statut (18-12-2026)** : durées **écrites** ; suppressions **prévues** (lots B et C, plus bas), aucune n'est implémentée hors du journal des paramètres et des droits ; rien n'est **validé pour mise en service**. Aucun montant.

Cette page donne, pour chaque catégorie de données personnelles ou de preuve qu'Iris garde, sa durée de conservation, son point de départ et son fondement. Elle sert au registre des traitements de la société (RGPD art. 30, 1, f) et à l'information des personnes (art. 13, 2, a), qui exigent que les durées soient fixées **avant la mise en service**, même si les suppressions arrivent plus tard.

## Origine

- Réponse de Nelson du 13-12-2026, mot pour mot : « conservation legal par defaut » ([historique](HISTORIQUE-DECISIONS.md#réponses-de-nelson-du-13-12-2026-questions-groupées) ; lecture retenue : la durée de conservation de la signature dessinée et des données personnelles du journal prend par défaut la durée légale et reste paramétrable ; les valeurs ne sont pas inventées).
- Choix de Nelson du 18-12-2026 (15:11:10 UTC), sur la carte « Quel lot hors pilote dois-je commencer après les couleurs ? » : « Durées de conservation légales ».
- Avis de l'`expert-comptable` du 18-12-2026, rendu avant tout code : [#953](https://github.com/OrizonLab/iris/issues/953) (**favorable sous réserves** R-C1 à R-C6 ; aucun point non conforme). Toutes les durées et sources ci-dessous en viennent. L'agent n'est pas un expert-comptable inscrit à l'Ordre ; la part RGPD relève d'un juriste ou du délégué à la protection des données de la société.
- Questions QN-C1 à QN-C7 posées à Nelson le 18-12-2026 (section 6 de l'avis) : **sans réponse à ce jour**. Les choix ci-dessous suivent les options recommandées par l'avis, marquées « recommandation, en attente de Nelson ».

## Règles communes

- **Règle (d)** (réponse de Nelson du 17-12-2026, « Oui, la date la plus tardive », [#946](https://github.com/OrizonLab/iris/pull/946)) : dix ans comptés depuis la plus tardive de deux dates, le 31-12 de l'année civile de la date de départ et la clôture de l'exercice qui la contient, au fuseau de la société ; aucune suppression tant que cet exercice n'est pas connu. Elle est codée par la fonction SQL `conservation_dix_ans_echue` (migration `20261217200000`).
- **Plancher légal de dix ans** pour les pièces justificatives et les éléments de la piste d'audit fiable : LPF art. L102 B dans la rédaction de l'art. 36 de la loi n° 2026-534 du 25-06-2026 (dix ans, pour les documents dont le délai expire après le 01-01-2027) et C. com. art. L123-22 (lus sur des sources officielles secondaires ; texte consolidé non relu sur Légifrance, qui oppose un défi anti-robot) ; BOI-CF-COM-10-10-30 § 20 (lu ; il dit encore « au moins six ans », car antérieur à la loi). La lecture « au moins six ans, dix ans » de QC3 A est **confirmée** par l'avis.
- **Règle légale ou paramètre** (règle permanente 1 de `CLAUDE.md`) : le plancher de dix ans, son point de départ et la liste des données liées à la comptabilité restent dans le code ; la durée des données sans lien comptable et une durée supplémentaire pour les comptes rendus signés sont des paramètres de la société, journalisés, jamais sous le plancher.
- **Une donnée liée à la comptabilité** est une donnée qui concourt, directement ou indirectement, aux résultats comptables ou fiscaux (BOI-BIC-DECLA-30-10-20-40 § 210 à 240, lu). Pour les autres, aucun texte ne fixe de durée : la finalité la fixe (RGPD art. 5, 1, e).

## Tableau des durées

| Donnée (table) | Durée | Point de départ | Nature | Fondement (avis, sections 2 et 3) | Aujourd'hui dans Iris | Lot |
|---|---|---|---|---|---|---|
| Compte rendu d'intervention signé : tracé dessiné, nom du signataire, empreinte, compte qui enregistre (`InterventionSignature`), texte et auteur (`InterventionRapport`), entrées `INTERVENTION_RAPPORT` et `INTERVENTION_SIGNATURE` du journal des chantiers ; gardés ensemble | Dix ans, plus une durée supplémentaire réglée par la société (0 à l'installation) | Règle (d) appliquée à la plus tardive de la signature et de chaque facture ou avoir émis rattaché à l'intervention (QN-C1 A, recommandation, en attente de Nelson) ; à l'échéance, suppression d'un bloc (QN-C2 A, idem) | Plancher : règle légale ; durée supplémentaire : paramètre (QN-C3 A, idem) | Piste d'audit fiable, comme un bon de livraison (BOI-TVA-DECLA-30-20-30-20 § 130 et 170 ; BOI-BIC-DECLA-30-10-20-40 § 490 ; lus) ; L102 B, L123-22 (non relus sur Légifrance) | Sans limite (ni modification ni suppression) | C |
| Journal des factures (`JournalFacture`), du plan comptable (`JournalCompteComptable`) et des règles comptables (`JournalRegleComptable`) | Dix ans | Règle (d) depuis l'entrée | Règle légale | BOI-BIC-DECLA-30-10-20-40 § 220 (lu) | Sans limite | B |
| Envois de documents (`EnvoiDocument`) : facture, avoir, devis, contrat de maintenance | Dix ans | Règle (d) depuis l'envoi | Règle légale | BOI-TVA-DECLA-30-20-30-20 § 70 et 120 (lu) | Sans limite | B |
| Envois d'un compte rendu ou d'un rapport de chantier (`EnvoiDocument`) | Celle du compte rendu signé | Celui du compte rendu signé | Règle légale | Suit le compte rendu | Sans limite | C |
| Journal des chantiers (`JournalSaisieChantier`), cibles `HEURE`, `ACHAT`, `CONTRAT`, `CONTRAT_RECURRENT`, `CHANTIER`, `DEVIS` | Dix ans | Règle (d) depuis l'entrée | Règle légale (liste des cibles dans le code, QN-C5 A, recommandation, en attente de Nelson) | BOI-BIC-DECLA-30-10-20-40 § 230 et 490 ; BOI-TVA-DECLA-30-20-30-20 § 70 (lus) | Sans limite | B |
| Même journal, cible `INTERVENTION` | Dix ans si une facture ou un avoir émis porte l'intervention ; sinon, durée des données sans lien comptable | Règle (d) depuis l'entrée, ou 31-12 de l'année de l'entrée | Règle légale, ou paramètre | Lien comptable seulement par une pièce émise | Sans limite | B |
| Même journal, cible `CLIENT` (désactivation, réactivation) ; passages de la génération des visites (`ExecutionGenerationVisites`) | **Cinq ans** par défaut (QN-C4 A, recommandation, en attente de Nelson ; options licites : 1 an ou 3 ans) | 31-12 de l'année de l'entrée | Paramètre de la société, journalisé ; valeur à faire valider par un juriste (R-C3) | Aucune durée légale ; cinq ans : contrats et correspondance commerciale (F10029, qui renvoie à C. com. L110-4 et C. civ. 2224, non relus) ; un et trois ans : CNIL (journalisation, contrôle interne ; lu) | Sans limite | B |
| Journal des paramètres et des droits (`JournalAdministration`), types `SOCIETE`, `PARAMETRES`, `MAIN_OEUVRE`, `CONSERVATION_JOURNAL` | Dix ans | Règle (d) depuis l'entrée | Règle légale | QC3 A ; #811, #942, #946 | **Implémenté** (purge au démarrage et à la consultation) | — |
| Même journal, autres types (comptes, droits, `INTERVENANT`, `REMUNERATION`, `PRIME_COMMERCIAL`, etc.) | 1 à 90 jours, 90 par défaut | Date de l'entrée | Paramètre (décision du 14-10-2026) | `INTERVENANT`, `REMUNERATION`, `PRIME_COMMERCIAL` : dix ans si la société valorise ses travaux en cours à partir des coûts d'Iris ou verse des commissions depuis Iris (R-C6, QN-C6, en attente de Nelson) ; 90 jours est sous la fourchette de six mois à un an de la CNIL pour la traçabilité (point 12 de l'avis, à faire valider) | **Implémenté** | Selon QN-C6 |
| Signature d'un devis (`DevisSignature` : nom saisi, empreinte, copies d'identité ; aucun tracé) | Dix ans (à vérifier) | Règle (d) ; pour le devis d'un particulier conclu par voie électronique, dix ans depuis l'exécution (C. consom. L213-1, D213-2, non relus) | Règle légale, qualification à confirmer par un juriste (R-C2) | BOI-TVA-DECLA-30-20-30-20 § 70 (lu) ; F10029 | Sans limite | À cadrer avec le lot C |

## Ce que la société fait valider avant la mise en service

Hors de la compétence comptable de l'avis ; à soumettre à un juriste ou au délégué à la protection des données de la société :

- **R-C2** : le compte rendu signé sert-il aussi de procès-verbal de réception de travaux (C. civ. art. 1792-6) ? Le devis signé d'un particulier est-il un contrat conclu par voie électronique (C. consom. L213-1) ? Si le compte rendu sert de preuve pour la garantie décennale (dix ans après la réception, qu'Iris ne date pas), la durée supplémentaire peut se justifier.
- **R-C3** : la durée des données sans lien comptable (cinq ans par défaut, recommandation en attente de Nelson).
- **R-C4** : la conservation pendant dix ans du nom et de l'identifiant des salariés dans les entrées liées à la comptabilité, et des comptes que les clés `RESTRICT` retiennent aussi longtemps (donnée N-5 de l'avis sur #946 : `auteurNom` et `auteurId` gardés dix ans depuis la plus tardive du 31-12 de l'année de l'entrée et de la clôture de l'exercice ; sans limite tant que l'exercice est inconnu) ; information des salariés (art. 13) et, s'il le juge utile, droit du travail.
- **R-C5** : le tracé dessiné, statique et sans horodatage ni pression, est-il une donnée biométrique (RGPD art. 4, 14) ? L'avis lit que non, sans le qualifier.
- **Point 12** : 90 jours pour les entrées des comptes et des droits, sous la fourchette de six mois à un an recommandée par la CNIL.
- **Point 15** : obligations de conservation propres aux métiers de la société (entretien des chaudières, équipements à fluides frigorigènes, etc.) : non recherchées.
- **Exercice inconnu** : tant que la société ne saisit pas ses exercices comptables, aucune donnée liée à la comptabilité n'est supprimée (prudence comptable ; conservation sans fin du point de vue du RGPD). La condition de fait F-EX de la passation (section 5) en limite la portée.

## Lots qui appliqueront ces durées (prévus)

Découpage de l'avis (section 7), à cadrer chacun dans sa PR, avec l'avis de l'`expert-comptable` sur sa SHA ; aucune reprise de données (règle 4) :

- **Lot B** (C-1 et C-2) : fonction commune qui généralise la règle (d) à plusieurs dates ; classement des cibles du journal dans le code ; déclencheurs d'ajout seul qui n'admettent que la suppression échue ; purge au démarrage et chaque jour ; paramètre des données sans lien comptable.
- **Lot C** (C-3 et C-4) : purge d'un bloc des comptes rendus signés et de leurs entrées, durée supplémentaire, gel en cas de litige (RGPD art. 17, 3, e) ; écran « Conservation » dans l'administration (durées, planchers en lecture, sources, paramètres).
- **Calendrier** (QN-C7 A, recommandation, en attente de Nelson) : avec l'option la plus courte (un an), rien n'est supprimable avant le 1er janvier de la deuxième année qui suit la mise en service (par exemple le 01-01-2029 pour une mise en service en 2027) : les lots B et C doivent être fusionnés avant cette date.

## Sources

Adresses, versions et lecture de chaque source : avis de l'`expert-comptable`, section 8 ([#953](https://github.com/OrizonLab/iris/issues/953)). Textes non relus sur le site officiel (Légifrance) : LPF L102 B (version du 01-01-2027) et L13 ; C. com. L123-22 et L110-4 ; C. civ. 1366, 1367, 1792 à 1792-6 et 2224 ; C. consom. L213-1, D213-1, D213-2 et L218-2 ; délibération CNIL n° 2021-122. Leur relecture humaine s'ajoute à celle déjà inscrite en section 5 de la [passation](ROADMAP-PASSATION.md).

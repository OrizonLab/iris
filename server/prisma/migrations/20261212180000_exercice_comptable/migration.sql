-- Lot « Date de clôture de l'exercice » (décision de Nelson du 12-12-2026 en réponse à K-1b Q9 : un paramètre de la société, et
-- non une valeur écrite en dur ; tant qu'il n'est pas renseigné, Iris ne suppose aucune date). Avis de l'expert-comptable du
-- 12-12-2026 (RC-2) : des dates complètes, une règle pour la fin février, des exercices contigus et une clôture passée figée
-- (« La réouverture d'un exercice clôturé à des fins de modification ou de suppression des écritures comptables est interdite »,
-- BOI-BIC-DECLA-30-10-20-40 § 140).
--
-- Une ligne = un exercice saisi ; les exercices suivants se déduisent de la dernière ligne (src/domaines/administration/exercices.ts).
-- La contiguïté et le figement d'une clôture passée sont contrôlés par l'API sous le verrou de CompanySettings ; la base garde les
-- règles d'intégrité de chaque ligne et l'absence de chevauchement. Règle 4 de la méthode : la table naît vide, aucune reprise.
-- Aucune variable d'environnement.
CREATE TABLE "ExerciceComptable" (
    "id" TEXT NOT NULL,
    "debut" DATE NOT NULL,
    "cloture" DATE NOT NULL,
    "finFevrier" BOOLEAN,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExerciceComptable_pkey" PRIMARY KEY ("id")
);

-- La clôture suit le début ; 24 mois et un jour au plus : borne technique de sûreté contre une faute de frappe, et non règle légale
-- (aucune durée maximale légale relue : avis du 12-12-2026, E-P1).
ALTER TABLE "ExerciceComptable" ADD CONSTRAINT "ExerciceComptable_dates_check"
    CHECK ("cloture" > "debut" AND "cloture" <= ("debut" + interval '24 months')::date);

-- Règle de février : renseignée pour une clôture au 28-02 ou au 29-02 seulement ; vraie (dernier jour) pour un 29-02 ; fausse
-- (28 février) pour un 28-02 d'une année bissextile, qui n'est pas le dernier jour de février.
ALTER TABLE "ExerciceComptable" ADD CONSTRAINT "ExerciceComptable_finFevrier_check"
    CHECK (
        ("finFevrier" IS NOT NULL) = (extract(month FROM "cloture") = 2 AND extract(day FROM "cloture") IN (28, 29))
        AND NOT (extract(month FROM "cloture") = 2 AND extract(day FROM "cloture") = 29 AND "finFevrier" IS NOT TRUE)
        AND NOT (COALESCE("finFevrier", false) AND extract(day FROM "cloture") = 28 AND extract(day FROM ("cloture" + 1)) = 29)
    );

-- Deux exercices ne se chevauchent jamais, même par deux écritures simultanées (code 23P01 ; sans extension : le type daterange
-- a sa classe d'opérateurs GiST).
ALTER TABLE "ExerciceComptable" ADD CONSTRAINT "ExerciceComptable_sans_chevauchement"
    EXCLUDE USING gist (daterange("debut", "cloture", '[]') WITH &&);

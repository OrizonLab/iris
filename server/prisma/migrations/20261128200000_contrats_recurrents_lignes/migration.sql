-- Lot (k), sous-lot K-1a-2 : lignes de prix des contrats récurrents. On ajoute ou on clôt une ligne, on ne la
-- réécrit pas (réponse de Nelson du 28-11-2026, « Lignes d'un contrat actif : oui »). Le prix se saisit par mois
-- ou par an (réponse 5 bis, « A ») et se stocke tel quel : aucun montant dérivé (échéancier à venir). Aucune
-- reprise de données (règle 4).

CREATE TABLE "ContratRecurrentLigne" (
    "id" TEXT NOT NULL,
    "contratRecurrentId" TEXT NOT NULL,
    "ordre" INTEGER NOT NULL,
    "designation" TEXT NOT NULL,
    "nature" TEXT NOT NULL,
    "quantite" DECIMAL(12,3) NOT NULL,
    "prixUnitaireHt" DECIMAL(12,2) NOT NULL,
    "periodePrix" TEXT NOT NULL,
    "tauxTva" DECIMAL(5,2) NOT NULL,
    "unite" TEXT,
    "reference" TEXT,
    "catalogueFamille" TEXT,
    "catalogueId" TEXT,
    "dateDebut" TIMESTAMP(3) NOT NULL,
    "dateFin" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContratRecurrentLigne_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ContratRecurrentLigne_contratRecurrentId_dateDebut_idx" ON "ContratRecurrentLigne"("contratRecurrentId", "dateDebut");
CREATE UNIQUE INDEX "ContratRecurrentLigne_contratRecurrentId_ordre_key" ON "ContratRecurrentLigne"("contratRecurrentId", "ordre");
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_contratRecurrentId_fkey" FOREIGN KEY ("contratRecurrentId") REFERENCES "ContratRecurrent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Listes de valeurs et bornes. Natures : celles des lignes de facture (ventilation comptable). Base du prix : par
-- mois ou par an (constante vérifiée ici ; choix par défaut, à confirmer). TVA : taux français seulement (#364).
-- Quantité au millième, strictement positive ; prix unitaire au centime, positif ou nul. Désignation de 1 à 500
-- caractères, sans espace en bord ; unité facultative de 1 à 40 caractères. Copie du catalogue : famille et
-- identifiant ensemble. Dates seules, à minuit UTC ; la date de fin est le dernier jour couvert, inclus, au plus
-- tôt la veille de la date de début (ligne retirée sans aucun jour couvert ; choix par défaut, à confirmer).
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_ordre_check" CHECK ("ordre" >= 0);
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_nature_check" CHECK ("nature" IN ('PRESTATION', 'ARTICLE'));
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_periodePrix_check" CHECK ("periodePrix" IN ('MOIS', 'AN'));
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_tauxTva_check" CHECK ("tauxTva" IN (0, 5.5, 10, 20));
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_quantite_check" CHECK ("quantite" > 0);
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_prix_check" CHECK ("prixUnitaireHt" >= 0);
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_designation_check"
  CHECK (char_length("designation") BETWEEN 1 AND 500 AND "designation" = btrim("designation"));
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_unite_check"
  CHECK ("unite" IS NULL OR (char_length("unite") BETWEEN 1 AND 40 AND "unite" = btrim("unite")));
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_catalogue_check"
  CHECK (("catalogueFamille" IS NULL AND "catalogueId" IS NULL)
    OR ("catalogueFamille" IS NOT NULL AND "catalogueFamille" IN ('prestations', 'articles', 'equipements') AND "catalogueId" IS NOT NULL));
ALTER TABLE "ContratRecurrentLigne" ADD CONSTRAINT "ContratRecurrentLigne_dates_check"
  CHECK ("dateDebut" = date_trunc('day', "dateDebut")
    AND ("dateFin" IS NULL OR ("dateFin" = date_trunc('day', "dateFin") AND "dateFin" >= "dateDebut" - interval '1 day')));

-- Une ligne ne s'écrit que sur un contrat actif, et ne commence pas avant lui (sa date de début est figée).
-- Elle ne se réécrit pas : seule sa date de fin passe, une seule fois, de vide à une valeur. Seule une
-- suppression reste possible, que l'application n'offre pas ; le nettoyage d'une base jetable de test en a besoin.
CREATE FUNCTION figer_ligne_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  contrat RECORD;
BEGIN
  SELECT "statut", "dateDebut" INTO contrat FROM "ContratRecurrent" WHERE "id" = NEW."contratRecurrentId";
  IF contrat."statut" IS DISTINCT FROM 'ACTIF' THEN
    RAISE EXCEPTION 'Ligne de contrat récurrent : le contrat n''est pas actif.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."dateDebut" < contrat."dateDebut" THEN
      RAISE EXCEPTION 'Ligne de contrat récurrent : elle ne commence pas avant le contrat.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."dateFin" IS NOT NULL THEN
    RAISE EXCEPTION 'Ligne de contrat récurrent déjà clôturée : elle ne se modifie plus.';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."contratRecurrentId" IS DISTINCT FROM OLD."contratRecurrentId"
     OR NEW."ordre" IS DISTINCT FROM OLD."ordre"
     OR NEW."designation" IS DISTINCT FROM OLD."designation"
     OR NEW."nature" IS DISTINCT FROM OLD."nature"
     OR NEW."quantite" IS DISTINCT FROM OLD."quantite"
     OR NEW."prixUnitaireHt" IS DISTINCT FROM OLD."prixUnitaireHt"
     OR NEW."periodePrix" IS DISTINCT FROM OLD."periodePrix"
     OR NEW."tauxTva" IS DISTINCT FROM OLD."tauxTva"
     OR NEW."unite" IS DISTINCT FROM OLD."unite"
     OR NEW."reference" IS DISTINCT FROM OLD."reference"
     OR NEW."catalogueFamille" IS DISTINCT FROM OLD."catalogueFamille"
     OR NEW."catalogueId" IS DISTINCT FROM OLD."catalogueId"
     OR NEW."dateDebut" IS DISTINCT FROM OLD."dateDebut"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Ligne de contrat récurrent : elle ne se réécrit pas ; seule sa date de fin se pose, une fois.';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER ligne_contrat_recurrent_figee BEFORE INSERT OR UPDATE ON "ContratRecurrentLigne"
FOR EACH ROW EXECUTE FUNCTION figer_ligne_contrat_recurrent();

-- Un contrat ne se clôt (TERMINE) que lorsque toutes ses lignes ont une date de fin (choix par défaut, le plus
-- restrictif, à confirmer) : une ligne ouverte resterait sans fin pour l'échéancier. L'annulation reste admise.
-- Le reste du déclencheur de K-1a-1 est inchangé.
CREATE OR REPLACE FUNCTION figer_contrat_recurrent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."statut" IN ('TERMINE', 'ANNULE') THEN
    RAISE EXCEPTION 'Contrat récurrent terminé ou annulé : il ne se modifie plus.';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."clientId" IS DISTINCT FROM OLD."clientId"
     OR NEW."type" IS DISTINCT FROM OLD."type"
     OR NEW."dateDebut" IS DISTINCT FROM OLD."dateDebut"
     OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Contrat récurrent : le client, le type et la date de début sont figés.';
  END IF;
  IF NEW."statut" = 'TERMINE' AND EXISTS (
    SELECT 1 FROM "ContratRecurrentLigne" WHERE "contratRecurrentId" = NEW."id" AND "dateFin" IS NULL
  ) THEN
    RAISE EXCEPTION 'Contrat récurrent : clôturez d''abord ses lignes.';
  END IF;
  RETURN NEW;
END $$;

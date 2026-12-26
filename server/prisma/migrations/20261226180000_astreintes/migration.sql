-- Astreintes (lot J-2 ; réponses de Nelson du 26-12-2026 aux cartes du cadrage #1065 : Q-J-1 « Tableau et roulement », Q-J-6
-- « Un seul », Q-J-2 « Une semaine », Q-J-3 « Iris propose, vous validez », Q-J-5 « Non, coupée à minuit » pour le travail, les
-- astreintes couvrant la nuit dans tous les cas). Module désactivé et relève vide à l'installation. Ni relevé ni montant.
ALTER TABLE "Parametres"
  ADD COLUMN "astreintesActives" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "releveAstreinteJour" INTEGER,
  ADD COLUMN "releveAstreinteHeure" TEXT;

-- Relève : jour ISO (1 = lundi … 7 = dimanche) et heure HH:MM, ensemble ou vides.
ALTER TABLE "Parametres" ADD CONSTRAINT "Parametres_releve_astreinte_check" CHECK (
  (("releveAstreinteJour" IS NULL) = ("releveAstreinteHeure" IS NULL))
  AND ("releveAstreinteJour" IS NULL OR "releveAstreinteJour" BETWEEN 1 AND 7)
  AND ("releveAstreinteHeure" IS NULL OR "releveAstreinteHeure" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);

CREATE TABLE "AstreinteRoulement" (
    "intervenantId" TEXT NOT NULL,
    "rang" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AstreinteRoulement_pkey" PRIMARY KEY ("intervenantId"),
    CONSTRAINT "AstreinteRoulement_rang_check" CHECK ("rang" >= 1)
);
CREATE UNIQUE INDEX "AstreinteRoulement_rang_key" ON "AstreinteRoulement"("rang");
ALTER TABLE "AstreinteRoulement" ADD CONSTRAINT "AstreinteRoulement_intervenantId_fkey" FOREIGN KEY ("intervenantId") REFERENCES "Intervenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Astreinte" (
    "id" TEXT NOT NULL,
    "debut" TIMESTAMP(3) NOT NULL,
    "fin" TIMESTAMP(3) NOT NULL,
    "intervenantId" TEXT NOT NULL,
    "publiee" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Astreinte_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Astreinte_periode_check" CHECK ("fin" > "debut")
);
CREATE INDEX "Astreinte_intervenantId_idx" ON "Astreinte"("intervenantId");
CREATE INDEX "Astreinte_debut_idx" ON "Astreinte"("debut");
ALTER TABLE "Astreinte" ADD CONSTRAINT "Astreinte_intervenantId_fkey" FOREIGN KEY ("intervenantId") REFERENCES "Intervenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Un seul technicien d'astreinte à la fois (Q-J-6 « Un seul ») : deux périodes ne se chevauchent jamais, même par deux écritures
-- simultanées (code 23P01 ; sans extension : le type tsrange a sa classe d'opérateurs GiST). Fin exclue : une période commence
-- à l'instant où la précédente finit.
ALTER TABLE "Astreinte" ADD CONSTRAINT "Astreinte_sans_chevauchement"
    EXCLUDE USING gist (tsrange("debut", "fin", '[)') WITH &&);

-- Une astreinte finie (fin passée, en UTC comme les instants stockés) ne se modifie ni ne se supprime plus : elle reste au
-- tableau comme trace de ce qui a été assuré. Une astreinte publiée ne se supprime pas et ne redevient pas proposée : elle a été
-- communiquée au technicien ; son technicien peut encore changer tant qu'elle n'est pas finie (absence, échange).
CREATE FUNCTION garder_astreinte() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."fin" <= (now() AT TIME ZONE 'UTC') THEN
    RAISE EXCEPTION 'Une astreinte finie ne se modifie ni ne se supprime.' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."publiee" THEN
      RAISE EXCEPTION 'Une astreinte publiée ne se supprime pas.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."publiee" AND NOT NEW."publiee" THEN
    RAISE EXCEPTION 'Une astreinte publiée ne redevient pas proposée.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."debut" <> OLD."debut" OR NEW."fin" <> OLD."fin" THEN
    RAISE EXCEPTION 'La période d''une astreinte ne se modifie pas : changez son technicien ou supprimez-la tant qu''elle est proposée.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER garder_astreinte BEFORE UPDATE OR DELETE ON "Astreinte" FOR EACH ROW EXECUTE FUNCTION garder_astreinte();

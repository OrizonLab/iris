-- Plans commerciaux (lot (i), sous-lot I-1a ; cadrage #1080, réponses de Nelson du 27-12-2026 : Q-I-1 « Règles actuelles,
-- versions datées », Q-I-3 « Un seul jour pour la société »). Un plan porte la structure des règles actuelles dans des versions
-- datées ; un commercial reçoit un plan à partir d'une date. Rien n'est rétroactif (décision A5 du 16-10-2026) : une version ou
-- une attribution prend effet le jour même ou plus tard, ne se modifie jamais, et ne se supprime qu'avant sa date. Aucune
-- commission n'est encore calculée (sous-lot I-2). Aucune valeur par défaut : plans, fait générateur et jour de coupure vides.

-- Fait générateur (A5, réglage général confirmé le 13-12-2026) et jour de coupure (Q-I-3), vides à l'installation.
ALTER TABLE "ParametresRemuneration"
  ADD COLUMN "commissionFaitGenerateur" TEXT,
  ADD COLUMN "commissionJourCoupure" INTEGER;
ALTER TABLE "ParametresRemuneration" ADD CONSTRAINT "ParametresRemuneration_commission_reglages_check" CHECK (
  ("commissionFaitGenerateur" IS NULL OR "commissionFaitGenerateur" IN ('COMMANDE', 'FIN_TRAVAUX', 'PAIEMENT_COMPLET'))
  AND ("commissionJourCoupure" IS NULL OR "commissionJourCoupure" BETWEEN 1 AND 28)
);

CREATE TABLE "PlanCommercial" (
    "id" TEXT NOT NULL,
    "nom" TEXT NOT NULL,
    "actif" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlanCommercial_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PlanCommercial_nom_check" CHECK (btrim("nom") <> '' AND char_length("nom") <= 80)
);
-- Deux plans ne portent pas le même nom, à la casse et aux espaces de bord près.
CREATE UNIQUE INDEX "PlanCommercial_nom_casse_key" ON "PlanCommercial"(lower(btrim("nom")));
ALTER TABLE "PlanCommercial" ADD CONSTRAINT "PlanCommercial_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "VersionPlanCommercial" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "dateEffet" DATE NOT NULL,
    "baremeStandard" JSONB NOT NULL,
    "baremeReduit" JSONB NOT NULL,
    "objectifCaMensuel" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "primeObjectifCa" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "objectifMargeMensuel" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "primeObjectifMarge" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "primeSuiviAdministratif" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VersionPlanCommercial_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "VersionPlanCommercial_montants_check" CHECK (
      "objectifCaMensuel" >= 0 AND "primeObjectifCa" >= 0 AND "objectifMargeMensuel" >= 0
      AND "primeObjectifMarge" >= 0 AND "primeSuiviAdministratif" >= 0
    ),
    CONSTRAINT "VersionPlanCommercial_baremes_check" CHECK (jsonb_typeof("baremeStandard") = 'array' AND jsonb_typeof("baremeReduit") = 'array')
);
CREATE UNIQUE INDEX "VersionPlanCommercial_planId_dateEffet_key" ON "VersionPlanCommercial"("planId", "dateEffet");
ALTER TABLE "VersionPlanCommercial" ADD CONSTRAINT "VersionPlanCommercial_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlanCommercial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VersionPlanCommercial" ADD CONSTRAINT "VersionPlanCommercial_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Attribution d'un plan à un commercial à partir d'une date ; un plan vide retire le plan à partir de cette date.
CREATE TABLE "AttributionPlanCommercial" (
    "id" TEXT NOT NULL,
    "commercialId" TEXT NOT NULL,
    "planId" TEXT,
    "dateEffet" DATE NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AttributionPlanCommercial_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AttributionPlanCommercial_commercialId_dateEffet_key" ON "AttributionPlanCommercial"("commercialId", "dateEffet");
CREATE INDEX "AttributionPlanCommercial_planId_idx" ON "AttributionPlanCommercial"("planId");
ALTER TABLE "AttributionPlanCommercial" ADD CONSTRAINT "AttributionPlanCommercial_commercialId_fkey" FOREIGN KEY ("commercialId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttributionPlanCommercial" ADD CONSTRAINT "AttributionPlanCommercial_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlanCommercial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttributionPlanCommercial" ADD CONSTRAINT "AttributionPlanCommercial_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Jour civil de la société : fonction jour_civil_societe(instant) de la migration 20261219140000 (fuseau de CompanySettings,
-- Europe/Paris à défaut) ; repli sur Europe/Paris si le fuseau en base est invalide, pour que la garde ne s'éteigne jamais.
CREATE FUNCTION "jour_plans_commerciaux"() RETURNS date
LANGUAGE sql STABLE AS $$
  SELECT COALESCE("jour_civil_societe"(clock_timestamp()), (clock_timestamp() AT TIME ZONE 'Europe/Paris')::date);
$$;

-- Une version ne se modifie jamais ; elle naît le jour même ou plus tard ; elle ne se supprime qu'avant sa date, et jamais la
-- première version d'un plan.
CREATE OR REPLACE FUNCTION garder_version_plan_commercial() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Une version de plan commercial ne se modifie pas : créez une nouvelle version à partir d''une date à venir.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."dateEffet" < "jour_plans_commerciaux"() THEN
      RAISE EXCEPTION 'Une version de plan commercial ne prend pas effet à une date passée.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."dateEffet" <= "jour_plans_commerciaux"() THEN
    RAISE EXCEPTION 'Une version de plan commercial déjà en vigueur ou passée ne se supprime pas.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "VersionPlanCommercial" v WHERE v."planId" = OLD."planId" AND v."dateEffet" < OLD."dateEffet") THEN
    RAISE EXCEPTION 'La première version d''un plan commercial ne se supprime pas.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "VersionPlanCommercial_garde" BEFORE INSERT OR UPDATE OR DELETE ON "VersionPlanCommercial"
  FOR EACH ROW EXECUTE FUNCTION garder_version_plan_commercial();

-- Une attribution ne se modifie jamais ; elle naît le jour même ou plus tard, pas avant la première version de son plan ; elle
-- ne se supprime qu'avant sa date.
CREATE OR REPLACE FUNCTION garder_attribution_plan_commercial() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Une attribution de plan commercial ne se modifie pas : attribuez un autre plan à partir d''une date à venir.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."dateEffet" < "jour_plans_commerciaux"() THEN
      RAISE EXCEPTION 'Une attribution de plan commercial ne prend pas effet à une date passée.';
    END IF;
    IF NEW."planId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "VersionPlanCommercial" v WHERE v."planId" = NEW."planId" AND v."dateEffet" <= NEW."dateEffet"
    ) THEN
      RAISE EXCEPTION 'Une attribution de plan commercial suit une version du plan déjà en vigueur à sa date.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."dateEffet" <= "jour_plans_commerciaux"() THEN
    RAISE EXCEPTION 'Une attribution de plan commercial déjà en vigueur ou passée ne se supprime pas.';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "AttributionPlanCommercial_garde" BEFORE INSERT OR UPDATE OR DELETE ON "AttributionPlanCommercial"
  FOR EACH ROW EXECUTE FUNCTION garder_attribution_plan_commercial();

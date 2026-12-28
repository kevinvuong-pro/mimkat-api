-- ============================================================
-- Migration: Merge GenealogyPerson into Person,
-- drop sibling_relationships, relationship_evidences, SiblingType
-- ============================================================

-- 1. Add genealogy placement columns to persons (initially nullable for backfill)
ALTER TABLE "persons" ADD COLUMN "genealogyId" TEXT;
ALTER TABLE "persons" ADD COLUMN "generationIndex" INTEGER;
ALTER TABLE "persons" ADD COLUMN "birthOrderInFamily" INTEGER;
ALTER TABLE "persons" ADD COLUMN "isPatrilineal" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "persons" ADD COLUMN "isPrimaryAncestor" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "persons" ADD COLUMN "privacyLevel" "MediaVisibility" NOT NULL DEFAULT 'GENEALOGY';

-- 2. Backfill persons from genealogy_persons (prefer non-deleted row)
UPDATE "persons" p
SET
  "genealogyId" = gp."genealogyId",
  "generationIndex" = gp."generationIndex",
  "birthOrderInFamily" = gp."birthOrderInFamily",
  "isPatrilineal" = gp."isPatrilineal",
  "isPrimaryAncestor" = gp."isPrimaryAncestor",
  "privacyLevel" = gp."privacyLevel",
  "notes" = COALESCE(p."notes", gp."notes"),
  "commonName" = COALESCE(p."commonName", gp."localName")
FROM (
  SELECT DISTINCT ON ("personId") *
  FROM "genealogy_persons"
  ORDER BY "personId", ("deletedAt" IS NULL) DESC, "updatedAt" DESC
) gp
WHERE p."id" = gp."personId";

-- 3. Remove any orphaned persons that had no genealogy_persons row
DELETE FROM "persons" WHERE "genealogyId" IS NULL;

-- 4. Enforce NOT NULL and FK on persons.genealogyId
ALTER TABLE "persons" ALTER COLUMN "genealogyId" SET NOT NULL;
ALTER TABLE "persons"
  ADD CONSTRAINT "persons_genealogyId_fkey"
  FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- 5. Drop unused customFields column from persons
ALTER TABLE "persons" DROP COLUMN IF EXISTS "customFields";

-- 6. Create new indexes on persons
CREATE INDEX "persons_genealogyId_idx" ON "persons"("genealogyId");
CREATE INDEX "persons_genealogyId_generationIndex_idx" ON "persons"("genealogyId", "generationIndex");
CREATE INDEX "persons_genealogyId_deletedAt_idx" ON "persons"("genealogyId", "deletedAt");

-- 7. Drop foreign keys and tables: relationship_evidences, sibling_relationships, genealogy_persons
ALTER TABLE "relationship_evidences" DROP CONSTRAINT IF EXISTS "relationship_evidences_genealogyId_fkey";
ALTER TABLE "relationship_evidences" DROP CONSTRAINT IF EXISTS "relationship_evidences_parentChildId_fkey";
ALTER TABLE "relationship_evidences" DROP CONSTRAINT IF EXISTS "relationship_evidences_marriageId_fkey";
ALTER TABLE "relationship_evidences" DROP CONSTRAINT IF EXISTS "relationship_evidences_siblingId_fkey";
ALTER TABLE "relationship_evidences" DROP CONSTRAINT IF EXISTS "relationship_evidences_mediaId_fkey";
ALTER TABLE "relationship_evidences" DROP CONSTRAINT IF EXISTS "relationship_evidences_createdById_fkey";

ALTER TABLE "sibling_relationships" DROP CONSTRAINT IF EXISTS "sibling_relationships_genealogyId_fkey";
ALTER TABLE "sibling_relationships" DROP CONSTRAINT IF EXISTS "sibling_relationships_personAId_fkey";
ALTER TABLE "sibling_relationships" DROP CONSTRAINT IF EXISTS "sibling_relationships_personBId_fkey";
ALTER TABLE "sibling_relationships" DROP CONSTRAINT IF EXISTS "sibling_relationships_createdById_fkey";
ALTER TABLE "sibling_relationships" DROP CONSTRAINT IF EXISTS "sibling_relationships_approvedById_fkey";

ALTER TABLE "genealogy_persons" DROP CONSTRAINT IF EXISTS "genealogy_persons_genealogyId_fkey";
ALTER TABLE "genealogy_persons" DROP CONSTRAINT IF EXISTS "genealogy_persons_personId_fkey";

DROP TABLE IF EXISTS "relationship_evidences";
DROP TABLE IF EXISTS "sibling_relationships";
DROP TABLE IF EXISTS "genealogy_persons";

-- 8. Drop unused SiblingType enum
DROP TYPE IF EXISTS "SiblingType";

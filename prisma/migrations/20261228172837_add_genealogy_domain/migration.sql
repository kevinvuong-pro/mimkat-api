-- CreateEnum
CREATE TYPE "AuditScope" AS ENUM ('SYSTEM', 'GENEALOGY');

-- CreateEnum
CREATE TYPE "DatePrecision" AS ENUM ('UNKNOWN', 'YEAR', 'MONTH', 'DAY');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "GenealogyRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'REVOKED');

-- CreateEnum
CREATE TYPE "ParentChildType" AS ENUM ('BIOLOGICAL', 'ADOPTED', 'STEP', 'FOSTER', 'OTHER');

-- CreateEnum
CREATE TYPE "MarriageStatus" AS ENUM ('CURRENT', 'DIVORCED', 'WIDOWED', 'SEPARATED', 'ENDED');

-- CreateEnum
CREATE TYPE "ProposalType" AS ENUM ('CREATE_PERSON', 'UPDATE_PERSON', 'ADD_SPOUSE', 'UPDATE_SPOUSE', 'REMOVE_SPOUSE', 'ADD_PARENT_RELATIONSHIP', 'REMOVE_PARENT_RELATIONSHIP', 'ADD_CHILD_RELATIONSHIP', 'REMOVE_CHILD_RELATIONSHIP');

-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MilestoneType" AS ENUM ('BIRTHDAY', 'DEATH', 'DEATH_ANNIVERSARY', 'WEDDING', 'REUNION', 'HISTORICAL_EVENT', 'ACHIEVEMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "DocumentAccessLevel" AS ENUM ('ALL_MEMBERS', 'ADMINS_ONLY');

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "scope" "AuditScope" NOT NULL,
    "genealogyId" TEXT,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "metadata" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "genealogies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "avatar" TEXT,
    "coverImage" TEXT,
    "ownerId" TEXT NOT NULL,
    "isDiscoverable" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "genealogies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "genealogy_memberships" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "GenealogyRole" NOT NULL DEFAULT 'MEMBER',
    "status" "MembershipStatus" NOT NULL DEFAULT 'PENDING',
    "message" TEXT,
    "rejectionReason" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "genealogy_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "genealogy_persons" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "gender" "Gender" NOT NULL DEFAULT 'UNKNOWN',
    "avatar" TEXT,
    "biography" TEXT,
    "birthPlace" TEXT,
    "deathPlace" TEXT,
    "notes" TEXT,
    "isDeceased" BOOLEAN NOT NULL DEFAULT false,
    "birthYear" INTEGER,
    "birthMonth" INTEGER,
    "birthDay" INTEGER,
    "birthLunarYear" INTEGER,
    "birthLunarMonth" INTEGER,
    "birthLunarDay" INTEGER,
    "birthDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "birthIsLunar" BOOLEAN NOT NULL DEFAULT false,
    "deathYear" INTEGER,
    "deathMonth" INTEGER,
    "deathDay" INTEGER,
    "deathLunarYear" INTEGER,
    "deathLunarMonth" INTEGER,
    "deathLunarDay" INTEGER,
    "deathDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "deathIsLunar" BOOLEAN NOT NULL DEFAULT false,
    "extraInfo" JSONB,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "genealogy_persons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "person_account_associations" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "linkedById" TEXT,
    "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_account_associations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parent_child_relationships" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "parentId" TEXT NOT NULL,
    "childId" TEXT NOT NULL,
    "type" "ParentChildType" NOT NULL DEFAULT 'BIOLOGICAL',
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "parent_child_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marriage_relationships" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "spousePersonId" TEXT,
    "spouseName" TEXT,
    "spouseGender" "Gender" NOT NULL DEFAULT 'UNKNOWN',
    "status" "MarriageStatus" NOT NULL DEFAULT 'CURRENT',
    "startYear" INTEGER,
    "startMonth" INTEGER,
    "startDay" INTEGER,
    "startDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "startIsLunar" BOOLEAN NOT NULL DEFAULT false,
    "endYear" INTEGER,
    "endMonth" INTEGER,
    "endDay" INTEGER,
    "endDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "endIsLunar" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "marriage_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "change_proposals" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "submittedById" TEXT NOT NULL,
    "type" "ProposalType" NOT NULL,
    "status" "ProposalStatus" NOT NULL DEFAULT 'PENDING',
    "targetEntityType" TEXT,
    "targetEntityId" TEXT,
    "baseVersion" INTEGER,
    "title" TEXT,
    "reason" TEXT,
    "payload" JSONB NOT NULL,
    "beforeSnapshot" JSONB,
    "reviewerId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "appliedEntityId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "change_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_histories" (
    "id" TEXT NOT NULL,
    "proposalId" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "snapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_histories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "milestones" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "personId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "type" "MilestoneType" NOT NULL DEFAULT 'OTHER',
    "eventYear" INTEGER,
    "eventMonth" INTEGER,
    "eventDay" INTEGER,
    "lunarYear" INTEGER,
    "lunarMonth" INTEGER,
    "lunarDay" INTEGER,
    "datePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "isLunar" BOOLEAN NOT NULL DEFAULT false,
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "allPersons" BOOLEAN NOT NULL DEFAULT false,
    "attachmentKey" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "milestones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "milestone_persons" (
    "milestoneId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "milestone_persons_pkey" PRIMARY KEY ("milestoneId","personId")
);

-- CreateTable
CREATE TABLE "document_categories" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "document_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "categoryId" TEXT,
    "personId" TEXT,
    "milestoneId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "originalFileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "storageProvider" TEXT NOT NULL DEFAULT 's3',
    "accessLevel" "DocumentAccessLevel" NOT NULL DEFAULT 'ALL_MEMBERS',
    "allPersons" BOOLEAN NOT NULL DEFAULT false,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_persons" (
    "documentId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_persons_pkey" PRIMARY KEY ("documentId","personId")
);

-- CreateIndex
CREATE INDEX "audit_logs_scope_createdAt_idx" ON "audit_logs"("scope", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_genealogyId_createdAt_idx" ON "audit_logs"("genealogyId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_actorId_createdAt_idx" ON "audit_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_idx" ON "audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "genealogies_ownerId_idx" ON "genealogies"("ownerId");

-- CreateIndex
CREATE INDEX "genealogies_deletedAt_isDiscoverable_createdAt_idx" ON "genealogies"("deletedAt", "isDiscoverable", "createdAt");

-- CreateIndex
CREATE INDEX "genealogies_deletedAt_name_idx" ON "genealogies"("deletedAt", "name");

-- CreateIndex
CREATE INDEX "genealogy_memberships_genealogyId_status_createdAt_idx" ON "genealogy_memberships"("genealogyId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "genealogy_memberships_userId_status_createdAt_idx" ON "genealogy_memberships"("userId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "genealogy_memberships_genealogyId_role_status_idx" ON "genealogy_memberships"("genealogyId", "role", "status");

-- CreateIndex
CREATE UNIQUE INDEX "genealogy_memberships_genealogyId_userId_key" ON "genealogy_memberships"("genealogyId", "userId");

-- CreateIndex
CREATE INDEX "genealogy_persons_genealogyId_deletedAt_fullName_idx" ON "genealogy_persons"("genealogyId", "deletedAt", "fullName");

-- CreateIndex
CREATE INDEX "genealogy_persons_genealogyId_deletedAt_birthYear_idx" ON "genealogy_persons"("genealogyId", "deletedAt", "birthYear");

-- CreateIndex
CREATE INDEX "genealogy_persons_genealogyId_deletedAt_isDeceased_idx" ON "genealogy_persons"("genealogyId", "deletedAt", "isDeceased");

-- CreateIndex
CREATE UNIQUE INDEX "genealogy_persons_genealogyId_id_key" ON "genealogy_persons"("genealogyId", "id");

-- CreateIndex
CREATE INDEX "person_account_associations_userId_idx" ON "person_account_associations"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "person_account_associations_genealogyId_userId_key" ON "person_account_associations"("genealogyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "person_account_associations_genealogyId_personId_key" ON "person_account_associations"("genealogyId", "personId");

-- CreateIndex
CREATE INDEX "parent_child_relationships_genealogyId_parentId_deletedAt_idx" ON "parent_child_relationships"("genealogyId", "parentId", "deletedAt");

-- CreateIndex
CREATE INDEX "parent_child_relationships_genealogyId_childId_deletedAt_idx" ON "parent_child_relationships"("genealogyId", "childId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "parent_child_relationships_genealogyId_parentId_childId_typ_key" ON "parent_child_relationships"("genealogyId", "parentId", "childId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "parent_child_relationships_active_pair_key" ON "parent_child_relationships"("genealogyId", "parentId", "childId") WHERE "deletedAt" IS NULL;

-- CreateIndex
CREATE INDEX "marriage_relationships_genealogyId_personId_deletedAt_idx" ON "marriage_relationships"("genealogyId", "personId", "deletedAt");

-- CreateIndex
CREATE INDEX "marriage_relationships_genealogyId_spousePersonId_deletedAt_idx" ON "marriage_relationships"("genealogyId", "spousePersonId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "marriage_relationships_active_pair_key" ON "marriage_relationships"("genealogyId", LEAST("personId", "spousePersonId"), GREATEST("personId", "spousePersonId")) WHERE "deletedAt" IS NULL AND "spousePersonId" IS NOT NULL AND "status" = 'CURRENT';

-- CreateIndex
CREATE INDEX "change_proposals_genealogyId_status_createdAt_idx" ON "change_proposals"("genealogyId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "change_proposals_submittedById_status_createdAt_idx" ON "change_proposals"("submittedById", "status", "createdAt");

-- CreateIndex
CREATE INDEX "change_proposals_genealogyId_targetEntityId_status_idx" ON "change_proposals"("genealogyId", "targetEntityId", "status");

-- CreateIndex
CREATE INDEX "approval_histories_proposalId_createdAt_idx" ON "approval_histories"("proposalId", "createdAt");

-- CreateIndex
CREATE INDEX "approval_histories_actorId_idx" ON "approval_histories"("actorId");

-- CreateIndex
CREATE INDEX "milestones_genealogyId_deletedAt_type_idx" ON "milestones"("genealogyId", "deletedAt", "type");

-- CreateIndex
CREATE INDEX "milestones_genealogyId_personId_deletedAt_idx" ON "milestones"("genealogyId", "personId", "deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "milestones_genealogyId_id_key" ON "milestones"("genealogyId", "id");

-- CreateIndex
CREATE INDEX "milestone_persons_genealogyId_personId_idx" ON "milestone_persons"("genealogyId", "personId");

-- CreateIndex
CREATE INDEX "document_categories_genealogyId_deletedAt_sortOrder_idx" ON "document_categories"("genealogyId", "deletedAt", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "document_categories_genealogyId_id_key" ON "document_categories"("genealogyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_categories_genealogyId_name_key" ON "document_categories"("genealogyId", "name");

-- CreateIndex
CREATE INDEX "documents_genealogyId_deletedAt_categoryId_idx" ON "documents"("genealogyId", "deletedAt", "categoryId");

-- CreateIndex
CREATE INDEX "documents_genealogyId_accessLevel_deletedAt_idx" ON "documents"("genealogyId", "accessLevel", "deletedAt");

-- CreateIndex
CREATE INDEX "documents_personId_idx" ON "documents"("personId");

-- CreateIndex
CREATE INDEX "documents_milestoneId_idx" ON "documents"("milestoneId");

-- CreateIndex
CREATE UNIQUE INDEX "documents_genealogyId_id_key" ON "documents"("genealogyId", "id");

-- CreateIndex
CREATE INDEX "document_persons_genealogyId_personId_idx" ON "document_persons"("genealogyId", "personId");

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogies" ADD CONSTRAINT "genealogies_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_memberships" ADD CONSTRAINT "genealogy_memberships_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_memberships" ADD CONSTRAINT "genealogy_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_memberships" ADD CONSTRAINT "genealogy_memberships_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_persons" ADD CONSTRAINT "genealogy_persons_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_persons" ADD CONSTRAINT "genealogy_persons_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_persons" ADD CONSTRAINT "genealogy_persons_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_account_associations" ADD CONSTRAINT "person_account_associations_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_account_associations" ADD CONSTRAINT "person_account_associations_genealogyId_personId_fkey" FOREIGN KEY ("genealogyId", "personId") REFERENCES "genealogy_persons"("genealogyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_account_associations" ADD CONSTRAINT "person_account_associations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_account_associations" ADD CONSTRAINT "person_account_associations_linkedById_fkey" FOREIGN KEY ("linkedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_genealogyId_parentId_fkey" FOREIGN KEY ("genealogyId", "parentId") REFERENCES "genealogy_persons"("genealogyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_genealogyId_childId_fkey" FOREIGN KEY ("genealogyId", "childId") REFERENCES "genealogy_persons"("genealogyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marriage_relationships" ADD CONSTRAINT "marriage_relationships_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marriage_relationships" ADD CONSTRAINT "marriage_relationships_genealogyId_personId_fkey" FOREIGN KEY ("genealogyId", "personId") REFERENCES "genealogy_persons"("genealogyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marriage_relationships" ADD CONSTRAINT "marriage_relationships_genealogyId_spousePersonId_fkey" FOREIGN KEY ("genealogyId", "spousePersonId") REFERENCES "genealogy_persons"("genealogyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marriage_relationships" ADD CONSTRAINT "marriage_relationships_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_proposals" ADD CONSTRAINT "change_proposals_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_proposals" ADD CONSTRAINT "change_proposals_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "change_proposals" ADD CONSTRAINT "change_proposals_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_histories" ADD CONSTRAINT "approval_histories_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "change_proposals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_histories" ADD CONSTRAINT "approval_histories_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_genealogyId_personId_fkey" FOREIGN KEY ("genealogyId", "personId") REFERENCES "genealogy_persons"("genealogyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestone_persons" ADD CONSTRAINT "milestone_persons_genealogyId_milestoneId_fkey" FOREIGN KEY ("genealogyId", "milestoneId") REFERENCES "milestones"("genealogyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "milestone_persons" ADD CONSTRAINT "milestone_persons_genealogyId_personId_fkey" FOREIGN KEY ("genealogyId", "personId") REFERENCES "genealogy_persons"("genealogyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_categories" ADD CONSTRAINT "document_categories_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_categories" ADD CONSTRAINT "document_categories_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_genealogyId_categoryId_fkey" FOREIGN KEY ("genealogyId", "categoryId") REFERENCES "document_categories"("genealogyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_genealogyId_personId_fkey" FOREIGN KEY ("genealogyId", "personId") REFERENCES "genealogy_persons"("genealogyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_genealogyId_milestoneId_fkey" FOREIGN KEY ("genealogyId", "milestoneId") REFERENCES "milestones"("genealogyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_persons" ADD CONSTRAINT "document_persons_genealogyId_documentId_fkey" FOREIGN KEY ("genealogyId", "documentId") REFERENCES "documents"("genealogyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_persons" ADD CONSTRAINT "document_persons_genealogyId_personId_fkey" FOREIGN KEY ("genealogyId", "personId") REFERENCES "genealogy_persons"("genealogyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================
-- Domain Integrity CHECK Constraints
-- ============================================================

-- Prevent a person from being their own parent
ALTER TABLE "parent_child_relationships"
  ADD CONSTRAINT "chk_parent_child_not_self"
  CHECK ("parentId" <> "childId");

-- Prevent a person from marrying themselves
ALTER TABLE "marriage_relationships"
  ADD CONSTRAINT "chk_marriage_not_self"
  CHECK ("spousePersonId" IS NULL OR "personId" <> "spousePersonId");

-- Every marriage must either link to an internal person OR specify a non-blank external spouseName
ALTER TABLE "marriage_relationships"
  ADD CONSTRAINT "chk_marriage_spouse_present"
  CHECK (
    "spousePersonId" IS NOT NULL
    OR ("spouseName" IS NOT NULL AND btrim("spouseName") <> '')
  );

-- Living persons (isDeceased = false) cannot store death dates or death place
ALTER TABLE "genealogy_persons"
  ADD CONSTRAINT "chk_person_living_no_death_info"
  CHECK (
    "isDeceased" = true
    OR (
      "deathYear" IS NULL
      AND "deathMonth" IS NULL
      AND "deathDay" IS NULL
      AND "deathLunarYear" IS NULL
      AND "deathLunarMonth" IS NULL
      AND "deathLunarDay" IS NULL
      AND "deathPlace" IS NULL
    )
  );

-- Partial date bounds on genealogy_persons
ALTER TABLE "genealogy_persons"
  ADD CONSTRAINT "chk_person_birth_year" CHECK ("birthYear" IS NULL OR ("birthYear" BETWEEN 1 AND 9999)),
  ADD CONSTRAINT "chk_person_birth_month" CHECK ("birthMonth" IS NULL OR ("birthMonth" BETWEEN 1 AND 12)),
  ADD CONSTRAINT "chk_person_birth_day" CHECK ("birthDay" IS NULL OR ("birthDay" BETWEEN 1 AND 31)),
  ADD CONSTRAINT "chk_person_birth_lunar_year" CHECK ("birthLunarYear" IS NULL OR ("birthLunarYear" BETWEEN 1 AND 9999)),
  ADD CONSTRAINT "chk_person_birth_lunar_month" CHECK ("birthLunarMonth" IS NULL OR ("birthLunarMonth" BETWEEN 1 AND 12)),
  ADD CONSTRAINT "chk_person_birth_lunar_day" CHECK ("birthLunarDay" IS NULL OR ("birthLunarDay" BETWEEN 1 AND 30)),
  ADD CONSTRAINT "chk_person_death_year" CHECK ("deathYear" IS NULL OR ("deathYear" BETWEEN 1 AND 9999)),
  ADD CONSTRAINT "chk_person_death_month" CHECK ("deathMonth" IS NULL OR ("deathMonth" BETWEEN 1 AND 12)),
  ADD CONSTRAINT "chk_person_death_day" CHECK ("deathDay" IS NULL OR ("deathDay" BETWEEN 1 AND 31)),
  ADD CONSTRAINT "chk_person_death_lunar_year" CHECK ("deathLunarYear" IS NULL OR ("deathLunarYear" BETWEEN 1 AND 9999)),
  ADD CONSTRAINT "chk_person_death_lunar_month" CHECK ("deathLunarMonth" IS NULL OR ("deathLunarMonth" BETWEEN 1 AND 12)),
  ADD CONSTRAINT "chk_person_death_lunar_day" CHECK ("deathLunarDay" IS NULL OR ("deathLunarDay" BETWEEN 1 AND 30)),
  ADD CONSTRAINT "chk_person_birth_day_requires_month" CHECK ("birthDay" IS NULL OR "birthMonth" IS NOT NULL),
  ADD CONSTRAINT "chk_person_birth_lunar_day_requires_month" CHECK ("birthLunarDay" IS NULL OR "birthLunarMonth" IS NOT NULL),
  ADD CONSTRAINT "chk_person_death_day_requires_month" CHECK ("deathDay" IS NULL OR "deathMonth" IS NOT NULL),
  ADD CONSTRAINT "chk_person_death_lunar_day_requires_month" CHECK ("deathLunarDay" IS NULL OR "deathLunarMonth" IS NOT NULL);

-- Partial date bounds on marriage_relationships
ALTER TABLE "marriage_relationships"
  ADD CONSTRAINT "chk_marriage_start_year" CHECK ("startYear" IS NULL OR ("startYear" BETWEEN 1 AND 9999)),
  ADD CONSTRAINT "chk_marriage_start_month" CHECK ("startMonth" IS NULL OR ("startMonth" BETWEEN 1 AND 12)),
  ADD CONSTRAINT "chk_marriage_start_day" CHECK ("startDay" IS NULL OR ("startDay" BETWEEN 1 AND 31)),
  ADD CONSTRAINT "chk_marriage_end_year" CHECK ("endYear" IS NULL OR ("endYear" BETWEEN 1 AND 9999)),
  ADD CONSTRAINT "chk_marriage_end_month" CHECK ("endMonth" IS NULL OR ("endMonth" BETWEEN 1 AND 12)),
  ADD CONSTRAINT "chk_marriage_end_day" CHECK ("endDay" IS NULL OR ("endDay" BETWEEN 1 AND 31)),
  ADD CONSTRAINT "chk_marriage_start_day_requires_month" CHECK ("startDay" IS NULL OR "startMonth" IS NOT NULL),
  ADD CONSTRAINT "chk_marriage_end_day_requires_month" CHECK ("endDay" IS NULL OR "endMonth" IS NOT NULL);

-- Partial date bounds on milestones
ALTER TABLE "milestones"
  ADD CONSTRAINT "chk_milestone_event_year" CHECK ("eventYear" IS NULL OR ("eventYear" BETWEEN 1 AND 9999)),
  ADD CONSTRAINT "chk_milestone_event_month" CHECK ("eventMonth" IS NULL OR ("eventMonth" BETWEEN 1 AND 12)),
  ADD CONSTRAINT "chk_milestone_event_day" CHECK ("eventDay" IS NULL OR ("eventDay" BETWEEN 1 AND 31)),
  ADD CONSTRAINT "chk_milestone_lunar_year" CHECK ("lunarYear" IS NULL OR ("lunarYear" BETWEEN 1 AND 9999)),
  ADD CONSTRAINT "chk_milestone_lunar_month" CHECK ("lunarMonth" IS NULL OR ("lunarMonth" BETWEEN 1 AND 12)),
  ADD CONSTRAINT "chk_milestone_lunar_day" CHECK ("lunarDay" IS NULL OR ("lunarDay" BETWEEN 1 AND 30)),
  ADD CONSTRAINT "chk_milestone_event_day_requires_month" CHECK ("eventDay" IS NULL OR "eventMonth" IS NOT NULL),
  ADD CONSTRAINT "chk_milestone_lunar_day_requires_month" CHECK ("lunarDay" IS NULL OR "lunarMonth" IS NOT NULL);

-- ============================================================
-- System RBAC Permissions for 2-Tier Genealogy Model
-- ============================================================

INSERT INTO "permissions" ("id", "action", "resource", "description", "updatedAt")
VALUES
    ('00000000-0000-4000-8000-000000000401', 'create', 'genealogies', 'Create new genealogies', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000402', 'read', 'audit', 'View system audit logs', CURRENT_TIMESTAMP)
ON CONFLICT ("resource", "action") DO NOTHING;

-- Grant genealogies/create to system role 'admin'
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT '00000000-0000-4000-8000-000000000002', p."id"
FROM "permissions" p
WHERE p."resource" = 'genealogies' AND p."action" = 'create'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Revoke system-level RBAC management permissions from 'admin' (reserved for 'system-admin')
DELETE FROM "role_permissions"
WHERE "roleId" = '00000000-0000-4000-8000-000000000002'
  AND "permissionId" IN (
    SELECT p."id"
    FROM "permissions" p
    WHERE (p."resource" = 'roles' AND p."action" IN ('read', 'create', 'update', 'delete'))
       OR (p."resource" = 'permissions' AND p."action" IN ('read', 'manage'))
       OR (p."resource" = 'users' AND p."action" IN ('read', 'assign_roles'))
  );

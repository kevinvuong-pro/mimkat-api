-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "LivingStatus" AS ENUM ('ALIVE', 'DECEASED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "CalendarType" AS ENUM ('SOLAR', 'LUNAR');

-- CreateEnum
CREATE TYPE "DatePrecision" AS ENUM ('EXACT', 'MONTH', 'YEAR', 'APPROXIMATE', 'RANGE', 'BEFORE', 'AFTER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('CONFIRMED', 'INFERRED', 'POSSIBLE', 'UNKNOWN', 'CONFLICTED');

-- CreateEnum
CREATE TYPE "UserPersonLinkType" AS ENUM ('SELF', 'MANAGED');

-- CreateEnum
CREATE TYPE "IdentityLinkStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

-- CreateEnum
CREATE TYPE "GenealogyVisibility" AS ENUM ('PRIVATE', 'UNLISTED', 'PUBLIC');

-- CreateEnum
CREATE TYPE "ParentChildType" AS ENUM ('BIOLOGICAL_FATHER', 'BIOLOGICAL_MOTHER', 'ADOPTIVE_FATHER', 'ADOPTIVE_MOTHER', 'STEP_FATHER', 'STEP_MOTHER', 'UNKNOWN_PARENT', 'OTHER');

-- CreateEnum
CREATE TYPE "MarriageStatus" AS ENUM ('CURRENT', 'ENDED', 'WIDOWED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "SiblingType" AS ENUM ('FULL', 'PATERNAL_HALF', 'MATERNAL_HALF', 'ADOPTIVE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "KinshipRuleSetScope" AS ENUM ('NATIONAL_NORTH', 'NATIONAL_CENTRAL', 'NATIONAL_SOUTH', 'GENEALOGY_OVERRIDE', 'BRANCH_OVERRIDE');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ApprovalActionType" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'LINK_IDENTITY', 'MOVE_BRANCH', 'CHANGE_GENERATION');

-- CreateEnum
CREATE TYPE "MediaVisibility" AS ENUM ('PUBLIC', 'GENEALOGY', 'BRANCH', 'ADMIN_ONLY', 'PRIVATE');

-- CreateEnum
CREATE TYPE "EventType" AS ENUM ('ANCESTOR_WORSHIP', 'MEMORIAL_DAY', 'CLAN_MEETING', 'LONGEVITY_CELEBRATION', 'WEDDING', 'FUNERAL', 'BIRTH', 'FAMILY_EVENT', 'OTHER');

-- CreateEnum
CREATE TYPE "RsvpStatus" AS ENUM ('GOING', 'MAYBE', 'DECLINED');

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "branchId" TEXT,
ADD COLUMN     "genealogyId" TEXT;

-- CreateTable
CREATE TABLE "persons" (
    "id" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "commonName" TEXT,
    "courtesyName" TEXT,
    "gender" "Gender" NOT NULL DEFAULT 'UNKNOWN',
    "livingStatus" "LivingStatus" NOT NULL DEFAULT 'UNKNOWN',
    "birthCalendar" "CalendarType" NOT NULL DEFAULT 'SOLAR',
    "birthDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "birthYear" INTEGER,
    "birthMonth" INTEGER,
    "birthDay" INTEGER,
    "birthIsLeapMonth" BOOLEAN NOT NULL DEFAULT false,
    "birthYearEnd" INTEGER,
    "birthDateText" TEXT,
    "deathCalendar" "CalendarType" NOT NULL DEFAULT 'SOLAR',
    "deathDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "deathYear" INTEGER,
    "deathMonth" INTEGER,
    "deathDay" INTEGER,
    "deathIsLeapMonth" BOOLEAN NOT NULL DEFAULT false,
    "deathYearEnd" INTEGER,
    "deathDateText" TEXT,
    "avatarUrl" TEXT,
    "biography" TEXT,
    "hometown" TEXT,
    "birthPlace" TEXT,
    "burialPlace" TEXT,
    "occupation" TEXT,
    "historicalNotes" TEXT,
    "notes" TEXT,
    "customFields" JSONB,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNKNOWN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "persons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_persons" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "linkType" "UserPersonLinkType" NOT NULL DEFAULT 'MANAGED',
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "assignedById" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_persons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "person_identity_links" (
    "id" TEXT NOT NULL,
    "sourcePersonId" TEXT NOT NULL,
    "targetPersonId" TEXT NOT NULL,
    "status" "IdentityLinkStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "evidenceText" TEXT,
    "proposedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "person_identity_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "genealogies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "originPlace" TEXT,
    "surname" TEXT,
    "visibility" "GenealogyVisibility" NOT NULL DEFAULT 'PRIVATE',
    "defaultRuleSetId" TEXT,
    "settings" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "genealogies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "branches" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "parentBranchId" TEXT,
    "headPersonId" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "historyNotes" TEXT,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "genealogy_persons" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "branchId" TEXT,
    "localName" TEXT,
    "generationIndex" INTEGER,
    "branchRole" TEXT,
    "birthOrderInFamily" INTEGER,
    "isPatrilineal" BOOLEAN NOT NULL DEFAULT true,
    "isPrimaryAncestor" BOOLEAN NOT NULL DEFAULT false,
    "privacyLevel" "MediaVisibility" NOT NULL DEFAULT 'GENEALOGY',
    "notes" TEXT,
    "customFields" JSONB,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNKNOWN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "genealogy_persons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marriages" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "personAId" TEXT NOT NULL,
    "personBId" TEXT NOT NULL,
    "marriageOrderA" INTEGER,
    "marriageOrderB" INTEGER,
    "status" "MarriageStatus" NOT NULL DEFAULT 'UNKNOWN',
    "startCalendar" "CalendarType" NOT NULL DEFAULT 'SOLAR',
    "startDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "startYear" INTEGER,
    "startMonth" INTEGER,
    "startDay" INTEGER,
    "startDateText" TEXT,
    "endCalendar" "CalendarType" NOT NULL DEFAULT 'SOLAR',
    "endDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "endYear" INTEGER,
    "endMonth" INTEGER,
    "endDay" INTEGER,
    "endDateText" TEXT,
    "source" TEXT,
    "notes" TEXT,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'UNKNOWN',
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "marriages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parent_child_relationships" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "parentId" TEXT NOT NULL,
    "childId" TEXT NOT NULL,
    "marriageId" TEXT,
    "relationType" "ParentChildType" NOT NULL DEFAULT 'UNKNOWN_PARENT',
    "birthOrder" INTEGER,
    "source" TEXT,
    "notes" TEXT,
    "status" "VerificationStatus" NOT NULL DEFAULT 'UNKNOWN',
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "parent_child_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sibling_relationships" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "personAId" TEXT NOT NULL,
    "personBId" TEXT NOT NULL,
    "siblingType" "SiblingType" NOT NULL DEFAULT 'UNKNOWN',
    "source" TEXT,
    "notes" TEXT,
    "status" "VerificationStatus" NOT NULL DEFAULT 'UNKNOWN',
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "sibling_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "relationship_evidences" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "parentChildId" TEXT,
    "marriageId" TEXT,
    "siblingId" TEXT,
    "mediaId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "sourceRef" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "relationship_evidences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kinship_rule_sets" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "region" TEXT,
    "description" TEXT,
    "scope" "KinshipRuleSetScope" NOT NULL DEFAULT 'NATIONAL_NORTH',
    "genealogyId" TEXT,
    "branchId" TEXT,
    "parentRuleSetId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kinship_rule_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kinship_rules" (
    "id" TEXT NOT NULL,
    "ruleSetId" TEXT NOT NULL,
    "ruleKey" TEXT NOT NULL,
    "lineageSide" TEXT NOT NULL,
    "generationDelta" INTEGER NOT NULL,
    "targetGender" "Gender" NOT NULL DEFAULT 'UNKNOWN',
    "seniorityCondition" TEXT,
    "pathPattern" TEXT,
    "relationLabel" TEXT NOT NULL,
    "callTarget" TEXT NOT NULL,
    "callSelf" TEXT NOT NULL,
    "reverseRelationLabel" TEXT NOT NULL,
    "reverseCallTarget" TEXT NOT NULL,
    "reverseCallSelf" TEXT NOT NULL,
    "explanationTemplate" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kinship_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kinship_query_history" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "personAId" TEXT NOT NULL,
    "personBId" TEXT NOT NULL,
    "genealogyId" TEXT,
    "ruleSetId" TEXT,
    "confidence" "VerificationStatus" NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kinship_query_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT,
    "branchId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "actionType" "ApprovalActionType" NOT NULL,
    "beforeSnapshot" JSONB,
    "proposedData" JSONB NOT NULL,
    "reason" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requesterId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_history" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "fromStatus" "ApprovalStatus",
    "toStatus" "ApprovalStatus" NOT NULL,
    "actorId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT,
    "actorId" TEXT,
    "approverId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "beforeData" JSONB,
    "afterData" JSONB,
    "reason" TEXT,
    "source" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timeline_events" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "personId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "calendar" "CalendarType" NOT NULL DEFAULT 'SOLAR',
    "datePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "eventYear" INTEGER,
    "eventMonth" INTEGER,
    "eventDay" INTEGER,
    "isLeapMonth" BOOLEAN NOT NULL DEFAULT false,
    "dateText" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "timeline_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "albums" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "visibility" "MediaVisibility" NOT NULL DEFAULT 'GENEALOGY',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "albums_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "albumId" TEXT,
    "personId" TEXT,
    "title" TEXT,
    "description" TEXT,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "visibility" "MediaVisibility" NOT NULL DEFAULT 'GENEALOGY',
    "isDocument" BOOLEAN NOT NULL DEFAULT false,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_attachments" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "branchId" TEXT,
    "personId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "location" TEXT,
    "type" "EventType" NOT NULL DEFAULT 'FAMILY_EVENT',
    "calendar" "CalendarType" NOT NULL DEFAULT 'SOLAR',
    "eventYear" INTEGER,
    "eventMonth" INTEGER,
    "eventDay" INTEGER,
    "isLeapMonth" BOOLEAN NOT NULL DEFAULT false,
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "reminderDaysBefore" INTEGER DEFAULT 3,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_participants" (
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "RsvpStatus" NOT NULL DEFAULT 'GOING',
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_participants_pkey" PRIMARY KEY ("eventId","userId")
);

-- CreateTable
CREATE TABLE "news_posts" (
    "id" TEXT NOT NULL,
    "genealogyId" TEXT NOT NULL,
    "authorId" TEXT,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "visibility" "MediaVisibility" NOT NULL DEFAULT 'GENEALOGY',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "news_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comments" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "authorId" TEXT,
    "content" TEXT NOT NULL,
    "parentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "persons_fullName_idx" ON "persons"("fullName");

-- CreateIndex
CREATE INDEX "persons_birthYear_idx" ON "persons"("birthYear");

-- CreateIndex
CREATE INDEX "persons_deathYear_idx" ON "persons"("deathYear");

-- CreateIndex
CREATE INDEX "persons_gender_livingStatus_idx" ON "persons"("gender", "livingStatus");

-- CreateIndex
CREATE INDEX "persons_deletedAt_idx" ON "persons"("deletedAt");

-- CreateIndex
CREATE INDEX "user_persons_personId_idx" ON "user_persons"("personId");

-- CreateIndex
CREATE INDEX "user_persons_userId_linkType_idx" ON "user_persons"("userId", "linkType");

-- CreateIndex
CREATE UNIQUE INDEX "user_persons_userId_personId_key" ON "user_persons"("userId", "personId");

-- CreateIndex
CREATE INDEX "person_identity_links_targetPersonId_idx" ON "person_identity_links"("targetPersonId");

-- CreateIndex
CREATE INDEX "person_identity_links_status_idx" ON "person_identity_links"("status");

-- CreateIndex
CREATE UNIQUE INDEX "person_identity_links_sourcePersonId_targetPersonId_key" ON "person_identity_links"("sourcePersonId", "targetPersonId");

-- CreateIndex
CREATE UNIQUE INDEX "genealogies_slug_key" ON "genealogies"("slug");

-- CreateIndex
CREATE INDEX "genealogies_visibility_idx" ON "genealogies"("visibility");

-- CreateIndex
CREATE INDEX "genealogies_createdById_idx" ON "genealogies"("createdById");

-- CreateIndex
CREATE INDEX "genealogies_deletedAt_idx" ON "genealogies"("deletedAt");

-- CreateIndex
CREATE INDEX "branches_genealogyId_parentBranchId_idx" ON "branches"("genealogyId", "parentBranchId");

-- CreateIndex
CREATE INDEX "branches_genealogyId_orderIndex_idx" ON "branches"("genealogyId", "orderIndex");

-- CreateIndex
CREATE INDEX "branches_deletedAt_idx" ON "branches"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "branches_genealogyId_code_key" ON "branches"("genealogyId", "code");

-- CreateIndex
CREATE INDEX "genealogy_persons_personId_idx" ON "genealogy_persons"("personId");

-- CreateIndex
CREATE INDEX "genealogy_persons_genealogyId_branchId_generationIndex_idx" ON "genealogy_persons"("genealogyId", "branchId", "generationIndex");

-- CreateIndex
CREATE INDEX "genealogy_persons_genealogyId_generationIndex_idx" ON "genealogy_persons"("genealogyId", "generationIndex");

-- CreateIndex
CREATE INDEX "genealogy_persons_deletedAt_idx" ON "genealogy_persons"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "genealogy_persons_genealogyId_personId_key" ON "genealogy_persons"("genealogyId", "personId");

-- CreateIndex
CREATE INDEX "marriages_genealogyId_personAId_idx" ON "marriages"("genealogyId", "personAId");

-- CreateIndex
CREATE INDEX "marriages_genealogyId_personBId_idx" ON "marriages"("genealogyId", "personBId");

-- CreateIndex
CREATE INDEX "marriages_personAId_idx" ON "marriages"("personAId");

-- CreateIndex
CREATE INDEX "marriages_personBId_idx" ON "marriages"("personBId");

-- CreateIndex
CREATE INDEX "marriages_deletedAt_idx" ON "marriages"("deletedAt");

-- CreateIndex
CREATE INDEX "parent_child_relationships_genealogyId_parentId_idx" ON "parent_child_relationships"("genealogyId", "parentId");

-- CreateIndex
CREATE INDEX "parent_child_relationships_genealogyId_childId_idx" ON "parent_child_relationships"("genealogyId", "childId");

-- CreateIndex
CREATE INDEX "parent_child_relationships_parentId_idx" ON "parent_child_relationships"("parentId");

-- CreateIndex
CREATE INDEX "parent_child_relationships_childId_idx" ON "parent_child_relationships"("childId");

-- CreateIndex
CREATE INDEX "parent_child_relationships_marriageId_idx" ON "parent_child_relationships"("marriageId");

-- CreateIndex
CREATE INDEX "parent_child_relationships_deletedAt_idx" ON "parent_child_relationships"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "parent_child_relationships_genealogyId_parentId_childId_rel_key" ON "parent_child_relationships"("genealogyId", "parentId", "childId", "relationType");

-- CreateIndex
CREATE INDEX "sibling_relationships_genealogyId_personAId_idx" ON "sibling_relationships"("genealogyId", "personAId");

-- CreateIndex
CREATE INDEX "sibling_relationships_genealogyId_personBId_idx" ON "sibling_relationships"("genealogyId", "personBId");

-- CreateIndex
CREATE INDEX "sibling_relationships_deletedAt_idx" ON "sibling_relationships"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "sibling_relationships_genealogyId_personAId_personBId_key" ON "sibling_relationships"("genealogyId", "personAId", "personBId");

-- CreateIndex
CREATE INDEX "relationship_evidences_genealogyId_idx" ON "relationship_evidences"("genealogyId");

-- CreateIndex
CREATE INDEX "relationship_evidences_parentChildId_idx" ON "relationship_evidences"("parentChildId");

-- CreateIndex
CREATE INDEX "relationship_evidences_marriageId_idx" ON "relationship_evidences"("marriageId");

-- CreateIndex
CREATE INDEX "relationship_evidences_siblingId_idx" ON "relationship_evidences"("siblingId");

-- CreateIndex
CREATE UNIQUE INDEX "kinship_rule_sets_code_key" ON "kinship_rule_sets"("code");

-- CreateIndex
CREATE INDEX "kinship_rule_sets_scope_isActive_idx" ON "kinship_rule_sets"("scope", "isActive");

-- CreateIndex
CREATE INDEX "kinship_rule_sets_genealogyId_idx" ON "kinship_rule_sets"("genealogyId");

-- CreateIndex
CREATE INDEX "kinship_rule_sets_branchId_idx" ON "kinship_rule_sets"("branchId");

-- CreateIndex
CREATE INDEX "kinship_rules_ruleSetId_lineageSide_generationDelta_idx" ON "kinship_rules"("ruleSetId", "lineageSide", "generationDelta");

-- CreateIndex
CREATE INDEX "kinship_rules_ruleSetId_priority_idx" ON "kinship_rules"("ruleSetId", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "kinship_rules_ruleSetId_ruleKey_key" ON "kinship_rules"("ruleSetId", "ruleKey");

-- CreateIndex
CREATE INDEX "kinship_query_history_userId_createdAt_idx" ON "kinship_query_history"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "kinship_query_history_personAId_personBId_idx" ON "kinship_query_history"("personAId", "personBId");

-- CreateIndex
CREATE INDEX "approval_requests_genealogyId_status_createdAt_idx" ON "approval_requests"("genealogyId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "approval_requests_requesterId_status_idx" ON "approval_requests"("requesterId", "status");

-- CreateIndex
CREATE INDEX "approval_requests_entityType_entityId_idx" ON "approval_requests"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "approval_history_requestId_createdAt_idx" ON "approval_history"("requestId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_genealogyId_createdAt_idx" ON "audit_logs"("genealogyId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_entityType_entityId_createdAt_idx" ON "audit_logs"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_actorId_createdAt_idx" ON "audit_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "timeline_events_genealogyId_eventYear_idx" ON "timeline_events"("genealogyId", "eventYear");

-- CreateIndex
CREATE INDEX "timeline_events_personId_eventYear_idx" ON "timeline_events"("personId", "eventYear");

-- CreateIndex
CREATE INDEX "timeline_events_deletedAt_idx" ON "timeline_events"("deletedAt");

-- CreateIndex
CREATE INDEX "albums_genealogyId_visibility_idx" ON "albums"("genealogyId", "visibility");

-- CreateIndex
CREATE INDEX "albums_deletedAt_idx" ON "albums"("deletedAt");

-- CreateIndex
CREATE INDEX "media_genealogyId_visibility_idx" ON "media"("genealogyId", "visibility");

-- CreateIndex
CREATE INDEX "media_albumId_idx" ON "media"("albumId");

-- CreateIndex
CREATE INDEX "media_personId_idx" ON "media"("personId");

-- CreateIndex
CREATE INDEX "media_deletedAt_idx" ON "media"("deletedAt");

-- CreateIndex
CREATE INDEX "chat_attachments_mediaId_idx" ON "chat_attachments"("mediaId");

-- CreateIndex
CREATE UNIQUE INDEX "chat_attachments_messageId_mediaId_key" ON "chat_attachments"("messageId", "mediaId");

-- CreateIndex
CREATE INDEX "events_genealogyId_startsAt_idx" ON "events"("genealogyId", "startsAt");

-- CreateIndex
CREATE INDEX "events_genealogyId_calendar_eventMonth_eventDay_idx" ON "events"("genealogyId", "calendar", "eventMonth", "eventDay");

-- CreateIndex
CREATE INDEX "events_branchId_idx" ON "events"("branchId");

-- CreateIndex
CREATE INDEX "events_deletedAt_idx" ON "events"("deletedAt");

-- CreateIndex
CREATE INDEX "event_participants_userId_idx" ON "event_participants"("userId");

-- CreateIndex
CREATE INDEX "news_posts_genealogyId_isPinned_createdAt_idx" ON "news_posts"("genealogyId", "isPinned", "createdAt");

-- CreateIndex
CREATE INDEX "news_posts_deletedAt_idx" ON "news_posts"("deletedAt");

-- CreateIndex
CREATE INDEX "comments_postId_createdAt_idx" ON "comments"("postId", "createdAt");

-- CreateIndex
CREATE INDEX "comments_deletedAt_idx" ON "comments"("deletedAt");

-- CreateIndex
CREATE INDEX "conversations_genealogyId_idx" ON "conversations"("genealogyId");

-- CreateIndex
CREATE INDEX "conversations_branchId_idx" ON "conversations"("branchId");

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_persons" ADD CONSTRAINT "user_persons_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_persons" ADD CONSTRAINT "user_persons_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_persons" ADD CONSTRAINT "user_persons_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_identity_links" ADD CONSTRAINT "person_identity_links_sourcePersonId_fkey" FOREIGN KEY ("sourcePersonId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_identity_links" ADD CONSTRAINT "person_identity_links_targetPersonId_fkey" FOREIGN KEY ("targetPersonId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_identity_links" ADD CONSTRAINT "person_identity_links_proposedById_fkey" FOREIGN KEY ("proposedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "person_identity_links" ADD CONSTRAINT "person_identity_links_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogies" ADD CONSTRAINT "genealogies_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogies" ADD CONSTRAINT "genealogies_defaultRuleSetId_fkey" FOREIGN KEY ("defaultRuleSetId") REFERENCES "kinship_rule_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_parentBranchId_fkey" FOREIGN KEY ("parentBranchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branches" ADD CONSTRAINT "branches_headPersonId_fkey" FOREIGN KEY ("headPersonId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_persons" ADD CONSTRAINT "genealogy_persons_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_persons" ADD CONSTRAINT "genealogy_persons_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "genealogy_persons" ADD CONSTRAINT "genealogy_persons_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marriages" ADD CONSTRAINT "marriages_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marriages" ADD CONSTRAINT "marriages_personAId_fkey" FOREIGN KEY ("personAId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marriages" ADD CONSTRAINT "marriages_personBId_fkey" FOREIGN KEY ("personBId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marriages" ADD CONSTRAINT "marriages_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marriages" ADD CONSTRAINT "marriages_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_childId_fkey" FOREIGN KEY ("childId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_marriageId_fkey" FOREIGN KEY ("marriageId") REFERENCES "marriages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parent_child_relationships" ADD CONSTRAINT "parent_child_relationships_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sibling_relationships" ADD CONSTRAINT "sibling_relationships_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sibling_relationships" ADD CONSTRAINT "sibling_relationships_personAId_fkey" FOREIGN KEY ("personAId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sibling_relationships" ADD CONSTRAINT "sibling_relationships_personBId_fkey" FOREIGN KEY ("personBId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sibling_relationships" ADD CONSTRAINT "sibling_relationships_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sibling_relationships" ADD CONSTRAINT "sibling_relationships_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_evidences" ADD CONSTRAINT "relationship_evidences_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_evidences" ADD CONSTRAINT "relationship_evidences_parentChildId_fkey" FOREIGN KEY ("parentChildId") REFERENCES "parent_child_relationships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_evidences" ADD CONSTRAINT "relationship_evidences_marriageId_fkey" FOREIGN KEY ("marriageId") REFERENCES "marriages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_evidences" ADD CONSTRAINT "relationship_evidences_siblingId_fkey" FOREIGN KEY ("siblingId") REFERENCES "sibling_relationships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_evidences" ADD CONSTRAINT "relationship_evidences_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "relationship_evidences" ADD CONSTRAINT "relationship_evidences_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kinship_rule_sets" ADD CONSTRAINT "kinship_rule_sets_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kinship_rule_sets" ADD CONSTRAINT "kinship_rule_sets_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kinship_rule_sets" ADD CONSTRAINT "kinship_rule_sets_parentRuleSetId_fkey" FOREIGN KEY ("parentRuleSetId") REFERENCES "kinship_rule_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kinship_rules" ADD CONSTRAINT "kinship_rules_ruleSetId_fkey" FOREIGN KEY ("ruleSetId") REFERENCES "kinship_rule_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kinship_query_history" ADD CONSTRAINT "kinship_query_history_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kinship_query_history" ADD CONSTRAINT "kinship_query_history_personAId_fkey" FOREIGN KEY ("personAId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kinship_query_history" ADD CONSTRAINT "kinship_query_history_personBId_fkey" FOREIGN KEY ("personBId") REFERENCES "persons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_history" ADD CONSTRAINT "approval_history_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_history" ADD CONSTRAINT "approval_history_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "albums" ADD CONSTRAINT "albums_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "albums" ADD CONSTRAINT "albums_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_albumId_fkey" FOREIGN KEY ("albumId") REFERENCES "albums"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media" ADD CONSTRAINT "media_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_attachments" ADD CONSTRAINT "chat_attachments_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "chat_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_attachments" ADD CONSTRAINT "chat_attachments_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "media"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_participants" ADD CONSTRAINT "event_participants_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_participants" ADD CONSTRAINT "event_participants_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "news_posts" ADD CONSTRAINT "news_posts_genealogyId_fkey" FOREIGN KEY ("genealogyId") REFERENCES "genealogies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "news_posts" ADD CONSTRAINT "news_posts_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_postId_fkey" FOREIGN KEY ("postId") REFERENCES "news_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed Global RBAC Roles & Permissions for Genealogy features
INSERT INTO "roles" ("id", "name", "description", "isSystem", "updatedAt")
VALUES
    ('00000000-0000-4000-8000-000000000004', 'Biên tập viên gia phả', 'Biên soạn sổ gia phả, chi nhánh, hồ sơ tộc nhân, quan hệ huyết thống – hôn nhân, quy tắc xưng hô và tư liệu dòng họ', false, CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;

INSERT INTO "permissions" ("id", "action", "resource", "description", "updatedAt")
VALUES
    ('00000000-0000-4000-8000-000000000401', 'read', 'genealogies', 'Xem sổ gia phả, chi nhánh, phả đồ truyền thống và sơ đồ họ hàng', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000402', 'create', 'genealogies', 'Khởi tạo sổ gia phả mới cho dòng họ', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000403', 'update', 'genealogies', 'Cập nhật thông tin sổ gia phả, chi nhánh và ghi danh tộc nhân', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000404', 'delete', 'genealogies', 'Xóa chi nhánh hoặc gỡ hồ sơ cá nhân khỏi sổ gia phả', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000501', 'read', 'persons', 'Xem danh mục hồ sơ cá nhân, tiểu sử và liên kết danh tính', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000502', 'create', 'persons', 'Tạo hồ sơ cá nhân mới và đề xuất đối chiếu hồ sơ trùng', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000503', 'update', 'persons', 'Chỉnh sửa tiểu sử cá nhân và liên kết tài khoản thành viên', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000504', 'delete', 'persons', 'Lưu trữ ẩn hồ sơ cá nhân khỏi danh sách tra cứu', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000601', 'read', 'relationships', 'Xem quan hệ huyết thống cha mẹ – con, anh chị em và hôn nhân', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000602', 'create', 'relationships', 'Tạo quan hệ cha mẹ – con, hôn nhân, anh chị em và đính kèm tư liệu chứng cứ', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000603', 'update', 'relationships', 'Cập nhật thông tin quan hệ cha mẹ – con và hôn nhân', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000604', 'delete', 'relationships', 'Xóa quan hệ cha mẹ – con, hôn nhân và anh chị em', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000701', 'read', 'kinship', 'Tra cứu vai vế, xưng hô hai chiều và xem bộ quy tắc vùng miền', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000702', 'manage_rules', 'kinship', 'Thiết lập quy tắc xưng hô riêng cho từng dòng họ hoặc chi nhánh', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000801', 'read', 'approvals', 'Xem danh sách đề xuất bổ sung và chỉnh sửa gia phả', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000802', 'create', 'approvals', 'Gửi và rút lại đề xuất cập nhật thông tin gia phả', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000803', 'review', 'approvals', 'Phê duyệt hoặc từ chối các đề xuất thay đổi gia phả', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000901', 'read', 'content', 'Xem mốc lịch sử dòng họ, lịch giỗ tổ, sự kiện, bộ sưu tập và tư liệu', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000902', 'manage', 'content', 'Tạo và quản lý mốc lịch sử, sự kiện việc họ, bộ sưu tập và tư liệu lưu trữ', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000903', 'rsvp', 'content', 'Đăng ký xác nhận tham dự giỗ tổ và sự kiện dòng họ', CURRENT_TIMESTAMP),
    ('00000000-0000-4000-8000-000000000a01', 'read', 'audit', 'Xem nhật ký lịch sử thay đổi theo phạm vi phân quyền', CURRENT_TIMESTAMP)
ON CONFLICT ("resource", "action") DO NOTHING;

-- Grant system audit/read to system-admin (no genealogy permissions)
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" AS r
CROSS JOIN "permissions" AS p
WHERE r."name" = 'system-admin'
  AND p."resource" = 'audit'
  AND p."action" = 'read'
ON CONFLICT DO NOTHING;

-- Grant full genealogy permissions to admin
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" AS r
CROSS JOIN "permissions" AS p
WHERE r."name" = 'admin'
  AND (
    p."resource" IN ('genealogies', 'persons', 'relationships', 'kinship', 'approvals', 'content')
    OR (p."resource" = 'audit' AND p."action" = 'read')
  )
ON CONFLICT DO NOTHING;

-- Grant standard genealogy member permissions to user
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" AS r
CROSS JOIN "permissions" AS p
WHERE r."name" = 'user'
  AND (
    (p."resource" IN ('genealogies', 'persons', 'relationships', 'kinship', 'approvals', 'content') AND p."action" = 'read')
    OR (p."resource" = 'approvals' AND p."action" = 'create')
    OR (p."resource" = 'content' AND p."action" = 'rsvp')
  )
ON CONFLICT DO NOTHING;

-- Grant genealogy editing, chat, and notification permissions to Biên tập viên gia phả
INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" AS r
CROSS JOIN "permissions" AS p
WHERE r."name" = 'Biên tập viên gia phả'
  AND (
    (p."resource" = 'notifications' AND p."action" IN ('read', 'manage_devices'))
    OR (p."resource" = 'chat' AND p."action" IN ('read', 'send'))
    OR (p."resource" = 'genealogies' AND p."action" IN ('read', 'create', 'update'))
    OR (p."resource" = 'persons' AND p."action" IN ('read', 'create', 'update'))
    OR (p."resource" = 'relationships' AND p."action" IN ('read', 'create', 'update', 'delete'))
    OR (p."resource" = 'kinship' AND p."action" IN ('read', 'manage_rules'))
    OR (p."resource" = 'approvals' AND p."action" IN ('read', 'create'))
    OR (p."resource" = 'content' AND p."action" IN ('read', 'manage', 'rsvp'))
  )
ON CONFLICT DO NOTHING;

import { LivingStatus, MediaVisibility } from '@/generated/prisma/client';

/**
 * Checks whether a person profile, album, or media item is visible.
 * - Users with edit/manage permission (`canManage = true`) or the item's uploader can see all visibilities.
 * - Read-only users (`canManage = false`) can see PUBLIC and GENEALOGY items,
 *   while PRIVATE and ADMIN_ONLY items remain restricted.
 */
export function isVisibilityAllowed(
  visibility: MediaVisibility,
  canManage: boolean,
  isOwnerOrUploader = false,
): boolean {
  if (canManage || isOwnerOrUploader) return true;
  return visibility !== MediaVisibility.PRIVATE && visibility !== MediaVisibility.ADMIN_ONLY;
}

/**
 * Masks sensitive personal details of living persons (`LivingStatus.ALIVE`) when viewed
 * by users without person-editing privileges (`canViewSensitive = false`).
 */
export function sanitizeLivingPerson<
  T extends {
    livingStatus: string;
    notes?: null | string;
    birthDay?: null | number;
    biography?: null | string;
    birthMonth?: null | number;
    birthPlace?: null | string;
    occupation?: null | string;
    birthDateText?: null | string;
    historicalNotes?: null | string;
  },
>(person: T, canViewSensitive: boolean, hasDirectLink = false): T {
  if (canViewSensitive || hasDirectLink || person.livingStatus !== LivingStatus.ALIVE) {
    return person;
  }

  return {
    ...person,
    notes: null,
    birthDay: null,
    biography: null,
    birthMonth: null,
    birthPlace: null,
    occupation: null,
    birthDateText: null,
    historicalNotes: null,
  };
}

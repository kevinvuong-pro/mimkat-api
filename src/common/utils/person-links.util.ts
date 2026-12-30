export interface PersonLinksInput {
  allPersons?: boolean;
  personIds?: string[];
  personId?: null | string;
}

export interface ResolvedPersonLinks {
  allPersons: boolean;
  personIds: string[];
  primaryPersonId: null | string;
}

export function resolvePersonLinks(dto: PersonLinksInput): null | ResolvedPersonLinks {
  if (dto.allPersons === undefined && dto.personIds === undefined && dto.personId === undefined) {
    return null;
  }
  if (dto.allPersons) {
    return { personIds: [], allPersons: true, primaryPersonId: null };
  }
  const ids =
    dto.personIds !== undefined
      ? Array.from(new Set(dto.personIds))
      : dto.personId
        ? [dto.personId]
        : [];
  return {
    personIds: ids,
    allPersons: false,
    primaryPersonId: ids[0] ?? null,
  };
}

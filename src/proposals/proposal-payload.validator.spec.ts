import { BadRequestException } from '@nestjs/common';

import { ProposalType } from '@/generated/prisma/client';
import { validateProposalPayload } from '@/proposals/proposal-payload.validator';

describe('validateProposalPayload', () => {
  it('rejects UPDATE_PERSON with invalid month or orphan day without month', async () => {
    await expect(
      validateProposalPayload(ProposalType.UPDATE_PERSON, { birthMonth: 13 }, 'p1'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validateProposalPayload(ProposalType.UPDATE_PERSON, { birthDay: 15 }, 'p1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects UPDATE_PERSON when death year precedes birth year', async () => {
    await expect(
      validateProposalPayload(
        ProposalType.UPDATE_PERSON,
        { birthYear: 1990, deathYear: 1980, isDeceased: true },
        'p1',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects UPDATE_SPOUSE with invalid date range or clearing spouseName with null spousePersonId', async () => {
    await expect(
      validateProposalPayload(ProposalType.UPDATE_SPOUSE, { endYear: 2005, startYear: 2010 }, 'm1'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validateProposalPayload(
        ProposalType.UPDATE_SPOUSE,
        { spouseName: '   ', spousePersonId: null },
        'm1',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('accepts valid UPDATE_SPOUSE with chronological partial dates', async () => {
    const result = await validateProposalPayload(
      ProposalType.UPDATE_SPOUSE,
      { endYear: 2020, startYear: 2005, spouseName: 'Nguyen Thi B' },
      'm1',
    );
    expect(result.sanitized).toEqual({
      endYear: 2020,
      startYear: 2005,
      spouseName: 'Nguyen Thi B',
    });
  });
});

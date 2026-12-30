import { MilestoneType } from '@/generated/prisma/client';
import { MilestonesService } from '@/milestones/milestones.service';

describe('MilestonesService', () => {
  it('switches isLunar to false when updating from lunar-only to solar-only dates', async () => {
    const tx = {
      milestone: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ms-1',
          lunarDay: 15,
          isLunar: true,
          lunarMonth: 8,
          eventDay: null,
          eventYear: null,
          lunarYear: 2020,
          eventMonth: null,
          genealogyId: 'g1',
        }),
        update: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            id: 'ms-1',
            person: null,
            allPersons: false,
            relatedPersons: [],
            isLunar: data.isLunar,
            eventYear: data.eventYear,
          }),
        ),
      },
    };
    const prisma = { $transaction: jest.fn((fn) => fn(tx)) };
    const audit = { log: jest.fn() };
    const auth = { requireAdmin: jest.fn().mockResolvedValue({ role: 'ADMIN' }) };

    const service = new MilestonesService(prisma as never, audit as never, auth as never);
    const updated = await service.update('g1', 'ms-1', 'admin-1', {
      eventDay: null,
      lunarDay: null,
      eventYear: 2024,
      lunarYear: null,
      eventMonth: null,
      lunarMonth: null,
      type: MilestoneType.REUNION,
    });

    expect(updated.isLunar).toBe(false);
    expect(tx.milestone.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isLunar: false, eventYear: 2024 }),
      }),
    );
  });
});

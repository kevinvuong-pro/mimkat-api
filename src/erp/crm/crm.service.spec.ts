import { BadRequestException } from '@nestjs/common';

import { ErpCrmService } from '@/erp/crm/crm.service';
import { LeadStatus } from '@/generated/prisma/client';

describe('ErpCrmService lead lifecycle rules', () => {
  const makeMocks = () => {
    const tx: any = {
      lead: { update: jest.fn(), findUnique: jest.fn() },
    };
    const prisma: any = { $transaction: jest.fn((cb: any) => cb(tx)) };
    const audit: any = { log: jest.fn() };
    const sequences: any = { nextCode: jest.fn().mockResolvedValue('LD-2027-0001') };
    return { tx, service: new ErpCrmService(prisma, audit, sequences) };
  };

  it('blocks invalid lead status jump (NEW -> WON)', async () => {
    const { tx, service } = makeMocks();
    tx.lead.findUnique.mockResolvedValue({ id: 'l1', status: LeadStatus.NEW });

    await expect(
      service.transitionLeadStatus('u1', 'l1', { status: LeadStatus.WON }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('requires lostReason when transitioning to LOST', async () => {
    const { tx, service } = makeMocks();
    tx.lead.findUnique.mockResolvedValue({ id: 'l1', status: LeadStatus.CONTACTED });

    await expect(
      service.transitionLeadStatus('u1', 'l1', { status: LeadStatus.LOST }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

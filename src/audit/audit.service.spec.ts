import { AuditService } from '@/audit/audit.service';
import { AuditScope } from '@/generated/prisma/client';
import { runWithRequestContext } from '@/common/context/request-context';

describe('AuditService', () => {
  it('automatically populates ipAddress and userAgent from AsyncLocalStorage RequestContext', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'log-1' });
    const prisma = { auditLog: { create } };
    const service = new AuditService(prisma as never);

    await runWithRequestContext(
      { ipAddress: '203.0.113.42', userAgent: 'Mozilla/5.0 TestAgent' },
      () =>
        service.log({
          actorId: 'u1',
          entityType: 'ROLE',
          action: 'ROLE_UPDATED',
          scope: AuditScope.SYSTEM,
        }),
    );

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ipAddress: '203.0.113.42',
        userAgent: 'Mozilla/5.0 TestAgent',
      }),
    });
  });
});

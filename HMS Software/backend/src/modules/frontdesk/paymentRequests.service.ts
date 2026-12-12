import { Decimal } from '@prisma/client/runtime/library';
import { prisma } from '@/db/client';
import { NotFoundError, ValidationError } from '@/shared/errors/AppError';
import type { ListPaymentRequestsQuery, CollectPaymentRequestBody } from './paymentRequests.schemas';

import { admissionBillingService } from './admissionBilling.service';

const requestInclude = {
  admissionRecord: {
    select: {
      id: true,
      admissionNumber: true,
      status: true,
      department: { select: { id: true, name: true } },
      doctor: { select: { id: true, fullName: true } },
      panelPatient: { select: { id: true, fullName: true, mrNumber: true, phone: true } },
      selfPayEncounter: { select: { id: true, fullName: true, phone: true } },
    },
  },
  requestedBy: { select: { id: true, username: true, displayName: true } },
  paymentReceipts: { where: { isReversed: false } },
} as const;

/* Front Desk queue for `AdmissionPaymentRequest` — the Admission portal raises these (`POST /admissions/:id/request-advance`) but until now nothing let Front Desk see or collect against them (HMS_V7.2_NEW_REQUIREMENTS.md §3.3's "Admission Payment Requests" nav item). */
export const paymentRequestsService = {
  async listPaymentRequests(query: ListPaymentRequestsQuery) {
    return prisma.admissionPaymentRequest.findMany({
      where: query.status ? { status: query.status } : { status: { in: ['PENDING', 'PARTIALLY_FULFILLED'] } },
      include: requestInclude,
      orderBy: { requestedAt: 'desc' },
    });
  },

  async collectPaymentRequest(id: string, body: CollectPaymentRequestBody, actorId: string) {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
      const request = await tx.admissionPaymentRequest.findUnique({
        where: { id },
        include: { paymentReceipts: { where: { isReversed: false } } },
      });
      if (!request) throw new NotFoundError('Payment request not found');
      if (request.status === 'FULFILLED') throw new ValidationError('This payment request is already fulfilled');
      if (request.status === 'CANCELLED') throw new ValidationError('This payment request has been cancelled');

      const alreadyCollected = request.paymentReceipts.reduce((sum, r) => sum.plus(r.amount), new Decimal(0));
      const remaining = request.requestedAmount.minus(alreadyCollected);
      const amountDecimal = new Decimal(body.amount);

      if (amountDecimal.greaterThan(remaining)) {
        throw new ValidationError(
          `Amount cannot exceed the remaining requested balance (${remaining.toString()})`,
        );
      }

      const collection = await admissionBillingService.collectPaymentInTransaction(
        tx, request.admissionRecordId,
        { ...body, reference: body.reference ?? `Payment request ${request.id}` },
        actorId, request.id,
      );

      const newCollected = alreadyCollected.plus(amountDecimal);
      const newStatus = newCollected.greaterThanOrEqualTo(request.requestedAmount) ? 'FULFILLED' : 'PARTIALLY_FULFILLED';

      const updated = await tx.admissionPaymentRequest.update({
        where: { id },
        data: { status: newStatus },
        include: requestInclude,
      });

      return { request: updated, ...collection };
    });
    admissionBillingService.notifyPharmacyCollections(result.pharmacyNotifications);
    return { request: result.request, receipt: result.receipts[0], receipts: result.receipts };
  },
};

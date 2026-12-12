import { Decimal } from '@prisma/client/runtime/library';

export function invoicePaymentStatus(total: Decimal, paidTotal: Decimal) {
  return paidTotal.greaterThanOrEqualTo(total) ? 'PAID' as const
    : paidTotal.greaterThan(0) ? 'PARTIALLY_PAID' as const : 'UNPAID' as const;
}

export interface PayerSplit {
  panelPatientId?: string | null;
  corporatePanelId?: string | null;
  total: Decimal;
  patientShare: Decimal;
  panelReceivable: Decimal;
}

/* What the PATIENT owes on an invoice. `paidTotal` only ever holds patient cash — a company's share is realized separately through panel remittances — so for a correctly split panel invoice the patient's responsibility is the patient share, not the full total. Self-pay falls back to the full total. Company/panel receivables are NEVER added to patient responsibility. */
export function patientResponsibility(inv: PayerSplit): Decimal {
  const isPanel = Boolean(inv.panelPatientId || inv.corporatePanelId || inv.panelReceivable?.greaterThan(0));
  if (isPanel) {
    if (inv.patientShare && inv.panelReceivable && inv.patientShare.plus(inv.panelReceivable).equals(inv.total)) {
      return inv.patientShare;
    }
    return Decimal.max(new Decimal(0), inv.total.minus(inv.panelReceivable ?? 0));
  }
  return inv.total;
}

/** Invoice status from the patient's side (Paid / Partially Paid / Unpaid). */
export function patientPaymentStatus(inv: PayerSplit, paidTotal: Decimal) {
  return invoicePaymentStatus(patientResponsibility(inv), paidTotal);
}

/** Balance due from the patient on an invoice (Decimal >= 0). */
export function patientBalanceDue(inv: PayerSplit, paidTotal: Decimal): Decimal {
  const resp = patientResponsibility(inv);
  const diff = resp.minus(paidTotal);
  return diff.greaterThan(0) ? diff : new Decimal(0);
}

/* Resolves the true financial status, patient due, and panel due of an invoice, taking into account self-pay, panel patient share, payment refunds, and historical full refunds. Rules: 1) Payment refunds return collected cash, increasing patient balance due for active services. 2) Service cancellations / VOID zero out balance due. 3) Historical full refunds (where 100% of collections were refunded) are treated as REFUNDED with 0 due. 4) Panel / corporate receivables are strictly isolated and never included in patient outstanding. */
export function resolveInvoiceFinancialStatus(
  inv: PayerSplit & { status?: string | null },
  paidTotal: Decimal | number,
  paymentReceipts?: Array<{ amount: unknown; isReversed?: boolean }>
) {
  const total = new Decimal(inv.total || 0);
  const panelReceivable = new Decimal(inv.panelReceivable || 0);
  const resp = patientResponsibility({
    total,
    patientShare: new Decimal(inv.patientShare || 0),
    panelReceivable,
    panelPatientId: inv.panelPatientId,
    corporatePanelId: inv.corporatePanelId,
  });

  const receipts = paymentReceipts || [];
  let totalPositiveCollected = new Decimal(0);
  let totalRefunded = new Decimal(0);

  if (receipts.length > 0) {
    for (const r of receipts) {
      const amt = new Decimal(r.amount as any);
        if (amt.lt(0)) {
          // Negative refund receipt: counted exactly once as a refund
          totalRefunded = totalRefunded.plus(amt.abs());
        } else if (!r.isReversed && amt.gt(0)) {
          // Valid positive payment receipt
          totalPositiveCollected = totalPositiveCollected.plus(amt);
        }
        // If r.isReversed && amt.gt(0): voided positive receipt -> IGNORED (not refund, not collection)
      }
    } else if (paidTotal !== undefined && paidTotal !== null) {
      totalPositiveCollected = Decimal.max(new Decimal(0), new Decimal(paidTotal));
    }

    const netCollected = receipts.length > 0
      ? totalPositiveCollected.minus(totalRefunded)
      : new Decimal(paidTotal || 0);

    const isVoid = inv.status === 'VOID';
    const isFullyRefunded =
      totalPositiveCollected.gt(0) &&
      totalRefunded.gt(0) &&
      totalRefunded.gte(totalPositiveCollected) &&
      netCollected.lte(0);

    if (isVoid || isFullyRefunded) {
      return {
        status: ((isFullyRefunded || totalRefunded.gt(0) ? 'REFUNDED' : 'VOID') as 'REFUNDED' | 'VOID'),
        balanceDue: new Decimal(0),
        patientDue: new Decimal(0),
        panelDue: new Decimal(0),
        patientResponsibility: resp,
        isRefunded: isFullyRefunded || (totalRefunded.gt(0) && isVoid),
        isVoid,
        totalRefunded,
        totalPositiveCollected,
        netCollected,
        isAmbiguousHistorical: !isVoid && isFullyRefunded,
      };
    }

    // Active invoice: patient due is patientResponsibility minus netCollected
    const patientDue = Decimal.max(new Decimal(0), resp.minus(netCollected));
    const panelDue = Decimal.max(new Decimal(0), panelReceivable);

    let status: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' = 'UNPAID';
    if (patientDue.isZero()) {
      status = 'PAID';
    } else if (netCollected.gt(0)) {
      status = 'PARTIALLY_PAID';
    } else {
      status = 'UNPAID';
    }

    return {
      status,
      balanceDue: patientDue,
      patientDue,
      panelDue,
      patientResponsibility: resp,
      isRefunded: false,
      isVoid: false,
      totalRefunded,
      totalPositiveCollected,
      netCollected,
    };
  }

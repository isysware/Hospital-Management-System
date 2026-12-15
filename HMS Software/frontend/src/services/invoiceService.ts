import apiClient from './apiClient';
import { formatDisplayDate } from '../utils/dateConstants';
import { getPatientById } from './patientRegistryService';
import { queryClient, queryKeys } from '../queryClient';

/* Hospital Invoices / Billing API service. */

export type InvoiceStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'VOID' | 'REFUNDED';
export type EncounterType = 'OPD' | 'OBSERVATION' | 'EMERGENCY' | 'CUSTOM';
export type PaymentMethod = 'CASH' | 'CARD' | 'BANK' | 'ONLINE';

export interface InvoiceLine {
  billingSource?: string;
  id: string;
  serviceName: string;
  serviceCode: string;
  serviceCategory?: string;
  serviceStream?: string;
  departmentName?: string;
  fulfillmentOwnership?: string;
  discountAllowed?: boolean;
  quantity: number;
  rate: number;
  lineGross: number;
  discountAmount: number;
  discountReason: string;
  lineNet: number;
  performedByName: string;
}

export interface PaymentReceiptRow {
  id: string;
  receiptNumber: string;
  amount: number;
  method: PaymentMethod;
  reference: string;
  isReversed: boolean;
  paymentAccount?: string | null;
  collectedByName: string;
  collectedAt: string;
}

export interface InvoiceSummary {
  transactionId?: string;
  transactionType?: string;
  transactionAt?: string;
  transactionAtIso?: string;
  billingAmount?: number;
  grossAmount?: number;
  discountAmount?: number;
  collectedAmount?: number;
  receiptNumber?: string;
  receiptMethod?: string;
  receiptAccount?: string;
  receiptCollector?: string;
  id: string;
  invoiceNumber: string;
  sourceType: string;
  encounterType: EncounterType | null;
  status: InvoiceStatus;
  patientName: string;
  patientMr: string;
  patientWeight?: number | string | null;
  patientPhone?: string;
  patientCnic?: string;
  payerType: 'Corporate / Panel' | 'Self Pay';
  subtotal: number;
  discountTotal: number;
  total: number;
  paidTotal: number;
  balanceDue: number;
  patientShare: number;
  panelReceivable: number;
  /** True when at least one reversed (refund) receipt has been posted against this invoice. */
  hasRefund: boolean;
  /** Sum of reversed receipt amounts — what has actually been refunded, not the current balance. */
  refundedAmount: number;
  queueNumber?: string | null;
  queueSequence?: number | null;
  queueDate?: string | null;
  queueShiftId?: string | null;
  queueShiftCode?: string | null;
  queueShiftName?: string | null;
  panelName?: string;
  panelMemberId?: string;
  doctorId?: string | null;
  doctorName?: string;
  departmentName?: string;
  createdAt: string;
  createdAtIso: string;
}

export interface InvoiceDetail extends InvoiceSummary {
  admissionDepartmentName?: string;
  advancePaid: number;
  lines: InvoiceLine[];
  receipts: PaymentReceiptRow[];
  doctorName: string;
  rmoName?: string;
  departmentName: string;
  panelName: string;
  patientPhone?: string;
  patientGuardian?: string;
  patientGender?: string;
  patientAge?: number | string;
  patientCnic?: string;
  admissionNumber?: string;
  admissionMedicationMode?: 'SELF' | 'HOSPITAL_MANAGED';
  admissionEstimatedAmount?: number | null;
  wardName?: string;
  bedNumber?: string;
  patientWeight?: number | string;
  weightKg?: number | string;
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dateStr = formatDisplayDate(d);
  const timeStr = d.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' });
  return `${dateStr}, ${timeStr}`;
}

export function formatServiceName(name?: string | null): string {
  if (!name) return '';
  if (/ward\s*fixed(\s*\/\s*admission\s*fee)?/i.test(name)) {
    return 'Ward Price';
  }
  return name.replace(/\bward\s*fixed\b/gi, 'Ward Price');
}

export function formatServiceCode(code?: string | null): string {
  if (!code) return '';
  if (/^ward[-_]fixed/i.test(code) || code.includes('-DEL-') || /ward[-_]price/i.test(code)) {
    return '';
  }
  return code;
}

function resolveMrNumber(raw: Record<string, any>): string {
  if (raw.panelPatient?.mrNumber) return raw.panelPatient.mrNumber;
  if (raw.selfPayEncounter?.mrNumber) return raw.selfPayEncounter.mrNumber;
  if (raw.patient?.mrNumber) return raw.patient.mrNumber;
  if (raw.mrNumber) return raw.mrNumber;

  const encounterId = raw.panelPatientId || raw.selfPayEncounterId || raw.selfPayEncounter?.id;
  if (encounterId) {
    const fromRegistry = getPatientById(encounterId);
    if (fromRegistry?.mrNumber) return fromRegistry.mrNumber;
  }

  if (raw.selfPayEncounter?.id || raw.selfPayEncounterId) {
    const rawId = String(raw.selfPayEncounter?.id || raw.selfPayEncounterId || '');
    const cleanId = rawId.replace(/\D/g, '').slice(0, 6) || rawId.replace(/-/g, '').slice(0, 6).toUpperCase();
    return `MR-${cleanId.padStart(6, '0')}`;
  }

  return '';
}

function toInvoiceSummary(raw: Record<string, any>): InvoiceSummary {
  const isPanel = Boolean(raw.panelPatientId || raw.corporatePanelId || Number(raw.panelReceivable ?? 0) > 0);
  const patient = raw.panelPatient || raw.selfPayEncounter || raw.admissionRecord?.panelPatient || raw.admissionRecord?.selfPayEncounter;
  const admissionShift = raw.admissionRecord?.admissionShift;
  const patientPhone = patient?.phone || raw.patientPhone || raw.phone || '';
  const patientCnic = patient?.cnicOrPassport || raw.patientCnic || raw.cnicOrPassport || '';
  const doctor = raw.doctor || raw.appointment?.doctor || raw.admissionRecord?.doctor;
  const receipts: any[] = Array.isArray(raw.paymentReceipts) ? raw.paymentReceipts : [];
  const refundReceipts = receipts.filter((r) => Number(r.amount) < 0);
  const positiveReceipts = receipts.filter((r) => !r.isReversed && Number(r.amount) > 0);

  const totalRefunded = refundReceipts.reduce((sum, r) => sum + Math.abs(Number(r.amount ?? 0)), 0);
  const totalPositiveCollected = positiveReceipts.reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
  const netCollected = receipts.length > 0
    ? totalPositiveCollected - totalRefunded
    : Number(raw.paidTotal ?? 0);
  const paidTotal = Number(raw.paidTotal ?? netCollected);

  const total = Number(raw.total ?? 0);
  const panelReceivable = Number(raw.panelReceivable ?? 0);
  const rawPatientShare = raw.patientShare !== undefined && raw.patientShare !== null
    ? Number(raw.patientShare)
    : total - panelReceivable;
  const patientShare = rawPatientShare;

  const patientResponsibility = isPanel
    ? Math.max(0, Math.min(rawPatientShare, total - panelReceivable))
    : total;

  const isVoid = raw.status === 'VOID';
  const isFullyRefunded =
    raw.status === 'REFUNDED' ||
    raw.isRefunded ||
    (totalPositiveCollected > 0 && totalRefunded > 0 && totalRefunded >= totalPositiveCollected && netCollected <= 0);

  let balanceDue: number;
  let status: InvoiceStatus;

  if (isVoid || isFullyRefunded) {
    balanceDue = 0;
    status = isFullyRefunded || totalRefunded > 0 ? 'REFUNDED' : 'VOID';
  } else {
    balanceDue = Math.max(0, patientResponsibility - netCollected);
    if (balanceDue === 0) {
      status = 'PAID';
    } else if (netCollected > 0) {
      status = 'PARTIALLY_PAID';
    } else {
      status = 'UNPAID';
    }
  }

  return {
    transactionId: raw.transactionId,
    transactionType: raw.transactionType,
    transactionAt: formatTimestamp(raw.transactionAt),
    transactionAtIso: raw.transactionAt,
    billingAmount: raw.billingAmount,
    grossAmount: raw.grossAmount,
    discountAmount: raw.discountAmount,
    collectedAmount: raw.collectedAmount,
    receiptNumber: raw.transactionReceipt?.receiptNumber,
    receiptMethod: raw.transactionReceipt?.method,
    receiptAccount: raw.transactionReceipt?.paymentAccount,
    receiptCollector: raw.transactionReceipt?.collectedBy?.username,
    id: raw.id,
    invoiceNumber: raw.invoiceNumber,
    sourceType: raw.sourceType,
    encounterType: raw.encounterType || null,
    queueNumber: raw.queueNumber || null,
    queueSequence: raw.queueSequence || null,
    queueDate: raw.queueDate ? String(raw.queueDate).slice(0, 10) : null,
    // IPD invoices inherit the immutable intake shift from their admission;
    // OPD/queue invoices continue using their own queue shift snapshot.
    queueShiftId: raw.queueShiftId || raw.appointment?.queueShiftId || raw.admissionRecord?.admissionShiftId || null,
    queueShiftCode: raw.queueShiftCode || raw.appointment?.queueShiftCode || admissionShift?.code || null,
    queueShiftName: raw.queueShiftName || raw.appointment?.queueShiftName || admissionShift?.name || null,
    status,
    patientName: patient?.fullName || 'Walk-in Patient',
    patientMr: resolveMrNumber(raw),
    patientWeight: raw.patientWeight ?? raw.weightKg ?? raw.admissionRecord?.weightKg ?? raw.selfPayEncounter?.weightKg ?? raw.admissionRecord?.selfPayEncounter?.weightKg ?? null,
    patientPhone,
    patientCnic,
    payerType: isPanel ? 'Corporate / Panel' : 'Self Pay',
    subtotal: Number(raw.subtotal ?? 0),
    discountTotal: Number(raw.discountTotal ?? 0),
    total: Number(raw.total ?? 0),
    paidTotal,
    balanceDue, patientShare, panelReceivable,
    hasRefund: refundReceipts.length > 0 || isFullyRefunded,
    refundedAmount: totalRefunded,
    panelName: raw.corporatePanel?.organizationName || raw.panelPatient?.corporatePanel?.organizationName || raw.panelName || '',
    panelMemberId: raw.panelPatient?.panelMemberId || '',
    doctorId: doctor?.id || null,
    doctorName: doctor?.fullName || '',
    departmentName: raw.department?.name || '',
    createdAt: formatTimestamp(raw.createdAt),
    createdAtIso: raw.createdAt || '',
  };
}

function toInvoiceDetail(raw: Record<string, any>): InvoiceDetail {
  const admissionDoc = raw.admissionRecord?.doctor?.fullName;
  const firstLineDoctor = raw.lines?.[0]?.performedBy?.fullName;
  const doctor = raw.doctor?.fullName || raw.appointment?.doctor?.fullName || admissionDoc || firstLineDoctor || '';
  const admissionDept = raw.admissionRecord?.department?.name;
  const firstLineDept = raw.lines?.[0]?.serviceRate?.departmentName || '';
  const department = raw.department?.name || raw.appointment?.department?.name || admissionDept || firstLineDept || '';

  return {
    ...toInvoiceSummary(raw),
    admissionDepartmentName: admissionDept,
    doctorName: doctor,
    rmoName: raw.rmoName || raw.rmo?.fullName || raw.admissionRecord?.rmo?.fullName || undefined,
    departmentName: department,
    panelName: raw.panelPatient?.corporatePanel?.name || raw.panelPatient?.corporatePanel?.organizationName || '',
    patientPhone: raw.panelPatient?.primaryPhone || raw.selfPayEncounter?.phone || '',
    patientGuardian: raw.panelPatient?.fatherGuardianName || raw.selfPayEncounter?.guardianName || '',
    patientGender: raw.panelPatient?.gender || raw.selfPayEncounter?.gender || '',
    patientAge: raw.panelPatient?.age || (raw.selfPayEncounter?.dob ? Math.max(0, new Date().getFullYear() - new Date(raw.selfPayEncounter.dob).getFullYear()) : ''),
    patientCnic: raw.panelPatient?.cnic || raw.selfPayEncounter?.cnicOrPassport || '',
    admissionMedicationMode: raw.admissionRecord?.medicationMode,
    admissionNumber: raw.admissionRecord?.admissionNumber || undefined,
    admissionEstimatedAmount: raw.admissionRecord?.estimatedAmount != null ? Number(raw.admissionRecord.estimatedAmount) : null,
    advancePaid: (raw.paymentReceipts || []).filter((r: any) => r.admissionRecordId && !r.admissionPaymentRequestId && !r.isReversed && Number(r.amount) > 0).reduce((sum: number, r: any) => sum + Number(r.amount), 0),
    wardName: raw.admissionRecord?.bed?.room?.ward?.name || undefined,
    bedNumber: raw.admissionRecord?.bed?.bedNumber || undefined,
    patientWeight: raw.patientWeight ?? raw.admissionRecord?.weightKg ?? raw.weightKg ?? raw.weight ?? raw.selfPayEncounter?.weightKg ?? (() => {
      const allNotes = String(raw.notes || raw.admissionRecord?.notes || raw.appointment?.notes || '');
      const m = allNotes.match(/weight[:\s]+([0-9]+(?:\.[0-9]+)?(?:\s*kg)?)/i);
      return m ? m[1] : undefined;
    })(),
    weightKg: raw.weightKg ?? raw.patientWeight ?? raw.admissionRecord?.weightKg ?? raw.weight ?? raw.selfPayEncounter?.weightKg ?? undefined,
    lines: (raw.lines || []).filter((l: any) => raw.sourceType !== 'ADMISSION' || l.serviceRate?.code !== 'ADM-ADVANCE').map((l: any) => ({
      id: l.id,
      serviceName: l.descriptionSnapshot || formatServiceName(l.serviceRate?.name || '') || l.billingSource,
      billingSource: l.billingSource,
      serviceCode: formatServiceCode(l.serviceRate?.code || ''),
      serviceCategory: l.serviceRate?.category || '',
      serviceStream: l.serviceRate?.serviceStream || '',
      departmentName: l.serviceRate?.department?.name || '',
      fulfillmentOwnership: l.serviceRate?.department?.fulfillmentOwnership || '',
      discountAllowed: l.serviceRate?.discountAllowed !== false,
      quantity: Number(l.quantity ?? 1),
      rate: Number(l.rateSnapshot ?? 0),
      lineGross: Number(l.lineGross ?? 0),
      discountAmount: Number(l.discountAmount ?? 0),
      discountReason: l.discountReason || '',
      lineNet: Number(l.lineNet ?? 0),
      performedByName: l.performedBy?.fullName || '',
    })),
    receipts: (raw.paymentReceipts || []).map((r: any) => ({
      id: r.id,
      receiptNumber: r.receiptNumber,
      amount: Number(r.amount ?? 0),
      method: r.method,
      reference: r.referenceNote || '',
      isReversed: !!r.isReversed,
      paymentAccount: r.paymentAccount,
      collectedByName: r.collectedBy?.displayName || r.collectedBy?.username || '',
      collectedAt: formatTimestamp(r.collectedAt),
    })),
  };
}

export const fetchInvoicesOptions = (params?: {
  status?: InvoiceStatus;
  transactions?: boolean;
  encounterType?: EncounterType;
  sourceType?: 'APPOINTMENT' | 'WALK_IN' | 'ADMISSION';
  date?: string;
  search?: string;
  /** Server-side record-type filters — hold across the whole table, not just the latest-100 default window. */
  hasDiscount?: boolean;
  hasRefund?: boolean;
  hasPayment?: boolean;
  hasOutstandingBalance?: boolean;
  isPanel?: 'true' | 'false';
  corporatePanelId?: string;
  panelPatientId?: string;
  doctorStaffId?: string;
  shiftId?: string;
}) => ({
    queryKey: queryKeys.invoices.list(params || {}), staleTime: 15_000,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {

  const res = await apiClient.get<{ data: Record<string, any>[] }>('/invoices', { params, signal });
  const invoices = res.data.data.map(toInvoiceSummary);
      return invoices;
    },
  });

export async function fetchInvoices(params?: {
  status?: InvoiceStatus;
  transactions?: boolean;
  encounterType?: EncounterType;
  sourceType?: 'APPOINTMENT' | 'WALK_IN' | 'ADMISSION';
  date?: string;
  search?: string;
  /** Server-side record-type filters — hold across the whole table, not just the latest-100 default window. */
  hasDiscount?: boolean;
  hasRefund?: boolean;
  hasPayment?: boolean;
  hasOutstandingBalance?: boolean;
  isPanel?: 'true' | 'false';
  corporatePanelId?: string;
  panelPatientId?: string;
  doctorStaffId?: string;
  shiftId?: string;
}): Promise<InvoiceSummary[]> {
  // Cache invoice lists with 15s staleTime (billing changes frequently)

  return await queryClient.fetchQuery(fetchInvoicesOptions(params));
}

export const fetchInvoiceDetailOptions = (id: string) => ({
    queryKey: queryKeys.invoices.detail(id), staleTime: 15_000,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {

  const res = await apiClient.get<{ data: Record<string, any> }>(`/invoices/${id}`, { signal });
  const detail = toInvoiceDetail(res.data.data);
      return detail;
    },
  });

export async function fetchInvoiceDetail(id: string): Promise<InvoiceDetail> {

  return await queryClient.fetchQuery(fetchInvoiceDetailOptions(id));
}

export async function fetchReceipt(invoiceId: string): Promise<Record<string, any>> {
  const res = await apiClient.get<{ data: Record<string, any> }>(`/invoices/${invoiceId}/receipt`);
  return res.data.data;
}

export async function addServiceLine(
  invoiceId: string,
  values: { serviceRateId: string; quantity: number; performedByStaffId?: string },
): Promise<void> {
  await apiClient.post(`/invoices/${invoiceId}/lines`, values);
  // Invalidate invoice detail + list; total/status changes

}

export async function applyDiscount(
  invoiceId: string,
  values: { lineItemId?: string; discountPercent?: number; discountAmount?: number; discountReason: string },
): Promise<void> {
  await apiClient.post(`/invoices/${invoiceId}/discounts`, values);

}

export async function collectPayment(
  invoiceId: string,
  values: { amount: number; paymentMethod: PaymentMethod; reference?: string; requestKey: string; paymentAccount?: string },
): Promise<{ receipt: any; invoice: any }> {
  const res = await apiClient.post<{ data: { receipt: any; invoice: any } }>(`/invoices/${invoiceId}/payments`, values);
  // Payment changes balance + status — invalidate aggressively (financial mutation)

  return res.data?.data;
}

export async function refundPayment(
  invoiceId: string,
  values: { paymentReceiptId?: string; amount: number; refundMethod: PaymentMethod; reason: string; requestKey: string; paymentAccount?: string },
): Promise<void> {
  await apiClient.post(`/invoices/${invoiceId}/refund`, values);

}

export interface CreateEncounterFormValues {
  encounterType: EncounterType;
  panelPatientId?: string;
  selfPayEncounterId?: string;
  weightKg?: number;
  newSelfPayPatient?: {
    fullName: string;
    guardianName?: string;
    gender?: string;
    dob?: string;
    cnicOrPassport?: string;
    phone?: string;
    address?: string;
    weightKg?: number;
  };
  departmentId?: string;
  doctorStaffId?: string;
  rmoStaffId?: string;
  notes?: string;
  /** Case authorization/guarantee — required by the backend when the selected panel company's `authorizationRequired` policy is on (panel.md §15 backlog item 2). */
  authorizationNumber?: string;
  authorizationLimit?: number;
  authorizationValidUntil?: string;
}

/** `POST /encounters` — Walk-In / Encounter Intake (OPD/Observation/Emergency), creates the invoice shell. */
export async function createEncounter(values: CreateEncounterFormValues): Promise<InvoiceDetail> {
  const res = await apiClient.post<{ data: Record<string, any> }>('/encounters', {
    encounterType: values.encounterType,
    panelPatientId: values.panelPatientId || undefined,
    selfPayEncounterId: values.selfPayEncounterId || undefined,
    weightKg: values.weightKg,
    newSelfPayPatient: values.newSelfPayPatient || undefined,
    departmentId: values.departmentId || undefined,
    doctorStaffId: values.doctorStaffId || undefined,
    rmoStaffId: values.rmoStaffId || undefined,
    notes: values.notes?.trim() || undefined,
    authorizationNumber: values.authorizationNumber?.trim() || undefined,
    authorizationLimit: values.authorizationLimit,
    authorizationValidUntil: values.authorizationValidUntil || undefined,
  });
  // New encounter = new invoice → invalidate the invoice list

  return toInvoiceDetail(res.data.data);
}

export async function updateInvoiceWeight(invoiceId: string, weightKg: number): Promise<void> {
  await apiClient.patch(`/invoices/${invoiceId}/weight`, { weightKg });
}

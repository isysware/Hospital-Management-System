import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, Wallet, Printer, FileCheck2, Receipt, CheckCircle2, Calendar, Filter, Clock } from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { NumberInput, Select, TextInput } from '../../../components/forms/FormControls';
import { PanelBadge } from '../../../components/common/PanelBadge';
import { formatPKR } from '../../../utils/formatters';
import { formatDisplayDate } from '../../../utils/dateConstants';
import { useToast } from '../../../context/ToastContext';
import { dischargeAdmission, fetchAdmissionDetail } from '../../../services/admissionService';
import { getAllPatients, primePatientRegistryCache } from '../../../services/patientRegistryService';
import {
  fetchAdmissionLedger,
  collectAdmissionPayment,
  generateFinalBill,
  AdmissionLedger,
  PaymentMethod,
} from '../../../services/admissionBillingService';
import { getHospitalProfile } from '../../../services/hospitalProfileService';

const PAYMENT_METHODS: { label: string; value: PaymentMethod }[] = [
  { label: 'Cash', value: 'CASH' },
  { label: 'Card', value: 'CARD' },
  { label: 'Bank Transfer', value: 'BANK' },
  { label: 'Online', value: 'ONLINE' },
];

function toLocalDateKey(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

interface AdmissionLedgerModalProps {
  admissionId: string;
  onClose: () => void;
  onChanged?: () => void;
  readOnly?: boolean;
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${formatDisplayDate(d)}, ${d.toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' })}`;
}

function openPrintWindow(title: string, bodyHtml: string) {
  const printWindow = window.open('', '_blank', 'width=850,height=750');
  if (!printWindow) {
    window.print();
    return;
  }
  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>${title}</title>
        <style>
          @page { size: A4 portrait; margin: 8mm 10mm 10mm 10mm; }
          * { box-sizing: border-box; }
          body { font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; margin: 0; color: #0f172a; font-size: 10px; font-weight: 500; line-height: 1.35; -webkit-font-smoothing: antialiased; }
          .header { text-align: center; border-bottom: 2px solid #08775A; padding-bottom: 6px; margin-bottom: 8px; }
          .header h1 { margin: 0; font-size: 17px; color: #08775A; font-weight: 700; line-height: 1.2; }
          .header p { margin: 1.5px 0; color: #475569; font-size: 9.5px; font-weight: 600; }
          .banner { text-align: center; background: #fffbeb; border: 1px solid #fcd34d; color: #92400e; font-weight: 800; font-size: 10px; padding: 4px; border-radius: 4px; margin-bottom: 8px; letter-spacing: 0.3px; }
          .meta-grid { display: flex; justify-content: space-between; margin-bottom: 8px; background: #f8fafc; padding: 7px 10px; border-radius: 6px; border: 1px solid #e2e8f0; }
          .meta-col { flex: 1; font-size: 9.5px; min-width: 0; }
          .meta-row { margin-bottom: 3px; }
          .meta-label { font-weight: 700; color: #475569; width: 100px; display: inline-block; font-size: 9px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 8px; table-layout: fixed; }
          th { background: #f1f5f9; text-align: left; padding: 4px 6px; border-bottom: 2px solid #cbd5e1; font-size: 8.5px; text-transform: uppercase; color: #334155; font-weight: 700; }
          td { padding: 4px 6px; border-bottom: 1px solid #e2e8f0; font-size: 9.5px; font-weight: 600; line-height: 1.25; }
          tr { page-break-inside: avoid; break-inside: avoid; }
          .text-right { text-align: right; }
          .summary-box { width: 300px; margin-left: auto; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px; background: #f8fafc; page-break-inside: avoid; break-inside: avoid; }
          .summary-row { display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 9.5px; font-weight: 600; color: #475569; }
          .summary-row span.val { font-weight: 700; color: #0f172a; }
          .footer { text-align: center; font-size: 8.5px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 6px; margin-top: 10px; page-break-inside: avoid; break-inside: avoid; }
        </style>
      </head>
      <body>${bodyHtml}
        <div class="footer"><p>CH Sharif and Saeed Hospital — System-generated document.</p></div>
      </body>
    </html>
  `);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
    printWindow.close();
  }, 350);
}

function ledgerHeaderHtml(ledger: AdmissionLedger, bannerText: string, docLabel: string, docNumber?: string | null) {
  return `
    <div class="header">
      ${getHospitalProfile().logo ? `<img src="${getHospitalProfile().logo}" style="height: 48px; max-width: 130px; object-fit: contain; margin-bottom: 6px; display: block; margin-left: auto; margin-right: auto;" />` : ''}
      <h1>${getHospitalProfile().name || 'CH Sharif and Saeed Hospital'}</h1>
      <p>${docLabel}${docNumber ? ` — ${docNumber}` : ''}</p>
    </div>
    <div class="banner">${bannerText}</div>
    <div class="meta-grid">
      <div class="meta-col">
        <div class="meta-row"><span class="meta-label">Admission #:</span> <strong>${ledger.admissionNumber}</strong></div>
        <div class="meta-row"><span class="meta-label">Admitted:</span> ${formatTimestamp(ledger.admittedAt)}</div>
        <div class="meta-row"><span class="meta-label">Ward/Room/Bed:</span> ${[ledger.ward, ledger.room, ledger.bed].filter(Boolean).join(' / ') || '—'}</div>
      </div>
      <div class="meta-col">
        <div class="meta-row"><span class="meta-label">Patient:</span> <strong>${ledger.patientName}</strong></div>
        <div class="meta-row"><span class="meta-label">MR #:</span> ${ledger.patientMrNumber || '—'}</div>
        <div class="meta-row"><span class="meta-label">Admission Department:</span> ${ledger.departmentName || 'Not assigned'}</div>
        <div class="meta-row"><span class="meta-label">Payer:</span> ${ledger.payerType === 'PANEL' ? `Corporate / Panel${ledger.panelName ? ` (${ledger.panelName})` : ''}` : 'Self-Pay'}</div>
      </div>
    </div>
  `;
}

function ledgerTableHtml(
  ledger: AdmissionLedger,
  entriesToPrint: AdmissionLedger['entries'] = ledger.entries,
  periodInfo?: { label: string; periodCharges: number; periodPaid: number; periodDue: number } | null,
) {
  const isFiltered = !!periodInfo;
  return `
    <table>
      <thead>
        <tr>
          <th>Date/Time</th><th>Service / Procedure</th><th>Department</th>
          <th class="text-right">Qty</th><th class="text-right">Rate</th>
          <th class="text-right">Total Amount</th><th class="text-right">Paid</th><th class="text-right">Due</th><th>Status</th>
        </tr>
      </thead>
      <tbody>
        ${entriesToPrint.length === 0 ? `
          <tr>
            <td colspan="9" style="text-align: center; color: #64748b; padding: 18px;">No charges or services recorded for this period.</td>
          </tr>
        ` : entriesToPrint
          .map((e) => {
            const isSelf = e.status === 'SELF' || (e.debit === 0 && (e.description?.includes('Self-Arranged') || e.description?.includes('Self Arranged')));
            return `
          <tr>
            <td>${formatTimestamp(e.date)}</td>
            <td><strong>${e.type}</strong>${e.description && e.description !== e.type ? `<br><small style="color:#64748b">${e.description}</small>` : ''}</td>
            <td>${e.department || '—'}</td>
            <td class="text-right">${e.qty ?? 1}</td>
            <td class="text-right">${e.rate != null ? formatPKR(e.rate) : '—'}</td>
            <td class="text-right">
              <strong>${formatPKR(e.debit)}</strong>
              ${(e.discountAmount ?? 0) > 0 ? `<br><small style="color:#b45309;font-size:9.5px;">(-${formatPKR(e.discountAmount!)} disc)</small>` : ''}
            </td>
            <td class="text-right" style="color:${isSelf ? '#475569' : (e.paidAmount ?? e.credit) > 0 ? '#047857' : '#e11d48'};font-weight:bold;">
              ${isSelf ? 'Self Managed' : (e.paidAmount ?? e.credit) > 0 ? formatPKR(e.paidAmount ?? e.credit) : 'PKR 0'}
            </td>
            <td class="text-right" style="color:${isSelf ? '#64748b' : (e.dueAmount ?? Math.max(0, e.debit - e.credit)) > 0 ? '#e11d48' : '#64748b'};font-weight:bold;">
              ${isSelf ? 'PKR 0' : (e.dueAmount ?? Math.max(0, e.debit - e.credit)) > 0 ? formatPKR(e.dueAmount ?? Math.max(0, e.debit - e.credit)) : 'PKR 0'}
            </td>
            <td><strong>${isSelf ? 'SELF ARRANGED' : (e.status || ((e.dueAmount ?? Math.max(0, e.debit - e.credit)) <= 0 ? 'PAID' : 'UNPAID'))}</strong></td>
          </tr>
        `;
          })
          .join('')}
      </tbody>
    </table>
    <div class="summary-box">
      ${isFiltered ? `
        <div style="font-size: 11px; font-weight: bold; color: #08775A; border-bottom: 1px dashed #cbd5e1; padding-bottom: 4px; margin-bottom: 6px;">
          PERIOD SUMMARY: ${periodInfo.label.toUpperCase()}
        </div>
        <div class="summary-row"><span>Period Charges</span><span class="val">${formatPKR(periodInfo.periodCharges)}</span></div>
        <div class="summary-row"><span>Period Paid</span><span class="val" style="color: #047857;">${formatPKR(periodInfo.periodPaid)}</span></div>
        <div class="summary-row"><span>Period Balance Due</span><span class="val" style="color: ${periodInfo.periodDue > 0 ? '#e11d48' : '#047857'};">${formatPKR(periodInfo.periodDue)}</span></div>
        <div style="border-top: 1px solid #cbd5e1; margin-top: 6px; padding-top: 6px; font-size: 10px; font-weight: bold; color: #64748b; text-transform: uppercase;">Overall Admission Totals</div>
      ` : ''}
      <div class="summary-row"><span>Total Charges</span><span class="val">${formatPKR(ledger.summary.totalCharges)}</span></div>
      <div class="summary-row"><span>Total Paid</span><span class="val">${formatPKR(ledger.summary.totalPaid)}</span></div>
      <div class="summary-row"><span>Available Advance / Credit</span><span class="val">${formatPKR(ledger.summary.availableCredit)}</span></div>
      <div class="summary-row"><span>Outstanding Balance</span><span class="val" style="color: ${ledger.summary.outstandingBalance > 0 ? '#e11d48' : '#047857'};">${formatPKR(ledger.summary.outstandingBalance)}</span></div>
    </div>
  `;
}

/* The Admission Patient Record — the patient's ONE running Admission Ledger (source-of-truth: the user's admission ledger spec §3/§4). Every inpatient charge (regardless of department) and every payment (allocated or a pure advance/deposit) shows here chronologically with a running balance — never a new patient-facing invoice per charge (§1/§5/§6). */
export const AdmissionLedgerModal: React.FC<AdmissionLedgerModalProps> = ({ admissionId, onClose, onChanged, readOnly = false }) => {
  const toast = useToast();
  const [ledger, setLedger] = useState<AdmissionLedger | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [amount, setAmount] = useState<number | ''>('');
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [reference, setReference] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingBill, setIsGeneratingBill] = useState(false);
  const [isDischarging, setIsDischarging] = useState(false);

  const load = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      if (!readOnly && !getAllPatients().length) {
        await primePatientRegistryCache();
      }
      const data = await fetchAdmissionLedger(admissionId, readOnly);
      
      // Always guarantee MR number matches the invoice and master patient registry
      let realMr: string | null = null;
      if (data.patientName) {
        const found = getAllPatients().find(
          (p) => p.fullName?.trim().toLowerCase() === data.patientName.trim().toLowerCase(),
        );
        if (found?.mrNumber) {
          realMr = found.mrNumber;
        }
      }
      if (!realMr) {
        try {
          const detail = await fetchAdmissionDetail(admissionId);
          if (detail?.patientMrNumber) {
            realMr = detail.patientMrNumber;
          }
        } catch {
          // ignore
        }
      }
      if (realMr) {
        data.patientMrNumber = realMr;
      }
      setLedger(data);
      // Auto-default amount to remaining outstanding balance so officer can simply click collect
      if (data?.summary?.outstandingBalance && data.summary.outstandingBalance > 0) {
        setAmount(data.summary.outstandingBalance);
      } else {
        setAmount('');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load admission ledger.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admissionId]);

  const handleCollectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    setFormError(null);
    if (!amount || Number(amount) <= 0) {
      setFormError('Enter a valid amount.');
      return;
    }
    setIsSaving(true);
    try {
      const result = await collectAdmissionPayment(admissionId, {
        amount: Number(amount),
        paymentMethod: method,
        reference: reference.trim() || undefined,
      });
      if ((result as any)?.isDischarged) {
        toast.success(`Collected ${formatPKR(Number(amount))}. All clearances satisfied — Patient fully discharged & bed freed!`);
      } else {
        toast.success(`Collected ${formatPKR(Number(amount))}. Receipt posted to the admission ledger.`);
      }
      if (ledger) {
        openPrintWindow(
          'Payment Receipt',
          `${ledgerHeaderHtml(ledger, 'PAYMENT RECEIPT', 'Payment Receipt')}
           <div class="summary-box">
             <div class="summary-row"><span>Amount Received</span><span class="val">${formatPKR(Number(amount))}</span></div>
             <div class="summary-row"><span>Method</span><span class="val">${method}</span></div>
             ${reference.trim() ? `<div class="summary-row"><span>Reference</span><span class="val">${reference.trim()}</span></div>` : ''}
           </div>`,
        );
      }
      setAmount('');
      setReference('');
      await load();
      onChanged?.();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to collect payment.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleFinalDischarge = async () => {
    if (readOnly) return;
    setIsDischarging(true);
    try {
      await dischargeAdmission(admissionId);
      toast.success(`${ledger?.patientName || 'Patient'} discharged successfully. Bed freed to AVAILABLE.`);
      await load();
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to finalize discharge.');
    } finally {
      setIsDischarging(false);
    }
  };

  const [dateFilter, setDateFilter] = useState<'ALL' | 'TODAY' | 'DAY_WISE' | 'CUSTOM'>('ALL');
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [customStartDate, setCustomStartDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [customEndDate, setCustomEndDate] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const filterPeriodLabel = useMemo(() => {
    if (dateFilter === 'TODAY') {
      return `Today (${formatDisplayDate(new Date())})`;
    }
    if (dateFilter === 'DAY_WISE') {
      return selectedDate ? `Day: ${formatDisplayDate(new Date(selectedDate + 'T00:00:00'))}` : 'Selected Day';
    }
    if (dateFilter === 'CUSTOM') {
      const fromStr = customStartDate ? formatDisplayDate(new Date(customStartDate + 'T00:00:00')) : 'Start';
      const toStr = customEndDate ? formatDisplayDate(new Date(customEndDate + 'T00:00:00')) : 'Now';
      return `${fromStr} to ${toStr}`;
    }
    return 'All Time (Full Ledger)';
  }, [dateFilter, selectedDate, customStartDate, customEndDate]);

  const filteredEntries = useMemo(() => {
    if (!ledger) return [];
    if (dateFilter === 'ALL') return ledger.entries;

    const todayKey = toLocalDateKey(new Date().toISOString());

    return ledger.entries.filter((e) => {
      const entryDate = toLocalDateKey(e.date);
      if (!entryDate) return false;

      if (dateFilter === 'TODAY') {
        return entryDate === todayKey;
      }
      if (dateFilter === 'DAY_WISE') {
        return entryDate === selectedDate;
      }
      if (dateFilter === 'CUSTOM') {
        const from = customStartDate || '1970-01-01';
        const to = customEndDate || '2099-12-31';
        return entryDate >= from && entryDate <= to;
      }
      return true;
    });
  }, [ledger, dateFilter, selectedDate, customStartDate, customEndDate]);

  const filteredTotals = useMemo(() => {
    const periodCharges = filteredEntries.reduce((sum, e) => sum + (e.debit || 0), 0);
    const periodPaid = filteredEntries.reduce((sum, e) => sum + (e.paidAmount != null ? e.paidAmount : (e.credit || 0)), 0);
    const periodDue = filteredEntries.reduce((sum, e) => {
      const isSelf = e.status === 'SELF' || (e.debit === 0 && (e.description?.includes('Self-Arranged') || e.description?.includes('Self Arranged')));
      if (isSelf) return sum;
      const due = e.dueAmount != null ? e.dueAmount : Math.max(0, (e.debit || 0) - (e.credit || 0));
      return sum + due;
    }, 0);

    return { periodCharges, periodPaid, periodDue };
  }, [filteredEntries]);

  const filteredReceipts = useMemo(() => {
    if (!ledger?.receipts) return [];
    if (dateFilter === 'ALL') return ledger.receipts;
    const todayKey = toLocalDateKey(new Date().toISOString());

    return ledger.receipts.filter((r) => {
      const rDate = toLocalDateKey(r.collectedAt);
      if (!rDate) return false;
      if (dateFilter === 'TODAY') return rDate === todayKey;
      if (dateFilter === 'DAY_WISE') return rDate === selectedDate;
      if (dateFilter === 'CUSTOM') {
        const from = customStartDate || '1970-01-01';
        const to = customEndDate || '2099-12-31';
        return rDate >= from && rDate <= to;
      }
      return true;
    });
  }, [ledger, dateFilter, selectedDate, customStartDate, customEndDate]);

  const handlePrintStatement = () => {
    if (!ledger) return;
    const isFiltered = dateFilter !== 'ALL';
    const bannerText = isFiltered
      ? `RUNNING / INTERIM STATEMENT — ${filterPeriodLabel.toUpperCase()}`
      : 'RUNNING / INTERIM STATEMENT — NOT FINAL INVOICE';
    const docLabel = isFiltered
      ? `Running Statement (${filterPeriodLabel})`
      : 'Running / Interim Statement';

    openPrintWindow(
      'Running Statement',
      `${ledgerHeaderHtml(ledger, bannerText, docLabel)}${ledgerTableHtml(
        ledger,
        filteredEntries,
        isFiltered
          ? {
              label: filterPeriodLabel,
              periodCharges: filteredTotals.periodCharges,
              periodPaid: filteredTotals.periodPaid,
              periodDue: filteredTotals.periodDue,
            }
          : null,
      )}`,
    );
  };

  const handleGenerateFinalBill = async () => {
    if (readOnly) return;
    setIsGeneratingBill(true);
    try {
      const result = await generateFinalBill(admissionId);
      setLedger(result);
      toast.success(`Final Bill ${result.finalBillNumber} generated.`);
      openPrintWindow(
        'Final Bill',
        `${ledgerHeaderHtml(result, 'FINAL BILL / FINANCIAL CLOSURE STATEMENT', 'Final Bill', result.finalBillNumber)}${ledgerTableHtml(result)}`,
      );
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to generate final bill.');
    } finally {
      setIsGeneratingBill(false);
    }
  };

  const wardRoomBed = useMemo(
    () => (ledger ? [ledger.ward, ledger.room, ledger.bed].filter(Boolean).join(' / ') || '—' : '—'),
    [ledger],
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={ledger ? `Admission Record — ${ledger.admissionNumber}` : 'Admission Record'}
      subtitle="Running Admission Ledger — one continuous financial history for this admission."
      maxWidth="5xl"
    >
      {isLoading ? (
        <div className="p-8 flex items-center justify-center gap-2 text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="text-xs">Loading ledger…</span>
        </div>
      ) : loadError ? (
        <div className="p-6 flex flex-col items-center gap-2 text-center">
          <AlertCircle className="h-5 w-5 text-rose-500" />
          <p className="text-xs text-rose-700 font-medium">{loadError}</p>
          <button type="button" onClick={load} className="mt-1 text-xs font-semibold text-[#08775A] hover:underline">Retry</button>
        </div>
      ) : ledger ? (
        <div className="space-y-4">
          {/* Header Info Banner */}
          <div className="bg-slate-50/90 rounded-xl border border-slate-200/90 p-4 shadow-2xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div className="space-y-1">
                <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">Patient</span>
                <span className="font-bold text-slate-900 text-sm block truncate" title={ledger.patientName}>{ledger.patientName}</span>
                <span className="font-mono text-[11px] font-semibold text-slate-600 block">MR: {ledger.patientMrNumber || '—'}</span>
              </div>
              <div className="space-y-1">
                <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">Payer / Coverage</span>
                <div>
                  {ledger.payerType === 'PANEL' ? (
                    <PanelBadge label={ledger.panelName || 'Panel'} />
                  ) : (
                    <span className="inline-block px-2.5 py-0.5 rounded text-[10px] font-bold bg-slate-200/80 text-slate-700 border border-slate-300">
                      Self-Pay
                    </span>
                  )}
                </div>
                <div className="pt-0.5">
                  <span className={`inline-block px-2.5 py-0.5 rounded text-[10px] font-bold ${
                    ledger.status === 'DISCHARGED'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : ledger.status === 'DISCHARGE_PENDING'
                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                        : 'bg-blue-100 text-blue-800 border border-blue-200'
                  }`}>
                    {ledger.status.replace(/_/g, ' ')}
                  </span>
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">Department</span>
                <span className="font-semibold text-slate-800 text-xs block">{ledger.departmentName || 'Not assigned'}</span>
                <span className="text-[10.5px] text-slate-500 block">
                  Admitted: {formatTimestamp(ledger.admittedAt)}
                </span>
              </div>
              <div className="space-y-1">
                <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">Ward / Room / Bed</span>
                <span className="font-semibold text-slate-800 text-xs block leading-snug">{wardRoomBed}</span>
              </div>
            </div>
          </div>

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-2xs hover:border-slate-300 transition-colors">
              <span className="text-[10.5px] text-slate-500 font-bold uppercase tracking-wider block">Total Charges</span>
              <span className="text-lg font-bold font-mono text-slate-900 mt-1 block">{formatPKR(ledger.summary.totalCharges)}</span>
            </div>
            <div className="p-3.5 bg-emerald-50/60 rounded-xl border border-emerald-200/90 shadow-2xs">
              <span className="text-[10.5px] text-emerald-700 font-bold uppercase tracking-wider block">Total Paid</span>
              <span className="text-lg font-bold font-mono text-emerald-800 mt-1 block">{formatPKR(ledger.summary.totalPaid)}</span>
            </div>
            <div className="p-3.5 bg-[#effaf5] rounded-xl border border-[#c2e7db] shadow-2xs">
              <span className="text-[10.5px] text-[#08775A] font-bold uppercase tracking-wider block">Available Credit</span>
              <span className="text-lg font-bold font-mono text-[#08775A] mt-1 block">{formatPKR(ledger.summary.availableCredit)}</span>
            </div>
            <div className={`p-3.5 rounded-xl border shadow-2xs ${
              ledger.summary.outstandingBalance > 0
                ? 'bg-amber-50/80 border-amber-300/90'
                : 'bg-slate-50 border-slate-200'
            }`}>
              <span className={`text-[10.5px] font-bold uppercase tracking-wider block ${
                ledger.summary.outstandingBalance > 0 ? 'text-amber-800' : 'text-slate-500'
              }`}>
                Outstanding Balance
              </span>
              <span className={`text-lg font-bold font-mono mt-1 block ${
                ledger.summary.outstandingBalance > 0 ? 'text-amber-900' : 'text-slate-700'
              }`}>
                {formatPKR(ledger.summary.outstandingBalance)}
              </span>
            </div>
          </div>

          {/* Discharge status alert / action banner */}
          {!readOnly && ledger.status === 'DISCHARGE_PENDING' && (
            ledger.summary.outstandingBalance <= 0 ? (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 text-emerald-900 font-semibold">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                  <div>
                    <p className="font-bold text-emerald-950">Discharge Ready — Clearances Satisfied</p>
                    <p className="text-[11px] text-emerald-800 font-normal">
                      Doctor clinical authorization is complete and all bills are fully settled (PKR 0 balance).
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleFinalDischarge}
                  disabled={isDischarging}
                  className="px-4 py-2 bg-[#08775A] hover:bg-[#065f46] text-white font-bold rounded-lg shadow-xs flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60 text-xs"
                >
                  {isDischarging && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Finalize Discharge & Release Bed</span>
                </button>
              </div>
            ) : (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2.5 text-xs">
                <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
                <div>
                  <p className="font-bold text-amber-950">Doctor Clinical Discharge Completed • Awaiting Payment</p>
                  <p className="text-[11px] text-amber-800 font-normal">
                    Doctor has authorized discharge. Once the remaining balance ({formatPKR(ledger.summary.outstandingBalance)}) is collected below, the patient will be discharged and bed freed.
                  </p>
                </div>
              </div>
            )
          )}

          {!readOnly && ledger.status === 'ACTIVE' && ledger.summary.outstandingBalance <= 0 && (
            <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-xl flex items-center gap-2.5 text-xs">
              <Clock className="h-5 w-5 text-blue-600 shrink-0" />
              <div>
                <p className="font-bold text-blue-950">Bills Fully Settled (PKR 0 Balance) • Awaiting Doctor Clinical Discharge</p>
                <p className="text-[11px] text-blue-800 font-normal">
                  All inpatient charges are settled. The patient cannot be discharged until the attending doctor / RMO completes the clinical authorization &amp; discharge summary in the admission portal.
                </p>
              </div>
            </div>
          )}

          {ledger.status === 'DISCHARGED' && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-xs text-emerald-900 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Patient is fully Discharged. Bed has been released to AVAILABLE.</span>
            </div>
          )}

          {/* Panel figures */}
          {ledger.panel && (
            <div className="border border-purple-200 bg-purple-50/50 rounded-xl p-3.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-purple-800 mb-2">Panel Figures</h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div><span className="text-purple-700 block">Gross Charges</span><span className="font-bold font-mono text-purple-900">{formatPKR(ledger.panel.grossCharges)}</span></div>
                <div><span className="text-purple-700 block">Patient Share</span><span className="font-bold font-mono text-purple-900">{formatPKR(ledger.panel.patientShare)}</span></div>
                <div><span className="text-purple-700 block">Panel Receivable</span><span className="font-bold font-mono text-purple-900">{formatPKR(ledger.panel.panelReceivable)}</span></div>
                <div><span className="text-purple-700 block">Patient Paid</span><span className="font-bold font-mono text-purple-900">{formatPKR(ledger.panel.patientPaid)}</span></div>
                <div><span className="text-purple-700 block">Panel Realized</span><span className="font-bold font-mono text-purple-900">{formatPKR(ledger.panel.panelRealized)}</span></div>
                <div><span className="text-purple-700 block">Patient Outstanding</span><span className="font-bold font-mono text-purple-900">{formatPKR(ledger.panel.patientOutstanding)}</span></div>
                <div><span className="text-purple-700 block">Panel Outstanding</span><span className="font-bold font-mono text-purple-900">{formatPKR(ledger.panel.panelOutstanding)}</span></div>
              </div>
            </div>
          )}

          {/* Itemized Services & Charges Table */}
          <div className="space-y-3">
            {/* Date Filtering Toolbar */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs">
                  <Calendar className="h-4 w-4 text-[#08775A]" />
                  <span className="font-bold text-slate-800">Ledger View:</span>
                </div>
                {/* Filter Selector Tabs */}
                <div className="flex flex-wrap gap-1 bg-white p-1 rounded-lg border border-slate-200 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setDateFilter('ALL')}
                    className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                      dateFilter === 'ALL'
                        ? 'bg-[#08775A] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    All Time ({ledger.entries.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDateFilter('TODAY')}
                    className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                      dateFilter === 'TODAY'
                        ? 'bg-[#08775A] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setDateFilter('DAY_WISE')}
                    className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                      dateFilter === 'DAY_WISE'
                        ? 'bg-[#08775A] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    Day-Wise
                  </button>
                  <button
                    type="button"
                    onClick={() => setDateFilter('CUSTOM')}
                    className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                      dateFilter === 'CUSTOM'
                        ? 'bg-[#08775A] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    Custom Range
                  </button>
                </div>
              </div>

              {/* Sub-controls for Day-Wise or Custom Range */}
              {dateFilter === 'DAY_WISE' && (
                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200/80 text-xs">
                  <span className="text-slate-600 font-medium shrink-0">Select Date:</span>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-[#08775A]"
                  />
                  <span className="text-[11px] text-slate-500 font-medium">
                    Showing charges &amp; procedures for {selectedDate ? formatDisplayDate(new Date(selectedDate + 'T00:00:00')) : 'selected day'}
                  </span>
                </div>
              )}

              {dateFilter === 'CUSTOM' && (
                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200/80 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-600 font-medium shrink-0">From:</span>
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-[#08775A]"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-slate-600 font-medium shrink-0">To:</span>
                    <input
                      type="date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-[#08775A]"
                    />
                  </div>
                </div>
              )}

              {/* Active Filter Period Summary Badge */}
              {dateFilter !== 'ALL' && (
                <div className="bg-[#effaf5] border border-[#c2e7db] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#08775A]">{filterPeriodLabel}:</span>
                    <span className="text-slate-700">
                      <strong>{filteredEntries.length}</strong> {filteredEntries.length === 1 ? 'entry' : 'entries'}
                    </span>
                    <span className="text-slate-400">•</span>
                    <span className="text-slate-700">Charges: <strong className="text-slate-900 font-mono">{formatPKR(filteredTotals.periodCharges)}</strong></span>
                    <span className="text-slate-400">•</span>
                    <span className="text-slate-700">Paid: <strong className="text-emerald-700 font-mono">{formatPKR(filteredTotals.periodPaid)}</strong></span>
                    <span className="text-slate-400">•</span>
                    <span className="text-slate-700">Due: <strong className={`font-mono ${filteredTotals.periodDue > 0 ? 'text-rose-700' : 'text-slate-700'}`}>{formatPKR(filteredTotals.periodDue)}</strong></span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDateFilter('ALL')}
                    className="text-[11px] font-bold text-[#08775A] hover:underline cursor-pointer"
                  >
                    Reset to All
                  </button>
                </div>
              )}
            </div>

            {/* Table with proper bordered grid lines & matching header/cell alignment */}
            <div className="border border-slate-300 rounded-lg overflow-hidden shadow-2xs bg-white">
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-xs border-collapse text-left">
                  <thead className="bg-[#f1f5f9] border-b border-slate-300 sticky top-0 z-10 text-slate-800 text-[11px] font-bold uppercase tracking-wider">
                    <tr>
                      <th className="text-left py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Date/Time</th>
                      <th className="text-left py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Service / Procedure</th>
                      <th className="text-left py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Department</th>
                      <th className="text-center py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Qty</th>
                      <th className="text-right py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Rate</th>
                      <th className="text-right py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Total Amount</th>
                      <th className="text-right py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Paid</th>
                      <th className="text-right py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Due</th>
                      <th className="text-center py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Status</th>
                      <th className="text-left py-2.5 px-3 border-r border-slate-300 whitespace-nowrap">Invoice #</th>
                      <th className="text-left py-2.5 px-3 whitespace-nowrap">Performed By</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredEntries.map((e, idx) => {
                      const isSelf =
                        e.status === 'SELF' ||
                        (e.debit === 0 && (e.description?.includes('Self-Arranged') || e.description?.includes('Self Arranged')));
                      const isPaid = !isSelf && (e.status === 'PAID' || (e.dueAmount != null ? e.dueAmount <= 0 : e.debit <= e.credit));
                      const isPartial = !isSelf && e.status === 'PARTIAL';
                      const paidVal = e.paidAmount != null ? e.paidAmount : e.credit;
                      const dueVal = e.dueAmount != null ? e.dueAmount : Math.max(0, e.debit - e.credit);

                      return (
                        <tr
                          key={idx}
                          className={
                            isSelf
                              ? 'bg-slate-50/50 hover:bg-slate-100/60 transition-colors'
                              : isPaid
                              ? 'bg-emerald-50/20 hover:bg-emerald-50/40 transition-colors'
                              : 'hover:bg-slate-50/70 transition-colors'
                          }
                        >
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 border-r border-slate-200 font-mono text-[11px]">{formatTimestamp(e.date)}</td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-semibold text-slate-800 border-r border-slate-200">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span>{e.type}</span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-slate-200/80 text-slate-700">
                                    Self Arranged
                                  </span>
                                )}
                              </div>
                              {e.description && e.description !== e.type && (
                                <span className="block text-[10.5px] text-slate-500 font-normal">{e.description}</span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 border-r border-slate-200">{e.department || '—'}</td>
                          <td className="py-2.5 px-3 text-center text-slate-700 border-r border-slate-200 font-mono">{e.qty ?? 1}</td>
                          <td className="py-2.5 px-3 text-right text-slate-700 border-r border-slate-200 font-mono">{e.rate != null ? formatPKR(e.rate) : '—'}</td>
                          <td className="py-2.5 px-3 text-right border-r border-slate-200 font-mono">
                            <span className="font-bold text-slate-900">{formatPKR(e.debit)}</span>
                            {e.discountAmount != null && e.discountAmount > 0 && (
                              <span className="block text-[10px] text-amber-700 font-medium">
                                (-{formatPKR(e.discountAmount)} disc)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold border-r border-slate-200">
                            {isSelf ? (
                              <span className="text-slate-500 font-medium text-xs">Self Managed</span>
                            ) : paidVal > 0 ? (
                              <span className="text-emerald-700">{formatPKR(paidVal)}</span>
                            ) : (
                              <span className="text-rose-600">PKR 0</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold border-r border-slate-200">
                            {isSelf ? (
                              <span className="text-slate-400 font-normal">PKR 0</span>
                            ) : dueVal > 0 ? (
                              <span className="text-rose-600">{formatPKR(dueVal)}</span>
                            ) : (
                              <span className="text-slate-400 font-normal">PKR 0</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap border-r border-slate-200">
                            {isSelf ? (
                              <span className="inline-block px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                SELF ARRANGED
                              </span>
                            ) : e.status === 'REQUESTED' ? (
                              <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                                REQUESTED
                              </span>
                            ) : isPaid ? (
                              <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                PAID
                              </span>
                            ) : isPartial ? (
                              <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                PARTIAL
                              </span>
                            ) : (
                              <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                UNPAID
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] font-semibold text-[#08775A] border-r border-slate-200">{e.reference || '—'}</td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">{e.postedBy || '—'}</td>
                        </tr>
                      );
                    })}
                    {filteredEntries.length === 0 && (
                      <tr>
                        <td colSpan={11} className="py-10 text-center text-slate-400">
                          {dateFilter === 'ALL'
                            ? 'No charges or services posted yet.'
                            : `No charges or services recorded for ${filterPeriodLabel}.`}
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {filteredEntries.length > 0 && (
                    <tfoot className="bg-[#f1f5f9] border-t-2 border-slate-300 font-bold text-slate-900 sticky bottom-0">
                      <tr>
                        <td colSpan={3} className="py-2.5 px-3 border-r border-slate-300 text-[11px] uppercase tracking-wider text-slate-600 text-left font-bold">
                          Total ({filteredEntries.length} {filteredEntries.length === 1 ? 'Item' : 'Items'})
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-300 text-center font-mono">
                          {filteredEntries.reduce((acc, e) => acc + (e.qty ?? 1), 0)}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-300 text-right font-mono text-slate-400">—</td>
                        <td className="py-2.5 px-3 border-r border-slate-300 text-right font-mono font-bold text-slate-900">
                          {formatPKR(filteredTotals.periodCharges)}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-300 text-right font-mono font-bold text-emerald-700">
                          {formatPKR(filteredTotals.periodPaid)}
                        </td>
                        <td className={`py-2.5 px-3 border-r border-slate-300 text-right font-mono font-bold ${filteredTotals.periodDue > 0 ? 'text-rose-700' : 'text-slate-700'}`}>
                          {formatPKR(filteredTotals.periodDue)}
                        </td>
                        <td colSpan={3} className="py-2.5 px-3 text-slate-400"></td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* Payment Receipts History */}
            {filteredReceipts && filteredReceipts.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-slate-700 flex items-center gap-1.5 mr-1">
                  <Receipt className="h-4 w-4 text-[#08775A]" /> Receipts Collected ({filteredReceipts.length}{dateFilter !== 'ALL' ? ` in ${filterPeriodLabel}` : ''}):
                </span>
                {filteredReceipts.map((r) => (
                  <span
                    key={r.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs shadow-2xs"
                  >
                    <span className="font-mono font-bold text-[#08775A]">{r.receiptNumber}</span>
                    <span className="font-semibold text-slate-800 font-mono">{formatPKR(r.amount)}</span>
                    <span className="text-slate-400 font-medium">• {r.method}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Receive Payment */}
          {!readOnly && <form onSubmit={handleCollectPayment} className="border-t border-slate-200 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#08775A] flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5" /> Receive Payment
              </h4>
              {ledger.summary.outstandingBalance > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(ledger.summary.outstandingBalance)}
                  className="text-[11px] font-semibold text-[#08775A] hover:underline cursor-pointer bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-200"
                >
                  Pay Remaining Balance: {formatPKR(ledger.summary.outstandingBalance)}
                </button>
              )}
            </div>

            {formError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2 text-xs text-rose-700 font-medium">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <NumberInput
                label="Amount"
                required
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value === '' ? '' : Number(e.target.value))}
                hint={
                  ledger.summary.outstandingBalance > 0
                    ? `Defaulted to remaining balance (${formatPKR(ledger.summary.outstandingBalance)}).`
                    : 'Settles outstanding charges first; any extra banks as Advance/Credit.'
                }
              />
              <Select label="Payment Method" required options={PAYMENT_METHODS} value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} />
              <TextInput label="Reference (optional)" value={reference} onChange={(e) => setReference(e.target.value)} />
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={isSaving || !amount || Number(amount) <= 0}
                className="px-5 py-2 text-xs font-semibold text-white bg-[#08775A] hover:bg-[#065f46] rounded-lg shadow-xs disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {amount ? `Collect & Pay ${formatPKR(Number(amount))}` : 'Collect & Print Receipt'}
              </button>
            </div>
          </form>}

          {/* Statement / Final Bill actions */}
          <div className="flex items-center justify-between pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={handlePrintStatement}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Printer className="h-4 w-4 text-[#08775A]" />
              <span>
                {dateFilter === 'ALL'
                  ? 'Print Running Statement (All)'
                  : `Print Statement (${filterPeriodLabel})`}
              </span>
            </button>
            <div className="flex items-center gap-2">
              {ledger.finalBillNumber && (
                <span className="text-[11px] text-slate-500">
                  Final Bill: <span className="font-mono font-bold text-slate-800">{ledger.finalBillNumber}</span>
                </span>
              )}
              {!readOnly && <button
                type="button"
                onClick={handleGenerateFinalBill}
                disabled={isGeneratingBill}
                className="px-4 py-2 text-xs font-bold text-white bg-[#08775A] hover:bg-[#065f46] rounded-lg shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-60"
              >
                {isGeneratingBill ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCheck2 className="h-4 w-4" />}
                <span>{ledger.finalBillNumber ? 'Re-print Final Bill' : 'Generate Invoice / Final Bill'}</span>
              </button>}
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
};

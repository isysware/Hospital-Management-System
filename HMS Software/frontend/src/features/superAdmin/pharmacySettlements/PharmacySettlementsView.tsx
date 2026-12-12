import { getSessionScope } from '../../../sessionScope';
import { useQuery } from '@tanstack/react-query';
import React, { useEffect, useMemo, useState } from 'react';
import { Landmark, Loader2, AlertTriangle, CheckCircle2, Send, RefreshCw } from 'lucide-react';
import { formatPKR } from '../../../utils/formatters';
import {
  PharmacySettlement,
  SettlementPaymentMethod,
  SETTLEMENT_PAYMENT_METHOD_LABELS,
  fetchPharmacySettlementsOptions,
  releasePharmacySettlement,
} from '../../../services/pharmacySettlementService';
import { queryClient, queryKeys } from '../../../queryClient';
import { Modal } from '../../../components/common/Modal';
import { NumberInput, Select, TextInput } from '../../../components/forms/FormControls';
import { useToast } from '../../../context/ToastContext';

const STATUS_STYLE: Record<string, string> = {
  REQUESTED: 'bg-blue-50 text-blue-700',
  PARTIALLY_RELEASED: 'bg-indigo-50 text-indigo-700',
  SETTLED: 'bg-emerald-50 text-emerald-800',
  REJECTED: 'bg-rose-50 text-rose-700',
};

/* Pharmacy Integration — Settlement Release (HMS_V7.2_NEW_REQUIREMENTS.md Pharmacy Bridge §Inter-Entity Settlement). Pharmacy requests money back for admission-linked dispenses HMS Front Desk already collected from the patient; releasing that money is the one place this amount actually moves, so it's restricted to Super Admin / Admin both here (this view is only reachable from their shared module nav) and server-side (`pharmacy-bridge.service.ts`'s `releaseSettlement`). */
export const PharmacySettlementsView: React.FC = () => {
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState<'All' | 'PENDING' | 'SETTLED'>('PENDING');

  const [activeRow, setActiveRow] = useState<PharmacySettlement | null>(null);
  const [releaseAmount, setReleaseAmount] = useState<number | ''>('');
  const [paymentMethod, setPaymentMethod] = useState<SettlementPaymentMethod>('BANK' as SettlementPaymentMethod);
  const [paymentReference, setPaymentReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const settlementQuery = useQuery({ ...fetchPharmacySettlementsOptions(), refetchInterval: 6000, refetchIntervalInBackground: false, refetchOnWindowFocus: 'always' });
  const settlements = settlementQuery.data || [];
  const isLoading = settlementQuery.isPending;
  const loadError = settlementQuery.error?.message || null;
  const load = async () => { await settlementQuery.refetch(); };

  const filtered = useMemo(() => {
    if (statusFilter === 'All') return settlements;
    if (statusFilter === 'PENDING') return settlements.filter((s) => s.status === 'REQUESTED' || s.status === 'PARTIALLY_RELEASED');
    return settlements.filter((s) => s.status === 'SETTLED');
  }, [settlements, statusFilter]);

  const totalPendingAmount = useMemo(
    () => settlements.filter((s) => s.status === 'REQUESTED' || s.status === 'PARTIALLY_RELEASED').reduce((sum, s) => sum + s.remainingAmount, 0),
    [settlements],
  );

  const openRelease = (row: PharmacySettlement) => {
    setActiveRow(row);
    setReleaseAmount(row.remainingAmount);
    setPaymentMethod('BANK');
    setPaymentReference('');
    setRemarks('');
    setFormError(null);
    const saved = localStorage.getItem(`pharmacy-release:${getSessionScope().userId}:` + row.id);
    if (saved) {
      try {
        const draft = JSON.parse(saved);
        setReleaseAmount(draft.releasedAmount);
        setPaymentMethod(draft.paymentMethod);
        setPaymentReference(draft.paymentReference || '');
        setRemarks(draft.remarks || '');
      } catch {
        setFormError('Pending payment identity could not be read. Reconcile its status before paying again.');
      }
    }
  };

  const handleRelease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRow) return;
    if (localStorage.getItem('pharmacy-release:' + activeRow.id)) {
      setFormError('A payment attempt from an earlier session needs reconciliation before another release.');
      return;
    }
    if (!releaseAmount || releaseAmount <= 0) {
      setFormError('Enter a valid amount to release.');
      return;
    }
    if (releaseAmount > activeRow.remainingAmount && !localStorage.getItem(`pharmacy-release:${getSessionScope().userId}:` + activeRow.id)) {
      setFormError(`Cannot release more than the remaining amount (${formatPKR(activeRow.remainingAmount)}).`);
      return;
    }
    setIsSaving(true);
    setFormError(null);
    try {
      const storageKey = `pharmacy-release:${getSessionScope().userId}:` + activeRow.id;
      const saved = localStorage.getItem(storageKey);
      const values = {
        idempotencyKey: saved ? JSON.parse(saved).idempotencyKey : crypto.randomUUID(),
        releasedAmount: releaseAmount,
        paymentMethod,
        paymentReference: paymentReference.trim() || undefined,
        remarks: remarks.trim() || undefined,
      };
      if (saved && JSON.stringify(values) !== saved) {
        throw new Error('Retry the original payment details first. A pending payment must be reconciled before changing its amount or method.');
      }
      localStorage.setItem(storageKey, JSON.stringify(values));
      const result = await releasePharmacySettlement(activeRow.id, values);
      localStorage.removeItem(storageKey);
      if (result.bridgeStatus === 'RECONCILIATION_REQUIRED') {
        toast.error('Payment recorded in HMS. Pharmacy acknowledgement requires reconciliation; do not pay again.', 'Pharmacy Sync');
      }
      toast.success(`Released ${formatPKR(releaseAmount)} to Pharmacy for ${activeRow.pharmacyInvoiceNumber}.`);
      setActiveRow(null);
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || err?.message || 'Failed to release settlement.';
      if (err?.response?.data?.error?.details?.paymentNotPosted === true) {
        localStorage.removeItem(`pharmacy-release:${getSessionScope().userId}:` + activeRow.id);
      }
      setFormError(msg);
      toast.error(msg, 'Release Failed');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 gap-2 text-sm">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span>Loading pharmacy settlements…</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3 text-center">
        <AlertTriangle className="h-8 w-8 text-rose-500" />
        <p className="text-sm text-rose-700 font-medium">{loadError}</p>
        <button type="button" onClick={load} className="px-4 py-2 bg-[#08775A] hover:bg-[#0e7d5a] text-white text-xs font-semibold rounded-lg">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-in fade-in duration-150">
      {/* 1. Page Header Block (design.md §4.1) */}
      <div className="bg-white rounded-xl border border-[#e2eae5] p-5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-[#effaf5] text-[#08775A] border border-[#c2e7db] flex items-center justify-center shadow-2xs">
            <Landmark className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-[#123e2b] tracking-tight">Pharmacy Settlement Release</h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#effaf5] text-[#08775A] border border-[#c2e7db]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#08775A] animate-pulse" />
                Inter-Entity Bridge
              </span>
            </div>
            <p className="text-xs text-[#52665e] mt-0.5 max-w-2xl">
              Money the Front Desk collected from admitted patients for admission-linked (HMS_LINKED) Pharmacy dispenses.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={load}
            disabled={isLoading}
            className="px-3 py-2 text-xs font-semibold text-[#52665e] hover:text-[#111827] bg-white hover:bg-[#f6f8f7] border border-[#e2eae5] rounded-lg shadow-2xs flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin text-[#08775A]' : 'text-[#52665e]'}`} />
            <span>Refresh</span>
          </button>
          <div className="shrink-0 text-right bg-[#effaf5] border border-[#c2e7db] px-3.5 py-1.5 rounded-xl">
            <div className="text-[10px] font-bold text-[#08775A] uppercase tracking-wider">Pending Release</div>
            <div className="text-base font-bold text-[#123e2b] font-mono">{formatPKR(totalPendingAmount)}</div>
          </div>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="bg-white rounded-xl border border-[#e2eae5] p-3 shadow-2xs flex items-center gap-2">
        <span className="text-[11px] font-bold text-[#52665e] uppercase tracking-wider">Status:</span>
        {(['PENDING', 'SETTLED', 'All'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setStatusFilter(f)}
            className={`text-xs px-3 py-1.5 rounded-lg border transition-colors cursor-pointer font-semibold ${
              statusFilter === f
                ? 'bg-[#08775A] text-white border-[#08775A] shadow-xs'
                : 'bg-white text-[#52665e] border-[#e2eae5] hover:bg-[#effaf5] hover:text-[#08775A]'
            }`}
          >
            {f === 'PENDING' ? 'Pending Release' : f === 'SETTLED' ? 'Settled' : 'All Requests'}
          </button>
        ))}
      </div>

      {/* Data Table */}
      <div className="bg-white border border-[#e2eae5] rounded-xl shadow-2xs overflow-hidden">
        {/* Dark Emerald Header Strip */}
        <div className="bg-[#0e5944] text-white px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-[#c2e7db]" />
            <span className="font-semibold text-xs tracking-wide">Pharmacy Inter-Entity Settlement Ledgers</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#effaf5] text-[#08775A] border border-[#c2e7db]">
              {filtered.length} Claims
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#effaf5] border-b border-[#c2e7db] text-[11px] font-bold text-[#08775A] select-none sticky top-0 z-10">
                <th className="py-2.5 px-3.5 border-r border-[#c2e7db]/60">Settlement / Invoice</th>
                <th className="py-2.5 px-3.5 border-r border-[#c2e7db]/60">Patient / Admission</th>
                <th className="py-2.5 px-3.5 text-right border-r border-[#c2e7db]/60">Requested</th>
                <th className="py-2.5 px-3.5 text-right border-r border-[#c2e7db]/60">Released</th>
                <th className="py-2.5 px-3.5 text-right border-r border-[#c2e7db]/60">Remaining</th>
                <th className="py-2.5 px-3.5 border-r border-[#c2e7db]/60">Status</th>
                <th className="py-2.5 px-3.5 border-r border-[#c2e7db]/60">Requested At</th>
                <th className="py-2.5 px-3.5 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50/80">
                  <td className="py-2.5 px-4">
                    <div className="font-bold text-slate-900">{s.settlementNumber}</div>
                    <div className="text-[11px] text-slate-400 font-mono">{s.pharmacyInvoiceNumber}</div>
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-slate-800">{s.patientName}</div>
                    <div className="text-[11px] text-slate-400">{s.admissionNumber || '—'}</div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono">{formatPKR(s.requestedAmount)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{formatPKR(s.releasedAmount)}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-amber-800">{formatPKR(s.remainingAmount)}</td>
                  <td className="py-2.5 px-4">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${STATUS_STYLE[s.status] || ''}`}>
                      {s.status.replace('_', ' ')}
                    </span>
                    {s.reconciliationRequired && <div className="text-[11px] text-amber-800 mt-1">Reconciliation required</div>}
                  </td>
                  <td className="py-2.5 px-4 text-[11px] text-slate-500">{s.requestedAt}</td>
                  <td className="py-2.5 px-4 text-center">
                    {s.remainingAmount > 0 ? (
                      <button
                        type="button"
                        onClick={() => openRelease(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#08775A] hover:bg-[#065f46] rounded-md transition-colors cursor-pointer"
                      >
                        <Send className="h-3 w-3" /> Release
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold">
                        <CheckCircle2 className="h-3 w-3" /> Settled
                      </span>
                    )}
                  </td>
                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <Landmark className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                    <span className="font-semibold text-xs text-slate-700 block">No settlement requests in this view.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal isOpen={!!activeRow} onClose={() => setActiveRow(null)} title={`Release Payment — ${activeRow?.pharmacyInvoiceNumber ?? ''}`} maxWidth="lg">
        {activeRow && (
          <form onSubmit={handleRelease} className="space-y-4">
            {formError && <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">{formError}</div>}
            <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
              {activeRow.patientName} ({activeRow.admissionNumber || '—'}) · Remaining: <strong className="text-slate-800">{formatPKR(activeRow.remainingAmount)}</strong>
              {activeRow.remarks && <div className="mt-1">Pharmacy's note: "{activeRow.remarks}"</div>}
            </div>
            <NumberInput
              label="Amount to Release (PKR)"
              required
              min={0}
              max={activeRow.remainingAmount}
              value={releaseAmount}
              onChange={(e) => setReleaseAmount(e.target.value === '' ? '' : Number(e.target.value))}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Payment Method"
                options={(Object.keys(SETTLEMENT_PAYMENT_METHOD_LABELS) as SettlementPaymentMethod[]).map((v) => ({
                  label: SETTLEMENT_PAYMENT_METHOD_LABELS[v],
                  value: v,
                }))}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as SettlementPaymentMethod)}
              />
              <TextInput label="Payment Reference" placeholder="Bank/cheque reference" value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} />
            </div>
            <TextInput label="Remarks (optional)" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
              <button type="button" onClick={() => setActiveRow(null)} className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-[#08775A] hover:bg-[#065f46] rounded-lg shadow-xs disabled:opacity-60 cursor-pointer"
              >
                {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Release Payment
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

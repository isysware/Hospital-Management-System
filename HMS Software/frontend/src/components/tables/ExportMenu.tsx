import React, { useState } from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { fetchHospitalProfile } from '../../services/hospitalProfileService';
import { downloadTableExcel, downloadTablePDF, printTable, type ExportRequest } from '../../services/tableExportService';

export interface ExportMenuProps {
  reportTitle: string;
  dataCount?: number;
  selectedCount?: number;
  activeFilters?: string[];
  dateRange?: string;
  currentUserName?: string;
  data?: Record<string, any>[];
  columns?: { key: string; header: string }[];
  onExport?: (format: 'pdf' | 'excel' | 'print') => void;
}

export const ExportMenu: React.FC<ExportMenuProps> = ({ reportTitle, dataCount, activeFilters, dateRange, data, columns, onExport }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const { currentUser } = useAuth();
  const toast = useToast();

  const handleExport = async (format: 'pdf' | 'excel' | 'print') => {
    setIsOpen(false);
    if (onExport) { onExport(format); return; }
    if (!data || !columns?.length) {
      toast.warning('This screen has not supplied an authorized export dataset.', 'Export unavailable');
      return;
    }
    setIsExporting(true);
    try {
      await fetchHospitalProfile();
      const request: ExportRequest<Record<string, any>> = {
        documentTitle: reportTitle,
        filenamePrefix: reportTitle.replace(/[^a-zA-Z0-9_-]/g, '_'),
        currentUser,
        rows: data,
        columns: columns.map(column => ({
          header: column.header,
          cell: row => String(row[column.key] ?? ''),
          excelValue: row => row[column.key] ?? '',
        })),
        periodLabel: dateRange,
        filters: activeFilters,
      };
      if (format === 'pdf') downloadTablePDF(request);
      else if (format === 'print') printTable(request);
      else downloadTableExcel(request);
    } catch {
      toast.error('Could not load hospital settings for this export.', 'Export unavailable');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="relative inline-block text-left">
      <button type="button" disabled={isExporting} onClick={() => setIsOpen(!isOpen)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-60" title="Export records">
        <Download className="h-3.5 w-3.5" /> Export <ChevronDown className="h-3 w-3" />
      </button>
      {isOpen && <>
        <div className="fixed inset-0 z-20" onClick={() => setIsOpen(false)} />
        <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white border border-slate-200 shadow-xl z-30 py-1.5">
          <p className="px-3 py-1.5 text-[11px] text-slate-500">{dataCount ?? data?.length ?? 0} records</p>
          <button type="button" onClick={() => handleExport('pdf')} className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-center gap-2"><FileText className="h-4 w-4" /> Export PDF</button>
          <button type="button" onClick={() => handleExport('excel')} className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-center gap-2"><FileSpreadsheet className="h-4 w-4" /> Export Excel</button>
          <button type="button" onClick={() => handleExport('print')} className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-center gap-2"><Printer className="h-4 w-4" /> Print Document</button>
        </div>
      </>}
    </div>
  );
};

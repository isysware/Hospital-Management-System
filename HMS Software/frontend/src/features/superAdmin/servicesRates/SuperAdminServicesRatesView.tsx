import React, { useState, useMemo, useEffect } from 'react';
import {
  Plus,
  Download,
  Upload,
  FileCheck,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Layers,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import {
  HospitalService,
  ServiceFilterState,
  ServiceFormValues,
} from '../../../types/serviceRates';
import { ServiceRatesService, fetchServices } from '../../../services/serviceRatesService';
import { Department } from '../../../types/department';
import { DepartmentService, fetchDepartments } from '../../../services/departmentService';
import { ServicesKPIBar } from './ServicesKPIBar';
import { ServicesFilterBar } from './ServicesFilterBar';
import { ServicesTable } from './ServicesTable';
import { ServiceModal } from './ServiceModal';
import { ServiceDetailModal } from './ServiceDetailModal';
import { ServiceExportModal } from './ServiceExportModal';
import { ServiceImportModal } from './ServiceImportModal';
import { BulkAddServicesModal } from './BulkAddServicesModal';
import { downloadManagementServicesPDF, printManagementServices } from '../../../services/superAdminManagementDocumentService';
import { useToast } from '../../../context/ToastContext';

export const SuperAdminServicesRatesView: React.FC = () => {
  const { currentUser } = useAuth();
  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast();
  const showToast = (type: 'success' | 'error' | 'warning', message: string) => {
    if (type === 'success') toastSuccess(message);
    else if (type === 'error') toastError(message);
    else toastWarning(message);
  };

  // Master State
  const [services, setServices] = useState<HospitalService[]>(() => ServiceRatesService.getServices());
  const [departments, setDepartments] = useState<Department[]>(() => DepartmentService.getDepartments());
  const [filters, setFilters] = useState<ServiceFilterState>({
    searchTerm: '',
    departmentId: 'All',
    category: 'All',
    panelEligible: 'All',
    status: 'Active', providerType: 'INTERNAL',
  });

  // Modal States
  const [isAddEditModalOpen, setIsAddEditModalOpen] = useState(false);
  const [selectedService, setSelectedService] = useState<HospitalService | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isBulkAddModalOpen, setIsBulkAddModalOpen] = useState(false);
  const [serviceToDelete, setServiceToDelete] = useState<HospitalService | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => ServiceRatesService.getServices().length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);


  const loadData = async () => {
    if (ServiceRatesService.getServices().length === 0) {
      setIsLoading(true);
    }
    setLoadError(null);
    try {
      const [list, depts] = await Promise.all([
        fetchServices({ providerType: filters.providerType ?? 'INTERNAL', departmentId: filters.departmentId === 'All' ? undefined : filters.departmentId, status: filters.status === 'Inactive' ? 'INACTIVE' : 'ACTIVE' }),
        fetchDepartments(),
      ]);
      setServices(list);
      setDepartments(depts);
    } catch (err: any) {
      setLoadError(err?.message || 'Failed to load services from the server.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [filters.providerType, filters.departmentId, filters.status]);

  const filteredServices = useMemo(() => {
    return ServiceRatesService.filterServices(services, filters);
  }, [services, filters]);

  const handleFilterChange = (newFilters: Partial<ServiceFilterState>) => {
    setFilters((prev) => ({ ...prev, ...newFilters }));
  };

  const handleResetFilters = () => {
    setFilters({
      searchTerm: '',
      departmentId: 'All',
      category: 'All',
      panelEligible: 'All',
      status: 'Active', providerType: 'INTERNAL',
    });
  };

  // CRUD Handlers
  const handleOpenAdd = () => {
    setSelectedService(null);
    setIsAddEditModalOpen(true);
  };

  const handleOpenEdit = (service: HospitalService) => {
    setSelectedService(service);
    setIsAddEditModalOpen(true);
  };

  const handleOpenView = (service: HospitalService) => {
    setSelectedService(service);
    setIsDetailModalOpen(true);
  };

  const handleSaveService = async (values: ServiceFormValues) => {
    try {
      if (selectedService) {
        await ServiceRatesService.updateService(selectedService.id, values, currentUser);
        showToast('success', `Service "${values.name}" updated successfully.`);
      } else {
        await ServiceRatesService.createService(values, currentUser);
        showToast('success', `Service "${values.name}" created successfully.`);
      }
      setIsAddEditModalOpen(false);
      setSelectedService(null);
      await loadData();
    } catch (err: any) {
      showToast('error', err.message || 'Failed to save service.');
    }
  };

  const handleToggleStatus = async (service: HospitalService) => {
    try {
      const nextStatus = service.status === 'Active' ? 'Inactive' : 'Active';
      await ServiceRatesService.changeServiceStatus(service.id, nextStatus, currentUser);
      showToast(
        'success',
        `Service "${service.name}" is now marked as ${nextStatus}.`
      );
      await loadData();
    } catch (err: any) {
      showToast('error', err.message || 'Failed to update status.');
    }
  };

  const handleDeletePrompt = (service: HospitalService) => {
    const isCoreEncounter = Boolean(
      service.isDefaultEncounterService &&
      service.encounterType &&
      ['OPD', 'OBSERVATION', 'EMERGENCY'].includes(service.encounterType.toUpperCase())
    );

    if (isCoreEncounter) {
      showToast(
        'warning',
        `Cannot delete "${service.name}": Core encounter services (${service.encounterType}) cannot be deleted from the hospital master catalog. You can deactivate it instead.`
      );
      return;
    }

    setServiceToDelete(service);
  };

  const handleConfirmDelete = async () => {
    if (!serviceToDelete) return;
    const res = await ServiceRatesService.deleteService(serviceToDelete.id);
    if (res.success) {
      showToast('success', `Service "${serviceToDelete.name}" deleted from master catalog.`);
      await loadData();
    } else {
      showToast('error', res.message || 'Failed to delete service.');
    }
    setServiceToDelete(null);
  };

  const handleDirectDownloadPDF = async () => {
    try {
      downloadManagementServicesPDF(filteredServices, filters, currentUser);
      showToast('success', 'PDF directory downloaded successfully.');
    } catch (err) {
      showToast('error', 'Failed to generate PDF.');
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 gap-2 text-sm">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span>Loading services & rates…</span>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3 text-center">
        <AlertTriangle className="h-8 w-8 text-rose-500" />
        <p className="text-sm text-rose-700 font-medium">{loadError}</p>
        <button
          type="button"
          onClick={loadData}
          className="px-4 py-2 bg-[#08775A] hover:bg-[#0e7d5a] text-white text-xs font-semibold rounded-lg"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div id="super-admin-services-rates-view" className="space-y-4 animate-in fade-in duration-200">
      {/* 1. Page Header Block (design.md §4.1) */}
      <div className="bg-white rounded-xl border border-[#e2eae5] p-5 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-xl font-bold text-[#111827]">Services &amp; Rates Master Catalog</h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#effaf5] text-[#08775A] border border-[#c2e7db] inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#129b70]" />
              Charge Master &amp; Tariffs
            </span>
          </div>
          <p className="text-xs text-[#52665e] max-w-2xl leading-relaxed">
            Centralized tariff registry, billing units, clinical categorization, panel insurance eligibility, and pricing rules.
          </p>
        </div>

        {/* Global Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          {/* Quick PDF Download */}
          <button
            id="services-quick-pdf-btn"
            type="button"
            onClick={handleDirectDownloadPDF}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-[#f6faf8] text-[#52665e] hover:text-[#111827] border border-[#e2eae5] text-xs font-semibold rounded-lg shadow-2xs transition-colors cursor-pointer"
            title="Direct Download PDF with active filters"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Download PDF</span>
          </button>

          {/* Export Options Modal */}
          <button
            id="services-export-menu-btn"
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-[#f6faf8] text-[#52665e] hover:text-[#111827] border border-[#e2eae5] text-xs font-semibold rounded-lg shadow-2xs transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export Options...</span>
          </button>

          {/* Import Excel */}
          <button
            id="services-import-excel-btn"
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-[#f6faf8] text-[#52665e] hover:text-[#111827] border border-[#e2eae5] text-xs font-semibold rounded-lg shadow-2xs transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-600" />
            <span>Import Excel</span>
          </button>

          {/* Bulk Add Services */}
          <button
            id="services-bulk-add-btn"
            type="button"
            onClick={() => setIsBulkAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-50 hover:bg-emerald-100/80 text-[#08775A] border border-[#08775A]/30 text-xs font-bold rounded-lg shadow-2xs transition-colors cursor-pointer"
            title="Add multiple billable services with auto-generated IDs"
          >
            <Layers className="w-3.5 h-3.5 text-[#08775A]" />
            <span>Bulk Add Services</span>
          </button>

          {/* Add Service (Primary) */}
          <button
            id="services-add-btn"
            type="button"
            onClick={handleOpenAdd}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#129b70] hover:bg-[#0e7d5a] text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Billable Service</span>
          </button>
        </div>
      </div>

      {/* 2. KPI Summary Bar (design.md §4.2) */}
      <ServicesKPIBar services={services} />

      {/* 3. Search & Filter Bar (design.md §4.4) */}
      <ServicesFilterBar
        filters={filters}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        departments={departments}
        totalResults={filteredServices.length}
      />

      {/* 4. Master Data Table (design.md §4.5) */}
      <ServicesTable
        services={filteredServices}
        onView={handleOpenView}
        onEdit={handleOpenEdit}
        onToggleStatus={handleToggleStatus}
        onDelete={handleDeletePrompt}
        onResetFilters={handleResetFilters}
        onImport={() => setIsImportModalOpen(true)}
        onExportExcel={() => setIsExportModalOpen(true)}
        onExportPDF={handleDirectDownloadPDF}
        onPrint={() => printManagementServices(filteredServices, filters, currentUser)}
      />

      {/* Add / Edit Modal */}
      <ServiceModal
        isOpen={isAddEditModalOpen}
        onClose={() => {
          setIsAddEditModalOpen(false);
          setSelectedService(null);
        }}
        onSave={handleSaveService}
        service={selectedService}
        departments={departments}
        services={services}
      />

      {/* Detail Modal */}
      <ServiceDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => {
          setIsDetailModalOpen(false);
          setSelectedService(null);
        }}
        service={selectedService}
        onEdit={handleOpenEdit}
        onToggleStatus={handleToggleStatus}
      />

      {/* Export Modal */}
      <ServiceExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        services={filteredServices}
        filters={filters}
        currentUser={currentUser}
      />

      {/* Import Modal */}
      <ServiceImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportComplete={(count) => {
          setIsImportModalOpen(false);
          showToast('success', `Successfully imported ${count} service record(s) to master catalog.`);
          loadData();
        }}
        existingServices={services}
        departments={departments}
        currentUser={currentUser}
      />

      {/* Bulk Add Services Modal */}
      <BulkAddServicesModal
        isOpen={isBulkAddModalOpen}
        onClose={() => setIsBulkAddModalOpen(false)}
        onSuccess={() => {
          setIsBulkAddModalOpen(false);
          loadData();
        }}
        departments={departments}
      />

      {/* Delete Confirmation Modal */}
      {serviceToDelete && (
        <div
          id="services-delete-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
        >
          <div className="bg-white max-w-md w-full rounded-2xl p-6 border border-slate-200 shadow-xl space-y-4">
            <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="text-center">
              <h3 className="text-base font-bold text-slate-800">
                Confirm Service Deletion
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to permanently remove{' '}
                <strong className="text-slate-700">
                  {serviceToDelete.code} — {serviceToDelete.name}
                </strong>{' '}
                from the master catalog?
              </p>
            </div>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">
              This action will delete the service from the active master catalog. Core encounter services (OPD, Observation, Emergency) are protected and cannot be deleted.
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setServiceToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                id="services-confirm-delete-btn"
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs"
              >
                Delete Service
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

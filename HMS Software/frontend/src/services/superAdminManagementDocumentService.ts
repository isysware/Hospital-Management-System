import { Department, DepartmentFilterState } from '../types/department';
import { HospitalService, ServiceFilterState } from '../types/serviceRates';
import { User } from '../types';
import { downloadTablePDF, printTable, ExportRequest } from './tableExportService';

function serviceReport(rows: HospitalService[], filters: ServiceFilterState, currentUser: User | null): ExportRequest<HospitalService> {
  return {
    managementDirectory: true, documentTitle: 'Hospital Services & Rates', filenamePrefix: 'hospital-services-rates', currentUser, rows,
    filters: [filters.searchTerm && `Search: ${filters.searchTerm}`, filters.departmentId !== 'All' && `Department ID: ${filters.departmentId}`, filters.category !== 'All' && `Category: ${filters.category}`, filters.panelEligible !== 'All' && `Panel: ${filters.panelEligible}`, filters.status !== 'All' && `Status: ${filters.status}`, filters.providerType && `Provider: ${filters.providerType}`].filter(Boolean) as string[],
    columns: [
      { header: 'Code', cell: r => r.code }, { header: 'Service', cell: r => r.name },
      { header: 'Department', cell: r => r.departmentName || '' }, { header: 'Category', cell: r => r.category },
      { header: 'Rate', align: 'right', cell: r => `${r.currency || ''} ${r.standardRate.toLocaleString('en-PK')}`.trim() },
      { header: 'Unit', cell: r => r.billingUnit }, { header: 'Panel', cell: r => r.panelEligible ? 'Yes' : 'No' },
      { header: 'Status', cell: r => r.status },
    ],
  };
}

function departmentReport(rows: Department[], filters: DepartmentFilterState, currentUser: User | null): ExportRequest<Department> {
  return {
    managementDirectory: true, documentTitle: 'Hospital Departments', filenamePrefix: 'hospital-departments', currentUser, rows,
    filters: [filters.searchTerm && `Search: ${filters.searchTerm}`, filters.type !== 'All' && `Type: ${filters.type}`, filters.status !== 'All' && `Status: ${filters.status}`, filters.capability !== 'All' && `Capability: ${filters.capability}`].filter(Boolean) as string[],
    columns: [
      { header: 'Code', cell: r => r.code }, { header: 'Department', cell: r => r.name },
      { header: 'Type', cell: r => r.type }, { header: 'Floor', cell: r => r.floor || '' },
      { header: 'Head', cell: r => r.headName || '' }, { header: 'Doctors', align: 'right', cell: r => String(r.doctorCount) },
      { header: 'Staff', align: 'right', cell: r => String(r.staffCount) }, { header: 'Status', cell: r => r.status },
    ],
  };
}

export const downloadManagementServicesPDF = (rows: HospitalService[], filters: ServiceFilterState, user: User | null) => downloadTablePDF(serviceReport(rows, filters, user));
export const printManagementServices = (rows: HospitalService[], filters: ServiceFilterState, user: User | null) => printTable(serviceReport(rows, filters, user));
export const downloadManagementDepartmentsPDF = (rows: Department[], filters: DepartmentFilterState, user: User | null) => downloadTablePDF(departmentReport(rows, filters, user));
export const printManagementDepartments = (rows: Department[], filters: DepartmentFilterState, user: User | null) => printTable(departmentReport(rows, filters, user));

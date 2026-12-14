import type { NextFunction, Request, Response } from 'express';
import { AuthenticationError, AuthorizationError } from '@/shared/errors/AppError';
import type { ModuleKey, PortalRole } from '@/config/constants';

export type Action = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export' | 'refund' | 'void' | 'config';

type Policy = Partial<Record<PortalRole, Partial<Record<ModuleKey, Set<Action>>>>>;

const fullAccess: Action[] = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'refund', 'void', 'config'];

const policy: Policy = {
  SUPER_ADMIN: {
    identity: new Set(fullAccess),
    setup: new Set(fullAccess),
    attendance: new Set(fullAccess),
    payroll: new Set(fullAccess),
    frontdesk: new Set(fullAccess),
    commission: new Set(fullAccess),
    cash: new Set(fullAccess),
    admission: new Set(fullAccess),
    inventory: new Set(fullAccess),
    pharmacy: new Set(fullAccess),
    'pharmacy-bridge': new Set(fullAccess),
    reports: new Set(fullAccess),
    'management-reports': new Set<Action>(['view']),
    expenses: new Set(fullAccess),
  },
  ADMIN: {
    identity: new Set(fullAccess),
    setup: new Set(fullAccess),
    attendance: new Set(fullAccess),
    payroll: new Set(fullAccess),
    frontdesk: new Set(fullAccess),
    commission: new Set(fullAccess),
    cash: new Set(fullAccess),
    admission: new Set(fullAccess),
    inventory: new Set(fullAccess),
    pharmacy: new Set(fullAccess),
    'pharmacy-bridge': new Set(fullAccess),
    reports: new Set(fullAccess),
    'management-reports': new Set<Action>(['view']),
    expenses: new Set(fullAccess),
  },
  ADMISSION: {
    setup: new Set<Action>(['view']),
    frontdesk: new Set<Action>(['view']),
    admission: new Set(fullAccess),
    'pharmacy-bridge': new Set<Action>(['view']),
    identity: new Set<Action>(['view']),
    pharmacy: new Set<Action>(['view']),

    reports: new Set<Action>(['view']),
  },

  FRONT_DESK_BILLING: {
    setup: new Set<Action>(['view']),

    identity: new Set<Action>(['view']),
    frontdesk: new Set(fullAccess),
    cash: new Set<Action>(['view', 'create']),
    commission: new Set<Action>(['view']),

    admission: new Set<Action>(['view', 'edit', 'create']),

    reports: new Set<Action>(['view']),
  },
  INVENTORY_MANAGEMENT: {
    setup: new Set<Action>(['view']),
    inventory: new Set(fullAccess),
    cash: new Set<Action>(['view', 'create']),
    reports: new Set<Action>(['view']),
  },
  PHARMACY_SUPER_ADMIN: {
    setup: new Set<Action>(['view']),
    pharmacy: new Set(fullAccess),
    'pharmacy-bridge': new Set(fullAccess),
    cash: new Set<Action>(['view', 'create']),
  },
  PHARMACY_MANAGER: {
    setup: new Set<Action>(['view']),
    pharmacy: new Set(fullAccess),
    'pharmacy-bridge': new Set(fullAccess),
    cash: new Set<Action>(['view', 'create']),
  },
  PHARMACY_SALES_DISPENSING: {
    setup: new Set<Action>(['view']),
    pharmacy: new Set<Action>(['view', 'create']),
    'pharmacy-bridge': new Set<Action>(['view', 'create']),
  },
};

export function authorize(module: ModuleKey, action: Action) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if ((req as any).isInternalBridge) {
      throw new AuthorizationError('Bridge credentials are restricted to integration endpoints');
    }
    if (!req.user) {
      throw new AuthenticationError();
    }

    const allowed = policy[req.user.role]?.[module]?.has(action) ?? false;
    if (!allowed) {
      throw new AuthorizationError(
        `Role ${req.user.role} is not permitted to ${action} on module ${module}`,
      );
    }

    next();
  };
}

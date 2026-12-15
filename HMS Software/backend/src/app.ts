import { admissionService } from '@/modules/admission/admission.service';
import express from 'express';
import admsRoutes from '@/modules/devices/adms.routes';
import { devicesService } from '@/modules/devices/devices.service';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import '@/config/env';
import { requestContext } from '@/middleware/requestId';
import { globalRateLimiter } from '@/middleware/rateLimiter';
import { authenticate, blockIfMustResetPassword } from '@/middleware/authenticate';
import { auditLog } from '@/middleware/auditLog';
import { errorHandler, notFoundHandler } from '@/middleware/errorHandler';

import healthRoutes from '@/modules/health/health.routes';
import authRoutes from '@/modules/identity/auth.routes';
import identityRoutes from '@/modules/identity/identity.routes';
import portalUserRoutes from '@/modules/identity/portalUser.routes';
import setupRoutes from '@/modules/setup/setup.routes';
import patientsRoutes from '@/modules/frontdesk/patients.routes';
import appointmentsRoutes from '@/modules/frontdesk/appointments.routes';
import paymentRequestsRoutes from '@/modules/frontdesk/paymentRequests.routes';
import admissionBillingRoutes from '@/modules/frontdesk/admissionBilling.routes';
import panelBillingRoutes from '@/modules/frontdesk/panelBilling.routes';
import { encountersRouter, invoicesRouter } from '@/modules/frontdesk/invoices.routes';
import attendanceRoutes from '@/modules/attendance/attendance.routes';
import payrollRoutes from '@/modules/payroll/payroll.routes';
import commissionRoutes from '@/modules/commission/commission.routes';
import admissionRoutes from '@/modules/admission/admission.routes';
import inventoryRoutes from '@/modules/inventory/inventory.routes';
import pharmacyRoutes from '@/modules/pharmacy/pharmacy.routes';
import pharmacyBridgeRoutes from '@/modules/pharmacy-bridge/pharmacy-bridge.routes';
import cashRoutes from '@/modules/cash/cash.routes';
import reportsRoutes from '@/modules/reports/reports.routes';
import expensesRoutes from '@/modules/expenses/expenses.routes';
import notificationsRoutes from '@/modules/notifications/notifications.routes';
import deviceRoutes from '@/modules/devices/devices.routes';
import { devicesController } from '@/modules/devices/devices.controller';
import { setupController } from '@/modules/setup/setup.controller';
import { asyncHandler } from '@/shared/asyncHandler';
import { singleFlight } from '@/shared/singleFlight';

// The cron endpoint runs the timestamp-based next-cycle accommodation engine.
// It no longer depends on the old hospital-wide 11 AM gate.
const runRoomChargeCron = singleFlight(() => admissionService.runScheduledRoomCharges());
const runBiometricCron = singleFlight(() => devicesService.processPending());

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(
    cors({
      origin: (_origin, callback) => callback(null, true),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    }),
  );
  app.use(requestContext);
  // ADMS text parser must run before JSON/form parsers.
  app.use('/iclock', admsRoutes);
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ limit: '10mb', extended: true }));
  app.use(cookieParser());
  app.use(globalRateLimiter);

  // Root and favicon routes for deployment sanity checks
  app.get(['/', '/api'], (_req, res) => {
    res.json({
      status: 'ok',
      message: 'CH Sharif and Saeed Hospital HMS API is running',
      version: 'v1',
      health: '/api/v1/health',
    });
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());

  // Public routes — must be mounted before the blanket `authenticate` below.
  app.use('/api/v1/health', healthRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.get('/api/v1/public/hospital-profile', asyncHandler(setupController.getHospitalPublicProfile));
  // Biometric terminal cloud-push endpoint (HTTP ADMS / HTTPS Direct Push)
  app.post('/api/v1/attendance/punch-ingest', asyncHandler(devicesController.ingestPunches));

  app.get('/api/cron/ipd-room-charges', asyncHandler(async (req, res) => {
    if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ data: await runRoomChargeCron() });
  }));

  app.get('/api/cron/biometric-reprocess', asyncHandler(async (req, res) => {
    if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
      res.status(401).json({ error: 'Unauthorized' }); return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ data: await runBiometricCron() });
  }));

  // Everything from here on requires a valid access token; mutating verbs
  // are captured to `audit_logs` (§7.14).
  app.use('/api/v1', authenticate, blockIfMustResetPassword, auditLog);

  app.use('/api/v1/staff', identityRoutes);
  app.use('/api/v1/portal-users', portalUserRoutes);
  app.use('/api/v1/setup', setupRoutes);
  app.use('/api/v1/patients', patientsRoutes);
  app.use('/api/v1/appointments', appointmentsRoutes);
  app.use('/api/v1/encounters', encountersRouter);
  app.use('/api/v1/invoices', invoicesRouter);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/devices', deviceRoutes);
  app.use('/api/v1/payroll', payrollRoutes);
  app.use('/api/v1/commission', commissionRoutes);
  app.use('/api/v1/admissions', admissionRoutes);
  app.use('/api/v1/admission-payment-requests', paymentRequestsRoutes);
  app.use('/api/v1/admission-billing', admissionBillingRoutes);
  app.use('/api/v1/panel-billing', panelBillingRoutes);
  app.use('/api/v1/inventory', inventoryRoutes);
  app.use('/api/v1/pharmacy', pharmacyRoutes);
  app.use('/api/v1/pharmacy-bridge', pharmacyBridgeRoutes);
  app.use('/api/v1/cash', cashRoutes);
  app.use('/api/v1/reports', reportsRoutes);
  app.use('/api/v1/expenses', expensesRoutes);
  app.use('/api/v1/notifications', notificationsRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

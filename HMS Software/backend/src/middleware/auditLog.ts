import type { NextFunction, Request, Response } from 'express';
import { prisma } from '@/db/client';
import { logger } from '@/shared/logger';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function auditLog(req: Request, res: Response, next: NextFunction) {
  if (!MUTATING_METHODS.has(req.method)) {
    next();
    return;
  }

  res.on('finish', () => {
    void prisma.auditLog
      .create({
        data: {
          actorId: (req as any).isInternalBridge ? null : req.user?.sub,
          action: `${req.method} ${req.route?.path ?? req.path}`,
          entityType: req.baseUrl.replace('/api/v1/', '') || 'unknown',
          entityId: req.params?.id,
          ipAddress: req.ip,
          userAgent: req.headers['user-agent'],
          requestId: res.getHeader('X-Request-Id') as string | undefined,
        },
      })
      .catch((error) => {
        logger.error('Failed to write audit log', { error: (error as Error).message });
      });
  });

  next();
}

import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '@/config/env';
import { AuthenticationError } from '@/shared/errors/AppError';
import type { PortalRole } from '@/config/constants';
import { prisma } from '@/db/client';

export interface AccessTokenPayload {
  sub: string; // portal user id
  role: PortalRole;
  staffId: string | null;
  mustResetPassword: boolean;
  sessionId?: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AccessTokenPayload;
    isInternalBridge?: boolean;
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const bridgeToken = req.headers['x-bridge-token'] || req.headers['x-internal-secret'] || req.headers['x-bridge-key'];
    if (bridgeToken && bridgeToken === env.INTERNAL_BRIDGE_SECRET) {
      req.isInternalBridge = true;
      req.user = {
        sub: 'bridge-system',
        role: 'SUPER_ADMIN',
        staffId: null,
        mustResetPassword: false,
      };
      return next();
    }

    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AuthenticationError('Missing or malformed Authorization header');
    }

    const token = header.slice('Bearer '.length);

    let payload: AccessTokenPayload;
    try {
      payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as AccessTokenPayload;
    } catch {
      throw new AuthenticationError('Invalid or expired access token');
    }
    if (!payload || typeof payload.sub !== 'string' || typeof payload.sessionId !== 'string') {
      throw new AuthenticationError('Session refresh required');
    }
    const session = await prisma.refreshToken.findUnique({
      where: { id: payload.sessionId },
      select: {
        portalUserId: true, revokedAt: true, expiresAt: true,
        portalUser: { select: { id: true, status: true, role: true, staffId: true, mustResetPassword: true } },
      },
    });
    if (!session || session.portalUserId !== payload.sub || session.revokedAt || session.expiresAt <= new Date()) {
      throw new AuthenticationError('Session expired or revoked');
    }
    const user = session.portalUser;
    if (user.status !== 'ACTIVE') throw new AuthenticationError('Account is not active');
    req.user = {
      sub: user.id, role: user.role, staffId: user.staffId,
      mustResetPassword: user.mustResetPassword, sessionId: payload.sessionId
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function blockIfMustResetPassword(_req: Request, _res: Response, next: NextFunction) {
  // Forced password changes are disabled for hospital portal accounts.
  // Keep this middleware in the pipeline for compatibility with existing imports.
  next();
}

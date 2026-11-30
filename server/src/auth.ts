import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from './config.js';
import { Device, type DeviceDoc } from './models/Device.js';

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function newDeviceToken(): string {
  return `wld_${crypto.randomBytes(32).toString('base64url')}`;
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** Admin endpoints require `x-admin-key: <ADMIN_API_KEY>`. */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const key = req.header('x-admin-key') ?? '';
  if (!key || !safeEqual(key, config.adminApiKey)) {
    res.status(401).json({ error: 'Invalid admin key' });
    return;
  }
  next();
}

declare module 'express-serve-static-core' {
  interface Request {
    device?: DeviceDoc;
  }
}

/** Agent endpoints require `Authorization: Bearer <device token>`. */
export async function requireDevice(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Missing device token' });
    return;
  }
  const device = await Device.findOne({ tokenHash: hashToken(token) });
  if (!device) {
    res.status(401).json({ error: 'Unknown or revoked device token. Register this device again.' });
    return;
  }
  if (device.status === 'disabled') {
    res.status(403).json({ error: 'This device has been disabled by an administrator.' });
    return;
  }
  req.device = device;
  next();
}

import { Role } from '@food-platform/shared';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export type AuthTokenKind =
  | 'STAFF_PORTAL'
  | 'STAFF_PIN_SESSION'
  | 'MANAGER_OVERRIDE'
  | 'GUEST_SESSION'
  | 'TWO_FACTOR_CHALLENGE';

export interface TwoFactorChallengePayload {
  sub: string;
  restaurant_id: string;
  role: Role;
  token_kind: 'TWO_FACTOR_CHALLENGE';
}

export interface StaffJwtPayload {
  sub: string;
  restaurant_id: string;
  role: Role;
  token_kind: 'STAFF_PORTAL' | 'STAFF_PIN_SESSION';
  device_id?: string;
}

export interface ManagerOverrideJwtPayload {
  sub: string;
  restaurant_id: string;
  role: Role;
  token_kind: 'MANAGER_OVERRIDE';
}

export interface GuestSessionJwtPayload {
  sub: string; // device_token
  restaurant_id: string;
  table_session_id: string;
  token_kind: 'GUEST_SESSION';
}

export function signStaffPortalToken(payload: {
  staffId: string;
  restaurantId: string;
  role: Role;
}): string {
  return jwt.sign(
    {
      sub: payload.staffId,
      restaurant_id: payload.restaurantId,
      role: payload.role,
      token_kind: 'STAFF_PORTAL',
    } satisfies StaffJwtPayload,
    env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '24h' }
  );
}

export function signStaffPinSessionToken(payload: {
  staffId: string;
  restaurantId: string;
  role: Role;
  deviceId: string;
}): string {
  return jwt.sign(
    {
      sub: payload.staffId,
      restaurant_id: payload.restaurantId,
      role: payload.role,
      device_id: payload.deviceId,
      token_kind: 'STAFF_PIN_SESSION',
    } satisfies StaffJwtPayload,
    env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '4h' }
  );
}

export function signManagerOverrideToken(payload: {
  managerId: string;
  restaurantId: string;
  role: Role;
}): string {
  return jwt.sign(
    {
      sub: payload.managerId,
      restaurant_id: payload.restaurantId,
      role: payload.role,
      token_kind: 'MANAGER_OVERRIDE',
    } satisfies ManagerOverrideJwtPayload,
    env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '2m' }
  );
}

export function signGuestSessionToken(payload: {
  deviceToken: string;
  restaurantId: string;
  tableSessionId: string;
}): string {
  return jwt.sign(
    {
      sub: payload.deviceToken,
      restaurant_id: payload.restaurantId,
      table_session_id: payload.tableSessionId,
      token_kind: 'GUEST_SESSION',
    } satisfies GuestSessionJwtPayload,
    env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '12h' }
  );
}

export function signTwoFactorChallengeToken(payload: {
  staffId: string;
  restaurantId: string;
  role: Role;
}): string {
  return jwt.sign(
    {
      sub: payload.staffId,
      restaurant_id: payload.restaurantId,
      role: payload.role,
      token_kind: 'TWO_FACTOR_CHALLENGE',
    } satisfies TwoFactorChallengePayload,
    env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '5m' }
  );
}

export function verifyJwt<T extends object>(token: string): T {
  return jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as T;
}

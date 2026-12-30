import crypto from 'node:crypto';
import {
  ApiErrorCode,
  type CreateStaffInput,
  type DisableTwoFactorInput,
  type ForgotPasswordInput,
  type ManagerVerifyPinInput,
  type OwnerLoginInput,
  type OwnerRegisterInput,
  type RegisterDeviceInput,
  type ResetPasswordInput,
  resolveAllowedPages,
  Role as SharedRole,
  type StaffPinSwitchInput,
  type TwoFactorCodeInput,
  type VerifyTwoFactorLoginInput,
} from '@food-platform/shared';
import { InvoiceDocType, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/app-error.js';
import {
  signManagerOverrideToken,
  signStaffPinSessionToken,
  signStaffPortalToken,
  signTwoFactorChallengeToken,
  type TwoFactorChallengePayload,
  verifyJwt,
} from '../../utils/auth-tokens.js';
import {
  buildPasswordResetEmailContent,
  isEmailConfigured,
  sendEmail,
} from '../../utils/email.js';
import { pinAttemptGuard } from '../../utils/pin-lockout.js';
import {
  buildTotpOtpAuthUrl,
  generateBase32Secret,
  verifyTotpCode,
} from '../../utils/totp.js';

function slugifyRestaurantName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'restaurant';
}

function getCurrentFiscalYear(fyStartMonth: number = 4): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const startYear = month >= fyStartMonth ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export async function registerOwner(input: OwnerRegisterInput) {
  const existingUser = await prisma.staffUser.findUnique({
    where: { email: input.email },
  });
  if (existingUser) {
    throw new AppError(
      409,
      'EMAIL_ALREADY_REGISTERED',
      'An account with this email already exists.'
    );
  }

  let slug = slugifyRestaurantName(input.restaurant_name);
  const existingSlug = await prisma.restaurant.findUnique({ where: { slug } });
  if (existingSlug) {
    slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
  }

  const passwordHash = await bcrypt.hash(input.password, 12);
  const pinHash = await bcrypt.hash(input.pin ?? '0000', 10);
  const fiscalYear = getCurrentFiscalYear(4);

  const result = await prisma.$transaction(async (tx) => {
    const restaurant = await tx.restaurant.create({
      data: {
        slug,
        name: input.restaurant_name,
        onboarding_completed: false,
      },
    });

    await tx.invoiceSequence.createMany({
      data: [
        {
          restaurant_id: restaurant.id,
          fiscal_year: fiscalYear,
          doc_type: InvoiceDocType.INVOICE,
          last_number: 0,
        },
        {
          restaurant_id: restaurant.id,
          fiscal_year: fiscalYear,
          doc_type: InvoiceDocType.CREDIT_NOTE,
          last_number: 0,
        },
      ],
    });

    const owner = await tx.staffUser.create({
      data: {
        restaurant_id: restaurant.id,
        full_name: input.full_name,
        email: input.email,
        password_hash: passwordHash,
        pin_hash: pinHash,
        role: Role.OWNER,
      },
    });

    return { restaurant, owner };
  });

  const accessToken = signStaffPortalToken({
    staffId: result.owner.id,
    restaurantId: result.restaurant.id,
    role: SharedRole.OWNER,
  });

  return {
    access_token: accessToken,
    restaurant_id: result.restaurant.id,
    onboarding_completed: result.restaurant.onboarding_completed,
    restaurant: {
      id: result.restaurant.id,
      slug: result.restaurant.slug,
      name: result.restaurant.name,
    },
    staff: {
      id: result.owner.id,
      full_name: result.owner.full_name,
      email: result.owner.email,
      role: result.owner.role,
      allowed_pages: resolveAllowedPages(result.owner.role, null),
    },
  };
}

export async function loginOwnerOrManager(input: OwnerLoginInput) {
  const staff = await prisma.staffUser.findUnique({
    where: { email: input.email },
    include: {
      restaurant: {
        select: {
          id: true,
          slug: true,
          name: true,
          onboarding_completed: true,
          logo_url: true,
          currency_code: true,
          timezone: true,
        },
      },
    },
  });

  if (
    !staff ||
    !staff.is_active ||
    !staff.password_hash ||
    (staff.role !== Role.OWNER && staff.role !== Role.MANAGER)
  ) {
    throw new AppError(
      401,
      ApiErrorCode.UNAUTHORIZED,
      'Invalid email or password.'
    );
  }

  const validPassword = await bcrypt.compare(
    input.password,
    staff.password_hash
  );
  if (!validPassword) {
    throw new AppError(
      401,
      ApiErrorCode.UNAUTHORIZED,
      'Invalid email or password.'
    );
  }

  if (staff.two_factor_enabled && staff.two_factor_secret) {
    const twoFactorToken = signTwoFactorChallengeToken({
      staffId: staff.id,
      restaurantId: staff.restaurant_id,
      role: staff.role as SharedRole,
    });

    return {
      requires_two_factor: true as const,
      two_factor_token: twoFactorToken,
      staff: {
        id: staff.id,
        full_name: staff.full_name,
        email: staff.email,
        role: staff.role,
        allowed_pages: resolveAllowedPages(staff.role, staff.allowed_pages),
      },
    };
  }

  const accessToken = signStaffPortalToken({
    staffId: staff.id,
    restaurantId: staff.restaurant_id,
    role: staff.role as SharedRole,
  });

  return {
    requires_two_factor: false as const,
    access_token: accessToken,
    restaurant_id: staff.restaurant_id,
    onboarding_completed: staff.restaurant.onboarding_completed,
    restaurant: staff.restaurant,
    staff: {
      id: staff.id,
      full_name: staff.full_name,
      email: staff.email,
      role: staff.role,
      allowed_pages: resolveAllowedPages(staff.role, staff.allowed_pages),
    },
  };
}

export async function verifyTwoFactorLogin(input: VerifyTwoFactorLoginInput) {
  let payload: TwoFactorChallengePayload;
  try {
    payload = verifyJwt<TwoFactorChallengePayload>(input.two_factor_token);
  } catch {
    throw new AppError(
      401,
      ApiErrorCode.UNAUTHORIZED,
      'Two-factor login session expired. Please sign in again.'
    );
  }

  if (payload.token_kind !== 'TWO_FACTOR_CHALLENGE') {
    throw new AppError(
      401,
      ApiErrorCode.UNAUTHORIZED,
      'Invalid two-factor challenge token.'
    );
  }

  const lockoutKey = `totp:${payload.sub}`;
  pinAttemptGuard.assertAllowed(lockoutKey);

  const staff = await prisma.staffUser.findUnique({
    where: { id: payload.sub },
    include: {
      restaurant: {
        select: {
          id: true,
          slug: true,
          name: true,
          onboarding_completed: true,
          logo_url: true,
          currency_code: true,
          timezone: true,
        },
      },
    },
  });

  if (
    !staff ||
    !staff.is_active ||
    !staff.two_factor_enabled ||
    !staff.two_factor_secret ||
    (staff.role !== Role.OWNER && staff.role !== Role.MANAGER)
  ) {
    throw new AppError(
      401,
      ApiErrorCode.UNAUTHORIZED,
      'Two-factor authentication is not active for this account.'
    );
  }

  if (!verifyTotpCode(staff.two_factor_secret, input.code)) {
    pinAttemptGuard.recordFailure(lockoutKey);
    throw new AppError(
      401,
      ApiErrorCode.UNAUTHORIZED,
      'Invalid 6-digit authenticator code.'
    );
  }

  pinAttemptGuard.reset(lockoutKey);

  const accessToken = signStaffPortalToken({
    staffId: staff.id,
    restaurantId: staff.restaurant_id,
    role: staff.role as SharedRole,
  });

  return {
    requires_two_factor: false as const,
    access_token: accessToken,
    restaurant_id: staff.restaurant_id,
    onboarding_completed: staff.restaurant.onboarding_completed,
    restaurant: staff.restaurant,
    staff: {
      id: staff.id,
      full_name: staff.full_name,
      email: staff.email,
      role: staff.role,
      allowed_pages: resolveAllowedPages(staff.role, staff.allowed_pages),
    },
  };
}

export async function getTwoFactorStatus(staffId: string) {
  const staff = await prisma.staffUser.findUnique({
    where: { id: staffId },
    select: { two_factor_enabled: true, email: true },
  });
  if (!staff) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Staff account not found.');
  }
  return {
    two_factor_enabled: staff.two_factor_enabled,
    email: staff.email,
  };
}

export async function setupTwoFactor(staffId: string) {
  const staff = await prisma.staffUser.findUnique({
    where: { id: staffId },
    select: { id: true, email: true, full_name: true, role: true },
  });
  if (!staff || (staff.role !== Role.OWNER && staff.role !== Role.MANAGER)) {
    throw new AppError(403, ApiErrorCode.FORBIDDEN, 'Manager or Owner role required.');
  }

  const secret = generateBase32Secret(20);
  await prisma.staffUser.update({
    where: { id: staff.id },
    data: { two_factor_secret: secret },
  });

  const otpauthUrl = buildTotpOtpAuthUrl({
    email: staff.email || staff.full_name,
    issuer: 'DineFlow',
    secret,
  });

  return {
    secret,
    otpauth_url: otpauthUrl,
  };
}

export async function enableTwoFactor(
  staffId: string,
  input: TwoFactorCodeInput
) {
  const staff = await prisma.staffUser.findUnique({
    where: { id: staffId },
    select: { id: true, two_factor_secret: true },
  });
  if (!staff || !staff.two_factor_secret) {
    throw new AppError(
      400,
      ApiErrorCode.VALIDATION_ERROR,
      'Start 2FA setup first before verifying a code.'
    );
  }

  if (!verifyTotpCode(staff.two_factor_secret, input.code)) {
    throw new AppError(
      400,
      ApiErrorCode.VALIDATION_ERROR,
      'Incorrect 6-digit code. Check your phone clock and try again.'
    );
  }

  await prisma.staffUser.update({
    where: { id: staff.id },
    data: { two_factor_enabled: true },
  });

  return { ok: true, two_factor_enabled: true };
}

export async function disableTwoFactor(
  staffId: string,
  input: DisableTwoFactorInput
) {
  const staff = await prisma.staffUser.findUnique({
    where: { id: staffId },
    select: { id: true, password_hash: true },
  });
  if (!staff || !staff.password_hash) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Account not found.');
  }

  const valid = await bcrypt.compare(input.password, staff.password_hash);
  if (!valid) {
    throw new AppError(
      401,
      ApiErrorCode.UNAUTHORIZED,
      'Incorrect password. 2FA remains enabled.'
    );
  }

  await prisma.staffUser.update({
    where: { id: staff.id },
    data: { two_factor_enabled: false, two_factor_secret: null },
  });

  return { ok: true, two_factor_enabled: false };
}

export async function requestPasswordReset(input: ForgotPasswordInput) {
  const emailConfigured = isEmailConfigured();
  const genericResponse = {
    ok: true,
    message: emailConfigured
      ? 'If an account with that email exists, a password reset link has been sent to your inbox.'
      : 'If an account with that email exists, a password reset link has been generated (check server logs in local development).',
  };

  const staff = await prisma.staffUser.findUnique({
    where: { email: input.email },
  });

  if (
    !staff ||
    !staff.is_active ||
    !staff.password_hash ||
    !staff.email ||
    (staff.role !== Role.OWNER && staff.role !== Role.MANAGER)
  ) {
    return genericResponse;
  }

  const rawToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = crypto
    .createHash('sha256')
    .update(rawToken)
    .digest('hex');
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

  await prisma.staffUser.update({
    where: { id: staff.id },
    data: {
      password_reset_token_hash: tokenHash,
      password_reset_expires_at: expiresAt,
    },
  });

  const webOrigin =
    env.WEB_APP_URL?.trim().replace(/\/$/, '') ||
    env.CORS_ORIGIN.split(',')[0]?.trim().replace(/\/$/, '') ||
    'http://localhost:3000';
  const resetUrl = `${webOrigin}/admin/reset-password?token=${rawToken}`;

  const emailContent = buildPasswordResetEmailContent({
    fullName: staff.full_name,
    resetUrl,
    expiresMinutes: 15,
  });

  const sendResult = await sendEmail({
    to: staff.email,
    ...emailContent,
  });

  if (!sendResult.sent && env.NODE_ENV !== 'production') {
    console.info(
      `[Auth] Password reset link for ${staff.email} (valid 15m): ${resetUrl}`
    );
  }

  return genericResponse;
}

export async function resetPasswordWithToken(input: ResetPasswordInput) {
  const tokenHash = crypto
    .createHash('sha256')
    .update(input.token)
    .digest('hex');

  const staff = await prisma.staffUser.findFirst({
    where: {
      password_reset_token_hash: tokenHash,
      password_reset_expires_at: { gt: new Date() },
      is_active: true,
    },
  });

  if (
    !staff ||
    (staff.role !== Role.OWNER && staff.role !== Role.MANAGER)
  ) {
    throw new AppError(
      400,
      ApiErrorCode.VALIDATION_ERROR,
      'This password reset link or token is invalid or has expired.'
    );
  }

  const passwordHash = await bcrypt.hash(input.new_password, 12);

  await prisma.staffUser.update({
    where: { id: staff.id },
    data: {
      password_hash: passwordHash,
      password_reset_token_hash: null,
      password_reset_expires_at: null,
    },
  });

  return {
    ok: true,
    message: 'Your password has been updated. You can now sign in.',
  };
}

export async function registerStoreDevice(
  restaurantId: string,
  input: RegisterDeviceInput
) {
  const rawSecret = crypto.randomBytes(32).toString('hex');
  const secretHash = await bcrypt.hash(rawSecret, 10);

  const device = await prisma.registeredDevice.create({
    data: {
      restaurant_id: restaurantId,
      device_name: input.device_name,
      device_type: input.device_type,
      device_secret_hash: secretHash,
      last_seen_at: new Date(),
    },
    select: {
      id: true,
      restaurant_id: true,
      device_name: true,
      device_type: true,
      is_active: true,
      created_at: true,
    },
  });

  return {
    device,
    device_token: `${device.id}.${rawSecret}`,
  };
}

export async function listStoreDevices(restaurantId: string) {
  return prisma.registeredDevice.findMany({
    where: { restaurant_id: restaurantId },
    select: {
      id: true,
      device_name: true,
      device_type: true,
      is_active: true,
      last_seen_at: true,
      created_at: true,
    },
    orderBy: [{ is_active: 'desc' }, { created_at: 'desc' }],
  });
}

export async function revokeStoreDevice(restaurantId: string, deviceId: string) {
  const existing = await prisma.registeredDevice.findFirst({
    where: { id: deviceId, restaurant_id: restaurantId },
  });
  if (!existing) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Registered device not found.');
  }
  return prisma.registeredDevice.update({
    where: { id: deviceId },
    data: { is_active: false },
    select: { id: true, device_name: true, is_active: true },
  });
}

export async function listDeviceStaff(restaurantId: string) {
  const rows = await prisma.staffUser.findMany({
    where: {
      restaurant_id: restaurantId,
      is_active: true,
    },
    select: {
      id: true,
      full_name: true,
      role: true,
      assigned_station_ids: true,
      assigned_floor_ids: true,
      allowed_pages: true,
    },
    orderBy: [{ role: 'asc' }, { full_name: 'asc' }],
  });

  return rows.map((row) => ({
    ...row,
    allowed_pages: resolveAllowedPages(row.role, row.allowed_pages),
  }));
}

export async function switchStaffByPin(
  device: { id: string; restaurant_id: string },
  input: StaffPinSwitchInput
) {
  const lockoutKey = `pin-switch:${device.id}`;
  pinAttemptGuard.assertAllowed(lockoutKey);

  const staff = await prisma.staffUser.findFirst({
    where: {
      id: input.staff_id,
      restaurant_id: device.restaurant_id,
      is_active: true,
    },
  });

  if (!staff) {
    pinAttemptGuard.recordFailure(lockoutKey);
    throw new AppError(
      401,
      ApiErrorCode.UNAUTHORIZED,
      'Invalid staff member or PIN.'
    );
  }

  const validPin = await bcrypt.compare(input.pin, staff.pin_hash);
  if (!validPin) {
    pinAttemptGuard.recordFailure(lockoutKey);
    throw new AppError(
      401,
      ApiErrorCode.UNAUTHORIZED,
      'Invalid staff member or PIN.'
    );
  }

  pinAttemptGuard.reset(lockoutKey);

  const staffSessionToken = signStaffPinSessionToken({
    staffId: staff.id,
    restaurantId: staff.restaurant_id,
    role: staff.role as SharedRole,
    deviceId: device.id,
  });

  return {
    staff_session_token: staffSessionToken,
    expires_in_seconds: 4 * 60 * 60,
    staff: {
      id: staff.id,
      full_name: staff.full_name,
      role: staff.role,
      assigned_station_ids: staff.assigned_station_ids,
      assigned_floor_ids: staff.assigned_floor_ids,
      allowed_pages: resolveAllowedPages(staff.role, staff.allowed_pages),
    },
  };
}

export async function verifyManagerOverridePin(
  actor: { id: string; restaurant_id: string },
  input: ManagerVerifyPinInput
) {
  const lockoutKey = `override:${actor.restaurant_id}:${actor.id}`;
  pinAttemptGuard.assertAllowed(lockoutKey);

  const managers = await prisma.staffUser.findMany({
    where: {
      restaurant_id: actor.restaurant_id,
      is_active: true,
      role: { in: [Role.OWNER, Role.MANAGER] },
    },
    select: {
      id: true,
      full_name: true,
      role: true,
      pin_hash: true,
    },
  });

  let matchedManager: (typeof managers)[number] | null = null;
  for (const manager of managers) {
    if (await bcrypt.compare(input.pin, manager.pin_hash)) {
      matchedManager = manager;
      break;
    }
  }

  if (!matchedManager) {
    pinAttemptGuard.recordFailure(lockoutKey);
    throw new AppError(
      403,
      ApiErrorCode.MANAGER_PIN_REQUIRED,
      'Invalid Manager PIN.'
    );
  }

  pinAttemptGuard.reset(lockoutKey);

  const overrideToken = signManagerOverrideToken({
    managerId: matchedManager.id,
    restaurantId: actor.restaurant_id,
    role: matchedManager.role as SharedRole,
  });

  return {
    override_token: overrideToken,
    expires_in_seconds: 120,
    manager: {
      id: matchedManager.id,
      full_name: matchedManager.full_name,
      role: matchedManager.role,
    },
  };
}

export async function getCurrentStaffContext(staffId: string) {
  const staff = await prisma.staffUser.findUnique({
    where: { id: staffId },
    select: {
      id: true,
      restaurant_id: true,
      full_name: true,
      email: true,
      role: true,
      assigned_station_ids: true,
      assigned_floor_ids: true,
      allowed_pages: true,
      restaurant: {
        select: {
          id: true,
          slug: true,
          name: true,
          currency_code: true,
          timezone: true,
          onboarding_completed: true,
          is_paused: true,
        },
      },
    },
  });

  if (!staff) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Staff account not found.');
  }

  return {
    ...staff,
    allowed_pages: resolveAllowedPages(staff.role, staff.allowed_pages),
  };
}

export type { CreateStaffInput };

import {
  ApiErrorCode,
  type CreateStaffInput,
  resolveAllowedPages,
  sanitizeAssignablePages,
  type UpdateStaffInput,
} from '@food-platform/shared';
import { Prisma, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/app-error.js';

const STAFF_SAFE_SELECT = {
  id: true,
  restaurant_id: true,
  full_name: true,
  email: true,
  role: true,
  assigned_station_ids: true,
  assigned_floor_ids: true,
  allowed_pages: true,
  is_active: true,
  created_at: true,
  updated_at: true,
} satisfies Prisma.StaffUserSelect;

function formatStaffOutput<
  T extends { role: Role; allowed_pages: unknown },
>(member: T) {
  return {
    ...member,
    allowed_pages: resolveAllowedPages(member.role, member.allowed_pages),
  };
}

export async function listAdminStaff(restaurantId: string) {
  const rows = await prisma.staffUser.findMany({
    where: { restaurant_id: restaurantId },
    select: STAFF_SAFE_SELECT,
    orderBy: [{ is_active: 'desc' }, { role: 'asc' }, { full_name: 'asc' }],
  });
  return rows.map(formatStaffOutput);
}

export async function createAdminStaff(
  restaurantId: string,
  input: CreateStaffInput
) {
  if (input.email) {
    const existing = await prisma.staffUser.findUnique({
      where: { email: input.email },
    });
    if (existing) {
      throw new AppError(
        409,
        'EMAIL_ALREADY_REGISTERED',
        'A staff user with this email already exists.'
      );
    }
  }

  const pinHash = await bcrypt.hash(input.pin, 10);

  let allowedPagesValue: Prisma.InputJsonValue | typeof Prisma.JsonNull =
    Prisma.JsonNull;
  if (Array.isArray(input.allowed_pages)) {
    const clean = sanitizeAssignablePages(input.allowed_pages);
    if (clean.length === 0) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        'Select at least 1 valid assignable page for this staff member.'
      );
    }
    allowedPagesValue = clean;
  }

  const created = await prisma.staffUser.create({
    data: {
      restaurant_id: restaurantId,
      full_name: input.full_name,
      email: input.email ?? null,
      pin_hash: pinHash,
      role: input.role as Role,
      assigned_station_ids:
        input.assigned_station_ids === null
          ? Prisma.JsonNull
          : input.assigned_station_ids,
      assigned_floor_ids:
        input.assigned_floor_ids === null
          ? Prisma.JsonNull
          : input.assigned_floor_ids,
      allowed_pages: allowedPagesValue,
    },
    select: STAFF_SAFE_SELECT,
  });

  return formatStaffOutput(created);
}

export async function updateAdminStaff(
  restaurantId: string,
  staffId: string,
  actor: { id: string; role: Role },
  input: UpdateStaffInput
) {
  const existing = await prisma.staffUser.findFirst({
    where: { id: staffId, restaurant_id: restaurantId },
  });

  if (!existing) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Staff member not found.');
  }

  if (existing.role === Role.OWNER && actor.role !== Role.OWNER) {
    throw new AppError(
      403,
      ApiErrorCode.FORBIDDEN,
      'Only the restaurant owner can modify the owner account.'
    );
  }

  if (actor.id === staffId && input.is_active === false) {
    throw new AppError(
      400,
      ApiErrorCode.VALIDATION_ERROR,
      'You cannot deactivate your own account.'
    );
  }

  if (input.email && input.email !== existing.email) {
    const emailOwner = await prisma.staffUser.findUnique({
      where: { email: input.email },
    });
    if (emailOwner && emailOwner.id !== staffId) {
      throw new AppError(
        409,
        'EMAIL_ALREADY_REGISTERED',
        'Another staff account already uses this email.'
      );
    }
  }

  const nextPinHash = input.pin ? await bcrypt.hash(input.pin, 10) : undefined;

  let allowedPagesPatch:
    | { allowed_pages: Prisma.InputJsonValue | typeof Prisma.JsonNull }
    | Record<string, never> = {};
  if (input.allowed_pages !== undefined && existing.role !== Role.OWNER) {
    if (input.allowed_pages === null) {
      allowedPagesPatch = { allowed_pages: Prisma.JsonNull };
    } else {
      const clean = sanitizeAssignablePages(input.allowed_pages);
      if (clean.length === 0) {
        throw new AppError(
          400,
          ApiErrorCode.VALIDATION_ERROR,
          'Select at least 1 valid assignable page for this staff member.'
        );
      }
      allowedPagesPatch = { allowed_pages: clean };
    }
  }

  const updated = await prisma.staffUser.update({
    where: { id: staffId },
    data: {
      ...(input.full_name !== undefined ? { full_name: input.full_name } : {}),
      ...(input.email !== undefined ? { email: input.email } : {}),
      ...(input.role !== undefined && existing.role !== Role.OWNER
        ? { role: input.role as Role }
        : {}),
      ...(nextPinHash !== undefined ? { pin_hash: nextPinHash } : {}),
      ...(input.assigned_station_ids !== undefined
        ? {
            assigned_station_ids:
              input.assigned_station_ids === null
                ? Prisma.JsonNull
                : input.assigned_station_ids,
          }
        : {}),
      ...(input.assigned_floor_ids !== undefined
        ? {
            assigned_floor_ids:
              input.assigned_floor_ids === null
                ? Prisma.JsonNull
                : input.assigned_floor_ids,
          }
        : {}),
      ...allowedPagesPatch,
      ...(input.is_active !== undefined ? { is_active: input.is_active } : {}),
    },
    select: STAFF_SAFE_SELECT,
  });

  return formatStaffOutput(updated);
}

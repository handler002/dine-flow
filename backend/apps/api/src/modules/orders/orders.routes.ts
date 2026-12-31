import { createOrderSchema } from '@food-platform/shared';
import { PaymentMethod, Role } from '@prisma/client';
import { PageKey } from '@food-platform/shared';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import {
  optionalStaffAuth,
  requireManagerOverride,
  requirePageAccess,
  requireWaiterOrAbove,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/async-handler.js';
import { type ManagerOverrideJwtPayload, verifyJwt } from '../../utils/auth-tokens.js';
import {
  approveWaitingOrder,
  cancelOrderByGuest,
  confirmTakeawayCounterPayment,
  placeOrder,
  rejectWaitingOrder,
  removePendingOrderItem,
  resolveGuestCancelRequest,
} from './orders.service.js';

const guestCancelSchema = z.object({
  device_token: z.string().min(6).max(128),
  reason: z.string().trim().max(240).optional(),
});

const rejectOrderSchema = z.object({
  reason: z.string().trim().max(240).optional(),
  block_device: z.boolean().default(false),
});

const removeUnavailableItemSchema = z.object({
  reason: z.string().trim().max(240).optional(),
});

const confirmCounterPaymentSchema = z.object({
  method: z
    .enum([
      PaymentMethod.CASH,
      PaymentMethod.CARD_POS_MACHINE,
      PaymentMethod.UPI_COUNTER_QR,
    ])
    .default(PaymentMethod.CASH),
});

const resolveCancelRequestSchema = z.object({
  approve: z.boolean(),
  reason_note: z.string().trim().max(240).optional(),
});

export const ordersRouter = Router();

ordersRouter.post(
  '/',
  optionalStaffAuth,
  asyncHandler(async (req, res) => {
    const input = createOrderSchema.parse(req.body);
    let allowUnpaidTabOverride = Boolean(
      req.staff &&
        (req.staff.role === Role.OWNER || req.staff.role === Role.MANAGER)
    );

    if (!allowUnpaidTabOverride && req.staff) {
      const rawOverride = req.headers['x-override-token'];
      const overrideToken =
        typeof rawOverride === 'string' ? rawOverride.trim() : '';
      if (overrideToken) {
        try {
          const payload = verifyJwt<ManagerOverrideJwtPayload>(overrideToken);
          if (
            payload.token_kind === 'MANAGER_OVERRIDE' &&
            payload.restaurant_id === req.staff.restaurant_id &&
            (payload.role === Role.OWNER || payload.role === Role.MANAGER)
          ) {
            const manager = await prisma.staffUser.findUnique({
              where: { id: payload.sub },
              select: { is_active: true, restaurant_id: true, role: true },
            });
            if (
              manager &&
              manager.is_active &&
              manager.restaurant_id === req.staff.restaurant_id &&
              (manager.role === Role.OWNER || manager.role === Role.MANAGER)
            ) {
              allowUnpaidTabOverride = true;
            }
          }
        } catch {
          // Ignore invalid/expired override header on regular order placement
        }
      }
    }

    const result = await placeOrder(
      input,
      req.staff
        ? { id: req.staff.id, restaurant_id: req.staff.restaurant_id }
        : undefined,
      { allowUnpaidTabOverride }
    );
    res.status(201).json(result);
  })
);

ordersRouter.post(
  '/:id/cancel',
  asyncHandler(async (req, res) => {
    const { device_token, reason } = guestCancelSchema.parse(req.body);
    const result = await cancelOrderByGuest(
      String(req.params.id),
      device_token,
      reason
    );
    res.status(200).json(result);
  })
);

export const staffOrdersRouter = Router();
staffOrdersRouter.use(requireWaiterOrAbove, requirePageAccess(PageKey.POS));

staffOrdersRouter.post(
  '/orders/:id/approve',
  asyncHandler(async (req, res) => {
    const result = await approveWaitingOrder(
      req.staff!.restaurant_id,
      req.staff!.id,
      String(req.params.id)
    );
    res.status(200).json(result);
  })
);

staffOrdersRouter.post(
  '/orders/:id/reject',
  asyncHandler(async (req, res) => {
    const input = rejectOrderSchema.parse(req.body ?? {});
    const result = await rejectWaitingOrder(
      req.staff!.restaurant_id,
      req.staff!.id,
      String(req.params.id),
      input
    );
    res.status(200).json(result);
  })
);

staffOrdersRouter.post(
  '/orders/:id/items/:itemId/remove-unavailable',
  asyncHandler(async (req, res) => {
    const input = removeUnavailableItemSchema.parse(req.body ?? {});
    const result = await removePendingOrderItem(
      req.staff!.restaurant_id,
      req.staff!.id,
      String(req.params.id),
      String(req.params.itemId),
      input.reason
    );
    res.status(200).json(result);
  })
);

staffOrdersRouter.post(
  '/takeaway/:id/confirm-counter-payment',
  asyncHandler(async (req, res) => {
    const { method } = confirmCounterPaymentSchema.parse(req.body ?? {});
    const result = await confirmTakeawayCounterPayment(
      req.staff!.restaurant_id,
      req.staff!.id,
      String(req.params.id),
      method
    );
    res.status(200).json(result);
  })
);

staffOrdersRouter.post(
  '/orders/:id/cancel-request/resolve',
  requireManagerOverride,
  asyncHandler(async (req, res) => {
    const input = resolveCancelRequestSchema.parse(req.body);
    const result = await resolveGuestCancelRequest(
      req.staff!.restaurant_id,
      req.staff!.id,
      req.overrideManager!.id,
      String(req.params.id),
      input.approve,
      input.reason_note
    );
    res.status(200).json(result);
  })
);

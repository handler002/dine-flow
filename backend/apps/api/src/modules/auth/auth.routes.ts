import {
  disableTwoFactorSchema,
  forgotPasswordSchema,
  managerVerifyPinSchema,
  ownerLoginSchema,
  ownerRegisterSchema,
  PageKey,
  registerDeviceSchema,
  resetPasswordSchema,
  staffPinSwitchSchema,
  twoFactorCodeSchema,
  verifyTwoFactorLoginSchema,
} from '@food-platform/shared';
import { Router } from 'express';
import {
  requireKitchenOrAbove,
  requireManager,
  requirePageAccess,
  requireRegisteredDevice,
  requireWaiterOrAbove,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/async-handler.js';
import {
  disableTwoFactor,
  enableTwoFactor,
  getCurrentStaffContext,
  getTwoFactorStatus,
  listDeviceStaff,
  listStoreDevices,
  loginOwnerOrManager,
  registerOwner,
  registerStoreDevice,
  requestPasswordReset,
  resetPasswordWithToken,
  revokeStoreDevice,
  setupTwoFactor,
  switchStaffByPin,
  verifyManagerOverridePin,
  verifyTwoFactorLogin,
} from './auth.service.js';

export const authRouter = Router();

authRouter.post(
  '/owner/register',
  asyncHandler(async (req, res) => {
    const input = ownerRegisterSchema.parse(req.body);
    const result = await registerOwner(input);
    res.status(201).json(result);
  })
);

authRouter.post(
  '/owner/login',
  asyncHandler(async (req, res) => {
    const input = ownerLoginSchema.parse(req.body);
    const result = await loginOwnerOrManager(input);
    res.status(200).json(result);
  })
);

authRouter.post(
  '/owner/forgot-password',
  asyncHandler(async (req, res) => {
    const input = forgotPasswordSchema.parse(req.body);
    const result = await requestPasswordReset(input);
    res.status(200).json(result);
  })
);

authRouter.post(
  '/owner/reset-password',
  asyncHandler(async (req, res) => {
    const input = resetPasswordSchema.parse(req.body);
    const result = await resetPasswordWithToken(input);
    res.status(200).json(result);
  })
);

authRouter.get(
  '/me',
  requireKitchenOrAbove,
  asyncHandler(async (req, res) => {
    const result = await getCurrentStaffContext(req.staff!.id);
    res.status(200).json(result);
  })
);

authRouter.post(
  '/device/register',
  requireManager,
  requirePageAccess(PageKey.SETTINGS),
  asyncHandler(async (req, res) => {
    const input = registerDeviceSchema.parse(req.body);
    const result = await registerStoreDevice(req.staff!.restaurant_id, input);
    res.status(201).json(result);
  })
);

authRouter.get(
  '/devices',
  requireManager,
  requirePageAccess(PageKey.SETTINGS),
  asyncHandler(async (req, res) => {
    const devices = await listStoreDevices(req.staff!.restaurant_id);
    res.status(200).json({ devices });
  })
);

authRouter.delete(
  '/devices/:id',
  requireManager,
  requirePageAccess(PageKey.SETTINGS),
  asyncHandler(async (req, res) => {
    const device = await revokeStoreDevice(
      req.staff!.restaurant_id,
      String(req.params.id)
    );
    res.status(200).json({ device });
  })
);

authRouter.get(
  '/device/staff-list',
  requireRegisteredDevice(),
  asyncHandler(async (req, res) => {
    const staff = await listDeviceStaff(req.registeredDevice!.restaurant_id);
    res.status(200).json({ staff });
  })
);

authRouter.post(
  '/staff/pin-switch',
  requireRegisteredDevice(),
  asyncHandler(async (req, res) => {
    const input = staffPinSwitchSchema.parse(req.body);
    const result = await switchStaffByPin(req.registeredDevice!, input);
    res.status(200).json(result);
  })
);

authRouter.post(
  '/manager/verify-pin',
  requireWaiterOrAbove,
  asyncHandler(async (req, res) => {
    const input = managerVerifyPinSchema.parse(req.body);
    const result = await verifyManagerOverridePin(req.staff!, input);
    res.status(200).json(result);
  })
);

authRouter.post(
  '/owner/verify-2fa',
  asyncHandler(async (req, res) => {
    const input = verifyTwoFactorLoginSchema.parse(req.body);
    const result = await verifyTwoFactorLogin(input);
    res.status(200).json(result);
  })
);

authRouter.get(
  '/owner/2fa/status',
  requireManager,
  asyncHandler(async (req, res) => {
    const result = await getTwoFactorStatus(req.staff!.id);
    res.status(200).json(result);
  })
);

authRouter.post(
  '/owner/2fa/setup',
  requireManager,
  asyncHandler(async (req, res) => {
    const result = await setupTwoFactor(req.staff!.id);
    res.status(200).json(result);
  })
);

authRouter.post(
  '/owner/2fa/enable',
  requireManager,
  asyncHandler(async (req, res) => {
    const input = twoFactorCodeSchema.parse(req.body);
    const result = await enableTwoFactor(req.staff!.id, input);
    res.status(200).json(result);
  })
);

authRouter.post(
  '/owner/2fa/disable',
  requireManager,
  asyncHandler(async (req, res) => {
    const input = disableTwoFactorSchema.parse(req.body);
    const result = await disableTwoFactor(req.staff!.id, input);
    res.status(200).json(result);
  })
);

import {
  createFloorZoneSchema,
  createTableSchema,
  PageKey,
  updateFloorZoneSchema,
  updateTableSchema,
} from '@food-platform/shared';
import { Router } from 'express';
import { requireManager, requirePageAccess } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/async-handler.js';
import {
  createFloorZone,
  createTable,
  deleteFloorZone,
  deleteTable,
  listFloorsAndTables,
  regenerateTableQr,
  updateFloorZone,
  updateTable,
} from './tables.service.js';

export const adminTablesRouter = Router();
adminTablesRouter.use(requireManager);

// Floors
adminTablesRouter.get(
  '/floors',
  asyncHandler(async (req, res) => {
    const data = await listFloorsAndTables(req.staff!.restaurant_id);
    res.status(200).json(data);
  })
);
adminTablesRouter.post(
  '/floors',
  requirePageAccess(PageKey.TABLES),
  asyncHandler(async (req, res) => {
    const input = createFloorZoneSchema.parse(req.body);
    const floor = await createFloorZone(req.staff!.restaurant_id, input);
    res.status(201).json({ floor });
  })
);
adminTablesRouter.patch(
  '/floors/:id',
  requirePageAccess(PageKey.TABLES),
  asyncHandler(async (req, res) => {
    const input = updateFloorZoneSchema.parse(req.body);
    const floor = await updateFloorZone(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ floor });
  })
);
adminTablesRouter.delete(
  '/floors/:id',
  requirePageAccess(PageKey.TABLES),
  asyncHandler(async (req, res) => {
    const result = await deleteFloorZone(
      req.staff!.restaurant_id,
      String(req.params.id)
    );
    res.status(200).json(result);
  })
);

// Tables
adminTablesRouter.get(
  '/tables',
  asyncHandler(async (req, res) => {
    const data = await listFloorsAndTables(req.staff!.restaurant_id);
    res.status(200).json(data);
  })
);
adminTablesRouter.post(
  '/tables',
  requirePageAccess(PageKey.TABLES),
  asyncHandler(async (req, res) => {
    const input = createTableSchema.parse(req.body);
    const table = await createTable(req.staff!.restaurant_id, input);
    res.status(201).json({ table });
  })
);
adminTablesRouter.patch(
  '/tables/:id',
  requirePageAccess(PageKey.TABLES),
  asyncHandler(async (req, res) => {
    const input = updateTableSchema.parse(req.body);
    const table = await updateTable(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ table });
  })
);
adminTablesRouter.post(
  '/tables/:id/regenerate-qr',
  requirePageAccess(PageKey.TABLES),
  asyncHandler(async (req, res) => {
    const table = await regenerateTableQr(
      req.staff!.restaurant_id,
      String(req.params.id)
    );
    res.status(200).json({ table });
  })
);
adminTablesRouter.delete(
  '/tables/:id',
  requirePageAccess(PageKey.TABLES),
  asyncHandler(async (req, res) => {
    const result = await deleteTable(
      req.staff!.restaurant_id,
      String(req.params.id)
    );
    res.status(200).json(result);
  })
);

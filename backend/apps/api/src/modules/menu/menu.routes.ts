import {
  createMenuCategorySchema,
  createMenuGroupSchema,
  createMenuItemSchema,
  createModifierGroupSchema,
  kdsStockToggleSchema,
  linkItemModifiersSchema,
  PageKey,
  updateMenuCategorySchema,
  updateMenuGroupSchema,
  updateMenuItemSchema,
  updateModifierGroupSchema,
  upsertModifierOptionSchema,
} from '@food-platform/shared';
import { Router } from 'express';
import {
  requireKitchenOrAbove,
  requireManager,
  requirePageAccess,
} from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/async-handler.js';
import {
  addModifierOption,
  createMenuCategory,
  createMenuGroup,
  createMenuItem,
  createModifierGroup,
  deleteMenuCategory,
  deleteMenuGroup,
  deleteMenuItem,
  deleteModifierGroup,
  deleteModifierOption,
  linkItemModifiers,
  listMenuCategories,
  listMenuGroups,
  listMenuItems,
  listModifierGroups,
  toggleItemStockFromKds,
  updateMenuCategory,
  updateMenuGroup,
  updateMenuItem,
  updateModifierGroup,
  updateModifierOption,
} from './menu.service.js';

export const adminMenuRouter = Router();
adminMenuRouter.use(requireManager);

// Groups
adminMenuRouter.get(
  '/groups',
  requirePageAccess(PageKey.MENU, PageKey.DASHBOARD, PageKey.INVENTORY, PageKey.REPORTS),
  asyncHandler(async (req, res) => {
    const groups = await listMenuGroups(req.staff!.restaurant_id);
    res.status(200).json({ groups });
  })
);
adminMenuRouter.post(
  '/groups',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = createMenuGroupSchema.parse(req.body);
    const group = await createMenuGroup(req.staff!.restaurant_id, input);
    res.status(201).json({ group });
  })
);
adminMenuRouter.patch(
  '/groups/:id',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = updateMenuGroupSchema.parse(req.body);
    const group = await updateMenuGroup(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ group });
  })
);
adminMenuRouter.delete(
  '/groups/:id',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const result = await deleteMenuGroup(
      req.staff!.restaurant_id,
      String(req.params.id)
    );
    res.status(200).json(result);
  })
);

// Categories
adminMenuRouter.get(
  '/categories',
  asyncHandler(async (req, res) => {
    const categories = await listMenuCategories(req.staff!.restaurant_id);
    res.status(200).json({ categories });
  })
);
adminMenuRouter.post(
  '/categories',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = createMenuCategorySchema.parse(req.body);
    const category = await createMenuCategory(req.staff!.restaurant_id, input);
    res.status(201).json({ category });
  })
);
adminMenuRouter.patch(
  '/categories/:id',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = updateMenuCategorySchema.parse(req.body);
    const category = await updateMenuCategory(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ category });
  })
);
adminMenuRouter.delete(
  '/categories/:id',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const result = await deleteMenuCategory(
      req.staff!.restaurant_id,
      String(req.params.id)
    );
    res.status(200).json(result);
  })
);

// Items
adminMenuRouter.get(
  '/items',
  asyncHandler(async (req, res) => {
    const items = await listMenuItems(req.staff!.restaurant_id);
    res.status(200).json({ items });
  })
);
adminMenuRouter.post(
  '/items',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = createMenuItemSchema.parse(req.body);
    const item = await createMenuItem(req.staff!.restaurant_id, input);
    res.status(201).json({ item });
  })
);
adminMenuRouter.patch(
  '/items/:id',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = updateMenuItemSchema.parse(req.body);
    const item = await updateMenuItem(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ item });
  })
);
adminMenuRouter.delete(
  '/items/:id',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const result = await deleteMenuItem(
      req.staff!.restaurant_id,
      String(req.params.id)
    );
    res.status(200).json(result);
  })
);
adminMenuRouter.put(
  '/items/:id/modifiers',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = linkItemModifiersSchema.parse(req.body);
    const item = await linkItemModifiers(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ item });
  })
);

// Modifier Groups & Options
adminMenuRouter.get(
  '/modifier-groups',
  asyncHandler(async (req, res) => {
    const modifier_groups = await listModifierGroups(req.staff!.restaurant_id);
    res.status(200).json({ modifier_groups });
  })
);
adminMenuRouter.post(
  '/modifier-groups',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = createModifierGroupSchema.parse(req.body);
    const modifier_group = await createModifierGroup(
      req.staff!.restaurant_id,
      input
    );
    res.status(201).json({ modifier_group });
  })
);
adminMenuRouter.patch(
  '/modifier-groups/:id',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = updateModifierGroupSchema.parse(req.body);
    const modifier_group = await updateModifierGroup(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ modifier_group });
  })
);
adminMenuRouter.delete(
  '/modifier-groups/:id',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const result = await deleteModifierGroup(
      req.staff!.restaurant_id,
      String(req.params.id)
    );
    res.status(200).json(result);
  })
);

adminMenuRouter.post(
  '/modifier-groups/:id/options',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = upsertModifierOptionSchema.parse(req.body);
    const option = await addModifierOption(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(201).json({ option });
  })
);
adminMenuRouter.patch(
  '/modifier-groups/:id/options/:optionId',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = upsertModifierOptionSchema.partial().parse(req.body);
    const option = await updateModifierOption(
      req.staff!.restaurant_id,
      String(req.params.id),
      String(req.params.optionId),
      input
    );
    res.status(200).json({ option });
  })
);
adminMenuRouter.delete(
  '/modifier-groups/:id/options/:optionId',
  requirePageAccess(PageKey.MENU),
  asyncHandler(async (req, res) => {
    const result = await deleteModifierOption(
      req.staff!.restaurant_id,
      String(req.params.id),
      String(req.params.optionId)
    );
    res.status(200).json(result);
  })
);

// KDS Quick Stock Toggle Router
export const kdsStockRouter = Router();
kdsStockRouter.patch(
  '/items/:id/stock',
  requireKitchenOrAbove,
  requirePageAccess(PageKey.KDS, PageKey.MENU),
  asyncHandler(async (req, res) => {
    const input = kdsStockToggleSchema.parse(req.body);
    const item = await toggleItemStockFromKds(
      req.staff!.restaurant_id,
      String(req.params.id),
      input
    );
    res.status(200).json({ item });
  })
);

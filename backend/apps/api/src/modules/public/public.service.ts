import { ApiErrorCode } from '@food-platform/shared';
import {
  ServiceRequestStatus,
  ServiceRequestType,
  TableSessionStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { AppError } from '../../utils/app-error.js';
import { menuCache } from '../../utils/menu-cache.js';
import { realtimeBus } from '../../utils/realtime.js';
import { evaluateStoreAvailability } from '../../utils/store-status.js';

const STALE_SESSION_THRESHOLD_MS = 45 * 60 * 1000; // 45 minutes

export async function resolvePublicRestaurant(
  slug?: string,
  restaurantId?: string
) {
  const restaurant = restaurantId
    ? await prisma.restaurant.findUnique({
        where: { id: restaurantId },
        include: { operating_hours: true },
      })
    : slug
      ? await prisma.restaurant.findUnique({
          where: { slug },
          include: { operating_hours: true },
        })
      : await prisma.restaurant.findFirst({
          orderBy: { created_at: 'asc' },
          include: { operating_hours: true },
        });

  if (!restaurant) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Restaurant not found.');
  }

  return restaurant;
}

export async function getPublicBootstrap(slug?: string, restaurantId?: string) {
  const restaurant = await resolvePublicRestaurant(slug, restaurantId);
  const availability = evaluateStoreAvailability(
    restaurant,
    restaurant.operating_hours
  );

  return {
    restaurant: {
      id: restaurant.id,
      slug: restaurant.slug,
      name: restaurant.name,
      restaurant_type: restaurant.restaurant_type,
      logo_url: restaurant.logo_url,
      brand_color_hex: restaurant.brand_color_hex,
      currency_code: restaurant.currency_code,
      timezone: restaurant.timezone,
      tax_inclusive_pricing: restaurant.tax_inclusive_pricing,
      onboarding_completed: restaurant.onboarding_completed,
      ...availability,
    },
  };
}

export async function getPublicTableInfo(qrToken: string) {
  const table = await prisma.restaurantTable.findFirst({
    where: { qr_token: qrToken, is_active: true },
    include: {
      floor_zone: { select: { id: true, name: true } },
      restaurant: { include: { operating_hours: true } },
      session_links: {
        where: {
          table_session: {
            status: {
              in: [
                TableSessionStatus.PENDING_OPEN,
                TableSessionStatus.OPEN,
                TableSessionStatus.PAYMENT_IN_PROGRESS,
              ],
            },
          },
        },
        include: {
          table_session: {
            select: {
              id: true,
              session_label: true,
              status: true,
              opened_at: true,
            },
          },
        },
        orderBy: { table_session: { opened_at: 'asc' } },
      },
    },
  });

  if (!table) {
    throw new AppError(
      404,
      ApiErrorCode.NOT_FOUND,
      'Invalid or inactive table QR code.'
    );
  }

  const availability = evaluateStoreAvailability(
    table.restaurant,
    table.restaurant.operating_hours
  );
  const nowMs = Date.now();

  const activeSessions = table.session_links.map((link) => {
    const sess = link.table_session;
    const isStaleWarning =
      sess.status === TableSessionStatus.OPEN &&
      nowMs - sess.opened_at.getTime() > STALE_SESSION_THRESHOLD_MS;

    return {
      id: sess.id,
      session_label: sess.session_label,
      status: sess.status,
      requires_join_code:
        sess.status === TableSessionStatus.OPEN ||
        sess.status === TableSessionStatus.PAYMENT_IN_PROGRESS,
      opened_at: sess.opened_at,
      is_stale_warning: isStaleWarning,
    };
  });

  return {
    restaurant: {
      id: table.restaurant.id,
      slug: table.restaurant.slug,
      name: table.restaurant.name,
      logo_url: table.restaurant.logo_url,
      brand_color_hex: table.restaurant.brand_color_hex,
      currency_code: table.restaurant.currency_code,
      tax_inclusive_pricing: table.restaurant.tax_inclusive_pricing,
      ...availability,
    },
    table: {
      id: table.id,
      table_name: table.table_name,
      seat_capacity: table.seat_capacity,
      floor_name: table.floor_zone.name,
    },
    active_sessions: activeSessions,
  };
}

export async function claimStaleTableSession(qrToken: string) {
  const table = await prisma.restaurantTable.findFirst({
    where: { qr_token: qrToken, is_active: true },
    include: {
      session_links: {
        where: {
          table_session: {
            status: {
              in: [
                TableSessionStatus.OPEN,
                TableSessionStatus.PAYMENT_IN_PROGRESS,
              ],
            },
          },
        },
        include: {
          table_session: {
            select: {
              id: true,
              restaurant_id: true,
              primary_table_id: true,
              status: true,
              opened_at: true,
            },
          },
        },
        orderBy: { table_session: { opened_at: 'asc' } },
      },
    },
  });

  if (!table) {
    throw new AppError(
      404,
      ApiErrorCode.NOT_FOUND,
      'Invalid or inactive table QR code.'
    );
  }

  const nowMs = Date.now();
  const staleSession = table.session_links
    .map((l) => l.table_session)
    .find((s) => nowMs - s.opened_at.getTime() > STALE_SESSION_THRESHOLD_MS);

  if (!staleSession) {
    return {
      notified: false,
      message: 'No stale unpaid session detected on this table.',
    };
  }

  const existingPending = await prisma.serviceRequest.findFirst({
    where: {
      table_session_id: staleSession.id,
      status: ServiceRequestStatus.PENDING,
      requested_at: { gte: new Date(nowMs - 2 * 60 * 1000) },
    },
  });

  if (existingPending) {
    return {
      notified: true,
      request_id: existingPending.id,
      message: 'Staff have already been alerted to check and clear this table.',
    };
  }

  const request = await prisma.serviceRequest.create({
    data: {
      table_session_id: staleSession.id,
      table_id: table.id,
      request_type: ServiceRequestType.CALL_WAITER,
      status: ServiceRequestStatus.PENDING,
    },
  });

  realtimeBus.publish('table:service_alert', {
    restaurantId: staleSession.restaurant_id,
    tableSessionId: staleSession.id,
    requestId: request.id,
  });

  return {
    notified: true,
    request_id: request.id,
    message: 'Staff have been notified that new guests are seated at this table.',
  };
}

export async function getPublicMenu(slug?: string, restaurantId?: string) {
  const restaurant = await resolvePublicRestaurant(slug, restaurantId);
  const availability = evaluateStoreAvailability(
    restaurant,
    restaurant.operating_hours
  );

  let compiledGroups = menuCache.get<unknown[]>(restaurant.id);

  if (!compiledGroups) {
    const defaultTaxSlab = await prisma.taxSlab.findFirst({
      where: {
        restaurant_id: restaurant.id,
        is_active: true,
        is_default: true,
      },
      select: { id: true, name: true, total_rate_bps: true },
    });

    const groups = await prisma.menuGroup.findMany({
      where: { restaurant_id: restaurant.id, is_active: true },
      orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
      include: {
        categories: {
          where: { is_active: true },
          orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
          include: {
            tax_slab: {
              select: { id: true, name: true, total_rate_bps: true },
            },
            items: {
              where: { is_active: true },
              orderBy: [{ is_bestseller: 'desc' }, { name: 'asc' }],
              include: {
                modifier_groups: {
                  where: { modifier_group: { is_active: true } },
                  orderBy: { sort_order: 'asc' },
                  include: {
                    modifier_group: {
                      include: {
                        options: {
                          orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    compiledGroups = groups.map((group) => ({
      id: group.id,
      name: group.name,
      sort_order: group.sort_order,
      categories: group.categories.map((cat) => ({
        id: cat.id,
        name: cat.name,
        sort_order: cat.sort_order,
        tax_slab: cat.tax_slab ?? defaultTaxSlab ?? null,
        items: cat.items.map((item) => ({
          id: item.id,
          item_code: item.item_code,
          name: item.name,
          description: item.description,
          image_url: item.image_url,
          model_3d_url: item.model_3d_url,
          model_status: item.model_3d_url ? 'AVAILABLE' : 'COMING_SOON',
          base_price_minor: item.base_price_minor,
          dietary_type: item.dietary_type,
          allergen_tags: item.allergen_tags,
          prep_time_minutes: item.prep_time_minutes,
          is_bestseller: item.is_bestseller,
          stock_mode: item.stock_mode,
          stock_count: item.stock_count,
          is_in_stock: item.is_in_stock,
          modifier_groups: item.modifier_groups.map((link) => ({
            id: link.modifier_group.id,
            name: link.modifier_group.name,
            group_type: link.modifier_group.group_type,
            min_select: link.modifier_group.min_select,
            max_select: link.modifier_group.max_select,
            options: link.modifier_group.options.map((opt) => ({
              id: opt.id,
              name: opt.name,
              price_delta_minor: opt.price_delta_minor,
              is_in_stock: opt.is_in_stock,
            })),
          })),
        })),
      })),
    }));

    menuCache.set(restaurant.id, compiledGroups);
  }

  return {
    restaurant: {
      id: restaurant.id,
      slug: restaurant.slug,
      name: restaurant.name,
      currency_code: restaurant.currency_code,
      tax_inclusive_pricing: restaurant.tax_inclusive_pricing,
      ...availability,
    },
    groups: compiledGroups,
  };
}

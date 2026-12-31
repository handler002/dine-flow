import { describe, expect, it } from 'vitest';
import { createMenuItemSchema, DietaryType } from '@food-platform/shared';

describe('MenuItem model_3d_url Validation', () => {
  const baseDish = {
    category_id: 'cat-1',
    name: 'Paneer Tikka',
    base_price_minor: 28000,
    dietary_type: DietaryType.VEG,
  };

  it('accepts null, omitted, relative /models/*.glb, and https .glb/.gltf URLs', () => {
    expect(createMenuItemSchema.safeParse(baseDish).success).toBe(true);
    expect(
      createMenuItemSchema.safeParse({ ...baseDish, model_3d_url: null }).success
    ).toBe(true);
    expect(
      createMenuItemSchema.safeParse({
        ...baseDish,
        model_3d_url: '/models/paneer-tikka.glb',
      }).success
    ).toBe(true);
    expect(
      createMenuItemSchema.safeParse({
        ...baseDish,
        model_3d_url: 'https://cdn.example.com/dishes/biryani.glb',
      }).success
    ).toBe(true);
    expect(
      createMenuItemSchema.safeParse({
        ...baseDish,
        model_3d_url: 'https://cdn.example.com/dishes/dosa.gltf',
      }).success
    ).toBe(true);
  });

  it('rejects flat images, javascript URLs, and non-GLB/GLTF paths', () => {
    expect(
      createMenuItemSchema.safeParse({
        ...baseDish,
        model_3d_url: 'https://cdn.example.com/dishes/pizza.png',
      }).success
    ).toBe(false);
    expect(
      createMenuItemSchema.safeParse({
        ...baseDish,
        model_3d_url: 'https://cdn.example.com/dishes/burger.jpg',
      }).success
    ).toBe(false);
    expect(
      createMenuItemSchema.safeParse({
        ...baseDish,
        model_3d_url: 'javascript:alert(1).glb',
      }).success
    ).toBe(false);
  });
});

import { TEXTURE_SETS } from './assetRegistry.generated';

/**
 * Photo texture sets live in public/textures/<id>/ as color.jpg (sRGB), normal.jpg (OpenGL convention)
 * and roughness.jpg. They are downloaded by `npm run assets:fetch` from the ids listed in
 * assets/manifests/*.json; credits are in public/CREDITS.md. Only CC0 assets are used.
 */
export type TextureSetName = keyof typeof TEXTURE_SETS;

export const isTextureSet = (name: string): name is TextureSetName => name in TEXTURE_SETS;

/** Real-world metres covered by one repeat of a texture set, from the photographed area. */
export const textureSizeMetres = (name: string) => (isTextureSet(name) ? TEXTURE_SETS[name].sizeMetres : 2);

export const textureUrl = (set: string, channel: 'color' | 'normal' | 'roughness') =>
  `${import.meta.env.BASE_URL}textures/${set}/${channel}.jpg`;

export const modelUrl = (id: string) => `${import.meta.env.BASE_URL}models/${id}.glb`;

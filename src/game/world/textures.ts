/**
 * Registry of surface texture sets. Each set is a folder under public/textures/<name>/ holding
 * color.jpg (sRGB), normal.jpg (OpenGL convention) and roughness.jpg, all square and tileable.
 * Sources and licences are listed in public/textures/CREDITS.md; only CC0 assets are allowed.
 */
export const TEXTURE_SETS = [] as const satisfies readonly string[];

export type TextureSetName = (typeof TEXTURE_SETS)[number];

export const isTextureSet = (name: string): name is TextureSetName => (TEXTURE_SETS as readonly string[]).includes(name);

export const textureUrl = (set: string, channel: 'color' | 'normal' | 'roughness') =>
  `${import.meta.env.BASE_URL}textures/${set}/${channel}.jpg`;

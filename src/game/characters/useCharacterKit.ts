import { useLoader } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { modelUrl } from '../world/textures';
import { characterKit, type CharacterKit } from './characterKit';

/** The shared CC0 rig file (Quaternius' Universal Animation Library mannequin and clips). */
export const CHARACTER_MODEL_URL = modelUrl('ual_mannequin');

/**
 * Loads (suspending) the shared character rig and prepares it once per page. It stays loaded for the page's
 * lifetime: every character and bot uses it, and it is small (about 0.6 MB).
 */
export function useCharacterKit(): CharacterKit {
  return characterKit(useLoader(GLTFLoader, CHARACTER_MODEL_URL));
}

/** Starts the download early (the start screen calls this so Play does not wait). */
export const preloadCharacterKit = () => useLoader.preload(GLTFLoader, CHARACTER_MODEL_URL);

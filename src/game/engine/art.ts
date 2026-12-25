import * as THREE from "three";
import garageUrl from "../../assets/garage.webp";
import skyUrl from "../../assets/skyline.webp";
import treesUrl from "../../assets/woods.webp";

function art(url: string) {
  const texture = new THREE.TextureLoader().load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Shared across races. Vite embeds these in the offline build, too.
export const garage = art(garageUrl);
export const panorama = art(skyUrl);
panorama.wrapS = THREE.MirroredRepeatWrapping;
export const trees = art(treesUrl);
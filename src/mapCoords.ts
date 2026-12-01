// The map model (public/models/dl_midtown.glb) is in game units but Y-up.

/** Game (x, y, z-up) -> scene (x, y-up, z). Same as game_to_three() in scripts/exportMap.py. */
export function gameToThree(x: number, y: number, z: number): [number, number, number] {
  return [x, z, -y];
}

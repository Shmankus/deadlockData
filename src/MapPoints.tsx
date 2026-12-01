// Points (spheres) on the 3D map. Put it inside <MapView>:
//
//   <MapView>
//     <MapPoints points={[{ x: 100, y: -9000, z: 0, color: "red", label: "hi" }]} />
//   </MapView>
//
// Positions are game coordinates, straight from the database (x, y, z-up);
// the conversion to scene coordinates happens here. Every point is drawn in
// one InstancedMesh, so thousands of points stay fast. Click a point to show
// its label; click anywhere else to hide it.

import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Color, Object3D, type InstancedMesh } from "three";
import { gameToThree } from "./mapCoords";

export interface MapPoint {
  /** Game coordinates, e.g. death_pos_x / death_pos_y / death_pos_z. */
  x: number;
  y: number;
  z: number;
  /** Any CSS colour. */
  color?: string;
  /** Shown in a popup when the point is clicked. */
  label?: ReactNode;
}

export default function MapPoints({
  points,
  radius = 60,
  lift = 40,
  defaultColor = "#ffcc00",
}: {
  points: MapPoint[];
  /** Sphere radius in game units (the map is ~21,500 across). */
  radius?: number;
  /** Raise points this many units; positions in the data are at the player's feet. */
  lift?: number;
  defaultColor?: string;
}) {
  const mesh = useRef<InstancedMesh>(null);
  const [selected, setSelected] = useState<number | null>(null);

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const dummy = new Object3D();
    const color = new Color();
    points.forEach((p, i) => {
      dummy.position.set(...gameToThree(p.x, p.y, p.z + lift));
      dummy.scale.setScalar(radius);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, color.set(p.color ?? defaultColor));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere(); // so clicks hit the points where they are now
  }, [points, radius, lift, defaultColor]);

  const sel = selected !== null ? points[selected] : undefined;

  return (
    <>
      <instancedMesh
        // An InstancedMesh has a fixed capacity, so rebuild it when the count changes.
        key={points.length}
        ref={mesh}
        args={[undefined, undefined, points.length]}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation(); // only the nearest point, not the ones behind it
          setSelected(e.instanceId ?? null);
        }}
        onPointerMissed={() => setSelected(null)}
        onPointerOver={() => (document.body.style.cursor = "pointer")}
        onPointerOut={() => (document.body.style.cursor = "")}
      >
        <sphereGeometry args={[1, 16, 12]} />
        <meshStandardMaterial roughness={0.6} />
      </instancedMesh>

      {sel && (
        <group position={gameToThree(sel.x, sel.y, sel.z + lift)}>
          <mesh scale={radius * 1.4} raycast={() => null}>
            <sphereGeometry args={[1, 16, 12]} />
            <meshBasicMaterial color="white" transparent opacity={0.5} depthWrite={false} />
          </mesh>
          {sel.label != null && (
            <Html
              style={{
                transform: "translate(-50%, calc(-100% - 12px))",
                padding: "6px 10px", borderRadius: 4, fontSize: 13, whiteSpace: "nowrap",
                color: "#eee", background: "rgba(0,0,0,0.8)", pointerEvents: "none",
              }}
            >
              {sel.label}
            </Html>
          )}
        </group>
      )}
    </>
  );
}

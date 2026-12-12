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
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Color, Object3D, type InstancedMesh } from "three";
import { gameToThree } from "../utils/mapCoords";

export interface MapPoint {
  /** Identifies the point across updates (e.g. a player's account id), so a
   *  clicked point stays selected when the points move or reorder. Defaults to
   *  the point's index. */
  id?: string | number;
  /** Game coordinates, e.g. death_pos_x / death_pos_y / death_pos_z. */
  x: number;
  y: number;
  z: number;
  /** Any CSS colour. */
  color?: string;
  /** Shown in a popup when the point is clicked. Pass a function to build it
   *  only when the point is clicked (cheaper when there are many points). */
  label?: ReactNode | (() => ReactNode);

  type : string;
  radius : number
}

export default function MapPoints({
  points,
  radius = 60,
  lift = 40,
  defaultColor = "#ffcc00",
  trackedPlayerId,
  showLabels = true,
}: {
  points: MapPoint[];
  /** Sphere radius in game units (the map is ~21,500 across). */
  radius?: number;
  /** Raise points this many units; positions in the data are at the player's feet. */
  lift?: number;
  defaultColor?: string;
  trackedPlayerId?: number;
  showLabels?: boolean;
}) {
  const mesh = useRef<InstancedMesh>(null);
  const [selectedId, setSelectedId] = useState<string | number | null>(trackedPlayerId || null);

  // useState only reads trackedPlayerId on the first render, so follow later changes
  // (e.g. clicking a hero icon on the K/D chart) here.
  useEffect(() => {
    if (trackedPlayerId) setSelectedId(trackedPlayerId);
  }, [trackedPlayerId]);

  // InstancedMesh has a fixed capacity, and changing it means rebuilding the mesh
  // (a visible flicker). Round it up to a power of two and draw only the first
  // points.length instances, so small changes in the count don't rebuild it.
  const capacity = Math.max(16, 2 ** Math.ceil(Math.log2(Math.max(points.length, 1))));

  useLayoutEffect(() => {
    const m = mesh.current;
    if (!m) return;
    const dummy = new Object3D();
    const color = new Color();
    m.count = points.length;
    points.forEach((p, i) => {
      dummy.position.set(...gameToThree(p.x, p.y, p.z + lift));
      dummy.scale.setScalar(p.type == "trooper_boss" ? 50 : p.radius);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, color.set(p.color ?? defaultColor));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere(); // so clicks hit the points where they are now
  }, [points, radius, lift, defaultColor]);

  const sel =
    selectedId === null ? undefined : points.find((p, i) => (p.id ?? i) === selectedId);
  const selLabel = typeof sel?.label === "function" ? sel.label() : sel?.label;

  return (
    <>
      <instancedMesh
        key={capacity}
        ref={mesh}
        args={[undefined, undefined, capacity]}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation(); // only the nearest point, not the ones behind it
          const i = e.instanceId;
          setSelectedId(i === undefined ? null : (points[i]?.id ?? i));
        }}
        onPointerMissed={() => setSelectedId(null)}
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
          {showLabels && selLabel != null && (
            <Html
              style={{
                transform: "translate(-50%, calc(-100% - 12px))",
                padding: "6px 10px", borderRadius: 4, fontSize: 13, whiteSpace: "nowrap",
                color: "#eee", background: "rgba(0,0,0,0.8)", pointerEvents: "none",
              }}
            >
              {showLabels && selLabel}
            </Html>
          )}
        </group>
      )}
    </>
  );
}

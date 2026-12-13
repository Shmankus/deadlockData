// 3D Deadlock map, drawn with React Three Fiber.
//
// The model is exported by scripts/exportMap.py into public/models/ (see the
// "Map" section of the README). It's in game units (inches) and Y-up, so a game
// position (x, y, z-up) goes into the scene with gameToThree() from ./mapCoords.
//
// Mouse: left-drag to rotate, right-drag to pan, scroll to zoom.

import { Loader, OrbitControls, useGLTF } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { Suspense, useLayoutEffect, useState, type ReactNode } from "react";
import type { Material, Mesh } from "three";

const MAP_URL = "/models/dl_midtown.glb";

function DeadlockMap({ opacity }: { opacity: number }) {
  // useGLTF decodes the meshopt compression on its own.
  const { scene } = useGLTF(MAP_URL);

  useLayoutEffect(() => {
    scene.traverse((obj) => {
      if (!(obj as Mesh).isMesh) return;
      const material = (obj as Mesh).material as Material;
      material.opacity = opacity;
      material.transparent = opacity < 1;
      // Translucent walls shouldn't hide the ones behind them (or markers inside them).
      material.depthWrite = opacity >= 1;
      material.needsUpdate = true;
    });
  }, [scene, opacity]);

  return <primitive object={scene} />;
}
useGLTF.preload(MAP_URL);

export default function MapView({
  height = "80vh",
  children,
}: {
  height?: string;
  /** Extra scene content (e.g. death markers), placed in scene coordinates. */
  children?: ReactNode;
}) {
  const [opacity, setOpacity] = useState(0.02);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <Canvas
        frameloop="demand"
        // The map is ~24,500 units across and ~10,000 tall.
        camera={{ position: [0, 20000, 0], fov: 60, near: 10, far: 100000 }}
      >
        <color attach="background" args={["#0b0d12"]} />
        <ambientLight intensity={1.5} />
        <directionalLight position={[5000, 20000, 8000]} intensity={.2} />
        <Suspense fallback={null}>
          <DeadlockMap opacity={opacity} />
          {children}
        </Suspense>
        <OrbitControls makeDefault target={[0, 0, 0]} maxDistance={50000} />
      </Canvas>

      {/* <label
        style={{
          position: "absolute", top: 8, left: 8, padding: "4px 8px",
          color: "#ddd", background: "rgba(0,0,0,0.5)", borderRadius: 4, fontSize: 13,
        }}
      >
        Map opacity{" "}
        <input
          type="range" min={0.02} max={1} step={0.01} value={opacity}
          onChange={(e) => setOpacity(Number(e.target.value))}
        />



      </label> */}

      {/* Download progress bar while the .glb loads */}
      <Loader />
    </div>
  );
}

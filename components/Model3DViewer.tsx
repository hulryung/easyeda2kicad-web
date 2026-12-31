'use client';

import { useEffect, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { Bounds, GizmoHelper, GizmoViewport, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { Mesh } from '@/lib/model3d.ts';

function buildModel(mesh: Mesh): THREE.Group {
  const group = new THREE.Group();
  for (const { material, triangles } of mesh.parts) {
    const positions = new Float32Array(triangles.length * 9);
    let at = 0;
    for (const triangle of triangles) {
      for (const index of triangle) {
        positions.set(mesh.vertices[index] ?? [0, 0, 0], at);
        at += 3;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    group.add(
      new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color: new THREE.Color().setRGB(...material.color, THREE.SRGBColorSpace),
          metalness: 0.1,
          roughness: 0.6,
          side: THREE.DoubleSide,
          transparent: material.transparency > 0,
          opacity: 1 - material.transparency,
        }),
      ),
    );
  }
  const centre = new THREE.Box3().setFromObject(group).getCenter(new THREE.Vector3());
  group.position.sub(centre);
  return group;
}

export default function Model3DViewer({ mesh }: { mesh: Mesh }) {
  const model = useMemo(() => buildModel(mesh), [mesh]);

  useEffect(
    () => () => {
      model.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          child.material.dispose();
        }
      });
    },
    [model],
  );

  return (
    <div className="w-full h-full rounded-lg overflow-hidden">
      <Canvas
        // Models count Z upwards.
        onCreated={({ camera }) => camera.up.set(0, 0, 1)}
        camera={{ position: [6, -10, 8], fov: 40, near: 0.1, far: 2000, up: [0, 0, 1] }}
      >
        <color attach="background" args={['#374151']} />
        <hemisphereLight args={['#ffffff', '#9ca3af', 2]} position={[0, 0, 1]} />
        <directionalLight position={[10, -20, 30]} intensity={2} />
        <directionalLight position={[-20, 10, -10]} intensity={0.8} />
        <Bounds fit clip observe margin={1.5}>
          <primitive object={model} />
        </Bounds>
        <GizmoHelper alignment="bottom-left" margin={[60, 60]}>
          <GizmoViewport axisColors={['#dc2626', '#16a34a', '#2563eb']} labelColor="white" />
        </GizmoHelper>
        <OrbitControls makeDefault enableDamping dampingFactor={0.1} />
      </Canvas>
    </div>
  );
}

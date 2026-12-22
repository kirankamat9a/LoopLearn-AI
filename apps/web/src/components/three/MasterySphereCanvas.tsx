import { Float, OrbitControls, Sparkles as DreiSparkles } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';

interface MasterySphereProps {
  masteryPercent: number;
  reducedMotion: boolean;
}

function OrbitingKnowledgeParticles({
  count = 42,
  reducedMotion,
}: {
  count?: number;
  reducedMotion: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const particles = useMemo(() => {
    return Array.from({ length: count }, (_, idx) => {
      const seed = (idx * 1.61803398875) % 1;
      return {
        radius: 1.78 + seed * 0.95,
        theta: (idx / count) * Math.PI * 2,
        phi: Math.acos(1 - (2 * (idx + 0.5)) / count),
        speed: 0.18 + (idx % 5) * 0.03,
        scale: 0.02 + (idx % 3) * 0.008,
      };
    });
  }, [count]);

  useEffect(() => {
    if (!meshRef.current) return;
    particles.forEach((p, idx) => {
      dummy.position.set(
        p.radius * Math.sin(p.phi) * Math.cos(p.theta),
        p.radius * Math.cos(p.phi),
        p.radius * Math.sin(p.phi) * Math.sin(p.theta),
      );
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      meshRef.current!.setMatrixAt(idx, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
  }, [dummy, particles]);

  useFrame(({ clock }) => {
    if (reducedMotion || !meshRef.current) return;
    const t = clock.getElapsedTime();
    particles.forEach((p, idx) => {
      const angle = p.theta + t * p.speed;
      dummy.position.set(
        p.radius * Math.sin(p.phi) * Math.cos(angle),
        p.radius * Math.cos(p.phi) + Math.sin(t * 0.9 + idx) * 0.04,
        p.radius * Math.sin(p.phi) * Math.sin(angle),
      );
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      meshRef.current!.setMatrixAt(idx, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, count]}>
      <sphereGeometry args={[1, 8, 8]} />
      <meshBasicMaterial color="#D96846" transparent opacity={0.82} />
    </instancedMesh>
  );
}

function SphereRig({ masteryPercent, reducedMotion }: MasterySphereProps) {
  const coreRef = useRef<THREE.Mesh>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);
  const ring3Ref = useRef<THREE.Mesh>(null);

  const masteryArc = Math.max(0.25, Math.min(1, masteryPercent / 100)) * Math.PI * 2;
  const glowIntensity = 0.8 + (masteryPercent / 100) * 1.1;

  useFrame((_, delta) => {
    if (reducedMotion) return;
    if (coreRef.current) {
      coreRef.current.rotation.y += delta * 0.35;
      coreRef.current.rotation.x += delta * 0.14;
    }
    if (ring1Ref.current) ring1Ref.current.rotation.z += delta * 0.32;
    if (ring2Ref.current) {
      ring2Ref.current.rotation.x -= delta * 0.24;
      ring2Ref.current.rotation.y += delta * 0.18;
    }
    if (ring3Ref.current) ring3Ref.current.rotation.y -= delta * 0.28;
  });

  const content = (
    <group>
      {/* Translucent glassmorphic mastery shell */}
      <mesh>
        <icosahedronGeometry args={[1.15, 2]} />
        <meshPhysicalMaterial
          color="#131942"
          emissive="#D96846"
          emissiveIntensity={0.26}
          roughness={0.14}
          metalness={0.2}
          transmission={0.56}
          thickness={0.85}
          ior={1.45}
          transparent
          opacity={0.84}
        />
      </mesh>

      {/* Geodesic telemetry wireframe */}
      <mesh scale={1.18}>
        <icosahedronGeometry args={[1, 2]} />
        <meshBasicMaterial color="#D96846" wireframe transparent opacity={0.24} />
      </mesh>

      {/* Inner pulsing mastery kernel */}
      <mesh ref={coreRef}>
        <octahedronGeometry args={[0.62, 1]} />
        <meshStandardMaterial
          color="#2F3020"
          emissive="#D96846"
          emissiveIntensity={glowIntensity}
          roughness={0.2}
          metalness={0.35}
        />
      </mesh>

      {/* Primary Mastery Arc Ring */}
      <mesh ref={ring1Ref} rotation={[Math.PI / 2.4, 0.2, 0]}>
        <torusGeometry args={[1.56, 0.032, 12, 72, masteryArc]} />
        <meshStandardMaterial color="#D96846" emissive="#D96846" emissiveIntensity={1.4} />
      </mesh>

      {/* Subtle track ring behind Mastery Arc */}
      <mesh rotation={[Math.PI / 2.4, 0.2, 0]}>
        <torusGeometry args={[1.56, 0.012, 10, 64]} />
        <meshBasicMaterial color="#596235" transparent opacity={0.25} />
      </mesh>

      {/* Secondary Orbital Rings */}
      <mesh ref={ring2Ref} rotation={[-Math.PI / 3.1, 0.5, 0.35]}>
        <torusGeometry args={[1.82, 0.018, 12, 72]} />
        <meshStandardMaterial color="#D96846" emissive="#D96846" emissiveIntensity={1.25} />
      </mesh>

      <mesh ref={ring3Ref} rotation={[0.45, -Math.PI / 2.8, -0.35]}>
        <torusGeometry args={[2.06, 0.014, 12, 72]} />
        <meshStandardMaterial color="#D96846" emissive="#D96846" emissiveIntensity={1.1} />
      </mesh>

      <OrbitingKnowledgeParticles reducedMotion={reducedMotion} />
    </group>
  );

  return reducedMotion ? (
    content
  ) : (
    <Float speed={1.5} rotationIntensity={0.2} floatIntensity={0.3}>
      {content}
    </Float>
  );
}

class SphereWebGLBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: ReactNode; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function hasWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

function SphereFallback({ masteryPercent }: { masteryPercent: number }) {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <div className="flex h-44 w-44 flex-col items-center justify-center rounded-full border border-[#D96846]/45 bg-gradient-to-br from-[#D96846]/30 via-[#596235]/20 to-[#D96846]/20 shadow-[0_0_60px_-10px_rgba(217,104,70,0.5)]">
        <span className="font-display text-3xl font-bold text-[#2F3020]">{masteryPercent}%</span>
        <span className="font-mono text-[10px] uppercase tracking-widest text-[#D96846]">
          Mastery
        </span>
      </div>
    </div>
  );
}

export function MasterySphereCanvas({ masteryPercent, reducedMotion }: MasterySphereProps) {
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setReady(hasWebGL());
  }, []);

  if (!ready) {
    return <SphereFallback masteryPercent={masteryPercent} />;
  }

  return (
    <SphereWebGLBoundary fallback={<SphereFallback masteryPercent={masteryPercent} />}>
      <div className="relative h-full w-full">
        {!mounted && (
          <div className="absolute inset-0 z-10 flex items-center justify-center">
            <SphereFallback masteryPercent={masteryPercent} />
          </div>
        )}
        <Canvas
          dpr={[1, 1.75]}
          camera={{ position: [0, 0.2, 5.1], fov: 44 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={() => setMounted(true)}
          className="h-full w-full"
        >
          <hemisphereLight args={['#D96846', '#F7F5F1', 0.85]} />
          <pointLight position={[4, 4, 4]} intensity={2.3} color="#D96846" />
          <pointLight position={[-4, -3, 3]} intensity={2.0} color="#D96846" />

          <Suspense fallback={null}>
            <SphereRig masteryPercent={masteryPercent} reducedMotion={reducedMotion} />
            {!reducedMotion && (
              <DreiSparkles count={22} scale={5.5} size={1.5} speed={0.22} color="#2F3020" opacity={0.42} />
            )}
            <OrbitControls
              enableZoom={false}
              enablePan={false}
              autoRotate={!reducedMotion}
              autoRotateSpeed={0.9}
            />
          </Suspense>
        </Canvas>
      </div>
    </SphereWebGLBoundary>
  );
}

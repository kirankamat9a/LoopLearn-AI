import type { SixStageId } from '@looplearn/shared';
import { Float, Html, OrbitControls, Sparkles as DreiSparkles } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';

export interface LoopNodeMeta {
  id: SixStageId;
  step: string;
  label: string;
  color: string;
}

export const LOOP_NODES: LoopNodeMeta[] = [
  { id: 'learn', step: '01', label: 'LEARN', color: '#D96846' },
  { id: 'practice', step: '02', label: 'PRACTICE', color: '#596235' },
  { id: 'evaluate', step: '03', label: 'EVALUATE', color: '#D96846' },
  { id: 'identify', step: '04', label: 'IDENTIFY WEAKNESS', color: '#D96846' },
  { id: 'adapt', step: '05', label: 'ADAPT', color: '#D96846' },
  { id: 'improve', step: '06', label: 'IMPROVE', color: '#D96846' },
  { id: 'repeat', step: '07', label: 'REPEAT', color: '#596235' },
];

interface Loop3DProps {
  activeStage: SixStageId;
  masteryPercent: number;
  reducedMotion: boolean;
  onSelectStage: (stage: SixStageId) => void;
}

function TravelingLoopPulses({
  radius,
  reducedMotion,
}: {
  radius: number;
  reducedMotion: boolean;
}) {
  const pulseRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const pulseCount = 12;

  useEffect(() => {
    if (!pulseRef.current) return;
    for (let i = 0; i < pulseCount; i += 1) {
      const theta = (i / pulseCount) * Math.PI * 2;
      dummy.position.set(Math.cos(theta) * radius, 0, Math.sin(theta) * radius);
      dummy.scale.setScalar(0.065);
      dummy.updateMatrix();
      pulseRef.current.setMatrixAt(i, dummy.matrix);
    }
    pulseRef.current.instanceMatrix.needsUpdate = true;
  }, [dummy, radius]);

  useFrame(({ clock }) => {
    if (reducedMotion || !pulseRef.current) return;
    const t = clock.getElapsedTime();
    for (let i = 0; i < pulseCount; i += 1) {
      const theta = (i / pulseCount) * Math.PI * 2 + t * 0.55;
      dummy.position.set(Math.cos(theta) * radius, 0, Math.sin(theta) * radius);
      dummy.scale.setScalar(i % 2 === 0 ? 0.075 : 0.048);
      dummy.updateMatrix();
      pulseRef.current.setMatrixAt(i, dummy.matrix);
    }
    pulseRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={pulseRef} args={[undefined, undefined, pulseCount]}>
      <sphereGeometry args={[1, 10, 10]} />
      <meshBasicMaterial color="#D96846" transparent opacity={0.92} />
    </instancedMesh>
  );
}

function ClosedLoopRig({
  activeStage,
  masteryPercent,
  reducedMotion,
  onSelectStage,
}: Loop3DProps) {
  const centralCoreRef = useRef<THREE.Mesh>(null);
  const ringGroupRef = useRef<THREE.Group>(null);
  const [hoveredNode, setHoveredNode] = useState<SixStageId | null>(null);
  const radius = 2.62;

  const activeColor = useMemo(() => {
    const found = LOOP_NODES.find((n) => n.id === activeStage);
    return found?.color ?? '#D96846';
  }, [activeStage]);

  const spokeGeometry = useMemo(() => {
    const positions: number[] = [];
    LOOP_NODES.forEach((_, idx) => {
      const angle = (idx / LOOP_NODES.length) * Math.PI * 2 - Math.PI / 2;
      positions.push(0, 0, 0, Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
    });
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return geom;
  }, [radius]);

  useEffect(() => {
    return () => spokeGeometry.dispose();
  }, [spokeGeometry]);

  useFrame((_, delta) => {
    if (reducedMotion) return;
    if (centralCoreRef.current) {
      centralCoreRef.current.rotation.y += delta * 0.35;
      centralCoreRef.current.rotation.x += delta * 0.14;
    }
    if (ringGroupRef.current) {
      ringGroupRef.current.rotation.y += delta * 0.08;
    }
  });

  const sceneContent = (
    <group rotation={[0.38, 0, 0]}>
      {/* Central AI Intelligence Sphere */}
      <mesh>
        <icosahedronGeometry args={[1.05, 2]} />
        <meshPhysicalMaterial
          color="#161C48"
          emissive={activeColor}
          emissiveIntensity={0.32}
          roughness={0.14}
          metalness={0.22}
          transmission={0.56}
          thickness={0.85}
          ior={1.45}
          transparent
          opacity={0.85}
        />
      </mesh>

      <mesh scale={1.08}>
        <icosahedronGeometry args={[1.05, 2]} />
        <meshBasicMaterial color={activeColor} wireframe transparent opacity={0.26} />
      </mesh>

      <mesh ref={centralCoreRef}>
        <octahedronGeometry args={[0.56, 1]} />
        <meshStandardMaterial
          color="#2F3020"
          emissive={activeColor}
          emissiveIntensity={1.2 + (masteryPercent / 100) * 0.9}
          roughness={0.2}
          metalness={0.35}
        />
      </mesh>

      {/* Orbital 6-Node Loop Ring */}
      <group ref={ringGroupRef}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[radius, 0.025, 12, 72]} />
          <meshStandardMaterial color="#D96846" emissive="#D96846" emissiveIntensity={1.2} />
        </mesh>

        {/* Synaptic spokes from AI core to all 6 stages */}
        <lineSegments geometry={spokeGeometry}>
          <lineBasicMaterial color="#596235" transparent opacity={0.42} />
        </lineSegments>

        <TravelingLoopPulses radius={radius} reducedMotion={reducedMotion} />

        {/* Six Clickable Stage Nodes */}
        {LOOP_NODES.map((node, idx) => {
          const angle = (idx / LOOP_NODES.length) * Math.PI * 2 - Math.PI / 2;
          const x = Math.cos(angle) * radius;
          const z = Math.sin(angle) * radius;
          const isSelected = node.id === activeStage;
          const isHovered = hoveredNode === node.id;

          return (
            <group key={node.id} position={[x, 0, z]}>
              <mesh
                scale={isHovered ? 1.18 : 1}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setHoveredNode(node.id);
                  document.body.style.cursor = 'pointer';
                }}
                onPointerOut={() => {
                  setHoveredNode(null);
                  document.body.style.cursor = 'auto';
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectStage(node.id);
                }}
              >
                <sphereGeometry args={[isSelected ? 0.3 : 0.22, 16, 16]} />
                <meshStandardMaterial
                  color="#2F3020"
                  emissive={node.color}
                  emissiveIntensity={isSelected || isHovered ? 2.1 : 1.0}
                  roughness={0.18}
                  metalness={0.25}
                />
              </mesh>

              {isSelected && (
                <mesh rotation={[Math.PI / 2, 0, 0]}>
                  <torusGeometry args={[0.42, 0.02, 12, 48]} />
                  <meshStandardMaterial color={node.color} emissive={node.color} emissiveIntensity={1.6} />
                </mesh>
              )}

              <Html position={[0, 0.48, 0]} center distanceFactor={8}>
                <button
                  type="button"
                  onClick={() => onSelectStage(node.id)}
                  className={`whitespace-nowrap rounded-lg border px-2.5 py-1 font-mono text-[10px] font-bold tracking-wider backdrop-blur-md transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#D96846] bg-[#FFFFFF]/85 text-[#D96846] shadow-[0_0_18px_rgba(217,104,70,0.6)] scale-105'
                      : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#2F3020] hover:border-[#D96846]'
                  }`}
                >
                  {node.step} {node.label}
                </button>
              </Html>
            </group>
          );
        })}
      </group>
    </group>
  );

  return reducedMotion ? (
    sceneContent
  ) : (
    <Float speed={1.2} rotationIntensity={0.1} floatIntensity={0.2}>
      {sceneContent}
    </Float>
  );
}

class LoopWebGLBoundary extends Component<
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

function FallbackLoopOrb({
  activeStage,
  masteryPercent,
  onSelectStage,
}: {
  activeStage: SixStageId;
  masteryPercent: number;
  onSelectStage: (stage: SixStageId) => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 p-4">
      <div className="flex h-32 w-32 flex-col items-center justify-center rounded-full border border-[#D96846]/50 bg-gradient-to-br from-[#D96846]/30 to-[#D96846]/20">
        <span className="font-display text-2xl font-bold text-[#2F3020]">{masteryPercent}%</span>
        <span className="font-mono text-[9px] uppercase text-[#D96846]">AI Core</span>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {LOOP_NODES.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => onSelectStage(n.id)}
            className={`rounded-lg border px-3 py-1.5 font-mono text-xs cursor-pointer ${
              activeStage === n.id
                ? 'border-[#D96846] bg-[#D96846]/15 text-[#D96846]'
                : 'border-[#E5E0D8] bg-[#F7F5F1]/75 text-[#636553]'
            }`}
          >
            {n.step} {n.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function LoopIntelligence3DCanvas({
  activeStage,
  masteryPercent,
  reducedMotion,
  onSelectStage,
}: Loop3DProps) {
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setReady(hasWebGL());
  }, []);

  if (!ready) {
    return (
      <FallbackLoopOrb
        activeStage={activeStage}
        masteryPercent={masteryPercent}
        onSelectStage={onSelectStage}
      />
    );
  }

  return (
    <LoopWebGLBoundary
      fallback={
        <FallbackLoopOrb
          activeStage={activeStage}
          masteryPercent={masteryPercent}
          onSelectStage={onSelectStage}
        />
      }
    >
      <div className="relative h-full w-full">
        {!mounted && (
          <div className="absolute inset-0 z-10 flex items-center justify-center">
            <FallbackLoopOrb
              activeStage={activeStage}
              masteryPercent={masteryPercent}
              onSelectStage={onSelectStage}
            />
          </div>
        )}
        <Canvas
          dpr={[1, 1.75]}
          camera={{ position: [0, 2.2, 6.8], fov: 45 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={() => setMounted(true)}
          className="h-full w-full"
        >
          <hemisphereLight args={['#D96846', '#F7F5F1', 0.85]} />
          <pointLight position={[5, 5, 5]} intensity={2.3} color="#D96846" />
          <pointLight position={[-5, -4, 4]} intensity={2.0} color="#D96846" />

          <Suspense fallback={null}>
            <ClosedLoopRig
              activeStage={activeStage}
              masteryPercent={masteryPercent}
              reducedMotion={reducedMotion}
              onSelectStage={onSelectStage}
            />
            {!reducedMotion && (
              <DreiSparkles
                count={24}
                scale={7.2}
                size={1.5}
                speed={0.22}
                color="#2F3020"
                opacity={0.42}
              />
            )}
            <OrbitControls
              enableZoom={false}
              enablePan={false}
              minPolarAngle={Math.PI / 4}
              maxPolarAngle={Math.PI / 1.8}
            />
          </Suspense>
        </Canvas>
      </div>
    </LoopWebGLBoundary>
  );
}

import type { LoopStageId } from '@looplearn/shared';
import { Float, Html, Sparkles as DreiSparkles } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';

const STAGE_COLORS: Record<LoopStageId, string> = {
  ingest: '#D96846',
  diagnose: '#596235',
  adapt: '#D96846',
  calibrate: '#596235',
};

const HERO_LOOP_NODES: Array<{ label: string; stage: LoopStageId; color: string }> = [
  { label: 'Learn', stage: 'ingest', color: '#D96846' },
  { label: 'Practice', stage: 'adapt', color: '#596235' },
  { label: 'Evaluate', stage: 'diagnose', color: '#D96846' },
  { label: 'Identify Weakness', stage: 'diagnose', color: '#596235' },
  { label: 'Adapt', stage: 'adapt', color: '#D96846' },
  { label: 'Improve', stage: 'calibrate', color: '#D96846' },
];

interface NeuralSceneProps {
  activeStage: LoopStageId;
  onSelectStage?: (stage: LoopStageId) => void;
  reducedMotion: boolean;
}

/**
 * Generates deterministic 3D neural nodes shaped into a subtle dual-hemisphere
 * brain/neural sphere topology plus an interconnected synaptic filament buffer.
 */
function useNeuralTopology(nodeCount = 96) {
  return useMemo(() => {
    const nodes: THREE.Vector3[] = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let i = 0; i < nodeCount; i += 1) {
      const y = 1 - (i / (nodeCount - 1)) * 2;
      const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;

      // Subtle dual-hemisphere brain sculpting (wider laterally, slight longitudinal cleft)
      const rawX = Math.cos(theta) * radiusAtY;
      const rawZ = Math.sin(theta) * radiusAtY;
      const hemisphereOffset = rawX >= 0 ? 0.09 : -0.09;
      const shellJitter = 1.24 + ((i * 17) % 11) * 0.022;

      nodes.push(
        new THREE.Vector3(
          rawX * 1.18 * shellJitter + hemisphereOffset,
          y * 0.96 * shellJitter,
          rawZ * 1.32 * shellJitter,
        ),
      );
    }

    // Connect nearby cortical nodes into a single LineSegments draw call
    const linePositions: number[] = [];
    const maxDistance = 0.92;
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        if (nodes[i].distanceTo(nodes[j]) < maxDistance) {
          linePositions.push(
            nodes[i].x,
            nodes[i].y,
            nodes[i].z,
            nodes[j].x,
            nodes[j].y,
            nodes[j].z,
          );
        }
      }
    }

    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));

    return { nodes, lineGeometry };
  }, [nodeCount]);
}

function CorticalSynapseWeb({
  activeStage,
  reducedMotion,
}: {
  activeStage: LoopStageId;
  reducedMotion: boolean;
}) {
  const nodesRef = useRef<THREE.InstancedMesh>(null);
  const ambientRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const { nodes, lineGeometry } = useNeuralTopology(64);

  const ambientParticles = useMemo(() => {
    const items: Array<{ radius: number; theta: number; phi: number; speed: number; scale: number }> = [];
    const count = 48;
    for (let i = 0; i < count; i += 1) {
      const seed = (i * 1.61803398875) % 1;
      items.push({
        radius: 2.15 + seed * 1.75,
        theta: (i / count) * Math.PI * 2,
        phi: Math.acos(1 - (2 * (i + 0.5)) / count),
        speed: 0.12 + (i % 6) * 0.024,
        scale: 0.016 + (i % 4) * 0.007,
      });
    }
    return items;
  }, []);

  useEffect(() => {
    return () => {
      lineGeometry.dispose();
    };
  }, [lineGeometry]);

  useEffect(() => {
    if (nodesRef.current) {
      nodes.forEach((pos, idx) => {
        dummy.position.copy(pos);
        dummy.scale.setScalar(idx % 5 === 0 ? 0.042 : 0.026);
        dummy.updateMatrix();
        nodesRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      nodesRef.current.instanceMatrix.needsUpdate = true;
    }

    if (ambientRef.current) {
      ambientParticles.forEach((p, idx) => {
        dummy.position.set(
          p.radius * Math.sin(p.phi) * Math.cos(p.theta),
          p.radius * Math.cos(p.phi),
          p.radius * Math.sin(p.phi) * Math.sin(p.theta),
        );
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        ambientRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      ambientRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [ambientParticles, dummy, nodes]);

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.getElapsedTime();

    if (nodesRef.current) {
      nodes.forEach((pos, idx) => {
        const pulse = 1 + Math.sin(t * 2.1 + idx * 0.45) * 0.25;
        dummy.position.copy(pos);
        dummy.scale.setScalar((idx % 5 === 0 ? 0.042 : 0.026) * pulse);
        dummy.updateMatrix();
        nodesRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      nodesRef.current.instanceMatrix.needsUpdate = true;
    }

    if (ambientRef.current) {
      ambientParticles.forEach((p, idx) => {
        const angle = p.theta + t * p.speed;
        dummy.position.set(
          p.radius * Math.sin(p.phi) * Math.cos(angle),
          p.radius * Math.cos(p.phi) + Math.sin(t * 0.8 + idx) * 0.05,
          p.radius * Math.sin(p.phi) * Math.sin(angle),
        );
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        ambientRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      ambientRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      <lineSegments geometry={lineGeometry}>
        <lineBasicMaterial color={STAGE_COLORS[activeStage]} transparent opacity={0.34} />
      </lineSegments>

      <instancedMesh ref={nodesRef} args={[undefined, undefined, nodes.length]}>
        <sphereGeometry args={[1, 10, 10]} />
        <meshBasicMaterial color="#2F3020" transparent opacity={0.92} />
      </instancedMesh>

      <instancedMesh ref={ambientRef} args={[undefined, undefined, ambientParticles.length]}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial color="#D96846" transparent opacity={0.72} />
      </instancedMesh>
    </>
  );
}

function NeuralCoreRig({ activeStage, onSelectStage, reducedMotion }: NeuralSceneProps) {
  const parallaxGroupRef = useRef<THREE.Group>(null);
  const spinGroupRef = useRef<THREE.Group>(null);
  const kernelRef = useRef<THREE.Mesh>(null);
  const ringARef = useRef<THREE.Mesh>(null);
  const ringBRef = useRef<THREE.Mesh>(null);
  const ringCRef = useRef<THREE.Mesh>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const stageColor = useMemo(() => new THREE.Color(STAGE_COLORS[activeStage]), [activeStage]);

  useFrame((state, delta) => {
    if (reducedMotion) return;

    if (parallaxGroupRef.current) {
      const targetRotY = state.pointer.x * 0.35;
      const targetRotX = -state.pointer.y * 0.24;
      parallaxGroupRef.current.rotation.y = THREE.MathUtils.lerp(
        parallaxGroupRef.current.rotation.y,
        targetRotY,
        0.045,
      );
      parallaxGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        parallaxGroupRef.current.rotation.x,
        targetRotX,
        0.045,
      );
    }

    if (spinGroupRef.current) {
      spinGroupRef.current.rotation.y += delta * 0.16;
    }

    if (kernelRef.current) {
      kernelRef.current.rotation.y -= delta * 0.36;
      kernelRef.current.rotation.z += delta * 0.18;
    }

    if (ringARef.current) ringARef.current.rotation.z += delta * 0.28;
    if (ringBRef.current) {
      ringBRef.current.rotation.x -= delta * 0.22;
      ringBRef.current.rotation.y += delta * 0.16;
    }
    if (ringCRef.current) ringCRef.current.rotation.y -= delta * 0.24;
  });

  const coreContent = (
    <group ref={parallaxGroupRef}>
      <group ref={spinGroupRef}>
        {/* Holographic translucent outer neural shell */}
        <mesh scale={[1.12, 0.94, 1.24]}>
          <icosahedronGeometry args={[1.18, 2]} />
          <meshPhysicalMaterial
            color="#151A44"
            emissive={stageColor}
            emissiveIntensity={0.28}
            roughness={0.12}
            metalness={0.22}
            transmission={0.58}
            thickness={0.85}
            ior={1.45}
            transparent
            opacity={0.78}
          />
        </mesh>

        {/* Holographic geodesic wireframe */}
        <mesh scale={[1.15, 0.97, 1.27]}>
          <icosahedronGeometry args={[1.2, 2]} />
          <meshBasicMaterial color={STAGE_COLORS[activeStage]} wireframe transparent opacity={0.22} />
        </mesh>

        {/* Glowing inner AI intelligence kernel */}
        <mesh ref={kernelRef}>
          <octahedronGeometry args={[0.58, 1]} />
          <meshStandardMaterial
            color="#2F3020"
            emissive={STAGE_COLORS[activeStage]}
            emissiveIntensity={1.85}
            roughness={0.18}
            metalness={0.35}
          />
        </mesh>

        {/* Synaptic cortical web & particles */}
        <CorticalSynapseWeb activeStage={activeStage} reducedMotion={reducedMotion} />
      </group>

      {/* Three glowing orbital feedback rings */}
      <mesh ref={ringARef} rotation={[Math.PI / 2.6, 0.2, 0]}>
        <torusGeometry args={[2.12, 0.022, 12, 72]} />
        <meshStandardMaterial color="#D96846" emissive="#D96846" emissiveIntensity={1.25} />
      </mesh>

      <mesh ref={ringBRef} rotation={[-Math.PI / 3.0, 0.55, 0.4]}>
        <torusGeometry args={[2.45, 0.018, 12, 72]} />
        <meshStandardMaterial color="#D96846" emissive="#D96846" emissiveIntensity={1.25} />
      </mesh>

      <mesh ref={ringCRef} rotation={[0.45, -Math.PI / 2.7, -0.35]}>
        <torusGeometry args={[2.76, 0.014, 12, 72]} />
        <meshStandardMaterial color="#596235" emissive="#596235" emissiveIntensity={1.1} />
      </mesh>

      {/* Six Interactive Closed-Loop Nodes around the Neural Sphere */}
      <group rotation={[0.28, 0.15, 0]}>
        {HERO_LOOP_NODES.map((node, idx) => {
          const angle = (idx / HERO_LOOP_NODES.length) * Math.PI * 2 - Math.PI / 2;
          const r = 2.45;
          const x = Math.cos(angle) * r;
          const z = Math.sin(angle) * r;
          const isSelected = activeStage === node.stage;
          const isHovered = hoveredIdx === idx;

          return (
            <group key={node.label} position={[x, 0, z]}>
              <mesh
                scale={isHovered ? 1.35 : isSelected ? 1.18 : 1}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setHoveredIdx(idx);
                  document.body.style.cursor = 'pointer';
                }}
                onPointerOut={() => {
                  setHoveredIdx(null);
                  document.body.style.cursor = 'auto';
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectStage?.(node.stage);
                }}
              >
                <sphereGeometry args={[0.13, 14, 14]} />
                <meshStandardMaterial
                  color="#2F3020"
                  emissive={node.color}
                  emissiveIntensity={isSelected || isHovered ? 2.2 : 1.15}
                  roughness={0.2}
                  metalness={0.3}
                />
              </mesh>
              <Html position={[0, 0.28, 0]} center distanceFactor={8}>
                <button
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => onSelectStage?.(node.stage)}
                  className={`whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[9px] font-semibold tracking-wider backdrop-blur-md transition-all cursor-pointer ${
                    isSelected || isHovered
                      ? 'border-[#D96846]/75 bg-[#F7F5F1]/90 text-[#D96846] shadow-[0_0_12px_rgba(217,104,70,0.4)]'
                      : 'border-[#E5E0D8] bg-[#FFFFFF]/80 text-[#2F3020]/85 hover:border-[#D96846]'
                  }`}
                >
                  {node.label}
                </button>
              </Html>
            </group>
          );
        })}
      </group>
    </group>
  );

  return reducedMotion ? (
    coreContent
  ) : (
    <Float speed={1.45} rotationIntensity={0.2} floatIntensity={0.36}>
      {coreContent}
    </Float>
  );
}

class WebGLErrorBoundary extends Component<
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
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

function FallbackOrbitalCore({ activeStage }: { activeStage: LoopStageId }) {
  const accent = STAGE_COLORS[activeStage];
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <div
        className="h-60 w-60 rounded-full border border-[#E5E0D8] p-6 backdrop-blur-xl transition-all duration-500"
        style={{
          boxShadow: `0 0 60px -15px ${accent}`,
          background: `radial-gradient(circle at 35% 35%, ${accent}35, rgba(13,16,37,0.92) 70%)`,
        }}
      >
        <div className="flex h-full w-full items-center justify-center rounded-full border border-[#D96846]/25">
          <div className="h-24 w-24 rotate-45 rounded-2xl border border-[#E5E0D8] bg-[#EFECE6]" />
        </div>
      </div>
    </div>
  );
}

export function NeuralCoreCanvas({ activeStage, onSelectStage, reducedMotion }: NeuralSceneProps) {
  const [webglReady, setWebglReady] = useState<boolean>(false);
  const [sceneMounted, setSceneMounted] = useState<boolean>(false);

  useEffect(() => {
    setWebglReady(detectWebGLSupport());
  }, []);

  if (!webglReady) {
    return <FallbackOrbitalCore activeStage={activeStage} />;
  }

  return (
    <WebGLErrorBoundary fallback={<FallbackOrbitalCore activeStage={activeStage} />}>
      <div className="relative h-full w-full">
        {!sceneMounted && (
          <div className="absolute inset-0 z-10 flex items-center justify-center">
            <FallbackOrbitalCore activeStage={activeStage} />
          </div>
        )}
        <Canvas
          dpr={[1, 1.75]}
          camera={{ position: [0, 0.2, 6.4], fov: 44 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={() => setSceneMounted(true)}
          className="h-full w-full"
        >
          <hemisphereLight args={['#D96846', '#F7F5F1', 0.85]} />
          <pointLight position={[4.5, 4.5, 5]} intensity={2.4} color="#D96846" />
          <pointLight position={[-4.5, -3, 3.5]} intensity={2.2} color="#D96846" />

          <Suspense fallback={null}>
            <NeuralCoreRig
              activeStage={activeStage}
              onSelectStage={onSelectStage}
              reducedMotion={reducedMotion}
            />
            {!reducedMotion && (
              <DreiSparkles
                count={28}
                scale={6.8}
                size={1.6}
                speed={0.24}
                color="#2F3020"
                opacity={0.42}
              />
            )}
          </Suspense>
        </Canvas>
      </div>
    </WebGLErrorBoundary>
  );
}

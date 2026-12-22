import { Float, Sparkles as DreiSparkles } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';

interface AuthNeuralProps {
  reducedMotion: boolean;
  accent?: string;
}

/**
 * Multi-layer 3D neural lattice for the authentication split-screen panel.
 * Renders interconnected cortical nodes, glowing filament edges, and drifting energy particles.
 */
function NeuralLattice({ reducedMotion, accent = '#D96846' }: AuthNeuralProps) {
  const groupRef = useRef<THREE.Group>(null);
  const nodesRef = useRef<THREE.InstancedMesh>(null);
  const particlesRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const { nodes, edgeGeometry, floatingParticles } = useMemo(() => {
    const nodePositions: THREE.Vector3[] = [];
    const layers = [-1.8, -0.9, 0, 0.9, 1.8];
    const counts = [6, 11, 14, 11, 6];

    layers.forEach((x, layerIdx) => {
      const count = counts[layerIdx];
      for (let i = 0; i < count; i += 1) {
        const angle = (i / count) * Math.PI * 2 + layerIdx * 0.45;
        const radius = layerIdx === 2 ? 1.55 : layerIdx === 1 || layerIdx === 3 ? 1.2 : 0.78;
        const jitter = ((i * 13 + layerIdx * 7) % 5) * 0.08 - 0.16;
        nodePositions.push(
          new THREE.Vector3(
            x + jitter * 0.5,
            Math.sin(angle) * radius + jitter,
            Math.cos(angle) * radius - jitter,
          ),
        );
      }
    });

    const segments: number[] = [];
    for (let i = 0; i < nodePositions.length; i += 1) {
      for (let j = i + 1; j < nodePositions.length; j += 1) {
        const dist = nodePositions[i].distanceTo(nodePositions[j]);
        if (dist > 0.35 && dist < 1.55) {
          segments.push(
            nodePositions[i].x,
            nodePositions[i].y,
            nodePositions[i].z,
            nodePositions[j].x,
            nodePositions[j].y,
            nodePositions[j].z,
          );
        }
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(segments, 3));

    const particles = Array.from({ length: 36 }, (_, idx) => {
      const theta = (idx / 36) * Math.PI * 2;
      const phi = Math.acos(1 - (2 * (idx + 0.5)) / 36);
      const radius = 2.2 + ((idx * 19) % 10) * 0.14;
      return {
        radius,
        theta,
        phi,
        speed: 0.1 + (idx % 5) * 0.025,
        scale: 0.018 + (idx % 3) * 0.008,
      };
    });

    return { nodes: nodePositions, edgeGeometry: geometry, floatingParticles: particles };
  }, []);

  useEffect(() => {
    return () => {
      edgeGeometry.dispose();
    };
  }, [edgeGeometry]);

  useEffect(() => {
    if (nodesRef.current) {
      nodes.forEach((pos, idx) => {
        dummy.position.copy(pos);
        dummy.scale.setScalar(idx % 4 === 0 ? 0.068 : 0.044);
        dummy.updateMatrix();
        nodesRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      nodesRef.current.instanceMatrix.needsUpdate = true;
    }

    if (particlesRef.current) {
      floatingParticles.forEach((p, idx) => {
        dummy.position.set(
          p.radius * Math.sin(p.phi) * Math.cos(p.theta),
          p.radius * Math.cos(p.phi),
          p.radius * Math.sin(p.phi) * Math.sin(p.theta),
        );
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        particlesRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      particlesRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [dummy, floatingParticles, nodes]);

  useFrame((state, delta) => {
    if (reducedMotion) return;
    const t = state.clock.getElapsedTime();

    if (groupRef.current) {
      groupRef.current.rotation.y += delta * 0.14;
      const targetX = -state.pointer.y * 0.18;
      const targetZ = state.pointer.x * 0.12;
      groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, targetX, 0.04);
      groupRef.current.rotation.z = THREE.MathUtils.lerp(groupRef.current.rotation.z, targetZ, 0.04);
    }

    if (nodesRef.current) {
      nodes.forEach((pos, idx) => {
        const pulse = 1 + Math.sin(t * 2.2 + idx * 0.5) * 0.24;
        dummy.position.copy(pos);
        dummy.scale.setScalar((idx % 4 === 0 ? 0.068 : 0.044) * pulse);
        dummy.updateMatrix();
        nodesRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      nodesRef.current.instanceMatrix.needsUpdate = true;
    }

    if (particlesRef.current) {
      floatingParticles.forEach((p, idx) => {
        const angle = p.theta + t * p.speed;
        dummy.position.set(
          p.radius * Math.sin(p.phi) * Math.cos(angle),
          p.radius * Math.cos(p.phi) + Math.sin(t * 0.9 + idx) * 0.06,
          p.radius * Math.sin(p.phi) * Math.sin(angle),
        );
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        particlesRef.current!.setMatrixAt(idx, dummy.matrix);
      });
      particlesRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  const lattice = (
    <group ref={groupRef}>
      <lineSegments geometry={edgeGeometry}>
        <lineBasicMaterial color="#D96846" transparent opacity={0.44} />
      </lineSegments>

      <instancedMesh ref={nodesRef} args={[undefined, undefined, nodes.length]}>
        <sphereGeometry args={[1, 12, 12]} />
        <meshBasicMaterial color={accent} transparent opacity={0.95} />
      </instancedMesh>

      <instancedMesh ref={particlesRef} args={[undefined, undefined, floatingParticles.length]}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial color="#D96846" transparent opacity={0.75} />
      </instancedMesh>

      <mesh rotation={[Math.PI / 2.4, 0.2, 0]}>
        <torusGeometry args={[2.35, 0.015, 12, 72]} />
        <meshStandardMaterial color="#D96846" emissive="#D96846" emissiveIntensity={1.1} />
      </mesh>
    </group>
  );

  return reducedMotion ? (
    lattice
  ) : (
    <Float speed={1.25} rotationIntensity={0.14} floatIntensity={0.28}>
      {lattice}
    </Float>
  );
}

class AuthWebGLBoundary extends Component<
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

function NeuralFallback() {
  return (
    <div className="flex h-full w-full items-center justify-center">
      <div className="h-52 w-52 rounded-full border border-[#D96846]/35 bg-gradient-to-br from-[#D96846]/30 via-[#596235]/20 to-[#D96846]/20 blur-[1px] shadow-[0_0_80px_-10px_rgba(217,104,70,0.6)]" />
    </div>
  );
}

export function AuthNeuralCanvas({ reducedMotion, accent }: AuthNeuralProps) {
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setReady(hasWebGL());
  }, []);

  if (!ready) {
    return <NeuralFallback />;
  }

  return (
    <AuthWebGLBoundary fallback={<NeuralFallback />}>
      <div className="relative h-full w-full">
        {!mounted && (
          <div className="absolute inset-0 z-10 flex items-center justify-center">
            <NeuralFallback />
          </div>
        )}
        <Canvas
          dpr={[1, 1.75]}
          camera={{ position: [0, 0.1, 5.6], fov: 44 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          onCreated={() => setMounted(true)}
          className="h-full w-full"
        >
          <hemisphereLight args={['#D96846', '#F7F5F1', 0.85]} />
          <pointLight position={[4, 4, 4]} intensity={2.2} color="#D96846" />
          <pointLight position={[-4, -3, 3]} intensity={2.0} color="#D96846" />

          <Suspense fallback={null}>
            <NeuralLattice reducedMotion={reducedMotion} accent={accent} />
            {!reducedMotion && (
              <DreiSparkles
                count={28}
                scale={6.2}
                size={1.6}
                speed={0.24}
                color="#2F3020"
                opacity={0.45}
              />
            )}
          </Suspense>
        </Canvas>
      </div>
    </AuthWebGLBoundary>
  );
}

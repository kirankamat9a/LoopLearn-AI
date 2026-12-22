import { Float, Html, OrbitControls } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import type { AdaptiveCycleStageId, AdaptiveCycleStageStatus } from '@looplearn/shared';
import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';

const DEFAULT_STAGES: AdaptiveCycleStageStatus[] = [
  { id: 'assess', step: '01', label: 'ASSESS', status: 'active', summary: 'Baseline assessment' },
  { id: 'analyze', step: '02', label: 'ANALYZE', status: 'upcoming', summary: 'Detect knowledge gaps' },
  { id: 'personalize', step: '03', label: 'PERSONALIZE', status: 'upcoming', summary: 'Build adaptive path' },
  { id: 'learn', step: '04', label: 'LEARN', status: 'upcoming', summary: 'Guided concept study' },
  { id: 'practice', step: '05', label: 'PRACTICE', status: 'upcoming', summary: 'Targeted active recall' },
  { id: 'reassess', step: '06', label: 'REASSESS', status: 'upcoming', summary: 'Calibrated quiz check' },
  { id: 'improve', step: '07', label: 'IMPROVE', status: 'upcoming', summary: 'Track mastery growth' },
];

class CanvasErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function stageColor(status: 'completed' | 'active' | 'upcoming'): string {
  if (status === 'completed') return '#596235';
  if (status === 'active') return '#D96846';
  return '#636553';
}

function AdaptivePathRig({
  stages,
  selectedStage,
  masteryPercent,
  reducedMotion,
  onSelectStage,
}: {
  stages: AdaptiveCycleStageStatus[];
  selectedStage: AdaptiveCycleStageId;
  masteryPercent: number;
  reducedMotion: boolean;
  onSelectStage: (id: AdaptiveCycleStageId) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState<AdaptiveCycleStageId | null>(null);

  const nodePositions = useMemo(() => {
    const radius = 2.4;
    return stages.map((st, idx) => {
      const angle = (idx / stages.length) * Math.PI * 2 - Math.PI / 2;
      return {
        ...st,
        position: [Math.cos(angle) * radius, Math.sin(angle) * 0.42, Math.sin(angle) * radius] as [
          number,
          number,
          number,
        ],
      };
    });
  }, [stages]);

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.getElapsedTime();
    if (groupRef.current) {
      groupRef.current.rotation.y = t * 0.14;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = -t * 0.25;
    }
  });

  return (
    <group ref={groupRef}>
      {/* Central Adaptive Core */}
      <Float speed={reducedMotion ? 0 : 1.8} rotationIntensity={0.25} floatIntensity={0.25}>
        <mesh>
          <icosahedronGeometry args={[0.85, 2]} />
          <meshStandardMaterial
            color="#596235"
            emissive="#D96846"
            emissiveIntensity={0.6 + (masteryPercent / 100) * 0.4}
            roughness={0.25}
            metalness={0.65}
            wireframe
          />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.56, 24, 24]} />
          <meshStandardMaterial
            color="#CDCBD6"
            emissive="#596235"
            emissiveIntensity={0.38}
            roughness={0.28}
            metalness={0.55}
          />
        </mesh>
      </Float>

      {/* Orbital Path Ring */}
      <mesh ref={ringRef} rotation={[Math.PI / 2.25, 0, 0]}>
        <torusGeometry args={[2.4, 0.025, 12, 96]} />
        <meshStandardMaterial
          color="#D96846"
          emissive="#D96846"
          emissiveIntensity={0.55}
          transparent
          opacity={0.7}
        />
      </mesh>

      {/* 7 Adaptive Stage Nodes */}
      {nodePositions.map((node) => {
        const isSelected = node.id === selectedStage;
        const isHovered = node.id === hovered;
        const color = stageColor(node.status);
        const scale = isSelected ? 1.28 : isHovered ? 1.15 : 1;

        return (
          <group key={node.id} position={node.position}>
            <mesh
              scale={scale}
              onClick={(e) => {
                e.stopPropagation();
                onSelectStage(node.id);
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHovered(node.id);
                document.body.style.cursor = 'pointer';
              }}
              onPointerOut={() => {
                setHovered(null);
                document.body.style.cursor = 'auto';
              }}
            >
              <octahedronGeometry args={[0.24, 1]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isSelected || node.status === 'active' ? 1.1 : 0.45}
                roughness={0.2}
                metalness={0.5}
              />
            </mesh>
            <Html center distanceFactor={8} position={[0, 0.42, 0]}>
              <button
                type="button"
                onClick={() => onSelectStage(node.id)}
                className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold tracking-wider backdrop-blur-md transition-all cursor-pointer ${
                  isSelected
                    ? 'border-[#D96846] bg-[#FFFFFF]/95 text-[#D96846] shadow-[0_0_12px_rgba(217,104,70,0.45)]'
                    : node.status === 'completed'
                      ? 'border-[#596235]/60 bg-[#FFFFFF]/85 text-[#596235]'
                      : 'border-[#E5E0D8] bg-[#F7F5F1]/80 text-[#2F3020] hover:border-[#D96846]'
                }`}
              >
                {node.step} {node.label}
              </button>
            </Html>
          </group>
        );
      })}
    </group>
  );
}

interface AdaptiveLearning3DCanvasProps {
  stages?: AdaptiveCycleStageStatus[];
  selectedStage: AdaptiveCycleStageId;
  masteryPercent: number;
  reducedMotion: boolean;
  onSelectStage: (id: AdaptiveCycleStageId) => void;
}

export function AdaptiveLearning3DCanvas({
  stages = DEFAULT_STAGES,
  selectedStage,
  masteryPercent,
  reducedMotion,
  onSelectStage,
}: AdaptiveLearning3DCanvasProps) {
  const [webglReady, setWebglReady] = useState(true);
  const [canvasMounted, setCanvasMounted] = useState(false);

  useEffect(() => {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!gl) setWebglReady(false);
    } catch {
      setWebglReady(false);
    }
  }, []);

  const fallback = (
    <div className="flex h-full min-h-[340px] w-full flex-col items-center justify-center gap-3 rounded-2xl border border-[#CDCBD6] bg-[#F7F5F1] p-4">
      <div className="flex h-24 w-24 flex-col items-center justify-center rounded-full border-2 border-[#D96846] bg-[#FFFFFF] shadow-xs">
        <span className="font-display text-xl font-bold text-[#2F3020]">{masteryPercent}%</span>
        <span className="font-mono text-[9px] uppercase text-[#596235]">Adaptive</span>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {stages.map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => onSelectStage(st.id)}
            className={`rounded-xl border px-3 py-1.5 font-mono text-[10px] cursor-pointer ${
              st.id === selectedStage
                ? 'border-[#D96846] bg-[#D96846]/15 text-[#D96846]'
                : 'border-[#E5E0D8] bg-[#FFFFFF] text-[#636553]'
            }`}
          >
            {st.step} {st.label}
          </button>
        ))}
      </div>
    </div>
  );

  if (!webglReady) return fallback;

  return (
    <CanvasErrorBoundary fallback={fallback}>
      <div className="relative h-full min-h-[340px] w-full">
        {!canvasMounted && <div className="absolute inset-0 z-10">{fallback}</div>}
        <Canvas
          style={{ width: '100%', height: '100%' }}
          camera={{ position: [0, 2.2, 6.2], fov: 44 }}
          dpr={[1, 1.5]}
          gl={{ antialias: true, alpha: true }}
          onCreated={() => setCanvasMounted(true)}
        >
          <ambientLight intensity={0.95} />
          <pointLight position={[5, 5, 5]} intensity={1.4} color="#D96846" />
          <pointLight position={[-5, -3, -4]} intensity={1.1} color="#596235" />
          <Suspense fallback={null}>
            <AdaptivePathRig
              stages={stages}
              selectedStage={selectedStage}
              masteryPercent={masteryPercent}
              reducedMotion={reducedMotion}
              onSelectStage={onSelectStage}
            />
          </Suspense>
          <OrbitControls enableZoom={false} enablePan={false} autoRotate={false} />
        </Canvas>
      </div>
    </CanvasErrorBoundary>
  );
}

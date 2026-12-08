import { usePortalViewGroup } from './portalScene';
import { PerfFrame } from '../perf/render';
import type { AttractionRequest } from '../sim/attractions';
import { ShippingCrates } from './ShippingCrates';
import { StorageAttraction } from './StorageAttraction';
import { ReturnsDepartment } from './ReturnsDepartment';
import { PortalEffects } from './PortalEffects';
import { YardDepartments } from './YardDepartments';
import { LostPropertyBelt } from './LostPropertyBelt';
import { ScrapCrane } from './ScrapCrane';
import { PowerLines } from './PowerLines';
import { AirTest } from './AirTest';
import { DropTest } from './DropTest';
import { SortLine } from './SortLine';
import { LavaPool } from './LavaPool';
import { RoadCourse } from './RoadCourse';
import { Canvas, useFrame } from '@react-three/fiber';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { MatchController } from '../game/match';
import { CAMERA_BASE } from './viewConstants';
import type { YardBody } from '../sim/state';
import { OcclusionUpdater, useWorldOcclusion } from './OcclusionUpdater';
import { PointerInput } from './PointerInput';
import type { UiTool } from './keyBindings';
import { PlayerAvatars } from './PlayerAvatars';
import { FirstPersonTool } from './FirstPersonTool';
import { TorchSparks } from './TorchSparks';
import { ToolFeedbackBeams } from './ToolFeedbackBeams';
import { TractorBeam } from './TractorBeam';
import { TorchJet } from './TorchJet';
import { VoxelBodies } from './VoxelBodies';
import { UseOutlines } from './UseOutlines';
import { PaintMarks } from './PaintMarks';
import { inputLive } from '../game/playGate';
import { YardShell } from './YardShell';
import { Contraptions } from './Contraptions';
import { ArenaCage } from './ArenaCage';
import { ImpactEffects } from './ImpactEffects';
import { Explosions } from './Explosions';
import { FuelDrumFx } from './FuelDrumFx';
import { InkComposer } from './style/InkComposer';
import type { YardRender } from './presentation';
import type { PlayGateApi } from '../ui/usePlayGate';
import { DynamicDpr, isMobileDevice } from './DynamicDpr';
import { nextSlowWindowCount, QUALITY_FALLBACK, type RenderQuality } from './renderQuality';
import type { YardAudioControl } from '../audio/useYardAudio';
import type { TouchInput } from '../ui/touchInput';
import type { YardControllerInput } from '../ui/useControllerInput';
import { LoadSettle } from './LoadSettle';
import type { LoadProgress } from '../ui/loadProgress';

/** Drops the automatic high tier to low when frames stay slow. */
function QualityFallback({ onFallback }: { onFallback: () => void }) {
  const frames = useRef(0);
  const sumMs = useRef(0);
  const slowWindows = useRef(0);
  useFrame((_, delta) => {
    frames.current += 1;
    sumMs.current += Math.min(delta * 1000, 100);
    if (frames.current < QUALITY_FALLBACK.windowFrames) return;
    slowWindows.current = nextSlowWindowCount(slowWindows.current, sumMs.current / frames.current);
    frames.current = 0;
    sumMs.current = 0;
    if (slowWindows.current >= QUALITY_FALLBACK.slowWindows) onFallback();
  });
  return null;
}

function AudioFrame({ controller, renderRef, onFrame }: { controller: MatchController; renderRef: React.MutableRefObject<YardRender | null>; onFrame: YardAudioControl['frame'] }) {
  useFrame(({ camera }) => {
    const render = renderRef.current;
    if (!render) return;
    const m = camera.matrixWorld.elements;
    onFrame(render, { position: [m[12]!, m[13]!, m[14]!], right: [m[0]!, m[1]!, m[2]!] }, controller.sessionGeneration);
  });
  return null;
}

interface BodiesChannel {
  get(): readonly YardBody[];
  subscribe(listener: () => void): () => void;
}

/**
 * Isolates React re-renders for voxel geometry changes (torch cuts, lava erosion, crate breaks,
 * drum dents) so static scene siblings like YardShell, LavaPool, Contraptions, and InkComposer
 * never re-render when bodies change.
 */
function DynamicBodies({ channel, renderRef, worldOcclusion, useOutlinesEnabled }: {
  channel: BodiesChannel;
  renderRef: React.MutableRefObject<YardRender | null>;
  worldOcclusion: ReturnType<typeof useWorldOcclusion>;
  useOutlinesEnabled: boolean;
}) {
  const [bodies, setBodies] = useState<readonly YardBody[]>(() => channel.get());
  useEffect(() => channel.subscribe(() => setBodies(channel.get())), [channel]);
  return (
    <>
      <ShippingCrates bodies={bodies} renderRef={renderRef} />
      <VoxelBodies bodies={bodies} renderRef={renderRef} worldOcclusion={worldOcclusion} />
      <UseOutlines renderRef={renderRef} enabled={useOutlinesEnabled} chassis={bodies.find((body) => body.id === 'vehicle-chassis')} />
    </>
  );
}

function SceneRoot({ onAudioFrame, controller, tool, quality, onQualityFallback, onToolChange, bodiesChannel, renderRef, onBodiesChange, gate, touchInput, attractionInput, controllerInput }: {
  controllerInput?: YardControllerInput;
  attractionInput?: React.MutableRefObject<AttractionRequest>;
  onAudioFrame?: YardAudioControl['frame'];
  touchInput?: React.MutableRefObject<TouchInput>;
  quality: RenderQuality;
  /** Set only while the tier is automatic; a player choice is never overridden. */
  onQualityFallback?: () => void;
  controller: MatchController;
  tool: UiTool;
  onToolChange?: (tool: UiTool) => void;
  bodiesChannel: BodiesChannel;
  renderRef: React.MutableRefObject<YardRender | null>;
  onBodiesChange: (bodies: readonly YardBody[]) => void;
  gate: PlayGateApi;
}) {
  const worldOcclusion = useWorldOcclusion();
  const { ref: portalGroupRef } = usePortalViewGroup();
  return (
    <>
      <PerfFrame renderRef={renderRef} />
      <PointerInput controller={controller} tool={tool} onToolChange={onToolChange} renderRef={renderRef} onBodiesChange={onBodiesChange} gate={gate} touchInput={touchInput} attractionInput={attractionInput} controllerInput={controllerInput} />
      {onAudioFrame ? <AudioFrame controller={controller} renderRef={renderRef} onFrame={onAudioFrame} /> : null}
      <YardShell renderRef={renderRef} />
      <LavaPool />
      <RoadCourse renderRef={renderRef} />
      <Contraptions renderRef={renderRef} />
      <StorageAttraction renderRef={renderRef} />
      <ReturnsDepartment />
      <YardDepartments />
      <LostPropertyBelt renderRef={renderRef} />
      <ScrapCrane renderRef={renderRef} />
      <PowerLines renderRef={renderRef} />
      <AirTest renderRef={renderRef} />
      <DropTest renderRef={renderRef} />
      <SortLine renderRef={renderRef} />
      <PortalEffects renderRef={renderRef} />
      <ArenaCage renderRef={renderRef} />
      <DynamicBodies channel={bodiesChannel} renderRef={renderRef} worldOcclusion={worldOcclusion} useOutlinesEnabled={inputLive(gate.state)} />
      <PaintMarks renderRef={renderRef} />
      <PlayerAvatars renderRef={renderRef} tool={tool} />
      <group ref={portalGroupRef} userData={{ portalViewHidden: true }}>
      <FirstPersonTool tool={tool} renderRef={renderRef} />
      <TorchSparks tool={tool} renderRef={renderRef} />
      <ToolFeedbackBeams tool={tool} renderRef={renderRef} />
      <TractorBeam tool={tool} renderRef={renderRef} />
      <TorchJet tool={tool} renderRef={renderRef} />
      </group>
      <FuelDrumFx renderRef={renderRef} />
      <Explosions renderRef={renderRef} />
      <ImpactEffects renderRef={renderRef} />
      <OcclusionUpdater renderRef={renderRef} worldOcclusion={worldOcclusion} />
      <InkComposer enableInk={true} samples={isMobileDevice() ? 0 : 4} quality={quality} renderRef={renderRef} />
      {onQualityFallback && quality === 'high' ? <QualityFallback onFallback={onQualityFallback} /> : null}
    </>
  );
}

export function YardScene({ onAudioFrame, controller, tool, quality, onQualityFallback, onToolChange, gate, onCanvas, touchInput, attractionInput, controllerInput, onLoadProgress }: {
  /** Set only during the first load: the scene reports how near it is to ready. */
  onLoadProgress?: (progress: LoadProgress) => void;
  controllerInput?: YardControllerInput;
  attractionInput?: React.MutableRefObject<AttractionRequest>;
  onAudioFrame?: YardAudioControl['frame'];
  touchInput?: React.MutableRefObject<TouchInput>;
  onQualityFallback?: () => void;
  controller: MatchController;
  tool: UiTool;
  quality: RenderQuality;
  onToolChange?: (tool: UiTool) => void;
  gate: PlayGateApi;
  /** The canvas, for the browser capture port's pointer lock. */
  onCanvas: (canvas: HTMLCanvasElement) => void;
}) {
  const renderRef = useRef<YardRender | null>(null);
  const bodiesRef = useRef<readonly YardBody[]>([]);
  const bodiesCountRef = useRef(0);
  const bodiesListenersRef = useRef<Set<() => void>>(new Set());
  const bodiesChannelRef = useRef<BodiesChannel>({
    get: () => bodiesRef.current,
    subscribe: (listener) => {
      bodiesListenersRef.current.add(listener);
      return () => { bodiesListenersRef.current.delete(listener); };
    },
  });
  const publishBodies = useCallback((next: readonly YardBody[]) => {
    bodiesRef.current = next;
    bodiesCountRef.current = next.length;
    for (const listener of bodiesListenersRef.current) listener();
  }, []);
  const [dpr, setDpr] = useState(() => isMobileDevice() ? 1.0 : 1.25);

  useEffect(() => {
    return controller.subscribe(() => {
      renderRef.current = controller.getRender();
      if (controller.snapshot().status === 'idle') {
        renderRef.current = null;
        publishBodies([]);
      }
    });
  }, [controller, publishBodies]);

  const isMobile = isMobileDevice();

  return (
    <Canvas
      shadows={!isMobile}
      dpr={dpr}
      camera={{ position: [CAMERA_BASE[0], CAMERA_BASE[1], CAMERA_BASE[2]], fov: 50 }}
      gl={{
        antialias: !isMobile,
        alpha: false,
        powerPreference: 'high-performance',
        // Keep highp on mobile: mediump vertex transforms and mediump sampler2D depth reads
        // quantize depth to fp16 on Mali/PowerVR GPUs (Pixel), causing moving black ink bands.
        precision: 'highp',
        stencil: true,
        depth: true,
      }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NoToneMapping;
        gl.toneMappingExposure = 1.0;
        gl.shadowMap.type = THREE.PCFSoftShadowMap;
        onCanvas(gl.domElement);
      }}
      style={{ position: 'absolute', inset: 0, touchAction: 'none' }}
    >
      <DynamicDpr
        dpr={dpr}
        onDprChange={setDpr}
        minDpr={isMobile ? 0.85 : 1.0}
        maxDpr={isMobile ? 1.25 : 1.5}
      />
      {onLoadProgress ? <LoadSettle renderRef={renderRef} bodiesCountRef={bodiesCountRef} onProgress={onLoadProgress} /> : null}
      <SceneRoot onAudioFrame={onAudioFrame} controller={controller} tool={tool} quality={quality} onQualityFallback={onQualityFallback} onToolChange={onToolChange} bodiesChannel={bodiesChannelRef.current} renderRef={renderRef} onBodiesChange={publishBodies} gate={gate} touchInput={touchInput} attractionInput={attractionInput} controllerInput={controllerInput} />
    </Canvas>
  );
}

// Draws the world with three.js: the arm (public/demos/robot-arm/arm.glb, made by tools/robot-arm/export_arm.py), the
// pawn, aids to judge depth on a flat screen, and the paths of the fingertips. It draws only when something changes.
//
// Axes as in kinematics.ts: x = right, y = forward, z = up, in metres.

import {
  BufferGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Line,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  RingGeometry,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { gripPoint, handPoint, WRIST_OFFSET, type Vec3 } from './kinematics.ts';
import { PAWN_PROFILE, type World } from './world.ts';

/** Site colours, as CSS colours three.js can read (rgb(...)). */
export interface Colours {
  text: string;
  muted: string;
  line: string;
}

export interface Path {
  points: Vec3[];
  colour: string;
  dashed: boolean;
}

const JOINT_NODES = ['turret', 'upper_arm', 'forearm', 'wrist'];
const FINGER_NODES = ['right_crank', 'right_finger', 'right_rod', 'left_crank', 'left_finger', 'left_rod'];

const FLOOR_RINGS = [0.1, 0.2, 0.3];
const VIEW_DIRECTION = new Vector3(0.62, -0.62, 0.5).normalize();
// What the view always shows: the stand, the folded arm and the spots where the pawn can be. It steps back when the
// arm goes beyond.
const ALWAYS_SHOWN = [
  [-0.19, 0.12, 0], [0.19, 0.12, 0], [0, 0.23, 0], [0, -0.09, 0], [0, -0.1, 0.21], [0, 0.1, 0.21],
] satisfies Vec3[];
const VIEW_MARGIN = 1.14;
const VIEW_EASE = 0.18; // seconds
const ZOOM_RANGE = [0.6, 3.5]; // 1 shows everything the view must show
const VIEW_GRID = 0.01; // metres: of the points the arm goes through, one per cell is enough

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function circle(radius: number): BufferGeometry {
  const points: number[] = [];
  for (let i = 0; i < 128; i++) {
    const angle = (i / 128) * Math.PI * 2;
    points.push(radius * Math.cos(angle), radius * Math.sin(angle), 0);
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
}

export class ArmScene {
  private stage: HTMLElement;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(28, 1, 0.05, 10);
  private orbit: OrbitControls;
  private nodes = new Map<string, Object3D>();

  private floorLines = new LineBasicMaterial({ toneMapped: false });
  private plumbLines = new LineBasicMaterial({ toneMapped: false });
  private plumb = new Line(
    new BufferGeometry().setAttribute('position', new Float32BufferAttribute(new Float32Array(6), 3)),
    this.plumbLines,
  );
  private plumbMark = new Mesh(new RingGeometry(0.0042, 0.0056, 40), new MeshBasicMaterial({ side: DoubleSide }));
  private pawn: Mesh;
  private paths = new Group();

  private shown = new Map<string, Vector3>();
  private shadows = new ShadowMaterial();
  private grip = new Vector3();
  private zoom = 1;
  private viewTarget = new Vector3();
  private viewDistance = 1;
  private frame = 0;
  private lastFrame = 0;

  /** Throws if the browser has no WebGL. */
  constructor(stage: HTMLElement) {
    this.stage = stage;
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.toneMapping = NeutralToneMapping;
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    stage.append(canvas);

    const { scene } = this;
    const room = new PMREMGenerator(this.renderer);
    scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentRotation.x = Math.PI / 2; // the room is drawn with y up
    scene.environmentIntensity = 0.6;
    room.dispose();

    // Almost straight above, so a shadow falls close to the spot under the thing that casts it.
    const sun = new DirectionalLight('#ffffff', 1.8);
    sun.position.set(0.12, -0.1, 1);
    sun.target.position.set(0, 0.08, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 4;
    sun.shadow.normalBias = 0.0006;
    Object.assign(sun.shadow.camera, { left: -0.4, right: 0.4, top: 0.4, bottom: -0.4, near: 0.5, far: 1.3 });
    scene.add(sun, sun.target);

    const floor = new Mesh(new CircleGeometry(0.6, 48), this.shadows);
    floor.receiveShadow = true;
    scene.add(floor);
    for (const radius of FLOOR_RINGS) scene.add(new LineLoop(circle(radius), this.floorLines));

    const outline = PAWN_PROFILE.map(([radius, height]) => new Vector2(radius, height));
    this.pawn = new Mesh(
      new LatheGeometry(outline, 48).rotateX(Math.PI / 2),
      new MeshStandardMaterial({ color: '#e2bd85', roughness: 0.5 }),
    );
    this.pawn.castShadow = this.pawn.receiveShadow = true;
    this.plumb.frustumCulled = false;
    scene.add(this.pawn, this.plumb, this.plumbMark, this.paths);

    this.camera.up.set(0, 0, 1);
    this.camera.position.copy(VIEW_DIRECTION);
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enableZoom = false;
    this.orbit.enablePan = false;
    this.orbit.minPolarAngle = 0.05;
    this.orbit.maxPolarAngle = 1.5;
    this.orbit.addEventListener('change', () => this.fitView());
    // On a phone a vertical swipe scrolls the page; a horizontal one turns the view.
    canvas.style.touchAction = 'pan-y';

    new ResizeObserver(() => this.resize()).observe(stage);
    this.resetView();
    this.resize();
  }

  async load(url: string) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const { scene: arm } = await loader.loadAsync(url);
    arm.traverse((object) => {
      if (object instanceof Mesh) object.castShadow = object.receiveShadow = true;
    });
    for (const name of [...JOINT_NODES, ...FINGER_NODES]) {
      const node = arm.getObjectByName(name);
      if (!node) throw new Error(`arm.glb has no node "${name}"`);
      this.nodes.set(name, node);
    }
    this.scene.add(arm);
  }

  setColours(colours: Colours) {
    this.floorLines.color.set(colours.line);
    this.plumbLines.color.set(colours.muted);
    this.plumbMark.material.color.set(colours.text);
    // On a dark floor a shadow must be stronger to be seen. Light text means a dark floor.
    const { l: textLightness } = new Color(colours.text).getHSL({ h: 0, s: 0, l: 0 });
    this.shadows.opacity = textLightness > 0.5 ? 0.6 : 0.22;
    this.requestRender();
  }

  /** Puts everything where the world says it is. */
  update(world: World) {
    const node = (name: string) => this.nodes.get(name)!;
    const [turn, shoulder, elbow, wrist] = world.q;
    node('turret').rotation.z = turn;
    node('upper_arm').rotation.x = shoulder;
    node('forearm').rotation.x = elbow;
    node('wrist').rotation.x = wrist + WRIST_OFFSET;
    // Each finger hangs from a crank and a rod that turn together, and stays parallel to the other finger.
    for (const [side, sign] of [['right', 1], ['left', -1]] as const) {
      node(`${side}_crank`).rotation.y = sign * world.grip;
      node(`${side}_rod`).rotation.y = sign * world.grip;
      node(`${side}_finger`).rotation.y = -sign * world.grip;
    }
    this.pawn.position.set(...world.pawn);

    const [x, y, z] = gripPoint(world.q);
    this.grip.set(x, y, z);
    this.show([[x, y, z], handPoint(world.q, 0)]);
    this.fitView();
    const ends = this.plumb.geometry.getAttribute('position');
    ends.setXYZ(0, x, y, z);
    ends.setXYZ(1, x, y, 0);
    ends.needsUpdate = true;
    this.plumbMark.position.set(x, y, 0.0006);
  }

  /** Back to the usual view, keeping the visitor's zoom and the side they look from. */
  resetView() {
    this.shown.clear();
    this.show(ALWAYS_SHOWN);
    this.fitView();
  }

  /** Zooms in (factor above 1) or out. False when it's already at the limit. */
  zoomBy(factor: number): boolean {
    const [least, most] = ZOOM_RANGE;
    const zoom = Math.min(most, Math.max(least, this.zoom * factor));
    if (zoom === this.zoom) return false;
    this.zoom = zoom;
    this.fitView();
    return true;
  }

  resetZoom() {
    this.zoomBy(1 / this.zoom);
  }

  /** Whether dragging turns the view. */
  allowTurning(allowed: boolean) {
    this.orbit.enableRotate = allowed;
  }

  /** The line from between the fingertips down to the floor. */
  showPlumb(visible: boolean) {
    this.plumb.visible = this.plumbMark.visible = visible;
    this.requestRender();
  }

  showPaths(paths: Path[]) {
    for (const object of [...this.paths.children] as Mesh[]) {
      object.geometry.dispose();
      (object.material as LineMaterial | MeshBasicMaterial).dispose();
      this.paths.remove(object);
    }
    for (const { points, colour, dashed } of paths) {
      if (points.length < 2) continue;
      const line = new Line2(
        new LineGeometry().setPositions(points.flat()),
        new LineMaterial({
          color: colour,
          linewidth: 3,
          dashed,
          dashSize: 0.007,
          gapSize: 0.004,
          toneMapped: false,
        }),
      );
      line.computeLineDistances();
      const start = new Mesh(
        new SphereGeometry(0.0032, 20, 14),
        new MeshBasicMaterial({ color: colour, toneMapped: false }),
      );
      start.position.set(...points[0]);
      this.paths.add(line, start);
      this.show(points);
    }
    this.fitView();
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.stage;
    if (!width || !height) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.fitView();
    this.moveView(1);
  }

  // ---------- View ----------

  /** From the next fitView() on, keeps these points in the view. */
  private show(points: Vec3[]) {
    for (const point of points) {
      const cell = point.map((v) => Math.round(v / VIEW_GRID)).join();
      if (!this.shown.has(cell)) this.shown.set(cell, new Vector3(...point));
    }
  }

  /**
   * Where the camera must look, and from how far, to show all the points from the side it's on now. Zoomed in, it
   * looks closer to the gripper the closer it gets.
   */
  private fitView() {
    const back = this.camera.position.clone().sub(this.orbit.target).normalize();
    const right = new Vector3().crossVectors(this.camera.up, back).normalize();
    const up = new Vector3().crossVectors(back, right);
    const shown = [...this.shown.values()];
    const middle = (axis: Vector3) => {
      const along = shown.map((point) => point.dot(axis));
      return (Math.min(...along) + Math.max(...along)) / 2;
    };
    const centre = [right, up, back].map(middle);
    const tall = Math.tan((this.camera.fov * Math.PI) / 360) / VIEW_MARGIN;
    const wide = tall * this.camera.aspect;
    const fitDistance = Math.max(
      ...shown.map(
        (point) =>
          point.dot(back) -
          centre[2] +
          Math.max(Math.abs(point.dot(right) - centre[0]) / wide, Math.abs(point.dot(up) - centre[1]) / tall),
      ),
    );
    this.viewTarget
      .set(0, 0, 0)
      .addScaledVector(right, centre[0])
      .addScaledVector(up, centre[1])
      .addScaledVector(back, centre[2])
      .lerp(this.grip, Math.max(0, 1 - 1 / this.zoom ** 2));
    this.viewDistance = fitDistance / this.zoom;
    this.requestRender();
  }

  /** Brings the camera this share of the way (0 to 1) to where it should be. */
  private moveView(share: number) {
    const offset = this.camera.position.clone().sub(this.orbit.target);
    const distance = offset.length();
    const still =
      this.orbit.target.distanceTo(this.viewTarget) < 0.0005 && Math.abs(distance - this.viewDistance) < 0.0005;
    if (still) return;
    offset.setLength(distance + (this.viewDistance - distance) * share);
    this.orbit.target.lerp(this.viewTarget, share);
    this.camera.position.copy(this.orbit.target).add(offset);
    this.orbit.update();
    this.requestRender();
  }

  private requestRender() {
    this.frame ||= requestAnimationFrame((time) => {
      this.frame = 0;
      const elapsed = Math.min(0.05, (time - this.lastFrame) / 1000);
      this.lastFrame = time;
      this.moveView(reducedMotion.matches ? 1 : 1 - Math.exp(-elapsed / VIEW_EASE));
      this.renderer.render(this.scene, this.camera);
    });
  }
}

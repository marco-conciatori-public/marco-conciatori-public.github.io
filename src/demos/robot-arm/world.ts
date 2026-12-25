// The simulated world: the arm, the pawn to catch, and what happens when they touch. No drawing and no page here.
//
// The arm moves at a set speed, without weight or inertia. Contact is simplified on purpose: the floor and the stand
// stop the arm, the fingers push the pawn along the floor, and the pawn is caught when the gripper closes with it
// between the fingertips.

import {
  FOLDED,
  GRIP_DISTANCE,
  JOINT_LIMIT,
  gripPoint,
  handPoint,
  resolvedRate,
  type Joints,
  type Vec3,
} from './kinematics.ts';

export type Mode = 'joints' | 'gripper';

/** Speeds asked by the controls, each from -1 to 1: one per joint, or right / forward / up for the gripper. */
export type Command = number[];

// Joint speed (rad/s) and gripper speed (m/s) at the top of the speed setting. At the usual 80% they are 40 degrees and
// 0.1 m per second: a bit brisker than the robot, whose gripper reaches 0.1 m/s at 100% (configs/arm.yaml). At these
// speeds a single joint already moves the fingertips faster than the gripper mode does, so neither is held back for the
// comparison.
const JOINT_SPEED = (50 * Math.PI) / 180;
const GRIPPER_SPEED = 0.125;
const RAMP = 0.0875; // seconds to get up to top speed

// How tightly the arm follows the steered point (configs/arm.yaml).
const TRACKING_LEASH = 0.01;
const TRACKING_GAIN = 8;

// The gripper: each finger hangs from a 30 mm crank and stays parallel to the other.
const CRANK = 0.03;
export const GRIP_OPEN = 1.25; // crank angle in radians; 0 is closed
const GRIP_SPEED = 2.8;
const FINGER_TIP = 0.012; // the closed fingertips reach this far past the grip point
const FINGER_THICKNESS = 0.0075;
const PAD_LENGTH = 0.036;

export const PAWN_HEIGHT = 0.046;
export const PAWN_RADIUS = 0.0135;
const STAND_RADIUS = 0.042;
const STAND_HEIGHT = 0.082;
// Fingers this far below the pawn's top push it; higher, they rest on it.
const TOP_SLACK = 0.004;
const REACH_LIMIT = 0.29;

/** Outline of the pawn: [radius, height] from the floor up, for drawing it and for closing the fingers on it. */
export const PAWN_PROFILE: [number, number][] = [
  [0.0135, 0],
  [0.0135, 0.0035],
  [0.0122, 0.0055],
  [0.0112, 0.0075],
  [0.0086, 0.0105],
  [0.0064, 0.0155],
  [0.0053, 0.0225],
  [0.0051, 0.0275],
  [0.0088, 0.0292],
  [0.0088, 0.0308],
  [0.0058, 0.0322],
  [0.0074, 0.0345],
  [0.0082, 0.0378],
  [0.0074, 0.0412],
  [0.0046, 0.0446],
  [0, 0.046],
];

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** Half the gap between the fingers. */
const halfGap = (grip: number) => Math.max(0, CRANK * Math.sin(grip));
/** The fingers swing on their cranks, so they reach less far when open: about 2 cm. */
const tipAlong = (grip: number) => GRIP_DISTANCE + FINGER_TIP - CRANK * (1 - Math.cos(grip));
/** How far they reach once they hold the pawn, whose radius there is about this. */
const HOLDING_TIP = tipAlong(Math.asin(0.0075 / CRANK));

/** Points of the hand checked for contact: the fingertips first, then the corners of its plate and motor. */
function contactPoints(q: Joints, grip: number): Vec3[] {
  const points: Vec3[] = [];
  const inner = halfGap(grip);
  const tip = tipAlong(grip);
  for (const side of [-1, 1]) {
    for (const across of [inner, inner + FINGER_THICKNESS]) {
      for (const back of [0, 0.012, 0.024, 0.036]) {
        for (const aside of back === 0 ? [-0.003, 0.003] : [0]) {
          points.push(handPoint(q, tip - back, aside, side * across));
        }
      }
    }
  }
  for (const [along, aside, right] of HAND_CORNERS) points.push(handPoint(q, along, aside, right));
  return points;
}

// [past the wrist, in front, to the right], metres: the boxes around the hand (its motor is on the "front" side, which
// faces the stand when the gripper points down) and around the wrist's motor, read off the 3D model.
const HAND_CORNERS: Vec3[] = [
  [0.127, 0.04, 0.03],
  [0.127, 0.04, -0.025],
  [0.127, -0.012, 0.03],
  [0.127, -0.012, -0.025],
  [0.073, 0.04, 0.03],
  [0.073, 0.04, -0.025],
  [0.0, -0.02, 0.02],
  [0.0, -0.02, -0.02],
  [0.06, 0.03, 0.0],
];

export class World {
  q: Joints = [...FOLDED];
  grip = GRIP_OPEN;
  closing = false;
  /** Between the closing fingers, or caught. */
  gripped = false;
  caught = false;
  /** The gripper closed on nothing. */
  missed = false;
  pawn: Vec3 = [0, 0.2, 0];
  /** Where the fingertips' middle has been since the start, a point every couple of millimetres. */
  path: Vec3[] = [gripPoint(FOLDED)];

  private speed: number[] = [0, 0, 0, 0];
  private steered: Vec3 = gripPoint(FOLDED);
  private gripTarget = GRIP_OPEN;

  reset(pawn: [number, number]) {
    this.q = [...FOLDED];
    this.grip = this.gripTarget = GRIP_OPEN;
    this.closing = this.gripped = this.caught = this.missed = false;
    this.pawn = [pawn[0], pawn[1], 0];
    this.steered = gripPoint(FOLDED);
    this.path = [gripPoint(FOLDED)];
    this.speed = [0, 0, 0, 0];
  }

  get moving(): boolean {
    return this.grip !== this.gripTarget || this.speed.some((v) => v !== 0);
  }

  get outOfReach(): boolean {
    return Math.hypot(this.pawn[0], this.pawn[1]) > REACH_LIMIT;
  }

  toggleGrip() {
    if (this.caught) return;
    this.closing = !this.closing;
    this.missed = false;
    this.gripped = false;
    this.gripTarget = this.closing ? 0 : GRIP_OPEN;
    if (this.closing) {
      const width = this.widthAtFingers();
      if (width !== null) {
        this.gripped = true;
        this.gripTarget = Math.asin(width / CRANK);
      }
    }
  }

  step(mode: Mode, command: Command, dt: number) {
    if (this.caught) return;
    const full = mode === 'joints' ? JOINT_SPEED : GRIPPER_SPEED;
    this.speed = this.speed.map((v, i) => {
      const wanted = this.gripped ? 0 : (command[i] ?? 0) * full;
      const change = (full * dt) / RAMP;
      return Math.abs(wanted - v) <= change ? wanted : v + Math.sign(wanted - v) * change;
    });
    if (this.speed.some((v) => v !== 0)) {
      if (mode === 'joints') this.turnJoints(dt);
      else this.moveGripper(dt);
    } else {
      this.steered = gripPoint(this.q);
    }
    this.moveFingers(dt);
    if (this.gripped) this.holdPawn();
    else this.pushPawn();
    const point = gripPoint(this.q);
    const last = this.path[this.path.length - 1];
    if (Math.hypot(point[0] - last[0], point[1] - last[1], point[2] - last[2]) > 0.002 || this.caught) {
      this.path.push(point);
    }
  }

  /** Forward kinematics: each control turns one joint; the gripper ends up wherever that takes it. */
  private turnJoints(dt: number) {
    for (let i = 0; i < 4; i++) {
      if (this.speed[i] === 0) continue;
      const next = [...this.q] as Joints;
      next[i] = clamp(next[i] + this.speed[i] * dt, -JOINT_LIMIT, JOINT_LIMIT);
      if (this.allowed(next)) this.q = next;
    }
    this.steered = gripPoint(this.q);
  }

  /** Inverse kinematics: the controls move the grip point, as in Arm.update_desired_angles on the robot. */
  private moveGripper(dt: number) {
    const actual = gripPoint(this.q);
    const velocity: Vec3 = [this.speed[0], this.speed[1], this.speed[2]];
    const error = this.steered.map((v, i) => v + velocity[i] * dt - actual[i]);
    const distance = Math.hypot(...error);
    const pull = distance > TRACKING_LEASH ? TRACKING_LEASH / distance : 1;
    this.steered = actual.map((v, i) => v + error[i] * pull) as Vec3;
    const wanted = velocity.map((v, i) => v + TRACKING_GAIN * (this.steered[i] - actual[i])) as Vec3;
    // Near the floor the fingers are lifted just enough to slide over it.
    for (let attempt = 0; attempt < 4; attempt++) {
      const next = resolvedRate(this.q, wanted, dt);
      if (this.allowed(next)) {
        this.q = next;
        return;
      }
      const needed = -this.clearance(next);
      if (needed > 0.006) break;
      wanted[2] += (needed * 1.2 + 0.0002) / dt;
      this.steered[2] = Math.max(this.steered[2], actual[2]);
    }
    this.steered = actual;
  }

  /** A pose is fine when nothing goes through the floor, the stand or the pawn's top, or when it gets out of there. */
  private allowed(next: Joints): boolean {
    const clearance = this.clearance(next);
    return clearance >= 0 || clearance > this.clearance(this.q);
  }

  /** Smallest height of the hand above whatever is under it; negative when something is in the way. */
  private clearance(q: Joints): number {
    let least = Infinity;
    for (const [x, y, z] of contactPoints(q, this.grip)) {
      let support = 0;
      if (Math.hypot(x, y) < STAND_RADIUS) support = STAND_HEIGHT;
      else if (z > PAWN_HEIGHT - TOP_SLACK && this.distanceToPawn(x, y) < PAWN_RADIUS * 0.8) support = PAWN_HEIGHT;
      least = Math.min(least, z - support);
    }
    // Room for the open fingers to close: closed, they reach further, toward the floor.
    for (const aside of [-0.003, 0.003]) least = Math.min(least, handPoint(q, tipAlong(0), aside)[2]);
    return least;
  }

  private distanceToPawn(x: number, y: number) {
    return Math.hypot(this.pawn[0] - x, this.pawn[1] - y);
  }

  private moveFingers(dt: number) {
    const change = GRIP_SPEED * dt;
    if (Math.abs(this.gripTarget - this.grip) <= change) {
      const arrived = this.grip !== this.gripTarget;
      this.grip = this.gripTarget;
      if (arrived && this.closing) {
        this.caught = this.gripped;
        this.missed = !this.gripped;
      }
    } else {
      this.grip += Math.sign(this.gripTarget - this.grip) * change;
    }
  }

  /**
   * How far each finger must stay from the middle to hold the pawn, if the pawn is between the fingers now and they
   * reach it when they close; null if not. The fingers stop on the widest part of the pawn they reach.
   */
  private widthAtFingers(): number | null {
    const gap = halfGap(this.grip);
    const sin = Math.sin(this.q[0]);
    const cos = Math.cos(this.q[0]);
    let width = 0;
    for (let back = 0; back <= PAD_LENGTH; back += 0.002) {
      const [x, y, z] = handPoint(this.q, HOLDING_TIP - back);
      if (z < 0 || z > PAWN_HEIGHT) continue;
      const dx = this.pawn[0] - x;
      const dy = this.pawn[1] - y;
      const right = dx * cos + dy * sin;
      const forward = -dx * sin + dy * cos;
      const radius = pawnRadius(z);
      if (Math.abs(forward) > Math.max(0.006, radius) || Math.abs(right) > gap - radius * 0.3) continue;
      width = Math.max(width, Math.sqrt(Math.max(0, radius ** 2 - forward ** 2)));
    }
    return width > 0.002 ? width : null;
  }

  /** The closing fingers bring the pawn to the middle. */
  private holdPawn() {
    const [x, y] = handPoint(this.q, tipAlong(this.grip));
    const sin = Math.sin(this.q[0]);
    const cos = Math.cos(this.q[0]);
    const right = (this.pawn[0] - x) * cos + (this.pawn[1] - y) * sin;
    const room = Math.max(0, halfGap(this.grip) - Math.sin(this.gripTarget) * CRANK);
    const change = clamp(right, -room, room) - right;
    this.pawn = [this.pawn[0] + change * cos, this.pawn[1] + change * sin, 0];
  }

  private pushPawn() {
    for (const [x, y, z] of contactPoints(this.q, this.grip)) {
      if (z > PAWN_HEIGHT - TOP_SLACK) continue;
      const radius = pawnRadius(Math.max(0, z));
      const distance = this.distanceToPawn(x, y);
      if (distance >= radius || distance < 1e-6) continue;
      const push = (radius - distance) / distance;
      this.pawn = [this.pawn[0] + (this.pawn[0] - x) * push, this.pawn[1] + (this.pawn[1] - y) * push, 0];
    }
    const fromStand = Math.hypot(this.pawn[0], this.pawn[1]);
    const nearest = STAND_RADIUS + PAWN_RADIUS + 0.006;
    if (fromStand < nearest) {
      const scale = nearest / Math.max(fromStand, 1e-6);
      this.pawn = [this.pawn[0] * scale, this.pawn[1] * scale, 0];
    }
  }
}

function pawnRadius(height: number): number {
  for (let i = 1; i < PAWN_PROFILE.length; i++) {
    const [r1, z1] = PAWN_PROFILE[i];
    if (height > z1) continue;
    const [r0, z0] = PAWN_PROFILE[i - 1];
    return z1 === z0 ? r1 : r0 + ((r1 - r0) * (height - z0)) / (z1 - z0);
  }
  return 0;
}

export function pathLength(path: Vec3[]): number {
  let length = 0;
  for (let i = 1; i < path.length; i++) {
    length += Math.hypot(...path[i].map((v, k) => v - path[i - 1][k]));
  }
  return length;
}

/** A spot for the pawn, in front of the arm and off to one side, within easy reach. */
export function randomSpot(): [number, number] {
  const reach = 0.165 + Math.random() * 0.055;
  const angle = (0.35 + Math.random() * 0.65) * (Math.random() < 0.5 ? -1 : 1);
  return [reach * Math.sin(angle), reach * Math.cos(angle)];
}

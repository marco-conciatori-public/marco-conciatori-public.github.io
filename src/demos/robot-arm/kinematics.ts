// The arm's kinematics: a port of Mantis's own code, physical_accessories/arm_kinematics.py in the robot's repo
// (https://github.com/marco-conciatori-public/yahboom_rdk_x3_robot), with the same tuning (configs/arm.yaml).
//
// One difference: the robot steers a point 73.85 mm past the wrist, where the gripper is mounted. The demo steers the
// point between the fingertips, 174.55 mm past it, so that "move the gripper" means what a visitor sees.
//
// Axes: x = right, y = forward, z = up, in metres, from the bottom of the arm's stand. The four joints are the turn of
// the base and the pitch of shoulder, elbow and wrist, in radians. At zero the arm stands straight up; a positive pitch
// leans back. The robot's servo angles are these in degrees, plus 90.

export type Vec3 = [number, number, number];
export type Joints = [number, number, number, number];

export const SHOULDER_HEIGHT = 0.1075;
export const LINK = 0.08285; // upper arm and forearm
export const GRIP_DISTANCE = 0.17455; // from the wrist to the point between the fingertips
export const WRIST_OFFSET = 0.0083081; // the wrist's small mounting angle, from arm.urdf
export const JOINT_LIMIT = Math.PI / 2; // each way, for every joint

// The arm folded, as Mantis keeps it when it isn't using it (Arm.FOLDED_POSITION: servos at 90, 180, 0, 0).
export const FOLDED: Joints = [0, Math.PI / 2, -Math.PI / 2, -Math.PI / 2];

const BASE_DAMPING = 0.01;
const MAX_DAMPING = 0.08;
const SINGULARITY_THRESHOLD = 0.02;
const LIMIT_AVOIDANCE_GAIN = 0.6;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

/** A point `along` metres past the wrist and `aside` in front of the last link, in the arm's vertical plane. */
export function planePoint(q: Joints, along: number, aside = 0): { reach: number; height: number } {
  const a2 = q[1];
  const a3 = a2 + q[2];
  const a4 = a3 + q[3] + WRIST_OFFSET;
  return {
    reach: -LINK * Math.sin(a2) - LINK * Math.sin(a3) - along * Math.sin(a4) + aside * Math.cos(a4),
    height: SHOULDER_HEIGHT + LINK * Math.cos(a2) + LINK * Math.cos(a3) + along * Math.cos(a4) + aside * Math.sin(a4),
  };
}

/** The same point in space, `right` metres to the right of the plane. */
export function handPoint(q: Joints, along: number, aside = 0, right = 0): Vec3 {
  const { reach, height } = planePoint(q, along, aside);
  const sin = Math.sin(q[0]);
  const cos = Math.cos(q[0]);
  return [-reach * sin + right * cos, reach * cos + right * sin, height];
}

/** Forward kinematics: where the grip point is, given the joints. */
export function gripPoint(q: Joints): Vec3 {
  return handPoint(q, GRIP_DISTANCE);
}

type Row = [number, number, number, number];

/** 3 x 4: how the grip point moves with each joint. */
function jacobian(q: Joints): [Row, Row, Row] {
  const { reach, height } = planePoint(q, GRIP_DISTANCE);
  const sin = Math.sin(q[0]);
  const cos = Math.cos(q[0]);
  // The pitch joints turn about axes across the arm's plane: each moves the grip point at right angles to the line
  // that joins them.
  const pivots = [
    { reach: 0, height: SHOULDER_HEIGHT },
    { reach: -LINK * Math.sin(q[1]), height: SHOULDER_HEIGHT + LINK * Math.cos(q[1]) },
  ];
  pivots.push({
    reach: pivots[1].reach - LINK * Math.sin(q[1] + q[2]),
    height: pivots[1].height + LINK * Math.cos(q[1] + q[2]),
  });
  const dReach = pivots.map((p) => -(height - p.height));
  const dHeight = pivots.map((p) => reach - p.reach);
  return [
    [-reach * cos, -sin * dReach[0], -sin * dReach[1], -sin * dReach[2]],
    [-reach * sin, cos * dReach[0], cos * dReach[1], cos * dReach[2]],
    [0, dHeight[0], dHeight[1], dHeight[2]],
  ];
}

const det3 = (m: number[][]) =>
  m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
  m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
  m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);

/** Inverse of a symmetric 3 x 3 matrix. */
function inverse3(m: number[][]): number[][] {
  const d = det3(m);
  const c = (r0: number, c0: number, r1: number, c1: number) => (m[r0][c0] * m[r1][c1] - m[r0][c1] * m[r1][c0]) / d;
  return [
    [c(1, 1, 2, 2), -c(0, 1, 2, 2), c(0, 1, 1, 2)],
    [-c(1, 0, 2, 2), c(0, 0, 2, 2), -c(0, 0, 1, 2)],
    [c(1, 0, 2, 1), -c(0, 0, 2, 1), c(0, 0, 1, 1)],
  ];
}

/**
 * Inverse kinematics, one step at a time ("resolved rate"): the joints after `dt` seconds that move the grip point at
 * `velocity` (m/s). There are four joints for three directions, so many answers; this one spreads the motion over all
 * the joints and, where it makes no difference to the grip point, pulls them toward the middle of their range. Close
 * to full stretch, where some directions become impossible, it damps the motion instead of spinning the joints.
 */
export function resolvedRate(q: Joints, velocity: Vec3, dt: number): Joints {
  const j = jacobian(q);
  const jjt = j.map((a) => j.map((b) => a.reduce((sum, v, k) => sum + v * b[k], 0)));
  const manipulability = Math.sqrt(Math.max(det3(jjt), 0));
  const damping =
    manipulability >= SINGULARITY_THRESHOLD
      ? BASE_DAMPING
      : BASE_DAMPING + MAX_DAMPING * (1 - manipulability / SINGULARITY_THRESHOLD);
  const inverse = inverse3(jjt.map((row, r) => row.map((v, c) => v + (r === c ? damping ** 2 : 0))));
  // 4 x 3: joint speeds for a wanted grip point velocity
  const pseudo = [0, 1, 2, 3].map((k) =>
    [0, 1, 2].map((c) => j[0][k] * inverse[0][c] + j[1][k] * inverse[1][c] + j[2][k] * inverse[2][c]),
  );
  const pull = q.map((v) => -LIMIT_AVOIDANCE_GAIN * v);
  const pulled = j.map((row) => row.reduce((sum, v, k) => sum + v * pull[k], 0));
  return q.map((angle, k) => {
    const speed = pseudo[k].reduce((sum, v, c) => sum + v * (velocity[c] - pulled[c]), 0) + pull[k];
    return clamp(angle + speed * dt, -JOINT_LIMIT, JOINT_LIMIT);
  }) as Joints;
}

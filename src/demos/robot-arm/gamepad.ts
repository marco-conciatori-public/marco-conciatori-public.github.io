// Reads a gamepad through the browser's Gamepad API, which shows one only after the visitor presses a button on it.
//
// For the gamepads it knows, the browser gives a standard order of buttons and axes. The others come as they are, and
// for them this is a best guess, from the two orders cheap gamepads use. One of the two is Mantis's own gamepad, as
// read by the robot (controllers/ps2_controller.py). An axis guessed wrong usually doesn't rest at zero: whoever uses
// these values must ignore an axis until it has been there once.

/** From -1 to 1, right and up positive. The arrows are axes that are only -1, 0 or 1. */
export type PadAxis = 'leftX' | 'leftY' | 'rightX' | 'rightY' | 'arrowX' | 'arrowY';
export type PadButton = 'l1' | 'r1' | 'l2' | 'r2' | 'select' | 'start';

export interface PadState {
  /** Whether the browser knows this gamepad's layout. */
  known: boolean;
  axes: Record<PadAxis, number>;
  pressed: Record<PadButton, boolean>;
}

type ButtonOrder = Record<PadButton, number>;
const USUAL_ORDER: ButtonOrder = { l1: 4, r1: 5, l2: 6, r2: 7, select: 8, start: 9 };
const MANTIS_ORDER: ButtonOrder = { l1: 6, r1: 7, l2: 8, r2: 9, select: 10, start: 11 };
const MANTIS_BUTTONS = 15; // gamepads with that order have at least this many, unused ones included
// The cabled gamepad that came with Mantis's arm, by its USB numbers, which browsers put in the name. It sends the
// right stick's two axes in the other order (recorded in Chrome on Windows). Only its analog mode has a right stick.
const RIGHT_STICK_SWAPPED = /0810\D+0001/;

/** The gamepad used last, or null if there is none. */
export function readGamepad(): PadState | null {
  const pads = navigator.getGamepads?.().filter((pad) => pad?.connected) as Gamepad[] | undefined;
  if (!pads?.length) return null;
  const pad = pads.reduce((last, other) => (other.timestamp > last.timestamp ? other : last));
  const known = pad.mapping === 'standard';
  const order = known || pad.buttons.length < MANTIS_BUTTONS ? USUAL_ORDER : MANTIS_ORDER;
  const axis = (index: number) => Math.min(1, Math.max(-1, pad.axes[index] ?? 0));
  const down = (index: number) => pad.buttons[index]?.pressed ?? false;
  // Chrome on Windows gives each kind of axis a fixed place, up to the arrows in the tenth.
  const fixedPlaces = !known && pad.axes.length >= 10;

  let [rightX, rightY] = fixedPlaces ? [2, 5] : [2, 3];
  if (!known && RIGHT_STICK_SWAPPED.test(pad.id)) [rightX, rightY] = [rightY, rightX];

  let arrows: [number, number];
  if (fixedPlaces) arrows = hatDirection(pad.axes[9]);
  else if (!known && pad.axes.length >= 8) arrows = [axis(6), -axis(7)];
  else arrows = [Number(down(15)) - Number(down(14)), Number(down(12)) - Number(down(13))];

  return {
    known,
    axes: {
      leftX: axis(0),
      leftY: -axis(1),
      rightX: axis(rightX),
      rightY: -axis(rightY),
      arrowX: arrows[0],
      arrowY: arrows[1],
    },
    pressed: {
      l1: down(order.l1),
      r1: down(order.r1),
      l2: down(order.l2),
      r2: down(order.r2),
      select: down(order.select),
      start: down(order.start),
    },
  };
}

/** Arrows given as one number: from -1 (up) to 1 (up and left) clockwise in eight steps, and beyond 1 when at rest. */
function hatDirection(value: number): [number, number] {
  const step = Math.round(((value + 1) * 7) / 2);
  if (step < 0 || step > 7) return [0, 0];
  const angle = (step * Math.PI) / 4;
  return [Math.round(Math.sin(angle)), Math.round(Math.cos(angle))];
}

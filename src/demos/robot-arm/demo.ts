// The robot arm demo: ties the controls on the page (src/components/RobotArmDemo.astro) to the simulated world and
// its 3D view. The visitor catches the pawn twice, once turning the joints and once moving the gripper; the
// fingertips' path of each try is kept in memory, and both are drawn at the end. Nothing is stored or sent.

import { readGamepad, type PadAxis, type PadButton, type PadState } from './gamepad.ts';
import type { Vec3 } from './kinematics.ts';
import { ArmScene } from './scene.ts';
import { pathLength, randomSpot, World, type Mode } from './world.ts';

interface Run {
  seconds: number;
  commands: number;
  path: Vec3[];
  speeds: Set<number>; // the speed settings used, in percent
}

interface Side {
  label: string;
  sign: 1 | -1;
  keys: string[]; // KeyboardEvent.code; the first is the one shown
}
interface Axis {
  name: string;
  sides: [Side, Side];
}

// One entry per joint, or per direction, in the order World.step expects.
const AXES: Record<Mode, Axis[]> = {
  joints: [
    {
      name: 'Base',
      sides: [
        { label: 'left', sign: 1, keys: ['KeyA', 'ArrowLeft'] },
        { label: 'right', sign: -1, keys: ['KeyD', 'ArrowRight'] },
      ],
    },
    {
      name: 'Shoulder',
      sides: [
        { label: 'back', sign: 1, keys: ['KeyS', 'ArrowDown'] },
        { label: 'forward', sign: -1, keys: ['KeyW', 'ArrowUp'] },
      ],
    },
    {
      name: 'Elbow',
      sides: [
        { label: 'down', sign: -1, keys: ['KeyF'] },
        { label: 'up', sign: 1, keys: ['KeyR'] },
      ],
    },
    {
      name: 'Wrist',
      sides: [
        { label: 'down', sign: -1, keys: ['KeyG'] },
        { label: 'up', sign: 1, keys: ['KeyT'] },
      ],
    },
  ],
  gripper: [
    {
      name: 'Sideways',
      sides: [
        { label: 'left', sign: -1, keys: ['KeyA', 'ArrowLeft'] },
        { label: 'right', sign: 1, keys: ['KeyD', 'ArrowRight'] },
      ],
    },
    {
      name: 'Reach',
      sides: [
        { label: 'back', sign: -1, keys: ['KeyS', 'ArrowDown'] },
        { label: 'forward', sign: 1, keys: ['KeyW', 'ArrowUp'] },
      ],
    },
    {
      name: 'Height',
      sides: [
        { label: 'down', sign: -1, keys: ['KeyF'] },
        { label: 'up', sign: 1, keys: ['KeyR'] },
      ],
    },
  ],
};

// The same axes on a gamepad, laid out as on the robot (controllers/bindings.py), directions included: pushing the
// right stick up moves the gripper down, the up arrow bends the elbow down, the left arrow lifts the wrist.
const PAD_AXES: Record<Mode, { input: PadAxis; sign: 1 | -1 }[]> = {
  joints: [
    { input: 'leftX', sign: -1 },
    { input: 'leftY', sign: -1 },
    { input: 'arrowY', sign: -1 },
    { input: 'arrowX', sign: -1 },
  ],
  gripper: [
    { input: 'leftX', sign: 1 },
    { input: 'leftY', sign: 1 },
    { input: 'rightY', sign: -1 },
  ],
};
const PAD_HELP: Record<Mode, string> = {
  joints: 'left stick for the base and the shoulder, arrows for the elbow and the wrist',
  gripper: 'left stick for sideways and reach, right stick for the height (push it up to go down)',
};
// A stick counts as pushed past the first value, and as let go under the second.
const STICK_PUSHED = 0.22;
const STICK_LET_GO = 0.15;

// Speed setting in percent, with the robot's range and step. At 100 the gripper moves as fast as the robot's can.
const SPEED = { least: 10, most: 100, step: 10 };

const ZOOM_STEP = 1.3; // of a button or a key
const WHEEL_ZOOM = 0.0015; // per pixel of scrolling
const WHEEL_LINE = 33; // pixels, for browsers that count the wheel in lines
const WHEEL_PAUSE = 400; // milliseconds without the wheel that end one movement of it

const MODES: Mode[] = ['joints', 'gripper'];
const other = (mode: Mode): Mode => (mode === 'joints' ? 'gripper' : 'joints');
const centimetres = (metres: number) => `${Math.round(metres * 100)} cm`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const inputId = (axis: number, sign: number) => `${axis}:${sign}`;

export class RobotArmDemo {
  private root: HTMLElement;
  private world = new World();
  private scene: ArmScene;
  private mode: Mode = 'joints';
  private spot = randomSpot();
  private runs: Partial<Record<Mode, Run>> = {};

  // The current try. The clock starts with the first command.
  private seconds = 0;
  private commands = 0;
  private held = new Map<string, { axis: number; sign: number }>(); // what is pressed, by key or button
  private gripInput = ''; // the key or gamepad button that moved the gripper, while it's still pressed
  private pad = [0, 0, 0, 0]; // what a gamepad asks of each axis, from -1 to 1
  private padRested = [false, false, false, false]; // axes seen at rest since the start of the try
  private padPressed: PadState['pressed'] | null = null;
  private padLoop = 0;
  private speed = SPEED.most;
  private speeds = new Set<number>();
  private loop = 0;
  private lastTime = 0;

  private el: {
    stage: HTMLElement;
    panel: HTMLElement;
    axes: HTMLElement;
    modes: HTMLButtonElement[];
    grip: HTMLButtonElement;
    gripLabel: HTMLElement;
    speed: HTMLInputElement;
    speedValue: HTMLElement;
    padHelp: HTMLElement;
    padText: HTMLElement;
    padMode: HTMLElement;
    readout: HTMLElement;
    status: HTMLElement;
    next: HTMLButtonElement;
    again: HTMLButtonElement;
    fresh: HTMLButtonElement;
    results: HTMLElement;
    summary: HTMLElement;
  };

  /** Throws if the browser has no WebGL. */
  constructor(root: HTMLElement) {
    this.root = root;
    const q = <T extends Element>(selector: string) => root.querySelector<T>(selector)!;
    this.el = {
      stage: q('.stage'),
      panel: q('.panel'),
      axes: q('.axes'),
      modes: [...root.querySelectorAll<HTMLButtonElement>('button[data-mode]')],
      grip: q('.grip'),
      gripLabel: q('.grip-label'),
      speed: q('.speed input'),
      speedValue: q('.speed output'),
      padHelp: q('.pad-help'),
      padText: q('.pad-text'),
      padMode: q('.pad-mode'),
      readout: q('.readout'),
      status: q('.status'),
      next: q('.next-mode'),
      again: q('.again'),
      fresh: q('.fresh'),
      results: q('.results'),
      summary: q('.summary'),
    };
    this.scene = new ArmScene(this.el.stage);
  }

  async start() {
    await this.scene.load(this.root.dataset.model!);
    this.readColours();
    new MutationObserver(() => this.readColours()).observe(document.documentElement, {
      attributeFilter: ['data-theme'],
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.readColours());
    this.bindEvents();
    this.begin('joints');
    this.el.panel.hidden = false;
    this.root.classList.add('ready');
  }

  // ---------- Colours ----------

  /** A CSS colour of the page, resolved for the current theme. */
  private colour(value: string): string {
    const probe = document.createElement('span');
    probe.style.color = value;
    this.root.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }

  private readColours() {
    this.scene.setColours({
      text: this.colour('var(--text)'),
      muted: this.colour('var(--muted)'),
      line: this.colour('var(--floor-line)'),
    });
    if (this.world.caught) this.drawPaths();
  }

  // ---------- Input ----------

  private bindEvents() {
    const { el } = this;
    for (const button of el.modes) {
      button.addEventListener('click', () => this.begin(button.dataset.mode as Mode));
    }
    el.grip.addEventListener('click', () => this.toggleGrip());
    el.next.addEventListener('click', () => {
      this.begin(other(this.mode));
      el.stage.focus({ preventScroll: true }); // the button is gone: the keys go on working
    });
    el.again.addEventListener('click', () => this.begin(this.mode));
    el.fresh.addEventListener('click', () => {
      this.spot = randomSpot();
      this.runs = {};
      this.begin(this.mode);
    });
    el.stage.addEventListener('pointerdown', () => el.stage.focus({ preventScroll: true }));

    this.bindZoom();
    this.bindSpeed();
    this.bindGamepad();
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('keyup', (e) => {
      this.release(e.code);
      if (e.code === this.gripInput) this.markGrip('');
    });
    window.addEventListener('blur', () => {
      this.held.clear();
      this.markGrip('');
      this.markPressed();
    });
  }

  private bindZoom() {
    const { stage } = this.el;
    for (const button of stage.querySelectorAll<HTMLButtonElement>('button[data-zoom]')) {
      button.addEventListener('click', (e) => {
        this.scene.zoomBy(button.dataset.zoom === 'in' ? ZOOM_STEP : 1 / ZOOM_STEP);
        if (e.detail > 0) stage.focus({ preventScroll: true }); // clicked, not pressed by key: space grips again
      });
    }
    // The wheel zooms only once the visitor is using the demo: otherwise the view would catch everyone who's just
    // scrolling down the page. At the limits it scrolls the page again, but not in the middle of a movement that was
    // zooming, or the page would jump away. With Ctrl it's a pinch on a touchpad.
    let lastZoom = -Infinity;
    stage.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !this.root.contains(document.activeElement)) return;
        const pixels = e.deltaY * (e.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE : 1);
        const speed = e.ctrlKey ? WHEEL_ZOOM * 5 : WHEEL_ZOOM; // a pinch comes in small steps
        const zoomed = this.scene.zoomBy(Math.exp(-pixels * speed));
        if (!zoomed && !e.ctrlKey && e.timeStamp - lastZoom > WHEEL_PAUSE) return;
        lastZoom = e.timeStamp;
        e.preventDefault();
      },
      { passive: false },
    );
    // Two fingers on a touch screen zoom, and one turns the view.
    let spread = 0;
    const measure = ([a, b]: TouchList) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const onFingers = ({ touches }: TouchEvent) => {
      this.scene.allowTurning(touches.length < 2);
      if (touches.length === 2) spread = measure(touches);
    };
    for (const change of ['touchstart', 'touchend', 'touchcancel'] as const) {
      stage.addEventListener(change, onFingers, { passive: true });
    }
    stage.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length !== 2) return;
        e.preventDefault();
        const now = measure(e.touches);
        if (spread > 0) this.scene.zoomBy(now / spread);
        spread = now;
      },
      { passive: false },
    );
  }

  private bindSpeed() {
    const { speed, stage } = this.el;
    speed.addEventListener('input', () => this.setSpeed(speed.valueAsNumber));
    speed.addEventListener('pointerup', () => stage.focus({ preventScroll: true })); // the arrows move the arm again
    this.setSpeed(this.speed);
  }

  private setSpeed(percent: number) {
    this.speed = Math.min(SPEED.most, Math.max(SPEED.least, percent));
    this.el.speed.value = String(this.speed);
    this.el.speed.setAttribute('aria-valuetext', `${this.speed}%`);
    this.el.speedValue.textContent = `${this.speed}%`;
  }

  // ---------- Gamepad ----------

  /** A gamepad sends no events for its sticks and buttons: while there is one, it's read at every frame. */
  private bindGamepad() {
    const watch = () => {
      this.padLoop ||= requestAnimationFrame(() => this.pollPad());
    };
    window.addEventListener('gamepadconnected', watch);
    watch(); // it may have been in use before the demo loaded
  }

  private pollPad() {
    const state = readGamepad();
    this.padLoop = state ? requestAnimationFrame(() => this.pollPad()) : 0;
    this.el.padHelp.hidden = !state;
    this.el.padMode.hidden = !state || state.known;
    const active = state && this.onScreen() ? state : null;
    this.readPadAxes(active);
    this.readPadButtons(active);
  }

  private readPadAxes(state: PadState | null) {
    const axes = PAD_AXES[this.mode];
    const before = this.pad;
    this.pad = before.map((last, i) => {
      if (!state || !axes[i] || this.world.caught) return 0;
      const push = state.axes[axes[i].input] * axes[i].sign;
      const size = Math.abs(push);
      if (size < STICK_LET_GO) this.padRested[i] = true;
      if (!this.padRested[i] || size < (last ? STICK_LET_GO : STICK_PUSHED)) return 0;
      return (Math.sign(push) * (size - STICK_LET_GO)) / (1 - STICK_LET_GO);
    });
    const directions = this.pad.map(Math.sign);
    if (directions.every((direction, i) => direction === Math.sign(before[i]))) return;
    this.markPressed();
    directions.forEach((direction, i) => {
      if (direction && direction !== Math.sign(before[i])) this.countCommand();
    });
  }

  private readPadButtons(state: PadState | null) {
    const before = this.padPressed;
    this.padPressed = state?.pressed ?? null;
    if ((this.gripInput === 'l1' || this.gripInput === 'r1') && !state?.pressed[this.gripInput]) this.markGrip('');
    if (!state || !before) return; // what's down when it shows up doesn't count
    const pressed = (button: PadButton) => state.pressed[button] && !before[button];
    if (pressed('l1') && this.world.closing) this.toggleGrip('l1');
    if (pressed('r1') && !this.world.closing) this.toggleGrip('r1');
    if (pressed('l2')) this.setSpeed(this.speed - SPEED.step);
    if (pressed('r2')) this.setSpeed(this.speed + SPEED.step);
    if (pressed('select')) this.begin(other(this.mode));
    else if (pressed('start')) this.begin(this.mode);
  }

  // ---------- Keyboard and buttons ----------

  private onKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const focused = document.activeElement;
    const inside = this.root.contains(focused);
    // The letters also work before the visitor clicks into the demo, as long as it's on screen. The arrows and the
    // space bar don't: they scroll the page.
    const free = focused === null || focused === document.body;
    if (!inside && !(e.code.startsWith('Key') && free && this.onScreen())) return;

    if (e.code === 'Space') {
      if (focused !== this.el.stage) return; // it presses the focused button
      e.preventDefault();
      if (!e.repeat) this.toggleGrip(e.code);
      return;
    }
    if (inside && (e.key === '+' || e.key === '-')) {
      e.preventDefault();
      this.scene.zoomBy(e.key === '+' ? ZOOM_STEP : 1 / ZOOM_STEP);
      return;
    }
    if (focused === this.el.speed && e.code.startsWith('Arrow')) return; // they move the bar
    for (const [axis, { sides }] of AXES[this.mode].entries()) {
      const side = sides.find(({ keys }) => keys.includes(e.code));
      if (!side) continue;
      e.preventDefault();
      if (!inside) this.el.stage.focus({ preventScroll: true });
      if (!e.repeat) this.press(e.code, axis, side.sign);
      return;
    }
  }

  private onScreen(): boolean {
    const { top, bottom } = this.el.stage.getBoundingClientRect();
    const middle = (top + bottom) / 2;
    return middle > 0 && middle < window.innerHeight;
  }

  private buildAxes() {
    this.el.axes.replaceChildren(
      ...AXES[this.mode].map(({ name, sides }, axis) => {
        const row = document.createElement('div');
        row.className = 'axis';
        const title = document.createElement('span');
        title.className = 'axis-name';
        title.textContent = name;
        const [first, second] = sides.map((side) => this.holdButton(name, axis, side));
        row.append(first, title, second);
        return row;
      }),
    );
  }

  /** A button that acts for as long as it's held, by pointer or with Enter or the space bar. */
  private holdButton(name: string, axis: number, { label, sign, keys }: Side): HTMLButtonElement {
    const id = inputId(axis, sign);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hold';
    button.dataset.input = id;
    button.setAttribute('aria-label', `${name} ${label}`);
    const key = document.createElement('kbd');
    key.textContent = keys[0].replace('Key', '');
    button.append(label, key);

    button.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.el.stage.focus({ preventScroll: true }); // so the keys work after a click
      button.setPointerCapture(e.pointerId);
      this.press(id, axis, sign);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur']) {
      button.addEventListener(end, () => this.release(id));
    }
    button.addEventListener('contextmenu', (e) => e.preventDefault()); // a long press on a phone
    button.addEventListener('keydown', (e) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      e.preventDefault();
      if (!e.repeat) this.press(id, axis, sign);
    });
    button.addEventListener('keyup', (e) => {
      if (e.code === 'Space' || e.code === 'Enter') this.release(id);
    });
    return button;
  }

  private press(id: string, axis: number, sign: number) {
    if (this.world.caught) return;
    this.held.set(id, { axis, sign });
    this.markPressed();
    this.countCommand();
  }

  private release(id: string) {
    if (this.held.delete(id)) this.markPressed();
  }

  private markPressed() {
    const active = new Set([...this.held.values()].map(({ axis, sign }) => inputId(axis, sign)));
    for (const [axis, push] of this.pad.entries()) if (push) active.add(inputId(axis, Math.sign(push)));
    for (const button of this.el.axes.querySelectorAll<HTMLElement>('.hold')) {
      button.classList.toggle('active', active.has(button.dataset.input!));
    }
  }

  /** Shows the gripper's button as pressed, for as long as this key or gamepad button is; '' for none. */
  private markGrip(input: string) {
    this.gripInput = input;
    this.el.grip.classList.toggle('active', input !== '');
  }

  private toggleGrip(input = '') {
    if (this.world.caught) return;
    this.markGrip(input);
    this.world.toggleGrip();
    this.renderGrip();
    this.countCommand();
  }

  private countCommand() {
    this.commands++;
    if (this.loop) return;
    this.lastTime = performance.now();
    this.loop = requestAnimationFrame((time) => this.tick(time));
  }

  // ---------- A try ----------

  /** Everything back to the start, with the pawn on the same spot, to catch it in this mode. */
  private begin(mode: Mode) {
    this.mode = mode;
    delete this.runs[mode];
    cancelAnimationFrame(this.loop);
    this.loop = 0;
    this.held.clear();
    this.pad = [0, 0, 0, 0];
    this.padRested = [false, false, false, false]; // a stick still pushed from the last try must be let go first
    this.speeds = new Set();
    this.seconds = 0;
    this.commands = 0;
    this.world.reset(this.spot);

    for (const button of this.el.modes) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    this.buildAxes();
    this.el.padText.textContent =
      `Gamepad, as on the robot: ${PAD_HELP[mode]}. L1 opens the gripper, R1 closes it. L2 and R2 change the speed. ` +
      'Select changes mode, Start starts again.';
    this.renderGrip();
    this.renderReadout();
    this.renderResults();
    this.scene.showPaths([]);
    this.scene.showPlumb(true);
    this.scene.resetView();
    this.scene.update(this.world);
    this.say(
      mode === 'joints'
        ? 'Each control turns one joint. Bring the open gripper around the pawn, then close it.'
        : 'The controls move the gripper itself. Bring it, open, around the pawn, then close it.',
    );
  }

  private tick(time: number) {
    const asked = this.held.size > 0 || this.pad.some((push) => push !== 0);
    const busy = asked || this.world.moving;
    if (!busy && !this.onScreen()) {
      this.loop = 0; // the visitor is reading elsewhere: the clock waits for the next command
      return;
    }
    const elapsed = Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    this.seconds += elapsed;
    const total = [...this.pad];
    for (const { axis, sign } of this.held.values()) total[axis] += sign;
    const command = total.map((push) => (Math.min(1, Math.max(-1, push)) * this.speed) / 100);
    if (asked) this.speeds.add(this.speed);
    // Small steps, whatever the screen's rate, so the fingers can't jump through the pawn.
    const steps = Math.max(1, Math.ceil(elapsed / 0.008));
    for (let i = 0; i < steps; i++) this.world.step(this.mode, command, elapsed / steps);
    if (busy) this.scene.update(this.world);
    this.renderReadout();

    if (this.world.caught) {
      this.loop = 0;
      this.finish();
      return;
    }
    if (this.world.missed) {
      this.say('Missed: the pawn wasn’t between the fingertips. Open the gripper and try again.');
    } else if (this.world.outOfReach) {
      this.say('The pawn is out of reach now: start again.');
    }
    this.loop = requestAnimationFrame((next) => this.tick(next));
  }

  private finish() {
    this.held.clear();
    this.pad = [0, 0, 0, 0];
    this.markPressed();
    const { seconds, commands, speeds } = this;
    this.runs[this.mode] = { seconds, commands, speeds, path: this.world.path };
    const { grip, next, again } = this.el;
    const hadFocus = document.activeElement === grip;
    this.renderGrip();
    this.renderResults();
    if (hadFocus) (next.hidden ? again : next).focus({ preventScroll: true }); // the grip button is off now
    this.scene.showPlumb(false);
    this.scene.resetZoom(); // to show the whole paths
    this.drawPaths();
    const caught = `Caught in ${this.seconds.toFixed(1)} seconds with ${plural(this.commands, 'command')}.`;
    this.say(
      this.runs[other(this.mode)]
        ? `${caught} The lines are the fingertips’ paths, both times: drag the view to see them from all sides.`
        : `${caught} The line is the fingertips’ path. Now the other way: same pawn, same place.`,
    );
  }

  private drawPaths() {
    this.scene.showPaths(
      MODES.flatMap((mode) => {
        const run = this.runs[mode];
        return run ? [{ points: run.path, colour: this.colour(`var(--${mode})`), dashed: mode === 'gripper' }] : [];
      }),
    );
  }

  // ---------- Panel ----------

  private say(text: string) {
    if (this.el.status.textContent !== text) this.el.status.textContent = text;
  }

  private renderGrip() {
    this.el.gripLabel.textContent = this.world.closing ? 'Open the gripper' : 'Close the gripper';
    this.el.grip.disabled = this.world.caught;
  }

  private renderReadout() {
    this.el.readout.textContent = `${this.seconds.toFixed(1)} s · ${plural(this.commands, 'command')}`;
  }

  private renderResults() {
    const { results, summary, next } = this.el;
    const done = MODES.filter((mode) => this.runs[mode]);
    results.hidden = done.length === 0;
    for (const mode of MODES) {
      const run = this.runs[mode];
      const set = (row: string, value: string | undefined) => {
        results.querySelector(`[data-cell="${mode}-${row}"]`)!.textContent = value ?? '–';
      };
      set('time', run && `${run.seconds.toFixed(1)} s`);
      set('commands', run && String(run.commands));
      set('path', run && centimetres(pathLength(run.path)));
    }
    next.hidden = !(this.runs[this.mode] && done.length === 1);
    next.textContent = this.mode === 'joints' ? 'Now move the gripper' : 'Now joint by joint';
    summary.hidden = done.length < 2;
    const path = this.runs[this.mode]?.path;
    if (path && done.length === 2) {
      const straight = pathLength([path[0], path[path.length - 1]]);
      const speeds = new Set(MODES.flatMap((mode) => [...this.runs[mode]!.speeds]));
      summary.textContent =
        `The straight line from start to pawn is ${centimetres(straight)}.` +
        (speeds.size > 1 ? ' The speed wasn’t always the same, so the times don’t compare directly.' : '');
    }
  }
}

"""
Makes the clips of the visitor counting demo (src/components/VisitorCountingDemo.astro) and what the detector sees in
them. Settings in config.toml; run it with no arguments (about ten minutes on a GTX 1060). Names of clips given as
arguments make only those; the name `index` alone rewrites index.json from the settings and nothing else.

The parks' own videos are gone, so the clips come from the internet, under licences that allow it (config.toml has
author, licence and source of each). For each clip it writes into `output_dir`:

- <clip>.mp4: the clip, without sound, steadied if it was filmed by hand, with people's heads blurred;
- <clip>.webp: its first frame, shown before the video loads;
- <clip>.json: the tracks, i.e. where each object is in each frame, once per confidence threshold;

and index.json: the clips, their credits, the classes and the counting settings.

Detection and tracking are the ones of Marco's video_object_count (github.com/marco-conciatori-public/video_object_count):
YOLOv9e with Ultralytics' default tracker. The counting itself runs in the page (src/demos/visitor-counting/count.ts),
so that the visitor can move the line. Heads are blurred last, so that the blur doesn't change what the detector sees.
"""
import json
import subprocess
import sys
import tomllib
import urllib.request
from pathlib import Path

import cv2
import imageio_ffmpeg
import numpy as np
from ultralytics import YOLO

HERE = Path(__file__).resolve().parent

# The first five of COCO's 17 body keypoints: nose, eyes, ears.
FACE_KEYPOINTS = 5


def load_config() -> dict:
    with open(HERE / 'config.toml', 'rb') as file:
        config = tomllib.load(file)
    for key in ('input_dir', 'output_dir', 'models_dir'):
        config[key] = (HERE / config[key]).resolve()
    return config


def download(clip: dict, folder: Path) -> Path:
    """The original video, downloaded once."""
    path = folder / (clip['name'] + Path(clip['url']).suffix)
    if not path.exists():
        print(f'  downloading {clip["url"]}')
        folder.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(clip['url'], headers={'User-Agent': 'demo-clip-export/1.0'})
        partial = path.with_suffix('.part')
        with urllib.request.urlopen(request) as response:
            partial.write_bytes(response.read())
        partial.replace(path)
    return path


def read_frames(path: Path, start: int, end: int | None) -> tuple[list[np.ndarray], float]:
    video = cv2.VideoCapture(str(path))
    assert video.isOpened(), f'could not open {path}'
    fps = video.get(cv2.CAP_PROP_FPS)
    frames = []
    while True:
        ok, frame = video.read()
        if not ok:
            break
        frames.append(frame)
    return frames[start:end], fps


# ---------- Steadying ----------

def camera_shifts(frames: list[np.ndarray], reference: int, still_part: float) -> list[np.ndarray]:
    """For each frame, the 2x3 matrix that moves it onto the reference frame. It is estimated on the top
    `still_part` of the image, where the background is, from the points that move together."""
    grey = [cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY) for frame in frames]
    mask = np.zeros_like(grey[0])
    mask[: int(mask.shape[0] * still_part)] = 255
    orb = cv2.ORB_create(4000)
    matcher = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    points, descriptors = orb.detectAndCompute(grey[reference], mask)
    shifts = []
    for image in grey:
        p, d = orb.detectAndCompute(image, mask)
        matches = matcher.match(d, descriptors)
        here = np.float32([p[m.queryIdx].pt for m in matches])
        there = np.float32([points[m.trainIdx].pt for m in matches])
        matrix, _ = cv2.estimateAffinePartial2D(here, there, ransacReprojThreshold=2.0, maxIters=5000)
        shifts.append(matrix)
    # the hand moves smoothly, the errors of the estimate don't: average them out over a few frames
    stack = np.stack(shifts)
    kernel = np.array([1, 2, 3, 2, 1], dtype=float)
    padded = np.pad(stack, ((2, 2), (0, 0), (0, 0)), mode='edge')
    smooth = sum(w * padded[i : i + len(stack)] for i, w in enumerate(kernel)) / kernel.sum()
    return list(smooth)


def steady(frames: list[np.ndarray], still_part: float) -> list[np.ndarray]:
    """The frames as filmed by a camera that doesn't move, cropped to what is always in view."""
    height, width = frames[0].shape[:2]
    first = np.stack(camera_shifts(frames, 0, still_part))
    middle = np.median(first[:, :, 2], axis=0)
    reference = int(np.argmin(np.hypot(*(first[:, :, 2] - middle).T)))
    shifts = camera_shifts(frames, reference, still_part)
    corners = np.array([[0, 0, 1], [width, 0, 1], [0, height, 1], [width, height, 1]], dtype=float).T
    moved = np.stack([m @ corners for m in shifts])
    left = int(np.ceil(max(moved[:, 0, 0].max(), moved[:, 0, 2].max(), 0))) + 1
    right = int(np.floor(min(moved[:, 0, 1].min(), moved[:, 0, 3].min(), width))) - 1
    top = int(np.ceil(max(moved[:, 1, 0].max(), moved[:, 1, 1].max(), 0))) + 1
    bottom = int(np.floor(min(moved[:, 1, 2].min(), moved[:, 1, 3].min(), height))) - 1
    print(f'  steadied on frame {reference}; {width}x{height} cropped to {right - left}x{bottom - top}')
    return [
        cv2.warpAffine(f, m, (width, height), flags=cv2.INTER_CUBIC)[top:bottom, left:right]
        for f, m in zip(frames, shifts)
    ]


# ---------- Detecting ----------

def track(frames: list[np.ndarray], config: dict, classes: list[int], confidence: float) -> list[list]:
    """What video_object_count's loop sees: each object's class and box, frame by frame.

    A track is a list of runs; a run is a list of numbers: the group its class belongs to, its first frame, and then
    x1, y1, x2, y2 for each consecutive frame. A track has more than one run when the tracker loses the object and
    finds it again, or when the detector changes its mind about the class."""
    model = YOLO(str(config['models_dir'] / config['model']))
    tracks: dict[int, list[dict]] = {}
    for i, frame in enumerate(frames):
        boxes = model.track(frame, persist=True, classes=classes, conf=confidence, verbose=False)[0].boxes
        if boxes.id is None:
            continue
        rows = zip(boxes.id.int().tolist(), boxes.cls.int().tolist(), boxes.xyxy.round().int().tolist())
        for track_id, class_id, box in rows:
            runs = tracks.setdefault(track_id, [])
            group = group_of(class_id, config)
            last = runs[-1] if runs else None
            if last and last['class'] == group and last['first'] + len(last['boxes']) == i:
                last['boxes'].append(box)
            else:
                runs.append({'class': group, 'first': i, 'boxes': [box]})
    return [
        [[run['class'], run['first'], *(v for box in run['boxes'] for v in box)] for run in runs]
        for _, runs in sorted(tracks.items())
    ]


def group_of(class_id: int, config: dict) -> int:
    return next(i for i, g in enumerate(config['groups']) if class_id in g['classes'])


# ---------- Blurring ----------

def find_heads(frames: list[np.ndarray], config: dict) -> list[list[tuple[float, float, float]]]:
    """Circles (x, y, radius) over the heads in each frame, found with a body-pose model at a low threshold: a head
    blurred for nothing does no harm, a missed one does."""
    model = YOLO(str(config['models_dir'] / config['pose_model']))
    heads = []
    for frame in frames:
        result = model.predict(frame, conf=config['pose_confidence'], imgsz=config['pose_size'], verbose=False)[0]
        circles = []
        for box, points in zip(result.boxes.xyxy.cpu().numpy(), result.keypoints.data.cpu().numpy()):
            x1, y1, x2, y2 = box
            face = points[:FACE_KEYPOINTS]
            face = face[face[:, 2] > 0.3]
            if len(face):
                x, y = face[:, :2].mean(axis=0)
                spread = np.hypot(*(face[:, :2] - (x, y)).T).max()
                radius = max(0.10 * (y2 - y1), 1.8 * spread)
            else:  # no face in sight, as far as the model can tell: the top of the box
                x, y, radius = (x1 + x2) / 2, y1 + 0.11 * (y2 - y1), 0.13 * (y2 - y1)
            circles.append((float(x), float(y), float(max(radius, config['min_head_px']))))
        heads.append(circles)
    return heads


def blur_heads(frames: list[np.ndarray], heads: list[list], reach: int) -> list[np.ndarray]:
    """Blurs each frame's heads, plus those of the `reach` frames before and after, in case one was missed."""
    done = []
    for i, frame in enumerate(frames):
        mask = np.zeros(frame.shape[:2], np.uint8)
        largest = 0.0
        for circles in heads[max(0, i - reach) : i + reach + 1]:
            for x, y, radius in circles:
                cv2.circle(mask, (round(x), round(y)), round(radius), 255, -1)
                largest = max(largest, radius)
        if not largest:
            done.append(frame)
            continue
        out = frame.copy()
        # each head is averaged down to a few blocks, so its size sets the strength
        for x1, y1, w, h, _ in cv2.connectedComponentsWithStats(mask)[2][1:]:
            pad = 4
            y0, x0 = max(0, y1 - pad), max(0, x1 - pad)
            part = frame[y0 : y1 + h + pad, x0 : x1 + w + pad]
            block = max(6, round(min(w, h) / 3))
            small = cv2.resize(
                part, (max(2, part.shape[1] // block), max(2, part.shape[0] // block)), interpolation=cv2.INTER_AREA
            )
            soft = cv2.resize(small, (part.shape[1], part.shape[0]), interpolation=cv2.INTER_CUBIC)
            edge = cv2.GaussianBlur(mask[y0 : y1 + h + pad, x0 : x1 + w + pad], (0, 0), 1.5)[..., None] / 255
            out[y0 : y1 + h + pad, x0 : x1 + w + pad] = (soft * edge + part * (1 - edge)).round().astype(np.uint8)
        done.append(out)
    return done


# ---------- Writing ----------

def write_video(frames: list[np.ndarray], fps: float, path: Path, quality: int):
    height, width = frames[0].shape[:2]
    command = [
        imageio_ffmpeg.get_ffmpeg_exe(), '-y', '-loglevel', 'error',
        '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{width}x{height}', '-r', f'{fps:.5f}', '-i', '-',
        '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', str(quality), '-pix_fmt', 'yuv420p',
        # a key frame every second makes jumping in the video quick
        '-g', str(round(fps)), '-movflags', '+faststart', '-fflags', '+bitexact', '-flags:v', '+bitexact',
        str(path),
    ]
    process = subprocess.Popen(command, stdin=subprocess.PIPE)
    for frame in frames:
        process.stdin.write(frame.tobytes())
    process.stdin.close()
    assert process.wait() == 0, 'ffmpeg failed'


def scaled(frames: list[np.ndarray], width: int) -> list[np.ndarray]:
    """The frames at the width they are served at; both sides even, as the video format needs."""
    h, w = frames[0].shape[:2]
    width = min(width, w) // 2 * 2
    height = round(h * width / w / 2) * 2
    return [cv2.resize(f, (width, height), interpolation=cv2.INTER_AREA) for f in frames]


def dump(data, path: Path):
    path.write_bytes(json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode())


def make_clip(clip: dict, config: dict) -> None:
    print(clip['name'])
    frames, fps = read_frames(download(clip, config['input_dir']), clip.get('start', 0), clip.get('end'))
    if 'still_part' in clip:
        frames = steady(frames, clip['still_part'])
    height, width = frames[0].shape[:2]
    classes = [c for i in clip['groups'] for c in config['groups'][i]['classes']]
    tracks = {}
    for confidence in config['confidences']:
        tracks[str(confidence)] = track(frames, config, classes, confidence)
        print(f'  confidence {confidence}: {len(tracks[str(confidence)])} tracks')
    out = config['output_dir']
    out.mkdir(parents=True, exist_ok=True)
    dump({'width': width, 'height': height, 'fps': round(fps, 5), 'frames': len(frames), 'tracks': tracks},
         out / f'{clip["name"]}.json')
    if clip.get('blur_heads'):
        frames = blur_heads(frames, find_heads(frames, config), config['head_reach'])
    served = scaled(frames, config['video_width'])
    write_video(served, fps, out / f'{clip["name"]}.mp4', config['video_quality'])
    cv2.imwrite(str(out / f'{clip["name"]}.webp'), served[0], [cv2.IMWRITE_WEBP_QUALITY, 75])
    for suffix in ('mp4', 'webp', 'json'):
        print(f'  {clip["name"]}.{suffix}: {(out / f"{clip["name"]}.{suffix}").stat().st_size / 1024:.0f} KB')


def main():
    sys.stdout.reconfigure(line_buffering=True)
    config = load_config()
    names = [clip['name'] for clip in config['clips']]
    chosen = sys.argv[1:] or names
    unknown = set(chosen) - {*names, 'index'}
    assert not unknown, f'no such clip: {", ".join(sorted(unknown))}'
    for clip in config['clips']:
        if clip['name'] in chosen:
            make_clip(clip, config)
    shown = ('name', 'label', 'about', 'groups', 'line', 'author', 'source', 'licence', 'licence_url', 'changes')
    dump(
        {
            'groups': [{'one': g['one'], 'many': g['many']} for g in config['groups']],
            'confidences': config['confidences'],
            'line_distance': config['line_distance'],
            'clips': [{key: clip[key] for key in shown if key in clip} for clip in config['clips']],
        },
        config['output_dir'] / 'index.json',
    )


if __name__ == '__main__':
    main()

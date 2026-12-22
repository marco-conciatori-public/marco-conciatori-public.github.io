"""Export the data for the tree species demo on the site (src/components/TreeSpeciesDemo.astro).

For each plot and model it runs the tree_classification model over the whole plot photo, patch by
patch, and over the labelled trees, then writes into `output_dir`:

- plot-N.webp: the plot photo, cropped to the area the patches cover and scaled down;
- plot-N.json: per model, the species probabilities of each 1 m map cell and the prediction for
  each labelled tree, plus where the labelled trees are and their true species;
- index.json: species, models (with their accuracy on the labelled trees) and plots.

Settings are in config.toml next to this file; run it with no arguments.

The models were trained on images loaded with OpenCV, so in BGR order: the patches are fed to them
in BGR too. In RGB their accuracy collapses.
"""

import base64
import json
import tomllib
from pathlib import Path

import numpy as np
import tifffile
import torch
from PIL import Image

HERE = Path(__file__).resolve().parent


def load_config() -> dict:
    with open(HERE / 'config.toml', 'rb') as file:
        config = tomllib.load(file)
    config['input_dir'] = (HERE / config['input_dir']).resolve()
    config['output_dir'] = (HERE / config['output_dir']).resolve()
    return config


def read_world_file(path: Path) -> tuple[float, float, float]:
    """Pixel size and top-left corner (x, y) from an ESRI world file (.tfw)."""
    values = [float(v) for v in path.read_text().split()]
    return values[0], values[4], values[5]


def read_rgb(path: Path) -> np.ndarray:
    """The image as uint8 RGB. The plot photos are stored as uint16 with values 0-256."""
    img = tifffile.imread(path)[..., :3]
    return np.clip(img, 0, 255).astype(np.uint8)


def read_plot(path: Path) -> tuple[np.ndarray, np.ndarray]:
    """The plot photo as uint8 RGB, and the mask of its data pixels.

    The plots are tilted squares in a rectangular image; the pixels outside them are 256 in
    every channel, alpha included (white once clipped to 255).
    """
    img = tifffile.imread(path)
    data = img[..., 3] != 256
    return np.clip(img[..., :3], 0, 255).astype(np.uint8), data


def to_model_input(rgb: np.ndarray, device: torch.device) -> torch.Tensor:
    """HWC uint8 RGB -> CHW uint8 BGR, the channel order of cv2.imread(...) in training."""
    bgr = np.ascontiguousarray(rgb[..., ::-1])
    return torch.from_numpy(bgr).to(device).permute(2, 0, 1)


def load_model(input_dir: Path, prefix: str, device: torch.device):
    matches = sorted((input_dir / 'models').glob(f'{prefix}*.pt'))
    assert len(matches) == 1, f'expected one model file for {prefix}, found {matches}'
    # Saved by tree_classification as a pickled (model, [to_tensor, preprocess]) tuple.
    model, transforms = torch.load(matches[0], map_location=device, weights_only=False)
    model.eval()
    meta = json.loads(matches[0].with_name(matches[0].stem + '-meta_data.json').read_text())
    return model, transforms[1], meta


@torch.inference_mode()
def classify(model, preprocess, patches: torch.Tensor, batch_size: int) -> np.ndarray:
    """Softmax probabilities, shape (N, classes), for N uint8 patches of shape (N, 3, h, w)."""
    out = []
    for start in range(0, len(patches), batch_size):
        # to_tensor() in training scaled to [0, 1]; then the torchvision preprocessing of the model.
        batch = preprocess(patches[start : start + batch_size].float().div(255))
        out.append(torch.softmax(model(batch), dim=1).cpu())
    return torch.cat(out).numpy()


def cell_probabilities(window_probs: np.ndarray, window_ok: np.ndarray, cell_ok: np.ndarray) -> np.ndarray:
    """Average the (ny, nx, C) window probabilities into (ny + 1, nx + 1, C) cells.

    With a stride of half a patch, window (wy, wx) covers cells wy..wy+1 and wx..wx+1, so each cell
    averages the up to four windows that cover it, those with enough data (`window_ok`). A cell
    without enough data itself (`cell_ok`), or with no such window, gets all zeros: no data.
    """
    ny, nx, c = window_probs.shape
    total = np.zeros((ny + 1, nx + 1, c))
    count = np.zeros((ny + 1, nx + 1, 1))
    weights = window_ok[..., None].astype(float)
    for dy in (0, 1):
        for dx in (0, 1):
            total[dy : dy + ny, dx : dx + nx] += window_probs * weights
            count[dy : dy + ny, dx : dx + nx] += weights
    cells = np.divide(total, count, out=np.zeros_like(total), where=count > 0)
    cells[~cell_ok] = 0
    return cells


def data_share(data: np.ndarray, size: int, stride: int, ny: int, nx: int) -> tuple[np.ndarray, np.ndarray]:
    """Share of data pixels in each (ny, nx) window and each (ny + 1, nx + 1) cell."""
    mask = torch.from_numpy(data).float()
    windows = mask.unfold(0, size, stride).unfold(1, size, stride).mean(dim=(2, 3)).numpy()[:ny, :nx]
    padded = torch.zeros(((ny + 1) * stride, (nx + 1) * stride))
    h, w = min(data.shape[0], padded.shape[0]), min(data.shape[1], padded.shape[1])
    padded[:h, :w] = mask[:h, :w]
    cells = padded.unfold(0, stride, stride).unfold(1, stride, stride).mean(dim=(2, 3)).numpy()
    return windows, cells


def to_base64(values: np.ndarray) -> str:
    """Probabilities in [0, 1] as one byte each (0-255), base64."""
    data = np.clip(np.rint(values * 255), 0, 255).astype(np.uint8)
    return base64.b64encode(data.tobytes()).decode('ascii')


def species_index(meta: dict) -> dict[str, int]:
    """Folder name of the labelled trees (e.g. 'Buna') -> class index of the model."""
    return {info['japanese_romaji'].lower(): int(k) for k, info in meta['class_information'].items()}


def labelled_trees(input_dir: Path, plot: int, plot_world, classes: dict[str, int]):
    """Each labelled tree as (centre x, centre y in plot pixels, true class, RGB patch)."""
    plot_px, plot_x0, plot_y0 = plot_world
    trees = []
    for path in sorted((input_dir / 'biodiversity_test' / f'plot_{plot}').glob('*/*.tif')):
        world_file = path.with_suffix('.tfw')
        if not world_file.exists():
            # e.g. plot_2/Fir/fir_213(1).tif, a duplicate of fir_213.tif from a second download.
            print(f'skipped (no world file): {path}', flush=True)
            continue
        px, x0, y0 = read_world_file(world_file)
        assert abs(px - plot_px) < 1e-6, f'{path}: pixel size {px} differs from the plot ({plot_px})'
        patch = read_rgb(path)
        col = (x0 - plot_x0) / plot_px + patch.shape[1] / 2
        row = (plot_y0 - y0) / plot_px + patch.shape[0] / 2
        trees.append((col, row, classes[path.parent.name.lower()], patch))
    return trees


def main() -> None:
    config = load_config()
    input_dir, output_dir = config['input_dir'], config['output_dir']
    output_dir.mkdir(parents=True, exist_ok=True)
    device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    size, stride = config['patch_size_px'], config['stride_px']
    print(f'device: {device}')

    models = []
    for entry in config['models']:
        model, preprocess, meta = load_model(input_dir, entry['prefix'], device)
        models.append({**entry, 'model': model, 'preprocess': preprocess, 'meta': meta})
    class_info = models[0]['meta']['class_information']
    for m in models:
        assert m['meta']['class_information'] == class_info, f'{m["prefix"]}: different classes'
    classes = species_index(models[0]['meta'])

    correct = {m['prefix']: 0 for m in models}
    total_trees = 0
    plots_index = []
    for plot in config['plots']:
        plot_path = input_dir / 'whole_plots' / f'Plot_{plot}.TIF'
        world = read_world_file(plot_path.with_suffix('.tfw'))
        rgb, data_mask = read_plot(plot_path)
        height, width = rgb.shape[:2]
        nx = (width - size) // stride + 1
        ny = (height - size) // stride + 1
        cols, rows = nx + 1, ny + 1
        # The area the cells cover, the last pixel row/column aside.
        cover_w, cover_h = min(width, cols * stride), min(height, rows * stride)

        window_share, cell_share = data_share(data_mask, size, stride, ny, nx)
        window_ok = window_share >= config['min_data_patch']
        cell_ok = cell_share >= config['min_data_cell']

        img = to_model_input(rgb, device)
        windows = img.unfold(1, size, stride).unfold(2, size, stride)  # 3, ny, nx, size, size
        windows = windows.permute(1, 2, 0, 3, 4).reshape(ny * nx, 3, size, size)
        windows = windows[torch.from_numpy(window_ok.reshape(-1)).to(device)]

        trees = []
        for t in labelled_trees(input_dir, plot, world, classes):
            # e.g. plot_2/Koshiabura/koshiabura_217, whose coordinates are in plot 1.
            if 0 <= t[0] < cover_w and 0 <= t[1] < cover_h and data_mask[int(t[1]), int(t[0])]:
                trees.append(t)
            else:
                print(f'plot {plot}: skipped a labelled tree outside the plot, at pixel {t[0]:.0f}, {t[1]:.0f}', flush=True)
        tree_inputs = [to_model_input(t[3], device) for t in trees]

        plot_models = {}
        for m in models:
            probs = np.zeros((ny * nx, len(classes)))
            probs[window_ok.reshape(-1)] = classify(m['model'], m['preprocess'], windows, config['batch_size'])
            cells = cell_probabilities(probs.reshape(ny, nx, -1), window_ok, cell_ok)
            tree_probs = np.stack([classify(m['model'], m['preprocess'], x.unsqueeze(0), 1)[0] for x in tree_inputs])
            hits = int((tree_probs.argmax(1) == np.array([t[2] for t in trees])).sum())
            correct[m['prefix']] += hits
            plot_models[m['prefix']] = {'cells': to_base64(cells), 'trees': to_base64(tree_probs)}
            print(f'plot {plot}: {m["prefix"]}: {hits}/{len(trees)} labelled trees right')
        total_trees += len(trees)

        scale = config['image_width_px'] / cover_w
        alpha = np.where(data_mask, 255, 0).astype(np.uint8)[..., None]  # no-data: transparent
        image = Image.fromarray(np.concatenate([rgb, alpha], axis=2)[:cover_h, :cover_w])
        image = image.resize((config['image_width_px'], round(cover_h * scale)), Image.Resampling.LANCZOS)
        image_name = f'plot-{plot}.webp'
        image.save(output_dir / image_name, quality=config['image_quality'], method=6)

        cell_m = stride * world[0]
        data = {
            'plot': plot,
            'image': image_name,
            'cols': cols,
            'rows': rows,
            # The last row/column of cells can be cut by the edge of the photo.
            'widthCells': cover_w / stride,
            'heightCells': cover_h / stride,
            'cellMetres': round(cell_m, 4),
            # x, y (in cells, from the top left) and true class of each labelled tree.
            'trees': [[round(t[0] / stride, 2), round(t[1] / stride, 2), t[2]] for t in trees],
            'models': plot_models,
        }
        (output_dir / f'plot-{plot}.json').write_text(json.dumps(data, separators=(',', ':')), encoding='utf-8', newline='\n')
        plots_index.append({
            'plot': plot,
            'widthMetres': round(cover_w * world[0], 1),
            'heightMetres': round(cover_h * world[0], 1),
            'areaSquareMetres': round(float(data_mask.sum()) * world[0] ** 2),
            'trees': len(trees),
        })
        altitude = config.get('plot_altitudes_m', {}).get(str(plot))
        if altitude:
            plots_index[-1]['altitudeMetres'] = altitude

    index = {
        'species': [
            {
                'name': info['english'],
                'latin': info['latin'],
                'japanese': info['japanese'],
                'romaji': info['japanese_romaji'],
                'type': info['type'],
            }
            for _, info in sorted(class_info.items(), key=lambda item: int(item[0]))
        ],
        'models': [
            {'id': m['prefix'], 'label': m['label'], 'treesRight': correct[m['prefix']], 'trees': total_trees}
            for m in models
        ],
        'plots': plots_index,
    }
    (output_dir / 'index.json').write_text(
        json.dumps(index, indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n'
    )
    for m in models:
        print(f'{m["prefix"]}: {correct[m["prefix"]]}/{total_trees} labelled trees right')


if __name__ == '__main__':
    main()

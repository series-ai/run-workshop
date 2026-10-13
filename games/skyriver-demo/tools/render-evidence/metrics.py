import sys, json, colorsys, math, hashlib
from pathlib import Path
from PIL import Image
import numpy as np

out = {}
try:
 if len(sys.argv) < 2:
  raise ValueError('SKYRIVER_LAB_EMPTY_FRAME_LIST')
 for folder in sys.argv[1:]:
  files = sorted(Path(folder).glob('lap-*s.png'))
  if not files:
   raise ValueError(f'SKYRIVER_LAB_EMPTY_FRAME_LIST: {folder}')
  # Bind the browser window pass to the exact captured PNG and simulation view.
  sidecar = Path(folder) / 'lab-frames.json'
  if not sidecar.is_file():
   raise ValueError(f'SKYRIVER_LAB_WINDOW_PROVENANCE_MISSING: {sidecar}')
  records = json.loads(sidecar.read_text())['frames']
  frames = []
  for p in files:
   digest = hashlib.sha256(p.read_bytes()).hexdigest()
   matches = [record for record in records if Path(record['file']).name == p.name and record['sha256'] == digest]
   if len(matches) != 1:
    raise ValueError(f'SKYRIVER_LAB_FRAME_PROVENANCE_MISMATCH: {p}')
   paired = matches[0]
   provenance = paired.get('provenance', {})
   if not all(key in provenance for key in ['tick', 'alpha', 'camera', 'quaternion', 'url']):
    raise ValueError(f'SKYRIVER_LAB_FRAME_PROVENANCE_MISSING: {p}')
   im = np.asarray(Image.open(p).convert('RGB'), dtype=float) / 255
   height, width = im.shape[:2]
   rgb = im[int(height * .1):int(height * .9), int(width * .1):int(width * .88)].reshape(-1, 3)
   if not len(rgb):
    raise ValueError(f'SKYRIVER_LAB_EMPTY_PIXELS: {p}')
   hi = rgb.max(axis=1); lo = rgb.min(axis=1); sat = (hi - lo) / np.maximum(hi, 1e-9)
   mask = (sat >= .35) & (hi >= .45)
   neon_pixels = int(mask.sum())
   if neon_pixels < max(1, len(rgb) * .009):
    raise ValueError(f'SKYRIVER_LAB_NEON_FLOOR: {p}')
   windows = paired.get('windowPixels')
   samples = paired.get('samples')
   if not isinstance(samples, (int, float)) or not math.isfinite(samples) or samples <= 0 or not isinstance(windows, (int, float)) or not math.isfinite(windows) or windows < max(1, samples * .0001):
    raise ValueError(f'SKYRIVER_LAB_LIT_WINDOW_FLOOR: {p}')
   bins = np.zeros(12)
   for color in rgb[mask]:
    bins[min(11, int(colorsys.rgb_to_hsv(*color)[0] * 12))] += 1
   shares = bins / max(1, bins.sum()); entropy = -sum(x * math.log2(x) for x in shares if x)
   lum = rgb @ np.array([.2126, .7152, .0722])
   p5 = float(np.percentile(lum * 255, 5))
   if p5 > 12:
    raise ValueError(f'SKYRIVER_LAB_BLACK_P5: {p}: {p5}')
   frames.append({'file': str(p), 'sha256': digest, 'provenance': provenance, 'windowPixels': windows, 'neonPixels': neon_pixels, 'neonPct': 100 * mask.mean(), 'hueCounts': bins.tolist(), 'dominantPct': 100 * max(shares), 'entropyBits': entropy, 'p5': p5, 'p50': float(np.percentile(lum * 255, 50)), 'p95': float(np.percentile(lum * 255, 95)), 'blackPct': 100 * float((lum * 255 <= 12).mean())})
  out[folder] = frames
 print(json.dumps(out, indent=2))
except (ValueError, KeyError, TypeError, OSError) as error:
 print(str(error), file=sys.stderr)
 sys.exit(1)

"""Assemble the labeled 2D inventory icons contact sheet JPG from rendered transparent 256px PNGs."""

import argparse
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stage', type=Path, required=True)
    parser.add_argument('--meta', type=Path, required=True)
    args = parser.parse_args()

    icons_dir = args.stage / 'run-cubix-apocalypse' / 'icons'
    previews_dir = icons_dir / 'Previews'
    previews_dir.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((args.meta / 'apocalypse-icons.json').read_text(encoding='utf-8'))

    cols = 8
    rows = (len(manifest) + cols - 1) // cols
    cell_w, cell_h = 208, 224
    pad = 16
    header_h = 64
    width = pad + cols * (cell_w + pad)
    height = header_h + pad + rows * (cell_h + pad)

    sheet = Image.new('RGB', (width, height), (24, 27, 30))
    draw = ImageDraw.Draw(sheet)
    try:
        font_title = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 28)
        font_label = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 13)
        font_badge = ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', 11)
    except Exception:
        font_title = font_label = font_badge = ImageFont.load_default()

    draw.text(
        (pad, 18),
        f'RUN Cubix Apocalypse — 2D Survival Inventory Icons ({len(manifest)} Transparent 256px PNGs)',
        fill=(232, 226, 210),
        font=font_title,
    )

    for idx, item in enumerate(manifest):
        r, c = divmod(idx, cols)
        x0 = pad + c * (cell_w + pad)
        y0 = header_h + pad + r * (cell_h + pad)
        draw.rounded_rectangle(
            [x0, y0, x0 + cell_w, y0 + cell_h],
            radius=12,
            fill=(38, 43, 48),
            outline=(72, 80, 86),
            width=2,
        )
        icon = Image.open(icons_dir / item['file']).convert('RGBA').resize((176, 176), Image.Resampling.LANCZOS)
        sheet.paste(icon, (x0 + 16, y0 + 8), icon)
        badge_col = (194, 142, 62) if item['kind'] == 'held' else (96, 146, 118)
        draw.rounded_rectangle([x0 + 8, y0 + 8, x0 + 50, y0 + 25], radius=4, fill=badge_col)
        draw.text((x0 + 14, y0 + 10), item['kind'].upper(), fill=(18, 20, 22), font=font_badge)
        label = item['label']
        bbox = draw.textbbox((0, 0), label, font=font_label)
        tw = bbox[2] - bbox[0]
        draw.text((x0 + (cell_w - tw) // 2, y0 + 194), label, fill=(224, 219, 206), font=font_label)

    out_jpg = previews_dir / 'Icons contact sheet.jpg'
    sheet.save(out_jpg, quality=92)
    print(f'[build-apocalypse-icons-sheet] Wrote {out_jpg} ({width}x{height})')


if __name__ == '__main__':
    main()

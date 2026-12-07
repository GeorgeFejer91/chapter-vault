from PIL import Image, ImageDraw

for size in (192, 512):
    im = Image.new("RGB", (size, size), "#22251f")
    draw = ImageDraw.Draw(im)
    def coords(*values):
        return tuple(round(value * size) for value in values)
    draw.rounded_rectangle(coords(.24, .24, .76, .76), radius=round(.11 * size), fill="#efc178")
    for x, top, bottom in ((.36, .44, .56), (.43, .36, .64), (.50, .40, .60), (.57, .33, .67), (.64, .44, .56)):
        draw.rounded_rectangle(coords(x - .018, top, x + .018, bottom), radius=round(.013 * size), fill="#23271e")
    im.save(f"site/icon-{size}.png")

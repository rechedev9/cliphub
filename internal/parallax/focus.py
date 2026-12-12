import json
import sys
from functools import lru_cache

import cv2 as cv
import numpy as np
import onnxruntime as rt
from PIL import Image, ImageDraw, ImageFont

cv.setNumThreads(2)
W, H = 1080, 1920
small = (270, 480)


def smooth(a, b, t):
    f = np.clip((t - a) / (b - a), 0, 1)
    return f * f * (3 - 2 * f)


def blur(a, r):
    return cv.GaussianBlur(a, (0, 0), r)


def size(a, d=small):
    return cv.resize(a, d)


def mix(a, b, x):
    return a + (b - a) * x[:, :, None]


@lru_cache(None)
def pupil(r):
    y, x = np.mgrid[-r : r + 1, -r : r + 1]
    k = np.clip(r + 0.4 - np.hypot(x * 1.16, y), 0, 1)
    return np.float32(k / k.sum())


def disk(a, r):
    return cv.filter2D(a, -1, pupil(r))


Y, X = np.mgrid[:480, :270].astype("f")
center = smooth(4.5, 2.4, np.hypot(X - 134.5, Y - 239.5))


def protect(t, plan):
    m = center.copy()
    m = np.maximum(
        m, smooth(123, 108, Y) * smooth(64, 53, abs(X - 135)) * smooth(49, 62, Y)
    )
    if plan["Top"]:
        m = np.maximum(m, smooth(155, 132, Y))
    if plan["Bottom"]:
        m = np.maximum(m, smooth(285, 305, Y))
    if plan["Kills"] and t >= plan["Kills"][-1]:
        m = np.maximum(m, smooth(125, 99, X) * smooth(34, 22, abs(Y - 348)))
    return m


def depthframe(z):
    v = np.float32(z)
    a, b = np.percentile(v[::4, ::4], [1, 99])
    return size(np.clip((v - a) / max(0.001, b - a), 0, 1))


def stabilize(raw, previous, gray, prevgray):
    flow = cv.calcOpticalFlowFarneback(gray, prevgray, None, 0.5, 3, 13, 2, 5, 1.1, 0)
    mx = X + flow[:, :, 0]
    my = Y + flow[:, :, 1]
    old = cv.remap(previous, mx, my, cv.INTER_LINEAR)
    diff = cv.absdiff(gray, cv.remap(prevgray, mx, my, cv.INTER_LINEAR))
    confidence = (
        0.68 * smooth(0.115, 0.015, np.abs(raw - old)) * smooth(42, 5, np.float32(diff))
    )
    return raw + (old - raw) * confidence, flow


def lens(frame, z, t, plan, focalplane, aperture):
    src = cv.resize(frame, small, interpolation=cv.INTER_AREA).astype("f")
    c = z - focalplane
    band = 0.054
    radius = np.minimum(11, np.maximum(0, abs(c) - band) * aperture * 0.25)
    weight = smooth(0.12, 1.6, radius)
    light = src * src
    far = smooth(0.04, -0.055, c)
    near = smooth(0.03, 0.24, c)
    base = disk(light, 2)

    def layer(alpha, r):
        den = disk(alpha, r)
        rgb = disk(light * alpha[:, :, None], r) / np.maximum(0.001, den[:, :, None])
        return rgb, den

    distant, _ = layer(far, 8)
    front, cov = layer(near, 9)
    big = mix(distant, front, smooth(-0.04, 0.04, c))
    wide = smooth(1.35, 8, radius)
    out = mix(base, big, wide)
    spread = np.minimum(0.97, 2 * cov) * smooth(0.005, 0.45, cov) * smooth(1, 0.6, near)
    spread *= smooth(0.2, 0.52, 1 - focalplane) * min(1, aperture / 40)
    out = mix(out, front, spread)
    alpha = np.maximum(weight, spread)
    alpha *= 1 - protect(t, plan)
    black = (src.max(axis=2) < 32) & (abs(Y - 240) > 192)
    alpha *= 1 - blur(black.astype("f"), 1)
    out = cv.sqrt(np.maximum(out, 0))
    a = size(np.float32(alpha), (W, H))
    return cv.blendLinear(
        frame, size(np.clip(out, 0, 255).astype("uint8"), (W, H)), 1 - a, a
    )


def textmask(txt, w, h):
    face = ImageFont.truetype(plan["Font"], max(45, min(350, 3400 // max(1, len(txt)))))
    left, top, right, bottom = face.getbbox(txt)
    if right <= left or bottom <= top:
        return np.zeros((h, w), "uint8")
    img = Image.new("L", (right - left, bottom - top))
    ImageDraw.Draw(img).text((-left, -top), txt, font=face, fill=255)
    return cv.resize(np.asarray(img), (w, h), interpolation=cv.INTER_AREA)


@lru_cache(None)
def metal(txt, w, h):
    rng = np.random.default_rng(411)
    m = np.pad(textmask(txt, w, h), 10)
    r, c = m.shape
    y, _ = np.mgrid[:r, :c].astype("f")
    tex = rng.normal(size=m.shape).astype("f")
    noise = tex * 6 + blur(tex, 2) * 21 + blur(tex, 11) * 160
    d = cv.distanceTransform((m > 90).astype("uint8"), cv.DIST_L2, 5)
    ny, nx = np.gradient(blur(np.minimum(5, d), 1.2))
    edge = np.clip(ny * 0.84 + nx * 0.65, -1, 1)
    if txt != "1V1":
        rgb = np.float32([36, 66, 253]) + (y / r)[:, :, None] * np.float32(
            [-20, -57, -73]
        )
    else:
        rgb = np.float32([205, 238, 254]) + (y / r)[:, :, None] * np.float32(
            [-89, -83, -70]
        )
    face = rgb + (edge * 133 + noise)[:, :, None]
    return np.dstack((np.clip(face, 0, 255).astype("uint8"), m))


def extrude(src, quad, offset, shape, steps):
    h, w = src.shape[:2]
    p = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    q = np.float32(quad)
    back = (q - q.mean(0)) * 0.935 + q.mean(0) + offset
    dst = np.zeros((shape[1], shape[0], 4), "uint8")
    for j in range(steps, 0, -1):
        m = cv.getPerspectiveTransform(p, np.float32(q + (back - q) * j / steps))
        a = cv.warpPerspective(src[:, :, 3], m, shape)
        color = (15 + 14 * j / steps, 19 + 19 * j / steps, 52 + 23 * j / steps, 255)
        dst[a > 84] = color
    a = cv.warpPerspective(src, cv.getPerspectiveTransform(p, q), shape)
    dst[a[:, :, 3] > 110] = a[a[:, :, 3] > 110]
    return dst


def overlay(frame, img, x, y, opacity):
    h, w = img.shape[:2]
    x, y = int(x), int(y)
    a, b = max(0, x), max(0, y)
    c, e = min(W, x + w), min(H, y + h)
    if a >= c or b >= e:
        return
    mat = img[b - y : e - y, a - x : c - x]
    s = mat[:, :, 3].astype("f") * (1 / 255)
    if np.ndim(opacity):
        s *= opacity[b:e, a:c]
    else:
        s *= opacity
    dst = frame[b:e, a:c]
    dst[:] = cv.blendLinear(dst, mat[:, :, :3], 1 - s, s)


@lru_cache(None)
def duel():
    return extrude(
        metal("1V1", 540, 320),
        [(15, 8), (552, 56), (551, 359), (15, 340)],
        (34, -4),
        (610, 382),
        36,
    )


def title(frame, z, t):
    name = plan["Player"][:28]
    if not name:
        return
    active = float(smooth(-0.46, -0.08, t) * (1 - smooth(0.62, 0.95, t)))
    if active == 0:
        return
    h = int(np.clip(1500 / max(4, len(name)), 145, 384))
    k = (t - 0.45) * min(plan["Power"], 1.2)
    w = 895 + 102 * k
    x = (W - w) * 0.5 - 65 * k
    y = 300 - h * 0.5
    tilt = 51 - 60 * k
    quad = [
        (x, y - tilt),
        (x + w, y + tilt * 0.52),
        (x + w, y + h - tilt * 0.35),
        (x, y + h + tilt * 0.36),
    ]
    sign = extrude(metal(name, 900, h), quad, (51 - 135 * k, -30), (W, 640), 26)
    matte = 1 - smooth(0.21, 0.5, z) * smooth(63, 124, abs(X - 135))
    vis = size(np.float32(blur(matte, 1) * active), (W, H))
    frame[:] = cv.convertScaleAbs(frame, alpha=1 - 0.31 * active)
    overlay(frame, sign, 0, 464, vis)
    if plan["Venue"]:
        label = " ".join(plan["Venue"][:20])
        w = min(710, 25 * len(label))
        sub = textmask(label, w, 36)
        overlay(
            frame,
            np.dstack([sub * 0.84, sub * 0.95, sub, sub]).astype("uint8"),
            (W - w) // 2,
            839 + h // 2,
            active,
        )
    rng = np.random.default_rng(128)
    particles = np.zeros_like(z)
    for xx, yy, d in rng.random((78, 3)):
        dx = int(xx * 316 - 48 * t * d)
        dy = int(yy * 520 - 37 * t)
        cv.circle(particles, (dx, dy), int(d**6 * 4 + 0.6), float(38 + 75 * d), -1)
    glow = blur(particles, 1.15) * active
    frame[:] = cv.add(
        frame, size(np.uint8(glow[:, :, None] * np.float32([0.32, 0.68, 1])), (W, H))
    )


def clutch(frame, z, flow, t, offset):
    age = t - plan["Clutch"]
    if not plan["Clutch"] or not 0 <= age < 0.85:
        return
    if flow is not None:
        far = (z < 0.18) & (Y > 102) & (Y < 226)
        if far.sum() > 500:
            movement = np.median(flow[far], axis=0)
            offset -= np.clip(movement, -9, 9) * 4
    x, y = np.int32([187, 440] + np.clip(offset, [-190, -92], [205, 35]))
    a = smooth(0, 0.1, age) * smooth(0.82, 0.59, age)
    mask = blur(smooth(0.28, 0.14, z), 0.9) * a
    shadow = np.zeros_like(z)
    stamp = size(np.float32(duel()[:, :, 3]) / 255, (152, 95))
    ox, oy = x // 4 + 8, y // 4 + 7
    shadow[oy : oy + 95, ox : min(270, ox + 152)] = stamp[:, : min(152, 270 - ox)]
    shade = size(np.float32(blur(shadow, 3) * mask * 0.42), (W, H))
    frame[:] = cv.blendLinear(frame, np.zeros_like(frame), 1 - shade, shade)
    overlay(frame, duel(), x, y, size(np.float32(mask), (W, H)))


def session():
    h, w = 518, 294
    so = rt.SessionOptions()
    for dim, n in zip(("batch_size", "height", "width"), (1, h, w)):
        so.add_free_dimension_override_by_name(dim, n)
    so.enable_mem_pattern = False
    so.intra_op_num_threads = 6
    rt.disable_telemetry_events()
    providers = [
        p
        for p in ["DmlExecutionProvider", "CPUExecutionProvider"]
        if p in rt.get_available_providers()
    ]
    return rt.InferenceSession("model.onnx", so, providers=providers)


def estimate(s, frame):
    rgb = cv.resize(frame, (294, 518), interpolation=cv.INTER_AREA)[:, :, ::-1]
    x = (rgb.astype("f") / 255 - np.float32([0.485, 0.456, 0.406])) / np.float32(
        [0.229, 0.224, 0.225]
    )
    depth = s.run(
        None, {"pixel_values": np.ascontiguousarray(x.transpose(2, 0, 1)[None])}
    )[0][0]
    return depthframe(depth)


def render(src):
    cap = cv.VideoCapture(src, cv.CAP_FFMPEG)
    fps = cap.get(cv.CAP_PROP_FPS)
    frames = int(cap.get(cv.CAP_PROP_FRAME_COUNT))
    if not cap.isOpened() or fps <= 0 or frames <= 0:
        raise ValueError("No se pudo leer el montaje")
    s = session()
    cuts = {round(t * fps) for t in plan["Cuts"] or []}
    previous = oldgray = None
    focus = 0.1
    offset = np.zeros(2, dtype="f")
    for i in range(frames):
        ok, fr = cap.read()
        if not ok or fr.shape != (H, W, 3):
            raise ValueError(f"Fotograma vertical incorrecto {i}")
        t = i / fps
        if i < plan["Cover"] or t < plan["Start"] or t >= frames / fps - plan["End"]:
            sys.stdout.buffer.write(fr)
            continue
        gray = cv.cvtColor(size(fr), cv.COLOR_BGR2GRAY)
        z = estimate(s, fr)
        flow = None
        reset = previous is None or i in cuts or cv.absdiff(gray, oldgray).mean() > 46
        if not reset:
            z, flow = stabilize(z, previous, gray, oldgray)
        previous, oldgray = z, gray
        target = float(np.clip(np.percentile(z[212:268, 99:171], 30), 0.055, 0.33))
        focus = target if reset else focus + 0.16 * (target - focus)
        rack = 0
        for j, hit in enumerate(plan["Kills"] or []):
            if j and hit - plan["Kills"][j - 1] < 1.45:
                continue
            lead = hit - t
            if 0.26 < lead < 1.22:
                rack = float(smooth(1.22, 0.93, lead) * smooth(0.26, 0.72, lead))
                break
        opening = plan["Opening"]
        phase = t / opening if opening and t < opening else None
        if plan["Closing"] and t >= plan["Closing"]:
            phase = t - frames / fps
        aperture = 48 * plan["Power"]
        near = focus + (0.52 - focus) * rack
        if phase is not None:
            near = focus + (0.47 - focus) * float(1 - smooth(0.5, 0.91, phase))
        if plan["Clutch"] and 0 <= t - plan["Clutch"] < 0.85:
            near = focus
        fr = lens(fr, z, t, plan, near, aperture)
        if phase is not None:
            title(fr, z, phase)
        else:
            clutch(fr, z, flow, t, offset)
        sys.stdout.buffer.write(fr)
    cap.release()


with open(sys.argv[2], encoding="utf8") as config:
    plan = json.load(config)
render(sys.argv[1])

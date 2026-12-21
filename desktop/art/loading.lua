-- Fragor Studio boot animation: 64x64 pixel art, 48 frames at 24 fps, one seamless loop.
-- Aseprite.exe -b --script-param out=<folder> --script loading.lua (Steam build: Start-Process -Wait) writes
-- loading.aseprite and loading-sheet.png, which loading.html inlines as a base64 data URL.
local p = app.params
local out = p.out or "."
local S, N = 64, 48
local rgba = app.pixelColor.rgba

local function hex(h)
  return rgba(tonumber(h:sub(1, 2), 16), tonumber(h:sub(3, 4), 16), tonumber(h:sub(5, 6), 16), 255)
end
local PAPER, SIGNAL = hex("f2efe8"), hex("ff5a1f")

local K = S / 120
local function art(x, y) return { (x + 5) * K, (y + 10) * K } end
local function lean(x, y) return x + (50 - y) * 0.2 end
local function shape(points)
  local out = {}
  for i, q in ipairs(points) do out[i] = art(lean(q[1], q[2]), q[2]) end
  return out
end
local function bar(x1, x2, y1, y2) return shape { { x1, y1 }, { x2, y1 }, { x2, y2 }, { x1, y2 } } end

local STEM = shape { { 14, 8 }, { 58, 8 }, { 58, 31 }, { 38, 31 }, { 38, 42 }, { 50, 42 }, { 50, 64 }, { 38, 64 }, { 38, 92 }, { 14, 92 } }
local SHOTS = {
  { shape = bar(63, 75, 8, 31), reach = 1 }, { shape = bar(80, 87, 8, 31), reach = 2 }, { shape = bar(92, 96, 8, 31), reach = 4 },
  { shape = bar(55, 64, 42, 64), reach = 1 }, { shape = bar(69, 74, 42, 64), reach = 2 },
}

local function inside(poly, x, y)
  local hit, j = false, #poly
  for i = 1, #poly do
    local a, b = poly[i], poly[j]
    if (a[2] > y) ~= (b[2] > y) and x < (b[1] - a[1]) * (y - a[2]) / (b[2] - a[2]) + a[1] then hit = not hit end
    j = i
  end
  return hit
end

local SS = 4
local function coverage(x, y, test)
  local hits = 0
  for sy = 0, SS - 1 do
    for sx = 0, SS - 1 do
      if test(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS) then hits = hits + 1 end
    end
  end
  return hits / (SS * SS)
end

local stem = {}
for y = 0, S - 1 do
  for x = 0, S - 1 do
    if coverage(x, y, function(px, py) return inside(STEM, px, py) end) >= 0.5 then stem[y * S + x] = true end
  end
end

local spr = Sprite(S, S, ColorMode.RGB)
spr.filename = out .. "/loading.aseprite"
local layer = spr.layers[1]
layer.name = "boot"
for f = 2, N do spr:newEmptyFrame() end

for f = 0, N - 1 do
  local push = (1 - math.cos(f / N * 2 * math.pi)) / 2
  local function fired(px, py)
    for _, shot in ipairs(SHOTS) do
      if inside(shot.shape, px - math.floor(shot.reach * push + 0.5), py) then return true end
    end
    return false
  end
  local img = Image(S, S, ColorMode.RGB)
  for y = 0, S - 1 do
    for x = 0, S - 1 do
      if stem[y * S + x] then
        img:drawPixel(x, y, PAPER)
      elseif coverage(x, y, fired) >= 0.5 then
        img:drawPixel(x, y, SIGNAL)
      end
    end
  end
  spr:newCel(layer, f + 1, img, Point(0, 0))
  spr.frames[f + 1].duration = 1 / 24
end

spr:saveAs(out .. "/loading.aseprite")
app.command.ExportSpriteSheet {
  ui = false, askOverwrite = false, type = SpriteSheetType.HORIZONTAL,
  textureFilename = out .. "/loading-sheet.png", dataFilename = "",
}
if p.preview == "1" then
  spr:resize(S * 4, S * 4)
  app.command.ExportSpriteSheet {
    ui = false, askOverwrite = false, type = SpriteSheetType.ROWS, columns = 8,
    textureFilename = out .. "/loading-preview.png", dataFilename = "",
  }
  spr:saveCopyAs(out .. "/loading-preview.gif")
end

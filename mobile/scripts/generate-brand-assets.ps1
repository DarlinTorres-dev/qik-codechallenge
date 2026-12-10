<#
  Generates the app icon, the Android adaptive icon, the splash image, the in-app logo and the
  favicon from ONE vector replica of the Qik logo.

  The replica was measured from the supplied artwork (a 447 x 447 JPEG, too small to scale up): a ring
  split into three blues, a white slit before the tail, and a dark tail that continues the cut.
  Everything is drawn from the numbers below, so the PNGs are sharp at any size.

  Windows only (System.Drawing); no extra packages. Run it from the mobile folder:

      powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate-brand-assets.ps1

  `-Calibration <path>` draws the logo at the artwork's own scale (447 x 447) instead, to compare
  the replica with the original pixel by pixel.
#>
param([string]$Calibration = '')

Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = 'Stop'

# --- The logo, in the pixel coordinates of the original artwork -------------------------------------
$cx = 220.5; $cy = 223.0           # centre of the ring
$outerR = 126.5; $innerR = 67.5    # outer and inner radius of the ring
$bboxCx = 220.5; $bboxCy = 223.0   # centre of the logo's bounding box (x 94..347, y 96..350)

$blue  = [System.Drawing.ColorTranslator]::FromHtml('#0082CD')   # top-left: 62 -> 180 degrees
$light = [System.Drawing.ColorTranslator]::FromHtml('#4DBAFF')   # bottom-left: 180 degrees -> the slit
$dark  = [System.Drawing.ColorTranslator]::FromHtml('#003B73')   # right side and tail: -61 -> 62 degrees
$white = [System.Drawing.Color]::White

$cutDeg   = -61.0   # the radial cut the dark part starts at, and the direction of the tail
$slit     = 22.9    # horizontal width of the white slit between the light part and the tail
$tailW    = 57.0    # horizontal width of the tail
$tailEndY = 344.0   # the tail ends in a flat cut at this height
$tailRound = 20.0   # radius of the rounded corner at the tail's lower left

# Android shows an adaptive icon through a mask whose visible area is a circle of 66 % of the canvas
# (radius 338 of 1024), and Android 12 does the same to the splash icon. The tail corner is the point
# farthest from the logo's centre (about 177 px), so 1.85 keeps it inside: 177 * 1.85 = 327.
$safeScale = 1.85

$assets = Join-Path $PSScriptRoot '..\assets'
if (-not (Test-Path $assets)) { throw "assets folder not found: $assets" }
$assets = (Resolve-Path $assets).Path

function Pt([double]$deg, [double]$radius) {
  $a = $deg * [math]::PI / 180.0
  return New-Object System.Drawing.PointF ([single]($cx + $radius * [math]::Cos($a))), ([single]($cy - $radius * [math]::Sin($a)))
}

function Fill-Poly($g, [System.Drawing.Color]$color, $points) {
  $brush = New-Object System.Drawing.SolidBrush $color
  $g.FillPolygon($brush, [System.Drawing.PointF[]]$points)
  $brush.Dispose()
}

# Draws the logo into $g, whose current transform maps the artwork's coordinates to the canvas.
function Draw-Logo($g, [bool]$mono) {
  $cBlue  = if ($mono) { $white } else { $blue }
  $cLight = if ($mono) { $white } else { $light }
  $cDark  = if ($mono) { $white } else { $dark }
  $far = 400.0

  # The ring: everything is clipped to it (outer circle minus inner circle).
  $ring = New-Object System.Drawing.Drawing2D.GraphicsPath
  $ring.AddEllipse([single]($cx - $outerR), [single]($cy - $outerR), [single](2 * $outerR), [single](2 * $outerR))
  $ring.AddEllipse([single]($cx - $innerR), [single]($cy - $innerR), [single](2 * $innerR), [single](2 * $innerR))
  $g.SetClip($ring)

  $centre = New-Object System.Drawing.PointF ([single]$cx), ([single]$cy)
  # Blue: 62 -> 180 degrees.
  Fill-Poly $g $cBlue @($centre, (Pt 62 $far), (Pt 90 $far), (Pt 135 $far), (Pt 180 $far))
  # Dark: -61 -> 62 degrees.
  Fill-Poly $g $cDark @($centre, (Pt 62 $far), (Pt 30 $far), (Pt 0 $far), (Pt -30 $far), (Pt $cutDeg $far))
  # Light: 180 degrees round to the slit, which runs parallel to the cut.
  $u = Pt $cutDeg 1.0
  $dx = [single]($u.X - $cx); $dy = [single]($u.Y - $cy)          # direction of the cut
  $q0 = New-Object System.Drawing.PointF ([single]($cx - $slit)), ([single]$cy)
  $q1 = New-Object System.Drawing.PointF ([single]($cx - $slit + $far * $dx)), ([single]($cy + $far * $dy))
  Fill-Poly $g $cLight @($centre, (Pt 180 $far), (Pt 225 $far), (Pt 270 $far), $q1, $q0)
  $g.ResetClip()
  $ring.Dispose()

  # The tail: a strip that continues the cut and ends in a flat edge, with its lower-left corner
  # rounded. It starts INSIDE the ring (t0 = 72 is just past the hole), so no step shows where the
  # tail leaves the ring.
  $tEnd = ($tailEndY - $cy) / $dy
  $t0 = 72.0
  $s1 = New-Object System.Drawing.PointF ([single]($cx + $t0 * $dx)), ([single]($cy + $t0 * $dy))
  $s2 = New-Object System.Drawing.PointF ([single]($s1.X + $tailW)), $s1.Y
  $e1x = $cx + $tEnd * $dx
  $e2 = New-Object System.Drawing.PointF ([single]($e1x + $tailW)), ([single]$tailEndY)
  # The corner between the cut (direction dx, dy) and the flat edge is about 119 degrees.
  $cornerDeg = 180.0 - [math]::Abs($cutDeg) + 0.0
  $trim = $tailRound / [math]::Tan(($cornerDeg / 2.0) * [math]::PI / 180.0)
  $pOut = New-Object System.Drawing.PointF ([single]($e1x + $trim)), ([single]$tailEndY)
  $pIn  = New-Object System.Drawing.PointF ([single]($e1x - $trim * $dx)), ([single]($tailEndY - $trim * $dy))
  $arcCx = $pOut.X; $arcCy = $tailEndY - $tailRound
  $startAngle = 90.0
  $endAngle = [math]::Atan2($pIn.Y - $arcCy, $pIn.X - $arcCx) * 180.0 / [math]::PI
  $tail = New-Object System.Drawing.Drawing2D.GraphicsPath
  $tail.AddLine($s1, $s2)
  $tail.AddLine($s2, $e2)
  $tail.AddLine($e2, $pOut)
  $tail.AddArc([single]($arcCx - $tailRound), [single]($arcCy - $tailRound), [single](2 * $tailRound), [single](2 * $tailRound), [single]$startAngle, [single]($endAngle - $startAngle))
  $tail.CloseFigure()
  $brushTail = New-Object System.Drawing.SolidBrush $cDark
  $g.FillPath($brushTail, $tail)
  $brushTail.Dispose(); $tail.Dispose()
}

# Renders at 4x and scales down: GDI+ clipping has hard edges, supersampling smooths them.
function New-Image([int]$size, [double]$scale, [bool]$transparent, [System.Drawing.Color]$background, [bool]$mono, [bool]$drawLogo = $true) {
  $big = 4 * $size
  $fmt = [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
  $hi = New-Object System.Drawing.Bitmap $big, $big, $fmt
  $g = [System.Drawing.Graphics]::FromImage($hi)
  $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'
  if ($transparent) { $g.Clear([System.Drawing.Color]::Transparent) } else { $g.Clear($background) }
  if ($drawLogo) {
    $k = 4.0 * $size / 1024.0 * $scale
    $g.TranslateTransform([single]($big / 2.0), [single]($big / 2.0))
    $g.ScaleTransform([single]$k, [single]$k)
    $g.TranslateTransform([single](-$bboxCx), [single](-$bboxCy))
    Draw-Logo $g $mono
    $g.ResetTransform()
  }
  $g.Dispose()

  $outFmt = if ($transparent) { [System.Drawing.Imaging.PixelFormat]::Format32bppArgb } else { [System.Drawing.Imaging.PixelFormat]::Format24bppRgb }
  $out = New-Object System.Drawing.Bitmap $size, $size, $outFmt
  $go = [System.Drawing.Graphics]::FromImage($out)
  $go.InterpolationMode = 'HighQualityBicubic'; $go.PixelOffsetMode = 'HighQuality'
  if ($transparent) { $go.CompositingMode = 'SourceCopy' }
  # Without this, bicubic scaling blends the border with black and leaves a faint grey frame.
  $attr = New-Object System.Drawing.Imaging.ImageAttributes
  $attr.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
  $dest = New-Object System.Drawing.Rectangle 0, 0, $size, $size
  $go.DrawImage($hi, $dest, 0, 0, $big, $big, [System.Drawing.GraphicsUnit]::Pixel, $attr)
  $attr.Dispose()
  $go.Dispose(); $hi.Dispose()
  return $out
}

function Save-Png($bmp, [string]$name) {
  $path = Join-Path $assets $name
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Host ("wrote {0} ({1} x {2})" -f $name, $bmp.Width, $bmp.Height)
  $bmp.Dispose()
}

if ($Calibration -ne '') {
  # The artwork's own scale and position: 447 x 447, ring centre at (221.5, 223).
  $bmp = New-Object System.Drawing.Bitmap 447, 447, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $big = New-Object System.Drawing.Bitmap 1788, 1788, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($big); $g.SmoothingMode = 'AntiAlias'; $g.Clear($white); $g.ScaleTransform(4, 4)
  Draw-Logo $g $false; $g.Dispose()
  $go = [System.Drawing.Graphics]::FromImage($bmp); $go.InterpolationMode = 'HighQualityBicubic'; $go.DrawImage($big, 0, 0, 447, 447); $go.Dispose()
  $bmp.Save($Calibration, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose(); $big.Dispose()
  Write-Host "wrote calibration image $Calibration"
  return
}

# 1. App icon: opaque (iOS rejects transparency), the logo on white as in the original artwork.
$icon = New-Image 1024 2.43 $false $white $false
Save-Png $icon 'icon.png'
# 2. Favicon, from the icon.
$small = New-Object System.Drawing.Bitmap 48, 48, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$gs = [System.Drawing.Graphics]::FromImage($small)
$gs.InterpolationMode = 'HighQualityBicubic'; $gs.PixelOffsetMode = 'HighQuality'
$iconAgain = New-Image 1024 2.43 $false $white $false
$gs.DrawImage($iconAgain, 0, 0, 48, 48); $gs.Dispose(); $iconAgain.Dispose()
Save-Png $small 'favicon.png'

# 3. Android adaptive icon: foreground (the logo on transparent, inside the safe zone)...
Save-Png (New-Image 1024 $safeScale $true $white $false) 'android-icon-foreground.png'
# ...background (plain white, so the logo keeps the colours it was designed in)...
Save-Png (New-Image 1024 1.0 $false $white $false $false) 'android-icon-background.png'
# ...and monochrome (Android 13 themed icons: one colour, the system tints it).
Save-Png (New-Image 1024 $safeScale $true $white $true) 'android-icon-monochrome.png'

# 4. Splash image: the logo on transparent, inside the circle Android 12 shows; the colour is in app.json.
Save-Png (New-Image 1024 $safeScale $true $white $false) 'splash-icon.png'

# 5. The logo inside the app (sign-in screens): tight, on transparent. The scale is relative to a
#    1024 canvas, so a 512 canvas needs twice as much for the same 1.9 pixels per artwork pixel.
Save-Png (New-Image 512 3.8 $true $white $false) 'logo.png'

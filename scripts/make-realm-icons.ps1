# Draws the RealmWalkers compass emblem and writes the Android launcher icons,
# adaptive-icon layers and splash logos. Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File scripts/make-realm-icons.ps1
Add-Type -AssemblyName System.Drawing

$Root = Split-Path -Parent $PSScriptRoot
$Res = Join-Path $Root "android\app\src\main\res"
$Art = Join-Path $Root "art"
New-Item -ItemType Directory -Force -Path $Art | Out-Null

$Gold = [System.Drawing.ColorTranslator]::FromHtml("#c9a227")
$DeepGold = [System.Drawing.ColorTranslator]::FromHtml("#8a6a12")
$Ink = [System.Drawing.ColorTranslator]::FromHtml("#12100e")
$Parchment = [System.Drawing.ColorTranslator]::FromHtml("#f2e9d8")
$Green = [System.Drawing.ColorTranslator]::FromHtml("#2f5d43")

function New-Emblem([int]$Size, [bool]$Opaque, [string]$Path) {
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)
    $k = $Size / 1024.0
    $c = 512.0 * $k

    if ($Opaque) {
        $rect = New-Object System.Drawing.RectangleF(0, 0, $Size, $Size)
        $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
            $rect,
            [System.Drawing.ColorTranslator]::FromHtml("#2a231b"),
            $Ink,
            55
        )
        $g.FillRectangle($bg, $rect)
        $bg.Dispose()
    }

    # Outer and inner rings.
    $ring = New-Object System.Drawing.Pen($Gold, (11 * $k))
    $g.DrawEllipse($ring, $c - 350 * $k, $c - 350 * $k, 700 * $k, 700 * $k)
    $ring.Dispose()
    $inner = New-Object System.Drawing.Pen($DeepGold, (5 * $k))
    $g.DrawEllipse($inner, $c - 312 * $k, $c - 312 * $k, 624 * $k, 624 * $k)
    $inner.Dispose()

    # Eight-point compass rose: four long cardinal spikes, four short diagonals.
    for ($i = 0; $i -lt 8; $i += 1) {
        $angle = (($i * 45) - 90) * [Math]::PI / 180
        $tipR = if ($i % 2 -eq 0) { 300 } else { 198 }
        $baseR = 74
        $spread = 22.5 * [Math]::PI / 180
        $pts = @(
            (New-Object System.Drawing.PointF([float]$c, [float]$c)),
            (New-Object System.Drawing.PointF(
                [float]($c + [Math]::Cos($angle) * $tipR * $k),
                [float]($c + [Math]::Sin($angle) * $tipR * $k)
            )),
            (New-Object System.Drawing.PointF(
                [float]($c + [Math]::Cos($angle + $spread) * $baseR * $k),
                [float]($c + [Math]::Sin($angle + $spread) * $baseR * $k)
            ))
        )
        $color = if ($i % 2 -eq 0) { $Gold } else { $DeepGold }
        $brush = New-Object System.Drawing.SolidBrush($color)
        $edge = New-Object System.Drawing.Pen($Parchment, (3.5 * $k))
        $g.FillPolygon($brush, $pts)
        $g.DrawPolygon($edge, $pts)
        $brush.Dispose()
        $edge.Dispose()
    }

    # Centre pin: green dot on an inked disc.
    $disc = New-Object System.Drawing.SolidBrush($Ink)
    $g.FillEllipse($disc, $c - 62 * $k, $c - 62 * $k, 124 * $k, 124 * $k)
    $disc.Dispose()
    $discPen = New-Object System.Drawing.Pen($Gold, (7 * $k))
    $g.DrawEllipse($discPen, $c - 62 * $k, $c - 62 * $k, 124 * $k, 124 * $k)
    $discPen.Dispose()
    $pin = New-Object System.Drawing.SolidBrush($Green)
    $g.FillEllipse($pin, $c - 30 * $k, $c - 30 * $k, 60 * $k, 60 * $k)
    $pin.Dispose()
    $pinEdge = New-Object System.Drawing.Pen($Parchment, (5 * $k))
    $g.DrawEllipse($pinEdge, $c - 30 * $k, $c - 30 * $k, 60 * $k, 60 * $k)
    $pinEdge.Dispose()

    # Two mist arcs, low over the bottom of the emblem.
    $mistTop = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(90, $Parchment), (10 * $k))
    $g.DrawArc($mistTop, $c - 285 * $k, $c + 40 * $k, 570 * $k, 300 * $k, 25, 130)
    $mistTop.Dispose()
    $mistBottom = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(55, $Parchment), (6 * $k))
    $g.DrawArc($mistBottom, $c - 330 * $k, $c + 95 * $k, 660 * $k, 320 * $k, 20, 140)
    $mistBottom.Dispose()

    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose()
    $bmp.Dispose()
}

function Resize-Png([string]$Source, [int]$Size, [string]$Path) {
    $src = [System.Drawing.Image]::FromFile($Source)
    $bmp = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.DrawImage($src, 0, 0, $Size, $Size)
    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose()
    $bmp.Dispose()
    $src.Dispose()
}

$iconSource = Join-Path $Art "icon-1024.png"
$emblemSource = Join-Path $Art "emblem-1024.png"
New-Emblem 1024 $true $iconSource
New-Emblem 1024 $false $emblemSource
Copy-Item $iconSource (Join-Path $Root "assets\icon.png") -Force

$legacy = @{ "mdpi" = 48; "hdpi" = 72; "xhdpi" = 96; "xxhdpi" = 144; "xxxhdpi" = 192 }
$adaptive = @{ "mdpi" = 108; "hdpi" = 162; "xhdpi" = 216; "xxhdpi" = 324; "xxxhdpi" = 432 }
foreach ($density in $legacy.Keys) {
    $dir = Join-Path $Res "mipmap-$density"
    Resize-Png $iconSource $legacy[$density] (Join-Path $dir "ic_launcher.png")
    Resize-Png $iconSource $legacy[$density] (Join-Path $dir "ic_launcher_round.png")
    Resize-Png $emblemSource $adaptive[$density] (Join-Path $dir "ic_launcher_foreground.png")
    $bg = New-Object System.Drawing.Bitmap($adaptive[$density], $adaptive[$density])
    $bgGraphics = [System.Drawing.Graphics]::FromImage($bg)
    $bgGraphics.Clear($Ink)
    $bg.Save((Join-Path $dir "ic_launcher_background.png"), [System.Drawing.Imaging.ImageFormat]::Png)
    $bgGraphics.Dispose()
    $bg.Dispose()
}

# Splash: transparent emblem over the dark window background.
Resize-Png $emblemSource 256 (Join-Path $Res "drawable\splash_logo.png")
Resize-Png $emblemSource 512 (Join-Path $Res "drawable\splash_icon_logo.png")

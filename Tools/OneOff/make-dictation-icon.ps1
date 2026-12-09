# Рисует Tools\Dictation\RollDictation.ico: белый микрофон на фиолетово-синей
# плашке, размеры 16-256 в одном файле. Иконку берёт Enable-DictationStartup
# для запускателя автозагрузки. Разовый: иконка лежит в репозитории готовой.
Add-Type -AssemblyName System.Drawing
$out = Join-Path $PSScriptRoot '..\Dictation\RollDictation.ico'
$sizes = 16, 20, 24, 32, 40, 48, 64, 128, 256

function Draw([int] $n) {
    $bmp = New-Object System.Drawing.Bitmap $n, $n
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.PixelOffsetMode = 'HighQuality'
    $g.Clear([System.Drawing.Color]::Transparent)
    $k = $n / 256.0

    # Плашка со скруглёнными углами, градиент сверху слева вниз направо.
    $r = 56 * $k; $m = 8 * $k; $w = $n - 2 * $m
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc($m, $m, 2 * $r, 2 * $r, 180, 90)
    $path.AddArc($m + $w - 2 * $r, $m, 2 * $r, 2 * $r, 270, 90)
    $path.AddArc($m + $w - 2 * $r, $m + $w - 2 * $r, 2 * $r, 2 * $r, 0, 90)
    $path.AddArc($m, $m + $w - 2 * $r, 2 * $r, 2 * $r, 90, 90)
    $path.CloseFigure()
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        [System.Drawing.PointF]::new(0, 0), [System.Drawing.PointF]::new($n, $n),
        [System.Drawing.Color]::FromArgb(255, 139, 61, 255), [System.Drawing.Color]::FromArgb(255, 30, 136, 229))
    $g.FillPath($brush, $path)

    # Микрофон рисуется в координатах 256x256 и масштабируется. Поля сверху
    # и снизу одинаковые, около 42: капсула от 50, подставка до 207.
    # PixelOffsetMode Half: без него GDI+ сдвигает рисунок на полпикселя
    # влево и вверх, и на 16-32 пикселях микрофон уезжает от центра.
    $g.PixelOffsetMode = 'HighQuality'
    $g.ScaleTransform($k, $k)
    $white = [System.Drawing.Brushes]::White
    $cw = 60; $ch = 96; $cx = 128 - $cw / 2; $cy = 50
    $cap = New-Object System.Drawing.Drawing2D.GraphicsPath
    $cap.AddArc($cx, $cy, $cw, $cw, 180, 180)
    $cap.AddArc($cx, $cy + $ch - $cw, $cw, $cw, 0, 180)
    $cap.CloseFigure()
    $g.FillPath($white, $cap)

    # На мелких размерах линии толще, чтобы не таяли.
    $stroke = if ($n -le 24) { 20 } elseif ($n -le 48) { 16 } else { 14 }
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::White), $stroke
    $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
    $aw = 104; $ay = $cy + $ch - $aw / 2 - 12
    $g.DrawArc($pen, 128 - $aw / 2, $ay, $aw, $aw, 0, 180)
    $stemTop = $ay + $aw; $base = 200
    $g.DrawLine($pen, 128, $stemTop, 128, $base)
    $g.DrawLine($pen, 128 - 30, $base, 128 + 30, $base)
    $g.Dispose()
    $bmp
}

# ICO с PNG внутри: заголовок, по 16 байт на размер, затем сами PNG.
$images = foreach ($n in $sizes) {
    $bmp = Draw $n
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    , $ms.ToArray()
}
$fs = [System.IO.File]::Create($out)
$bw = New-Object System.IO.BinaryWriter $fs
$bw.Write([uint16] 0); $bw.Write([uint16] 1); $bw.Write([uint16] $sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $side = if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] }
    $bw.Write([byte] $side); $bw.Write([byte] $side); $bw.Write([byte] 0); $bw.Write([byte] 0)
    $bw.Write([uint16] 1); $bw.Write([uint16] 32)
    $bw.Write([uint32] $images[$i].Length); $bw.Write([uint32] $offset)
    $offset += $images[$i].Length
}
foreach ($png in $images) { $bw.Write($png) }
$bw.Dispose()
Write-Host "Иконка: $((Resolve-Path $out).Path)"



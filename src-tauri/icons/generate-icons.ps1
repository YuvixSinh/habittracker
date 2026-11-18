# Draw simple local placeholder icons for the Daymark desktop shell.
Add-Type -AssemblyName System.Drawing

function New-RoundedRectanglePath([single]$x, [single]$y, [single]$width, [single]$height, [single]$radius) {
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $diameter = 2 * $radius
    $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
    $path.AddArc($x + $width - $diameter, $y, $diameter, $diameter, 270, 90)
    $path.AddArc($x + $width - $diameter, $y + $height - $diameter, $diameter, $diameter, 0, 90)
    $path.AddArc($x, $y + $height - $diameter, $diameter, $diameter, 90, 90)
    $path.CloseFigure()
    return $path
}

$iconDir = $PSScriptRoot
$sizes = @(32, 128, 256)
$pngPaths = @{}

foreach ($size in $sizes) {
    $bitmap = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.Clear([System.Drawing.Color]::Transparent)

    $scale = $size / 256.0
    $background = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 35, 42, 46))
    $accent = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 239, 179, 102))
    $paper = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 246, 243, 235))

    $rounded = New-RoundedRectanglePath (12 * $scale) (12 * $scale) (232 * $scale) (232 * $scale) (52 * $scale)
    $graphics.FillPath($background, $rounded)
    $graphics.FillEllipse($accent, 173 * $scale, 43 * $scale, 35 * $scale, 35 * $scale)

    $font = [System.Drawing.Font]::new('Segoe UI', 142 * $scale, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $format = [System.Drawing.StringFormat]::new()
    $format.Alignment = [System.Drawing.StringAlignment]::Center
    $format.LineAlignment = [System.Drawing.StringAlignment]::Center
    $graphics.DrawString('D', $font, $paper, [System.Drawing.RectangleF]::new(0, 10 * $scale, 256 * $scale, 240 * $scale), $format)

    $pngPath = Join-Path $iconDir ("{0}.png" -f $size)
    $bitmap.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $pngPaths[$size] = $pngPath
    $font.Dispose(); $format.Dispose(); $background.Dispose(); $accent.Dispose(); $paper.Dispose(); $rounded.Dispose()
    $graphics.Dispose(); $bitmap.Dispose()
}

# Write classic 32-bit DIB images into the ICO. Windows Resource Compiler requires DIB data.
$entries = foreach ($size in $sizes) {
    $bitmap = [System.Drawing.Bitmap]::FromFile($pngPaths[$size])
    $imageData = [System.IO.MemoryStream]::new()
    $imageWriter = [System.IO.BinaryWriter]::new($imageData)
    $pixelBytes = [byte[]]::new($size * $size * 4)
    $position = 0
    for ($row = $size - 1; $row -ge 0; $row--) {
        for ($column = 0; $column -lt $size; $column++) {
            $pixel = $bitmap.GetPixel($column, $row)
            $pixelBytes[$position++] = $pixel.B
            $pixelBytes[$position++] = $pixel.G
            $pixelBytes[$position++] = $pixel.R
            $pixelBytes[$position++] = $pixel.A
        }
    }
    $maskStride = [int]([Math]::Ceiling($size / 32.0) * 4)
    $mask = [byte[]]::new($maskStride * $size)
    $imageWriter.Write([UInt32]40)
    $imageWriter.Write([Int32]$size)
    $imageWriter.Write([Int32]($size * 2))
    $imageWriter.Write([UInt16]1)
    $imageWriter.Write([UInt16]32)
    $imageWriter.Write([UInt32]0)
    $imageWriter.Write([UInt32]$pixelBytes.Length)
    $imageWriter.Write([Int32]0); $imageWriter.Write([Int32]0)
    $imageWriter.Write([UInt32]0); $imageWriter.Write([UInt32]0)
    $imageWriter.Write($pixelBytes)
    $imageWriter.Write($mask)
    $bytes = $imageData.ToArray()
    $imageWriter.Dispose(); $imageData.Dispose(); $bitmap.Dispose()
    ,$bytes
}
$headerSize = 6 + (16 * $sizes.Count)
$offset = $headerSize
$ico = [System.IO.MemoryStream]::new()
$writer = [System.IO.BinaryWriter]::new($ico)
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]$sizes.Count)
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $size = $sizes[$i]
    $bytes = $entries[$i]
    $dimension = if ($size -eq 256) { [byte]0 } else { [byte]$size }
    $writer.Write($dimension); $writer.Write($dimension)
    $writer.Write([byte]0); $writer.Write([byte]0)
    $writer.Write([UInt16]1); $writer.Write([UInt16]32)
    $writer.Write([UInt32]$bytes.Length); $writer.Write([UInt32]$offset)
    $offset += $bytes.Length
}
foreach ($bytes in $entries) { $writer.Write($bytes) }
[System.IO.File]::WriteAllBytes((Join-Path $iconDir 'icon.ico'), $ico.ToArray())
$writer.Dispose(); $ico.Dispose()
Write-Output "Created Daymark placeholder icons in $iconDir"

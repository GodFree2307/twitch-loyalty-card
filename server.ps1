$port = 8090
$root = $PSScriptRoot
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
$listener.Start()

$mime = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".webp" = "image/webp"
  ".gif"  = "image/gif"
  ".mp3"  = "audio/mpeg"
  ".ogg"  = "audio/ogg"
  ".wav"  = "audio/wav"
}

Write-Host "Server started! Keep this window open during your stream." -ForegroundColor Green
Write-Host "Landing: http://localhost:$port/"
Write-Host "Overlay: http://localhost:$port/overlay.html"
Write-Host "Demo:    http://localhost:$port/overlay.html?demo=1"
Write-Host "Admin:   http://localhost:$port/admin.html"
Write-Host ""

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $reqPath = [System.Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
    if ($reqPath -eq "/") { $reqPath = "/index.html" }

    $relPath = $reqPath.TrimStart("/").Replace("/", "\")
    $fullPath = Join-Path $root $relPath

    if ((Test-Path $fullPath -PathType Leaf) -and $fullPath.StartsWith($root)) {
      $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()
      if ($mime.ContainsKey($ext)) {
        $ctx.Response.ContentType = $mime[$ext]
      } else {
        $ctx.Response.ContentType = "application/octet-stream"
      }
      $bytes = [System.IO.File]::ReadAllBytes($fullPath)
      $ctx.Response.ContentLength64 = $bytes.Length
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $ctx.Response.StatusCode = 404
    }
    $ctx.Response.Close()
  }
} finally {
  $listener.Stop()
}

$source = Get-ChildItem -LiteralPath 'D:\Загрузки\Telegram Desktop\РПЗ_WorldWiki.docx'
$out = Join-Path $PSScriptRoot 'WorldWiki_extracted.txt'
$pandoc = Get-Command pandoc -ErrorAction Stop
& $pandoc.Source -t plain -- $source.FullName | Set-Content -LiteralPath $out -Encoding UTF8
Get-Item -LiteralPath $out | Select-Object FullName, Length

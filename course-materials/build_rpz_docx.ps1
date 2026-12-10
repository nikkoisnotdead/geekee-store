param([Parameter(Mandatory=$true)][string]$Root)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$rootPath = (Resolve-Path -LiteralPath $Root).Path
$source = Join-Path $rootPath 'rpz-source\report_current.txt'
$output = Join-Path $rootPath 'GIKI_RPZ_Word.docx'
$lines = [IO.File]::ReadAllLines($source, [Text.Encoding]::UTF8)
$ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
$rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
$xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
function Escape-Xml([string]$Text) { [Security.SecurityElement]::Escape($Text) }
function Make-Run([string]$Text) {
    foreach ($part in [regex]::Matches($Text, '\*\*[^*]+\*\*|`[^`]+`|[^*`]+|.')) {
        $segment = $part.Value
        $prop = ''
        if ($segment.StartsWith('**') -and $segment.Length -gt 4) { $prop = '<w:rPr><w:b/></w:rPr>'; $segment = $segment.Substring(2,$segment.Length-4) }
        elseif ($segment.StartsWith('`') -and $segment.Length -gt 2) { $segment = $segment.Substring(1,$segment.Length-2) }
        '<w:r>' + $prop + '<w:t xml:space="preserve">' + (Escape-Xml $segment) + '</w:t></w:r>'
    }
}
function Make-Para([string]$Text, [string]$Style='Normal', [string]$Extra='') {
    '<w:p><w:pPr><w:pStyle w:val="' + $Style + '"/>' + $Extra + '</w:pPr>' + ((Make-Run $Text) -join '') + '</w:p>'
}
function Make-Table([string[]]$Rows, [string]$Caption) {
    $widths = @(950,3850,4555)
    $grid = ($widths | ForEach-Object { '<w:gridCol w:w="'+$_+'"/>' }) -join ''
    Make-Para $Caption 'Caption'
    '<w:tbl><w:tblPr><w:tblW w:w="9355" w:type="dxa"/><w:tblBorders>' + ((@('top','left','bottom','right','insideH','insideV') | ForEach-Object { '<w:'+$_+' w:val="single" w:sz="4" w:color="707070"/>' }) -join '') + '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="75" w:type="dxa"/><w:left w:w="95" w:type="dxa"/><w:bottom w:w="75" w:type="dxa"/><w:right w:w="95" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + $grid + '</w:tblGrid>'
    for ($r = 0; $r -lt $Rows.Length; $r++) {
        $cells = $Rows[$r].Trim('|').Split('|')
        if ($cells.Length -ne $widths.Length) { throw 'Unexpected table column count' }
        $head = $r -eq 0
        '<w:tr><w:trPr><w:cantSplit/>' + $(if ($head) { '<w:tblHeader/>' }) + '</w:trPr>'
        for ($c = 0; $c -lt $cells.Length; $c++) {
            '<w:tc><w:tcPr><w:tcW w:w="'+$widths[$c]+'" w:type="dxa"/>' + $(if ($head) { '<w:shd w:val="clear" w:fill="EDEDED"/>' }) + '</w:tcPr>'
            Make-Para $cells[$c].Trim() $(if ($head) {'TableHead'} else {'TableText'})
            '</w:tc>'
        }
        '</w:tr>'
    }
    '</w:tbl>'
}
$page = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="567" w:footer="567" w:gutter="0"/>'
$topic = 'Разработка модели данных интернет-магазина украшений «ГИКИ»'
$body = @(
    Make-Para 'Калужский филиал МГТУ им. Н. Э. Баумана' 'FrontCenter'
    Make-Para 'Факультет ИУК · Кафедра ИУК5' 'FrontCenter'
    Make-Para 'КУРСОВОЙ ПРОЕКТ' 'FrontTitle' '<w:spacing w:before="1550" w:after="160"/>'
    Make-Para 'РАСЧЁТНО-ПОЯСНИТЕЛЬНАЯ ЗАПИСКА' 'FrontTitle'
    Make-Para 'по дисциплине «Модели данных»' 'FrontCenter'
    Make-Para $topic 'FrontTitle' '<w:spacing w:before="450" w:after="350"/>'
    Make-Para 'Студент группы ИУК5-42Б: Малахов Н. А.' 'Front' '<w:spacing w:before="1000" w:after="120"/>'
    Make-Para 'Руководитель проекта: __________________________' 'Front'
    Make-Para 'Калуга, 2026' 'FrontCenter' '<w:spacing w:before="3600" w:after="0"/>'
    Make-Para 'ЗАДАНИЕ НА ВЫПОЛНЕНИЕ КУРСОВОГО ПРОЕКТА' 'FrontTitle' '<w:pageBreakBefore/>'
    Make-Para 'Дисциплина: «Модели данных»' 'Front'
    Make-Para 'Студент: Малахов Никита Александрович, группа ИУК5-42Б' 'Front'
    Make-Para ('Тема: ' + $topic) 'Front'
    Make-Para 'Задание: описать предметную область, выделить сущности и связи, спроектировать концептуальную и логическую модели данных, определить ограничения целостности и подготовить программу испытаний.' 'Front'
    Make-Para 'Дата выдачи задания: __________________________' 'Front'
    Make-Para 'Руководитель проекта: __________________________' 'Front'
    Make-Para 'КАЛЕНДАРНЫЙ ПЛАН' 'FrontTitle' '<w:pageBreakBefore/>'
    Make-Table @('№|Этап работы|Срок','1|Анализ требований и выделение сущностей|____________','2|Описание связей и ограничений|____________','3|Подготовка концептуальной и логической схем|____________','4|Проверка модели и оформление РПЗ|____________') 'Этапы работы'
    Make-Para 'Студент: __________________________' 'Front'
    Make-Para 'Руководитель проекта: __________________________' 'Front'
    ('<w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/>' + $page + '</w:sectPr></w:pPr></w:p>')
    Make-Para 'СОДЕРЖАНИЕ' 'FrontTitle'
    '<w:p><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \o "1-2" \h \z \u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r></w:p>'
    foreach ($line in $lines) { if ($line -match '^(#{1,2}) (.+)$') { Make-Para $Matches[2] $(if ($Matches[1].Length -eq 1) {'Contents1'} else {'Contents2'}) } }
    '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    $i = 0; $tab = 0
    while ($i -lt $lines.Length) {
        $line = $lines[$i]; $i++
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        if ($line -match '^\|.*\|$') {
            $rows = @($line)
            while ($i -lt $lines.Length -and $lines[$i] -match '^\|.*\|$') {
                if ($lines[$i] -notmatch '^\|[- :|]+\|$') { $rows += $lines[$i] }; $i++
            }
            $tab++
            $caption = if ($tab -eq 1) { 'Таблица 1 — Программа испытаний' } else { 'Таблица А.1 — Основные сущности' }
            Make-Table $rows $caption
        } elseif ($line -match '^(#{1,3}) (.+)$') {
            Make-Para $Matches[2] ('Heading' + $Matches[1].Length)
        } elseif ($line -match '^\[МЕСТО ДЛЯ РИСУНКА') {
            Make-Para $line 'FigurePlaceholder'
        } elseif ($line.StartsWith('- ')) {
            Make-Para ($line.Substring(2)) 'ListText' '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
        } elseif ($line -match '^\d+\. ') {
            Make-Para $line 'ListText'
        } else { Make-Para $line }
    }
    ('<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/>' + $page + '</w:sectPr>')
) -join ''
function Make-Style($Id,$Name,$PPr,$RPr,$Extra='') {
    '<w:style w:type="paragraph" w:styleId="'+$Id+'"'+$Extra+'><w:name w:val="'+$Name+'"/>' + $(if ($Id -ne 'Normal') { '<w:basedOn w:val="Normal"/>' }) + '<w:qFormat/><w:pPr>'+$PPr+'</w:pPr><w:rPr>'+$RPr+'</w:rPr></w:style>'
}
$styles = $xml + '<w:styles xmlns:w="'+$ns+'"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:lang w:val="ru-RU"/></w:rPr></w:rPrDefault></w:docDefaults>' + (@(
    Make-Style 'Normal' 'Normal' '<w:widowControl/><w:spacing w:after="0" w:line="360" w:lineRule="auto"/><w:ind w:firstLine="709"/><w:jc w:val="both"/>' '' ' w:default="1"'
    foreach ($h in 1..3) {
        $break = if ($h -eq 1) { '<w:pageBreakBefore/>' } else { '' }
        Make-Style ('Heading'+$h) ('heading '+$h) ('<w:keepNext/><w:keepLines/>'+$break+'<w:spacing w:before="240" w:after="120"/><w:ind w:firstLine="0"/><w:jc w:val="left"/><w:outlineLvl w:val="'+($h-1)+'"/>') '<w:b/>'
    }
    Make-Style 'Front' 'Front matter' '<w:spacing w:after="180"/><w:ind w:firstLine="0"/><w:jc w:val="left"/>' ''
    Make-Style 'FrontCenter' 'Centered front matter' '<w:spacing w:after="140"/><w:ind w:firstLine="0"/><w:jc w:val="center"/>' ''
    Make-Style 'FrontTitle' 'Front title' '<w:keepNext/><w:spacing w:after="220"/><w:ind w:firstLine="0"/><w:jc w:val="center"/>' '<w:b/><w:sz w:val="32"/>'
    Make-Style 'Contents1' 'Contents level 1' '<w:spacing w:before="90" w:after="0" w:line="280"/><w:ind w:firstLine="0"/><w:jc w:val="left"/>' '<w:b/><w:sz w:val="24"/>'
    Make-Style 'Contents2' 'Contents level 2' '<w:spacing w:after="0" w:line="280"/><w:ind w:left="300" w:firstLine="0"/><w:jc w:val="left"/>' '<w:sz w:val="24"/>'
    Make-Style 'ListText' 'List text' '<w:ind w:left="709" w:firstLine="0"/><w:jc w:val="left"/>' ''
    Make-Style 'Caption' 'Caption' '<w:keepNext/><w:spacing w:before="180" w:after="100"/><w:ind w:firstLine="0"/><w:jc w:val="left"/>' '<w:sz w:val="24"/>'
    Make-Style 'TableText' 'Table text' '<w:spacing w:after="0" w:line="260"/><w:ind w:firstLine="0"/><w:jc w:val="left"/>' '<w:sz w:val="24"/>'
    Make-Style 'TableHead' 'Table heading' '<w:keepNext/><w:spacing w:after="0" w:line="260"/><w:ind w:firstLine="0"/><w:jc w:val="left"/>' '<w:b/><w:sz w:val="24"/>'
    Make-Style 'FigurePlaceholder' 'Figure placeholder' '<w:keepLines/><w:spacing w:before="300" w:after="300"/><w:ind w:firstLine="0"/><w:jc w:val="center"/>' '<w:i/><w:color w:val="595959"/><w:sz w:val="24"/>'
) -join '') + '</w:styles>'
$types = @{'document'='document.main';'styles'='styles';'numbering'='numbering';'settings'='settings';'footer1'='footer'}
$entries = [ordered]@{
    '[Content_Types].xml' = $xml + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' + (($types.Keys | ForEach-Object { '<Override PartName="/word/'+$_+'.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'+$types[$_]+ '+xml"/>' }) -join '') + '</Types>'
    '_rels/.rels' = $xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdDocument" Type="'+$rel+'/officeDocument" Target="word/document.xml"/></Relationships>'
    'word/document.xml' = $xml + '<w:document xmlns:w="'+$ns+'" xmlns:r="'+$rel+'"><w:body>'+$body+'</w:body></w:document>'
    'word/_rels/document.xml.rels' = $xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + ((@('Styles','Numbering','Settings','Footer') | ForEach-Object { $type = $_.ToLowerInvariant(); $part = if ($_ -eq 'Footer') { 'footer1' } else { $type }; '<Relationship Id="rId'+$_+'" Type="'+$rel+'/'+$type+'" Target="'+$part+'.xml"/>' }) -join '') + '</Relationships>'
    'word/styles.xml' = $styles
    'word/numbering.xml' = $xml + '<w:numbering xmlns:w="'+$ns+'"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="–"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="709"/></w:tabs><w:ind w:left="709" w:hanging="280"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'
    'word/settings.xml' = $xml + '<w:settings xmlns:w="'+$ns+'"><w:updateFields w:val="true"/></w:settings>'
    'word/footer1.xml' = $xml + '<w:ftr xmlns:w="'+$ns+'"><w:p><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr=" PAGE "><w:r><w:t>4</w:t></w:r></w:fldSimple></w:p></w:ftr>'
}
foreach ($key in $entries.Keys) { $parsed = [xml]$entries[$key] }
$utf8 = [Text.UTF8Encoding]::new($false)
$stream = [IO.File]::Open($output,[IO.FileMode]::CreateNew)
try {
    $zip = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$true)
    try {
        foreach ($key in $entries.Keys) {
            $item = $zip.CreateEntry($key).Open()
            try { $bytes = $utf8.GetBytes($entries[$key]); $item.Write($bytes,0,$bytes.Length) } finally { $item.Dispose() }
        }
    } finally { $zip.Dispose() }
} finally { $stream.Dispose() }
Get-Item -LiteralPath $output | Select-Object FullName,Length

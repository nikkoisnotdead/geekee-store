const fs = require('node:fs');
const path = require('node:path');
const D = require('docx');
const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow,
  TableCell, WidthType, Footer, PageNumber, ImageRun, TabStopType, LeaderType, Bookmark,
  InternalHyperlink, SectionType, LineRuleType } = D;
const root = path.resolve(__dirname, '..');
const output = process.argv[2] || path.join(root, 'GIKI_RPZ.docx');
const pageMap = process.argv[3] || path.join(__dirname, 'pages.json');
const pages = fs.existsSync(pageMap) ? JSON.parse(fs.readFileSync(pageMap, 'utf8')) : {};
const reportPath = process.argv[4] || path.join(__dirname, 'report.txt');
const input = fs.readFileSync(reportPath, 'utf8').trim().split(/\r?\n/);
const headings = input.map(line => /^(#{1,3}) (.*)$/.exec(line)).filter(Boolean)
  .map((m, index) => ({ level: m[1].length, title: m[2], key: `topic_${index + 1}` }));
const p = (text, opts = {}) => new Paragraph({ children: [new TextRun(text)], ...opts });
const plain = { indent: { firstLine: 0 } };
const center = { ...plain, alignment: AlignmentType.CENTER };
const right = { ...plain, alignment: AlignmentType.RIGHT };
const left = { ...plain, alignment: AlignmentType.LEFT };
const width = 9638;
const compact = { line: 280, after: 95, before: 0 };
const theme = 'Разработка моделей данных и веб-приложения для обработки заказов интернет-магазина бижутерии «ГИКИ»';
const university = [
  'Министерство науки и высшего образования Российской Федерации',
  'Калужский филиал федерального государственного автономного',
  'образовательного учреждения высшего образования',
  '«Московский государственный технический университет',
  'имени Н. Э. Баумана (национальный исследовательский университет)»',
  '(КФ МГТУ им. Н. Э. Баумана)',
];
const u = () => university.map(text => p(text, { ...center, spacing: { line: 275, after: 0 } }));
const bold = (text, props = {}) => p('', { children: [new TextRun({ text, bold: true })], ...props });
const front = (text, opt = {}) => p(text, { ...left, spacing: compact, ...opt });
const signature = (label) => [
  p(label, { ...left, spacing: { line: 290, before: 120, after: 0 }, tabStops: [{ type: TabStopType.LEFT, position: 5000 }, { type: TabStopType.LEFT, position: 7300 }], children:[ new TextRun({text:label+'\t________________\t________________'}) ] }),
  p('', { ...left, spacing: { line: 240, after: 50 }, tabStops: [{ type: TabStopType.LEFT, position: 5000 }, { type: TabStopType.LEFT, position: 7300 }], children:[ new TextRun({text:'\t   (подпись, дата)\t     (И. О. Фамилия)',size:20}) ] }),
];
const title = [
  ...u(),
  front('ФАКУЛЬТЕТ ИУК — Информатика и управление', { spacing: { before: 500, line: 310, after: 140 } }),
  front('КАФЕДРА ИУК5 — Системы обработки информации'),
  bold('КУРСОВОЙ ПРОЕКТ', { ...center, spacing: { before: 1440, line: 350, after: 160 } }),
  front('РАСЧЁТНО-ПОЯСНИТЕЛЬНАЯ ЗАПИСКА', { ...center, spacing: { line: 320, after: 190 } }),
  front('по дисциплине «Модели данных»', { ...center, spacing: { line: 310, after: 290 } }),
  bold(theme, { ...center, spacing: { line: 360, after: 950 } }),
  ...signature('Студент группы ______________'),
  ...signature('Руководитель проекта'),
  front('Калуга, ______', { ...center, spacing: { before: 1650, line: 300, after: 0 } }),
];
const assignment = [
  ...u(),
  bold('УТВЕРЖДАЮ', { ...right, pageBreakBefore: false, spacing: { before: 200, line: 290, after: 0 } }),
  front('Заведующий кафедрой ИУК5', { ...right }),
  front('_______________________________', { ...right }),
  front('«____» ________________ ______ г.', { ...right }),
  bold('ЗАДАНИЕ НА ВЫПОЛНЕНИЕ КУРСОВОГО ПРОЕКТА', { ...center, spacing: { before: 220, line: 290, after: 90 } }),
  front('по дисциплине «Модели данных»', { ...center, spacing: { line: 290, after: 270 } }),
  front('Студент _________________________________ Группа ___________'),
  front('Тема проекта: «' + theme.replace('«ГИКИ»','„ГИКИ“') + '».'),
  front('Направленность проекта — учебная.'),
  bold('Содержание задания', { ...left, spacing: { before: 220, line: 280, after: 120 } }),
  front('Исследовать предметную область, разработать модели данных и клиент-серверное взаимодействие. Подготовить прототип с локализованной витриной, гостевым заказом, настройками доставки и четырьмя служебными ролями, учётом резерва и возвратов. Локальное избранное допускается как необязательная функция интерфейса; кабинет покупателя не входит в первую очередь. Составить программу испытаний.'),
  bold('Оформление проекта', { ...left, spacing: { before: 200, line: 280, after: 120 } }),
  front('Расчётно-пояснительная записка формата А4. Графические материалы: концептуальная модель, логическая схема, архитектура и расчётные правила приложения.'),
  front('Дата выдачи задания «____» ________________ ______ г.', { spacing: { before: 350, line: 280, after: 120 } }),
  ...signature('Руководитель проекта'),
  ...signature('Студент'),
];
function makeTable(rows, pct, fontSize = 24) {
  const w = pct.map(x => Math.round(width*x/100));
  w[w.length-1] += width-w.reduce((s,x) => s+x,0);
  return new Table({ columnWidths:w, width:{size:width,type:WidthType.DXA}, layout:D.TableLayoutType.FIXED,
    rows:rows.map((fields,n) => {
      if(fields.length !== w.length) throw Error('Столбцы: ' + fields.join('|'));
      return new TableRow({ tableHeader: n===0, cantSplit: true,
        children: fields.map((text, j) => new TableCell({width:{size:w[j],type:WidthType.DXA},margins:{top:70,bottom:70,left:110,right:110},
          ...(n===0 ? {shading:{type:D.ShadingType.CLEAR,fill:'EDEDED'}} : {}),
          children:[p('',{...left,keepNext:n===0,spacing:{line:272,after:0,before:0},children:[new TextRun({text,size:fontSize,bold:n===0})]})]})) });
    }),
  });
}
const calendarRows = [
  ['№', 'Период', 'Работы и результат'],
  ['1', '____________', 'Уточнение темы и требований. Обследование исходной витрины, постановка задачи, анализ предметной области и аналогов.'],
  ['2', '____________', 'Проектирование концептуальной и логической моделей, схемы PostgreSQL, ограничений и алгоритмов обработки.'],
  ['3', '____________', 'Разработка серверного приложения и подключение витрины. Подготовка учебных данных и сценариев приёмки.'],
  ['4', '____________', 'Проверка прототипа, оформление результатов, записки и графических материалов. Подготовка к защите.'],
];
const calendar = [
  ...u(),
  bold('КАЛЕНДАРНЫЙ ПЛАН', { ...center, spacing: { before: 600, line: 310, after: 90 } }),
  front('на выполнение курсового проекта по дисциплине «Модели данных»', { ...center, spacing: { line: 300, after: 340 } }),
  front('Студент _________________________________ Группа ___________'),
  front('Тема проекта: «' + theme.replace('«ГИКИ»','„ГИКИ“') + '».', { spacing:{line:310,after:300} }),
  makeTable(calendarRows, [9,22,69]),
  front(' ', { spacing:{before:400,line:300,after:50} }),
  ...signature('Студент'),
  ...signature('Руководитель проекта'),
];
const content = [p('', {...center, spacing:{after:260,line:320},children:[new TextRun({text:'СОДЕРЖАНИЕ',bold:true})]})];
for (const h of headings) {
  content.push(new Paragraph({ indent:{firstLine:0,left:(h.level-1)*340}, keepLines:true,
    spacing:{line:267,lineRule:LineRuleType.EXACT,before:h.level===1?30:0,after:0},
    tabStops:[{type:TabStopType.RIGHT,position:width,leader:LeaderType.DOT}],
    children:[new InternalHyperlink({anchor:h.key,children:[new TextRun({ text:h.title, bold:h.level===1,size:24,color:'000000' })]}),
      new TextRun({text:'\t'+String(pages[h.key] || '—'),size:24})] }));
}
const files = {
  conceptual: ['01-conceptual-er.png','conceptual-schema.png','conceptual_schema.png','conceptual.png'],
  architecture: ['03-architecture.png','architecture-and-math.png','architecture_and_math.png','architecture.png','architecture-and-math-a3.png','architecture_and_math_a3.png'],
  processes: ['04-processes.png'],
  logical: ['02-logical-er-modular.png','logical-schema.png','logical_schema.png','logical.png','logical-schema-a3.png','logical_schema_a3.png'],
};
function figure(name, cap) {
  const diag = path.join(root,'diagrams');
  const available = fs.existsSync(diag) ? fs.readdirSync(diag) : [];
  const matched = files[name].find(n=>available.includes(n)) || available.find(n=>new RegExp('^'+name+'[^/]*\\.png$', 'i').test(n));
  if (!matched) return [p(cap,{...center,keepNext:true,spacing:{before:95,line:275,after:75}}),
    p('Отдельный графический лист: diagrams/' + files[name][0] + '.', { ...center, spacing:{line:270,after:125} })];
  const data=fs.readFileSync(path.join(diag,matched));
  const iw=data.readUInt32BE(16),ih=data.readUInt32BE(20);
  const scale = Math.min(637/iw,530/ih);
  return [new Paragraph({...center,keepNext:true,spacing:{line:240,before:130,after:90},
    children:[new ImageRun({type:'png',data,transformation:{width:Math.round(iw*scale),height:Math.round(ih*scale)},altText:{title:cap,description:cap,name}})]}),
    p(cap,{...center,spacing:{line:290,after:115}}),
    p('Графический лист в исходном размере: diagrams/' + matched + '.', { ...center, spacing:{line:260,after:150},children:[new TextRun({text:'Графический лист в исходном размере: diagrams/' + matched + '.',size:22})] })];
}
let hi=0;
for(let i=0;i<input.length;i++) {
  const l=input[i];
  if(!l) continue;
  if(/^#/.test(l)) {
    const {key, title, level}=headings[hi++];
    content.push(new Paragraph({ ...plain, heading:HeadingLevel['HEADING_'+level],pageBreakBefore:level===1 && !title.startsWith('ЗАКЛЮЧЕНИЕ'),
      children:[new Bookmark({id:key,children:[new TextRun(title)]})] }));
  } else if(l.startsWith('!fig|')) {
    const [,name,cap]=l.split('|'); content.push(...figure(name,cap));
  } else if(l.startsWith('!table|')) {
    const [,cap,pcts]=l.split('|');const rows=[];
    content.push(p(cap,{...left,keepNext:true,spacing:{before:135,after:85,line:270}}));
    while(input[++i] !== '!end') {
      if (i >= input.length) throw Error('Нет !end для '+cap);
      rows.push(input[i].split('|'));
    }
    content.push(makeTable(rows,pcts.split(',').map(Number)));
  } else {
    content.push(p(l,l.startsWith('[')?{...left,spacing:{line:300,after:100}}:{}));
  }
}
const headingStyle = (size,before,after) => ({run:{font:'Times New Roman',size,bold:true,color:'000000'},paragraph:{spacing:{before,after,line:298},keepNext:true,keepLines:true,indent:{firstLine:0},alignment:AlignmentType.LEFT}});
const page = { size:{width:11906,height:16838},margin:{left:1701,right:567,top:1134,bottom:1134,footer:570} };
const section = (children, num, visible = false) => ({
  properties:{ type:SectionType.NEXT_PAGE, page: num ? {...page,pageNumbers:{start:num}} : page },
  footers:{default:new Footer({children: [visible ? new Paragraph({...center,spacing:{line:240,after:0},children:[new TextRun({size:24,children:[PageNumber.CURRENT]})]}) : p('') ]})},
  children,
});
const doc = new Document({ title:'Обработка заказов интернет-магазина «ГИКИ»', description:'Расчётно-пояснительная записка по дисциплине «Модели данных»',
  styles:{default:{
    document:{run:{font:'Times New Roman',size:28,color:'000000',language:{value:'ru-RU'}},paragraph:{spacing:{line:360,after:0},indent:{firstLine:850},alignment:AlignmentType.JUSTIFIED,widowControl:true}},
    heading1:headingStyle(28,0,290),heading2:headingStyle(28,240,145),heading3:headingStyle(28,170,115),
  }},
  sections:[section(title,1),section(assignment),section(calendar),section(content,4,true)] });
Packer.toBuffer(doc).then(data => fs.writeFileSync(output,data));

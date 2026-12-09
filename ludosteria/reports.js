'use strict';

function downloadPdf({title, subtitle, filename, lines}) {
  const clean = value => String(value ?? '').replace(/[–—]/g,'-').replace(/’/g,"'").replace(/[“”]/g,'"').replace(/[^\x20-\x7e\xa0-\xff]/g,'?');
  const literal = value => clean(value).replace(/[\\()\xa0-\xff]/g,char =>
    char.charCodeAt(0) >= 160 ? '\\' + char.charCodeAt(0).toString(8) : '\\' + char);
  const wrap = (value,width) => {
    const words = clean(value).split(/\s+/).flatMap(word => word.match(new RegExp('.{1,' + width + '}','g')) || []);
    const rows = [''];
    for (const word of words) {
      const row = rows.at(-1);
      if (row && row.length + word.length + 1 > width) rows.push(word);
      else rows[rows.length-1] += (row ? ' ' : '') + word;
    }
    return rows;
  };
  const pages = [[]];
  for (const line of lines) {
    for (const row of wrap(line,97)) {
      if (pages.at(-1).length >= 45) pages.push([]);
      pages.at(-1).push(row);
    }
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  ];
  const kids = [];
  const draw = (value,x,y,size,font) => 'BT /' + font + ' ' + size + ' Tf ' + x + ' ' + y + ' Td (' + literal(value) + ') Tj ET\n';
  for (const [index,rows] of pages.entries()) {
    const pageId = objects.length + 1;
    kids.push(pageId + ' 0 R');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (pageId+1) + ' 0 R >>');
    const stream = '0.58 0.17 0.17 rg\n' + draw(title,36,795,25,'F2') + '0.21 0.15 0.12 rg\n'
      + draw(subtitle,36,769,11,'F2')
      + rows.map((row,i) => draw(row,36,735-i*15,8.8,'F1')).join('')
      + draw('Pagina ' + (index+1) + ' di ' + pages.length,36,40,9,'F1');
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
  }
  objects[1] = '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + kids.join(' ') + '] >>';
  let data = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((value,i) => {
    offsets.push(data.length);
    data += (i+1) + ' 0 obj\n' + value + '\nendobj\n';
  });
  const start = data.length;
  data += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n'
    + offsets.slice(1).map(offset => String(offset).padStart(10,'0') + ' 00000 n \n').join('')
    + 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n';
  const url = URL.createObjectURL(new Blob([data],{type:'application/pdf'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),60000);
}
